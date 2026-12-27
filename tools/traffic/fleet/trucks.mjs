import { M } from './mats.mjs';
import { detail, spec } from './cars.mjs';
import { bar, spline, lerp, smooth, Mesh, solid, box, ball, rod, any, slab, lathe } from './shell.mjs';

const face = (id, z, o) => spec(id, {
  side: [[z + 0.08, 0.42], [z + 0.02, 0.5], [z, 0.8], [z + 0.012, 1.25], [z + 0.09, 1.6], [z + 0.25, 2.08], [z + 0.44, 2.46], [z + 0.62, 2.66], [z + 0.95, 2.755], [z + 1.6, 2.74], [z + 1.82, 2.62], [z + 1.86, 2.3], [z + 1.86, 1.2], [z + 1.84, 0.6], [z + 1.8, 0.45], [z + 1.0, 0.42]],
  W: [[z, 1.17], [z + 0.8, 1.215], [z + 1.9, 1.225]], nose: [[0, 0], [0.5, 0.018], [0.8, 0.07], [1.0, 0.15], [1.15, 0.27], [1.3, 0.45]], tail: [[0, 0], [1.3, 0]], qmax: 1.3,
  inset: [[0.4, 0.05], [0.5, 0.015], [0.65, 0], [1.4, 0], [1.6, 0.008], [2.0, 0.045], [2.4, 0.095], [2.7, 0.16]], crown: 0.02, k: 0.1, kc: 0.13, flare: 0.012, gapR: 0.09, crease: [[1.5, 0, 0.012, 0.012, z + 0.2, z + 1.8]],
  h: 0.03, floor: 0.36, cf: z + 0.85, cr: z + 1.2, belt: 1.55, cowl: 1.6, cowlZ: z + 0.05, wsz: z + 0.4, archMat: M.plastic, axlesZ: [o.fa],
  dlo: [[z + 0.42, 1.66, 1], [z + 0.52, 1.98], [z + 0.68, 2.28], [z + 0.86, 2.42], [z + 1.25, 2.45], [z + 1.42, 2.4], [z + 1.45, 1.7], [z + 1.4, 1.62, 1], [z + 0.9, 1.56]], frame: M.rubber, frameW: 0.014, doorTop: [z + 0.5, z + 1.5, 0.05], pillars: [],
  screen: [[0, 1.63], [0.6, 1.625], [0.98, 1.615], [1.04, 1.64], [1.01, 1.95], [0.95, 2.3], [0.88, 2.42], [0.5, 2.455], [0, 2.46]],
  trimLow: () => 0.62,
  seams: [[[z + 0.36, 1.6], [z + 0.38, 1.2], [z + 0.52, 0.98], [z + 0.7, 0.9]], [[z + 1.5, 0.85], [z + 1.51, 2.45]], [[z + 0.04, 1.02], [z + 0.3, 1.02], [z + 0.44, 1.03]]],
  handles: [[z + 1.36, 1.38, 0.09, M.plastic]], mirror: null, plates: [0.5, 0], wipers: [[-0.75, -0.05, 1.62, 1.66], [-0.05, 0.7, 1.62, 1.66]],
  lining: [z + 0.02, z + 1.9, 1.0, 0.05], cabin: { y: 1.42, rows: [z + 1.12], dash: z + 0.5, dashY: 1.66, wide: 1.02, x: 0.62, wheelTilt: 0.75 },
  ...o,
});

