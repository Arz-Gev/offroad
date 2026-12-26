import * as THREE from 'three';
import { MAP_SIZE, CELL, N } from './terrain.js';
import { LAYER } from './textures.js';
import { mulberry32 } from './noise.js';
import { PAT, pp, ORIGIN } from './origin.js';
import { SOIL as RUTS, SOIL_GLSL } from '../render/soilMap.js';

const HALF = MAP_SIZE / 2, NN = N + 1;
const CHUNK = 16;
const PER_FRAME = 3;
const SPLIT = 40;
const NEAR = 11;
const KINDS = { near: { max: 3000 }, blob: { max: 24000 }, pebble: { max: 40000 }, flat: { max: 40000 }, stick: { max: 6000 } };
const LEVELS = {
  normal: { r: { blob: 42.5, pebble: 27.5, flat: 30, stick: 35 }, scree: 0.9, rockFoot: 1.5, sand: 0.8, wetSand: 1.2, small: 0.12, sizeFade: 1 },
  dense: { r: { blob: 50, pebble: 32.5, flat: 37.5, stick: 42.5 }, scree: 2.0, rockFoot: 2.5, sand: 1.1, wetSand: 1.5, small: 0.07, sizeFade: 0 },
};
const STRIDE = 12;

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const pack = (r, g, b) => Math.round(Math.min(1, r) * 255) + Math.round(Math.min(1, g) * 255) * 256 + Math.round(Math.min(1, b) * 255) * 65536;

const ROCK = [[[0.35, 0.34, 0.305], [0.17, 0.165, 0.148]], [[0.32, 0.305, 0.28], [0.155, 0.147, 0.135]], [[0.4, 0.295, 0.195], [0.21, 0.14, 0.088]], [[0.28, 0.275, 0.245], [0.13, 0.127, 0.112]]];
function rockColour(kind, t) {
  const k = Math.max(0, Math.min(0.999, kind)) * 3, i = Math.floor(k), f = k - i, j = Math.min(3, i + 1);
  const c = [0, 1, 2].map(e => {
    const l = ROCK[i][0][e] + (ROCK[j][0][e] - ROCK[i][0][e]) * f, d = ROCK[i][1][e] + (ROCK[j][1][e] - ROCK[i][1][e]) * f;
    return d + (l - d) * t;
  });
  return c;
}
const SOIL = [0.2, 0.158, 0.115];
const rutOf = td => Math.exp(-(((td - 0.8) / 0.3) ** 2));
function stoneDensity(td, trail, rock, sand, mud, grass, wet, scree, L) {
  const verge = smooth(1.05, 1.5, td) * (1 - smooth(2.4, 3.2, td));
  const crown = trail * (1 - smooth(0.3, 0.45, td));
  let d = verge * 2.6 + crown * 1.4 + trail * 0.2 + scree * L.scree + rock * (1 - rock) * L.rockFoot + sand * L.sand + wet * sand * L.wetSand;
  d *= (1 - mud) * (1 - 0.6 * grass * (1 - trail) * (1 - verge));
  return [d, Math.min(0.6, 0.015 + scree * 0.2 + rock * 0.08 + (crown + verge) * 0.16)];
}
const DRIFT = [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]];
const LEAVES = [[0.2, 0.1, 0.035], [0.32, 0.2, 0.08], [0.42, 0.3, 0.07], [0.3, 0.12, 0.03], [0.11, 0.16, 0.035], [0.24, 0.16, 0.07]];

