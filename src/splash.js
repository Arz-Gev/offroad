import { WATER, MUD, CRUMB, DENSE, dye } from './spray.js';
import { PLOUGH, TREAD, CROWN, BOW } from './plume.js';
import { EARTH } from './particles.js';
import { LEAF, CLOD } from './bits.js';
import { SOIL_LIST } from './vehicle/tire.js';
import { FLY } from './world/soil.js';
import { earthly, newEarth, stain } from './world/earth.js';
import { ORIGIN } from './world/origin.js';

const rnd = Math.random, between = (a, b) => a + (b - a) * rnd(), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const CLEAR = dye(0.88, 0.94, 0.96), MURKY = dye(0.36, 0.285, 0.2), TURF = [0.1, 0.14, 0.04];
const SOILS = ['dirt', 'grass', 'mud', 'sand', 'gravel'], COLS = SOILS.map(k => dye(...EARTH[k])), GREEN = dye(...TURF);
const HARD = { Asphalt: 1, Concrete: 1, Rock: 0.7, Wood: 0.6 }, LOOSE = { Gravel: 0.3, Dirt: 0.22, Grass: 0.12, Sand: 0.05, Mud: 0.2 };
const HOPS = [0.02, 0.04, 0.07, 0.11, 0.16, 0.22, 0.3, 0.4, 0.55];
export const HIT = 16;
const HITS = 256;
const stains = new Map();
const part = (c, k) => ((c / 256 ** k | 0) % 256 / 255) ** 2;
export const soiled = (c, e = 0.5) => {
  const q = Math.round(e * 16), key = c * 32 + q;
  let v = stains.get(key);
  if (v === undefined) { const E = earthly(q / 16, newEarth()).rgb; stains.set(key, v = dye(part(c, 0) * E[0], part(c, 1) * E[1], part(c, 2) * E[2])); }
  return v;
};
const murk = w => soiled(MURKY, w.earth?.e);
const murky = w => w.surf.mud || w.surf.soil && !w.surf.soil.grain;
export const colOf = (name, e) => { const k = Math.max(0, SOILS.indexOf(name)); return k < 3 ? soiled(COLS[k], e) : COLS[k]; };

export class Splash {
  constructor({ spray, plume, dust, bits, soil, movers, waterAt }) {
    Object.assign(this, { spray, plume, dust, bits, soil, movers, waterAt, wake: null });
    this.f = { x: 0, y: 0, z: 0 }; this.a = { x: 0, y: 0, z: 0 };
    this.time = 0; this.soaked = []; this.tread = []; this.damp = dust.damp = []; this.drip = this.splashed = 0; this.plunges = []; this.plops = []; this.dipped = new WeakMap(); this.wading = 0;
    this.rain = 0; this.hits = { a: new Float32Array(HITS * HIT), n: 0 }; this.flying = [];
  }

  throwOff(kind, v, w, T, n, lo, hi, r0, r1, col, { len = 1, k0 = 0.55, k1 = 1, pull = 0.35, loose = 0.05, dt = 0.016 } = {}) {
    const sg = T < 0 ? -1 : 1, S = Math.abs(T), open = clamp(9 / Math.max(S, 1), 0.32, 1), R = v.R, P = w.P, f = w.fc, a = w.sc, W = v.P.tire.width, L = v.vel;
    for (; n > 0; n--) {
      const th = lo + (hi * open - lo) * Math.pow(rnd(), 1.35), c = Math.cos(th), s = Math.sin(th), off = rnd() - 0.5, U = S * between(k0, k1), side = off * (0.4 + 0.1 * S) + (rnd() - 0.5) * (0.2 + 0.03 * S), b = rnd() * dt, m = len > 1 ? Math.max(1, Math.round(len * between(0.5, 1.4))) : 1;
      const x = P.x - f.x * sg * R * s + a.x * off * W - L.x * b, y = P.y + R * (1 - c) + 0.015, z = P.z - f.z * sg * R * s + a.z * off * W - L.z * b, vx = L.x - f.x * sg * U * c + a.x * side, vy = 0.6 * L.y - f.y * sg * U * c + U * s + 0.1, vz = L.z - f.z * sg * U * c + a.z * side, r = r0 + (r1 - r0) * Math.pow(rnd(), 2.6);
      if (m > 1) this.spray.strand(kind, m, x, y, z, vx, vy, vz, r, col, { pull, loose, back: b }); else this.spray.put(kind, x, y, z, vx, vy, vz, r, col, { back: b });
    }
  }

