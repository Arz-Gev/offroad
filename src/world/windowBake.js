import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import { MAP_SIZE, CELL, N, SURF, FAR_SIZE, LIGHT_N } from './terrain.js';
import { makeSimplex2D, mulberry32, fbm, smoothstep, hyp } from './noise.js';
import { rngAt, hash3 } from './worldgen.js';

const HALF = MAP_SIZE / 2, NN = N + 1, DN = MAP_SIZE + 1;
const sst = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function boxBlur(src, n, ch, r) {
  const tmp = new Float32Array(src.length), w = 2 * r + 1;
  for (let pass = 0; pass < 2; pass++) {
    const a = pass === 0 ? src : tmp, b = pass === 0 ? tmp : src;
    const step = pass === 0 ? ch : n * ch, next = pass === 0 ? n * ch : ch;
    for (let line = 0; line < n; line++) for (let c = 0; c < ch; c++) {
      const o = line * next + c, end = o + (n - 1) * step;
      let s = 0;
      for (let k = -r; k <= r; k++) s += a[k > 0 ? Math.min(end, o + k * step) : o];
      for (let k = 0, i = o; k < n; k++, i += step) {
        b[i] = s / w;
        s += a[k + r + 1 < n ? i + (r + 1) * step : end] - a[k > r ? i - r * step : o];
      }
    }
  }
  return src;
}

function blurRGBA(data, n, r) {
  const px = new Uint32Array(data.buffer), tmp = new Uint32Array(n * n), M = 0xff00ff;
  const w = 2 * r + 1, half = w >> 1, mean = new Uint8Array(255 * w + 1), A = new Uint32Array(n), B = new Uint32Array(n);
  for (let s = 0; s < mean.length; s++) mean[s] = (s + half) / w;
  const pack = (a, b) => mean[a & 0xffff] | mean[b & 0xffff] << 8 | mean[a >>> 16] << 16 | mean[b >>> 16] << 24;
  for (let L = 0; L < n; L++) {
    let o = L * n;
    const first = px[o], last = px[o + n - 1];
    let a = (first & M) * (r + 1), b = (first >>> 8 & M) * (r + 1);
    for (let k = 1; k <= r; k++) { a += px[o + k] & M; b += px[o + k] >>> 8 & M; }
    for (let k = 0; k < n; k++, o++) {
      if (a !== 0 || b !== 0) tmp[o] = pack(a, b);
      const next = k + r + 1 < n ? px[o + r + 1] : last, gone = k > r ? px[o - r] : first;
      if (next !== gone) { a += (next & M) - (gone & M); b += (next >>> 8 & M) - (gone >>> 8 & M); }
    }
  }
  for (let k = 0; k < n; k++) {
    let a = (tmp[k] & M) * (r + 1), b = (tmp[k] >>> 8 & M) * (r + 1);
    for (let q = 1; q <= r; q++) { a += tmp[q * n + k] & M; b += tmp[q * n + k] >>> 8 & M; }
    A[k] = a; B[k] = b;
  }
  for (let L = 0; L < n; L++) {
    const base = L * n, add = Math.min(n - 1, L + r + 1) * n, sub = Math.max(0, L - r) * n;
    for (let k = 0; k < n; k++) {
      const a = A[k], b = B[k], next = tmp[add + k], gone = tmp[sub + k];
      px[base + k] = a !== 0 || b !== 0 ? pack(a, b) : 0;
      if (next !== gone) { A[k] = a + (next & M) - (gone & M); B[k] = b + (next >>> 8 & M) - (gone >>> 8 & M); }
    }
  }
  return data;
}

export function makeSplat(terrain) {
  const splat = new Uint8Array(NN * NN * 4), surface = terrain.surface;
  const slot = new Int8Array(5).fill(-1);
  slot[SURF.dirt] = 0; slot[SURF.mud] = 1; slot[SURF.rock] = 2; slot[SURF.sand] = 3;
  for (let ix = 0; ix < NN; ix++) for (let iz = 0; iz < NN; iz++) {
    const c = slot[surface[ix * NN + iz]];
    if (c >= 0) splat[(iz * NN + ix) * 4 + c] = 255;
  }
  blurRGBA(splat, NN, 2);
  blurRGBA(splat, NN, 1);
  return splat;
}

export function makeGroundData(terrain, splat, hgt) {
  const groundData = new Uint8Array(DN * DN * 4);
  const ox = terrain.ox, oz = terrain.oz;
  for (let i = 0; i < DN * DN; i++) groundData[i * 4] = 255;
  const clr = makeSimplex2D(4711);
  for (let z = 0; z < DN; z++) for (let x = 0; x < DN; x++) {
    const ix = Math.min(N, x * 2), iz = Math.min(N, z * 2);
    const o = (iz * NN + ix) * 4, i = z * DN + x;
    const other = (splat[o] + splat[o + 1] + splat[o + 2] + splat[o + 3]) / 255;
    const slope = hyp(hgt[x < DN - 1 ? i + 1 : i] - hgt[x > 0 ? i - 1 : i], hgt[z < DN - 1 ? i + DN : i] - hgt[z > 0 ? i - DN : i]) / 2;
    if (slope >= 0.61) continue;
    const td = terrain.trailDist[ix * NN + iz];
    if (other > 0.87 && td >= 0.5) continue;
    const wx = -HALF + x + ox, wz = -HALF + z + oz;
    const rag = fbm(clr, wx * 0.45 + 11, wz * 0.45, 2);
    let d = Math.max(0, Math.min(1, 1 - (other + rag * 0.45) * 2.5));
    if (td < 0.5) d = Math.max(d, (1 - td / 0.5) * 0.75 * Math.max(0, Math.min(1, (fbm(clr, wx * 0.07 + 3, wz * 0.07, 2) + 0.2) / 0.3)));
    if (d === 0) continue;
    const c = fbm(clr, wx * 0.035, wz * 0.035, 3) + 0.5 * fbm(clr, wx * 0.11 + 7, wz * 0.11, 2);
    d *= 1 - Math.max(0, Math.min(1, (slope - 0.35) / 0.25));
    d *= Math.max(0, Math.min(1, (c + 0.45) / 0.35));
    groundData[i * 4 + 3] = Math.round(255 * d);
  }
  const wetAt = (x, z, wl) => {
    if (x < 0 || z < 0 || x >= DN || z >= DN) return;
    const o = (z * DN + x) * 4 + 2, h = hgt[z * DN + x];
    groundData[o] = Math.max(groundData[o], Math.round(255 * Math.min(1, Math.max(0, 1 - (h - wl) / 0.8))));
  };
  for (const w of terrain.water) {
    if (w.type !== 'stream') {
      for (let x = Math.floor(w.x - w.rx * 1.3 + HALF); x <= w.x + w.rx * 1.3 + HALF; x++)
        for (let z = Math.floor(w.z - w.rz * 1.3 + HALF); z <= w.z + w.rz * 1.3 + HALF; z++) wetAt(x, z, w.level);
    } else {
      for (let k = 0; k < w.pts.length; k += 2) {
        const p = w.pts[k], r = Math.ceil(w.width[k] + 3);
        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) wetAt(Math.round(p.x + HALF) + dx, Math.round(p.z + HALF) + dz, w.level[k]);
      }
    }
  }
  return groundData;
}

