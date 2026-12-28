import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { MAP_SIZE, CELL, N, FAR_SIZE, FAR_CELL } from './terrain.js';
import { LAYER, LAYER_COUNT, LAYER_TILE } from './textures.js';
import { EARTH_GLSL } from './earth.js';
import { TRI_GLSL } from './materials.js';
import { SHADOW_LAYER } from '../render/cascadeShadow.js';
import { ROCK_LIGHT, ROCK_DARK } from './rocks.js';
import { PAT, PAT_PERIOD, ppf, pp, ORIGIN } from './origin.js';
import { makeSimplex2D, fbm } from './noise.js';
import { cloudDFGTexture, CLOUD_DFG_GLSL, lightsFragmentBeginDFG } from './clouds.js';
import { setLightMap } from '../render/gi.js';
import { SKYLINE, setSkylineLand, prepareSkylineLand, applySkylineLand } from '../render/skyline.js';
import { slices } from './slices.js';
import { REFLECT, SSR_GLSL } from '../render/reflect.js';
import { SHADOWS } from '../render/quality.js';
import { SOIL, SOIL_GLSL } from '../render/soilMap.js';
import { WHEEL_SHADE, WHEEL_SHADE_GLSL } from '../render/wheelShade.js';
import { WAKE, WAKE_LAND } from './wake.js';
import { overGLSL } from './region/overlay.js';
import { STREET, STREET_GLSL } from './region/streetLight.js';
import { SOIL_POOL, SOIL_FRAG_PARS, SOIL_WEIGHTS, SOIL_SURFACE, SOIL_WATER } from './soilLook.js';
import DFG_SRC from 'three/src/renderers/shaders/DFGLUTData.js?raw';

const P = 32, MAX_CAST = 512, LAND_PUSH = 0.3;
const RUT_CELLS = [32, 16, 8, 2], RUT_FAR = [6.5, 13, 26];
const LEVELS = 10;
const HALF = MAP_SIZE / 2, NN = N + 1;
const FAR_HALF = FAR_SIZE / 2, FN = FAR_SIZE / FAR_CELL + 1;

const NORMAL_FRAG = `
precision highp float;
uniform highp sampler2D tH, tTrail;
uniform float uN, uCell, uHasTrail;
varying vec2 vUv;
float h(ivec2 g) { g = clamp(g, ivec2(0), ivec2(int(uN) - 1)); return texelFetch(tH, ivec2(g.y, g.x), 0).r; }
void main() {
  ivec2 g = ivec2(floor(vUv * uN));
  float dx = h(g + ivec2(1, 0)) - h(g - ivec2(1, 0));
  float dz = h(g + ivec2(0, 1)) - h(g - ivec2(0, 1));
  vec3 n = normalize(vec3(-dx, 2.0 * uCell, -dz));
  float h0 = h(g), vis = 0.0;
  for (int d = 0; d < 8; d++) {
    float a = float(d) * 0.785398 + 0.39;
    vec2 dir = vec2(cos(a), sin(a));
    float mx = 0.0, r = 1.0;
    for (int s = 0; s < 10; s++) {
      mx = max(mx, (h(g + ivec2(round(dir * r))) - h0) / (r * uCell));
      r *= 1.6;
    }
    vis += 1.0 - mx * inversesqrt(1.0 + mx * mx);
  }
  float trail = uHasTrail > 0.5 ? texelFetch(tTrail, ivec2(g.y, g.x), 0).r : 1.0;
  gl_FragColor = vec4(n.x * 0.5 + 0.5, n.z * 0.5 + 0.5, vis / 8.0, trail);
}`;

const LAND_PARS = `attribute vec4 aPatch;
uniform highp sampler2D tHeight;
uniform highp sampler2DArray tFarHeight;
uniform vec2 uMorph[${LEVELS}];
uniform vec2 uCamXZ;
uniform vec4 uMap, uFar;
float tHgtNear(vec2 xz) {
  ivec2 g = ivec2(round((xz + uMap.x) / uMap.y));
  g = clamp(g, ivec2(0), ivec2(int(uMap.z) - 1));
  return texelFetch(tHeight, ivec2(g.y, g.x), 0).r;
}
vec4 tFar4(vec2 xz) {
  vec2 f = clamp((xz + uFar.x) / uFar.y, vec2(0.0), vec2(uFar.z - 1.001));
  ivec2 i = ivec2(floor(f)); vec2 t = f - vec2(i);
  vec4 a = texelFetch(tFarHeight, ivec3(i.y, i.x, 0), 0), b = texelFetch(tFarHeight, ivec3(i.y, i.x + 1, 0), 0);
  vec4 c = texelFetch(tFarHeight, ivec3(i.y + 1, i.x, 0), 0), d = texelFetch(tFarHeight, ivec3(i.y + 1, i.x + 1, 0), 0);
  return mix(mix(a, b, t.x), mix(c, d, t.x), t.y);
}
float tHgtFar(vec2 xz) { return tFar4(xz).r; }
float tHgt(vec2 xz) { return max(abs(xz.x), abs(xz.y)) <= uMap.x + 0.01 ? tHgtNear(xz) : tHgtFar(xz); }`;
const LAND_AT = `vec2 gIdx = position.xz;
float stp = aPatch.z;
vec2 wxz = aPatch.xy + gIdx * stp;
vec2 mm = uMorph[min(int(aPatch.w), ${LEVELS - 1})];
float morphK = clamp((distance(wxz, uCamXZ) - mm.x) * mm.y, 0.0, 1.0);
vec2 frac2 = fract(gIdx * 0.5) * 2.0;
vec2 txz = aPatch.xy + (gIdx - frac2) * stp;
float h0 = tHgt(wxz);
float h1 = (frac2.x + frac2.y) > 0.0 ? tHgt(txz) : h0;
vec3 transformed = vec3(mix(wxz, txz, morphK), mix(h0, h1, morphK)).xzy;
`;

const RUT_PARS = `
uniform vec2 uRutMorph[3];
uniform vec2 uPat;
uniform float uWet;
uniform sampler2D tNrm, tSplat;
uniform highp sampler2DArray tGround;
${SOIL_POOL}${WAKE_LAND}
float poolTop(vec2 xz, vec4 t) {
  float l = poolOf(t);
  if (l < -0.25) return -1e4;
  vec2 f = xz + uMap.x, g = min(floor(f), vec2(uMap.w - 1.0)), u = f - g;
  ivec2 i = ivec2(g.yx) * 2;
  float a = texelFetch(tHeight, i, 0).r, b = texelFetch(tHeight, i + ivec2(0, 2), 0).r, c = texelFetch(tHeight, i + ivec2(2, 0), 0).r, d = texelFetch(tHeight, i + ivec2(2), 0).r;
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) + l;
}
float tFlat(vec2 xz) {
  vec2 f = (xz + uMap.x) / uMap.y, g = min(floor(f), vec2(uMap.z - 2.0)), t = f - g;
  ivec2 i = ivec2(g.yx);
  if (t.x + t.y <= 1.0) { float h = texelFetch(tHeight, i, 0).r; return h + (texelFetch(tHeight, i + ivec2(0, 1), 0).r - h) * t.x + (texelFetch(tHeight, i + ivec2(1, 0), 0).r - h) * t.y; }
  float h = texelFetch(tHeight, i + ivec2(1, 1), 0).r;
  return h + (texelFetch(tHeight, i + ivec2(1, 0), 0).r - h) * (1.0 - t.x) + (texelFetch(tHeight, i + ivec2(0, 1), 0).r - h) * (1.0 - t.y);
}
float farDip(vec2 xz) { vec2 d = abs(xz - uSoilC.xy); return uSoilC.z > 0.5 && max(d.x, d.y) < 230.0 ? soilFar(xz + uPat).r * (1.0 - smoothstep(180.0, 230.0, max(d.x, d.y))) : 0.0; }
float rutY(float lod, vec2 xz, float level) { return tFlat(xz) + (lod < 1.5 ? max(soilNear(xz + uPat).r, level) : lod < 2.5 ? max(soilMid(xz + uPat).r, level) : farDip(xz)); }
`;
const RUT_AT = `
if (aPatch.w < 3.5) transformed.y += farDip(transformed.xz);
if (aPatch.w > 15.5) {
  float lod = aPatch.w - 16.0, cells = floor(1.0 / aPatch.z + 0.5);
  vec2 rm = uRutMorph[int(lod + 0.5)], even = position.xz - frac2, w1 = aPatch.xy + even * aPatch.z;
  float k = clamp((distance(wxz, uCamXZ) - rm.x) * rm.y, 0.0, 1.0);
  vec2 at01 = ((wxz + uMap.x) / uMap.y + 0.5) / uMap.z;
  float level = tableOf(mireTap(wxz), textureLod(tNrm, at01, 0.0).rg * 2.0 - 1.0, textureLod(tSplat, at01, 0.0).g, lod < 1.5 ? soilSkin(wxz + uPat).b : 0.0);
  vec2 lip = step(cells - 0.5, position.xz) - step(position.xz, vec2(0.5));
  transformed = vec3(mix(wxz, w1, k) + lip * 0.008, mix(rutY(lod, wxz, level), rutY(lod + 1.0, w1, level), k) - 0.002 * max(abs(lip.x), abs(lip.y))).xzy;
}
if (max(abs(transformed.x), abs(transformed.z)) < uMap.x - 1.0 && (aPatch.w > 15.5 || aPatch.w < 4.5)) {
  vec4 wt = mireTap(transformed.xz);
  if (wt.r > 0.05) transformed.y = max(transformed.y, poolTop(transformed.xz, wt) + wakeCell(transformed.xz).r);
}
`;

function bakeNormalTexture(renderer, heightTex, n, cell, trailTex = null) {
  const rt = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  rt.texture.anisotropy = 4;
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: NORMAL_FRAG, depthTest: false, depthWrite: false,
    uniforms: { tH: { value: heightTex }, tTrail: { value: trailTex }, uHasTrail: { value: trailTex ? 1 : 0 }, uN: { value: n }, uCell: { value: cell } },
  });
  const q = new FullScreenQuad(mat), prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt); q.render(renderer); renderer.setRenderTarget(prev);
  mat.dispose(); q.dispose();
  rt.texture.userData.rt = rt;
  return rt.texture;
}

