import { Terrain, Path, MAP_SIZE, CELL, N, SURF, FAR_SIZE, FAR_CELL, FAR_N } from '../terrain.js';
import { smoothstep, lerp, fbm, ridged, makeSimplex2D } from '../noise.js';
import { banks, roughen } from '../relief.js';
import { wallow, flood, Mire } from '../mire.js';
import { ROAD_CLASS } from './roadNet.js';
import { WALK, cornerAt } from './corners.js';

const HALF = MAP_SIZE / 2, NN = N + 1, DN = MAP_SIZE + 1, EDGE = 2.85, DRY = -1e9;
const rag = makeSimplex2D(7529), wearN = makeSimplex2D(7517), hole = makeSimplex2D(7523), bar = makeSimplex2D(8219);
const WEAR = { main: 1, side: 0.94, street: 0.96, lane: 0.82 };

const even = (d, half) => (d < half ? d * EDGE / half : d + EDGE - half);

export class RegionTerrain extends Terrain {
  static fromData(win) {
    const t = Object.assign(Object.create(RegionTerrain.prototype), {
      world: null, ox: win.ox, oz: win.oz, NN, heights: win.heights, surface: win.surface, trailDist: win.trailDist,
      mire: win.mire, pave: win.pave, far: win.far, water: win.water, sites: win.sites, muds: win.muds, lakes: win.lakes, lake: null, wetLevel: win.wetLevel, wetFlow: win.wetFlow,
    });
    t.roads = win.roads.map(r => ({ key: r.key, path: new Path(r.xs, r.zs), hs: r.hs, spur: r.spur }));
    t.trailCurves = t.roads.map(r => r.path);
    t.wetland = new Mire(t.mire);
    return t;
  }

  generate() {
    const W = this.world, H = this.heights, ox = this.ox, oz = this.oz, times = this.times = {};
    let tt = performance.now();
    const lap = k => { const t = performance.now(); times[k] = Math.round(t - tt); tt = t; };
    const FN = FAR_N + 1, fh = new Float32Array(FN * FN);
    for (let i = 0; i < FN; i++) for (let j = 0; j < FN; j++) fh[i * FN + j] = W.macro(ox - FAR_SIZE / 2 + i * FAR_CELL, oz - FAR_SIZE / 2 + j * FAR_CELL);
    this.setFar(fh);
    lap('far');
    this.shape();
    lap('heights');
    this.lakes = []; this.lake = null;
    const roads = W.roadsIn(ox - HALF, oz - HALF, ox + HALF, oz + HALF, 20), lines = W.linesIn(ox - HALF - 44, oz - HALF - 44, ox + HALF + 44, oz + HALF + 44);
    this.layPads();
    this.layRoads(roads);
    banks(this);
    this.layWalks();
    this.dress();
    lap('roads');
    this.carveWater(lines);
    lap('water');
    this.stones();
    lap('surfaces');
    this.tarmac();
    const calm = (x, z) => (W.places.near(x + ox, z + oz) ? 1.2 : W.useAt(x + ox, z + oz) > 1 ? 0.9 : 0);
    wallow(this, { less: (x, z) => 0.18 + calm(x, z) });
    lap('mud');
    roughen(this);
    lap('relief');
    flood(this);
    this.settleWater();
    lap('puddles');
  }

  shape() {
    const W = this.world, ox = this.ox, oz = this.oz, CN = N / 4 + 1, MN = N / 2 + 1, cg = new Float32Array(CN * CN), mg = new Float32Array(MN * MN), amp = new Float32Array(CN * CN * 2);
    for (let i = 0; i < CN; i++) for (let j = 0; j < CN; j++) cg[i * CN + j] = W.macro(ox - HALF + i * 2, oz - HALF + j * 2);
    for (let i = 0; i < CN; i++) for (let j = 0; j < CN; j++) {
      const a = Math.max(0, i - 2), b = Math.min(CN - 1, i + 2), c = Math.max(0, j - 2), d = Math.min(CN - 1, j + 2), o = (i * CN + j) * 2;
      amp[o] = Math.hypot((cg[b * CN + j] - cg[a * CN + j]) / ((b - a) * 2), (cg[i * CN + d] - cg[i * CN + c]) / ((d - c) * 2));
      const use = W.pick(W.data.use, ox - HALF + i * 2, oz - HALF + j * 2);
      amp[o + 1] = Math.max(use > 1 ? 1 : use ? 0.55 : 0, W.lakeAt(ox - HALF + i * 2, oz - HALF + j * 2) ? 0.6 : 0);
    }
    for (let i = 0; i < MN; i++) for (let j = 0; j < MN; j++) {
      const o = ((i >> 1) * CN + (j >> 1)) * 2;
      mg[i * MN + j] = W.detail(ox - HALF + i, oz - HALF + j, amp[o], amp[o + 1]);
    }
    this.setHeights(cg, mg, W.fineTile, W.fineT);
  }