function highFirst(h) {
  const n = h.length, f = Float32Array.from(h, v => v + 0), bits = new Int32Array(f.buffer), key = new Float64Array(n), out = new Uint32Array(n);
  for (let i = 0; i < n; i++) key[i] = (bits[i] < 0 ? bits[i] >>> 0 : 0x7fffffff - bits[i]) * n + i;
  key.sort();
  for (let k = 0; k < n; k++) out[k] = key[k] % n;
  return out;
}

export function bakeLand(terrain, hgt, wet, land = {}) {
  const dry = land.dry || [60, 160], slate = land.slate ?? true;
  const M = (DN - 1) / 2 + 1;
  const ox = terrain.ox, oz = terrain.oz;
  const h2 = new Float32Array(M * M), sl2 = new Float32Array(M * M), rock2 = new Float32Array(M * M);
  for (let z = 0; z < M; z++) for (let x = 0; x < M; x++) h2[z * M + x] = hgt[2 * z * DN + 2 * x];
  for (let z = 0; z < M; z++) for (let x = 0; x < M; x++) {
    const i = z * M + x, s = hyp(h2[x < M - 1 ? i + 1 : i] - h2[x > 0 ? i - 1 : i], h2[z < M - 1 ? i + M : i] - h2[z > 0 ? i - M : i]) / 4;
    sl2[i] = s;
    const surf = terrain.surface[Math.min(N, 4 * x) * NN + Math.min(N, 4 * z)];
    rock2[i] = Math.max(surf === SURF.rock ? 1 : 0, sst(0.8, 1.15, s));
  }
  const order = highFirst(h2);
  const acc = new Float32Array(M * M).fill(1), scree = new Float32Array(M * M);
  const NX = [1, -1, 0, 0, 1, 1, -1, -1], NZ = [0, 0, 1, -1, 1, -1, 1, -1], ND = [2, 2, 2, 2, 2.83, 2.83, 2.83, 2.83];
  const wk = new Float32Array(8);
  for (let k = 0; k < order.length; k++) {
    const i = order[k], x = i % M, z = (i - x) / M, h = h2[i];
    let sum = 0;
    for (let n = 0; n < 8; n++) {
      const xx = x + NX[n], zz = z + NZ[n];
      wk[n] = 0;
      if (xx < 0 || zz < 0 || xx >= M || zz >= M) continue;
      const dh = h - h2[zz * M + xx];
      if (dh > 0) { wk[n] = Math.pow(dh / ND[n], 1.1); sum += wk[n]; }
    }
    const sc = scree[i] = Math.max(scree[i], rock2[i]);
    if (sum === 0) continue;
    const a = acc[i] / sum;
    for (let n = 0; n < 8; n++) if (wk[n] > 0) {
      const j = (z + NZ[n]) * M + x + NX[n];
      acc[j] += a * wk[n];
      scree[j] = Math.max(scree[j], sc * (0.7 + 0.26 * sst(0.12, 0.6, sl2[j])));
    }
  }
  const at2 = (arr, fx, fz) => {
    const x0 = Math.min(M - 2, Math.floor(fx)), z0 = Math.min(M - 2, Math.floor(fz)), tx = fx - x0, tz = fz - z0, o = z0 * M + x0;
    return (arr[o] * (1 - tx) + arr[o + 1] * tx) * (1 - tz) + (arr[o + M] * (1 - tx) + arr[o + M + 1] * tx) * tz;
  };
  for (let i = 0; i < acc.length; i++) { acc[i] = Math.log2(acc[i]); scree[i] *= 1 - rock2[i] * 0.7; }
  boxBlur(acc, M, 1, 1);
  boxBlur(scree, M, 1, 1);
  const b1 = boxBlur(Float32Array.from(hgt), DN, 1, 5), b2 = boxBlur(Float32Array.from(hgt), DN, 1, 22);
  const near = boxBlur(Float32Array.from(wet), DN, 1, 9);
  const kn = makeSimplex2D(9137);
  const regions = land.regions ? [...land.regions] : [];
  if (!land.regions) for (const s of terrain.sites) {
    if (s.type === 'quarry') regions.push({ x: s.x, z: s.z, r0: 70, r1: 110, k: 2 / 3 });
    else if (s.type === 'lookout') regions.push({ x: s.x, z: s.z, r0: 120, r1: 190, k: 1 / 3 });
  }
  const out = new Uint8Array(DN * DN * 4);
  for (let z = 0; z < DN; z++) for (let x = 0; x < DN; x++) {
    const i = z * DN + x, lx = -HALF + x, lz = -HALF + z, wx = lx + ox, wz = lz + oz, h = hgt[i];
    const gx = (hgt[x < DN - 1 ? i + 1 : i] - hgt[x > 0 ? i - 1 : i]) / 2, gz = (hgt[z < DN - 1 ? i + DN : i] - hgt[z > 0 ? i - DN : i]) / 2, slope = hyp(gx, gz);
    const sunny = Math.max(-1, Math.min(1, (-gx * 0.41 + gz * 0.91) * 2.2));
    const drain = sst(5.5, 11, at2(acc, x / 2, z / 2));
    const hollow = Math.max(-1, Math.min(1, (b1[i] - h) * 0.7 + (b2[i] - h) * 0.12));
    const n = fbm(kn, wx * 0.006, wz * 0.006, 3);
    const lush = 0.5 + 0.34 * drain + 0.3 * hollow - 0.2 * sunny + 0.45 * near[i] - 0.2 * sst(0.35, 0.9, slope)
      - 0.2 * sst(dry[0], dry[1], h) + 0.22 * n;
    out[i * 4] = Math.round(255 * Math.max(0, Math.min(1, lush)));
    out[i * 4 + 1] = Math.round(255 * Math.max(0, Math.min(1, at2(scree, x / 2, z / 2) * 1.15)));
    let kw = 1, ks = fbm(kn, wx * 0.0021 + 31, wz * 0.0021, 2) > 0.05 ? 1 / 3 : 0;
    const sl = slate ? fbm(kn, wx * 0.0017 - 17, wz * 0.0017, 2) : 0;
    if (sl > 0.25) { const w = sst(0.25, 0.4, sl) * 4; kw += w; ks += w; }
    for (const r of regions) {
      const d = hyp(lx - r.x, lz - r.z);
      if (d < r.r1) { const w = sst(r.r1, r.r0, d) * 4; kw += w; ks += w * r.k; }
    }
    out[i * 4 + 3] = Math.round(255 * ks / kw);
  }
  return out;
}