function floatTex(data, n) {
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

function groundTex(ground, land, mire, pave, n, over) {
  const parts = over ? [ground, land, mire, pave, over] : [ground, land, mire, pave], data = new Uint8Array(n * n * 4 * parts.length);
  parts.forEach((a, k) => a && data.set(a, n * n * 4 * k));
  const t = new THREE.DataArrayTexture(data, n, n, parts.length);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
function rgbaTex(data, n, mips) {
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.generateMipmaps = mips;
  t.needsUpdate = true;
  return t;
}

function windowTextureSteps(renderer, terrain, win, floatLinear, next) {
  return [
    () => {
      const hTex = next.hTex = floatTex(terrain.heights, NN);
      if (floatLinear) { hTex.magFilter = THREE.LinearFilter; hTex.minFilter = THREE.LinearFilter; }
      renderer.initTexture(hTex);
    },
    () => {
      const trailTex = new THREE.DataTexture(win.trailByte, NN, NN, THREE.RedFormat, THREE.UnsignedByteType);
      trailTex.unpackAlignment = 1;
      trailTex.needsUpdate = true;
      next.nTex = bakeNormalTexture(renderer, next.hTex, NN, CELL, trailTex);
      trailTex.dispose();
    },
    () => { next.splat = rgbaTex(win.splat, NN, true); renderer.initTexture(next.splat); },
    () => {
      next.groundTex = groundTex(win.groundData, win.landData, win.mire, win.pave, win.groundN, win.over); renderer.initTexture(next.groundTex);
    },
  ];
}

function groundMaterials(uniforms, now, over = false) {
  const onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, REFLECT);
    sh.vertexShader = sh.vertexShader
      .replace('#include <normal_pars_vertex>', '').replace('#include <normal_vertex>', '')
      .replace('#include <common>', `#include <common>
${LAND_PARS}
${SOIL_GLSL}${RUT_PARS}
varying vec3 vWPos;
varying vec3 vFarN;
varying vec3 vFarLand;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', `
${LAND_AT}${RUT_AT}vWPos = transformed;
vFarN = vec3(0.0, 1.0, 0.0);
vFarLand = vec3(0.5, 0.0, 0.0);
if (max(abs(transformed.x), abs(transformed.z)) > uMap.x - 48.0) {
  float e = uFar.y;
  vec2 q = transformed.xz;
  vFarN = vec3(tHgtFar(q - vec2(e, 0.0)) - tHgtFar(q + vec2(e, 0.0)), 2.0 * e, tHgtFar(q - vec2(0.0, e)) - tHgtFar(q + vec2(0.0, e)));
  vFarLand = tFar4(q).gba;
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_pars_fragment>', '#define vNormal viewMatrix[ 1 ].xyz')
      .replace('#include <lights_fragment_begin>', lightsFragmentBeginDFG())
      .replace('#include <common>', `#include <common>
${CLOUD_DFG_GLSL}
precision highp sampler2DArray;
uniform highp sampler2DArray tFarHeight;
#define SKYLINE_TEX tFarHeight
uniform sampler2D tNrm, tSplat, tNoise;
uniform highp sampler2DArray tGround;
uniform sampler2DArray tAlb, tLNrm;
uniform vec4 uMap, uFar;
uniform float uTile[${LAYER_COUNT}];
uniform float uFine[${LAYER_COUNT}];
uniform vec2 uEdge;
uniform vec3 uRockLines;
uniform vec3 uAvg[${LAYER_COUNT}];
uniform float uDetail, uWet, uSnow, uDipOff;
uniform vec2 uPat;
uniform vec2 uStoneR;
uniform vec4 uStoneK;
varying vec3 vWPos;
varying vec3 vFarN;
varying vec3 vFarLand;
${SOIL_GLSL}${SOIL_POOL}${SOIL_FRAG_PARS}${WHEEL_SHADE_GLSL}
float gRough; float gAO; float gCav; vec3 gN; float gWet; float gPud = 0.0; float gPomSh = 1.0; float gPomAO = 1.0;
#if defined(SSR) && NUM_SPOT_LIGHT_MAPS == 0
#define SSR_STEPS 20
${SSR_GLSL}
#endif
vec2 gDx, gDy;
vec3 gDpx, gDpy;
float gVar;
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
const vec2 SUN_SIDE = vec2(0.41, -0.91);
float gSteep = 0.0; vec2 gSide, gSideX, gSideY, gFall;
void layerAt(float l, vec2 xz, bool two, out vec4 alb, out vec4 nrm) {
  float t = uTile[int(l)];
  vec2 uv = xz * t, dx = gDx * t, dy = gDy * t;
  float k = gVar * 7.0, i = floor(k), f = fract(k);
  float b = uDetail > 0.5 ? smoothstep(0.3, 0.7, f) : 0.0;
  vec2 oa = uDetail > 0.5 ? sin(vec2(3.0, 7.0) * i) : vec2(0.0), ob = sin(vec2(3.0, 7.0) * (i + 1.0));
  if (!two) { if (b > 0.5) oa = ob; b = 0.0; }
  if (b < 0.999) { alb = textureGrad(tAlb, vec3(uv + oa, l), dx, dy); nrm = textureGrad(tLNrm, vec3(uv + oa, l), dx, dy); }
  if (b > 0.001) {
    vec4 a2 = textureGrad(tAlb, vec3(uv + ob, l), dx, dy), n2 = textureGrad(tLNrm, vec3(uv + ob, l), dx, dy);
    if (b >= 0.999) { alb = a2; nrm = n2; }
    else {
      b = clamp(b + (a2.a - alb.a) * b * (1.0 - b) * 3.0, 0.0, 1.0);
      alb = mix(alb, a2, b); nrm = mix(nrm, n2, b);
    }
  }
  if (uDetail < 0.5) return;
  float fine = uFine[int(l)], mag = log2(max(t * float(textureSize(tAlb, 0).x) * sqrt(length(gDx) * length(gDy)), 1e-4));
  if (gSteep > 0.0) {
    vec3 q = vec3(uv + (fract(k) > 0.5 ? ob : oa), l);
    alb.rgb = mix(alb.rgb, textureLod(tAlb, q, max(mag, 0.0) + 2.0).rgb, gSteep);
    nrm = mix(nrm, textureLod(tLNrm, q, max(mag, 0.0) + 2.0), gSteep);
  }
  bool side = gSteep > 0.5;
  vec2 fq = (side ? gSide : xz) * t, fx = (side ? gSideX : gDx) * t, fy = (side ? gSideY : gDy) * t;
  mat2 turn = side ? mat2(-gFall.y, gFall.x, gFall.x, gFall.y) : mat2(1.0);
  float k1 = fine > 1.5 ? smoothstep(0.7, -1.3, mag) : 0.0, k2 = smoothstep(0.7, -1.3, mag + log2(fine));
  if (k1 > 0.01) {
    vec3 q = vec3(fq * fine + 0.37, l);
    vec4 a2 = textureGrad(tAlb, q, fx * fine, fy * fine), n2 = textureGrad(tLNrm, q, fx * fine, fy * fine);
    alb.rgb *= mix(vec3(1.0), clamp(a2.rgb / uAvg[int(l)], 0.35, 2.0), 0.7 * k1);
    nrm.xy += turn * (n2.xy - 0.5) * k1;
    nrm.a *= mix(1.0, n2.a, 0.7 * k1);
  }
  if (k2 > 0.01) {
    float f = fine * 4.0;
    vec3 q = vec3(fq.yx * f + 0.19, l);
    vec4 a2 = textureGrad(tAlb, q, fx.yx * f, fy.yx * f), n2 = textureGrad(tLNrm, q, fx.yx * f, fy.yx * f);
    alb.rgb *= mix(vec3(1.0), clamp(a2.rgb / uAvg[int(l)], 0.45, 1.7), 0.45 * k2);
    nrm.xy += turn * (n2.yx - 0.5) * 0.8 * k2;
    nrm.a *= mix(1.0, n2.a, 0.6 * k2);
  }
}
vec4 gPomO; float gPomB;
float gPomLod;
#define POM_RISE 0.4
const float RELIEF[7] = float[7]( 0.008, 0.008, 0.0, 0.025, 0.013, 0.03, 0.009 );
float reliefOf(float l) { int i = int(l + 0.5); return i > 6 ? 0.02 : clamp(RELIEF[i] / uTile[i], 0.035, 0.12); }
float pomH(float l, float t, vec2 xz) {
  vec2 uv = xz * t;
  float a = gPomB < 0.999 ? textureLod(tAlb, vec3(uv + gPomO.xy, l), gPomLod).a : 0.0;
  if (gPomB > 0.001) a = mix(a, textureLod(tAlb, vec3(uv + gPomO.zw, l), gPomLod).a, gPomB);
  return 1.0 - a;
}
vec2 pomAt(float l, vec2 xz, vec3 V, vec3 n, float depth, float dist, out float hitD) {
  float t = uTile[int(l)];
  gPomLod = floor(1.0 + max(log2(t * float(textureSize(tAlb, 0).x) * sqrt(length(gDx) * length(gDy))), 0.0) + 0.5);
  float k = gVar * 7.0, i = floor(k);
  gPomO = uDetail > 0.5 ? vec4(sin(vec2(3.0, 7.0) * i), sin(vec2(3.0, 7.0) * (i + 1.0))) : vec4(0.0);
  gPomB = uDetail > 0.5 ? smoothstep(0.3, 0.7, fract(k)) : 0.0;
  vec2 whole = V.xz / max(-dot(V, n), 0.33) * depth;
  float steps = ceil(float(POM_STEPS) * mix(mix(2.0, 1.0, smoothstep(0.15, 0.55, -dot(V, n))), 0.75, smoothstep(5.0, 16.0, dist)));
  vec2 top = xz - whole * POM_RISE;
  float lo = 0.0, gLo = pomH(l, t, top), hi = 1.0, gHi = -1e-3;
  hitD = 0.0;
  if (gLo <= 0.0) return top;
  for (int s = 1; s <= 2 * POM_STEPS; s++) {
    float d = min(float(s) / steps, 1.0), g = pomH(l, t, top + whole * d) - d;
    if (g <= 0.0 || d >= 1.0) { hi = d; gHi = min(g, -1e-4); break; }
    lo = d; gLo = g;
  }
  for (int s = 0; s < POM_REFINE; s++) {
    float d = mix(lo, hi, gLo / (gLo - gHi)), g = pomH(l, t, top + whole * d) - d;
    if (g > 0.0) { lo = d; gLo = g; gHi *= 0.5; } else { hi = d; gHi = min(g, -1e-4); gLo *= 0.5; }
  }
  hitD = mix(lo, hi, gLo / (gLo - gHi));
  return top + whole * hitD;
}
float pomShadow(float l, vec2 xz, float hitD, vec3 Lw, vec3 n, float depth) {
  float ln = dot(Lw, n);
  if (ln < 0.05 || hitD <= 0.0) return 1.0;
  float t = uTile[int(l)];
  vec2 dir = Lw.xz / max(ln, 0.2) * depth;
  float sh = 0.0;
  for (int s = 1; s <= POM_SHADOW; s++) {
    float f = float(s) / float(POM_SHADOW) * hitD;
    float dS = pomH(l, t, xz + dir * f);
    sh = max(sh, (hitD - f - dS) * 6.0);
  }
  return 1.0 - clamp(sh, 0.0, 1.0) * 0.85;
}
vec3 onPlanar(vec2 tn, vec3 n0) {
  float tz = sqrt(max(1.0 - dot(tn, tn), 0.0));
  return normalize(vec3(tn.x + n0.x, tz * n0.y, tn.y + n0.z));
}
${TRI_GLSL}vec3 rockTone(float k, float t);
vec3 tintOf(float l, float lush, vec4 nzP, float mac2, float kind, float kScree, float litter) {
  if (l < 0.5) {
    vec3 g = lush < 0.5 ? mix(vec3(0.17, 0.145, 0.08), vec3(0.082, 0.098, 0.038), lush * 2.0) : mix(vec3(0.082, 0.098, 0.038), vec3(0.052, 0.068, 0.028), lush * 2.0 - 1.0);
    g = mix(g, vec3(0.062, 0.082, 0.036), smoothstep(0.62, 0.72, nzP.r) * 0.55);
    g = mix(g, vec3(0.19, 0.162, 0.1), smoothstep(0.64, 0.76, nzP.g) * smoothstep(0.55, 0.25, lush) * 0.7);
    return g / vec3(0.092, 0.098, 0.04);
  }
  if (l < 3.5 || l > 5.5) return mix(vec3(1.04, 0.99, 0.92), vec3(0.93, 0.96, 1.0), mac2) * (1.08 - 0.22 * lush) * (l > 2.5 && l < 3.5 ? 0.95 : 1.0);
  if (l < 4.5) return mix(vec3(1.0), rockTone(kind, 0.55) / max(uAvg[4], vec3(0.02)), kScree * 0.75);
  return mix(vec3(1.0), vec3(0.75, 0.95, 0.6), smoothstep(0.55, 0.85, lush + (nzP.b - 0.5) * 0.5) * 0.6)
    * mix(vec3(1.0), vec3(1.15, 0.98, 0.78), step(0.25, litter));
}
vec4 kindW(float k) { return max(1.0 - abs(vec4(clamp(k, 0.0, 1.0) * 3.0) - vec4(0.0, 1.0, 2.0, 3.0)), 0.0); }
const mat4x3 ROCK_L = mat4x3(${ROCK_LIGHT.flat().join(', ')});
const mat4x3 ROCK_D = mat4x3(${ROCK_DARK.flat().join(', ')});
vec3 rockTone(float k, float t) { vec4 w = kindW(k); return mix(ROCK_D * w, ROCK_L * w, t); }
const mat4 BEDS = mat4(2.2, 0.55, 0.45, 2.60560, 4.5, 0.25, 0.25, 3.48299, 0.9, 0.9, 0.75, 1.79649, 0.55, 0.5, 0.35, 0.90062);
vec4 bedOf(float k) { return BEDS * kindW(k); }
#ifndef NO_ROCK
#define ROCK_DEEP 0.36
#define ROCK_RISE 0.24
float gRockSh = 1.0, gRockAO = 1.0, gRockSteep = 0.0; vec3 gRockN, gFace;
float rockHole(vec2 a, vec2 b, vec2 lod) {
  return 0.86 * smoothstep(0.62, 0.14, textureLod(tAlb, vec3(a, ${LAYER.cliff}.0), lod.x).a) + 0.14 * smoothstep(0.6, 0.2, textureLod(tAlb, vec3(b, ${LAYER.rock}.0), lod.y).a);
}
float rockDeep(vec3 p, vec3 o, vec3 w, vec2 lod) {
  float tc = uTile[${LAYER.cliff}], tr = uTile[${LAYER.rock}], d = 0.0, ws = 0.0;
  if (w.x > 0.06) { vec2 s = vec2(-gSA.y, gSA.x); d += w.x * rockHole(vec2(dot(p.xz + o.xz, s), p.y + o.y) * tc, vec2(dot(p.xz, s), p.y) * tr, lod); ws += w.x; }
  if (w.y > 0.06) { d += w.y * rockHole((p.xz + o.xz) * tc, p.xz * tr, lod); ws += w.y; }
  if (w.z > 0.06) { vec2 s = vec2(-gSB.y, gSB.x); d += w.z * rockHole(vec2(dot(p.xz + o.xz, s), p.y + o.y) * triTurned(tc), vec2(dot(p.xz, s), p.y) * triTurned(tr), lod); ws += w.z; }
  return d / ws;
}
vec3 rockRelief(vec3 p, vec3 o, vec3 w, vec3 n0, vec3 V, vec3 L, float k) {
  float px = sqrt(length(gDpx) * length(gDpy)) * float(textureSize(tAlb, 0).x), nv = -dot(V, n0), deep = ROCK_DEEP * k;
  vec2 lod = max(log2(px * vec2(uTile[${LAYER.cliff}], uTile[${LAYER.rock}])) + 0.7, vec2(2.7, 2.4));
  vec3 whole = V * (deep / max(nv, 0.24)), top = p - whole * ROCK_RISE;
  float st = 1.0 / mix(16.0, 9.0, smoothstep(0.25, 0.7, nv)), lo = 0.0, gLo = rockDeep(top, o, w, lod), hi = 1.0, gHi = -1e-3;
  for (int i = 1; i <= 16; i++) {
    float d = min(float(i) * st, 1.0), g = rockDeep(top + whole * d, o, w, lod) - d;
    if (g <= 0.0 || d >= 1.0) { hi = d; gHi = min(g, -1e-4); break; }
    lo = d; gLo = g;
  }
  for (int i = 0; i < 3; i++) {
    float d = mix(lo, hi, gLo / (gLo - gHi)), g = rockDeep(top + whole * d, o, w, lod) - d;
    if (g > 0.0) { lo = d; gLo = g; gHi *= 0.5; } else { hi = d; gHi = min(g, -1e-4); gLo *= 0.5; }
  }
  float hit = mix(lo, hi, gLo / (gLo - gHi)), ln = dot(L, n0);
  vec3 q = top + whole * hit;
  gRockAO = 1.0 - 0.5 * k * smoothstep(0.25, 0.85, hit);
  vec3 t1 = normalize(cross(n0, vec3(0.31, 0.2, 0.93))), t2 = cross(n0, t1);
  vec2 g = (vec2(rockDeep(q + t1 * 0.035, o, w, lod), rockDeep(q + t2 * 0.035, o, w, lod)) - hit) * deep / 0.035;
  gRockSteep = smoothstep(0.55, 1.3, length(g));
  gRockN = normalize(n0 + t1 * g.x + t2 * g.y);
  float vn = min(dot(V, gRockN), -0.15);
  gDpx -= V * (dot(gDpx, gRockN) / vn); gDpy -= V * (dot(gDpy, gRockN) / vn);
  if (ln > 0.05) {
    vec3 up = L * (deep / max(ln, 0.2));
    float sh = 0.0;
    for (int i = 1; i <= 5; i++) { float f = float(i) / 5.0 * hit; sh = max(sh, (hit - f - rockDeep(q + up * f, o, w, lod)) * 6.0); }
    gRockSh = 1.0 - clamp(sh, 0.0, 1.0) * 0.85 * k;
  }
  return q;
}
void rockAt(vec3 p, vec3 n0, vec2 broad, vec3 V, vec3 L, float relief, float dist, float nk, float kind, float lush, float sY, float sF,
            out vec3 col, out vec3 nW, out float h, out float cav, out float rough, out float moss) {
  vec3 w = triBroad(gFace, broad + gFace.xz * 1.2, 1.35, 8.0);
  vec4 blot = textureGrad(tNoise, (p.xz + p.y * 0.7) / ${ppf(19)}, gDx / ${ppf(19)}, gDy / ${ppf(19)});
  vec4 lh = textureGrad(tNoise, p.xz / ${ppf(2.3)} + p.y * 0.31, gDx / ${ppf(2.3)}, gDy / ${ppf(2.3)});
  float steep = smoothstep(0.92, 0.6, n0.y), t = uTile[${LAYER.cliff}];
  float gk = texture2D(tNoise, p.xz / ${ppf(79)} + 0.17).a * 4.0, gi = floor(gk), gb = smoothstep(0.4, 0.6, fract(gk));
  if (dist > 140.0) gb = step(0.5, gb);
  gRockN = n0;
  vec3 dpx = gDpx, dpy = gDpy;
  if (relief > 0.01) p = rockRelief(p, sin(vec3(3.0, 5.0, 7.0) * (gi + step(0.5, gb))) * 9.0, w, n0, V, L, relief);
  vec3 ddx = gDpx, ddy = gDpy;
  gDpx *= 1.0 + 5.0 * gRockSteep; gDpy *= 1.0 + 5.0 * gRockSteep;
  float wide = mix(0.3, 1.0, smoothstep(12.0, 45.0, dist));
  vec4 ma = vec4(0.0), mm = vec4(0.0); vec3 cN = n0;
  if (gb < 0.999) triAt(${LAYER.cliff}.0, t, p + sin(vec3(3.0, 5.0, 7.0) * gi) * 9.0, n0, w, nk, ma, mm, cN);
  if (gb > 0.001) {
    vec4 mb, mn; vec3 bN;
    triAt(${LAYER.cliff}.0, t, p + sin(vec3(3.0, 5.0, 7.0) * (gi + 1.0)) * 9.0, n0, w, nk, mb, mn, bN);
    if (gb >= 0.999) { ma = mb; mm = mn; cN = bN; }
    else {
      float k = clamp(gb + (mb.a - ma.a) * gb * (1.0 - gb) * 4.0, 0.0, 1.0);
      ma = mix(ma, mb, k); mm = mix(mm, mn, k); cN = normalize(mix(cN, bN, k));
    }
  }
  vec4 ga, gm; vec3 gN;
  triAt(${LAYER.crag}.0, uTile[${LAYER.crag}] * 4.0, p, n0, w, 0.9, ga, gm, gN);
  nW = normalize(cN + (gN - n0) * 1.5 * wide); h = clamp(ma.a * 0.7 + ga.a * 0.3, 0.0, 1.0); cav = mm.a * mix(1.0, gm.a, 0.7 * wide);
  vec3 ph = ma.rgb / uAvg[${LAYER.cliff}] * mix(vec3(1.0), clamp(ga.rgb / uAvg[${LAYER.crag}], 0.15, 2.0), wide);
  ph = pow(max(ph, vec3(0.02)), vec3(mix(0.9, 1.3, smoothstep(30.0, 160.0, dist))));
  vec4 bed = bedOf(kind);
  float face = smoothstep(mix(0.45, 0.95, uRockLines.z), mix(0.2, 0.6, uRockLines.z), n0.y) * smoothstep(0.0, 0.3, uRockLines.z) * (1.0 - smoothstep(0.3, 0.7, sF));
  float bi = floor(sY), bf = fract(sY), hb = hash11(bi), hN = hash11(bi + 1.0);
  float tb = smoothstep(0.75, 1.0, bf + (h - 0.5) * 0.25), bell = 4.0 * tb * (1.0 - tb), dr = (hN - hb) * bed.y * bell * face;
  col = rockTone(kind, clamp(0.4 + (blot.g - 0.5) * 0.8 + (hb - 0.5) * bed.z * face * 0.7, 0.0, 1.0)) * 0.92 * mix(vec3(lum(ph)), ph, 0.75);
  col *= 1.0 - 0.8 * max(dr, 0.0);
  nW = normalize(nW + vec3(0.0, 1.0, 0.0) * -dr * 1.6 * nk);
  if (w.y > 0.03 && uRockLines.x + uRockLines.y > 0.01) {
    vec4 sa = textureGrad(tAlb, vec3(p.xz / ${ppf(12)}, ${LAYER.slabs}.0), gDx / ${ppf(12)}, gDy / ${ppf(12)}), sm = textureGrad(tLNrm, vec3(p.xz / ${ppf(12)}, ${LAYER.slabs}.0), gDx / ${ppf(12)}, gDy / ${ppf(12)});
    float ck = max(sa.b * uRockLines.y * 0.8, sa.g * uRockLines.x), jt = uRockLines.x * w.y;
    col *= (1.0 - 0.55 * ck * w.y) * (1.0 + (sa.r - 0.5) * 0.5 * jt);
    cav *= 1.0 - 0.5 * ck * w.y;
    nW = normalize(nW + vec3(sm.x * 2.0 - 1.0, 0.0, sm.y * 2.0 - 1.0) * jt * nk);
  }
  rough = mix(mm.b, 0.92, 0.3);
  float det = uDetail > 0.5 ? 1.0 - smoothstep(20.0, 55.0, dist) : 0.0;
  if (det > 0.0) {
    vec4 da, dm; vec3 dn;
    gDpx = ddx; gDpy = ddy;
    triAt(${LAYER.rock}.0, uTile[${LAYER.rock}], p, nW, relief > 0.01 ? triW(gRockN, 1.0, 8.0) : w, nk, da, dm, dn);
    vec3 dp = da.rgb / uAvg[${LAYER.rock}];
    col *= mix(vec3(1.0), clamp(mix(vec3(lum(dp)), dp, 0.6), 0.35, 1.9), det * 0.8);
    nW = normalize(mix(nW, dn, det * 0.7) + (gRockN - n0) * 0.5 * relief);
    h = mix(h, h * 0.6 + da.a * 0.4, det); cav = mix(cav, cav * dm.a, det);
  }
  gDpx = dpx; gDpy = dpy;
  float lich = smoothstep(0.5, 0.66, lh.r * 0.5 + lh.a * 0.4 + h * 0.12) * (kind < 0.333 ? mix(0.3, 0.45, kind * 3.0) : mix(0.45, 0.1, clamp((kind - 0.333) * 3.0, 0.0, 1.0)));
  vec3 lc = mix(vec3(0.36, 0.37, 0.32), vec3(0.27, 0.28, 0.17), smoothstep(0.45, 0.6, lh.g));
  lc = mix(lc, vec3(0.36, 0.2, 0.07), smoothstep(0.64, 0.72, lh.b) * 0.6 * step(0.2, kind));
  col = mix(col, lc * (0.6 + 0.8 * h), lich);
  vec3 hn = normalize(vec3(n0.x, 0.0, n0.z) + vec3(1e-4, 0.0, 0.0));
  float north = clamp(-dot(hn.xz, SUN_SIDE), 0.0, 1.0) * steep;
  vec4 mn = textureGrad(tNoise, p.xz / ${ppf(5.3)} + p.y * 0.07, gDx / ${ppf(5.3)}, gDy / ${ppf(5.3)});
  float drive = lush * 0.45 + north * 0.22 + smoothstep(0.35, 0.85, nW.y) * 0.6 + (1.0 - cav) * 0.35 + uWet * 0.15 + smoothstep(0.75, 1.0, kind) * 0.2 - 0.95;
  moss = smoothstep(-0.05, 0.3, drive + (mn.r - 0.5) * 0.7 + (blot.a - 0.5) * 0.5 + (h - 0.5) * 0.35);
  float turf = smoothstep(0.45, 0.62, gN.y * 0.55 + (blot.r - 0.5) * 0.55 + (mn.a - 0.5) * 0.4 + (0.5 - ga.a) * 0.35 + lush * 0.16) * smoothstep(0.45, 0.62, n0.y);
  col = mix(col, mix(vec3(0.17, 0.148, 0.075), vec3(0.085, 0.108, 0.04), clamp(lush * 1.1 + (mn.g - 0.5) * 0.6, 0.0, 1.0)) * (0.55 + 0.9 * h), turf * mix(0.55, 0.92, smoothstep(12.0, 60.0, dist)));
  moss = max(moss, turf);
  col = mix(col, mix(vec3(0.062, 0.08, 0.03), vec3(0.12, 0.128, 0.05), mn.g) * (0.7 + 0.6 * h) * (1.0 + 0.3 * uWet), moss * 0.92 * (1.0 - turf));
  rough = mix(rough, 0.97, moss);
  nW = normalize(mix(nW, n0, moss * 0.35));
}
#endif
#ifdef FAR_PIX
vec4 farTex(vec2 xz, float l) { return textureLod(tFarHeight, vec3((xz.yx + uFar.x + uFar.y * 0.5) / (uFar.z * uFar.y), l), 0.0); }
#endif
void farAt(vec3 p, float y, vec3 n0, vec4 F, float hollow, vec3 grass, float kind, vec4 m4, vec4 dz1, vec4 dz2, vec4 nzP, out vec3 col, out vec3 nW, out float rough, out float cav) {
  float t = uTile[${LAYER.alpine}], slope = 1.0 - n0.y;
  vec2 uv = p.xz * t, dx = gDx * t, dy = gDy * t;
  vec4 aA = textureGrad(tAlb, vec3(uv, ${LAYER.alpine}.0), dx, dy), aN = textureGrad(tLNrm, vec3(uv, ${LAYER.alpine}.0), dx, dy);
  float br = (dz1.r - 0.5) + (dz2.g - 0.5) * 0.7, high = smoothstep(240.0, 560.0, y);
  float wC = smoothstep(0.215, 0.255, slope + br * 0.16 - hollow * 0.12 + high * 0.03 + (aA.a - 0.5) * 0.05);
  float wS = smoothstep(0.14, 0.18, slope + br * 0.13 + hollow * 0.16 + high * 0.045 + (aA.a - 0.5) * 0.05) * (1.0 - wC);
  float wF = smoothstep(0.34, 0.5, F.b + br * 0.6 + (aA.a - 0.5) * 0.1) * (1.0 - wC * 0.75);
  wS *= 1.0 - wF;
  col = grass * pow(clamp(aA.rgb / uAvg[${LAYER.alpine}], 0.1, 3.0), vec3(1.15));
  vec2 tn = aN.xy; cav = aN.a; rough = aN.b;
  vec3 tone = rockTone(kind, clamp(0.5 + (m4.r - 0.5) * 0.9, 0.0, 1.0));
  if (wS > 0.01) {
    vec4 b = textureGrad(tAlb, vec3(uv, ${LAYER.scree}.0), dx, dy), bn = textureGrad(tLNrm, vec3(uv, ${LAYER.scree}.0), dx, dy);
    float k = smoothstep(0.0, 1.0, clamp(wS * 1.3 + (b.a - 0.5) * 0.5 * step(0.02, wS) - 0.12, 0.0, 1.0));
    col = mix(col, tone * 1.08 * pow(clamp(b.rgb / uAvg[${LAYER.scree}], 0.1, 3.0), vec3(1.2)), k); tn = mix(tn, bn.xy, k); cav = mix(cav, bn.a, k);
  }
  if (wF > 0.01) {
    vec4 b = textureGrad(tAlb, vec3(uv, ${LAYER.canopy}.0), dx, dy), bn = textureGrad(tLNrm, vec3(uv, ${LAYER.canopy}.0), dx, dy);
    float k = smoothstep(0.0, 1.0, clamp(wF * 1.3 + (b.a - 0.5) * 0.6 - 0.12, 0.0, 1.0));
    col = mix(col, b.rgb * mix(vec3(0.95, 0.92, 0.95), vec3(1.5, 1.3, 1.0), smoothstep(0.35, 0.7, nzP.g)), k); tn = mix(tn, bn.xy, k); cav = mix(cav, bn.a, k); rough = mix(rough, 0.97, k);
  }
  nW = onPlanar(tn * 2.0 - 1.0, n0);
  if (wC > 0.01) {
    vec3 w = triW(n0, 3.0, 8.0);
    vec4 b, bn; vec3 cn;
    triAt(${LAYER.crag}.0, uTile[${LAYER.crag}], p, n0, w, 1.0, b, bn, cn);
    float k = smoothstep(0.0, 1.0, clamp(wC * 1.4 + (b.a - 0.5) * 0.8 - 0.2, 0.0, 1.0));
    vec3 rc = tone * 0.86 * pow(clamp(b.rgb / uAvg[${LAYER.crag}], 0.05, 3.0), vec3(1.35));
    rc = mix(rc, grass * 0.8, smoothstep(0.8, 0.93, cn.y) * (1.0 - high) * 0.7);
    col = mix(col, rc, k); nW = normalize(mix(nW, cn, k)); cav = mix(cav, bn.a, k); rough = mix(rough, 0.92, k);
  }
  float snow = smoothstep(0.0, 40.0, y - uSnow - 60.0 + br * 120.0 + hollow * 420.0 - dot(n0.xz, SUN_SIDE) * 60.0 + (aA.a - 0.5) * 60.0) * smoothstep(0.32, 0.18, slope);
  col = mix(col, vec3(0.56, 0.59, 0.63), snow); nW = normalize(mix(nW, n0, snow * 0.5)); cav = mix(cav, 1.0, snow); rough = mix(rough, 0.7, snow);
}
#ifdef OVERLAY
${overGLSL(LAYER.tar)}${STREET_GLSL}#endif
${EARTH_GLSL}vec4 hash42(vec2 p) { vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
float stoneDensOf(vec4 nt, vec4 sp, vec4 gd, vec4 ld, out float big, out float rutQ) {
  float td = nt.a * 6.0, trail = sp.r;
  float verge = smoothstep(1.05, 1.5, td) * (1.0 - smoothstep(2.4, 3.2, td));
  float crown = trail * (1.0 - smoothstep(0.3, 0.45, td));
  float d = verge * 2.6 + crown * 1.4 + trail * 0.2 + ld.g * uStoneK.x + sp.b * (1.0 - sp.b) * uStoneK.y + sp.a * uStoneK.z + gd.b * sp.a * uStoneK.w;
  d *= (1.0 - sp.g) * (1.0 - 0.6 * gd.a * (1.0 - trail) * (1.0 - verge));
  big = min(0.6, 0.015 + ld.g * 0.2 + sp.b * 0.08 + (crown + verge) * 0.16);
  rutQ = trail * exp(-pow((td - 0.8) / 0.3, 2.0));
  return d;
}
float stoneDens(vec2 q, out float big, out float rutQ) {
  vec2 uvN = ((q + uMap.x) / uMap.y + 0.5) / uMap.z, uvD = (q + uMap.x + 0.5) / (uMap.w + 1.0);
  return stoneDensOf(textureLod(tNrm, uvN, 0.0), textureLod(tSplat, uvN, 0.0), textureLod(tGround, vec3(uvD, 0.0), 0.0), textureLod(tGround, vec3(uvD, 1.0), 0.0), big, rutQ);
}
void stoneCell(vec2 xz, float cs, vec2 rr, float cls, float fade, vec3 n0, float kind, vec3 sunW,
               inout float cov, inout vec3 sn, inout vec3 scol, inout float cav, inout float sh) {
  vec2 cell = floor(xz / cs), cc = (cell + 0.5) * cs, hc = mod(cell, ${PAT_PERIOD}.0 / cs);
  vec4 h = hash42(hc + cls * 71.3);
  float big, rq;
  float d = stoneDens(cc - uPat, big, rq);
  if (h.x >= d * (cls > 0.5 ? big : 1.0 - big) * (1.0 - rq) * cs * cs) return;
  vec4 h2 = hash42(hc * 1.7 + cls * 13.1 + 5.0);
  float r = mix(rr.x, rr.y, h.y * h.y);
  vec2 o = cc + (h.zw - 0.5) * (cs - 3.4 * r);
  vec2 ax = vec2(cos(h2.x * 6.2832), sin(h2.x * 6.2832));
  float asp = 0.65 + 0.35 * h2.y;
  vec2 dv = xz - o;
  float e = length(vec2(dot(dv, ax), dot(dv, vec2(-ax.y, ax.x)) / asp)) / r;
  vec2 gr = dv / max(dot(dv, dv), 1e-6) * e;
  float aa = abs(dot(gr, gDx)) + abs(dot(gr, gDy)) + 0.04;
  float k = (1.0 - smoothstep(1.0 - aa, 1.0 + aa, e)) * fade;
  vec3 n = normalize(n0 * 2.4 * sqrt(max(1.0 - e * e, 0.03)) + vec3(dv.x, 0.0, dv.y) / r * 0.8);
  vec3 col = mix(rockTone(kind, 0.1 + 0.6 * h2.z), vec3(0.2, 0.158, 0.115), 0.14 + 0.18 * h2.w) * (0.72 + 0.4 * fract(h2.z * 7.31));
  scol = mix(scol, col, k); sn = normalize(mix(sn, n, k)); cov = max(cov, k);
  float res = 1.0 - smoothstep(0.12, 0.35, aa);
  cav *= 1.0 - 0.25 * smoothstep(1.35, 1.0, e) * (1.0 - k) * fade * res;
  vec2 so = o - sunW.xz / max(sunW.y, 0.35) * 0.45 * r;
  vec2 ds = xz - so;
  float es = length(vec2(dot(ds, ax), dot(ds, vec2(-ax.y, ax.x)) / asp)) / r;
  sh *= 1.0 - 0.6 * (1.0 - smoothstep(1.0 - aa, 1.0 + aa, es)) * (1.0 - k) * fade * res * step(0.05, sunW.y);
}`)
      .replace('#include <map_fragment>', `
{
  vec3 pL = vWPos, p = vWPos + vec3(uPat.x, 0.0, uPat.y);
  float lodK = exp2(giLod);
  gDpx = dFdx(pL) * lodK; gDpy = dFdy(pL) * lodK;
  gDx = gDpx.xz; gDy = gDpy.xz;
  float dist = length(pL - cameraPosition);
  bool inMap = max(abs(pL.x), abs(pL.z)) < uMap.x;
  vec2 uvN = ((pL.xz + uMap.x) / uMap.y + 0.5) / uMap.z;
  vec4 nt = texture2D(tNrm, uvN);
  vec4 sp = texture2D(tSplat, uvN);
  vec2 uvD = (pL.xz + uMap.x + 0.5) / (uMap.w + 1.0);
  vec4 gd = texture(tGround, vec3(uvD, 0.0));
  vec4 ld = texture(tGround, vec3(uvD, 1.0));
  vec4 nz0 = texture2D(tNoise, p.xz / ${ppf(23)});
  vec4 nzP = texture2D(tNoise, p.xz / ${ppf(53)} + 0.61);
  vec4 m4 = texture2D(tNoise, p.xz / ${ppf(300)});
  float mac = m4.r;
  vec2 wq = m4.gb;
  float mac2 = texture2D(tNoise, p.xz / ${ppf(97)} + 0.3).g;
  vec3 nG = vec3(nt.r * 2.0 - 1.0, 0.0, nt.g * 2.0 - 1.0);
  nG.y = sqrt(max(0.0, 1.0 - nG.x * nG.x - nG.z * nG.z));
  float farK = 0.0; vec4 dz1, dz2, F; vec3 nFar;
  if (!inMap) {
    float edgeOut = max(abs(pL.x), abs(pL.z)) - uMap.x, hollow;
    #ifdef FAR_PIX
    float e = uFar.y;
    F = farTex(pL.xz, 0.0);
    nFar = normalize(vec3(farTex(pL.xz - vec2(e, 0.0), 0.0).r - farTex(pL.xz + vec2(e, 0.0), 0.0).r, 2.0 * e, farTex(pL.xz - vec2(0.0, e), 0.0).r - farTex(pL.xz + vec2(0.0, e), 0.0).r));
    hollow = farTex(pL.xz, 1.0).a - 0.5;
    #else
    F = vec4(p.y, vFarLand); nFar = normalize(vFarN); hollow = 0.0;
    #endif
    #ifdef NO_ROCK
    farK = smoothstep(80.0, 200.0, dist);
    #else
    farK = smoothstep(220.0, 480.0, dist);
    #endif
    dz1 = textureGrad(tNoise, p.xz / ${ppf(41)}, gDx / ${ppf(41)}, gDy / ${ppf(41)}); dz2 = textureGrad(tNoise, p.xz / ${ppf(13)} + 0.5, gDx / ${ppf(13)}, gDy / ${ppf(13)});
    float vistaK = smoothstep(5.0, 90.0, edgeOut + (mac2 - 0.5) * 90.0 * smoothstep(0.0, 30.0, edgeOut));
    nG = normalize(mix(nG, normalize(nFar + vec3(dz1.r - 0.5, 0.0, dz1.g - 0.5) * 0.3 * (1.0 - farK)), smoothstep(0.0, 12.0, edgeOut)));
    sp = mix(vec4(0.0, 0.0, sp.b, sp.a), vec4(0.0), vistaK);
    gd = mix(vec4(gd.rg, 0.0, gd.a), vec4(1.0 - 0.3 * F.b, F.b, 0.0, 1.0 - 0.55 * F.b), vistaK);
    ld = mix(ld, vec4(F.g, 0.0, 0.0, F.a), vistaK);
    nt.b = mix(nt.b, 1.0 - 0.5 * smoothstep(0.02, 0.35, hollow), vistaK);
    F.r = hollow;
  }
  float td = inMap ? nt.a * 6.0 : 6.0;
  float vis = nt.b;
  float kind = ld.a, lush = ld.r;
  gVar = nz0.a;
  vec4 bed = bedOf(kind);
  vec2 dip = vec2(0.035, -0.02);
  float sY = (p.y + (wq.x - 0.5) * 14.0 + dot(pL.xz, dip) + uDipOff) / bed.x;
  float sF = (abs(dFdx(sY)) + abs(dFdy(sY))) * lodK;
  vec3 nBase = nG;
  vec4 so = inMap ? soilShape(pL.xz, uPat) : vec4(0.0);
  float slope = 1.0 - nG.y;
  float tough = inMap ? 1.0 - mireTap(pL.xz).b : 1.0, broad = inMap ? 1.0 - sqrt(max(0.0, 1.0 - dot(textureLod(tNrm, uvN, 2.6).rg * 2.0 - 1.0, textureLod(tNrm, uvN, 2.6).rg * 2.0 - 1.0))) : slope;
  float wRock = max(sp.b, smoothstep(0.2, 0.4, mix(slope, broad, 0.45) + (mac2 - 0.5) * 0.08 + (nz0.g - 0.5) * 0.16)) * tough;
  if (dist < 90.0 && inMap && wRock < 1.0 && so.a < 0.01 && tough > 0.5 && poolOf(mireTap(pL.xz)) < -0.05) { vec3 gn = cross(gDpx, gDpy); wRock = max(wRock, smoothstep(0.38, 0.5, 1.0 - abs(gn.y) / max(length(gn), 1e-12)) * (1.0 - smoothstep(60.0, 90.0, dist))); }
  float wMud = sp.g, wTrail = sp.r, turf = smoothstep(0.08, 0.4, gd.a) * (1.0 - wTrail) * (1.0 - smoothstep(60.0, 110.0, dist));
  wRock *= 1.0 - 0.9 * turf;
  float wScree = ld.g * (1.0 - wTrail) * (1.0 - wMud) * (1.0 - 0.85 * turf);
  float wSand = max(sp.a, wScree), kScree = wScree / max(wSand, 1e-3);
  float rut = exp(-pow((td - 0.8) / 0.3, 2.0)) * wTrail;
  float verge = smoothstep(1.2, 2.3, td + (nz0.r - 0.5) * 0.8) * (1.0 - smoothstep(2.6, 3.2, td));
  float crown = smoothstep(0.5, 0.2, td) * smoothstep(0.05, 0.4, gd.a);
  float wDirt = wTrail * (1.0 - 0.8 * verge) * (1.0 - 0.85 * crown);
  float wSoil = wTrail * 0.8 * verge + smoothstep(0.17, 0.28, slope + (mac - 0.5) * 0.1) * 0.5 * (1.0 - wRock) * (1.0 - wTrail) * (1.0 - wScree) * (1.0 - 0.8 * turf);
  float wForest = gd.g * (1.0 - wTrail) * (1.0 - wMud);
${SOIL_WEIGHTS}  float wGrass = max(0.0, 1.0 - wDirt - wMud - wSand - wForest - wSoil - soClod);
  #define TINT(L) (tintOf(L, lush, nzP, mac2, kind, kScree, ld.b) * (L > 13.5 ? soHue : vec3(1.0)))
  float w1 = wGrass, l1 = 0.0, w2 = 0.0, l2 = 0.0;
  #define TOP2(W, L) if (W > w1) { w2 = w1; l2 = l1; w1 = W; l1 = L; } else if (W > w2) { w2 = W; l2 = L; }
  TOP2(wDirt, 1.0) TOP2(wMud, 3.0) TOP2(wSand, 4.0) TOP2(wForest, 5.0) TOP2(wSoil, 6.0) TOP2(soClod, ${LAYER.clods}.0)
  float nk = 1.0 - smoothstep(90.0, 320.0, dist);
  float wob = (textureGrad(tNoise, p.xz / ${ppf(9)}, gDx / ${ppf(9)}, gDy / ${ppf(9)}).b - 0.5) * uEdge.y;
  vec3 c; vec4 nn; float hgt = 0.5;
  vec3 nW = nG;
  if (farK >= 1.0) { c = vec3(0.0); nn = vec4(0.5, 0.5, 0.9, 1.0); }
  else if (dist < 600.0) {
    bool two = dist < 160.0;
    vec4 a1, n1, a2, n2;
    vec2 pxz = p.xz;
    #ifdef GROUND_ULTRA
    float pomK = (1.0 - smoothstep(20.0, 36.0, dist)) * (1.0 - smoothstep(0.3, 0.6, wRock));
    #else
    float pomK = (uDetail > 1.5 ? 1.0 - smoothstep(12.0, 21.0, dist) : 0.0) * (1.0 - smoothstep(0.3, 0.6, wRock));
    #endif
    vec3 V = normalize(pL - cameraPosition);
    pomK *= smoothstep(0.05, 0.25, -dot(V, nG)) * smoothstep(0.0, 0.3, w1 - w2);
    if (pomK > 0.0) {
      float pomD, pomZ = reliefOf(l1) * pomK;
      pxz = pomAt(l1, p.xz, V, nG, pomZ, dist, pomD);
      #if NUM_SUN_LIGHTS > 0
      float pomS = pomK * (1.0 - smoothstep(8.0, 14.0, dist));
      if (pomS > 0.0) gPomSh = mix(1.0, pomShadow(l1, pxz, pomD, normalize((vec4(sunLights[0].direction, 0.0) * viewMatrix).xyz), nG, pomZ), pomS);
      #endif
      gPomAO = 1.0 - 0.5 * pomK * smoothstep(0.4, 1.0, pomD);
      float side = 1.0 - smoothstep(7.0, 12.0, dist);
      if (side > 0.0) {
        float t = uTile[int(l1)], e = exp2(gPomLod) / (t * float(textureSize(tAlb, 0).x));
        vec2 g = (vec2(pomH(l1, t, pxz + vec2(e, 0.0)), pomH(l1, t, pxz + vec2(0.0, e))) - pomD) * pomZ / e;
        gSteep = side * smoothstep(0.55, 1.3, length(g));
        vec2 lean = V.xz * side / min(V.y + dot(g, V.xz), -0.08);
        gDx -= lean * dot(g, gDx); gDy -= lean * dot(g, gDy);
        bool alongX = abs(g.x) < abs(g.y);
        gSide = vec2(alongX ? pxz.x : pxz.y, pomD * pomZ);
        gSideX = vec2(alongX ? gDx.x : gDx.y, dot(g, gDx)); gSideY = vec2(alongX ? gDy.x : gDy.y, dot(g, gDy));
        gFall = g / max(length(g), 1e-4);
      }
    }
    layerAt(l1, pxz, two, a1, n1);
    if (soWall > 0.01) {
      bool ax = abs(so.y) < abs(so.z);
      float t = uTile[int(l1)];
      vec2 fall = so.yz / max(length(so.yz), 1e-4), wx = vec2(ax ? gDpx.x : gDpx.z, gDpx.y) * t, wy = vec2(ax ? gDpy.x : gDpy.z, gDpy.y) * t;
      vec3 q = vec3(vec2(ax ? p.x : p.z, p.y) * t, l1);
      vec4 wn = textureGrad(tLNrm, q, wx, wy);
      a1 = mix(a1, textureGrad(tAlb, q, wx, wy), soWall);
      n1 = mix(n1, vec4(0.5 + mat2(-fall.y, fall.x, fall.x, fall.y) * (wn.xy - 0.5), wn.zw), soWall);
      gPomSh = mix(gPomSh, 1.0, soWall); gPomAO = mix(gPomAO, 1.0, soWall);
    }
    a1.rgb *= TINT(l1);
    if (w2 > 0.02) {
      layerAt(l2, pxz, two, a2, n2);
      a2.rgb *= TINT(l2);
      float h1 = a1.a + w1 * 1.2, h2 = a2.a + w2 * 1.2 + wob, hm = max(h1, h2) - uEdge.x;
      float b1 = max(h1 - hm, 0.0) * w1, b2 = max(h2 - hm, 0.0) * w2;
      float k = b2 / max(b1 + b2, 1e-4);
      c = mix(a1.rgb, a2.rgb, k); nn = mix(n1, n2, k); hgt = mix(a1.a, a2.a, k);
    } else { c = a1.rgb; nn = n1; hgt = a1.a; }
    gDx = gDpx.xz; gDy = gDpy.xz;
    nn.xy = mix(nn.xy, vec2(0.5), rut * 0.45);
    c *= 1.0 - 0.1 * rut;
    nn.b = mix(nn.b, 0.6, rut * 0.6);
    float dryMud = (wMud * (1.0 - smoothstep(0.3, 0.6, gd.b)) * (1.0 - smoothstep(0.4, 0.62, soMud.g + (nz0.g - 0.5) * 0.3)) * (1.0 - smoothstep(-0.2, -0.04, soLevel)) + wTrail * smoothstep(0.6, 0.72, nzP.a) * 0.6) * (1.0 - uWet) * (1.0 - smoothstep(25.0, 45.0, dist));
    if (dryMud > 0.02) {
      vec2 cuv = p.xz / ${ppf(1.4)};
      vec4 ca = textureGrad(tAlb, vec3(cuv, ${LAYER.slabs}.0), gDx / ${ppf(1.4)}, gDy / ${ppf(1.4)}), cn = textureGrad(tLNrm, vec3(cuv, ${LAYER.slabs}.0), gDx / ${ppf(1.4)}, gDy / ${ppf(1.4)});
      c = mix(c, c * mix(1.25, 0.45, ca.g) * vec3(1.12, 1.0, 0.86), dryMud);
      nn = mix(nn, vec4(cn.xy, 0.9, cn.a), dryMud * 0.8);
      hgt = mix(hgt, ca.a, dryMud);
    }
    nW = onPlanar((nn.xy * 2.0 - 1.0) * nk, nG);
    if (rut > 0.05 && dist < 30.0) {
      vec2 e = vec2(1.0 / uMap.z, 0.0);
      vec2 tg = vec2(textureLod(tNrm, uvN + e, 0.0).a - textureLod(tNrm, uvN - e, 0.0).a, textureLod(tNrm, uvN + e.yx, 0.0).a - textureLod(tNrm, uvN - e.yx, 0.0).a);
      if (dot(tg, tg) > 1e-6) {
        vec2 dir = normalize(vec2(-tg.y, tg.x));
        float q = dot(p.xz, dir) / 0.11 + abs(td - 0.8) * 3.0;
        float fq = (abs(dot(gDx, dir)) + abs(dot(gDy, dir))) / 0.11;
        float tread = rut * (1.0 - smoothstep(0.1, 0.16, abs(td - 0.8))) * smoothstep(0.35, 0.65, nzP.b) * (1.0 - smoothstep(0.25, 0.6, fq));
        #define TREAD(x) (smoothstep(0.55, 0.62, x) * (1.0 - smoothstep(0.88, 0.95, x)))
        float gq = fract(q), groove = TREAD(gq), dg = TREAD(gq + 0.02) - TREAD(gq - 0.02);
        c *= 1.0 - 0.18 * groove * tread;
        nW = normalize(nW + vec3(dir.x, 0.0, dir.y) * dg * 1.2 * tread);
      }
    }
    if (uDetail > 0.5 && inMap && dist > uStoneR.x * 0.72 && wTrail + sp.a + wRock + ld.g > 0.02) {
      float fw = min(length(gDx), length(gDy));
      vec3 sunW = vec3(0.0, 1.0, 0.0);
      #if NUM_SUN_LIGHTS > 0
      sunW = (vec4(sunLights[0].direction, 0.0) * viewMatrix).xyz;
      #endif
      float inS = smoothstep(uStoneR.x * 0.72, uStoneR.x, dist), inB = smoothstep(uStoneR.y * 0.72, uStoneR.y, dist);
      float kS = inS * smoothstep(0.5, 1.2, 0.06 / fw), kB = inB * smoothstep(0.5, 1.2, 0.17 / fw);
      float cov = 0.0, cavS = 1.0, shS = 1.0; vec3 sn = nG, scol = vec3(0.0);
      if (kS > 0.0) stoneCell(p.xz, ${ppf(0.4)}, vec2(0.03, 0.11), 0.0, kS, nG, kind, sunW, cov, sn, scol, cavS, shS);
      if (kB > 0.0) stoneCell(p.xz, ${ppf(1.25)}, vec2(0.11, 0.28), 1.0, kB, nG, kind, sunW, cov, sn, scol, cavS, shS);
      c = mix(c, scol, cov); nW = normalize(mix(nW, sn, cov));
      c *= cavS; nn.b = mix(nn.b, 0.8, cov); hgt = mix(hgt, 0.9, cov);
      gPomSh *= shS;
      float bigP, rqP;
      float dP = stoneDensOf(nt, sp, gd, ld, bigP, rqP) * (1.0 - rqP);
      float fS = dP * (1.0 - bigP) * 0.0093 * inS * (1.0 - kS / max(inS, 1e-3)), fB = dP * bigP * 0.083 * inB * (1.0 - kB / max(inB, 1e-3));
      float f = min(0.6, fS + fB);
      c = mix(c, mix(rockTone(kind, 0.4), vec3(0.2, 0.158, 0.115), 0.2) * 0.92, f);
    }
  } else {
    vec3 tSoil = TINT(1.0);
    c = uAvg[0] * TINT(0.0) * wGrass + (uAvg[1] * wDirt + uAvg[3] * wMud * 0.95 + uAvg[6] * wSoil) * tSoil
      + uAvg[4] * TINT(4.0) * wSand + uAvg[5] * TINT(5.0) * wForest;
    c /= max(1e-3, wGrass + wDirt + wMud + wSand + wForest + wSoil);
    nn = vec4(0.5, 0.5, 0.9, 1.0);
  }
  if (wGrass > 0.02 && farK < 1.0 && uDetail > 0.5) {
    float bk = smoothstep(18.0, 90.0, dist) * wGrass;
    if (bk > 0.0) {
      vec4 bg = textureGrad(tAlb, vec3(p.xz * uTile[${LAYER.alpine}], ${LAYER.alpine}.0), gDx * uTile[${LAYER.alpine}], gDy * uTile[${LAYER.alpine}]);
      c *= mix(vec3(1.0), clamp(bg.rgb / uAvg[${LAYER.alpine}], 0.35, 1.8), bk * 0.6);
    }
  }
  if (wScree > 0.02 && farK < 1.0 && uDetail > 0.5) {
    float sk = smoothstep(12.0, 70.0, dist) * wScree;
    if (sk > 0.0) {
      float ts = uTile[${LAYER.scree}] * 3.0;
      vec4 bg = textureGrad(tAlb, vec3(p.xz * ts, ${LAYER.scree}.0), gDx * ts, gDy * ts), bn = textureGrad(tLNrm, vec3(p.xz * ts, ${LAYER.scree}.0), gDx * ts, gDy * ts);
      c *= mix(vec3(1.0), clamp(mix(vec3(lum(bg.rgb)) / lum(uAvg[${LAYER.scree}]), bg.rgb / uAvg[${LAYER.scree}], 0.6), 0.2, 2.2), sk * 0.95);
      nW = normalize(mix(nW, onPlanar((bn.xy * 2.0 - 1.0) * nk, nG), sk * 0.85)); nn.a *= mix(1.0, bn.a, sk);
    }
  }
  float kRock = 0.0, rMoss = 0.0;
  if (wRock > 0.01 && farK < 1.0) {
    vec3 rc, rn; float rh, rcav, rrough;
    #ifndef NO_ROCK
    if (dist < 600.0) {
      vec3 sunL = vec3(0.0);
      #if NUM_SUN_LIGHTS > 0
      sunL = (vec4(sunLights[0].direction, 0.0) * viewMatrix).xyz;
      #endif
      float deepK = uDetail > 1.5 ? (1.0 - smoothstep(12.0, 19.0, dist)) * smoothstep(0.3, 0.8, wRock) : 0.0;
      gFace = nG;
      if (!inMap) { vec3 gn = cross(gDpx, gDpy); float gl = length(gn); if (gl > 1e-9) gFace = normalize(nG + gn * (gn.y < 0.0 ? -3.0 : 3.0) / gl); }
      rockAt(p, nG, inMap ? textureLod(tNrm, uvN, 3.0).rg * 2.0 - 1.0 : gFace.xz, (pL - cameraPosition) / max(dist, 1e-3), sunL, deepK, dist, nk, kind, lush, sY, sF, rc, rn, rh, rcav, rrough, rMoss);
    }
    else
    #endif
    {
      vec4 b, bn;
      triAt(${LAYER.crag}.0, uTile[${LAYER.crag}] * 2.0, p, nG, triW(nG, 1.6, 8.0), nk, b, bn, rn);
      rc = rockTone(kind, 0.5) * pow(clamp(b.rgb / uAvg[${LAYER.crag}], 0.1, 3.0), vec3(1.1));
      rMoss = smoothstep(0.55, 0.9, lush + nG.y * 0.4 - 0.25) * 0.3;
      rc = mix(rc, vec3(0.085, 0.098, 0.04), rMoss);
      rh = b.a; rcav = bn.a; rrough = 0.85;
    }
    float stain = smoothstep(6.0, 2.6, td + (nz0.r - 0.5) * 3.0 + (rh - 0.5) * 1.5) * (1.0 - rMoss);
    rc = mix(rc, lum(rc) * vec3(1.12, 0.9, 0.64), stain * 0.7);
    float hR = rh + wRock * 1.3 + wob, hB = hgt + (1.0 - wRock) * 1.3, hm = max(hR, hB) - uEdge.x * 0.86;
    float bR = max(hR - hm, 0.0) * wRock, bB = max(hB - hm, 0.0) * (1.0 - wRock);
    kRock = bR / max(bR + bB, 1e-4);
    c = mix(c, rc, kRock); nW = normalize(mix(nW, rn, kRock));
    #ifndef NO_ROCK
    gPomSh = mix(gPomSh, gRockSh, kRock); gPomAO = mix(gPomAO, gRockAO, kRock);
    #endif
    nn = mix(nn, vec4(0.5, 0.5, rrough, rcav), kRock); hgt = mix(hgt, rh, kRock);
  }
  float kTar = 0.0;
  if (inMap && td < 4.4 && dist < 900.0) {
    vec4 tar = textureLod(tGround, vec3(uvD, 3.0), 0.0);
    if (tar.b > 0.01) {
      float px = max(length(gDx), length(gDy)), fineK = 1.0 - smoothstep(0.05, 0.3, px);
      vec4 g0 = textureGrad(tNoise, p.xz / ${ppf(1.7)}, gDx / ${ppf(1.7)}, gDy / ${ppf(1.7)}), g1 = textureGrad(tNoise, p.zx / ${ppf(0.43)}, gDy / ${ppf(0.43)}, gDx / ${ppf(0.43)});
      float q = tar.r + ((g0.r - 0.5) * 0.3 + (g1.g - 0.5) * 0.17) * fineK * (1.0 - smoothstep(0.88, 1.0, tar.r)), soft = 0.02 + min(px * 0.5, 0.3);
      kTar = smoothstep(0.5 - soft, 0.5 + soft, q);
      float shade = smoothstep(0.36, 0.5, q) * (1.0 - kTar) * fineK;
      c *= 1.0 - 0.45 * shade; gPomAO *= 1.0 - 0.4 * shade;
      if (kTar > 0.0) {
        vec4 ta, tn, ka, kn;
        layerAt(${LAYER.tar}.0, p.xz, false, ta, tn); layerAt(${LAYER.craze}.0, p.xz, false, ka, kn);
        float broken = smoothstep(0.0, 1.0, clamp((1.02 - q) * 2.6 + (1.0 - tar.b) * 0.7 + (nzP.b - 0.5) * 1.5 + (nz0.a - 0.5) * 0.9 - 0.3 + (ka.a - 0.5) * 0.3, 0.0, 1.0));
        vec3 tc = mix(ta.rgb, ka.rgb, broken); vec4 tnn = mix(tn, kn, broken); float th = mix(ta.a, ka.a, broken);
        float tyre = exp(-pow((td - 0.85) / 0.42, 2.0)), seam = 1.0 - smoothstep(0.02, 0.05 + px, abs(td - 0.04));
        tc *= mix(0.84, 1.2, mix(nzP.r, nz0.b, 0.4)) * (1.0 - 0.13 * tyre * tar.b);
        float paint = (smoothstep(0.075 + px, 0.05, abs(td - 2.42)) * step(0.3, tar.b) * step(tar.a, 0.5)) * smoothstep(0.42, 0.62, th * 0.5 + g0.a * 0.62 + (tar.b - 0.8) * 0.9) * (1.0 - broken);
        tc = mix(tc, vec3(0.42, 0.41, 0.37), 0.8 * paint);
        float dirt = smoothstep(0.5, 0.95, nz0.r * 0.55 + g0.b * 0.35 + 0.34 * (1.0 - tar.b) + (0.45 - 0.35 * tar.a) * smoothstep(1.7, 2.9, td) + 0.2 * (0.55 - th) - 0.1 * tyre);
        tc = mix(tc, uAvg[1] * 0.9 * earthHue(soMud.a), dirt * (0.75 - 0.35 * th));
        c = mix(c, tc, kTar); hgt = mix(hgt, th, kTar);
        nW = normalize(mix(nW, onPlanar((tnn.xy * 2.0 - 1.0) * nk, nG), kTar));
        nn = mix(nn, vec4(0.5, 0.5, mix(tnn.b, 0.93, dirt), tnn.a), kTar);
        gPomSh = mix(gPomSh, 1.0, kTar); gPomAO = mix(gPomAO, 1.0, kTar);
        wTrail *= 1.0 - kTar; wMud *= 1.0 - kTar; wSoil *= 1.0 - kTar; wGrass *= 1.0 - kTar; soMire *= 1.0 - kTar; soTurn *= 1.0 - kTar; rut *= 1.0 - kTar; kRock *= 1.0 - kTar;
      }
    }
  }
  c *= 0.9 + 0.2 * mac2;
  if (farK > 0.0) {
    vec3 fc, fn; float fr, fv;
    farAt(p, pL.y, nFar, F, F.r, uAvg[0] * TINT(0.0), kind, m4, dz1, dz2, nzP, fc, fn, fr, fv);
    #ifdef OVERLAY
    overAt(pL.xz, max(length(gDx), length(gDy)), slope, fc, fn, fr);
    #endif
    c = mix(c, fc, farK); nW = normalize(mix(nW, fn, farK)); nn.ba = mix(nn.ba, vec2(fr, fv), farK); hgt = mix(hgt, 0.5, farK); kRock *= 1.0 - farK;
  }
${SOIL_SURFACE}  float hold = clamp(0.55 + 0.4 * (lush - 0.5) + 0.3 * rut + 0.3 * wMud + 0.25 * gd.g - 0.45 * kRock - 0.8 * slope + (nz0.g - 0.5) * 0.6, 0.0, 1.0);
  float rainWet = smoothstep(0.0, 0.3, uWet - (1.0 - hold) * 0.6);
  rainWet = max(rainWet, splatAt(vWPos.xz, dist) * 0.92);
  gWet = clamp(max(gd.b * 0.9, rainWet) + wMud * (0.35 + 0.55 * smoothstep(0.42, 0.75, soMud.g)) + 0.5 * soMire * (1.0 - uWet) + track * (0.4 * wMud + 0.18 * soTurn * (1.0 - 0.5 * wSand)), 0.0, 1.0);
  float soak = gWet * (1.0 - 0.55 * kRock * (1.0 - rMoss));
  c *= 1.0 - 0.42 * soak;
  c = max(mix(vec3(lum(c)), c, 1.0 + 0.3 * soak), 0.0);
  gRough = mix(nn.b, mix(0.42 - 0.12 * hgt, 0.3, kRock * (1.0 - rMoss)), gWet * (0.9 - 0.7 * soTurn * mix(1.0, smoothstep(-0.025, 0.0, so.r), uWet)));
  if (kTar > 0.0) {
    float film = kTar * rainWet, low = 1.0 - smoothstep(0.25, 0.8, hgt);
    gRough = mix(gRough, mix(0.34, 0.1, low), film);
    nW = normalize(mix(nW, nG, film * (0.35 + 0.5 * low)));
    c *= 1.0 - 0.18 * film;
  }
  float bareK = clamp(wTrail + wMud + wSoil, 0.0, 1.0) * (1.0 - kRock);
  c *= mix(vec3(1.0), earthHue(soMud.a) * mix(1.16, 0.84, mix(nzP.g, nz0.b, 0.35)), bareK);
  gRough = mix(gRough, gRough * mix(1.12, 0.72, smoothstep(0.3, 0.75, soMud.a)), bareK * gWet);
  float pud = 0.0;
  if (uWet > 0.0) {
    float blurK = smoothstep(5.0, 18.0, dist);
    float inRut = rut * smoothstep(0.42, 0.62, nz0.b + (0.5 - mix(hgt, 0.5, blurK)) * 0.4 + 0.3 * (soMud.g - 0.5));
    pud = uWet * inRut * smoothstep(0.45, 0.85, wTrail + wMud) * smoothstep(0.1, 0.03, slope) * (1.0 - kRock) * (1.0 - smoothstep(80.0, 220.0, dist)) * (1.0 - smoothstep(0.003, 0.012, abs(so.r)));
  }
${SOIL_WATER}  c *= 1.0 - 0.3 * pud;
  gPud = pud;
  gRough = mix(gRough, sqrt(0.0009 + soRain), pud);
  gCav = mix(nn.a, 1.0, pud);
  gAO = mix(1.0, gCav, 0.8) * mix(gPomAO, 1.0, pud) * (giAtlas.x > 0.5 ? mix(1.0, vis, 0.15 + 0.6 * kRock) : mix(1.0, vis * vis, 0.85)) * wheelShade(pL);
  gN = normalize(mix(nW, normalize(vec3(-soWave.x, 1.0, -soWave.y)), max(soFlood, 0.0)));
  gN = normalize(mix(gN, nBase, pud * 0.9 * (1.0 - soFlood)));
  gRough = mix(gRough, 0.7, soScum);
  diffuseColor.rgb *= c;
  giLocal = vec4(mix(giGround.rgb, diffuseColor.rgb, 0.5), gd.r);
}`)

      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_begin>', `
float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
vec3 normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);
vec3 nonPerturbedNormal = normal;`)
      .replace('#include <normal_fragment_maps>', '')
      .replace('#include <aomap_fragment>', `
#if defined(SSR) && NUM_SPOT_LIGHT_MAPS == 0
{
  float ssrK = max(smoothstep(0.02, 0.4, gPud), smoothstep(0.25, 0.7, gWet) * (1.0 - smoothstep(35.0, 70.0, length(vWPos - cameraPosition))));
  if (ssrK > 0.01 && reflInfo.x > 0.5) {
    vec3 Rw = reflect(normalize(vWPos - cameraPosition), gN);
    Rw.y = abs(Rw.y);
    float jit = reflInfo.y > 0.5 ? fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * reflInfo.y, vec2(0.06711056, 0.00583715)))) : 0.5;
    bool pool = gPud > 0.3;
    vec4 hit = ssrMarch(vWPos + vec3(0.0, 0.02, 0.0), normalize(Rw), jit, 1.0 + 6.0 * material.roughness, pool ? 20 : 12, pool ? 1.28 : 1.42, pool ? 0.0 : 2.0);
    vec2 fab = dfgOf(material.roughness, clamp(dot(normal, geometryViewDir), 0.0, 1.0));
    if (hit.a > 0.0) reflectedLight.indirectSpecular += (hit.rgb - radiance) * (material.specularColorBlended * fab.x + material.specularF90 * fab.y) * hit.a * ssrK;
  }
}
#endif
#ifdef OVERLAY
reflectedLight.directDiffuse += streetLight(vWPos, gN) * diffuseColor.rgb;
#endif
reflectedLight.indirectDiffuse *= gAO;
reflectedLight.indirectSpecular *= gAO;
#if NUM_SUN_LIGHTS > 0
{
  float nl = dot(normal, sunLights[0].direction);
  float ms = clamp(abs(nl) + 2.0 * gCav * gCav - 1.0, 0.0, 1.0) * gPomSh;
  reflectedLight.directDiffuse *= ms; reflectedLight.directSpecular *= ms;
}
#endif`);
  };
  const defines = (lite, [ultra, ssr] = now()) => ({ CLOUD_DFG: '', GI_LOCAL: '', SUN_TOUCH: '', ...(ssr ? { SSR: '' } : {}), ...(over ? { OVERLAY: '' } : {}), ...(SKYLINE.canFilter ? { FAR_PIX: '' } : {}), POM_STEPS: ultra ? 8 : 5, POM_REFINE: ultra ? 3 : 2, POM_SHADOW: ultra ? 4 : 3, ...(lite ? { NO_ROCK: '' } : {}), ...(ultra ? { GROUND_ULTRA: '' } : {}) });
  const makeMaterial = (lite) => {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
    m.userData.uniforms = uniforms;
    m.onBeforeCompile = onBeforeCompile;
    m.defines = defines(lite);
    m.customProgramCacheKey = () => { const [ultra, ssr] = now(); return 'terrain-cdlod-ruts8' + (over ? '-over' : '') + (lite ? '-lite' : '') + (ultra ? '-ultra' : '') + (ssr ? '-ssr' : ''); };
    return m;
  };
  return { defines, material: makeMaterial(false), materialLite: makeMaterial(true) };
}