function stoneGeometry(detail) {
  const g = mergeByPosition(new THREE.IcosahedronGeometry(1, detail));
  const p = g.getAttribute('position'), rnd = mulberry32(77), v = new THREE.Vector3(), q = new THREE.Vector3();
  const lump = [1.3, 2.4].map(f => [f, rnd() * 6, rnd() * 6, rnd() * 6]);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); let r = 1;
    for (const [f, a, b, c] of lump) r += 0.16 / f * (Math.sin(v.x * f * 2 + a) + Math.sin(v.y * f * 2 + b) + Math.sin(v.z * f * 2 + c));
    p.setXYZ(i, v.x * r, v.y * r, v.z * r);
  }
  for (let c = 0; c < 9; c++) {
    const n = new THREE.Vector3(rnd() * 2 - 1, rnd() * 1.5 - 0.4, rnd() * 2 - 1).normalize(), d = 0.66 + rnd() * 0.24;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const e = v.dot(n) - d; if (e > 0) { v.addScaledVector(n, -e * 0.86); p.setXYZ(i, v.x, v.y, v.z); } }
  }
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < -0.3) p.setY(i, -0.3 + (y + 0.3) * 0.25); }
  g.computeVertexNormals();
  return g;
}
function mergeByPosition(g) {
  const p = g.getAttribute('position'), map = new Map(), pos = [], idx = [];
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
    if (!map.has(key)) { map.set(key, pos.length / 3); pos.push(p.getX(i), p.getY(i), p.getZ(i)); }
    idx.push(map.get(key));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setIndex(idx);
  return out;
}
function leafGeometry() {
  const pos = [0, 0.02, -1, 0, 0, -0.35, 0, 0.02, 0.35, 0, 0.05, 1, -0.45, 0.16, -0.4, 0.45, 0.16, -0.4, -0.38, 0.15, 0.35, 0.38, 0.15, 0.35];
  const idx = [0, 1, 4, 0, 5, 1, 1, 2, 4, 2, 6, 4, 1, 5, 2, 2, 5, 7, 2, 3, 6, 2, 7, 3];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
function stickGeometry() {
  const pos = [], idx = [];
  const prism = (x0, x1, z0, z1, r0, r1) => {
    const b = pos.length / 3;
    for (const [x, z, r] of [[x0, z0, r0], [x1, z1, r1]]) for (let k = 0; k < 3; k++) {
      const a = k / 3 * Math.PI * 2;
      pos.push(x, 0.9 + Math.cos(a) * r * 0.9 + 0.1, z + Math.sin(a) * r);
    }
    for (let k = 0; k < 3; k++) { const k1 = (k + 1) % 3; idx.push(b + k, b + 3 + k, b + k1, b + k1, b + 3 + k, b + 3 + k1); }
  };
  prism(-0.5, 0.5, 0, 0.02, 1, 0.7);
  prism(0.05, 0.32, 0.02, 0.2, 0.6, 0.35);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const stone = kind => kind === 'blob' || kind === 'near' || kind === 'pebble';

const VERT_PARS = `
attribute vec4 aA, aB, aC;
${SOIL_GLSL}uniform vec2 uPat;
uniform vec3 uCam;
uniform float uRad, uSizeFade;
varying vec3 vDCol;
varying vec2 vDK;
varying vec3 vDAt;
vec3 dUnpack(float c) { float r = mod(c, 256.0), g = mod(floor(c / 256.0), 256.0), b = floor(c / 65536.0); return vec3(r, g, b) / 255.0; }
`;
const VERT_BASIS = `
vec3 dUp = normalize(vec3(aC.x, 1.0, aC.y));
vec3 dT = normalize(vec3(cos(aA.w), 0.0, sin(aA.w)));
dT = normalize(dT - dUp * dot(dT, dUp));
vec3 dB = cross(dT, dUp);
float dR = uRad * mix(1.0, clamp(aB.x / 0.08, 0.35, 1.0), uSizeFade);
float dFade = 1.0 - smoothstep(dR * 0.72, dR, distance(aA.xyz, uCam));
vec3 dS = aB.xyz * dFade;
`;

function makeMaterial(kind, uniforms) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, side: kind === 'flat' ? THREE.DoubleSide : THREE.FrontSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS);
    sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', `${VERT_BASIS}
vec3 objectNormal = normalize(dT * (normal.x / max(aB.x, 1e-4)) + dUp * (normal.y / max(aB.y, 1e-4)) + dB * (normal.z / max(aB.z, 1e-4)));`);
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `
vec3 dPosL = position;${stone(kind) ? `
float dq = aC.z * 6.2832, dq2 = fract(aC.z * 7.31) * 6.2832;
dPosL *= 1.0 + 0.13 * sin(position.x * 2.3 + dq) * cos(position.z * 1.9 + dq2) + 0.1 * sin(position.y * 2.7 + dq2 * 1.7);
dPosL.xz += vec2(sin(dq * 3.0), cos(dq2 * 2.0)) * 0.22 * position.y;` : ''}
vec4 so = soilShape(aA.xz, uPat);
vec3 transformed = aA.xyz + dT * (dPosL.x * dS.x) + dUp * (dPosL.y * dS.y - (aC.w + 0.5 * so.a) * aB.y) + dB * (dPosL.z * dS.z);
transformed.y += min(so.r, 0.0) + 0.3 * max(so.r, 0.0);
vDAt = aA.xyz + dT * (dPosL.x * aB.x) + dUp * ((dPosL.y - aC.w) * aB.y) + dB * (dPosL.z * aB.z) + vec3(uPat.x, 0.0, uPat.y);
vDCol = dUnpack(aB.w);
vDK = vec2(position.y - aC.w, ${kind === 'flat' || kind === 'stick' ? '0.8' : 'mix(0.3, 0.7, smoothstep(-0.3, 0.6, position.y))'});`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tNoise;
precision highp sampler2DArray;
uniform sampler2DArray tAlb, tLNrm;
uniform float uWet;
uniform vec3 uRockAvg;
uniform vec2 uPat;
varying vec3 vDCol;
varying vec2 vDK;
varying vec3 vDAt;
vec3 gDN = vec3(0.0); float gDC = 1.0;`)
      .replace('#include <map_fragment>', stone(kind) ? `
{
  vec4 nz = texture2D(tNoise, vDAt.xz * ${(1 / pp(1 / 1.7)).toFixed(6)} + vDAt.y * 0.9);
  vec3 fn = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz);
  vec3 tw = pow(abs(fn), vec3(4.0)); tw /= tw.x + tw.y + tw.z;
  vec3 tp = vDAt / ${pp(0.8).toFixed(6)};
  vec4 ta = texture(tAlb, vec3(tp.zy, ${LAYER.rock}.0), giLod) * tw.x + texture(tAlb, vec3(tp.xz, ${LAYER.rock}.0), giLod) * tw.y + texture(tAlb, vec3(tp.xy, ${LAYER.rock}.0), giLod) * tw.z;
  vec4 n0 = texture(tLNrm, vec3(tp.zy, ${LAYER.rock}.0), giLod), n1 = texture(tLNrm, vec3(tp.xz, ${LAYER.rock}.0), giLod), n2 = texture(tLNrm, vec3(tp.xy, ${LAYER.rock}.0), giLod);
  gDN = vec3(0.0, n0.y * 2.0 - 1.0, n0.x * 2.0 - 1.0) * tw.x + vec3(n1.x * 2.0 - 1.0, 0.0, n1.y * 2.0 - 1.0) * tw.y + vec3(n2.xy * 2.0 - 1.0, 0.0) * tw.z;
  gDC = n0.a * tw.x + n1.a * tw.y + n2.a * tw.z;
  vec3 grain = clamp(ta.rgb / uRockAvg, 0.3, 1.9);
  vec3 col = vDCol * mix(vec3(dot(grain, vec3(0.2126, 0.7152, 0.0722))), grain, 0.6) * (0.85 + 0.3 * nz.a) * mix(1.0, gDC, 0.5);
  float foot = smoothstep(0.32, 0.02, vDK.x + (nz.r - 0.5) * 0.25);
  col = mix(col, vec3(0.175, 0.138, 0.1) * (0.8 + 0.4 * nz.g), foot * 0.7);
  diffuseColor.rgb *= col * (1.0 - 0.35 * uWet);
}` : `
{
  vec4 nz = texture2D(tNoise, vDAt.xz * ${(1 / pp(1 / 1.7)).toFixed(6)} + vDAt.y * 0.9);
  diffuseColor.rgb *= vDCol * (0.78 + 0.44 * nz.a) * (1.0 - 0.35 * uWet);
}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.9, 0.3, uWet);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vDK.y; reflectedLight.indirectSpecular *= vDK.y;');
    if (stone(kind)) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `
{
  vec3 facet = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  normal = normalize(mix(normal, facet, 0.35) + (viewMatrix * vec4(gDN, 0.0)).xyz * 0.9);
}`);
    if (kind === 'flat') {
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', `
float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
vec3 normal = normalize(vNormal);
if (normal.z < 0.0) normal = -normal;
vec3 nonPerturbedNormal = normal;`);
    }
  };
  mat.customProgramCacheKey = () => `debris-${stone(kind) ? 'stone' : kind}-rut2`;
  return mat;
}

export function buildDebris(terrain, terrainView, cull) {
  const U = terrainView.uniforms;
  const ra = terrainView.layers.avg[LAYER.rock];
  const shared = { uCam: { value: new THREE.Vector3() }, tNoise: U.tNoise, uWet: U.uWet, uSizeFade: { value: 1 }, tAlb: U.tAlb, tLNrm: U.tLNrm, uPat: PAT, ...RUTS, uRockAvg: { value: ra } };
  let L = LEVELS.normal;
  const group = new THREE.Group();
  group.name = 'debris';
  const geos = { near: stoneGeometry(5), blob: stoneGeometry(1), pebble: stoneGeometry(1), flat: leafGeometry(), stick: stickGeometry() };
  const meshes = {};
  for (const k of Object.keys(KINDS)) {
    const base = geos[k];
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('normal', base.getAttribute('normal'));
    g.setIndex(base.getIndex());
    const data = new Float32Array(KINDS[k].max * STRIDE);
    const buf = new THREE.InstancedInterleavedBuffer(data, STRIDE).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aA', new THREE.InterleavedBufferAttribute(buf, 4, 0));
    g.setAttribute('aB', new THREE.InterleavedBufferAttribute(buf, 4, 4));
    g.setAttribute('aC', new THREE.InterleavedBufferAttribute(buf, 4, 8));
    g.instanceCount = 0;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const uniforms = { ...shared, uRad: { value: L.r[k] ?? L.r.blob } };
    const m = new THREE.Mesh(g, makeMaterial(k, uniforms));
    m.frustumCulled = false;
    m.receiveShadow = true;
    m.castShadow = false;
    m.matrixAutoUpdate = false;
    group.add(m);
    meshes[k] = { mesh: m, data, buf, count: 0, rad: uniforms.uRad };
  }

  const DN = terrainView.groundN;
  let gd, ld, splat;
  const cache = new Map();
  const nrm = new THREE.Vector3();
  function generate(cx, cz) {
    gd = terrainView.groundData; ld = terrainView.landData; splat = terrainView.splat.image.data;
    const out = { blob: [], pebble: [], flat: [], stick: [] };
    const ax = cx + Math.round(ORIGIN.x / CHUNK), az = cz + Math.round(ORIGIN.z / CHUNK);
    const rnd = mulberry32((ax * 73856093) ^ (az * 19349663) ^ 0x5bd1e995);
    const x0 = -HALF + cx * CHUNK, z0 = -HALF + cz * CHUNK;
    const put = (list, x, z, sx, sy, sz, col, sink, yaw = rnd() * Math.PI * 2) => {
      const y = terrain.surfaceHeight(x, z);
      terrain.normalAt(x, z, nrm);
      list.push(x, y, z, yaw, sx, sy, sz, col, nrm.x / nrm.y, nrm.z / nrm.y, rnd(), sink);
    };
    for (let a = 0; a < CHUNK; a++) for (let b = 0; b < CHUNK; b++) {
      const x = x0 + a + 0.5, z = z0 + b + 0.5;
      if (Math.abs(x) > HALF - 2 || Math.abs(z) > HALF - 2) continue;
      const dx = Math.round(x + HALF - 0.5), dz = Math.round(z + HALF - 0.5), o = (dz * DN + dx) * 4;
      const ix = Math.round((x + HALF) / CELL), iz = Math.round((z + HALF) / CELL);
      const so = (iz * NN + ix) * 4;
      const trail = splat[so] / 255, rock = splat[so + 2] / 255, sand = splat[so + 3] / 255, mud = splat[so + 1] / 255;
      const td = terrain.trailDist[ix * NN + iz];
      let forest = gd[o + 1] / 255, litter = ld[o + 2] / 255;
      const wet = gd[o + 2] / 255, grass = gd[o + 3] / 255, scree = ld[o + 1] / 255, kind = ld[o + 3] / 255;
      const [dStone, pBig] = stoneDensity(td, trail, rock, sand, mud, grass, wet, scree, L);
      let n = Math.floor(dStone * (terrainView.paveData && td < 4 ? 1 - Math.min(1, terrainView.paveData[o] / 90) : 1) + rnd());
      for (let k = 0; k < n; k++) {
        const big = rnd() < pBig, s = big ? 0.1 + rnd() * (0.16 * (1 + scree) + 0.06 * trail) : 0.025 + rnd() * 0.07 + rnd() * rnd() * 0.05;
        const sx = x + rnd() - 0.5, sz = z + rnd() - 0.5;
        const inRut = trail > 0.3 ? rutOf(terrain.trailDist[Math.round((sx + HALF) / CELL) * NN + Math.round((sz + HALF) / CELL)]) : 0;
        if (inRut > 0.3 && s > 0.045) continue;
        const t = 0.1 + rnd() * 0.6, dust = 0.14 + rnd() * 0.18;
        const shade = (0.72 + rnd() * 0.4) * (rnd() < 0.05 ? 1.45 : 1), warm = (rnd() - 0.45) * 0.2, cast = [1 + warm, 1, 1 - warm * 1.2];
        const c = rockColour(kind, t).map((e, k) => (e * cast[k] * (1 - dust) + SOIL[k] * dust) * shade);
        const sink = inRut > 0.3 ? 0.45 + rnd() * 0.15 : big && trail + scree > 0.3 ? 0.28 + rnd() * 0.15 : 0.2 + rnd() * 0.15;
        put(s < L.small ? out.pebble : out.blob, sx, sz, s * (0.8 + rnd() * 0.5), s * (0.45 + rnd() * 0.35), s * (0.8 + rnd() * 0.5), pack(...c), sink);
      }
      if (forest < 0.05 && wet < 0.5) for (const [ox, oz] of DRIFT) {
        const xx = Math.min(DN - 1, Math.max(0, dx + ox)), zz = Math.min(DN - 1, Math.max(0, dz + oz)), oo = (zz * DN + xx) * 4;
        const f2 = gd[oo + 1] / 255 * 0.3;
        if (f2 > forest && ld[oo + 2] > 64) { forest = f2; litter = ld[oo + 2] / 255; }
      }
      if (forest > 0.05 && wet < 0.5) {
        if (litter < 0.25) {
          n = Math.floor(forest * 0.9 + rnd());
          for (let k = 0; k < n; k++) {
            const s = 0.028 + rnd() * 0.018, t = 0.7 + rnd() * 0.5;
            put(out.pebble, x + rnd() - 0.5, z + rnd() - 0.5, s * 1.7, s, s, pack(0.2 * t, 0.11 * t, 0.05 * t), 0.1);
          }
          n = Math.floor(forest * 0.45 + rnd());
          for (let k = 0; k < n; k++) {
            const L = 0.2 + rnd() * 0.5, r = 0.006 + rnd() * 0.01, t = 0.6 + rnd() * 0.6;
            put(out.stick, x + rnd() - 0.5, z + rnd() - 0.5, L, r, r, pack(0.16 * t, 0.11 * t, 0.07 * t), 0.2);
          }
        } else {
          n = Math.floor(forest * 7 + rnd());
          for (let k = 0; k < n; k++) {
            const s = 0.035 + rnd() * 0.035, c = LEAVES[Math.floor(rnd() * LEAVES.length)], t = 0.75 + rnd() * 0.5;
            put(out.flat, x + rnd() - 0.5, z + rnd() - 0.5, s * 0.75, s, s, pack(c[0] * t, c[1] * t, c[2] * t), 0);
          }
          n = Math.floor(forest * 0.3 + rnd());
          for (let k = 0; k < n; k++) {
            const L = 0.25 + rnd() * 0.6, r = 0.008 + rnd() * 0.012, t = 0.6 + rnd() * 0.5;
            put(out.stick, x + rnd() - 0.5, z + rnd() - 0.5, L, r, r, pack(0.2 * t, 0.15 * t, 0.1 * t), 0.2);
          }
        }
      }
    }
    return { blob: Float32Array.from(out.blob), pebble: Float32Array.from(out.pebble), flat: Float32Array.from(out.flat), stick: Float32Array.from(out.stick) };
  }

  const NC = MAP_SIZE / CHUNK, REACH = Math.max(...Object.values(LEVELS.dense.r));
  let lastKey = '', dirty = true, enabled = true, seen = -1;
  const want = [];
  function refill() {
    const cxC = Math.floor((cull.x + HALF) / CHUNK), czC = Math.floor((cull.z + HALF) / CHUNK);
    for (const k of Object.keys(KINDS)) {
      const M = meshes[k], R = L.r[k] + cull.margin, rc = Math.ceil(R / CHUNK) + 1, D = M.data;
      let n = 0;
      if (k === 'near') continue;
      const N = k === 'blob' ? meshes.near : null; let m = 0;
      for (let a = -rc; a <= rc; a++) for (let b = -rc; b <= rc; b++) {
        const src = cache.get((cxC + a) * NC + czC + b)?.[k];
        if (!src?.length) continue;
        const x0 = (cxC + a) * CHUNK - HALF, z0 = (czC + b) * CHUNK - HALF, d = cull.distance(x0, z0, x0 + CHUNK, z0 + CHUNK);
        if (d > R || !cull.square(x0, z0, CHUNK, 1)) continue;
        if (d > SPLIT) { if (n + src.length <= D.length) { D.set(src, n); n += src.length; } continue; }
        for (let i = 0; i < src.length && n < D.length; i += STRIDE) {
          if (!cull.ball(src[i], src[i + 1], src[i + 2], 1)) continue;
          if (N && m < N.data.length && Math.hypot(src[i] - cull.x, src[i + 1] - cull.y, src[i + 2] - cull.z) < NEAR) { for (let j = 0; j < STRIDE; j++) N.data[m++] = src[i + j]; continue; }
          for (let j = 0; j < STRIDE; j++) D[n++] = src[i + j];
        }
      }
      for (const [X, c] of N ? [[M, n], [N, m]] : [[M, n]]) {
        X.count = c / STRIDE;
        X.mesh.geometry.instanceCount = X.count;
        X.mesh.visible = c > 0;
        X.buf.clearUpdateRanges(); X.buf.addUpdateRange(0, c); X.buf.needsUpdate = true;
        X.rad.value = L.r[k];
      }
    }
  }

  return {
    group,
    get count() { return Object.values(meshes).reduce((n, M) => n + M.count, 0); },
    shift(dx, dz) {
      const sx = Math.round(dx / CHUNK), sz = Math.round(dz / CHUNK), old = [...cache];
      cache.clear();
      for (const [k, c] of old) {
        const cx = Math.floor(k / NC) - sx, cz = k % NC - sz;
        if (cx < 4 || cz < 4 || cx >= NC - 4 || cz >= NC - 4) continue;
        const ox = Math.floor(k / NC), oz = k % NC;
        if (ox < 4 || oz < 4 || ox >= NC - 4 || oz >= NC - 4) continue;
        for (const arr of Object.values(c)) for (let i = 0; i < arr.length; i += STRIDE) { arr[i] -= dx; arr[i + 2] -= dz; }
        cache.set(cx * NC + cz, c);
      }
      dirty = true; lastKey = '';
    },
    configure(q) {
      enabled = q.stones !== 'off';
      group.visible = enabled;
      const level = q.stones === 'dense' ? LEVELS.dense : LEVELS.normal;
      if (level !== L) { L = level; cache.clear(); }
      shared.uSizeFade.value = L.sizeFade;
      U.uStoneR.value.set(enabled ? L.r.pebble * (L.sizeFade ? 0.6 : 1) : 1e5, enabled ? L.r.blob : 1e5);
      U.uStoneK.value.set(L.scree, L.rockFoot, L.sand, L.wetSand);
      dirty = true;
    },
    update(dt, camera) {
      if (!enabled) return;
      const p = camera.position;
      shared.uCam.value.copy(p);
      const cxC = Math.floor((p.x + HALF) / CHUNK), czC = Math.floor((p.z + HALF) / CHUNK);
      const rc = Math.ceil(REACH / CHUNK) + 2;
      want.length = 0;
      for (let a = -rc; a <= rc; a++) for (let b = -rc; b <= rc; b++) {
        const cx = cxC + a, cz = czC + b;
        if (cx < 0 || cz < 0 || cx >= NC || cz >= NC || cache.has(cx * NC + cz)) continue;
        want.push([a * a + b * b, cx, cz]);
      }
      if (want.length) {
        want.sort((u, v) => u[0] - v[0]);
        const until = cache.size ? performance.now() + (want.length > 60 ? 5 : 1.5) : Infinity;
        for (let i = 0; i < want.length && (i === 0 || i < PER_FRAME && performance.now() < until); i++) { cache.set(want[i][1] * NC + want[i][2], generate(want[i][1], want[i][2])); dirty = true; }
      }
      const key = cxC + ',' + czC;
      if (dirty || seen !== cull.epoch) { dirty = false; seen = cull.epoch; refill(); }
      if (key !== lastKey) {
        lastKey = key;
        if (cache.size > 900) for (const ck of cache.keys()) {
          const cx = Math.floor(ck / NC), cz = ck % NC;
          if (Math.abs(cx - cxC) > rc + 6 || Math.abs(cz - czC) > rc + 6) cache.delete(ck);
        }
      }
    },
  };
}
