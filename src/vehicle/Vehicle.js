import * as THREE from 'three';
import { Drivetrain } from './drivetrain.js';
import { SURFACES, tireCoefs, tireForces, tireRelax, tireRadialStiffness, tireRadialDamping, sinkRate, TIRE_FAN, TIRE_ROWS, TIRE_ROW_OFFSET, TIRE_SUB, TIRE_BELT } from './tire.js';
import { axleShares, steerRefLength, ackermann, cornerKin } from './suspension.js';
import { Gear } from './gear.js';
import { TyreStops } from './tyreRoom.js';
import { Crush, zoneOf, coreBox } from './crush.js';
import { Loose } from './loose.js';
import { Hits } from './hits.js';
import { Hydro } from './hydro.js';

const V3 = THREE.Vector3;
const G = 9.81;
const FAN = TIRE_FAN, NF = TIRE_FAN.length;

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new V3(), _v2 = new V3(), _v3 = new V3();
const X = new V3(1, 0, 0), Y = new V3(0, 1, 0), Z = new V3(0, 0, 1);

const GROUND_BIT = 0x0001, WHEEL_BIT = 0x0002;
const RIM_GIVE_BACK = 0.15;
export const GROUP_GROUND = (GROUND_BIT << 16) | 0xffff;
const GROUP_WHEEL_SIDE = (WHEEL_BIT << 16) | (0xffff & ~GROUND_BIT);

export const STEER_ASSIST = {
  strong: { k: 1.2, c: 0.75, up: 3.0, back: 4.2, shape: 1.35, slip: 0.95, follow: [0.75, 1.5], damp: 0.6, drift: [1.5, 2.8], hold: 0.45, roll: 0.76 },
  light: { k: 1.6, c: 0.8, up: 2.8, back: 4.0, shape: 1, slip: 0, follow: null, roll: 0 },
};
const HANDS_OFF = { up: 2.6, back: 3.8 };

