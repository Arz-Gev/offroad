import * as THREE from 'three';
import { TINT, EARTH } from './particles.js';
import { METAL, SOFT, BEAM, ARMOUR, TYRE, RIM, GLASS as PANE } from './vehicle/shots.js';
import { MUD, CRUMB } from './spray.js';
import { colOf } from './splash.js';
import { GLASS, SHARD, FLAKE, CHIP, SPLINTER, CLOD } from './bits.js';

const rnd = Math.random, between = (a, b) => a + (b - a) * rnd(), times = x => Math.floor(x) + (rnd() < x % 1 ? 1 : 0);
const CLEAR = [0.5, 0.62, 0.6], LENS = [0.42, 0.45, 0.45], RED = [0.45, 0.03, 0.02], AMBER = [0.6, 0.22, 0.02], TRIM = [0.03, 0.03, 0.032], RUBBER = [0.022, 0.021, 0.021], REEK = [0.5, 0.5, 0.52], WOOD = [0.5, 0.36, 0.2], BARK = [0.12, 0.085, 0.06], STONE = [0.34, 0.33, 0.3], STEAM = [0.86, 0.88, 0.9];
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _v = new THREE.Vector3();
const WHEEL = i => `${['Front', 'Rear'][i >> 1] || 'Middle'} ${i & 1 ? 'right' : 'left'}`;

export class Wreck {
  constructor({ vehicle, dust, splash, bits, paint = [0.3, 0.02, 0.02], say }) {
    Object.assign(this, { v: vehicle, dust, splash, bits, paint, say });
    this.coolant = 1; this.leak = 0; this.told = 0; this.events = []; this.shed = vehicle.wheels.map(() => 0);
    const bonnet = (vehicle.P.parts || []).find(p => p.name === 'Bonnet');
    this.nose = bonnet ? [0, bonnet.latch[1] - 0.24, bonnet.latch[2] + 0.12] : null;
  }

  spray(kind, box, n, size, col, out, v0, vel, life) {
    for (; n > 0; n--) {
      this.v.loose.world(null, _a.set(between(box[0], box[1]), between(box[2], box[3]), between(box[4], box[5])));
      const s = between(0.2, 1) * v0;
      this.bits.add(kind, _a.x, _a.y, _a.z, vel.x + out.x * s + between(-1, 1), vel.y + out.y * s + between(-0.2, 1.4), vel.z + out.z * s + between(-1, 1), between(size[0], size[1]), col, life);
    }
  }

