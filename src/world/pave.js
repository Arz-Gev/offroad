import { makeSimplex2D, fbm, smoothstep, lerp } from './noise.js';
import { MAP_SIZE, CELL, N, SURF } from './grid.js';

const HALF = MAP_SIZE / 2, NN = N + 1, DN = MAP_SIZE + 1;
const reach = makeSimplex2D(7507), rot = makeSimplex2D(7517), hole = makeSimplex2D(7523), rag = makeSimplex2D(7529);
export const ROAD_HALF = 2.85, THICK = 0.075;

export const oldRoads = (X, Z) => smoothstep(0.16, 0.5, fbm(reach, X * 0.0031, Z * 0.0031, 2)) * (0.86 + 0.14 * rot(X * 0.006 + 40, Z * 0.006));

export function pave(t, wear) {
  const { heights: H, surface: S, trailDist: D, ox, oz } = t, { list, detail } = t.trailBand;
  const out = t.pave = new Uint8Array(DN * DN * 4), q1 = new Float32Array(DN * DN), pit = new Float32Array(DN * DN), left = new Float32Array(DN * DN);
  let any = false;
  for (const i of list) {
    const ix = i / NN | 0, iz = i - ix * NN, td = D[i];
    if ((ix | iz) & 1 || td > 5.2) continue;
    const x = ix * CELL - HALF, z = iz * CELL - HALF, w = wear(x + ox, z + oz);
    if (w <= 0.01) continue;
    any = true;
    const X = x + ox, Z = z + oz, o = (iz >> 1) * DN + (ix >> 1), track = Math.exp(-(((td - 0.85) / 0.4) ** 2));
    const age = 0.5 + 0.62 * fbm(rot, X * 0.1, Z * 0.1, 2), p = smoothstep(0.3 - 0.12 * track, 0.72, hole(X * 0.29, Z * 0.29) * 0.75 + 0.35 * rot(X * 0.7, Z * 0.7));
    const side = 0.5 + (ROAD_HALF - 0.9 * (1 - w) * (0.5 + 0.5 * rag(X * 0.12, Z * 0.12)) + 0.3 * rag(X * 0.31, Z * 0.31) - td) / 1.3;
    const core = 1.75 * w - (1.2 - 0.75 * w) * age - (1.12 - 0.35 * w) * p + 0.12;
    q1[o] = Math.max(0, Math.min(1, Math.min(side, core))); pit[o] = p; left[o] = w;
    out[o * 4] = Math.round(255 * q1[o]); out[o * 4 + 1] = Math.round(255 * p); out[o * 4 + 2] = Math.round(255 * w * smoothstep(5, 3.4, td));
  }
  if (!any) return;
  const tap = (a, ix, iz) => {
    const x = Math.min(DN - 2, ix >> 1), z = Math.min(DN - 2, iz >> 1), u = ix / 2 - x, v = iz / 2 - z, o = z * DN + x;
    return (a[o] * (1 - u) + a[o + 1] * u) * (1 - v) + (a[o + DN] * (1 - u) + a[o + DN + 1] * u) * v;
  };
  for (let k = 0; k < list.length; k++) {
    const i = list[k], td = D[i];
    if (td > 3.9) continue;
    const ix = i / NN | 0, iz = i - ix * NN, w = tap(left, ix, iz);
    if (w <= 0.01) continue;
    const X = ix * CELL - HALF + ox, Z = iz * CELL - HALF + oz, q = tap(q1, ix, iz), p = tap(pit, ix, iz), flat = H[i] - detail[k];
    const top = flat + 0.04 * (1 - Math.min(1, td / 3) ** 2) + 0.022 * rot(X * 0.16 + 9, Z * 0.16) * (1.3 - w), under = flat - THICK - 0.07 * p + 0.03 * rag(X * 0.6, Z * 0.6);
    H[i] = lerp(H[i], lerp(under, top, smoothstep(0.36, 0.56, q)), smoothstep(0, 0.15, w) * smoothstep(3.9, 3.2, td));
    if (S[i] === SURF.rock || td > 3.3) continue;
    S[i] = q > 0.5 ? SURF.asphalt : S[i] === SURF.mud ? SURF.mud : rag(X * 0.21 + 4, Z * 0.21) > 0.25 ? SURF.gravel : SURF.dirt;
  }
}
