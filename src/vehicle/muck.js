import * as THREE from 'three';
import { Grime } from './grime.js';
import { TINT } from './coat.js';
import { stain } from '../world/earth.js';
import { STAMPS, STAMP } from '../render/muckMap.js';

const rnd = Math.random, between = (a, b) => a + (b - a) * rnd(), clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const some = n => Math.floor(n) + (rnd() < n % 1 ? 1 : 0);
const WATER = 0, MUD = 1, DUST = 2, CALM = 240, HIT = 16;
const DRAG = [1.6, 0.7, 2.6], CURL = [2.6, 3.2, 3.4], CLEAR = [0.3, 0.26, 0.2];
const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _n = new THREE.Vector3(), _s = new THREE.Vector3(), _a = new THREE.Vector3();

export const earthOf = w => { const s = w.surf || {}, t = TINT[s.name] || TINT.Dirt; return s.soil && !s.soil.grain ? stain(t, w) : t; };

export class Muck {
  constructor(v, model, map) {
    this.v = v; this.model = model; this.hull = model.hull || null; this.map = map;
    this.car = map?.add(model) || null;
    this.grime = v.grime ||= new Grime();
    this.queue = new Float32Array(STAMPS * STAMP); this.n = 0;
    this.t = 0; this.idle = 0; this.shock = 0; this.was = v.vel.clone(); this.m = new Float64Array(9);
    this.stir = 0; this.sweep = null; this.up = new THREE.Vector3(); this.air = new THREE.Vector3(); this.on = new Float32Array(16);
    this.rate = 1 / 30;
  }

  clean() { this.grime.clean(this.v); this.n = 0; this.idle = 0; if (this.car) this.map.clean(this.car, new THREE.Vector4(0.27, 0.215, 0.15, 0.02)); }

  dab(u, v, r, long, turn, mud, water, dust, rub, rgb, soft) {
    if (this.n >= STAMPS) return;
    const Q = this.queue, o = this.n++ * STAMP;
    Q[o] = u; Q[o + 1] = v; Q[o + 2] = r; Q[o + 3] = long;
    Q[o + 4] = mud; Q[o + 5] = water; Q[o + 6] = dust; Q[o + 7] = rub;
    Q[o + 8] = rgb[0]; Q[o + 9] = rgb[1]; Q[o + 10] = rgb[2]; Q[o + 11] = mud + dust * 1.4;
    Q[o + 12] = turn; Q[o + 13] = rnd(); Q[o + 14] = soft; Q[o + 15] = 0;
  }

  land(x, y, z, nx, ny, nz, ml, soil, speed, rgb, kind) {
    const n = kind === WATER ? 1 : 2 + Math.min(7, Math.round(ml * 1.6 + 3 * rnd())), wide = 0.05 + 0.012 * Math.min(speed, 14);
    this.spot(x, y, z, nx, ny, nz, kind === WATER ? ml : ml * 0.45, soil, speed, rgb, kind);
    for (let i = 1; i < n; i++) {
      const a = rnd() * 6.283, r = wide * (0.3 + 1.5 * rnd() ** 2), c = Math.cos(a) * r, s = Math.sin(a) * r, l = Math.hypot(nx, nz) || 1, flat = Math.abs(ny) > 0.8;
      this.spot(x + (flat ? c : c * nz / l), y + (flat ? 0 : s), z + (flat ? s : -c * nx / l), nx, ny, nz, ml * 0.55 / (n - 1) * (0.3 + 1.4 * rnd()), soil, speed, rgb, kind);
    }
  }

  spot(x, y, z, nx, ny, nz, ml, soil, speed, rgb, kind) {
    const H = this.hull, cm = H.cell * 100, wide = kind === WATER ? 1.9 : 1.25, parts = clamp(Math.ceil(ml / 14), 1, 6), one = ml / parts;
    const r = clamp((0.15 + wide * Math.cbrt(one)) * (0.8 + 0.05 * Math.min(speed, 16)), 0.55, 11), mm = 10 * one / (1.9 * r * r);
    for (let i = 0; i < parts; i++) {
      const j = parts > 1 ? 0.012 * r : 0;
      H.spots(x + between(-j, j), y + between(-j, j), z + between(-j, j), nx, ny, nz, (u, v, k) => {
        const thin = 1 - soil, long = 1 + 0.5 * rnd() + (k < 0.7 ? 0.7 : 0), turn = rnd() * 6.283;
        if (kind === WATER) this.dab(u, v, r / cm, long, turn, mm * soil * 0.25, mm * 0.9, Math.min(0.4, mm * soil * 1.6), mm * thin * Math.min(1, speed / 7) * 0.35, rgb, 0.25);
        else this.dab(u, v, r / cm, long, turn, mm * (kind === MUD ? 1 : 0.35), mm * thin * 0.12, 0.05, 0, rgb, 0);
      });
    }
    this.idle = 0;
  }

