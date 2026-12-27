import { mat, hex, SKIN } from './mesher.js';
import { mulberry32 } from '../noise.js';

const PLASTER = [0xf3ecdc, 0xeadfc4, 0xe2cfa4, 0xd9bda0, 0xcfae98, 0xe8e4da, 0xd6d8ca, 0xc9d0d2, 0xe2d0c4, 0xc9ab84, 0xf0e6d2, 0xc4b8a6, 0xf5f1e6, 0xddd3bf].map(hex);
const TRIM = [0xf2efe6, 0x4a3726, 0x5b4632, 0x38504a, 0x6d2f26, 0xdfd8c8].map(hex);
const SHUT = [0x3f5a43, 0x5a3a26, 0x6e2e25, 0x3e5466, 0x7a5a38, 0x2f4238].map(hex);
const TILE = [[1, 1, 1], [0.92, 0.88, 0.85], [1.1, 1.02, 0.95], [0.8, 0.78, 0.78]], METAL = [0x5a2f28, 0x3c4a44, 0x4a4e52, 0x6b7074, 0x35505f, 0x704033].map(hex);
const pick = (a, r) => a[Math.min(a.length - 1, Math.floor(r() * a.length))];
const pane = (w, h, tint, seed) => ({ skin: SKIN.window, tint, ao: 1, a: Math.min(255, Math.round(w * 50)), b: Math.min(255, Math.round(h * 50)), gloss: seed });

function wall(M, x0, z0, x1, z1, y0, y1, holes, m, o) {
  const L = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / L, dz = (z1 - z0) / L, P = (u, y, out = 0) => [x0 + dx * u - dz * out, y, z0 + dz * u + dx * out];
  const face = (u0, v0, u1, v1) => { if (u1 - u0 > 1e-3 && v1 - v0 > 1e-3) M.quad(P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1), m, [u0 + o.u, v0, u1 + o.u, v1]); };
  const list = holes.filter(h => h.u - h.w / 2 > 0.12 && h.u + h.w / 2 < L - 0.12).sort((a, b) => a.u - b.u);
  let u = 0;
  for (const h of list) {
    const a = h.u - h.w / 2, b = h.u + h.w / 2;
    if (a < u) continue;
    face(u, y0, a, y1); face(a, y0, b, h.y); face(a, h.y + h.h, b, y1);
    u = b;
    hole(M, P, a, b, h, m, o);
  }
  face(u, y0, L, y1);
}

function hole(M, P, a, b, h, m, o) {
  const y0 = h.y, y1 = h.y + h.h, d = h.deep ?? 0.13, dim = { ...m, ao: 0.6 };
  if (o.near) {
    M.quad(P(a, y0), P(a, y0, -d), P(a, y1, -d), P(a, y1), dim); M.quad(P(b, y0, -d), P(b, y0), P(b, y1), P(b, y1, -d), dim);
    M.quad(P(a, y1), P(a, y1, -d), P(b, y1, -d), P(b, y1), { ...m, ao: 0.4 }); M.quad(P(a, y0, -d), P(a, y0), P(b, y0), P(b, y0, -d), m);
  }
  const back = o.near ? -d : 0, w = b - a, H = y1 - y0;
  if (h.kind === 'door' || h.kind === 'gate') {
    const lights = h.kind === 'door' && h.glass;
    M.quad(P(a, y0, back), P(b, y0, back), P(b, y1 - (lights ? 0.55 : 0), back), P(a, y1 - (lights ? 0.55 : 0), back), mat(h.skin || 'paint', h.tint, 0.85, 0.2));
    if (lights) M.quad(P(a, y1 - 0.55, back), P(b, y1 - 0.55, back), P(b, y1, back), P(a, y1, back), pane(w, 0.55, o.trim, o.rnd()), [0, 0, w, 0.55]);
    if (o.near && h.kind === 'door') { M.quad(P(b - 0.16, y0 + 1, back + 0.05), P(b - 0.06, y0 + 1, back + 0.05), P(b - 0.06, y0 + 1.04, back + 0.05), P(b - 0.16, y0 + 1.04, back + 0.05), mat('sheet', [0.5, 0.48, 0.42], 1, 0.9)); }
  } else M.quad(P(a, y0, back), P(b, y0, back), P(b, y1, back), P(a, y1, back), pane(w, H, h.trim || o.trim, o.rnd()), [0, 0, w, H]);
  if (!o.near) return;
  const slab = (u0, v0, u1, v1, t, mm) => {
    M.quad(P(u0, v0, t), P(u1, v0, t), P(u1, v1, t), P(u0, v1, t), mm); M.quad(P(u0, v1, t), P(u1, v1, t), P(u1, v1, 0), P(u0, v1, 0), mm); M.quad(P(u1, v0, t), P(u0, v0, t), P(u0, v0, 0), P(u1, v0, 0), { ...mm, ao: 0.5 });
    M.quad(P(u0, v0, 0), P(u0, v0, t), P(u0, v1, t), P(u0, v1, 0), mm); M.quad(P(u1, v0, t), P(u1, v0, 0), P(u1, v1, 0), P(u1, v1, t), mm);
  };
  if (h.kind !== 'door' && h.kind !== 'gate' && h.kind !== 'shop') slab(a - 0.08, y0 - 0.07, b + 0.08, y0, 0.09, o.sill);
  if (h.kind === 'win' && o.shut) { const s = w / 2 + 0.02; slab(a - s - 0.03, y0 - 0.02, a - 0.03, y1 + 0.02, 0.05, o.shut); slab(b + 0.03, y0 - 0.02, b + s + 0.03, y1 + 0.02, 0.05, o.shut); }
  else if (h.kind === 'win' && o.band) { const t = 0.11; slab(a - t, y1, b + t, y1 + 0.13, 0.035, o.band); slab(a - t, y0, a, y1, 0.03, o.band); slab(b, y0, b + t, y1, 0.03, o.band); }
  if (h.box) { slab(a - 0.05, y0 - 0.22, b + 0.05, y0 - 0.06, 0.24, mat('board', [0.9, 0.75, 0.6])); slab(a - 0.02, y0 - 0.06, b + 0.02, y0 + 0.13, 0.22, { skin: SKIN.hedge, tint: pick([[0.75, 0.08, 0.1], [0.8, 0.2, 0.35], [0.5, 0.18, 0.05]], o.rnd), ao: 1, a: 9 }); }
}