export const PYR_LEVELS = 10;
export function makePyramid(terrain) {
  const FAR_HALF = FAR_SIZE / 2, L0 = FAR_SIZE / 16, H = terrain.heights;
  const mins = [], maxs = [], rocks = [];
  const mn = new Float32Array(L0 * L0), mx = new Float32Array(L0 * L0);
  for (let cx = 0; cx < L0; cx++) for (let cz = 0; cz < L0; cz++) {
    const x0 = -FAR_HALF + cx * 16, z0 = -FAR_HALF + cz * 16;
    let lo = 1e9, hi = -1e9;
    if (x0 >= -HALF && x0 + 16 <= HALF && z0 >= -HALF && z0 + 16 <= HALF) {
      const ix0 = Math.round((x0 + HALF) / CELL), iz0 = Math.round((z0 + HALF) / CELL);
      for (let a = 0; a <= 32; a += 2) for (let b = 0; b <= 32; b += 2) { const h = H[(ix0 + a) * NN + iz0 + b]; if (h < lo) lo = h; if (h > hi) hi = h; }
      lo -= 0.5; hi += 0.5;
    } else {
      for (const [a, b] of [[0, 0], [16, 0], [0, 16], [16, 16], [8, 8]]) { const h = terrain.surfaceHeight(x0 + a, z0 + b); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      lo -= 6; hi += 6;
    }
    mn[cz * L0 + cx] = lo; mx[cz * L0 + cx] = hi;
  }
  mins.push(mn); maxs.push(mx);
  const rk = new Uint8Array(L0 * L0).fill(1);
  for (let cx = 0; cx < L0; cx++) for (let cz = 0; cz < L0; cz++) {
    const x0 = -FAR_HALF + cx * 16, z0 = -FAR_HALF + cz * 16;
    if (!(x0 >= -HALF && x0 + 16 <= HALF && z0 >= -HALF && z0 + 16 <= HALF)) continue;
    const ix0 = Math.round((x0 + HALF) / CELL), iz0 = Math.round((z0 + HALF) / CELL);
    let r = 0;
    for (let a = -4; a <= 36 && !r; a += 2) for (let b = -4; b <= 36; b += 2) {
      const ix = Math.max(1, Math.min(N - 1, ix0 + a)), iz = Math.max(1, Math.min(N - 1, iz0 + b)), i = ix * NN + iz;
      const gx = H[i + NN] - H[i - NN], gz = H[i + 1] - H[i - 1];
      if (terrain.surface[i] === SURF.rock || gx * gx + gz * gz > 0.4 * 4 * CELL * CELL) { r = 1; break; }
    }
    rk[cz * L0 + cx] = r;
  }
  rocks.push(rk);
  for (let k = 1, n = L0 / 2; k < PYR_LEVELS; k++, n /= 2) {
    const pr = rocks[k - 1], pn = n * 2, r2 = new Uint8Array(n * n);
    for (let x = 0; x < n; x++) for (let z = 0; z < n; z++) { const a = (z * 2) * pn + x * 2; r2[z * n + x] = pr[a] | pr[a + 1] | pr[a + pn] | pr[a + pn + 1]; }
    rocks.push(r2);
  }
  for (let k = 1, n = L0 / 2; k < PYR_LEVELS; k++, n /= 2) {
    const pm = mins[k - 1], pM = maxs[k - 1], pn = n * 2;
    const m2 = new Float32Array(n * n), M2 = new Float32Array(n * n);
    for (let x = 0; x < n; x++) for (let z = 0; z < n; z++) {
      const a = (z * 2) * pn + x * 2, b = a + 1, c2 = a + pn, d = c2 + 1;
      m2[z * n + x] = Math.min(pm[a], pm[b], pm[c2], pm[d]); M2[z * n + x] = Math.max(pM[a], pM[b], pM[c2], pM[d]);
    }
    mins.push(m2); maxs.push(M2);
  }
  return { mins, maxs, rocks };
}

const nForest = makeSimplex2D(5), nKind = makeSimplex2D(9), nZone = makeSimplex2D(19), nZone2 = makeSimplex2D(29);
export function forestDens(X, Z, h) {
  let dens = fbm(nForest, X * 0.0065, Z * 0.0065, 4) * 1.6 + 0.05;
  dens += sst(-0.15, 0.4, fbm(nZone, X * 0.0011 + 9.1, Z * 0.0011, 2)) * 0.75 - 0.2;
  dens -= sst(0.1, 0.45, fbm(nZone2, X * 0.0009 - 3.3, Z * 0.0009, 2)) * 0.35;
  dens -= sst(140, 230, h) * 0.9;
  return dens;
}
function siteClear(sites, x, z, m) {
  for (const s of sites) {
    if (s.type === 'hut' && Math.hypot(x - s.x, z - s.z) < 16 + m) return false;
    if (s.type === 'lookout' && Math.hypot(x - s.x, z - s.z) < 14 + m) return false;
    if (s.type === 'quarry' && Math.hypot((x - s.x) / (s.rx + 4 + m), (z - s.z) / (s.rz + 4 + m)) < 1.05) return false;
  }
  return true;
}
const inLakes = (terrain, x, z, k, m) => terrain.lakes.some(l => Math.hypot((x - l.x) / (l.rx * k + m), (z - l.z) / (l.rz * k + m)) < 1.05);

export const SUB_SHARE = 0.45;
const G = 3.4;
function forestCell(gi, gj, ox, oz, ctx) {
  const rnd = rngAt(gi, gj, 3301);
  const X = gi * G + (rnd() - 0.5) * G * 0.9, Z = gj * G + (rnd() - 0.5) * G * 0.9;
  const x = X - ox, z = Z - oz;
  const y = ctx.h(x, z);
  const dens = forestDens(X, Z, y);
  const p = sst(0.28, 0.8, dens) * 0.72 + 0.008;
  if (rnd() > p || ctx.blocked(x, z) || !ctx.flat(x, z)) return null;
  let wet = 0;
  for (const l of ctx.lakes) wet = Math.max(wet, 1 - Math.hypot((x - l.x) / (l.rx + 70), (z - l.z) / (l.rz + 70)));
  const k = nKind(X * 0.01, Z * 0.01), kb = fbm(nKind, X * 0.0013 + 40, Z * 0.0013, 2);
  let vi;
  const roll = rnd();
  if (roll < 0.025) vi = 5;
  else if (roll < 0.06 + wet * 0.6 + sst(0.05, 0.35, kb) * 0.35 + (k > 0.45 ? 0.2 : 0)) vi = 4;
  else if (y > 90 || k < -0.35 || roll < 0.2) vi = rnd() < 0.5 ? 2 : 3;
  else vi = rnd() < 0.55 ? 0 : 1;
  const s = 0.75 + rnd() * 0.5;
  return { x, y, z, s, yaw: rnd() * Math.PI * 2, v: vi, h: rnd(), sub: hash3(gi, gj, 3311) < SUB_SHARE ? 1 : 0 };
}
function meadowCell(ci, cj, ox, oz, ok, h) {
  const C = 36, rnd = rngAt(ci, cj, 3407), out = [];
  if (rnd() > 0.3) return out;
  const x = (ci + 0.2 + 0.6 * rnd()) * C - ox, z = (cj + 0.2 + 0.6 * rnd()) * C - oz;
  const oak = rnd() < 0.35;
  if (!ok(x, z, oak ? 12 : 8)) return out;
  const n = oak ? 1 : rnd() < 0.4 ? 1 : 2 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    const a = rnd() * Math.PI * 2, d = k === 0 ? 0 : 5 + rnd() * 4;
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    const vi = oak ? 8 : rnd() < 0.5 ? 6 : 7;
    const s = oak ? 0.85 + rnd() * 0.35 : 0.8 + rnd() * 0.4, yaw = rnd() * Math.PI * 2;
    if (k > 0 && !ok(px, pz, 4)) continue;
    out.push({ x: px, y: h(px, pz), z: pz, s, yaw, v: vi, h: 0.5, sub: 1 });
  }
  return out;
}

