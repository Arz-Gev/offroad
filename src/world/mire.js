import { makeSimplex2D, fbm, ridged, smoothstep, hyp } from './noise.js';
import { MAP_SIZE, CELL, N, SURF } from './grid.js';
import { earthKind } from './earth.js';

const HALF = MAP_SIZE / 2, NN = N + 1, DN = MAP_SIZE + 1, M = MAP_SIZE / 2 + 1;
const wide = makeSimplex2D(7307), near = makeSimplex2D(7321), vein = makeSimplex2D(7333), hole = makeSimplex2D(7349), wood = makeSimplex2D(5);
export const POOL_MAX = 0.4, POOL_LOW = 0.35, POOL_SPAN = POOL_MAX + POOL_LOW, DRY_DROP = 0.32, SEEP = { deep: 0.24, secs: 9 };

function smear(a, n, r) {
  const tmp = new Float32Array(a.length), w = 2 * r + 1;
  for (let pass = 0; pass < 2; pass++) {
    const src = pass ? tmp : a, out = pass ? a : tmp, step = pass ? n : 1, next = pass ? 1 : n;
    for (let line = 0; line < n; line++) {
      const o = line * next, end = o + (n - 1) * step;
      let s = 0;
      for (let k = -r; k <= r; k++) s += src[k > 0 ? o + k * step : o];
      for (let k = 0, i = o; k < n; k++, i += step) { out[i] = s / w; s += src[k + r + 1 < n ? i + (r + 1) * step : end] - src[k > r ? i - r * step : o]; }
    }
  }
  return a;
}

function shores(t) {
  const g = new Float32Array(M * M);
  const put = (cx, cz, r0, r1) => {
    for (let i = Math.max(0, Math.floor((cx - r1 + HALF) / 2)); i <= Math.min(M - 1, (cx + r1 + HALF) / 2); i++) for (let j = Math.max(0, Math.floor((cz - r1 + HALF) / 2)); j <= Math.min(M - 1, (cz + r1 + HALF) / 2); j++) {
      const v = smoothstep(r1, r0, hyp(i * 2 - HALF - cx, j * 2 - HALF - cz)), k = i * M + j;
      if (v > g[k]) g[k] = v;
    }
  };
  for (const w of t.water) {
    if (w.type === 'stream') for (let k = 0; k < w.pts.length; k += 3) put(w.pts[k].x, w.pts[k].z, w.width[k] + 1.5, w.width[k] + 8);
    else for (let i = 0; i < M; i++) { const u = (i * 2 - HALF - w.x) / w.rx; if (u * u < 1.9) for (let j = 0; j < M; j++) { const e = hyp(u, (j * 2 - HALF - w.z) / w.rz); if (e < 1.35) g[i * M + j] = Math.max(g[i * M + j], smoothstep(1.34, 1.08, e)); } }
  }
  return g;
}

