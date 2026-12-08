import { makeSimplex2D, fbm, smoothstep, lerp } from '../../noise.js';
import { MAP_SIZE, CELL, N, SURF } from '../../terrain.js';

const HALF = MAP_SIZE / 2, NN = N + 1;
const ss = smoothstep, mix = lerp;
const TAN = d => Math.tan(d * Math.PI / 180);
const pl = (x, k) => {
  if (x <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (x <= k[i][0]) return mix(k[i - 1][1], k[i][1], ss(k[i - 1][0], k[i][0], x));
  return k[k.length - 1][1];
};
const plin = (x, k) => {
  if (x <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (x <= k[i][0]) return mix(k[i - 1][1], k[i][1], (x - k[i - 1][0]) / (k[i][0] - k[i - 1][0]));
  return k[k.length - 1][1];
};
const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
const bench = (g, n, k) => { if (g <= 0 || g >= 1) return g; const f = g * n, i = Math.floor(f), q = f - i; return mix(g, (i + ss(0.55, 1, q)) / n, k); };

export const AXIS = { x0: -112, z0: 34, ax: 0.9777, az: 0.2100 };
export const toLocal = (x, z) => { const dx = x - AXIS.x0, dz = z - AXIS.z0; return [dx * AXIS.ax + dz * AXIS.az, dx * AXIS.az - dz * AXIS.ax]; };
export const toWorld = (u, v) => [AXIS.x0 + u * AXIS.ax + v * AXIS.az, AXIS.z0 + u * AXIS.az - v * AXIS.ax];

export const OVERLOOK = { x: -10.5, z: 41, yaw: 1.66, h: 2.85 };
export const POND = { x: -107, z: -17, rx: 12.5, rz: 12, level: -6.0, depth: 1.25 };
export const SUMMIT = toWorld(30, -2.5);
export const BOX = { x0: -146, x1: 8, z0: -94, z1: 136 };
export const HAND_TREES = [
  [-8.5, 48, 8, 1.2, 0.0], [-83.6, 46.8, 2, 1.15, 2.4], [-79, 48.5, 3, 0.8, 4.8], [-74, -57, 3, 1.1, 0.9], [-81, -37, 2, 0.9, 3.3],
  [-84, -58, 2, 1.05, 5.7], [-92, -37.5, 3, 1, 1.8], [-95, -63, 2, 1.1, 4.2], [-101, -44, 3, 0.9, 0.3], [-104, -62, 2, 1, 2.7],
  [-112, -55, 3, 1.1, 5.1], [-114, -42, 2, 0.95, 1.3], [-63, -48, 3, 1, 3.7], [-117, -48, 3, 1, 6.1], [-82, -64, 3, 1, 2.2], [-131, -24, 2, 1, 4.6],
  [-112, -1, 4, 1, 0.7], [-100, 1, 4, 0.9, 3.1], [-86, -13, 4, 0.9, 5.5], [-82, -15, 4, 1, 1.6], [-77, -12, 4, 0.85, 4.0], [-92, -12, 4, 0.9, 0.1],
  [-118, 0, 4, 1, 2.5], [-115, 3, 4, 0.9, 4.9], [-14, 2, 4, 0.95, 1.0], [-14.5, 9, 4, 0.85, 3.4], [-30, 22, 4, 0.8, 5.8], [-20, -6, 4, 0.9, 1.9],
  [-30, -30, 8, 1, 4.3], [-52, -30, 4, 0.9, 0.5], [-24, -18, 8, 1, 2.9], [-30, -44, 6, 0.9, 5.3], [-58, -26, 1, 0.95, 1.4], [-60, 66, 6, 1, 3.8],
  [-74, 61, 7, 0.9, 6.2], [-44, 70, 6, 0.95, 2.3], [-88, 92, 8, 1, 4.7], [-52, 100, 8, 1.1, 0.8], [-90, 96, 6, 0.9, 3.2], [-34, 96, 6, 0.9, 5.6],
  [-104, 82, 2, 1, 1.7], [-131, 40, 2, 1, 4.1], [-104, 58, 3, 1, 0.2], [-62, 92, 2, 1, 2.6], [-38, 108, 2, 1, 5.0], [-20, 104, 4, 0.9, 1.1],
];
export function hollowPlaces(t) {
  const hv = t.hollow, lp = hv.tracks.loop, F = Object.fromEntries(hv.feat.map(f => [f.kind, f]));
  const onLoop = s => { const n = lp.n - 1, k = ((Math.round(s / lp.step) % n) + n) % n, b = (k + 4) % n; return { x: lp.xs[k], z: lp.zs[k], yaw: Math.atan2(-(lp.xs[b] - lp.xs[k]), -(lp.zs[b] - lp.zs[k])) }; };
  const local = (u, v, face) => { const [x, z] = toWorld(u, v); return { x, z, yaw: face }; };
  const up = Math.atan2(AXIS.az, -AXIS.ax);
  return [
    { name: 'Spawn', tag: 'The Hollow', title: 'The Overlook', desc: 'A flat spot by an oak above the steps, with the Hollow below.', x: OVERLOOK.x, z: OVERLOOK.z, yaw: OVERLOOK.yaw },
    { name: 'The steps', tag: 'The Hollow · loop', title: 'The steps', desc: 'Three rock steps down to the brook, the last one into the ford. Best at 40.', ...onLoop(F.steps.s0 - 8) },
    { name: 'The whoops', tag: 'The Hollow · loop', title: 'The whoops', desc: 'A long run of whoops along the north bank, with offset humps beside it.', ...onLoop(F.whoops.s0 - 10) },
    { name: 'The tabletops', tag: 'The Hollow · loop', title: 'The tabletops', desc: 'Two tabletops past the pond: one on the west straight, a bigger one on the climb.', ...onLoop(F.table.s0 - 15) },
    { name: 'The slabs', tag: 'The Hollow · loop', title: 'The slabs', desc: 'Two tilted sandstone slabs in a row, the second steeper, each ending in a drop.', ...onLoop(F.slabs.s0 - 8) },
    { name: 'The scarp', tag: 'The Hollow · ridge', title: 'The scarp', desc: 'Five ways up the ridge: sand, a rock slab, ledges, a washed-out gully and an easy ramp.', ...local(32, 33.5, up) },
    { name: 'The summit', tag: 'The Hollow · ridge', title: 'The summit', desc: 'The top of the ridge under the lone pine.', ...local(30, -1.4, Math.atan2(-AXIS.ax, -AXIS.az)) },
    { name: 'The whaleback', tag: 'The Hollow', title: 'The whaleback', desc: 'A smooth sandstone dome to crawl over, end to end or straight across.', ...local(31.5, 41.5, Math.atan2(-AXIS.ax, -AXIS.az)) },
    { name: 'The pond', tag: 'The Hollow', title: 'The pond', desc: 'A gravel beach on the pond at the bottom of the Hollow.', x: -136, z: -17, yaw: Math.atan2(-(POND.x + 136), -(POND.z + 17)) },
  ];
}

const HC = [[-14, 1.5], [-6, 2.6], [0, 4.0], [14, 8.8], [30, 13.5], [48, 12.0], [66, 9.5], [84, 6.6], [98, 4.4], [112, 3.2]];
const HS = [[-6, 1.5], [6, 2.2], [30, 3.8], [55, 4.2], [75, 3.8], [92, 3.4], [104, 3.2]];
const HF = [[-10, -5.6], [0, -5.6], [30, -4.1], [50, -2.7], [70, -0.9], [86, 0.5], [100, 2.2]];
const RU = [[0, 11], [14, 11], [24, 9], [53, 9], [54.5, 10], [62.5, 10], [64, 11], [90, 11], [100, 9]];
const WS = [[0, 7], [22, 6.5], [29, 5], [33, 5], [38, 6.5], [100, 7]];
const RL = [[1, 11.4], [16, 11.4], [18.5, 6], [22.5, 6], [25, 9.8], [34, 9.8], [36.5, 6.5], [38.5, 6.5], [41, 16], [50, 16], [52, 8.5], [53, 8.5], [55, 11.4], [62, 11.4], [64, 8.5], [66, 9.5], [86, 10], [100, 10]];
const DIP = [[-14, 6], [6, 9], [30, 10.5], [66, 9.5], [90, 7], [112, 5]];
export const CLIMBS = [
  { id: 'dune', name: 'The Dune', u0: 1, u1: 17, surf: 'sand' },
  { id: 'wall', name: 'The Wall', u0: 24.5, u1: 34.5, surf: 'rock' },
  { id: 'stair', name: 'The Stair', u0: 40.5, u1: 50.5, surf: 'rock' },
  { id: 'chute', name: 'The Chute', u0: 54.5, u1: 62.5, surf: 'dirt' },
  { id: 'ramp', name: 'East ramp', u0: 66, u1: 82, surf: 'dirt' },
];
const climbAt = u => CLIMBS.find(l => u >= l.u0 && u <= l.u1);
const chuteG = (() => { const n = 200, sh = t => Math.min(1, t / 0.12, (1 - t) / 0.35) * (t > 0.42 && t < 0.55 ? 1.15 : 1), c = [0]; for (let i = 1; i <= n; i++) c.push(c[i - 1] + sh((i - 0.5) / n)); return t => { const f = Math.max(0, Math.min(1, t)) * n, i = Math.min(n - 1, Math.floor(f)); return (c[i] + (c[i + 1] - c[i]) * (f - i)) / c[n]; }; })();
const stairG = t => { const n = 6, f = t * n, i = Math.min(n - 1, Math.floor(f)), q = f - i; return (i + (q < 0.8 ? q / 0.8 * 0.64 : 0.64 + (q - 0.8) / 0.2 * 0.36)) / n; };

function ridgeHeight(u, v, nz) {
  const hc = pl(u, HC), hs = pl(u, HS), hf = pl(u, HF), ru = pl(u, RU), ws = pl(u, WS), rl = plin(u, RL);
  if (v <= 0) {
    const pad = ss(9, 5, Math.hypot(u - 30, v + 2.5));
    const drop = TAN(pl(u, DIP)) * Math.max(0, -v - 1.5);
    return mix(hc - drop + 0.15 * nz, hc + 0.1, pad);
  }
  if (v < ru) {
    const t = v / ru, e0 = t * t * (3 - 2 * t) * 0.25 + t * 0.75, crag = ss(17, 22, u) * ss(58, 52, u);
    const e = mix(e0, bench(e0 + 0.03 * nz, 3, 0.75), crag);
    return mix(hc, hs, e) + 0.25 * nz * Math.sin(t * Math.PI) * (1 - 0.6 * crag);
  }
  const vs1 = ru + ws;
  if (v < vs1) return hs - 0.25 * (v - ru) / ws;
  const t = (v - vs1) / rl, lane = climbAt(u), top = hs - 0.25;
  if (lane && lane.id === 'ramp') {
    const f = Math.max(0, Math.min(1, (u - 66) / 14)), hb = mix(hf + 0.35, top, f), vb = vs1 + 2.8 + (1 - f) * 2.5, hw = 2.9;
    const dv = v - vb;
    if (Math.abs(dv) <= hw) return hb - dv * 0.03;
    if (dv < 0) return Math.min(top, hb + (-dv - hw) * TAN(40));
    return hb - (dv - hw) * TAN(34);
  }
  let g = t;
  if (lane && lane.id === 'stair') g = t <= 1 ? stairG(t) : t;
  if (lane && lane.id === 'chute') g = t <= 1 ? chuteG(t) : t;
  let h = top - (top - hf) * g;
  if (lane && lane.id === 'chute' && t > 0.05 && t < 0.95) {
    const uc = (lane.u0 + lane.u1) / 2, k = Math.floor(t * 5), sgn = k % 2 ? 1 : -1, ct = (k + 0.5) / 5;
    h -= 0.38 * Math.exp(-(((u - uc - sgn * 1.25) / 1.1) ** 2) - (((t - ct) * rl / 1.2) ** 2));
  }
  if (!lane) { const tb = bench(Math.min(1, t) + 0.04 * nz, 3, 0.8); h = top - (top - hf) * (t <= 1 ? tb : t) + 0.3 * nz * Math.sin(Math.min(1, t) * Math.PI); }
  return h;
}

export function spline(ctrl, closed = false, step = 0.5) {
  const n = ctrl.length, P = i => closed ? ctrl[((i % n) + n) % n] : ctrl[Math.max(0, Math.min(n - 1, i))];
  const raw = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const m = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.25));
    for (let k = 0; k < m; k++) {
      const t = k / m, t2 = t * t, t3 = t2 * t;
      const f = j => 0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3);
      raw.push([f(0), f(1)]);
    }
  }
  raw.push(closed ? raw[0] : ctrl[n - 1].slice(0, 2));
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const L = cum[cum.length - 1], m = Math.round(L / step), xs = new Float64Array(m + 1), zs = new Float64Array(m + 1);
  let j = 0;
  for (let k = 0; k <= m; k++) {
    const s = k / m * L;
    while (j < raw.length - 2 && cum[j + 1] < s) j++;
    const f = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
    xs[k] = mix(raw[j][0], raw[j + 1][0], f); zs[k] = mix(raw[j][1], raw[j + 1][1], f);
  }
  return { xs, zs, n: m + 1, length: L, step: L / m, closed };
}
const sOf = (sp, x, z) => { let bd = 1e18, bk = 0; for (let k = 0; k < sp.n; k++) { const d = (sp.xs[k] - x) ** 2 + (sp.zs[k] - z) ** 2; if (d < bd) { bd = d; bk = k; } } return bk * sp.step; };

