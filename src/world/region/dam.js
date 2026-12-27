import { mat } from './mesher.js';
import { crownAt } from './bridges.js';
import { mulberry32 } from '../noise.js';

export function buildDam(net, r, M, solids, ground) {
  const rnd = mulberry32(77), W = r.half + 1.1, top = 380.2, n = Math.ceil(r.len / 6), F = Array.from({ length: n + 1 }, (_, k) => net.at(r, r.len * k / n, {})), mid = F[n >> 1];
  M.at(0, 0, 0);
  const P = (f, off, y) => [f.x - f.tz * off - mid.x, y, f.z + f.tx * off - mid.z], conc = (a = 1) => { const v = (0.92 + 0.16 * rnd()) * 1.12; return mat('concrete', [v, v, v * 0.98], a); };
  const low = f => [0, 14, 28, 42].reduce((m, o) => Math.min(m, ground(f.x - f.tz * o, f.z + f.tx * o)), 1e9) - 3, reach = y => W + Math.max(0, top - 6 - y) * 0.72;
  const span = [Math.round(n * 0.4), Math.round(n * 0.6)];
  for (let k = 0; k < n; k++) {
    const a = F[k], b = F[k + 1], base = Math.min(low(a), low(b)), up = Math.min(ground(a.x + a.tz * 8, a.z - a.tx * 8), ground(b.x + b.tz * 8, b.z - b.tx * 8)) - 3, s = r.len * k / n, L = r.len / n, spill = k >= span[0] && k < span[1];
    for (let j = 0; j < 4; j++) { const p = -r.half + r.half * j / 2, q = p + r.half / 2; M.quad(P(a, p, a.y + crownAt(r, p)), P(a, q, a.y + crownAt(r, q)), P(b, q, b.y + crownAt(r, q)), P(b, p, b.y + crownAt(r, p)), mat('tar'), [p, s, q, s + L]); }
    for (const sd of [-1, 1]) {
      if ([0, 0.5, 1].some(u => net.near(a.x + (b.x - a.x) * u - a.tz * W * sd, a.z + (b.z - a.z) * u + a.tx * W * sd, 6).some(q => q.road !== r && q.d < q.road.half + 0.4))) continue;
      const e = [[r.half, 0], [r.half, 0.16], [W - 0.3, 0.16], [W - 0.3, 1.05], [W, 1.05], [W, -0.8]], m = conc();
      for (let i = 0; i < e.length - 1; i++) { const [o0, y0] = e[i], [o1, y1] = e[i + 1], u = sd > 0 ? [b, a] : [a, b]; M.quad(P(u[0], sd * o0, u[0].y + y0), P(u[1], sd * o0, u[1].y + y0), P(u[1], sd * o1, u[1].y + y1), P(u[0], sd * o1, u[0].y + y1), m); }
      const pts = [];
      for (const u of [a, b]) for (const o of [W - 0.35, W]) for (const y of [-0.5, 1.05]) pts.push(P(u, sd * o, 0)[0] + mid.x, u.y + y, P(u, sd * o, 0)[2] + mid.z);
      solids.push({ x: (a.x + b.x) / 2 - (a.tz * W) * sd, z: (a.z + b.z) / 2 + (a.tx * W) * sd, pts: Float32Array.from(pts), surface: 'concrete' });
    }
    let y = top - 0.8, o = W;
    while (y > base) {
      const y1 = Math.max(base, y - 3), o1 = reach(y1) - (spill && y1 < top - 4 ? 0.9 : 0), wet = spill ? 0.8 : 1;
      M.quad(P(a, o1, y1), P(b, o1, y1), P(b, o, y), P(a, o, y), conc(wet), [s, y1 - base + 1.2, s + L, y - base + 1.2]);
      y = y1; o = o1;
    }
    if (spill && (k === span[0] || k === span[1] - 1)) { const f = k === span[0] ? a : b; for (const g of [-0.35, 0.35]) { const u = { ...f, x: f.x + f.tx * g, z: f.z + f.tz * g }, A = P(u, W, top - 1), B = P(u, reach(base), base), C = P(u, reach(base) + 1.4, base), D = P(u, W + 1.4, top - 1.4); if (g > 0) M.quad(B, C, D, A, conc()); else M.quad(C, B, A, D, conc()); } }
    for (let v = top - 0.8; v > up; v -= 4) M.quad(P(b, -W, Math.max(up, v - 4)), P(a, -W, Math.max(up, v - 4)), P(a, -W, v), P(b, -W, v), conc(v < 377 ? 0.6 : 1), [s + L, v - 376, s, v - 372]);
    const pts = [];
    for (const u of [a, b]) for (const [off, yy] of [[-W, 0.02], [W, 0.02], [-W, base - top], [reach(base), base - top]]) { const q = P(u, off, 0); pts.push(q[0] + mid.x, u.y + yy, q[2] + mid.z); }
    solids.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, pts: Float32Array.from(pts), surface: 'asphalt' });
  }
  const c = net.at(r, r.len * 0.36, {}), yaw = Math.atan2(c.tx, c.tz), h = P(c, -W - 2.1, 0);
  M.box(h[0], 366, h[2], 4.2, 21, 5, conc(), { yaw, skip: 'u' }); M.box(h[0], 387, h[2], 4.7, 0.35, 5.5, mat('sheet', [0.2, 0.22, 0.22]), { yaw }); M.box(h[0], 383.3, h[2], 4.26, 1.4, 3.6, { ...mat('window', [0.3, 0.3, 0.3]), a: 200, b: 70, gloss: 0.3 }, { yaw, skip: 'tu' });
  for (let k = 0; k < 5; k++) { const f = net.at(r, r.len * (k + 0.5) / 5, {}), p = P(f, W - 0.15, 0), m = mat('sheet', [0.1, 0.12, 0.11], 1, 0.4); M.beam([p[0], f.y + 1, p[2]], [p[0], f.y + 5.4, p[2]], 0.05, m, 6); M.box(p[0] + f.tz * 0.3, f.y + 5.35, p[2] - f.tx * 0.3, 0.26, 0.12, 0.7, mat('glow', [1, 0.86, 0.62]), { yaw: Math.atan2(f.tz, -f.tx) }); }
  return { x: mid.x, z: mid.z };
}