  layPads() {
    const P = this.world.places, ox = this.ox, oz = this.oz, H = this.heights;
    const flat = (r, y, reach, cut, fill) => {
      const R = Math.hypot(r.w, r.d) / 2 + reach, x0 = r.x - ox, z0 = r.z - oz;
      for (let ix = Math.max(0, Math.ceil((x0 - R + HALF) / CELL)); ix <= Math.min(N, (x0 + R + HALF) / CELL); ix++) for (let iz = Math.max(0, Math.ceil((z0 - R + HALF) / CELL)); iz <= Math.min(N, (z0 + R + HALF) / CELL); iz++) {
        const X = ix * CELL - HALF + ox, Z = iz * CELL - HALF + oz, e = P.outside(r, X, Z);
        if (e > reach) continue;
        const i = ix * NN + iz, t = y(X, Z), o = Math.max(0, e - 0.9);
        H[i] = Math.max(t - o * fill, Math.min(t + o * cut, H[i]));
      }
    };
    for (const b of P.within(P.list, ox - HALF, oz - HALF, ox + HALF, oz + HALF)) if (b.type !== 'keep') flat(b, () => b.y - 0.12, 6, 0.85, 0.6);
    for (const a of P.within(P.areas, ox - HALF, oz - HALF, ox + HALF, oz + HALF)) flat(a, (X, Z) => { const k = Math.max(0, Math.min(1, P.along(a, X, Z))); return a.y1 + (a.y0 - a.y1) * k; }, 4, 0.8, 0.6);
  }

  dress() {
    const P = this.world.places, ox = this.ox, oz = this.oz, S = this.surface, D = this.trailDist, cls = this.roadClass, more = this.bends;
    this.lots = new Uint8Array(NN * NN);
    for (const a of P.within(P.areas, ox - HALF, oz - HALF, ox + HALF, oz + HALF)) {
      const R = Math.hypot(a.w, a.d) / 2, x0 = a.x - ox, z0 = a.z - oz, hard = a.surface !== 'gravel';
      for (let ix = Math.max(0, Math.ceil((x0 - R + HALF) / CELL)); ix <= Math.min(N, (x0 + R + HALF) / CELL); ix++) for (let iz = Math.max(0, Math.ceil((z0 - R + HALF) / CELL)); iz <= Math.min(N, (z0 + R + HALF) / CELL); iz++) {
        const i = ix * NN + iz, X = ix * CELL - HALF + ox, Z = iz * CELL - HALF + oz, e = P.outside(a, X, Z) + (hard ? 0 : 0.35 * rag(X * 0.5, Z * 0.5));
        if (e > (hard ? 0.3 : 0) || D[i] < EDGE) continue;
        if (hard) { S[i] = SURF.asphalt; D[i] = 2; if (cls[i] === 0) more.push(i); cls[i] = 4; } else { S[i] = SURF.gravel; this.lots[i] = 255; D[i] = Math.min(D[i], 4.5); }
      }
    }
    if (more.length) { const l = new Int32Array(this.roadCells.length + more.length); l.set(this.roadCells); l.set(more, this.roadCells.length); this.roadCells = l; }
  }

