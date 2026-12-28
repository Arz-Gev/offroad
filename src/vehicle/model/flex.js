import * as THREE from 'three';
import { weld, pieces } from './remesh.js';
import { CAP, WIDE, HIT } from './skin.js';
import { stamped } from '../../render/leanUniforms.js';
import { HOLE_PARS, HoleMap, holeUniforms } from './holes.js';

export const MAX_PARTS = 24, MAX_PANES = 28;
export const STRIDE = 32;
const SHEET_EDGE = 0.07, EDGE = 0.17, MOST = 400;
const half = THREE.DataUtils.toHalfFloat;

const VERT = `
attribute float aPart;
attribute vec4 aSkin;
uniform highp sampler3D tFx;
uniform highp sampler2D tSkP, tSkD, tSkR, tSkW;
uniform vec3 uFxLo, uFxK;
uniform float uFx;
uniform mat4 uPart[${MAX_PARTS}];
#ifndef FX_DEPTH
varying vec3 vHurt;
varying vec3 vWear;
flat varying float vPane;
flat varying float vFxPart;
#endif
#ifdef FX_REST
varying vec3 vFxRest;
varying vec3 vFxN;
#endif
#ifdef FX_EDGE
attribute float aRim;
varying float vFxEdge;
#endif
vec3 fxPos = vec3(0.0), fxNrm = vec3(0.0, 1.0, 0.0);
vec4 fxAt(vec3 p) { return textureLod(tFx, (p - uFxLo) * uFxK, 0.0); }
vec3 fxTurn(vec3 q, vec3 v) { vec3 t = 2.0 * cross(q, v); return v + sqrt(max(0.0, 1.0 - dot(q, q))) * t + cross(q, t); }
void fxBend(vec3 p, vec3 n) {
  int id = int(aPart + 0.5);
  fxPos = p; fxNrm = n;
  vec3 hurt = vec3(0.0), worn = vec3(0.0);
  if (uFx > 0.5) {
    vec4 d = fxAt(p), skin = floor(aSkin * 65535.0 + 0.5);
    vec3 hi = floor(skin.xyz / ${CAP}.0);
    float f = skin.w > 0.5 ? dot(hi, vec3(1.0, 4.0, 16.0)) / 63.0 : 0.0;
    hurt.x = d.a;
    if (f < 0.99) {
      fxPos = p + d.xyz;
      #ifndef FX_DEPTH
      if (dot(d.xyz, d.xyz) > 1e-8) {
        n = normalize(n);
        vec3 t1 = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), t2 = cross(n, t1);
        const float e = 0.06;
        vec3 m = cross(t1 * e + fxAt(p + t1 * e).xyz - d.xyz, t2 * e + fxAt(p + t2 * e).xyz - d.xyz);
        fxNrm = dot(m, m) > 1e-12 ? normalize(m) : n;
      }
      #endif
    }
    if (f > 0.0) {
      vec3 at = skin.xyz - hi * ${CAP}.0, w, P = vec3(0.0), N = vec3(0.0);
      w.y = floor(skin.w / 256.0); w.x = skin.w - w.y * 256.0; w.z = 255.0 - w.x - w.y; w /= 255.0;
      for (int k = 0; k < 3; k++) {
        if (w[k] <= 0.0) continue;
        ivec2 c = ivec2(int(at[k]) % ${WIDE}, int(at[k]) / ${WIDE});
        vec3 r = texelFetch(tSkP, c, 0).xyz;
        vec4 o = texelFetch(tSkD, c, 0), q = texelFetch(tSkR, c, 0);
        P += w[k] * (r + fxAt(r).xyz + o.xyz + fxTurn(q.xyz, p - r) * (1.0 + min(0.35, 8.0 * length(o.xyz))));
        N += w[k] * fxTurn(q.xyz, n);
        hurt.yz += w[k] * vec2(o.w, q.w);
        #ifndef FX_DEPTH
        worn += w[k] * texelFetch(tSkW, c, 0).xyz;
        #endif
      }
      fxPos = f < 0.99 ? mix(fxPos, P, f) : P;
      fxNrm = normalize(f < 0.99 ? mix(fxNrm, N, f) : N);
    }
  }
  int part = id % ${STRIDE};
  if (uFx > -0.5 && part > 0) { mat4 M = uPart[part]; fxPos = (M * vec4(fxPos, 1.0)).xyz; fxNrm = mat3(M) * fxNrm; }
  #ifndef FX_DEPTH
  vPane = float(id / ${STRIDE}); vFxPart = float(part);
  vHurt = hurt; vWear = worn;
  #endif
  #ifdef FX_REST
  vFxRest = p; vFxN = n;
  #endif
  #ifdef FX_EDGE
  vFxEdge = aRim * 0.16;
  #endif
}
`;
const PROJECT = `vec4 mvPosition = modelViewMatrix * vec4(fxPos, 1.0);
gl_Position = projectionMatrix * mvPosition;`;
const PROJECT_DEPTH = `{
  vec3 fxN = normal, fxP = transformed;
  #ifdef USE_BATCHING
  mat3 bm = mat3(batchingMatrix);
  fxN = bm * (fxN / vec3(dot(bm[0], bm[0]), dot(bm[1], bm[1]), dot(bm[2], bm[2])));
  fxP = (batchingMatrix * vec4(transformed, 1.0)).xyz;
  #endif
  fxBend(fxP, fxN);
}
${PROJECT}`;
const NORMAL = `vec3 transformedNormal = objectNormal;
{
  vec3 fxP = position;
  #ifdef USE_BATCHING
  mat3 bm = mat3(batchingMatrix);
  transformedNormal /= vec3(dot(bm[0], bm[0]), dot(bm[1], bm[1]), dot(bm[2], bm[2]));
  transformedNormal = bm * transformedNormal;
  fxP = (batchingMatrix * vec4(position, 1.0)).xyz;
  #endif
  fxBend(fxP, transformedNormal);
  transformedNormal = fxNrm;
}
#ifdef USE_TANGENT
vec3 transformedTangent = objectTangent;
#ifdef USE_BATCHING
transformedTangent = mat3(batchingMatrix) * transformedTangent;
#endif
#endif
transformedNormal = normalMatrix * transformedNormal;
#ifdef FLIP_SIDED
transformedNormal = -transformedNormal;
#endif
#ifdef USE_TANGENT
transformedTangent = (modelViewMatrix * vec4(transformedTangent, 0.0)).xyz;
#endif`;
const WORLD = `#include <worldpos_vertex>
#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
worldPosition = modelMatrix * vec4(fxPos, 1.0);
#endif`;