function placeTrees(terrain, dims, gd, ld) {
  const ox = terrain.ox, oz = terrain.oz;
  const trees = [];
  const nrm = { x: 0, y: 1, z: 0, set(a, b, c) { this.x = a; this.y = b; this.z = c; return this; } };
  const ctx = {
    h: (x, z) => terrain.surfaceHeight(x, z),
    flat: (x, z) => terrain.normalAt(x, z, nrm).y >= 0.8,
    blocked: (x, z) => {
      if (terrain.isTrail(x, z, 7.5) || !siteClear(terrain.sites, x, z, 0) || inLakes(terrain, x, z, 1, 6) || terrain.waterLevelAt(x, z) > -1e8) return true;
      const sid = terrain.surfaceId(x, z);
      return sid === SURF.mud || sid === SURF.sand;
    },
    lakes: terrain.lakes,
  };
  const gi0 = Math.ceil((ox - HALF + 6) / G), gi1 = Math.floor((ox + HALF - 6) / G);
  const gj0 = Math.ceil((oz - HALF + 6) / G), gj1 = Math.floor((oz + HALF - 6) / G);
  for (let gi = gi0; gi <= gi1; gi++) for (let gj = gj0; gj <= gj1; gj++) {
    const t = forestCell(gi, gj, ox, oz, ctx);
    if (t && Math.abs(t.x) <= HALF - 6 && Math.abs(t.z) <= HALF - 6) trees.push(t);
  }
  const nForestTrees = trees.length;

  {
    const OCC = 8, ON = Math.ceil(MAP_SIZE / OCC), occ = new Uint8Array(ON * ON);
    const cellOf = (x, z) => Math.min(ON - 1, Math.max(0, Math.floor((x + HALF) / OCC))) * ON + Math.min(ON - 1, Math.max(0, Math.floor((z + HALF) / OCC)));
    for (const t of trees) occ[cellOf(t.x, t.z)] = 1;
    const free = (x, z, r) => {
      for (let dx = -r; dx <= r; dx += OCC) for (let dz = -r; dz <= r; dz += OCC) if (occ[cellOf(x + dx, z + dz)]) return false;
      return true;
    };
    const ok = (x, z, clear) => {
      if (Math.abs(x) > HALF - 30 || Math.abs(z) > HALF - 30) return false;
      const y = terrain.surfaceHeight(x, z);
      if (forestDens(x + ox, z + oz, y) > 0.22 || terrain.isTrail(x, z, clear + 2)) return false;
      if (!siteClear(terrain.sites, x, z, 2) || inLakes(terrain, x, z, 1, 10)) return false;
      if (terrain.waterLevelAt(x, z) > -1e8 || terrain.surfaceId(x, z) !== SURF.grass) return false;
      return terrain.normalAt(x, z, nrm).y > 0.88 && free(x, z, clear);
    };
    const C = 36;
    for (let ci = Math.ceil((ox - HALF) / C); ci <= Math.floor((ox + HALF) / C); ci++) for (let cj = Math.ceil((oz - HALF) / C); cj <= Math.floor((oz + HALF) / C); cj++) {
      for (const t of meadowCell(ci, cj, ox, oz, ok, ctx.h)) { trees.push(t); occ[cellOf(t.x, t.z)] = 1; }
    }
  }

  const LOG_LEN = [4.2, 6.5, 9.0];
  const logs = [];
  for (let i = 0; i < nForestTrees; i++) {
    const t = trees[i];
    if (t.v === 4 || t.v >= 6 || t.h > 0.022) continue;
    const rnd = mulberry32(Math.floor(t.h * 1e9) ^ 0x2c1b3c6d);
    const a = rnd() * Math.PI * 2, d = 2.5 + rnd() * 4;
    const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
    const L = LOG_LEN[Math.floor(rnd() * 3)], yaw = rnd() * Math.PI * 2;
    const dx = Math.sin(yaw) * L / 2, dz = Math.cos(yaw) * L / 2;
    let ok = true;
    for (const f of [-1, 0, 1]) { const px = x + dx * f, pz = z + dz * f; if (terrain.isTrail(px, pz, 6) || terrain.waterLevelAt(px, pz) > -1e8 || Math.abs(px) > HALF - 20 || Math.abs(pz) > HALF - 20) ok = false; }
    if (!ok || !siteClear(terrain.sites, x, z, 0)) continue;
    const r = 0.14 + rnd() * 0.16 * (L / 6);
    if (Math.abs(terrain.surfaceHeight(x + dx, z + dz) - terrain.surfaceHeight(x - dx, z - dz)) > L * 0.45) continue;
    const rest = logRest(terrain, x, z, yaw, LOG_LEN, LOG_LEN.indexOf(L), r);
    if (rest) logs.push(x, rest.y, z, yaw, rest.pitch, r, rest.len);
  }

  forestFloor(trees, dims, gd, ld);
  const T = new Float32Array(trees.length * 7);
  trees.forEach((t, i) => { T.set([t.x, t.y, t.z, t.s, t.yaw, t.v, t.sub], i * 7); });
  return { trees: T, logs: Float32Array.from(logs) };
}

