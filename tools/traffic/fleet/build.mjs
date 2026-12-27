import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { M, GLASS } from './mats.mjs';
import { KINDS } from '../../../src/traffic/kinds.js';
import { Mesh, lathe } from './geom.mjs';

const need = createRequire(process.env.MESHOPT || '/tmp/meshtool/'), { MeshoptSimplifier: S, MeshoptEncoder: E } = need('meshoptimizer');
await S.ready; await E.ready;
const SCR = process.env.SCRATCH || '/tmp/fleet', OUT = new URL('../../../public/traffic/fleet.bin', import.meta.url);
const INSIDE = new Set([M.seat, M.cloth, M.skin, M.hair, M.housing]);

export function weld(m, key = 1e4) {
  const map = new Map(), P = [], N = [], X = [], I = [], own = [];
  m.T.forEach((t, i) => { const mat = m.M[i], id = t.map(v => { const p = m.P[v], n = m.N[v] || [0, 1, 0], k = `${Math.round(p[0] * key)},${Math.round(p[1] * key)},${Math.round(p[2] * key)},${Math.round(n[0] * 12)},${Math.round(n[1] * 12)},${Math.round(n[2] * 12)},${mat}`; let q = map.get(k); if (q === undefined) { map.set(k, q = P.length); P.push(p); N.push(n); X.push(mat); } return q; }); if (id[0] !== id[1] && id[1] !== id[2] && id[0] !== id[2]) { I.push(...id); own.push(mat); } });
  return { P: Float32Array.from(P.flat()), N: Float32Array.from(N.flat()), X: Uint8Array.from(X), I: Uint32Array.from(I) };
}
export function thin(g, target, err, weight = 0.35) {
  target = Math.round(target);
  if (g.I.length / 3 <= target) return g;
  const [I, e] = S.simplifyWithAttributes(g.I, g.P, 3, g.N, 3, [weight, weight, weight], null, target * 3, err, ['ErrorAbsolute', 'Prune']);
  return { ...compact({ ...g, I }), e };
}
function compact(g) { const map = new Int32Array(g.X.length).fill(-1); let n = 0; const I = g.I.map(v => (map[v] < 0 ? (map[v] = n++) : map[v])), P = new Float32Array(n * 3), N = new Float32Array(n * 3), X = new Uint8Array(n); map.forEach((q, v) => { if (q < 0) return; P.set(g.P.subarray(v * 3, v * 3 + 3), q * 3); N.set(g.N.subarray(v * 3, v * 3 + 3), q * 3); X[q] = g.X[v]; }); return { P, N, X, I }; }
const keep = (g, f, remap = m => m) => { const I = []; for (let i = 0; i < g.I.length; i += 3) if (f(g.X[g.I[i]])) I.push(g.I[i], g.I[i + 1], g.I[i + 2]); return compact({ ...g, X: g.X.map(remap), I: Uint32Array.from(I) }); };