const FRAG = `
varying vec3 vHurt;
varying vec3 vWear;
flat varying float vPane;
float fxBare = 0.0, fxJit = 0.0;
vec2 fxSide = vec2(1.0, 0.0);
mat2 fxAxis(float k) { float a = k * 0.392699082, c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
#define FX_RUB(R, k, f) textureGrad(tTk, vec3(R * q * f + k * 0.37, 8.0), R * qx * f, R * qy * f).a`;
const DENT = `
if (vHurt.z > 0.0008 || vHurt.x > 0.02 || fxBare > 0.0) {
  float k = smoothstep(0.0008, 0.007, vHurt.z);
  vec3 f = cross(dFdx(vViewPosition), dFdy(vViewPosition)), g = tkTap(4.0, 5.0).rgb * 2.0 - 1.0;
  f *= inversesqrt(max(dot(f, f), 1e-20));
  if (dot(f, normal) < 0.0) f = -f;
  f = normalize(mix(normal, f, 0.4 * k) + (g - normal * dot(g, normal)) * (0.05 * k + 0.06 * smoothstep(0.05, 0.8, vHurt.x)) + (tkT * fxSide.x + tkB * fxSide.y) * fxJit);
  normal = f;
  #ifdef USE_CLEARCOAT
  clearcoatNormal = normalize(mix(clearcoatNormal, f, smoothstep(0.0, 0.3, max(k, fxBare))));
  #endif
}`;
const SCUFF = `
{
  vec3 rx = dFdx(vTkRoot), ry = dFdy(vTkRoot);
  float worn = length(vWear);
  if (worn > 0.01 || vHurt.y > 0.01 || vHurt.z > 0.004) {
    float s1 = 0.0, s2 = 0.0, L = min(worn, 1.7), hair = 0.0, prim = 0.0, bare = 0.0;
    if (worn > 0.01) {
      vec3 g = abs(cross(rx, ry));
      vec2 q = vTkRoot.xy, qx = rx.xy, qy = ry.xy, d = vWear.xy;
      if (g.x > max(g.y, g.z)) { q = vTkRoot.zy; qx = rx.zy; qy = ry.zy; d = vWear.zy; }
      else if (g.y > g.z) { q = vTkRoot.xz; qx = rx.xz; qy = ry.xz; d = vWear.xz; }
      d += 1e-4;
      float k = atan(d.y, d.x) * 2.546479089;
      if (k < 0.0) k += 8.0;
      float k0 = min(floor(k), 7.0), k1 = k0 > 6.5 ? 0.0 : k0 + 1.0, t = smoothstep(0.25, 0.75, k - k0);
      mat2 R0 = fxAxis(k0), R1 = fxAxis(k1);
      const vec2 f1 = vec2(0.11, 2.7), f2 = vec2(0.21, 8.5);
      s1 = mix(FX_RUB(R0, k0, f1), FX_RUB(R1, k1, f1), t);
      s2 = mix(FX_RUB(R0, k0, f2), FX_RUB(R1, k1, f2), t);
      fxSide = normalize(vec2(-d.y, d.x));
      hair = smoothstep(0.54, 0.64, s2 + 0.24 * L) * smoothstep(0.0, 0.12, L);
      prim = smoothstep(0.78, 0.9, 0.5 * s1 + 0.35 * s2 + 0.5 * L);
      bare = smoothstep(0.98, 1.12, 0.55 * s1 + 0.35 * s2 + 0.42 * L);
    }
    float fold = smoothstep(0.006, 0.022, vHurt.z), chip = tkTap(4.0, 3.3).a, grain = tkTap(8.0, 5.0).a;
    prim = max(prim, smoothstep(0.6, 0.72, fold * (0.5 + 0.5 * chip + 0.25 * grain)));
    bare = max(bare, smoothstep(0.74, 0.86, fold * (0.45 + 0.45 * chip + 0.3 * grain)));
    vec3 c = diffuseColor.rgb;
    c = mix(c, c * 0.72 + 0.1, 0.65 * hair);
    #ifdef FX_METAL
    c = mix(mix(c, vec3(0.3, 0.305, 0.29), prim), vec3(0.56, 0.56, 0.55), bare);
    roughnessFactor = mix(mix(mix(roughnessFactor, 0.5, 0.6 * hair), 0.78, prim), 0.36, bare);
    metalnessFactor = mix(metalnessFactor * (1.0 - prim), 1.0, bare);
    #else
    prim = max(prim, bare); bare = 0.0;
    c = mix(c, c * 0.5 + vec3(0.1, 0.1, 0.098), prim);
    roughnessFactor = mix(roughnessFactor, 0.8, max(prim, 0.5 * hair));
    #endif
    float mud = smoothstep(0.22, 0.62, vHurt.y * (0.55 + 0.9 * s1)) * 0.86;
    #ifdef TK_MUCK
    if (uMuck.x > 0.0) mud = 0.0;
    #endif
    diffuseColor.rgb = mix(c, vec3(0.105, 0.077, 0.052) * (0.75 + 0.5 * s2), mud);
    roughnessFactor = mix(roughnessFactor, 0.94, mud); metalnessFactor *= 1.0 - mud;
    fxBare = max(max(prim, bare), max(0.5 * hair, mud));
    fxJit = ((s2 - 0.5) * (0.5 * bare + 0.22 * hair) + (s1 - 0.5) * 0.2 * prim) * (1.0 - mud);
  }
}`;
const MUCK_AT = '\n#define TK_MUCK_HERE';
const PIERCED = `
fxHoles(vTkRoot, vFxPart);
if (fxHalo > 0.01) {
  #ifdef FX_METAL
  vec3 lip = vec3(0.6, 0.6, 0.59);
  float shine = fxLip;
  #else
  vec3 lip = diffuseColor.rgb * 0.5 + vec3(0.07);
  float shine = 0.0;
  #endif
  diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.5 * fxHalo), lip, fxLip) * (1.0 - fxDark);
  roughnessFactor = mix(mix(roughnessFactor, 0.85, 0.6 * fxHalo), mix(0.8, 0.34, shine), fxLip);
  metalnessFactor = mix(metalnessFactor, shine, fxLip) * (1.0 - fxDark);
  fxBare = max(fxBare, max(fxLip, fxDark));
}`;
const HOLED = '\nflat varying float vFxPart;\n' + HOLE_PARS;
const PANE_PARS = `flat varying float vPane;
varying float vFxEdge;
uniform vec4 uPane[${MAX_PANES}];
float fxCrack = 0.0;
float fxHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fxLine(float d, float w, float px) { return (1.0 - smoothstep(w, w + px, abs(d))) * min(1.0, 0.35 + 1.3 * w / px); }
vec2 fxDh = vec2(0.0);
void fxShatter(vec3 rest, vec3 n) {
  vec4 S = uPane[int(vPane + 0.5)];
  vec3 q = rest - S.xyz, a = abs(n);
  vec2 c = a.x > max(a.y, a.z) ? q.zy : a.y > a.z ? q.xz : q.xy, cx = dFdx(c), cy = dFdy(c);
  if (S.w > 1.5) {
    float s = c.x * 0.8 + c.y * 1.3, bite = fxHash(vec2(floor(s * 23.0), S.x * 9.0)), tooth = abs(fract(s * 23.0) - 0.5) * 2.0;
    if (vFxEdge > 0.003 + 0.01 * fxHash(floor(c / 0.006)) + 0.045 * bite * bite * bite * (1.0 - tooth)) discard;
    fxCrack = 0.16 + 0.34 * fxHash(floor(c / 0.005));
    return;
  }
  if (S.w < 0.01) return;
  const float N = 19.0, W = 6.2831853 / N;
  float r = length(c), px = max(length(cx), length(cy)), reach = 0.25 + S.w * 1.45, t = (atan(c.y, c.x) / 6.2831853 + 0.5) * N + 3.0 * S.x, u = 1.6 * log2(1.0 + r / 0.05), k = floor(u);
  float r0 = 0.05 * (exp2(k / 1.6) - 1.0), r1 = 0.05 * (exp2((k + 1.0) / 1.6) - 1.0), f = (r - r0) / (r1 - r0), i = mod(floor(t), N), x = fract(t) - 0.5;
  float len = reach * (0.3 + 0.85 * fxHash(vec2(i, 7.0))), root = (fxHash(vec2(i, 3.0)) - 0.5) * 0.44, off = root + mix(fxHash(vec2(i, k)), fxHash(vec2(i, k + 1.0)), f) * 0.16 - 0.08;
  float ray = fxLine((x - off) * W * r, 0.00045, px) * step(r, len) * (0.5 + 0.5 * fxHash(vec2(i, k + 20.0)));
  float fork = len * (0.25 + 0.4 * fxHash(vec2(i, 11.0))), way = fxHash(vec2(i, 13.0)) < 0.5 ? -1.0 : 1.0;
  ray = max(ray, fxLine((x - off - way * 0.3 * (1.0 - fork / max(r, fork))) * W * r, 0.0004, px) * step(fork, r) * step(r, len * 0.9) * (0.4 + 0.5 * fxHash(vec2(i, k + 40.0))));
  float j = floor(t - 0.5), g = mod(j, N), phi = (t - j - 1.0) * W, web = 0.0;
  for (float m = 0.0; m < 1.5; m += 1.0) {
    float e = k + m, R = 0.05 * (exp2(e / 1.6) - 1.0) * (0.86 + 0.28 * fxHash(vec2(g, e + 60.0))), lean = (fxHash(vec2(g, e + 80.0)) - 0.5) * 0.7;
    if (e > 0.5 && fxHash(vec2(g, e + 100.0)) < 1.05 - 0.75 * R / (reach * 0.6)) web = max(web, fxLine(r * cos(phi) - R * (cos(0.5 * W) + lean * sin(phi)), 0.0004, px) * (0.45 + 0.55 * fxHash(vec2(g, e + 120.0))));
  }
  float core = 0.018 + 0.05 * S.w, grain = fxHash(floor(c / 0.004)), mash = 1.0 - smoothstep(0.35 * core, core * (0.8 + 0.4 * fxHash(vec2(i, 17.0))), r);
  fxCrack = max(max(ray, web), mash * mix(0.45 + 0.5 * grain, 0.7, smoothstep(0.002, 0.006, px)));
  vec2 tilt = (vec2(fxHash(vec2(g, k + 140.0)), fxHash(vec2(g, k + 160.0))) - 0.5) * 0.1 * smoothstep(reach * 0.85, 0.05, r);
  fxDh = vec2(dot(tilt, cx), dot(tilt, cy));
}
vec3 fxFacet(vec3 N, vec3 P) {
  vec3 sx = dFdx(P), sy = dFdy(P), a = cross(sy, N), b = cross(N, sx);
  float d = dot(sx, a);
  return abs(d) > 1e-12 ? normalize(abs(d) * N - sign(d) * (fxDh.x * a + fxDh.y * b)) : N;
}
`;