  event(e) {
    const v = this.v, T = v.loose, near = _b.set(e.x, e.y, e.z), vel = v.pointVel(near, _v).clone(), out = near.clone().sub(v.pos).setY(0).normalize();
    this.events.push(e);
    if (e.type === 'glass' || e.type === 'lamp' || e.type === 'crack') {
      const g = T.panes.find(p => p.d.name === e.name), box = g?.d.in[0];
      if (!box) return;
      const area = Math.max((box[1] - box[0]) * (box[3] - box[2]), (box[5] - box[4]) * (box[3] - box[2]));
      if (e.type === 'glass') { this.spray(GLASS, box, Math.min(240, 60 + area * 420), [0.005, 0.011], CLEAR, out, 1.6, vel, 70); this.spray(GLASS, box, Math.min(40, area * 90), [0.012, 0.03], CLEAR, out, 1.1, vel, 70); }
      else if (e.type === 'crack') this.spray(GLASS, box, 10, [0.004, 0.009], CLEAR, out, 1.2, vel, 30);
      else {
        const col = /Tail|Bumper lamps/.test(e.name) ? RED : /Side/.test(e.name) ? AMBER : LENS;
        this.spray(SHARD, box, 9, [0.018, 0.045], col, out, 2.4, vel, 60); this.spray(GLASS, box, 16, [0.005, 0.012], CLEAR, out, 2.4, vel, 45);
      }
    } else if (e.type === 'tear') {
      const box = [-0.1, 0.1, -0.1, 0.1, -0.1, 0.1];
      _a.copy(near).sub(v.pos).applyQuaternion(v.quat.clone().invert());
      for (let k = 0; k < 6; k++) box[k] += _a.getComponent(k >> 1);
      if (e.name === 'Windscreen') this.spray(GLASS, box.map((x, i) => x + (i & 1 ? 1 : -1) * [0.6, 0.2, 0.1][i >> 1]), 60, [0.004, 0.01], CLEAR, out, 1, vel, 60);
      else if (e.stuff === 'plastic') { this.spray(SHARD, box, 9 + e.kg * 2, [0.02, 0.05], TRIM, out, 2.5, vel, 90); this.spray(SHARD, box, 3 + e.kg * 0.6, [0.06, 0.13], TRIM, out, 1.6, vel, 120); }
      else { this.spray(SHARD, box, 5 + e.kg * 0.12, [0.02, 0.06], TRIM, out, 2.5, vel, 80); this.spray(FLAKE, box, 12, [0.008, 0.02], this.paint, out, 2, vel, 40); }
      if (e.kg > 4) this.say('part', `${e.name} came off`, 'warn');
    } else if (e.type === 'burst') {
      for (let k = 0; k < 16; k++) this.dust.emit(e.x, e.y + 0.15, e.z, vel.x * 0.4 + between(-2.5, 2.5), between(0.3, 1.8), vel.z * 0.4 + between(-2.5, 2.5), between(0.3, 0.6), between(0.9, 1.8), TINT.dirt, 0.3, 1.4, 1.6, -0.004, e.y - 0.1);
      this.rubber(v.wheels[e.power], 14, 0.012, 0.05);
      this.say('tyre', `${WHEEL(e.power)} tyre burst`, 'warn');
    } else if (e.type === 'leak') this.say('tyre', `${WHEEL(e.power)} tyre is losing air`, 'warn');
    else if (e.type === 'hot') this.say('tyre', `${WHEEL(e.power)} tyre is overheating: slow down or add air`, 'warn');
    else if (e.type === 'bead') {
      for (let k = 0; k < 10; k++) this.dust.emit(e.x, e.y + 0.1, e.z, vel.x * 0.5 + between(-2, 2), between(0.2, 1.4), vel.z * 0.5 + between(-2, 2), between(0.25, 0.5), between(0.8, 1.5), TINT.dirt, 0.26, 1.3, 1.6, -0.004, e.y - 0.1);
      this.say('tyre', `${WHEEL(e.power)} tyre came off its rim`, 'warn');
    } else if (e.type === 'shred') {
      this.rubber(v.wheels[e.power], 46, 0.02, 0.11);
      this.say('tyre', `${WHEEL(e.power)} tyre is gone, you are on the bare rim`, 'warn');
    } else if (e.type === 'engine') this.say('engine', 'The engine is shot through', 'warn');
    else if (e.type === 'stall') this.say('engine', 'The crash stopped the engine', 'warn');
  }

  shot(e) {
    const { bits: B, dust: D } = this, k = Math.sqrt(e.big), hard = e.kind === METAL || e.kind === BEAM || e.kind === ARMOUR || e.kind === RIM, way = e.out ? 1 : -1, { x, y, z } = e;
    this.events.push(e);
    const throwOff = (kind, n, size, col, v0, life) => {
      for (n = times(n * k); n > 0; n--) { const s = between(0.25, 1) * v0; B.add(kind, x + e.nx * 0.01, y + e.ny * 0.01, z + e.nz * 0.01, (e.nx * -way * 0.6 + e.dx * way * 0.4 + between(-0.5, 0.5)) * s, (e.ny * -way * 0.6 + e.dy * way * 0.4 + between(-0.2, 0.7)) * s, (e.nz * -way * 0.6 + e.dz * way * 0.4 + between(-0.5, 0.5)) * s, between(size[0], size[1]) * k, col, life); }
    };
    const o = e.out ? -1 : 1, nx = e.nx * o, ny = e.ny * o, nz = e.nz * o;
    if (hard) {
      const dn = e.dx * nx + e.dy * ny + e.dz * nz, n = (e.kind === METAL ? e.first || e.out ? 16 : 7 : 34) * k;
      for (let i = times(n); i > 0; i--) {
        const s = between(3, e.kind === METAL ? 11 : 17), g = e.out ? 0 : 1.7 * dn;
        B.spark(x + nx * 0.01, y + ny * 0.01, z + nz * 0.01, (e.dx - g * nx) * s * 0.5 + (nx * 0.5 + between(-0.7, 0.7)) * s, (e.dy - g * ny) * s * 0.5 + (ny * 0.5 + between(-0.5, 0.8)) * s, (e.dz - g * nz) * s * 0.5 + (nz * 0.5 + between(-0.7, 0.7)) * s, between(0.12, 0.5));
      }
      if (e.first || e.out) {
        throwOff(FLAKE, 9, [0.005, 0.014], this.paint, 4, 40);
        for (let i = times(2.4 * k); i > 0; i--) D.emit(x + nx * 0.05, y + ny * 0.05, z + nz * 0.05, nx * between(0.6, 2.4) + between(-0.4, 0.4), ny * 1.5 + between(0, 0.7), nz * between(0.6, 2.4) + between(-0.4, 0.4), between(0.08, 0.16) * k, between(0.35, 0.9), REEK, 0.3, 0.8, 3, -0.02, -1e4);
      }
    } else if (e.kind === SOFT) { throwOff(SHARD, 3, [0.006, 0.02], TRIM, 3, 40); if (rnd() < 0.6 * k) D.emit(x, y, z, between(-0.5, 0.5), between(0.1, 0.6), between(-0.5, 0.5), 0.1 * k, between(0.6, 1.3), TINT.dirt, 0.2, 0.5, 2, -0.01, -1e4); }
    else if (e.kind === PANE) throwOff(GLASS, 14, [0.003, 0.008], CLEAR, 4.5, 50);
    else if (e.kind === TYRE) { throwOff(SHARD, 10, [0.008, 0.03], RUBBER, 5, 80); for (let i = times(4 * k); i > 0; i--) D.emit(x, y, z, nx + between(-0.8, 0.8), between(0.1, 0.9), nz + between(-0.8, 0.8), 0.16 * k, between(0.6, 1.2), TINT.dirt, 0.3, 0.9, 2, -0.01, -1e4); }
  }

