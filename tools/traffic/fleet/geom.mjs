export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
export const smin = (a, b, k) => -smax(-a, -b, k);

export function curve(points) {
  const P = [...points].sort((a, b) => a[0] - b[0]), n = P.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  return x => {
    if (x <= P[0][0]) return P[0][1];
    if (x >= P[n - 1][0]) return P[n - 1][1];
    let i = 0;
    while (P[i + 1][0] < x) i++;
    const h = P[i + 1][0] - P[i][0], t = (x - P[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return P[i][1] * (2 * t3 - 3 * t2 + 1) + h * m[i] * (t3 - 2 * t2 + t) + P[i + 1][1] * (3 * t2 - 2 * t3) + h * m[i + 1] * (t3 - t2);
  };
}

export function loop(points, dense = 10) {
  const n = points.length, out = [];
  for (let i = 0; i < n; i++) {
    const p1 = points[i], p2 = points[(i + 1) % n];
    if (p1[2] || p2[2] === 'in') { out.push([p1[0], p1[1]]); if (p1[2] && p2[2]) continue; }
    const p0 = p1[2] ? p1 : points[(i + n - 1) % n], p3 = p2[2] ? p2 : points[(i + 2) % n];
    const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) || 1, a = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || L, b = Math.hypot(p3[0] - p2[0], p3[1] - p2[1]) || L;
    const t = (j) => [(p2[j] - p0[j]) / (a + L) * L, (p3[j] - p1[j]) / (L + b) * L], tx = t(0), ty = t(1);
    for (let k = p1[2] ? 1 : 0; k < dense; k++) { const u = k / dense, u2 = u * u, u3 = u2 * u, h0 = 2 * u3 - 3 * u2 + 1, h1 = u3 - 2 * u2 + u, h2 = 3 * u2 - 2 * u3, h3 = u3 - u2; out.push([h0 * p1[0] + h1 * tx[0] + h2 * p2[0] + h3 * tx[1], h0 * p1[1] + h1 * ty[0] + h2 * p2[1] + h3 * ty[1]]); }
  }
  return out;
}

export function polySdf(poly) {
  const n = poly.length, X = Float64Array.from(poly, p => p[0]), Y = Float64Array.from(poly, p => p[1]);
  return (x, y) => {
    let d = 1e18, s = 1;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ex = X[j] - X[i], ey = Y[j] - Y[i], wx = x - X[i], wy = y - Y[i], t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1), 0, 1), bx = wx - ex * t, by = wy - ey * t;
      d = Math.min(d, bx * bx + by * by);
      const a = y >= Y[i], b = y < Y[j], c = ex * wy > ey * wx;
      if ((a && b && c) || (!a && !b && !c)) s = -s;
    }
    return s * Math.sqrt(d);
  };
}

export function grid2(f, x0, y0, x1, y1, h) {
  const w = Math.ceil((x1 - x0) / h) + 3, H = Math.ceil((y1 - y0) / h) + 3, D = new Float32Array(w * H);
  for (let i = 0; i < w; i++) for (let j = 0; j < H; j++) D[i * H + j] = f(x0 + (i - 1) * h, y0 + (j - 1) * h);
  return (x, y) => {
    const u = clamp((x - x0) / h + 1, 0, w - 1.001), v = clamp((y - y0) / h + 1, 0, H - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, o = i * H + j;
    return (D[o] * (1 - b) + D[o + 1] * b) * (1 - a) + (D[o + H] * (1 - b) + D[o + H + 1] * b) * a;
  };
}

export const outline = (points, h = 0.006, pad = 0.35, dense = 10) => { const P = loop(points, dense), xs = P.map(p => p[0]), ys = P.map(p => p[1]); return grid2(polySdf(P), Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad, h); };

export const gradient = (f, p, e = 0.004) => {
  const [x, y, z] = p, g = [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)], l = Math.hypot(...g) || 1;
  return [g[0] / l, g[1] / l, g[2] / l, l / (2 * e)];
};