  layWalks() {
    const { walk, walkAt, trailDist: D, heights: H } = this;
    for (const i of walkAt) if (D[i] >= EDGE && walk[i] > -1e8) { H[i] = walk[i]; this.surface[i] = SURF.asphalt; }
    const cls = this.roadClass;
    this.bends = [];
    for (const q of this.world.corners) {
      const x0 = q.x - this.ox, z0 = q.z - this.oz, R = q.T + 1.5;
      if (Math.abs(x0) > HALF + R || Math.abs(z0) > HALF + R) continue;
      for (let ix = Math.max(0, Math.ceil((x0 - R + HALF) / CELL)); ix <= Math.min(N, (x0 + R + HALF) / CELL); ix++) for (let iz = Math.max(0, Math.ceil((z0 - R + HALF) / CELL)); iz <= Math.min(N, (z0 + R + HALF) / CELL); iz++) {
        const i = ix * NN + iz, e = D[i] < EDGE ? null : cornerAt(q, ix * CELL - HALF + this.ox, iz * CELL - HALF + this.oz);
        if (!e) continue;
        this.surface[i] = SURF.asphalt;
        if (e.d > q.R - 0.1) { H[i] = e.y - 0.02; D[i] = 2.4; if (cls[i] === 0) this.bends.push(i); cls[i] = 4; } else if (e.d > q.R - WALK - 0.3) H[i] = e.y + 0.1;
      }
    }
  }

  layRoads(runs) {
    const walk = this.walk = new Float32Array(NN * NN).fill(DRY), walkAt = this.walkAt = [], walks = this.world.places.walks;
    const H = this.heights, D = this.trailDist, ox = this.ox, oz = this.oz, W = this.world;
    const cls = this.roadClass = new Uint8Array(NN * NN), dist = new Float32Array(NN * NN).fill(1e9), th = new Float32Array(NN * NN), near = new Float32Array(NN * NN).fill(1e9), wild = new Uint8Array(NN * NN);
    const wsum = new Float32Array(NN * NN), hsum = new Float32Array(NN * NN), wmax = new Float32Array(NN * NN), all = [];
    this.roads = []; this.trailCurves = [];
    for (const { road: r, a, b } of runs) {
      const hw = r.half, R = 11 + Math.max(0, hw - EDGE), paved = !!walks[r.id], rank = paved ? 4 : ROAD_CLASS[r.class].rank + 1, touched = [], hard = r.surface === 'asphalt' ? 1 : 0;
      const xs = new Float64Array(b - a + 1), zs = new Float64Array(b - a + 1), hs = new Float64Array(b - a + 1);
      for (let k = a; k <= b; k++) { xs[k - a] = r.xs[k] - ox; zs[k - a] = r.zs[k] - oz; hs[k - a] = r.ys[k]; }
      const path = new Path(xs, zs);
      this.roads.push({ key: `${r.id}_${a}`, path, hs, spur: r.class === 'track' }); this.trailCurves.push(path);
      for (let k = 0; k < b - a; k++) {
        const s = (a + k + 0.5) * r.step;
        if (r.bridges.some(q => s > q.s0 && s < q.s1)) continue;
        this.nearSegment(xs[k], zs[k], xs[k + 1], zs[k + 1], R, hs[k], hs[k + 1], dist, th, touched);
      }
      for (const i of touched) {
        const e = even(dist[i], hw), fill = th[i] > H[i] + 0.3;
        if (paved && dist[i] < hw + 2.2 && dist[i] > hw - 0.3) { if (walk[i] === DRY) walkAt.push(i); walk[i] = Math.max(walk[i], th[i] + 0.1); }
        dist[i] = 1e9;
        if (e > 6 && !(fill && e <= 11)) continue;
        const w = fill ? smoothstep(11, 2.4, e) : smoothstep(5.5, 2.4, e), q = w * (0.02 + Math.exp(-((e / 2.6) ** 2)));
        if (wsum[i] === 0) all.push(i);
        wsum[i] += 1e-5 + q; hsum[i] += (1e-5 + q) * th[i];
        if (w > wmax[i]) wmax[i] = w;
        const was = cls[i] > 2 ? 1 : 0, first = near[i] === 1e9, inside = e < EDGE, held = near[i] < EDGE;
        if (first || (inside && held && was !== hard ? hard > was : e < near[i])) { near[i] = e; cls[i] = rank; wild[i] = r.climb ? 1 : 0; }
      }
    }
    for (const i of all) {
      const ix = i / NN | 0, iz = i - ix * NN, X = ix * CELL - HALF + ox, Z = iz * CELL - HALF + oz, e = near[i], wm = wmax[i], c = cls[i];
      H[i] = lerp(H[i], hsum[i] / wsum[i], wm);
      D[i] = e;
      if (wild[i]) H[i] += wm * (0.34 * (ridged(W.n5, X * 0.13, Z * 0.13, 2) - 0.5) + 0.12 * fbm(W.n2, X * 0.6, Z * 0.6, 2));
      if (c === 1) H[i] += wm * (-0.07 * Math.exp(-(((e - 1.78) / 0.62) ** 2)) + 0.05 * Math.exp(-((e / 0.7) ** 2)) + fbm(W.n2, X * 0.25, Z * 0.25, 2) * 0.05);
      else if (c === 2) H[i] += wm * (-0.028 * Math.exp(-(((e - 1.15) / 0.4) ** 2)) + 0.03 * (1 - Math.min(1, e / 2.8) ** 2) + fbm(W.n2, X * 0.3, Z * 0.3, 2) * 0.025);
      if (e < 2.7) this.surface[i] = c === 1 ? SURF.dirt : SURF.gravel;
    }
    this.roadCells = Int32Array.from(all);
  }

