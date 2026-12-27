import { SOIL_LIST } from '../vehicle/tire.js';
import { SEEP } from './mire.js';

export const CPM = 32;
export const SIDE = 32;
export const COARSE = 8;
export const NOMINAL = 57e3;
export const FLY = 14;
const CELL = 1 / CPM, AREA = CELL * CELL, TT = SIDE * SIDE, CC = COARSE * COARSE, BLK = SIDE / COARSE;
const NEAR = 64, BOX = 72;
const SKIRT = 0.19, WAKE = 0.1, HEAP = 0.004, SPREAD = 0.42, CREST = 0.0022, FLOW = 12, PACK = 1.3, DRAGGED = 0.5, BULK = 1.22, LUG = 0.03, SOD = 0.045, TEAR = 45000;
const NOISE = 64;
const TICK = 4, SLUMPS = 14, AIR = 640, NEWS = 128, FEET = 16;

export const PRINTS = { claw: [0, 0.1775], road: [1, 0.045], gravel: [2, 0.0565], chevron: [3, 0.163] };

const lumps = (() => {
  const a = new Float32Array(NOISE * NOISE), b = new Float32Array(NOISE * NOISE);
  let s = 1234567;
  for (let i = 0; i < a.length; i++) { s = Math.imul(s ^ s >>> 15, 0x2c1b3c6d) + 0x6d2b79f5 | 0; a[i] = ((s ^ s >>> 14) >>> 0) / 4294967296; }
  const at = (g, i, j) => a[((i % g + g) % g) * NOISE + (j % g + g) % g];
  for (let i = 0; i < NOISE; i++) for (let j = 0; j < NOISE; j++) {
    let v = 0;
    for (const [step, amp] of [[2, 0.3], [4, 0.4], [16, 0.3]]) {
      const g = NOISE / step, x = i / step, y = j / step, x0 = Math.floor(x), y0 = Math.floor(y), u = x - x0, w = y - y0, p = u * u * (3 - 2 * u), q = w * w * (3 - 2 * w);
      v += amp * ((at(g, x0, y0) * (1 - p) + at(g, x0 + 1, y0) * p) * (1 - q) + (at(g, x0, y0 + 1) * (1 - p) + at(g, x0 + 1, y0 + 1) * p) * q);
    }
    b[i * NOISE + j] = v;
  }
  return b;
})();

const LUT = 32, LN = 24 * LUT, laws = new Map();
function lawOf(n) {
  const k = Math.round(n * 50);
  let t = laws.get(k);
  if (!t) { t = new Float32Array(LN + 2); for (let i = 0; i < LN + 2; i++) t[i] = NOMINAL * Math.pow(i / LUT, k / 50); laws.set(k, t); }
  return t;
}

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const turned = q => { if (q < 0.0015) return q * 12000; const t = 18 + (q - 0.0015) * 20000; return t > 255 ? 255 : t; };

export class Soil {
  constructor({ cap = 24 } = {}) {
    this.ox = 0; this.oz = 0;
    this.max = 2560;
    this.cap = 0; this.n = 0; this.next = 0;
    this.map = new Map();
    this.nearX = new Int32Array(NEAR * NEAR).fill(1 << 30); this.nearZ = new Int32Array(NEAR * NEAR); this.nearS = new Int32Array(NEAR * NEAR);
    this.old = new Map(); this.patches = new Map(); this.quads = new Set();
    this.grow(cap);
    const box = (T = Float32Array) => new T(BOX * BOX);
    this.B = box(); this.S = box(); this.Q = box(); this.G = box(); this.W = box(Uint8Array); this.M = box(Uint32Array); this.K = box(Uint8Array); this.Y = box(); this.F = box(Int8Array);
    this.side = box(Int32Array); this.sideW = box(); this.under = box(Int32Array);
    this.dirty = []; this.spots = [];
    this.version = 0; this.wide = 0;
    this.cx = 0; this.cz = 0;
    this.wet = 0; this.time = 60; this.tick = 0; this.seed = 1;
    this.heightAt = null; this.kindAt = null; this.land = null;
    this.queue = new Int32Array(this.max); this.qh = 0; this.qn = 0; this.held = new Set();
    this.feet = Array.from({ length: FEET }, () => ({ at: -99, i0: 0, j0: 0, ni: 0, nj: 0, K: new Uint8Array(BOX * BOX) }));
    this.debt = Array.from({ length: FEET }, () => ({ v: 0, x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, sx: 0, sz: 0, T: 0, slip: 0, slide: 0, kind: 0, half: 0, R: 0 }));
    this.air = new Float32Array(AIR * FLY); this.flying = 0;
    this.news = new Float32Array(NEWS * FLY); this.fresh = 0;
    this.scars = [];
    this.loose = 0; this.dug = 0;
  }