export function pull(f, p, n = 4) {
  for (let i = 0; i < n; i++) { const d = f(p[0], p[1], p[2]); if (Math.abs(d) < 2e-5) break; const g = gradient(f, p), k = clamp(d / Math.max(0.3, g[3]), -0.05, 0.05); p[0] -= g[0] * k; p[1] -= g[1] * k; p[2] -= g[2] * k; }
  return p;
}

export class Mesh {
  constructor() { this.P = []; this.T = []; this.M = []; this.N = []; this.lock = []; }
  vert(p, n = null, lock = 0) { this.P.push(p); this.N.push(n); this.lock.push(lock); return this.P.length - 1; }
  tri(a, b, c, m) { if (a === b || b === c || a === c) return; this.T.push([a, b, c]); this.M.push(m); }
  quad(a, b, c, d, m) { this.tri(a, b, c, m); this.tri(a, c, d, m); }

  add(o, move = p => p, turn = n => n, flip = false, mat = m => m) {
    const at = this.P.length;
    for (let i = 0; i < o.P.length; i++) this.vert(move([...o.P[i]]), o.N[i] && turn([...o.N[i]]), o.lock[i]);
    o.T.forEach(([a, b, c], i) => { if (flip) this.tri(at + a, at + c, at + b, mat(o.M[i])); else this.tri(at + a, at + b, at + c, mat(o.M[i])); });
    return this;
  }
  mirror() { const o = new Mesh(); o.add(this); o.add(this, p => [-p[0], p[1], p[2]], n => [-n[0], n[1], n[2]], true); return o; }
  moved(x, y, z) { return new Mesh().add(this, p => [p[0] + x, p[1] + y, p[2] + z]); }

