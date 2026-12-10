import * as THREE from 'three';
import { makeSimplex2D, mulberry32, fbm, ridged, smoothstep, lerp } from '../../noise.js';
import { Terrain, bankSpread, MAP_SIZE, CELL, N, SURF, FAR_SIZE, FAR_CELL, FAR_N } from '../../terrain.js';

export const ROAD = [[-252, -40], [-206, -124], [-172, -204], [-100, -250], [-10, -236], [62, -196], [96, -128], [92, -48], [106, 30], [150, 112],
  [186, 208], [150, 280], [60, 304], [-30, 274], [-96, 216], [-166, 112], [-232, 52]];
export const PEAKS = [
  { name: 'crown', x: -60, z: -104, h: 100, r: 175, a: 1.35, rot: 0.6, p: 1.35, rough: 0.4, steep: 0.95 },
  { name: 'butte', x: 186, z: -60, h: 50, r: 70, a: 1.5, rot: -0.9, p: 0.55, rough: 0.3, steep: 1.6 },
  { name: 'dome', x: 80, z: 196, h: 44, r: 140, a: 1.25, rot: 0.3, p: 1.7, rough: 0.08 },
  { name: 'knoll', x: 236, z: 206, h: 30, r: 66, a: 1.3, rot: 1.2, p: 1.3, rough: 0.15 },
  { name: 'horn', x: -112, z: 70, h: 48, r: 78, a: 1.6, rot: -0.4, p: 1.0, rough: 0.35, steep: 1.1 },
];
export const RIDGES = [
  { name: 'saw', a: [-344, 26], b: [-250, 196], h: 56, w: 60, p: 0.85, rough: 0.5, steep: 1.4 },
  { name: 'spine', a: [-30, 160], b: [44, 60], h: 30, w: 52, p: 1.2, rough: 0.2 },
  { name: 'arm', a: [-150, -40], b: [-200, -230], h: 40, w: 56, p: 1.1, rough: 0.4 },
];
const roadCurve = new THREE.CatmullRomCurve3(ROAD.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
const SPAWN_U = 0.0;
const sp0 = roadCurve.getPointAt(SPAWN_U), sp1 = roadCurve.getPointAt(SPAWN_U + 0.004);
export const SPAWN = { x: sp0.x, z: sp0.z, yaw: Math.atan2(-(sp1.x - sp0.x), -(sp1.z - sp0.z)) };

export const POI = {
  lake: { x: 300, z: 70, rx: 82, rz: 58 },
  ford: { x: 304, z: -225 },
  hut: { x: 168, z: 341, yaw: -2.68 },
  quarry: { x: -286, z: 262, rx: 46, rz: 32, depth: 11 },
  peak: { x: -318, z: -250, r: 150, h: 66 },
  lookout: { x: -318, z: -250 },
  forest: { x: -60, z: -300 },
};

export const TRAILS = [
  { closed: true, pts: ROAD, wide: 1.7, maxGrade: 9, passes: 6, W: 30, valley: [12, 78] },
  { closed: false, pts: [[-10, -236], [-34, -204], [-96, -196], [-60, -172], [-110, -160]] },
  { closed: false, pts: [[-30, 274], [26, 236], [80, 196], [130, 160], [154, 120]] },
  { closed: false, valley: [5, 26], pts: [[-166, 112], [-110, 132], [-56, 100], [0, 36], [50, 2], [94, -14]] },
  { closed: false, maxGrade: 16, valley: [6, 34], pts: [[96, -128], [168, -160], [222, -214], [268, -238], [322, -214], [372, -150], [404, -60], [412, 40], [396, 140], [338, 198],
    [262, 238], [196, 300], [120, 338], [30, 352], [-70, 340], [-170, 318], [-236, 300], [-286, 314], [-324, 302], [-354, 258], [-372, 170],
    [-390, 60], [-388, -40], [-356, -128], [-282, -146], [-220, -196], [-160, -268], [-80, -312], [0, -296], [56, -246], [86, -180], [96, -128]] },
  { closed: false, maxGrade: 16, valley: [6, 34], pts: [[-248, 0], [-300, 4], [-340, 14], [-389, 30]] },
  { closed: false, maxGrade: 15, pts: spiralPts() },
];
function spiralPts() {
  const pk = { x: -318, z: -250 }, pts = [[-282, -146], [-288, -164]];
  const sx = -294, sz = -180, a0 = Math.atan2(sz - pk.z, sx - pk.x), R0 = Math.hypot(sx - pk.x, sz - pk.z), turns = 1.35;
  for (let k = 0; k <= 22; k++) {
    const f = k / 22, a = a0 - f * turns * Math.PI * 2, r = R0 * (1 - f) + 5 * f;
    pts.push([Math.round(pk.x + Math.cos(a) * r), Math.round(pk.z + Math.sin(a) * r)]);
  }
  return pts;
}

export const STREAM = [[437, -412], [429, -394], [428, -336], [348, -244], [312, -232], [280, -188], [260, -180],
  [252, -128], [260, -120], [260, -84], [288, -56], [276, -20], [288, 12], [292, 24]];

export class ClassicTerrain extends Terrain {
  constructor(seed = 7) {
    super({ seed }, 0, 0);
    this.world = null;
  }

  setupNoise() {
    const s = this.seed;
    this.n1 = makeSimplex2D(s); this.n2 = makeSimplex2D(s + 11); this.n3 = makeSimplex2D(s + 23);
    this.n4 = makeSimplex2D(s + 37); this.n5 = makeSimplex2D(s + 51); this.n6 = makeSimplex2D(s + 67);
  }

  coarse(x, z) {
    const { n2, n3, n4, n5, n6 } = this;
    const r = Math.hypot(x, z), rb = Math.max(Math.abs(x), Math.abs(z));
    const base = r < 1400 ? fbm(this.n1, x * 0.0055, z * 0.0055, 4) * 10 : 0;
    let outer = base + (fbm(n4, x * 0.0028, z * 0.0028, 3) * 18 + fbm(n5, x * 0.009, z * 0.009, 2) * 5) * (1 - smoothstep(900, 1600, r));
    if (rb < 470) {
      const m = this.range(x, z);
      if (m > 0) outer += m * this.valleyAt(x, z);
    }
    const edge = smoothstep(400, 520, rb) * (1 - smoothstep(1200, 2200, r));
    if (edge > 0) {
      const mtn = 40 + 85 * ridged(n6, x * 0.0045, z * 0.0045, 5) + 30 * fbm(n3, x * 0.002, z * 0.002, 3);
      outer += edge * mtn * (0.7 + 0.3 * smoothstep(-0.2, 0.6, n5(x * 0.003, z * 0.003)));
    }
    const far = smoothstep(500, 1400, r);
    if (far > 0) outer += far * (this.rangeGrid ? this.rangeAt(x, z) : this.ranges(x, z));
    const pk = POI.peak, dp = Math.hypot(x - pk.x, z - pk.z);
    if (dp < pk.r) {
      const cone = smoothstep(pk.r, 0, dp);
      outer += pk.h * (cone * (0.6 + 0.4 * cone)) * (0.9 + 0.1 * ridged(n2, x * 0.03, z * 0.03, 2));
    }
    const q = POI.quarry, eq = Math.hypot((x - q.x) / q.rx, (z - q.z) / q.rz);
    if (eq < 1.2) {
      const pit = smoothstep(1.15, 0.85, eq);
      outer -= q.depth * (Math.floor(pit * 3) / 3 * 0.5 + pit * 0.5);
    }
    const lk = POI.lake, el = Math.hypot((x - lk.x) / lk.rx, (z - lk.z) / lk.rz);
    this._lakeW = el < 1.4 ? smoothstep(1.35, 0.8, el) : 0;
    return outer;
  }

  range(x, z) {
    const { n2, n6 } = this;
    let h = 0, env = 0;
    for (const k of PEAKS) {
      const c = Math.cos(k.rot), sn = Math.sin(k.rot), lx = (x - k.x) * c + (z - k.z) * sn, lz = ((z - k.z) * c - (x - k.x) * sn) * k.a;
      const warp = 1 + 0.16 * n6(x * 0.0045 + k.x, z * 0.0045);
      const d = Math.hypot(lx, lz) * warp;
      env += smoothstep(k.r * 1.9, k.r * 0.5, d);
      if (d >= k.r) continue;
      const s = Math.pow(smoothstep(k.r, 0, d), k.p);
      h += k.h * s * (1 - k.rough * 0.5 + k.rough * 0.6 * ridged(n2, x * 0.007 + k.x, z * 0.007, 3));
    }
    for (const g of RIDGES) {
      const [ax, az] = g.a, [bx, bz] = g.b, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, l = Math.sqrt(l2);
      const u = ((x - ax) * dx + (z - az) * dz) / l2;
      if (u < -1 || u > 2) continue;
      const uc = Math.max(0, Math.min(1, u)), d = Math.hypot(x - ax - dx * uc, z - az - dz * uc) * (1 + 0.18 * n6(x * 0.006, z * 0.006 + g.h));
      const dd = Math.hypot(d, (u - uc) * l * 1.3);
      env += smoothstep(g.w * 1.9, g.w * 0.5, dd);
      if (dd >= g.w) continue;
      const crest = 0.72 + 0.28 * Math.sin(uc * Math.PI * 2.6 + g.h);
      h += g.h * crest * Math.pow(smoothstep(g.w, 0, dd), g.p) * (1 - g.rough * 0.5 + g.rough * 0.6 * ridged(n2, x * 0.011, z * 0.011 + 9, 3));
    }
    const r = ridged(n6, x * 0.0075 + 4.2, z * 0.0075 - 1.3, 4);
    h += 22 * r * r * smoothstep(0.15, 1.1, env);
    return h;
  }

  erode(g, n, step, half) {
    const lim = 440, i0 = Math.ceil((half - lim) / step), i1 = n - 1 - i0;
    const talus = new Float32Array(n * n);
    for (let i = i0; i <= i1; i++) for (let j = i0; j <= i1; j++) {
      const x = -half + i * step, z = -half + j * step;
      let t = 0.66;
      for (const k of PEAKS) if (k.steep) t = Math.max(t, k.steep * smoothstep(k.r * 1.1, k.r * 0.6, Math.hypot(x - k.x, z - k.z)));
      for (const r of RIDGES) if (r.steep) t = Math.max(t, r.steep * smoothstep(r.w * 2.2, r.w * 1.2, Math.hypot(x - (r.a[0] + r.b[0]) / 2, z - (r.a[1] + r.b[1]) / 2) - Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]) / 2));
      talus[i * n + j] = t * step * (0.85 + 0.3 * (0.5 + 0.5 * this.n3(x * 0.02, z * 0.02)));
    }
    for (let it = 0; it < 260; it++) {
      for (let i = i0; i <= i1; i++) for (let j = i0; j <= i1; j++) {
        const a = i * n + j, T = talus[a];
        for (const b of [a + n, a + 1]) {
          const d = g[a] - g[b];
          if (d > T) { const m = (d - T) * 0.45; g[a] -= m; g[b] += m; }
          else if (-d > T) { const m = (-d - T) * 0.45; g[a] += m; g[b] -= m; }
        }
      }
    }
  }

  valleyAt(x, z) {
    if (!this.valleyGrid) this.buildValley();
    const g = this.valleyGrid, n = 257, fx = Math.max(0, Math.min(n - 1.001, (x + 512) / 4)), fz = Math.max(0, Math.min(n - 1.001, (z + 512) / 4));
    const i0 = Math.floor(fx), j0 = Math.floor(fz), tx = fx - i0, tz = fz - j0, o = i0 * n + j0;
    return (g[o] * (1 - tx) + g[o + n] * tx) * (1 - tz) + (g[o + 1] * (1 - tx) + g[o + n + 1] * tx) * tz;
  }

  buildValley() {
    const n = 257, g = new Float32Array(n * n).fill(1);
    for (const t of TRAILS) {
      if (!t.valley) continue;
      const [f, bank] = t.valley;
      const c = new THREE.CatmullRomCurve3(t.pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), t.closed, 'centripetal');
      const sp = c.getSpacedPoints(Math.ceil(c.getLength() / 4)), R = f + bank;
      for (const p of sp) {
        const i0 = Math.max(0, Math.floor((p.x - R + 512) / 4)), i1 = Math.min(n - 1, Math.ceil((p.x + R + 512) / 4));
        const j0 = Math.max(0, Math.floor((p.z - R + 512) / 4)), j1 = Math.min(n - 1, Math.ceil((p.z + R + 512) / 4));
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
          const d = Math.hypot(-512 + i * 4 - p.x, -512 + j * 4 - p.z);
          const v = smoothstep(f, R, d);
          if (v < g[i * n + j]) g[i * n + j] = v;
        }
      }
    }
    this.valleyGrid = g;
  }

  ranges(x, z) { return 80 + 260 * ridged(this.n6, x * 0.0011 + 3.1, z * 0.0011, 5) * smoothstep(-0.5, 0.5, this.n4(x * 0.0005, z * 0.0005)); }
  rangeAt(x, z) {
    const g = this.rangeGrid, n = g.n, fx = Math.max(0, Math.min(n - 1.001, (x + FAR_SIZE / 2) / 16)), fz = Math.max(0, Math.min(n - 1.001, (z + FAR_SIZE / 2) / 16));
    const i0 = Math.floor(fx), j0 = Math.floor(fz), tx = fx - i0, tz = fz - j0, o = i0 * n + j0, h = g.h;
    return (h[o] * (1 - tx) + h[o + n] * tx) * (1 - tz) + (h[o + 1] * (1 - tx) + h[o + n + 1] * tx) * tz;
  }

  mid(x, z) { return fbm(this.n2, x * 0.028, z * 0.028, 3) * 1.4; }
  fine(x, z) { return fbm(this.n3, x * 0.22, z * 0.22, 2) * 0.13; }
  makeFineTile() {
    const T = 256, t = new Float32Array(T * T);
    const rnd = mulberry32(this.seed * 977 + 13);
    const grads = (P) => { const g = new Float32Array(P * P * 2); for (let k = 0; k < P * P; k++) { const a = rnd() * Math.PI * 2; g[k * 2] = Math.cos(a); g[k * 2 + 1] = Math.sin(a); } return g; };
    const perlin = (g, P, x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      const q = (i, j, dx, dy) => { const k = ((((i % P) + P) % P) * P + (((j % P) + P) % P)) * 2; return g[k] * dx + g[k + 1] * dy; };
      const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
      const a = q(xi, yi, fx, fy), b = q(xi + 1, yi, fx - 1, fy), c = q(xi, yi + 1, fx, fy - 1), d = q(xi + 1, yi + 1, fx - 1, fy - 1);
      return ((a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v) * 1.6;
    };
    const P1 = 28, P2 = 56, g1 = grads(P1), g2 = grads(P2);
    for (let i = 0; i < T; i++) for (let j = 0; j < T; j++) {
      const u = i / T, v = j / T;
      t[i * T + j] = (perlin(g1, P1, u * P1, v * P1) + 0.5 * perlin(g2, P2, u * P2, v * P2)) / 1.5 * 0.13;
    }
    this.fineTile = t; this.fineT = T;
  }

  generate() {
    this.setupNoise();
    const NN = this.NN, H = this.heights, half = MAP_SIZE / 2;

    const RN = FAR_SIZE / 16 + 1, rh = new Float32Array(RN * RN);
    for (let i = 0; i < RN; i++) for (let j = 0; j < RN; j++) {
      const x = -FAR_SIZE / 2 + i * 16, z = -FAR_SIZE / 2 + j * 16;
      rh[i * RN + j] = Math.hypot(x, z) > 480 ? this.ranges(x, z) : 0;
    }
    this.rangeGrid = { h: rh, n: RN };
    const FN = FAR_N + 1, fh = new Float32Array(FN * FN);
    for (let i = 0; i < FN; i++) {
      const x = -FAR_SIZE / 2 + i * FAR_CELL;
      for (let j = 0; j < FN; j++) {
        const z = -FAR_SIZE / 2 + j * FAR_CELL;
        fh[i * FN + j] = this.coarse(x, z);
      }
    }
    const sm = new Float32Array(fh.length);
    for (let i = 0; i < FN; i++) for (let j = 0; j < FN; j++) {
      let s = 0, w = 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const ii = Math.min(FN - 1, Math.max(0, i + a)), jj = Math.min(FN - 1, Math.max(0, j + b));
        const k = (a === 0 && b === 0) ? 4 : (a === 0 || b === 0) ? 2 : 1;
        s += fh[ii * FN + jj] * k; w += k;
      }
      sm[i * FN + j] = s / w;
    }
    this.far = { heights: sm, n: FN, size: FAR_SIZE, cell: FAR_CELL };

    const C2 = 4, CN = N / C2 + 1;
    const cg = new Float32Array(CN * CN), lakeW = new Float32Array(CN * CN);
    for (let i = 0; i < CN; i++) for (let j = 0; j < CN; j++) {
      cg[i * CN + j] = this.coarse(-half + i * C2 * CELL, -half + j * C2 * CELL);
      lakeW[i * CN + j] = this._lakeW;
    }
    this.erode(cg, CN, C2 * CELL, half);
    const M2 = 2, MN = N / M2 + 1;
    const mg = new Float32Array(MN * MN);
    for (let i = 0; i < MN; i++) for (let j = 0; j < MN; j++) mg[i * MN + j] = this.mid(-half + i * M2 * CELL, -half + j * M2 * CELL);
    this.makeFineTile();
    const ft = this.fineTile, FT = this.fineT;
    this.lakeMask = new Float32Array(NN * NN);
    const LM = this.lakeMask;
    const border = 40;
    for (let ix = 0; ix < NN; ix++) {
      const x = -half + ix * CELL;
      const bx = half - Math.abs(x);
      const ci = Math.min(CN - 2, ix >> 2), ctx = ix / 4 - ci;
      const mi = Math.min(MN - 2, ix >> 1), mtx = ix / 2 - mi;
      const fo = ((ix + 2048 * FT) % FT) * FT;
      for (let iz = 0; iz < NN; iz++) {
        const i = ix * NN + iz;
        const cj = Math.min(CN - 2, iz >> 2), ctz = iz / 4 - cj, co = ci * CN + cj;
        const mj = Math.min(MN - 2, iz >> 1), mtz = iz / 2 - mj, mo = mi * MN + mj;
        let h = (cg[co] * (1 - ctx) + cg[co + CN] * ctx) * (1 - ctz) + (cg[co + 1] * (1 - ctx) + cg[co + CN + 1] * ctx) * ctz
          + (mg[mo] * (1 - mtx) + mg[mo + MN] * mtx) * (1 - mtz) + (mg[mo + 1] * (1 - mtx) + mg[mo + MN + 1] * mtx) * mtz
          + ft[fo + (iz % FT)];
        const b = Math.min(bx, half - Math.abs(-half + iz * CELL));
        if (b < border) { const z = -half + iz * CELL; h = lerp(this.farHeight(x, z), h, smoothstep(0, border, b)); }
        H[i] = h;
        const lw = (lakeW[co] * (1 - ctx) + lakeW[co + CN] * ctx) * (1 - ctz) + (lakeW[co + 1] * (1 - ctx) + lakeW[co + CN + 1] * ctx) * ctz;
        if (lw > 0) LM[i] = lw;
      }
    }

    this.carveLake();

    {
      const hu = POI.hut, hh = this.heightAt(hu.x, hu.z);
      this.stampEllipse(hu.x, hu.z, 11, 11, (x, z, i, e) => { H[i] = lerp(H[i], hh, smoothstep(1.45, 0.8, e)); });
    }

    this.buildTrails();

    this.carveStream();

    const mp = this.trailCurves[2].getPointAt(0.3);
    const muds = [{ x: mp.x, z: mp.z, rx: 7, rz: 11, depth: 0.4 }];
    this.muds = muds;
    for (const m of muds) this.stampEllipse(m.x, m.z, m.rx, m.rz, (x, z, i, e) => {
      const w = smoothstep(1.3, 0.6, e);
      H[i] -= m.depth * w * (0.8 + 0.2 * this.n1(x * 0.3, z * 0.3));
      if (e < 1.0) this.surface[i] = SURF.mud;
    }, 4);

    this.smoothTrailBeds();

    for (const m of muds) {
      let lo = 1e9, rim = 1e9;
      this.stampEllipse(m.x, m.z, m.rx, m.rz, (x, z, i, e) => { if (e < 0.7) lo = Math.min(lo, H[i]); });
      for (let a = 0; a < 32; a++) { const t = a / 32 * Math.PI * 2; rim = Math.min(rim, this.heightAt(m.x + Math.cos(t) * m.rx * 0.8, m.z + Math.sin(t) * m.rz * 0.8)); }
      const level = Math.min(lo + 0.12, rim - 0.03);
      if (level > lo + 0.03) this.water.push({ type: 'pool', x: m.x, z: m.z, rx: m.rx * 0.95, rz: m.rz * 0.95, level, muddy: true });
    }

    const q = POI.quarry;
    for (let ix = 1; ix < N; ix++) {
      const x = -half + ix * CELL;
      for (let iz = 1; iz < N; iz++) {
        const i = ix * NN + iz;
        if (this.surface[i] !== SURF.grass) continue;
        const z = -half + iz * CELL;
        const gx = (H[i + NN] - H[i - NN]) / (2 * CELL), gz = (H[i + 1] - H[i - 1]) / (2 * CELL);
        const slope = Math.hypot(gx, gz);
        if (slope > 0.72) { this.surface[i] = SURF.rock; continue; }
        const eq = Math.hypot((x - q.x) / q.rx, (z - q.z) / q.rz);
        if (eq < 1.05) { this.surface[i] = slope > 0.45 ? SURF.rock : SURF.sand; continue; }
        if (H[i] > 70 && slope > 0.35) this.surface[i] = SURF.rock;
      }
    }

    this.lakes = [this.lake];
    this.sites = [{ type: 'hut', id: 'hut', x: POI.hut.x, z: POI.hut.z, ax: POI.hut.x, az: POI.hut.z, yaw: POI.hut.yaw }];
    this.roads = [];
  }

  farHeight(x, z) {
    const f = this.far, n = f.n;
    const fx = Math.max(0, Math.min(n - 1.001, (x + f.size / 2) / f.cell));
    const fz = Math.max(0, Math.min(n - 1.001, (z + f.size / 2) / f.cell));
    const i0 = Math.floor(fx), j0 = Math.floor(fz), tx = fx - i0, tz = fz - j0, o = i0 * n + j0, g = f.heights;
    return (g[o] * (1 - tx) + g[o + n] * tx) * (1 - tz) + (g[o + 1] * (1 - tx) + g[o + n + 1] * tx) * tz;
  }

  carveLake() {
    const lk = POI.lake, H = this.heights;
    let shore = 1e9;
    for (let a = 0; a < 64; a++) {
      const t = a / 64 * Math.PI * 2;
      shore = Math.min(shore, this.heightAt(lk.x + Math.cos(t) * lk.rx * 1.12, lk.z + Math.sin(t) * lk.rz * 1.12));
    }
    const level = shore - 0.35;
    this.lake = { ...lk, level };
    this.stampEllipse(lk.x, lk.z, lk.rx, lk.rz, (x, z, i, e) => {
      if (e > 1.4) return;
      const n = this.n4(x * 0.05, z * 0.05) * 0.08;
      const bed = level - 0.25 - 1.6 * smoothstep(0.75, 0.2, e + n) - 0.3 * smoothstep(1.0, 0.8, e + n);
      const w = smoothstep(1.32, 0.95, e + n);
      H[i] = lerp(H[i], Math.min(H[i], bed), w);
      if (e + n < 1.12) this.surface[i] = H[i] < level + 0.05 ? (e + n < 0.8 ? SURF.mud : SURF.sand) : SURF.sand;
    }, 0);
    this.water.push({ type: 'lake', x: lk.x, z: lk.z, rx: lk.rx * 1.1, rz: lk.rz * 1.1, level });
  }

  carveStream() {
    const H = this.heights, NN = this.NN, half = MAP_SIZE / 2;
    const pts = STREAM.map(([x, z]) => new THREE.Vector3(x, 0, z));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const len = curve.getLength(), ns = Math.ceil(len / 1);
    const sp = curve.getSpacedPoints(ns);
    const n = sp.length, lakeLevel = this.lake.level, lk = this.lake, ford = POI.ford;
    const surfLevel = new Float32Array(n), width = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const p = sp[k], fordW = smoothstep(26, 6, Math.hypot(p.x - ford.x, p.z - ford.z));
      width[k] = (3.2 + 1.6 * (0.5 + 0.5 * this.n5(k * 0.02, 3.3))) * (0.25 + 0.75 * smoothstep(0, 25, k)) + fordW * 3.5;
    }
    const raw = sp.map((p, k) => {
      const a = sp[Math.max(0, k - 1)], b = sp[Math.min(n - 1, k + 1)];
      const tx = b.x - a.x, tz = b.z - a.z, tl = Math.hypot(tx, tz) || 1, W = width[k] + 3;
      let m = 1e9;
      for (let q = -4; q <= 4; q++) m = Math.min(m, this.heightAt(p.x - tz / tl * W * q / 4, p.z + tx / tl * W * q / 4));
      return m;
    });
    let hs = raw.slice();
    for (let pass = 0; pass < 3; pass++) {
      const o = hs.slice();
      for (let k = 0; k < n; k++) { let s = 0, c = 0; for (let j = -10; j <= 10; j++) { const kk = Math.max(0, Math.min(n - 1, k + j)); s += hs[kk]; c++; } o[k] = s / c; }
      hs = o;
    }
    for (let k = 0; k < n; k++) {
      hs[k] = Math.min(hs[k], raw[k]);
      if (k) hs[k] = Math.min(hs[k], hs[k - 1] - 0.002);
    }
    for (let k = 0; k < n; k++) hs[k] = Math.max(hs[k], lakeLevel + 0.45 + 0.004 * (n - 1 - k));
    for (let k = 0; k < n; k++) surfLevel[k] = lerp(hs[k] - 0.45, lakeLevel, smoothstep(n - 40, n - 1, k));
    const spread = bankSpread(surfLevel, raw);
    this.streamCurve = curve;
    this.streamPts = sp; this.streamLevel = surfLevel; this.streamWidth = width;
    this.cutChannel(sp, surfLevel, width, spread, lk, (x, z, k, u, out) => {
      const dF = Math.hypot(x - ford.x, z - ford.z);
      out[0] = smoothstep(24, 8, dF); out[1] = smoothstep(26, 8, dF); out[2] = smoothstep(10, 22, dF);
    }, (x, z) => 0.8 * this.n5(x * 0.15, z * 0.15) + 0.45 * this.n5(x * 0.47 + 7, z * 0.47));
    this.water.push({ type: 'stream', pts: sp, level: surfLevel, width, lake: this.lake });
  }

  buildTrails() {
    const NN = this.NN, H = this.heights, half = MAP_SIZE / 2;
    this.trailCurves = [];
    const trailSamples = [];
    const dist = new Float32Array(NN * NN).fill(1e9), th = new Float32Array(NN * NN);
    const wsum = new Float32Array(NN * NN), hsum = new Float32Array(NN * NN), wmax = new Float32Array(NN * NN);
    const touchedAll = [];
    for (let ti = 0; ti < TRAILS.length; ti++) {
      const t = TRAILS[ti];
      const pts = t.pts.map(([x, z]) => new THREE.Vector3(x, 0, z));
      const curve = new THREE.CatmullRomCurve3(pts, t.closed, 'centripetal');
      const len = curve.getLength();
      const ns = Math.ceil(len / 0.5);
      const sp = curve.getSpacedPoints(ns);
      this.trailCurves.push(curve);
      let hs = sp.map(p => this.heightAt(p.x, p.z));
      const passes = t.passes || (t.maxGrade ? 6 : 4), W = t.W || (t.maxGrade ? 30 : 18), sc = t.wide || 1;
      for (let pass = 0; pass < passes; pass++) {
        const o = new Array(hs.length);
        for (let k = 0; k < hs.length; k++) {
          let sum = 0, c = 0;
          for (let j = -W; j <= W; j++) {
            let kk = k + j;
            if (t.closed) kk = (kk + hs.length) % hs.length; else kk = Math.max(0, Math.min(hs.length - 1, kk));
            sum += hs[kk]; c++;
          }
          o[k] = sum / c;
        }
        hs = o;
      }
      const maxG = t.maxGrade ? Math.tan(t.maxGrade * Math.PI / 180) * (len / ns) : 0;
      if (maxG) {
        for (let k = 1; k < hs.length; k++) hs[k] = Math.min(hs[k], hs[k - 1] + maxG);
        for (let k = hs.length - 2; k >= 0; k--) hs[k] = Math.min(hs[k], hs[k + 1] + maxG);
      }
      if (!t.closed && trailSamples.length) {
        const nearestH = (p) => {
          let bd = 1e9, bh = 0;
          for (const ts of trailSamples) for (let k = 0; k < ts.sp.length; k++) {
            const d = (ts.sp[k].x - p.x) ** 2 + (ts.sp[k].z - p.z) ** 2;
            if (d < bd) { bd = d; bh = ts.hs[k]; }
          }
          return bd < 64 ? bh : null;
        };
        const h0 = nearestH(sp[0]), h1 = nearestH(sp[sp.length - 1]);
        const blend = 120;
        const d0 = h0 !== null ? h0 - hs[0] : 0, d1 = h1 !== null ? h1 - hs[hs.length - 1] : 0;
        for (let k = 0; k < hs.length; k++) {
          hs[k] += d0 * Math.max(0, 1 - k / blend) + d1 * Math.max(0, 1 - (hs.length - 1 - k) / blend);
        }
        if (maxG) {
          const e0 = hs[0], e1 = hs[hs.length - 1];
          for (let k = 1; k < hs.length; k++) hs[k] = Math.min(hs[k], hs[k - 1] + maxG);
          for (let k = hs.length - 2; k >= 0; k--) hs[k] = Math.min(hs[k], hs[k + 1] + maxG);
          hs[0] = e0; hs[hs.length - 1] = e1;
        }
      }
      if (maxG) {
        for (let pass = 0; pass < 3; pass++) {
          const o = hs.slice();
          for (let k = 1; k < hs.length - 1; k++) {
            let sum = 0, c = 0;
            for (let j = -12; j <= 12; j++) { const kk = Math.max(0, Math.min(hs.length - 1, k + j)); sum += hs[kk]; c++; }
            o[k] = sum / c;
          }
          hs = o;
        }
      }
      trailSamples.push({ sp, hs });
      const R = 6 * sc, touched = [];
      for (let k = 0; k < sp.length - 1; k++) {
        const a = sp[k], b = sp[k + 1];
        const ix0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - R + half) / CELL)), ix1 = Math.min(N, Math.ceil((Math.max(a.x, b.x) + R + half) / CELL));
        const iz0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - R + half) / CELL)), iz1 = Math.min(N, Math.ceil((Math.max(a.z, b.z) + R + half) / CELL));
        const abx = b.x - a.x, abz = b.z - a.z, ab2 = abx * abx + abz * abz;
        for (let ix = ix0; ix <= ix1; ix++) {
          const x = -half + ix * CELL;
          for (let iz = iz0; iz <= iz1; iz++) {
            const z = -half + iz * CELL;
            let u = ((x - a.x) * abx + (z - a.z) * abz) / ab2;
            u = Math.max(0, Math.min(1, u));
            const d = Math.hypot(x - (a.x + abx * u), z - (a.z + abz * u)) / sc;
            const i = ix * NN + iz;
            if (d < dist[i]) {
              if (dist[i] === 1e9) touched.push(i);
              dist[i] = d; th[i] = hs[k] + (hs[k + 1] - hs[k]) * u;
            }
          }
        }
      }
      for (const i of touched) {
        const d = dist[i];
        if (d <= 6) {
          const w = smoothstep(5.5, 2.4, d);
          if (wsum[i] === 0) touchedAll.push(i);
          wsum[i] += 1e-3 + w; hsum[i] += (1e-3 + w) * th[i];
          if (w > wmax[i]) wmax[i] = w;
          if (d < this.trailDist[i]) this.trailDist[i] = d;
        }
        dist[i] = 1e9;
      }
    }
    const detail = new Float32Array(touchedAll.length), weight = new Float32Array(touchedAll.length);
    touchedAll.forEach((i, k) => {
      const ix = Math.floor(i / NN), iz = i - ix * NN;
      const x = -half + ix * CELL, z = -half + iz * CELL;
      const dmin = this.trailDist[i], wm = wmax[i];
      H[i] = lerp(H[i], hsum[i] / wsum[i], wm);
      const rut = Math.exp(-(((dmin - 0.8) / 0.34) ** 2));
      detail[k] = wm * (-0.055 * rut + 0.02 * Math.exp(-((dmin / 0.5) ** 2)) + fbm(this.n2, x * 0.25, z * 0.25, 2) * 0.03);
      weight[k] = wm;
      H[i] += detail[k];
      if (dmin < 2.7) this.surface[i] = SURF.dirt;
    });
    this.trailBand = { list: Int32Array.from(touchedAll), detail, weight };
  }

  smoothTrailBeds(sigma = 2.0) {
    const { list, detail, weight } = this.trailBand;
    const H = this.heights, NN = this.NN, td = this.trailDist;
    const sc = sigma / CELL, R = Math.ceil(sc * 3);
    const ker = new Float32Array(2 * R + 1);
    for (let k = -R; k <= R; k++) ker[k + R] = Math.exp(-0.5 * (k / sc) ** 2);
    for (let k = 0; k < list.length; k++) H[list[k]] -= detail[k];
    const mw = (i) => smoothstep(3.2, 2.2, td[i]);
    const num = new Float32Array(NN * NN), den = new Float32Array(NN * NN);
    const need = new Uint8Array(NN * NN);
    for (let k = 0; k < list.length; k++) {
      const i = list[k], iz = i % NN;
      for (let d = -R; d <= R; d++) if (iz + d >= 0 && iz + d < NN) need[i + d] = 1;
    }
    for (let i = 0; i < need.length; i++) {
      if (!need[i]) continue;
      const ix = (i / NN) | 0;
      let sn = 0, sd = 0;
      for (let d = -R; d <= R; d++) {
        const jx = ix + d;
        if (jx < 0 || jx >= NN) continue;
        const j = i + d * NN, w = td[j] < 3.2 ? ker[d + R] * mw(j) : 0;
        sn += w * H[j]; sd += w;
      }
      num[i] = sn; den[i] = sd;
    }
    const out = new Float32Array(list.length);
    for (let k = 0; k < list.length; k++) {
      const i = list[k], iz = i % NN;
      let sn = 0, sd = 0;
      for (let d = -R; d <= R; d++) {
        const jz = iz + d;
        if (jz < 0 || jz >= NN) continue;
        sn += ker[d + R] * num[i + d]; sd += ker[d + R] * den[i + d];
      }
      out[k] = sd > 1e-3 ? sn / sd : H[i];
    }
    for (let k = 0; k < list.length; k++) { const i = list[k]; H[i] = lerp(H[i], out[k], weight[k]) + detail[k]; }
  }

  createCollider(RAPIER, world, groups, x = 0, z = 0) {
    super.createCollider(RAPIER, world, groups, x, z);
    const half = MAP_SIZE / 2, hgt = 400;
    for (const [wx, wz, hx, hz] of [[half + 1, 0, 1, half + 2], [-half - 1, 0, 1, half + 2], [0, half + 1, half + 2, 1], [0, -half - 1, half + 2, 1]]) {
      world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hgt, hz).setTranslation(wx, hgt / 2 - 50, wz).setFriction(0.2));
    }
    return this.collider;
  }
}
