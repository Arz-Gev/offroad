import * as THREE from 'three';
import { makeSimplex2D, mulberry32, fbm, ridged, smoothstep, lerp } from '../../noise.js';
import { Terrain, bankSpread, MAP_SIZE, CELL, N, SURF, FAR_SIZE, FAR_CELL, FAR_N } from '../../terrain.js';

export const HUB = { x: 0, z: 20, r: 32 };
export const SPAWN = { x: 9, z: 34, yaw: 0 };
export const HILL = { x: -30, z: -170, r: 108, h: 48 };
export const FOREST = { x0: -255, x1: -62, z0: -75, z1: 160 };
export const MUDZONE = { x: -8, z: 160, r: 95 };
export const POND = { x: 6, z: 158, rx: 24, rz: 15 };
export const MUD_HOLES = [
  { x: -22, z: 118, rx: 6, rz: 9, depth: 0.3 }, { x: -40, z: 168, rx: 7, rz: 10, depth: 0.5 },
  { x: -12, z: 215, rx: 8, rz: 7, depth: 0.7 }, { x: 34, z: 178, rx: 6, rz: 9, depth: 0.4 },
  { x: 27, z: 114, rx: 6, rz: 8, depth: 0.55 },
];
export const SPLASHES = [{ x: -38, z: 194, rx: 9, rz: 7, depth: 0.55 }, { x: 36, z: 138, rx: 7, rz: 9, depth: 0.45 }];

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
  { name: 'speed', closed: true, hw: 6.5, shoulder: 12, smooth: 70, passes: 6, maxGrade: 7, bank: true, pts: [[50, 120], [50, 40], [50, -60], [62, -125], [100, -168], [150, -174], [182, -135], [186, -60], [168, -10], [150, 30], [168, 75], [180, 120], [158, 162], [112, 172], [72, 150]] },
  { name: 'forest', closed: true, hw: 2.1, smooth: 14, passes: 4, pts: [[-58, 28], [-80, 10], [-98, -22], [-126, -48], [-160, -52], [-190, -30], [-204, 8], [-184, 46], [-210, 82], [-198, 124], [-160, 146], [-122, 128], [-132, 92], [-104, 70], [-78, 52]] },
  { name: 'mud', closed: true, hw: 3.2, smooth: 16, passes: 4, pts: [[0, 82], [-22, 118], [-42, 150], [-40, 168], [-38, 194], [-12, 215], [18, 222], [36, 200], [34, 178], [36, 138], [26, 112], [14, 92]] },
  { name: 'outer', closed: false, maxGrade: 16, pts: [[140, -186], [180, -198], [222, -214], [268, -238], [322, -214], [372, -150], [404, -60], [412, 40], [396, 140], [338, 198],
    [262, 238], [196, 300], [120, 338], [30, 352], [-70, 340], [-170, 318], [-236, 300], [-286, 314], [-324, 302], [-354, 258], [-372, 170],
    [-390, 60], [-388, -40], [-356, -128], [-282, -146], [-220, -196], [-160, -268], [-80, -312], [0, -296], [56, -246], [100, -204], [140, -186]] },
  { name: 'west', closed: false, maxGrade: 16, pts: [[-204, 8], [-250, -4], [-310, 10], [-389, 30]] },
  { name: 'spiral', closed: false, maxGrade: 15, pts: spiralPts() },
  { name: 'gully', closed: false, free: true, maxGrade: 27, hw: 3.4, smooth: 10, passes: 3, surf: 'rock', pts: [[-30, -72], [-31, -100], [-30, -130], [-30, -160]] },
  { name: 'ridge', closed: false, free: true, maxGrade: 31, hw: 3.0, smooth: 8, passes: 3, surf: 'rock', pts: [[60, -180], [30, -178], [5, -174], [-22, -170]] },
  { name: 'switchback', closed: false, maxGrade: 14, hw: 3.2, smooth: 20, passes: 5, pts: switchbackPts() },
  { name: 'pondFord', closed: false, hw: 2.8, smooth: 12, passes: 3, pts: [[12, 95], [6, 128], [6, 158], [6, 190], [16, 220]] },
  { name: 'roadEast', closed: false, hw: 4, smooth: 16, passes: 4, pts: [[24, 22], [38, 26], [50, 30]] },
  { name: 'roadNorth', closed: false, hw: 4, smooth: 20, passes: 4, pts: [[0, -10], [-8, -40], [-24, -62], [-30, -72]] },
  { name: 'roadSouth', closed: false, hw: 4, smooth: 16, passes: 4, pts: [[0, 50], [0, 66], [0, 82]] },
  { name: 'roadWest', closed: false, hw: 4, smooth: 16, passes: 4, pts: [[-28, 22], [-44, 26], [-58, 28]] },
];
function switchbackPts() {
  const c = HILL, pts = [[-30, -72]];
  const a0 = Math.atan2(-72 - c.z, -30 - c.x), R0 = 98, turns = 1.2;
  for (let k = 1; k <= 24; k++) {
    const f = k / 24, a = a0 + f * turns * Math.PI * 2, r = R0 * (1 - f) + 8 * f;
    pts.push([Math.round(c.x + Math.cos(a) * r), Math.round(c.z + Math.sin(a) * r)]);
  }
  return pts;
}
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
    const { n1, n2, n3, n4, n5, n6 } = this;
    const r = Math.hypot(x, z), rb = Math.max(Math.abs(x), Math.abs(z));
    const wCore = smoothstep(300, 235, r);
    const base = r < 1400 ? fbm(n1, x * 0.0055, z * 0.0055, 4) * 10 : 0;
    const lk = POI.lake, el = Math.hypot((x - lk.x) / lk.rx, (z - lk.z) / lk.rz);
    this._lakeW = el < 1.4 ? smoothstep(1.35, 0.8, el) : 0;
    const dm = Math.hypot(x - MUDZONE.x, z - MUDZONE.z), wm = dm < MUDZONE.r * 1.3 ? smoothstep(MUDZONE.r * 1.3, MUDZONE.r * 0.6, dm) : 0;
    let core = base * 0.7 * (1 - 0.85 * wm);
    if (wCore > 0) {
      const dh = Math.hypot(x - HILL.x, z - HILL.z);
      if (dh < HILL.r) {
        const hs = smoothstep(HILL.r, HILL.r * 0.12, dh);
        core += HILL.h * hs * (0.55 + 0.45 * hs) * (0.8 + 0.2 * ridged(n2, x * 0.018, z * 0.018, 3)) + 4 * hs * ridged(n5, x * 0.05, z * 0.05, 2);
      }
      core -= 2.5 * wm;
      const fx = Math.max(FOREST.x0 - x, 0, x - FOREST.x1), fz = Math.max(FOREST.z0 - z, 0, z - FOREST.z1);
      const wf = smoothstep(30, 0, Math.hypot(fx, fz));
      if (wf > 0) core += wf * (fbm(n4, x * 0.02, z * 0.02, 3) * 4 + 2);
      if (wCore >= 1) return core;
    }
    let outer = base + (fbm(n4, x * 0.0028, z * 0.0028, 3) * 18 + fbm(n5, x * 0.009, z * 0.009, 2) * 5) * (1 - smoothstep(900, 1600, r));
    const ring = smoothstep(150, 200, r) * smoothstep(290, 220, r);
    if (ring > 0) {
      const gaps = smoothstep(0.15, 0.55, Math.abs(Math.sin(Math.atan2(z, x) * 2.5 + 0.6)));
      if (gaps > 0) outer += ring * gaps * (9 + 12 * ridged(n5, x * 0.012, z * 0.012, 3));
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
    return wCore > 0 ? lerp(outer, core, wCore) : outer;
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

    const hubH = this.heightAt(HUB.x, HUB.z);
    this.stampEllipse(HUB.x, HUB.z, HUB.r, HUB.r, (x, z, i) => {
      const d = Math.hypot(x - HUB.x, z - HUB.z);
      H[i] = lerp(H[i], hubH + fbm(this.n3, x * 0.22, z * 0.22, 2) * 0.04, smoothstep(HUB.r + 26, HUB.r - 4, d));
      if (d < HUB.r) this.surface[i] = SURF.dirt;
    }, 30);

    this.buildTrails();

    this.carveStream();

    const muds = MUD_HOLES.map(m => ({ ...m }));
    this.muds = muds;
    for (const m of [...muds, ...SPLASHES]) this.stampEllipse(m.x, m.z, m.rx, m.rz, (x, z, i, e) => {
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
    for (const m of SPLASHES) {
      let lo = 1e9;
      this.stampEllipse(m.x, m.z, m.rx, m.rz, (x, z, i, e) => { if (e < 0.7) lo = Math.min(lo, H[i]); });
      this.water.push({ type: 'pool', x: m.x, z: m.z, rx: m.rx * 1.05, rz: m.rz * 1.05, level: lo + m.depth * 0.75, muddy: true });
    }

    this.carvePond();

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
        if (H[i] > 70 && slope > 0.35) { this.surface[i] = SURF.rock; continue; }
        if (slope > 0.3 && Math.hypot(x - HILL.x, z - HILL.z) < HILL.r * 0.85) this.surface[i] = SURF.rock;
      }
    }

    this.lakes = [this.lake, this.pond];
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
    const touchedAll = [], rock = new Uint8Array(NN * NN), rockLane = new Uint8Array(NN * NN);
    for (let ti = 0; ti < TRAILS.length; ti++) {
      const t = TRAILS[ti];
      const pts = t.pts.map(([x, z]) => new THREE.Vector3(x, 0, z));
      const curve = new THREE.CatmullRomCurve3(pts, t.closed, 'centripetal');
      const len = curve.getLength();
      const ns = Math.ceil(len / 0.5);
      const sp = curve.getSpacedPoints(ns);
      this.trailCurves.push(curve);
      let hs = sp.map(p => this.heightAt(p.x, p.z));
      const passes = t.passes || 6, W = t.smooth || 30, hw = t.hw || 2.7;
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
      if (!t.closed && !t.free && trailSamples.length) {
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
      const bank = new Float32Array(sp.length), inX = new Float32Array(sp.length), inZ = new Float32Array(sp.length);
      if (t.bank) for (let k = 0; k < sp.length; k++) {
        const m = sp.length, a = sp[(k - 16 + m) % m], c = sp[(k + 16) % m], b = sp[k];
        const ux = b.x - a.x, uz = b.z - a.z, vx = c.x - b.x, vz = c.z - b.z;
        const lu = Math.hypot(ux, uz) || 1, lv = Math.hypot(vx, vz) || 1;
        const dx = vx / lv - ux / lu, dz = vz / lv - uz / lu, dl = Math.hypot(dx, dz);
        const curv = dl / ((lu + lv) / 2);
        if (dl > 1e-6) { inX[k] = dx / dl; inZ[k] = dz / dl; bank[k] = Math.min(0.2, curv * 11); }
      }
      if (t.bank) for (let pass = 0; pass < 4; pass++) {
        const o = bank.slice(), m = sp.length;
        for (let k = 0; k < m; k++) { let sum = 0; for (let j = -20; j <= 20; j++) sum += bank[(k + j + m) % m]; o[k] = sum / 41; }
        bank.set(o);
      }
      const sh = t.shoulder || 3.1, R = hw + sh + 0.8, touched = [], off = hw - 2.7, wide = off > 0 ? 1.2 : 0;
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
            const px = a.x + abx * u, pz = a.z + abz * u;
            const d = Math.max(wide, Math.hypot(x - px, z - pz) - off);
            const i = ix * NN + iz;
            if (d < dist[i]) {
              if (dist[i] === 1e9) touched.push(i);
              dist[i] = d; th[i] = hs[k] + (hs[k + 1] - hs[k]) * u;
              if (bank[k]) th[i] -= bank[k] * ((x - px) * inX[k] + (z - pz) * inZ[k]);
              rock[i] = t.surf === 'rock' ? 1 : 0;
            }
          }
        }
      }
      for (const i of touched) {
        const d = dist[i];
        if (rock[i] && d < 3.4) rockLane[i] = 1;
        if (d <= 2.9 + sh) {
          const w = smoothstep(2.4 + sh, 2.4, d);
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
      if (dmin < 2.7) this.surface[i] = rockLane[i] ? SURF.rock : SURF.dirt;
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

  carvePond() {
    const p = POND, H = this.heights;
    let rim = 1e9;
    for (let a = 0; a < 64; a++) { const t = a / 64 * Math.PI * 2; rim = Math.min(rim, this.heightAt(p.x + Math.cos(t) * p.rx * 1.15, p.z + Math.sin(t) * p.rz * 1.15)); }
    const level = rim - 0.25;
    this.pond = { ...p, level };
    this.stampEllipse(p.x, p.z, p.rx, p.rz, (x, z, i, e) => {
      if (e > 1.4) return;
      const ford = smoothstep(4.5, 2.5, Math.abs(x - p.x));
      const bed = level - 0.2 - lerp(1.5 * smoothstep(0.9, 0.3, e), 0.25, ford);
      H[i] = lerp(H[i], Math.min(H[i], bed), smoothstep(1.5, 0.95, e));
      if (e < 1.12) this.surface[i] = e < 0.85 ? SURF.mud : SURF.sand;
    }, 0);
    this.water.push({ type: 'lake', x: p.x, z: p.z, rx: p.rx * 1.1, rz: p.rz * 1.1, level });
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