  filmAt(w, wet) {
    const name = w.surf.name, k = HARD[name] ?? LOOSE[name] ?? 0.15, x = w.P.x + ORIGIN.x, z = w.P.z + ORIGIN.z;
    const low = 0.5 + 0.3 * Math.sin(x * 0.37 + 1.7 * Math.sin(z * 0.23)) + 0.2 * Math.sin(z * 0.61 + 2.1 * Math.sin(x * 0.19));
    return k * wet * wet * (0.35 + 0.75 * this.rain) * (0.45 + 1.3 * low * low);
  }

  fling(kind, v, w, x, y, z, vx, vy, vz, r, ml, soil, col) {
    if (!(ml > 1e-3) || this.flying.length > 1200) return;
    const S = this.spray, k = clamp(DENSE[kind] * (0.6 * Math.hypot(vx, vy, vz) + 3) / r, 0.25, 16), g = 9.81 / k, B = v.P.colliders;
    let a = 0;
    for (const t of HOPS) {
      if (y - g * t + (vy + g) * (1 - Math.exp(-k * t)) / k < w.P.y - 0.4) return;
      if (S.inside(x, y, z, vx, vy, vz, k, g, t)) {
        if (a === 0) return;
        let b = t;
        for (let j = 0; j < 5; j++) { const c = (a + b) / 2; if (S.inside(x, y, z, vx, vy, vz, k, g, c)) b = c; else a = c; }
        S.inside(x, y, z, vx, vy, vz, k, g, b);
        const [lx, ly, lz] = S.at, e = Math.exp(-k * b), m = S.m, L = v.vel, X = S.gx + (vx - S.gx) * e - L.x, Y = -g + (vy + g) * e - L.y, Z = S.gz + (vz - S.gz) * e - L.z;
        let n = 0, best = 1e9, sg = 1;
        for (const q of B) {
          const d = [lx - q[0], ly - q[1], lz - q[2]];
          if (Math.abs(d[0]) > q[3] || Math.abs(d[1]) > q[4] || Math.abs(d[2]) > q[5]) continue;
          for (let i = 0; i < 3; i++) { const gap = q[3 + i] - Math.abs(d[i]); if (gap < best) { best = gap; n = i; sg = Math.sign(d[i]) || 1; } }
        }
        this.flying.push([this.time + b, lx, ly, lz, X * m[0] + Y * m[1] + Z * m[2], X * m[3] + Y * m[4] + Z * m[5], X * m[6] + Y * m[7] + Z * m[8], n === 0 ? sg : 0, n === 1 ? sg : 0, n === 2 ? sg : 0, ml, soil, part(col, 0), part(col, 1), part(col, 2), kind, r]);
        return;
      }
      a = t;
    }
  }

  land() {
    const H = this.hits, F = this.flying;
    H.n = 0;
    for (let i = F.length - 1; i >= 0; i--) {
      if (F[i][0] > this.time) continue;
      if (H.n < HITS) { for (let q = 0; q < HIT; q++) H.a[H.n * HIT + q] = F[i][q + 1]; H.n++; }
      F[i] = F[F.length - 1]; F.pop();
    }
  }

  throwAt(kind, v, w, T, dt, ml, r, soil, col, wide = 1.2, n = 4) {
    const sg = T < 0 ? -1 : 1, U0 = Math.abs(T), open = clamp(9 / Math.max(U0, 1), 0.32, 1), R = v.R, P = w.P, f = w.fc, a = w.sc, L = v.vel;
    for (let i = 0; i < n; i++) {
      const th = 0.05 + wide * open * Math.pow(rnd(), 1.4), c = Math.cos(th), s = Math.sin(th), off = rnd() - 0.5, U = U0 * between(0.55, 1), side = off * (0.4 + 0.09 * U0);
      this.fling(kind, v, w, P.x - f.x * sg * R * s + a.x * off * 0.24, P.y + R * (1 - c) + 0.015, P.z - f.z * sg * R * s + a.z * off * 0.24, L.x - f.x * sg * U * c + a.x * side, 0.6 * L.y + U * s + 0.1, L.z - f.z * sg * U * c + a.z * side, r * between(0.6, 1.5), ml * dt / n, soil, col);
    }
  }

