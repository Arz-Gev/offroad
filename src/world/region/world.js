import { World } from '../worldgen.js';
import { fbm, ridged, smoothstep } from '../noise.js';
import { INNER, OUTER, COVER } from './data.js';
import { RoadNet } from './roadNet.js';
import { spotsOf } from './spots.js';
import { Places } from './places.js';
import { streetCorners } from './corners.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const BLOCK = 32;

function cubic(g, G, X, Z) {
  const n = G.n, fx = clamp((X + G.half) / G.cell, 1, n - 2.001), fz = clamp((Z + G.half) / G.cell, 1, n - 2.001), i = fx | 0, j = fz | 0, t = fx - i, u = fz - j;
  const a0 = t * (-0.5 + t * (1 - 0.5 * t)), a1 = 1 + t * t * (1.5 * t - 2.5), a2 = t * (0.5 + t * (2 - 1.5 * t)), a3 = t * t * (0.5 * t - 0.5);
  const b0 = u * (-0.5 + u * (1 - 0.5 * u)), b1 = 1 + u * u * (1.5 * u - 2.5), b2 = u * (0.5 + u * (2 - 1.5 * u)), b3 = u * u * (0.5 * u - 0.5);
  const o = (i - 1) * n + j - 1, p = o + n, q = p + n, r = q + n;
  return a0 * (b0 * g[o] + b1 * g[o + 1] + b2 * g[o + 2] + b3 * g[o + 3]) + a1 * (b0 * g[p] + b1 * g[p + 1] + b2 * g[p + 2] + b3 * g[p + 3])
    + a2 * (b0 * g[q] + b1 * g[q + 1] + b2 * g[q + 2] + b3 * g[q + 3]) + a3 * (b0 * g[r] + b1 * g[r + 1] + b2 * g[r + 2] + b3 * g[r + 3]);
}

function boxes(xs, zs) {
  const out = [];
  for (let k = 0; k < xs.length - 1; k += BLOCK) {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (let q = k; q <= Math.min(xs.length - 1, k + BLOCK); q++) { x0 = Math.min(x0, xs[q]); x1 = Math.max(x1, xs[q]); z0 = Math.min(z0, zs[q]); z1 = Math.max(z1, zs[q]); }
    out.push([x0, z0, x1, z1]);
  }
  return out;
}

export function runsIn(line, x0, z0, x1, z1) {
  const out = [], n = line.xs.length;
  line.boxes ||= boxes(line.xs, line.zs);
  line.boxes.forEach((b, i) => {
    if (b[2] < x0 || b[0] > x1 || b[3] < z0 || b[1] > z1) return;
    const a = i * BLOCK, e = Math.min(n - 1, a + BLOCK), last = out[out.length - 1];
    if (last && last[1] === a) last[1] = e; else out.push([a, e]);
  });
  return out;
}

export class RegionWorld extends World {
  constructor(data) {
    super(7);
    this.data = data;
    this.net = new RoadNet(data.roads);
    this.places = new Places(data.places);
    this.corners = streetCorners(this.net, this.places.walks);
    this.waters = data.water.lines.map(l => {
      const n = l.d.length / 4, w = { id: l.id, kind: l.kind, into: l.into, out: l.out, xs: new Float64Array(n), ys: new Float64Array(n), zs: new Float64Array(n), ws: new Float64Array(n) };
      const a = [0, 0, 0, 0], to = [w.xs, w.ys, w.zs, w.ws];
      for (let k = 0; k < n; k++) for (let c = 0; c < 4; c++) to[c][k] = (a[c] += l.d[k * 4 + c]) / 100;
      return w;
    });
    this.lakeList = data.water.lakes;
  }

  macro(X, Z) {
    const h = this.coarse(X, Z);
    for (const l of this.lakeList) {
      const b = l.box, o = h - l.level;
      if (l.id === 'dam' || o > 7 || o < -5 || X < b[0] - 70 || X > b[2] + 70 || Z < b[1] - 70 || Z > b[3] + 70) continue;
      return h + Math.exp(-(o * o) / 7) * (1.5 * this.n2(X * 0.0125, Z * 0.0125) + 0.7 * this.n2(X * 0.041 + 7, Z * 0.041));
    }
    return h;
  }