  rubber(w, n, lo, hi) {
    const v = this.v, om = v.drivetrain.w[2 + w.i] * v.R, f = w.fwd, u = w.up, a = w.spinAxis;
    for (; n > 0; n--) {
      const t = between(-2.6, 0.4), cs = Math.cos(t), sn = Math.sin(t), r = v.R * between(0.75, 1), s = om * between(0.25, 0.8), o = between(-0.12, 0.12), k = rnd(), size = lo + (hi - lo) * k * k * k;
      this.bits.add(rnd() < 0.45 ? SPLINTER : rnd() < 0.7 ? CHIP : SHARD, w.hub.x + (f.x * sn + u.x * cs) * r + a.x * o, w.hub.y + (f.y * sn + u.y * cs) * r + a.y * o, w.hub.z + (f.z * sn + u.z * cs) * r + a.z * o,
        v.vel.x + (f.x * cs - u.x * sn) * s + a.x * between(-1.5, 1.5), v.vel.y + (f.y * cs - u.y * sn) * s + between(0, 1.6), v.vel.z + (f.z * cs - u.z * sn) * s + a.z * between(-1.5, 1.5), size, RUBBER, 90);
    }
  }

  tyres(dt) {
    const v = this.v, D = this.dust, B = this.bits;
    for (const w of v.wheels) {
      const lost = w.torn - this.shed[w.i];
      this.shed[w.i] = w.torn;
      if (!w.flat || !w.contact || w.FnAvg < 300) continue;
      const roll = Math.abs(v.drivetrain.w[2 + w.i] * w.R), slip = Math.min(w.slipVel || 0, 14), P = w.P, load = Math.min(2, w.FnAvg / 5200), hard = !w.surf.soft;
      v.pointVel(P, _v);
      if (w.gone) {
        if (hard) for (let k = times(Math.min(320, (roll * 11 + slip * 40) * load) * dt); k > 0; k--) B.spark(P.x + between(-0.05, 0.05), P.y + 0.01, P.z + between(-0.05, 0.05), _v.x + v.vel.x * between(-0.2, 0.5) - w.fc.x * slip * between(0, 0.5) + between(-1.2, 1.2), between(0.4, 3), _v.z + v.vel.z * between(-0.2, 0.5) - w.fc.z * slip * between(0, 0.5) + between(-1.2, 1.2), between(0.15, 0.55));
        else if (roll > 1.5) {
          const name = w.surf.name.toLowerCase(), wet = v.wet || 0, go = Math.min(roll, 14) * load;
          this.splash.burst(name === 'mud' || rnd() < wet ? MUD : CRUMB, P.x, P.y + 0.03, P.z, go * 7 * dt, { speed: 0.8 + 0.1 * roll, up: 0.8 + 0.2 * roll, r: 0.013, col: colOf(name, w.earth?.e), vx: v.vel.x * between(0.2, 0.7), vz: v.vel.z * between(0.2, 0.7), wide: 0.2 });
        }
        continue;
      }
      if (lost > 0) this.rubber(w, times(lost * (w.torn > 0.25 ? 230 : 90)), 0.008, 0.02 + 0.07 * w.torn);
      const reek = Math.min(1, w.heat / 45) * Math.min(1, roll / 9) + 0.5 * Math.min(1, slip / 5) * (hard ? 1 : 0.3);
      if (reek > 0.12) for (let k = times(9 * reek * dt); k > 0; k--) D.emit(P.x + between(-0.12, 0.12), P.y + between(0.08, 0.3), P.z + between(-0.12, 0.12), v.vel.x * between(0.3, 0.6), between(0.3, 1), v.vel.z * between(0.3, 0.6), between(0.18, 0.36), between(0.9, 1.9), REEK, 0.06 + 0.12 * reek, 1.1, 1.1, -0.02, P.y - 0.05);
    }
  }