  begin() {
    const e = this.m, { x, y, z, w } = this.v.quat;
    e[0] = 1 - 2 * (y * y + z * z); e[1] = 2 * (x * y + z * w); e[2] = 2 * (x * z - y * w);
    e[3] = 2 * (x * y - z * w); e[4] = 1 - 2 * (x * x + z * z); e[5] = 2 * (y * z + x * w);
    e[6] = 2 * (x * z + y * w); e[7] = 2 * (y * z - x * w); e[8] = 1 - 2 * (x * x + y * y);
  }

  fly(kind, px, py, pz, vx, vy, vz, on) {
    const { hull: H, v, m, air } = this, k = DRAG[kind], V = Math.hypot(air.x, air.z) + 0.6 * this.stir, curl = CURL[kind];
    const ax = air.x, ay = air.y, az = air.z, gx = -9.81 * this.up.x * (kind === DUST ? 0.05 : 1), gy = -9.81 * this.up.y * (kind === DUST ? 0.05 : 1), gz = -9.81 * this.up.z * (kind === DUST ? 0.05 : 1);
    const dx = px - v.pos.x, dy = py - v.pos.y, dz = pz - v.pos.z, rx = vx - v.vel.x, ry = vy - v.vel.y, rz = vz - v.vel.z;
    let x = dx * m[0] + dy * m[1] + dz * m[2], y = dx * m[3] + dy * m[4] + dz * m[5], z = dx * m[6] + dy * m[7] + dz * m[8];
    let a = rx * m[0] + ry * m[1] + rz * m[2], b = rx * m[3] + ry * m[4] + rz * m[5], c = rx * m[6] + ry * m[7] + rz * m[8];
    const beside = H.side - 0.06, sill = H.lo[1] + 0.42;
    let out = !H.at(x, y, z), eddy = between(-1, 1), lift = between(-0.4, 0.9);
    for (let t = 0; t < 1.1;) {
      const sp = Math.sqrt(a * a + b * b + c * c), h = Math.min(0.02, 0.03 / (sp + 0.01));
      t += h;
      if (rnd() < 0.06) { eddy = between(-1, 1); lift = between(-0.4, 0.9); }
      const near = V * curl;
      a += (gx + k * (ax - a) + near * (1.2 * eddy - (Math.abs(x) < beside ? 0.4 : y > sill ? 2.2 : 0) * Math.sign(x))) * h; b += (gy + k * (ay - b) + near * 0.4 * lift) * h; c += (gz + k * (az - c)) * h;
      x += a * h; y += b * h; z += c * h;
      if (y < H.lo[1] - 0.3 && b < 0 || Math.abs(x) > H.half + 0.9 || z > H.hi[2] + 1.5 || z < H.lo[2] - 1.5 || y > H.hi[1] + 1) return false;
      const at = H.cellAt(x, y, z);
      if (at < 0 || !H.solid[at]) { out = true; continue; }
      if (!out) continue;
      const L = H.lean, q = at * 3;
      on(x, y, z, a > 0 ? -L[q] : L[q], b > 0 ? -L[q + 1] : L[q + 1], c > 0 ? -L[q + 2] : L[q + 2], sp);
      return true;
    }
    return false;
  }