  carveWater(runs) {
    const H = this.heights, D = this.trailDist, S = this.surface, ox = this.ox, oz = this.oz, W = this.world;
    const lv = this.wetLevel = new Float32Array(DN * DN).fill(DRY), fl = this.wetFlow = new Int8Array(DN * DN * 2);
    const cut = new Float32Array(NN * NN).fill(1e9), brim = new Float32Array(NN * NN).fill(DRY), bed = new Uint8Array(NN * NN), touched = [];
    const near = new Float32Array(NN * NN).fill(1e9), along = new Float32Array(NN * NN);
    const sunk = (X, Z, by) => { const l = W.lakeAt(X, Z); return !!l && W.macro(X, Z) < l.level - by; };
    for (const run of runs) {
      const { line } = run, open = k => sunk(line.xs[k], line.zs[k], 0.7);
      let { a, b } = run;
      while (a < b && open(a) && open(a + 1)) a++;
      while (b > a && open(b) && open(b - 1)) b--;
      if (b - a < 2) continue;
      const big = line.kind === 'river', R = big ? 46 : 20, got = [];
      const xs = [], zs = [];
      for (let k = a; k <= b; k++) { xs.push(line.xs[k] - ox); zs.push(line.zs[k] - oz); }
      for (let k = 0; k < b - a; k++) this.nearSegment(xs[k], zs[k], xs[k + 1], zs[k + 1], R, k, k + 1, near, along, got);
      for (const i of got) {
        const d = near[i], f = along[i], k = Math.min(b - a - 1, f | 0), u = f - k, p = a + k;
        near[i] = 1e9;
        const w = line.ws[p] + (line.ws[p + 1] - line.ws[p]) * u, L = line.ys[p] + (line.ys[p + 1] - line.ys[p]) * u;
        const ix = i / NN | 0, iz = i - ix * NN, X = ix * CELL - HALF + ox, Z = iz * CELL - HALF + oz;
        const n = bar(X * 0.05, Z * 0.05) * 0.7 + bar(X * 0.17, Z * 0.17) * 0.3, e = d + (big ? 1.7 : 0.32 * w) * (0.5 + 0.5 * n) * smoothstep(0.3 * w, 0.9 * w, d);
        if (cut[i] === 1e9) touched.push(i);
        let top, low = DRY;
        if (e < w) {
          const q = 1 - (e / w) ** 2, deep = big ? 0.35 + 1.05 * q + 0.35 * n * q : Math.min(0.75, 0.2 + 0.2 * w) * (0.35 + 0.65 * q) + 0.1 * n * q;
          top = low = L - Math.max(0.06, deep * Math.min(1, (w - e) / (big ? 2.2 : 0.7) + 0.15));
          if (!bed[i]) bed[i] = 1;
        } else {
          const o = e - w, flat = big ? 2.5 + 3.5 * Math.max(0, n + 0.25) : 0.35 + 0.4 * w;
          top = L + 0.1 + (o < flat ? 0.09 * o : 0.09 * flat + (o - flat) * (big ? 0.62 : 0.85) + 0.012 * (o - flat) ** 2);
          if (o < flat && bed[i] === 0) bed[i] = 2;
          low = L + 0.16 * Math.min(1, o * 2) - Math.max(0, o - 2.5) * 0.3 - Math.max(0, o - 2.5) ** 2 * 0.02;
        }
        if (top < cut[i]) cut[i] = top;
        if (low > brim[i]) brim[i] = low;
        if (((ix | iz) & 1) === 0 && d < w + 0.6) {
          const c = (iz >> 1) * DN + (ix >> 1);
          if (L > lv[c]) {
            const tx = xs[k + 1] - xs[k], tz = zs[k + 1] - zs[k], l = Math.hypot(tx, tz) || 1, drop = (line.ys[p] - line.ys[p + 1]) / l;
            const v = Math.min(big ? 2.6 : 2.2, (big ? 0.8 : 0.35) + drop * (big ? 60 : 30)) * (1 - 0.7 * (d / (w + 0.6)) ** 2) / l * 40;
            lv[c] = L; fl[c * 2] = Math.round(tx * v); fl[c * 2 + 1] = Math.round(tz * v);
          }
        }
      }
      this.water.push(this.ribbon(line, a, b));
    }
    for (const i of touched) {
      if (D[i] < 3.3 || sunk((i / NN | 0) * CELL - HALF + ox, (i % NN) * CELL - HALF + oz, 0.25)) continue;
      const soft = D[i] < 5 ? smoothstep(3.3, 5, D[i]) : 1, h = H[i], low = Math.min(brim[i], cut[i]);
      let v = Math.min(h, cut[i]);
      if (v < low) v = low;
      H[i] = lerp(h, v, soft);
      if (bed[i] && soft > 0.5 && Math.abs(v - h) + (bed[i] === 1 ? 1 : 0) > 0.02) S[i] = SURF.sand;
      else if (bed[i] === 2 && soft > 0.5) S[i] = SURF.sand;
    }
    for (let x = 0; x < DN; x++) for (let z = 0; z < DN; z++) {
      const l = W.lakeAt(x - HALF + ox, z - HALF + oz);
      if (!l) continue;
      const i = x * 2 * NN + z * 2, c = z * DN + x;
      if (H[i] < l.level + 0.45) for (const q of [i, i + 1, i + NN, i + NN + 1]) if (q < S.length && D[q] > 3.3) S[q] = SURF.sand;
      if (H[i] < l.level) { lv[c] = l.level; fl[c * 2] = fl[c * 2 + 1] = 0; }
    }
  }

