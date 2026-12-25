import * as THREE from 'three';
import { LAYER, LAYER_TILE } from './textures.js';
import { PAT, PAT_GLSL, PAT_PERIOD, pp, ppf } from './origin.js';

const TURN = 5, SPIN = [4 / TURN, 3 / TURN];
export const TRI_GLSL = `
const vec2 SPIN = vec2(${SPIN.map(v => v.toFixed(9)).join(', ')});
vec2 gSA, gSB;
float triTurned(float t) { return floor(t * ${(PAT_PERIOD / TURN).toFixed(6)} + 0.5) * ${(TURN / PAT_PERIOD).toFixed(9)}; }
vec3 triBroad(vec3 n, vec2 q, float side, float k) {
  vec4 c = vec4(q, dot(q, SPIN), q.y * SPIN.x - q.x * SPIN.y), a = abs(c), s = step(0.0, c) * 2.0 - 1.0;
  gSA = a.x > a.y ? vec2(s.x, 0.0) : vec2(0.0, s.y);
  gSB = a.z > a.w ? SPIN * s.z : vec2(-SPIN.y, SPIN.x) * s.w;
  float f = smoothstep(-0.09, 0.09, (max(a.z, a.w) - max(a.x, a.y)) / max(length(q), 1e-4));
  float h = pow(length(n.xz) * side, k), y = pow(abs(n.y), k);
  h /= h + y;
  return vec3(h * (1.0 - f), 1.0 - h, h * f);
}
vec3 triW(vec3 n, float side, float k) { return triBroad(n, n.xz, side, k); }
void triSide(float l, float t, vec3 p, vec3 n0, vec2 o, float w, float nk, inout vec4 alb, inout vec4 mat, inout vec3 acc, inout float ws) {
  vec2 s = vec2(-o.y, o.x), uv = vec2(dot(p.xz, s), p.y) * t, dx = vec2(dot(gDpx.xz, s), gDpx.y) * t, dy = vec2(dot(gDpy.xz, s), gDpy.y) * t;
  vec4 a = textureGrad(tAlb, vec3(uv, l), dx, dy), m = textureGrad(tLNrm, vec3(uv, l), dx, dy);
  vec2 tn = (m.xy * 2.0 - 1.0) * nk, f = s * (tn.x + dot(n0.xz, s)) + o * sqrt(max(1.0 - dot(tn, tn), 0.0)) * dot(n0.xz, o);
  acc += vec3(f.x, tn.y + n0.y, f.y) * w; alb += a * w; mat += m * w; ws += w;
}
void triAt(float l, float t, vec3 p, vec3 n0, vec3 w, float nk, out vec4 alb, out vec4 mat, out vec3 nW) {
  alb = vec4(0.0); mat = vec4(0.0); vec3 acc = vec3(0.0); float ws = 0.0;
  if (w.x > 0.03) triSide(l, t, p, n0, gSA, w.x, nk, alb, mat, acc, ws);
  if (w.y > 0.03) {
    float sg = n0.y < 0.0 ? -1.0 : 1.0;
    vec2 uv = vec2(p.x * sg, p.z) * t, dx = vec2(gDpx.x * sg, gDpx.z) * t, dy = vec2(gDpy.x * sg, gDpy.z) * t;
    vec4 a = textureGrad(tAlb, vec3(uv, l), dx, dy), m = textureGrad(tLNrm, vec3(uv, l), dx, dy);
    vec2 tn = (m.xy * 2.0 - 1.0) * nk; tn.x *= sg;
    acc += vec3(tn.x + n0.x, sqrt(max(1.0 - dot(tn, tn), 0.0)) * n0.y, tn.y + n0.z) * w.y; alb += a * w.y; mat += m * w.y; ws += w.y;
  }
  if (w.z > 0.03) triSide(l, triTurned(t), p, n0, gSB, w.z, nk, alb, mat, acc, ws);
  alb /= ws; mat /= ws; nW = normalize(acc);
}
`;

const ROCK_PARS = `
precision highp sampler2DArray;
uniform sampler2DArray tAlb, tLNrm;
uniform sampler2D tNoise;
uniform float uWet;
uniform vec3 uAvgC, uAvgR;
${PAT_GLSL}
varying vec3 vRWPos;
varying vec3 vRWNrm;
varying vec3 vRest;
varying vec3 vRestN;
flat varying float vMoved;
mat3 rFrame(vec3 x, vec3 y) { vec3 t = normalize(x), n = normalize(cross(x, y)); return mat3(t, cross(n, t), n); }
vec3 gDpx, gDpy, rN; float rAO, rMoss, rRough;
float rLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
${TRI_GLSL}`;