function weave(sh, u, kind) {
  Object.assign(sh.uniforms, u);
  const metal = kind === 'metal';
  if (metal) kind = 'sheet';
  sh.vertexShader = (kind === 'pane' || kind === 'solid' ? '#define FX_REST\n' : '') + (kind === 'pane' || kind === 'glass' ? '#define FX_EDGE\n' : '') + sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT)
    .replace('#include <defaultnormal_vertex>', NORMAL).replace('#include <project_vertex>', PROJECT).replace('#include <worldpos_vertex>', WORLD);
  let f = sh.fragmentShader;
  if (kind === 'sheet' || kind === 'solid') f = `#define CAB_REST ${kind === 'sheet' ? 'vTkRoot' : 'vFxRest'}\n` + f;
  const at = (a, b) => { f = f.replace(a, b); };
  if (kind === 'sheet') {
    at('#include <common>', '#include <common>\n' + (metal ? '#define FX_METAL\n' : '') + FRAG + HOLED);
    if (f.includes(MUCK_AT)) { at(MUCK_AT, SCUFF + MUCK_AT); at('#include <normal_fragment_begin>', PIERCED + '\n#include <normal_fragment_begin>'); }
    else at('#include <normal_fragment_begin>', SCUFF + PIERCED + '\n#include <normal_fragment_begin>');
    at('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (!(dot(normal, normal) > 0.25 && dot(normal, normal) < 4.0)) normal = nonPerturbedNormal;\nnormal = fxLean(normal, -vViewPosition);');
    at('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = min(max(gl_FragColor.rgb, 0.0), 900.0);');
    at('#include <lights_physical_fragment>', DENT + `\n#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat *= 1.0 - fxBare;
#endif`);
  } else if (kind === 'glass') {
    at('#include <common>', '#include <common>\n' + PANE_PARS + HOLED);
    at('#include <roughnessmap_fragment>', 'fxHoles(vTkRoot, vFxPart);\nfxShatter(vTkRoot, tkN);\nfxCrack = max(fxCrack, max(fxLip * 0.9, fxStar));\n#include <roughnessmap_fragment>');
    at('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = fxFacet(normal, -vViewPosition);');
    at('gl_FragColor = vec4( totalDiffuse * tkVeil', `tkVeil = max(tkVeil, fxCrack * 0.9);
totalDiffuse = mix(totalDiffuse, (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * vec3(2.4, 2.95, 4.0), fxCrack);
tkA = max(tkA, fxCrack * 0.85);
gl_FragColor = vec4( totalDiffuse * tkVeil`);
  } else if (kind === 'pane') {
    at('#include <common>', '#include <common>\nvarying vec3 vFxRest;\nvarying vec3 vFxN;\n' + PANE_PARS + HOLED);
    at('#include <roughnessmap_fragment>', 'fxHoles(vFxRest, vFxPart);\nfxShatter(vFxRest, normalize(vFxN));\nfxCrack = max(fxCrack, max(fxLip * 0.9, fxStar));\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.8, 0.8), fxCrack);\n#include <roughnessmap_fragment>');
    at('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - fxCrack;');
    at('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = fxFacet(normal, -vViewPosition);\nvec3 fxOut = normalize(vNormal) * (dot(vFxN, vFxRest - vec3(0.0, 1.2, 0.4)) < 0.0 ? -1.0 : 1.0);\nbool fxIn = dot(fxOut, vViewPosition) < 0.0;\nif (fxIn) normal = fxOut;');
    at('#include <opaque_fragment>', 'if (fxIn) outgoingLight += (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * 3.0 * fxCrack;\ndiffuseColor.a = max(gl_FrontFacing ? diffuseColor.a : tkCover, fxCrack * 0.8);\n#include <opaque_fragment>');
  } else if (kind === 'solid') {
    at('#include <common>', '#include <common>\nvarying vec3 vFxRest;' + HOLED);
    at('#include <roughnessmap_fragment>', 'fxHoles(vFxRest, vFxPart);\ndiffuseColor.rgb *= (1.0 - fxDark) * (1.0 - 0.55 * fxLip);\n#include <roughnessmap_fragment>');
  } else if (kind === 'lens') {
    at('#include <common>', `#include <common>\nflat varying float vPane;\nuniform vec4 uPane[${MAX_PANES}];`);
    at('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (uPane[int(vPane + 0.5)].w > 0.5) { totalEmissiveRadiance *= 0.0; diffuseColor.rgb *= 0.25; }');
  }
  sh.fragmentShader = f;
}

