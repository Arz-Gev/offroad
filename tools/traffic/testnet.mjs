const CLASS = { main: 80, side: 60, street: 40, lane: 40, gravel: 40 };
export const land = (x, z) => 60 * Math.sin(x / 900) * Math.cos(z / 700) + 14 * Math.sin(x / 210 + 1) * Math.sin(z / 260);

export function testNet() {
  const nodes = new Map(), roads = [];
  const node = (id, x, z, kind = 'junction') => { nodes.set(id, { id, x, y: land(x, z), z, kind, arms: [] }); return id; };
  const road = (id, cls, from, to, via = [], zones = []) => {
    const a = nodes.get(from), b = nodes.get(to), P = [[a.x, a.z], ...via, [b.x, b.z]], xs = [], zs = [];
    for (let i = 0; i + 1 < P.length; i++) {
      const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)], m = Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.5);
      for (let k = 0; k < m; k++) { const t = k / m, f = j => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t * t * t); xs.push(f(0)); zs.push(f(1)); }
    }
    xs.push(b.x); zs.push(b.z);
    const at = [0];
    for (let i = 1; i < xs.length; i++) at.push(at[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
    const len = at[at.length - 1], n = Math.round(len / 2) + 1, X = [], Y = [], Z = [];
    for (let k = 0, i = 0; k < n; k++) { const s = len * k / (n - 1); while (i < xs.length - 2 && at[i + 1] < s) i++; const f = (s - at[i]) / (at[i + 1] - at[i]); X.push(xs[i] + (xs[i + 1] - xs[i]) * f); Z.push(zs[i] + (zs[i + 1] - zs[i]) * f); Y.push(land(X[k], Z[k])); }
    for (let t = 0; t < 60; t++) for (let k = 1; k < n - 1; k++) Y[k] = (Y[k - 1] + 2 * Y[k] + Y[k + 1]) / 4;
    const d = [];
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < n; k++) { const a = Math.round(X[k] * 100), b2 = Math.round(Y[k] * 100), c = Math.round(Z[k] * 100); d.push(a - x, b2 - y, c - z); x = a; y = b2; z = c; }
    roads.push({ id, name: id, class: cls, from, to, d, len, zones });
  };
  node('w', -3000, 200, 'edge'); node('e', 3000, -300, 'edge'); node('n', 300, -2600, 'edge');
  node('j1', -900, 100); node('t0', -260, 0); node('j2', 900, 120);
  const G = 5, H = 4;
  for (let i = 0; i < G; i++) for (let j = 0; j < H; j++) node(`g${i}${j}`, -200 + i * 105 + 8 * Math.sin(i * 7 + j), -160 + j * 98 + 7 * Math.cos(i + j * 5));
  node('f1', -1500, 900, 'end'); node('f2', 1400, 700, 'end'); node('j3', -1000, 520); node('j4', 420, -1200); node('f3', 900, -1500, 'end');
  road('A1', 'main', 'w', 'j1', [[-2500, 420], [-2050, 180], [-1700, 330], [-1350, 60]]);
  road('A2', 'main', 'j1', 'g01', [[-700, 180], [-480, 20], [-330, -50]], [[380, 760, 50]]);
  for (let i = 0; i + 1 < G; i++) road(`M${i}`, 'main', `g${i}1`, `g${i + 1}1`, [], [[0, 200, 50]]);
  road('A3', 'main', `g${G - 1}1`, 'j2', [[480, 0], [680, 150]], [[0, 120, 50]]);
  road('A4', 'main', 'j2', 'e', [[1200, -40], [1450, 220], [1600, 420], [1750, 200], [1700, -60], [1950, -220], [2400, -60], [2700, -320]]);
  road('S1', 'side', 'g20', 'j4', [[60, -420], [220, -700], [150, -900], [330, -1020]], [[0, 90, 50]]);
  road('S1b', 'side', 'j4', 'n', [[380, -1500], [180, -1800], [390, -2100], [250, -2350]]);
  road('S2', 'side', 'j1', 'j3', [[-820, 300], [-1050, 380]]);
  road('S3', 'side', 'j3', 'j2', [[-700, 700], [-200, 620], [250, 760], [600, 560], [720, 330]]);
  road('G1', 'gravel', 'j3', 'f1', [[-1200, 640], [-1330, 800]]); road('G2', 'gravel', 'j2', 'f2', [[1050, 380], [1240, 520]]); road('G3', 'gravel', 'j4', 'f3', [[600, -1250], [700, -1450]]);
  for (let i = 0; i < G; i++) for (let j = 0; j < H; j++) {
    if (i + 1 < G && j !== 1) road(`h${i}${j}`, j === 2 ? 'street' : 'lane', `g${i}${j}`, `g${i + 1}${j}`);
    if (j + 1 < H) road(`v${i}${j}`, i % 2 ? 'lane' : 'street', `g${i}${j}`, `g${i}${j + 1}`);
  }
  const rank = { main: 5, side: 4, street: 3, lane: 2, gravel: 1 }, half = { main: 3.95, side: 3.3, street: 3.3, lane: 2.6, gravel: 2.5 };
  for (const r of roads) { nodes.get(r.from).arms.push({ road: r.id, end: 0 }); nodes.get(r.to).arms.push({ road: r.id, end: 1 }); }
  const by = new Map(roads.map(r => [r.id, r]));
  for (const n of nodes.values()) {
    const top = Math.max(...n.arms.map(a => rank[by.get(a.road).class])), wide = Math.max(...n.arms.map(a => half[by.get(a.road).class]));
    for (const a of n.arms) { a.stop = n.arms.length > 1 ? wide + 4.5 : 0; a.yield = n.arms.length > 2 && rank[by.get(a.road).class] < top; }
  }
  return { version: 1, nodes: [...nodes.values()], roads };
}
