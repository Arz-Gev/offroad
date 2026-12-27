export const STEP = 2;
const LINK_STEP = 1, TOUCH = 2.7, GRAZE = 4.1, SPREAD = 44, SWEEP = 3.7, WALL = 1.35, GRID = 128;

export const LIMITS = { 5: 25, 4: 22, 3: 16.5, 2: 11.5, 1: 8, 0: 5.5 };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

export class Path {
  constructor(n, step) {
    this.n = n; this.step = step; this.len = (n - 1) * step;
    this.xs = new Float64Array(n); this.ys = new Float32Array(n); this.zs = new Float64Array(n);
    this.hx = new Float32Array(n); this.hz = new Float32Array(n); this.k = new Float32Array(n); this.g = new Float32Array(n);
    this.vs = new Float32Array(n).fill(20); this.deck = null;
    this.cars = [];
    this.limit = 20; this.rank = 3; this.right = 3; this.left = 3; this.paved = true; this.halt = this.minor = this.equal = false;
    this.next = null; this.link = false; this.dead = false;
  }

  finish(soft = 2) {
    const { n, xs, ys, zs, hx, hz, k, g } = this;
    let len = 0;
    for (let i = 1; i < n; i++) len += Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
    this.len = len; this.step = len / (n - 1);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = xs[b] - xs[a], dz = zs[b] - zs[a], l = Math.hypot(dx, dz) || 1;
      hx[i] = dx / l; hz[i] = dz / l; g[i] = (ys[b] - ys[a]) / l;
    }
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - soft), b = Math.min(n - 1, i + soft);
      raw[i] = b > a ? Math.asin(clamp(hx[a] * hz[b] - hz[a] * hx[b], -1, 1)) / ((b - a) * this.step) : 0;
    }
    for (let i = 0; i < n; i++) k[i] = (raw[Math.max(0, i - 1)] + 2 * raw[i] + raw[Math.min(n - 1, i + 1)]) / 4;
    return this;
  }

  at(s, out) {
    const { xs, ys, zs, hx, hz, k, g, n } = this, u = clamp(s / this.step, 0, n - 1), i = Math.min(n - 2, u | 0), f = u - i, j = i + 1;
    let ax = hx[i] + (hx[j] - hx[i]) * f, az = hz[i] + (hz[j] - hz[i]) * f;
    const l = Math.hypot(ax, az) || 1;
    ax /= l; az /= l;
    out.x = xs[i] + (xs[j] - xs[i]) * f; out.y = ys[i] + (ys[j] - ys[i]) * f; out.z = zs[i] + (zs[j] - zs[i]) * f;
    out.hx = ax; out.hz = az; out.k = k[i] + (k[j] - k[i]) * f; out.g = g[i] + (g[j] - g[i]) * f;
    const over = s < 0 ? s : s > this.len ? s - this.len : 0;
    if (over) { out.x += ax * over; out.z += az * over; out.y += out.g * over; }
    return out;
  }

  curveAt(s) { const { k, n } = this, u = clamp(s / this.step, 0, n - 1), i = Math.min(n - 2, u | 0); return Math.max(Math.abs(k[i]), Math.abs(k[i + 1])); }
  gradeAt(s) { return this.g[clamp(Math.round(s / this.step), 0, this.n - 1)]; }
  limitAt(s) { return this.vs[clamp(Math.round(s / this.step), 0, this.n - 1)]; }
  onDeck(s) { return !!this.deck && this.deck[clamp(Math.round(s / this.step), 0, this.n - 1)] > 0; }

  nearest(x, z, from = 0, to = this.n - 1) {
    const { xs, zs } = this;
    let best = Infinity, at = from;
    const hop = Math.max(1, Math.floor((to - from) / 40));
    for (let i = from; i <= to; i += hop) { const d = (xs[i] - x) ** 2 + (zs[i] - z) ** 2; if (d < best) { best = d; at = i; } }
    for (let i = Math.max(from, at - hop); i <= Math.min(to, at + hop); i++) { const d = (xs[i] - x) ** 2 + (zs[i] - z) ** 2; if (d < best) { best = d; at = i; } }
    const s = at * this.step + (x - xs[at]) * this.hx[at] + (z - zs[at]) * this.hz[at];
    return { s: clamp(s, 0, this.len), d: Math.sqrt(best), side: -(x - xs[at]) * this.hz[at] + (z - zs[at]) * this.hx[at] };
  }
}