export function forestFloor(trees, dims, gd, ld) {
  for (const t of trees) {
    const v = dims[t.v];
    const litter = v.kind === 'spruce' || v.kind === 'pine' ? 0 : 128;
    const R = v.crownR * t.s * (v.kind === 'birch' ? 0.8 : 1.0) + 1.0;
    const cx = Math.round(t.x + HALF), cz = Math.round(t.z + HALF);
    const ri = Math.ceil(R);
    for (let dx = -ri; dx <= ri; dx++) for (let dz = -ri; dz <= ri; dz++) {
      const x = cx + dx, z = cz + dz;
      if (x < 0 || z < 0 || x >= DN || z >= DN) continue;
      const d = hyp(dx, dz) / R;
      if (d > 1) continue;
      const o = (z * DN + x) * 4;
      const w = 1 - d * d;
      const canopy = v.kind === 'dead' ? 0.3 : v.kind === 'birch' ? 0.65 : v.kind === 'apple' || v.kind === 'oak' ? 0.5 : 1.0;
      if (255 * w * canopy >= gd[o + 1]) ld[o + 2] = litter;
      gd[o + 1] = Math.min(255, Math.max(gd[o + 1], 255 * w * canopy));
      gd[o + 3] = Math.max(0, gd[o + 3] - 255 * w * canopy * 0.55);
      gd[o] = Math.max(100, gd[o] - 50 * w * canopy - (d < 0.25 ? 30 : 0));
    }
  }
}

export function placeVistaTrees(terrain, farLand, R = 1300) {
  const f = terrain.far, n = f.n, half = f.size / 2, S = 4.2, m = Math.ceil(R / S), out = [];
  const land = (x, z, c) => {
    const a = (x + half) / f.cell, b = (z + half) / f.cell, i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, o = (i * n + j) * 4 + c;
    return (farLand[o] * (1 - u) + farLand[o + n * 4] * u) * (1 - v) + (farLand[o + 4] * (1 - u) + farLand[o + n * 4 + 4] * u) * v;
  };
  for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) {
    const rb = Math.max(Math.abs(i), Math.abs(j)) * S;
    if (rb < HALF - 8 || rb > R) continue;
    const rnd = rngAt(i, j, 5107), x = (i + (rnd() - 0.5) * 0.9) * S, z = (j + (rnd() - 0.5) * 0.9) * S;
    if (Math.max(Math.abs(x), Math.abs(z)) < HALF - 6) continue;
    const h = land(x, z, 0), round = (land(x + 48, z, 0) + land(x - 48, z, 0) + land(x, z + 48, 0) + land(x, z - 48, 0)) / 4 - h;
    const crest = sst(1, 9, -round), thin = 0.46 * (1 - sst(HALF + 30, R, rb)) ** 1.5 + 0.03 + 0.3 * crest * (1 - sst(R - 250, R, rb));
    if (rnd() > sst(0.3, 0.75, land(x, z, 2) + (fbm(nForest, x * 0.02, z * 0.02, 2)) * 0.25) * thin) continue;
    const roll = rnd(), v = roll < 0.03 ? 5 : roll < 0.14 ? 4 : roll < 0.3 ? 2 + (rnd() < 0.5 ? 0 : 1) : rnd() < 0.55 ? 0 : 1;
    out.push(x, h, z, 0.8 + rnd() * 0.5, rnd() * Math.PI * 2, v);
  }
  return Float32Array.from(out);
}

export const FAR_TREES = 1024;
function placeFarTrees(terrain) {
  const W = terrain.world, ox = terrain.ox, oz = terrain.oz, R = FAR_TREES;
  const RM = 4, RN = Math.ceil(2 * R / RM) + 1, mask = new Uint8Array(RN * RN);
  const mark = (x, z, r) => {
    const cx = Math.round((x + R) / RM), cz = Math.round((z + R) / RM), rc = Math.ceil(r / RM);
    for (let a = -rc; a <= rc; a++) for (let b = -rc; b <= rc; b++) {
      const i = cx + a, j = cz + b;
      if (i >= 0 && j >= 0 && i < RN && j < RN) mask[i * RN + j] = 1;
    }
  };
  for (const e of W.roadsIn(ox - R, oz - R, ox + R, oz + R, 10)) for (let k = 0; k < e.xs.length; k += 4) mark(e.xs[k] - ox, e.zs[k] - oz, 7.5);
  const lakes = W.lakesNear(ox, oz, R + 200).map(l => ({ x: l.x - ox, z: l.z - oz, rx: l.rx, rz: l.rz }));
  const sites = [];
  for (const r of W.regionsIn(ox - R - 100, oz - R - 100, ox + R + 100, oz + R + 100)) for (const q of r.sites) sites.push({ ...q, x: q.x - ox, z: q.z - oz });
  for (const q of sites) if (q.type === 'quarry') mark(q.x, q.z, Math.max(q.rx, q.rz) + 4);
  const roadAt = (x, z) => { const i = Math.round((x + R) / RM), j = Math.round((z + R) / RM); return i >= 0 && j >= 0 && i < RN && j < RN && mask[i * RN + j] === 1; };
  const h = (x, z) => terrain.farHeight(x, z);
  const slopeY = (x, z) => { const e = 6, gx = (h(x + e, z) - h(x - e, z)) / (2 * e), gz = (h(x, z + e) - h(x, z - e)) / (2 * e); return 1 / Math.hypot(gx, 1, gz); };
  const inL = (x, z, m) => lakes.some(l => Math.hypot((x - l.x) / (l.rx + m), (z - l.z) / (l.rz + m)) < 1.05);
  const ctx = {
    h, lakes,
    flat: (x, z) => slopeY(x, z) >= 0.8,
    blocked: (x, z) => roadAt(x, z) || !siteClear(sites, x, z, 0) || inL(x, z, 6),
  };
  const out = [];
  const inWindow = (x, z) => Math.abs(x) <= HALF - 6 && Math.abs(z) <= HALF - 6;
  for (let gi = Math.ceil((ox - R) / G); gi <= Math.floor((ox + R) / G); gi++) for (let gj = Math.ceil((oz - R) / G); gj <= Math.floor((oz + R) / G); gj++) {
    if (hash3(gi, gj, 3311) >= SUB_SHARE) continue;
    const gx = gi * G - ox, gz = gj * G - oz;
    if (Math.abs(gx) < HALF - 12 && Math.abs(gz) < HALF - 12) continue;
    const t = forestCell(gi, gj, ox, oz, ctx);
    if (t && !inWindow(t.x, t.z)) out.push(t.x, t.y, t.z, t.s, t.yaw, t.v);
  }
  const okM = (x, z, clear) => {
    if (inWindow(x, z) && Math.abs(x) < HALF - 30 && Math.abs(z) < HALF - 30) return false;
    if (forestDens(x + ox, z + oz, h(x, z)) > 0.22 || roadAt(x, z)) return false;
    if (!siteClear(sites, x, z, 2) || inL(x, z, 10)) return false;
    return slopeY(x, z) > 0.88;
  };
  const C = 36;
  for (let ci = Math.ceil((ox - R) / C); ci <= Math.floor((ox + R) / C); ci++) for (let cj = Math.ceil((oz - R) / C); cj <= Math.floor((oz + R) / C); cj++) {
    const cx = ci * C + 18 - ox, cz = cj * C + 18 - oz;
    if (Math.abs(cx) < HALF - 60 && Math.abs(cz) < HALF - 60) continue;
    for (const t of meadowCell(ci, cj, ox, oz, okM, h)) if (!(Math.abs(t.x) < HALF - 30 && Math.abs(t.z) < HALF - 30)) out.push(t.x, t.y, t.z, t.s, t.yaw, t.v);
  }
  return Float32Array.from(out);
}