const W33 = u => toWorld(u, -33);
const arc = (cx, cz, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + r * Math.cos(a), cz + r * Math.sin(a)]; });
const HD = Math.atan2(AXIS.az, AXIS.ax);
export const LOOP = [
  [-17.4, 60], [-17.9, 50], [-19.5, 40], [-21.6, 31], [-23.8, 21.5], [-26.3, 12], ...arc(-52.1, 16, 26, -0.257, -1.327, 6), [-55, -11.5],
  [-68, -15.5], [-81, -19.5], [-94, -24], [-106, -28.5], [-117, -28], [-124, -20], [-126, -7], [-125, 6], [-122, 18], [-119.5, 30],
  [-118, 41], ...arc(-102, 53.6, 16, Math.PI, Math.PI / 2 + HD, 6), W33(36), W33(60), ...arc(-32.5, 71.1, 14, Math.PI / 2 + HD, 0, 6),
];
export const TRACKS = {
  shelf: { w: 4.6, pts: [toWorld(84, 15.5), ...[78, 70, 60, 52, 40, 31, 22, 12, 5].map(u => toWorld(u, pl(u, RU) + pl(u, WS) * 0.5)), toWorld(-3, 8), [-120.3, 34]] },
  crest: { w: 4.2, pts: [[-118, 46.5], [-112.5, 43], toWorld(8, -2.6), ...[18, 30, 42, 54, 66, 78].map(u => toWorld(u, -1.2)), [-33, 57], [-28.5, 62.5], [-22.5, 65.5], [-18, 66.5]] },
  ford: { w: 4.6, pts: [[-66, -14.5], [-62, -4], [-56.5, 8], [-53.5, 14]] },
  grove: { w: 4.2, pts: [[-74, -17.5], [-70, -36], [-76, -50], [-88, -46.5], [-98, -56], [-108, -47], [-106, -37.5], [-102, -27]] },
  link: { w: 4.6, pts: [[-1.5, 45], [-6, 43.3], [-10.5, 41.2], [-14.5, 41.3], [-18.4, 42.6]] },
  beach: { w: 4.6, pts: [[-137, -12], [-132, -14.5], [-127.3, -16.8]] },
  north: { w: 4.6, pts: [[-41, -61], [-41, -48], [-43, -34], [-45, -9]] },
  south: { w: 4.6, pts: [[-130, 75], [-123.5, 70.5], [-117.5, 66]] },
};
export const BROOK = [[-19, 3], [-24, 3.6], [-29, 2.7], [-33.5, 8], ...[[69, 33.5], [63, 32.5], [56, 33], [48, 34], [40, 36.5], [31, 37.8], [22, 39.8], [13, 41], [6, 43.5], [1.5, 46]].map(([u, v]) => toWorld(u, v))];
const BROOK_W = [[0, 1.2], [10, 1.6], [16, 2.0], [30, 2.4], [40, 2.8], [70, 3.2], [90, 4.0], [100, 6.0]];

