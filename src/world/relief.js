import { makeSimplex2D, ridged, fbm, smoothstep, hyp } from './noise.js';
import { hash3 } from './worldgen.js';
import { MAP_SIZE, CELL, N, SURF } from './grid.js';

const rib = makeSimplex2D(6151), tuft = makeSimplex2D(6173);
const COARSE = { g: 7.2, salt: 8101, off: 0.5, flat: 0.3, lean: 0.1, span: 3, edge: 0.3, step: 2 };
const FINE = { g: 2.6, salt: 8209, off: 0.2, flat: 0.36, lean: 0.16, span: 1.5, edge: 0.5, step: 1 };
const lerp = (a, b, k) => a + (b - a) * k;
const F = 9, AROUND = [0, 0, 1, 0, -1, 0, 0, 1, 0, -1, 1, 1, -1, -1, 1, -1, -1, 1];

function addBlocks(t, H, cover, { g, salt, off, flat, lean, span, edge, step }) {
  const half = MAP_SIZE / 2, NN = t.NN, ox = t.ox, oz = t.oz, out = t.heights, n = Math.ceil(MAP_SIZE / g) + 5;
  const i0 = Math.floor((ox - half) / g) - 2, j0 = Math.floor((oz - half) / g) - 2, B = new Float64Array(n * n * F), made = new Uint8Array(n * n), near = new Float64Array(9 * F);
  const clip = v => v < 0 ? 0 : v > N ? N : v, at = (x, z) => H[clip(Math.round((x + half) / CELL)) * NN + clip(Math.round((z + half) / CELL))];
  const make = (k, i, j) => {
    made[k] = 1;
    const x = (i + 0.5 + (hash3(i, j, salt) - 0.5) * 0.86) * g - ox, z = (j + 0.5 + (hash3(i, j, salt + 1) - 0.5) * 0.86) * g - oz;
    const gx = (at(x + span, z) - at(x - span, z)) / (2 * span), gz = (at(x, z + span) - at(x, z - span)) / (2 * span), s = hyp(gx, gz) || 1e-6;
    const turn = (hash3(i, j, salt + 2) - 0.5) * 0.9, c = Math.cos(turn), q = Math.sin(turn);
    const long = 0.8 + hash3(i, j, salt + 3) * 0.5, slope = Math.min(1.3, s), o = k * F;
    B[o] = x; B[o + 1] = z; B[o + 2] = -(gx * c - gz * q) / s; B[o + 3] = -(gx * q + gz * c) / s; B[o + 4] = 1 / (g * 0.62 * long); B[o + 5] = 1 / (g * 0.46 / long);
    B[o + 6] = (hash3(i, j, salt + 4) - 0.5) * 2 * off * Math.min(1, slope * 1.3); B[o + 7] = flat * slope * (0.6 + 0.8 * hash3(i, j, salt + 5)); B[o + 8] = (hash3(i, j, salt + 6) - 0.5) * 2 * lean;
  };
  const S = step, first = (c, o) => Math.max(1, Math.ceil((c * g - o + half) / (CELL * S)));
  const val = S > 1 ? new Float32Array((N / S + 1) * (N / S + 1)) : null, W = N / S + 1;
  for (let i = 1; i < n - 1; i++) {
    const x0 = first(i + i0, ox), x1 = Math.min(N / S, first(i + i0 + 1, ox));
    for (let j = 1; j < n - 1; j++) {
      const z0 = first(j + j0, oz), z1 = Math.min(N / S, first(j + j0 + 1, oz));
      let ready = false;
      for (let ix = x0; ix < x1; ix++) for (let iz = z0; iz < z1; iz++) {
        const p = ix * S * NN + iz * S, m = cover[p];
        if (m === 0 && (S === 1 || cover[p - 1] + cover[p + 1] + cover[p - NN] + cover[p + NN] + cover[p - NN - 1] + cover[p - NN + 1] + cover[p + NN - 1] + cover[p + NN + 1] === 0)) continue;
        if (!ready) {
          ready = true;
          for (let e = 0, o = 0; e < 9; e++, o += F) {
            const a = AROUND[e * 2], b = AROUND[e * 2 + 1], k = (i + a) * n + j + b;
            if (made[k] === 0) make(k, i + a + i0, j + b + j0);
            for (let q = 0; q < F; q++) near[o + q] = B[k * F + q];
          }
        }
        const x = -half + ix * S * CELL, z = -half + iz * S * CELL;
        let q1 = 1e9, q2 = 1e9, h1 = 0, h2 = 0;
        for (let o = 0; o < 9 * F; o += F) {
          const ex = x - near[o], ez = z - near[o + 1], dx = near[o + 2], dz = near[o + 3], v = ex * dx + ez * dz, u = ez * dx - ex * dz;
          const qu = Math.abs(u) * near[o + 4], qv = Math.abs(v) * near[o + 5], q = 0.625 * (qu + qv) + 0.375 * Math.abs(qu - qv);
          if (q >= q2) continue;
          const h = near[o + 6] + near[o + 7] * v + near[o + 8] * u;
          if (q < q1) { q2 = q1; h2 = h1; q1 = q; h1 = h; } else { q2 = q; h2 = h; }
        }
        const r = h2 + (h1 - h2) * (0.5 + 0.5 * smoothstep(0, edge, q2 - q1));
        if (S > 1) val[ix * W + iz] = r; else out[p] += m * r;
      }
    }
  }
  if (S > 1) for (let ix = 1; ix < N; ix++) for (let iz = 1, odd = ix & 1, a = (ix >> 1) * W; iz < N; iz++) {
    const p = ix * NN + iz, m = cover[p];
    if (m === 0) continue;
    const k = a + (iz >> 1), k1 = odd ? k + W : k, e = iz & 1;
    out[p] += m * 0.25 * (val[k] + val[k + e] + val[k1] + val[k1 + e]);
  }
}

