import { clamp, lerp, smooth, smax, smin, curve, outline, gradient, pull, Mesh, nets, solid, box, ball, rod, any, less, slab, lathe } from './geom.mjs';
import { M } from './mats.mjs';

export const mirrorX = pts => [...pts, ...[...pts].reverse().filter(p => Math.abs(p[0]) > 1e-6).map(p => [-p[0], p[1], ...(p[2] !== undefined ? [p[2]] : [])])];

export function form(s) {
  const S = outline(s.side), G = s.roof ? outline(s.roof) : null, W = curve(s.W), I = curve(s.inset), GW = G && curve(s.GW), TU = G && curve(s.tum);
  const front = Math.min(...s.side.map(p => p[0])), rear = Math.max(...s.side.map(p => p[0])), nose = curve(s.nose), tail = curve(s.tail), b = s.base / 2, Ra = s.Ra, f0 = s.flare ?? 0.016, crown = s.crown ?? 0.055, crease = s.crease || [];
  const zf = front + 0.95, zr = rear - 0.95;
  const lower = (x, y, z) => {
    const ax = Math.abs(x), x2 = ax * ax, q = Math.min(ax, s.qmax ?? 1.15);
    let zz = z;
    if (z < zf) zz -= nose(q) * smooth(zf, front + 0.35, z); else if (z > zr) zz += tail(q) * smooth(zr, rear - 0.35, z);
    const a = S(zz, y + crown * x2);
    let i = I(y);
    for (const [cy, slope, deep, w, z0, z1] of crease) { const t = y - cy - slope * z; i += deep * smooth(-w, w, t) * smooth(z0 - 0.25, z0 + 0.1, z) * smooth(z1 + 0.25, z1 - 0.1, z); }
    let e = ax - W(z) + i;
    if (f0) for (const c of [-b, b]) { const r = Math.hypot(z - c, y - s.R) - Ra; if (r < 0.22) e -= f0 * smooth(0.13, 0.015, Math.max(r, 0)) * smooth(s.R - 0.25, s.R, y); }
    const k = lerp(s.k ?? 0.075, s.kc ?? 0.2, Math.max(smooth(front + 0.75, front + 0.2, z), smooth(rear - 0.7, rear - 0.2, z)));
    return smax(a, e, k);
  };
  if (!G) return { f: lower, front, rear };
  const rx = s.rx ?? 0.05, wb = s.wb ?? 0.2, bb = s.bb ?? 0.16, w0 = s.wsz ?? -0.1, r0 = s.rsz ?? 0.9;
  const upper = (x, y, z) => {
    const ax = Math.abs(x), x2 = Math.min(ax * ax, 1.2), zz = z - wb * x2 * smooth(w0 + 0.25, w0 - 0.25, z) + bb * x2 * smooth(r0 - 0.25, r0 + 0.25, z);
    return smax(G(zz, y + rx * x2), ax - GW(z) + TU(y), s.kg ?? 0.09);
  };
  const kb = s.kb ?? 0.05;
  return { f: (x, y, z) => smin(lower(x, y, z), upper(x, y, z), kb), lower, upper, front, rear };
}

export const chains = (mesh, test = () => true) => {
  const cnt = new Map();
  for (const [a, b, c] of mesh.T) for (const [p, q] of [[a, b], [b, c], [c, a]]) { const k = p < q ? p * 1e7 + q : q * 1e7 + p, e = cnt.get(k); if (e) e.n++; else cnt.set(k, { n: 1, p, q }); }
  const next = new Map(), from = new Set();
  for (const e of cnt.values()) if (e.n === 1 && test(mesh.P[e.p]) && test(mesh.P[e.q])) { next.set(e.p, e.q); from.add(e.q); }
  const out = [], used = new Set(), walk = s => { const c = [s]; used.add(s); let q = next.get(s); while (q !== undefined && !used.has(q)) { c.push(q); used.add(q); q = next.get(q); } if (q === s) c.closed = true; out.push(c); };
  for (const p of next.keys()) if (!from.has(p) && !used.has(p)) walk(p);
  for (const p of next.keys()) if (!used.has(p)) walk(p);
  return out.filter(c => c.length > 2);
};

