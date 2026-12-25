export const CPM = 32;
export const SIDE = 32;
export const COARSE = 8;
export const NOMINAL = 57e3;
const CELL = 1 / CPM, TT = SIDE * SIDE, CC = COARSE * COARSE, BLK = SIDE / COARSE;
const NEAR = 64, BOX = 72;
const SKIRT = 0.11, WAKE = 0.14, FLOW = 3.2;
const NOISE = 64;

export const PRINTS = { mud: [0, 0.12], road: [1, 0.04], gravel: [2, 0.056], chevron: [3, 0.16] };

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

export class Soil {
  constructor({ cap = 24 } = {}) {
    this.ox = 0; this.oz = 0;
    this.max = 2560;
    this.cap = 0; this.n = 0; this.next = 0;
    this.map = new Map();
    this.nearX = new Int32Array(NEAR * NEAR).fill(1 << 30); this.nearZ = new Int32Array(NEAR * NEAR); this.nearS = new Int32Array(NEAR * NEAR);
    this.old = new Map(); this.patches = new Map(); this.quads = new Set();
    this.grow(cap);
    this.B = new Float32Array(BOX * BOX); this.W = new Uint8Array(BOX * BOX); this.M = new Uint32Array(BOX * BOX); this.K = new Uint8Array(BOX * BOX);
    this.side = new Int32Array(BOX * BOX); this.sideW = new Float32Array(BOX * BOX);
    this.tail = new Int32Array(BOX * BOX); this.tailW = new Float32Array(BOX * BOX);
    this.dirty = [];
    this.version = 0; this.wide = 0;
    this.cx = 0; this.cz = 0;
  }

  grow(cap) {
    const n = Math.min(this.max, cap), up = (T, k, old) => { const a = new T(n * k); if (old) a.set(old); return a; };
    this.h = up(Float32Array, TT, this.h); this.worn = up(Uint8Array, TT, this.worn); this.mark = up(Uint32Array, TT, this.mark);
    this.mid = up(Int16Array, 2 * CC, this.mid);
    this.tx = up(Int32Array, 1, this.tx); this.tz = up(Int32Array, 1, this.tz);
    this.cap = n;
  }

  clear() {
    this.map.clear(); this.old.clear(); this.patches.clear(); this.quads.clear(); this.nearX.fill(1 << 30); this.n = this.next = 0; this.version++; this.wide++;
    this.dirty.length = 0;
  }

  shift(dx, dz) {
    this.ox += dx; this.oz += dz;
    this.cx -= dx; this.cz -= dz;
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
    const k = this.key(tx, tz), o = s * TT, was = this.old.get(k);
    this.h.fill(0, o, o + TT); this.worn.fill(0, o, o + TT); this.mark.fill(0, o, o + TT);
    if (was) {
      this.old.delete(k);
      for (let a = 0; a < SIDE; a++) for (let b = 0; b < SIDE; b++) {
        const fa = Math.max(0, Math.min(COARSE - 1.001, (a - 1.5) / BLK)), fb = Math.max(0, Math.min(COARSE - 1.001, (b - 1.5) / BLK)), ia = fa | 0, ib = fb | 0, u = fa - ia, v = fb - ib, c = ia * COARSE + ib;
        const mix = q => (was[q + c] * (1 - v) + was[q + c + 1] * v) * (1 - u) + (was[q + c + COARSE] * (1 - v) + was[q + c + COARSE + 1] * v) * u;
        this.h[o + a * SIDE + b] = mix(0) * 1e-4; this.worn[o + a * SIDE + b] = mix(CC);
      }
      this.mid.set(was, s * 2 * CC);
    } else this.mid.fill(0, s * 2 * CC, (s + 1) * 2 * CC);
    this.map.set(k, s);
    const quad = this.key(tx >> 2, tz >> 2);
    if (!this.quads.has(quad)) { this.quads.add(quad); this.wide++; }
    this.flag(tx, tz);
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
    let bits = 0;
    for (let a = 0; a < COARSE; a++) for (let b = 0; b < COARSE; b++) {
      let sum = 0, w = 0, big = 0;
      for (let p = 0; p < BLK; p++) { const i = o + (a * BLK + p) * SIDE + b * BLK; for (let q = 0; q < BLK; q++) { const v = h[i + q]; sum += v; w += worn[i + q]; if (v > big) big = v; else if (-v > big) big = -v; } }
      out[at + a * COARSE + b] = Math.round(sum * k * 1e4); out[at + CC + a * COARSE + b] = Math.round(w * k);
      if (big > 3e-4) bits |= (a < 2 ? 1 : 0) | (a > 5 ? 2 : 0) | (b < 2 ? 4 : 0) | (b > 5 ? 8 : 0) | (a < 2 && b < 2 ? 16 : 0) | (a < 2 && b > 5 ? 32 : 0) | (a > 5 && b < 2 ? 64 : 0) | (a > 5 && b > 5 ? 128 : 0);
    }
    if (bits & 1) this.flag(tx - 1, tz); if (bits & 2) this.flag(tx + 1, tz); if (bits & 4) this.flag(tx, tz - 1); if (bits & 8) this.flag(tx, tz + 1);
    if (bits & 16) this.flag(tx - 1, tz - 1); if (bits & 32) this.flag(tx - 1, tz + 1); if (bits & 64) this.flag(tx + 1, tz - 1); if (bits & 128) this.flag(tx + 1, tz + 1);
  }

