import { makeSimplex2D, fbm, smoothstep, lerp } from '../../noise.js';
import { MAP_SIZE, CELL, N, SURF } from '../../terrain.js';

// The proving ground by the start (the classic map): an off-road park in the meadow. A loop course (5.6 m of worn
// track) runs round it: the start gate on the paved apron, a wading basin, whoops, a gravel corner, logs, a rocky
// corner, washboard, a timber bridge over a ditch (a narrow track bridge beside it), a gravel corner and a mud hole.
// Inside the loop: the test hill (a grassy mound: a 30° paved ramp cut into it between concrete walls, a 35° rock
// face, a 20° face with a descent lane and a side-slope traverse, a flag on top) and a yard of stations: the axle
// twister, the seesaw, the rock garden and concrete steps.
// This file holds the layout (shared by the ground and the built things, provingGround.js) and shapes the ground.
//
// Everything stays inside the old pad's box (PAD) and 5 m round it: the trees, logs and boulders of the whole map are
// placed by random sequences that test the land (bake.js), and none of their tests looks inside that margin, so they
// stand where they always stood. The pad's flattening (terrain.js) is kept: the park is shaped on top of it.

export const PAD = { x0: -80, x1: -12, z0: -38, z1: 52 };
// the old spawn on the trail: the forest and the rocks keep their clearing round it (bake.js), the land its flattening
export const CLEARING = { x: 0, z: 46 };
export const PARK_SPAWN = { x: -21, z: 45, yaw: 0 };

const D = Math.PI / 180;
export const dirOf = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)];   // the way a yaw faces (yaw 0: -z)
export const leftOf = (yaw) => [-Math.cos(yaw), Math.sin(yaw)];   // its left

// ---------------------------------------------------------------- the course
// straights ('S', length) and turns ('L' / 'R', radius, degrees) from the start line, anticlockwise seen from above
const START = { x: -21, z: 35, yaw: 0 };
const COURSE = [['S', 53], ['L', 13, 90], ['S', 25], ['L', 13, 90], ['S', 53], ['L', 13, 90], ['S', 25], ['L', 13, 90]];
export const COURSE_W = 5.6;

function buildCourse(step = 0.25) {
  const xs = [], zs = [], ys = [], ss = [];
  let x = START.x, z = START.z, yaw = START.yaw, s = 0;
  const push = () => { xs.push(x); zs.push(z); ys.push(yaw); ss.push(s); };
  push();
  for (const seg of COURSE) {
    if (seg[0] === 'S') {
      const n = Math.max(1, Math.round(seg[1] / step)), [dx, dz] = dirOf(yaw);
      for (let k = 1; k <= n; k++) { x += dx * seg[1] / n; z += dz * seg[1] / n; s += seg[1] / n; push(); }
    } else {
      const R = seg[1], ang = seg[2] * D * (seg[0] === 'L' ? 1 : -1), sg = Math.sign(ang);
      const L = R * Math.abs(ang), n = Math.max(1, Math.round(L / step));
      const [nx, nz] = leftOf(yaw), cx = x + nx * R * sg, cz = z + nz * R * sg, y0 = yaw;
      for (let k = 1; k <= n; k++) {
        yaw = y0 + ang * k / n;
        const [mx, mz] = leftOf(yaw);
        x = cx - mx * R * sg; z = cz - mz * R * sg; s += L / n; push();
      }
    }
  }
  return { xs: Float64Array.from(xs), zs: Float64Array.from(zs), ys: Float64Array.from(ys), ss: Float64Array.from(ss), length: s };
}
export const course = buildCourse();
// a point of the course: { x, z, yaw } at distance s from the start line (wraps)
export function courseAt(s, t = 0) {
  const L = course.length, n = course.ss.length;
  s = ((s % L) + L) % L;
  const f = s / L * (n - 1), k = Math.min(n - 2, Math.floor(f)), u = f - k;
  const x = lerp(course.xs[k], course.xs[k + 1], u), z = lerp(course.zs[k], course.zs[k + 1], u);
  const yaw = lerp(course.ys[k], course.ys[k + 1], u);
  const [lx, lz] = leftOf(yaw);
  return { x: x + lx * t, z: z + lz * t, yaw };
}