export const FEATURES = {
  steps: { at: [-16.2, 58], top: 3.8, face: 47, ford: 7, seq: [{ tread: 2.5, drop: 0.5, land: 9, ang: 3 }, { tread: 5.5, drop: 0.6, land: 12, ang: 4 }, { tread: 2.5, drop: 0.6, land: 15, ang: 4 }] },
  whoops: { from: [-50.2, -10.3], to: [-82.7, -20.1], lam: [8, 10], amp: [0.24, 0.37] },
  twister: { side: 8.5, lam: 4.6, amp: 0.36 },
  regrade: [[194, 242]],
  table: { at: [-125.9, -1.5], up: 1.7, kick: 14, foot: 3, top: 3, land: 12, run: 8.5, round: 6, out: 4 },
  double: { at: [-119.7, 28.9], kick: 14.5, foot: 2, up: 1.15, gap: 5, dip: 0.15, land: 8, land2: 25, run: 7, round: 7, out: 8 },
  slabs: { from: 14, face: 35, endTilt: 5, land: 12, landEnd: 12, landAng: 7, tailAng: 3, pre: 4, fade: [10, 4], twist: 0.55, hw: 2.75, list: [{ len: 28, tilt: 16, drop: 0.7 }, { len: 27, tilt: 20, drop: 0.6 }] },
  whaleback: { u: 57, v: 45, len: 26, wid: 14, h: 2.4 },
  bog: { c: [-88, -46.5], hu: 12, hv: 5, depth: 0.5 },
};

const SPOTS = [
  [-10, -10, -0.5], [-10, 15, 2.2], [-12, 40, 3.2], [-8, 68, 0.6], [-5, 95, -2.5],
  [-30, -30, 0.8], [-55, -50, 1.5], [-85, -60, 0.0], [-108, -50, -1.6], [-120, -27, -4.4],
  [-36, -8, -0.4], [-60, -14, -1.4], [-85, -21, -2.8], [-100, -28, -3.8],
  [-125, -5, -5.4], [-124, 14, -5.0], [-122, 40, -0.6],
  [-118, 70, 1.5], [-100, 98, 1.0], [-72, 108, 0.6], [-45, 110, -1.0], [-22, 100, -2.5],
  [-24, 12, 1.3], [-23, 42, 2.9], [-40, -22, 0.3], [-70, -38, -1.0], [-92, -44, -2.4],
  ...[0, 10, 20, 30, 40, 50, 60, 70, 84].flatMap(u => [28, 36, 44].map(v => { const [x, z] = toWorld(u, v); return [x, z, pl(u, HF) + (v > 40 ? 0.35 : 0)]; })),
];

function boundary(t) {
  const bound = [];
  { const c = t.trailCurves[1], m = Math.round(c.getLength() / 1.5); for (const p of c.getSpacedPoints(m)) bound.push([p.x, p.z]); }
  { const c = t.trailCurves[0], m = Math.round(c.getLength() / 1.5), pts = c.getSpacedPoints(m), a = [], b = [];
    for (let k = 0; k < pts.length; k++) { const p = pts[k]; if (p.x < 22 && p.z > 50) a.push([p.x, p.z]); else if (p.x < 22 && p.z <= 50 && p.z > -24 && k < pts.length / 2) b.push([p.x, p.z]); }
    a.sort((p, q) => q[1] - p[1]); b.sort((p, q) => q[1] - p[1]); bound.push(...a, ...b); }
  return bound;
}
const FLOOR = { x0: -80, x1: -12, z0: -38, z1: 52 }, GATE = { x: 0, z: 46 };
export function levelHollow(t, groundAt) {
  const H = t.heights, fh = groundAt((FLOOR.x0 + FLOOR.x1) / 2, (FLOOR.z0 + FLOOR.z1) / 2), gh = groundAt(GATE.x, GATE.z), n3 = makeSimplex2D(t.seed + 23);
  const dFloor = (x, z) => Math.hypot(Math.max(FLOOR.x0 - x, 0, x - FLOOR.x1), Math.max(FLOOR.z0 - z, 0, z - FLOOR.z1));
  t.stampRect(FLOOR.x0 - 16, FLOOR.x1 + 16, FLOOR.z0 - 16, FLOOR.z1 + 16, (x, z, i) => { H[i] = mix(H[i], fh + fbm(n3, x * 0.22, z * 0.22, 2) * 0.05, ss(14, 0, dFloor(x, z))); });
  t.stampEllipse(GATE.x, GATE.z, 22, 22, (x, z, i) => { H[i] = mix(H[i], gh, ss(22, 8, Math.hypot(x - GATE.x, z - GATE.z)) * (1 - ss(14, 0, dFloor(x, z)))); });
}

