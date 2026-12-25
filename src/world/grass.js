import * as THREE from 'three';
import { MAP_SIZE, CELL, N } from './terrain.js';
import { FIELDS } from './undergrowth.js';
import { PAT, PAT_GLSL, PAT_PERIOD, ppf } from './origin.js';
import { WIND_FIELD_GLSL, SWAY_PARS, SWAY_OUT, windUniforms, swayMaterial } from './wind.js';
import { LEAF_PARS, leafLightsBegin } from './leafLight.js';
import { SOIL, SOIL_GLSL } from '../render/soilMap.js';

const HALF = MAP_SIZE / 2, NN = N + 1;
const CLOSE = 14, NEAR = 30;
const SPLIT = [17, NEAR - 1];
const SEGS = [[4, 2, 2], [2, 1, 1], [1]];
const BATCH = 8, UNIT = 8;
const FINE = 24, MID = 70, TALL = 2;
const CURVE_N = 64, CURVE_MAX = 300;
const curveD = i => CURVE_MAX * (i / CURVE_N) ** 2;

function evalCurve(pts, d, smooth, logY = false, lin = false) {
  const n = pts.length;
  if (d <= pts[0][0]) return pts[0][1];
  if (d >= pts[n - 1][0]) return pts[n - 1][1];
  if (lin) logY = false;
  const X = x => (lin ? x / CURVE_MAX : Math.sqrt(x / CURVE_MAX)), Y = y => (logY ? Math.log(Math.max(y, 0.01)) : y);
  let i = 0;
  while (d > pts[i + 1][0]) i++;
  const x = k => X(pts[k][0]), y = k => Y(pts[k][1]);
  const h = x(i + 1) - x(i), t = (X(d) - x(i)) / h;
  let v;
  if (!smooth || n < 3) v = y(i) + (y(i + 1) - y(i)) * t;
  else {
    const sl = k => (y(k + 1) - y(k)) / (x(k + 1) - x(k));
    const m = k => {
      if (k === 0) return sl(0);
      if (k === n - 1) return sl(n - 2);
      const a = sl(k - 1), b = sl(k);
      return a * b <= 0 ? 0 : 3 * (x(k + 1) - x(k - 1)) / ((2 * x(k + 1) - x(k) - x(k - 1)) / a + (x(k + 1) + x(k) - 2 * x(k - 1)) / b);
    };
    const t2 = t * t, t3 = t2 * t;
    v = (2 * t3 - 3 * t2 + 1) * y(i) + (t3 - 2 * t2 + t) * h * m(i) + (-2 * t3 + 3 * t2) * y(i + 1) + (t3 - t2) * h * m(i + 1);
  }
  return logY ? Math.exp(v) : v;
}

function bladeGeometry(parts) {
  const v = [], idx = [];
  let nverts = 0;
  for (let j = 0; j < BATCH; j++) parts.forEach((segments, w) => {
    const o = nverts;
    for (let s = 0; s < segments; s++) { const t = s / segments; v.push(-1, t, j, w, 1, t, j, w); }
    v.push(0, 1, j, w);
    nverts += segments * 2 + 1;
    for (let s = 0; s < segments - 1; s++) {
      const a = o + s * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
    const top = o + segments * 2, a = o + (segments - 1) * 2;
    idx.push(a, a + 1, top);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(v, 4));
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(nverts * 3), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(nverts * 3), 3));
  g.setIndex(idx);
  return g;
}