// ---------------------------------------------------------------- the layout
// sections of the course by distance from the start line (s0..s1), and the stations of the yard
export const PARK = {
  gate: { s: 2.5 },
  basin: { s0: 8, s1: 27, w: 5.0, depth: 0.62, ramp: 4.2, water: 0.14 },   // concrete trough: inner width, floor depth, ramp length, water below the rim
  whoops: { s0: 30.5, n: 3, wave: 5.5, h: 0.42 },
  gravelNE: { s0: 53, s1: 74 },
  logs: { s: [78.5, 82.5, 86.8, 91, 95.2], r: [0.13, 0.17, 0.21, 0.25, 0.18], yaw: [0.12, -0.16, 0.08, -0.1, 0.18] },
  rockyNW: { s0: 99, s1: 119 },
  washboard: { s0: 123, s1: 143, wave: 1.6, h: 0.055 },
  ditch: { z: 26, x0: -84, x1: -63, top: 7.2, bottom: 2.0, depth: 1.9, water: 0.28 },   // across the west straight
  bridge: { x: -72, w: 4.0, len: 10.4, rise: 0.3 },
  trackBridge: { x: -65.2, gauge: 1.7, w: 0.9, len: 9.6 },
  gravelSW: { s0: 172, s1: 193 },
  mud: { s0: 197, s1: 212, depth: 0.42, w: 4.6 },
  apron: { x0: -39, x1: -13, z0: 32.5, z1: 51 },
  // plateau centre and half size, height; face angles (the grassy ones under ~22°: grass thins out on steeper ground);
  // the paved ramp up the south face: its width, angle, retaining walls' thickness
  hill: { x: -44, z: -8, half: 4, h: 6, n: 22, e: 35, s: 22, w: 20, ramp: 4.4, rampAng: 30, wall: 0.8 },
  traverse: { x: -56.2, z0: -18, z1: 2 },   // the side-slope line across the west face
  twister: { x: -58, z0: 33, z1: 13, n: 6, h: 0.5 },
  rocks: { x: -32, z0: 31, z1: 12, w: 8 },
  steps: { z: 40, x0: -55, x1: -37, w: 3.6, h: [0.22, 0.44, 0.66] },
  seesaw: { x: -51.5, z: 24, len: 8.2, w: 3.3, pivot: 0.82 },   // between the twister's lane and the ramp's run-up
  tower: { x: -15.2, z: 19.5 },
};

// ---------------------------------------------------------------- the hill
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
// the paved ramp's cut: x span (the slab, then the walls), the crest, the foot and where the cut ends (the face
// reaches the floor)
export function rampInfo() {
  const P = PARK.hill, crest = P.z + P.half;
  return { x: P.x, half: P.ramp / 2, wall: P.wall, crest, foot: crest + P.h / Math.tan(P.rampAng * D), end: crest + P.h / Math.tan(P.s * D), ang: P.rampAng * D };
}
// the faces alone (no cut)
function hillFaces(x, z) {
  const P = PARK.hill;
  const dn = (P.z - P.half) - z, ds = z - (P.z + P.half), de = x - (P.x + P.half), dw = (P.x - P.half) - x;
  let h = P.h;
  h = smin(h, P.h - dn * Math.tan(P.n * D), 1.6);
  h = smin(h, P.h - ds * Math.tan(P.s * D), 0.8);   // (a sharper edge at the ramp's crest)
  h = smin(h, P.h - de * Math.tan(P.e * D), 2.6);   // (a rounder crest: a truck's belly clears it)
  h = smin(h, P.h - dw * Math.tan(P.w * D), 2.4);
  // the foot rounds into the floor; wider below the rock face (its toe eases a truck onto the steep face)
  return -smin(-h, 0, 1.4 + 1.2 * smoothstep(-2, 2, de - Math.max(dn, ds, dw)));
}
// height of the test hill above the park's floor. The ramp is cut into the south face: a true plane from the crest to
// its foot, then level to where the face meets the floor; the ground steps up to the face inside the walls
export function hillHeight(x, z) {
  const h = hillFaces(x, z), R = rampInfo();
  if (Math.abs(x - R.x) < R.half + R.wall * 0.55 && z > R.crest - 1.2) {
    const plane = Math.max(0, Math.min(PARK.hill.h, PARK.hill.h - (z - R.crest) * Math.tan(R.ang)));
    return z < R.crest ? Math.max(h, plane) : Math.min(h, plane);   // (no dip behind the crest)
  }
  return h;
}
// the face's height beside the cut (the retaining walls' tops follow it)
export const hillFaceAt = hillFaces;

