import { MAP_SIZE, CELL, N, SURF } from '../terrain.js';
import { makeSimplex2D, mulberry32, fbm, smoothstep } from '../noise.js';
import { rngAt, hash3 } from '../worldgen.js';
import { bakeRocks, rockKind } from '../rocks.js';
import { footing } from '../relief.js';
import { makeSplat, makeGroundData, bakeLand, forestFloor, makeFarLand, makePyramid, grassPyramid, logRest, windowData, SUB_SHARE, FAR_TREES } from '../windowBake.js';
import { RegionTerrain } from './terrain.js';
import { makeOverlay } from './overlay.js';

const HALF = MAP_SIZE / 2, NN = N + 1, DN = MAP_SIZE + 1, G = 3.4, FIELD = 34;
const grove = makeSimplex2D(5), sort = makeSimplex2D(9), stony = makeSimplex2D(8231);
const LOG_LEN = [4.2, 6.5, 9.0];

function treeAt(W, gi, gj, ox, oz, ctx) {
  const rnd = rngAt(gi, gj, 3301), X = gi * G + (rnd() - 0.5) * G * 0.9, Z = gj * G + (rnd() - 0.5) * G * 0.9, f = W.forestAt(X, Z), roll = rnd();
  let p = 0;
  if (f > 0.02) p = 0.74 * smoothstep(0.1, 0.72, f + 0.32 * fbm(grove, X * 0.016, Z * 0.016, 3)) + 0.012 * smoothstep(0.02, 0.2, f);
  const use = p < 0.2 ? W.useAt(X, Z) : 0;
  let hedge = false;
  if (use > 0 && roll > p) {
    hedge = (W.useAt(X + 4, Z) !== use || W.useAt(X, Z + 4) !== use) && grove(X * 0.013 + 40, Z * 0.013) > -0.25;
    if (hedge) p = 0.3;
  }
  if (roll > p) return null;
  const x = X - ox, z = Z - oz, y = ctx.h(x, z), ny = ctx.up(x, z);
  if (ny < 0.66 + 0.12 * rnd() || ctx.blocked(x, z, X, Z)) return null;
  const leaf = W.leafAt(X, Z), k = sort(X * 0.01, Z * 0.01), pick = rnd(), high = smoothstep(400, 640, y);
  let v;
  if (hedge) v = pick < 0.3 ? 8 : pick < 0.75 ? 4 : pick < 0.88 ? 6 : 7;
  else if (pick < 0.02) v = 5;
  else if (rnd() < leaf * 1.15 + 0.12 * k - 0.05) v = pick < 0.22 && y < 280 ? 8 : 4;
  else if (rnd() < 0.2 + 0.35 * smoothstep(0.1, 0.5, k) + 0.25 * smoothstep(0.86, 0.74, ny)) v = pick < 0.5 ? 2 : 3;
  else v = pick < 0.52 ? 0 : 1;
  const s = (0.7 + 0.55 * rnd()) * (1 - 0.42 * high) * (hedge ? 0.72 : 1) * (0.8 + 0.2 * smoothstep(0.15, 0.5, f)) * (v === 8 ? 0.85 : 1);
  return { x, y: ctx.foot(x, z), z, s, yaw: rnd() * Math.PI * 2, v, h: rnd(), sub: hash3(gi, gj, 3311) < SUB_SHARE ? 1 : 0 };
}

function loneTrees(W, ci, cj, ox, oz, ctx) {
  const rnd = rngAt(ci, cj, 3407), out = [];
  if (rnd() > 0.34) return out;
  const X = (ci + 0.2 + 0.6 * rnd()) * FIELD, Z = (cj + 0.2 + 0.6 * rnd()) * FIELD, f = W.forestAt(X, Z), use = W.useAt(X, Z);
  if (f > 0.16 || use > 1) return out;
  const y0 = ctx.h(X - ox, Z - oz), high = smoothstep(330, 520, y0), n = rnd() < 0.55 ? 1 : 2 + Math.floor(rnd() * 3), oak = rnd() < 0.4;
  if (high > rnd()) return out;
  for (let k = 0; k < n; k++) {
    const a = rnd() * Math.PI * 2, d = k ? 4 + rnd() * 5 : 0, x = X + Math.cos(a) * d - ox, z = Z + Math.sin(a) * d - oz, r = rnd(), s = 0.75 + rnd() * 0.45, yaw = rnd() * Math.PI * 2;
    if (ctx.up(x, z) < 0.86 || ctx.blocked(x, z, x + ox, z + oz)) continue;
    out.push({ x, y: ctx.foot(x, z), z, s, yaw, v: high > 0.2 ? (r < 0.6 ? 1 : 2) : oak && !k ? 8 : r < 0.45 ? 4 : r < 0.72 ? 6 : 7, h: 0.5, sub: 1 });
  }
  return out;
}