export function makeFarLand(terrain, { dens = forestDens, dry = [60, 160], green = 0, kindAt = null } = {}) {
  const f = terrain.far, n = f.n, H = f.heights, ox = terrain.ox, oz = terrain.oz, half = f.size / 2;
  const out = new Float32Array(n * n * 4);
  const at = (i, j) => H[Math.max(0, Math.min(n - 1, i)) * n + Math.max(0, Math.min(n - 1, j))];
  const blur = (r) => {
    const b = new Float32Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      let s2 = 0, c = 0;
      for (let a = -r; a <= r; a++) for (let q = -r; q <= r; q++) { s2 += at(i + a, j + q); c++; }
      b[i * n + j] = s2 / c;
    }
    return b;
  };
  const b1 = blur(1), b2 = blur(3), cover = (v, s) => sst(0.28, 0.8, v) * 1.1 * (1 - sst(0.72, 1.02, s));
  const kn = makeSimplex2D(9137);
  const lakes = terrain.world ? terrain.world.lakesNear(ox, oz, half + 200) : [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const o = i * n + j, h = H[o], X = ox - half + i * f.cell, Z = oz - half + j * f.cell;
    const gx = (at(i + 1, j) - at(i - 1, j)) / (2 * f.cell), gz = (at(i, j + 1) - at(i, j - 1)) / (2 * f.cell), slope = Math.hypot(gx, gz);
    const sunny = Math.max(-1, Math.min(1, (-gx * 0.41 + gz * 0.91) * 2.2 * 2));
    const hollow = Math.max(-1, Math.min(1, (b1[o] - h) * 0.35 + (b2[o] - h) * 0.1));
    let wet = 0;
    for (const l of lakes) wet = Math.max(wet, 1 - Math.hypot((X - l.x) / (l.rx * 1.6), (Z - l.z) / (l.rz * 1.6)));
    const nz = fbm(kn, X * 0.006, Z * 0.006, 3);
    const lush = 0.58 + green + 0.3 * hollow - 0.2 * sunny + 0.45 * Math.max(0, wet) - 0.2 * sst(0.35, 0.9, slope) - 0.2 * sst(dry[0], dry[1], h) + 0.22 * nz;
    const canopy = cover(dens(X, Z, h), slope);
    let kw = 1, ks = fbm(kn, X * 0.0021 + 31, Z * 0.0021, 2) > 0.05 ? 1 / 3 : 0;
    const sl = fbm(kn, X * 0.0017 - 17, Z * 0.0017, 2);
    if (sl > 0.25) { const w = sst(0.25, 0.4, sl) * 4; kw += w; ks += w; }
    out[o * 4] = h; out[o * 4 + 1] = Math.max(0, Math.min(1, lush)); out[o * 4 + 2] = Math.min(1, canopy); out[o * 4 + 3] = kindAt ? kindAt(X, Z) : ks / kw;
  }
  return out;
}

const LOG_GAP = 0.4;
export function logRest(terrain, x, z, yaw, lens, li, r) {
  const n = 12, G = new Float64Array(n + 1), sy = Math.sin(yaw), cy = Math.cos(yaw);
  for (let k = li; k >= 0; k--) {
    const L = lens[k], at = (i) => (i / n - 0.5) * L, hull = [];
    for (let i = 0; i <= n; i++) {
      const s = at(i), p = [s, (G[i] = terrain.surfaceHeight(x + sy * s, z + cy * s))];
      while (hull.length > 1) {
        const o = hull[hull.length - 2], a = hull[hull.length - 1];
        if ((a[0] - o[0]) * (p[1] - o[1]) - (a[1] - o[1]) * (p[0] - o[0]) < 0) break;
        hull.pop();
      }
      hull.push(p);
    }
    let best = null;
    for (let i = 1; i < hull.length; i++) {
      const a = hull[i - 1], b = hull[i];
      if (a[0] > 0 || b[0] < 0) continue;
      const slope = (b[1] - a[1]) / (b[0] - a[0]);
      if (!best || Math.abs(slope) < Math.abs(best.slope)) best = { slope, h: a[1] - slope * a[0] };
    }
    if (!best || Math.abs(best.slope) > 0.5) continue;
    let gap = 0;
    for (let i = 0; i <= n; i++) gap = Math.max(gap, best.h + best.slope * at(i) - G[i]);
    if (gap <= LOG_GAP) return { y: best.h + r * 0.8, pitch: Math.atan(best.slope), len: k };
  }
  return null;
}

const balls = new Map();
export function rockBall(r) {
  const detail = r > 0.9 ? 3 : 2;
  if (!balls.has(detail)) {
    const g = new THREE.IcosahedronGeometry(1, detail);
    g.deleteAttribute('normal'); g.deleteAttribute('uv');
    balls.set(detail, mergeVertices(g));
  }
  return balls.get(detail).clone();
}

const rockNoise = makeSimplex2D(99);
const _v = new THREE.Vector3();
function rockShape(rnd, r, flat) {
  const g = rockBall(r);
  const pos = g.attributes.position;
  const seed = rnd() * 100;
  const sx = r * (0.8 + rnd() * 0.5), sy = r * flat * (0.75 + rnd() * 0.4), sz = r * (0.8 + rnd() * 0.5);
  const colors = new Float32Array(pos.count * 3);
  const tint = 0.85 + rnd() * 0.25;
  const planes = [];
  for (let k = 0, n = 5 + Math.floor(rnd() * 4); k < n; k++) {
    const a = rnd() * Math.PI * 2, e = (rnd() - 0.35) * 1.4;
    planes.push([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e), 0.74 + rnd() * 0.22]);
  }
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i).normalize();
    let rad = 1;
    for (const [px, py, pz, d] of planes) { const c = _v.x * px + _v.y * py + _v.z * pz; if (c > 1e-3) rad = Math.min(rad, d / c); }
    const vx = _v.x * rad, vy = _v.y * rad, vz = _v.z * rad;
    const n = 1 + 0.16 * fbm(rockNoise, vx * 1.3 + seed, vz * 1.3 + vy * 0.7 + seed, 3) + 0.05 * rockNoise(vx * 5 + seed, vy * 5 - vz * 5);
    pos.setXYZ(i, vx * sx * n, vy * sy * n, vz * sz * n);
    const c = tint * (0.98 + 0.27 * (vy * 0.5 + 0.5));
    colors[i * 3] = c; colors[i * 3 + 1] = c * 0.97; colors[i * 3 + 2] = c * 0.92;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.rotateY(rnd() * Math.PI * 2);
  g.rotateX((rnd() - 0.5) * 0.4);
  const pts3 = [];
  for (let i = 0; i < pos.count; i++) pts3.push(new THREE.Vector3().fromBufferAttribute(pos, i));
  const hull = new ConvexHull().setFromPoints(pts3);
  const nf = hull.faces.length, fp = new Float64Array(nf * 4);
  const onHull = new Set();
  hull.faces.forEach((f, k) => {
    fp[k * 4] = f.normal.x; fp[k * 4 + 1] = f.normal.y; fp[k * 4 + 2] = f.normal.z; fp[k * 4 + 3] = f.constant;
    let e = f.edge; do { onHull.add(e.vertex.point); e = e.next; } while (e !== f.edge);
  });
  for (let i = 0; i < pts3.length; i++) {
    if (onHull.has(pts3[i])) continue;
    const p = pts3[i];
    let t = Infinity;
    for (let k = 0; k < nf * 4; k += 4) { const d = fp[k] * p.x + fp[k + 1] * p.y + fp[k + 2] * p.z; if (d > 1e-9) { const tt = fp[k + 3] / d; if (tt < t) t = tt; } }
    if (t > 1 && t < 2) pos.setXYZ(i, p.x * t, p.y * t, p.z * t);
  }
  g.computeVertexNormals();
  return { pos: new Float32Array(pos.array), nrm: new Float32Array(g.attributes.normal.array), col: colors, idx: new Uint32Array(g.index.array), sx, sy, sz };
}
const shapeCache = new Map();
const ROCK_CELL = 96;