const COMMON_GLSL = `
uniform highp sampler2D tHeight;
uniform sampler2D tSplat, tNoise;
uniform highp sampler2DArray tGround;
uniform vec4 uMap;
uniform vec4 uGrid;
uniform vec4 uLod;
uniform vec2 uFieldFar;
uniform vec4 uFieldLav, uFieldPop;
uniform vec2 uRad;
uniform vec4 uCurve[65];
uniform vec4 uWind;
${WIND_FIELD_GLSL}
uniform vec4 uPush[5];
${SOIL_GLSL}uniform vec4 uCloudSun;
uniform vec3 uCellPat;
${PAT_GLSL}attribute vec4 aBlade;
attribute vec4 aTile;
uniform float uPix;
varying vec3 vGCol;
varying vec4 vGK;
varying vec3 vGSide;
varying vec2 vGS;
vec2 gHash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float gHgt(ivec2 g) { g = clamp(g, ivec2(0), ivec2(int(uMap.z) - 1)); return texelFetch(tHeight, ivec2(g.y, g.x), 0).r; }
float groundAt(vec2 xz) {
  vec2 f = (xz + uMap.x) / uMap.y;
  ivec2 i = ivec2(floor(f)); vec2 t = f - vec2(i);
  float h00 = gHgt(i), h10 = gHgt(i + ivec2(1, 0)), h01 = gHgt(i + ivec2(0, 1)), h11 = gHgt(i + ivec2(1, 1));
  return t.x + t.y <= 1.0 ? h00 + (h10 - h00) * t.x + (h01 - h00) * t.y : h11 + (h01 - h11) * (1.0 - t.x) + (h10 - h11) * (1.0 - t.y);
}
float bladeLean(vec2 q, float h, float t) {
  float gust = windGust(q, t);
  return gust * 0.62 - 0.1 + sin(t * (1.6 + h) + q.x * 0.35 + q.y * 0.2) * 0.12 * (0.5 + 0.6 * gust);
}
void gShape(float sd, float tq, vec3 base, vec3 side, vec2 bend, float ht, float wd, float leaf, vec3 col, vec3 head,
            out vec3 p, out vec3 n, out vec3 c, out float ao) {
  bool sprig = head.r >= 0.0;
  float tb = sprig ? 1.0 - tq : tq;
  p = base + side * sd * wd * 0.5 * (sprig ? tb : mix(1.0 - tb * 0.85, 1.0 + tb * 0.2, leaf))
    + vec3(bend.x, 0.0, bend.y) * ht * tb * tb * 0.7 + vec3(0.0, ht * tb * (1.0 - 0.25 * min(dot(bend, bend), 1.0)), 0.0);
  n = normalize(vec3(bend.x, 0.0, bend.y) * 0.3 + side * 0.12 * sd + vec3(0.0, 1.0, 0.0));
  c = sprig ? head : mix(col * 0.72, col * (1.08 + 0.2 * tb), tb);
  ao = mix(0.6, 1.0, tb);
}
`;