  measure(v) {
    const B = v.P.colliders, cab = B.reduce((a, b) => (b[3] * b[4] * b[5] > a[3] * a[4] * a[5] ? b : a)), z = cab[2] - cab[5], top = cab[1] + cab[4];
    this.car = v; this.front = Math.max(...B.map(c => c[5] - c[2])); this.tail = Math.max(...B.map(c => c[5] + c[2]));
    this.face = { half: cab[3], z, top, hood: Math.max(cab[1] - cab[4], ...B.filter(c => c[2] - c[5] < z && c[1] + c[4] < top - 0.2).map(c => c[1] + c[4])) };
  }

  ahead(kind, v, w, n, r0, r1, len, col, dt) {
    const S = this.spray, m = S.m, F = this.face, P = w.P, L = v.vel, X = P.x - v.pos.x, Y = P.y - v.pos.y, Z = P.z - v.pos.z, sx = X * m[0] + Y * m[1] + Z * m[2], sy = X * m[3] + Y * m[4] + Z * m[5], V = Math.hypot(L.x, L.y, L.z);
    for (; n > 0; n--) {
      const t = between(0.4, 0.74), x = sx + between(-0.35, 0.35), y = sy + between(0.3, 0.9), z = -this.front - between(0.06, 0.7), r = r0 + (r1 - r0) * Math.pow(rnd(), 2);
      const dx = between(-0.95, 0.95) * F.half - x, dy = F.hood + (F.top - F.hood) * between(-0.35, 1.15) - y, dz = F.z - z, k = clamp(DENSE[kind] * (0.6 * V + 4) / r, 0.25, 16), q = (1 - Math.exp(-k * t)) / k, g = 9.81 / k, b = rnd() * dt;
      const vx = (dx * m[0] + dy * m[3] + dz * m[6] + L.x * t) / q, vy = (dx * m[1] + dy * m[4] + dz * m[7] + L.y * t + g * t) / q - g, vz = (dx * m[2] + dy * m[5] + dz * m[8] + L.z * t) / q;
      S.strand(kind, len > 1 ? Math.max(1, Math.round(len * between(0.4, 1.5))) : 1, v.pos.x + x * m[0] + y * m[3] + z * m[6] - L.x * b, v.pos.y + x * m[1] + y * m[4] + z * m[7], v.pos.z + x * m[2] + y * m[5] + z * m[8] - L.z * b, vx, vy, vz, r, col, { pull: 0.06, loose: 0.022, back: b });
    }
  }

  shore(w) {
    if (!this.waterAt) return 0;
    const P = w.P, a = w.sc, level = Math.max(this.waterAt(P.x + a.x * 1.4, P.z + a.z * 1.4), this.waterAt(P.x - a.x * 1.4, P.z - a.z * 1.4));
    return clamp(1 - (P.y - level) / 0.6, 0, 1);
  }

  wetAt(p) {
    if (!this.waterAt) return 0;
    let l = this.waterAt(p.x, p.z);
    for (let i = 0; i < 4; i++) l = Math.max(l, this.waterAt(p.x + (i < 2 ? i * 3 - 1.5 : 0), p.z + (i < 2 ? 0 : i * 3 - 7.5)));
    return Math.max(this.splashed * 0.8, clamp(1.4 - (p.y - l) / 0.8, 0, 1));
  }

  plough(v, w, depth, k, speed, times = 1) {
    const { f, a, plume: P } = this, wl = w.P.y + depth, col = murky(w) ? murk(w) : CLEAR;
    f.x = (w.fc.x * w.vcx + w.sc.x * w.vcy) / speed; f.z = (w.fc.z * w.vcx + w.sc.z * w.vcy) / speed; a.x = -f.z; a.z = f.x;
    const side = (a.x * w.sc.x + a.z * w.sc.z >= 0 ? 1 : -1) * w.side;
    for (let i = 0; i < times; i++) P.add(PLOUGH, WATER, w.P.x, wl, w.P.z, v.vel, f, a, speed, v.P.tire.width * 0.5 + 0.05, { strength: Math.min(1, Math.pow(speed / 12, 1.2)) * k, haze: Math.min(1, Math.pow(speed / 14, 2)), col, side, key: w.i * 0.61 + 0.1 });
    if (times > 1) for (let i = 0; i < times - 1; i++) P.add(CROWN, WATER, w.P.x, wl, w.P.z, v.vel, f, a, 1.6 + 0.42 * speed, 0.3, { strength: Math.min(1, speed / 11), haze: Math.min(1, speed / 14), col });
  }