export function skirt(from, chain, steps, mats, to = from) {
  const P = chain.map(i => from.P[i]), n = P.length, closed = chain.closed;
  let ring = P;
  steps.forEach((step, k) => {
    const nxt = P.map((p, i) => step(p, i, from.N[chain[i]])), N = P.map((_, i) => { const a = ring[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = ring[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], u = [nxt[i][0] - ring[i][0], nxt[i][1] - ring[i][1], nxt[i][2] - ring[i][2]], c = [u[1] * t[2] - u[2] * t[1], u[2] * t[0] - u[0] * t[2], u[0] * t[1] - u[1] * t[0]], l = Math.hypot(...c) || 1; return c.map(x => x / l); });
    const A = ring.map((p, i) => to.vert([...p], N[i])), B = nxt.map((p, i) => to.vert([...p], [...N[i]]));
    for (let i = 0; i < (closed ? n : n - 1); i++) { const j = (i + 1) % n; to.quad(A[i], B[i], B[j], A[j], mats[k]); }
    ring = nxt;
  });
  return ring;
}

export function patchOut(mesh, mat) {
  const o = new Mesh(), map = new Map(), g = i => { let v = map.get(i); if (v === undefined) map.set(i, v = o.vert([...mesh.P[i]], mesh.N[i] && [...mesh.N[i]])); return v; };
  mesh.T.forEach((t, i) => { if (mesh.M[i] === mat) o.tri(g(t[0]), g(t[1]), g(t[2]), mat); });
  mesh.drop(mat);
  return o;
}

export const bar = (pts, r, mat, sides = 6, squash = 1, cap = true) => {
  const m = new Mesh(), n = pts.length, up0 = [0, 1, 0], rings = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], t = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), up = Math.abs(t[1]) > 0.95 ? [0, 0, 1] : up0, s = unit(cross(t, up)), u = cross(s, t), rr = typeof r === 'function' ? r(i / (n - 1)) : r;
    rings.push(Array.from({ length: sides }, (_, j) => { const q = 2 * Math.PI * j / sides, c = Math.cos(q), d = Math.sin(q), v = [0, 1, 2].map(k => s[k] * c + u[k] * d); return m.vert([0, 1, 2].map(k => pts[i][k] + s[k] * c * rr + u[k] * d * rr * squash), v); }));
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < sides; j++) { const k = (j + 1) % sides; m.quad(rings[i + 1][j], rings[i + 1][k], rings[i][k], rings[i][j], mat); }
  if (cap) for (const [i, d] of [[0, 0], [n - 1, 1]]) for (let j = 1; j < sides - 1; j++) if (d) m.tri(rings[i][0], rings[i][j + 1], rings[i][j], mat); else m.tri(rings[i][0], rings[i][j], rings[i][j + 1], mat);
  return m;
};
export const unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export const lineSdf = pts => (u, v) => { let d = 1e9; for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], bx = pts[i][0] - ax, by = pts[i][1] - ay, t = clamp(((u - ax) * bx + (v - ay) * by) / (bx * bx + by * by || 1), 0, 1); d = Math.min(d, Math.hypot(u - ax - bx * t, v - ay - by * t)); } return d; };
export const sideOf = pts => (u, v) => { let d = 1e9, s = 1; for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], bx = pts[i][0] - ax, by = pts[i][1] - ay, t = clamp(((u - ax) * bx + (v - ay) * by) / (bx * bx + by * by || 1), 0, 1), e = Math.hypot(u - ax - bx * t, v - ay - by * t); if (e < d - 1e-9) { d = e; s = bx * (v - ay) - by * (u - ax) < 0 ? -1 : 1; } } return d * s; };
export const spline = (pts, n = 8) => { const out = []; for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]; for (let k = 0; k < n; k++) { const t = k / n, t2 = t * t, t3 = t2 * t; out.push(p1.map((_, j) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3))); } } out.push(pts[pts.length - 1]); return out; };