const mirrors = (X, z) => { for (const s of [-1, 1]) { X.whole.add(solid(box(s * 1.42, 1.98, z + 0.3, 0.11, 0.24, 0.07, 0.05), [s * 1.42 - 0.16, 1.7, z + 0.18], [s * 1.42 + 0.16, 2.26, z + 0.42], 0.03, M.plastic)); X.whole.add(slab(s * 1.42, 1.98, z + 0.375, 0.09, 0.21, 0.004, M.mirror, 0.003)); X.whole.add(solid(box(s * 1.42, 1.64, z + 0.3, 0.1, 0.08, 0.07, 0.05), [s * 1.42 - 0.14, 1.52, z + 0.2], [s * 1.42 + 0.14, 1.76, z + 0.4], 0.03, M.plastic)); X.whole.add(slab(s * 1.42, 1.64, z + 0.375, 0.08, 0.06, 0.004, M.mirror, 0.003)); for (const y of [2.26, 1.6]) X.whole.add(bar([[s * 1.1, y, z + 0.42], [s * 1.3, y + 0.02, z + 0.34], [s * 1.42, y - 0.04, z + 0.3]], 0.018, M.plastic, 6)); } };
const chassis = (X, z0, z1, K, axles) => {
  const w = X.whole;
  for (const s of [-1, 1]) { w.add(slab(s * 0.42, 0.86, (z0 + z1) / 2, 0.04, 0.12, (z1 - z0) / 2, M.under, 0.01)); }
  for (let z = z0 + 0.4; z < z1; z += 1.1) w.add(slab(0, 0.86, z, 0.4, 0.08, 0.04, M.under, 0.01));
  for (const a of axles) { w.add(bar([[-K.track / 2, K.R, a], [0, K.R, a], [K.track / 2, K.R, a]], 0.075, M.under, 8)); w.add(solid(ball(0, K.R, a, 0.22, 0.2, 0.22), [-0.25, K.R - 0.24, a - 0.25], [0.25, K.R + 0.24, a + 0.25], 0.06, M.under)); }
};
const guards = (X, axles, K, dual = 0.31) => { for (const a of axles) for (const s of [-1, 1]) { const o = new Mesh(), R = K.R + 0.1, P = Array.from({ length: 15 }, (_, i) => { const q = Math.PI * (0.06 + 0.88 * i / 14); return [a - Math.cos(q) * R, K.R + Math.sin(q) * R]; }), x = s * (K.track / 2 - 0.12), put = (d, up) => { const ids = P.map(([z, y]) => { const n = [0, (y - K.R) / R * up, (z - a) / R * up], e = up > 0 ? 0.012 : 0; return [o.vert([x - dual, y + e, z], n), o.vert([x + dual, y + e, z], [...n])]; }); for (let i = 0; i < 14; i++) { const [p, q] = [ids[i], ids[i + 1]]; if (up > 0) o.quad(p[0], q[0], q[1], p[1], M.plastic); else o.quad(p[1], q[1], q[0], p[0], M.plastic); } }; put(0, 1); put(0, -1); X.whole.add(o); } };
const flaps = (X, z, K) => { for (const s of [-1, 1]) X.whole.add(slab(s * (K.track / 2 - 0.1), 0.42, z, 0.3, 0.27, 0.006, M.rubber, 0.004)); };
const tailbar = (X, z, y = 0.72) => {
  const w = X.whole;
  w.add(slab(0, y - 0.18, z - 0.02, 1.18, 0.05, 0.05, M.under, 0.01));
  for (const s of [-1, 1]) {
    w.add(slab(s * 0.95, y, z, 0.24, 0.075, 0.035, M.plastic, 0.012));
    [[1.1, M.amber, 0.06], [0.97, M.red, 0.06], [0.84, M.red, 0.055], [0.75, M.white, 0.03]].forEach(([x, m, h]) => w.add(slab(s * x, y, z + 0.034, h, 0.058, 0.008, m, 0.006)));
    w.add(slab(s * 0.6, y - 0.18, z + 0.034, 0.05, 0.03, 0.005, M.reflex, 0.003));
  }
  w.add(slab(0, y, z + 0.02, 0.26, 0.056, 0.006, M.plate, 0.003));
};
const sideRails = (X, z0, z1) => { for (const s of [-1, 1]) for (const y of [0.5, 0.78]) X.whole.add(slab(s * 1.17, y, (z0 + z1) / 2, 0.015, 0.055, (z1 - z0) / 2, M.trim, 0.008)); for (const s of [-1, 1]) for (const z of [z0 + 0.2, z1 - 0.2]) X.whole.add(slab(s * 1.13, 0.75, z, 0.025, 0.3, 0.03, M.under, 0.01)); };
const tank = (X, x, z, l, r = 0.29) => { const m = lathe([[-l, 0.001], [-l, r * 0.8], [-l + 0.03, r], [l - 0.03, r], [l, r * 0.8], [l, 0.001]], 22, M.steelrim); X.whole.add(m, p => [x + p[2], 0.66 + p[1], z + p[0]], n => [n[2], n[1], n[0]], true); for (const d of [-0.6, 0.6]) X.whole.add(lathe([[-0.025, r + 0.006, 1], [0.025, r + 0.006, 1]], 22, M.under), p => [x + p[2], 0.66 + p[1], z + p[0] + d * l], n => [n[2], n[1], n[0]], true); };
const visor = (X, z) => { const P = Array.from({ length: 11 }, (_, i) => { const t = (i / 10) * 2 - 1; return [t * 0.98, 2.56 - 0.02 * t * t, z + 0.36 + 0.13 * t * t]; }); X.whole.add(bar(P, 0.045, M.tint === undefined ? M.gloss : M.gloss, 6, 1.6)); };