  normals(f) { for (let i = 0; i < this.P.length; i++) if (!this.N[i]) { const g = gradient(f, this.P[i]); this.N[i] = [g[0], g[1], g[2]]; } return this; }
  flat() {
    const o = new Mesh();
    this.T.forEach(([a, b, c], i) => {
      const [A, B, C] = [this.P[a], this.P[b], this.P[c]], u = B.map((x, k) => x - A[k]), v = C.map((x, k) => x - A[k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
      n.forEach((x, k) => { n[k] = x / l; });
      o.tri(o.vert([...A], [...n]), o.vert([...B], [...n]), o.vert([...C], [...n]), this.M[i]);
    });
    return o;
  }

  cut(f, inside, { only = null, surf = null, snap = 0.008, outside = null } = {}) {
    const val = new Map(), V = i => { let v = val.get(i); if (v === undefined) val.set(i, v = f(...this.P[i], this.N[i])); return v; };
    const pick = this.T.map((t, i) => !only || only(this.M[i], t, i));
    if (snap) {
      const near = new Set();
      this.T.forEach((t, i) => { if (!pick[i]) return; const s = t.map(V); if (Math.min(...s) < 0 && Math.max(...s) > 0) for (const q of t) if (!this.lock[q] && Math.abs(V(q)) < snap) near.add(q); });
      for (const q of near) {
        const p = this.P[q], keep = [...p];
        for (let k = 0; k < 3; k++) {
          const v = f(...p), g = gradient((x, y, z) => f(x, y, z), p, 0.003);
          let t = g;
          if (surf) { const s = gradient(surf, p), d = g[0] * s[0] + g[1] * s[1] + g[2] * s[2]; t = [g[0] - d * s[0], g[1] - d * s[1], g[2] - d * s[2]]; const l = Math.hypot(t[0], t[1], t[2]); if (l < 0.25) break; t = t.slice(0, 3).map(x => x / l / l); }
          const k2 = v / Math.max(0.3, g[3]);
          p[0] -= t[0] * k2; p[1] -= t[1] * k2; p[2] -= t[2] * k2;
          if (surf) pull(surf, p, 2);
        }
        if (Math.hypot(p[0] - keep[0], p[1] - keep[1], p[2] - keep[2]) > snap * 2.2) { p[0] = keep[0]; p[1] = keep[1]; p[2] = keep[2]; continue; }
        val.set(q, 0); this.lock[q] = 1;
      }
    }
    const mids = new Map(), T = [], M = [];
    const mid = (a, b) => {
      const key = a < b ? a * 1e7 + b : b * 1e7 + a;
      let m = mids.get(key);
      if (m !== undefined) return m;
      let A = this.P[a], B = this.P[b], va = V(a), lo = 0, hi = 1, t = va / (va - V(b));
      const at = u => { const p = [lerp(A[0], B[0], u), lerp(A[1], B[1], u), lerp(A[2], B[2], u)]; return surf ? pull(surf, p, 2) : p; };
      let p = at(t);
      for (let k = 0; k < 5; k++) { const v = f(...p); if (Math.abs(v) < 2e-4) break; if ((v < 0) === (va < 0)) lo = t; else hi = t; t = (lo + hi) / 2; p = at(t); }
      const na = this.N[a], nb = this.N[b];
      let n = null;
      if (na && nb) { n = na.map((x, k) => lerp(x, nb[k], t)); const l = Math.hypot(...n) || 1; n = n.map(x => x / l); }
      m = this.vert(p, n, 1); val.set(m, 0); mids.set(key, m);
      return m;
    };
    this.T.forEach((t, i) => {
      if (!pick[i]) { T.push(t); M.push(this.M[i]); return; }
      const s = t.map(V), eps = 1e-6, neg = s.filter(x => x < -eps).length, pos = s.filter(x => x > eps).length, inn = typeof inside === 'function' ? inside(this.M[i]) : inside, out = outside ?? this.M[i];
      if (!pos) { if (inn !== null) { T.push(t); M.push(inn); } return; }
      if (!neg) { T.push(t); M.push(out); return; }
      let r = 0;
      const lone = neg === 1 && pos >= 1 ? s.findIndex(x => x < -eps) : s.findIndex(x => x > eps);
      r = lone;
      const [a, b, c] = [t[r], t[(r + 1) % 3], t[(r + 2) % 3]], [va, vb, vc] = [s[r], s[(r + 1) % 3], s[(r + 2) % 3]], la = va < 0 ? inn : out, lb = va < 0 ? out : inn, put = (x, y, z, m) => { if (m !== null && x !== y && y !== z && x !== z) { T.push([x, y, z]); M.push(m); } };
      const ab = Math.abs(vb) <= eps ? b : mid(a, b), ac = Math.abs(vc) <= eps ? c : mid(a, c);
      put(a, ab, ac, la);
      if (ab === b && ac === c) return;
      if (ab === b) { put(ab, c, ac, lb); return; }
      if (ac === c) { put(ab, b, c, lb); return; }
      const d1 = dist2(this.P[ab], this.P[c]), d2 = dist2(this.P[b], this.P[ac]);
      if (d1 < d2) { put(ab, b, c, lb); put(ab, c, ac, lb); } else { put(ab, b, ac, lb); put(b, c, ac, lb); }
    });
    this.T = T; this.M = M;
    return this;
  }

  drop(m) { const keep = this.M.map(q => (typeof m === 'function' ? !m(q) : q !== m)); this.T = this.T.filter((_, i) => keep[i]); this.M = this.M.filter((_, i) => keep[i]); return this; }
  only(m) { const o = new Mesh(); o.add(this); return o.drop(q => q !== m); }
  paint(m) { this.M.fill(m); return this; }
}
const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

export function nets(f, lo, hi, h, mat, half = false) {
  const nx = Math.ceil((hi[0] - (half ? 0 : lo[0])) / h) + 2, ny = Math.ceil((hi[1] - lo[1]) / h) + 2, nz = Math.ceil((hi[2] - lo[2]) / h) + 2;
  const X = i => (half ? (i - 0.5) * h : lo[0] + (i - 0.5) * h), Y = j => lo[1] + (j - 0.5) * h, Z = k => lo[2] + (k - 0.5) * h;
  const D = new Float32Array(nx * ny * nz), at = (i, j, k) => (i * ny + j) * nz + k;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) D[at(i, j, k)] = half && i === 0 ? f(0.5 * h, Y(j), Z(k)) : f(X(i), Y(j), Z(k));
  const ids = new Int32Array(nx * ny * nz).fill(-1), m = new Mesh();
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) for (let k = 0; k < nz - 1; k++) {
    const v = [];
    let s = 0;
    for (let c = 0; c < 8; c++) { const d = D[at(i + (c >> 2), j + ((c >> 1) & 1), k + (c & 1))]; v.push(d); if (d < 0) s++; }
    if (s === 0 || s === 8) continue;
    let x = 0, y = 0, z = 0, n = 0;
    for (const [a, b] of E) if (v[a] < 0 !== v[b] < 0) { const t = v[a] / (v[a] - v[b]); x += (a >> 2) + ((b >> 2) - (a >> 2)) * t; y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; z += (a & 1) + ((b & 1) - (a & 1)) * t; n++; }
    const p = [X(i) + x / n * h, Y(j) + y / n * h, Z(k) + z / n * h];
    if (half && i === 0) p[0] = 0;
    pull(f, p, 6);
    if (half && i === 0) p[0] = 0;
    ids[at(i, j, k)] = m.vert(p);
  }
  const id = (i, j, k) => ids[at(i, j, k)];
  for (let i = half ? 1 : 1; i < nx - 1; i++) for (let j = 1; j < ny - 1; j++) for (let k = 1; k < nz - 1; k++) {
    const d = D[at(i, j, k)] < 0;
    if (i + 1 < nx && d !== D[at(i + 1, j, k)] < 0) put([id(i, j - 1, k - 1), id(i, j, k - 1), id(i, j, k), id(i, j - 1, k)], d);
    if (j + 1 < ny && d !== D[at(i, j + 1, k)] < 0) put([id(i - 1, j, k - 1), id(i - 1, j, k), id(i, j, k), id(i, j, k - 1)], d);
    if (k + 1 < nz && d !== D[at(i, j, k + 1)] < 0) put([id(i - 1, j - 1, k), id(i, j - 1, k), id(i, j, k), id(i - 1, j, k)], d);
  }
  function put(q, d) { if (q.some(x => x < 0)) return; const [a, b, c, e] = d ? q : [q[0], q[3], q[2], q[1]]; if (dist2(m.P[a], m.P[c]) <= dist2(m.P[b], m.P[e])) m.quad(a, b, c, e, mat); else m.quad(b, c, e, a, mat); }
  return m;
}