  off(kind, w, U, share, ml, soil, rgb) {
    this.stir = Math.min(U, 14);
    const { v } = this, R = v.R, P = w.P, f = w.fc, a = w.sc, L = v.vel, half = v.P.tire.width / 2, T = v.drivetrain.w[2 + w.i] * R, sg = T < -0.2 ? -1 : 1;
    const hit = (x, y, z, nx, ny, nz, sp) => this.land(x, y, z, nx, ny, nz, ml * (0.15 + 4.6 * rnd() ** 5), soil, sp, rgb, kind);
    if (rnd() < share) {
      const s = rnd() < 0.8 ? w.side : -w.side, o = U * between(0.06, 0.42) + 0.2, up = Math.min(5, U * between(0.08, 0.4) + between(0.2, 1)), fw = w.vcx * between(0.3, 1.35);
      this.fly(kind, P.x + a.x * s * half, P.y + 0.05, P.z + a.z * s * half, f.x * fw + a.x * s * o, up, f.z * fw + a.z * s * o, hit);
      return;
    }
    const th = 0.06 + 2.6 * clamp(7 / Math.max(U, 1), 0.35, 1) * rnd() ** 1.25, c = Math.cos(th), s = Math.sin(th), q = between(-1, 1), u = U * between(0.55, 1), side = q * (0.25 + 0.08 * U) + between(-0.1, 0.1) * U;
    this.fly(kind, P.x - f.x * sg * R * s + a.x * q * half, P.y + R * (1 - c) + 0.02, P.z - f.z * sg * R * s + a.z * q * half,
      L.x - f.x * sg * u * c + a.x * side, 0.6 * L.y - f.y * sg * u * c + u * s + 0.1, L.z - f.z * sg * u * c + a.z * side, hit);
  }

  strikes(splash, dt, waterAt, wet) {
    const { v, hull: H } = this, S = splash?.hits;
    if (S?.a) {
      for (let i = 0, a = S.a; i < S.n; i++) {
        const o = i * HIT;
        if (a[o + 14] !== 0) continue;
        const sp = Math.hypot(a[o + 3], a[o + 4], a[o + 5]) || 1, ml = a[o + 9];
        const sx = a[o + 3] / sp * 0.03, sy = a[o + 4] / sp * 0.03, sz = a[o + 5] / sp * 0.03, rgb = [a[o + 11], a[o + 12], a[o + 13]], parts = Math.min(6, Math.ceil(ml / 8));
        for (let j = 0; j < parts; j++) {
          let x = a[o] - 4 * sx + between(-0.12, 0.12), y = a[o + 1] - 4 * sy + between(-0.12, 0.12), z = a[o + 2] - 4 * sz + between(-0.12, 0.12), k = 0;
          while (k < 34 && !H.at(x, y, z)) { x += sx; y += sy; z += sz; k++; }
          if (k < 34) this.land(x, y, z, a[o + 6], a[o + 7], a[o + 8], ml / parts, a[o + 10], sp, rgb, WATER);
        }
      }
    }
    for (const w of v.wheels) {
      const s = w.surf || {}, depth = waterAt ? Math.max(0, waterAt(w.hub.x, w.hub.z) - (w.hub.y - v.R)) : 0, spin = Math.abs(v.drivetrain.w[2 + w.i]) * v.R, roll = Math.max(spin, Math.abs(w.vcx || 0)), slip = Math.min(w.slipVel || 0, 16);
      const bed = s.mud || s.soil && !s.soil.grain, rgb = earthOf(w);
      if (depth > (s.mud ? 0.2 : 0.03)) {
        if (S?.a) continue;
        const deep = clamp((depth - 0.45) / 0.4, 0, 1), k = Math.min(1, depth / 0.14) * (1 - 0.8 * deep);
        for (let n = some(Math.min(170, roll * 14 * k) * dt); n > 0; n--) this.off(WATER, w, roll, 0.6, 6, bed ? 0.09 : 0.02, rgb);
        continue;
      }
      if (!w.contact || w.FnAvg < 300) continue;
      const load = Math.min(1.5, w.FnAvg / 5200), soft = s.soft || 0, mud = s.mud ? 1 : s.soil && soft ? clamp(Math.max(w.mire || 0, wet * soft * 1.4 - 0.1), 0, 1) : 0;
      if (mud > 0.04 && roll > 0.8) for (let n = some(Math.min(900, (30 * roll ** 0.85 + slip * 60 + (v.coat?.thrown[w.i] || 0) * 150) * mud * load * 1.5) * dt); n > 0; n--) this.off(MUD, w, roll, 0.5, 4, depth > 0.03 ? 0.5 : 0.75, rgb);
      if (!S?.a && wet > 0.15 && roll > 3) for (let n = some((roll - 2.5) * 3.5 * wet * dt); n > 0; n--) this.off(WATER, w, roll, 0.3, 1.2, s.soil ? 0.14 : 0.05, s.soil ? rgb : CLEAR);
    }
  }