export const STABILITY = { cut: [1.6, 2.6], brake: 1.7, gain: 1.4, cap: 0.6, roll: [0.86, 0.97], from: [6, 12] };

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

    const unsprung = P.axles.reduce((s, a) => s + a.mass, 0);
    this.totalMass = P.bodyMass + unsprung;
    const pos = opts.position || { x: 0, y: 1, z: 0 };
    const rot = new THREE.Quaternion().setFromAxisAngle(Y, opts.yaw || 0);
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w })
      .setAdditionalMassProperties(this.totalMass, { x: P.com[0], y: P.com[1], z: P.com[2] },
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
    this.setColliders(P.colliders);

    this.drivetrain = new Drivetrain(P);
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });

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
        rayPen: new Float32Array(TIRE_ROWS.length * NF).fill(-1), rayT: new Float64Array(TIRE_ROWS.length * NF),
        rayN: new Float64Array(TIRE_ROWS.length * NF), rayCol: new Array(TIRE_ROWS.length * NF).fill(null),
        raySurfs: new Array(TIRE_ROWS.length * NF).fill(SURFACES.dirt), raySurfAt: new Int32Array(TIRE_ROWS.length * NF).fill(-1),
        F0: 0, kEff: 0, pen0: 0, muRatio: 1, crrRatio: 1, ct: 0,
        sink: 0, dug: 0, ground: false,
        c: ax.c, vz: 0, vMountU: 0, accS: 0, accD: 0, Qc: 0, camber: 0, out: 0, flat: 0, toe: 0, bend: 0, strike: 0,
      });
    }

    world.forEachCollider(c => {
      if (c.shape.type === RAPIER.ShapeType.HeightField) c.setCollisionGroups(GROUP_GROUND);
    });
    this.makeWheelColliders();
    this.gear = new Gear(this);
    this.stops = new TyreStops(this);
    this.hits = new Hits(this);
    this.hydro = opts.water ? new Hydro(this, opts.water) : null;

    this.ctl = { throttle: 0, brake: 0, steer: 0, clutch: 0, handbrake: 0, cut: 1, lat: 0 };
    this.steerAngle = 0;
    this.steerComp = 0;
    this.revTimer = 0;
    this.gripG = 0.63; this.gripSlip = 0.16; this.gripSlipR = 0.16;
    this.steerAssist = 'strong';
    this.steerU = 0;
    this.travelF = 0; this.travelR = 0;
    this.loadSide = 0;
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

    this.pos = new V3(); this.quat = new THREE.Quaternion(); this.vel = new V3(); this.angVel = new V3(); this.com = new V3();
    this.right = new V3(); this.up = new V3(); this.back = new V3(); this.fwd = new V3();
    this.accel = new V3(); this._lastVel = new V3();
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
      return world.createCollider(core ? box(core) : box(b).setSensor(true), this.body);
    });
    this.crush.setBoxes(list.map((box, i) => ({ i, box, zone: zones[i] })), [...list.filter((b, i) => zones[i].frame), ...(this.P.frame || [])]);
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
    this.massTarget = [P.axles.reduce((s, a) => s + a.mass, P.bodyMass), ...P.com, ...P.bodyInertia];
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

  mendWheels() { for (const w of this.wheels) w.flat = w.toe = w.bend = w.strike = 0; }

  psiOf(w) { return w.flat ? 3 : this.pressures[w.axle.front ? 0 : 1]; }

  burst(w) {
    if (w.flat || !this.mech || this.crush.lattice === null) return;
    w.flat = 1;
    this.loose.say('burst', null, w.P, w.i);
  }

  wheelHit(w, over, n, at) {
    if (!this.mech || this.P.axles.length > 2) return;
    const s = Math.min(0.01, over), low = _v3.subVectors(w.hub, at).dot(this.up) > 0 ? 1 : -1;
    w.toe = Math.max(-0.15, Math.min(0.15, w.toe + w.side * n.z * s * 0.35));
    w.bend = Math.max(-0.13, Math.min(0.16, w.bend - n.x * w.side * low * s * 0.3));
    if (over > 0.055) this.burst(w);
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
        const wantD = raw.throttle > 0.5 && raw.brake < 0.05 && dt.selector !== 'D';
        if (wantR || wantD) this.revTimer += h; else this.revTimer = 0;
        if (this.revTimer > 0.45) { dt.setSelector(wantR ? 'R' : 'D'); this.revTimer = 0; }
      } else this.revTimer = 0;
    }
    c.throttle = throttle;
    c.brake = brake;
    c.clutch = raw.clutch;
    c.handbrake = this.handbrakeLogic(raw, h);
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
  }

  steerSpan(v, a = STEER_ASSIST[this.steerAssist]) {
    const maxA = this.P.steer.maxAngle;
    if (!a) return maxA;
    return Math.min(maxA, Math.atan(this.steerL * a.k * this.gripG * G / Math.max(v * v, 1e-3)) + a.c * this.gripSlip);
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
    let target = us * span;
    let working = !analog && a && span < 0.995 * maxA && Math.abs(u) > 0.98;
    const on = Math.max(0, Math.min(1, (vx - 4) / 6));
    if (a && on > 0) {
      let ease = 1, tip = 0;
      if (a.roll && Math.abs(this.loadSide) > a.roll) {
        tip = Math.sign(this.loadSide);
        ease = 1 - on * 0.8 * Math.min(1, (Math.abs(this.loadSide) - a.roll) / (1 - a.roll));
        if (target * tip > 0) { target *= ease; working = true; }
      }
      const lim = a.slip * this.gripSlip;
      if (a.follow) {
        const sr = Math.abs(this.travelR) / this.gripSlipR;
        let f = Math.max(0, Math.min(1, (sr - a.follow[0]) / (a.follow[1] - a.follow[0])));
        f = on * f * f * (3 - 2 * f);
        if (f > 0) {
          const with_ = us * this.travelR > 0;
          const say = with_ ? a.hold : Math.max(0, Math.min(1, (a.drift[1] - sr) / (a.drift[1] - a.drift[0])));
          const slide = this.travelF + a.damp * (this.travelR - this.travelF) + us * say * lim;
          target += f * (slide - target);
          if (f > 0.3) working = true;
        }
      }
      if (a.slip) {
        const l = lim + (1 - on) * maxA, lo = this.travelF - (tip < 0 ? l * ease : l), hi = this.travelF + (tip > 0 ? l * ease : l);
        if (target > hi) { target = hi; working = working || Math.abs(u) > 0.9; } else if (target < lo) { target = lo; working = working || Math.abs(u) > 0.9; }
      }
    }
    target = Math.max(-maxA, this.stops.lo, Math.min(maxA, this.stops.hi, target));
    this.steerLimited = working ? 0.25 : Math.max(0, this.steerLimited - h);
    const rate = P.steer.rate ?? 1.35 * 17 / P.steer.ratio;
    this.steerAngle += Math.max(-rate * h, Math.min(rate * h, target - this.steerAngle));
  }

  stability(h) {
    const S = STABILITY, T = this.escT, vx = this.speed;
    const on = this.esc && this.drivetrain.running ? Math.max(0, Math.min(1, (vx - S.from[0]) / (S.from[1] - S.from[0]))) : 0;
    let cut = 1, tq = 0, side = 0;
    if (on > 0) {
      const sr = Math.abs(this.travelR) / this.gripSlipR;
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
    let mu = 0, n = 0, ap = 0, nf = 0, ar = 0, nr = 0;
    for (const w of this.wheels) {
      if (!w.contact || !(w.Fn > 0) || !w.co.mu) continue;
      mu += w.co.mu; n++;
      if (w.axle.p.steered) { ap += w.aPk || w.surf.aPeak; nf++; } else { ar += w.aPk || w.surf.aPeak; nr++; }
    }
    if (!n) return;
    const k = Math.min(1, h / 0.3);
    this.gripG += (0.80 * mu / n - this.gripG) * k;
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

  castContact(w) {
    const T = this.P.tire;
    const R = this.R, margin = 0.06;
    const ray = this.ray, rp = w.rayPen, rt = w.rayT, rn = w.rayN, rc = w.rayCol;
    const crown = (T.crown || 0) * R / T.radius;
    const HF = this.RAPIER.ShapeType.HeightField;
    let any = false, ground = false;
    for (let r = 0; r < 3; r++) {
      const row = r - 1, o = row * TIRE_ROW_OFFSET * T.width, Rr = R - (row ? crown : 0);
      const ox = w.hub.x + w.spinAxis.x * o, oy = w.hub.y + w.spinAxis.y * o, oz = w.hub.z + w.spinAxis.z * o;
      for (let k = 0; k < NF; k++) {
        const th = FAN[k], i = r * NF + k;
        const cs = Math.cos(th), sn = Math.sin(th);
        ray.origin.x = ox; ray.origin.y = oy; ray.origin.z = oz;
        ray.dir.x = -w.up.x * cs + w.fwd.x * sn; ray.dir.y = -w.up.y * cs + w.fwd.y * sn; ray.dir.z = -w.up.z * cs + w.fwd.z * sn;
        const hit = this.world.castRayAndGetNormal(ray, R + margin, true, undefined, undefined, undefined, this.body);
        if (!hit) { rt[i] = R + margin; rc[i] = null; rp[i] = Rr - rt[i]; continue; }
        const col = hit.collider, n = hit.normal, g = col.isGround ??= col.shape.type === HF;
        rt[i] = hit.timeOfImpact; rc[i] = col;
        if (g) { ground = true; if (w.sink > 0) rt[i] += w.sink / Math.max(0.35, -(ray.dir.x * n.x + ray.dir.y * n.y + ray.dir.z * n.z)); }
        rn[i] = n.x * w.spinAxis.x + n.y * w.spinAxis.y + n.z * w.spinAxis.z;
        rp[i] = Rr - rt[i];
        any = true;
      }
    }
    w.ground = ground;
    if (!any) { w.contact = false; w.pen = -1; w.collider = null; w.F0 = 0; return; }
    const kt = tireRadialStiffness(this.psiOf(w), T.kScale ?? 1) * (w.flat ? 0.5 : 1);
    const K = kt * Math.sqrt(R / (2 * (1 + TIRE_BELT))) * (2 / Math.PI) / 3;
    const r0 = this.integrateTyre(w, K, crown, 0, true);
    if (r0 > 0) {
      const r1 = this.integrateTyre(w, K, crown, 0.002, false);
      w.kEff = Math.max(0.2 * kt, Math.min(4 * kt, (r1 - r0) / 0.002));
      w.F0 = r0;
    } else {
      let nx = 0, ny = 0, nz = 0, sw = 0, maxPen = -1e9, kMax = 0;
      for (let i = 0; i < 3 * NF; i++) {
        if (!rc[i]) continue;
        const pen = rp[i], wg = (pen + margin) * (pen + margin), th = FAN[i % NF];
        const cs = Math.cos(th), sn = Math.sin(th);
        nx += (w.up.x * cs - w.fwd.x * sn) * wg; ny += (w.up.y * cs - w.fwd.y * sn) * wg; nz += (w.up.z * cs - w.fwd.z * sn) * wg;
        sw += wg;
        if (pen > maxPen) { maxPen = pen; kMax = i; }
      }
      w.n.set(nx, ny, nz).normalize();
      w.pen = maxPen; w.latOff = 0; w.F0 = 0; w.kEff = kt; w.muRatio = 1; w.crrRatio = 1;
      w.P.copy(w.hub).addScaledVector(w.n, -R);
      w.collider = rc[kMax];
      w.surf = this.surfaceAt(rc[kMax], w.P) || SURFACES.dirt;
    }
    w.pen0 = w.pen;
    w.contact = w.pen > -margin;
  }

  integrateTyre(w, K, crown, shift, full) {
    const T = this.P.tire, R = this.R, rt = w.rayT, rc = w.rayCol, rn = w.rayN, M = TIRE_SUB, NS = (NF - 1) * M;
    const up = w.up, fw = w.fwd, sa = w.spinAxis;
    const nu = full ? 0 : w.n.dot(up), nf = full ? 0 : w.n.dot(fw);
    const dr = this._dRaw || (this._dRaw = new Float64Array(NS)), de = this._dEnv || (this._dEnv = new Float64Array(NS));
    const tt = this._tS || (this._tS = new Float64Array(NS));
    const dth = (FAN[1] - FAN[0]) / M, a = R / (2 * TIRE_BELT);
    let fx = 0, fy = 0, fz = 0, sq = 0, cx = 0, cy = 0, cz = 0, lat = 0, snl = 0, dMax = -1e9, iMax = -1, fN = 0;
    let mu = 0, crr = 0;
    for (let r = 0; r < 3; r++) {
      const row = r - 1, o = row * TIRE_ROW_OFFSET * T.width, Rr = R - (row ? crown : 0);
      const edge = row ? (0.5 - TIRE_ROW_OFFSET) * T.width : 0;
      let rowMax = -1e9;
      for (let k = 0; k < NF - 1; k++) {
        const i = r * NF + k, t0 = rt[i], t1 = rt[i + 1];
        const sh = edge && rc[i] && rc[i + 1] ? edge * Math.max(0, -row * 0.5 * (rn[i] + rn[i + 1])) : 0;
        const clear = Math.min(t0, t1) - shift >= Rr + 0.15;
        const th0 = FAN[k], th1 = FAN[k + 1];
        const h0x = t0 * Math.sin(th0), h0y = -t0 * Math.cos(th0), ex = t1 * Math.sin(th1) - h0x, ey = -t1 * Math.cos(th1) - h0y;
        for (let m = 0; m < M; m++) {
          const j = k * M + m;
          if (clear) { dr[j] = -1; tt[j] = R; continue; }
          const th = th0 + (m + 0.5) * dth, ux = Math.sin(th), uy = -Math.cos(th);
          const den = ux * ey - uy * ex;
          const t = Math.abs(den) > 1e-9 ? (h0x * ey - h0y * ex) / den : t0 + (t1 - t0) * (m + 0.5) / M;
          let d = Rr - t + sh;
          if (shift) d += shift * (nu * Math.cos(th) - nf * ux);
          dr[j] = d; tt[j] = t;
          if (d > rowMax) rowMax = d;
        }
      }
      let jLo = NS, jHi = -1;
      if (rowMax > 0) for (let j = 0; j < NS; j++) if (dr[j] > 0) { if (j < jLo) jLo = j; jHi = j; }
      const W = rowMax > 0 ? Math.ceil(Math.sqrt(rowMax / a) / dth) : 0;
      const j0 = Math.max(0, jLo - W), j1 = Math.min(NS - 1, jHi + W);
      if (full) for (let j = 0; j < NS; j++) de[j] = dr[j];
      for (let j = j0; j <= j1; j++) {
        let best = dr[j];
        for (let q = 1; ; q++) {
          const pen = a * (q * dth) * (q * dth);
          if (pen >= rowMax - best) break;
          if (j - q >= 0 && dr[j - q] - pen > best) best = dr[j - q] - pen;
          if (j + q < NS && dr[j + q] - pen > best) best = dr[j + q] - pen;
          if (j - q < 0 && j + q >= NS) break;
        }
        de[j] = best;
      }
      if (full) {
        for (let k = 0; k < NF; k++) {
          const jl = k * M - 1, jr = k * M;
          const v = jl < 0 ? de[jr] : jr >= NS ? de[jl] : 0.5 * (de[jl] + de[jr]);
          w.rayPen[r * NF + k] = rc[r * NF + k] || v > 0 ? Math.max(v, w.rayPen[r * NF + k] > 0 ? 0 : -0.06) : -0.06;
        }
      }
      for (let j = j0; j <= j1; j++) {
        const d = de[j];
        if (d <= 0) continue;
        const k = (j / M) | 0, m = j - k * M, i = r * NF + k;
        const th = FAN[k] + (m + 0.5) * dth, cs = Math.cos(th), sn = Math.sin(th);
        const qf = K * Math.sqrt(d) * dth;
        if (!full) { fN += qf * (nu * cs - nf * sn); continue; }
        const dx = up.x * cs - fw.x * sn, dy = up.y * cs - fw.y * sn, dz = up.z * cs - fw.z * sn;
        fx += qf * dx; fy += qf * dy; fz += qf * dz;
        sq += qf;
        const t = Rr - d;
        cx += qf * (sa.x * o - dx * t); cy += qf * (sa.y * o - dy * t); cz += qf * (sa.z * o - dz * t);
        lat += qf * o;
        snl += qf * (rn[i] + (rn[Math.min(i + 1, r * NF + NF - 1)] - rn[i]) * (m + 0.5) / M);
        if (d > dMax) { dMax = d; iMax = (m + 0.5) / M < 0.5 ? i : i + 1; }
        const si = rc[i] && (!rc[i + 1] || rt[i] <= rt[i + 1]) ? i : rc[i + 1] ? i + 1 : -1;
        if (si >= 0) { const sf = this.raySurf(w, si); mu += qf * sf.mu; crr += qf * sf.crr; }
      }
    }
    if (!full) return fN;
    if (sq <= 0) return 0;
    const F = Math.hypot(fx, fy, fz);
    const n = w.n.set(fx / F, fy / F, fz / F);
    const sl = Math.max(-0.99, Math.min(0.99, snl / sq));
    n.multiplyScalar(Math.sqrt(1 - sl * sl)).addScaledVector(sa, sl).normalize();
    w.pen = dMax;
    w.latOff = lat / sq;
    w.P.set(w.hub.x + cx / sq, w.hub.y + cy / sq, w.hub.z + cz / sq);
    if (iMax < 0 || !rc[iMax]) iMax = rc.findIndex(Boolean);
    w.collider = rc[iMax];
    w.surf = this.raySurf(w, iMax);
    w.muRatio = mu > 0 ? mu / sq / w.surf.mu : 1;
    w.crrRatio = crr > 0 ? crr / sq / w.surf.crr : 1;
    return F;
  }

  raySurf(w, i) {
    if (w.raySurfAt[i] !== this.stepNo) {
      w.raySurfAt[i] = this.stepNo;
      const t = w.rayT[i], th = FAN[i % NF], o = ((i / NF | 0) - 1) * TIRE_ROW_OFFSET * this.P.tire.width;
      const cs = Math.cos(th), sn = Math.sin(th);
      _v.copy(w.hub).addScaledVector(w.spinAxis, o).addScaledVector(w.up, -cs * t).addScaledVector(w.fwd, sn * t);
      w.raySurfs[i] = (w.rayCol[i] && this.surfaceAt(w.rayCol[i], _v)) || SURFACES.dirt;
    }
    return w.raySurfs[i];
  }

  step(h, raw) {
    const P = this.P, dt = this.drivetrain, T = P.tire, b = this.body;
    this.time += h;
    this.stepNo++;
    this.morphGeometry(h);
    this.readBody();
    this.hits.begin(h);
    this.accel.subVectors(this.vel, this._lastVel).divideScalar(h);
    this._lastVel.copy(this.vel);
    this.speed = this.vel.dot(this.fwd);
    if (raw) this.applyInput(raw, h);
    const c = this.ctl;
    dt.control(h, c, this.speed);

    const up = this.up;
    const gU = -G * up.y;

    for (const ax of this.axles) {
      const p = ax.p;
      if (ax.ind) {
        for (let s = 0; s < 2; s++) {
          const w = this.wheels[ax.i * 2 + s];
          _v2.set(w.side * (P.track / 2 + w.out), ax.droopY + w.c, p.z).applyQuaternion(this.quat).add(this.pos);
          this.pointVel(_v2, _v);
          w.vMountU = _v.dot(up);
          w.accS = 0; w.accD = 0;
        }
        continue;
      }
      ax.mount.set(0, ax.droopY + ax.c, p.z).applyQuaternion(this.quat).add(this.pos);
      this.pointVel(ax.mount, _v);
      ax.vMountU = _v.dot(up);
      ax.rollRateBody = this.angVel.dot(this.back);
      ax.accS[0] = ax.accS[1] = 0; ax.accD[0] = ax.accD[1] = 0; ax.accArb = 0;
    }
    this.stops.refresh();
    this.updateGeometry();

    const R0 = this.R;
    for (const w of this.wheels) {
      this.castContact(w);
      const psi = this.psiOf(w);
      tireCoefs(T, psi, w.surf, w.co, this.hydro && this.hydro.depth[w.i] > 0.03 ? 1 : this.wet, w.dug, R0);
      w.ct = tireRadialDamping(T, psi, dt.w[2 + w.i] * R0);
      if (w.flat) { w.co.mu *= 0.7; w.co.crr += 0.045; }
      if (w.muRatio !== 1) w.co.mu *= w.muRatio;
      if (w.crrRatio !== 1) w.co.crr *= w.crrRatio;
      w.Re = R0 - Math.max(0, w.pen) * 0.33;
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

    const S = this.substeps, hs = h / S;
    const hbT = c.handbrake * P.brakes.handbrake;
    const holdT = c.handbrake > 0.5 ? P.brakes.handbrakeHold * Math.max(0, Math.min(1, 2 - Math.abs(this.speed))) : 0;
    const nW = this.nW, wetK = 1 - 0.35 * (this.hydro?.wetBrakes || 0);
    for (let i = 0; i < nW; i++) {
      const w = this.wheels[i];
      let f = this.absFactor[i];
      const vx = Math.abs(w.vcx);
      const slip = vx > 0.5 ? (dt.w[2 + i] * w.Re - w.vcx) / vx * Math.sign(w.vcx) : 0;
      if (this.abs && c.brake > 0.05 && vx > 1.8 && w.Fn > 0 && slip < -0.16) { f = Math.max(0.05, f - 9 * h); this.absActive = 0.15; }
      else f = Math.min(1, f + 3.5 * h);
      this.absFactor[i] = f;
      this.brakeT[i] = c.brake * f * wetK * (w.axle.front ? P.brakes.front : P.brakes.rear);
    }
    this.absActive = Math.max(0, this.absActive - h);
    for (let i = 0; i < nW; i++) {
      const w = this.wheels[i];
      let T = this.tcT[i];
      if (this.tc && c.throttle > 0.05 && dt.running) {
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
    const tp = this._tp;
    tp.fill(0);
    let engA = 0;

    for (let k = 0; k < S; k++) {
      for (const w of this.wheels) {
        this.hubPenDot(w);
        if (w.contact && (w.F0 > 0 || w.pen > 0)) {
          let Fn = Math.max(0, w.F0 + w.kEff * (w.pen - w.pen0)) * (1 + Math.max(-T.lossOut, Math.min(T.lossIn, T.loss * w.penDot))) + w.ct * w.penDot;
          const rimLim = (this.R - T.rimRadius * this.R / T.radius) * (w.flat ? 0.78 : 0.62);
          if (w.pen > rimLim) {
            if (w.pen - rimLim > w.strike) w.strike = w.pen - rimLim;
            const el = 2.5e6 * (w.pen - rimLim);
            Fn += w.penDot > 0 ? el + 8000 * w.penDot : RIM_GIVE_BACK * el;
          }
          w.Fn = Math.max(0, Fn);
        } else w.Fn = 0;
      }
      for (let i = 0; i < nW; i++) {
        const w = this.wheels[i];
        const om = dt.w[2 + i];
        if (w.Fn > 0) {
          const vsx = om * w.Re - w.vcx;
          tireForces(w, w.Fn, vsx, -w.vcy, Math.hypot(w.vcx, w.vcy), w.surf, w.co);
        } else { w.Fx = 0; w.Fy = 0; }
        this.tireT[i] = -w.Fx * w.Re;
        this.rrT[i] = (w.Fn > 0 ? w.co.crr * w.Fn * w.Re : 0) + (T.hubDrag ?? 2.5) + (T.hubDragV ? T.hubDragV * Math.abs(om) : 0);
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

    const inv = 1 / S;
    for (const w of this.wheels) {
      w.accF.multiplyScalar(inv);
      w.FnAvg *= inv;
      b.addForceAtPoint(w.accF, w.axle.ind ? w.P : w.hub, true);
    }
    for (const ax of this.axles) {
      const p = ax.p;
      if (ax.ind) {
        for (let s = 0; s < 2; s++) {
          const w = this.wheels[ax.i * 2 + s];
          _v.copy(up).multiplyScalar((w.accS + w.accD) * inv - p.mass / 2 * G * -up.y);
          b.addForceAtPoint(_v, w.hub, true);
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
      _v.copy(up).multiplyScalar(p.mass * G * up.y);
      b.addForceAtPoint(_v, ax.A, true);
    }
    let rollT = 0;
    for (const ax of this.axles) if (!ax.ind) rollT -= ax.accArb * inv;
    let crank = P.engine.inertia * engA;
    for (let a = 0; a < this.nA; a++) crank += tp[a];
    rollT -= crank * inv;
    for (const ax of this.axles) if (ax.ind) rollT += tp[ax.i] * inv;
    _v.copy(this.back).multiplyScalar(rollT);
    b.addTorque(_v, true);
    this.gear.apply(h, inv);
    this.stops.apply(inv);
    this.crush.apply(h);
    const v2 = this.vel.lengthSq();
    if (v2 > 0.01) {
      _v.copy(this.vel).multiplyScalar(-0.5 * P.aero.rho * P.aero.cdA * Math.sqrt(v2));
      b.addForce(_v, true);
    }

    for (let i = 0; i < nW; i++) {
      const w = this.wheels[i];
      w.spin += dt.w[2 + i] * h;
      sinkRate(w, h, this.wet, this.psiOf(w), T.fnRef ?? 5200, R0);
      if (w.strike) { if (w.strike > 0.03 && !w.surf.soft && nW < 5) this.burst(w); w.strike = 0; }
    }
    this.steerCompliance(h);
    this.hits.end(h);
    this.loose.step(h);
    if (this.mech && this.loose.shock > 42 && this.crush.lattice?.bent && dt.running && nW < 5) { dt.stopEngine(); dt.stalled = dt.crashed = true; dt.cough = 1.4; this.loose.say('stall', null, this.pos); }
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
    const heave = (FuL + FuR + ax.gFu + (ax.hFu || 0) - SL - SR - DL - DR) / p.mass + gU;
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
      w.vz += hs * ((w.Qc + (w.hFu || 0) - S - D) / m + gU);
      w.c += hs * (w.vz - w.vMountU);
      w.accS += S; w.accD += D;
    }
  }

  shift(dx, dz) {
    const b = this.body, t = b.translation();
    b.setTranslation({ x: t.x - dx, y: t.y, z: t.z - dz }, false);
    for (const w of this.wheels) for (const v of [w.hub, w.P]) { v.x -= dx; v.z -= dz; }
    for (const ax of this.axles) for (const v of [ax.A, ax.mount]) { v.x -= dx; v.z -= dz; }
    this.loose.shift(dx, dz);
    this.readBody();
  }

  reset(position, yaw, rot = null) {
    const b = this.body;
    const q = rot || new THREE.Quaternion().setFromAxisAngle(Y, yaw);
    b.setTranslation(position, true);
    b.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    for (const ax of this.axles) { ax.vz = 0; ax.Om = 0; ax.phi = 0; }
    for (const w of this.wheels) { w.ux = w.uy = 0; w.vz = 0; w.sink = w.dug = 0; }
    this.gear.reset();
    this.stops.reset();
    this.crush.reset();
    this.loose.reset();
    this.hits.reset();
    this.hydro?.reset();
    this.mendWheels();
    const d = this.drivetrain;
    for (let i = 2; i < d.nB; i++) d.w[i] = 0;
    d.lockup = 0;
    if (d.mode === 'auto') d.w[1] = 0;
    if (d.running) d.startGrace = Math.max(d.startGrace, 0.6);
    this.snapGeometry();
    this.readBody();
    this._lastVel.set(0, 0, 0);
    this.updateGeometry();
  }

  yaw() {
    return Math.atan2(-this.fwd.x, -this.fwd.z);
  }
}