export const box = (cx, cy, cz, hx, hy, hz, r = 0.01) => (x, y, z) => { const a = Math.abs(x - cx) - hx + r, b = Math.abs(y - cy) - hy + r, c = Math.abs(z - cz) - hz + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r; };
export const ball = (cx, cy, cz, rx, ry = rx, rz = rx) => (x, y, z) => { const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, l = Math.hypot(a, b, c), g = Math.hypot(a / rx, b / ry, c / rz); return l < 1e-6 ? -Math.min(rx, ry, rz) : l * (l - 1) / g; };
export const rod = (a, b, r0, r1 = r0) => { const d = b.map((x, i) => x - a[i]), L = d.reduce((s, x) => s + x * x, 0); return (x, y, z) => { const p = [x - a[0], y - a[1], z - a[2]], t = clamp((p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / L, 0, 1); return Math.hypot(p[0] - d[0] * t, p[1] - d[1] * t, p[2] - d[2] * t) - lerp(r0, r1, t); }; };
export const any = (k, ...f) => (x, y, z) => { let d = f[0](x, y, z); for (let i = 1; i < f.length; i++) d = k ? smin(d, f[i](x, y, z), k) : Math.min(d, f[i](x, y, z)); return d; };
export const less = (k, a, b) => (x, y, z) => smax(a(x, y, z), -b(x, y, z), k);

export function solid(f, lo, hi, h, mat, half = false) { const m = nets(f, lo, hi, h, mat, half); return m.normals(f); }

export function slab(cx, cy, cz, hx, hy, hz, mat, b = 0.012) {
  const m = new Mesh(), S = [hx, hy, hz], C = [cx, cy, cz], k = Math.min(b, hx * 0.9, hy * 0.9, hz * 0.9);
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
    const u = (a + 1) % 3, v = (a + 2) % 3, q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const p = [...C]; p[a] += s * S[a]; p[u] += i * (S[u] - k); p[v] += j * (S[v] - k); const n = [0, 0, 0]; n[a] = s; return m.vert(p, n); });
    if (s > 0) m.quad(q[0], q[1], q[2], q[3], mat); else m.quad(q[3], q[2], q[1], q[0], mat);
  }
  const corner = (sx, sy, sz, a) => { const s = [sx, sy, sz], p = [0, 1, 2].map(i => C[i] + s[i] * (i === a ? S[i] : S[i] - k)), n = [0, 0, 0]; n[a] = s[a]; return m.vert(p, n); };
  const face = (p, want) => { const [A, B, D] = [m.P[p[0]], m.P[p[1]], m.P[p[2]]], u = B.map((x, i) => x - A[i]), v = D.map((x, i) => x - A[i]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; return n[0] * want[0] + n[1] * want[1] + n[2] * want[2] > 0; };
  for (let e = 0; e < 3; e++) for (const s of [-1, 1]) for (const t of [-1, 1]) {
    const a = (e + 1) % 3, c = (e + 2) % 3, mk = (w, ax) => { const q = [0, 0, 0]; q[e] = w; q[a] = s; q[c] = t; return corner(q[0], q[1], q[2], ax); }, q = [mk(-1, a), mk(1, a), mk(1, c), mk(-1, c)], want = [0, 0, 0];
    want[a] = s; want[c] = t;
    if (face(q, want)) m.quad(...q, mat); else m.quad(q[3], q[2], q[1], q[0], mat);
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) { const q = [0, 1, 2].map(a => corner(sx, sy, sz, a)); if (face(q, [sx, sy, sz])) m.tri(...q, mat); else m.tri(q[2], q[1], q[0], mat); }
  return m;
}

