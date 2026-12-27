const CELL = 8, LEVEL = 3.6, UNDER = 2.8, ONE = 45, TWIN = 110, STUB = 34, SHARED = 48;

function crossings(edges) {
  const cells = new Map(), out = [];
  edges.forEach((e, k) => {
    const { xs, zs } = e, n = xs.length, at = e.at = new Float64Array(n);
    for (let i = 1; i < n; i++) at[i] = at[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
    for (let i = 0; i < n - 1; i++) {
      const cx = Math.floor((xs[i] + xs[i + 1]) / 2 / CELL), cz = Math.floor((zs[i] + zs[i + 1]) / 2 / CELL);
      for (let u = -1; u <= 1; u++) for (let w = -1; w <= 1; w++) for (const [o, j] of cells.get((cx + u) * 65536 + cz + w) || []) {
        if (o === k) continue;
        const q = edges[o], ax = xs[i + 1] - xs[i], az = zs[i + 1] - zs[i], bx = q.xs[j + 1] - q.xs[j], bz = q.zs[j + 1] - q.zs[j], d = ax * bz - az * bx;
        if (Math.abs(d) < 1e-9) continue;
        const ex = q.xs[j] - xs[i], ez = q.zs[j] - zs[i], t = (ex * bz - ez * bx) / d, v = (ex * az - ez * ax) / d;
        if (t < 0 || t >= 1 || v < 0 || v >= 1) continue;
        const drop = Math.abs(e.ys[i] + (e.ys[i + 1] - e.ys[i]) * t - q.ys[j] - (q.ys[j + 1] - q.ys[j]) * v);
        if (drop > LEVEL) continue;
        out.push({ e, q, drop, s: at[i] + (at[i + 1] - at[i]) * t, r: q.at[j] + (q.at[j + 1] - q.at[j]) * v, x: xs[i] + ax * t, z: zs[i] + az * t });
      }
      const key = cx * 65536 + cz, list = cells.get(key);
      if (list) list.push([k, i]); else cells.set(key, [[k, i]]);
    }
  });
  return out;
}

const over = (e, s) => (e.bridges || []).some(b => s > b.s0 - 4 && s < b.s1 + 4);
const total = e => e.at[e.at.length - 1];

function part(e, s0, s1, id, a, b, first, last, gives) {
  const { at, xs, ys, zs } = e, X = [], Y = [], Z = [], n = at.length;
  const put = s => { let i = 0, j = n - 1; while (j - i > 1) { const m = (i + j) >> 1; if (at[m] <= s) i = m; else j = m; } const f = (s - at[i]) / (at[j] - at[i] || 1); X.push(xs[i] + (xs[j] - xs[i]) * f); Y.push(ys[i] + (ys[j] - ys[i]) * f); Z.push(zs[i] + (zs[j] - zs[i]) * f); };
  put(s0);
  for (let i = 0; i < n; i++) if (at[i] > s0 + 0.5 && at[i] < s1 - 0.5) { X.push(xs[i]); Y.push(ys[i]); Z.push(zs[i]); }
  put(s1);
  const cut = list => (list || []).filter(b => (b.s1 ?? b[1]) > s0 && (b.s0 ?? b[0]) < s1);
  return {
    ...e, id, a, b, xs: X, ys: Y, zs: Z, len: s1 - s0,
    zones: cut(e.zones).map(([p, q, v]) => [Math.max(0, p - s0), Math.min(s1, q) - s0, v]),
    bridges: cut(e.bridges).map(b => ({ ...b, s0: Math.max(0, b.s0 - s0), s1: Math.min(s1, b.s1) - s0 })),
    cuts: [first ? e.cuts?.[0] : null, last ? e.cuts?.[1] : null],
    gives: [first ? e.gives?.[0] : gives[0], last ? e.gives?.[1] : gives[1]],
  };
}

export function knit(src) {
  const { nodes, edges } = src, pairs = new Map(), holes = new Map();
  for (const c of crossings(edges)) {
    if (c.drop > UNDER && (over(c.e, c.s) || over(c.q, c.r))) continue;
    const E = total(c.e), Q = total(c.q), shared = [[c.e.a, c.s], [c.e.b, E - c.s]].some(([n, d]) => d < SHARED && [[c.q.a, c.r], [c.q.b, Q - c.r]].some(([m, g]) => m === n && g < SHARED));
    if (shared || c.s < STUB || E - c.s < STUB || c.r < STUB || Q - c.r < STUB) continue;
    const key = `${c.e.id}|${c.q.id}`;
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push(c);
  }
  const hole = (e, s0, s1, a, b, give) => { if (!holes.has(e)) holes.set(e, []); holes.get(e).push({ s0, s1, a, b, give }); };
  let made = 0;
  for (const list of pairs.values()) {
    list.sort((a, b) => a.s - b.s);
    const { e, q } = list[0], minor = q.rank <= e.rank ? q : e;
    const pin = g => { const id = `x${++made}`, x = g.reduce((s, c) => s + c.x, 0) / g.length, z = g.reduce((s, c) => s + c.z, 0) / g.length; nodes.push({ id, x, z, exit: false }); return id; };
    const groups = [];
    for (const c of list) { const g = groups[groups.length - 1], l = g?.[g.length - 1]; if (l && c.s - l.s < ONE && Math.abs(c.r - l.r) < ONE) g.push(c); else groups.push([c]); }
    const ends = groups.map(g => ({ id: pin(g), s0: g[0].s, s1: g[g.length - 1].s, r0: Math.min(...g.map(c => c.r)), r1: Math.max(...g.map(c => c.r)) }));
    for (let i = 0; i < ends.length; i++) {
      const p = ends[i], n = ends[i + 1], twin = n && n.s0 - p.s1 < TWIN && Math.abs(n.r0 - p.r0) < TWIN + ONE;
      const [m0, m1] = minor === e ? ['s0', 's1'] : ['r0', 'r1'], [k0, k1] = minor === e ? ['r0', 'r1'] : ['s0', 's1'], major = minor === e ? q : e;
      hole(major, p[k0], p[k1], p.id, p.id, false);
      if (twin) {
        const [u, w] = p[m0] < n[m0] ? [p, n] : [n, p];
        hole(major, n[k0], n[k1], n.id, n.id, false);
        hole(minor, u[m0], w[m1], u.id, w.id, true);
        i++;
      } else hole(minor, p[m0], p[m1], p.id, p.id, true);
    }
  }
  const out = [];
  for (const e of edges) {
    const list = holes.get(e);
    if (!list) { out.push(e); continue; }
    list.sort((a, b) => a.s0 - b.s0);
    let s = 0, from = e.a, first = true, give = null, k = 0;
    for (const h of list) {
      if (h.s0 - s > 6) out.push(part(e, s, h.s0, k ? `${e.id}~${k}` : e.id, from, h.a, first, false, [give, h.give]));
      k++; s = Math.max(s, h.s1); from = h.b; first = false; give = h.give;
    }
    out.push(part(e, s, total(e), `${e.id}~${k}`, from, e.b, false, true, [give, null]));
  }
  for (const e of edges) delete e.at;
  for (const e of out) delete e.at;
  return { nodes, edges: out, made };
}
