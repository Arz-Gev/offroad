import * as THREE from 'three';
import { FAR_SIZE, FAR_CELL, FAR_N } from '../world/terrain.js';

const FN = FAR_N + 1, HALF = FAR_SIZE / 2, CELLS = FN * FN, L1 = CELLS * 4;
const SOFT = 1.5;
const DISC = 0.4;
const MIN_ELEV = 0.3;
const STEP = 0.03, JUMP = 0.4;
const RAD = Math.PI / 180;

let data = new Float32Array(CELLS * 8), H = new Float32Array(CELLS), spare = null;
const S0 = new Float32Array(CELLS), S1 = new Float32Array(CELLS);
const tex = new THREE.DataArrayTexture(data, FN, FN, 2);
tex.format = THREE.RGBAFormat; tex.type = THREE.FloatType;
tex.minFilter = tex.magFilter = THREE.NearestFilter;
tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
tex.generateMipmaps = false;
tex.needsUpdate = true;

export const SKYLINE = { tex, on: { x: 0, y: 0, z: 1, w: 0 }, dir: new THREE.Vector3(0, 1, 0), solved: false, ms: 0, land: 0, canFilter: false };
let renderer = null;

export function initSkyline(r) {
  renderer = r;
  SKYLINE.canFilter = !!r.extensions.has('OES_texture_float_linear');
  if (SKYLINE.canFilter) { tex.minFilter = tex.magFilter = THREE.LinearFilter; SKYLINE.on.x = 1; }
}
let stale = false;
function upload() {
  tex.addLayerUpdate(1);
  tex.needsUpdate = true;
  renderer?.initTexture(tex);
  stale = false;
}
export function setSkylinePerPixel(on) {
  SKYLINE.on.x = on && SKYLINE.canFilter ? 1 : 0;
  if (SKYLINE.on.x > 0 && stale) upload();
}

export function skylineUniforms() { return { tSkyline: { value: tex }, uSkyline: { value: SKYLINE.on } }; }

export function setSkylineLand(farLand) {
  readLand(farLand, data, H);
  tex.addLayerUpdate(0);
  SKYLINE.solved = false; SKYLINE.land++;
  solve();
}

function readLand(farLand, data, H) {
  data.set(farLand.subarray(0, L1));
  H.set(farLand.subarray(L1, L1 + CELLS));
  for (let k = 0, o = L1 + 3, d = L1 + CELLS; k < CELLS; k++, o += 4) data[o] = farLand[d + k];
}

export function* prepareSkylineLand(farLand, out) {
  const B = spare || { data: new Float32Array(CELLS * 8), H: new Float32Array(CELLS), S0: new Float32Array(CELLS), S1: new Float32Array(CELLS) };
  spare = null;
  const dir = SKYLINE.dir.clone(), [dx, dz, elev] = bearing(dir);
  readLand(farLand, B.data, B.H); yield;
  sweep(B.S0, B.H, dx, dz, upper(elev)); yield;
  sweep(B.S1, B.H, dx, dz, lower(elev)); yield;
  pack(B.data, B.H, B.S0, B.S1);
  out.sky = { ...B, dir };
}

export function applySkylineLand(sky) {
  spare = { ...sky, data, H };
  data = sky.data; H = sky.H;
  tex.image.data = data;
  tex.addLayerUpdate(0);
  _last.copy(sky.dir);
  part = -1;
  SKYLINE.solved = true; SKYLINE.land++;
  if (SKYLINE.on.x > 0) upload(); else stale = true;
}

function sweep(S, H, dx, dz, tanE) {
  const alongX = Math.abs(dx) >= Math.abs(dz);
  const a = alongX ? dx : dz, b = alongX ? dz : dx;
  const si = a > 0 ? 1 : -1, m = b / Math.abs(a), drop = FAR_CELL / Math.abs(a) * tanE;
  const m0 = Math.floor(m), t = m - m0;
  const iStride = alongX ? FN : 1, jStride = alongX ? 1 : FN;
  let i = si > 0 ? FN - 1 : 0;
  for (let j = 0, k = i * iStride; j < FN; j++, k += jStride) S[k] = H[k];
  for (let n = 1; n < FN; n++) {
    i -= si;
    const row = i * iStride, prev = (i + si) * iStride;
    for (let j = 0; j < FN; j++) {
      let j0 = j + m0, j1 = j0 + 1;
      if (j0 < 0) j0 = 0; else if (j0 > FN - 1) j0 = FN - 1;
      if (j1 < 0) j1 = 0; else if (j1 > FN - 1) j1 = FN - 1;
      const s = S[prev + j0 * jStride] * (1 - t) + S[prev + j1 * jStride] * t - drop, k = row + j * jStride, h = H[k];
      S[k] = s > h ? s : h;
    }
  }
}

const upper = elev => Math.tan(Math.max(elev + DISC, MIN_ELEV + 2 * DISC) * RAD), lower = elev => Math.tan(Math.max(elev - DISC, MIN_ELEV) * RAD);
const pack = (data, H, S0, S1) => { for (let k = 0, o = L1; k < CELLS; k++, o += 4) { const h = H[k]; data[o] = h; data[o + 1] = S0[k] - h; data[o + 2] = S1[k] - h; } };
const bearing = d => { const lh = Math.hypot(d.x, d.z) || 1e-6; return [d.x / lh, d.z / lh, Math.atan2(d.y, lh) / RAD]; };

