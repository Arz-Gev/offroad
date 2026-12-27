import * as THREE from 'three';
import { Drivetrain } from './drivetrain.js';
import { chainGrip } from './chains.js';
import { HARD, SURFACES, tireCoefs, tireForces, tireRelax, tireRadialDamping } from './tire.js';
import { Contact, NR, NS } from './contact.js';
import { Soil } from '../world/soil.js';
import { axleShares, steerRefLength, ackermann, cornerKin, wholeMass } from './suspension.js';
import { Gear } from './gear.js';
import { TyreStops } from './tyreRoom.js';
import { Crush, zoneOf, coreBox } from './crush.js';
import { Loose } from './loose.js';
import { Hits } from './hits.js';
import { Hydro } from './hydro.js';
import { Air } from './air.js';
import { Shots } from './shots.js';

const V3 = THREE.Vector3;
const G = 9.81;

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new V3(), _v2 = new V3(), _v3 = new V3();
const X = new V3(1, 0, 0), Y = new V3(0, 1, 0), Z = new V3(0, 0, 1);

const GROUND_BIT = 0x0001, WHEEL_BIT = 0x0002, BODY_BIT = 0x0020;
const RIM_GIVE_BACK = 0.15, RIM_YIELD = 36;
const MOST = { spin: 14, speed: 95, axle: 40, roll: 60, lean: 0.55, wheel: 420, g: 170, twist: 2600 };
const SAFE = 12, SPARE = 500, SEEP = 3000;
export const GROUP_GROUND = (GROUND_BIT << 16) | 0xffff;
export const GROUP_BODY = (BODY_BIT << 16) | 0xffff, NOT_BODY = (0xffff << 16) | (0xffff & ~(BODY_BIT | WHEEL_BIT));
const GROUP_WHEEL_SIDE = (WHEEL_BIT << 16) | (0xffff & ~GROUND_BIT);

export const STEER_ASSIST = {
  strong: { k: 1.2, c: 0.5, up: 2.5, back: 3.8, shape: 1.8, slip: 0.75, follow: [0.5, 1.0], damp: 0.7, drift: [1.0, 2.0], hold: 0.3, roll: 0.82, tip: 0.88, course: 0.35, let: 0.75, bite: 1.3 },
  light: { k: 1.6, c: 0.6, up: 2.4, back: 3.8, shape: 1, slip: 0, follow: null, roll: 0 },
};
const HANDS_OFF = { up: 2.4, back: 3.8 };

const TIPPING = [0.24, 0.42];
export const STABILITY = { cut: [0.8, 1.35], brake: 1.0, gain: 1.4, cap: 0.6, roll: [0.84, 0.97], from: [5, 10] };