  coarse(X, Z) {
    const e = Math.max(Math.abs(X), Math.abs(Z)), { inner, outer } = this.data;
    if (e < 4480) return cubic(inner, INNER, X, Z);
    if (e > 4590) return cubic(outer, OUTER, X, Z);
    const k = (e - 4480) / 110;
    return cubic(inner, INNER, X, Z) * (1 - k) + cubic(outer, OUTER, X, Z) * k;
  }

  detail(X, Z, slope, calm) {
    const wild = 1 - calm, steep = smoothstep(0.45, 0.95, slope);
    let h = fbm(this.n2, X * 0.028, Z * 0.028, 3) * (0.16 + wild * (0.75 + 1.3 * smoothstep(0.3, 0.8, slope)));
    if (steep > 0) h += steep * wild * 5.2 * (ridged(this.n5, X * 0.019 + 3.1, Z * 0.019, 3) - 0.55);
    return h;
  }

  tap(a, X, Z) {
    const n = COVER.n, fx = clamp((X + COVER.half) / COVER.cell, 0, n - 1.001), fz = clamp((Z + COVER.half) / COVER.cell, 0, n - 1.001), i = fx | 0, j = fz | 0, t = fx - i, u = fz - j, o = i * n + j;
    return (a[o] * (1 - t) + a[o + n] * t) * (1 - u) + (a[o + 1] * (1 - t) + a[o + n + 1] * t) * u;
  }
  pick(a, X, Z) {
    const n = COVER.n;
    return a[clamp(Math.round((X + COVER.half) / COVER.cell), 0, n - 1) * n + clamp(Math.round((Z + COVER.half) / COVER.cell), 0, n - 1)];
  }
  forestAt(X, Z) { return this.tap(this.data.forest, X, Z) / 63; }
  leafAt(X, Z) { return this.tap(this.data.kind, X, Z) / 31; }
  useAt(X, Z) { return this.pick(this.data.use, X + 5 * this.n4(X * 0.05, Z * 0.05), Z + 5 * this.n4(X * 0.05 + 9, Z * 0.05)); }
  lakeAt(X, Z) {
    const id = this.pick(this.data.lake, X, Z);
    return id && !(this.belowDam(X, Z)?.d > 0) ? this.lakeList[id - 1] : null;
  }

  belowDam(X, Z) {
    const r = this.dam ||= this.net.roads.find(q => q.bridges.some(b => b.kind === 'dam')), m = r.n >> 1;
    if (Math.abs(X - r.xs[m]) > 140 || Math.abs(Z - r.zs[m]) > 140) return null;
    let best = null, bd = 1e9;
    for (let k = 0; k < r.n - 1; k += 2) {
      const e = Math.min(r.n - 1, k + 2), dx = r.xs[e] - r.xs[k], dz = r.zs[e] - r.zs[k], l = dx * dx + dz * dz, t = Math.max(0, Math.min(1, ((X - r.xs[k]) * dx + (Z - r.zs[k]) * dz) / l)), x = r.xs[k] + dx * t, z = r.zs[k] + dz * t, d = Math.hypot(X - x, Z - z);
      if (d < bd) { bd = d; best = { x, z, d: Math.sign((Z - z) * dx - (X - x) * dz) * d }; }
    }
    return best;
  }

  linesIn(x0, z0, x1, z1) {
    const out = [];
    for (const line of this.waters) for (const [a, b] of runsIn(line, x0, z0, x1, z1)) out.push({ line, a, b });
    return out;
  }

  roadsIn(x0, z0, x1, z1, m = 8) {
    const out = [];
    for (const r of [...this.net.roads, ...this.places.climbs]) for (const [a, b] of runsIn(r, x0 - m, z0 - m, x1 + m, z1 + m)) out.push({ road: r, a, b });
    return out;
  }
  lakesNear() { return []; }
  regionsIn() { return []; }
  streamsNear() { return []; }

  builtAt(X, Z) { return this.places.builtAt(X, Z); }

  spawn() { const { x, z, yaw } = spotsOf(this.net)[0]; return { x, z, yaw }; }
}
