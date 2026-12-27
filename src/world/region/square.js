import { mat } from './mesher.js';

export function dressSquare(M, a, solids) {
  const stone = mat('slab', [1.02, 1, 0.95]), rim = mat('concrete', [1.12, 1.1, 1.04]), wood = mat('board', [1.05, 0.86, 0.66]), iron = mat('plain', [0.03, 0.034, 0.033], 1, 0.5), water = mat('plain', [0.05, 0.085, 0.08], 1, 1), hedge = mat('hedge', [0.05, 0.09, 0.03]);
  const c = Math.cos(a.yaw), s = Math.sin(a.yaw), slope = v => (a.y0 - a.y1) * (v / a.d + 0.5) + 0.05;
  const solid = (u, v, hx, hy, hz, yaw = 0) => solids.push({ x: a.x + u * c + v * s, z: a.z - u * s + v * c, box: [hx, hy, hz], y: a.y1 + slope(v) + hy, yaw: a.yaw + yaw, surface: 'concrete' });
  const ring = (r0, y0, r1, y1, m, n = 24, v0 = 0, v1 = 1) => { for (let k = 0; k < n; k++) { const p = k / n * 2 * Math.PI, q = (k + 1) / n * 2 * Math.PI, P = (g, r, y) => [Math.sin(g) * r, y, Math.cos(g) * r]; M.quad(P(p, r0, y0), P(q, r0, y0), P(q, r1, y1), P(p, r1, y1), m, [p * 2.4, v0, q * 2.4, v1]); } };
  M.at(0, slope(0), 0, a.yaw);
  ring(3.5, -0.4, 3.5, 0.16, stone); ring(3.5, 0.16, 2.7, 0.16, rim, 24, 0, 0.8); ring(2.7, 0.16, 2.62, 0.72, stone, 24, 0, 0.6); ring(2.7, 0.72, 2.7, 0.82, rim, 24, 0, 0.1); ring(2.62, 0.72, 2.7, 0.72, rim); ring(2.7, 0.82, 2.35, 0.82, rim, 24, 0, 0.35); ring(2.35, 0.82, 2.35, 0.55, rim, 24, 0, 0.3); ring(2.35, 0.66, 0, 0.66, water, 24);
  ring(0.42, 0.5, 0.34, 1.0, stone, 12); ring(0.34, 1.0, 0.2, 1.15, rim, 12); ring(0.2, 1.15, 0.17, 2.0, stone, 12); ring(0.2, 1.95, 0.95, 2.25, stone, 16); ring(0.95, 2.25, 0.98, 2.36, rim, 16); ring(0.98, 2.36, 0.86, 2.36, rim, 16); ring(0.86, 2.3, 0, 2.3, water, 16); ring(0.13, 2.2, 0.1, 2.75, stone, 10); ring(0.1, 2.75, 0.26, 2.9, rim, 10); ring(0.26, 2.9, 0, 3.25, rim, 10);
  for (let k = 0; k < 4; k++) { const g = k * Math.PI / 2 + 0.4; let p = null; for (let i = 0; i <= 5; i++) { const t = i / 5, r = 0.9 + 0.75 * t, q = [Math.sin(g) * r, 2.3 - 1.65 * t * t, Math.cos(g) * r]; if (p) M.beam(p, q, 0.018, mat('plain', [0.55, 0.6, 0.62], 1, 1), 4); p = q; } }
  solid(0, 0, 2.5, 0.45, 2.5); solid(0, 0, 2.5, 0.45, 2.5, Math.PI / 4); solid(0, 0, 0.3, 1.5, 0.3);
  const bench = (u, v, yaw) => {
    const q = Math.cos(yaw), w = Math.sin(yaw), at = (x, y, z) => [u + x * q + z * w, slope(v) - slope(0) + y, v - x * w + z * q];
    for (const x of [-0.75, 0.75]) { M.beam(at(x, 0, 0.2), at(x, 0.42, 0.18), 0.03, iron, 5); M.beam(at(x, 0, -0.22), at(x, 0.86, -0.3), 0.03, iron, 5); M.beam(at(x, 0.42, 0.18), at(x, 0.42, -0.24), 0.025, iron, 5); }
    for (const z of [-0.18, -0.04, 0.1]) { const p = at(0, 0.43, z); M.box(p[0], p[1], p[2], 1.8, 0.035, 0.11, wood, { yaw }); }
    for (const y of [0.58, 0.74]) { const p = at(0, y, -0.28); M.box(p[0], p[1], p[2], 1.8, 0.11, 0.035, wood, { yaw }); }
    solid(u, v, 0.9, 0.4, 0.25, yaw);
  };
  const tub = (u, v) => { const y = slope(v) - slope(0); M.box(u, y - 0.1, v, 1.5, 0.75, 1.5, stone, { skip: 'ut' }); M.box(u, y + 0.65, v, 1.62, 0.1, 1.62, rim, {}); M.box(u, y + 0.75, v, 1.25, 0.55, 1.25, { ...hedge, b: 0 }, { skip: 'u' }); solid(u, v, 0.8, 0.6, 0.8); };
  const W = a.w / 2, D = a.d / 2;
  for (const g of [-1, 1]) { bench(g * 5.2, 0, -g * Math.PI / 2); bench(g * 3.2, -D + 2.4, 0); tub(g * (W - 2), -D + 2); tub(g * (W - 2), D - 3); tub(g * (W - 2), -0.5); bench(g * (W - 2.2), -D / 2, -g * Math.PI / 2); }
}
