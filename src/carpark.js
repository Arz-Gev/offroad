import * as THREE from 'three';
import { buildCarModel } from './vehicle/model/index.js';
import { batchByMaterial } from './vehicle/model/batched.js';
import { releaseModel } from './vehicle/model/release.js';
import { makeCarParams } from './vehicle/carParams.js';
import { Vehicle } from './vehicle/Vehicle.js';
import { VehicleView } from './vehicle/vehicleView.js';
import { Turret } from './vehicle/turret.js';
import { Wreck } from './wreck.js';
import { Target } from './vehicle/shots.js';
import { Mirrors } from './render/mirrors.js';
import { giSticky } from './render/gi.js';
import { lampsOf } from './vehicle/model/lampSet.js';
import { carDef } from './cars/index.js';

export const MOST_CARS = 5;
const STILL = 0.7, AFTER = 90;
const HOLD = { throttle: 0, brake: 0, steer: 0, clutch: 0, handbrake: 1 };
const ZERO = { x: 0, y: 0, z: 0 }, still = a => a.x * a.x + a.y * a.y + a.z * a.z < 0.0036;
const rest = (b, bed) => { b.resetForces(false); b.resetTorques(false); if (bed) { b.setTranslation(bed[0], false); b.setRotation(bed[1], false); } b.setLinvel(ZERO, false); b.setAngvel(ZERO, false); b.sleep(); };
const _a = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Sphere(), _f = new THREE.Frustum(), _m = new THREE.Matrix4();

const halfWidth = P => Math.max(P.track / 2 + P.tire.width / 2, ...P.colliders.map(c => Math.abs(c[0]) + c[3]));
export const boxOf = root => { const b = new THREE.Box3().setFromObject(root); return { c: b.getCenter(new THREE.Vector3()), half: b.getSize(new THREE.Vector3()).multiplyScalar(0.5) }; };

export class CarPark {
  constructor(api) {
    Object.assign(this, api);
    this.units = []; this.all = []; this.coming = 0;
    this.events = []; this.me = null; this.want = null;
  }

  get awake() { return this.units.some(u => !u.asleep); }
  get names() { return this.units.map(u => carDef(u.id).label); }

  hero(u) { this.me = u; this.lead = u.v; u.lamps = lampsOf(u.model).map(L => [L, L.parent, L.target, L.target.parent]); this.kin(); }

  kin() { this.all.length = 0; if (this.lead) this.all.push(this.lead); for (const u of this.units) this.all.push(u.v); for (const v of this.all) v.crush.peers = this.all; }

  async add(id) {
    if (this.units.length + this.coming >= MOST_CARS) { this.say('park', `No room for more than ${MOST_CARS} parked cars`, 'warn'); return null; }
    this.coming++; this.changed();
    const name = carDef(id).label;
    this.say('park', `Bringing the ${name}…`, '', 10);
    try {
      const model = await buildCarModel(id, true, true), box = boxOf(model.root);
      const lamps = lampsOf(model).map(L => [L, L.parent, L.target, L.target.parent]);
      const target = await Target.of(model, () => new Promise(r => setTimeout(r)));
      const { P, pressures, setup } = this.params(id), at = this.spot(P);
      const v = new Vehicle(this.RAPIER, this.world, P, { ...this.opts, position: at.pos, yaw: 0 });
      v.guest = true;
      v.pressures = pressures;
      this.recall?.(v);
      v.body.setRotation({ x: at.quat.x, y: at.quat.y, z: at.quat.z, w: at.quat.w }, true); v.readBody(); v.updateGeometry();
      v.setDamage(this.settings.get('damage'));
      v.stops.refresh()?.fill();
      v.crush.onStill = this.onStill;
      if (P.turret && model.turret) { v.turret = new Turret(P.turret); this.guns(v, model); }
      const u = { id, v, model, box, lamps, setup, ready: false, view: new VehicleView(model, v) };
      this.unhook(u);
      giSticky(model.root, model.own = { value: 0 });
      this.carEnv.also(model.root);
      model.batch = batchByMaterial(model.root);
      model.flex?.ease(model.batch.fused);
      v.shots.target = target;
      u.mirrors = model.mirrors?.length ? new Mirrors(model.mirrors, model.own) : null;
      u.muck = this.muddy(v, model);
      this.enter(u);
      model.root.visible = false;
      this.scene.add(model.root);
      for (const c of Object.values(model.lights.cookies)) this.renderer.initTexture(c);
      this.prepare(() => {
        if (!this.units.includes(u)) return;
        u.ready = true; u.hot = AFTER;
        this.say('park', `${name} is here · ${this.key('swap')} to drive it`, 'good', 5); this.changed();
      });
      return u;
    } catch (e) { console.warn('car park', e); this.say('park', `Could not bring the ${name}`, 'warn'); return null; }
    finally { this.coming--; this.changed(); }
  }