class Tree {
  constructor(list) {
    const T = []; for (const g of list) for (let i = 0; i < g.I.length; i += 3) T.push([0, 1, 2].flatMap(k => [...g.P.subarray(g.I[i + k] * 3, g.I[i + k] * 3 + 3)]));
    const n = T.length, C = T.map(t => [0, 1, 2].map(k => (t[k] + t[k + 3] + t[k + 6]) / 3)), id = Array.from({ length: n }, (_, i) => i), nodes = [];
    const make = (a, b) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = a; i < b; i++) for (let k = 0; k < 9; k++) { const v = T[id[i]][k], q = k % 3; if (v < lo[q]) lo[q] = v; if (v > hi[q]) hi[q] = v; } const me = nodes.push([...lo, ...hi, a, b, -1]) - 1; if (b - a > 4) { const ax = [0, 1, 2].sort((p, q) => hi[q] - lo[q] - hi[p] + lo[p])[0], s = id.slice(a, b).sort((p, q) => C[p][ax] - C[q][ax]); for (let i = 0; i < s.length; i++) id[a + i] = s[i]; const m = (a + b) >> 1; make(a, m); nodes[me][8] = nodes.length; nodes[me][7] = -1; make(m, b); } return me; };
    make(0, n); this.B = Float32Array.from(nodes.flat()); this.T = Float32Array.from(id.flatMap(i => T[i])); this.stack = new Int32Array(96);
  }
  hit(ox, oy, oz, dx, dy, dz, far) {
    const B = this.B, T = this.T, st = this.stack, ix = 1 / dx, iy = 1 / dy, iz = 1 / dz; let sp = 0, best = far; st[sp++] = 0;
    while (sp) {
      const o = st[--sp] * 9; let a = (B[o] - ox) * ix, b = (B[o + 3] - ox) * ix, t0 = Math.min(a, b), t1 = Math.max(a, b); a = (B[o + 1] - oy) * iy; b = (B[o + 4] - oy) * iy; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); a = (B[o + 2] - oz) * iz; b = (B[o + 5] - oz) * iz; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      if (t1 < Math.max(t0, 0) || t0 > best) continue;
      if (B[o + 7] < 0) { st[sp++] = B[o + 8]; st[sp++] = o / 9 + 1; continue; }
      for (let i = B[o + 6]; i < B[o + 7]; i++) { const q = i * 9, ax = T[q], ay = T[q + 1], az = T[q + 2], e1x = T[q + 3] - ax, e1y = T[q + 4] - ay, e1z = T[q + 5] - az, e2x = T[q + 6] - ax, e2y = T[q + 7] - ay, e2z = T[q + 8] - az, px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-12) continue; const f = 1 / det, sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) * f; if (u < 0 || u > 1) continue; const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) * f; if (v < 0 || u + v > 1) continue; const t = (e2x * qx + e2y * qy + e2z * qz) * f; if (t > 1e-4 && t < best) best = t; }
    }
    return best;
  }
}
const RAYS = Array.from({ length: 28 }, (_, i) => { const u = (i + 0.5) / 28, a = i * 2.399963, r = Math.sqrt(u); return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - u)]; });
function shade(g, tree, floor = 0) {
  const A = new Uint8Array(g.X.length);
  for (let i = 0; i < A.length; i++) {
    const n = g.N.subarray(i * 3, i * 3 + 3), p = g.P.subarray(i * 3, i * 3 + 3);
    if (GLASS.has(g.X[i])) { A[i] = 255; continue; }
    const s = n[2] < -0.99 ? -1 : 1, a = -1 / (s + n[2] || 1e-6), b = n[0] * n[1] * a, tx = [1 + s * n[0] * n[0] * a, s * b, -s * n[0]], ty = [b, s + n[1] * n[1] * a, -n[1]], o = [0, 1, 2].map(k => p[k] + n[k] * 0.011);
    let sum = 0;
    for (const r of RAYS) { const d = [0, 1, 2].map(k => tx[k] * r[0] + ty[k] * r[1] + n[k] * r[2] + 1e-7), t = tree.hit(o[0], o[1], o[2], d[0], d[1], d[2], 1.6); let w = t < 1.6 ? 0.12 + 0.6 * (t / 1.6) ** 1.5 : 1; if (floor !== null && d[1] < 0 && t >= 1.6) { const q = (o[1] - floor) / -d[1]; w = Math.min(1, 0.32 + 0.4 * Math.min(1, q / 2.2)); } sum += w; }
    A[i] = Math.round(255 * Math.min(1, sum / RAYS.length));
  }
  return A;
}
const plates = (g, m) => { const pl = []; m.T.forEach((t, i) => { if (m.M[i] === M.plate) t.forEach(v => pl.push(m.P[v][2] < 0 ? [0, m.P[v][1]] : [1, m.P[v][1]])); }); const lim = [0, 1].map(s => { const y = pl.filter(p => p[0] === s).map(p => p[1]); return [Math.min(...y), Math.max(...y)]; }); for (let i = 0; i < g.X.length; i++) if (g.X[i] === M.plate) { const [a, b] = lim[g.P[i * 3 + 2] < 0 ? 0 : 1]; g.A[i] = Math.round(255 * Math.min(1, Math.max(0, (g.P[i * 3 + 1] - a) / (b - a)))); } };