export function makeEarthMaterial(layers, wet, layer = LAYER.soil) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { tAlb: { value: layers.albedo }, tLNrm: { value: layers.normal }, uWet: wet, uAvgE: { value: layers.avg[layer] } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOP, vON;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vOP = position; vON = normal;
#ifdef USE_INSTANCING
vOP *= length(instanceMatrix[0].xyz); vOP.xz += fract(float(gl_InstanceID) * vec2(0.618034, 0.414214)) * 5.0;
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray tAlb, tLNrm; uniform float uWet; uniform vec3 uAvgE;
varying vec3 vOP, vON;
float eRough, eAO; vec2 eN;`)
      .replace('#include <map_fragment>', `{
  vec3 q = vOP / 1.1, w = pow(abs(normalize(vON)), vec3(4.0)); w /= w.x + w.y + w.z;
  vec4 a = texture(tAlb, vec3(q.zy, ${layer}.0)) * w.x + texture(tAlb, vec3(q.xz, ${layer}.0)) * w.y + texture(tAlb, vec3(q.xy, ${layer}.0)) * w.z;
  vec4 m = texture(tLNrm, vec3(q.zy, ${layer}.0)) * w.x + texture(tLNrm, vec3(q.xz, ${layer}.0)) * w.y + texture(tLNrm, vec3(q.xy, ${layer}.0)) * w.z;
  diffuseColor.rgb *= clamp(a.rgb / uAvgE, 0.15, 2.2) * (1.0 - 0.45 * uWet);
  eN = m.xy * 2.0 - 1.0; eAO = m.a; eRough = mix(0.95, m.b, 0.4) - 0.4 * uWet;
}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = eRough;')
      .replace('#include <normal_fragment_maps>', `{
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition), t = normalize(dx - normal * dot(normal, dx)), b = cross(normal, t);
  normal = normalize(normal + (t * eN.x + b * eN.y) * 1.3);
}`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= eAO; reflectedLight.indirectSpecular *= eAO;');
  };
  mat.customProgramCacheKey = () => 'earth-' + layer;
  return mat;
}

const BIG = pp(5.2), FINE = LAYER_TILE[LAYER.rock];
export function makeRockMaterial(layers, { noise, wet }) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, vertexColors: true });
  const uniforms = { tAlb: { value: layers.albedo }, tLNrm: { value: layers.normal }, tNoise: noise, uWet: wet, uAvgC: { value: layers.avg[LAYER.cliff] }, uAvgR: { value: layers.avg[LAYER.rock] }, uPat: PAT };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRest;\nattribute vec3 aRestN;\nvarying vec3 vRWPos;\nvarying vec3 vRWNrm;\nvarying vec3 vRest;\nvarying vec3 vRestN;\nflat varying float vMoved;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
  vRWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vRWNrm = normalize(mat3(modelMatrix) * objectNormal);
  bool own = aRest.w < 0.5;
  vRest = own ? (modelMatrix * vec4(aRest.xyz, 1.0)).xyz : vRWPos;
  vRestN = own ? normalize(mat3(modelMatrix) * aRestN) : vRWNrm;
  vMoved = own && distance(aRest.xyz, transformed) > 1e-4 ? 1.0 : 0.0;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + ROCK_PARS)
      .replace('#include <color_fragment>', '')
      .replace('#include <map_fragment>', `
{
  float lodK = exp2(giLod), dist = length(vRWPos - cameraPosition);
  gDpx = dFdx(vRest) * lodK; gDpy = dFdy(vRest) * lodK;
  vec3 n = normalize(vRestN), p = vRest + vec3(uPat.x, 0.0, uPat.y);
  vec3 w = triW(n, 1.0, 6.0);
  vec4 ca, cm, fa, fm; vec3 cN, fN;
  triAt(${LAYER.cliff}.0, ${(1 / BIG).toFixed(8)}, p, n, w, 1.0, ca, cm, cN);
  triAt(${LAYER.rock}.0, ${(1 / FINE).toFixed(8)}, p, n, w, 1.0, fa, fm, fN);
  vec3 big = ca.rgb / uAvgC, fine = fa.rgb / uAvgR;
  vec4 nz = textureGrad(tNoise, p.xz / ${ppf(3.1)} + p.y * 0.23, gDpx.xz / ${ppf(3.1)}, gDpy.xz / ${ppf(3.1)});
  vec4 nb = textureGrad(tNoise, p.xz / ${ppf(11)} + p.y * 0.09, gDpx.xz / ${ppf(11)}, gDpy.xz / ${ppf(11)});
  vec3 ph = pow(max(big, vec3(0.03)), vec3(0.85)) * clamp(fine, 0.2, 2.4);
  vec3 c = vColor.rgb * mix(vec3(rLum(ph)), ph, 0.8) * (0.82 + 0.4 * nb.g);
  rN = normalize(cN + (fN - n) * 0.9);
  rAO = mix(1.0, cm.a, 0.8) * mix(1.0, fm.a, 0.75);
  float h = ca.a * 0.55 + fa.a * 0.45, north = clamp(-dot(n.xz, vec2(0.41, -0.91)), 0.0, 1.0);
  float drive = smoothstep(0.2, 0.95, rN.y) * 0.75 + vColor.a * 0.5 + north * 0.22 + (1.0 - rAO) * 0.35 + (nz.r - 0.5) * 0.9 + (nb.a - 0.5) * 0.6 + (h - 0.5) * 0.3;
  rMoss = smoothstep(0.98, 1.22, drive);
  vec3 moss = mix(vec3(0.052, 0.068, 0.024), vec3(0.135, 0.142, 0.052), clamp(nz.g * 0.7 + fa.a * 0.5, 0.0, 1.0)) * (0.55 + 0.75 * fa.a);
  c = mix(c, moss, rMoss * 0.92);
  float damp = uWet * (0.75 + 0.25 * smoothstep(-0.2, 0.6, vRWNrm.y));
  c *= 1.0 - 0.42 * damp;
  rRough = mix(mix(0.9, fm.b, 0.5), 0.97, rMoss) - 0.42 * damp * (1.0 - 0.7 * rMoss);
  rN = normalize(mix(rN, n, rMoss * 0.3));
  if (vMoved > 0.5) rN = rFrame(dFdx(vRWPos), dFdy(vRWPos)) * (transpose(rFrame(gDpx, gDpy)) * rN);
  diffuseColor.rgb = c;
}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(rN, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= rAO; reflectedLight.indirectSpecular *= rAO;');
  };
  mat.customProgramCacheKey = () => 'rock-tri-v8';
  return mat;
}