export function hollowOutline(t) {
  const bound = boundary(t);
  return (x, z) => {
    if (x < BOX.x0 || x > BOX.x1 || z < BOX.z0 || z > BOX.z1) return false;
    let c = false;
    for (let i = 0, j = bound.length - 1; i < bound.length; j = i++) { const a = bound[i], b = bound[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; }
    return c;
  };
}

export function shapeHollow(t) {
  const H = t.heights, S = t.surface, TD = t.trailDist;
  const n1 = makeSimplex2D(4101), n2 = makeSimplex2D(4102), n3 = makeSimplex2D(4103);
  const bound = boundary(t), inside = hollowOutline(t);
  const gx0 = Math.round((BOX.x0 + HALF) / CELL), gx1 = Math.round((BOX.x1 + HALF) / CELL), gz0 = Math.round((BOX.z0 + HALF) / CELL), gz1 = Math.round((BOX.z1 + HALF) / CELL);
  const GW = gx1 - gx0 + 1, GH = gz1 - gz0 + 1, G = GW * GH;
  const gi = (ix, iz) => (ix - gx0) * GH + (iz - gz0);
  const W = new Float32Array(G), WF = new Float32Array(G), D = new Float32Array(G), SF = new Uint8Array(G), TR = new Float32Array(G).fill(1e9), ED = new Float32Array(G).fill(1e9);
  const gxw = g => -HALF + (gx0 + Math.floor(g / GH)) * CELL, gzw = g => -HALF + (gz0 + g % GH) * CELL;
  const raster = (pts, R, fn) => {
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
      const ix0 = Math.max(gx0, Math.floor((Math.min(ax, bx) - R + HALF) / CELL)), ix1 = Math.min(gx1, Math.ceil((Math.max(ax, bx) + R + HALF) / CELL));
      const iz0 = Math.max(gz0, Math.floor((Math.min(az, bz) - R + HALF) / CELL)), iz1 = Math.min(gz1, Math.ceil((Math.max(az, bz) + R + HALF) / CELL));
      const abx = bx - ax, abz = bz - az, ab2 = abx * abx + abz * abz || 1;
      for (let ix = ix0; ix <= ix1; ix++) {
        const x = -HALF + ix * CELL;
        for (let iz = iz0; iz <= iz1; iz++) {
          const z = -HALF + iz * CELL;
          const u = Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / ab2));
          fn(gi(ix, iz), Math.hypot(x - ax - abx * u, z - az - abz * u), k + u, ((x - ax) * -abz + (z - az) * abx) / Math.sqrt(ab2));
        }
      }
    }
  };
  raster(bound.concat([bound[0]]), 26, (g, d) => { if (d < ED[g]) ED[g] = d; });
  for (let ix = gx0; ix <= gx1; ix++) {
    const x = -HALF + ix * CELL;
    for (let iz = gz0; iz <= gz1; iz++) {
      const z = -HALF + iz * CELL, g = gi(ix, iz);
      if (!inside(x, z)) continue;
      W[g] = ss(7.5, 25, ED[g]); WF[g] = ss(7.5, 10, ED[g]);
    }
  }
  const each = fn => { for (let g = 0; g < G; g++) if (WF[g] > 0) fn(gxw(g), gzw(g), g); };

  const track = (sp) => {
    const near = new Float32Array(G).fill(1e9), along = new Float32Array(G), side = new Float32Array(G);
    const pts = []; for (let k = 0; k < sp.n; k++) pts.push([sp.xs[k], sp.zs[k]]);
    raster(pts, 24, (g, d, k, q) => { if (WF[g] > 0 && d < near[g]) { near[g] = d; along[g] = k * sp.step; side[g] = q; } });
    return { near, along, side };
  };
  const at = (sp, arr, s) => { const f = Math.max(0, Math.min(sp.n - 1.001, s / sp.step)), k = Math.floor(f); return mix(arr[k], arr[k + 1], f - k); };
  const smooth = (hs, R, passes, closed) => {
    const n = hs.length;
    for (let pass = 0; pass < passes; pass++) {
      const o = hs.slice();
      for (let i = 0; i < n; i++) { let s = 0, m = 0; for (let j = -R; j <= R; j++) { let q = i + j; q = closed ? ((q % (n - 1)) + (n - 1)) % (n - 1) : Math.max(0, Math.min(n - 1, q)); s += hs[q]; m++; } o[i] = s / m; }
      hs.set(o);
    }
  };

  const P = POND, pondE = (x, z) => Math.hypot((x - P.x) / P.rx, (z - P.z) / P.rz);
  each((x, z, g) => {
    let sw = 0, sh = 0;
    for (const [px, pz, ph] of SPOTS) { const w = 1 / Math.pow((x - px) ** 2 + (z - pz) ** 2 + 90, 1.6); sw += w; sh += w * ph; }
    const base = sh / sw + fbm(n1, x * 0.03, z * 0.03, 3) * 0.55 + fbm(n2, x * 0.11, z * 0.11, 2) * 0.12;
    const [u, v] = toLocal(x, z), taper = ss(-16, -3, u) * ss(113, 100, u);
    let h = base, surf = SURF.grass;
    { const e = pondE(x, z), a = Math.atan2(z - P.z, x - P.x), ee = e / (1 + 0.07 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 5));
      if (ee < 2.1) {
        const nw = ss(-0.25, 0.45, Math.cos(a - 3.6)), sl = mix(0.42, 0.07, nw);
        const tgt = ee < 1 ? P.level + 0.1 - (P.depth + 0.1) * ss(1.02, 0.3, ee) : P.level + 0.1 + sl * (ee - 1) * P.rx;
        if (tgt < h) h = mix(h, tgt, ss(2.1, 1.25, ee));
        else if (nw > 0 && ee < 1.9) h = mix(h, tgt, nw * ss(1.9, 1.5, ee));
        if (ee < mix(1.34, 1.72, nw) && h < P.level + 1.6) surf = SURF.sand;
      } }
    const low = h;
    if (taper > 0 && v > -90 && v < 40) {
      const nz = fbm(n3, x * 0.16, z * 0.16, 3);
      const r = ridgeHeight(u, v, nz), rr = mix(base, r, taper);
      h = smax(low, rr, 0.7);
      if (rr > low - 0.2) {
        const ru = pl(u, RU), ws = pl(u, WS), vs1 = ru + ws, lane = climbAt(u + 1.3 * n2(x * 0.09, z * 0.09) + 0.5 * n3(x * 0.3, z * 0.3));
        if (v > vs1 - 0.3) surf = lane ? SURF[lane.surf] : SURF.rock;
        else if (v > 0.5 && v < ru && u > 19 && u < 56) surf = SURF.rock;
        else if (v > 0.5 && v < ru && u <= 19) surf = SURF.sand;
        if (lane && lane.id === 'ramp' && v > vs1 - 0.3) surf = Math.abs(v - (vs1 + 2.8 + (1 - Math.max(0, Math.min(1, (u - 66) / 14))) * 2.5)) < 3.2 ? SURF.dirt : SURF.grass;
      }
    }
    D[g] = h; SF[g] = surf;
  });

  const F = FEATURES;
  {
    const [cx, cz] = F.bog.c, [cu, cv] = toLocal(cx, cz);
    each((x, z, g) => {
      const [u, v] = toLocal(x, z), e = Math.hypot((u - cu) / F.bog.hu, (v - cv) / F.bog.hv);
      if (e > 1.5) return;
      const w = ss(1.35, 0.55, e);
      D[g] -= F.bog.depth * w * (0.8 + 0.25 * n2(x * 0.3, z * 0.3)) + 0.16 * w * Math.exp(-(((Math.abs(v - cv) - 0.8) / 0.4) ** 2));
      if (e < 1.0 + 0.1 * n3(x * 0.4, z * 0.4)) SF[g] = SURF.mud;
    });
  }
  const D0 = D.slice();
  each((x, z, g) => { D[g] = mix(H[(gx0 + Math.floor(g / GH)) * NN + gz0 + g % GH], D[g], W[g]); });

  const loop = spline(LOOP, true), lp = track(loop), L = loop.length, LW = 6.4, lhw = LW / 2;
  const landAt = (x, z) => { const ix = Math.round((x + HALF) / CELL), iz = Math.round((z + HALF) / CELL), g = gi(ix, iz); return WF[g] > 0 ? mix(H[ix * NN + iz], D0[g], Math.max(W[g], WF[g])) : H[ix * NN + iz]; };
  const lhs = new Float64Array(loop.n);
  for (let k = 0; k < loop.n; k++) lhs[k] = landAt(loop.xs[k], loop.zs[k]);
  smooth(lhs, 16, 3, true);
  const sAt = (x, z) => sOf(loop, x, z), lAt = s => at(loop, lhs, ((s % L) + L) % L);
  for (const [a, b] of F.regrade) { const ha = lAt(a), hb = lAt(b); for (let k = 0; k < loop.n; k++) { const s = k * loop.step; if (s > a && s < b) lhs[k] = mix(lhs[k], mix(ha, hb, (s - a) / (b - a)), ss(a, a + 5, s) * ss(b, b - 5, s)); } }
  const addProf = (s0, s1, fn) => { for (let k = 0; k < loop.n; k++) { const s = k * loop.step; if (s >= s0 && s <= s1) lhs[k] += fn(s - s0); } };
  const kick = (j, p) => p < j.foot ? TAN(j.kick) * p * p / (2 * j.foot) : TAN(j.kick) * (p - j.foot / 2);
  const landing = (j, c) => {
    const t0 = TAN(j.land), t1 = TAN(j.land2 ?? j.land), t2 = TAN(j.out), e = c - j.run, h1 = j.up - (t0 + t1) * j.run / 2;
    if (e < 0) return j.up - t0 * c - (t1 - t0) * c * c / (2 * j.run);
    return e < j.round ? h1 - t1 * e + (t1 + t2) * e * e / (2 * j.round) : h1 + (t2 - t1) * j.round / 2 + t2 * (e - j.round);
  };
  const landLen = j => j.run + j.round + Math.max(0, -landing(j, j.run + j.round)) / TAN(j.out);
  const round = (f, r) => s => (f(s - r) + f(s - r / 2) + f(s) + f(s + r / 2) + f(s + r)) / 5;
  const feat = [], over = [];

  const steps = (() => {
    const st = F.steps, sA = sAt(...st.at), h0 = st.top, pts = [[sA, h0]], lips = [];
    let s = sA, h = h0;
    for (const q of st.seq) {
      s += q.tread; pts.push([s, h]); lips.push({ s, drop: q.drop });
      s += q.drop / TAN(st.face); h -= q.drop; pts.push([s, h]);
      s += q.land; h -= q.land * TAN(q.ang); pts.push([s, h]);
    }
    const sF = s + st.ford / 2, kF = Math.round(sF / loop.step);
    s += st.ford; pts.push([s, h]);
    const sC = s, hC = h, sB = sA - 16, sE = sC + 16, sharp = x => plin(x, pts), hr = round(sharp, 0.4);
    const prof = x => x < sA ? mix(lAt(x), h0, ss(sB, sA, x)) : x <= sC ? hr(x) : mix(hC, lAt(x), ss(sC, sE, x));
    over.push({ s0: sB, s1: sE, h: prof });
    feat.push({ kind: 'steps', s0: sA, s1: sC, lips, sC, hC, sF });
    return { sA, sB, sC, sE, hC, sF, lips, prof, x: loop.xs[kF], z: loop.zs[kF] };
  })();
  {
    const wh = F.whoops, s0 = sAt(...wh.from), s1 = sAt(...wh.to), r = makeSimplex2D(4104);
    let ph = 0, prev = s0;
    for (let k = Math.round(s0 / loop.step); k <= Math.round(s1 / loop.step); k++) {
      const s = k * loop.step, e = (s - s0) / (s1 - s0), f = ss(s0, s0 + 3, s) * ss(s1, s1 - wh.lam[1], s);
      ph += (s - prev) / (mix(wh.lam[0], wh.lam[1], e) * (1 + 0.04 * r(s * 0.11, 1.3))); prev = s;
      const A = mix(wh.amp[0], wh.amp[1], e) * (1 + 0.05 * r(s * 0.07, 7.1)) * f;
      lhs[k] += A * (1 - Math.cos(2 * Math.PI * ph)) / 2;
    }
    feat.push({ kind: 'whoops', s0, s1 });
  }
  {
    const tb = F.table, sm = sAt(...tb.at), up = tb.up / TAN(tb.kick) + tb.foot / 2, s0 = sm - tb.top / 2 - up, n = up + tb.top + landLen(tb);
    addProf(s0, s0 + n, p => p < up ? kick(tb, p) : p < up + tb.top ? tb.up : landing(tb, p - up - tb.top));
    feat.push({ kind: 'table', s0, s1: s0 + n, lip: s0 + up });
  }
  {
    const db = F.double, sm = sAt(...db.at), up = db.up / TAN(db.kick) + db.foot / 2, s0 = sm - db.gap / 2 - up, n = up + db.gap + 1 + landLen(db);
    addProf(s0, s0 + n, p => {
      if (p < up) return kick(db, p);
      const b = p - up;
      if (b < db.gap) return db.up - db.dip * (1 - Math.cos(2 * Math.PI * b / db.gap)) / 2;
      return b < db.gap + 1 ? db.up : landing(db, b - db.gap - 1);
    });
    feat.push({ kind: 'double', s0, s1: s0 + n, lip: s0 + up });
  }

  const slabs = (() => {
    const sl = F.slabs, list = [], fw = d => d / TAN(sl.face);
    let s = sAt(...W33(sl.from)), c = lAt(s), tilt0 = 0, drop = 0;
    for (const q of [...sl.list, { len: sl.landEnd + 6, tilt: 0, drop: 0, tail: true }]) {
      const ln = q.tail ? sl.landEnd : sl.land, s0 = s, s1 = s0 + q.len, lead = drop ? fw(drop) + ln : 0, hLand = c - drop - ln * TAN(sl.landAng) * (drop ? 1 : 0);
      const g = q.tail ? 0 : Math.max(-0.06, Math.min(0.03, (lAt(s1) - hLand) / (q.len - lead)));
      const prevDrop = drop, top = c;
      const center = p => {
        if (prevDrop && p < fw(prevDrop)) return top - p * TAN(sl.face);
        if (q.tail) { const a = top - prevDrop - (p - fw(prevDrop)) * TAN(sl.tailAng), b = lAt(s0 + p) - (q.len - p) * TAN(6); return (a + b + Math.hypot(a - b, 0.3)) / 2; }
        if (prevDrop && p < lead) return top - prevDrop - (p - fw(prevDrop)) * TAN(sl.landAng);
        return hLand + (p - lead) * g;
      };
      const t0 = tilt0;
      list.push({ ...q, s0, s1, tilt0: t0, lead, twist: Math.max(5, Math.abs(q.tilt - t0) * sl.twist), center: round(center, 0.4), hw: q.tail ? lhw : sl.hw });
      c = hLand + g * (q.len - lead); drop = q.drop; tilt0 = sl.endTilt; s = s1;
    }
    over.push({ s0: list[0].s0, s1: list[list.length - 1].s1, h: x => { const q = list.find(o => x >= o.s0 && x < o.s1) || list[list.length - 1]; return q.center(x - q.s0); } });
    feat.push({ kind: 'slabs', s0: list[0].s0, s1: list[list.length - 2].s1 + sl.landEnd + 2, list });
    return list;
  })();
  const prof = s => { s = ((s % L) + L) % L; for (const o of over) for (const w of [s, s - L, s + L]) if (w >= o.s0 && w <= o.s1) return o.h(w); return at(loop, lhs, s); };
  const slabAt = s2 => slabs.find(q => s2 >= q.s0 && s2 < q.s1);
  const bare = s2 => feat.some(f => (f.kind === 'whoops' || f.kind === 'table' || f.kind === 'double') && s2 > f.s0 - 1 && s2 < f.s1 + 1);
  const inSteps = s2 => (s2 > steps.sB && s2 < steps.sE) || s2 > L + steps.sB;

  const curv = (c, i) => { const n = c.n, a = (i - 8 + n - 1) % (n - 1), b = (i + 8) % (n - 1); const h1 = Math.atan2(c.zs[i] - c.zs[a], c.xs[i] - c.xs[a]), h2 = Math.atan2(c.zs[b] - c.zs[i], c.xs[b] - c.xs[i]); let d = h2 - h1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d / (16 * c.step); };
  const FEAT = new Float32Array(G);
  each((x, z, g) => {
    const d = lp.near[g];
    if (d > 22) return;
    const s2 = lp.along[g], q = lp.side[g], k = Math.round(s2 / loop.step) % (loop.n - 1), hT = prof(s2);
    const sl = slabAt(s2);
    if (sl) {
      const p = s2 - sl.s0, t0 = Math.max(0, sl.lead - F.slabs.pre), tw = ss(t0, t0 + sl.twist, p), fd = F.slabs.fade, ti = mix(mix(sl.tilt0, sl.tilt, tw), sl.tail ? 0 : F.slabs.endTilt, ss(sl.len - fd[0], sl.len - fd[1], p)), th = TAN(ti), hw = sl.tail ? sl.hw : mix(sl.hw + 0.9, sl.hw, tw), edgeN = 0.3 * fbm(n2, x * 0.25, z * 0.25, 2);
      let h;
      if (q < -hw) h = hT + hw * th + (-q - hw) * 0.12;
      else if (q <= hw + edgeN) h = hT - q * th;
      else h = hT - hw * th - (q - hw) * 0.1;
      const w = q < 0 ? ss(hw + 10, hw + 2, -q) : ss(hw + 9, hw + 2.5, q);
      D[g] = mix(D[g], h, w);
      FEAT[g] = Math.max(FEAT[g], w);
      if (q > -hw - 1.5 + edgeN && q < hw + 1.5 + edgeN && ti > 6) SF[g] = SURF.rock;
      else if (d < lhw + (sl.tail ? 0 : 1.5)) SF[g] = SURF.dirt;
      if (d < lhw && sl.tail) TR[g] = Math.min(TR[g], d);
      return;
    }
    if (inSteps(s2)) {
      const wide = (q > 0 ? 3.5 : 9) + 3 * fbm(n1, x * 0.08, z * 0.08, 2), on = ss(wide + 6, wide, d);
      D[g] = mix(D[g], hT, on);
      FEAT[g] = Math.max(FEAT[g], on);
      if (s2 > steps.sA - 1 && s2 < steps.sC && d < lhw + 1.5) SF[g] = SURF.rock;
      else if (d < lhw) { TR[g] = Math.min(TR[g], d); SF[g] = SURF.dirt; }
      else if (d < wide) { const lip = steps.lips.some(l => s2 > l.s - 0.6 && s2 < l.s + l.drop / TAN(F.steps.face) + 0.6); SF[g] = lip || fbm(n3, x * 0.2, z * 0.2, 2) > -0.1 ? SURF.rock : SURF.grass; }
      return;
    }
    const bw = bare(s2);
    if (bw && d < lhw + 2.5) { D[g] = hT; FEAT[g] = 1; SF[g] = SURF.sand; return; }
    const last = s2 > slabs[slabs.length - 1].s1 - 1, cv = curv(loop, k), berm = last || Math.abs(cv) > 0.05, bm = berm ? 0.4 : 0.28, bank = Math.max(-bm, Math.min(bm, cv * (berm ? 6 : 4.2)));
    const out = berm ? 2.5 : 0, up = !last && bank * q < 0 ? ss(-0.8, 0, D[g] - hT) : 1, th = hT - bank * up * Math.max(-lhw - (bank > 0 ? out : 0), Math.min(lhw + (bank < 0 ? out : 0), q));
    const wide = berm || bw, e0 = bw ? 2.5 : out, wB = (wide ? 5 : 3) + (wide ? 3 : 1.6) * Math.min(5, Math.abs(D[g] - th)), on = ss(lhw + e0 + wB, lhw + e0 - 0.3, d);
    D[g] = mix(D[g], th, on);
    FEAT[g] = Math.max(FEAT[g], on);
    if (d < lhw) { TR[g] = Math.min(TR[g], d); if (SF[g] !== SURF.sand) SF[g] = SURF.dirt; }
    else if (d < lhw + 4) TR[g] = Math.min(TR[g], d);
  });

  const brookPts = BROOK.map(p => p.slice()); brookPts[2] = [steps.x, steps.z];
  const brook = spline(brookPts), bk = track(brook), Lb = brook.length, sCb = sOf(brook, steps.x, steps.z), hC = steps.hC;
  const bedAt = s => {
    if (s <= sCb) return hC + 0.5 * (1 - s / sCb);
    const d = s - sCb, base = hC + (P.level - 0.1 - hC) * Math.pow(Math.min(1, d / (Lb - sCb - 4)), 1.1);
    return base - 0.3 * ss(4.5, 5.3, d) - 0.3 * ss(9.5, 10.3, d) + 0.6 * ss(12, 30, d);
  };
  const bw = s => Math.max(plin(s, BROOK_W), 3.8 * ss(6.5, 3.8, Math.abs(s - sCb)));
  each((x, z, g) => {
    const d = bk.near[g];
    if (d > 24 || lp.near[g] < lhw + 0.3) return;
    const s = bk.along[g], hb = bedAt(s), w = bw(s), wash = ss(sCb + 16, sCb + 28, s) * ss(Lb - 6, Lb - 16, s);
    const fw = w + wash * (4.2 + 2.2 * fbm(n2, x * 0.07, z * 0.07, 2));
    let tgt;
    if (d < w) tgt = hb + 0.16 * (d / w) ** 2;
    else if (d < fw) tgt = hb + 0.16 + 0.3 * ss(w, fw, d) + 0.07 * fbm(n3, x * 0.5, z * 0.5, 2);
    else tgt = hb + 0.46 + (d - fw) * mix(0.9, 0.5, wash);
    if (tgt < D[g]) { D[g] = tgt; FEAT[g] = 1; if (d < fw + 0.6) SF[g] = SURF.sand; }
    const ds = s - sCb;
    if (d < w + 0.3 && ((ds > 4.2 && ds < 5.6) || (ds > 9.2 && ds < 10.6) || (s < sCb && d < w))) SF[g] = SURF.rock;
  });

  {
    const wb = F.whaleback;
    each((x, z, g) => {
      const [u, v] = toLocal(x, z), a = u - wb.u, b = v - wb.v;
      const ra = a / (a > 0 ? wb.len * 0.48 : wb.len * 0.52), rb = b / (b > 0 ? wb.wid * 0.45 : wb.wid * 0.55);
      const r = Math.hypot(ra, rb) * (1 + 0.05 * n2(x * 0.15, z * 0.15));
      if (r >= 1) return;
      const keep = ss(lhw + 1, lhw + 4, lp.near[g]) * ss(3, 7, bk.near[g]);
      D[g] += wb.h * 0.5 * (1 + Math.cos(Math.PI * r)) * (1 + 0.04 * fbm(n3, x * 0.3, z * 0.3, 2)) * keep;
      FEAT[g] = Math.max(FEAT[g], keep * ss(1, 0.7, r));
      if (r < 0.92 + 0.06 * n1(x * 0.4, z * 0.4) && keep > 0.5) SF[g] = SURF.rock;
    });
  }

  const twist = F.twister;
  {
    const wh = feat.find(f => f.kind === 'whoops'), pts = [];
    for (let s2 = wh.s0 - 14; s2 <= wh.s1 + 14; s2 += 2) {
      const k = Math.round(s2 / loop.step), a = (k - 2 + loop.n - 1) % (loop.n - 1), b = (k + 2) % (loop.n - 1);
      const tx = loop.xs[b] - loop.xs[a], tz = loop.zs[b] - loop.zs[a], tl = Math.hypot(tx, tz);
      const off = twist.side * ss(wh.s0 - 14, wh.s0, s2) * ss(wh.s1 + 14, wh.s1, s2);
      pts.push([loop.xs[k] - tz / tl * off, loop.zs[k] + tx / tl * off]);
    }
    const tsp = spline(pts), tt = track(tsp), ths = new Float64Array(tsp.n);
    for (let k = 0; k < tsp.n; k++) { const ix = Math.round((tsp.xs[k] + HALF) / CELL), iz = Math.round((tsp.zs[k] + HALF) / CELL); ths[k] = D[gi(ix, iz)]; }
    smooth(ths, 14, 3, false);
    const s0 = 14, s1 = tsp.length - 14;
    each((x, z, g) => {
      const d = tt.near[g];
      if (d > 8 || lp.near[g] < lhw + 0.5) return;
      const s2 = tt.along[g], q = tt.side[g], base = at(tsp, ths, s2);
      let hump = 0;
      if (s2 > s0 + 2 && s2 < s1 - 2) {
        const ph = (s2 - s0) / twist.lam, kk = Math.round(ph), sideK = kk % 2 ? 1 : -1, f = ph - kk;
        const r = Math.hypot((q - sideK * 0.85) / 1.15, f * twist.lam / 1.15);
        const amp = twist.amp * (0.75 + 0.25 * ss(s0, s0 + 25, s2)) * (1 + 0.12 * n2(s2 * 0.3, 5));
        hump = amp * Math.cos(Math.min(Math.PI / 2, r * Math.PI / 2)) ** 2;
      }
      D[g] = mix(D[g], base + hump, ss(4.6, 2.2, d));
      if (d < 4) FEAT[g] = 1;
      if (d < 2.4) { TR[g] = Math.min(TR[g], d); if (SF[g] === SURF.grass) SF[g] = SURF.dirt; }
    });
    feat.push({ kind: 'twister', sp: tsp, s0, s1 });
  }

  const sps = { loop };
  for (const key of ['shelf', 'crest', 'ford', 'grove', 'link', 'beach', 'north', 'south']) {
    const tr = TRACKS[key], c = spline(tr.pts), hw = tr.w / 2, ledge = key === 'shelf' || key === 'crest';
    const tk = track(c), hs = new Float64Array(c.n);
    for (let i = 0; i < c.n; i++) { const ix = Math.round((c.xs[i] + HALF) / CELL), iz = Math.round((c.zs[i] + HALF) / CELL), g = gi(ix, iz); hs[i] = WF[g] > 0 ? mix(H[ix * NN + iz], D[g], WF[g]) : H[ix * NN + iz]; }
    smooth(hs, key === 'crest' ? 13 : 8, 3, false);
    const pins = [];
    for (const end of [0, 1]) {
      const k = end ? c.n - 1 : 0, g = gi(Math.round((c.xs[k] + HALF) / CELL), Math.round((c.zs[k] + HALF) / CELL));
      if (!(lp.near[g] < lhw + 3)) continue;
      const hE = D[g], far = L2 => hs[Math.max(0, Math.min(c.n - 1, Math.round(end ? c.n - 1 - L2 / c.step : L2 / c.step)))];
      let Lr = 10;
      for (let it = 0; it < 3; it++) Lr = Math.min(25, c.length * 0.45, Math.max(10, Math.abs(hE - far(Lr)) / 0.11));
      const hF = far(Lr);
      for (let i = 0; i < c.n; i++) { const dE = (end ? c.n - 1 - i : i) * c.step; if (dE < Lr) hs[i] = mix(hE, hF, ss(0, Lr, dE)); }
      pins.push({ end, Lr });
    }
    sps[key] = c;
    each((x, z, g) => {
      const d = tk.near[g];
      if (d > hw + 5) return;
      let on = ledge ? ss(hw + 1.5, hw - 0.3, d) : ss(hw + 3.2, hw - 0.3, d);
      on *= ss(lhw - 0.8, lhw + 3, lp.near[g]);
      if (slabAt(lp.along[g]) || (key !== 'link' && key !== 'crest' && inSteps(lp.along[g]))) on *= ss(10, 14, lp.near[g]);
      const s2 = tk.along[g], pe = pins.reduce((m, p) => Math.max(m, ss(p.Lr, p.Lr * 0.5, p.end ? c.length - s2 : s2)), 0);
      D[g] = mix(D[g], at(c, hs, s2), on * (ledge ? mix(0.7, 0.95, pe) : 0.92));
      FEAT[g] = Math.max(FEAT[g], on);
      if (d < hw && lp.near[g] > lhw) { TR[g] = Math.min(TR[g], d); const wet = SF[g] === SURF.sand && (pondE(x, z) < 1.5 || bk.near[g] < 6); if (!wet && !(ledge && SF[g] === SURF.rock)) SF[g] = SURF.dirt; }
      else if (d < hw + 4) TR[g] = Math.min(TR[g], d);
    });
  }

  for (let g = 0; g < G; g++) {
    if (WF[g] <= 0) continue;
    const ix = gx0 + Math.floor(g / GH), iz = gz0 + g % GH, i = ix * NN + iz, w = Math.max(W[g], Math.min(WF[g], FEAT[g]));
    H[i] = mix(H[i], D[g], WF[g]);
    if (w > 0.6) { S[i] = SF[g]; TD[i] = TR[g] < 1e8 ? TR[g] : (w > 0.95 ? 1e9 : TD[i]); }
  }
  {
    const K = OVERLOOK, c = sps.link, sK = sOf(c, K.x, K.z), hJ = prof(sAt(c.xs[c.n - 1], c.zs[c.n - 1]));
    const nearLink = (x, z) => { let b = 1e18, bk = 0; for (let k = 0; k < c.n; k++) { const e = (x - c.xs[k]) ** 2 + (z - c.zs[k]) ** 2; if (e < b) { b = e; bk = k; } } return [Math.sqrt(b), bk * c.step]; };
    for (let g = 0; g < G; g++) {
      const x = gxw(g), z = gzw(g), d = Math.hypot(x - K.x, z - K.z);
      if (d > 16 || ED[g] < 3 || !(WF[g] > 0 || inside(x, z))) continue;
      const ix = gx0 + Math.floor(g / GH), iz = gz0 + g % GH, i = ix * NN + iz, keep = ss(lhw + 1, lhw + 5, lp.near[g]), [dl, sl] = nearLink(x, z);
      if (d < 9) H[i] = mix(H[i], K.h + 0.04 * n2(x * 0.25, z * 0.25), ss(9, 2.5, d) * keep * ss(3, 10.5, ED[g]));
      if (sl > sK + 0.5 && dl < 4) H[i] = mix(H[i], mix(K.h, hJ, Math.min(1, (sl - sK) / (c.length - sK - 5))), ss(4, 2.2, dl) * ss(sK + 0.5, sK + 2.5, sl) * ss(lhw - 0.5, lhw + 1.5, lp.near[g]));
      if ((dl < 2.3 || d < 3.6) && keep > 0.5) { S[i] = SURF.dirt; TD[i] = Math.min(TD[i], dl); }
    }
  }
  for (let g = 0; g < G; g++) {
    if (W[g] < 0.6) continue;
    const ix = gx0 + Math.floor(g / GH), iz = gz0 + g % GH, i = ix * NN + iz;
    if (ix <= 0 || iz <= 0 || ix >= N || iz >= N || S[i] !== SURF.grass) continue;
    if (Math.hypot((H[i + NN] - H[i - NN]) / (2 * CELL), (H[i + 1] - H[i - 1]) / (2 * CELL)) > 0.74) S[i] = SURF.rock;
  }

  const water = [{ type: 'lake', x: P.x, z: P.z, rx: P.rx * 1.12, rz: P.rz * 1.12, level: P.level }];
  {
    const pts = [], level = [], width = [];
    for (let k = 0; k < brook.n; k += 2) { const s = k * brook.step; pts.push({ x: brook.xs[k], y: 0, z: brook.zs[k] }); level.push(Math.max(bedAt(s) + 0.18, P.level)); width.push(bw(s) * 0.92); }
    water.push({ type: 'stream', pts, level, width, lake: { x: P.x, z: P.z, rx: P.rx, rz: P.rz, level: P.level } });
  }
  const muds = [];
  {
    const [bx, bz] = F.bog.c;
    muds.push({ x: bx, z: bz, rx: F.bog.hu * 0.8, rz: F.bog.hv * 0.9, depth: F.bog.depth });
    let lo = 1e9;
    for (let a = 0; a < 40; a++) for (const f of [0, 0.3, 0.55]) { const ang = a / 40 * Math.PI * 2; lo = Math.min(lo, t.heightAt(bx + Math.cos(ang) * F.bog.hu * f, bz + Math.sin(ang) * F.bog.hv * f)); }
    water.push({ type: 'pool', x: bx, z: bz, rx: F.bog.hu * 0.82, rz: F.bog.hv * 0.95, level: lo + 0.2, muddy: true });
  }
  return { inside, water, muds, lake: { x: P.x, z: P.z, rx: P.rx, rz: P.rz, level: P.level }, tracks: sps, prof, feat, slabs, steps, brook, loopLen: L };
}