const _b = new THREE.Box3(), _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _p = new THREE.Vector3(), _v = new THREE.Vector3();
const holds = (box, b) => b.max.x - b.min.x >= (box[6] || 0) && b.min.x >= box[0] && b.max.x <= box[1] && b.min.y >= box[2] && b.max.y <= box[3] && b.min.z >= box[4] && b.max.z <= box[5];
const tagOf = (parts, panes, b, m, lens) => {
  const pane = panes.findIndex(p => (p.lamp ? lens : m.transparent) && p.in.some(q => holds(q, b))) + 1;
  let part = parts.findIndex(p => p.in.some(q => holds(q, b))) + 1;
  if (!part && pane && panes[pane - 1].on) part = parts.findIndex(p => p.name === panes[pane - 1].on) + 1;
  return part + STRIDE * pane;
};

export function tagMeshes(root, parts, panes, lenses) {
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  root.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    _b.copy(o.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(_inv, o.matrixWorld));
    let tag;
    for (let q = o; q && q !== root; q = q.parent) if (q.userData.part !== undefined) { tag = parts.findIndex(p => p.name === q.userData.part) + 1; break; }
    o.userData.tag = tag ?? tagOf(parts, panes, _b, o.material, lenses.has(o.material));
  });
}

function read(geo) {
  const attrs = {}, sizes = {};
  for (const [k, a] of Object.entries(geo.attributes)) {
    if (k === 'aSkin') continue;
    const s = sizes[k] = a.itemSize, A = attrs[k] = new Float32Array(a.count * s);
    if (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute) A.set(a.array.subarray(0, A.length));
    else for (let i = 0, o = 0; i < a.count; i++) for (let j = 0; j < s; j++) A[o++] = a.getComponent(i, j);
  }
  return { attrs, sizes, index: geo.index ? Uint32Array.from(geo.index.array.subarray(0, geo.index.count)) : null };
}

