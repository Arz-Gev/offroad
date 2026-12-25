import * as THREE from 'three';
import { makeSimplex2D, fbm, smoothstep } from '../../noise.js';
import { MAP_SIZE, N, SURF } from '../../terrain.js';
import { bakeRocks, rockKind } from '../../rocks.js';
import { footing } from '../../relief.js';
import { makeSplat, makeGroundData, bakeLand, forestFloor, logRest, makePyramid, grassPyramid, windowData, makeFarLand, placeVistaTrees } from '../../windowBake.js';
import { PAD, SPAWN, POI, HILL, STREAM, LANES } from './terrain.js';

const HALF = MAP_SIZE / 2, NN = N + 1, DN = MAP_SIZE + 1;

function rng(seed) {
  const r = () => {
    r.a = (r.a + 0x6D2B79F5) >>> 0;
    let t = r.a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.a = seed >>> 0;
  return r;
}

const ROCK_REGIONS = [
  { x: HILL.x, z: HILL.z, r0: HILL.r * 0.9, r1: HILL.r * 1.5, k: 0 },
  { x: POI.peak.x, z: POI.peak.z, r0: POI.peak.r * 0.8, r1: POI.peak.r * 1.25, k: 1 / 3 },
  { x: POI.quarry.x, z: POI.quarry.z, r0: 70, r1: 110, k: 2 / 3 },
  { x: POI.forest.x, z: POI.forest.z, r0: 90, r1: 160, k: 1 },
  ...STREAM.slice(0, 4).map(([x, z]) => ({ x, z, r0: 50, r1: 90, k: 1 })),
];

function placeTrees(terrain, dims) {
  const rnd = rng(777), was = terrain.before;
  const nForest = makeSimplex2D(5), nKind = makeSimplex2D(9);
  const trees = [];
  const lake = terrain.lake, q = POI.quarry;
  const G = 3.4;
  const forestDens = (x, z) => {
    let dens = fbm(nForest, x * 0.0065, z * 0.0065, 4) * 1.6 + 0.05;
    dens += smoothstep(-160, -260, z) * smoothstep(320, 200, Math.abs(x + 40)) * 0.75;
    dens -= smoothstep(220, 320, z) * smoothstep(-250, -120, x) * 0.3;
    dens += smoothstep(420, 470, Math.max(Math.abs(x), Math.abs(z))) * 0.4;
    if (Math.hypot(x, z) < 170) dens = dens * 0.7 - 0.08;
    return dens;
  };
  const nrm = new THREE.Vector3();
  const forestFit = (x, z) => {
    if (was.waterLevelAt(x, z) > -1e8) return false;
    const sid = was.surfaceId(x, z);
    return sid !== SURF.mud && sid !== SURF.sand && was.normalAt(x, z, nrm).y >= 0.8;
  };
  const meadowFit = (x, z) => was.waterLevelAt(x, z) <= -1e8 && was.surfaceId(x, z) === SURF.grass && was.normalAt(x, z, nrm).y > 0.88;
  for (let gx = -HALF + 6; gx < HALF - 6; gx += G) for (let gz = -HALF + 6; gz < HALF - 6; gz += G) {
    const x = gx + (rnd() - 0.5) * G * 0.9, z = gz + (rnd() - 0.5) * G * 0.9;
    const dens = forestDens(x, z);
    const p = smoothstep(0.28, 0.8, dens) * 0.72 + 0.008;
    if (rnd() > p) continue;
    if (terrain.isTrail(x, z, 7.5)) continue;
    if (x > PAD.x0 - 10 && x < PAD.x1 + 10 && z > PAD.z0 - 10 && z < PAD.z1 + 10) continue;
    if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 30) continue;
    if (Math.hypot((x - lake.x) / (lake.rx + 6), (z - lake.z) / (lake.rz + 6)) < 1.05) continue;
    if (Math.hypot((x - q.x) / (q.rx + 4), (z - q.z) / (q.rz + 4)) < 1) continue;
    if (Math.hypot(x - POI.hut.x, z - POI.hut.z) < 16) continue;
    if (!forestFit(x, z)) continue;
    const y = was.surfaceHeight(x, z);
    const wet = Math.max(0, 1 - Math.hypot((x - lake.x) / (lake.rx + 70), (z - lake.z) / (lake.rz + 70)));
    const k = nKind(x * 0.01, z * 0.01);
    let vi;
    const roll = rnd();
    if (roll < 0.025) vi = 5;
    else if (roll < 0.06 + wet * 0.6 + smoothstep(150, 300, z) * 0.35 + (k > 0.45 ? 0.2 : 0)) vi = 4;
    else if (y > 30 || k < -0.35 || roll < 0.2) vi = rnd() < 0.5 ? 2 : 3;
    else vi = rnd() < 0.55 ? 0 : 1;
    const s = 0.75 + rnd() * 0.5;
    trees.push({ x, y: footing(terrain, x, z), z, s, yaw: rnd() * Math.PI * 2, v: vi });
  }

  {
    const OCC = 6, ON = Math.ceil(MAP_SIZE / OCC), occ = new Uint8Array(ON * ON);
    const cellOf = (x, z) => Math.min(ON - 1, Math.max(0, Math.floor((x + HALF) / OCC))) * ON + Math.min(ON - 1, Math.max(0, Math.floor((z + HALF) / OCC)));
    for (const t of trees) occ[cellOf(t.x, t.z)] = 1;
    const free = (x, z, r) => {
      for (let dx = -r; dx <= r; dx += OCC) for (let dz = -r; dz <= r; dz += OCC) if (occ[cellOf(x + dx, z + dz)]) return false;
      return true;
    };
    const ok = (x, z, clear) => {
      if (Math.abs(x) > HALF - 30 || Math.abs(z) > HALF - 30) return false;
      if (forestDens(x, z) > 0.22 || terrain.isTrail(x, z, clear + 2)) return false;
      if (x > PAD.x0 - 14 && x < PAD.x1 + 14 && z > PAD.z0 - 14 && z < PAD.z1 + 14) return false;
      if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 28) return false;
      if (Math.hypot((x - lake.x) / (lake.rx + 10), (z - lake.z) / (lake.rz + 10)) < 1.05) return false;
      if (Math.hypot((x - q.x) / (q.rx + 6), (z - q.z) / (q.rz + 6)) < 1) return false;
      if (Math.hypot(x - POI.hut.x, z - POI.hut.z) < 18) return false;
      return meadowFit(x, z) && free(x, z, clear);
    };
    let placed = 0;
    for (let tries = 0; tries < 9000 && placed < 150; tries++) {
      const x = (rnd() - 0.5) * (MAP_SIZE - 60), z = (rnd() - 0.5) * (MAP_SIZE - 60);
      const oak = rnd() < 0.35;
      if (!ok(x, z, oak ? 12 : 8)) continue;
      const n = oak ? 1 : rnd() < 0.4 ? 1 : 2 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const a = rnd() * Math.PI * 2, d = k === 0 ? 0 : 5 + rnd() * 4;
        const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        if (k > 0 && !ok(px, pz, 4)) continue;
        const vi = oak ? 8 : rnd() < 0.5 ? 6 : 7;
        trees.push({ x: px, y: footing(terrain, px, pz), z: pz, s: oak ? 0.85 + rnd() * 0.35 : 0.8 + rnd() * 0.4, yaw: rnd() * Math.PI * 2, v: vi });
        occ[cellOf(px, pz)] = 1;
        placed++;
      }
    }
  }

  const LOG_LEN = [4.2, 6.5, 9.0];
  const logs = [];
  let nLogs = 0;
  for (let tries = 0; tries < 20000 && nLogs < 260; tries++) {
    const t = trees[Math.floor(rnd() * trees.length)];
    if (!t || t.v === 4 || t.v >= 6) continue;
    const a = rnd() * Math.PI * 2, d = 2.5 + rnd() * 4;
    const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
    const L = LOG_LEN[Math.floor(rnd() * 3)], yaw = rnd() * Math.PI * 2;
    const dx = Math.sin(yaw) * L / 2, dz = Math.cos(yaw) * L / 2;
    let ok = true, dry = true;
    for (const f of [-1, 0, 1]) {
      const px = x + dx * f, pz = z + dz * f;
      if (terrain.isTrail(px, pz, 6) || Math.abs(px) > HALF - 20 || Math.abs(pz) > HALF - 20) ok = false;
      else if (was.waterLevelAt(px, pz) > -1e8) dry = false;
    }
    if (!ok || !dry || (x > PAD.x0 - 10 && x < PAD.x1 + 10 && z > PAD.z0 - 10 && z < PAD.z1 + 10) || Math.hypot(x - POI.hut.x, z - POI.hut.z) < 14) continue;
    const r = 0.14 + rnd() * 0.16 * (L / 6);
    if (Math.abs(was.surfaceHeight(x + dx, z + dz) - was.surfaceHeight(x - dx, z - dz)) > L * 0.45) continue;
    nLogs++;
    const rest = logRest(terrain, x, z, yaw, LOG_LEN, LOG_LEN.indexOf(L), r);
    if (rest) logs.push(x, rest.y, z, yaw, rest.pitch, r, rest.len);
  }

  const T = new Float32Array(trees.length * 7);
  trees.forEach((t, i) => { T.set([t.x, t.y, t.z, t.s, t.yaw, t.v, 1], i * 7); });
  return { list: trees, trees: T, logs: Float32Array.from(logs) };
}

