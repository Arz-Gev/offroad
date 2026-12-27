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

function spot(e, s) {
  const { at, xs, ys, zs } = e;
  let i = 0, j = at.length - 1;
  while (j - i > 1) { const m = (i + j) >> 1; if (at[m] <= s) i = m; else j = m; }
  const f = (s - at[i]) / (at[j] - at[i] || 1);
  return { x: xs[i] + (xs[j] - xs[i]) * f, y: ys[i] + (ys[j] - ys[i]) * f, z: zs[i] + (zs[j] - zs[i]) * f };
}

function part(e, s0, s1, id, a, b, first, last, gives) {
  const { at, xs, ys, zs } = e, n = at.length, X = [], Y = [], Z = [];
  const put = s => { const p = spot(e, s); X.push(p.x); Y.push(p.y); Z.push(p.z); };
  put(s0);
  for (let i = 0; i < n; i++) if (at[i] > s0 + 0.5 && at[i] < s1 - 0.5) { X.push(xs[i]); Y.push(ys[i]); Z.push(zs[i]); }
  put(s1);
  const cut = list => (list || []).filter(b => (b.s1 ?? b[1]) > s0 && (b.s0 ?? b[0]) < s1);
  return {
    ...e, id, road: e.id, a, b, xs: X, ys: Y, zs: Z, len: s1 - s0,
    zones: cut(e.zones).map(([p, q, v]) => [Math.max(0, p - s0), Math.min(s1, q) - s0, v]),
    bridges: cut(e.bridges).map(b => ({ ...b, s0: Math.max(0, b.s0 - s0), s1: Math.min(s1, b.s1) - s0 })),
    cuts: [first ? e.cuts?.[0] : null, last ? e.cuts?.[1] : null],
    gives: [first ? e.gives?.[0] : gives[0], last ? e.gives?.[1] : gives[1]],
  };
}

function shared(minor, major, s, r, close) {
  const far = total(minor) - STUB, walk = way => {
    let u = s, w = r, end = s, side = r;
    for (let n = 0; n < 200 && Math.abs(u - end) < 130; n++) {
      const v = Math.max(STUB, Math.min(far, u + way * 2)), p = spot(minor, v);
      let least = 1e9, best = w;
      for (let k = -4; k <= 4; k++) { const t = Math.max(STUB, Math.min(total(major) - STUB, w + k)), o = spot(major, t), d = Math.hypot(o.x - p.x, o.z - p.z); if (d < least) { least = d; best = t; } }
      if (least > 3 * close || v === u) break;
      u = v; w = best;
      if (least < close) { end = u; side = w; }
    }
    const o = spot(major, side);
    return { s: end, r: side, x: o.x, z: o.z };
  };
  return { lo: walk(-1), hi: walk(1) };
}

export function knit(src) {
  const { nodes, edges } = src, pairs = new Map(), holes = new Map();
  for (const c of crossings(edges)) {
    if (c.drop > UNDER && (over(c.e, c.s) || over(c.q, c.r))) continue;
    const E = total(c.e), Q = total(c.q), same = [[c.e.a, c.s], [c.e.b, E - c.s]].some(([n, d]) => d < SHARED && [[c.q.a, c.r], [c.q.b, Q - c.r]].some(([m, g]) => m === n && g < SHARED));
    if (same || c.s < STUB || E - c.s < STUB || c.r < STUB || Q - c.r < STUB) continue;
    const key = `${c.e.id}|${c.q.id}`;
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push(c);
  }
  const hole = (e, s0, s1, a, b, give) => { if (!holes.has(e)) holes.set(e, []); holes.get(e).push({ s0, s1, a, b, give }); };
  let made = 0;
  const pin = p => { const id = `x${++made}`; nodes.push({ id, x: p.x, z: p.z, exit: false }); return id; };
  for (const list of pairs.values()) {
    const { e, q } = list[0], swap = q.rank > e.rank, minor = swap ? e : q, major = swap ? q : e, close = (e.laneW + q.laneW) / 2 + 2.5;
    const spans = list.map(c => shared(minor, major, swap ? c.s : c.r, swap ? c.r : c.s, close)).sort((a, b) => a.lo.s - b.lo.s), runs = [];
    for (const p of spans) { const l = runs[runs.length - 1]; if (l && p.lo.s - l.hi.s < TWIN) { if (p.hi.s > l.hi.s) l.hi = p.hi; } else runs.push({ ...p }); }
    for (const { lo, hi } of runs) {
      if (hi.s - lo.s < ONE) {
        const id = pin({ x: (lo.x + hi.x) / 2, z: (lo.z + hi.z) / 2 });
        hole(minor, lo.s, hi.s, id, id, true); hole(major, Math.min(lo.r, hi.r), Math.max(lo.r, hi.r), id, id, false);
      } else {
        const a = pin(lo), b = pin(hi);
        hole(minor, lo.s, hi.s, a, b, true); hole(major, lo.r, lo.r, a, a, false); hole(major, hi.r, hi.r, b, b, false);
      }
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