// ---------------------------------------------------------------- the ground
const HALF = MAP_SIZE / 2, NN = N + 1;
const M = 5;   // the margin round PAD the park may touch
const BX0 = PAD.x0 - M, BX1 = PAD.x1 + M, BZ0 = PAD.z0 - M, BZ1 = PAD.z1 + M;
const ix0 = Math.round((BX0 + HALF) / CELL), ix1 = Math.round((BX1 + HALF) / CELL);
const iz0 = Math.round((BZ0 + HALF) / CELL), iz1 = Math.round((BZ1 + HALF) / CELL);
const GW = ix1 - ix0 + 1, GH = iz1 - iz0 + 1;

// nearest course point per cell of the park's box: s (along), t (to the left), d = |t| (1e9: far from it)
function courseFrame() {
  const S = new Float32Array(GW * GH), T = new Float32Array(GW * GH), Dd = new Float32Array(GW * GH).fill(1e9);
  const { xs, zs, ss } = course, n = xs.length, R = 12;
  for (let k = 0; k < n - 1; k++) {
    const ax = xs[k], az = zs[k], bx = xs[k + 1], bz = zs[k + 1];
    const abx = bx - ax, abz = bz - az, ab2 = abx * abx + abz * abz || 1e-9, len = Math.sqrt(ab2);
    const gx0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - BX0) / CELL)), gx1 = Math.min(GW - 1, Math.ceil((Math.max(ax, bx) + R - BX0) / CELL));
    const gz0 = Math.max(0, Math.floor((Math.min(az, bz) - R - BZ0) / CELL)), gz1 = Math.min(GH - 1, Math.ceil((Math.max(az, bz) + R - BZ0) / CELL));
    for (let gx = gx0; gx <= gx1; gx++) {
      const x = BX0 + gx * CELL;
      for (let gz = gz0; gz <= gz1; gz++) {
        const z = BZ0 + gz * CELL;
        let u = ((x - ax) * abx + (z - az) * abz) / ab2;
        u = Math.max(0, Math.min(1, u));
        const px = ax + abx * u, pz = az + abz * u, d = Math.hypot(x - px, z - pz), g = gx * GH + gz;
        if (d < Dd[g]) {
          Dd[g] = d; S[g] = ss[k] + (ss[k + 1] - ss[k]) * u;
          // left of the direction of travel: positive t
          T[g] = ((x - ax) * -abz + (z - az) * abx) / len >= 0 ? -d : d;
        }
      }
    }
  }
  return { S, T, D: Dd };
}

const inS = (s, s0, s1) => s >= s0 && s <= s1;
// a soft band: 1 inside [a, b], 0 beyond `soft` outside it
const band = (v, a, b, soft) => smoothstep(a - soft, a, v) * (1 - smoothstep(b, b + soft, v));

