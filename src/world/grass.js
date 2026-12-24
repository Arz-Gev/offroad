import * as THREE from 'three';
import { MAP_SIZE, CELL, N } from './terrain.js';
import { FIELDS } from './undergrowth.js';
import { PAT, PAT_GLSL, PAT_PERIOD, ppf } from './origin.js';
import { WIND_FIELD_GLSL, SWAY_PARS, SWAY_OUT, windUniforms } from './wind.js';
import { LEAF_PARS, leafLightsBegin } from './leafLight.js';

const HALF = MAP_SIZE / 2, NN = N + 1;
const CLOSE = 14, NEAR = 30;
const SPLIT = [17, NEAR - 1];
const SEGS = [[4, 2, 2], [2, 1, 1], [1]];
const BATCH = 8;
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
uniform sampler2D tSplat, tNoise, tTrack;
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
uniform vec4 uTrackP;
uniform vec3 uCellPat;
${PAT_GLSL}attribute vec4 aBlade;
varying vec3 vGCol;
varying vec3 vGFace;
varying float vGAO;
varying float vGOpen;
varying vec3 vGPos;
varying vec2 vGRib;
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
void gShape(float sd, float tb, vec3 base, vec3 side, vec2 bend, float ht, float wd, float leaf, vec3 col, vec3 head,
            out vec3 p, out vec3 n, out vec3 c, out float ao) {
  p = base + side * sd * wd * 0.5 * mix(1.0 - tb * 0.85, 1.0 - tb * tb * 0.85, leaf)
    + vec3(bend.x, 0.0, bend.y) * ht * tb * tb * 0.7 + vec3(0.0, ht * tb * (1.0 - 0.25 * min(dot(bend, bend), 1.0)), 0.0);
  n = normalize(vec3(bend.x, 0.0, bend.y) * 0.3 + side * 0.25 * sign(sd + 0.001) + vec3(0.0, 1.0, 0.0));
  c = head.r >= 0.0 && tb > 0.75 ? head : mix(col * 0.72, col * (1.08 + 0.2 * tb), tb);
  ao = mix(0.6, 1.0, tb);
}
`;

export function buildGrass(terrainView, opts = {}) {
  const U = terrainView.uniforms;
  const shared = {
    tHeight: U.tHeight, tSplat: U.tSplat, tGround: U.tGround, tNoise: U.tNoise, tTrack: U.uTrack, uDew: U.uDew,
    uMap: U.uMap,
    uWind: { value: new THREE.Vector4(0.8, 0.6, 1, 0) }, ...windUniforms(),
    uPush: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, -1e5, 0, 0)) },
    uTrackP: { value: new THREE.Vector4(0, 0, MAP_SIZE, 0) },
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
    uCurve: { value: Array.from({ length: CURVE_N + 1 }, () => new THREE.Vector4(1, 0.5, 0.07, 0)) },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  mat.defines = { TK_THIN: '', GI_LOCAL: '', GI_FAST: '', SWAY: '', ...(terrainView.floatLinear ? { FLOAT_LINEAR: '' } : {}) };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + COMMON_GLSL)
      .replace('#include <beginnormal_vertex>', `