export function builder(s) {
  const F = form(s), f = F.f, half = nets(f, [-0.01, s.floor ?? 0.12, F.front - 0.05], [s.wide / 2 + 0.06, s.high + 0.05, F.rear + 0.05], s.h ?? 0.026, M.paint, true).normals(f);
  const b = s.base / 2, cf = s.cf ?? -b, cr = s.cr ?? b, Rf = cf - F.front, Rr = F.rear - cr;
  const U = (x, y, z) => Math.atan2(Math.abs(x), -(z - cf)) * Rf, V = (x, y, z) => Math.atan2(Math.abs(x), z - cr) * Rr;
  const uAt = (u, y) => march([Math.sin(u / Rf), 0, -Math.cos(u / Rf)], [0, y, cf]), vAt = (u, y) => march([Math.sin(u / Rr), 0, Math.cos(u / Rr)], [0, y, cr]);
  function march(d, c, far = 3.2) { let t = far; const at = q => f(c[0] + d[0] * q, c[1] + d[1] * q, c[2] + d[2] * q); while (t > 0 && at(t) > 0) t -= 0.02; let lo = t, hi = t + 0.02; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (at(m) > 0) hi = m; else lo = m; } return [c[0] + d[0] * lo, c[1] + d[1] * lo, c[2] + d[2] * lo]; }
  const xAt = (z, y) => march([1, 0, 0], [0, y, z], 1.5), yAt = (x, z) => march([0, 1, 0], [x, 0.4, z], 3.4);
  const NF = i => half.N[half.T[i][0]], mean = i => { const t = half.T[i]; return [0, 1, 2].map(k => (half.P[t[0]][k] + half.P[t[1]][k] + half.P[t[2]][k]) / 3); };
  const side = (i, c = 0.42) => NF(i)[0] > c, fore = (i, c = 0.05) => mean(i)[2] < cf + 0.45 && NF(i)[2] < c, aft = (i, c = -0.05) => mean(i)[2] > cr - 0.45 && NF(i)[2] > c;
  const X = { s, F, f, half, U, V, uAt, vAt, xAt, yAt, side, fore, aft, mean, NF, extra: new Mesh(), glass: new Mesh(), whole: new Mesh() };
  X.region = (sdf, mat, only, { from = [M.paint], snap = 0.007, outside = null } = {}) => half.cut(sdf, mat, { only: (m, t, i) => from.includes(m) && only(i), surf: f, snap, outside });
  X.crisp = (sdf, only, snap = 0.006) => half.cut(sdf, m => m, { only: (m, t, i) => m === M.paint && only(i), surf: f, snap });
  X.line = (pts, uv, only, w = 0.0046, from = [M.paint], mat = M.gap) => {
    const S = sideOf(pts), D = lineSdf(pts), near = t => { let d = 1e9; for (const q of t) { const [u, v] = uv(...half.P[q]); d = Math.min(d, D(u, v)); } return d < 0.06; };
    half.cut((x, y, z) => S(...uv(x, y, z)), m => m, { only: (m, t, i) => from.includes(m) && near(t) && only(i), surf: f, snap: 0.005 });
    half.cut((x, y, z) => D(...uv(x, y, z)) - w / 2, mat, { only: (m, t, i) => from.includes(m) && near(t) && only(i), surf: f, snap: 0 });
  };
  X.inward = (o, d) => { for (let i = 0; i < o.P.length; i++) { const n = o.N[i]; for (let k = 0; k < 3; k++) o.P[i][k] -= n[k] * d; } return o; };
  X.pane = (mat, inset = 0.005, wall = M.rubber, deep = 0.03) => {
    const p = patchOut(half, mat);
    for (const c of chains(p, q => q[0] > 1e-4)) skirt(p, [...c].reverse().map(i => i), [(q, i, n) => [q[0] - n[0] * deep, q[1] - n[1] * deep, q[2] - n[2] * deep]], [wall], X.extra);
    X.glass.add(X.inward(p, inset));
    return p;
  };
  X.pocket = (mat, dir, depth, { wall = M.housing, floor = M.housing, lens = null, scale = 0.9 } = {}) => {
    const p = patchOut(half, mat), loops = chains(p, q => q[0] > 1e-4), c = [0, 0, 0];
    p.P.forEach(q => q.forEach((v, k) => { c[k] += v / p.P.length; }));
    const D = typeof dir === 'function' ? dir : () => dir, push = q => { const d = D(q); return [0, 1, 2].map(k => (k === 0 && q[0] < 1e-4 ? 0 : lerp(c[k], q[k], k === 0 && p.P.some(a => a[0] < 1e-4) ? 1 : scale) + d[k] * depth)); };
    for (const l of loops) skirt(p, [...l].reverse(), [push], [wall], X.extra);
    const fl = new Mesh().add(p, push).paint(floor);
    X.extra.add(fl);
    if (lens !== null) X.glass.add(X.inward(new Mesh().add(p).paint(lens), 0.0015));
    return { c, push, patch: p };
  };
  X.arches = () => {
    const Ra = s.Ra, inner = s.archIn ?? s.track / 2 - s.tyre / 2 - 0.09;
    for (const c of s.axlesZ ?? [-b, b]) {
      half.cut((x, y, z) => Math.hypot(z - c, y - s.R) - Ra, null, { only: (m, t, i) => mean(i)[0] > inner, surf: f, snap: 0.01 });
      for (const l of chains(half, p => Math.abs(Math.hypot(p[2] - c, p[1] - s.R) - Ra) < 0.004 && p[0] > inner)) {
        const rad = (p, e) => { const d = Math.hypot(p[2] - c, p[1] - s.R), q = (d + e) / d; return [s.R + (p[1] - s.R) * q, c + (p[2] - c) * q]; };
        skirt(half, l, [p => { const [y, z] = rad(p, -0.004); return [p[0] - 0.006, y, z]; }, p => { const [y, z] = rad(p, -0.004); return [p[0] - 0.028, y, z]; }, p => { const [y, z] = rad(p, 0.022); return [p[0] - 0.034, y, z]; }, p => { const [y, z] = rad(p, 0.022); return [inner, y, z]; }, p => [inner, lerp(s.R, p[1], 0.15), lerp(c, p[2], 0.15)]], [s.archMat ?? M.paint, s.archMat ?? M.paint, M.plastic, M.plastic, M.under], X.extra);
      }
    }
  };
  X.lining = (z0, z1, y0, deep = 0.04, mat = M.seat) => {
    const o = new Mesh(), map = new Map(), g = i => { let v = map.get(i); if (v === undefined) { const p = half.P[i], n = half.N[i]; map.set(i, v = o.vert([0, 1, 2].map(k => p[k] - n[k] * deep), n.map(q => -q))); } return v; };
    half.T.forEach((t, i) => { const c = mean(i); if (c[2] > z0 && c[2] < z1 && c[1] > y0) o.tri(g(t[0]), g(t[2]), g(t[1]), mat); });
    X.extra.add(o);
  };
  X.finish = () => { half.N = half.P.map(p => gradient(f, p, 0.007).slice(0, 3)); const o = new Mesh(); o.add(half); o.add(X.extra); const full = o.mirror(); full.add(X.whole); const gl = X.glass.mirror(); if (X.glassWhole) gl.add(X.glassWhole); return { solid: full, glass: gl }; };
  return X;
}