  off(kind, v, w, T, strength, col, size = 1, film = 1, haze = 0) {
    if (strength > 0.004) this.plume.add(TREAD, kind, w.P.x, w.P.y, w.P.z, v.vel, w.fc, w.sc, Math.abs(T), v.P.tire.width * 0.5, { strength, size, col, film, haze, R: v.R, side: w.side, sign: T < 0 ? -1 : 1 });
  }

  sheet(v, w, depth, dt, burst = 0) {
    const S = this.spray, speed = Math.hypot(w.vcx, w.vcy), P = w.P, f = w.fc, a = w.sc, sg = w.vcx < 0 ? -1 : 1, half = v.P.tire.width * 0.42, wl = P.y + depth, t = this.time, L = v.vel;
    const deep = clamp((depth - 0.4) / 0.4, 0, 1), k = Math.min(1, depth / 0.14) * (1 - 0.5 * deep), col = murky(w) ? murk(w) : CLEAR;
    for (let n = burst ? S.many(burst) : S.many(Math.max(0, speed - 0.5) * 24 * k * dt); n > 0; n--) {
      const side = rnd() < 0.66 ? w.side : -w.side, s = rnd(), az = 0.18 + 1.2 * s, b = rnd() * dt;
      const finger = 0.5 + 0.5 * Math.sin(s * 11 + t * 17 + w.i * 2.4 + side) * Math.sin(s * 26 - t * 29 + w.i * 1.7);
      const el = 0.26 + 0.46 * Math.sin(Math.PI * Math.min(1, s * 0.8 + 0.14)) + 0.14 * finger + 0.12 * (rnd() - 0.5) + (burst ? 0.22 * rnd() : 0), U = speed * (0.52 + 0.62 * finger) * (0.45 + 0.6 * Math.sqrt(rnd())) + 0.35, ce = Math.cos(el) * U;
      const fw = sg * ce * Math.cos(az), out = side * ce * Math.sin(az), up = U * Math.sin(el), r = (0.0011 + 0.0052 * Math.pow(rnd(), 2.6)) * (0.75 + 0.8 * finger);
      const x = P.x + f.x * sg * 0.24 * (1 - s) + a.x * side * half * (0.4 + s) - L.x * b, z = P.z + f.z * sg * 0.24 * (1 - s) + a.z * side * half * (0.4 + s) - L.z * b;
      if (finger > 0.6 && rnd() < 0.16) S.strand(WATER, 5, x, wl + 0.01, z, f.x * fw + a.x * out, up, f.z * fw + a.z * out, r * 1.7, col, { pull: 0.3, loose: 0.035, back: b });
      else S.put(WATER, x, wl + 0.01, z, f.x * fw + a.x * out + (rnd() - 0.5) * 0.3, up, f.z * fw + a.z * out + (rnd() - 0.5) * 0.3, r, col, { back: b });
    }
  }

  nose(v, dt) {
    const H = v.hydro, speed = v.vel.dot(v.fwd), S = this.spray;
    if (!(H?.wading > 0) || Math.abs(speed) < 1) return;
    const sg = speed < 0 ? -1 : 1, V = Math.abs(speed), half = v.P.track / 2 + 0.1, t = this.time;
    const nose = sg > 0 ? this.front : this.tail;
    const mx = v.pos.x + v.fwd.x * sg * nose, mz = v.pos.z + v.fwd.z * sg * nose, lvl = this.waterAt(mx, mz);
    if (lvl > v.pos.y + v.fwd.y * sg * nose + 0.42 && this.plume.due(40)) this.plume.add(BOW, WATER, mx, lvl, mz, v.vel, v.fwd, v.right, V, half, { strength: Math.min(1, V / 7) * Math.min(1, H.wading * 2), haze: Math.min(1, V / 14), col: CLEAR, sign: sg });
    for (let n = S.many(Math.min(90, 10 + V * 12) * Math.min(1, H.wading * 2) * dt); n > 0; n--) {
      const u = between(-1, 1), x = v.pos.x + v.fwd.x * sg * nose + v.right.x * u * half, z = v.pos.z + v.fwd.z * sg * nose + v.right.z * u * half, wl = this.waterAt(x, z);
      if (!(wl > v.pos.y + v.fwd.y * sg * nose + 0.42)) continue;
      const finger = 0.5 + 0.5 * Math.sin(u * 9 + t * 11) * Math.sin(u * 23 - t * 17), fw = speed * between(0.75, 1.25), out = u * (0.6 + V * 0.4) + (rnd() - 0.5) * 0.4, up = Math.min(4, V * (0.1 + 0.3 * finger * rnd()) + 0.3);
      S.put(WATER, x, wl + 0.01, z, v.fwd.x * fw + v.right.x * out, up, v.fwd.z * fw + v.right.z * out, 0.0014 + 0.005 * Math.pow(rnd(), 2.4), CLEAR, { back: rnd() * dt });
    }
  }

