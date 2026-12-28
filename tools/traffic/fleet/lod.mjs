import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { KINDS } from '../../../src/traffic/kinds.js';
import { M } from './mats.mjs';
import { Mesh } from './geom.mjs';
import { shot, sheet } from './view.mjs';
const { MeshoptDecoder: D } = createRequire('/tmp/meshtool/')('meshoptimizer'); await D.ready;
const [id, out] = process.argv.slice(2), head = JSON.parse(readFileSync(`/tmp/fleet/${id}.json`)), bin = readFileSync(`/tmp/fleet/${id}.bin`), K = KINDS[id];
const get = k => { const h = head.find(q => q[0] === k); if (!h) return null; const [, n, i, at, vb, ib] = h, V = new Uint8Array(n * 12), I = new Uint8Array(i * 4); D.decodeVertexBuffer(V, n, 12, bin.subarray(at, at + vb)); D.decodeIndexBuffer(I, i, 4, bin.subarray(at + vb, at + vb + ib)); const m = new Mesh(), v = new DataView(V.buffer), x = new Uint32Array(I.buffer); m.A = []; for (let q = 0; q < n; q++) { m.vert([0, 2, 4].map(c => v.getInt16(q * 12 + c, true) / 4096), [8, 9, 10].map(c => v.getInt8(q * 12 + c) / 127)); m.A.push(v.getUint8(q * 12 + 11) / 255); } for (let q = 0; q < i; q += 3) m.tri(x[q], x[q + 1], x[q + 2], v.getInt16(x[q] * 12 + 6, true)); return m; };
const shots = [];
for (let l = 0; l < 4; l++) {
  const m = new Mesh(); m.A = []; m.coat = [0.045, 0.09, 0.17, 0.25];
  const put = (g, p, n, f) => { if (!g) return; m.add(g, p, n, f); m.A.push(...g.A); };
  put(get(`body${l}`)); put(get(`glass${l}`));
  const F = get(`front${Math.min(l, 2)}`), R = get(`rear${Math.min(l, 2)}`) || F, x = K.track / 2, b = K.base / 2;
  for (const [z, w] of [[-b, F], ...(K.axles === 3 ? [b - K.bogie / 2, b + K.bogie / 2] : [b]).map(z => [z, R])]) for (const s of [-1, 1]) put(w, p => [p[0] * s + x * s, p[1] + K.R, p[2] + z], n => [n[0] * s, n[1], n[2]], s < 0);
  const L = K.len, y = K.high * 0.42;
  shots.push(shot(m, { eye: [L * 0.95, 1.6, -L * 1.25], look: [0, y, 0], fov: 27, w: 760, h: 430 }));
  if (process.argv[4]) shots.push(shot(m, { eye: [L * 0.95, 1.6, L * 1.25], look: [0, y, 0], fov: 27, w: 760, h: 430 }));
}
sheet(out, shots);