const LAMP = (u, y, w = 0.17, h = 0.1) => ({ o: [[u - w, y - h, 1], [u - w, y + h * 0.8], [u, y + h], [u + w, y + h * 0.9, 1], [u + w, y - h * 0.8], [u, y - h]], deep: 0.08, wall: M.gloss, floor: M.trim, eyes: [[u - w * 0.45, y, h * 0.72, M.low], [u + w * 0.4, y, h * 0.66, M.high]], strips: [{ p: [[u - w * 0.9, y - h * 0.86], [u, y - h * 0.88], [u + w * 0.85, y - h * 0.7]], r: 0.008 }, { p: [[u + w * 0.82, y - h * 0.3], [u + w * 0.86, y + h * 0.6]], r: 0.016, m: M.amber }] });

export const lorry = () => { const z = -3.45, s = face('lorry', z, { fa: -2.1,
  grilles: [{ o: [[-0.78, 1.06], [-0.8, 1.4], [-0.7, 1.46], [0, 1.47], [0.7, 1.46], [0.8, 1.4], [0.78, 1.06], [0, 1.05]], slats: [1.1, 1.17, 1.24, 1.31, 1.38], r: 0.018, squash: 0.7, deep: 0.05, slatMat: M.plastic, sink: 0.01 }, { o: [[-0.5, 0.6], [-0.48, 0.8], [0.48, 0.8], [0.5, 0.6]], slats: [0.64, 0.69, 0.74], r: 0.012, deep: 0.05, slatMat: M.plastic }], lamps: [LAMP(0.82, 0.78)] });
  s.more = X => {
    const K = s, w = X.whole, x = 1.22, z0 = -1.42, z1 = 4.2, y0 = 1.06, y1 = 3.3, zc = (z0 + z1) / 2, zh = (z1 - z0) / 2;
    mirrors(X, z); visor(X, z); chassis(X, -2.9, 4.1, K, [-2.1, 2.1]); guards(X, [2.1], K); flaps(X, 2.1 + 0.72, K); tailbar(X, 4.16); sideRails(X, -0.7, 1.4); tank(X, -0.86, -0.9, 0.36);
    w.add(slab(0.85, 0.66, -0.95, 0.27, 0.25, 0.3, M.under, 0.03));
    w.add(slab(0, (y0 + y1) / 2 + 0.02, zc, x, (y1 - y0) / 2 - 0.03, zh, M.board, 0.01));
    for (const s of [-1, 1]) { w.add(slab(s * x, y1 - 0.05, zc, 0.03, 0.06, zh + 0.02, M.trim, 0.018)); w.add(slab(s * x, y0 + 0.05, zc, 0.025, 0.07, zh + 0.015, M.trim, 0.012)); for (const q of [z0, z1]) w.add(slab(s * (x - 0.01), (y0 + y1) / 2, q, 0.035, (y1 - y0) / 2, 0.035, M.trim, 0.016)); for (let i = 1; i < 6; i++) w.add(slab(s * (x + 0.001), (y0 + y1) / 2, lerp(z0, z1, i / 6), 0.004, (y1 - y0) / 2 - 0.1, 0.02, M.trim, 0.003)); for (let i = 0; i < 4; i++) w.add(slab(s * (x + 0.02), y0 + 0.05, lerp(z0 + 0.4, z1 - 0.4, i / 3), 0.012, 0.022, 0.045, M.amber, 0.008)); }
    w.add(slab(0, y1 - 0.04, z1, x, 0.06, 0.035, M.trim, 0.016)); w.add(slab(0, y0 + 0.03, z1, x, 0.07, 0.04, M.trim, 0.016)); w.add(slab(0, y1 - 0.04, z0, x, 0.06, 0.035, M.trim, 0.016));
    w.add(slab(0, (y0 + y1) / 2, z1 + 0.004, 0.006, (y1 - y0) / 2 - 0.1, 0.004, M.gap, 0.002));
    for (const s of [-1, 1]) { for (const q of [0.22, 0.72]) { w.add(bar([[s * q, y0 + 0.12, z1 + 0.035], [s * q, y1 - 0.12, z1 + 0.035]], 0.014, M.steelrim, 8)); for (const y of [y0 + 0.16, 1.75, 2.6, y1 - 0.16]) w.add(slab(s * q, y, z1 + 0.02, 0.035, 0.03, 0.02, M.steelrim, 0.008)); w.add(bar([[s * q, 1.62, z1 + 0.06], [s * (q - 0.3 * (q > 0.5 ? 1 : 0.55)), 1.62, z1 + 0.06]], 0.012, M.steelrim, 6)); } for (const y of [1.3, 2.2, 3.05]) w.add(slab(s * (x - 0.06), y, z1 + 0.03, 0.07, 0.035, 0.014, M.steelrim, 0.008)); w.add(slab(s * (x - 0.12), y1 - 0.04, z1 + 0.035, 0.045, 0.02, 0.01, M.red, 0.006)); }
    w.add(solid((a, b, c) => Math.max(box(0, 2.9, z + 1.25, 0.98, 0.42, 0.62, 0.12)(a, b, c), (b - 2.72 - (c - z - 0.62) * 0.55) * 0.87), [-1.05, 2.6, z + 0.55], [1.05, 3.4, z + 1.95], 0.05, M.paint));
  };
  return detail(s); };