function placeTrees(t, dims, gd, ld) {
  const { ox, oz, world: W, before: was } = t, trees = [], nrm = { x: 0, y: 1, z: 0, set(a, b, c) { this.x = a; this.y = b; this.z = c; return this; } };
  const ctx = {
    h: (x, z) => was.surfaceHeight(x, z), foot: (x, z) => footing(t, x, z), up: (x, z) => was.normalAt(x, z, nrm).y,
    blocked: (x, z, X, Z) => {
      const i = Math.max(0, Math.min(N, Math.round((x + HALF) / CELL))) * NN + Math.max(0, Math.min(N, Math.round((z + HALF) / CELL)));
      if (t.trailDist[i] < (t.roadClass[i] === 1 ? 4.6 : 7) || W.builtAt(X, Z) || t.waterLevelAt(x, z) > -1e8) return true;
      const s = was.surface[i];
      return s === SURF.mud || s === SURF.sand;
    },
  };
  const inside = q => Math.abs(q.x) <= HALF - 6 && Math.abs(q.z) <= HALF - 6;
  for (let gi = Math.ceil((ox - HALF + 6) / G); gi <= (ox + HALF - 6) / G; gi++) for (let gj = Math.ceil((oz - HALF + 6) / G); gj <= (oz + HALF - 6) / G; gj++) {
    const q = treeAt(W, gi, gj, ox, oz, ctx);
    if (q && inside(q)) trees.push(q);
  }
  const wood = trees.length;
  for (let ci = Math.floor((ox - HALF) / FIELD); ci <= (ox + HALF) / FIELD; ci++) for (let cj = Math.floor((oz - HALF) / FIELD); cj <= (oz + HALF) / FIELD; cj++) for (const q of loneTrees(W, ci, cj, ox, oz, ctx)) if (inside(q)) trees.push(q);
  const logs = [];
  for (let i = 0; i < wood; i++) {
    const q = trees[i];
    if (q.v === 4 || q.v >= 6 || q.h > 0.02) continue;
    const rnd = mulberry32(Math.floor(q.h * 1e9) ^ 0x2c1b3c6d), a = rnd() * Math.PI * 2, d = 2.5 + rnd() * 4, x = q.x + Math.cos(a) * d, z = q.z + Math.sin(a) * d, li = Math.floor(rnd() * 3), L = LOG_LEN[li], yaw = rnd() * Math.PI * 2;
    const dx = Math.sin(yaw) * L / 2, dz = Math.cos(yaw) * L / 2;
    if ([-1, 0, 1].some(f => { const px = x + dx * f, pz = z + dz * f; return t.isTrail(px, pz, 6) || t.waterLevelAt(px, pz) > -1e8 || W.builtAt(px + ox, pz + oz) || Math.abs(px) > HALF - 20 || Math.abs(pz) > HALF - 20; })) continue;
    const r = 0.14 + rnd() * 0.16 * (L / 6);
    if (Math.abs(was.surfaceHeight(x + dx, z + dz) - was.surfaceHeight(x - dx, z - dz)) > L * 0.45) continue;
    const rest = logRest(t, x, z, yaw, LOG_LEN, li, r);
    if (rest) logs.push(x, rest.y, z, yaw, rest.pitch, r, rest.len);
  }
  forestFloor(trees, dims, gd, ld);
  const T = new Float32Array(trees.length * 7);
  trees.forEach((q, i) => T.set([q.x, q.y, q.z, q.s, q.yaw, q.v, q.sub], i * 7));
  return { trees: T, logs: Float32Array.from(logs) };
}

