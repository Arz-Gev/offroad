const CELL = 64;
const key = (i, j) => (i + 4096) * 8192 + j + 4096;

export const ROAD_CLASS = {
  main: { lanes: [1, 1], lane: 3.5, edge: 0.45, surface: 'asphalt', limit: 80, marks: true, rank: 5 },
  side: { lanes: [1, 1], lane: 3.0, edge: 0.3, surface: 'asphalt', limit: 60, marks: true, rank: 4 },
  street: { lanes: [1, 1], lane: 3.0, edge: 0.3, surface: 'asphalt', limit: 40, marks: false, rank: 3 },
  lane: { lanes: [1, 1], lane: 2.4, edge: 0.2, surface: 'asphalt', limit: 40, marks: false, rank: 2 },
  gravel: { lanes: [1, 1], lane: 2.3, edge: 0.2, surface: 'gravel', limit: 40, marks: false, rank: 1 },
  track: { lanes: [1, 1], lane: 2.6, edge: 0, surface: 'dirt', limit: 25, marks: false, rank: 0, single: true },
};

export function halfWidth(r) { return r.single ? r.lane / 2 + r.edge : Math.max(r.lanes[0], r.lanes[1]) * r.lane + r.edge; }

export function decodeRoad(r) {
  const c = ROAD_CLASS[r.class], out = { ...c, single: false, ...r }, d = r.d, n = d.length / 3;
  delete out.d;
  out.xs = new Float64Array(n); out.ys = new Float64Array(n); out.zs = new Float64Array(n);
  let x = 0, y = 0, z = 0;
  for (let k = 0; k < n; k++) { out.xs[k] = (x += d[k * 3]) / 100; out.ys[k] = (y += d[k * 3 + 1]) / 100; out.zs[k] = (z += d[k * 3 + 2]) / 100; }
  out.n = n; out.step = out.len / (n - 1); out.half = halfWidth(out);
  out.bridges ||= []; out.zones ||= [];
  return out;
}

export class RoadNet {
  constructor(data) {
    this.roads = data.roads.map(decodeRoad);
    this.nodes = data.nodes;
    this.roadById = new Map(this.roads.map(r => [r.id, r]));
    this.nodeById = new Map(this.nodes.map(n => [n.id, n]));
    this.cells = new Map();
    for (const r of this.roads) for (let k = 0, last = null; k < r.n; k++) {
      const c = key(Math.floor(r.xs[k] / CELL), Math.floor(r.zs[k] / CELL));
      if (c === last) continue;
      last = c;
      if (!this.cells.has(c)) this.cells.set(c, new Set());
      this.cells.get(c).add(r);
    }
  }

  road(id) { return this.roadById.get(id); }
  node(id) { return this.nodeById.get(id); }

  at(r, s, out = {}) {
    const f = Math.max(0, Math.min(r.n - 1, s / r.step)), k = Math.min(r.n - 2, Math.floor(f)), t = f - k, a = Math.max(0, k - 1), b = Math.min(r.n - 1, k + 2);
    out.x = r.xs[k] + (r.xs[k + 1] - r.xs[k]) * t; out.y = r.ys[k] + (r.ys[k + 1] - r.ys[k]) * t; out.z = r.zs[k] + (r.zs[k + 1] - r.zs[k]) * t;
    const x0 = r.xs[k + 1] - r.xs[a], z0 = r.zs[k + 1] - r.zs[a], x1 = r.xs[b] - r.xs[k], z1 = r.zs[b] - r.zs[k], l0 = Math.hypot(x0, z0) || 1, l1 = Math.hypot(x1, z1) || 1;
    const tx = x0 / l0 * (1 - t) + x1 / l1 * t, tz = z0 / l0 * (1 - t) + z1 / l1 * t, l = Math.hypot(tx, tz) || 1;
    out.tx = tx / l; out.tz = tz / l;
    out.grade = (r.ys[k + 1] - r.ys[k]) / r.step;
    out.bend = (x0 / l0 * z1 / l1 - z0 / l0 * x1 / l1) / (r.step * (b - a) / 2 || 1);
    return out;
  }

  lanes(r, dir) { return r.lanes[dir > 0 ? 0 : 1]; }
  laneOffset(r, dir, i = 0) { return r.single ? 0 : (i + 0.5) * r.lane; }