function resample(xs, ys, zs, step) {
  const m = xs.length, at = new Float64Array(m);
  for (let i = 1; i < m; i++) at[i] = at[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  const len = at[m - 1], n = Math.max(2, Math.round(len / step) + 1), X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n);
  for (let k = 0, i = 0; k < n; k++) {
    const s = len * k / (n - 1);
    while (i < m - 2 && at[i + 1] < s) i++;
    const f = clamp((s - at[i]) / Math.max(1e-9, at[i + 1] - at[i]), 0, 1);
    X[k] = xs[i] + (xs[i + 1] - xs[i]) * f; Y[k] = ys[i] + (ys[i + 1] - ys[i]) * f; Z[k] = zs[i] + (zs[i + 1] - zs[i]) * f;
  }
  return { X, Y, Z, n, len };
}

function smooth(a, times, keepEnds = true) {
  const n = a.length, b = new Float64Array(n);
  for (let t = 0; t < times; t++) {
    for (let i = 1; i < n - 1; i++) b[i] = (a[i - 1] + 2 * a[i] + a[i + 1]) / 4;
    for (let i = 1; i < n - 1; i++) a[i] = b[i];
  }
  return a;
}

function hairpins(p, q) {
  const out = [];
  for (let i = 0; i < p.n; i++) {
    const s = p.len * i / (p.n - 1), k = Math.max(Math.abs(p.k[i]), Math.abs(q.k[Math.round((1 - i / (p.n - 1)) * (q.n - 1))]));
    if (k < 0.085) continue;
    const last = out[out.length - 1];
    if (last && s - last.s1 < 12) { last.s1 = s; last.turn += k * p.step; } else out.push({ s0: s, s1: s, turn: k * p.step });
  }
  return out.filter(z => z.turn > 0.8);
}

export function onRoad(at, x, z, ground) {
  return Math.abs(ground - at.y) > 0.6 && Math.abs((z - at.z) * at.hx - (x - at.x) * at.hz) < 1.7 ? at.y : ground;
}

export class RoadGraph {
  constructor() {
    this.nodes = new Map();
    this.edges = new Map();
    this.cells = new Map();
    this.version = 0;
    this.gone = [];
  }

  get lanes() { const out = []; for (const e of this.edges.values()) out.push(...e.lanes); return out; }

  node(id, x, z) {
    let n = this.nodes.get(id);
    if (!n) this.nodes.set(id, n = { id, x, z, y: 0, edges: [], links: [], claims: [], exit: false, control: null, dirty: true });
    return n;
  }

  sync(src) {
    const keep = new Set(src.edges.map(e => e.id)), touched = new Set();
    if (src.walls) {
      this.walls = new Map();
      for (const q of src.walls) { const k = `${Math.floor(q[0] / 4)},${Math.floor(q[2] / 4)}`, l = this.walls.get(k); if (l) l.push(q); else this.walls.set(k, [q]); }
    }
    for (const [id, e] of this.edges) if (!keep.has(id)) {
      this.edges.delete(id);
      for (const n of [e.a, e.b]) { n.edges = n.edges.filter(q => q !== e); touched.add(n); }
      for (const l of e.lanes) { l.gone = true; this.gone.push(l); }
    }
    for (const q of src.nodes || []) { const n = this.node(q.id, q.x, q.z); if (q.exit !== undefined) n.exit = q.exit; if (q.control) n.control = q.control; }
    for (const q of src.edges) {
      if (this.edges.has(q.id)) continue;
      const e = this.edge(q);
      this.edges.set(q.id, e);
      for (const n of [e.a, e.b]) { n.edges.push(e); touched.add(n); }
    }
    for (const n of [...touched]) for (const e of n.edges) { touched.add(e.a); touched.add(e.b); }
    for (const n of touched) if (!n.edges.length) { this.nodes.delete(n.id); touched.delete(n); }
    const again = new Set();
    for (const n of touched) for (const e of n.edges) again.add(e);
    for (const n of touched) this.trim(n);
    for (const e of again) this.lay(e);
    for (const n of touched) this.join(n);
    this.index();
    this.version++;
    return this;
  }