function bays(L, w, h, y, r, gap = 2.6, extra = {}) {
  const n = Math.max(1, Math.floor((L - 0.9) / gap)), out = [];
  for (let k = 0; k < n; k++) out.push({ kind: 'win', u: L * (k + 0.5) / n, w, h, y, ...extra });
  return out;
}

function slope(M, a, b, c, d, t, top, under, edge) {
  M.quad(a, b, c, d, top);
  const lo = p => [p[0], p[1] - t, p[2]];
  M.quad(lo(b), lo(a), lo(d), lo(c), { ...under, ao: 0.5 });
  M.quad(lo(a), lo(b), b, a, edge); M.quad(lo(b), lo(c), c, b, edge); M.quad(lo(d), lo(a), a, d, edge);
}

function gable(M, w, d, y, rise, over, eave, o, along = 'x') {
  const R = along === 'x', W = (R ? w : d) / 2 + over, D = (R ? d : w) / 2, k = rise / D, ye = y - eave * k, P = (u, h, v) => (R ? [u, h, v] : [v, h, -u]), t = 0.16;
  const yr = y + rise + t, y0 = ye + t;
  slope(M, P(-W, y0, D + eave), P(W, y0, D + eave), P(W, yr, 0), P(-W, yr, 0), t, o.roof, o.under, o.fascia);
  slope(M, P(W, y0, -D - eave), P(-W, y0, -D - eave), P(-W, yr, 0), P(W, yr, 0), t, o.roof, o.under, o.fascia);
  if (o.near) {
    M.beam(P(-W, yr, 0), P(W, yr, 0), 0.11, o.ridge, 6);
    if (o.gutter) for (const s of [-1, 1]) { M.beam(P(-W, y0 - 0.06, s * (D + eave + 0.05)), P(W, y0 - 0.06, s * (D + eave + 0.05)), 0.065, o.gutter, 5); const px = (W - over - 0.12) * s; M.beam(P(px, y0 - 0.1, s * (D + eave)), P(px, y - 0.55, s * (D + 0.07)), 0.045, o.gutter, 4); M.beam(P(px, y - 0.55, s * (D + 0.07)), P(px, 0.1, s * (D + 0.07)), 0.045, o.gutter, 4); }
  }
}