export function roughen(t, ease = null) {
  const { NN, heights: H, surface: S, trailDist: D, ox, oz } = t, half = MAP_SIZE / 2, M = N / 2 + 1;
  const smooth = Float32Array.from(H), rock = new Float32Array(M * M);
  t.before = Object.assign(Object.create(Object.getPrototypeOf(t)), t, { heights: smooth, surface: Uint8Array.from(S) });
  for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) if (S[i * 2 * NN + j * 2] === SURF.rock) rock[i * M + j] = 1;
  const wet = (cx, cz, r0, r1) => {
    for (let i = Math.max(0, Math.floor(cx - r1 + half)); i <= Math.min(M - 1, cx + r1 + half); i++) for (let j = Math.max(0, Math.floor(cz - r1 + half)); j <= Math.min(M - 1, cz + r1 + half); j++) {
      const k = i * M + j;
      if (rock[k] > 0) rock[k] = Math.min(rock[k], smoothstep(r0, r1, hyp(i - half - cx, j - half - cz)));
    }
  };
  for (const w of t.water) {
    if (w.type === 'stream') for (let k = 0; k < w.pts.length; k += 2) wet(w.pts[k].x, w.pts[k].z, w.width[k] + 3, w.width[k] + 8);
    else for (let i = 0; i < M; i++) { const u = (i - half - w.x) / w.rx; if (u * u < 1.7) for (let j = 0; j < M; j++) if (rock[i * M + j] > 0) rock[i * M + j] *= smoothstep(1.1, 1.3, hyp(u, (j - half - w.z) / w.rz)); }
  }
  blur(rock, M, 2);
  const cover = new Float32Array(NN * NN), ribs = new Float32Array(M * M).fill(9);
  const ribAt = (i, j) => {
    const k = i * M + j;
    if (ribs[k] === 9) ribs[k] = (ridged(rib, (i - half + ox) * 0.045, (j - half + oz) * 0.045, 3) - 0.62) * 1.5;
    return ribs[k];
  };
  const put = (ix, iz, c, h) => {
    if (c <= 0.3 || ix === 0 || iz === 0) return;
    const i = ix * NN + iz, x = -half + ix * CELL, z = -half + iz * CELL, rim = half - Math.max(Math.abs(x), Math.abs(z)), d = D[i];
    let m = smoothstep(0.3, 0.95, c);
    if (d < 5.6) m *= smoothstep(2.9, 5.6, d);
    if (rim < 34) m *= smoothstep(6, 34, rim);
    if (ease) m *= ease(x, z);
    cover[i] = m;
    H[i] += m * h;
  };
  for (let i = 0; i < M - 1; i++) for (let j = 0, k = i * M; j < M - 1; j++, k++) {
    const a = rock[k], b = rock[k + 1], c = rock[k + M], d = rock[k + M + 1];
    if (a + b + c + d <= 0.3) continue;
    const p = ribAt(i, j), q = ribAt(i, j + 1), r = ribAt(i + 1, j), s = ribAt(i + 1, j + 1);
    put(i * 2, j * 2, a, p);
    put(i * 2, j * 2 + 1, (a + b) / 2, (p + q) / 2);
    put(i * 2 + 1, j * 2, (a + c) / 2, (p + r) / 2);
    put(i * 2 + 1, j * 2 + 1, (a + b + c + d) / 4, (p + q + r + s) / 4);
  }
  addBlocks(t, smooth, cover, COARSE);
  addBlocks(t, smooth, cover, FINE);
  for (let ix = 1; ix < N; ix++) for (let iz = 1; iz < N; iz++) {
    const i = ix * NN + iz;
    if (S[i] !== SURF.rock || cover[i] === 0) continue;
    const slope = hyp(H[i + NN] - H[i - NN], H[i + 1] - H[i - 1]) / (2 * CELL);
    if (slope < 0.5 && slope < 0.3 + 0.35 * fbm(tuft, (-half + ix * CELL + ox) * 0.13, (-half + iz * CELL + oz) * 0.13, 2)) S[i] = SURF.grass;
  }
}