  laneAt(r, dir, i, u, out = {}) {
    this.at(r, dir > 0 ? u : r.len - u, out);
    if (dir < 0) { out.tx = -out.tx; out.tz = -out.tz; out.grade = -out.grade; out.bend = -out.bend; }
    const o = this.laneOffset(r, dir, i);
    out.x -= out.tz * o; out.z += out.tx * o;
    out.yaw = Math.atan2(-out.tx, -out.tz);
    return out;
  }

  limitAt(r, s) {
    for (const z of r.zones) if (s >= z[0] && s <= z[1]) return z[2];
    return r.limit;
  }
  bridgeAt(r, s) { return r.bridges.find(b => s >= b.s0 && s <= b.s1) || null; }

  endNode(r, dir) { return this.nodeById.get(dir > 0 ? r.to : r.from); }
  stopAt(r, dir) { const n = this.endNode(r, dir), a = n?.arms.find(a => a.road === r.id && a.end === (dir > 0 ? 1 : 0)); return a?.stop ?? 0; }

  exits(r, dir) {
    const n = this.endNode(r, dir);
    if (!n) return [];
    const e = this.laneAt(r, dir, 0, r.len, {}), out = [];
    for (const a of n.arms) {
      if (a.road === r.id && a.end === (dir > 0 ? 1 : 0)) continue;
      const q = this.roadById.get(a.road), d = a.end === 0 ? 1 : -1;
      if (!this.lanes(q, d)) continue;
      const p = this.laneAt(q, d, 0, 0, {}), turn = Math.atan2(e.tx * p.tz - e.tz * p.tx, e.tx * p.tx + e.tz * p.tz);
      out.push({ road: q, dir: d, node: n, turn, way: turn > 0.6 ? 'right' : turn < -0.6 ? 'left' : 'straight', yield: !!n.arms.find(b => b.road === r.id && b.end === (dir > 0 ? 1 : 0))?.yield });
    }
    return out.sort((a, b) => Math.abs(a.turn) - Math.abs(b.turn));
  }

  turnPath(r, dir, lane, exit, step = 1) {
    const a = this.laneAt(r, dir, lane, r.len - this.stopAt(r, dir), {});
    const back = this.stopAt(exit.road, -exit.dir), b = this.laneAt(exit.road, exit.dir, Math.min(lane, this.lanes(exit.road, exit.dir) - 1), back, {});
    const D = Math.hypot(b.x - a.x, b.z - a.z), h = D * (0.36 + 0.12 * Math.min(1, Math.abs(exit.turn))), n = Math.max(2, Math.ceil(D * 1.15 / step)), pts = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n, u = 1 - t, c0 = u * u * u, c1 = 3 * u * u * t, c2 = 3 * u * t * t, c3 = t * t * t;
      pts.push({ x: c0 * a.x + c1 * (a.x + a.tx * h) + c2 * (b.x - b.tx * h) + c3 * b.x, y: a.y + (b.y - a.y) * t, z: c0 * a.z + c1 * (a.z + a.tz * h) + c2 * (b.z - b.tz * h) + c3 * b.z });
    }
    return pts;
  }

  near(x, z, reach = 60) {
    const found = [], seen = new Set(), i0 = Math.floor((x - reach) / CELL), i1 = Math.floor((x + reach) / CELL), j0 = Math.floor((z - reach) / CELL), j1 = Math.floor((z + reach) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const r of this.cells.get(key(i, j)) || []) {
      if (seen.has(r)) continue;
      seen.add(r);
      let best = reach * reach, s = -1, side = 0;
      for (let k = 0; k < r.n - 1; k++) {
        const ax = r.xs[k], az = r.zs[k], dx = r.xs[k + 1] - ax, dz = r.zs[k + 1] - az;
        if (Math.abs(ax - x) > reach + r.step && Math.abs(az - z) > reach + r.step) continue;
        const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), ex = x - ax - dx * u, ez = z - az - dz * u, d = ex * ex + ez * ez;
        if (d < best) { best = d; s = (k + u) * r.step; side = Math.sign(dx * ez - dz * ex); }
      }
      if (s >= 0) found.push({ road: r, s, d: Math.sqrt(best), side });
    }
    return found.sort((a, b) => a.d - b.d);
  }
}