function gableEnds(M, w, d, y, rise, m, o, along = 'x', win = null) {
  const R = along === 'x', W = (R ? w : d) / 2, D = (R ? d : w) / 2;
  for (const s of [-1, 1]) {
    const P = (v, h) => (R ? [W * s, h, -v * s] : [v * s, h, W * s]);
    if (win && rise > 2) {
      const h = win.h, a = win.w / 2, y0 = y + 0.35, ym = t => y + rise * (1 - Math.abs(t) / D);
      const q = (p, uv) => M.quad(...p.map(e => P(e[0], e[1])), m, uv);
      q([[-D, y], [-a, y], [-a, ym(-a)], [-a, ym(-a)]], [0, y, D - a, ym(-a)]); q([[a, y], [D, y], [D, y], [a, ym(a)]], [D + a, y, 2 * D, ym(a)]);
      q([[-a, y], [a, y], [a, y0], [-a, y0]], [D - a, y, D + a, y0]); q([[-a, y0 + h], [a, y0 + h], [a, ym(a)], [-a, ym(-a)]], [D - a, y0 + h, D + a, ym(a)]); M.tri(P(-a, ym(-a)), P(a, ym(a)), P(0, y + rise), m);
      const n = R ? [s, 0, 0] : [0, 0, s], T = (u, hh, out = 0) => { const p = P(u, hh); return [p[0] + n[0] * out, p[1], p[2] + n[2] * out]; };
      hole(M, (u, hh, out) => T(u, hh, out), -a, a, { kind: 'win', y: y0, h }, m, { ...o, shut: null });
    } else M.tri(P(-D, y), P(D, y), P(0, y + rise), m);
  }
}

function hipped(M, w, d, y, rise, eave, o) {
  const x = w / 2 + eave, z = d / 2 + eave, ye = y - eave * rise / (d / 2), t = 0.14, r = Math.max(0, w / 2 - d / 2), A = [-x, ye + t, z], B = [x, ye + t, z], C = [x, ye + t, -z], D = [-x, ye + t, -z], L = [-r, y + rise + t, 0], R = [r, y + rise + t, 0];
  M.quad(A, B, R, L, o.roof); M.quad(C, D, L, R, o.roof); M.tri(B, C, R, o.roof); M.tri(D, A, L, o.roof);
  const lo = p => [p[0], p[1] - t, p[2]];
  for (const [p, q] of [[A, B], [B, C], [C, D], [D, A]]) M.quad(lo(p), lo(q), q, p, o.fascia);
  M.quad(lo(D), lo(C), lo(B), lo(A), { ...o.under, ao: 0.5 });
  if (!o.near) return;
  for (const [p, q] of [[A, L], [B, R], [C, R], [D, L], [L, R]]) M.beam(p, q, 0.1, o.ridge, 5);
  if (o.gutter) for (const [p, q] of [[A, B], [B, C], [C, D], [D, A]]) M.beam([p[0] * 1.003, p[1] - 0.05, p[2] * 1.003], [q[0] * 1.003, q[1] - 0.05, q[2] * 1.003], 0.06, o.gutter, 5);
}

function chimney(M, x, z, y0, y1, o) {
  const m = o.rnd() < 0.6 ? mat('brick') : mat('plaster', [0.8, 0.77, 0.7]);
  M.box(x, y0, z, 0.62, y1 - y0, 0.62, m, { skip: 'u' });
  if (o.near) { M.box(x, y1, z, 0.78, 0.09, 0.78, mat('concrete')); M.beam([x, y1 + 0.09, z], [x, y1 + 0.4, z], 0.12, mat('sheet', [0.3, 0.2, 0.16]), 7); }
}

function body(M, w, d, y0, y1, m, holes, o) {
  const x = w / 2, z = d / 2;
  wall(M, -x, z, x, z, y0, y1, holes.front || [], m, { ...o, u: 0 }); wall(M, x, z, x, -z, y0, y1, holes.right || [], m, { ...o, u: w });
  wall(M, x, -z, -x, -z, y0, y1, holes.back || [], m, { ...o, u: w + d }); wall(M, -x, -z, -x, z, y0, y1, holes.left || [], m, { ...o, u: 2 * w + d });
}

function steps(M, x, z, w, y, o) {
  const n = Math.max(1, Math.round(y / 0.17));
  for (let k = 0; k < n; k++) M.box(x, -0.6, z + 0.15 + (n - k - 0.5) * 0.3, w, 0.6 + y * (k + 1) / n - 0.01, 0.3, mat('concrete'), { skip: 'ub' });
}