const rnd = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
export const timber = () => { const z = -4.075, s = face('timber', z, { fa: -2.625,
  grilles: [{ o: [[-0.62, 0.92], [-0.7, 1.42], [-0.6, 1.5], [0, 1.51], [0.6, 1.5], [0.7, 1.42], [0.62, 0.92], [0, 0.9]], frame: 0.025, frameMat: M.trim, slats: [0.98, 1.06, 1.14, 1.22, 1.3, 1.38, 1.45], r: 0.02, squash: 0.65, deep: 0.05, slatMat: M.trim, sink: 0.01 }], lamps: [LAMP(0.86, 0.74, 0.16, 0.095)] });
  s.more = X => {
    const K = s, w = X.whole, ax = [1.95, 3.3], z0 = -1.95, z1 = 5.2, bed = 1.2, R = rnd(77);
    mirrors(X, z); visor(X, z); chassis(X, -3.4, 5.15, K, [-2.625, ...ax]); guards(X, ax, K); flaps(X, 3.3 + 0.75, K); tailbar(X, 5.2); sideRails(X, -1.0, 1.15); tank(X, 0.86, -1.1, 0.42); w.add(slab(-0.85, 0.66, -1.2, 0.27, 0.25, 0.35, M.under, 0.03));
    w.add(bar([[1.02, 0.9, z + 1.98], [1.02, 2.95, z + 1.98]], 0.06, M.steelrim, 12)); w.add(slab(1.02, 1.7, z + 1.98, 0.09, 0.55, 0.09, M.trim, 0.05));
    w.add(slab(0, 2.05, z0 + 0.02, 1.18, 0.05, 0.05, M.under, 0.02)); for (let i = -5; i <= 5; i++) w.add(slab(i * 0.23, 2.05, z0 + 0.02, 0.018, 0.95, 0.03, M.under, 0.01)); w.add(slab(0, 3.0, z0 + 0.02, 1.18, 0.04, 0.05, M.under, 0.02));
    for (const q of [-1.45, 0.35, 2.6, 4.4]) { w.add(slab(0, bed - 0.09, q, 1.2, 0.09, 0.09, M.under, 0.02)); for (const s of [-1, 1]) w.add(slab(s * 1.2, 2.15, q, 0.045, 1.05, 0.06, M.sheet, 0.015)); }
    const rows = 7, logs = [];
    let y = bed;
    for (let r = 0; r < rows; r++) { let x = -1.12, top = 0; while (x < 1.02) { const d = 0.24 + 0.13 * R(); if (x + d > 1.14) break; logs.push([x + d / 2, y + d / 2 - 0.02 * R(), d / 2, r, x < -1 || x + d > 1]); top += d; x += d + 0.004; } y += 0.262; }
    for (const [x, yy, r, row, edge] of logs) {
      const a = z0 + 0.12 + 0.3 * R(), b = z1 - 0.55 + 0.6 * R(), bow = (R() - 0.5) * 0.05, rise = (R() - 0.5) * 0.03, seen = edge || row === rows - 1, n = seen ? 11 : 7, st = seen ? 5 : 2, flip = R() > 0.5, k0 = flip ? 0.86 : 1, k1 = flip ? 1 : 0.86;
      w.add(bar(Array.from({ length: st + 1 }, (_, i) => { const t = i / st, m = Math.sin(Math.PI * t); return [x + bow * m, yy + rise * m + (seen ? (R() - 0.5) * 0.008 : 0), lerp(a, b, t)]; }), t => r * lerp(k0, k1, t), M.bark, n, 1, false));
      for (const [q, d, k] of [[a, -1, k0], [b, 1, k1]]) { const m = new Mesh(), c = m.vert([x, yy, q], [0, 0, d]), ring = Array.from({ length: n }, (_, j) => m.vert([x + Math.cos(2 * Math.PI * j / n) * r * k * 0.99, yy + Math.sin(2 * Math.PI * j / n) * r * k * 0.99, q], [0, 0, d])); for (let j = 0; j < n; j++) { const e = (j + 1) % n; if (d > 0) m.tri(c, ring[j], ring[e], M.wood); else m.tri(c, ring[e], ring[j], M.wood); } w.add(m); }
    }
    const yt = y + 0.05;
    for (const q of [-0.6, 1.5, 3.6]) w.add(bar([[-1.17, bed, q], [-1.16, yt - 0.3, q], [-0.95, yt + 0.02, q], [0, yt + 0.06, q], [0.95, yt + 0.02, q], [1.16, yt - 0.3, q], [1.17, bed, q]], 0.012, M.amber, 4, 1, false));
  };
  return detail(s); };