function carve(poly, box, W, out) {
  for (let k = 0; k < 6; k++) {
    const axis = W + (k >> 1), at = box[k], sign = k & 1 ? 1 : -1, far = [], keep = [];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length], da = (a[axis] - at) * sign, db = (b[axis] - at) * sign;
      (da > 0 ? far : keep).push(a);
      if ((da > 0) !== (db > 0)) { const f = da / (da - db), m = a.map((x, q) => x + (b[q] - x) * f); far.push(m); keep.push(m); }
    });
    if (far.length > 2) out.push(far);
    if (keep.length < 3) return null;
    poly = keep;
  }
  return poly;
}

export function tagShell(shell, root, parts, panes, lenses) {
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  const list = [], cuts = parts.flatMap((p, i) => (p.cut || []).map(q => [q, i + 1]));
  shell.traverse(o => { if (o.isMesh) list.push(o); });
  for (const o of list) {
    const M = new THREE.Matrix4().multiplyMatrices(_inv, o.matrixWorld), { attrs, sizes, index } = read(o.geometry), names = Object.keys(attrs), n = index ? index.length : attrs.position.length / 3, W = names.reduce((s, k) => s + sizes[k], 0);
    const at = new Float32Array(n * 3), corner = c => { const i = index ? index[c] : c, v = []; for (const k of names) for (let j = 0; j < sizes[k]; j++) v.push(attrs[k][i * sizes[k] + j]); v.push(at[c * 3], at[c * 3 + 1], at[c * 3 + 2]); return v; };
    for (let c = 0; c < n; c++) _p.fromArray(attrs.position, (index ? index[c] : c) * 3).applyMatrix4(M).toArray(at, c * 3);
    const { id, first } = weld(at, n), find = pieces(id, n / 3, first.length), boxes = new Map(), tags = new Map(), lens = lenses.has(o.material);
    for (let i = 0; i < first.length; i++) { const r = find(i); let b = boxes.get(r); if (!b) boxes.set(r, b = new THREE.Box3()); b.expandByPoint(_p.fromArray(at, first[i] * 3)); }
    for (const [r, b] of boxes) tags.set(r, tagOf(parts, panes, b, o.material, lens));
    const out = names.map(() => []), tag = [];
    const emit = (poly, t) => {
      for (let k = 2; k < poly.length; k++) for (const v of [poly[0], poly[k - 1], poly[k]]) { let q = 0; names.forEach((_, i) => { for (let j = 0; j < sizes[names[i]]; j++) out[i].push(v[q++]); }); tag.push(t); }
    };
    const place = (poly, t, k) => {
      for (; k < cuts.length; k++) {
        const [q, part] = cuts[k], [x0, x1, y0, y1, z0, z1] = q;
        if ([[0, x0, x1], [1, y0, y1], [2, z0, z1]].some(([a, l, h]) => poly.every(v => v[W + a] <= l) || poly.every(v => v[W + a] >= h))) continue;
        const rest = [], mine = carve(poly, q, W, rest);
        if (mine) emit(mine, t + part);
        for (const r of rest) place(r, t, k + 1);
        return;
      }
      emit(poly, t);
    };
    for (let c = 0; c < n; c += 3) {
      const t = tags.get(find(id[c])), poly = [corner(c), corner(c + 1), corner(c + 2)];
      if (t % STRIDE || !cuts.length) emit(poly, t); else place(poly, t, 0);
    }
    const g = new THREE.BufferGeometry();
    names.forEach((k, i) => g.setAttribute(k, new THREE.BufferAttribute(Float32Array.from(out[i]), sizes[k])));
    g.setAttribute('aPart', new THREE.BufferAttribute(Float32Array.from(tag), 1));
    if (o.material.transparent) { g.applyMatrix4(M); o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.setScalar(1); o.updateMatrix(); root.add(o); o.userData.bend = true; }
    g.computeBoundingSphere();
    o.geometry = g;
  }
}