  tableAt(x, z) {
    const g = SOIL_LIST[this.kindAt ? this.kindAt(x, z) : 0];
    if (!g || g.grain) return -1;
    const i = Math.round((x + this.ox) * CPM), j = Math.round((z + this.oz) * CPM), s = this.slot(i >> 5, j >> 5), age = s < 0 ? 99 : this.time - this.born[s * TT + (i & 31) * SIDE + (j & 31)];
    const mud = g.mud ? 1 : 0, e = 0.5, gx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e), gz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    return -0.02 - SEEP.deep * Math.exp(-age / SEEP.secs) - 0.075 * (1 - this.land.soft(x, z)) * (1 - 0.3 * mud) - 0.26 * (1 - Math.min(1, this.wet + 0.45 * mud)) - 3.5 * Math.max(0, 0.99 - 1 / Math.sqrt(1 + gx * gx + gz * gz));
  }

  poolAt(x, z) {
    if (!this.land) return 0;
    const h = this.at(x, z), l = this.land.pool(x, z, this.wet), d = (h < -0.02 ? Math.max(l, this.tableAt(x, z)) : l) - h;
    return d > 0.008 ? d : 0;
  }

  floodAt(x, z) {
    const d = this.poolAt(x, z);
    return d > 0 ? this.heightAt(x, z) + this.at(x, z) + d : -Infinity;
  }

  rnd() { let s = this.seed = this.seed + 0x6d2b79f5 | 0; s = Math.imul(s ^ s >>> 15, s | 1); s ^= s + Math.imul(s ^ s >>> 7, s | 61); return ((s ^ s >>> 14) >>> 0) / 4294967296; }

  grow(cap) {
    const n = Math.min(this.max, cap), up = (T, k, old) => { const a = new T(n * k); if (old) a.set(old); return a; };
    this.h = up(Float32Array, TT, this.h); this.firm = up(Float32Array, TT, this.firm); this.crumb = up(Float32Array, TT, this.crumb);
    this.worn = up(Uint8Array, TT, this.worn); this.mark = up(Uint32Array, TT, this.mark); this.film = up(Int8Array, TT, this.film); this.born = up(Uint16Array, TT, this.born);
    this.mid = up(Int16Array, 2 * CC, this.mid);
    this.tx = up(Int32Array, 1, this.tx); this.tz = up(Int32Array, 1, this.tz); this.kind = up(Uint8Array, 1, this.kind); this.awake = up(Uint8Array, 1, this.awake);
    this.spot = up(Uint8Array, 4, this.spot); this.isSpot = up(Uint8Array, 1, this.isSpot);
    this.cap = n;
  }

  clear() {
    this.map.clear(); this.old.clear(); this.patches.clear(); this.quads.clear(); this.nearX.fill(1 << 30); this.n = this.next = 0; this.version++; this.wide++;
    this.dirty.length = this.spots.length = this.scars.length = 0; this.awake.fill(0); this.isSpot.fill(0); this.held.clear(); this.qn = this.qh = this.flying = this.fresh = 0;
    for (const d of this.debt) d.v = 0;
    for (const f of this.feet) f.at = -99;
  }

  shift(dx, dz) {
    this.ox += dx; this.oz += dz;
    this.cx -= dx; this.cz -= dz;
    for (let i = 0; i < this.flying; i++) { this.air[i * FLY] -= dx; this.air[i * FLY + 2] -= dz; }
    for (const d of this.debt) { d.x -= dx; d.z -= dz; }
    for (const s of this.scars) { s.x -= dx; s.z -= dz; }
    this.fresh = 0;
  }

  key(tx, tz) { return (tx + 1048576) * 2097152 + tz + 1048576; }

  slot(tx, tz) {
    const q = (tx & NEAR - 1) * NEAR + (tz & NEAR - 1);
    if (this.nearX[q] === tx && this.nearZ[q] === tz) return this.nearS[q];
    const s = this.map.get(this.key(tx, tz)) ?? -1;
    this.nearX[q] = tx; this.nearZ[q] = tz; this.nearS[q] = s;
    return s;
  }

  make(tx, tz) {
    let s;
    if (this.n < this.max) {
      if (this.n >= this.cap) this.grow(this.cap * 2);
      s = this.n++;
    } else {
      const wx = (this.cx + this.ox) | 0, wz = (this.cz + this.oz) | 0;
      for (let k = 0; k < 64; k++) {
        s = this.next; this.next = (this.next + 1) % this.max;
        if (Math.abs(this.tx[s] - wx) > 20 || Math.abs(this.tz[s] - wz) > 20) break;
      }
      this.refresh(s);
      this.old.set(this.key(this.tx[s], this.tz[s]), this.mid.slice(s * 2 * CC, (s + 1) * 2 * CC));
      this.map.delete(this.key(this.tx[s], this.tz[s]));
      const q = (this.tx[s] & NEAR - 1) * NEAR + (this.tz[s] & NEAR - 1);
      if (this.nearX[q] === this.tx[s] && this.nearZ[q] === this.tz[s]) this.nearX[q] = 1 << 30;
      if (this.old.size > 24000) this.old.delete(this.old.keys().next().value);
    }
    this.tx[s] = tx; this.tz[s] = tz;
    const k = this.key(tx, tz), o = s * TT, was = this.old.get(k), { h, firm, crumb, worn, mark, film, born } = this;
    born.fill(0, o, o + TT); h.fill(0, o, o + TT); firm.fill(0, o, o + TT); crumb.fill(0, o, o + TT); worn.fill(0, o, o + TT); mark.fill(0, o, o + TT); film.fill(0, o, o + TT);
    this.kind[s] = this.kindAt ? this.kindAt(tx + 0.5 - this.ox, tz + 0.5 - this.oz) : 0;
    if (was) {
      this.old.delete(k);
      for (let a = 0; a < SIDE; a++) for (let b = 0; b < SIDE; b++) {
        const fa = Math.max(0, Math.min(COARSE - 1.001, (a - 1.5) / BLK)), fb = Math.max(0, Math.min(COARSE - 1.001, (b - 1.5) / BLK)), ia = fa | 0, ib = fb | 0, u = fa - ia, v = fb - ib, c = ia * COARSE + ib, t = o + a * SIDE + b;
        const mix = q => (was[q + c] * (1 - v) + was[q + c + 1] * v) * (1 - u) + (was[q + c + COARSE] * (1 - v) + was[q + c + COARSE + 1] * v) * u, y = mix(0) * 1e-4;
        h[t] = y; worn[t] = mix(CC); if (y < 0) firm[t] = -0.6 * y; else crumb[t] = y;
      }
      this.mid.set(was, s * 2 * CC);
    } else this.mid.fill(0, s * 2 * CC, (s + 1) * 2 * CC);
    this.map.set(k, s);
    const quad = this.key(tx >> 2, tz >> 2);
    if (!this.quads.has(quad)) { this.quads.add(quad); this.wide++; }
    if (was) this.flag(tx, tz);
    const q = (tx & NEAR - 1) * NEAR + (tz & NEAR - 1);
    this.nearX[q] = tx; this.nearZ[q] = tz; this.nearS[q] = s;
    this.version++;
    return s;
  }

  flag(tx, tz) {
    const k = this.key(tx >> 4, tz >> 4);
    let p = this.patches.get(k);
    if (!p) { p = new Uint8Array(256); this.patches.set(k, p); this.wide++; }
    p[(tx & 15) * 16 + (tz & 15)] = 1;
  }

  refresh(s) {
    const o = s * TT, k = 1 / (BLK * BLK), out = this.mid, at = s * 2 * CC, h = this.h, worn = this.worn, tx = this.tx[s], tz = this.tz[s];
    let bits = 0, any = false;
    for (let a = 0; a < COARSE; a++) for (let b = 0; b < COARSE; b++) {
      let sum = 0, w = 0, big = 0;
      for (let p = 0; p < BLK; p++) { const i = o + (a * BLK + p) * SIDE + b * BLK; for (let q = 0; q < BLK; q++) { const v = h[i + q]; sum += v; w += worn[i + q]; if (v > big) big = v; else if (-v > big) big = -v; } }
      out[at + a * COARSE + b] = Math.round(sum * k * 1e4); out[at + CC + a * COARSE + b] = Math.round(w * k);
      if (big > 1.2e-3) { any = true; bits |= (a < 2 ? 1 : 0) | (a > 5 ? 2 : 0) | (b < 2 ? 4 : 0) | (b > 5 ? 8 : 0) | (a < 2 && b < 2 ? 16 : 0) | (a < 2 && b > 5 ? 32 : 0) | (a > 5 && b < 2 ? 64 : 0) | (a > 5 && b > 5 ? 128 : 0); }
    }
    if (any) this.flag(tx, tz);
    if (bits & 1) this.flag(tx - 1, tz); if (bits & 2) this.flag(tx + 1, tz); if (bits & 4) this.flag(tx, tz - 1); if (bits & 8) this.flag(tx, tz + 1);
    if (bits & 16) this.flag(tx - 1, tz - 1); if (bits & 32) this.flag(tx - 1, tz + 1); if (bits & 64) this.flag(tx + 1, tz - 1); if (bits & 128) this.flag(tx + 1, tz + 1);
  }

  midOf(tx, tz) {
    const s = this.slot(tx, tz);
    if (s >= 0) { this.midAt = s * 2 * CC; return this.mid; }
    this.midAt = 0;
    return this.old.get(this.key(tx, tz)) || null;
  }

  births(i0, j0, ni, nj, out) {
    for (let i = 0; i < ni; i++) for (let j = 0, s = -2, b = 0; j < nj; j++) {
      const gi = i0 + i, gj = j0 + j;
      if (s === -2 || gj >> 5 !== b) { b = gj >> 5; s = this.slot(gi >> 5, b); }
      out[i * nj + j] = s < 0 ? 0 : this.born[s * TT + (gi & 31) * SIDE + (gj & 31)];
    }
  }

  marks(i0, j0, ni, nj, out) {
    for (let i = 0; i < ni;) {
      const gi = i0 + i, a0 = gi & 31, an = Math.min(SIDE - a0, ni - i);
      for (let j = 0; j < nj;) {
        const gj = j0 + j, b0 = gj & 31, bn = Math.min(SIDE - b0, nj - j), s = this.slot(gi >> 5, gj >> 5);
        for (let a = 0; a < an; a++) for (let b = 0; b < bn; b++) out[(i + a) * nj + j + b] = s < 0 ? 0 : this.mark[s * TT + (a0 + a) * SIDE + b0 + b];
        j += bn;
      }
      i += an;
    }
  }

  at(x, z) {
    const fx = (x + this.ox) * CPM, fz = (z + this.oz) * CPM, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, a = i & 31, b = j & 31;
    const s = this.slot(i >> 5, j >> 5);
    if (a < 31 && b < 31) {
      if (s < 0) return 0;
      const o = s * TT + a * SIDE + b, H = this.h;
      return (H[o] * (1 - v) + H[o + 1] * v) * (1 - u) + (H[o + SIDE] * (1 - v) + H[o + SIDE + 1] * v) * u;
    }
    return (this.cell(i, j) * (1 - v) + this.cell(i, j + 1) * v) * (1 - u) + (this.cell(i + 1, j) * (1 - v) + this.cell(i + 1, j + 1) * v) * u;
  }

  cell(i, j) {
    const s = this.slot(i >> 5, j >> 5);
    return s < 0 ? 0 : this.h[s * TT + (i & 31) * SIDE + (j & 31)];
  }

  load(i0, j0, ni, nj) {
    const { B, S, Q, W, K, F, h, firm, crumb, worn, film } = this;
    for (let i = 0; i < ni;) {
      const gi = i0 + i, a0 = gi & 31, an = Math.min(SIDE - a0, ni - i);
      for (let j = 0; j < nj;) {
        const gj = j0 + j, b0 = gj & 31, bn = Math.min(SIDE - b0, nj - j), s = this.slot(gi >> 5, gj >> 5);
        for (let a = 0; a < an; a++) {
          const to = (i + a) * nj + j;
          if (s < 0) { for (let t = to; t < to + bn; t++) { B[t] = S[t] = Q[t] = 0; W[t] = K[t] = F[t] = 0; } continue; }
          for (let t = to, f = s * TT + (a0 + a) * SIDE + b0; t < to + bn; t++, f++) { B[t] = h[f]; S[t] = firm[f]; Q[t] = crumb[f]; W[t] = worn[f]; F[t] = film[f]; K[t] = 0; }
        }
        j += bn;
      }
      i += an;
    }
  }

  store(i0, j0, ni, nj, wake) {
    const { B, S, Q, W, M, K, F } = this;
    for (let i = 0; i < ni;) {
      const gi = i0 + i, a0 = gi & 31, an = Math.min(SIDE - a0, ni - i);
      for (let j = 0; j < nj;) {
        const gj = j0 + j, b0 = gj & 31, bn = Math.min(SIDE - b0, nj - j);
        let s = this.slot(gi >> 5, gj >> 5);
        if (s < 0) {
          let some = false;
          for (let a = 0; a < an && !some; a++) { const o = (i + a) * nj + j; for (let b = 0; b < bn; b++) if (K[o + b] || Math.abs(B[o + b]) > 3e-4) { some = true; break; } }
          if (some) s = this.make(gi >> 5, gj >> 5);
        }
        if (s >= 0) {
          const { h, firm, crumb, worn, mark, film, born } = this, now = this.time;
          for (let a = 0; a < an; a++) {
            const from = (i + a) * nj + j;
            for (let f = from, t = s * TT + (a0 + a) * SIDE + b0; f < from + bn; f++, t++) {
              h[t] = B[f]; firm[t] = S[f]; crumb[t] = Q[f]; worn[t] = W[f]; film[t] = F[f];
              if (K[f] & 9) mark[t] = K[f] & 1 ? M[f] : 0;
              if (K[f] & 2) born[t] = now;
            }
          }
          if (wake) this.rouse(s);
        }
        j += bn;
      }
      i += an;
    }
  }

  rouse(s) {
    if (!this.awake[s]) { if (this.qn >= this.max) return; this.queue[(this.qh + this.qn++) % this.max] = s; }
    this.awake[s] = 2;
  }

  touch(id, i0, j0, i1, j1) {
    let d = this.dirty[id];
    if (!d) { this.dirty[id] = [i0, j0, i1, j1]; return; }
    if (d[2] < d[0]) { d[0] = i0; d[1] = j0; d[2] = i1; d[3] = j1; return; }
    if (i0 < d[0]) d[0] = i0; if (j0 < d[1]) d[1] = j0; if (i1 > d[2]) d[2] = i1; if (j1 > d[3]) d[3] = j1;
  }

  stain(i0, j0, i1, j1) {
    const P = this.spot;
    for (let a = i0 >> 5; a <= i1 >> 5; a++) for (let b = j0 >> 5; b <= j1 >> 5; b++) {
      const s = this.slot(a, b);
      if (s < 0) continue;
      const o = s * 4, x0 = Math.max(i0 - a * SIDE, 0), z0 = Math.max(j0 - b * SIDE, 0), x1 = Math.min(i1 - a * SIDE, 31), z1 = Math.min(j1 - b * SIDE, 31);
      if (!this.isSpot[s]) { this.isSpot[s] = 1; this.spots.push(s); P[o] = x0; P[o + 1] = z0; P[o + 2] = x1; P[o + 3] = z1; continue; }
      if (x0 < P[o]) P[o] = x0; if (z0 < P[o + 1]) P[o + 1] = z0; if (x1 > P[o + 2]) P[o + 2] = x1; if (z1 > P[o + 3]) P[o + 3] = z1;
    }
  }

  stand(id) { const f = this.feet[id]; if (f && f.at >= 0) f.at = this.tick; }

  block(i0, j0, ni, nj) {
    const K = this.K;
    for (const f of this.feet) {
      if (this.tick - f.at > 2 * TICK) continue;
      const a0 = Math.max(i0, f.i0), b0 = Math.max(j0, f.j0), a1 = Math.min(i0 + ni, f.i0 + f.ni), b1 = Math.min(j0 + nj, f.j0 + f.nj);
      for (let a = a0; a < a1; a++) for (let b = b0; b < b1; b++) if (f.K[(a - f.i0) * f.nj + b - f.j0] & 2) K[(a - i0) * nj + b - j0] = 2;
    }
  }

  pit(x, z, r, deep, turn = 230, lip = 0.3) {
    const wx = x + this.ox, wz = z + this.oz, R = r * 1.45, step = BOX - 2, i0 = Math.floor((wx - R) * CPM), j0 = Math.floor((wz - R) * CPM), i1 = Math.ceil((wx + R) * CPM), j1 = Math.ceil((wz + R) * CPM);
    for (let a = i0; a <= i1; a += step) for (let b = j0; b <= j1; b += step) {
      const ni = Math.min(step, i1 - a + 1), nj = Math.min(step, j1 - b + 1), { B, S, Q, W, K } = this;
      this.load(a, b, ni, nj);
      for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) {
        const gi = a + i, gj = b + j, d = Math.hypot(gi * CELL - wx, gj * CELL - wz) / r, l = lumps[(gi & NOISE - 1) * NOISE + (gj & NOISE - 1)], e = d + (l - 0.5) * 0.35, c = i * nj + j;
        if (e > 1.4) continue;
        const bowl = e < 1 ? deep * (1 - e * e) * (0.75 + 0.5 * l) : 0, rim = Math.max(0, 1 - Math.abs(e - 1.08) / 0.32) * deep * lip * (0.4 + 1.2 * l);
        B[c] += rim - bowl; Q[c] = Math.max(0, Q[c] - bowl) + rim; S[c] = Math.max(0, S[c] - 0.6 * bowl); W[c] = Math.max(W[c], turn * Math.min(1, (1.4 - e) * 4)); K[c] = 12;
      }
      this.store(a, b, ni, nj, true);
      this.stain(a, b, a + ni - 1, b + nj - 1);
    }
  }

  drop(x, z, vol, r, dx, dz, long) {
    const wx = (x + this.ox) * CPM, wz = (z + this.oz) * CPM, R = r * CPM, e = Math.min(BOX / 2 - 2, Math.ceil(R * long) + 1), i0 = Math.round(wx) - e, j0 = Math.round(wz) - e, n = 2 * e + 1, { B, Q, W, K, G } = this;
    this.load(i0, j0, n, n); this.block(i0, j0, n, n);
    let sum = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const c = i * n + j, px = i0 + i - wx, pz = j0 + j - wz, l = (px * dx + pz * dz) / long, s = px * dz - pz * dx, q = 1 - (l * l + s * s) / (R * R);
      G[c] = q <= 0 || K[c] & 2 ? 0 : q * (0.15 + 1.7 * lumps[((i0 + i) * 3 & NOISE - 1) * NOISE + ((j0 + j) * 3 & NOISE - 1)]);
      sum += G[c];
    }
    if (!(sum > 0)) return;
    const k = vol / (sum * AREA);
    for (let c = 0; c < n * n; c++) {
      const f = G[c] * k;
      G[c] = 0;
      if (f < 1e-6) continue;
      B[c] += f; Q[c] += f;
      const w = turned(Q[c]);
      if (w > W[c]) W[c] = w;
      K[c] = Q[c] > 0.0025 ? 12 : 4;
    }
    this.store(i0, j0, n, n, true);
    this.stain(i0, j0, i0 + n - 1, j0 + n - 1);
  }

  toss(x, y, z, vx, vy, vz, vol, r, drag, kind, who, keep) {
    const A = this.air, o = (this.flying < AIR ? this.flying++ : (this.rnd() * AIR) | 0) * FLY;
    A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = vx; A[o + 4] = vy; A[o + 5] = vz; A[o + 6] = vol; A[o + 7] = r; A[o + 8] = drag; A[o + 9] = kind; A[o + 10] = who; A[o + 11] = 0; A[o + 12] = y; A[o + 13] = keep;
    if (this.fresh < NEWS) this.news.set(A.subarray(o, o + FLY), this.fresh++ * FLY);
  }

  blast(p, n, r, deep, speed, kind) {
    const vol = r * r * deep * 0.9, k = 5 + Math.round(9 * Math.min(1, r / 0.18)), y = this.heightAt ? this.heightAt(p.x, p.z) + this.at(p.x, p.z) : p.y;
    this.pit(p.x, p.z, r, deep, 230, 0.12);
    for (let i = 0; i < k; i++) {
      const s = speed * (0.25 + 0.9 * this.rnd() ** 1.6), a = this.rnd() * 6.2832, w = (0.15 + 0.6 * this.rnd()) * s, v = vol / k * (0.4 + 1.2 * this.rnd());
      this.toss(p.x, y + 0.03, p.z, n.x * s + Math.cos(a) * w, Math.abs(n.y) * s + 0.3 * w, n.z * s + Math.sin(a) * w, v, 0.03 + 0.05 * this.rnd() + 0.5 * Math.cbrt(v), 0.4 + 2.2 * this.rnd() ** 1.5, kind, -1, 0.5);
    }
  }

  scrape(P, vx, vy, vz, t, r, deep, kind) {
    if (this.scars.length < 40) this.scars.push({ x: P.x, y: P.y, z: P.z, dx: vx * t, dz: vz * t, vx, vy, vz, r, deep, kind });
  }

  furrow({ x, y, z, dx, dz, vx, vy, vz, r, deep, kind }) {
    const len = Math.min(1, Math.hypot(dx, dz)), ux = len > 1e-3 ? dx / Math.hypot(dx, dz) : 1, uz = len > 1e-3 ? dz / Math.hypot(dx, dz) : 0, x0 = (x + this.ox) * CPM, z0 = (z + this.oz) * CPM, L = len * CPM, R = r * CPM, { B, S, Q, W, K, side, sideW } = this;
    const m = R * 1.7 + 1, xa = Math.min(x0, x0 - ux * L) - m, xb = Math.max(x0, x0 - ux * L) + m, za = Math.min(z0, z0 - uz * L) - m, zb = Math.max(z0, z0 - uz * L) + m;
    const i0 = Math.floor(xa), j0 = Math.floor(za), ni = Math.min(BOX, Math.ceil(xb) - i0 + 1), nj = Math.min(BOX, Math.ceil(zb) - j0 + 1);
    this.load(i0, j0, ni, nj); this.block(i0, j0, ni, nj);
    let vol = 0, sum = 0, nS = 0;
    for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) {
      const c = i * nj + j;
      if (K[c] & 2) continue;
      const px = i0 + i - x0, pz = j0 + j - z0, l = clamp(-(px * ux + pz * uz), 0, L), qx = px + ux * l, qz = pz + uz * l, d = Math.sqrt(qx * qx + qz * qz) / R, lump = lumps[((i0 + i) & NOISE - 1) * NOISE + ((j0 + j) & NOISE - 1)];
      if (d < 1) {
        const want = -deep * (1 - d * d) * (0.6 + 0.8 * lump), f = B[c] - want;
        if (f <= 0) continue;
        const q = Math.min(Q[c], f);
        B[c] = want; vol += f; Q[c] -= q; S[c] = Math.max(S[c], 0.5 * (f - q)); W[c] = Math.max(W[c], 170 + 60 * lump); K[c] = 12;
      } else if (d < 1.6) { const w = (1.6 - d) * (0.3 + 1.4 * lump) * (l < 1 ? 2.5 : 1); side[nS] = c; sideW[nS++] = w; sum += w; }
    }
    if (!vol) return;
    const speed = Math.hypot(vx, vz), fling = clamp((speed - 1.5) / 9, 0, 0.7);
    if (fling > 0 && vol * AREA > 2e-6) {
      const g = SOIL_LIST[kind], sticky = g.mud ? 1 : g.grain ? 0 : 0.6 * this.wet, some = vol * AREA * fling, k = some > 1.2e-4 ? 2 : 1;
      for (let q = 0; q < k; q++) {
        const f = 0.25 + 0.75 * this.rnd(), v = some / k * (0.5 + this.rnd()), w = (this.rnd() - 0.5) * 0.9 * speed;
        this.toss(x + (this.rnd() - 0.5) * r, y + 0.03, z + (this.rnd() - 0.5) * r, vx * f - uz * w, (0.08 + 0.4 * this.rnd()) * speed * 0.8 + 0.4, vz * f + ux * w, v, 0.035 + 0.05 * this.rnd() + 0.5 * Math.cbrt(v), (0.35 + 2.6 * this.rnd() ** 1.5) * (1 - 0.6 * sticky), kind, -1, f);
      }
      vol *= 1 - fling;
    }
    if (sum > 0) { const k = 0.8 * vol / sum; for (let q = 0; q < nS; q++) { const c = side[q], f = Math.min(0.02, k * sideW[q]); B[c] += f; Q[c] += f; W[c] = Math.max(W[c], turned(Q[c])); K[c] = 4; } }
    this.store(i0, j0, ni, nj, true);
    this.stain(i0, j0, i0 + ni - 1, j0 + nj - 1);
  }

  steep(s, tx, tz, lim) {
    const H = this.h, o = s * TT, r = this.slot(tx + 1, tz), f = this.slot(tx, tz + 1);
    for (let i = 0; i < SIDE; i++) for (let j = 0, c = o + i * SIDE; j < SIDE; j++, c++) {
      const v = H[c], a = v - (i < 31 ? H[c + SIDE] : r < 0 ? 0 : H[r * TT + j]), b = v - (j < 31 ? H[c + 1] : f < 0 ? 0 : H[f * TT + i * SIDE]);
      if (a > lim || a < -lim || b > lim || b < -lim) return true;
    }
    return false;
  }

  settle(ni, nj, g, rounds) {
    const { B, S, Q, W, K } = this, w = this.wet, limL = (g.loose[0] + (g.loose[1] - g.loose[0]) * w) * CELL, limF = (g.firm[0] + (g.firm[1] - g.firm[0]) * w) * CELL;
    for (let t = 0; t < rounds; t++) {
      const back = t & 1;
      for (let i = 0; i < ni - 1; i++) for (let j = 0, dir = back ? -1 : 1, c = back ? (ni - 1 - i) * nj - 2 : i * nj; j < nj - 1; j++, c += dir) {
        const v = B[c], r = v - B[c + nj], f = v - B[c + 1];
        if (r <= limL && r >= -limL && f <= limL && f >= -limL) continue;
        for (let q = 0; q < 2; q++) {
          const e = q ? c + 1 : c + nj, d = B[c] - B[e], dd = d < 0 ? -d : d;
          if (dd <= limL || (K[c] | K[e]) & 2) continue;
          const hi = d > 0 ? c : e, lo = d > 0 ? e : c;
          let m = Math.min(Q[hi], (dd - limL) * SPREAD);
          if (dd - 2 * m > limF) { const y = (dd - limF) * SPREAD - m; if (y > 0) { S[hi] = S[hi] > 0.6 * y ? S[hi] - 0.6 * y : 0; Q[hi] += y; m += y; if (W[hi] < 190) W[hi] = 190; } }
          if (m < 1e-6) continue;
          B[hi] -= m; Q[hi] = Q[hi] > m ? Q[hi] - m : 0; B[lo] += m; Q[lo] += m;
          const v = turned(Q[lo]); if (v > W[lo]) W[lo] = v;
          if (!K[hi]) K[hi] = 4; if (!K[lo]) K[lo] = 4;
        }
      }
    }
  }

  slump(s) {
    const n = SIDE + 1, tx = this.tx[s], tz = this.tz[s], i0 = tx * SIDE, j0 = tz * SIDE, g = SOIL_LIST[this.kind[s]] || SOIL_LIST[0], w = this.wet, at = p => p[0] + (p[1] - p[0]) * w;
    const { B, S, Q, W, K } = this, limL = at(g.loose) * CELL, limF = at(g.firm) * CELL, ooze = at(g.ooze), flat = 0.14 * CELL, lim = ooze > 0 ? Math.min(flat + 1.2e-5 / ooze, limL) : limL;
    if (!this.steep(s, tx, tz, lim)) return 0;
    this.load(i0, j0, n, n); this.block(i0, j0, n, n);
    let most = 0, a0 = n, b0 = n, a1 = -1, b1 = -1, propped = false;
    for (let t = 0, was = 1; t < 5 && was > 1.5e-4; t++) {
      was = 0;
      const all = t === 0;
      for (let i = all ? 0 : Math.max(0, a0 - 1); i < SIDE && (all || i <= a1 + 1); i++) for (let j = all ? 0 : Math.max(0, b0 - 1), c = i * n + j; j < SIDE && (all || j <= b1 + 1); j++, c++) for (let q = 0; q < 2; q++) {
        const e = q ? c + 1 : c + n, d = B[c] - B[e], dd = d < 0 ? -d : d;
        if (dd <= lim) continue;
        const hi = d > 0 ? c : e, lo = d > 0 ? e : c;
        if ((K[hi] | K[lo]) & 2) { propped = true; continue; }
        let m = 0;
        if (dd > limL) {
          m = Math.min(Q[hi], (dd - limL) * SPREAD);
          if (dd > limF) { const y = Math.min(0.02, (dd - limF) * SPREAD) - m; if (y > 0) { S[hi] = S[hi] > 0.6 * y ? S[hi] - 0.6 * y : 0; Q[hi] += y; m += y; if (W[hi] < 190) W[hi] = 190; } }
        }
        if (ooze > 0) { const x = t ? 0 : (dd - flat) * ooze - m; if (x > 0) { m += x; if (Q[hi] < m) Q[hi] = m; } }
        if (m < 1e-7) continue;
        B[hi] -= m; Q[hi] = Q[hi] > m ? Q[hi] - m : 0; B[lo] += m; Q[lo] += m;
        if (m > 2e-6) { const t = turned(Q[lo]); if (t > W[lo]) W[lo] = t; }
        K[hi] |= 4; K[lo] |= m > 1e-5 && Q[lo] > 0.004 ? 12 : 4;
        if (m > was) was = m;
        if (i < a0) a0 = i; if (j < b0) b0 = j;
        if (q) { if (i > a1) a1 = i; if (j + 1 > b1) b1 = j + 1; } else { if (i + 1 > a1) a1 = i + 1; if (j > b1) b1 = j; }
      }
      if (was > most) most = was;
    }
    if (w > 0.1 || g.mud) {
      const round = 0.5 * Math.max(w, g.mud ? 0.8 : 0);
      for (let i = 1; i < SIDE; i++) for (let j = 1, c = i * n + 1; j < SIDE; j++, c++) {
        const bend = (B[c - 1] + B[c + 1] + B[c - n] + B[c + n]) * 0.25 - B[c], over = bend > CREST ? bend - CREST : bend < -CREST ? bend + CREST : 0;
        if (over === 0 || (K[c] | K[c - 1] | K[c + 1] | K[c - n] | K[c + n]) & 2) continue;
        const f = over * round;
        B[c] += f; if (f < 0) Q[c] = Q[c] > -f ? Q[c] + f : 0; else Q[c] += f;
        K[c] |= 4; if (over > most) most = over; else if (-over > most) most = -over;
        if (i < a0) a0 = i; if (j < b0) b0 = j; if (i > a1) a1 = i; if (j > b1) b1 = j;
      }
    }
    if (propped) this.held.add(s);
    if (!most) return 0;
    this.store(i0, j0, n, n, false);
    if (most > 2e-5) {
      const wake = (a, b) => { const t = this.slot(tx + a, tz + b); if (t >= 0) this.rouse(t); };
      if (a1 >= SIDE) wake(1, 0); if (b1 >= SIDE) wake(0, 1); if (a0 === 0) wake(-1, 0); if (b0 === 0) wake(0, -1);
    }
    this.stain(i0 + a0, j0 + b0, i0 + a1, j0 + b1);
    return most;
  }

  step(h) {
    this.time += h;
    if (this.time > 7200) { this.time = 60; this.born.fill(0); }
    if (++this.tick % TICK) return;
    this.launch(); this.fly(h * TICK);
    if (this.held.size && this.tick % (TICK * 12) === 0) { for (const s of this.held) this.rouse(s); this.held.clear(); }
    if (this.scars.length) { for (const s of this.scars) this.furrow(s); this.scars.length = 0; }
    for (let k = Math.min(this.qn, SLUMPS); k > 0; k--) {
      const s = this.queue[this.qh];
      this.qh = (this.qh + 1) % this.max; this.qn--;
      if (this.slump(s) < 1.2e-5) { if (--this.awake[s] <= 0) { this.awake[s] = 0; continue; } } else this.awake[s] = 2;
      this.queue[(this.qh + this.qn++) % this.max] = s;
    }
  }

  launch() {
    for (let i = 0; i < FEET; i++) {
      const d = this.debt[i];
      if (d.v < 2e-6) continue;
      const g = SOIL_LIST[d.kind], sticky = g.mud ? 1 : g.grain ? 0 : 0.6 * this.wet, n = clamp(Math.ceil(d.v / 1.6e-5), 1, 7), sg = d.T < 0 ? -1 : 1, go = Math.abs(d.T) - Math.abs(d.slip), T = go + Math.abs(d.slip) / (1 + Math.abs(d.slip) / 22);
      let left = d.v;
      d.v = 0;
      for (let k = 0; k < n; k++) {
        const v = k === n - 1 ? left : left * (0.4 + 1.2 * this.rnd()) / (n - k), keep = 0.12 + 0.86 * Math.pow(this.rnd(), 0.8), U = go + keep * (T - go), ph = 0.08 + clamp(9 / T, 0.3, 0.8) * (1 + 0.35 * sticky) * Math.pow(this.rnd(), 1.35), cs = Math.cos(ph), sn = Math.sin(ph), off = this.rnd() - 0.5;
        left -= v;
        const back = sg * (go - U * cs), up = U * sn * (0.75 + 0.35 * this.rnd()) + 0.25 * this.rnd(), out = off * (0.5 + 0.13 * T) + (this.rnd() - 0.5) * 0.12 * T + 0.5 * d.slide * keep;
        this.toss(d.x - d.fx * sg * (0.04 + d.R * sn) + d.sx * off * 2 * d.half, d.y + 0.03 + d.R * (1 - cs), d.z - d.fz * sg * (0.04 + d.R * sn) + d.sz * off * 2 * d.half,
          d.fx * back + d.sx * out, d.fy * back + up, d.fz * back + d.sz * out, v, 0.035 + 0.05 * this.rnd() + 0.5 * Math.cbrt(v), (0.35 + 2.6 * Math.pow(this.rnd(), 1.5)) * (1 - 0.6 * sticky), d.kind, i, keep);
      }
    }
  }

  fly(dt) {
    const A = this.air;
    let n = this.flying;
    for (let i = 0; i < n;) {
      const o = i * FLY, k = Math.exp(-A[o + 8] * dt);
      A[o + 3] *= k; A[o + 5] *= k; A[o + 4] = A[o + 4] * k - 9.81 * dt;
      A[o] += A[o + 3] * dt; A[o + 1] += A[o + 4] * dt; A[o + 2] += A[o + 5] * dt; A[o + 11] += dt;
      const y = this.heightAt ? this.heightAt(A[o], A[o + 2]) + this.at(A[o], A[o + 2]) : A[o + 12];
      if (A[o + 1] > y && A[o + 11] < 5) { i++; continue; }
      const s = Math.hypot(A[o + 3], A[o + 5]);
      this.drop(A[o] + A[o + 3] * 0.05, A[o + 2] + A[o + 5] * 0.05, A[o + 6], A[o + 7] * (1 + 0.1 * s), s > 0.1 ? A[o + 3] / s : 1, s > 0.1 ? A[o + 5] / s : 0, 1 + Math.min(2.2, 0.3 * s));
      if (--n !== i) A.copyWithin(o, n * FLY, n * FLY + FLY);
    }
    this.flying = n;
  }

  gave(x, z) {
    const fx = (x + this.ox) * CPM - this.pi, fz = (z + this.oz) * CPM - this.pj, i = Math.floor(fx), j = Math.floor(fz), n = this.pm, { K, Y } = this;
    if (i < 0 || j < 0 || i > this.pn - 2 || j > n - 2) return 0;
    const u = fx - i, v = fz - j, c = i * n + j, k0 = K[c] & 2 ? (1 - u) * (1 - v) : 0, k1 = K[c + 1] & 2 ? (1 - u) * v : 0, k2 = K[c + n] & 2 ? u * (1 - v) : 0, k3 = K[c + n + 1] & 2 ? u * v : 0, k = k0 + k1 + k2 + k3;
    return k > 0.01 ? ((k0 && k0 * Y[c]) + (k1 && k1 * Y[c + 1]) + (k2 && k2 * Y[c + n]) + (k3 && k3 * Y[c + n + 1])) / k : 0;
  }

  press(p) {
    const { id, x, y, z, hx, hy, hz, gx, gz, fw, sa, half, s0, s1, map, mapN, mapS, ring, NS, rows, press, soil: g, slip, slide, spin, roll, style, pitch, h, film, wear = 0 } = p;
    const ax = fw.x + gx * fw.y, az = fw.z + gz * fw.y, bx = sa.x + gx * sa.y, bz = sa.z + gz * sa.y, det = ax * bz - az * bx;
    this.loose = this.dug = 0;
    if (Math.abs(det) < 0.2) return 0;
    const sP = (x - hx) * fw.x + (y - hy) * fw.y + (z - hz) * fw.z, lP = (x - hx) * sa.x + (y - hy) * sa.y + (z - hz) * sa.z;
    const A = s0 - WAKE, Z = s1 + WAKE, L = half + SKIRT;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < 4; k++) {
      const s = (k & 1 ? Z : A) - sP, l = (k & 2 ? L : -L) - lP, dx = (s * bz - l * az) / det, dz = (l * ax - s * bx) / det;
      if (dx < x0) x0 = dx; if (dx > x1) x1 = dx; if (dz < z0) z0 = dz; if (dz > z1) z1 = dz;
    }
    const wx = x + this.ox, wz = z + this.oz;
    const i0 = Math.floor((x0 + wx) * CPM) - 1, j0 = Math.floor((z0 + wz) * CPM) - 1;
    const ni = Math.min(BOX, Math.ceil((x1 + wx) * CPM) + 2 - i0), nj = Math.min(BOX, Math.ceil((z1 + wz) * CPM) + 2 - j0);
    this.load(i0, j0, ni, nj);
    const { B, S, Q, G, W, M, K, Y, F, side, sideW, under } = this;
    this.pi = i0; this.pj = j0; this.pn = ni; this.pm = nj;
    const { z0: soft, n, deep, cut, sod, top, berm, bow, thick, print, hard } = g, drag = thick / h, ahead = spin < 0 ? -1 : 1, lead = ahead > 0 ? s1 : -s0;
    const vs = Math.hypot(slip, slide), smear = Math.min(1, vs / 2.5), lean = clamp(slide / 0.6, -1, 1);
    const ang = Math.atan2(fw.z, fw.x), angB = Math.round((ang / (2 * Math.PI) + 1) * 256) & 255, rs = (rows - 1) / 0.9 / (2 * half), rate = FLOW * h, pack = hard ? 0 : PACK * h * Math.max(0, 1 - vs / 1.5);
    const cutK = vs > 0.25 && !hard ? cut * vs * h : 0, room = 1 / (deep * deep), law = lawOf(n || 1), stepS = az * CELL, stepL = bz * CELL, mapTop = map.length - 1, midR = (rows - 1) / 2;
    const seenK = 63 * print * (1 - 0.75 * smear) / (0.5 * NOMINAL), wornK = 105 * Math.min(1, print * 1.4), phK = 1 / pitch, tag = angB << 16 | style << 30;
    let vol = 0, dug = 0, nS = 0, sumS = 0, nC = 0, change = 0, low = 0, lowW = 0, loose = 0;
    for (let i = 1; i < ni - 1; i++) {
      const dx = (i0 + i) * CELL - wx, dz0 = j0 * CELL - wz, sA = sP + ax * dx + az * dz0, lA = lP + bx * dx + bz * dz0;
      let ja = 1, jb = nj - 2;
      if (stepS > 1e-6 || stepS < -1e-6) { const p1 = (A - sA) / stepS, p2 = (Z - sA) / stepS; ja = Math.max(ja, Math.ceil(p1 < p2 ? p1 : p2)); jb = Math.min(jb, Math.floor(p1 < p2 ? p2 : p1)); } else if (sA < A || sA > Z) continue;
      if (stepL > 1e-6 || stepL < -1e-6) { const p1 = (-L - lA) / stepL, p2 = (L - lA) / stepL; ja = Math.max(ja, Math.ceil(p1 < p2 ? p1 : p2)); jb = Math.min(jb, Math.floor(p1 < p2 ? p2 : p1)); } else if (lA < -L || lA > L) continue;
      const lumpRow = ((i0 + i) & NOISE - 1) * NOISE;
      for (let j = ja; j <= jb; j++) {
        const c = i * nj + j, s = sA + stepS * j, l = lA + stepL * j, al = l < 0 ? -l : l;
        const cv = (half - al) * CPM + 0.5, cov = cv > 1 ? 1 : cv;
        const q = (s + mapS) * mapN, qi = q | 0;
        let d = 0, jf = -1;
        if (cov > 0 && q >= 0 && q < mapTop && (jf = map[qi]) >= 0) {
          let r = l * rs + midR; r = r < 0 ? 0 : r > rows - 1.001 ? rows - 1.001 : r;
          const r0 = r | 0, u = r - r0, jj = jf + 0.5 | 0;
          const da = ring[r0 * NS + jj], db = ring[(r0 + 1) * NS + jj];
          d = (da > 0 ? da : 0) * (1 - u) + (db > 0 ? db : 0) * u;
        }
        if (d > 0) {
          const lump = lumps[lumpRow + ((j0 + j) & NOISE - 1)], pr = press * Math.sqrt(d);
          K[c] = 2; Y[c] = 0; under[nC++] = c;
          if (hard) {
            if (cov > 0.5) {
              const seen = Math.min(63, 40 + pr * 3e-4), ph = (roll + s) * phK, side8 = l * 400, f = (film > 0 ? film : film * Math.min(1, pr / NOMINAL)) * 127 | 0;
              if (f > 0 ? f > F[c] : f < F[c]) {
                F[c] = f; change = 1; K[c] = 3; if (!W[c]) W[c] = 1;
                M[c] = (ph - Math.floor(ph)) * 255.99 | ((side8 < -127 ? 1 : side8 > 127 ? 255 : side8 + 128 | 0) << 8) | tag | ((seen | 0) << 24);
              }
            }
            continue;
          }
          let b = B[c], sk = S[c], qk = Q[c];
          if (top > 0 && qk === 0 && sk === 0 && W[c] === 0) qk = top * (0.4 + 1.2 * lump);
          if (qk > 0 && pack > 0) { const f = Math.min(qk, pack * Math.min(1, pr * 4e-5) * cov); qk -= f; b -= 0.4 * f; vol += 0.16 * f; if (f > change) change = f; }
          const down = b < 0 ? -b : 0, per = LUT / (soft * (0.7 + 0.6 * lump)), zr = sk * per, zi = zr < LN ? zr | 0 : LN, zf = zr < LN ? zr - zi : 0;
          const over = down - deep, ps = law[zi] + (law[zi + 1] - law[zi]) * zf + (over > 0 ? NOMINAL * over * 60 : 0);
          if (cov > 0.5) {
            const seen = seenK * pr, ph = (roll + s) * phK, side8 = l * 400;
            K[c] = 3;
            M[c] = (ph - Math.floor(ph)) * 255.99 | ((side8 < -127 ? 1 : side8 > 127 ? 255 : side8 + 128 | 0) << 8) | tag | ((seen > 63 ? 63 : seen | 0) << 24);
            let wn = wornK;
            if (down > 0.012 || cutK > 3e-5 && qk > 0.0015) { const t = 128 + 127 * (down / 0.07 + qk * 60); wn = t > 255 ? 255 : t; }
            if (wn > W[c]) W[c] = wn;
          }
          if (pr > ps) {
            const give = pr / (2 * d) + drag;
            let y = Math.min(rate, (pr - ps) / give), ya = 0, ga = pr - ps, yb = y, gb = -1;
            for (let t = 0; t < 5; t++) {
              const z = (sk + y) * per, zj = z < LN ? z | 0 : LN, o = over + y;
              const e = pr - give * y - law[zj] - (law[zj + 1] - law[zj]) * (z < LN ? z - zj : 0) - (o > 0 ? NOMINAL * o * 60 : 0);
              if (e >= 0) { if (t === 0 || e < 0.04 * pr) break; ya = y; ga = e; y += (yb - y) * e / (e - gb); }
              else { yb = y; gb = e; y = ya + (y - ya) * ga / (ga - e); ga *= 0.5; }
            }
            const f = y * cov;
            Y[c] = y; b -= f; sk += f; vol += f; if (f > change) change = f;
          }
          if (wear > 0) { const e = wear * cov * (0.5 + lump); b -= e; vol += e; if (e > change) change = e; }
          if (cutK > 0) {
            const r = 1 - down * down * room;
            if (r > 0) {
              const e = cutK * Math.min(2.5, pr / NOMINAL) * r * cov * (down < SOD ? sod : 1) * (0.6 + 0.8 * lump) / (1 + qk * qk * 1e4);
              sk = sk > 0.6 * e ? sk - 0.6 * e : 0; qk += BULK * e; b += (BULK - 1) * e; dug += e; if (e > change) change = e;
              if (sod < 1 && down < SOD && W[c] < 215) W[c] = Math.min(215, W[c] + e * TEAR + lump);
            }
          }
          B[c] = b; S[c] = sk; Q[c] = qk;
          low -= b; loose += qk; lowW++;
        } else if (bow > 0 && !hard && al < half && s * ahead > lead) {
          const w = 1 - (s * ahead - lead) / WAKE, k = w > 0 ? bow * w * (0.4 + 1.2 * lumps[lumpRow + ((j0 + j) & NOISE - 1)]) : 0;
          if (k > 0) { side[nS] = c; sideW[nS++] = k; sumS += k; }
        } else if (cov <= 0.5 && s > s0 && s < s1 && !hard) {
          const w = 1 - Math.max(0, al - half) / SKIRT, k = w * (1.3 - w) * (0.75 + 0.5 * lumps[lumpRow + ((j0 + j) & NOISE - 1)]) * (1 + 0.9 * lean * (l > 0 ? 1 : -1));
          if (k > 0) { side[nS] = c; sideW[nS++] = k; sumS += k; }
        }
      }
    }
    if (hard) { if (change) { this.store(i0, j0, ni, nj, false); this.touch(id, i0, j0, i0 + ni - 1, j0 + nj - 1); } return 0; }
    if (!lowW) return 0;
    const ridge = Math.min(0.15, 0.025 + 0.6 * Math.max(0, low / lowW)), full = 1 / (0.6 * ridge);
    if (sumS > 0 && vol > 0) {
      const k = vol * berm / sumS;
      for (let q = 0; q < nS; q++) { const c = side[q], r = (ridge - B[c]) * full, f = r > 0 ? Math.min(HEAP, k * sideW[q]) * (r < 1 ? r : 1) : 0; if (f < 1e-7) continue; B[c] += f; Q[c] += f; const w = turned(Q[c]); if (w > W[c]) W[c] = w; if (!K[c]) K[c] = 4; }
    }
    const go = Math.min(1, DRAGGED * vs * h * CPM);
    if (go > 1e-4) {
      const tx = -slip * fw.x + slide * sa.x, tz = -slip * fw.z + slide * sa.z, sum = Math.abs(tx) + Math.abs(tz) || 1, wi = Math.abs(tx) / sum, oi = tx > 0 ? nj : -nj, oj = tz > 0 ? 1 : -1;
      const lift = slip * spin > 0 ? (slip / vs) ** 2 * clamp((Math.abs(spin) - 0.3) / 1.5, 0, 1) * 0.96 : 0;
      let flung = 0, most = 0;
      for (let k = 0; k < nC; k++) {
        const c = under[k], q = Q[c], m = (q < LUG ? q : LUG) * go;
        if (m < 1e-8) continue;
        Q[c] = q - m; B[c] -= m;
        const mi = m * wi, mj = m - mi, a = c + oi, b = c + oj;
        if (K[a] & 2) G[a] += mi; else { flung += mi * lift; G[a] += mi * (1 - lift); }
        if (K[b] & 2) G[b] += mj; else { flung += mj * lift; G[b] += mj * (1 - lift); }
        if (m > most) most = m;
      }
      if (most > 0) {
        for (let c = 0, e = ni * nj; c < e; c++) { let f = G[c]; if (f === 0) continue; G[c] = 0; if (!(K[c] & 2)) { const r = (ridge - B[c]) * full; if (r < 1) f *= r > 0 ? r : 0; } B[c] += f; Q[c] += f; if (!(K[c] & 2)) { const w = turned(Q[c]); if (w > W[c]) W[c] = w; K[c] = Q[c] > 0.0025 ? 12 : 4; } }
        if (most > change) change = most;
        const d = this.debt[id];
        if (d && flung > 0) { d.v += flung * AREA; d.x = x; d.y = y; d.z = z; d.fx = fw.x; d.fy = fw.y; d.fz = fw.z; d.sx = sa.x; d.sz = sa.z; d.T = spin; d.slip = slip; d.slide = slide; d.kind = g.id; d.half = half; d.R = Math.hypot(x - hx, y - hy, z - hz); }
      }
    }
    if (change > 2e-5) this.settle(ni, nj, SOIL_LIST[g.id], 2);
    if (this.tick % TICK >= TICK - 2) { const f = this.feet[id]; if (f) { f.at = this.tick; f.i0 = i0; f.j0 = j0; f.ni = ni; f.nj = nj; f.K.set(K.subarray(0, ni * nj)); } }
    this.store(i0, j0, ni, nj, change > 2e-6);
    const s = this.slot(Math.floor(wx), Math.floor(wz));
    if (s >= 0) this.kind[s] = g.id;
    this.touch(id, i0, j0, i0 + ni - 1, j0 + nj - 1);
    this.loose = loose / lowW; this.dug = dug / lowW / h;
    return low / lowW;
  }
}