export function wallow(t, { more = null, less = null } = {}) {
  const { heights: H, surface: S, trailDist: D, ox, oz } = t;
  const h2 = new Float32Array(M * M), score = new Float32Array(M * M), shore = shores(t);
  for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) h2[i * M + j] = H[i * 4 * NN + j * 4];
  const b1 = smear(Float32Array.from(h2), M, 3), b2 = smear(Float32Array.from(h2), M, 9);
  for (let i = 1; i < M - 1; i++) for (let j = 1; j < M - 1; j++) {
    const k = i * M + j, x = i * 2 - HALF, z = j * 2 - HALF, X = x + ox, Z = z + oz, h = h2[k], s0 = S[i * 4 * NN + j * 4];
    if (s0 === SURF.rock) { score[k] = -9; continue; }
    const slope = hyp(h2[k + M] - h2[k - M], h2[k + 1] - h2[k - 1]) / 4;
    if (slope > 0.3) { score[k] = -9; continue; }
    const low = Math.max(-1, Math.min(1.1, (b1[k] - h) * 2.2 + (b2[k] - h) * 0.45));
    const wx = X + 9 * near(X * 0.021, Z * 0.021), wz = Z + 9 * near(X * 0.021 + 31, Z * 0.021);
    const n1 = fbm(wide, wx * 0.0125, wz * 0.0125, 2), n2 = near(wx * 0.058, wz * 0.058);
    const line = smoothstep(0.8, 0.97, ridged(vein, wx * 0.019, wz * 0.019, 1)) * (0.35 + 0.65 * smoothstep(-0.3, 0.4, n1));
    const track = D[i * 4 * NN + j * 4] < 3 ? 0.4 : 0, shade = smoothstep(0.15, 0.75, fbm(wood, X * 0.0065, Z * 0.0065, 3) * 1.6 + 0.05);
    score[k] = 0.14 + 0.72 * n1 + 0.26 * n2 + 0.75 * low + 0.5 * line + 0.8 * shore[k] + track + 0.2 * shade + (more ? more(x, z) : 0) - 2.4 * smoothstep(0.09, 0.27, slope) - 0.7 * smoothstep(60, 130, h) - (less ? less(x, z) : 0);
  }
  const mire = t.mireRaw = new Float32Array(NN * NN);
  for (let i = 2; i < M - 3; i++) for (let j = 2; j < M - 3; j++) {
    const k = i * M + j, a = score[k], b = score[k + 1], c = score[k + M], d = score[k + M + 1];
    if (a < 0.2 && b < 0.2 && c < 0.2 && d < 0.2) continue;
    for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) {
      const u = p / 4, v = q / 4, o = (i * 4 + p) * NN + j * 4 + q, id = S[o];
      if (id === SURF.rock || id === SURF.gravel || id === SURF.asphalt) continue;
      const x = (i * 4 + p) * CELL - HALF, z = (j * 4 + q) * CELL - HALF, X = x + ox, Z = z + oz, td = D[o];
      const s = (a * (1 - u) + c * u) * (1 - v) + (b * (1 - u) + d * u) * v + 0.13 * near(X * 0.31, Z * 0.31) + 0.07 * near(X * 0.83, Z * 0.83);
      const m = smoothstep(0.3, 0.95, s);
      if (m <= 0) continue;
      const pit = smoothstep(-0.1, 0.65, hole(X * 0.17, Z * 0.17)), lump = hole(X * 0.44 + 9, Z * 0.44), rut = td < 3 ? Math.exp(-(((td - 0.8) / 0.36) ** 2)) : 0;
      const sandy = id === SURF.sand ? 0.35 : 1;
      mire[o] = m;
      H[o] -= sandy * m * (0.05 + 0.2 * pit * m + 0.13 * rut * (0.55 + 0.45 * near(X * 0.12, Z * 0.12)) - 0.045 * lump * m);
      if (s > 0.52 && id !== SURF.sand) S[o] = SURF.mud;
    }
  }
  for (let ix = 8; ix < N - 8; ix++) for (let iz = 8, o = ix * NN + 8; iz < N - 8; iz++, o++) {
    if (D[o] > 2.6 || S[o] !== SURF.dirt) continue;
    const X = ix * CELL - HALF + ox, Z = iz * CELL - HALF + oz, p = smoothstep(0.52, 0.86, hole(X * 0.41, Z * 0.41)) * smoothstep(0.05, 0.4, near(X * 0.03 + 70, Z * 0.03));
    if (p > 0) { H[o] -= 0.13 * p; mire[o] = Math.max(mire[o], 0.45 * p); }
  }
}