class Skinner {
  constructor() {
    this.w = new Worker(new URL('./skin.worker.js', import.meta.url), { type: 'module' });
    this.ready = false; this.busy = false; this.state = []; this.live = 0; this.turn = 0; this.due = false; this.got = null;
    this.hits = new Float32Array(MOST * HIT);
    this.w.onmessage = ({ data: m }) => {
      if (m.type === 'built') { this.ready = m.n > 0; this.built(m); return; }
      this.busy = false; this.live = m.live; if (m.turn === this.turn) { this.state = m.state; this.cost = m.cost; }
      if (m.did && m.turn === this.turn) { if (this.got) this.w.postMessage({ type: 'spare', pack: this.got }, [this.got.buffer]); this.got = m.pack; } else this.w.postMessage({ type: 'spare', pack: m.pack }, [m.pack.buffer]);
    };
  }

  build(meshes, soft, tents, boxes, stuff, panes) {
    return new Promise((done, fail) => { this.built = done; this.w.onerror = fail; this.w.postMessage({ type: 'build', meshes, soft, tents, boxes, stuff, panes }, meshes.flatMap(m => [...Object.values(m.attrs).map(a => a.buffer), ...(m.index ? [m.index.buffer] : [])])); });
  }

  seat({ lo, s, n, X, Y }) { this.turn++; this.got = null; this.live = 0; this.w.postMessage({ type: 'seat', lo, s, n, X, Y }); }

  step(d, n) { this.busy = true; this.w.postMessage({ type: 'step', d, hits: this.hits.slice(0, n * HIT), n, turn: this.turn }); }

  reset() { this.turn++; this.got = null; this.live = 0; this.state = []; this.w.postMessage({ type: 'reset' }); }
}

const SHEET = new Set(['paint', 'black', 'galv', 'chequer', 'chassis', 'olive', 'oliveCab', 'blackMetal', 'orange']);
const depthOf = u => {
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  d.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = '#define FX_DEPTH\n' + sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT).replace('#include <project_vertex>', PROJECT_DEPTH);
  };
  d.customProgramCacheKey = () => 'fx-depth-v4';
  return d;
};

const dots = (type, make) => { const t = new THREE.DataTexture(make(CAP * 4), WIDE, WIDE, THREE.RGBAFormat, type); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };

export class Flex {
  constructor(model, parts = [], panes = [], sheets = [], boxes = []) {
    this.model = model; this.sheets = new Set(sheets); this.boxes = boxes;
    this.parts = parts;
    this.panes = panes;
    const blank = new THREE.Data3DTexture(new Uint16Array(4), 1, 1, 1);
    blank.format = THREE.RGBAFormat; blank.type = THREE.HalfFloatType; blank.needsUpdate = true;
    this.u = { uFx: { value: 0 }, tFx: { value: blank }, uFxLo: { value: new THREE.Vector3() }, uFxK: { value: new THREE.Vector3(1, 1, 1) }, tSkP: { value: dots(THREE.FloatType, n => new Float32Array(n)) }, tSkD: { value: dots(THREE.HalfFloatType, n => new Uint16Array(n)) }, tSkR: { value: dots(THREE.HalfFloatType, n => new Uint16Array(n)) }, tSkW: { value: dots(THREE.HalfFloatType, n => new Uint16Array(n)) },
      uPart: { value: stamped(Array.from({ length: MAX_PARTS }, () => new THREE.Matrix4())) }, uPane: { value: stamped(Array.from({ length: MAX_PANES }, () => new THREE.Vector4(0, 0, 0, 0))) }, ...holeUniforms() };
    this.holes = new HoleMap(this.u);
    this.still = { ...this.u, ...holeUniforms(), uFx: { value: -1 }, uPane: { value: stamped(Array.from({ length: MAX_PANES }, () => new THREE.Vector4(0, 0, 0, 0))) } };
    this.lattice = null; this.shown = -1; this.stamp = 0; this.held = -1;
    this.depth = depthOf(this.u);
    this.depth.userData.twin = depthOf(this.u);
    this.riders = [];
  }

  find() {
    const { model } = this, src = model.body || model.shell, flexible = this.flexible = new Set();
    const take = o => {
      if (!o.isMesh || o.userData.mirror || o.customDepthMaterial || !o.geometry.attributes.normal) return;
      for (let q = o; q && q !== model.root; q = q.parent) if (q.userData.rigid) return;
      flexible.add(o);
    };
    src.traverse(take);
    model.root.children.forEach(o => { if (o.userData.bend) take(o); });
    return flexible;
  }

