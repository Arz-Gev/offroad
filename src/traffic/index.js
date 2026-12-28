import * as THREE from 'three';
import { RoadGraph, onRoad } from './graph.js';
import { fromNet } from './sources.js';
import { TrafficSim, WRECK } from './sim.js';
import { Bodies } from './body.js';
import { Crashes } from './crash.js';
import { TrafficView } from './view.js';
import { TrafficSound } from './sound.js';
import { installBeams } from './beams.js';
import { rainOn, soilOn } from './look.js';
import { loadFleet } from './fleet.js';
import { MAP_SIZE } from '../world/terrain.js';
import { TINT } from '../particles.js';

export const AMOUNTS = { off: 0, light: 0.5, normal: 1, heavy: 1.7 };
const MOST = { off: 0, light: 24, normal: 40, heavy: 48 }, EDGE = MAP_SIZE / 2 - 14, HAZE = [0.62, 0.62, 0.63], SMOKE = [0.09, 0.088, 0.085], STEAM = [0.7, 0.71, 0.72];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), between = (a, b) => a + (b - a) * Math.random();
const _f = new THREE.Frustum(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _r = {};

export class Traffic {
  static async open({ base, net, ...api }) {
    if (!net) return null;
    try { return new Traffic({ net, fleet: await loadFleet(base), ...api }); } catch (e) { console.warn('no traffic', e); return null; }
  }

  constructor({ scene, fleet, net, RAPIER, world, terrain, origin, dust, vehicle, seed = 1 }) {
    Object.assign(this, { terrain, origin, dust, vehicle });
    installBeams();
    this.graph = new RoadGraph().sync(fromNet(net));
    this.sim = new TrafficSim(this.graph, { seed, most: MOST.normal });
    this.bodies = new Bodies({ RAPIER, world, origin, ground: (x, z, y, c) => this.floor(x, z, y, c), grip: (x, z, c) => this.grip(x, z, c), blocked: null });
    this.crashes = new Crashes(this.sim, this.bodies);
    this.view = new TrafficView({ scene, fleet, origin, ground: (x, z, y, c) => this.floor(x, z, y, c) });
    this.sound = new TrafficSound();
    this.sim.onRemove = c => { this.bodies.remove(c); this.view.strip(c); this.sound.drop(c); };
    this.me = { x: 0, y: 0, z: 0, vx: 0, vz: 0, hx: 0, hz: -1, long: 4.4, wide: 2 };
    this.friends = new Map();
    this.time = 0; this.dark = 0; this.rain = 0; this.haze = 0.0006;
    this.setAmount('normal');
  }

  get busy() { return this.sim.cars.some(c => c.away < 220); }
  get group() { return this.view.group; }
  get floors() { return this.view.floors; }

  setAmount(id) {
    this.level = id in AMOUNTS ? id : 'normal';
    this.sim.amount = AMOUNTS[this.level]; this.sim.most = MOST[this.level];
    if (!this.sim.amount) this.clear(); else if (!this.sim.cars.length) this.fresh = true;
  }

  clear() { for (const c of [...this.sim.cars]) this.bodies.remove(c); this.sim.clear(); this.view.clear(); this.sound.clear(); }

  within(x, z) { return Math.abs(x) < EDGE && Math.abs(z) < EDGE; }

  floor(x, z, y, c) {
    const O = this.origin, P = c.plan[0], s = c.s + (x + O.x - c.x) * c.hx + (z + O.z - c.z) * c.hz;
    P.at(clamp(s, 0, P.len), _r);
    return P.onDeck(s) || !this.within(x, z) ? _r.y : onRoad(_r, x + O.x, z + O.z, this.terrain.surfaceHeight(x, z));
  }

  grip(x, z, c) {
    if (c.deck || !this.within(x, z)) return 0.95 - 0.3 * this.sim.wet;
    return clamp(this.terrain.surfaceAt(x, z)?.mu ?? 0.9, 0.35, 1.05) * (1 - 0.28 * this.sim.wet);
  }

  shift(dx, dz) { this.bodies.shift(dx, dz); for (const c of this.sim.cars) if (c.draw) c.draw.set = false; this.view.moved(); }

  placed() {
    const p = this.vehicle.pos, O = this.origin, x = p.x + O.x, z = p.z + O.z;
    if (Math.hypot(x - this.me.x, z - this.me.z) > 60) { this.fresh = true; return; }
    for (const c of [...this.sim.cars]) if (Math.hypot(c.x - x, c.z - z) < c.half + 9) this.sim.remove(c);
  }

  other(o, pos, vel, fx, fz, box) {
    const O = this.origin, l = Math.hypot(fx, fz) || 1;
    o.x = pos.x + O.x; o.y = pos.y; o.z = pos.z + O.z; o.vx = vel.x; o.vz = vel.z; o.hx = fx / l; o.hz = fz / l; o.long = box ? 2 * box.half.z : 4.4; o.wide = box ? 2 * box.half.x : 2;
    return o;
  }

  pace(o, pos, dt) {
    const x = pos.x + this.origin.x, z = pos.z + this.origin.z, was = o.at;
    if (was && dt > 0) {
      const vx = (x - was.x) / dt, vz = (z - was.z) / dt, k = Math.hypot(vx, vz) > 90 ? 0 : Math.min(1, dt * 8);
      o.vel.x += (vx - o.vel.x) * k; o.vel.z += (vz - o.vel.z) * k;
    }
    o.at = { x, z };
  }

  watch(vehicle, box, park, peers, dt) {
    const list = this.sim.others, face = q => [-2 * (q.x * q.z + q.w * q.y), -(1 - 2 * (q.x * q.x + q.y * q.y))];
    list.length = 0;
    this.vehicle = vehicle;
    list.push(this.other(this.me, vehicle.pos, vehicle.vel, ...face(vehicle.quat), box));
    for (const u of park) list.push(this.other(u.road ||= {}, u.v.pos, u.v.vel, ...face(u.v.quat), u.box));
    for (const p of peers) { const q = p.model?.root; if (!q || !q.visible) continue; const o = p.road ||= { at: null, vel: { x: 0, z: 0 } }; this.pace(o, q.position, dt); list.push(this.other(o, q.position, o.vel, ...face(q.quaternion), null)); }
  }

  step(h, cars) {
    if (!this.bodies.live.length) return;
    this.bodies.step(h);
    for (const v of cars) this.crashes.feel(v, h);
  }

  track() { if (this.bodies.live.length) this.bodies.track(); }

  look(camera) {
    camera.updateMatrixWorld();
    _f.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const O = this.origin, eye = camera.position, T = this.terrain;
    this.sim.seen = (x, y, z, d) => {
      _p.set(x - O.x, y + 1, z - O.z);
      if (d > 900 || !_f.containsPoint(_p)) return false;
      for (let i = 1; i < 14; i++) { const k = i / 14, px = eye.x + (_p.x - eye.x) * k, pz = eye.z + (_p.z - eye.z) * k; if (this.within(px, pz) && T.surfaceHeight(px, pz) > eye.y + (_p.y - eye.y) * k + 0.6) return false; }
      return true;
    };
  }

  update(dt, { vehicle, box, park = [], peers = [], camera, hour, dark, wet = 0, rain = 0, earth = null }) {
    this.time += dt; this.dark = dark; this.rain = rain;
    rainOn(wet);
    if (earth) soilOn(earth);
    if (!this.sim.amount) return;
    this.watch(vehicle, box, park, peers, dt);
    const { sim, bodies } = this, p = this.me;
    sim.eye.x = p.x; sim.eye.y = p.y; sim.eye.z = p.z; sim.wet = wet; sim.dark = dark; sim.hour = hour;
    this.look(camera);
    if (this.fresh) { this.fresh = false; for (const c of [...sim.cars]) bodies.remove(c); sim.reset(); }
    bodies.choose(sim.cars, sim.others.slice(0, 1).concat(sim.others.slice(1).filter(o => Math.hypot(o.x - p.x, o.z - p.z) < 300)), (x, z) => this.within(x, z));
    for (const c of [...bodies.live]) bodies.settle(c, dt);
    this.crashes.update(dt);
    for (let n = Math.ceil(dt * 45), i = 0; i < n; i++) sim.step(dt / n);
    const need = dark * 1.25 + rain * 0.7;
    for (const c of sim.cars) { c.lampsOn = c.lampsOn ? need > 0.1 + 0.3 * c.look : need > 0.16 + 0.34 * c.look; }
    this.puffs(dt);
  }

  puffs(dt) {
    const D = this.dust, O = this.origin, wet = D.wet || 0;
    if (!D.enabled) return;
    for (const c of this.sim.cars) {
      const far = c.away;
      if (far > 130) continue;
      const x = c.x - O.x, z = c.z - O.z, v = Math.abs(c.v), back = c.K.len / 2 - 0.3, edge = c.plan[0].edge;
      if (v > 5) {
        const loose = edge && edge.paved === false && !c.deck ? (1 - wet) ** 1.5 : 0, mist = wet > 0.2 && !loose ? wet : 0, rate = (loose * 1.5 + mist * 0.9) * (v - 4) * (c.K.big ? 1.7 : 1) * (far < 60 ? 1 : 0.5);
        for (let n = rate * dt + Math.random() | 0; n > 0; n--) {
          const s = between(-1, 1) * c.K.track * 0.55, px = x - c.hx * back * between(0.6, 1) - c.hz * s, pz = z - c.hz * back * between(0.6, 1) + c.hx * s;
          if (loose) D.emit(px, c.y + 0.2, pz, c.hx * v * 0.22 + between(-0.7, 0.7), between(0.4, 1.4) + v * 0.03, c.hz * v * 0.22 + between(-0.7, 0.7), between(0.35, 0.8), between(1.8, 3.4), TINT.gravel || TINT.dirt, 0.2 + 0.009 * v, 0.8 + 0.06 * v, 1.4, -0.006, c.y - 0.02);
          else D.emit(px, c.y + 0.25, pz, c.hx * v * 0.4, between(0.4, 1.1), c.hz * v * 0.4, between(0.4, 0.8), between(0.4, 0.95), HAZE, 0.05 + 0.004 * v, 1.2 + 0.05 * v, 1.5, -0.006, c.y - 0.02, 1);
        }
      }
      if (c.state === WRECK && c.smoke > 0) {
        c.smoke = Math.max(0, c.smoke - dt / 240);
        for (let n = 9 * c.smoke * dt + Math.random() | 0; n > 0; n--) { const dark = c.dead && Math.random() < 0.3; D.emit(x + c.hx * (back - 0.5) + between(-0.4, 0.4), c.y + 0.95, z + c.hz * (back - 0.5) + between(-0.4, 0.4), between(-0.3, 0.3), between(0.6, 1.5), between(-0.3, 0.3), between(0.2, 0.4), between(1.6, 3.2), dark ? SMOKE : STEAM, 0.26 * c.smoke + 0.05, 0.9, 0.8, -0.03, -1e4, 1); }
      }
    }
  }

  hear(dt, audio, { eye, right, inside }) {
    const { sim, crashes } = this;
    for (const e of crashes.events) sim.events.push(e);
    crashes.events.length = 0;
    this.sound.update(dt, audio, { cars: sim.cars, events: sim.events, eye, right, vel: this.vehicle.vel, origin: this.origin, inside, wet: sim.wet });
  }

  draw(dt, mix, camera, pixels) {
    this.view.update(dt, { cars: this.sim.cars, camera, mix, dark: this.dark, time: this.time, haze: this.haze, pixels });
  }
}