  edge(q) {
    const r = resample(q.xs, q.ys, q.zs, STEP);
    smooth(r.X, 2); smooth(r.Z, 2); smooth(r.Y, 3);
    const n = r.n, wide = q.width || 6, rank = q.rank ?? 3;
    const a = this.node(q.a, r.X[0], r.Z[0]), b = this.node(q.b, r.X[n - 1], r.Z[n - 1]);
    const end = i => { const j = i ? n - 1 - Math.min(n - 1, 4) : Math.min(n - 1, 4), k = i ? n - 1 : 0, dx = r.X[j] - r.X[k], dz = r.Z[j] - r.Z[k], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    const lanes = q.lanes || [1, 1], laneW = q.laneW || wide / Math.max(2, lanes[0] + lanes[1]), limit = q.limit || LIMITS[rank];
    const vs = new Float32Array(n).fill(limit), deck = q.bridges?.length ? new Uint8Array(n) : null, scale = r.len / (q.len || r.len);
    for (const [s0, s1, v] of q.zones || []) for (let i = 0; i < n; i++) { const s = r.len * i / (n - 1); if (s >= s0 * scale && s <= s1 * scale) vs[i] = v; }
    for (const { s0, s1 } of q.bridges || []) for (let i = 0; i < n; i++) { const s = r.len * i / (n - 1); if (s >= s0 * scale - 3 && s <= s1 * scale + 3) deck[i] = 1; }
    return { id: q.id, road: q.road ?? q.id, a, b, X: r.X, Y: r.Y, Z: r.Z, n, len: r.len, wide, rank, limit, vs, deck, count: lanes, laneW, single: !!q.single, paved: q.paved ?? rank > 1, town: q.town ?? (rank === 2 || rank === 3), out: [end(0), end(1)], cut: [0, 0], cuts: q.cuts || null, gives: q.gives || null, lanes: [] };
  }

  trim(n) {
    const m = n.edges.length;
    for (const e of n.edges) {
      const side = e.a === n ? 0 : 1, [ux, uz] = e.out[side];
      if (m === 1) { e.cut[side] = 0; continue; }
      if (e.cuts && e.cuts[side] !== null) { e.cut[side] = Math.min(e.cuts[side], e.len * 0.45); continue; }
      if (m === 2) { e.cut[side] = Math.min(4, e.len * 0.2); continue; }
      let need = 0;
      for (const o of n.edges) {
        if (o === e) continue;
        const [vx, vz] = o.out[o.a === n ? 0 : 1], c = clamp(ux * vx + uz * vz, -1, 1), s = Math.max(0.35, Math.sqrt(1 - c * c));
        if (c < -0.94) { need = Math.max(need, 3); continue; }
        need = Math.max(need, (o.wide / 2 + e.wide / 2 * Math.max(0, c)) / s + 3.2);
      }
      e.cut[side] = Math.min(clamp(need, 6, 24), e.len * 0.4);
    }
    if (m > 2) this.spread(n);
    n.y = n.edges.reduce((s, e) => s + (e.a === n ? e.Y[0] : e.Y[e.n - 1]), 0) / m;
  }

  spread(n) {
    const arm = e => { const first = e.a === n, step = e.len / (e.n - 1), k = Math.min(e.n, Math.ceil(SPREAD / step) + 1), at = i => (first ? i : e.n - 1 - i); return { e, side: first ? 0 : 1, step, k, X: i => e.X[at(i)], Z: i => e.Z[at(i)], out: (Math.max(e.count[0], e.count[1]) - 0.5) * e.laneW }; };
    const arms = n.edges.map(arm);
    for (const p of arms) for (const q of arms) {
      if (p === q) continue;
      const clear = p.out + q.out + TOUCH + 0.3;
      let s = 0;
      for (let i = 1; i < p.k; i++) { let d = 1e9; for (let j = 0; j < q.k; j++) d = Math.min(d, (p.X(i) - q.X(j)) ** 2 + (p.Z(i) - q.Z(j)) ** 2); if (d > clear * clear) break; s = i * p.step; }
      if (s > p.e.cut[p.side]) p.e.cut[p.side] = Math.min(s + 1, SPREAD - 4, p.e.len * 0.42);
    }
  }

  lay(e) {
    const old = e.lanes, step = e.len / (e.n - 1), i0 = e.cut[0] / step, i1 = e.n - 1 - e.cut[1] / step, n = Math.max(2, Math.round((i1 - i0) * step / STEP) + 1);
    const X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n), V = new Float32Array(n), D = e.deck && new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      const u = clamp(i0 + (i1 - i0) * k / (n - 1), 0, e.n - 1), i = Math.min(e.n - 2, u | 0), f = u - i;
      X[k] = e.X[i] + (e.X[i + 1] - e.X[i]) * f; Y[k] = e.Y[i] + (e.Y[i + 1] - e.Y[i]) * f; Z[k] = e.Z[i] + (e.Z[i + 1] - e.Z[i]) * f;
      V[k] = e.vs[Math.round(u)]; if (D) D[k] = e.deck[Math.round(u)];
    }
    const [F, B] = e.count, both = F > 0 && B > 0, wide = both ? Math.max(F, B) * e.laneW : (F + B) * e.laneW / 2;
    const lane = (dir, i) => {
      const p = new Path(n, STEP), off = e.single ? 0 : both ? (i + 0.5) * e.laneW : (i + 0.5) * e.laneW - wide;
      for (let k = 0; k < n; k++) {
        const j = dir > 0 ? k : n - 1 - k, a = Math.max(0, j - 1), b = Math.min(n - 1, j + 1);
        let dx = (X[b] - X[a]) * dir, dz = (Z[b] - Z[a]) * dir;
        const l = Math.hypot(dx, dz) || 1;
        dx /= l; dz /= l;
        p.xs[k] = X[j] - dz * off; p.ys[k] = Y[j]; p.zs[k] = Z[j] + dx * off; p.vs[k] = V[j];
      }
      if (D) p.deck = dir > 0 ? D : D.slice().reverse();
      const side = dir > 0 ? 1 : 0;
      Object.assign(p, { edge: e, dir, i, off, laneW: e.laneW, right: e.wide / 2 - off, left: e.wide / 2 + off, rank: e.rank, limit: e.limit, paved: e.paved, town: e.town, from: dir > 0 ? e.a : e.b, to: dir > 0 ? e.b : e.a, single: e.single || both && e.wide < 4.3, gives: e.gives ? e.gives[side] : null });
      return p.finish();
    };
    e.lanes = [...Array.from({ length: F }, (_, i) => lane(1, i)), ...Array.from({ length: B }, (_, i) => lane(-1, i))];
    for (const p of e.lanes) { p.back = e.lanes.find(q => q.dir !== p.dir && q.i === 0) || null; p.outer = e.lanes.find(q => q.dir === p.dir && q.i === p.i + 1) || null; p.inner = e.lanes.find(q => q.dir === p.dir && q.i === p.i - 1) || null; }
    for (const p of e.lanes) p.turns = p.back ? hairpins(p, p.back) : [];
    for (const l of old) { l.gone = true; l.became = e.lanes.find(p => p.dir === l.dir && p.i === l.i) || null; if (!this.gone.includes(l)) this.gone.push(l); }
  }

  join(n) {
    for (const l of n.links) { l.gone = true; this.gone.push(l); }
    n.links = []; n.claims = []; n.ins = [];
    const ins = [], outs = [];
    for (const e of n.edges) for (const l of e.lanes) { if (l.to === n) { ins.push(l); n.ins.push(l); } if (l.from === n) outs.push(l); }
    n.top = Math.max(...n.edges.map(e => e.rank));
    const same = n.edges.filter(e => e.rank === n.top).length;
    n.busy = n.edges.length > 2;
    for (const a of ins) {
      a.next = [];
      a.minor = n.busy && (a.gives ?? (a.rank < n.top));
      a.halt = n.busy && (n.control === 'stop' || a.minor && n.top > 3);
      a.equal = n.busy && !a.minor && same > 2 && !a.edge.gives;
      for (const b of outs) {
        if (b.edge === a.edge || b.i !== Math.min(a.i, b.edge.count[b.dir > 0 ? 0 : 1] - 1)) continue;
        const l = this.connect(n, a, b);
        if (a.edge.road !== b.edge.road && this.barred(l)) continue;
        a.next.push(l); n.links.push(l);
      }
      a.dead = !a.next.length;
    }
    for (const b of outs) b.into = n.links.filter(l => l.b === b);
    for (const p of n.links) { p.crosses = []; p.grazes = []; }
    for (let i = 0; i < n.links.length; i++) for (let j = i + 1; j < n.links.length; j++) {
      const p = n.links[i], q = n.links[j];
      if (p.a === q.a) continue;
      const near = p.b === q.b ? 0 : this.meets(p, q);
      if (near > GRAZE) continue;
      if (near > TOUCH) { p.grazes.push(q); q.grazes.push(p); } else { p.crosses.push(q); q.crosses.push(p); }
    }
    if (!n.busy && n.links.some(p => Math.abs(p.bend) > 0.7)) n.busy = n.corner = true;
    for (const a of ins) {
      const tight = n.busy ? Math.min(99, ...n.links.filter(p => p.a !== a && p.tight < 9 && this.brushes(p, a, 3.95)).map(p => p.tight)) : 99;
      a.hold = tight < 7 ? 4.2 : tight < 9 ? 2.6 : 0.4;
    }
    for (const p of n.links) {
      p.yields = p.crosses.filter(q => this.before(q, p));
      p.sweeps = n.busy ? ins.filter(a => a !== p.a && (a.edge === p.b.edge || this.brushes(p, a))) : [];
    }
  }

  barred(p) {
    const W = this.walls;
    if (!W) return false;
    for (let i = 0; i < p.n; i++) {
      const cx = Math.floor(p.xs[i] / 4), cz = Math.floor(p.zs[i] / 4);
      for (let u = -1; u <= 1; u++) for (let w = -1; w <= 1; w++) for (const [x, y, z] of W.get(`${cx + u},${cz + w}`) || []) if (Math.abs(y - p.ys[i]) < 2 && (x - p.xs[i]) ** 2 + (z - p.zs[i]) ** 2 < WALL * WALL) return true;
    }
    return false;
  }

  brushes(p, a, wide = SWEEP) {
    for (let k = 0; k < 4; k++) {
      const i = Math.max(0, a.n - 1 - k), x = a.xs[i], z = a.zs[i];
      for (let j = 0; j < p.n; j++) if ((p.xs[j] - x) ** 2 + (p.zs[j] - z) ** 2 < wide * wide) return true;
    }
    return false;
  }

  before(q, p) {
    if (q.a.minor !== p.a.minor) return p.a.minor;
    if (q.a.gives === null && q.a.rank !== p.a.rank) return q.a.rank > p.a.rank;
    const facing = q.a.hx[q.a.n - 1] * p.a.hx[p.a.n - 1] + q.a.hz[q.a.n - 1] * p.a.hz[p.a.n - 1];
    if (facing < -0.6) return p.turn < 0 && q.turn >= 0;
    const right = p.a.hx[p.a.n - 1] * -q.a.hz[q.a.n - 1] - p.a.hz[p.a.n - 1] * -q.a.hx[q.a.n - 1];
    return right > 0;
  }

  meets(p, q) {
    let least = 1e9;
    for (let i = 0; i < p.n; i++) for (let j = 0; j < q.n; j++) { const d = (p.xs[i] - q.xs[j]) ** 2 + (p.zs[i] - q.zs[j]) ** 2; if (d < least) least = d; }
    return Math.sqrt(least);
  }

  connect(node, a, b) {
    const i = a.n - 1, x0 = a.xs[i], z0 = a.zs[i], y0 = a.ys[i], hx0 = a.hx[i], hz0 = a.hz[i], x1 = b.xs[0], z1 = b.zs[0], y1 = b.ys[0], hx1 = b.hx[0], hz1 = b.hz[0];
    const d = Math.hypot(x1 - x0, z1 - z0), bend = wrap(Math.atan2(hx0 * hz1 - hz0 * hx1, hx0 * hx1 + hz0 * hz1)), h = d * clamp(Math.abs(bend) < 0.05 ? 1 / 3 : 2 / 3 * Math.tan(Math.abs(bend) / 4) / Math.sin(Math.abs(bend) / 2), 0.33, 0.62);
    const n = Math.max(3, Math.ceil(d * (1 + 0.2 * Math.abs(bend)) / LINK_STEP) + 1), p = new Path(n, LINK_STEP);
    const m = n * 3, T = new Float64Array(m), X = new Float64Array(m), Z = new Float64Array(m);
    for (let k = 0; k < m; k++) {
      const t = k / (m - 1), u = 1 - t, A = u * u * u, B = 3 * u * u * t, C = 3 * u * t * t, D = t * t * t;
      X[k] = A * x0 + B * (x0 + hx0 * h) + C * (x1 - hx1 * h) + D * x1; Z[k] = A * z0 + B * (z0 + hz0 * h) + C * (z1 - hz1 * h) + D * z1;
      T[k] = k ? T[k - 1] + Math.hypot(X[k] - X[k - 1], Z[k] - Z[k - 1]) : 0;
    }
    for (let k = 0, i = 0; k < n; k++) {
      const s = T[m - 1] * k / (n - 1);
      while (i < m - 2 && T[i + 1] < s) i++;
      const f = clamp((s - T[i]) / Math.max(1e-9, T[i + 1] - T[i]), 0, 1), t = k / (n - 1);
      p.xs[k] = X[i] + (X[i + 1] - X[i]) * f; p.zs[k] = Z[i] + (Z[i + 1] - Z[i]) * f; p.ys[k] = y0 + (y1 - y0) * t * t * (3 - 2 * t);
    }
    Object.assign(p, { link: true, node, a, b, turn: Math.abs(bend) < 0.45 ? 0 : Math.sign(bend), bend, right: Math.min(a.right, b.right), left: Math.min(a.left, b.left), laneW: Math.min(a.laneW, b.laneW), rank: Math.min(a.rank, b.rank), limit: Math.min(a.limit, b.limit), paved: a.paved && b.paved, town: a.town || b.town, next: [b], from: node, to: node, off: Math.min(a.off, b.off), single: false });
    p.vs.fill(Math.min(a.vs[a.n - 1], b.vs[0]));
    p.finish(1);
    p.tight = 1 / Math.max(1e-3, p.k.reduce((m, k) => Math.max(m, Math.abs(k)), 0));
    if (p.tight < 8) for (let k = 0; k < n; k++) p.vs[k] = Math.min(p.vs[k], 3.1);
    p.hx[0] = hx0; p.hz[0] = hz0; p.hx[n - 1] = hx1; p.hz[n - 1] = hz1;
    return p;
  }

  index() {
    this.cells.clear();
    for (const e of this.edges.values()) for (const l of e.lanes) {
      let last = '';
      for (let i = 0; i < l.n; i += 8) {
        const key = `${Math.floor(l.xs[i] / GRID)},${Math.floor(l.zs[i] / GRID)}`;
        if (key === last) continue;
        last = key;
        if (!this.cells.has(key)) this.cells.set(key, new Set());
        this.cells.get(key).add(l);
      }
    }
  }

  near(x, z, r) {
    const out = new Set();
    for (let i = Math.floor((x - r) / GRID); i <= Math.floor((x + r) / GRID); i++) for (let j = Math.floor((z - r) / GRID); j <= Math.floor((z + r) / GRID); j++) {
      const c = this.cells.get(`${i},${j}`);
      if (c) for (const l of c) out.add(l);
    }
    return out;
  }

  locate(x, z, hx, hz, reach = 9) {
    let best = null, least = reach;
    for (const l of this.near(x, z, 40)) {
      const q = l.nearest(x, z), i = clamp(Math.round(q.s / l.step), 0, l.n - 1), along = hx * l.hx[i] + hz * l.hz[i], cost = q.d + (along < 0 ? 3 : 0);
      if (cost < least) { least = cost; best = { lane: l, ...q, along }; }
    }
    return best;
  }
}