const FOOT = [0.5, 0.42, 0.33];
export function soilFeet(terrain, pos, col) {
  for (let i = 0; i < pos.length; i += 3) {
    const h = pos[i + 1] - terrain.heightAt(pos[i], pos[i + 2]) + 0.05 * Math.sin(pos[i] * 7.3 + pos[i + 2] * 5.1);
    const k = 1 - smoothstep(-0.02, 0.3, h);
    if (k > 0) for (let c = 0; c < 3; c++) col[i + c] *= 1 + (FOOT[c] - 1) * k;
  }
}

export function rocksByCell(pos, idx, stones) {
  const cells = new Map(), out = new Uint32Array(idx.length);
  for (const st of stones) {
    const b = st.box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = st.v * 3; i < (st.v + st.nv) * 3; i += 3) for (let k = 0; k < 3; k++) { const p = pos[i + k]; if (p < b[k]) b[k] = p; if (p > b[k + 3]) b[k + 3] = p; }
    const key = Math.floor((b[0] + b[3]) / 2 / ROCK_CELL) * 1000 + Math.floor((b[2] + b[5]) / 2 / ROCK_CELL), c = cells.get(key);
    if (c) c.push(st); else cells.set(key, [st]);
  }
  let o = 0;
  return { idx: out, cells: [...cells.values()].map(list => {
    const start = o, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const st of list) { out.set(idx.subarray(st.i, st.i + st.ni), o); o += st.ni; for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], st.box[k]); b[k + 3] = Math.max(b[k + 3], st.box[k + 3]); } }
    return { start, count: o - start, x: (b[0] + b[3]) / 2, y: (b[1] + b[4]) / 2, z: (b[2] + b[5]) / 2, r: Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2 };
  }) };
}

function placeRocks(terrain) {
  const ox = terrain.ox, oz = terrain.oz;
  const rocks = [];
  const clear = (x, z, m) => Math.abs(x) < HALF - 4 && Math.abs(z) < HALF - 4 && !terrain.isTrail(x, z, m) && siteClear(terrain.sites, x, z, m - 4) && terrain.waterLevelAt(x, z) < -1e8 && !inLakes(terrain, x, z, 1, 4);
  const slopeAt = (x, z) => Math.hypot(terrain.heightAt(x + 1, z) - terrain.heightAt(x - 1, z), terrain.heightAt(x, z + 1) - terrain.heightAt(x, z - 1)) / 2;
  const C = 16;
  for (let ci = Math.ceil((ox - HALF) / C); ci < Math.floor((ox + HALF) / C); ci++) for (let cj = Math.ceil((oz - HALF) / C); cj < Math.floor((oz + HALF) / C); cj++) {
    const rnd = rngAt(ci, cj, 5501);
    if (rnd() > 0.16) continue;
    const x = (ci + rnd()) * C - ox, z = (cj + rnd()) * C - oz;
    if (!clear(x, z, 6)) continue;
    const sl = slopeAt(x, z), rocky = terrain.surfaceId(x, z) === SURF.rock ? 1 : Math.min(1, Math.max(0, (sl - 0.2) / 0.35));
    if (rnd() > 0.15 + 0.85 * rocky) continue;
    const big = rnd() < 0.15 + rocky * 0.15;
    const r = big ? 1.2 + rnd() * 1.4 : 0.35 + rnd() * 0.7;
    rocks.push({ id: `b${ci}_${cj}`, seed: (rnd() * 4294967296) >>> 0, x, z, r, flat: 0.65 + rnd() * 0.3, sink: 0.3 });
    if (rnd() < 0.5) for (let c = 0; c < 3; c++) {
      const px = x + (rnd() - 0.5) * r * 4, pz = z + (rnd() - 0.5) * r * 4, seed = (rnd() * 4294967296) >>> 0, rr = r * (0.3 + rnd() * 0.4);
      if (Math.abs(px) < HALF - 4 && Math.abs(pz) < HALF - 4) rocks.push({ id: `b${ci}_${cj}_${c}`, seed, x: px, z: pz, r: rr, flat: 0.7, sink: 0.35 });
    }
  }
  const C2 = 48;
  for (let ci = Math.ceil((ox - HALF) / C2); ci < Math.floor((ox + HALF) / C2); ci++) for (let cj = Math.ceil((oz - HALF) / C2); cj < Math.floor((oz + HALF) / C2); cj++) {
    const rnd = rngAt(ci, cj, 5603);
    if (rnd() > 0.4) continue;
    const x = (ci + rnd()) * C2 - ox, z = (cj + rnd()) * C2 - oz;
    if (!clear(x, z, 10)) continue;
    const sl = slopeAt(x, z);
    if (sl < 0.3 || sl > 0.9) continue;
    rocks.push({ id: `o${ci}_${cj}`, seed: (rnd() * 4294967296) >>> 0, x, z, r: 2.4 + rnd() * 2.2, flat: 0.55 + rnd() * 0.2, sink: 0.5 });
  }
  let nv = 0, ni = 0;
  const shapes = rocks.map(rk => {
    let s = shapeCache.get(rk.id);
    if (!s) {
      s = rockShape(mulberry32(rk.seed), rk.r, rk.flat);
      shapeCache.set(rk.id, s);
    }
    nv += s.pos.length / 3; ni += s.idx.length;
    return s;
  });
  if (shapeCache.size > 6000) shapeCache.clear();
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  const hulls = [], stones = [];
  let vo = 0, io = 0;
  rocks.forEach((rk, k) => {
    const s = shapes[k];
    const ground = Math.min(terrain.heightAt(rk.x - s.sx * 0.5, rk.z), terrain.heightAt(rk.x + s.sx * 0.5, rk.z), terrain.heightAt(rk.x, rk.z - s.sz * 0.5), terrain.heightAt(rk.x, rk.z + s.sz * 0.5), terrain.heightAt(rk.x, rk.z));
    const y = ground + s.sy * (1 - rk.sink) - s.sy, cy = y + s.sy;
    const n = s.pos.length / 3;
    for (let i = 0; i < n; i++) {
      pos[(vo + i) * 3] = s.pos[i * 3] + rk.x; pos[(vo + i) * 3 + 1] = s.pos[i * 3 + 1] + cy; pos[(vo + i) * 3 + 2] = s.pos[i * 3 + 2] + rk.z;
    }
    nrm.set(s.nrm, vo * 3); col.set(s.col, vo * 3);
    for (let i = 0; i < s.idx.length; i++) idx[io + i] = s.idx[i] + vo;
    hulls.push({ x: rk.x, y: cy, z: rk.z, pts: s.pos });
    stones.push({ v: vo, nv: n, i: io, ni: s.idx.length });
    vo += n; io += s.idx.length;
  });
  soilFeet(terrain, pos, col);
  return { pos, nrm, col, hulls, ...rocksByCell(pos, idx, stones) };
}