  async aim(u) { u.v.shots.target ||= await Target.of(u.model, () => new Promise(r => setTimeout(r))); }

  targets() { return this.units; }

  enter(u) {
    const { v, model } = u, box = new THREE.Box3(), d = v.drivetrain;
    for (const [cx, cy, cz, hx, hy, hz] of v.P.colliders) { box.expandByPoint(_a.set(cx - hx, cy - hy, cz - hz)); box.expandByPoint(_a.set(cx + hx, cy + hy, cz + hz)); }
    Object.assign(u, { raw: { ...HOLD }, was: v.pos.clone(), wasQ: v.quat.clone(), now: v.pos.clone(), nowQ: v.quat.clone(), quiet: 0, asleep: false, hot: AFTER, reach: box.getSize(_a).length() / 2 + 0.6 });
    u.wreck ||= new Wreck({ vehicle: v, dust: this.dust, splash: this.splash, bits: this.bits, paint: carDef(u.id).look.flake || model.mats.paint.color.toArray(), say: () => {} });
    v.guest = true; v.hbMode = 'hold'; v.hbLatched = false;
    d.running = d.cranking = false; d.message = null; d.starterTime = 0;
    Object.assign(u.view.lights, { head: 0, aux: false, hazard: false });
    this.units.push(u);
    this.kin();
    return u;
  }

  hook(u) { for (const [L, at, T, on] of u.lamps) { at.add(L); on.add(T); } }
  unhook(u) { for (const [L, , T] of u.lamps) { L.visible = false; L.removeFromParent(); T.removeFromParent(); } }

  next() {
    const u = this.units.find(x => x.ready);
    if (!u) { this.say('swap', this.units.length || this.coming ? 'The other car is still on its way' : 'No other car here · park one next to you in the menu', 'warn'); return; }
    this.drive(u);
  }

  drive(u) { if (u.ready) this.want = u; }

  pump() {
    const u = this.want;
    this.want = null;
    if (u && this.units.includes(u)) this.take(u);
  }

  take(u) {
    const old = this.me, light = { ...old.view.lights };
    this.units.splice(this.units.indexOf(u), 1);
    this.unhook(old); this.hook(u);
    old.model.own.value = 0; u.model.own.value = 1;
    u.v.guest = false; u.asleep = false; u.v.body.wakeUp(); u.v.readBody();
    this.me = u; this.lead = u.v;
    this.enter(old); old.ready = true; this.aim(old);
    Object.assign(u.view.lights, { head: light.head, aux: light.aux && u.model.lights.aux.length > 0, hazard: false });
    u.model.root.visible = true;
    this.sit(u, old);
    this.changed();
  }

  spot(P) {
    const L = this.lead, mine = halfWidth(L.P), own = halfWidth(P), yaw = L.yaw(), c = Math.cos(yaw), s = Math.sin(yaw), step = own * 2 + 1.3, first = mine + own + 1.3;
    let best = null, least = Infinity;
    for (let n = 0; n < 5; n++) for (const side of [1, -1]) for (const back of [0, 7, -7]) {
      const r = side * (first + n * step), x = L.pos.x + c * r + s * back, z = L.pos.z - s * r + c * back, st = this.standAt(x, z, yaw, P);
      const score = n * 3 + (side < 0 ? 0.5 : 0) + Math.abs(back) * 0.3 + st.slope * 0.4 + st.rough * 14 + st.hang * 30 + Math.abs(st.ground - L.pos.y) + (this.waterAt(x, z) > st.ground ? 60 : 0);
      if (score < least && !this.blocked(st, 0.25, P)) { best = st; least = score; }
    }
    return best || this.standAt(L.pos.x - s * -14, L.pos.z + c * -14, yaw, P);
  }