  update(dt) {
    const v = this.v, T = v.loose, C = v.crush, D = this.dust, B = this.bits;
    this.tyres(dt);
    for (const e of T.take()) this.event(e);
    for (const e of v.shots.take()) this.shot(e);
    for (const e of v.hits.news.splice(0)) this.thump(e);
    if (C.n) {
      const share = 1 / C.n, wet = Math.max(v.wet || 0, this.splash.wetAt(C.hits[0].P));
      for (let i = 0; i < C.n; i++) {
        const c = C.hits[i];
        if (!(c.fn > 300)) continue;
        const kn = c.fn / 1000, vt = c.vt, P = c.P, n = c.n;
        v.pointVel(P, _v);
        if ((c.mat === 'hard' || c.mat === 'metal') && !c.box.zone.wheel) {
          if (vt > 2.2) for (let k = times(Math.min(150, kn * vt * 1.6) * (share * 0.6 + 0.12) * dt); k > 0; k--) {
            const s = between(0.45, 1.05);
            B.spark(P.x, P.y + 0.01, P.z, _v.x * s + n.x * between(0.3, 2.6) + between(-1, 1), _v.y * s + n.y * between(0.3, 2.6) + between(0, 1.6), _v.z * s + n.z * between(0.3, 2.6) + between(-1, 1), between(0.15, 0.6));
          }
          if (vt > 0.8) for (let k = times(Math.min(30, kn * vt * 0.25) * share * dt); k > 0; k--) B.add(rnd() < 0.7 ? FLAKE : CHIP, P.x, P.y, P.z, _v.x * 0.4 + n.x + between(-0.8, 0.8), between(0.2, 1.6), _v.z * 0.4 + n.z + between(-0.8, 0.8), between(0.006, 0.02), rnd() < 0.6 ? this.paint : STONE, 30);
        } else if (c.mat === 'soft' && vt > 1) {
          const s = v.surfaceAt(null, P)?.name.toLowerCase() || 'dirt', go = Math.min(8, kn) * Math.min(vt, 14) * share;
          this.splash.burst(s === 'mud' || rnd() < wet ? MUD : CRUMB, P.x, P.y + 0.03, P.z, go * 9 * dt, { speed: 0.8 + 0.12 * vt, up: 0.8 + 0.24 * vt, r: 0.013, col: colOf(s), vx: _v.x * between(0.3, 0.9), vz: _v.z * between(0.3, 0.9), wide: 0.25 });
          if (wet < 0.6) for (let k = times(go * 1.2 * (1 - wet) * dt); k > 0; k--) D.emit(P.x, P.y + 0.1, P.z, _v.x * between(0.1, 0.4) + between(-0.8, 0.8), between(0.3, 1.4), _v.z * between(0.1, 0.4) + between(-0.8, 0.8), between(0.35, 0.8), between(1.2, 2.6), TINT[s] || TINT.dirt, 0.3, 1.2, 1.4, -0.006, P.y - 0.05);
        } else if (c.mat === 'wood' && vt > 1) for (let k = times(Math.min(20, kn * vt * 0.3) * share * dt); k > 0; k--) B.add(SPLINTER, P.x, P.y, P.z, _v.x * 0.3 + n.x * 1.5 + between(-1, 1), between(0.3, 2), _v.z * 0.3 + n.z * 1.5 + between(-1, 1), between(0.03, 0.1), rnd() < 0.7 ? BARK : WOOD, 40);
      }
    }
    this.steam(dt);
  }