function placeRocks(terrain) {
  const rnd = rng(1234), rnd2 = rng(4321), was = terrain.before;
  const list = [];
  const dry = (x, z) => was.waterLevelAt(x, z) < -1e8;
  const addRock = (x, z, r, flat = 0.75, sink = 0.55) => {
    const seed = Math.floor(rnd() * 4294967296), size = [r * (0.76 + rnd() * 0.48), r * flat * (0.72 + rnd() * 0.38), r * (0.76 + rnd() * 0.48)];
    rnd();
    for (let k = 3 * (5 + Math.floor(rnd2() * 4)); k > 0; k--) rnd2();
    list.push({ x, z, r, size, sink, seed, yaw: rnd() * Math.PI * 2, lean: (rnd() - 0.5) * 0.4 });
  };
  const clear = (x, z, m) => !terrain.isTrail(x, z, m) && !(x > PAD.x0 - m && x < PAD.x1 + m && z > PAD.z0 - m && z < PAD.z1 + m)
    && Math.hypot(x - SPAWN.x, z - SPAWN.z) > 25 && Math.hypot(x - POI.hut.x, z - POI.hut.z) > 14 && dry(x, z);
  const slopeAt = (x, z) => Math.hypot(was.heightAt(x + 1, z) - was.heightAt(x - 1, z), was.heightAt(x, z + 1) - was.heightAt(x, z - 1)) / 2;

  for (let k = 0; k < 46; k++) {
    const z = 40 - rnd() * 62, x = LANES.C + (rnd() - 0.5) * 6.4;
    addRock(x, z, 0.28 + rnd() * rnd() * 0.62, 0.66, 0.38);
  }
  let placed = 0;
  for (let tries = 0; tries < 9000 && placed < 260; tries++) {
    const x = (rnd() - 0.5) * (MAP_SIZE - 40), z = (rnd() - 0.5) * (MAP_SIZE - 40);
    if (!clear(x, z, 6)) continue;
    const sl = slopeAt(x, z), rocky = was.surfaceId(x, z) === SURF.rock ? 1 : Math.min(1, Math.max(0, (sl - 0.2) / 0.35));
    if (rnd() > 0.3 + 0.7 * rocky) continue;
    const big = rnd() < 0.15 + rocky * 0.15;
    const r = big ? 1.2 + rnd() * 1.4 : 0.35 + rnd() * 0.7;
    addRock(x, z, r, 0.65 + rnd() * 0.3, 0.5);
    if (rnd() < 0.5) for (let c = 0; c < 3; c++) addRock(x + (rnd() - 0.5) * r * 4, z + (rnd() - 0.5) * r * 4, r * (0.3 + rnd() * 0.4), 0.7, 0.5);
    placed++;
  }
  placed = 0;
  for (let tries = 0; tries < 6000 && placed < 55; tries++) {
    const x = (rnd() - 0.5) * (MAP_SIZE - 60), z = (rnd() - 0.5) * (MAP_SIZE - 60);
    if (!clear(x, z, 10)) continue;
    const sl = slopeAt(x, z);
    if (sl < 0.3 || sl > 0.9) continue;
    addRock(x, z, 2.4 + rnd() * 2.2, 0.55 + rnd() * 0.2, 0.7);
    placed++;
  }
  const wood = makeSimplex2D(5);
  return {
    rocks: bakeRocks(terrain, list, (x, z) => rockKind(x, z, x, z, ROCK_REGIONS, false), (x, z) => smoothstep(-0.15, 0.35, fbm(wood, x * 0.0065, z * 0.0065, 4))),
    hutSeed: rnd2.a,
  };
}