// t: the ClassicTerrain (heights, surface, trailDist, water, muds); padH its pad's level
export function shapePark(t, padH) {
  const H = t.heights, S = t.surface, TD = t.trailDist;
  const nRel = makeSimplex2D(9071), nDet = makeSimplex2D(9072);
  const fr = courseFrame();
  const P = PARK, W2 = COURSE_W / 2;
  const at = (gx, gz) => gx * GH + gz;
  const idxOf = (gx, gz) => (ix0 + gx) * NN + (iz0 + gz);
  // weight of the park inside its box: 1 inside PAD, fading out over the margin
  const boxW = (x, z) => {
    const dx = Math.max(PAD.x0 - x, 0, x - PAD.x1), dz = Math.max(PAD.z0 - z, 0, z - PAD.z1);
    return smoothstep(M, 0.5, Math.hypot(dx, dz));
  };

  // pass 1: the floor (gentle relief away from the course and the stations), the hill
  for (let gx = 0; gx < GW; gx++) for (let gz = 0; gz < GH; gz++) {
    const x = BX0 + gx * CELL, z = BZ0 + gz * CELL, i = idxOf(gx, gz), g = at(gx, gz);
    const wb = boxW(x, z);
    if (wb <= 0) continue;
    const d = fr.D[g];
    // the floor: a meadow with low swells (none on the course and its verges, none on the yard's level bases)
    const flat = Math.max(smoothstep(W2 + 5, W2 + 1, d), stationFlat(x, z), apronFlat(x, z), smoothstep(0, 0.6, hillFaces(x, z)));
    const rel = (fbm(nRel, x * 0.045, z * 0.045, 3) * 0.55 + 0.12) * (1 - flat);
    let h = padH + rel;
    h += hillHeight(x, z);
    H[i] = lerp(H[i], h, wb);
    if (wb > 0.99) S[i] = SURF.grass;
  }

  // pass 2: the course (ruts and crown, the track's sections) and its surfaces
  for (let gx = 0; gx < GW; gx++) for (let gz = 0; gz < GH; gz++) {
    const g = at(gx, gz), d = fr.D[g];
    if (d > W2 + 4) continue;
    const x = BX0 + gx * CELL, z = BZ0 + gz * CELL, i = idxOf(gx, gz), s = fr.S[g], tt = fr.T[g];
    if (boxW(x, z) < 0.999) continue;
    const onW = smoothstep(W2 + 1.2, W2 - 0.4, d);   // on the track (verges fade)
    // ruts, a crown and a little roughness, as the trails (terrain.js buildTrails), off the paved apron
    const paved = apronFlat(x, z) > 0.5;
    if (!paved) {
      const rut = Math.exp(-(((d - 0.8) / 0.34) ** 2));
      H[i] += onW * (-0.05 * rut + 0.018 * Math.exp(-((d / 0.5) ** 2)) + fbm(nDet, x * 0.25, z * 0.25, 2) * 0.025);
      if (d < 7) TD[i] = Math.min(TD[i], d);
    }
    // whoops: long round humps across the track
    { const w = P.whoops, s1 = w.s0 + w.n * w.wave;
      if (inS(s, w.s0, s1)) H[i] += w.h * 0.5 * (1 - Math.cos((s - w.s0) / w.wave * Math.PI * 2)) * smoothstep(W2 + 2, W2 - 0.5, d); }
    // washboard: corrugations across the track
    { const w = P.washboard;
      if (inS(s, w.s0 - 2, w.s1 + 2)) H[i] += w.h * Math.sin((s - w.s0) / w.wave * Math.PI * 2) * band(s, w.s0, w.s1, 2) * smoothstep(W2 + 0.6, W2 - 0.6, d); }
    // surfaces
    if (d < W2 + 0.2) {
      let sf = SURF.dirt;
      if (inS(s, P.gravelNE.s0, P.gravelNE.s1) || inS(s, P.gravelSW.s0, P.gravelSW.s1)) sf = SURF.sand;
      if (inS(s, P.rockyNW.s0, P.rockyNW.s1) && fbm(nDet, x * 0.3 + 5, z * 0.3, 2) > -0.05) sf = SURF.rock;
      S[i] = sf;
    } else if (d < W2 + 1.4 && fbm(nDet, x * 0.6, z * 0.6, 2) > 0.05 - (W2 + 1.4 - d) * 0.25) S[i] = SURF.dirt;   // ragged verges
  }

  // the stations of the yard and the course's built sections (their bases)
  shapeHill(t, nDet);
  shapeBasin(t, fr);
  shapeDitch(t);
  shapeMud(t, fr);
  shapeTwister(t);
  shapeRockGarden(t, nDet);
  shapeStations(t, nDet);
}