function look(b, near) {
  const rnd = mulberry32(b.seed), o = { rnd, near, trim: pick(TRIM, rnd) };
  const kind = rnd(), t = pick(TILE, rnd);
  o.roof = kind < 0.42 ? mat('tile', t) : kind < 0.72 ? mat('worn', t) : kind < 0.88 ? mat('slate', [1.1, 1.1, 1.12]) : mat('sheet', pick(METAL, rnd), 1, 0.35);
  o.ridge = { ...o.roof, ao: 0.9 }; o.under = mat('board', [1.3, 1.15, 0.95]); o.fascia = mat('board', [1.1, 0.95, 0.8]); o.gutter = mat('sheet', [0.24, 0.2, 0.17], 1, 0.5);
  o.sill = mat('concrete', [1.1, 1.08, 1.02]); o.plaster = mat('plaster', pick(PLASTER, rnd)); o.shut = rnd() < 0.45 ? mat('paint', pick(SHUT, rnd)) : null; o.band = o.shut ? null : mat('plaster', [0.9, 0.88, 0.83]);
  return o;
}

const FLOOR = 2.85, DROP = 3;

const BUILD = {
  row(M, b, o) {
    const { w, d, n } = b, g = 3.5, top = g + (n - 1) * FLOOR, up = o.plaster, holes = { front: [], back: [] }, wide = Math.floor(w / 3.4), shop = o.rnd() < 0.75, tint = pick(SHUT, o.rnd);
    const low = o.rnd() < 0.4 ? mat('stone', [0.95, 0.92, 0.86]) : mat('plaster', up.tint.map(v => v * 0.8)), ground = [];
    const doorAt = o.rnd() < 0.5 ? 0.16 : 0.84;
    ground.push({ kind: 'door', glass: true, u: w * doorAt, w: 1.05, h: 2.45, y: 0.05, tint, deep: 0.3 });
    if (shop) for (let k = 0; k < wide; k++) { const u = (doorAt < 0.5 ? w * 0.3 : 0.5) + (w * 0.62) * (k + 0.5) / wide; ground.push({ kind: 'shop', u, w: w * 0.62 / wide - 0.45, h: 2.25, y: 0.5, trim: tint, deep: 0.22 }); }
    else ground.push(...bays(w, 1, 1.4, 1, o.rnd).filter(h => Math.abs(h.u - w * doorAt) > 1.2));
    body(M, w, d, -DROP, g, low, { front: ground, back: bays(w, 0.95, 1.3, 1.05, o.rnd) }, { ...o, shut: null });
    for (let f = 1; f < n; f++) { const y = g + (f - 1) * FLOOR + 0.78, q = bays(w, 0.98, f === n - 1 ? 1.25 : 1.5, y, o.rnd, 2.35, { box: o.rnd() < 0.18 }); holes.front.push(...q); holes.back.push(...bays(w, 0.95, 1.3, y, o.rnd, 2.8)); }
    for (let f = 1; f < n; f++) { const y0 = g + (f - 1) * FLOOR, y1 = y0 + FLOOR, on = l => l.filter(h => h.y > y0 && h.y < y1); body(M, w, d, y0, y1, up, { front: on(holes.front), back: on(holes.back) }, o); }
    if (o.near) {
      const t = mat('plaster', [0.86, 0.83, 0.77]);
      M.box(0, g - 0.12, d / 2 + 0.05, w, 0.24, 0.1, t, { skip: 'b' }); M.box(0, top - 0.32, d / 2 + 0.09, w, 0.3, 0.18, t, { skip: 'b' });
      if (shop && o.rnd() < 0.6) { const aw = w * 0.6, cx = (doorAt < 0.5 ? 1 : -1) * w * 0.14, c = mat('plain', pick([[0.35, 0.05, 0.04], [0.06, 0.16, 0.09], [0.07, 0.11, 0.2], [0.5, 0.42, 0.28]], o.rnd)), a = [cx - aw / 2, 2.95, d / 2 + 0.05], e = [cx + aw / 2, 2.95, d / 2 + 0.05], p = 1.15; M.quad([a[0], 2.45, a[2] + p], [e[0], 2.45, e[2] + p], e, a, c); M.quad(a, e, [e[0], 2.45, e[2] + p], [a[0], 2.45, a[2] + p], { ...c, ao: 0.5 }); M.quad([a[0], 2.25, a[2] + p], [e[0], 2.25, e[2] + p], [e[0], 2.45, e[2] + p], [a[0], 2.45, a[2] + p], c); }
      if (shop) M.box((doorAt < 0.5 ? 1 : -1) * w * 0.14, 3.0, d / 2 + 0.06, w * 0.5, 0.34, 0.08, mat('paint', tint.map(v => v * 0.8)), { skip: 'b' });
    }
    const rise = d * 0.5 * (0.72 + 0.25 * o.rnd());
    gableEnds(M, w, d, top, rise, up, o); gable(M, w, d, top, rise, 0.02, 0.5, o);
    if (rise > 3.2) { const k = Math.max(1, Math.floor(w / 4.2)); for (let i = 0; i < k; i++) dormer(M, w * ((i + 0.5) / k - 0.5), d / 2 - 1.1, top + 0.55, rise / (d / 2), o); }
    chimney(M, w * 0.3, -d * 0.12, top + rise * 0.5, top + rise + 0.9, o);
    return top + rise;
  },
  house(M, b, o) {
    const { w, d, n } = b, y1 = n * FLOOR + 0.3, back = [], front = [], door = w * (0.3 + 0.4 * o.rnd());
    for (let f = 0; f < n; f++) { const y = f * FLOOR + 1.1; front.push(...bays(w, 1.15, 1.35, y, o.rnd, 2.9, { box: f > 0 && o.rnd() < 0.3 }).filter(h => f || Math.abs(h.u - door) > 1.95)); back.push(...bays(w, 1.1, 1.3, y, o.rnd, 3.1)); }
    front.push({ kind: 'door', glass: true, u: door, w: 1.05, h: 2.35, y: 0.35, tint: pick(SHUT, o.rnd) });
    const base = mat('stone', [0.9, 0.88, 0.84]), sideW = Array.from({ length: n }, (_, f) => bays(d, 1.05, 1.3, f * FLOOR + 1.1, o.rnd, 3.4)).flat();
    body(M, w, d, -DROP, 0.35, base, {}, o);
    for (let f = 0; f < n; f++) { const a = f ? f * FLOOR + 0.3 : 0.35, e = (f + 1) * FLOOR + 0.3, on = l => l.filter(h => h.y >= a - 0.05 && h.y < e); body(M, w, d, a, e, o.plaster, { front: on(front), back: on(back), left: on(sideW), right: on(sideW) }, o); }
    if (o.near) { steps(M, door - w / 2, d / 2, 1.5, 0.35, o); M.box(door - w / 2, 2.85, d / 2 + 0.6, 2, 0.1, 1.2, o.roof); for (const s of [-1, 1]) M.beam([door - w / 2 + s * 0.85, 2.1, d / 2], [door - w / 2 + s * 0.85, 2.85, d / 2 + 1], 0.045, o.fascia, 5); }
    const rise = d * 0.5 * (0.62 + 0.25 * o.rnd());
    if (o.rnd() < 0.35 && w > d) hipped(M, w, d, y1, rise, 0.6, o);
    else { gableEnds(M, w, d, y1, rise, o.plaster, o, 'x', { w: 1, h: 1.1 }); gable(M, w, d, y1, rise, 0.5, 0.65, o); }
    chimney(M, w * 0.22, d * 0.1, y1 + rise * 0.55, y1 + rise + 0.8, o);
    return y1 + rise;
  },
  chalet(M, b, o) {
    const { w, d, n } = b, g = 2.7, y1 = g + (n - 1) * 2.75 + 0.25, wood = mat(o.rnd() < 0.5 ? 'board' : 'siding', pick([[0.95, 0.7, 0.45], [0.7, 0.52, 0.36], [1.25, 0.9, 0.55], [0.6, 0.48, 0.38]], o.rnd)), base = o.rnd() < 0.55 ? mat('plaster', [0.86, 0.83, 0.76]) : mat('stone', [0.95, 0.92, 0.86]), door = w * (0.25 + 0.15 * o.rnd());
    o.shut = mat('paint', pick(SHUT, o.rnd)); o.roof = pick([mat('shingle', [0.8, 0.76, 0.7]), mat('slate', [1, 1, 1]), mat('worn', [0.85, 0.8, 0.78])], o.rnd); o.ridge = { ...o.roof, ao: 0.9 };
    body(M, w, d, -DROP, g, base, { front: [{ kind: 'door', u: door, w: 1.1, h: 2.15, y: 0.12, tint: [0.12, 0.065, 0.035], skin: 'paint' }, ...bays(w, 1.1, 1.1, 1.05, o.rnd, 3).filter(h => Math.abs(h.u - door) > 1.95)], back: bays(w, 0.9, 0.9, 1.2, o.rnd, 3.4), left: bays(d, 0.9, 1, 1.1, o.rnd, 3.6), right: bays(d, 0.9, 1, 1.1, o.rnd, 3.6) }, o);
    for (let f = 1; f < n; f++) { const a = g + (f - 1) * 2.75, e = f === n - 1 ? y1 : a + 2.75; body(M, w, d, a, e, wood, { front: bays(w, 1.1, f === 1 ? 1.95 : 1.25, a + (f === 1 ? 0.18 : 0.85), o.rnd, 2.7), back: bays(w, 1, 1.2, a + 0.9, o.rnd, 3), left: bays(d, 1, 1.2, a + 0.9, o.rnd, 3.4), right: bays(d, 1, 1.2, a + 0.9, o.rnd, 3.4) }, { ...o, sill: wood }); }
    const rise = w * 0.5 * 0.46;
    gableEnds(M, w, d, y1, rise, wood, { ...o, sill: wood }, 'z', rise > 2.1 ? { w: 1.1, h: 0.95 } : null); gable(M, w, d, y1, rise, 1.35, 1.0, o, 'z');
    if (n > 1) balcony(M, w, d, g, wood, o);
    if (o.near) for (const s of [-1, 1]) M.beam([s * (w / 2 + 0.75), y1 - 0.05, d / 2 + 1.1], [s * (w / 2 - 0.05), y1 - 1.1, d / 2 + 0.05], 0.08, wood, 5);
    chimney(M, w * 0.18, -d * 0.2, y1 + rise * 0.4, y1 + rise + 0.7, o);
    if (o.near && o.rnd() < 0.5) logs(M, -w / 2 - 0.45, 0, Math.min(5, d * 0.6), o);
    return y1 + rise;
  },
  cottage(M, b, o) {
    const { w, d } = b, y1 = 2.75, m = o.rnd() < 0.5 ? mat('siding', pick([[2.2, 2, 1.7], [1.3, 1.05, 0.8], [1.2, 1.6, 1.7]], o.rnd)) : o.rnd() < 0.5 ? o.plaster : mat('slab', [1.1, 1.05, 1]), door = w * 0.5;
    if (o.rnd() < 0.6) { o.roof = mat(o.rnd() < 0.5 ? 'sheet' : 'iron', o.rnd() < 0.5 ? pick(METAL, o.rnd) : [1, 1, 1], 1, 0.3); o.ridge = o.roof; }
    body(M, w, d, -DROP, 0.4, mat('stone', [0.85, 0.83, 0.8]), {}, o);
    body(M, w, d, 0.4, y1, m, { front: [{ kind: 'door', u: door, w: 1, h: 2.05, y: 0.42, tint: pick(SHUT, o.rnd) }, ...bays(w, 1.05, 1.2, 1.15, o.rnd, 2.6).filter(h => Math.abs(h.u - door) > 1.2)], back: bays(w, 0.9, 1.1, 1.2, o.rnd, 3), left: bays(d, 0.9, 1.1, 1.2, o.rnd, 3.2), right: bays(d, 0.9, 1.1, 1.2, o.rnd, 3.2) }, o);
    const rise = d * 0.5 * (0.55 + 0.35 * o.rnd());
    gableEnds(M, w, d, y1, rise, m, o); gable(M, w, d, y1, rise, 0.35, 0.45, o);
    const pw = Math.min(w * 0.6, 4.6), wood = mat('board', [1.3, 1.15, 0.95]);
    M.box(0, -0.6, d / 2 + 1, pw, 0.98, 2, wood, { skip: 'ub' }); M.quad([-pw / 2 - 0.2, 2.35, d / 2 + 2.2], [pw / 2 + 0.2, 2.35, d / 2 + 2.2], [pw / 2 + 0.2, 2.95, d / 2 - 0.2], [-pw / 2 - 0.2, 2.95, d / 2 - 0.2], o.roof); M.quad([pw / 2 + 0.2, 2.3, d / 2 + 2.2], [-pw / 2 - 0.2, 2.3, d / 2 + 2.2], [-pw / 2 - 0.2, 2.9, d / 2 - 0.2], [pw / 2 + 0.2, 2.9, d / 2 - 0.2], { ...o.under, ao: 0.5 });
    if (o.near) { for (const s of [-1, 1]) { M.box(s * (pw / 2 - 0.08), 0.38, d / 2 + 1.92, 0.12, 1.98, 0.12, wood, { skip: 'u' }); rail(M, [s * (pw / 2 - 0.08), 0.38, d / 2 + 0.05], [s * (pw / 2 - 0.08), 0.38, d / 2 + 1.9], wood); } steps(M, 0, d / 2 + 2, 1.2, 0.38, o); }
    chimney(M, w * 0.3, 0, y1 + rise * 0.7, y1 + rise + 0.75, o);
    return y1 + rise;
  },
  block(M, b, o) {
    const { w, d, n } = b, y1 = n * 2.8 + 0.6, m = mat('plaster', pick([[0.72, 0.68, 0.6], [0.62, 0.64, 0.64], [0.75, 0.62, 0.48]], o.rnd)), c = mat('concrete', [1.1, 1.1, 1.08]);
    o.shut = null; o.band = null; o.trim = [0.85, 0.85, 0.82];
    body(M, w, d, -DROP, 0.6, c, {}, o);
    for (let f = 0; f < n; f++) { const a = 0.6 + f * 2.8, q = bays(w, 1.5, 1.4, a + 0.8, o.rnd, 3.1); body(M, w, d, a, a + 2.8, m, { front: f ? q : q.filter((_, i) => i % 4 !== 1).concat([]), back: bays(w, 1.2, 1.4, a + 0.8, o.rnd, 2.9), left: bays(d, 0.8, 1.3, a + 0.8, o.rnd, 6), right: bays(d, 0.8, 1.3, a + 0.8, o.rnd, 6) }, o);
      if (f) for (let i = 0; i < q.length; i += 3) { const x = q[i].u - w / 2 + 1.5; M.box(x, a - 0.08, d / 2 + 0.6, 3.6, 0.14, 1.2, c); M.box(x, a + 0.06, d / 2 + 1.17, 3.6, 0.95, 0.06, mat('sheet', [0.5, 0.52, 0.5], 1, 0.2)); for (const s of [-1, 1]) M.box(x + s * 1.77, a + 0.06, d / 2 + 0.6, 0.06, 0.95, 1.2, mat('sheet', [0.5, 0.52, 0.5], 1, 0.2)); } }
    M.box(0, y1, 0, w + 0.3, 0.5, d + 0.3, c, { skip: 'u' }); M.box(-w * 0.2, y1 + 0.5, 0, 4, 2, 4, c, { skip: 'u' });
    return y1 + 0.5;
  },
  barn(M, b, o) {
    const { w, d } = b, y1 = 4.2, m = mat('board', pick([[1.2, 1.05, 0.9], [0.95, 0.85, 0.75], [1.1, 0.45, 0.32]], o.rnd)), roof = o.rnd() < 0.55 ? mat('iron') : mat('worn', [0.9, 0.85, 0.82]);
    o.roof = roof; o.ridge = roof; o.gutter = null;
    body(M, w, d, -DROP, 0.9, mat('stone', [0.88, 0.86, 0.82]), {}, o);
    const gate = { kind: 'gate', u: w * 0.5, w: 3.6, h: 3.1, y: 0.92, tint: m.tint.map(v => v * 0.75), skin: 'board' };
    body(M, w, d, 0.9, y1, m, { front: [gate, { kind: 'win', u: w * 0.15, w: 0.8, h: 0.7, y: 2.1 }, { kind: 'win', u: w * 0.85, w: 0.8, h: 0.7, y: 2.1 }], back: bays(w, 0.8, 0.6, 2.4, o.rnd, 4.5) }, { ...o, shut: null, band: null, sill: m });
    const rise = d * 0.5 * 0.85;
    gableEnds(M, w, d, y1, rise, m, { ...o, sill: m, band: null }, 'x', { w: 1.2, h: 1.3 }); gable(M, w, d, y1, rise, 0.5, 0.6, o);
    M.box(0, -DROP, d / 2 + 1.3, 4, DROP + 0.7, 2.6, mat('concrete', [0.8, 0.78, 0.72]), { skip: 'ub' });
    return y1 + rise;
  },
  shed(M, b, o) {
    const { w, d } = b, m = mat('board', [1.1, 1, 0.9]);
    o.roof = o.rnd() < 0.5 ? mat('iron') : mat('shingle', [0.8, 0.78, 0.74]); o.ridge = o.roof; o.gutter = null;
    body(M, w, d, -DROP, 2.3, m, { front: [{ kind: 'gate', u: w * 0.4, w: 1.5, h: 1.95, y: 0.05, tint: [0.8, 0.7, 0.6], skin: 'board' }], left: [{ kind: 'win', u: d / 2, w: 0.7, h: 0.6, y: 1.2 }] }, { ...o, shut: null, band: null, sill: m });
    gableEnds(M, w, d, 2.3, d * 0.32, m, o); gable(M, w, d, 2.3, d * 0.32, 0.3, 0.35, o);
    return 2.3 + d * 0.32;
  },
};