  ribbon(line, a, b) {
    const pts = [], level = [], width = [];
    for (let k = a; k <= b; k++) { pts.push({ x: line.xs[k] - this.ox, y: 0, z: line.zs[k] - this.oz }); level.push(line.ys[k]); width.push(line.ws[k]); }
    return { type: 'stream', pts, level, width, along0: a * 2 + 1e-3, lake: null };
  }

  stones() {
    const H = this.heights, S = this.surface, bank = this.bank, ox = this.ox, oz = this.oz;
    for (let ix = 1; ix < N; ix++) for (let iz = 1; iz < N; iz++) {
      const i = ix * NN + iz;
      if (S[i] !== SURF.grass || bank[i] >= 90) continue;
      const gx = H[i + NN] - H[i - NN], gz = H[i + 1] - H[i - 1], s2 = gx * gx + gz * gz, h = H[i];
      if (s2 < 0.5) continue;
      const need = 1.02 - 0.2 * smoothstep(380, 760, h);
      if (s2 < (need - 0.14) ** 2) continue;
      if (Math.sqrt(s2) > need + 0.14 * wearN((ix * CELL + ox) * 0.03, (iz * CELL + oz) * 0.03)) S[i] = SURF.rock;
    }
  }

  tarmac() {
    const H = this.heights, S = this.surface, D = this.trailDist, cls = this.roadClass, ox = this.ox, oz = this.oz, names = ['', 'track', 'gravel', 'lane', 'street', 'side', 'main'];
    const out = this.pave = new Uint8Array(DN * DN * 4);
    for (const i of this.roadCells) {
      const c = cls[i], td = D[i];
      if (c < 3 || td > 5.2) continue;
      const ix = i / NN | 0, iz = i - ix * NN, X = ix * CELL - HALF + ox, Z = iz * CELL - HALF + oz, wear = WEAR[names[c]], town = c === 4, ragged = (1 - wear) * 1.6;
      const side = 0.5 + (EDGE + 0.05 * rag(X * 0.31, Z * 0.31) - ragged * (0.5 + 0.5 * rag(X * 0.12, Z * 0.12)) - td + (town ? 1.1 : 0)) / 1.3;
      if (!((ix | iz) & 1)) {
        const o = ((iz >> 1) * DN + (ix >> 1)) * 4, pit = smoothstep(0.55, 0.85, hole(X * 0.29, Z * 0.29) * 0.75 + 0.35 * wearN(X * 0.7, Z * 0.7)) * (1 - wear) * 3;
        out[o] = Math.round(255 * Math.max(0, Math.min(1, side)));
        out[o + 1] = Math.round(255 * Math.min(1, pit));
        out[o + 2] = Math.round(255 * Math.min(1, wear + 0.05 * wearN(X * 0.01, Z * 0.01)) * smoothstep(5, 3.4, td));
        out[o + 3] = c > 4 ? 0 : 255;
      }
      if (td > 3.9) continue;
      const top = 0.05 * (1 - Math.min(1, td / 3) ** 2), low = -0.06 + 0.02 * rag(X * 0.6, Z * 0.6);
      H[i] += lerp(low, top, smoothstep(0.36, 0.56, side)) * smoothstep(3.9, 3.2, td);
      if (S[i] !== SURF.rock) S[i] = side > 0.5 ? SURF.asphalt : td < 3.6 ? SURF.gravel : S[i];
    }
  }