// level bases under the built stations (steps, seesaw), 0..1
function stationFlat(x, z) {
  const P = PARK;
  const st = P.steps, ss = P.seesaw, tw = P.twister, rg = P.rocks;
  let f = band(x, st.x0 - 3, st.x1 + 3, 3) * band(z, st.z - 4, st.z + 4, 3);
  f = Math.max(f, band(x, ss.x - 3, ss.x + 3, 3) * band(z, ss.z - ss.len / 2 - 4, ss.z + ss.len / 2 + 4, 3));
  f = Math.max(f, band(x, tw.x - 4, tw.x + 4, 3) * band(z, tw.z1 - 3, tw.z0 + 3, 3));
  f = Math.max(f, band(x, rg.x - rg.w / 2 - 2, rg.x + rg.w / 2 + 2, 3) * band(z, rg.z1 - 3, rg.z0 + 3, 3));
  // the tower's footing
  f = Math.max(f, band(x, P.tower.x - 2.5, P.tower.x + 2.5, 2) * band(z, P.tower.z - 2.5, P.tower.z + 6, 2));
  // the run-up to the paved ramp's cut
  const R = rampInfo();
  f = Math.max(f, band(x, R.x - 4, R.x + 4, 3) * band(z, R.end - 1, R.end + 12, 4));
  return f;
}
export function apronFlat(x, z) {
  const a = PARK.apron;
  return band(x, a.x0, a.x1, 1.5) * band(z, a.z0, a.z1, 1.5);
}

// the hill's faces: surfaces and a little roughness on the earth and rock faces
function shapeHill(t, nDet) {
  const P = PARK.hill, R = rampInfo(), H = t.heights, S = t.surface;
  const x0 = P.x - P.half - 22, x1 = P.x + P.half + 14, z0 = P.z - P.half - 18, z1 = P.z + P.half + 18;
  t.stampRect(x0, x1, z0, z1, (x, z, i) => {
    const hf = hillFaces(x, z), dx = Math.abs(x - R.x);
    if (dx < R.half + R.wall + 0.6 && z > R.crest - 0.3 && z < R.end + 0.6) {
      // the cut: under the slabs sunk a little and 'mud' (no plants or stones come through the concrete; the slabs'
      // colliders are what the tyres touch), dirt under the walls' feet
      if (dx < R.half - 0.3 && z > R.crest + 0.4) { H[i] -= 0.1; S[i] = SURF.mud; t.trailDist[i] = 1e9; }
      else if (dx < R.half + R.wall) S[i] = SURF.dirt;
      return;
    }
    if (hf < 0.05) return;
    const top = hf > P.h - 0.05;
    const de = x - (P.x + P.half), dw = (P.x - P.half) - x, dn = (P.z - P.half) - z, ds = z - (P.z + P.half);
    const m = Math.max(de, dw, dn, ds), face = m === de ? 'e' : m === dw ? 'w' : m === dn ? 'n' : 's';
    if (top) { S[i] = SURF.sand; return; }
    const rough = fbm(nDet, x * 0.35 + 3, z * 0.35, 3);
    if (face === 'e') {
      // the rock face: ledges, rock surface
      H[i] += Math.max(0, rough) * 0.16 * smoothstep(0.6, 1.8, hf) * smoothstep(P.h - 0.2, P.h - 1.5, hf);
      S[i] = SURF.rock;
    } else {
      H[i] += rough * 0.14 * smoothstep(0.3, 1.2, hf) * smoothstep(P.h - 0.1, P.h - 1.2, hf);
      // the west face: a worn lane straight down its middle (the descent)
      const dl = Math.abs(z - P.z);
      if (face === 'w' && dl < 2.4 + 0.5 * fbm(nDet, x * 0.5, z * 0.5, 2)) { S[i] = SURF.dirt; t.trailDist[i] = Math.min(t.trailDist[i], dl); }
    }
  });
  // the side-slope traverse across the west face: a worn line (trail distance) along the contour
  const tr = PARK.traverse;
  t.stampRect(tr.x - 6, tr.x + 6, tr.z0 - 6, tr.z1 + 6, (x, z, i) => {
    const dz = Math.max(tr.z0 - z, 0, z - tr.z1), d = Math.hypot(x - tr.x, dz);
    if (d < 6) t.trailDist[i] = Math.min(t.trailDist[i], d);
    if (d < 2.6 && hillFaces(x, z) > 0.3) S[i] = SURF.dirt;
  });
}