export function banks(t) {
  const { NN, heights: H, trailDist: D, ox, oz } = t, R = 17, S2 = Math.SQRT2 * CELL, half = MAP_SIZE / 2;
  const dist = new Float32Array(NN * NN).fill(99), was = Float32Array.from(H), bank = t.bank = new Uint8Array(NN * NN);
  const B = 32, BN = N / B, block = new Uint8Array(BN * BN), at = [];
  for (let ix = 0; ix < NN; ix++) for (let iz = 0; iz < NN; iz++) {
    const i = ix * NN + iz;
    if (D[i] >= 2.8) continue;
    dist[i] = 0;
    const a = Math.min(BN - 1, Math.floor(ix / B)), b = Math.min(BN - 1, Math.floor(iz / B));
    for (let p = Math.max(0, a - 1); p <= Math.min(BN - 1, a + 1); p++) for (let q = Math.max(0, b - 1); q <= Math.min(BN - 1, b + 1); q++) block[p * BN + q] = 1;
  }
  for (let ix = 1; ix < N; ix++) for (let q = 0, a = Math.floor(ix / B) * BN; q < BN; q++) if (block[a + q]) {
    for (let iz = Math.max(1, q * B); iz < (q + 1) * B; iz++) if (dist[ix * NN + iz] > 0) at.push(ix * NN + iz);
  }
  const sweep = (A, step, sign) => {
    for (const way of [1, -1]) {
      const a = -NN * way, b = -way, c = (-NN - 1) * way, e = (-NN + 1) * way, n = at.length;
      for (let k = 0; k < n; k++) {
        const i = at[way > 0 ? k : n - 1 - k], s = step ? step[i] : 1, d = dist[i];
        if (s === 0) continue;
        const s1 = CELL * s, s2 = S2 * s;
        let m = A[i], v;
        if (sign > 0) {
          if ((v = A[i + a] + s1) < m) m = v;
          if ((v = A[i + b] + s1) < m) m = v;
          if ((v = A[i + c] + s2) < m) m = v;
          if ((v = A[i + e] + s2) < m) m = v;
        } else {
          if (dist[i + a] < d && (v = A[i + a] - s1) > m) m = v;
          if (dist[i + b] < d && (v = A[i + b] - s1) > m) m = v;
          if (dist[i + c] < d && (v = A[i + c] - s2) > m) m = v;
          if (dist[i + e] < d && (v = A[i + e] - s2) > m) m = v;
        }
        A[i] = m;
      }
    }
  };
  sweep(dist, null, 1);
  const list = [], steep = new Float32Array(NN * NN);
  for (const i of at) {
    const d = dist[i];
    if (d > R) continue;
    const ix = Math.floor(i / NN), X = -half + ix * CELL + ox, Z = -half + (i - ix * NN) * CELL + oz;
    steep[i] = 0.6 + 0.16 * rib(X * 0.045, Z * 0.045) + 0.1 * tuft(X * 0.16, Z * 0.16) + Math.max(0, d - 8) * 0.2;
    list.push(i);
  }
  sweep(H, steep, 1); sweep(H, steep, -1); sweep(H, steep, 1);
  const out = new Float32Array(list.length), n = list.length;
  for (let pass = 0; pass < 7; pass++) {
    for (let k = 0; k < n; k++) { const i = list[k]; out[k] = H[i] * 0.4 + (H[i - 1] + H[i + 1] + H[i - NN] + H[i + NN]) * 0.15; }
    for (let k = 0; k < n; k++) { const i = list[k], bend = Math.abs(out[k] - H[i]); H[i] = lerp(H[i], out[k], Math.min(1, Math.abs(was[i] - H[i]) * 1.5 + smoothstep(0.012, 0.05, bend)) * Math.min(1, dist[i])); }
  }
  for (let k = 0; k < n; k++) {
    const i = list[k], cut = Math.min(1, Math.abs(was[i] - H[i]) * 0.9), edge = Math.min(1, dist[i] / 1.5);
    const ix = Math.floor(i / NN), X = -half + ix * CELL + ox, Z = -half + (i - ix * NN) * CELL + oz;
    const near = 1 - smoothstep(5, 9, dist[i]);
    bank[i] = 255 * Math.max(Math.min(1, cut * 2.2), near) * (1 - smoothstep(4.5, 8, was[i] - H[i]));
    if (cut > 0.02) H[i] += cut * edge * (fbm(tuft, X * 0.32, Z * 0.32, 3) * 0.15 + rib(X * 0.11, Z * 0.11) * 0.16);
  }
}