  dusts(dt, wet, splash) {
    const { v, hull: H, m } = this, V = Math.abs(v.speed || 0);
    let all = 0, rgb = null;
    for (const w of v.wheels) {
      const s = w.surf || {}, roll = Math.max(Math.abs(w.vcx || 0), Math.abs(v.drivetrain.w[2 + w.i]) * v.R);
      if (!w.contact || !s.dust || roll < 1.5) continue;
      const k = s.dust * (1 - Math.min(1, Math.max(wet, splash?.damp?.[w.i] || 0) * 1.4)) * Math.min(1, roll / 14);
      if (k <= 0.01) continue;
      all += k; rgb = earthOf(w);
      this.stir = roll * 0.5;
      const c = rgb.map(x => x * 1.12), on = (x, y, z, nx, ny, nz) => H.spots(x, y, z, nx, ny, nz, (a, b, q) => this.dab(a, b, between(7, 19), 1 + rnd(), rnd() * 6.283, 0, 0, 0.05 * q, 0, c, 1));
      for (let n = some(40 * k * dt); n > 0; n--) {
        const u = roll * between(0.1, 0.5), side = between(-1, 1);
        this.fly(DUST, w.P.x + w.sc.x * side * 0.2, w.P.y + between(0.05, 0.4), w.P.z + w.sc.z * side * 0.2, v.vel.x * 0.4 + w.sc.x * side * u, between(0.2, 1) + 0.1 * roll, v.vel.z * 0.4 + w.sc.z * side * u, on);
      }
    }
    if (!rgb || V < 3) return;
    const c = rgb.map(x => x * 1.12), back = v.vel.dot(v.fwd) >= 0 ? 1 : -1;
    for (let n = some(45 * all / v.wheels.length * dt * Math.min(1, V / 12)); n > 0; n--) {
      const x = between(-0.95, 0.95) * H.half, y = H.lo[1] + (H.hi[1] - H.lo[1]) * rnd() ** 1.5;
      for (let i = 0, z = back > 0 ? H.hi[2] + 0.05 : H.lo[2] - 0.05; i < 20; i++, z -= back * 0.04) if (H.at(x, y, z)) { H.spots(x, y, z, 0, 0, back, (a, b) => this.dab(a, b, between(9, 22), 1.4, rnd() * 6.283, 0, 0, 0.055, 0, c, 1)); break; }
    }
    this.idle = 0;
  }

  rubs(dt, wet) {
    const { v, hull: H } = this, C = v.crush, inv = _q.copy(v.quat).invert(), cm = H.cell * 100;
    if (!C) return;
    const skip = Math.max(1, Math.ceil(C.n / 40));
    for (let i = rnd() * skip | 0; i < C.n; i += skip) {
      const h = C.hits[i];
      if (h.box.zone.wheel || h.other || !(h.fn > 0)) continue;
      const s = v.surfaceAt(h.c, h.P) || {}, w = v.wheels[0];
      _p.copy(h.P).sub(v.pos).applyQuaternion(inv); _n.copy(h.n).negate().applyQuaternion(inv);
      const vn = h.vx * h.n.x + h.vy * h.n.y + h.vz * h.n.z, go = Math.min(h.vt, 8);
      _s.set(h.vx - h.n.x * vn, h.vy - h.n.y * vn, h.vz - h.n.z * vn).applyQuaternion(inv);
      const soft = s.mud ? 1 : s.soil ? (s.soft || 0) * (0.15 + 0.85 * wet) : 0, rgb = s.soil ? stain(TINT[s.name] || TINT.Dirt, s.soil.grain ? {} : w) : CLEAR, k = dt * skip * Math.min(1, 0.3 + h.x * 8) * (0.4 + go);
      H.spots(_p.x, _p.y, _p.z, _n.x, _n.y, _n.z, (a, b, q) => {
        const along = Math.abs(_n.y) > 0.6 ? Math.atan2(_s.x, _s.z) : Math.abs(_n.x) > 0.6 ? Math.atan2(_s.y, _s.z) : Math.atan2(_s.y, _s.x);
        this.dab(a, b, between(5, 10) / cm, 1.3 + 0.25 * go, along, soft * 26 * k * q, soft * 0.4 * k, s.soil ? (1 - soft) * 2.2 * k : 0.1 * k, (1 - soft) * 1.4 * go * dt * skip, rgb, 0.15);
      });
      this.idle = 0;
    }
  }