// the wading basin: dug for its floor and ramps (the concrete is provingGround.js'), the water
function shapeBasin(t, fr) {
  const B = PARK.basin, H = t.heights;
  const a = courseAt(B.s0), b = courseAt(B.s1), mid = courseAt((B.s0 + B.s1) / 2);
  const len = B.s1 - B.s0, floor = t.padH - B.depth - 0.06;   // just under the slab
  const [dx, dz] = dirOf(mid.yaw), [lx, lz] = leftOf(mid.yaw);
  t.stampRect(Math.min(a.x, b.x) - 6, Math.max(a.x, b.x) + 6, Math.min(a.z, b.z) - 6, Math.max(a.z, b.z) + 6, (x, z, i) => {
    const u = (x - a.x) * dx + (z - a.z) * dz, v = (x - a.x) * lx + (z - a.z) * lz;   // along, to the left
    if (u < -0.5 || u > len + 0.5 || Math.abs(v) > B.w / 2 + 0.5) return;
    // the floor, the ramps at each end
    const ramp = Math.min(u, len - u);
    const y = t.padH - B.depth * Math.min(1, Math.max(0, ramp / B.ramp)) - 0.06;
    H[i] = Math.min(H[i], y);
    t.trailDist[i] = 1e9;
    t.surface[i] = SURF.mud;   // (under the concrete: no plants or stones; wet ground round the trough)
  });
  // water: a disc over the whole trough, hidden by the land and the concrete round it
  const level = t.padH - B.water;
  t.water.push({ type: 'pool', clear: true, x: mid.x, z: mid.z, rx: Math.abs(dx) > 0.5 ? len * 0.72 : B.w * 0.72, rz: Math.abs(dz) > 0.5 ? len * 0.72 : B.w * 0.72, level });
  PARK.basin.level = level;
}

// the ditch across the west straight (the bridge and the track bridge span it), a puddle in its bottom
function shapeDitch(t) {
  const C = PARK.ditch, H = t.heights, S = t.surface;
  const base = t.padH - C.depth;
  t.stampRect(C.x0 - 3, C.x1 + 3, C.z - C.top / 2 - 2, C.z + C.top / 2 + 2, (x, z, i) => {
    const dz = Math.abs(z - C.z);
    // trapezoid with rounded edges, closed at both ends (it fades into the floor beyond x0 / x1)
    const ends = smoothstep(C.x0 - 2.5, C.x0 + 1.5, x) * smoothstep(C.x1 + 2.5, C.x1 - 1.5, x);
    const prof = smoothstep(C.top / 2 + 0.6, C.bottom / 2, dz);
    const y = lerp(t.padH, base, prof * ends);
    if (y < H[i]) {
      H[i] = lerp(H[i], y, 1);
      t.trailDist[i] = Math.max(t.trailDist[i], 7);
      S[i] = prof * ends > 0.55 ? SURF.mud : prof * ends > 0.15 ? SURF.dirt : S[i];
    }
  });
  t.water.push({ type: 'pool', clear: true, x: (C.x0 + C.x1) / 2, z: C.z, rx: (C.x1 - C.x0) / 2 + 1, rz: C.bottom / 2 + 1.2, level: base + C.water });
  PARK.ditch.level = base + C.water;
}