  remove(u) {
    const i = this.units.indexOf(u);
    if (i < 0) return;
    this.units.splice(i, 1);
    this.kin();
    u.v.loose.clear();
    u.mirrors?.configure(0);
    this.carEnv.also(u.model.root, false);
    u.model.flex?.skin?.w.terminate();
    this.unmuddy(u.model);
    releaseModel(this.renderer, this.scene, u.model);
    this.world.removeRigidBody(u.v.body);
    this.changed();
  }

  clear() { for (const u of [...this.units]) this.remove(u); }

  repair() { for (const u of this.units) { u.v.repair(); u.muck?.clean(); u.asleep = false; u.quiet = 0; u.hot = AFTER; u.v.body.wakeUp(); u.v.readBody(); } }

  step(h) {
    for (const u of this.units) {
      const v = u.v, b = v.body;
      if (u.asleep) {
        if (b.isSleeping()) continue;
        if (!v.stir && still(b.linvel()) && still(b.angvel())) { rest(b, u.bed); continue; }
        u.asleep = false; u.quiet = 0; v.readBody();
      }
      u.was.copy(v.pos); u.wasQ.copy(v.quat);
      v.wet = this.lead.wet;
      v.step(h, u.raw);
      const calm = v.vel.lengthSq() < 4e-4 && v.angVel.lengthSq() < 4e-4 && !v.crush.lattice?.live && !v.crush.blows.length && !v.wheels.some(w => w.hole && w.psi > 0.5) && !v.loose.parts.some(p => p.state === 1 && Math.abs(p.w) > 0.05 || p.body && !p.body.isSleeping() && p.body.linvel().x ** 2 + p.body.linvel().y ** 2 + p.body.linvel().z ** 2 > 0.01);
      u.quiet = calm ? u.quiet + h : 0;
      if (u.quiet < STILL) continue;
      u.asleep = true; u.hot = AFTER;
      u.bed = [b.translation(), b.rotation()]; v.stir = false; rest(b);
    }
  }

  track() {
    for (const u of this.units) {
      if (u.asleep) continue;
      u.v.loose.track();
      const t = u.v.body.translation(), q = u.v.body.rotation();
      u.now.set(t.x, t.y, t.z); u.nowQ.set(q.x, q.y, q.z, q.w);
    }
  }

  draw(dt, alpha, env, camera) {
    this.events.length = 0;
    if (!this.units.length) return;
    const sky = dt > 0 ? this.sky() : null;
    _f.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const u of [...this.units]) {
      const { v, model, view } = u;
      if (!this.inside(v.pos)) { this.remove(u); continue; }
      const live = !u.asleep;
      if (live) u.hot = AFTER;
      const near = v.pos.distanceTo(camera.position) < u.reach + 14 || _f.intersectsSphere(_s.set(v.pos, u.reach + 9));
      model.root.visible = u.ready && near;
      if (dt > 0) { u.wreck.events.length = 0; u.wreck.update(dt); this.events.push(...u.wreck.events); v.hits.take(); if (near) u.muck?.update(dt, sky); }
      if (u.hot <= 0 && !model.flex?.skin?.live && u.night === env.night) continue;
      u.hot--; u.night = env.night;
      if (live) { _a.lerpVectors(u.was, u.now, alpha); _q.slerpQuaternions(u.wasQ, u.nowQ, alpha); } else { _a.copy(v.pos); _q.copy(v.quat); }
      view.update(_a, _q, dt, { night: env.night, darkness: env.darkness, shadows: false, alpha: live ? alpha : 1 });
    }
  }

  setDamage(mode) { for (const u of this.units) u.v.setDamage(mode); }

  shift(dx, dz) {
    for (const u of this.units) {
      u.v.shift(dx, dz);
      for (const p of [u.was, u.now, u.model.root.position, u.bed?.[0] || {}]) { p.x -= dx; p.z -= dz; }
      u.hot = AFTER;
    }
  }
}