const LODS = { body: [[23000, 0.0012], [8000, 0.006], [2600, 0.022], [900, 0.09]], glass: [[2600, 0.001], [900, 0.005]], wheel: [[5200, 0.0008], [1500, 0.004], [260, 0.02]] };
const farWheel = (id, dual) => { const K = KINDS[id], h = K.tyre / 2, R = K.R, r = R * 0.64, m = lathe([[-h, r, 1], [-h, R * 0.96], [-h * 0.8, R], [h * 0.8, R], [h, R * 0.96], [h, r, 1], [h * 0.75, r * 0.95, 1], [h * (K.dual && dual ? -0.2 : 0.62), 0.001]], 16, i => (i < 5 ? M.tyre : id === 'classic' || id === 'boxer' || id === 'van' || K.dual ? M.steelrim : M.alloy)); if (dual) m.add(lathe([[-h, r, 1], [-h, R * 0.96], [-h * 0.8, R], [h * 0.8, R], [h, R * 0.96], [h, r]], 16, M.tyre).moved(-K.tyre - 0.045, 0, 0)); return m; };
async function one(id) {
  const { make } = await import('./all.mjs'), { body, front, rear, wheels, spinF, spinR } = make(id), out = {}, big = KINDS[id].big ? 1.35 : 1;
  const solid = weld(body.solid), glass = weld(body.glass), shut = keep(glass, () => true, m => (m === M.lens ? M.lens : M.tint));
  const W = new Mesh(); for (const [x, z, w] of wheels) W.add(w, p => [(x < 0 ? -p[0] : p[0]) + x, p[1] + KINDS[id].R, p[2] + z], n => (x < 0 ? [-n[0], n[1], n[2]] : n), x < 0);
  const S1 = thin(solid, 14000, 0.003), W1 = thin(weld(W), 2600, 0.01), tree = new Tree([S1, W1]);
  const outside = keep(solid, m => !INSIDE.has(m));
  LODS.body.forEach(([n, e], i) => { let g; if (i < 2) g = thin(solid, n * big, e * big); else { const a = thin(outside, (n - n * 0.12) * big, e * big, 0.2), b = thin(shut, n * 0.12 * big, e * big, 0.1); g = join(a, b); } g.A = shade(g, tree); plates(g, body.solid); out[`body${i}`] = g; });
  LODS.glass.forEach(([n, e], i) => { const g = thin(glass, n * big, e * big); g.A = new Uint8Array(g.X.length).fill(255); out[`glass${i}`] = g; });
  const lone = (w, tag) => { const g0 = weld(w), t2 = new Tree([thin(g0, 5000, 0.004)]); LODS.wheel.forEach(([n, e], i) => { const g = i === 2 ? weld(farWheel(id, tag === 'rear')) : thin(g0, n, e, 0.2); g.A = shade(g, t2, null); out[`${tag}${i}`] = g; }); };
  lone(front, 'front'); if (rear !== front) lone(rear, 'rear');
  for (const [w, tag] of [[spinF, 'spinF'], [spinR, 'spinR']]) if (w) { const g = thin(weld(w), 1500, 0.003, 0.2); g.A = shade(g, new Tree([g]), null); out[tag] = g; }
  const head = [], parts = []; let at = 0;
  for (const [k, g] of Object.entries(out)) {
    const n = g.X.length, V = new Uint8Array(n * 12), D = new DataView(V.buffer);
    const [re, un] = E.reorderMesh(new Uint32Array(g.I), true, true), back = new Uint32Array(un); re.forEach((q, i) => { if (q !== 0xffffffff) back[q] = i; });
    for (let q = 0; q < un; q++) { const i = back[q]; for (let c = 0; c < 3; c++) { D.setInt16(q * 12 + c * 2, Math.round(g.P[i * 3 + c] * 4096), true); D.setInt8(q * 12 + 8 + c, Math.round(g.N[i * 3 + c] * 127)); } D.setInt16(q * 12 + 6, g.X[i], true); D.setUint8(q * 12 + 11, g.A[i]); }
    const idx = Uint32Array.from(g.I, v => re[v]), v = E.encodeVertexBuffer(V.subarray(0, un * 12), un, 12), x = E.encodeIndexBuffer(new Uint8Array(idx.buffer), idx.length, 4);
    head.push([k, un, idx.length, at, v.length, x.length]); parts.push(v, x); at += v.length + x.length;
  }
  mkdirSync(SCR, { recursive: true });
  writeFileSync(`${SCR}/${id}.json`, JSON.stringify(head)); writeFileSync(`${SCR}/${id}.bin`, Buffer.concat(parts));
  console.log(id, head.map(h => `${h[0]} ${h[2] / 3}`).join(', '), `${(at / 1024) | 0} KB`);
}
function join(a, b) { const n = a.X.length, c = (T, p, q) => { const o = new T(p.length + q.length); o.set(p); o.set(q, p.length); return o; }; return { P: c(Float32Array, a.P, b.P), N: c(Float32Array, a.N, b.N), X: c(Uint8Array, a.X, b.X), I: c(Uint32Array, a.I, b.I.map(v => v + n)) }; }

const arg = process.argv[2];
if (arg && arg !== 'join') await one(arg);
else {
  const ids = Object.keys(KINDS);
  if (!arg) { const q = [...ids]; await Promise.all(Array.from({ length: Math.min(4, cpus().length) }, async () => { while (q.length) { const id = q.shift(); await new Promise(ok => spawn(process.execPath, [new URL(import.meta.url).pathname, id], { stdio: 'inherit' }).on('exit', ok)); } })); }
  const head = {}, parts = []; let at = 0;
  for (const id of ids) { const h = JSON.parse(readFileSync(`${SCR}/${id}.json`)), b = readFileSync(`${SCR}/${id}.bin`); head[id] = h.map(([k, v, i, o, vb, ib]) => [k, v, i, o + at, vb, ib]); parts.push(b); at += b.length; }
  let j = Buffer.from(JSON.stringify(head)); j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]);
  const len = Buffer.alloc(4); len.writeUInt32LE(j.length); mkdirSync(new URL('.', OUT), { recursive: true });
  writeFileSync(OUT, Buffer.concat([len, j, ...parts])); console.log('fleet.bin', ((at + j.length) / 1024) | 0, 'KB');
}
