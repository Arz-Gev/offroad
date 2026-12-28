import { SURFACES } from '../src/vehicle/tire.js';
import { Path } from '../src/world/terrain.js';

const LEGS = [[180, 0, 0], [70, 60, 2], [60, 0, 3], [60, -45, 4], [90, 0, 5], [54, 14, 7], [90, 0, 8], [54, -14, 8], [90, 0, 8], [60, 90, 7], [50, -35, 6], [60, 40, 6], [90, 0, 5], [70, -55, 3], [120, -120, 0], [260, 0, 0], [90, 80, -4], [80, -60, -6], [60, 0, -7], [54, -14, -8], [90, 0, -8], [54, 14, -8], [80, 0, -7], [70, -40, -6], [70, 45, -5], [90, -150, -3], [200, 0, 0]];
export const ROAD_HALF = 3.2;

export function roadWorld() {
  const ds = 0.5, xs = [], zs = [], hs = [];
  let x = 0, z = 0, a = 0, h = 0, g = 0;
  for (const [len, R, grade] of LEGS) for (let s = 0; s < len; s += ds) {
    xs.push(x); zs.push(z); hs.push(h);
    const ease = R ? Math.min(1, s / 12, (len - s) / 12) : 0;
    g += (grade / 100 - g) * ds / 25;
    a += R ? ease * ds / R : 0; x += Math.sin(a) * ds; z -= Math.cos(a) * ds; h += g * ds;
  }
  const lo = [Math.min(...xs) - 40, Math.min(...zs) - 40], span = Math.max(Math.max(...xs) - lo[0], Math.max(...zs) - lo[1]) + 40;
  const cell = 0.5, n = Math.ceil(span / cell), N = n + 1, ox = lo[0] + n * cell / 2, oz = lo[1] + n * cell / 2;
  const heights = new Float32Array(N * N), dist = new Float32Array(N * N).fill(99);
  const cn = Math.ceil(n / 24) + 2, coarse = new Float32Array(cn * cn);
  for (let i = 0; i < cn; i++) for (let j = 0; j < cn; j++) {
    const X = lo[0] + i * 24 * cell, Z = lo[1] + j * 24 * cell; let s = 0, m = 0;
    for (let k = 0; k < xs.length; k += 16) { const w = 1 / ((xs[k] - X) ** 2 + (zs[k] - Z) ** 2 + 60) ** 2; s += w * hs[k]; m += w; }
    coarse[i * cn + j] = s / m;
  }
  const near = 22, idx = new Int32Array(N * N).fill(-1);
  for (let k = 0; k < xs.length; k += 2) {
    const i0 = Math.max(0, Math.floor((xs[k] - near - lo[0]) / cell)), i1 = Math.min(n, Math.ceil((xs[k] + near - lo[0]) / cell)), j0 = Math.max(0, Math.floor((zs[k] - near - lo[1]) / cell)), j1 = Math.min(n, Math.ceil((zs[k] + near - lo[1]) / cell));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const d = Math.hypot(lo[0] + i * cell - xs[k], lo[1] + j * cell - zs[k]), o = i * N + j; if (d < dist[o]) { dist[o] = d; idx[o] = k; } }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const o = i * N + j, u = i / 24, v = j / 24, p = u | 0, q = v | 0, fu = u - p, fv = v - q;
    const land = (coarse[p * cn + q] * (1 - fu) + coarse[(p + 1) * cn + q] * fu) * (1 - fv) + (coarse[p * cn + q + 1] * (1 - fu) + coarse[(p + 1) * cn + q + 1] * fu) * fv;
    const t = Math.max(0, Math.min(1, (dist[o] - 7) / 13)), X = lo[0] + i * cell, Z = lo[1] + j * cell;
    const rough = 0.006 * Math.sin(X * 0.9 + Math.sin(Z * 0.31) * 2) * Math.sin(Z * 0.83 + 1) + 0.012 * Math.sin(X * 0.21) * Math.sin(Z * 0.27);
    let road = 0;
    if (idx[o] >= 0) { const k = idx[o], q = Math.min(xs.length - 1, k + 1), tx = xs[q] - xs[Math.max(0, k - 1)], tz = zs[q] - zs[Math.max(0, k - 1)], l = Math.hypot(tx, tz) || 1; road = hs[k] + ((X - xs[k]) * tx + (Z - zs[k]) * tz) / l * (hs[q] - hs[Math.max(0, k - 1)]) / l; }
    heights[o] = (idx[o] >= 0 ? road * (1 - t * t * (3 - 2 * t)) + land * t * t * (3 - 2 * t) : land) + rough * (dist[o] < 3.5 ? 1 : 4);
  }
  const at = (X, Z) => { const u = Math.max(0, Math.min(n - 1e-3, (X - lo[0]) / cell)), v = Math.max(0, Math.min(n - 1e-3, (Z - lo[1]) / cell)), i = u | 0, j = v | 0; return [i * N + j, u - i, v - j]; };
  return {
    curve: new Path(Float32Array.from(xs), Float32Array.from(zs)),
    heightAt(X, Z) { const [o, fu, fv] = at(X, Z); return fu + fv <= 1 ? heights[o] + (heights[o + N] - heights[o]) * fu + (heights[o + 1] - heights[o]) * fv : heights[o + N + 1] + (heights[o + 1] - heights[o + N + 1]) * (1 - fu) + (heights[o + N] - heights[o + N + 1]) * (1 - fv); },
    surfaceAt(X, Z) { const d = dist[at(X, Z)[0]]; return d < ROAD_HALF ? SURFACES.asphalt : d < ROAD_HALF + 1 ? SURFACES.gravel : SURFACES.grass; },
    createCollider(RAPIER, world) { world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, heights, { x: n * cell, y: 1, z: n * cell }).setTranslation(ox, 0, oz).setFriction(0.8)); },
  };
}