export function wheel({ R, w, rim = 0.68, style = 'five', spokes = 5, mat = M.alloy, dual = false, n = 56, brake = true, fast = false }) {
  const m = new Mesh(), rr = R * rim, h = w / 2, sh = 0.012 * R / 0.32, y = [];
  const T = [[-h * 0.78, rr * 0.99, 1], [-h * 0.86, rr * 1.0], [-h * 0.97, lerp(rr, R, 0.3)], [-h, lerp(rr, R, 0.52)], [-h * 0.96, lerp(rr, R, 0.78)], [-h * 0.86, R - sh * 1.3], [-h * 0.74, R - sh * 0.35]];
  const grooves = [-0.42, 0, 0.42], tread = [];
  for (const g of grooves) tread.push([h * (g - 0.05), R, 1], [h * (g - 0.045), R - 0.008, 1], [h * (g + 0.045), R - 0.008, 1], [h * (g + 0.05), R, 1]);
  const prof = [...T, ...tread, ...[...T].reverse().map(p => [-p[0], p[1], p[2]])];
  m.add(lathe(prof, n, M.tyre));
  const lip = rr * 1.0, face = h * 0.8, deep = -h * 0.62;
  m.add(lathe([[face - 0.014, lip * 1.005], [face, lip, 1], [face, rr * 0.975, 1], [face - 0.012, rr * 0.955], [face - 0.03, rr * 0.93, 1], [deep, rr * 0.93]], n, mat));
  if (brake && !dual) { m.add(lathe([[deep + 0.008, rr * 0.74], [deep + 0.03, rr * 0.74, 1], [deep + 0.03, rr * 0.38, 1]], 32, M.disc)); m.add(lathe([[deep + 0.04, rr * 0.4, 1], [deep + 0.04, 0.001, 1]], 24, M.hub)); }
  m.add(lathe([[deep, rr * 0.94, 1], [deep, 0.001, 1]], 24, M.under));
  if (style === 'steel' || style === 'cover') {
    const c = style === 'cover' ? M.steelrim : mat, z0 = face - 0.03, holes = style === 'cover' ? spokes : spokes, k = 4;
    const p = [[z0 - 0.02, rr * 0.945], [z0 - 0.005, rr * 0.9], [z0 + 0.01, rr * 0.8], [z0 + 0.012, rr * 0.62], [z0 + 0.0, rr * 0.5], [z0 - 0.004, rr * 0.36], [z0 + 0.012, rr * 0.26], [z0 + 0.016, rr * 0.12], [z0 + 0.016, 0.001]];
    const N = holes * k * 2;
    const d = lathe(p, N, (i, j) => { const q = ((j / N) * holes) % 1; return i === 2 ? (fast ? M.blur : q > 0.28 && q < 0.72 ? M.gap : c) : c; });
    m.add(d);
  } else if (style === 'truck') {
    const z0 = face - 0.02;
    if (dual) { m.add(lathe([[face - 0.02, rr * 0.93], [face - 0.1, rr * 0.88], [face - 0.17, rr * 0.7], [face - 0.17, rr * 0.45, 1], [face - 0.05, rr * 0.42], [face + 0.02, rr * 0.34, 1], [face + 0.03, rr * 0.3], [face + 0.03, 0.001]], 40, (i, j) => (i === 1 && (fast || j % 4 === 1) ? (fast ? M.blur : M.gap) : i > 3 ? M.hub : mat))); }
    else m.add(lathe([[face - 0.02, rr * 0.93], [face + 0.03, rr * 0.86], [face + 0.055, rr * 0.7], [face + 0.055, rr * 0.5, 1], [face + 0.085, rr * 0.36, 1], [face + 0.1, rr * 0.2], [face + 0.1, 0.001]], 40, (i, j) => (i === 1 && (fast || j % 4 === 1) ? (fast ? M.blur : M.gap) : i > 3 ? M.hub : mat)));
    if (!fast) for (let i = 0; i < 10; i++) { const a = 2 * Math.PI * i / 10, q = dual ? face - 0.15 : face + 0.07, r = rr * 0.57; m.add(lathe([[0.0, 0.014, 1], [0.022, 0.012, 1], [0.022, 0.001]], 6, M.chrome).moved(q - 0.012, Math.cos(a) * r, Math.sin(a) * r)); }
  } else if (fast) {
    const z = face - 0.034;
    m.add(lathe([[face - 0.02, rr * 0.94], [z, rr * 0.86], [z - 0.012, rr * 0.6], [z + 0.004, rr * 0.32], [face - 0.012, rr * 0.22], [face - 0.002, rr * 0.13], [face, 0.001]], 40, i => (i < 3 ? M.blur : i < 4 ? mat : M.trim)));
  } else {
    const twin = style === 'twin', turbine = style === 'turbine', dish = face - 0.004, hub = rr * 0.24, wid = (turbine ? 0.6 : twin ? 0.42 : 0.62) * Math.PI / spokes;
    const spoke = (a0, wa, wb) => {
      const steps = 7, L = [], RR = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, r = lerp(hub * 0.8, rr * 0.965, t), a = a0 + (turbine ? 0.35 * t : 0), ww = lerp(wa, wb, t) * (1 + 0.35 * Math.pow(Math.abs(2 * t - 1), 3)), z = dish - 0.034 * Math.sin(Math.PI * clamp(t * 0.9 + 0.1, 0, 1)) * (R / 0.32) - 0.008 * (1 - t);
        const pt = (q, zz) => { const ang = a + q / Math.max(r, hub * 0.6); return [zz, Math.cos(ang) * r, Math.sin(ang) * r]; };
        L.push([pt(-ww / 2 - 0.006, z - 0.045), pt(-ww / 2, z - 0.006), pt(-ww / 2 + 0.006, z), pt(ww / 2 - 0.006, z), pt(ww / 2, z - 0.006), pt(ww / 2 + 0.006, z - 0.045)]);
      }
      for (let i = 0; i < steps; i++) for (let j = 0; j < 5; j++) {
        const A = L[i][j], B = L[i][j + 1], C = L[i + 1][j + 1], D = L[i + 1][j], u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [D[0] - A[0], D[1] - A[1], D[2] - A[2]], nn = unit(cross(v, u)), id = [D, C, B, A].map(p => m.vert([...p], [...nn]));
        m.quad(id[0], id[1], id[2], id[3], j === 0 || j === 4 ? (style === 'five' && mat === M.alloy ? M.hub : mat) : mat);
      }
    };
    for (let i = 0; i < spokes; i++) { const a = 2 * Math.PI * i / spokes; if (twin) { spoke(a - 0.11, rr * wid * 0.42, rr * wid * 0.42); spoke(a + 0.11, rr * wid * 0.42, rr * wid * 0.42); } else spoke(a, rr * wid * 0.62, rr * wid * 0.5); }
    m.add(lathe([[dish - 0.05, hub], [dish - 0.012, hub * 0.98], [dish - 0.004, hub * 0.86], [dish - 0.006, hub * 0.6, 1], [dish + 0.002, hub * 0.5], [dish + 0.003, 0.001]], 30, i => (i > 2 ? M.trim : mat)));
    for (let i = 0; i < 5; i++) { const a = 2 * Math.PI * (i + 0.5) / 5; m.add(lathe([[0, 0.009, 1], [0.012, 0.008, 1], [0.012, 0.001]], 6, M.hub).moved(dish - 0.012, Math.cos(a) * hub * 0.74, Math.sin(a) * hub * 0.74)); }
  }
  if (dual) m.add(lathe(prof, n, M.tyre).moved(-w - 0.045, 0, 0));
  return m;
}

