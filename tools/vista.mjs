import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { makeSimplex2D, fbm, smoothstep, lerp } from '../src/world/noise.js';
import { gullyAt } from '../src/world/erosion.js';
import { ClassicTerrain } from '../src/world/maps/classic/terrain.js';
import { VISTA, packVista } from '../src/world/maps/classic/vista.js';

const STEPS = +(process.env.STEPS || 140), OUT = process.env.OUT || 'public/ground/vista.bin';
const { n: N, cell: C, half: HALF } = VISTA, CELLS = N * N;
const t0 = performance.now();
const near = new ClassicTerrain(7), old = near.far.heights;
const n1 = makeSimplex2D(1207), n3 = makeSimplex2D(1223), n4 = makeSimplex2D(1237), n5 = makeSimplex2D(1251), n6 = makeSimplex2D(1267);
const up = new Float32Array(CELLS), h = new Float32Array(CELLS), fix = new Uint8Array(CELLS), hard = new Float32Array(CELLS);
const PASS = [[62, 34], [250, 34]], LIFT = +(process.env.LIFT || 11);
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  const x0 = -HALF + i * C, z0 = -HALF + j * C, k = i * N + j, r = Math.hypot(x0, z0), rb = Math.max(Math.abs(x0), Math.abs(z0));
  const x = x0 + 300 * fbm(n4, x0 * 0.0006, z0 * 0.0006, 2), z = z0 + 300 * fbm(n4, x0 * 0.0006 + 40, z0 * 0.0006, 2);
  const rw = r + 450 * n1(x0 * 0.0006 + 9, z0 * 0.0006), az = (Math.atan2(x0, z0) * 180 / Math.PI + 360) % 360;
  let gap = 1;
  for (const [a, w] of PASS) { const d = Math.abs(((az - a + 540) % 360) - 180); gap = Math.min(gap, lerp(0.35, 1, smoothstep(w * 0.4, w, d))); }
  const pass = smoothstep(-0.75, 0.3, n5(x * 0.00055, z * 0.00055));
  const a = smoothstep(600, 1700, rw), b = smoothstep(1900, 3100, rw), out = smoothstep(4500, 3500, rw);
  up[k] = (0.2 * smoothstep(500, 800, r) + 0.36 * a * (0.25 + 0.75 * pass) + 0.62 * b * out * (0.4 + 0.6 * pass)) * (0.8 + 0.45 * n6(x * 0.0009, z * 0.0009)) * gap;
  hard[k] = fbm(n3, x0 * 0.0021 + 3, z0 * 0.0021, 3);
  h[k] = 12 + 220 * up[k] + 16 * n3(x0 * 0.004, z0 * 0.004) + 6 * n6(x0 * 0.013, z0 * 0.013);
  if (rb <= 560) { fix[k] = 1; h[k] = old[k]; }
  if (i === 0 || j === 0 || i === N - 1 || j === N - 1) { fix[k] = 1; h[k] = 90; }
}
const NB = [1, -1, N, -N, N + 1, N - 1, -N + 1, -N - 1], ND = [C, C, C, C, C * Math.SQRT2, C * Math.SQRT2, C * Math.SQRT2, C * Math.SQRT2];
const rcv = new Int32Array(CELLS), rd = new Float32Array(CELLS), nd = new Int32Array(CELLS + 1), don = new Int32Array(CELLS), stack = new Int32Array(CELLS), A = new Float32Array(CELLS), st = new Int32Array(CELLS);
const K = 0.05, UP = LIFT, SOFT = +(process.env.SOFT || 0.46);
for (let it = 0; it < STEPS; it++) {
  nd.fill(0);
  for (let k = 0; k < CELLS; k++) {
    let best = k, bs = 0, bd = C;
    if (!fix[k]) for (let q = 0; q < 8; q++) { const o = k + NB[q], s = (h[k] - h[o]) / ND[q]; if (s > bs) { bs = s; best = o; bd = ND[q]; } }
    rcv[k] = best; rd[k] = bd; nd[best + 1]++;
  }
  for (let k = 0; k < CELLS; k++) nd[k + 1] += nd[k];
  const at = nd.slice(0, CELLS);
  for (let k = 0; k < CELLS; k++) don[at[rcv[k]]++] = k;
  let top = 0;
  for (let k = 0; k < CELLS; k++) if (rcv[k] === k) {
    let sp = 0; st[sp++] = k;
    while (sp) { const u = st[--sp]; stack[top++] = u; for (let q = nd[u]; q < nd[u + 1]; q++) if (don[q] !== u) st[sp++] = don[q]; }
  }
  A.fill(C * C);
  for (let t = CELLS - 1; t >= 0; t--) { const u = stack[t]; if (rcv[u] !== u) A[rcv[u]] += A[u]; }
  const last = it > STEPS - 25 ? 0.35 : 1;
  for (let t = 0; t < CELLS; t++) {
    const u = stack[t], r = rcv[u];
    if (fix[u]) continue;
    let v = h[u] + up[u] * UP * last;
    if (r !== u) {
      const tough = smoothstep(-0.05, 0.55, hard[u] + 0.75 * smoothstep(330, 620, h[u]));
      const F = K * last * (1.1 - 0.35 * tough) * Math.sqrt(A[u]) / rd[u];
      v = (v + F * h[r]) / (1 + F);
      const lim = h[r] + rd[u] * lerp(SOFT, 1.12, tough);
      if (v > lim) v = lim + (v - lim) * 0.12;
    }
    h[u] = v;
  }
}
const out = Float32Array.from(h);
for (let i = 1; i < N - 1; i++) for (let j = 1; j < N - 1; j++) { const k = i * N + j; if (!fix[k]) out[k] = h[k] * 0.52 + (h[k + 1] + h[k - 1] + h[k + N] + h[k - N]) * 0.12; }
const G = { size: 170, amp: 9, oct: 3, gain: 0.5, turn: 0.75, sharp: 0.6, from: 0.1, full: 0.6 }, D = new Float32Array(CELLS);
for (let i = 1; i < N - 1; i++) for (let j = 1; j < N - 1; j++) { const k = i * N + j; if (!fix[k]) D[k] = gullyAt(-HALF + i * C, -HALF + j * C, (out[k + N] - out[k - N]) / (2 * C), (out[k + 1] - out[k - 1]) / (2 * C), G); }
let hi = 0;
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  const k = i * N + j, rb = Math.max(Math.abs(-HALF + i * C), Math.abs(-HALF + j * C));
  out[k] = lerp(old[k], out[k] + D[k], smoothstep(560, 760, rb));
  hi = Math.max(hi, out[k]);
}
if (process.env.SKY) {
  const at = (x, z) => { if (Math.max(Math.abs(x), Math.abs(z)) < 511) return near.heightAt(x, z); const i = Math.min(N - 1, Math.max(0, Math.round((x + HALF) / C))), j = Math.min(N - 1, Math.max(0, Math.round((z + HALF) / C))); return out[i * N + j]; };
  for (const [name, ex, ez] of [['spawn', 0, 46], ['lookout', -318, -250], ['lake', 386, 44]]) {
    const ey = near.heightAt(ex, ez) + 2, row = [];
    for (let a = 0; a < 360; a += 15) {
      const s = Math.sin(a * Math.PI / 180), c = Math.cos(a * Math.PI / 180); let m = 0, md = 0;
      for (let d = 30; d < 3900; d += 8) { const e = (at(ex + s * d, ez + c * d) - ey) / d; if (e > m) { m = e; md = d; } }
      row.push(`${a}:${(Math.atan(m) * 57.3).toFixed(1)}@${md}`);
    }
    console.log(name, row.join(' '));
  }
}
if (process.env.SKY) {
  const s = [];
  for (let i = 1; i < N - 1; i++) for (let j = 1; j < N - 1; j++) { const k = i * N + j; if (Math.max(Math.abs(i - 256), Math.abs(j - 256)) * C > 700) s.push(Math.atan(Math.hypot(out[k + N] - out[k - N], out[k + 1] - out[k - 1]) / (2 * C)) * 57.3); }
  s.sort((a, b) => a - b);
  console.log('slope degrees 10/25/50/75/90/98 %', [0.1, 0.25, 0.5, 0.75, 0.9, 0.98].map(q => s[Math.floor(q * s.length)].toFixed(0)).join(' '));
}
const bin = deflateSync(packVista(out), { level: 9 });
mkdirSync('public/ground', { recursive: true });
writeFileSync(OUT, bin);
if (process.env.RAW) writeFileSync(process.env.RAW, Buffer.from(out.buffer));
console.log('steps', STEPS, 'ms', performance.now() - t0 | 0, 'highest', hi | 0, 'KB', bin.length >> 10);