  async mesh(names, soft) {
    const root = this.model.root, list = [...this.find()];
    root.updateMatrixWorld(true);
    _inv.copy(root.matrixWorld).invert();
    const meshes = list.map(o => {
      const q = read(o.geometry), sheet = this.sheets.has(names.get(o.material) || o.material.name) && !o.material.transparent;
      if (!q.attrs.aPart) { q.attrs.aPart = new Float32Array(q.attrs.position.length / 3).fill(o.userData.tag || 0); q.sizes.aPart = 1; }
      return { ...q, at: [..._m.multiplyMatrices(_inv, o.matrixWorld).elements], sheet, clear: !!o.material.transparent, limit: !soft ? 0 : sheet ? SHEET_EDGE : EDGE };
    });
    const skin = this.skin = new Skinner(), { meshes: done, rest, n } = await skin.build(meshes, soft, this.parts.flatMap((p, i) => (p.fold ? [{ part: i + 1, y0: p.hinge.at[1], z0: p.hinge.at[2], y1: p.latch[1], z1: p.latch[2], zf: p.fold }] : [])), this.boxes, Object.fromEntries(this.parts.flatMap((p, i) => (p.stuff ? [[i + 1, p.stuff]] : []))), Object.fromEntries(this.panes.flatMap((p, i) => (p.lamp ? [] : [[i + 1, p.layered ? 'laminate' : 'glass']]))));
    if (!soft || !n) { skin.w.terminate(); this.skin = null; }
    list.forEach((o, i) => {
      const { attrs, index, coarse, skin: s, rim } = done[i], was = o.geometry.attributes, g = new THREE.BufferGeometry();
      g.userData.coarse = coarse;
      for (const [k, a] of Object.entries(attrs)) g.setAttribute(k, new THREE.BufferAttribute(a, was[k]?.itemSize || 1));
      g.setAttribute('aSkin', new THREE.BufferAttribute(s || new Uint16Array(attrs.position.length / 3 * 4), 4, true));
      if (o.material.transparent) g.setAttribute('aRim', new THREE.BufferAttribute(rim || new Uint8Array(attrs.position.length / 3).fill(255), 1, true));
      g.setIndex(new THREE.BufferAttribute(index, 1));
      g.computeBoundingSphere();
      o.geometry = g;
    });
    this.u.tSkP.value.image.data.set(rest); this.u.tSkP.value.needsUpdate = true;
  }

  dress(names = new Map()) {
    const { model, flexible } = this, live = new Set(), rigid = new Map(), lens = new Set(Object.values(model.lenses).flat());
    const kindOf = m => (lens.has(m) ? 'lens' : /^glass(Clear)?$/.test(names.get(m) || '') ? 'glass' : m.transparent ? 'pane' : this.sheets.has(names.get(m) || m.name) ? 'metal' : m.userData.bodyDirt || SHEET.has(names.get(m)) ? 'sheet' : 'solid');
    const weaveIn = (m, u, kind) => {
      const own = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
      if (kind === 'pane') { m.side = THREE.DoubleSide; m.forceSinglePass = true; }
      m.onBeforeCompile = function (sh, r) { own?.call(this, sh, r); weave(sh, u, kind); };
      m.customProgramCacheKey = () => `${key}|fx14-${kind}`;
      return m;
    };
    for (const o of flexible) {
      live.add(o.material); o.material.userData.fx = /^(chassis|axle)$/.test(names.get(o.material) || '') ? 'beam' : kindOf(o.material);
      if (o.castShadow && !o.material.transparent) o.customDepthMaterial = this.depth;
      o.userData.flex = true;
    }
    model.root.traverse(o => {
      if (!o.isMesh || flexible.has(o) || !live.has(o.material)) return;
      const m = o.material;
      if (!rigid.has(m)) {
        const c = m.clone(), kind = kindOf(m);
        c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey;
        c.userData = { ...m.userData };
        for (const list of Object.values(model.lenses)) if (list.includes(m)) list.push(c);
        rigid.set(m, weaveIn(c, this.still, kind));
      }
      o.material = rigid.get(m);
    });
    for (const m of live) weaveIn(m, this.u, kindOf(m));
    return this;
  }

  ride(o, part = null) {
    const { root } = this.model;
    root.updateMatrixWorld(true);
    const at = root.worldToLocal(o.getWorldPosition(new THREE.Vector3())), holder = new THREE.Group(), up = o.parent;
    up.add(holder); holder.add(o);
    holder.matrixAutoUpdate = false;
    const P = new THREE.Matrix4().multiplyMatrices(_m.copy(root.matrixWorld).invert(), up.matrixWorld);
    this.riders.push({ holder, at, P, I: P.clone().invert(), part: part ? this.parts.findIndex(p => p.name === part) + 1 : 0 });
  }

  ease(fused = []) {
    this.eased = [];
    for (const o of [...this.flexible, ...fused]) {
      const g = o.geometry, { coarse } = g.userData;
      if (!coarse || !o.layers.mask) continue;
      const fine = g.index.array, both = new Uint32Array(coarse.length + fine.length);
      both.set(coarse); both.set(fine, coarse.length);
      g.setIndex(new THREE.BufferAttribute(both, 1));
      this.eased.push([g, coarse.length, fine.length]);
    }
    this.fine = true; this.detail(false);
  }

  detail(on) {
    if (on === this.fine || !this.eased) return;
    this.fine = on;
    for (const [g, a, b] of this.eased) g.setDrawRange(on ? a : 0, on ? b : a);
  }