export function slump(t, x0, x1, z0, z1) {
  const { heights: H, NN } = t, half = MAP_SIZE / 2, S2 = Math.SQRT2 * CELL, a0 = Math.round((x0 + half) / CELL), a1 = Math.round((x1 + half) / CELL), b0 = Math.round((z0 + half) / CELL), b1 = Math.round((z1 + half) / CELL);
  const lean = (ix, iz) => 0.72 + 0.14 * rib(ix * 0.09, iz * 0.09) + 0.1 * tuft(ix * 0.31, iz * 0.31), was = new Float32Array((a1 - a0 + 1) * (b1 - b0 + 1)), W = b1 - b0 + 1;
  for (let i = a0; i <= a1; i++) for (let j = b0; j <= b1; j++) was[(i - a0) * W + j - b0] = H[i * NN + j];
  for (let round = 0; round < 2; round++) for (const w of [1, -1]) for (let i = w > 0 ? a0 + 1 : a1 - 1; w > 0 ? i < a1 : i > a0; i += w) for (let j = w > 0 ? b0 + 1 : b1 - 1; w > 0 ? j < b1 : j > b0; j += w) {
    const o = i * NN + j, s = lean(i, j), m = Math.max(H[o - NN * w] - s * CELL, H[o - w] - s * CELL, H[o - (NN + 1) * w] - s * S2, H[o - (NN - 1) * w] - s * S2);
    if (m > H[o]) H[o] = m;
  }
  const next = new Float32Array(was.length);
  for (let pass = 0; pass < 5; pass++) {
    for (let i = a0 + 1; i < a1; i++) for (let j = b0 + 1; j < b1; j++) {
      const o = i * NN + j, h = H[o], bend = (H[o - 1] + H[o + 1] + H[o - NN] + H[o + NN]) / 4 - h, soft = smoothstep(0.03, 0.12, Math.abs(bend));
      next[(i - a0) * W + j - b0] = h + bend * 0.8 * soft;
    }
    for (let i = a0 + 1; i < a1; i++) for (let j = b0 + 1; j < b1; j++) H[i * NN + j] = next[(i - a0) * W + j - b0];
  }
  for (let i = a0 + 1; i < a1; i++) for (let j = b0 + 1; j < b1; j++) {
    const up = H[i * NN + j] - was[(i - a0) * W + j - b0];
    if (up > 0.02) H[i * NN + j] += Math.min(1, up * 1.5) * (0.1 * rib(i * 0.16, j * 0.16) + 0.05 * tuft(i * 0.42, j * 0.42));
  }
}

export function footing(t, x, z) {
  const h = t.surfaceHeight(x, z), r = 0.4;
  if (h === t.before.surfaceHeight(x, z)) return h;
  return Math.min(h, t.surfaceHeight(x + r, z), t.surfaceHeight(x - r, z), t.surfaceHeight(x, z + r), t.surfaceHeight(x, z - r));
}

function blur(a, n, r) {
  const tmp = new Float32Array(a.length), w = 2 * r + 1;
  for (let pass = 0; pass < 2; pass++) {
    const src = pass ? tmp : a, out = pass ? a : tmp, step = pass ? n : 1, next = pass ? 1 : n;
    for (let line = 0; line < n; line++) {
      let s = 0;
      const o = line * next, end = o + (n - 1) * step;
      for (let k = -r; k <= r; k++) s += src[k > 0 ? o + k * step : o];
      for (let k = 0, i = o; k < n; k++, i += step) {
        out[i] = s / w;
        s += src[k + r + 1 < n ? i + (r + 1) * step : end] - src[k > r ? i - r * step : o];
      }
    }
  }
}