  settleWater() {
    const lv = this.wetLevel, M = this.mire, H = this.heights;
    for (let c = 0; c < lv.length; c++) if (lv[c] > DRY) { const x = c % DN, z = (c - x) / DN; if (H[x * 2 * NN + z * 2] < lv[c]) M[c * 4] = 0; }
    const pave = this.pave, P = this.world.places, { ox, oz } = this;
    for (let c = 0; c < lv.length; c++) if (pave[c * 4 + 2] > 0 && M[c * 4] > 116) M[c * 4] = 116;
    for (const b of P.within(P.list, ox - HALF, oz - HALF, ox + HALF, oz + HALF)) {
      const R = Math.hypot(b.w, b.d) / 2 + 4, x0 = b.x - ox + HALF, z0 = b.z - oz + HALF;
      for (let x = Math.max(0, Math.ceil(x0 - R)); x <= Math.min(DN - 1, x0 + R); x++) for (let z = Math.max(0, Math.ceil(z0 - R)); z <= Math.min(DN - 1, z0 + R); z++) if (P.outside(b, x - HALF + ox, z - HALF + oz) < 4) M[(z * DN + x) * 4] = 0;
    }
    const sheet = this.lakeSheet();
    if (sheet) this.water.push(sheet);
  }

  lakeSheet() {
    const W = this.world, C = 16, pos = [], idx = [], at = new Map(), ox = this.ox, oz = this.oz, reach = FAR_SIZE / 2 - 64;
    const vert = (x, z, y) => {
      const k = `${x},${z}`;
      if (!at.has(k)) { const q = W.belowDam(x + ox, z + oz), c = q && q.d > 0 ? q : null; at.set(k, pos.length / 3); pos.push(c ? c.x - ox : x, y, c ? c.z - oz : z); }
      return at.get(k);
    };
    for (const l of W.lakeList) {
      at.clear();
      const [x0, z0, x1, z1] = l.box, lo = (v, o) => Math.max(-reach, Math.floor((v - C) / C) * C - o), hi = (v, o) => Math.min(reach, Math.ceil((v + C) / C) * C - o);
      for (let x = lo(x0, ox); x < hi(x1, ox); x += C) for (let z = lo(z0, oz); z < hi(z1, oz); z += C) {
        if (![[0, 0], [C, 0], [0, C], [C, C]].some(([a, b]) => W.lakeAt(x + a + ox, z + b + oz) === l)) continue;
        const a = vert(x, z, l.level), b = vert(x + C, z, l.level), c = vert(x, z + C, l.level), d = vert(x + C, z + C, l.level);
        idx.push(a, c, b, b, c, d);
      }
    }
    return idx.length ? { type: 'sheet', pos: Float32Array.from(pos), idx: Uint32Array.from(idx) } : null;
  }

  wetCell(x, z) {
    const i = Math.round(x + HALF), j = Math.round(z + HALF);
    return i < 0 || j < 0 || i >= DN || j >= DN ? -1 : j * DN + i;
  }
  waterLevelAt(x, z) {
    const c = this.wetCell(x, z);
    return c < 0 || this.wetLevel[c] === DRY ? -Infinity : this.wetLevel[c];
  }
  waterFlowAt(x, z, out) {
    const c = this.wetCell(x, z);
    out.x = c < 0 ? 0 : this.wetFlow[c * 2] / 40; out.z = c < 0 ? 0 : this.wetFlow[c * 2 + 1] / 40;
    return out;
  }
}