export function buildGrass(terrainView, cull) {
  const U = terrainView.uniforms;
  const shared = {
    tHeight: U.tHeight, tSplat: U.tSplat, tGround: U.tGround, tNoise: U.tNoise, ...SOIL, uDew: U.uDew,
    uMap: U.uMap,
    uWind: { value: new THREE.Vector4(0.8, 0.6, 1, 0) }, ...windUniforms(),
    uPush: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, -1e5, 0, 0)) },
    uPat: PAT,
  };
  const group = new THREE.Group();
  group.name = 'grass';
  const geos = SEGS.map(bladeGeometry);
  const uniforms = {
    ...shared,
    uGrid: { value: new THREE.Vector4(0, 0, 0.1, 0) },
    uCellPat: { value: new THREE.Vector3(0, 0, PAT_PERIOD / 0.1) },
    uLod: { value: new THREE.Vector4(8, 1, 100, 0.035) },
    uFieldFar: FIELDS.far, uFieldLav: FIELDS.lavender, uFieldPop: FIELDS.poppy,
    uRad: { value: new THREE.Vector2(72, 100) },
    uPix: { value: 0.0008 },
    uCurve: { value: Array.from({ length: CURVE_N + 1 }, () => new THREE.Vector4(1, 0.5, 0.07, 0)) },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  mat.defines = { TK_THIN: '', GI_LOCAL: '', GI_FAST: '', ...(terrainView.floatLinear ? { FLOAT_LINEAR: '' } : {}) };
  swayMaterial(mat);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + COMMON_GLSL)
      .replace('#include <beginnormal_vertex>', `
int gn = int(uLod.x);
uint gi = uint(aTile.z + aTile.w * (float((gl_InstanceID & ${UNIT - 1}) * ${BATCH}) + aBlade.z)), ux = 0u, uz = 0u;
int lead = 0; bool seen = false;
for (int p = 0; p < 10; p++) {
  if (p >= gn) break;
  uint bx = (gi >> uint(2 * gn - 1 - 2 * p)) & 1u, bz = (gi >> uint(2 * gn - 2 - 2 * p)) & 1u;
  ux |= bx << uint(p); uz |= bz << uint(p);
  if (!seen && (bx | bz) == 0u) lead++; else seen = true;
}
float gk = exp2(uLod.x);
vec2 cellIdx = aTile.xy + vec2(float(ux), float(uz));
vec2 cellH = mod(cellIdx + uCellPat.xy, uCellPat.z);
vec2 hA = gHash22(cellH), hB = gHash22(cellH + 17.17);
vec2 bq = (cellH + hA * exp2(float(lead))) * uGrid.z;
vec2 bxz = (cellIdx + hA * exp2(float(lead))) * uGrid.z;
float dCam = distance(bxz, cameraPosition.xz);
float cu = sqrt(clamp(dCam / ${CURVE_MAX.toFixed(1)}, 0.0, 1.0)) * ${CURVE_N.toFixed(1)};
int ci = int(min(cu, ${(CURVE_N - 1).toFixed(1)}));
vec4 cv = mix(uCurve[ci], uCurve[ci + 1], cu - float(ci));
float keep = cv.x;
vec4 gdv = textureLod(tGround, vec3((bxz + uMap.x + 0.5) / (uMap.w + 1.0), 0.0), 0.0);
float dens = gdv.a, rank = (float(gi) + 0.5) / (gk * gk * max(dens, 1e-4));
float fade = (1.0 - smoothstep(uRad.x, uRad.y, dCam)) * clamp((keep * 1.35 - rank) / (keep * 0.35), 0.0, 1.0);
float inMap = step(max(abs(bxz.x), abs(bxz.y)), uMap.x - 1.0);
vec3 gPos = vec3(0.0, -1e4, 0.0), gDrift = vec3(0.0);
vec3 objectNormal = vec3(0.0, 1.0, 0.0);
vGCol = vec3(0.0); vGK = vec4(1.0, gdv.r, 0.0, 0.0); vGSide = vec3(1.0, 0.0, 0.0); vGS = vec2(0.0, 1.0);
int gPart = int(aBlade.w + 0.5);
float split = 1.0 - smoothstep(${SPLIT[0].toFixed(1)}, ${SPLIT[1].toFixed(1)}, dCam);
if ((gPart == 0 || split > 0.0) && rank < 1.0 && fade > 0.0 && inMap > 0.0 && gi < (1u << uint(2 * gn))) {
  hB.x *= dens;
  vec2 hC = gHash22(cellH + 41.3);
  vec4 nz = textureLod(tNoise, bq / ${ppf(61)}, 0.0);
  #ifdef FLOAT_LINEAR
  float gy = textureLod(tHeight, ((bxz.yx + uMap.x) / uMap.y + 0.5) / uMap.z, 0.0).r;
  #else
  float gy = groundAt(bxz);
  #endif
  vec4 so = soilShape(bxz, uPat);
  gy += so.r;
  float track = min(so.a * 2.4, 1.0), torn = smoothstep(0.48, 0.72, so.a + (hC.y - 0.5) * 0.2);
  float trailK = textureLod(tSplat, ((bxz + uMap.x) / uMap.y + 0.5) / uMap.z, 0.0).r;
  float lsh = textureLod(tGround, vec3((bxz + uMap.x + 0.5) / (uMap.w + 1.0), 1.0), 0.0).r;
  float tall = (0.45 + 0.95 * nz.g * nz.g) * (0.7 + 0.6 * lsh);
  float flower = step(hC.x, uLod.w * smoothstep(12.0, 30.0, dCam)) * step(0.5, nz.b + 0.2);
  vec3 fieldHead = vec3(-1.0);
  float ff = smoothstep(uFieldFar.x, uFieldFar.y, dCam);
  if (ff > 0.0) {
    float fk = smoothstep(0.15, 0.5, dens) * (1.0 - smoothstep(0.25, 0.75, gdv.g)) * ff;
    vec4 fl = textureLod(tNoise, bq / uFieldLav.y + uFieldLav.w, 0.0), fp = textureLod(tNoise, bq / uFieldPop.y + uFieldPop.w, 0.0);
    float lav = uFieldLav.x * smoothstep(uFieldLav.z, uFieldLav.z + 0.1, fl.r * 0.7 + fl.g * 0.3) * fk;
    float pop = uFieldPop.x * smoothstep(uFieldPop.z, uFieldPop.z + 0.1, fp.r * 0.7 + fp.g * 0.3) * fk;
    if (hC.x < lav * 0.4) { flower = 1.0; fieldHead = vec3(0.2, 0.16, 0.36); }
    else if (hC.x < (lav + pop) * 0.4) { flower = 1.0; fieldHead = vec3(0.55, 0.07, 0.035); }
  }
  float hD = cv.y, wD = cv.z;
  if (gPart > 0) flower = 0.0;
  float ht = hD * tall * (0.6 + 0.7 * hB.y) * (0.25 + 0.75 * fade) * (1.0 - track * 0.35) * (1.0 - torn) * (1.0 - 0.6 * trailK) * (flower > 0.5 ? 0.9 : 1.0);
  float wd = (flower > 0.5 ? max(wD, 0.13) : wD) * (0.7 + 0.6 * hC.y) * fade;
  float ang = hA.x * 6.2831853;
  vec2 hS = gHash22(cellH + 61.7 + aBlade.w * 7.1), out2 = vec2(0.0);
  if (gPart > 0) {
    ang += (gPart == 1 ? 1.0 : -1.0) * (0.5 + 0.7 * hS.x) * split;
    out2 = vec2(-sin(ang), cos(ang)) * (gPart == 1 ? 1.0 : -1.0);
    out2 = (out2 + (hS - 0.5) * 0.8) * split;
    ht *= mix(1.0, 0.5 + 0.4 * hS.y, split);
  }
  vec2 rootOff = out2 * wd * 0.3;
  wd *= gPart == 0 ? (flower > 0.5 ? 1.0 : mix(1.0, 0.44, split)) : 0.38 * split;
  vec2 facing = vec2(cos(ang), sin(ang));
  vec2 bend = (hC - 0.5) * 0.7 + (nz.rb - 0.5) * 0.7 + out2 * 0.5;
  float lean = bladeLean(bq, hA.y, uWind.w);
  bend += uWind.xy * uWind.z * lean * (1.0 - 0.7 * track) + normalize(hS - 0.5 + 1e-3) * track * 1.1;
  float squash = 1.0;
  for (int i = 0; i < 5; i++) {
    vec2 dv = bxz - uPush[i].xz;
    float pd = length(dv);
    float f = (1.0 - smoothstep(uPush[i].w * 0.4, uPush[i].w, pd)) * step(abs(gy - uPush[i].y), 1.5);
    bend += dv / max(pd, 1e-3) * f * 1.4;
    squash *= 1.0 - f * 0.6;
  }
  ht *= squash;
  float bl = length(bend);
  if (bl > 1.4) bend *= 1.4 / bl;
#ifdef SWAY
  if (uSway.x > 0.0) gDrift = vec3(uWind.x, 0.0, uWind.y) * (uWind.z * (lean - bladeLean(bq, hA.y, uWind.w - uSway.x)) * ht * aBlade.y * aBlade.y * 0.7);
#endif
  vec3 side = vec3(-facing.y, 0.0, facing.x);
  vGSide = mat3(viewMatrix) * side;
  vGS = vec2(floor(hS.x * 1023.0), flower > 0.5 ? 0.0 : clamp(wd / max(distance(vec3(bxz.x, gy, bxz.y), cameraPosition) * uPix, 1e-4) / 2.1 + hS.y - 0.5, 1.0, 5.0));
  vec3 lush = vec3(0.092, 0.132, 0.046), dry = vec3(0.245, 0.215, 0.115), deep = vec3(0.05, 0.088, 0.036);
  vec3 col = mix(lush, deep, clamp(nz.a * 0.45 + (lsh - 0.45) * 1.5, 0.0, 1.0));
  col = mix(col, dry, clamp(smoothstep(0.55, 0.85, nz.b) * 0.35 + smoothstep(0.5, 0.12, lsh) * 0.75, 0.0, 1.0) + hB.x * 0.12);
  col *= 0.8 + 0.4 * hA.y;
  float fc = fract(hC.y * 7.0);
  vec3 head = flower < 0.5 ? vec3(-1.0) : fc < 0.5 ? vec3(0.7, 0.7, 0.62) : fc < 0.78 ? vec3(0.66, 0.48, 0.06) : fc < 0.9 ? vec3(0.3, 0.2, 0.4)
    : vec3(0.55, 0.34, 0.4);
  if (fieldHead.r >= 0.0) head = fieldHead;
  vec3 colN = hS.x > 0.9 ? mix(dry, vec3(0.33, 0.28, 0.17), 0.5) : col * (0.82 + 0.36 * hS.x);
  col = mix(col, colN, split);
  bool sprig = head.r >= 0.0;
  float segs = dCam < ${CLOSE.toFixed(1)} ? (gPart == 0 ? ${SEGS[0][0].toFixed(1)} : ${SEGS[0][1].toFixed(1)}) : dCam < ${NEAR.toFixed(1)} ? (gPart == 0 ? ${SEGS[1][0].toFixed(1)} : ${SEGS[1][1].toFixed(1)}) : 1.0;
  float tf = aBlade.y * segs, j = min(floor(tf), segs - 1.0), f = tf - j;
  vec3 base = vec3(bxz.x + rootOff.x, gy - 0.02, bxz.y + rootOff.y);
  gShape(aBlade.x, j / segs, base, side, bend, ht, wd, split, col, head, gPos, objectNormal, vGCol, vGK.x);
  vGK.zw = vec2(aBlade.x * (sprig ? 1.0 - j / segs : 1.0), split);
  if (f > 0.0) {
    vec3 p1, n1, c1; float a1;
    gShape(j + 1.0 < segs ? aBlade.x : 0.0, (j + 1.0) / segs, base, side, bend, ht, wd, split, col, head, p1, n1, c1, a1);
    vGK.z = mix(vGK.z, j + 1.0 < segs ? aBlade.x * (sprig ? 1.0 - (j + 1.0) / segs : 1.0) : 0.0, f);
    gPos = mix(gPos, p1, f); objectNormal = mix(objectNormal, n1, f); vGCol = mix(vGCol, c1, f); vGK.x = mix(vGK.x, a1, f);
  }
  vec3 face = vec3(facing.x, 0.0, facing.y);
  objectNormal = normalize(objectNormal) + face * (dot(face, uCloudSun.xyz) < 0.0 ? -0.45 : 0.45);
}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = gPos;')
      .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(transformed, 1.0);\ngl_Position = projectionMatrix * mvPosition;\n\n#ifdef SWAY\nsetSway(gDrift, mvPosition.xyz);\n#endif')
      .replace('#include <worldpos_vertex>', '#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0\nvec4 worldPosition = vec4(transformed, 1.0);\n#endif');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGCol;\nvarying vec4 vGK;\nvarying vec3 vGSide;\nvarying vec2 vGS;\nuniform float uDew;\n' + SWAY_PARS + LEAF_PARS)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
float gT = clamp((vGK.x - 0.6) / 0.4, 0.0, 1.0), gN = vGS.y, gFw = fwidth(vGK.z), gX = 2.0, gW = 1.0;
vec4 gH = vec4(0.5);
bool gSprig = gN < 0.5, gHead = false;
if (gSprig) {
  vec4 h = fract(sin(vec4(floor(vGS.x + 0.5)) * vec4(0.1271, 0.3117, 0.0747, 0.2693) + 1.7) * 43758.5453);
  float tw = fwidth(gT) / max(gFw, 1e-5);
  for (int j = 0; j < 3; j++) {
    vec2 c = j == 0 ? vec2(0.36 * (h.x - 0.5), 0.8 + 0.12 * h.y) : j == 1 ? vec2(-0.5 + 0.3 * h.z, 0.58 + 0.28 * h.w) : vec2(0.5 - 0.3 * h.y, 0.5 + 0.36 * h.x);
    float r = max((0.2 + 0.1 * fract(h.z * 7.0 + float(j) * 0.37)) * 0.75, 0.62 * gFw);
    vec2 d = (vec2(vGK.z, gT) - c) / vec2(r, r * tw * 0.72);
    if (dot(d, d) < 1.0) { gHead = true; gX = d.x; gH = vec4(fract(h.w * 5.0 + float(j) * 0.41)); gH.x = d.y; }
    else if (!gHead && gT < c.y && abs(vGK.z - c.x * pow(gT / c.y, 1.4)) < max(0.035, 0.42 * gFw)) gX = 0.0;
  }
  if (gX > 1.5) discard;
} else {
  float seed = floor(vGS.x + 0.5), k1 = clamp(gN - 1.0, 0.0, 1.0), w0 = 0.85 / (1.0 + 1.4 * (gN - 1.0)), t0 = gT;
  for (int j = 0; j < 5; j++) {
    float a = clamp(gN - float(j), 0.0, 1.0);
    if (a <= 0.0) break;
    vec4 h = fract(sin(vec4(seed + float(j) * 61.0) * vec4(0.1271, 0.3117, 0.0747, 0.2693) + 1.7) * 43758.5453);
    float tt = t0 / (j == 0 ? 1.0 : mix(0.5, 0.96, h.x));
    if (tt >= 1.0) continue;
    float root = j == 0 ? 0.0 : j == 1 ? -0.5 : j == 2 ? 0.5 : j == 3 ? -0.86 : 0.86;
    float c = root * mix(0.3, 1.0, sqrt(t0)) + (h.y - 0.5) * 1.3 * k1 * tt * tt;
    float w = max(w0 * a * mix(1.0, (1.0 - tt * tt) * (0.8 + 0.4 * h.z), k1), 0.45 * gFw * a);
    float x = (vGK.z - c) / w;
    if (abs(x) < 1.0) { gX = x; gW = w; gT = tt; gH = h; }
  }
  if (gX > 1.5) discard;
}`)
      .replace('#include <normal_fragment_begin>', `
float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
float gPx = 2.0 * gW / max(gFw, 1e-5), gNear = gSprig ? 0.0 : smoothstep(2.5, 7.0, gPx) * min(gN - 1.0, 1.0);
vec3 normal = normalize(normalize(vNormal) + normalize(vGSide) * (sign(gX) * smoothstep(0.04, 0.3, abs(gX)) * 0.5 * gNear));
vec3 nonPerturbedNormal = normal;`)
      .replace('#include <map_fragment>', `
diffuseColor.rgb = vGCol;
if (gSprig) diffuseColor.rgb = gHead ? vGCol * (0.78 + 0.3 * gH.y + 0.16 * gH.x) : vec3(0.088, 0.115, 0.043);
else {
  float k = min(gN - 1.0, 1.0), px = 2.0 * gW / max(gFw, 1e-5), near = smoothstep(4.0, 14.0, px);
  vec3 straw = vec3(0.29, 0.245, 0.14), tint = mix(vec3(0.86, 1.0, 0.8), vec3(1.16, 1.02, 0.95), gH.w);
  vec3 c = diffuseColor.rgb * mix(vec3(1.0), tint * (0.74 + 0.5 * gH.z), k);
  float dry = k * clamp(step(0.9, gH.w) * 0.75 + smoothstep(0.72, 1.0, gT) * step(0.45, gH.x) * 0.7, 0.0, 0.85);
  c = mix(c, straw * (0.7 + 0.5 * gH.z), dry);
  c = mix(c, vec3(0.2, 0.19, 0.105), k * 0.55 * smoothstep(0.22, 0.0, gT));
  c *= 1.0 + near * (0.22 * smoothstep(0.16, 0.02, abs(gX)) + 0.09 * sin(gX * 17.0) - 0.05);
  diffuseColor.rgb = c;
}
giLocal = vec4(0.088, 0.125, 0.044, vGK.y);
#if NUM_SUN_LIGHTS > 0
float gOpp = dot(normalize(vViewPosition), sunLights[0].direction);
diffuseColor.rgb *= 1.0 + 0.18 * smoothstep(-0.1, 0.75, gOpp);
#endif`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vGK.x; reflectedLight.indirectSpecular *= vGK.x * 0.6;')
      .replace('#include <lights_fragment_begin>', 'float gTip = clamp((vGK.x - 0.6) / 0.4, 0.0, 1.0);\nleafSelf = mix(0.35, 1.0, smoothstep(0.0, 0.8, gTip)); leafThrough = 1.1;\n' + leafLightsBegin())
      .replace('#include <opaque_fragment>', `
#if NUM_SUN_LIGHTS > 0
{
  float gDist = length(vViewPosition);
  if (uDew > 0.01 && gDist < 16.0) {
    vec3 gP = (cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz) * 45.0, q = floor(gP);
    float hh = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    if (hh > 0.75) {
      vec3 rn = normalize(mat3(viewMatrix) * (vec3(fract(hh * 113.7), fract(hh * 71.3) * 0.5 + 0.6, fract(hh * 31.1)) * 2.0 - vec3(1.0, 0.6, 1.0)));
      float gl = pow(max(dot(rn, normalize(sunLights[0].direction + normalize(vViewPosition))), 0.0), 80.0);
      float sun = dot(reflectedLight.directDiffuse, vec3(0.333)) / max(dot(diffuseColor.rgb, vec3(0.333)), 1e-3);
      float drop = smoothstep(0.4, 0.2, length(fract(gP) - 0.5));
      outgoingLight += vec3(1.0, 0.97, 0.9) * sun * gl * drop * uDew * 40.0 * (1.0 - smoothstep(10.0, 16.0, gDist)) * (0.3 + 0.7 * gTip);
    }
  }
}
#endif
#include <opaque_fragment>` + SWAY_OUT);
  };
  mat.customProgramCacheKey = () => 'grass-v18';

  const lists = geos.map((base, l) => {
    const cap = [16384, 16384, 32768][l], g = new THREE.InstancedBufferGeometry(), data = new Float32Array(cap * 4);
    for (const a of ['aBlade', 'position', 'normal']) g.setAttribute(a, base.getAttribute(a));
    g.setIndex(base.getIndex());
    const attr = new THREE.InstancedBufferAttribute(data, 4, false, UNIT).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aTile', attr);
    g.instanceCount = 0;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.renderOrder = 1;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return { mesh, attr, data, cap, n: 0 };
  });

  let timer = null;
  function makeTimer(renderer) {
    const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (!ext) return null;
    const pending = [], t = { ms: 0 };
    const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const marker = (order, fn) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
      g.setDrawRange(0, 0);
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false; m.renderOrder = order; m.onBeforeRender = fn;
      return m;
    };
    let open = null;
    t.markers = [
      marker(0.9, () => { if (open || pending.length > 8) return; open = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, open); }),
      marker(1.1, () => { if (!open) return; gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(open); open = null; }),
    ];
    t.poll = () => {
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = pending.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) t.ms += (gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 - t.ms) * 0.15;
        gl.deleteQuery(q);
      }
    };
    return t;
  }

  let densMax = [];
  const buildDens = (D, W) => {
    const out = [];
    let w = W, cur = new Uint8Array(W * W);
    for (let i = 0; i < W * W; i++) cur[i] = D[i * 4 + 3];
    out.push({ w, a: cur });
    while (w > 1) {
      const w2 = Math.ceil(w / 2), nxt = new Uint8Array(w2 * w2);
      for (let z = 0; z < w2; z++) for (let x = 0; x < w2; x++) {
        const x0 = 2 * x, z0 = 2 * z, x1 = Math.min(w - 1, x0 + 1), z1 = Math.min(w - 1, z0 + 1);
        nxt[z * w2 + x] = Math.max(cur[z0 * w + x0], cur[z0 * w + x1], cur[z1 * w + x0], cur[z1 * w + x1]);
      }
      w = w2; cur = nxt;
      out.push({ w, a: cur });
    }
    return out;
  };
  densMax = buildDens(terrainView.groundData, terrainView.groundN);
  const maxDens = (x0, z0, x1, z1) => {
    let a = Math.floor(x0 + HALF), b = Math.floor(z0 + HALF), c = Math.floor(x1 + HALF) + 1, d = Math.floor(z1 + HALF) + 1;
    let l = 0;
    while ((c - a > 3 || d - b > 3) && l < densMax.length - 1) { a >>= 1; b >>= 1; c >>= 1; d >>= 1; l++; }
    const { w, a: M } = densMax[l];
    a = Math.max(0, a); b = Math.max(0, b); c = Math.min(w - 1, c); d = Math.min(w - 1, d);
    let m = 0;
    for (let z = b; z <= d; z++) for (let x = a; x <= c; x++) if (M[z * w + x] > m) m = M[z * w + x];
    return m / 255;
  };

  let time = 0, enabled = true, seen = -1;
  const lay = { s: 0.1, n: 8, k: 256, tile: 25.6, h: 4, R: 100, share: new Float32Array(CURVE_N + 1).fill(1) };
  function place(x, z, size, cx, cz, depth, q) {
    const x1 = x + size, z1 = z + size, d = cull.distance(x, z, x1, z1);
    if (d > lay.R || x > HALF + 2 || z > HALF + 2 || x1 < -HALF - 2 || z1 < -HALF - 2) return;
    const dens = maxDens(x, z, x1, z1);
    if (dens <= 0 || !cull.square(x, z, size, TALL)) return;
    if (size > (d < FINE ? 6 : d < MID ? 12 : 40)) {
      for (let b = 0; b < 4; b++) place(x + (b >> 1) * size / 2, z + (b & 1) * size / 2, size / 2, cx, cz, depth + 1, q + b * 4 ** depth);
      return;
    }
    const far = Math.hypot(Math.max(Math.abs(x - cull.x), Math.abs(x1 - cull.x)), Math.max(Math.abs(z - cull.z), Math.abs(z1 - cull.z))) + cull.margin;
    const step = 4 ** depth, blades = Math.ceil(lay.k * lay.k * Math.min(1, api.maxShare(d, Math.min(far, lay.R)) * 1.35) * dens / step) + 1;
    const L = lists[d < CLOSE ? 0 : d < NEAR ? 1 : 2], D = L.data;
    for (let i = 0; i < blades && L.n < L.cap; i += UNIT * BATCH) { const o = L.n++ * 4; D[o] = cx; D[o + 1] = cz; D[o + 2] = q + i * step; D[o + 3] = step; }
  }
  const api = {
    group, shared, uniforms, lay,
    lists,
    prepareWindow(w) { return { next: { dens: w.grassDens || buildDens(w.groundData, w.groundN) }, steps: [] }; },
    applyWindow(next) { densMax = next.dens; seen = -1; },
    sent: 0,
    pixels: () => window.innerHeight * (window.devicePixelRatio || 1),
    setTiming(renderer, on) {
      if (on && !timer) { timer = makeTimer(renderer); if (timer) group.add(...timer.markers); }
      else if (!on && timer) { group.remove(...timer.markers); timer = null; }
      return timer;
    },
    configure(q) {
      const c = q.grassCurve;
      if (!c) { enabled = group.visible = false; return; }
      const R = Math.min(CURVE_MAX, Math.max(10, c.end));
      const dens = d => Math.max(0, evalCurve(c.density, Math.min(d, R), c.smooth, true, c.lin));
      let dMax = 0;
      for (let i = 0; i <= CURVE_N; i++) if (curveD(i) <= R) dMax = Math.max(dMax, dens(curveD(i)));
      enabled = q.veg !== 'off' && dMax > 0.01;
      group.visible = enabled;
      if (!enabled) return;
      let s = 1 / Math.sqrt(dMax);
      const n = Math.max(4, Math.min(9, Math.floor(Math.log2(32 / s)))), k = 2 ** n;
      s = 256 / (k * Math.max(1, Math.round(256 / (k * s))));
      const tile = k * s, h = Math.ceil(R / tile);
      const share = new Float32Array(CURVE_N + 1);
      uniforms.uCurve.value.forEach((v, i) => {
        const d = Math.min(curveD(i), R);
        share[i] = Math.min(1, dens(d) / dMax);
        v.set(share[i], Math.max(0, evalCurve(c.height, d, c.smooth, true, c.lin)) / 100, Math.max(0, evalCurve(c.width, d, c.smooth, true, c.lin)) / 100, 0);
      });
      Object.assign(lay, { s, n, k, tile, h, R, share });
      seen = -1;
      uniforms.uGrid.value.z = s;
      uniforms.uLod.value.set(n, 0, R, 0.035);
      uniforms.uRad.value.set(R * 0.85, R);
    },
    maxShare(d0, d1) {
      const sh = lay.share, u = d => Math.sqrt(Math.min(d, CURVE_MAX) / CURVE_MAX) * CURVE_N;
      const at = d => { const x = u(d), i = Math.min(Math.floor(x), CURVE_N - 1); return sh[i] + (sh[i + 1] - sh[i]) * (x - i); };
      let m = Math.max(at(d0), at(d1));
      for (let i = Math.ceil(u(d0)); i <= Math.min(CURVE_N, Math.floor(u(d1))); i++) m = Math.max(m, sh[i]);
      return m;
    },
    update(dt, camera, focus) {
      time += dt;
      uniforms.uPix.value = 2 * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, api.pixels());
      shared.uWind.value.w = time; shared.uSway.value.x += dt;
      if (!enabled) return;
      const pc = Math.round(PAT_PERIOD / lay.s);
      uniforms.uCellPat.value.set(Math.round(PAT.value.x / lay.s) % pc, Math.round(PAT.value.y / lay.s) % pc, pc);
      timer?.poll();
      if (cull.epoch === seen) return;
      seen = cull.epoch;
      const { k, tile, h } = lay, ti = Math.floor(cull.x / tile), tj = Math.floor(cull.z / tile);
      for (const L of lists) L.n = 0;
      for (let i = -h; i <= h; i++) for (let j = -h; j <= h; j++) place((ti + i) * tile, (tj + j) * tile, tile, (ti + i) * k, (tj + j) * k, 0, 0);
      let sent = 0;
      for (const L of lists) {
        L.mesh.geometry.instanceCount = L.n * UNIT;
        L.mesh.visible = L.n > 0;
        L.attr.clearUpdateRanges(); L.attr.addUpdateRange(0, L.n * 4); L.attr.needsUpdate = true;
        sent += L.n * UNIT * BATCH;
      }
      api.sent = sent;
    },
    setPushers(list) {
      const P = shared.uPush.value;
      for (let i = 0; i < 5; i++) { const p = list[i]; if (p) P[i].set(p.x, p.y, p.z, p.r); else P[i].set(0, -1e5, 0, 0); }
    },
  };
  return api;
}