function placeFarTrees(t) {
  const { ox, oz, world: W } = t, R = FAR_TREES, RM = 4, RN = Math.ceil(2 * R / RM) + 1, mask = new Uint8Array(RN * RN), out = [];
  const mark = (x, z, r) => {
    const cx = Math.round((x + R) / RM), cz = Math.round((z + R) / RM), rc = Math.ceil(r / RM);
    for (let a = Math.max(0, cx - rc); a <= Math.min(RN - 1, cx + rc); a++) for (let b = Math.max(0, cz - rc); b <= Math.min(RN - 1, cz + rc); b++) mask[a * RN + b] = 1;
  };
  for (const { road: r, a, b } of W.roadsIn(ox - R, oz - R, ox + R, oz + R, 10)) for (let k = a; k <= b; k += 2) mark(r.xs[k] - ox, r.zs[k] - oz, r.half + 4);
  for (const { line: l, a, b } of W.linesIn(ox - R, oz - R, ox + R, oz + R)) for (let k = a; k <= b; k += 2) mark(l.xs[k] - ox, l.zs[k] - oz, l.ws[k] + 1.5);
  const h = (x, z) => t.farHeight(x, z);
  const ctx = {
    h, foot: h, up: (x, z) => 1 / Math.hypot((h(x + 6, z) - h(x - 6, z)) / 12, 1, (h(x, z + 6) - h(x, z - 6)) / 12),
    blocked: (x, z, X, Z) => {
      const i = Math.round((x + R) / RM), j = Math.round((z + R) / RM), l = W.lakeAt(X, Z);
      return i < 0 || j < 0 || i >= RN || j >= RN || mask[i * RN + j] === 1 || W.builtAt(X, Z) || !!(l && W.macro(X, Z) < l.level + 0.6);
    },
  };
  const near = (x, z) => Math.abs(x) <= HALF - 6 && Math.abs(z) <= HALF - 6, keep = q => { if (!near(q.x, q.z)) out.push(q.x, q.y, q.z, q.s, q.yaw, q.v); };
  for (let gi = Math.ceil((ox - R) / G); gi <= (ox + R) / G; gi++) for (let gj = Math.ceil((oz - R) / G); gj <= (oz + R) / G; gj++) {
    if (Math.abs(gi * G - ox) < HALF - 12 && Math.abs(gj * G - oz) < HALF - 12) { gj = Math.floor((oz + HALF - 12) / G); continue; }
    if (hash3(gi, gj, 3311) >= SUB_SHARE) continue;
    const q = treeAt(W, gi, gj, ox, oz, ctx);
    if (q) keep(q);
  }
  for (let ci = Math.floor((ox - R) / FIELD); ci <= (ox + R) / FIELD; ci++) for (let cj = Math.floor((oz - R) / FIELD); cj <= (oz + R) / FIELD; cj++) {
    if (Math.abs((ci + 0.5) * FIELD - ox) < HALF - 60 && Math.abs((cj + 0.5) * FIELD - oz) < HALF - 60) continue;
    loneTrees(W, ci, cj, ox, oz, ctx).forEach(keep);
  }
  return Float32Array.from(out);
}

