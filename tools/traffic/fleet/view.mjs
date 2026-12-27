import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { NAMES, LOOK, GLASS } from './mats.mjs';

const crcT = Int32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = b => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
export function png(path, w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h), part = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); o.write(t, 4, 'latin1'); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(raw, { level: 6 })), part('IEND', Buffer.alloc(0))]));
}

const sky = d => { const t = d[1]; if (t < 0) { const g = 0.16 + 0.05 * Math.exp(t * 8); return [g, g * 0.97, g * 0.92]; } const a = Math.pow(1 - t, 3), s = Math.max(0, d[0] * 0.45 + d[1] * 0.7 - d[2] * 0.55), sun = s > 0.985 ? 30 : 0, tree = t < 0.16 + 0.05 * Math.sin(Math.atan2(d[0], d[2]) * 23) ? 1 : 0; return tree ? [0.05, 0.07, 0.04] : [0.28 + 0.5 * a + sun, 0.45 + 0.42 * a + sun, 0.8 + 0.15 * a + sun]; };

export function shot(mesh, { eye, look, fov = 30, w = 640, h = 400, ss = 2, ground = true }) {
  const W = w * ss, H = h * ss, Z = new Float32Array(W * H).fill(1e9), C = new Float32Array(W * H * 3), sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const f = unit(sub(look, eye)), r = unit(cross(f, [0, 1, 0])), u = cross(r, f), k = H / 2 / Math.tan(fov * Math.PI / 360);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = unit([0, 1, 2].map(i => f[i] * k + r[i] * (x - W / 2) + u[i] * (H / 2 - y))); let c = sky(d); if (ground && d[1] < 0) { const t = -eye[1] / d[1]; Z[y * W + x] = t * dot(d, f); const gx = eye[0] + d[0] * t, gz = eye[2] + d[2] * t, s = Math.exp(-(Math.max(0, Math.abs(gx) - 0.85) ** 2 + Math.max(0, Math.abs(gz) - 2.1) ** 2) * 6); c = [0.17, 0.165, 0.16].map(v => v * (1 - 0.8 * s)); } C.set(c, (y * W + x) * 3); }
  const P = mesh.P.map(p => { const d = sub(p, eye), z = dot(d, f); return [W / 2 + dot(d, r) / z * k, H / 2 - dot(d, u) / z * k, z]; });
  const pass = glass => mesh.T.forEach((t, i) => {
    const m = mesh.M[i];
    if (GLASS.has(m) !== glass) return;
    const [a, b, c] = t.map(q => P[q]);
    if (a[2] < 0.05 || b[2] < 0.05 || c[2] < 0.05) return;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) return;
    if (area > 0) return;
    const x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5)), x1 = Math.min(W - 1, Math.floor(Math.max(a[0], b[0], c[0]) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)), y1 = Math.min(H - 1, Math.floor(Math.max(a[1], b[1], c[1]) - 0.5));
    const N = t.map(q => mesh.N[q] || [0, 1, 0]), Q = t.map(q => mesh.P[q]), L = LOOK[NAMES[m]], ao = mesh.A ? t.map(q => mesh.A[q]) : [1, 1, 1];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5, wa = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area, wb = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area, wc = 1 - wa - wb;
      if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
      const iz = wa / a[2] + wb / b[2] + wc / c[2], z = 1 / iz, o = y * W + x;
      if (z >= Z[o]) continue;
      const pa = wa * z / a[2], pb = wb * z / b[2], pc = wc * z / c[2], n = unit([0, 1, 2].map(j => N[0][j] * pa + N[1][j] * pb + N[2][j] * pc)), p = [0, 1, 2].map(j => Q[0][j] * pa + Q[1][j] * pb + Q[2][j] * pc), v = unit(sub(eye, p)), nv = dot(n, v), R = [0, 1, 2].map(j => 2 * Math.max(nv, 0) * n[j] - v[j]), oc = ao[0] * pa + ao[1] * pb + ao[2] * pc;
      const metal = ['chrome', 'mirror', 'alloy', 'housing', 'disc', 'steelrim'].includes(NAMES[m]), F = (metal ? 1 : 0.04 + 0.96 * Math.pow(1 - clamp01(nv), 5)) * (1 - L[3] * 0.9), S = sky(unit(R)).map(q => Math.min(q, 6)), blur = L[3], amb = 0.35 + 0.35 * n[1] + 0.05, sun = Math.max(0, n[0] * 0.45 + n[1] * 0.7 - n[2] * 0.55) * 1.6, own = m === 0 && mesh.coat ? mesh.coat : L;
      const lit = [0, 1, 2].map(j => (NAMES[m] === 'lens' ? 0 : metal ? 0.1 : 1) * own[j] * (amb * [0.9, 1, 1.15][j] * oc + sun * Math.min(1, oc * 1.3)) + F * lerp3(S[j], 0.4, blur) * (metal ? own[j] : 1) * oc);
      if (glass) { const A = Math.min(1, (NAMES[m] === 'lens' ? 0.03 : 0.35) + F); for (let j = 0; j < 3; j++) C[o * 3 + j] = C[o * 3 + j] * (1 - A) + lit[j] * (NAMES[m] === 'lens' ? 1 : 1); }
      else { Z[o] = z; C[o * 3] = lit[0]; C[o * 3 + 1] = lit[1]; C[o * 3 + 2] = lit[2]; }
    }
  });
  pass(false); pass(true);
  const out = new Uint8Array(w * h * 3), tone = v => { v *= 1.15; const q = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14); return Math.round(255 * Math.pow(Math.min(1, Math.max(0, q)), 1 / 2.2)); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let j = 0; j < 3; j++) { let s = 0; for (let a = 0; a < ss; a++) for (let b = 0; b < ss; b++) s += Math.min(4, C[((y * ss + a) * W + x * ss + b) * 3 + j]); out[(y * w + x) * 3 + j] = tone(s / ss / ss); }
  return { w, h, out };
}
const clamp01 = v => Math.min(1, Math.max(0, v)), lerp3 = (a, b, t) => a + (b - a) * t;

export function sheet(path, shots, cols = 2) {
  const w = shots[0].w, h = shots[0].h, rows = Math.ceil(shots.length / cols), out = new Uint8Array(w * cols * h * rows * 3);
  shots.forEach((s, i) => { const ox = (i % cols) * w, oy = Math.floor(i / cols) * h; for (let y = 0; y < h; y++) out.set(s.out.subarray(y * w * 3, (y + 1) * w * 3), ((oy + y) * w * cols + ox) * 3); });
  png(path, w * cols, h * rows, out);
}