export function bakeSoil(terrain, dims) {
  const splat = makeSplat(terrain);
  const hgt = new Float32Array(DN * DN);
  for (let x = 0; x < DN; x++) for (let z = 0; z < DN; z++) hgt[z * DN + x] = terrain.heights[Math.min(N, x * 2) * NN + Math.min(N, z * 2)];
  const groundData = makeGroundData(terrain, splat, hgt);
  const wet = new Float32Array(DN * DN);
  for (let i = 0; i < DN * DN; i++) wet[i] = groundData[i * 4 + 2] / 255;
  const landData = bakeLand(terrain, hgt, wet, { dry: [30, 90], slate: false, regions: ROCK_REGIONS });
  const { list, trees, logs } = placeTrees(terrain, dims);
  forestFloor(list, dims, groundData, landData);
  return windowData(terrain, { splat, groundData, landData, groundN: DN, trees, logs, grassDens: grassPyramid(groundData) });
}

export function bakeStone(terrain) {
  const { rocks, hutSeed } = placeRocks(terrain);
  const wood = makeSimplex2D(5), zone = makeSimplex2D(1301), stone = makeSimplex2D(1303);
  const farLand = makeFarLand(terrain, {
    dry: [300, 700], green: 0.06,
    dens: (x, z, h) => fbm(wood, x * 0.0065, z * 0.0065, 4) * 1.5 + 0.72 + 0.55 * fbm(zone, x * 0.0011, z * 0.0011, 2) - smoothstep(330, 470, h + 60 * zone(x * 0.004 + 7, z * 0.004)) * 2.2,
    kindAt: (x, z) => smoothstep(-0.1, 0.25, fbm(stone, x * 0.0007, z * 0.0007, 2)) / 3,
  });
  return { rocks, hutSeed, farLand, farTrees: placeVistaTrees(terrain, farLand), pyramid: makePyramid(terrain) };
}

export function joinLand(soil, { hutSeed, ...stone }) {
  soil.sites.find(s => s.type === 'hut').seed = hutSeed;
  return { ...soil, ...stone };
}

export const bakeClassic = (terrain, dims) => joinLand(bakeSoil(terrain, dims), bakeStone(terrain));