const lookOf = q => [(q.terrainDetail ?? 2) >= 3, q.water];

export function draftGround(q, over) {
  const look = lookOf(q), geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), { material, materialLite } = groundMaterials({}, () => look, over);
  return [material, materialLite].map(m => new THREE.Mesh(geo, m));
}

export function buildTerrainView(terrain, renderer, win, opts = {}) {
  const layers = opts.layers;
  const floatLinear = !!renderer.extensions.has('OES_texture_float_linear');
  const tex = {};
  for (const step of windowTextureSteps(renderer, terrain, win, floatLinear, tex)) step();
  setLightMap(renderer, win.light);
  setSkylineLand(win.farLand);
  const DN = win.groundN;

  const gridOf = (P) => {
    const V = P + 1, pos = new Float32Array(V * V * 3), idx = [];
    for (let i = 0; i < V; i++) for (let j = 0; j < V; j++) { const o = (i * V + j) * 3; pos[o] = i; pos[o + 1] = 0; pos[o + 2] = j; }
    for (let a = 0; a < P; a++) for (let b = 0; b < P; b++) {
      const v00 = a * V + b, v10 = (a + 1) * V + b, v01 = a * V + b + 1, v11 = (a + 1) * V + b + 1;
      idx.push(v00, v01, v10, v10, v01, v11);
    }
    return { pos: new THREE.BufferAttribute(pos, 3), idx: new THREE.BufferAttribute(new Uint16Array(idx), 1) };
  };
  const MAX_INST = 2048;
  const patchGrid = gridOf(P), posAttr = patchGrid.pos, idx = patchGrid.idx, lists = [], rutGrids = RUT_CELLS.map(gridOf);
  for (let l = 0; l < 2 + 2 * RUT_CELLS.length; l++) {
    const geo = new THREE.InstancedBufferGeometry(), grid = l < 2 ? patchGrid : rutGrids[(l - 2) % RUT_CELLS.length];
    geo.setAttribute('position', grid.pos);
    geo.setIndex(grid.idx);
    const data = new Float32Array(MAX_INST * 4), sent = new Float32Array(MAX_INST * 4);
    const attr = new THREE.InstancedBufferAttribute(data, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPatch', attr);
    geo.instanceCount = 0;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    lists.push({ geo, data, sent, attr, count: 0 });
  }

  const morph = Array.from({ length: LEVELS }, () => new THREE.Vector2());
  const uniforms = {
    tHeight: { value: tex.hTex }, tFarHeight: { value: SKYLINE.tex }, tNrm: { value: tex.nTex }, tGround: { value: tex.groundTex },
    tSplat: { value: tex.splat }, tAlb: { value: layers.albedo }, tLNrm: { value: layers.normal },
    tNoise: { value: opts.noise || null },
    uMorph: { value: morph }, uCamXZ: { value: new THREE.Vector2() },
    uMap: { value: new THREE.Vector4(HALF, CELL, NN, MAP_SIZE) }, uFar: { value: new THREE.Vector4(FAR_HALF, FAR_CELL, FN, 0) },
    uTile: { value: LAYER_TILE.map(t => 1 / t) }, uFine: { value: LAYER_TILE.map(() => 1) }, uEdge: { value: new THREE.Vector2(0.35, 0) }, uRockLines: { value: new THREE.Vector3(0, 0, 0) }, uAvg: { value: layers.avg }, uDetail: { value: 2 },
    uRainT: { value: new THREE.Vector2() }, uWake: WAKE.uWake, uWet: { value: 0 }, uDew: { value: 0 }, ...SOIL, ...WHEEL_SHADE, uRutMorph: { value: RUT_FAR.map(() => new THREE.Vector2(1e6, 1)) },
    uStoneR: { value: new THREE.Vector2(1e5, 1e5) }, uStoneK: { value: new THREE.Vector4(0.9, 1.5, 0.8, 1.2) },
    uSnow: { value: opts.snow ?? 330 }, uPat: PAT, uDipOff: { value: ORIGIN.x * 0.035 - ORIGIN.z * 0.02 }, uOver: { value: new THREE.Vector2(ORIGIN.x, ORIGIN.z) }, uStreet: STREET,
    tCloudDFG: { value: cloudDFGTexture(Uint16Array.from(DFG_SRC.slice(DFG_SRC.indexOf('DATA')).match(/0x[0-9a-f]{4}/gi).slice(0, 512), Number)) },
  };
  let ultra = false, ssr = true;
  const { defines, material, materialLite } = groundMaterials(uniforms, () => [ultra, ssr], !!win.over);
  const mesh = new THREE.Group();
  for (let l = 0; l < lists.length; l++) {
    const m = new THREE.Mesh(lists[l].geo, l === 1 || l >= 2 + RUT_CELLS.length ? materialLite : material);
    m.frustumCulled = false;
    m.receiveShadow = true;
    m.castShadow = false;
    m.renderOrder = 0.5;
    m.matrixAutoUpdate = false;
    mesh.add(m);
  }
  mesh.name = 'terrain';

  const cast = { data: new Float32Array(MAX_CAST * 4), found: [], n: 0, x: NaN, z: NaN, reach: 0 };
  const castGeo = new THREE.InstancedBufferGeometry(), castAttr = new THREE.InstancedBufferAttribute(cast.data, 4).setUsage(THREE.DynamicDrawUsage);
  castGeo.setAttribute('position', posAttr); castGeo.setAttribute('aPatch', castAttr); castGeo.setIndex(idx);
  castGeo.instanceCount = 0; castGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const caster = new THREE.Mesh(castGeo, materialLite), castMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  materialLite.shadowSide = THREE.FrontSide;
  castMat.onBeforeCompile = (sh) => {
    for (const k of ['tHeight', 'tFarHeight', 'uMorph', 'uCamXZ', 'uMap', 'uFar']) sh.uniforms[k] = uniforms[k];
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + LAND_PARS).replace('#include <begin_vertex>', LAND_AT)
      .replace('#include <project_vertex>', `#include <project_vertex>\nmvPosition.z -= ${LAND_PUSH.toFixed(2)};\ngl_Position = projectionMatrix * mvPosition;`);
  };
  castMat.customProgramCacheKey = () => 'land-cast';
  caster.customDepthMaterial = castMat;
  caster.castShadow = true; caster.frustumCulled = false; caster.matrixAutoUpdate = false;
  caster.layers.set(SHADOW_LAYER);
  caster.onBeforeShadow = (r, o, c, sunCam) => {
    let n = 0;
    for (const reach = sunCam.right * 2; n < cast.n && cast.found[n].d < reach;) n++;
    castGeo.instanceCount = n;
  };
  mesh.add(caster);

  const L0 = FAR_SIZE / 16;
  let mins = win.pyramid.mins, maxs = win.pyramid.maxs, rocks = win.pyramid.rocks;

  const ranges = new Float32Array(LEVELS);
  let lodScale = 1, lodK = 1, farScale = 1;
  const setRanges = () => {
    for (let k = 0; k < LEVELS; k++) ranges[k] = 44 * lodScale * lodK * Math.pow(2, k) * (k > 4 ? farScale : 1);
    for (let k = 0; k < LEVELS; k++) {
      const end = ranges[k], prev = k > 0 ? ranges[k - 1] : 0;
      const start = prev + (end - prev) * 0.62;
      morph[k].set(start, 1 / Math.max(1e-3, end - start));
    }
  };
  setRanges();
  const setRuts = () => {
    rutR = Math.min(RUT_FAR[2], morph[0].x - 1.5);
    RUT_FAR.forEach((r, i) => { const end = i < 2 ? r : rutR - 1.5, start = end * (i < 2 ? 0.76 : 0.72); uniforms.uRutMorph.value[i].set(start, 1 / (end - start)); });
  };
  const frustum = new THREE.Frustum(), projView = new THREE.Matrix4(), box = new THREE.Box3();
  let camX = 0, camZ = 0, soil = null, rutR = 0;
  const RL = RUT_CELLS.length;
  const ruts = (flags, x0, z0, lo, hi, first) => {
    for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) {
      const x = x0 + a, z = z0 + b, d = Math.hypot(Math.max(x - camX, 0, camX - x - 1), Math.max(z - camZ, 0, camZ - z - 1));
      box.min.set(x, lo - 0.4, z); box.max.set(x + 1, hi + 0.2, z + 1);
      if (!frustum.intersectsBox(box)) continue;
      const lod = flags[a * 16 + b] && d + 1.5 < rutR ? (d < RUT_FAR[0] ? 0 : d < RUT_FAR[1] ? 1 : 2) : 3, L = lists[first + lod];
      if (L.count >= MAX_INST) continue;
      const o = L.count++ * 4;
      L.data[o] = x; L.data[o + 1] = z; L.data[o + 2] = 1 / RUT_CELLS[lod]; L.data[o + 3] = lod < 3 ? 16 + lod : 0;
    }
  };
  const select = (k, cx, cz) => {
    const size = 16 * (1 << k);
    const x0 = -FAR_HALF + cx * size, z0 = -FAR_HALF + cz * size;
    const n = L0 >> k;
    box.min.set(x0, mins[k][cz * n + cx], z0); box.max.set(x0 + size, maxs[k][cz * n + cx], z0 + size);
    if (!frustum.intersectsBox(box)) return;
    const dx = Math.max(x0 - camX, 0, camX - x0 - size), dz = Math.max(z0 - camZ, 0, camZ - z0 - size);
    const d = Math.hypot(dx, dz);
    if (k === 0 || d > ranges[k - 1]) {
      const rocky = rocks[k][cz * n + cx] && d < 620;
      if (k === 0 && soil && lodK === 1 && d < rutR) {
        const f = soil.patches.get(soil.key((x0 + soil.ox) / 16, (z0 + soil.oz) / 16));
        if (f) { ruts(f, x0, z0, mins[0][cz * n + cx], maxs[0][cz * n + cx], rocky ? 2 : 2 + RL); return; }
      }
      const L = lists[rocky ? 0 : 1];
      if (L.count >= MAX_INST) return;
      const o = L.count * 4;
      L.data[o] = x0; L.data[o + 1] = z0; L.data[o + 2] = size / P; L.data[o + 3] = k;
      L.count++;
      return;
    }
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) select(k - 1, cx * 2 + a, cz * 2 + b);
  };

  const reachable = (k, cx, cz) => {
    const size = 16 * (1 << k), x = -FAR_HALF + cx * size, z = -FAR_HALF + cz * size;
    const d = Math.hypot(Math.max(x - camX, 0, camX - x - size), Math.max(z - camZ, 0, camZ - z - size));
    if (d > cast.reach) return;
    if (k > 0 && d <= ranges[k - 1]) { for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) reachable(k - 1, cx * 2 + a, cz * 2 + b); return; }
    if (cast.n >= MAX_CAST) return;
    const q = cast.found[cast.n] || (cast.found[cast.n] = {});
    cast.n++; q.x = x; q.z = z; q.step = size / P; q.k = k; q.d = d;
  };
  const updateCast = () => {
    if (lodK !== 1 || cast.reach === 0 || Math.hypot(camX - cast.x, camZ - cast.z) < 3) return;
    cast.x = camX; cast.z = camZ; cast.n = 0;
    reachable(LEVELS - 1, 0, 0);
    cast.found.length = cast.n;
    cast.found.sort((a, b) => a.d - b.d);
    cast.found.forEach((q, i) => { cast.data[i * 4] = q.x; cast.data[i * 4 + 1] = q.z; cast.data[i * 4 + 2] = q.step; cast.data[i * 4 + 3] = q.k; });
    castAttr.clearUpdateRanges(); castAttr.addUpdateRange(0, cast.n * 4); castAttr.needsUpdate = true;
  };

  const view = {
    mesh, material, uniforms, layers, groundN: DN, floatLinear,
    splat: tex.splat, groundTex: tex.groundTex, heightTex: tex.hTex, normalTex: tex.nTex,
    groundData: win.groundData, landData: win.landData, paveData: win.pave,
    heightRange(x0, z0, x1, z1, out) {
      const n = L0, M = mins[0], X = maxs[0], c = v => Math.min(n - 1, Math.max(0, Math.floor((v + FAR_HALF) / 16)));
      let lo = Infinity, hi = -Infinity;
      for (let k = c(z0), k1 = c(z1); k <= k1; k++) for (let i = c(x0), i1 = c(x1); i <= i1; i++) { const o = k * n + i; if (M[o] < lo) lo = M[o]; if (X[o] > hi) hi = X[o]; }
      out[0] = lo; out[1] = hi;
      return out;
    },
    get patchCount() { return lists[0].count + lists[1].count; },
    get rutCount() { return lists.slice(2).map(L => L.count); },
    setSoil(s) { soil = s; setRuts(); },
    prepareWindow(terrain, w) {
      const next = { win: w };
      return { next, steps: [...windowTextureSteps(renderer, terrain, w, floatLinear, next), slices(() => prepareSkylineLand(w.farLand, next), 1.5)] };
    },
    applyWindow(next) {
      const old = [uniforms.tHeight.value, uniforms.tNrm.value, uniforms.tSplat.value, uniforms.tGround.value];
      uniforms.tHeight.value = view.heightTex = next.hTex;
      uniforms.tNrm.value = view.normalTex = next.nTex;
      uniforms.tSplat.value = view.splat = next.splat;
      uniforms.tGround.value = view.groundTex = next.groundTex;
      view.groundData = next.win.groundData; view.landData = next.win.landData; view.paveData = next.win.pave;
      setLightMap(renderer, next.win.light);
      applySkylineLand(next.sky);
      mins = next.win.pyramid.mins; maxs = next.win.pyramid.maxs; rocks = next.win.pyramid.rocks;
      uniforms.uDipOff.value = ORIGIN.x * 0.035 - ORIGIN.z * 0.02; uniforms.uOver.value.set(ORIGIN.x, ORIGIN.z);
      for (const L of lists) L.sent.fill(NaN);
      cast.x = NaN;
      return old.map(t => () => (t.userData.rt || t).dispose());
    },
    look(q) {
      const [u, s] = lookOf(q), was = [ultra, ssr], old = [material.defines, materialLite.defines];
      if (u === ultra && s === ssr) return null;
      [ultra, ssr] = [u, s];
      const next = [defines(false), defines(true)];
      [ultra, ssr] = was;
      const turn = (k, d) => { [ultra, ssr] = k; [material.defines, materialLite.defines] = d; };
      return { enter: () => turn([u, s], next), leave: () => turn(was, old) };
    },
    configure(q) {
      lodScale = q.lodScale || 1; farScale = Math.max(1, Math.min(2.6 / lodScale, 3 * lodScale)); setRanges(); setRuts();
      const S = SHADOWS[q.shadows]; cast.reach = S ? S.far + 40 : 0; cast.x = NaN; caster.visible = !!S;
      uniforms.uDetail.value = q.terrainDetail ?? 2;
      const [u, s] = lookOf(q);
      if (u !== ultra || s !== ssr) {
        ultra = u; ssr = s;
        material.defines = defines(false); materialLite.defines = defines(true);
        material.needsUpdate = materialLite.needsUpdate = true;
      }
    },
    update(dt, camera) {
      camera.updateMatrixWorld();
      projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projView);
      camX = camera.matrixWorld.elements[12]; camZ = camera.matrixWorld.elements[14];
      uniforms.uCamXZ.value.set(camX, camZ);
      const prev = lists.map(L => L.count);
      for (const L of lists) L.count = 0;
      select(LEVELS - 1, 0, 0);
      lists.forEach((L, l) => {
        L.geo.instanceCount = L.count;
        let same = L.count === prev[l];
        for (let i = 0, n = L.count * 4; same && i < n; i++) same = L.data[i] === L.sent[i];
        if (same) return;
        L.sent.set(L.data.subarray(0, L.count * 4));
        L.attr.clearUpdateRanges();
        L.attr.addUpdateRange(0, L.count * 4);
        L.attr.needsUpdate = true;
      });
      updateCast();
    },
    captureLod(k) { if (k !== lodK) { lodK = k; setRanges(); } },
    groundDataChanged() { const d = view.groundTex.image.data; d.set(view.groundData, 0); d.set(view.landData, d.length / 4); view.groundTex.needsUpdate = true; },
    setGround({ grass, road, gravel, soft, wander }) {
      const t = uniforms.uTile.value;
      t[LAYER.grass] = 1 / pp(LAYER_TILE[LAYER.grass] * grass);
      t[LAYER.dirt] = 1 / pp(LAYER_TILE[LAYER.dirt] * road); t[LAYER.soil] = 1 / pp(LAYER_TILE[LAYER.soil] * road);
      t[LAYER.sand] = 1 / pp(LAYER_TILE[LAYER.sand] * gravel);
      for (const l of [LAYER.grass, LAYER.dirt, LAYER.soil, LAYER.sand]) uniforms.uFine.value[l] = Math.max(1, Math.round(1 / (t[l] * LAYER_TILE[l])));
      uniforms.uEdge.value.set(0.15 + soft, wander * 1.6);
    },
    setRockLines({ joints, cracks, beds }) { uniforms.uRockLines.value.set(joints, cracks, beds); },
  };
  return view;
}