export function grassPyramid(groundData) {
  const grassDens = [];
  let w = DN, cur = new Uint8Array(DN * DN);
  for (let i = 0; i < DN * DN; i++) cur[i] = groundData[i * 4 + 3];
  grassDens.push({ w, a: cur });
  while (w > 1) {
    const w2 = Math.ceil(w / 2), nxt = new Uint8Array(w2 * w2);
    for (let z = 0; z < w2; z++) for (let x = 0; x < w2; x++) {
      const x0 = 2 * x, z0 = 2 * z, x1 = Math.min(w - 1, x0 + 1), z1 = Math.min(w - 1, z0 + 1);
      nxt[z * w2 + x] = Math.max(cur[z0 * w + x0], cur[z0 * w + x1], cur[z1 * w + x0], cur[z1 * w + x1]);
    }
    w = w2; cur = nxt;
    grassDens.push({ w, a: cur });
  }
  return grassDens;
}

const LIGHT_COL = {
  grass: [0.085, 0.15, 0.045], dry: [0.22, 0.22, 0.09], soil: [0.17, 0.12, 0.075], forest: [0.07, 0.062, 0.035],
  rock: [0.2, 0.19, 0.17], sand: [0.25, 0.22, 0.18], dirt: [0.21, 0.13, 0.075], mud: [0.1, 0.07, 0.045], water: [0.03, 0.07, 0.09],
};
export function makeLightMap(splat, gd, ld) {
  const G = LIGHT_N, f = new Float32Array(G * G * 4), C = LIGHT_COL, c = [0, 0, 0];
  const to = (col, k) => { c[0] += (col[0] - c[0]) * k; c[1] += (col[1] - c[1]) * k; c[2] += (col[2] - c[2]) * k; };
  for (let gz = 0; gz < G; gz++) for (let gx = 0; gx < G; gx++) {
    const o4 = (gz * G + gx) * 4;
    for (let j = 1; j < 4; j += 2) for (let i = 1; i < 4; i += 2) {
      const x = gx * 4 + i, z = gz * 4 + j, o = (z * DN + x) * 4, so = (Math.min(N, z * 2) * NN + Math.min(N, x * 2)) * 4;
      const dryK = Math.max(0, Math.min(1, (0.5 - ld[o] / 255) / 0.38)) * 0.7;
      for (let k = 0; k < 3; k++) c[k] = C.soil[k] + (C.grass[k] + (C.dry[k] - C.grass[k]) * dryK - C.soil[k]) * (gd[o + 3] / 255);
      to(C.forest, gd[o + 1] / 255 * 0.85);
      to(C.rock, splat[so + 2] / 255);
      to(C.sand, Math.max(splat[so + 3], ld[o + 1]) / 255);
      to(C.dirt, splat[so] / 255);
      to(C.mud, splat[so + 1] / 255);
      if (gd[o + 2] > 250) to(C.water, 1);
      f[o4] += c[0] / 4; f[o4 + 1] += c[1] / 4; f[o4 + 2] += c[2] / 4; f[o4 + 3] += gd[o] / 1020;
    }
  }
  boxBlur(f, G, 4, 1);
  const out = new Uint8Array(G * G * 4);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(255 * Math.min(1, (i & 3) === 3 ? f[i] : Math.sqrt(f[i])));
  return out;
}

export function windowData(t, b) {
  const trailByte = new Uint8Array(t.trailDist.length);
  for (let i = 0; i < trailByte.length; i++) trailByte[i] = Math.round(255 * Math.min(1, t.trailDist[i] / 6));
  return {
    trailByte,
    ox: t.ox, oz: t.oz,
    heights: t.heights, surface: t.surface, trailDist: t.trailDist, far: t.far,
    water: t.water, sites: t.sites, muds: t.muds, lakes: t.lakes,
    roads: (t.roads || []).map(r => ({ key: r.key, xs: r.path.xs, zs: r.path.zs, hs: Float64Array.from(r.hs), spur: r.spur })),
    light: makeLightMap(b.splat, b.groundData, b.landData),
    ...b,
  };
}

export function bakeWindow(terrain, dims) {
  const t0 = performance.now(), times = {};
  let tt = t0;
  const lap = (k) => { const t = performance.now(); times[k] = Math.round(t - tt); tt = t; };
  const splat = makeSplat(terrain);
  lap('splat');
  const hgt = new Float32Array(DN * DN);
  for (let x = 0; x < DN; x++) for (let z = 0; z < DN; z++) hgt[z * DN + x] = terrain.heights[Math.min(N, x * 2) * NN + Math.min(N, z * 2)];
  const groundData = makeGroundData(terrain, splat, hgt);
  lap('ground');
  const wet = new Float32Array(DN * DN);
  for (let i = 0; i < DN * DN; i++) wet[i] = groundData[i * 4 + 2] / 255;
  const landData = bakeLand(terrain, hgt, wet);
  lap('land');
  const { trees, logs } = placeTrees(terrain, dims, groundData, landData);
  lap('trees');
  const farTrees = terrain.world ? placeFarTrees(terrain) : new Float32Array(0);
  lap('farTrees');
  const farLand = makeFarLand(terrain);
  lap('farLand');
  const rocks = placeRocks(terrain);
  lap('rocks');
  const pyramid = makePyramid(terrain);
  lap('pyramid');
  const grassDens = grassPyramid(groundData);
  return { splat, groundData, landData, groundN: DN, trees, farTrees, farLand, logs, rocks, pyramid, grassDens, bakeTimes: times };
}