export const coach = () => { const f = -5.5, r = 6.1, s = spec('coach', {
  side: [[f + 0.12, 0.34], [f + 0.03, 0.45], [f, 0.8], [f + 0.02, 1.2], [f + 0.1, 1.7], [f + 0.28, 2.4], [f + 0.48, 2.95], [f + 0.75, 3.2], [f + 1.25, 3.32], [0, 3.36], [r - 0.7, 3.34], [r - 0.25, 3.22], [r - 0.1, 2.95], [r - 0.04, 2.2], [r, 1.3], [r - 0.02, 0.62], [r - 0.1, 0.44], [r - 0.5, 0.36], [0, 0.33]],
  W: [[f, 1.2], [f + 0.8, 1.265], [f + 1.8, 1.275], [r - 1, 1.275], [r, 1.255]], nose: [[0, 0], [0.5, 0.03], [0.8, 0.1], [1.0, 0.19], [1.15, 0.31], [1.3, 0.5]], tail: [[0, 0], [0.6, 0.01], [1.0, 0.05], [1.3, 0.15]], qmax: 1.3,
  inset: [[0.33, 0.07], [0.45, 0.02], [0.6, 0], [1.4, 0], [1.9, 0.01], [2.6, 0.045], [3.0, 0.085], [3.2, 0.13], [3.36, 0.2]], crown: 0.035, k: 0.16, kc: 0.2, flare: 0.006, gapR: 0.085, archMat: M.plastic, h: 0.045, floor: 0.28, cf: f + 1.1, cr: r - 1.1, belt: 1.55, cowl: 1.3, cowlZ: f, wsz: f + 0.45, crease: [[1.38, 0, 0.012, 0.014, f + 0.8, r - 0.3]],
  dlo: [[f + 0.75, 1.62, 1], [f + 0.95, 2.3], [f + 1.1, 2.72], [f + 1.35, 2.84], [r - 0.7, 2.84, 1], [r - 0.45, 2.6], [r - 0.5, 1.75], [r - 0.75, 1.6, 1], [0, 1.58]], pane: M.tint, pillars: [-3.95, -2.35, -0.75, 0.85, 2.45, 4.05].map(z => [[[z, 1.5], [z, 2.9]], 0.05]),
  screen: [[0, 1.22], [0.7, 1.21], [1.1, 1.24], [1.16, 1.4], [1.13, 2.2], [1.07, 2.8], [0.98, 2.93], [0.5, 2.98], [0, 2.99]], back: [[0, 1.95], [0.8, 1.95], [0.98, 2.0], [0.98, 2.6], [0.9, 2.75], [0, 2.8]], rsz: r - 0.3,
  trimLow: () => 0.4, grilles: [{ o: [[-0.6, 0.5], [-0.62, 0.72], [0, 0.74], [0.62, 0.72], [0.6, 0.5], [0, 0.49]], slats: [0.54, 0.6, 0.66], r: 0.014, squash: 0.7, deep: 0.06, slatMat: M.plastic }],
  lamps: [{ ...LAMP(1.0, 0.86, 0.24, 0.11) }],
  tails: [{ o: [[1.0, 0.8, 1], [1.02, 1.5, 1], [1.2, 1.5, 1], [1.24, 1.15], [1.2, 0.8, 1]], parts: [{ o: [[1.0, 1.28, 1], [1.0, 1.42, 1], [1.24, 1.42, 1], [1.24, 1.28, 1]], m: M.amber }, { o: [[1.0, 0.84, 1], [1.0, 0.95, 1], [1.24, 0.95, 1], [1.24, 0.84, 1]], m: M.white }] }],
  seams: [...[-1.9, -0.6, 0.7, 2.0].map(z => [[z, 0.45], [z, 1.3]]), [[-1.9, 1.3], [2.0, 1.3]], [[-1.9, 0.45], [2.0, 0.45]], [[4.05, 0.5], [4.05, 1.4], [5.5, 1.4], [5.5, 0.5]], [[-4.62, 0.4], [-4.6, 1.5]], [[-3.85, 0.45], [-3.85, 1.55]]],
  rearSeams: [[[0.75, 0.75], [0.75, 1.8], [0, 1.82]], [[0, 0.74], [0.75, 0.75]]], frontSeams: [[[0, 1.02], [0.7, 1.01], [1.1, 1.05]]], plates: [0.43, 0.6], wipers: [[-0.95, -0.02, 1.25, 1.42], [0.02, 0.98, 1.25, 1.42]], under: [0.4, -5.0, 5.7, 0.9],
  bits: [{ rear: 1, o: [[0.3, 1.0], [0.3, 1.2], [0.65, 1.2], [0.65, 1.0]], m: M.mesh }], lining: [f + 0.1, r - 0.1, 0.9, 0.06],
  more: X => {
    const w = X.whole, step = [];
    w.add(slab(0, 1.18, 0.4, 1.15, 0.03, 5.3, M.seat, 0.01)); w.add(slab(0, 0.95, f + 0.65, 1.0, 0.18, 0.28, M.seat, 0.08));
    for (let i = 0; i < 12; i++) for (const q of [-0.92, -0.48, 0.48, 0.92]) { const z = f + 1.95 + i * 0.77; w.add(slab(q, 1.48, z, 0.2, 0.06, 0.2, M.seat, 0.04)); w.add(slab(q, 1.88, z + 0.24, 0.19, 0.38, 0.05, M.sheet, 0.04)); }
    for (const s of [-1, 1]) w.add(slab(s * 0.95, 2.72, 0.5, 0.2, 0.09, 5.0, M.seat, 0.05));
    const d = X.driver, at = [-0.62, 0.86, f + 1.15]; w.add(d.seat.moved(...at)); w.add(d.man.moved(at[0], at[1] + 0.09, at[2] - 0.02));
    w.add(bar(Array.from({ length: 21 }, (_, i) => { const a = 2 * Math.PI * i / 20; return [at[0] + 0.22 * Math.cos(a), at[1] + 0.42 + 0.22 * Math.sin(a) * 0.55, at[2] - 0.32 - 0.22 * Math.sin(a) * -0.8 * -1]; }), 0.015, M.plastic, 6, 1, false));
    for (const s of [-1, 1]) { const P = spline([[s * 1.12, 3.02, f + 0.62], [s * 1.32, 3.0, f + 0.2], [s * 1.36, 2.8, f - 0.08], [s * 1.36, 2.62, f - 0.1]], 5); w.add(bar(P, 0.028, M.plastic, 8)); w.add(solid(box(s * 1.36, 2.4, f - 0.08, 0.11, 0.24, 0.06, 0.05), [s * 1.36 - 0.16, 2.1, f - 0.2], [s * 1.36 + 0.16, 2.7, f + 0.04], 0.035, M.plastic)); w.add(slab(s * 1.36, 2.4, f - 0.015, 0.09, 0.21, 0.004, M.mirror, 0.003)); for (let i = 0; i < 5; i++) w.add(slab(s * 1.285, 0.72, -2.0 + i * 1.6, 0.008, 0.02, 0.05, M.amber, 0.005)); }
    w.add(solid(box(0, 3.4, 1.0, 0.85, 0.1, 1.3, 0.08), [-0.95, 3.28, -0.4], [0.95, 3.55, 2.4], 0.06, M.paint));
  },
}); return detail(s); };