  midOf(tx, tz) {
    const s = this.slot(tx, tz);
    if (s >= 0) { this.midAt = s * 2 * CC; return this.mid; }
    this.midAt = 0;
    return this.old.get(this.key(tx, tz)) || null;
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
    const { B, W, K, h, worn } = this;
    let peak = 0;
    for (let i = 0; i < ni;) {
      const gi = i0 + i, a0 = gi & 31, an = Math.min(SIDE - a0, ni - i);
      for (let j = 0; j < nj;) {
        const gj = j0 + j, b0 = gj & 31, bn = Math.min(SIDE - b0, nj - j), s = this.slot(gi >> 5, gj >> 5);
        for (let a = 0; a < an; a++) {
          const to = (i + a) * nj + j;
          if (s < 0) { for (let b = 0; b < bn; b++) { B[to + b] = 0; W[to + b] = 0; K[to + b] = 0; } continue; }
          const from = s * TT + (a0 + a) * SIDE + b0;
          for (let b = 0; b < bn; b++) { const v = h[from + b]; B[to + b] = v; W[to + b] = worn[from + b]; K[to + b] = 0; if (v > peak) peak = v; else if (-v > peak) peak = -v; }
        }
        j += bn;
      }
      i += an;
    }
    return peak;
  }

  store(i0, j0, ni, nj) {
    const { B, W, M, K } = this;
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
          const { h, worn, mark } = this;
          for (let a = 0; a < an; a++) {
            const from = (i + a) * nj + j, to = s * TT + (a0 + a) * SIDE + b0;
            for (let b = 0; b < bn; b++) { h[to + b] = B[from + b]; worn[to + b] = W[from + b]; if (K[from + b] & 1) mark[to + b] = M[from + b]; }
          }
        }
        j += bn;
      }
      i += an;
    }
  }

  touch(id, i0, j0, i1, j1) {
    let d = this.dirty[id];
    if (!d) { this.dirty[id] = [i0, j0, i1, j1]; return; }
    if (d[2] < d[0]) { d[0] = i0; d[1] = j0; d[2] = i1; d[3] = j1; return; }
    if (i0 < d[0]) d[0] = i0; if (j0 < d[1]) d[1] = j0; if (i1 > d[2]) d[2] = i1; if (j1 > d[3]) d[3] = j1;
  }

  pit(x, z, r, deep, turn = 230) {
    const wx = x + this.ox, wz = z + this.oz, R = r * 1.45, step = BOX - 2, i0 = Math.floor((wx - R) * CPM), j0 = Math.floor((wz - R) * CPM), i1 = Math.ceil((wx + R) * CPM), j1 = Math.ceil((wz + R) * CPM);
    for (let a = i0; a <= i1; a += step) for (let b = j0; b <= j1; b += step) {
      const ni = Math.min(step, i1 - a + 1), nj = Math.min(step, j1 - b + 1), { B, W, K } = this;
      this.load(a, b, ni, nj);
      for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) {
        const gi = a + i, gj = b + j, d = Math.hypot(gi * CELL - wx, gj * CELL - wz) / r, l = lumps[(gi & NOISE - 1) * NOISE + (gj & NOISE - 1)], e = d + (l - 0.5) * 0.35, c = i * nj + j;
        if (e > 1.4) continue;
        const bowl = e < 1 ? -deep * (1 - e * e) * (0.75 + 0.5 * l) : 0, rim = Math.max(0, 1 - Math.abs(e - 1.08) / 0.32) * deep * 0.3 * (0.4 + 1.2 * l);
        B[c] += bowl + rim; W[c] = Math.max(W[c], turn * Math.min(1, (1.4 - e) * 4)); K[c] = 4;
      }
      this.store(a, b, ni, nj);
      this.touch(16 + (this.spare = ((this.spare ?? -1) + 1) % 24), a, b, a + ni - 1, b + nj - 1);
    }
  }

  press(p) {
    const { id, x, y, z, hx, hy, hz, gx, gz, fw, sa, half, s0, s1, map, mapN, mapS, ring, NS, rows, press, soil: g, slip, slide, roll, style, pitch, h } = p;
    const ax = fw.x + gx * fw.y, az = fw.z + gz * fw.y, bx = sa.x + gx * sa.y, bz = sa.z + gz * sa.y, det = ax * bz - az * bx;
    if (Math.abs(det) < 0.2) return 0;
    const sP = (x - hx) * fw.x + (y - hy) * fw.y + (z - hz) * fw.z, lP = (x - hx) * sa.x + (y - hy) * sa.y + (z - hz) * sa.z;
    const spin = slip > 0.4 ? -1 : slip < -0.4 ? 1 : 0, tail = spin ? 0.34 : 0;
    const A = s0 - WAKE - (spin < 0 ? tail : 0), Z = s1 + WAKE + (spin > 0 ? tail : 0), L = half + SKIRT;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < 4; k++) {
      const s = (k & 1 ? Z : A) - sP, l = (k & 2 ? L : -L) - lP, dx = (s * bz - l * az) / det, dz = (l * ax - s * bx) / det;
      if (dx < x0) x0 = dx; if (dx > x1) x1 = dx; if (dz < z0) z0 = dz; if (dz > z1) z1 = dz;
    }
    const wx = x + this.ox, wz = z + this.oz;
    const i0 = Math.floor((x0 + wx) * CPM) - 1, j0 = Math.floor((z0 + wz) * CPM) - 1;
    const ni = Math.min(BOX, Math.ceil((x1 + wx) * CPM) + 2 - i0), nj = Math.min(BOX, Math.ceil((z1 + wz) * CPM) + 2 - j0);
    let peak = this.load(i0, j0, ni, nj);
    const { B, W, M, K, side, sideW, tail: back, tailW: backW } = this;
    const { z0: soft, n, deep, dig, berm, hold, ease, print } = g;
    const slipA = Math.min(8, Math.hypot(slip, slide)), smear = Math.min(1, slipA / 2.5), lean = Math.max(-1, Math.min(1, slide / 0.6));
    const ang = Math.atan2(fw.z, fw.x), angB = Math.round((ang / (2 * Math.PI) + 1) * 256) & 255, rs = (rows - 1) / 0.9 / (2 * half), rate = FLOW * h;
    const lim = hold * CELL, digK = dig * slipA * h, law = lawOf(n), stepS = az * CELL, stepL = bz * CELL, mapTop = map.length - 1, midR = (rows - 1) / 2;
    const seenK = 63 * print * (1 - 0.75 * smear) / (0.5 * NOMINAL), wornK = 105 * Math.min(1, print * 1.4), phK = 1 / pitch, tag = angB << 16 | style << 30;
    let vol = 0, dug = 0, nS = 0, sumS = 0, nB = 0, sumB = 0, change = 0, low = 0, lowW = 0;
    for (let i = 0; i < ni; i++) {
      const dx = (i0 + i) * CELL - wx, dz0 = j0 * CELL - wz, sA = sP + ax * dx + az * dz0, lA = lP + bx * dx + bz * dz0;
      let ja = 0, jb = nj - 1;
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
        const lump = lumps[lumpRow + ((j0 + j) & NOISE - 1)];
        if (d > 0) {
          const pr = press * Math.sqrt(d), b = B[c], deepZ = b < 0 ? -b : 0, zr = deepZ / (soft * (0.7 + 0.6 * lump)) * LUT, zi = zr < LN ? zr | 0 : LN, zf = zr < LN ? zr - zi : 0;
          let ps = law[zi] + (law[zi + 1] - law[zi]) * zf, ks = n * ps / Math.max(deepZ, 0.1 * soft);
          const over = deepZ - deep;
          if (over > 0) { ps += NOMINAL * over * 60; ks += NOMINAL * 60; }
          K[c] = 2;
          if (cov > 0.5) {
            const seen = seenK * pr, ph = (roll + s) * phK, side8 = l * 400;
            K[c] = 3;
            M[c] = (ph - Math.floor(ph)) * 255.99 | ((side8 < -127 ? 1 : side8 > 127 ? 255 : side8 + 128 | 0) << 8) | tag | ((seen > 63 ? 63 : seen | 0) << 24);
            let wn = wornK;
            if (deepZ > 0.012 || digK > 5e-4) { const t = 128 + 127 * (deepZ / 0.07 + digK * 60); wn = t > 255 ? 255 : t; }
            if (wn > W[c]) W[c] = wn;
          }
          if (pr > ps) {
            const f = Math.min(rate, ease * (pr - ps) / (pr / (2 * d) + ks)) * cov;
            B[c] -= f; vol += f; if (f > change) change = f;
          }
          if (digK > 0) {
            const f = digK * Math.min(2, pr / NOMINAL) * Math.max(0, 1 - deepZ / deep) * cov;
            B[c] -= f; dug += f; if (f > change) change = f;
          }
          low -= B[c]; lowW++;
        } else if (cov <= 0.5 && s > s0 && s < s1) {
          const w = 1 - Math.max(0, al - half) / SKIRT, k = w * w * (0.35 + 1.3 * lump) * (1 + 0.9 * lean * (l > 0 ? 1 : -1));
          if (k > 0) { side[nS] = c; sideW[nS++] = k; sumS += k; }
        } else if (tail && cov > 0 && (spin < 0 ? s < s0 : s > s1)) {
          const t = (spin < 0 ? s0 - s : s - s1) / (tail + WAKE), k = Math.max(0, 1 - t) * (0.4 + 1.2 * lump);
          if (k > 0) { back[nB] = c; backW[nB++] = k; sumB += k; }
        }
      }
    }
    if (change < 1e-6 && vol < 1e-6) { if (lowW) this.store(i0, j0, ni, nj); if (lowW) this.touch(id, i0, j0, i0 + ni - 1, j0 + nj - 1); return lowW ? low / lowW : 0; }
    if (sumS > 0) {
      const k = (vol * berm + dug * 0.25) / sumS;
      for (let q = 0; q < nS; q++) {
        const c = side[q], f = Math.min(0.004, k * sideW[q]);
        B[c] += f; if (f > 1e-5) { const w = Math.min(255, 128 + 127 * Math.min(1, B[c] / 0.02 + 0.2)) | 0; if (w > W[c]) W[c] = w; if (!K[c]) K[c] = 4; }
      }
    }
    if (sumB > 0 && dug > 0) {
      const k = dug * 0.55 / sumB;
      for (let q = 0; q < nB; q++) { const c = back[q]; B[c] += Math.min(0.006, k * backW[q]); W[c] = Math.max(W[c], 200); K[c] = 4; }
    }
    if (peak + change + (sumB > 0 ? 0.006 : 0) > lim * 0.9) for (let pass = 0; pass < 2; pass++) for (let i = 0; i < ni - 1; i++) for (let j = 0; j < nj - 1; j++) {
      const c = i * nj + j;
      for (let q = 0; q < 2; q++) {
        const e = q ? c + 1 : c + nj, d = B[c] - B[e];
        if (d > lim) { if (K[e] & 2) continue; const m = (d - lim) * 0.3; B[c] -= m; B[e] += m; }
        else if (d < -lim) { if (K[c] & 2) continue; const m = (-d - lim) * 0.3; B[e] -= m; B[c] += m; }
      }
    }
    this.store(i0, j0, ni, nj);
    this.touch(id, i0, j0, i0 + ni - 1, j0 + nj - 1);
    return lowW ? low / lowW : 0;
  }
}