const PARTS = [
  (dx, dz, elev) => sweep(S0, H, dx, dz, upper(elev)),
  (dx, dz, elev) => sweep(S1, H, dx, dz, lower(elev)),
  () => {
    pack(data, H, S0, S1);
    if (SKYLINE.on.x > 0) upload(); else stale = true;
    SKYLINE.solved = true;
  },
];
let part = -1;
function runPart(k) {
  PARTS[k](...bearing(SKYLINE.dir));
}
function solve() {
  const t0 = performance.now();
  for (let k = 0; k < PARTS.length; k++) runPart(k);
  part = -1;
  SKYLINE.ms = performance.now() - t0;
}

const _last = new THREE.Vector3(0, -1, 0);
export function updateSkyline(dir) {
  if (part >= 0) return false;
  const c = SKYLINE.solved ? _last.dot(dir) : -1;
  if (c > Math.cos(STEP * RAD)) return false;
  _last.copy(dir); SKYLINE.dir.copy(dir);
  if (c > Math.cos(JUMP * RAD)) part = 0; else solve();
  return true;
}
export function tickSkyline() {
  if (part < 0) return;
  runPart(part);
  if (++part >= PARTS.length) part = -1;
}

const lit = (lo, hi, h) => { const l = Math.min(1, Math.max(0, (h - lo + SOFT) / (hi - lo + SOFT))); return l * l * (3 - 2 * l); };
export function skylineAt(x, y, z) {
  const fi = Math.min(FN - 1.001, Math.max(0, (x + HALF) / FAR_CELL)), fj = Math.min(FN - 1.001, Math.max(0, (z + HALF) / FAR_CELL));
  const i = Math.floor(fi), j = Math.floor(fj), a = fi - i, b = fj - j;
  const o = L1 + (i * FN + j) * 4, w00 = (1 - a) * (1 - b), w01 = (1 - a) * b, w10 = a * (1 - b), w11 = a * b;
  const at = c => data[o + c] * w00 + data[o + 4 + c] * w01 + data[o + FN * 4 + c] * w10 + data[o + FN * 4 + 4 + c] * w11;
  return lit(at(1), at(2), Math.max(y - at(0), 0));
}
export function skylineArea(x, z, r = 4) {
  const ci = Math.round((x + HALF) / FAR_CELL), cj = Math.round((z + HALF) / FAR_CELL);
  let s = 0, n = 0;
  for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
    if (i < 0 || j < 0 || i >= FN || j >= FN) continue;
    const o = L1 + (i * FN + j) * 4;
    s += lit(data[o + 1], data[o + 2], 0); n++;
  }
  return n ? s / n : 1;
}

export function skylineRound(x, y, z, out) {
  const n = out.length, hgt = (px, pz) => {
    const fi = Math.min(FN - 1.001, Math.max(0, (px + HALF) / FAR_CELL)), fj = Math.min(FN - 1.001, Math.max(0, (pz + HALF) / FAR_CELL));
    const i = Math.floor(fi), j = Math.floor(fj), a = fi - i, b = fj - j, o = i * FN + j;
    return (H[o] * (1 - a) + H[o + FN] * a) * (1 - b) + (H[o + 1] * (1 - a) + H[o + FN + 1] * a) * b;
  };
  for (let k = 0; k < n; k++) {
    const az = k / n * 2 * Math.PI, dx = Math.sin(az), dz = Math.cos(az);
    let m = 0;
    for (let d = 24; d < HALF; d *= 1.13) { const t = (hgt(x + dx * d, z + dz * d) - y) / d; if (t > m) m = t; }
    out[k] = m / Math.sqrt(1 + m * m);
  }
  return out;
}

export const SKYLINE_GLSL = `
#ifndef SKYLINE_TEX
uniform highp sampler2DArray tSkyline;
#define SKYLINE_TEX tSkyline
#endif
uniform vec4 uSkyline;
float giShade = 1.0;
float skylineShade( vec3 p ) {
	if ( uSkyline.x < 0.5 ) return uSkyline.z;
	vec3 s = textureLod( SKYLINE_TEX, vec3( ( p.zx + ${(HALF + FAR_CELL / 2).toFixed(1)} ) / ${(FN * FAR_CELL).toFixed(1)}, 1.0 ), 0.0 ).rgb;
	float l = clamp( ( max( p.y - s.r, 0.0 ) - s.g + ${SOFT.toFixed(1)} ) / ( s.b - s.g + ${SOFT.toFixed(1)} ), 0.0, 1.0 );
	return l * l * ( 3.0 - 2.0 * l );
}
`;

let installed = false;
export function installSkyline() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk, line = 'getSunLightInfo( sunLight, directLight );';
  if (!C.lights_fragment_begin.includes(line)) { console.warn('skyline: lights_fragment_begin layout changed, no far shadows'); return; }
  C.lights_fragment_begin = C.lights_fragment_begin.replace(line, `${line}
		giShade = skylineShade( cameraPosition - ( vec4( vViewPosition, 0.0 ) * viewMatrix ).xyz );
		directLight.color *= giShade;`);
  C.lights_pars_begin = SKYLINE_GLSL + C.lights_pars_begin;
  for (const k in THREE.ShaderLib) {
    const u = THREE.ShaderLib[k].uniforms;
    if (u && 'directionalLights' in u) Object.assign(u, skylineUniforms());
  }
  THREE.UniformsLib.lights = { ...THREE.UniformsLib.lights, ...skylineUniforms() };
}