function balcony(M, w, d, y, wood, o) {
  const p = 1.25, z = d / 2;
  M.box(0, y - 0.05, z + p / 2, w + 0.1, 0.16, p, wood);
  M.box(0, y + 0.2, z + p - 0.04, w + 0.1, 0.72, 0.05, wood);
  if (!o.near) return;
  rail(M, [-w / 2, y + 0.95, z + p - 0.04], [w / 2, y + 0.95, z + p - 0.04], wood, true);
  for (const s of [-1, 1]) { M.box(s * (w / 2 + 0.02), y + 0.2, z + p / 2, 0.05, 0.72, p, wood); M.beam([s * (w / 2 - 0.2), y - 0.05, z + p - 0.1], [s * (w / 2 - 0.2), y - 0.95, z + 0.05], 0.07, wood, 5); }
  if (o.rnd() < 0.7) M.box(0, y + 0.86, z + p + 0.08, w * 0.86, 0.2, 0.2, { skin: SKIN.hedge, tint: pick([[0.7, 0.07, 0.09], [0.75, 0.2, 0.3], [0.62, 0.1, 0.05]], o.rnd), ao: 1, a: 4 });
}

function rail(M, a, b, m, flat = false) {
  if (flat) { M.beam(a, b, 0.055, m, 5); return; }
  M.beam([a[0], a[1] + 0.95, a[2]], [b[0], b[1] + 0.95, b[2]], 0.045, m, 5); M.beam([a[0], a[1] + 0.5, a[2]], [b[0], b[1] + 0.5, b[2]], 0.035, m, 4);
}