  drips(v, dt) {
    const H = v.hydro, S = this.spray, m = S.m, L = v.vel;
    this.drip = H?.wading > 0.05 ? Math.min(1, this.drip + dt * 1.5) : Math.max(0, this.drip - dt / 14);
    if (this.drip < 0.02) return;
    for (let n = S.many(130 * this.drip * this.drip * dt); n > 0; n--) {
      const c = v.P.colliders[(rnd() * v.P.colliders.length) | 0];
      if (c[1] - c[4] > 0.75) continue;
      const edge = rnd() < 0.5, x = c[0] + c[3] * (edge ? (rnd() < 0.5 ? -1 : 1) : between(-1, 1)), z = c[2] + c[5] * (edge ? between(-1, 1) : rnd() < 0.5 ? -1 : 1), y = c[1] - c[4] - 0.02;
      const X = v.pos.x + m[0] * x + m[3] * y + m[6] * z, Y = v.pos.y + m[1] * x + m[4] * y + m[7] * z, Z = v.pos.z + m[2] * x + m[5] * y + m[8] * z;
      if (this.waterAt(X, Z) > Y) continue;
      S.put(WATER, X, Y, Z, L.x + between(-0.15, 0.15), L.y - 0.1, L.z + between(-0.15, 0.15), between(0.0018, 0.0034), CLEAR, { own: false, back: rnd() * dt });
    }
  }

  dug(wet) {
    const { soil, spray: S } = this, N = soil.news;
    for (let i = 0; i < soil.fresh; i++) {
      const o = i * FLY, vol = N[o + 6], id = N[o + 9], g = SOIL_LIST[id], sticky = g.mud || !g.grain && wet > 0.45, own = N[o + 10] >= 0, x = N[o], y = N[o + 1], z = N[o + 2], vx = N[o + 3], vy = N[o + 4], vz = N[o + 5], sp = Math.hypot(vx, vy, vz), j = 0.1 * sp + 0.15;
      const land = soil.land, e = land && !g.grain ? land.kind(x, z) : 0.5, col = soiled(COLS[id] ?? COLS[0], e), grass = id === 1;
      if (sticky && rnd() < 0.6) for (let n = S.many(1 + vol * 6e4); n > 0; n--) S.strand(MUD, 7, x + between(-0.05, 0.05), y, z + between(-0.05, 0.05), vx + between(-j, j), vy + between(-j, j), vz + between(-j, j), between(0.0024, 0.0075), col, { pull: 0.5, loose: 0.05, own });
      for (let n = S.many(clamp(vol * 8e5, 4, 22)); n > 0; n--) {
        const r = 0.0012 + 0.0115 * Math.pow(rnd(), 4.2), slow = 1 - 0.25 * rnd();
        S.put(sticky ? MUD : CRUMB, x + between(-0.05, 0.05), y + between(-0.01, 0.04), z + between(-0.05, 0.05), vx * slow + between(-j, j), vy * slow + between(-j, j), vz * slow + between(-j, j), r, grass && rnd() < 0.28 ? GREEN : col, { own });
      }
      if (!g.grain && rnd() < 0.05) S.put(sticky ? MUD : CRUMB, x, y, z, vx, vy, vz, between(0.01, 0.024), col, { own });
      if (!g.grain && this.bits && rnd() < 0.05) this.bits.add(CLOD, x, y, z, vx, vy, vz, between(0.02, 0.055), EARTH[SOILS[id]] || EARTH.dirt, 20);
      if (grass && this.bits && rnd() < 0.3) this.bits.add(LEAF, x, y, z, vx * between(0.6, 1), vy, vz * between(0.6, 1), between(0.02, 0.05), TURF, 14);
    }
    soil.fresh = 0;
  }

  burst(kind, x, y, z, n, { speed = 3, up = 2.5, r = 0.012, col = COLS[0], vx = 0, vy = 0, vz = 0, wide = 0.15, own = false } = {}) {
    for (n = this.spray.many(n); n > 0; n--) {
      const a = rnd() * 6.2832, s = speed * Math.sqrt(rnd()), c = Math.cos(a), d = Math.sin(a);
      this.spray.put(kind, x + c * wide * rnd(), y + 0.02, z + d * wide * rnd(), vx + c * s, vy + up * (0.25 + 0.85 * rnd()), vz + d * s, 0.0016 + r * Math.pow(rnd(), 3), col, { own });
    }
  }