// the mud hole on the near straight: dug, mud, a muddy pool (water.js), like the trail's
function shapeMud(t, fr) {
  const Md = PARK.mud, H = t.heights, S = t.surface;
  const a = courseAt(Md.s0), b = courseAt(Md.s1), mid = courseAt((Md.s0 + Md.s1) / 2);
  const len = Md.s1 - Md.s0, [dx, dz] = dirOf(mid.yaw), [lx, lz] = leftOf(mid.yaw);
  const n = makeSimplex2D(9073);
  let lo = 1e9;
  t.stampRect(Math.min(a.x, b.x) - 6, Math.max(a.x, b.x) + 6, Math.min(a.z, b.z) - 6, Math.max(a.z, b.z) + 6, (x, z, i) => {
    const u = (x - a.x) * dx + (z - a.z) * dz - len / 2, v = (x - a.x) * lx + (z - a.z) * lz;
    const e = Math.hypot(u / (len / 2), v / (Md.w / 2 + 0.6));
    if (e > 1.4) return;
    const w = smoothstep(1.3, 0.55, e);
    H[i] -= Md.depth * w * (0.82 + 0.18 * n(x * 0.3, z * 0.3));
    if (e < 1.02 + 0.12 * n(x * 0.5, z * 0.5)) S[i] = SURF.mud;
    if (e < 0.7) lo = Math.min(lo, H[i]);
  });
  t.muds.push({ x: mid.x, z: mid.z, rx: Math.abs(dx) > 0.5 ? len / 2 : Md.w / 2, rz: Math.abs(dz) > 0.5 ? len / 2 : Md.w / 2, depth: Md.depth });
  const level = lo + 0.13;
  t.water.push({ type: 'pool', x: mid.x, z: mid.z, rx: (Math.abs(dx) > 0.5 ? len / 2 : Md.w / 2) * 0.9, rz: (Math.abs(dz) > 0.5 ? len / 2 : Md.w / 2) * 0.9, level, muddy: true });
}

// the axle twister: mounds under one wheel then the other, on a dirt lane
function shapeTwister(t) {
  const T = PARK.twister, H = t.heights, S = t.surface;
  const len = T.z0 - T.z1, gap = len / (T.n + 1);
  t.stampRect(T.x - 5, T.x + 5, T.z1 - 4, T.z0 + 4, (x, z, i) => {
    const lane = band(x, T.x - 2.4, T.x + 2.4, 1.2) * band(z, T.z1 - 2, T.z0 + 2, 1.5);
    if (lane <= 0) return;
    let h = 0;
    for (let k = 1; k <= T.n; k++) {
      const mz = T.z0 - k * gap, side = k % 2 ? -1 : 1, mx = T.x + side * 0.78;
      h += T.h * Math.exp(-((x - mx) ** 2 + ((z - mz) * 0.85) ** 2) / (2 * 0.9 * 0.9));
    }
    H[i] += h * lane;
    if (lane > 0.5) { S[i] = SURF.dirt; t.trailDist[i] = Math.min(t.trailDist[i], Math.abs(x - T.x)); }
  });
}