function dormer(M, x, z, y, k, o) {
  const w = 1.5, h = 1.35, dep = h / k + 0.35, m = o.plaster;
  M.quad([x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z], pane(w, h, o.trim, o.rnd()), [0, 0, w, h]);
  for (const s of [-1, 1]) M.quad(...(s > 0 ? [[x + w / 2, y, z], [x + w / 2, y + h, z - dep], [x + w / 2, y + h, z - dep], [x + w / 2, y + h, z]] : [[x - w / 2, y, z], [x - w / 2, y + h, z], [x - w / 2, y + h, z - dep], [x - w / 2, y + h, z - dep]]), m);
  const e = 0.18, r = 0.5, q = dep + r / k;
  M.quad([x + w / 2 + e, y + h - 0.05, z + e], [x + w / 2 + e, y + h - 0.05, z - dep], [x, y + h + r, z - q], [x, y + h + r, z + e], o.roof); M.quad([x - w / 2 - e, y + h - 0.05, z - dep], [x - w / 2 - e, y + h - 0.05, z + e], [x, y + h + r, z + e], [x, y + h + r, z - q], o.roof);
  M.tri([x - w / 2 - e, y + h - 0.05, z + e * 0.5], [x + w / 2 + e, y + h - 0.05, z + e * 0.5], [x, y + h + r, z + e * 0.5], m);
}

function logs(M, x, z, L, o) {
  const m = mat('board', [1.7, 1.4, 1.05]);
  for (let r = 0; r < 5; r++) for (let k = 0; k < Math.floor(L / 0.24); k++) { const zz = z - L / 2 + k * 0.24 + (r & 1) * 0.12; M.quad([x - 0.25, r * 0.21 + 0.02, zz], [x - 0.25, r * 0.21 + 0.02, zz + 0.2], [x - 0.25, r * 0.21 + 0.22, zz + 0.2], [x - 0.25, r * 0.21 + 0.22, zz], { ...m, ao: 0.6 + 0.4 * o.rnd() }); }
  M.box(x, 1.06, z, 0.55, 0.05, L + 0.2, o.roof);
}

export function buildHouse(M, b, near) {
  const o = look(b, near), f = BUILD[b.type];
  M.at(b.x, b.y, b.z, b.yaw);
  return (f || BUILD.house)(M, b, o);
}
export const HOUSES = new Set(Object.keys(BUILD));
export { body, bays, gable, gableEnds, hipped, steps, look, chimney, pane, wall, DROP };