export function flood(t, { earth = null } = {}) {
  const { heights: H, surface: S, mireRaw: raw, ox, oz } = t, G = new Float32Array(DN * DN), W = new Float32Array(DN * DN), out = t.mire = new Uint8Array(DN * DN * 4), shut = new Uint8Array(DN * DN);
  for (let z = 0; z < DN; z++) for (let x = 0; x < DN; x++) { const i = z * DN + x; G[i] = H[x * 2 * NN + z * 2]; W[i] = x === 0 || z === 0 || x === DN - 1 || z === DN - 1 ? G[i] : G[i] + POOL_MAX; }
  const drain = (x, z, level) => {
    if (x < 0 || z < 0 || x >= DN || z >= DN) return;
    const i = z * DN + x;
    if (G[i] > level + 0.05) return;
    shut[i] = 1; W[i] = Math.max(level, G[i]);
  };
  for (const w of t.water) {
    if (w.type !== 'stream') { for (let x = Math.floor(w.x - w.rx * 1.15 + HALF); x <= w.x + w.rx * 1.15 + HALF; x++) for (let z = Math.floor(w.z - w.rz * 1.15 + HALF); z <= w.z + w.rz * 1.15 + HALF; z++) if (hyp((x - HALF - w.x) / w.rx, (z - HALF - w.z) / w.rz) < 1.15) drain(x, z, w.level); }
    else for (let k = 0; k < w.pts.length; k++) { const p = w.pts[k], r = Math.ceil(w.width[k] + 2); for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (a * a + b * b <= r * r) drain(Math.round(p.x + HALF) + a, Math.round(p.z + HALF) + b, w.level[k]); }
  }
  for (let round = 0; round < 14; round++) {
    let moved = 0;
    for (const way of [1, -1]) {
      const p = -way, q = -DN * way, e = q - way, f = q + way;
      for (let z = 1; z < DN - 1; z++) for (let x = 1, i = way > 0 ? z * DN + 1 : (DN - 1 - z) * DN + DN - 2; x < DN - 1; x++, i += way) {
        const w = W[i], g = G[i];
        if (w === g || shut[i]) continue;
        let m = W[i + p] < W[i + q] ? W[i + p] : W[i + q];
        if (W[i + e] < m) m = W[i + e];
        if (W[i + f] < m) m = W[i + f];
        if (m < g) m = g;
        if (m < w) { W[i] = m; moved++; }
      }
    }
    if (moved < 200) break;
  }
  const leak = new Float32Array(7);
  leak[SURF.grass] = 0.05; leak[SURF.sand] = 0.3; leak[SURF.gravel] = 0.2; leak[SURF.rock] = 0.04;
  const L = new Float32Array(DN * DN).fill(-POOL_LOW), seen = [];
  for (let z = 1; z < DN - 1; z++) for (let x = 1; x < DN - 1; x++) {
    const i = z * DN + x;
    if (shut[i]) continue;
    const d = W[i] - G[i];
    if (d <= 0.012) continue;
    const o = x * 2 * NN + z * 2, v = d - leak[S[o]] * (1 - 0.8 * raw[o]);
    L[i] = v;
    if (v > 0.005) seen.push(i);
  }
  for (const i of seen) for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
    const j = i + a * DN + b, d = W[i] - G[j];
    if (j < 0 || j >= L.length || L[j] > 0 || shut[j]) continue;
    const v = d > 0 ? -0.03 : d;
    if (v > L[j]) L[j] = v;
  }
  for (let z = 0; z < DN; z++) for (let x = 0; x < DN; x++) {
    const i = z * DN + x, o = x * 2 * NN + z * 2, X = x - HALF + ox, Z = z - HALF + oz, k = i * 4;
    out[k] = Math.round(255 * Math.max(0, Math.min(1, (L[i] + POOL_LOW) / POOL_SPAN)));
    out[k + 1] = Math.round(255 * Math.max(0, Math.min(1, 0.3 + 0.2 * near(X * 0.058, Z * 0.058) + 0.7 * raw[o] - (S[o] === SURF.sand ? 0.3 : 0))));
    out[k + 2] = Math.max(t.bank ? t.bank[o] : 0, earth ? Math.round(255 * earth(x - HALF, z - HALF)) : 0);
    const e = earthKind(X, Z), s = S[o] === SURF.sand ? 1 : 0;
    out[k + 3] = Math.round(255 * Math.min(1, (e + (0.25 - e) * 0.85 * s) + 0.28 * raw[o] * (1 - s) * smoothstep(0.4, 0.62, e)));
  }
  t.mireRaw = t.bank = null;
}

export class Mire {
  constructor(data, height) { this.d = data; this.height = height; }

  tap(x, z, c) {
    const D = this.d, fx = Math.max(0, Math.min(MAP_SIZE - 1e-3, x + HALF)), fz = Math.max(0, Math.min(MAP_SIZE - 1e-3, z + HALF)), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = (j * DN + i) * 4 + c;
    return ((D[o] * (1 - u) + D[o + 4] * u) * (1 - v) + (D[o + DN * 4] * (1 - u) + D[o + DN * 4 + 4] * u) * v) / 255;
  }

  soft(x, z) { return this.tap(x, z, 1); }
  kind(x, z) { return this.tap(x, z, 3); }

  pool(x, z, wet) {
    const l = this.tap(x, z, 0) * POOL_SPAN - POOL_LOW;
    return l <= -0.3 ? -1 : l - DRY_DROP * (1 - Math.min(1, wet + 0.6 * this.soft(x, z) ** 2));
  }
}