  update(dt, { waterAt, rain = 0, wet = 0, splash = null, wipers = null, wind = null, own = true }) {
    const { v, car, hull: H } = this;
    if (!(dt > 0)) return;
    this.grime.update(dt, v, this.model.muck, waterAt, rain, wet);
    if (!car) return;
    this.begin();
    const m = this.m, hit = _a.subVectors(v.vel, this.was).length() / dt;
    this.was.copy(v.vel);
    if (hit < 900) this.shock = Math.max(this.shock * Math.exp(-dt * 6), clamp((hit - 28) / 160, 0, 1));
    this.up.set(m[1], m[4], m[7]);
    const ax = (wind?.x || 0) - v.vel.x, ay = -v.vel.y, az = (wind?.z || 0) - v.vel.z;
    this.air.set(ax * m[0] + ay * m[1] + az * m[2], ax * m[3] + ay * m[4] + az * m[5], ax * m[6] + ay * m[7] + az * m[8]);
    if (own && v.vel.lengthSq() + v.angVel.lengthSq() + v.wheels.reduce((s, w) => s + Math.abs(w.slipVel || 0), 0) > 0.05) { this.strikes(splash, dt, waterAt, wet); this.dusts(dt, wet, splash); }
    this.rubs(dt, wet);
    if (wipers?.moving && wipers.arms.length) { const s = this.sweep ||= [9, -9]; s[0] = Math.min(s[0], wipers.angle, wipers.from); s[1] = Math.max(s[1], wipers.angle, wipers.from); }

    const level = waterAt ? waterAt(v.pos.x, v.pos.z) - v.pos.y : -99, under = level > H.lo[1];
    if (rain > 0.02 || under) this.idle = 0;
    this.idle += dt;
    this.t += dt;
    const rate = own ? this.map.fine > 1 ? 2 * this.rate : this.rate : 0.1;
    if (this.t < rate || this.idle > CALM && !this.n && !(this.shock > 0.05)) return;
    const h = Math.min(this.t, 0.1), n = this.n, V = v.vel.length(), w0 = v.wheels[0];
    this.t = 0; this.n = 0;
    if (n) this.map.stamps.set(this.queue.subarray(0, n * STAMP));
    const { up, air, on } = this, fall = (x, y, z) => Math.max(0, x * (8 * up.x - air.x) + y * (8 * up.y - air.y) + z * (8 * up.z - air.z)) / 8;
    on.fill(0);
    on[0] = 0.14 + 0.7 * fall(-1, 0, 0); on[2] = 0.14 + 0.7 * fall(1, 0, 0); on[8] = Math.min(2, fall(0, 1, 0));
    on[12] = 0.14 + 0.7 * fall(0, 0, -1); on[14] = 0.7 * on[12]; on[13] = 0.14 + 0.7 * fall(0, 0, 1); on[15] = 0.7 * on[13];
    this.map.step(car, n, U => {
      U.uG.value.copy(up).negate(); U.uDt.value = h; U.uRain.value = rain; U.uRainOn.value = on; U.uShock.value = this.shock;
      U.uDry.value = 0.011 * (1 - Math.min(1, rain * 1.5)) * (1 - 0.5 * wet) * (1 + Math.min(V, 30) / 15);
      U.uDrift.value = clamp(air.z * Math.abs(air.z) / 900, -0.8, 0.8);
      U.uPool.value.set(up.x, up.y, up.z, under ? level : -99); U.uRush.value = Math.min(3, V / 2.5);
      if (under) { const s = w0.surf || {}, c = earthOf(w0); U.uMurk.value.set(c[0], c[1], c[2], s.mud ? 1 : s.soil && !s.soil.grain ? 0.8 : 0.35); }
      const s = this.sweep;
      for (let i = 0; i < 2; i++) if (s && wipers?.arms[i]) { const P = wipers.arms[i]; U.uWipe.value[i].set(this.pivot(P), s[0] - 0.03, 1.425, s[1] + 0.03); } else U.uWipe.value[i].set(0, 0, 0, 0);
    });
    this.sweep = null;
  }

  pivot(arm) { return arm.userData.pivot ??= _p.setFromMatrixPosition(arm.matrixWorld).applyMatrix4(this.model.muck.uniforms.uMuckM.value).x; }
}