  plop(x, z, v, r, vx = 0, vz = 0) {
    const S = this.spray, P = this.plume, y = this.waterAt(x, z), k = clamp(v / 8, 0, 1), wide = clamp(r, 0.06, 1.8), full = clamp(k * (0.5 + wide), 0, 1);
    if (!(y > -1e8)) return;
    const up = (1.2 + 1.05 * Math.min(v, 14)) * (0.75 + 0.35 * Math.min(1, wide)), size = 0.7 + 0.75 * wide;
    for (let i = Math.round(1 + 5 * full * Math.min(1, wide * 1.6)); i > 0; i--) P.burst(WATER, x, y, z, up * between(0.65, 1), wide * between(0.55, 0.95), between(0.45, 1), full, CLEAR, size);
    if (wide > 0.2) P.burst(WATER, x, y, z, up * 1.2, wide * 0.3, 0.24, full, CLEAR, size * 0.9, 0.14 + 0.12 * wide);
    for (let n = S.many((60 + 1500 * wide * wide) * (0.15 + k)); n > 0; n--) {
      const a = rnd() * 6.2832, out = up * between(0.12, 0.6) * Math.sqrt(rnd()), c = Math.cos(a), s = Math.sin(a), q = wide * between(0.5, 1);
      S.put(WATER, x + c * q, y + 0.02, z + s * q, c * out + vx * 0.25, up * (0.25 + 0.85 * rnd()), s * out + vz * 0.25, 0.0014 + 0.0062 * Math.pow(rnd(), 2.6) * (0.6 + 0.5 * wide), CLEAR, { own: false });
    }
    this.wake?.hit(x, z, 0.16 + 0.8 * wide, 0.03 + 0.13 * k * Math.min(1, wide), 0.3 + 0.6 * full);
    if (this.plops.length < 12) this.plops.push({ x, y, z, k: Math.min(1, k * (0.3 + 0.9 * wide)), r: wide });
  }

  dip(it, p, r, vx, vy, vz) {
    const level = this.waterAt(p.x, p.z), under = p.y - 0.5 * r < level, was = this.dipped.get(it), v = Math.hypot(vx, 1.3 * vy, vz);
    if (under !== was) this.dipped.set(it, under);
    if (under && was === false && v > 0.8) this.plop(p.x, p.z, v, r, vx, vz);
    else if (under && p.y + r > level && v > 1.6 && rnd() < 0.12) this.burst(WATER, p.x, level, p.z, 40 * r * v, { speed: 0.4 * v, up: 0.6 * v, r: 0.005, col: CLEAR, vx: 0.3 * vx, vz: 0.3 * vz, wide: r });
  }

  falls(v, movers) {
    for (const it of movers?.live || []) if (it.body) this.dip(it, it.body.translation(), it.kind === 'log' ? Math.min(1, it.size + 0.35) : it.size * 0.8, it.vx, it.vy, it.vz);
    if (v.loose?.wild) for (const p of v.loose.parts) if (p.body) { const l = p.body.linvel(); this.dip(p, p.body.translation(), clamp(Math.cbrt((p.d.kg || 4) / 180), 0.12, 0.5), l.x, l.y, l.z); }
    const wading = v.hydro?.wading || 0;
    if (wading > 0.3 && this.wading <= 0.3 && v.vel.y < -2.2) for (let i = 0; i < 8; i++) {
      const a = this.face.half + 0.2, side = i < 6 ? (i & 1 ? a : -a) : 0, l = i < 6 ? ((i >> 1) - 1) * 0.8 * this.front : i < 7 ? this.front : -this.tail;
      this.plop(v.pos.x + v.right.x * side + v.fwd.x * l, v.pos.z + v.right.z * side + v.fwd.z * l, -v.vel.y * between(0.9, 1.4), between(0.45, 0.75), v.right.x * side * 3 + v.fwd.x * l, v.right.z * side * 3 + v.fwd.z * l);
    }
    this.wading = wading;
  }