  attach(lattice) {
    this.lattice = lattice; this.shown = -1; this.stamp++;
    if (!lattice) { this.u.uFx.value = 0; return; }
    const { X, Y, Z, N, lo, s } = lattice;
    this.data = new Uint16Array(N * 4); this.full = new Float32Array(N * 3); this.scuffed = false; this.sentOnce = false;
    this.skin?.seat(lattice);
    this.tex?.dispose();
    const t = this.tex = new THREE.Data3DTexture(this.data, X, Y, Z);
    t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
    t.unpackAlignment = 1; t.needsUpdate = true;
    this.u.tFx.value = this.still.tFx.value = t;
    this.u.uFxLo.value.set(lo[0] - s[0] / 2, lo[1] - s[1] / 2, lo[2] - s[2] / 2);
    this.u.uFxK.value.set(1 / (s[0] * X), 1 / (s[1] * Y), 1 / (s[2] * Z));
    this.near = { i: new Int32Array(8), w: new Float32Array(8) };
  }

  update(crush, loose = null, pos, quat, k) {
    const L = crush.lattice, S = this.skin;
    this.holes.sync(crush.v.shots);
    if (L !== this.lattice) this.attach(L);
    if (L && this.shown !== L.version) { const was = this.shown; this.shown = L.version; this.stamp++; if (!L.bent && was >= 0) { this.scuffed = false; S?.reset(); this.blank(); } this.fill(L); this.due = L.bent; }
    if (L && S) {
      if (loose) loose.felt = S.state;
      if (S.got) { this.show(S.got); S.w.postMessage({ type: 'spare', pack: S.got }, [S.got.buffer]); S.got = null; }
      if (!S.busy) { const n = crush.marks(S.hits, MOST); if (this.due || S.live > 0 || n && crush.rub > 60) { this.due = false; S.step(this.full, n); } }
    }
    if (loose && (loose.wild || loose.stamp !== this.held)) { this.held = loose.stamp; this.stamp++; loose.write(this.u.uPart.value, this.u.uPane.value, pos, quat, k); if (S) for (const g of loose.panes) if (g.level >= 2 !== !!g.told) { g.told = g.level >= 2; if (g.told && !g.d.lamp) S.w.postMessage({ type: 'broke', k: g.i + 101 }); } this.u.uPart.value.rev++; this.u.uPane.value.rev++; }
    if (this.stamp === this.sent) return;
    this.sent = this.stamp; this.detail(this.u.uFx.value > 0);
    for (const r of this.riders) {
      this.moved(r.at, _v);
      _m.makeTranslation(_v.x, _v.y, _v.z);
      if (r.part) _m.premultiply(this.u.uPart.value[r.part]);
      r.holder.matrix.multiplyMatrices(_m, r.P).premultiply(r.I);
      r.holder.matrixWorldNeedsUpdate = true;
    }
  }

  show(pack) {
    ['tSkD', 'tSkR', 'tSkW'].forEach((k, i) => { const t = this.u[k].value; t.image.data.set(pack.subarray(i * CAP * 4, (i + 1) * CAP * 4)); t.needsUpdate = true; });
    this.scuffed = true; this.u.uFx.value = 1; this.stamp++;
  }

  blank() { for (const t of [this.u.tSkD.value, this.u.tSkR.value, this.u.tSkW.value]) { t.image.data.fill(0); t.needsUpdate = true; } }

  fill(L) {
    this.u.uFx.value = L.bent || this.scuffed ? 1 : 0;
    const { d, hurt, N, on, skirt } = L, out = this.data, full = this.full;
    if (!L.bent) { out.fill(0); full.fill(0); this.tex.needsUpdate = true; return; }
    for (let i = 0; i < N; i++) {
      if (!on[i]) continue;
      const a = i * 4, b = i * 3;
      out[a] = half(full[b] = d[b]); out[a + 1] = half(full[b + 1] = d[b + 1]); out[a + 2] = half(full[b + 2] = d[b + 2]); out[a + 3] = half(Math.min(4, hurt[i]));
    }
    for (const [i, near] of skirt) {
      let x = 0, y = 0, z = 0, h = 0;
      for (const j of near) { x += d[j * 3]; y += d[j * 3 + 1]; z += d[j * 3 + 2]; h += hurt[j]; }
      const k = 1 / near.length, a = i * 4, b = i * 3;
      out[a] = half(full[b] = x * k); out[a + 1] = half(full[b + 1] = y * k); out[a + 2] = half(full[b + 2] = z * k); out[a + 3] = half(Math.min(4, h * k));
    }
    this.tex.needsUpdate = true;
  }

  moved(p, out) { return this.lattice?.bent ? this.lattice.moved(p.x, p.y, p.z, out) : out.set(0, 0, 0); }
}

export function plate(root, wheels) {
  const u = holeUniforms(), mats = new Set(), own = new Set(wheels.map(w => w.steer));
  root.traverse(o => { if (!o.isMesh || !o.material.userData?.bodyDirt) return; for (let q = o; q; q = q.parent) if (own.has(q)) return; mats.add(o.material); });
  for (const m of mats) {
    const was = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
    m.onBeforeCompile = function (sh, r) {
      was?.call(this, sh, r);
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFxRest;').replace('#include <project_vertex>', `#include <project_vertex>
#ifdef USE_BATCHING
vFxRest = (batchingMatrix * vec4(transformed, 1.0)).xyz;
#else
vFxRest = vec3(1e3);
#endif`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFxRest;\nfloat fxBare = 0.0;\n' + HOLE_PARS.replace('if (fxDark > 0.5 && foot < 0.02) discard;', ''))
        .replace('#include <normal_fragment_begin>', '#define FX_METAL' + PIERCED.replace('vTkRoot, vFxPart', 'vFxRest, 0.0') + '\n#include <normal_fragment_begin>')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = fxLean(normal, -vViewPosition);');
    };
    m.customProgramCacheKey = () => key + '|plate1';
  }
  return new HoleMap(u);
}