  thump(e) {
    const s = e.s, B = this.bits, D = this.dust;
    if (s < 1.6) return;
    const big = Math.min(1, (s - 1.4) / 8);
    if (e.mat === 'wood') {
      for (let k = 6 + 40 * big; k > 0; k--) B.add(SPLINTER, e.x, e.y + between(-0.3, 0.5), e.z, between(-2, 2) * (1 + big), between(0.5, 3.5), between(-2, 2) * (1 + big), between(0.03, 0.15), rnd() < 0.65 ? BARK : WOOD, 60);
    } else if (e.mat === 'hard') {
      if (e.kind !== 'tyre' && e.kind !== 'side') for (let k = 8 + 30 * big; k > 0; k--) B.spark(e.x, e.y, e.z, between(-4, 4), between(0.5, 4), between(-4, 4), between(0.15, 0.5));
      for (let k = 4 + 18 * big; k > 0; k--) B.add(CHIP, e.x, e.y, e.z, between(-2, 2), between(0.5, 3), between(-2, 2), between(0.008, 0.035), STONE, 40);
    } else if (e.mat === 'soft') {
      const name = this.v.surfaceAt(null, e)?.name.toLowerCase() || 'dirt', wet = Math.max(this.v.wet || 0, this.splash.wetAt(e)), k0 = e.kind === 'tyre' ? Math.max(0, big - 0.12) : big;
      this.splash.burst(name === 'mud' || rnd() < wet ? MUD : CRUMB, e.x, e.y + 0.03, e.z, 520 * k0, { speed: 1.6 + 2.4 * big, up: 1.6 + 2.6 * big, r: 0.016, col: colOf(name), wide: 0.4 });
      for (let k = 9 * k0; k > 0; k--) { const a = rnd() * 6.283, r = between(0.8, 2.6); B.add(CLOD, e.x, e.y + 0.05, e.z, Math.cos(a) * r, between(1, 3.2), Math.sin(a) * r, between(0.02, 0.06), EARTH[name] || EARTH.dirt, 25); }
      if (wet < 0.7) for (let k = 26 * k0 * (1 - wet); k > 0; k--) { const a = rnd() * 6.283, r = between(1.5, 4); D.emit(e.x + Math.cos(a) * 0.3, e.y + 0.12, e.z + Math.sin(a) * 0.3, Math.cos(a) * r, between(0.2, 1), Math.sin(a) * r, between(0.4, 0.8), between(1.4, 2.8), TINT[name] || TINT.dirt, 0.34, 1.6, 2.4, -0.006, e.y - 0.05); }
    }
  }

  steam(dt) {
    const v = this.v, L = v.crush.lattice;
    if (!this.nose) return;
    if (!L?.bent && !v.shots.leak) { this.coolant = 1; this.leak = 0; return; }
    if (v.shots.leak > this.leak) { if (!this.leak) this.say('steam', 'The radiator is leaking', 'warn'); this.leak = v.shots.leak; }
    const s = v.crush.soft ? L.strain(...this.nose) : 0;
    if (s > 0.17 && s > this.leak * 0.5 + 0.12) { if (!this.leak) this.say('steam', 'The radiator is leaking', 'warn'); this.leak = Math.min(1, (s - 0.17) / 0.5 + 0.3); }
    if (!this.leak || this.coolant <= 0) return;
    this.coolant = Math.max(0, this.coolant - this.leak * dt / 75);
    const go = this.leak * Math.sqrt(this.coolant) * (v.drivetrain.running ? 1 : 0.55);
    for (let k = times(26 * go * dt); k > 0; k--) {
      const [x, y, z] = this.nose, q = _a.set(x + between(-0.35, 0.35), y + between(-0.15, 0.2), z + between(-0.05, 0.25));
      q.add(L.moved(x, y, z, _b));
      v.loose.world(null, q);
      this.dust.emit(q.x, q.y, q.z, v.vel.x * 0.55 + between(-0.4, 0.4), between(0.9, 2.3) + v.vel.y * 0.3, v.vel.z * 0.55 + between(-0.4, 0.4), between(0.14, 0.3), between(1.2, 2.6), STEAM, 0.34 * go + 0.06, 0.9, 0.9, -0.03, -1e4, 1);
    }
  }
}