export function lathe(profile, n, mats, axis = 'x', smoothN = true) {
  const m = new Mesh(), k = profile.length;
  const nrm = profile.map((p, i) => { const a = profile[Math.max(0, i - 1)], b = profile[Math.min(k - 1, i + 1)], dx = b[0] - a[0], dr = b[1] - a[1], l = Math.hypot(dx, dr) || 1; return [-dr / l, dx / l]; });
  const ring = (p, q) => Array.from({ length: n + 1 }, (_, j) => { const a = 2 * Math.PI * j / n, c = Math.cos(a), s = Math.sin(a); return m.vert([p[0], p[1] * c, p[1] * s], [q[0], q[1] * c, q[1] * s]); });
  let last = null;
  for (let i = 0; i < k; i++) {
    if (i && profile[i - 1][2]) last = ring(profile[i - 1], sharp(i - 1, i));
    const r = ring(profile[i], i && profile[i][2] ? sharp(i - 1, i) : nrm[i]);
    if (last) for (let j = 0; j < n; j++) m.quad(last[j + 1], r[j + 1], r[j], last[j], typeof mats === 'function' ? mats(i - 1, j) : mats);
    last = r;
  }
  function sharp(a, b) { const dx = profile[b][0] - profile[a][0], dr = profile[b][1] - profile[a][1], l = Math.hypot(dx, dr) || 1; return [-dr / l, dx / l]; }
  return m;
}