export class Vehicle {
  constructor(RAPIER, world, P, opts = {}) {
    this.RAPIER = RAPIER;
    this.world = world;
    this.P = P;
    this.surfaceAt = opts.surfaceAt || (() => SURFACES.dirt);
    this.substeps = opts.substeps || 4;
    this.pressures = [P.tire.pressure, P.tire.pressure];
    this.R = P.tire.radius;
    this.nA = P.axles.length;
    this.nW = 2 * this.nA;
    this.steerL = steerRefLength(P);

    const [mass, ...at] = wholeMass(P);
    this.totalMass = mass;
    const pos = opts.position || { x: 0, y: 1, z: 0 };
    const rot = new THREE.Quaternion().setFromAxisAngle(Y, opts.yaw || 0);
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w })
      .setAdditionalMassProperties(mass, { x: at[0], y: at[1], z: at[2] },
        { x: P.bodyInertia[0], y: P.bodyInertia[1], z: P.bodyInertia[2] }, { x: 0, y: 0, z: 0, w: 1 })
      .setCanSleep(false)
      .setCcdEnabled(true)
      .setAngularDamping(0.02);
    this.body = world.createRigidBody(desc);
    this.chassisColliders = [];
    this.loose = new Loose(this);
    this.loose.setDefs(P.parts, P.panes);
    this.crush = new Crush(this);
    this.crush.onWheel = (w, over, n, at) => this.wheelHit(w, over, n, at);
    this.mech = true;
    this.shots = new Shots(this);
    this.setColliders(P.colliders);

    this.drivetrain = new Drivetrain(P);
    this.soil = opts.soil || new Soil();
    this.dt = 1 / 240;

    const shares = axleShares(P);
    this.axles = P.axles.map((p, i) => {
      const load = P.bodyMass * G * shares[i] / 2;
      const ind = p.type === 'independent';
      return {
        p, i, droopY: p.droopY, k: p.k, ind,
        front: i < this.nA / 2,
        c: Math.min(p.travel * 0.9, load / p.k - p.preload),
        vz: 0, phi: 0, Om: 0,
        A: new V3(), q: new THREE.Quaternion(), mount: new V3(), vMountU: 0, rollRateBody: 0,
        S: [0, 0], accS: [0, 0], accD: [0, 0], accArb: 0,
        kin: ind ? cornerKin(P, p, P.tire.radius) : null,
      };
    });

    this.wheels = [];
    for (let i = 0; i < this.nW; i++) {
      const ax = this.axles[i >> 1];
      this.wheels.push({
        i, axle: ax, side: i % 2 === 0 ? -1 : 1, steer: 0,
        hub: new V3(), q: new THREE.Quaternion(), spin: 0,
        spinAxis: new V3(), fwd: new V3(), up: new V3(),
        contact: false, pen: -1, penDot: 0, n: new V3(0, 1, 0), nLocal: new V3(0, 1, 0), P: new V3(),
        latOff: 0, surf: SURFACES.dirt, fc: new V3(), sc: new V3(), vcx: 0, vcy: 0, vHubPerp: new V3(),
        ux: 0, uy: 0, Fx: 0, Fy: 0, Fn: 0, Re: P.tire.radius, slipNorm: 0, slipSteady: 0,
        co: {}, accF: new V3(), FnAvg: 0, slipVel: 0, collider: null,
        ring: new Float32Array(NR * NS).fill(-0.06), land: new Float32Array(NR * NS).fill(-0.06), roll: 0, slipX: 0, calm: 0, loose: 0,
        F0: 0, kEff: 0, pen0: 0, muRatio: 1, crrRatio: 1, ct: 0,
        sink: 0, ground: false,
        c: ax.c, vz: 0, vMountU: 0, accS: 0, accD: 0, Qc: 0, camber: 0, out: 0, tank: 0, toe: 0, bend: 0, strike: 0, give: 0,
      });
    }

    world.forEachCollider(c => {
      if (c.shape.type === RAPIER.ShapeType.HeightField) c.setCollisionGroups(GROUP_GROUND);
    });
    this.air = new Air(this);
    this.makeWheelColliders();
    this.gear = new Gear(this);
    this.contact = new Contact(this, opts.surfaceMix);
    this.stops = new TyreStops(this);
    this.hits = new Hits(this);
    this.hydro = opts.water ? new Hydro(this, opts.water) : null;

    this.ctl = { throttle: 0, brake: 0, steer: 0, clutch: 0, handbrake: 0, cut: 1, lat: 0 };
    this.steerAngle = 0;
    this.steerComp = 0;
    this.revTimer = 0;
    this.gripG = 0.63; this.gripSlip = 0.16; this.gripSlipR = 0.16;
    this.tipG = Infinity; this.tipSlip = 1;
    this.steerAssist = 'strong';
    this.steerU = 0;
    this.straight = 0; this.strayed = 0;
    this.travelF = 0; this.travelR = 0; this.wish = 0; this.room = 1;
    this.loadSide = 0; this.lean = 0; this.letGo = 0;
    this.steerAxle = this.axles.find(a => a.p.steered) || this.axles[0];
    this.latG = 0;
    this.wet = 0;
    this.esc = true;
    this.escActive = 0;
    this.escCut = 1;
    this.escT = new Float64Array(2 * P.axles.length);
    this.arcadeAuto = false;
    this.speed = 0;
    this.tireT = new Float64Array(this.nW);
    this.rrT = new Float64Array(this.nW);
    this.brakeT = new Float64Array(this.nW);
    this.absFactor = new Float64Array(this.nW).fill(1);
    this._tp = new Float64Array(this.nA);
    this._turn = new V3(); this.w0 = new Float64Array(this.nW); this.twist = new Float64Array(this.nW);
    this.abs = true;
    this.hbMode = 'hold';
    this.hbLatched = false;
    this._hbPrev = 0;
    this._hbPress = 0;
    this._hbWas = false;
    this.absActive = 0;
    this.tc = true;
    this.tcActive = 0;
    this.steerLimited = 0;
    this.tcT = new Float64Array(this.nW);
    this.time = 0;
    this.stepNo = 0;
    this.good = { p: { ...pos }, q: { x: rot.x, y: rot.y, z: rot.z, w: rot.w } };
    this.saved = 0;

    this.pos = new V3(); this.quat = new THREE.Quaternion(); this.vel = new V3(); this.angVel = new V3(); this.com = new V3();
    this.right = new V3(); this.up = new V3(); this.back = new V3(); this.fwd = new V3();
    this.accel = new V3(); this._lastVel = new V3(); this.angAcc = new V3(); this._lastAng = new V3();
    this.readBody();
    this.updateGeometry();
  }

  setColliders(list) {
    const { RAPIER, world } = this;
    for (const c of this.chassisColliders) world.removeCollider(c, false);
    const box = ([cx, cy, cz, hx, hy, hz, r]) => {
      r = Math.max(0, Math.min(r, hx - 0.002, hy - 0.002, hz - 0.002));
      return RAPIER.ColliderDesc.roundCuboid(hx - r, hy - r, hz - r, r).setTranslation(cx, cy, cz).setDensity(0)
        .setFriction(0.55).setRestitution(0).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min);
    };
    const zones = list.map((b, i) => zoneOf(this.P.colliderNames?.[i]));
    this.chassisColliders = list.map((b, i) => {
      const core = coreBox(b, zones[i]);
      return world.createCollider((core ? box(core) : box(b).setSensor(true)).setCollisionGroups(GROUP_BODY), this.body);
    });
    this.crush.setBoxes(list.map((box, i) => ({ i, box, zone: zones[i] })), (this.P.frame || []).map((box, i) => ({ box, name: this.P.frameNames?.[i] || '' })));
    this.hydro?.setBoxes(list);
  }

  makeWheelColliders() {
    const { RAPIER, world, P } = this;
    this.wheelColR = this.R;
    this.wheelColW = P.tire.width * 0.42;
    for (const w of this.wheels) {
      if (w.sideCollider) world.removeCollider(w.sideCollider, false);
      const cd = RAPIER.ColliderDesc.cylinder(P.tire.width * 0.42, this.R - 0.12 * this.R / 0.42)
        .setDensity(0).setSensor(true)
        .setCollisionGroups(GROUP_WHEEL_SIDE);
      w.sideCollider = world.createCollider(cd, this.body);
    }
    if (this.quat) this.updateGeometry();
  }

  updateMass(snap = false) {
    const P = this.P;
    this.massTarget = [...wholeMass(P), ...P.bodyInertia];
    if (snap || !this.massNow) this.massNow = [...this.massTarget];
    this.applyMass();
  }
  applyMass() {
    const m = this.massNow;
    this.totalMass = m[0];
    this.body.setAdditionalMassProperties(m[0], { x: m[1], y: m[2], z: m[3] }, { x: m[4], y: m[5], z: m[6] }, { x: 0, y: 0, z: 0, w: 1 }, true);
  }

  retune({ colliders = true, snap = false } = {}) {
    this.updateMass(snap);
    if (colliders) this.setColliders(this.P.colliders);
    this.drivetrain.updateInertia();
    if (snap) this.snapGeometry();
    else if (Math.abs(this.P.tire.width * 0.42 - this.wheelColW) > 1e-4) this.makeWheelColliders();
  }

  snapGeometry() {
    this.R = this.P.tire.radius;
    for (const ax of this.axles) { ax.droopY = ax.p.droopY; ax.k = ax.p.k; if (ax.ind) ax.kin = cornerKin(this.P, ax.p, this.P.tire.radius); }
    if (this.massTarget && this.massNow.some((x, i) => x !== this.massTarget[i])) { this.massNow = [...this.massTarget]; this.applyMass(); }
    if (Math.abs(this.R - this.wheelColR) > 1e-4 || Math.abs(this.P.tire.width * 0.42 - this.wheelColW) > 1e-4) this.makeWheelColliders();
  }

  morphGeometry(h) {
    const up = 0.15 * h, down = 0.05 * h;
    const R = this.P.tire.radius;
    if (this.R !== R) {
      this.R += Math.max(-down, Math.min(up, R - this.R));
      if (Math.abs(this.R - this.wheelColR) > 0.004 || this.R === R) this.makeWheelColliders();
    }
    for (const ax of this.axles) if (ax.droopY !== ax.p.droopY) ax.droopY += Math.max(-up, Math.min(down, ax.p.droopY - ax.droopY));
    const b = Math.min(1, h * 5);
    for (const ax of this.axles) if (ax.k !== ax.p.k) ax.k = Math.abs(ax.p.k - ax.k) < 50 ? ax.p.k : ax.k + (ax.p.k - ax.k) * b;
    const mt = this.massTarget, mn = this.massNow;
    if (mt && mn.some((x, i) => x !== mt[i])) {
      let close = true;
      for (let i = 0; i < 7; i++) { mn[i] += (mt[i] - mn[i]) * b; if (Math.abs(mt[i] - mn[i]) > 1e-3 * (1 + Math.abs(mt[i]))) close = false; }
      if (close) for (let i = 0; i < 7; i++) mn[i] = mt[i];
      this.applyMass();
    }
  }

  setDamage(mode) {
    this.damage = mode;
    this.crush.soft = mode !== 'off';
    this.loose.enabled = mode !== 'off';
    this.mech = mode === 'full';
    if (!this.mech) this.mendWheels();
  }

  mendWheels() { for (const w of this.wheels) w.toe = w.bend = w.strike = 0; this.air.mend(); }

  restOf(ax) { const p = ax.p; return Math.max(0, Math.min(p.travel * 0.9, this.P.bodyMass * G * axleShares(this.P)[ax.i] / 2 / p.k - p.preload)); }

  psiOf(w) { return w.gone ? 0 : w.psi; }

  wheelHit(w, over, n, at) {
    if (!this.mech || this.P.axles.length > 2) return;
    const s = Math.min(0.01, over), low = _v3.subVectors(w.hub, at).dot(this.up) > 0 ? 1 : -1;
    w.toe = Math.max(-0.15, Math.min(0.15, w.toe + w.side * n.z * s * 0.35));
    w.bend = Math.max(-0.13, Math.min(0.16, w.bend - n.x * w.side * low * s * 0.3));
    w.knock = Math.max(w.knock, over); w.struck = this.stepNo;
  }

  get pressure() { return (this.pressures[0] + this.pressures[1]) / 2; }
  setPressure(psi, axle) {
    const t = this.P.tire, lim = p => Math.max(t.minPressure, Math.min(t.maxPressure, p));
    if (axle === 0 || axle === 1) { this.pressures[axle] = lim(psi); return; }
    const d = psi - this.pressure;
    this.pressures = this.pressures.map(p => lim(p + d));
  }

  handbrakeLogic(raw, h) {
    const key = raw.handbrake > 0.5, prev = this._hbPrev > 0;
    this._hbPrev = key ? 1 : 0;
    if (this.hbMode === 'hold') { this.hbLatched = false; return raw.handbrake; }
    if (this.hbMode === 'toggle') { if (key && !prev) this.hbLatched = !this.hbLatched; return this.hbLatched ? 1 : 0; }
    if (key && !prev) { this._hbPress = 0; this._hbWas = this.hbLatched; }
    if (key) { this._hbPress += h; return 1; }
    if (prev) this.hbLatched = this._hbPress < 0.3 ? !this._hbWas : false;
    return this.hbLatched ? 1 : 0;
  }

  applyInput(raw, h) {
    const dt = this.drivetrain;
    const c = this.ctl;
    let throttle = raw.throttle, brake = raw.brake;
    if (dt.mode === 'auto') {
      const v = this.speed;
      if (this.arcadeAuto && dt.selector === 'R') { throttle = raw.brake; brake = raw.throttle; }
      if (this.arcadeAuto && Math.abs(v) < 0.8) {
        const wantR = raw.brake > 0.5 && raw.throttle < 0.05 && dt.selector !== 'R';
        const wantD = raw.throttle > 0.15 && raw.brake < 0.05 && dt.selector !== 'D';
        if (wantR || wantD) this.revTimer += h; else this.revTimer = 0;
        if (this.revTimer > 0.45) { dt.setSelector(wantR ? 'R' : 'D'); this.revTimer = 0; }
      } else this.revTimer = 0;
    }
    c.throttle = throttle;
    c.brake = brake;
    c.clutch = raw.clutch;
    c.handbrake = this.handbrakeLogic(raw, h);
    dt.burn = c.throttle > 0.55 && (c.brake > 0.55 || (this.hbMode === 'toggle' ? c.handbrake : raw.handbrake) > 0.5) && dt.running && !dt.cranking && Math.abs(this.speed) < (dt.burn ? 7 : 2.5);
    if (!dt.burn && c.brake > 0.05) c.throttle *= 1 - Math.min(1, 1.2 * (c.brake - 0.05)) * Math.max(0, Math.min(1, Math.abs(this.speed) - 1.6));
    this.senseMotion(h);
    this.applySteer(raw, h);
    c.steer = this.steerAngle;
    this.stability(h);
    c.cut = this.escCut;
    this.latG += (Math.abs(this.accel.dot(this.right)) / G - this.latG) * Math.min(1, h / 0.3);
    c.lat = this.latG;
  }

  senseMotion(h) {
    this.updateGripEstimate(h);
    const fa = this.steerAxle, ra = this.axles[this.nA - 1];
    this.pointVel(fa.A, _v); const tf = Math.atan2(_v.dot(this.right), Math.max(_v.dot(this.fwd), 2));
    this.pointVel(ra.A, _v); const tr = Math.atan2(_v.dot(this.right), Math.max(_v.dot(this.fwd), 2));
    const kf = Math.min(1, h / 0.05);
    this.travelF += (tf - this.travelF) * kf; this.travelR += (tr - this.travelR) * kf;
    let fl = 0, fr = 0;
    for (const w of this.wheels) { if (w.side < 0) fl += w.FnAvg; else fr += w.FnAvg; }
    if (fl + fr > 0.3 * this.totalMass * G) this.loadSide += ((fl - fr) / (fl + fr) - this.loadSide) * Math.min(1, h / 0.1);
    let lean = 0;
    if (fl * fr < 1) {
      _v.set(0, 0, 0);
      for (const w of this.wheels) if (w.FnAvg > 0) _v.addScaledVector(w.n, w.FnAvg);
      lean = _v.lengthSq() > 1 ? Math.acos(Math.max(-1, Math.min(1, _v.normalize().dot(this.up)))) : this.lean;
    }
    this.lean += (lean - this.lean) * Math.min(1, h / 0.05);
    const t = Math.max(0, Math.min(1, (this.lean - TIPPING[0]) / (TIPPING[1] - TIPPING[0])));
    this.letGo = t * t * (3 - 2 * t);
  }

  steerSpan(v, a = STEER_ASSIST[this.steerAssist]) {
    const maxA = this.P.steer.maxAngle;
    if (!a) return maxA;
    return Math.min(maxA, Math.atan(this.steerL * Math.min(a.k * this.gripG, (a.tip ?? Infinity) * this.tipG) * G / Math.max(v * v, 1e-3)) + a.c * this.gripSlip);
  }

  keyHands(key, fast, h, a) {
    const u = this.steerU, away = key !== 0 && (u === 0 || Math.sign(key) === Math.sign(u)) && Math.abs(key) > Math.abs(u);
    const quick = Math.max(0.75, Math.min(1.45, 17 / this.P.steer.ratio));
    const rate = away ? 2.2 + (a.up * quick - 2.2) * fast : a.back + 0.2 * (1 - fast);
    return u + Math.max(-rate * h, Math.min(rate * h, key - u));
  }

  applySteer(raw, h) {
    const P = this.P, maxA = P.steer.maxAngle, vx = this.speed, v = Math.abs(vx);
    const a = STEER_ASSIST[this.steerAssist];
    const analog = !!raw.analogSteer;
    const fast = Math.max(0, Math.min(1, (v - 4) / 10));
    const u = this.steerU = analog ? Math.max(-1, Math.min(1, raw.steer)) : this.keyHands(raw.steer, fast, h, a || HANDS_OFF);
    const span = a ? this.steerSpan(v, a) : analog ? maxA / (1 + Math.max(0, v - 8) / 30) : maxA;
    const shape = a && !analog ? 1 + (a.shape - 1) * fast : 1;
    const us = Math.sign(u) * Math.pow(Math.abs(u), shape);
    const on = Math.max(0, Math.min(1, (vx - 4) / 6)) * (1 - this.letGo);
    let target = us * (a && !a.follow ? Math.min(maxA, Math.max(span, on * (Math.sign(us) * this.travelF + a.c * this.gripSlip))) : span);
    let working = !analog && a && span < 0.995 * maxA && Math.abs(u) > 0.98;
    const out = Math.abs(this.travelR) / this.gripSlipR;
    this.wish += ((us * this.travelR < 0 ? Math.abs(us) * Math.max(this.ctl.throttle, this.ctl.handbrake) : 0) - this.wish) * Math.min(1, h / 0.15);
    this.room = 1 + this.wish * Math.max(0, Math.min(1.2, (a?.let ?? 0) * Math.min(maxA, this.stops.hi) / this.gripSlipR - 1));
    if (a && on > 0) {
      let ease = 1, tip = 0;
      if (a.roll && Math.abs(this.loadSide) > a.roll) {
        tip = Math.sign(this.loadSide);
        ease = 1 - on * 0.8 * Math.min(1, (Math.abs(this.loadSide) - a.roll) / (1 - a.roll));
        if (target * tip > 0) { target *= ease; working = true; }
      }
      const lim = Math.min(a.slip, this.tipSlip) * this.gripSlip;
      const bite = lim * (1 + ((a.bite ?? 1) - 1) * this.wish * Math.max(0, Math.min(1, 2 * out - 1)));
      if (a.follow) {
        const sr = out / this.room;
        let f = Math.max(0, Math.min(1, (sr - a.follow[0]) / (a.follow[1] - a.follow[0])));
        f = on * f * f * (3 - 2 * f);
        if (f > 0) {
          const with_ = us * this.travelR > 0;
          const say = with_ ? a.hold : Math.max(0, Math.min(1, (a.drift[1] - sr) / (a.drift[1] - a.drift[0])));
          const slide = this.travelF + a.damp * (this.travelR - this.travelF) + us * say * bite;
          target += f * (slide - target);
          if (f > 0.3) working = true;
        }
      }
      if (a.slip) {
        const l = bite + (1 - on) * maxA, lo = this.travelF - (tip < 0 ? l * ease : l), hi = this.travelF + (tip > 0 ? l * ease : l);
        if (target > hi) { target = hi; working = working || Math.abs(u) > 0.9; } else if (target < lo) { target = lo; working = working || Math.abs(u) > 0.9; }
      }
    }
    target -= this.holdCourse(a?.course && raw.steer === 0 && Math.abs(u) < 0.02 && vx > 4 ? a.course : 0, h);
    target = Math.max(-maxA, this.stops.lo, Math.min(maxA, this.stops.hi, target));
    this.steerLimited = working ? 0.25 : Math.max(0, this.steerLimited - h);
    const rate = P.steer.rate ?? 1.35 * 17 / P.steer.ratio;
    this.steerAngle += Math.max(-rate * h, Math.min(rate * h, target - this.steerAngle));
  }

  holdCourse(gain, h) {
    const turn = -this.angVel.dot(this.up);
    if (!gain || Math.abs(this.strayed) > 0.12) { this.straight = 0; this.strayed = 0; return 0; }
    if (this.straight < 0.25) { this.straight = Math.abs(turn) < 0.07 ? this.straight + h : 0; return 0; }
    this.strayed += turn * h;
    return Math.max(-0.02, Math.min(0.02, gain * this.strayed));
  }

  stability(h) {
    const S = STABILITY, T = this.escT, vx = this.speed;
    const on = this.esc && this.drivetrain.running ? Math.max(0, Math.min(1, (vx - S.from[0]) / (S.from[1] - S.from[0]))) * (1 - this.letGo) : 0;
    let cut = 1, tq = 0, side = 0;
    if (on > 0) {
      const sr = Math.abs(this.travelR) / this.gripSlipR / this.room;
      const sf = Math.abs(this.steerAngle + this.steerComp - this.travelF) / this.gripSlip;
      const cap = S.cap * this.P.brakes.front;
      const s = Math.max(sr, 0.75 * sf);
      cut = 1 - on * Math.max(0, Math.min(1, (s - S.cut[0]) / (S.cut[1] - S.cut[0])));
      if (sr > S.brake) { tq = Math.min(cap, S.gain * this.totalMass * (sr - S.brake)); side = this.travelR < 0 ? -1 : 1; }
      const ls = Math.abs(this.loadSide), r = Math.max(0, Math.min(1, (ls - S.roll[0]) / (S.roll[1] - S.roll[0])));
      if (r > 0) {
        cut = Math.min(cut, 1 - on * r);
        const tr = cap * r;
        if (tr > tq) { tq = tr; side = this.loadSide > 0 ? -1 : 1; }
      }
      tq *= on;
    }
    const k = Math.min(1, h / 0.04);
    for (const w of this.wheels) {
      const want = tq > 0 && w.axle.p.steered && w.side === side ? Math.min(tq, 0.6 * (w.co.mu || 0.7) * w.FnAvg * w.Re) : 0;
      T[w.i] += (want - T[w.i]) * k;
    }
    this.escCut += (cut - this.escCut) * Math.min(1, h / (cut < this.escCut ? 0.05 : 0.25));
    if (this.escCut < 0.9 || tq > 50) this.escActive = 0.3; else this.escActive = Math.max(0, this.escActive - h);
  }

  updateGripEstimate(h) {
    let mu = 0, n = 0, ap = 0, nf = 0, ar = 0, nr = 0, high = 0, surf = null, side = 1;
    for (const w of this.wheels) {
      if (!w.contact || !(w.Fn > 0) || !w.co.mu) continue;
      mu += w.co.mu; n++;
      high += _v.subVectors(this.com, w.P).dot(this.up);
      if (w.axle.p.steered) { surf = w.surf; side = w.co.side; }
      if (w.axle.p.steered) { ap += w.aPk || w.surf.aPeak; nf++; } else { ar += w.aPk || w.surf.aPeak; nr++; }
    }
    if (!n) return;
    const k = Math.min(1, h / 0.3);
    this.gripG += (0.80 * mu / n - this.gripG) * k;
    this.tipG = this.P.track / 2 / Math.max(0.2, high / n);
    if (surf) {
      const share = Math.min(1, (STEER_ASSIST.strong.tip * this.tipG) / (side * mu / n));
      this.tipSlip += (Math.min(1, Math.tan(Math.asin(share) / surf.C) / surf.B) - this.tipSlip) * k;
    }
    if (nf) this.gripSlip += (ap / nf - this.gripSlip) * k;
    if (nr) this.gripSlipR += (ar / nr - this.gripSlipR) * k;
  }

  readBody() {
    const b = this.body;
    const t = b.translation(), r = b.rotation(), lv = b.linvel(), av = b.angvel(), com = b.worldCom();
    this.pos.set(t.x, t.y, t.z);
    this.quat.set(r.x, r.y, r.z, r.w);
    this.vel.set(lv.x, lv.y, lv.z);
    this.angVel.set(av.x, av.y, av.z);
    this.com.set(com.x, com.y, com.z);
    this.right.copy(X).applyQuaternion(this.quat);
    this.up.copy(Y).applyQuaternion(this.quat);
    this.back.copy(Z).applyQuaternion(this.quat);
    this.fwd.copy(this.back).negate();
  }

  get rimMax() { return RIM_YIELD * (this.P.tire.fnRef ?? 5200); }

  hold(h) {
    const b = this.body, lim = (x, m) => x > m ? m : x < -m ? -m : x;
    if (!(this.pos.lengthSq() < 1e12 && this.vel.lengthSq() < 1e8 && this.angVel.lengthSq() < 1e8 && this.quat.lengthSq() > 0.5)) {
      this.saved++;
      const { p, q } = this.good;
      b.resetForces(true); b.resetTorques(true);
      b.setTranslation({ x: p.x, y: p.y + 0.3, z: p.z }, true); b.setRotation(q, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true);
      this.readBody(); this._lastVel.set(0, 0, 0); this._lastAng.set(0, 0, 0); this.accel.set(0, 0, 0); this.angAcc.set(0, 0, 0);
    }
    const w = this.angVel.length(), s = this.vel.length();
    if (w > MOST.spin) { this.angVel.multiplyScalar(MOST.spin / w); b.setAngvel(this.angVel, true); }
    if (s > MOST.speed) { this.vel.multiplyScalar(MOST.speed / s); b.setLinvel(this.vel, true); }
    let ok = true;
    for (const ax of this.axles) {
      if (ax.ind) continue;
      const top = ax.p.travel + 0.4;
      if (!(Math.abs(ax.c) < 9 && Math.abs(ax.phi) < 9 && Math.abs(ax.vz) < 1e4 && Math.abs(ax.Om) < 1e4)) { ax.c = 0.5 * ax.p.travel; ax.phi = 0; ax.vz = this.vel.dot(this.up); ax.Om = this.angVel.dot(this.back); ok = false; }
      const vu = this.vel.dot(this.up), om = this.angVel.dot(this.back);
      ax.vz = vu + lim(ax.vz - vu, MOST.axle); ax.Om = om + lim(ax.Om - om, MOST.roll);
      ax.c = Math.max(-0.3, Math.min(top, ax.c)); ax.phi = lim(ax.phi, MOST.lean);
    }
    for (const u of this.wheels) {
      if (!(Math.abs(u.ux) + Math.abs(u.uy) < 1e3)) { u.ux = u.uy = 0; ok = false; }
      if (!(Math.abs(u.spin) < 1e12)) u.spin = 0;
      if (!u.axle.ind) continue;
      const top = u.axle.p.travel + 0.4, vu = this.vel.dot(this.up);
      if (!(Math.abs(u.c) < 9 && Math.abs(u.vz) < 1e4)) { u.c = 0.5 * u.axle.p.travel; u.vz = vu; ok = false; }
      u.vz = vu + lim(u.vz - vu, MOST.axle); u.c = Math.max(-0.3, Math.min(top, u.c));
    }
    if (!this.drivetrain.hold(MOST.wheel)) ok = false;
    if (!ok) this.saved++;
    else if (this.stepNo % 60 === 0 && w < SAFE && this.up.y > 0.3) { const { p, q } = this.good; p.x = this.pos.x; p.y = this.pos.y; p.z = this.pos.z; q.x = this.quat.x; q.y = this.quat.y; q.z = this.quat.z; q.w = this.quat.w; }
  }

  bound() {
    const b = this.body, F = b.userForce(), T = b.userTorque(), I = this.P.bodyInertia;
    const f = Math.hypot(F.x, F.y, F.z), t = Math.hypot(T.x, T.y, T.z), fm = MOST.g * G * this.totalMass, tm = MOST.twist * Math.min(I[0], I[1], I[2]);
    if (f <= fm && t <= tm) return;
    b.resetForces(true); b.resetTorques(true);
    if (!(f < 1e12 && t < 1e12)) { this.saved++; return; }
    const kf = Math.min(1, fm / f), kt = Math.min(1, tm / Math.max(t, 1e-9));
    b.addForce({ x: F.x * kf, y: F.y * kf, z: F.z * kf }, true);
    b.addTorque({ x: T.x * kt, y: T.y * kt, z: T.z * kt }, true);
  }

  ownWeight(m, at, rate) {
    const w = this.angVel, a = this.angAcc, up = this.up, t = this._turn;
    const x = at.x - this.com.x, y = at.y - this.com.y, z = at.z - this.com.z, wr = w.x * x + w.y * y + w.z * z, ww = w.lengthSq();
    const ax = this.accel.x + a.y * z - a.z * y + w.x * wr - x * ww, ay = this.accel.y + a.z * x - a.x * z + w.y * wr - y * ww, az = this.accel.z + a.x * y - a.y * x + w.z * wr - z * ww;
    const f = m * Math.max(-300, Math.min(300, ax * up.x + ay * up.y + az * up.z + G * up.y)), c = -2 * m * rate;
    this.body.addForceAtPoint({ x: up.x * f + t.x * c, y: up.y * f + t.y * c, z: up.z * f + t.z * c }, at, true);
  }

  pointVel(p, out) {
    return out.subVectors(p, this.com).crossVectors(this.angVel, out).add(this.vel);
  }

  steerAngles(a = 0) {
    return ackermann(this.P, a, this.steerAngle + this.steerComp, this.steerL);
  }

  updateGeometry() {
    const P = this.P;
    for (const ax of this.axles) {
      const p = ax.p;
      if (ax.ind) {
        const wl = this.wheels[ax.i * 2], wr = this.wheels[ax.i * 2 + 1];
        ax.c = (wl.c + wr.c) / 2; ax.phi = (wr.c - wl.c) / P.track;
      }
      ax.A.set(0, ax.droopY + ax.c, p.z).applyQuaternion(this.quat).add(this.pos);
      _q.setFromAxisAngle(Z, ax.ind ? 0 : ax.phi);
      ax.q.copy(this.quat).multiply(_q);
      ax.steer = p.steered ? this.steerAngles(ax.i) : null;
    }
    for (const w of this.wheels) {
      const ax = w.axle;
      if (ax.ind) { this.cornerGeometry(w); continue; }
      w.steer = (ax.p.steered ? (w.side < 0 ? ax.steer[0] : ax.steer[1]) : 0) + w.toe + Math.sign(ax.p.z) * -(ax.p.rollSteer || 0) * ax.phi;
      w.hub.set(w.side * P.track / 2, 0, 0).applyQuaternion(ax.q).add(ax.A);
      _q.setFromAxisAngle(Y, -w.steer);
      w.q.copy(ax.q).multiply(_q);
      if (w.bend) w.q.multiply(_q.setFromAxisAngle(Z, -w.side * w.bend));
      w.spinAxis.copy(X).applyQuaternion(w.q);
      w.up.copy(Y).applyQuaternion(w.q);
      w.fwd.copy(Z).applyQuaternion(w.q).negate();
      if (w.sideCollider) {
        const ap = ax.p;
        _q2.setFromAxisAngle(Z, ax.phi);
        _v.set(w.side * P.track / 2, 0, 0).applyQuaternion(_q2);
        _v.y += ax.droopY + ax.c; _v.z += ap.z;
        w.sideCollider.setTranslationWrtParent({ x: _v.x, y: _v.y, z: _v.z });
        _q2.multiply(_q.setFromAxisAngle(Y, -w.steer)).multiply(_q.setFromAxisAngle(Z, -Math.PI / 2));
        w.sideCollider.setRotationWrtParent({ x: _q2.x, y: _q2.y, z: _q2.z, w: _q2.w });
      }
    }
  }

  cornerGeometry(w) {
    const ax = w.axle, p = ax.p, k = ax.kin, dc = w.c - k.c0;
    w.camber = k.g * dc + w.bend;
    w.out = k.hubOut * dc;
    w.steer = (p.steered ? (w.side < 0 ? ax.steer[0] : ax.steer[1]) : 0) + w.toe;
    _v.set(w.side * (this.P.track / 2 + w.out), ax.droopY + w.c, p.z);
    w.hub.copy(_v).applyQuaternion(this.quat).add(this.pos);
    _q2.setFromAxisAngle(Z, -w.side * w.camber);
    _q2.multiply(_q.setFromAxisAngle(Y, -w.steer));
    w.q.copy(this.quat).multiply(_q2);
    w.spinAxis.copy(X).applyQuaternion(w.q);
    w.up.copy(Y).applyQuaternion(w.q);
    w.fwd.copy(Z).applyQuaternion(w.q).negate();
    if (w.sideCollider) {
      w.sideCollider.setTranslationWrtParent({ x: _v.x, y: _v.y, z: _v.z });
      _q2.multiply(_q.setFromAxisAngle(Z, -Math.PI / 2));
      w.sideCollider.setRotationWrtParent({ x: _q2.x, y: _q2.y, z: _q2.z, w: _q2.w });
    }
  }

  step(h, raw) {
    const P = this.P, dt = this.drivetrain, T = P.tire, b = this.body;
    this.time += h;
    this.dt = h;
    this.stepNo++;
    this.morphGeometry(h);
    this.readBody();
    this.hold(h);
    this.hits.begin(h);
    this.accel.subVectors(this.vel, this._lastVel).divideScalar(h);
    this._lastVel.copy(this.vel);
    this.angAcc.subVectors(this.angVel, this._lastAng).divideScalar(h);
    this._lastAng.copy(this.angVel);
    this.speed = this.vel.dot(this.fwd);
    if (raw) this.applyInput(raw, h);
    const c = this.ctl;
    dt.control(h, c, this.speed);

    const up = this.up, turn = this._turn.crossVectors(this.angVel, up);
    const gU = -G * up.y;

    for (const ax of this.axles) {
      const p = ax.p;
      if (ax.ind) {
        for (let s = 0; s < 2; s++) {
          const w = this.wheels[ax.i * 2 + s];
          _v2.set(w.side * (P.track / 2 + w.out), ax.droopY + w.c, p.z).applyQuaternion(this.quat).add(this.pos);
          this.pointVel(_v2, _v);
          w.vMountU = _v.dot(up);
          w.turnU = _v.dot(turn);
          w.accS = 0; w.accD = 0;
        }
        continue;
      }
      ax.mount.set(0, ax.droopY + ax.c, p.z).applyQuaternion(this.quat).add(this.pos);
      this.pointVel(ax.mount, _v);
      ax.vMountU = _v.dot(up);
      ax.turnU = _v.dot(turn);
      ax.rollRateBody = this.angVel.dot(this.back);
      ax.accS[0] = ax.accS[1] = 0; ax.accD[0] = ax.accD[1] = 0; ax.accArb = 0;
    }
    this.stops.refresh();
    this.updateGeometry();

    this.air.fill(h);
    const soak = 1 - Math.exp(-h / 0.03), ks = T.kScale ?? 1;
    for (const w of this.wheels) {
      const psi = w.psi, side = w.Fn > 0 && !w.gone ? w.Fy / ((80000 + 4500 * psi) * (1 - 0.5 * w.limp) * ks) : 0;
      w.give += (Math.max(-0.07, Math.min(0.07, side)) - w.give) * soak;
      this.contact.cast(w);
      tireCoefs(T, psi, w.surf, w.co, this.hydro && this.hydro.depth[w.i] > 0.03 ? 1 : this.wet);
      w.ct = w.gone ? 5000 : tireRadialDamping(T, psi, dt.w[2 + w.i] * w.R);
      this.air.grip(w);
      if (this.chains && !w.gone) chainGrip(w.co, w.surf, this.wet, SURFACES);
      if (w.muRatio !== 1) w.co.mu *= w.muRatio;
      if (w.crrRatio !== 1) w.co.crr *= w.crrRatio;
      w.Re = w.R - Math.max(0, w.pen) * 0.33;
      if (w.contact) {
        const n = w.n;
        w.fc.copy(w.fwd).addScaledVector(n, -n.dot(w.fwd)).normalize();
        w.sc.crossVectors(w.fc, n);
        this.pointVel(w.P, _v);
        w.vcx = _v.dot(w.fc);
        w.vcy = _v.dot(w.sc);
      } else { w.vcx = w.vcy = 0; }
      this.pointVel(w.hub, _v);
      w.vHubPerp.copy(_v).addScaledVector(up, -_v.dot(up));
      w.nLocal.copy(w.n).applyQuaternion(_q2.copy(this.quat).invert());
      w.accF.set(0, 0, 0);
      w.FnAvg = 0;
    }
    this.gear.detect(h);
    this.crush.detect();
    b.resetForces(true);
    b.resetTorques(true);
    this.hydro?.step(h);

    const S = this.substeps, hs = h / S, rimMax = this.rimMax;
    const burn = dt.burn, hbT = burn ? 0 : c.handbrake * P.brakes.handbrake;
    const holdT = c.handbrake > 0.5 && !burn ? P.brakes.handbrakeHold * Math.max(0, Math.min(1, 2 - Math.abs(this.speed))) : 0;
    const nW = this.nW, wetK = 1 - 0.35 * (this.hydro?.wetBrakes || 0);
    for (let i = 0; i < nW; i++) {
      const w = this.wheels[i];
      let f = this.absFactor[i];
      const vx = Math.abs(w.vcx);
      const slip = vx > 0.5 ? (dt.w[2 + i] * w.Re - w.vcx) / vx * Math.sign(w.vcx) : 0;
      if (this.abs && c.brake > 0.05 && vx > 1.8 && w.Fn > 0 && slip < -0.16) { f = Math.max(0.05, f - 9 * h); this.absActive = 0.15; }
      else f = Math.min(1, f + 3.5 * h);
      this.absFactor[i] = f;
      this.brakeT[i] = burn ? (dt.isDriven(i >> 1) ? 0 : P.brakes.front) : c.brake * f * wetK * (w.axle.front ? P.brakes.front : P.brakes.rear);
    }
    this.absActive = Math.max(0, this.absActive - h);
    for (let i = 0; i < nW; i++) {
      const w = this.wheels[i];
      let T = this.tcT[i];
      if (this.tc && !burn && c.throttle > 0.05 && dt.running) {
        const surfV = dt.w[2 + i] * w.Re;
        const ref = w.contact && w.Fn > 0 ? w.vcx : this.speed;
        const excess = Math.sign(surfV) === Math.sign(ref) || Math.abs(ref) < 0.05 ? Math.abs(surfV) - Math.abs(ref) : Math.abs(surfV) + Math.abs(ref);
        const thr = 0.7 + 0.12 * Math.abs(ref);
        const tMax = 2400 * Math.max(1, P.brakes.front / 2700) * Math.max(0.15, Math.min(1, 1 - (Math.abs(this.speed) - 8) / 12));
        if (excess > thr) { T = Math.min(tMax, T + h * 9000 * (excess - thr) + h * 600); this.tcActive = 0.3; }
        else T = Math.max(0, T - h * (excess < thr * 0.5 ? 9000 : 3000));
      } else T = Math.max(0, T - h * 8000);
      this.tcT[i] = T;
      this.brakeT[i] = Math.max(this.brakeT[i], T, this.escT[i]);
    }
    this.tcActive = Math.max(0, this.tcActive - h);
    for (let i = 0; i < nW; i++) this.brakeT[i] += this.stops.rub[i];
    const tp = this._tp, w0 = this.w0, twist = this.twist.fill(0);
    tp.fill(0);
    for (let i = 0; i < nW; i++) w0[i] = dt.w[2 + i];
    let engA = 0;

    for (let k = 0; k < S; k++) {
      for (const w of this.wheels) {
        this.hubPenDot(w);
        if (w.contact && (w.F0 > 0 || w.pen > 0)) {
          const air = Math.max(0, w.F0 + w.kEff * (w.pen - w.pen0)), x = Math.max(0, w.pen - w.stop);
          const el = w.stopK * x, kept = air * Math.max(0, w.pen) / 2.5 + 0.5 * el * x, s = kept > w.tank + SPARE ? (w.tank + SPARE) / kept : 1;
          let Fn = s * air * (1 + Math.max(-T.lossOut, Math.min(T.lossIn, T.loss * w.penDot))) + w.ct * w.penDot;
          if (x > 0) {
            if (x > w.strike && s > 0.5) w.strike = x;
            Fn += w.penDot > 0 ? s * el + 8000 * w.penDot : RIM_GIVE_BACK * s * el;
          }
          w.Fn = Math.max(0, Math.min(rimMax, Fn));
          w.tank = Math.max(0, Math.min(kept, w.tank + (s * (air + el) * w.penDot + SEEP) * hs));
        } else { w.Fn = 0; w.tank = 0; }
      }
      for (let i = 0; i < nW; i++) {
        const w = this.wheels[i];
        const om = dt.w[2 + i];
        if (w.Fn > 0) {
          const vsx = om * w.Re - w.vcx;
          tireForces(w, w.Fn, vsx, -w.vcy, Math.hypot(w.vcx, w.vcy), w.surf, w.co);
        } else { w.Fx = 0; w.Fy = 0; }
        this.tireT[i] = -w.Fx * w.Re;
        if (!w.axle.ind) twist[i] += w.Fx * w.Re;
        this.rrT[i] = (w.Fn > 0 ? w.co.crr * w.Fn * w.Re : 0) + dt.layout.loss * Math.abs(dt.wheelDrive[i]) + (T.hubDrag ?? 2.5) + (T.hubDragV ? T.hubDragV * Math.abs(om) : 0);
      }
      dt.substep(hs, this.tireT, this.rrT, this.brakeT, hbT, holdT);
      for (let a = 0; a < this.nA; a++) tp[a] += dt.propTorque[a];
      engA += dt.engineAlpha;
      for (let i = 0; i < nW; i++) {
        const w = this.wheels[i];
        if (w.Fn > 0) {
          const vsx = dt.w[2 + i] * w.Re - w.vcx;
          tireRelax(w, hs, vsx, -w.vcy, Math.abs(w.vcx), w.surf, w.co);
          w.slipVel = Math.hypot(vsx, w.vcy);
        } else {
          const d = Math.exp(-hs * 30);
          w.ux *= d; w.uy *= d; w.slipVel = 0;
        }
      }
      this.gear.forces(hs);
      this.stops.forces();
      for (const ax of this.axles) { if (ax.ind) this.cornerSubstep(ax, hs, gU); else this.axleSubstep(ax, hs, gU, dt.propTorque[ax.i]); }
      for (const w of this.wheels) {
        this.hubPenDot(w);
        if (w.contact) w.pen += hs * w.penDot;
      }
      this.gear.advance(hs);
    }

    const inv = 1 / S, spinI = P.tire.inertia / h, react = _v3.set(0, 0, 0);
    for (const w of this.wheels) {
      w.accF.multiplyScalar(inv);
      w.FnAvg *= inv;
      react.addScaledVector(w.spinAxis, twist[w.i] * inv + (dt.w[2 + w.i] - w0[w.i]) * spinI);
      b.addForceAtPoint(w.accF, w.axle.ind ? w.P : w.hub, true);
      if (w.FnAvg > 0 && w.collider) {
        const on = w.collider.parent();
        _v.copy(w.n).multiplyScalar(-w.FnAvg).addScaledVector(w.fc, -w.Fx).addScaledVector(w.sc, -w.Fy);
        if (!on) this.crush.onStill?.(w.collider, _v.x, _v.y, _v.z, w.P);
        else if (on.isDynamic()) on.applyImpulseAtPoint(_v.multiplyScalar(h), w.P, true);
      }
    }
    for (const ax of this.axles) {
      const p = ax.p;
      if (ax.ind) {
        for (let s = 0; s < 2; s++) {
          const w = this.wheels[ax.i * 2 + s];
          _v.copy(up).multiplyScalar((w.accS + w.accD) * inv);
          b.addForceAtPoint(_v, w.hub, true);
          this.ownWeight(p.mass / 2, w.hub, w.vz - w.vMountU);
        }
        continue;
      }
      for (let s = 0; s < 2; s++) {
        const side = s === 0 ? -1 : 1;
        _v2.set(side * p.springTrack / 2, ax.droopY + ax.c, p.z).applyQuaternion(this.quat).add(this.pos);
        _v.copy(up).multiplyScalar(ax.accS[s] * inv);
        b.addForceAtPoint(_v, _v2, true);
        _v2.set(side * p.damperTrack / 2, ax.droopY + ax.c, p.z).applyQuaternion(this.quat).add(this.pos);
        _v.copy(up).multiplyScalar(ax.accD[s] * inv);
        b.addForceAtPoint(_v, _v2, true);
      }
      this.ownWeight(p.mass, ax.A, ax.vz - ax.vMountU);
    }
    let rollT = 0;
    for (const ax of this.axles) if (!ax.ind) rollT -= ax.accArb * inv;
    let crank = P.engine.inertia * engA;
    for (let a = 0; a < this.nA; a++) crank += tp[a];
    rollT -= crank * inv;
    for (const ax of this.axles) if (ax.ind) rollT += tp[ax.i] * inv;
    b.addTorque(react.addScaledVector(this.back, rollT), true);
    this.gear.apply(h, inv);
    this.stops.apply(inv);
    this.crush.apply(h);
    _v.copy(this.vel);
    if (this.wind) { _v.sub(this.wind); const side = _v.dot(this.right); _v.addScaledVector(this.right, side * 0.9); }
    const v2 = _v.lengthSq();
    if (v2 > 0.01) {
      _v.multiplyScalar(-0.5 * P.aero.rho * P.aero.cdA * Math.sqrt(v2));
      b.addForce(_v, true);
    }
    this.bound();

    for (let i = 0; i < nW; i++) {
      const w = this.wheels[i];
      w.spin += dt.w[2 + i] * h;
      w.slipX = w.Fn > 0 ? dt.w[2 + i] * w.Re - w.vcx : 0;
      w.roll = (w.roll + dt.w[2 + i] * w.Re * h) % 6720;
    }
    this.air.wear(h);
    this.steerCompliance(h);
    this.hits.end(h);
    this.loose.step(h);
    this.soil.wet = this.wet;
    if (this.stepNo % 4 === 0 && (this.crush.n || this.gear.n)) this.plough(4 * h);
    if (!this.guest) this.soil.step(h);
    if (this.mech && this.loose.shock > 42 && this.crush.lattice?.bent && dt.running && nW < 5) { dt.stopEngine(); dt.stalled = dt.crashed = true; dt.cough = 1.4; this.loose.say('stall', null, this.pos); }
  }

  plough(t) {
    const dig = (P, fn, vx, vy, vz, into, r) => {
      const s = Math.hypot(vx, vz);
      if (fn < 400 || s < 0.25 && into < 0.6) return;
      const g = this.surfaceAt(null, P)?.soil;
      if (!g || g.id === HARD) return;
      const wet = this.wet, at = p => p[0] + (p[1] - p[0]) * wet, sink = at(g.z0) * Math.pow(fn / (3.14 * r * r * 57e3), 1 / at(g.n));
      this.soil.scrape(P, vx, vy, vz, t, r, Math.min(0.14, 0.004 + sink * (1 + Math.min(1.5, s * 0.6)) + 0.012 * Math.min(4, into)), g.id);
    };
    for (let i = 0; i < this.crush.n; i++) { const c = this.crush.hits[i]; if (c.mat === 'soft' && !c.other && !c.box.zone.wheel) dig(c.P, c.fn, c.vx, c.vy, c.vz, c.vn, 0.1); }
    this.gear.touches((P, c) => { if (c.mat === 'soft' && !c.other) dig(P, c.fn, c.vB.x, c.vB.y, c.vB.z, 0, Math.max(0.06, c.part.r)); });
  }

  steerCompliance(h) {
    const S = this.P.steer;
    if (!S.stiffness) { this.steerComp = 0; return; }
    let M = 0;
    for (const w of this.wheels) {
      if (!w.axle.p.steered || w.Fn <= 0) continue;
      const tp = S.pneuTrail * Math.max(0, 1 - w.slipNorm);
      M += w.Fy * (S.casterTrail + tp);
    }
    const target = Math.max(-0.06, Math.min(0.06, -M / S.stiffness));
    this.steerComp += (target - this.steerComp) * Math.min(1, h * 60);
  }

  hubPenDot(w) {
    const ax = w.axle;
    const vU = ax.ind ? w.vz : ax.vz + w.side * (this.P.track / 2) * Math.cos(ax.phi) * ax.Om;
    const n = w.n, up = this.up;
    const v = w.vHubPerp;
    w.penDot = -((v.x + up.x * vU) * n.x + (v.y + up.y * vU) * n.y + (v.z + up.z * vU) * n.z);
  }

  springForce(p, x, xd, k = p.k) {
    let F = Math.max(0, k * (x + p.preload));
    const ss = p.stopScale ?? 1;
    const oil = x - (p.travel - p.stopZone);
    if (oil > 0 && xd > 0) { const q = Math.min(1, oil / p.stopZone); F += Math.min(p.stopDamp * q * (0.35 + 0.65 * q) * xd, p.stopMax) * ss; }
    const bs = x - (p.travel - 0.05);
    if (bs > 0) {
      const el = (220000 * bs + 8e6 * bs * bs) * ss;
      F += xd > 0 ? el : el * (p.stopReturn + (1 - p.stopReturn) * Math.max(0, 1 + xd / 0.25));
    }
    if (x > p.travel) F += 3e6 * ss * (x - p.travel) + (xd > 0 ? 25000 * ss * xd : 0);
    if (x < 0) F += 1.6e6 * ss * x + (xd < 0 ? 12000 * ss * xd : 0);
    return F;
  }

  damperForce(p, xd) {
    const cd = xd > 0 ? p.bump : p.rebound;
    const v = Math.abs(xd), knee = p.damperKnee;
    const Fd = v < knee ? cd * v : cd * (knee + (xd > 0 ? p.damperHigh : p.reboundHigh) * (v - knee));
    return xd > 0 ? Fd : -Fd;
  }

  axleSubstep(ax, hs, gU, propT) {
    const p = ax.p, up = this.up;
    const wl = this.wheels[ax.i * 2], wr = this.wheels[ax.i * 2 + 1];
    let FuL = 0, FuR = 0, tyreRoll = 0;
    const back = this.back;
    for (const w of [wl, wr]) {
      const Fn = w.Fn, Fx = w.Fx, Fy = w.Fy;
      _v.copy(w.n).multiplyScalar(Fn).addScaledVector(w.fc, Fx).addScaledVector(w.sc, Fy);
      _v2.subVectors(w.P, ax.A);
      _v3.crossVectors(_v2, _v);
      tyreRoll += _v3.dot(back);
      const fu = _v.dot(up);
      _v.addScaledVector(up, -fu);
      w.accF.add(_v);
      w.FnAvg += Fn;
      if (w === wl) FuL = fu; else FuR = fu;
    }
    const s2 = p.springTrack / 2, t2 = this.P.track / 2;
    const sn = Math.sin(ax.phi), cs = Math.cos(ax.phi);
    const cd = ax.vz - ax.vMountU;
    const pd = ax.Om - ax.rollRateBody;
    const SL = this.springForce(p, ax.c - s2 * sn, cd - s2 * cs * pd, ax.k);
    const SR = this.springForce(p, ax.c + s2 * sn, cd + s2 * cs * pd, ax.k);
    const d2 = p.damperTrack / 2;
    const DL = this.damperForce(p, cd - d2 * cs * pd);
    const DR = this.damperForce(p, cd + d2 * cs * pd);
    const arb = -p.arb * ax.phi;
    const heave = (FuL + FuR + ax.gFu + (ax.hFu || 0) - SL - SR - DL - DR) / p.mass + gU + ax.turnU;
    const roll = (tyreRoll + ax.gM - (SR - SL) * s2 * cs - (DR - DL) * d2 * cs + arb + propT) / p.rollInertia;
    ax.vz += hs * heave;
    ax.Om += hs * roll;
    ax.c += hs * (ax.vz - ax.vMountU);
    ax.phi += hs * (ax.Om - ax.rollRateBody);
    ax.S[0] = SL + DL; ax.S[1] = SR + DR;
    ax.accS[0] += SL; ax.accS[1] += SR;
    ax.accD[0] += DL; ax.accD[1] += DR;
    ax.accArb += arb;
  }

  cornerSubstep(ax, hs, gU) {
    const p = ax.p, up = this.up, right = this.right, q = ax.kin.q;
    const wl = this.wheels[ax.i * 2], wr = this.wheels[ax.i * 2 + 1];
    for (const w of [wl, wr]) {
      _v.copy(w.n).multiplyScalar(w.Fn).addScaledVector(w.fc, w.Fx).addScaledVector(w.sc, w.Fy);
      const Qc = _v.dot(up) + w.side * q * _v.dot(right);
      _v.addScaledVector(up, -Qc);
      w.accF.add(_v);
      w.FnAvg += w.Fn;
      w.Qc = Qc;
    }
    const bar = p.arb * (wl.c - wr.c);
    const m = p.mass / 2;
    for (const w of [wl, wr]) {
      const cd = w.vz - w.vMountU;
      const S = this.springForce(p, w.c, cd, ax.k) + (w === wl ? bar : -bar);
      const D = this.damperForce(p, cd);
      w.vz += hs * ((w.Qc + (w.hFu || 0) - S - D) / m + gU + w.turnU);
      w.c += hs * (w.vz - w.vMountU);
      w.accS += S; w.accD += D;
    }
  }

  shift(dx, dz) {
    const b = this.body, t = b.translation();
    b.setTranslation({ x: t.x - dx, y: t.y, z: t.z - dz }, false);
    this.good.p.x -= dx; this.good.p.z -= dz;
    for (const w of this.wheels) for (const v of [w.hub, w.P]) { v.x -= dx; v.z -= dz; }
    for (const ax of this.axles) for (const v of [ax.A, ax.mount]) { v.x -= dx; v.z -= dz; }
    this.loose.shift(dx, dz);
    this.readBody();
  }

  get hurt() { return this.shots.n > 0 || !!this.crush.lattice?.bent || this.loose.parts.some(p => p.state) || this.loose.panes.some(g => g.level > 0) || this.wheels.some(w => w.hole || w.toe || w.bend); }

  repair() { this.crush.reset(); this.loose.reset(); this.shots.clear(); this.drivetrain.wrecked = false; this.mendWheels(); }

  reset(position, yaw, rot = null, keep = false) {
    const b = this.body;
    const q = rot || new THREE.Quaternion().setFromAxisAngle(Y, yaw);
    b.setTranslation(position, true);
    b.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    for (const ax of this.axles) { ax.vz = 0; ax.Om = 0; ax.phi = 0; ax.c = this.restOf(ax); }
    for (const w of this.wheels) { w.ux = w.uy = 0; w.vz = 0; w.sink = w.calm = w.slipX = 0; w.c = w.axle.c; }
    this.good.p = { x: position.x, y: position.y, z: position.z }; this.good.q = { x: q.x, y: q.y, z: q.z, w: q.w };
    this.gear.reset();
    this.stops.reset();
    if (!keep) this.repair();
    this.crush.still();
    this.loose.still();
    this.hits.reset();
    this.hydro?.reset();
    const d = this.drivetrain;
    for (let i = 1; i < d.nB; i++) d.w[i] = 0;
    d.lockup = 0;
    if (d.running) d.startGrace = Math.max(d.startGrace, 0.6);
    this.snapGeometry();
    this.readBody();
    this._lastVel.set(0, 0, 0); this._lastAng.set(0, 0, 0); this.accel.set(0, 0, 0); this.angAcc.set(0, 0, 0);
    this.updateGeometry();
  }

  yaw() {
    return Math.atan2(-this.fwd.x, -this.fwd.z);
  }
}
