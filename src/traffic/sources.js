import { knit } from './knit.js';

const KMH = 1 / 3.6;

export function fromNet(net) {
  const nodes = net.nodes.map(n => ({ id: n.id, x: n.x, z: n.z, exit: n.kind === 'edge' })), edges = [];
  for (const r of net.roads) {
    if (r.single || r.n < 3) continue;
    const arm = end => net.node(end ? r.to : r.from)?.arms.find(a => a.road === r.id && a.end === end);
    const a = arm(0), b = arm(1);
    edges.push({
      id: r.id, a: r.from, b: r.to, xs: r.xs, ys: r.ys, zs: r.zs, len: r.len, width: 2 * r.half, laneW: r.lane, lanes: r.lanes, rank: r.rank,
      limit: r.limit * KMH, zones: r.zones.map(([s0, s1, v]) => [s0, s1, v * KMH]), bridges: r.bridges, paved: r.surface === 'asphalt',
      cuts: [a?.stop ?? 0, b?.stop ?? 0], gives: [!!a?.yield, !!b?.yield],
    });
  }
  return knit({ nodes, edges });
}

export function fromTrails(roads, ox, oz) {
  const nodes = [], edges = [], at = (x, z) => `${Math.round(x / 3)},${Math.round(z / 3)}`;
  for (const r of roads) {
    const { xs, zs } = r.path, n = xs.length, X = Float64Array.from(xs, x => x + ox), Z = Float64Array.from(zs, z => z + oz);
    if (n < 40 || r.spur) continue;
    edges.push({ id: r.key, a: at(X[0], Z[0]), b: at(X[n - 1], Z[n - 1]), xs: X, ys: r.hs, zs: Z, width: 5.4, laneW: 2.35, rank: 1, limit: 45 * KMH, paved: false });
  }
  return { nodes, edges };
}