function placeRocks(t) {
  const { ox, oz, world: W, before: was } = t, list = [];
  const slope = (x, z) => Math.hypot(was.heightAt(x + 1, z) - was.heightAt(x - 1, z), was.heightAt(x, z + 1) - was.heightAt(x, z - 1)) / 2;
  const clear = (x, z, m) => Math.abs(x) < HALF - 4 && Math.abs(z) < HALF - 4 && !t.isTrail(x, z, m) && !W.builtAt(x + ox, z + oz) && t.waterLevelAt(x, z) < -1e8;
  const add = (id, rnd, x, z, r, flat, sink) => {
    const seed = (rnd() * 4294967296) >>> 0, q = mulberry32(seed ^ 0x2f6b3d), side = () => r * (0.76 + q() * 0.48);
    list.push({ id, seed, x, z, r, flat, sink, size: [side(), r * flat * (0.72 + q() * 0.38), side()], yaw: q() * Math.PI * 2, lean: (q() - 0.5) * 0.4 });
  };
  const C = 16;
  for (let ci = Math.ceil((ox - HALF) / C); ci < Math.floor((ox + HALF) / C); ci++) for (let cj = Math.ceil((oz - HALF) / C); cj < Math.floor((oz + HALF) / C); cj++) {
    const rnd = rngAt(ci, cj, 5501), x = (ci + rnd()) * C - ox, z = (cj + rnd()) * C - oz, X = x + ox, Z = z + oz;
    if (rnd() > 0.26 || !clear(x, z, 6) || W.useAt(X, Z) > 1) continue;
    const sl = slope(x, z), y = was.heightAt(x, z), rocky = Math.min(1, smoothstep(0.35, 0.85, sl) * 0.8 + 0.5 * smoothstep(300, 620, y) + 0.4 * smoothstep(0.2, 0.6, stony(X * 0.006, Z * 0.006)));
    if (rnd() > 0.05 + 0.75 * rocky) continue;
    const big = rnd() < 0.1 + rocky * 0.16, r = big ? 1.2 + rnd() ** 2 * 2.6 : 0.35 + rnd() * 0.7;
    add(`b${ci}_${cj}`, rnd, x, z, r, 0.65 + rnd() * 0.3, 0.5);
    if (rnd() < 0.5) for (let c = 0; c < 3; c++) {
      const px = x + (rnd() - 0.5) * r * 4, pz = z + (rnd() - 0.5) * r * 4;
      if (clear(px, pz, 5)) add(`b${ci}_${cj}_${c}`, rnd, px, pz, r * (0.3 + rnd() * 0.4), 0.7, 0.5);
    }
  }
  for (const q of W.places.gardens) {
    if (Math.abs(q.x - ox) > HALF + 80 || Math.abs(q.z - oz) > HALF + 80) continue;
    const rnd = rngAt(q.id, 77, 5903);
    for (let k = 0; k < q.n; k++) {
      const u = (rnd() - 0.5) * q.w, v = (rnd() - 0.5) * q.d, r = Math.min(0.3 + rnd() ** 1.6 * 0.95, Math.max(0.4, (Math.abs(u) - 1.25) * 0.75)), x = q.x + u * q.c + v * q.s - ox, z = q.z - u * q.s + v * q.c - oz, near = Math.abs(u) < 2.2;
      if (clear(x, z, 0)) add(`g${q.id}_${k}`, rnd, x, z, r, 0.55 + rnd() * 0.3, near ? 0.62 : 0.5);
    }
  }
  for (const { line: l, a, b } of W.linesIn(ox - HALF, oz - HALF, ox + HALF, oz + HALF)) {
    const river = l.kind === 'river', step = river ? 3 : 4;
    for (let k = Math.ceil(a / step) * step; k <= b; k += step) {
      const id = `w${l.id}_${k}`, rnd = rngAt(k, l.xs.length, 5701 + l.id.length * 31 + l.id.charCodeAt(l.id.length - 1)), x0 = l.xs[k] - ox, z0 = l.zs[k] - oz;
      if (Math.abs(x0) > HALF - 24 || Math.abs(z0) > HALF - 24 || rnd() > (river ? 0.55 : 0.34)) continue;
      const q = Math.min(l.xs.length - 2, k), tx = l.xs[q + 1] - l.xs[q], tz = l.zs[q + 1] - l.zs[q], len = Math.hypot(tx, tz) || 1, w = l.ws[k], side = rnd() < 0.5 ? -1 : 1, off = side * w * (river ? 0.72 + rnd() * 0.75 : 0.5 + rnd() * 1.6);
      const x = x0 - tz / len * off, z = z0 + tx / len * off;
      if (t.isTrail(x, z, 6) || W.builtAt(x + ox, z + oz)) continue;
      add(id, rnd, x, z, river ? 0.3 + rnd() ** 2.4 * 1.5 : 0.2 + rnd() ** 2 * 0.6, 0.6 + rnd() * 0.25, 0.45);
    }
  }
  return bakeRocks(t, list, (x, z) => rockKind(x + ox, z + oz, x, z, []), (x, z) => W.forestAt(x + ox, z + oz) * 0.8 * smoothstep(620, 420, was.heightAt(x, z)));
}