let man = null;
export function driver() {
  if (man) return man;
  const o = new Mesh(), P = (f, lo, hi, h, mat) => o.add(solid(f, lo, hi, h, mat));
  const torso = any(0.06, rod([0, 0.1, 0.12], [0, 0.42, 0.2], 0.13, 0.15), rod([-0.17, 0.46, 0.19], [0.17, 0.46, 0.19], 0.075), rod([-0.09, 0.08, 0.08], [-0.11, 0.1, -0.36], 0.085, 0.07), rod([0.09, 0.08, 0.08], [0.11, 0.1, -0.36], 0.085, 0.07), rod([-0.2, 0.44, 0.17], [-0.25, 0.22, 0.02], 0.052, 0.045), rod([0.2, 0.44, 0.17], [0.25, 0.22, 0.02], 0.052, 0.045), rod([-0.25, 0.22, 0.02], [-0.17, 0.31, -0.2], 0.042, 0.033), rod([0.25, 0.22, 0.02], [0.17, 0.31, -0.2], 0.042, 0.033));
  P(torso, [-0.36, -0.06, -0.48], [0.36, 0.6, 0.4], 0.028, M.cloth);
  P(any(0.03, ball(0, 0.71, 0.155, 0.078, 0.112, 0.098), rod([0, 0.5, 0.18], [0, 0.63, 0.175], 0.055, 0.05), ball(0, 0.665, 0.085, 0.05, 0.05, 0.05), ball(0, 0.7, 0.058, 0.014, 0.02, 0.018)), [-0.12, 0.46, 0], [0.12, 0.86, 0.3], 0.016, M.skin);
  P(less(0.01, ball(0, 0.725, 0.165, 0.086, 0.116, 0.105), box(0, 0.62, 0.02, 0.2, 0.13, 0.12, 0.05)), [-0.12, 0.56, 0], [0.12, 0.88, 0.32], 0.016, M.hair);
  for (const x of [-0.165, 0.165]) P(ball(x, 0.325, -0.225, 0.034, 0.042, 0.04), [x - 0.06, 0.26, -0.29], [x + 0.06, 0.39, -0.16], 0.016, M.skin);
  return (man = o);
}
let chair = null;
export function seat() {
  if (chair) return chair;
  const f = any(0.03, box(0, 0.03, -0.02, 0.25, 0.07, 0.25, 0.06), (x, y, z) => box(0, 0.36, 0, 0.235, 0.31, 0.06, 0.055)(x, y, z - 0.27 - (y - 0.1) * 0.28), (x, y, z) => box(0, 0.76, 0, 0.13, 0.085, 0.045, 0.04)(x, y, z - 0.455));
  return (chair = solid(f, [-0.3, -0.08, -0.32], [0.3, 0.9, 0.58], 0.035, M.seat));
}
export function cabin(X, { y = 0.42, z = 0.12, rows = [0.12, 0.95], x = 0.36, wheelTilt = 0.42, dash = -0.72, dashY = 0.86, wide = 0.7, bench = false, high = 0 }) {
  const w = X.whole;
  rows.forEach((r, i) => { for (const sx of bench && i ? [-x, 0, x] : [-x, x]) w.add(seat().moved(sx, y, r)); });
  w.add(driver().moved(-x, y + 0.09, rows[0] - 0.02));
  const hub = [-x, y + 0.42, rows[0] - 0.28], c = Math.cos(wheelTilt), s = Math.sin(wheelTilt), ring = Array.from({ length: 25 }, (_, i) => { const a = 2 * Math.PI * i / 24; return [hub[0] + 0.185 * Math.cos(a), hub[1] + 0.185 * Math.sin(a) * c, hub[2] - 0.185 * Math.sin(a) * -s * -1 * -1]; });
  w.add(bar(ring, 0.014, M.plastic, 6, 1, false));
  w.add(bar([[hub[0] - 0.18, hub[1], hub[2]], [hub[0], hub[1] - 0.02, hub[2] - 0.03], [hub[0] + 0.18, hub[1], hub[2]]], 0.02, M.plastic, 5));
  w.add(bar([[hub[0], hub[1], hub[2] - 0.02], [hub[0], hub[1] - 0.14, dash]], 0.035, M.plastic, 6));
  w.add(solid(any(0.05, box(0, dashY - 0.14, dash, wide, 0.12, 0.2, 0.08), box(-x, dashY - 0.01, dash + 0.09, 0.2, 0.05, 0.09, 0.04)), [-wide - 0.05, dashY - 0.32, dash - 0.28], [wide + 0.05, dashY + 0.1, dash + 0.28], 0.045, M.seat));
}
export { clamp, lerp, smooth, curve, outline, Mesh, solid, box, ball, rod, any, less, slab, lathe, gradient, pull };