// the rock garden's bed: rocky ground under the boulders (bake.js places them)
function shapeRockGarden(t, nDet) {
  const R = PARK.rocks, H = t.heights, S = t.surface;
  t.stampRect(R.x - R.w / 2 - 3, R.x + R.w / 2 + 3, R.z1 - 3, R.z0 + 3, (x, z, i) => {
    const w = band(x, R.x - R.w / 2, R.x + R.w / 2, 1.5) * band(z, R.z1, R.z0, 1.5);
    if (w <= 0) return;
    H[i] += w * (fbm(nDet, x * 0.5 + 9, z * 0.5, 2) * 0.12 - 0.05);
    if (w > 0.35 + 0.3 * fbm(nDet, x * 0.8, z * 0.8 + 3, 2)) S[i] = w > 0.7 && fbm(nDet, x * 0.4 + 2, z * 0.4, 2) > 0 ? SURF.rock : SURF.sand;
  });
}

// a worn lane from a to b ([x, z]): two wheel tracks (a strip of grass between them, ground shading by the trail
// distance), dirt with ragged edges `half` m either side of its middle, fading out over `fade` m at both ends
function wornLane(t, nDet, a, b, half, fade = 3) {
  const H = t.heights, S = t.surface, TD = t.trailDist;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
  const m = half + 2;
  t.stampRect(Math.min(a[0], b[0]) - m, Math.max(a[0], b[0]) + m, Math.min(a[1], b[1]) - m, Math.max(a[1], b[1]) + m, (x, z, i) => {
    const u = (x - a[0]) * ux + (z - a[1]) * uz, v = Math.abs((x - a[0]) * -uz + (z - a[1]) * ux);
    if (u < 0 || u > len || v > half + 1.5) return;
    const end = Math.min(1, u / fade, (len - u) / fade);
    TD[i] = Math.min(TD[i], v + (1 - end) * 6);
    H[i] -= 0.03 * end * Math.exp(-(((v - 0.8) / 0.32) ** 2));
    if (v < (half + 0.45 * fbm(nDet, x * 0.6, z * 0.6, 2)) * Math.min(1, end * 1.5) && S[i] === SURF.grass) S[i] = SURF.dirt;
  });
}

// the level bases of the steps and the seesaw: dirt round them; worn lanes up to the seesaw and the paved ramp
function shapeStations(t, nDet) {
  const P = PARK, S = t.surface;
  const st = P.steps, ss = P.seesaw, R = rampInfo();
  t.stampRect(st.x0 - 4, st.x1 + 4, st.z - 3, st.z + 3, (x, z, i) => { if (band(x, st.x0 - 2.5, st.x1 + 2.5, 0) * band(z, st.z - 2.2, st.z + 2.2, 0) > 0) { S[i] = SURF.dirt; t.trailDist[i] = Math.min(t.trailDist[i], Math.abs(z - st.z)); } });
  wornLane(t, nDet, [ss.x, ss.z - ss.len / 2 - 7], [ss.x, st.z - 3], 1.9);
  wornLane(t, nDet, [R.x, R.end + 0.7], [R.x, st.z - 4.5], 2.3, 2);
  // the apron: concrete over level ground (the slab is provingGround.js'): the ground meets the slab's top at its
  // edges and sinks under it; 'mud' under its middle (no plants or stones come through), dirt under its edges
  const a = P.apron;
  t.stampRect(a.x0 - 3, a.x1 + 3, a.z0 - 3, a.z1 + 3, (x, z, i) => {
    const w = apronFlat(x, z);
    if (w <= 0) return;
    const inside = band(x, a.x0 + 0.35, a.x1 - 0.35, 0.3) * band(z, a.z0 + 0.35, a.z1 - 0.35, 0.3);
    t.heights[i] = lerp(t.heights[i], t.padH - 0.012 - 0.1 * inside, w);
    if (x > a.x0 && x < a.x1 && z > a.z0 && z < a.z1) {
      t.trailDist[i] = 1e9;
      S[i] = x > a.x0 + 1.3 && x < a.x1 - 1.3 && z > a.z0 + 1.3 && z < a.z1 - 1.3 ? SURF.mud : SURF.dirt;
    }
  });
}