const CROP = { 2: { lush: 0.3, grass: 0.1, dirt: 0.75 }, 3: { lush: 0.06, grass: 0.95, dirt: 0 }, 4: { lush: 0.98, grass: 1, dirt: 0 }, 5: { lush: 0.5, grass: 0.8, dirt: 0 } };

function fields(t, splat, gd, ld, far) {
  const W = t.world, { ox, oz } = t;
  for (let z = 0; z < DN; z++) for (let x = 0; x < DN; x++) {
    const c = CROP[W.useAt(x - HALF + ox, z - HALF + oz)];
    if (!c) continue;
    const o = (z * DN + x) * 4, i = x * 2 * NN + z * 2;
    if (t.surface[i] !== SURF.grass || t.trailDist[i] < 4) continue;
    ld[o] = Math.round(255 * c.lush * 0.85 + ld[o] * 0.15);
    gd[o + 3] = Math.round(gd[o + 3] * c.grass);
    if (c.dirt > 0) for (const a of [0, 1]) for (const b of [0, 1]) { const q = (Math.min(N, z * 2 + b) * NN + Math.min(N, x * 2 + a)) * 4; splat[q] = Math.max(splat[q], Math.round(255 * c.dirt)); }
  }
  const f = t.far;
  for (let i = 0; i < f.n; i++) for (let j = 0; j < f.n; j++) {
    const c = CROP[W.pick(W.data.use, ox - f.size / 2 + i * f.cell, oz - f.size / 2 + j * f.cell)];
    if (c) far[(i * f.n + j) * 4 + 1] = c.lush * 0.85 + 0.1;
  }
}

function mossOver(t, ld) {
  const W = t.world, M = (DN - 1) / 4, k = new Float32Array((M + 1) ** 2);
  for (let i = 0; i <= M; i++) for (let j = 0; j <= M; j++) k[j * (M + 1) + i] = 1 - 0.94 * smoothstep(0.06, 0.4, W.forestAt(i * 4 - HALF + t.ox, j * 4 - HALF + t.oz));
  for (let z = 0; z < DN; z++) for (let x = 0; x < DN; x++) { const o = (z * DN + x) * 4 + 1; if (ld[o]) ld[o] = Math.round(ld[o] * k[(z >> 2) * (M + 1) + (x >> 2)]); }
}

function lots(t, gd, ld) {
  const { lots: L, ox, oz } = t, P = t.world.places;
  for (let z = 0; z < DN; z++) for (let x = 0; x < DN; x++) {
    const v = L[x * 2 * NN + z * 2], o = (z * DN + x) * 4;
    if (v) { ld[o + 1] = 235; gd[o + 3] = 0; }
  }
  for (const i of t.walkAt) { const ix = i / NN | 0, iz = i - ix * NN; if (!((ix | iz) & 1) && t.trailDist[i] >= 2.85) { const o = ((iz >> 1) * DN + (ix >> 1)) * 4; gd[o + 3] = 0; gd[o + 1] = 0; } }
  for (const b of P.within(P.list, ox - HALF, oz - HALF, ox + HALF, oz + HALF)) {
    const R = Math.hypot(b.w, b.d) / 2 + 1.5, x0 = b.x - ox + HALF, z0 = b.z - oz + HALF;
    for (let x = Math.max(0, Math.ceil(x0 - R)); x <= Math.min(DN - 1, x0 + R); x++) for (let z = Math.max(0, Math.ceil(z0 - R)); z <= Math.min(DN - 1, z0 + R); z++) {
      const e = P.outside(b, x - HALF + ox, z - HALF + oz), o = (z * DN + x) * 4;
      if (e < 1.3) { gd[o + 3] = Math.round(gd[o + 3] * Math.max(0, e / 1.3)); gd[o] = Math.min(gd[o], Math.round(150 + 80 * Math.max(0, e))); if (e < 0.55) ld[o + 1] = Math.max(ld[o + 1], 150); }
    }
  }
}