int gn = int(uLod.x);
uint gi = uint(gl_InstanceID) * ${BATCH}u + uint(aBlade.z), ux = 0u, uz = 0u;
int lead = 0; bool seen = false;
for (int p = 0; p < 10; p++) {
  if (p >= gn) break;
  uint bx = (gi >> uint(2 * gn - 1 - 2 * p)) & 1u, bz = (gi >> uint(2 * gn - 2 - 2 * p)) & 1u;
  ux |= bx << uint(p); uz |= bz << uint(p);
  if (!seen && (bx | bz) == 0u) lead++; else seen = true;
}
float gk = exp2(uLod.x);
vec2 aTile = modelMatrix[3].xz;
vec2 cellIdx = uGrid.xy + aTile * gk + vec2(float(ux), float(uz));
vec2 cellH = mod(cellIdx + uCellPat.xy, uCellPat.z);
vec2 hA = gHash22(cellH), hB = gHash22(cellH + 17.17);
vec2 bq = (cellH + hA * exp2(float(lead))) * uGrid.z;
vec2 bxz = (cellIdx + hA * exp2(float(lead))) * uGrid.z;
float dCam = distance(bxz, cameraPosition.xz);
float cu = sqrt(clamp(dCam / ${CURVE_MAX.toFixed(1)}, 0.0, 1.0)) * ${CURVE_N.toFixed(1)};
int ci = int(min(cu, ${(CURVE_N - 1).toFixed(1)}));
vec4 cv = mix(uCurve[ci], uCurve[ci + 1], cu - float(ci));
float keep = cv.x;
float rank = (float(gi) + 0.5) / (gk * gk);
float fade = (1.0 - smoothstep(uRad.x, uRad.y, dCam)) * clamp((keep * 1.35 - rank) / (keep * 0.35), 0.0, 1.0);
vec4 gdv = textureLod(tGround, vec3((bxz + uMap.x + 0.5) / (uMap.w + 1.0), 0.0), 0.0);
float dens = gdv.a;
float inMap = step(max(abs(bxz.x), abs(bxz.y)), uMap.x - 1.0);
vec3 gPos = vec3(0.0, -1e4, 0.0), gDrift = vec3(0.0);
vec3 objectNormal = vec3(0.0, 1.0, 0.0);
vGCol = vec3(0.0); vGAO = 1.0; vGFace = vec3(0.0); vGPos = vec3(0.0); vGOpen = gdv.r; vGRib = vec2(0.0);
int gPart = int(aBlade.w + 0.5);
float split = 1.0 - smoothstep(${SPLIT[0].toFixed(1)}, ${SPLIT[1].toFixed(1)}, dCam);
if ((gPart == 0 || split > 0.0) && hB.x < dens && fade > 0.0 && inMap > 0.0 && gi < (1u << uint(2 * gn))) {
  vec2 hC = gHash22(cellH + 41.3);
  vec4 nz = textureLod(tNoise, bq / ${ppf(61)}, 0.0);
  #ifdef FLOAT_LINEAR
  float gy = textureLod(tHeight, ((bxz.yx + uMap.x) / uMap.y + 0.5) / uMap.z, 0.0).r;
  #else
  float gy = groundAt(bxz);
  #endif
  float track = textureLod(tTrack, (bxz - uTrackP.xy) / uTrackP.z + 0.5, 0.0).r;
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
    if (hC.x < lav * 0.85) { flower = 1.0; fieldHead = vec3(0.34, 0.2, 0.72); }
    else if (hC.x < (lav + pop) * 0.85) { flower = 1.0; fieldHead = vec3(0.8, 0.07, 0.03); }
  }
  float hD = cv.y, wD = cv.z;
  float ht = hD * tall * (0.6 + 0.7 * hB.y) * (0.25 + 0.75 * fade) * (1.0 - track * 0.75) * (1.0 - 0.6 * trailK) * (flower > 0.5 ? 0.8 : 1.0);
  float wd = wD * (0.7 + 0.6 * hC.y) * fade;
  float ang = hA.x * 6.2831853;
  vec2 hS = gHash22(cellH + 61.7 + aBlade.w * 7.1), out2 = vec2(0.0);
  if (gPart > 0) {
    ang += (gPart == 1 ? 1.0 : -1.0) * (0.5 + 0.7 * hS.x) * split;
    out2 = vec2(-sin(ang), cos(ang)) * (gPart == 1 ? 1.0 : -1.0);
    out2 = (out2 + (hS - 0.5) * 0.8) * split;
    ht *= mix(1.0, 0.5 + 0.4 * hS.y, split);
  }
  vec2 rootOff = out2 * wd * 0.3;
  wd *= gPart == 0 ? mix(1.0, 0.44, split) : 0.38 * split;
  vec2 facing = vec2(cos(ang), sin(ang));
  vec2 bend = (hC - 0.5) * 0.5 + out2 * 0.42;
  float lean = bladeLean(bq, hA.y, uWind.w), leanD = uSway.x > 0.0 ? lean - bladeLean(bq, hA.y, uWind.w - uSway.x) : 0.0;
  bend += uWind.xy * uWind.z * lean;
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
  gDrift = vec3(uWind.x, 0.0, uWind.y) * (uWind.z * leanD * ht * aBlade.y * aBlade.y * 0.7);
  vec3 side = vec3(-facing.y, 0.0, facing.x);
  vGFace = mat3(viewMatrix) * (vec3(facing.x, 0.0, facing.y) * 0.45);
  vec3 lush = vec3(0.085, 0.16, 0.05), dry = vec3(0.25, 0.25, 0.10), deep = vec3(0.045, 0.105, 0.04);
  vec3 col = mix(lush, deep, clamp(nz.a * 0.45 + (lsh - 0.45) * 1.5, 0.0, 1.0));
  col = mix(col, dry, clamp(smoothstep(0.55, 0.85, nz.b) * 0.35 + smoothstep(0.5, 0.12, lsh) * 0.75, 0.0, 1.0) + hB.x * 0.12);
  col *= 0.8 + 0.4 * hA.y;
  float fc = fract(hC.y * 7.0);
  vec3 head = flower < 0.5 ? vec3(-1.0) : fc < 0.32 ? vec3(0.8, 0.8, 0.75) : fc < 0.55 ? vec3(0.85, 0.62, 0.05) : fc < 0.72 ? vec3(0.42, 0.2, 0.6)
    : fc < 0.86 ? vec3(0.85, 0.42, 0.58) : vec3(0.3, 0.42, 0.9);
  if (fieldHead.r >= 0.0) head = fieldHead;
  if (gPart > 0) head = vec3(-1.0);
  vec3 colN = hS.x > 0.9 ? mix(dry, vec3(0.34, 0.3, 0.16), 0.5) : col * (0.82 + 0.36 * hS.x);
  col = mix(col, colN, split);
  float segs = dCam < ${CLOSE.toFixed(1)} ? (gPart == 0 ? ${SEGS[0][0].toFixed(1)} : ${SEGS[0][1].toFixed(1)}) : dCam < ${NEAR.toFixed(1)} ? (gPart == 0 ? ${SEGS[1][0].toFixed(1)} : ${SEGS[1][1].toFixed(1)}) : 1.0;
  float tf = aBlade.y * segs, j = min(floor(tf), segs - 1.0), f = tf - j;
  vec3 base = vec3(bxz.x + rootOff.x, gy - 0.02, bxz.y + rootOff.y);
  gShape(aBlade.x, j / segs, base, side, bend, ht, wd, split, col, head, gPos, objectNormal, vGCol, vGAO);
  vGRib = vec2(aBlade.x, split);
  if (f > 0.0) {
    vec3 p1, n1, c1; float a1;
    gShape(j + 1.0 < segs ? aBlade.x : 0.0, (j + 1.0) / segs, base, side, bend, ht, wd, split, col, head, p1, n1, c1, a1);
    vGRib.x = mix(aBlade.x, j + 1.0 < segs ? aBlade.x : 0.0, f);
    gPos = mix(gPos, p1, f); objectNormal = mix(objectNormal, n1, f); vGCol = mix(vGCol, c1, f); vGAO = mix(vGAO, a1, f);
  }
}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = gPos;\nvGPos = gPos;')
      .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(transformed, 1.0);\ngl_Position = projectionMatrix * mvPosition;\nsetSway(gDrift, mvPosition.xyz);')
      .replace('#include <worldpos_vertex>', '#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0\nvec4 worldPosition = vec4(transformed, 1.0);\n#endif');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGCol;\nvarying vec3 vGFace;\nvarying float vGAO;\nvarying float vGOpen;\nvarying vec3 vGPos;\nvarying vec2 vGRib;\nuniform float uDew;\n' + SWAY_PARS + LEAF_PARS)
      .replace('#include <normal_fragment_begin>', `
float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
#if NUM_SUN_LIGHTS > 0
float gSide = dot(vGFace, sunLights[0].direction) < 0.0 ? -1.0 : 1.0;
#else
float gSide = faceDirection;
#endif
vec3 normal = normalize(normalize(vNormal) + vGFace * gSide);
vec3 nonPerturbedNormal = normal;`)
      .replace('#include <map_fragment>', `
diffuseColor.rgb = vGCol;
diffuseColor.rgb *= 1.0 + vGRib.y * (0.2 * abs(vGRib.x) - 0.14 + 0.1 * vGRib.x);
giLocal = vec4(0.085, 0.15, 0.045, vGOpen);
#if NUM_SUN_LIGHTS > 0
float gOpp = dot(normalize(vViewPosition), sunLights[0].direction);
diffuseColor.rgb *= 1.0 + 0.18 * smoothstep(-0.1, 0.75, gOpp);
#endif`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vGAO; reflectedLight.indirectSpecular *= vGAO * 0.35;')
      .replace('#include <lights_fragment_begin>', 'float gTip = clamp((vGAO - 0.6) / 0.4, 0.0, 1.0);\nleafSelf = mix(0.35, 1.0, smoothstep(0.0, 0.8, gTip)); leafThrough = 1.1;\n' + leafLightsBegin())
      .replace('#include <opaque_fragment>', `
#if NUM_SUN_LIGHTS > 0
{
  float gDist = length(vViewPosition);
  if (uDew > 0.01 && gDist < 16.0) {
    vec3 q = floor(vGPos * 45.0);
    float hh = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    if (hh > 0.75) {
      vec3 rn = normalize(mat3(viewMatrix) * (vec3(fract(hh * 113.7), fract(hh * 71.3) * 0.5 + 0.6, fract(hh * 31.1)) * 2.0 - vec3(1.0, 0.6, 1.0)));
      float gl = pow(max(dot(rn, normalize(sunLights[0].direction + normalize(vViewPosition))), 0.0), 80.0);
      float sun = dot(reflectedLight.directDiffuse, vec3(0.333)) / max(dot(diffuseColor.rgb, vec3(0.333)), 1e-3);
      float drop = smoothstep(0.4, 0.2, length(fract(vGPos * 45.0) - 0.5));
      outgoingLight += vec3(1.0, 0.97, 0.9) * sun * gl * drop * uDew * 40.0 * (1.0 - smoothstep(10.0, 16.0, gDist)) * (0.3 + 0.7 * gTip);
    }
  }
}
#endif
#include <opaque_fragment>` + SWAY_OUT);
  };
  mat.customProgramCacheKey = () => 'grass-v12';

  const tiles = [];
  const makeGeo = base => {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('aBlade', base.getAttribute('aBlade'));
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('normal', base.getAttribute('normal'));
    g.setIndex(base.getIndex());
    g.instanceCount = 0;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return g;
  };
  const ensureTiles = (T) => {
    for (let i = tiles.length; i < T * T; i++) {
      const m = new THREE.Mesh(makeGeo(geos[0]), mat);
      m.userData.geos = [m.geometry, makeGeo(geos[1]), makeGeo(geos[2])];
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.castShadow = false;
      m.renderOrder = 1;
      m.matrixAutoUpdate = false; m.matrixWorldAutoUpdate = false;
      group.add(m);
      tiles.push(m);
    }
    tiles.forEach((m, i) => {
      m.userData.tile = i < T * T ? [i % T, Math.floor(i / T)] : null;
      if (m.userData.tile) { m.position.set(m.userData.tile[0], 0, m.userData.tile[1]); m.updateMatrix(); m.matrixWorld.copy(m.matrix); }
      m.visible = false;
    });
  };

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
  const hasGrass = (x0, z0, x1, z1) => {
    let a = Math.floor(x0 + HALF), b = Math.floor(z0 + HALF), c = Math.floor(x1 + HALF) + 1, d = Math.floor(z1 + HALF) + 1;
    let l = 0;
    while ((c - a > 3 || d - b > 3) && l < densMax.length - 1) { a >>= 1; b >>= 1; c >>= 1; d >>= 1; l++; }
    const { w, a: M } = densMax[l];
    a = Math.max(0, a); b = Math.max(0, b); c = Math.min(w - 1, c); d = Math.min(w - 1, d);
    for (let z = b; z <= d; z++) for (let x = a; x <= c; x++) if (M[z * w + x]) return true;
    return false;
  };

  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), box = new THREE.Box3();
  let time = 0, enabled = true;
  const lay = { s: 0.1, n: 8, k: 256, tile: 25.6, h: 4, T: 9, R: 100, share: new Float32Array(CURVE_N + 1).fill(1) };
  const api = {
    group, shared, uniforms, lay,
    get tiles() { return tiles; },
    prepareWindow(w) { return { next: { dens: w.grassDens || buildDens(w.groundData, w.groundN) }, steps: [] }; },
    applyWindow(next) { densMax = next.dens; },
    sent: 0,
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
      enabled = q.vegetation !== false && dMax > 0.01;
      group.visible = enabled;
      if (!enabled) return;
      let s = 1 / Math.sqrt(dMax);
      const n = Math.max(4, Math.min(9, Math.floor(Math.log2(32 / s)))), k = 2 ** n;
      s = 256 / (k * Math.max(1, Math.round(256 / (k * s))));
      const tile = k * s, h = Math.ceil(R / tile), T = 2 * h + 1;
      const share = new Float32Array(CURVE_N + 1);
      uniforms.uCurve.value.forEach((v, i) => {
        const d = Math.min(curveD(i), R);
        share[i] = Math.min(1, dens(d) / dMax);
        v.set(share[i], Math.max(0, evalCurve(c.height, d, c.smooth, true, c.lin)) / 100, Math.max(0, evalCurve(c.width, d, c.smooth, true, c.lin)) / 100, 0);
      });
      Object.assign(lay, { s, n, k, tile, h, T, R, share });
      ensureTiles(T);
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
      shared.uWind.value.w = time; shared.uSway.value.x += dt;
      if (!enabled) return;
      pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pv);
      const cx = camera.position.x, cz = camera.position.z, cy = camera.position.y;
      const { k, tile, h, T, R } = lay;
      let sent = 0;
      const ti = Math.floor(cx / tile) - h, tj = Math.floor(cz / tile) - h;
      uniforms.uGrid.value.x = ti * k; uniforms.uGrid.value.y = tj * k;
      const pc = Math.round(PAT_PERIOD / lay.s);
      uniforms.uCellPat.value.set(Math.round(PAT.value.x / lay.s) % pc, Math.round(PAT.value.y / lay.s) % pc, pc);
      for (const m of tiles) {
        const t = m.userData.tile;
        if (!t) continue;
        const x0 = (ti + t[0]) * tile, z0 = (tj + t[1]) * tile, x1 = x0 + tile, z1 = z0 + tile;
        const d = Math.hypot(Math.max(x0 - cx, 0, cx - x1), Math.max(z0 - cz, 0, cz - z1));
        const dFar = Math.hypot(Math.max(Math.abs(x0 - cx), Math.abs(x1 - cx)), Math.max(Math.abs(z0 - cz), Math.abs(z1 - cz)));
        if (d > R || Math.abs(x0) > HALF + 2 && Math.abs(x1) > HALF + 2 || Math.abs(z0) > HALF + 2 && Math.abs(z1) > HALF + 2 || !hasGrass(x0, z0, x1, z1)) { m.visible = false; continue; }
        box.min.set(x0, cy - 80, z0); box.max.set(x1, cy + 40, z1);
        m.visible = frustum.intersectsBox(box);
        if (!m.visible) continue;
        const g = m.userData.geos[d < CLOSE ? 0 : d < NEAR ? 1 : 2];
        m.geometry = g;
        const blades = Math.min(k * k, Math.ceil(k * k * Math.min(1, api.maxShare(d, Math.min(dFar, R)) * 1.35)) + 4);
        g.instanceCount = Math.ceil(blades / BATCH);
        sent += blades;
      }
      api.sent = sent;
      timer?.poll();
    },
    setPushers(list) {
      const P = shared.uPush.value;
      for (let i = 0; i < 5; i++) { const p = list[i]; if (p) P[i].set(p.x, p.y, p.z, p.r); else P[i].set(0, -1e5, 0, 0); }
    },
  };
  return api;
}