  felled(e) {
    if (!this.waterAt) return;
    for (let i = 1; i < 7; i++) {
      const l = e.len * i / 6, x = e.bx + e.dx * l, z = e.bz + e.dz * l;
      if (this.waterAt(x, z) > e.y - 0.5) this.plop(x, z, 3 + 8 * e.power * i / 6, 0.35 + 0.5 * i / 6, e.dx, e.dz);
    }
  }

  update(v, dt, on = true) {
    this.time += dt; this.plunges.length = 0; this.land();
    const S = this.spray, wet = this.dust.wet || 0;
    if (!on || !(dt > 0)) { this.soil.fresh = 0; return; }
    S.begin(v); this.plume.begin(v);
    if (this.car !== v) this.measure(v);
    this.splashed = Math.max(0, this.splashed - dt / 5);
    for (let i = 0; i < v.wheels.length; i++) {
      const w = v.wheels[i], T = v.drivetrain.w[2 + i] * v.R, spin = Math.abs(T), s = w.surf, depth = this.waterAt ? Math.max(0, this.waterAt(w.hub.x, w.hub.z) - (w.hub.y - v.R)) : 0, was = this.soaked[i] || 0;
      this.soaked[i] = depth;
      const due = this.plume.due(i);
      if (depth > 0.03) {
        this.tread[i] = this.damp[i] = 1;
        if (Math.abs(w.vcx) > 3) this.splashed = Math.min(1.2, this.splashed + dt * 4);
        const k = Math.min(1, depth / 0.14), deep = clamp((depth - 0.45) / 0.4, 0, 1), speed = Math.hypot(w.vcx, w.vcy);
        this.sheet(v, w, depth, dt);
        const dive = depth > 0.1 && was <= 0.1 && speed > 3.5;
        if (dive) { const go = Math.min(1, (speed - 2.5) / 10); this.sheet(v, w, depth, dt, 80 + 260 * go); this.plunges.push(i, go); }
        if (was <= 0.1 && depth > 0.1 && v.vel.y < -1.6) this.plop(w.P.x, w.P.z, -v.vel.y * 1.1, 0.32, v.vel.x, v.vel.z);
        if ((due || dive) && speed > 0.6) this.plough(v, w, depth, k * (1 - 0.5 * deep), speed, dive ? 4 : 1);
        if (spin > 1.5) {
          if (due) this.off(WATER, v, w, T, Math.min(1, spin / 13) * 0.7 * k * (1 - deep), murky(w) ? murk(w) : CLEAR, 1.25, 3 + 20 * depth, Math.min(1, (spin / 20) ** 2));
          this.throwAt(WATER, v, w, T, dt, 900 * k * (1 - deep) * Math.min(2, spin / 10), 0.0016, murky(w) ? 0.12 : 0.004, murky(w) ? murk(w) : CLEAR, 1.3, 6);
          this.throwOff(WATER, v, w, T, S.many(spin * 6 * k * (1 - deep) * dt), 0.12, 1.25, 0.0012, 0.0055, murky(w) ? murk(w) : CLEAR, { len: 3, dt });
        }
        if (w.axle.front && w.vcx > 5) this.ahead(WATER, v, w, S.many((w.vcx - 4) * 2.2 * k * dt), 0.0016, 0.0058, 3, murky(w) ? murk(w) : CLEAR, dt);
        continue;
      }
      if (this.tread[i] > 0.02) {
        this.tread[i] *= Math.exp(-dt * (0.05 + spin * (s.soil ? 0.12 : 0.045)));
        const shed = this.tread[i] * Math.min(1, spin / 10);
        if (due && spin > 1.2) this.off(WATER, v, w, T, (s.soil ? 0.12 : 0.3) * shed, s.soil ? murk(w) : CLEAR, 1, 0.8, shed * Math.min(1, (spin / 26) ** 2.8));
        if (spin > 2) this.throwAt(WATER, v, w, T, dt, 60 * shed, 0.0009, s.soil ? 0.1 : 0.01, murk(w), 1.15, 2);
      }
      if (!w.contact || w.FnAvg < 300) continue;
      const damp = this.damp[i] = Math.min(1, Math.max((this.tread[i] || 0) * 1.6, this.splashed, this.shore(w)));
      const slip = Math.min(w.slipVel || 0, 16), load = Math.min(1.5, w.FnAvg / 5200), roll = Math.max(spin, Math.abs(w.vcx)), col = colOf(s.name.toLowerCase(), w.earth?.e), soft = s.soft || 0;
      const mud = s.mud ? 1 : s.soil && soft ? clamp(Math.max(w.mire || 0, Math.max(wet, 0.75 * damp) * soft * 1.4 - 0.1), 0, 1) : 0;
      if (mud > 0.04 && roll > 0.8) {
        const go = (roll * 4 + slip * 9 + (v.coat?.thrown[i] || 0) * 150) * mud * load;
        if (due) this.off(MUD, v, w, T || 0.5, Math.min(1, go / 110), col);
        this.throwAt(MUD, v, w, T || 0.5, dt, 1.4 * go, 0.006, 0.7, col, 1.3, 6);
        this.throwOff(MUD, v, w, T || 0.5, S.many(go * 0.25 * dt), 0.06, 1.35, 0.004, 0.016, col, { len: 7, pull: 0.4, loose: 0.045, dt });
        if (roll > 2.5) for (let n = S.many((roll - 2) * 1.2 * mud * load * dt); n > 0; n--) {
          const out = rnd() < 0.75 ? w.side : -w.side, o = roll * between(0.08, 0.46) + 0.2, up = Math.min(5, roll * between(0.08, 0.36) + between(0.2, 0.9)), fw = w.vcx * between(0.3, 0.95), P = w.P, f = w.fc, a = w.sc, b = rnd() * dt;
          S.strand(MUD, Math.round(between(3, 8)), P.x + a.x * out * 0.15 - v.vel.x * b, P.y + 0.04, P.z + a.z * out * 0.15 - v.vel.z * b, f.x * fw + a.x * out * o, up, f.z * fw + a.z * out * o, between(0.003, 0.01), col, { pull: 0.5, loose: 0.07, back: b });
        }
        if (this.bits) for (let n = S.many((roll * 0.5 + slip * 2.6) * mud * mud * load * dt); n > 0; n--) {
          const sg = (T || 0.5) < 0 ? -1 : 1, th = between(0.15, 1.25), U = roll * between(0.45, 0.95) + 0.6, o = between(-0.5, 0.5), f = w.fc, a = w.sc, P = w.P;
          this.bits.add(CLOD, P.x - f.x * sg * v.R * Math.sin(th) + a.x * o * 0.2, P.y + v.R * (1 - Math.cos(th)) + 0.04, P.z - f.z * sg * v.R * Math.sin(th) + a.z * o * 0.2,
            v.vel.x - f.x * sg * U * Math.cos(th) + a.x * o * (0.8 + 0.12 * roll), 0.6 * v.vel.y + U * Math.sin(th) + 0.3, v.vel.z - f.z * sg * U * Math.cos(th) + a.z * o * (0.8 + 0.12 * roll), 0.014 + 0.055 * Math.pow(rnd(), 2.2), stain(EARTH.mud, w), 20);
        }
        if (w.axle.front && w.vcx > 4) this.ahead(MUD, v, w, S.many((w.vcx - 3) * 1.1 * mud * load * dt), 0.003, 0.017, 6, col, dt);
      }
      if (due && s.soil && soft && mud < 0.7 && roll > 1.5) {
        const go = Math.min(1, (roll * 2.4 + slip * 9) * (1 - mud) * (1 - 0.5 * wet) * load / 130), turf = s.name === 'Grass';
        this.off(CRUMB, v, w, T || 0.5, go, col);
        if (turf) this.off(CRUMB, v, w, T || 0.5, 0.4 * go, GREEN, 1.3);
      }
      if (wet > 0.08 && roll > 1.5) {
        const turf = s.name === 'Grass', film = this.filmAt(w, wet), col = s.soil && !turf ? murk(w) : CLEAR, U = Math.max(spin, 1), go = U / 25, much = Math.pow(film / 0.6, 0.7);
        if (due) this.off(WATER, v, w, T || 0.5, Math.min(1, 0.6 * Math.pow(go, 1.25) * much), col, 1, film, Math.min(1.6, 1.25 * Math.pow(go, 1.7) * Math.pow(film / 0.6, 0.1)));
        this.throwOff(WATER, v, w, T || 0.5, S.many(roll * 5 * go * much * dt), 0.05, 1.1, 0.0004, 0.0018, col, { len: 2, dt });
        this.throwAt(WATER, v, w, T || 0.5, dt, 0.3 * film * v.P.tire.width * roll * 1000, 0.0007, s.soil ? 0.12 : 0.02, murk(w), 1.15, 3);
      }
    }
    if (this.waterAt) { this.nose(v, dt); this.drips(v, dt); this.falls(v, this.movers); }
    this.dug(wet);
  }
}