function gravel(t, gd, ld) {
  for (const i of t.roadCells) {
    const ix = i / NN | 0, iz = i - ix * NN;
    if ((ix | iz) & 1 || t.roadClass[i] < 2) continue;
    const o = ((iz >> 1) * DN + (ix >> 1)) * 4, e = t.trailDist[i], k = t.roadClass[i] === 2 ? smoothstep(3.5, 2.6, e) : smoothstep(3.9, 3.3, e) * smoothstep(2.2, 2.7, e);
    ld[o + 1] = Math.max(ld[o + 1], Math.round(255 * k));
    gd[o + 3] = Math.round(gd[o + 3] * (1 - smoothstep(3.7, 2.7, e)));
  }
}

function soak(t, gd) {
  const lv = t.wetLevel, H = t.heights;
  for (let c = 0; c < lv.length; c++) {
    if (lv[c] < -1e8) continue;
    const x = c % DN, z = (c - x) / DN;
    gd[c * 4 + 2] = Math.max(gd[c * 4 + 2], Math.round(255 * Math.min(1, Math.max(0, 1 - (H[x * 2 * NN + z * 2] - lv[c]) / 0.8))));
  }
}

export function bakeRegion(t, dims) {
  const times = {}, W = t.world;
  let tt = performance.now();
  const lap = k => { const n = performance.now(); times[k] = Math.round(n - tt); tt = n; };
  const splat = makeSplat(t), hgt = new Float32Array(DN * DN);
  for (let x = 0; x < DN; x++) for (let z = 0; z < DN; z++) hgt[z * DN + x] = t.heights[x * 2 * NN + z * 2];
  lap('splat');
  const groundData = makeGroundData(t, splat, hgt, 0.72);
  soak(t, groundData);
  lap('ground');
  const wet = new Float32Array(DN * DN);
  for (let i = 0; i < DN * DN; i++) wet[i] = groundData[i * 4 + 2] / 255;
  const landData = bakeLand(t, hgt, wet, { dry: [480, 1000], regions: [] });
  lap('land');
  const farLand = makeFarLand(t, { dens: (X, Z) => 0.24 + 0.5 * W.forestAt(X, Z), dry: [480, 1000] });
  lap('farLand');
  mossOver(t, landData);
  fields(t, splat, groundData, landData, farLand);
  gravel(t, groundData, landData);
  lots(t, groundData, landData);
  lap('fields');
  const { trees, logs } = placeTrees(t, dims, groundData, landData);
  lap('trees');
  const farTrees = placeFarTrees(t);
  lap('farTrees');
  const rocks = placeRocks(t);
  lap('rocks');
  const pyramid = makePyramid(t);
  lap('pyramid');
  return { splat, groundData, landData, groundN: DN, trees, farTrees, farLand, logs, rocks, pyramid, grassDens: grassPyramid(groundData), bakeTimes: times };
}

let mapped = false;

export function buildRegionWindow(world, dims, ox, oz) {
  const t0 = performance.now(), t = new RegionTerrain(world, ox, oz), b = bakeRegion(t, dims), win = windowData(t, b);
  win.wetLevel = t.wetLevel; win.wetFlow = t.wetFlow;
  if (!mapped) { mapped = true; win.over = makeOverlay(world); }
  win.times = { ...t.times, ...b.bakeTimes, total: Math.round(performance.now() - t0) };
  const transfer = [win.trailByte, win.light, t.heights, t.surface, t.trailDist, t.mire, t.pave, t.wetLevel, t.wetFlow, t.far.heights, b.splat, b.groundData, b.landData, b.trees, b.farTrees, b.farLand, b.logs,
    ...[b.rocks.near, b.rocks.far].flatMap(r => [r.pos, r.nrm, r.col, r.idx]), ...b.pyramid.mins, ...b.pyramid.maxs, ...b.pyramid.rocks, ...b.grassDens.map(l => l.a), ...t.water.flatMap(w => (w.type === 'sheet' ? [w.pos, w.idx] : []))].map(a => a.buffer);
  return { win, transfer };
}
