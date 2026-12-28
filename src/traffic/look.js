import * as THREE from 'three';
import { surfaces, TK_VERTEX_PARS, TK_VERTEX, TK_FRAGMENT_PARS } from '../vehicle/model/surface.js';
import { stamped } from '../render/leanUniforms.js';
import { PART as M, TABLES, BIT } from './parts.js';

export const DENT_CARS = 4, DENTS = 4;
export const dents = { value: stamped(new Float32Array(DENT_CARS * DENTS * 8)) };
export const plates = { value: null };
const wet = { value: 0 }, earth = { value: new THREE.Vector3(1, 1, 1) };
export const rainOn = v => { wet.value = v; };
export const soilOn = v => { earth.value.copy(v); };

export function drawPlates() {
  const w = 1024, h = 256, c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d'), A = 'ABCEHKMOPTXY';
  let s = 9176; const r = n => (s = (s * 48271) % 2147483647) % n;
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#0c0d10'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 2.5; g.strokeStyle = '#1a1b1f';
  for (let i = 0; i < 16; i++) {
    const x = (i % 4) * 256, y = (i >> 2) * 64;
    g.strokeRect(x + 5, y + 5, 246, 54);
    g.font = '700 47px "Arial Narrow", "Roboto Condensed", Arial, sans-serif';
    g.fillText(`${A[r(12)]}${A[r(12)]} ${100 + r(900)} ${A[r(12)]}`, x + 128, y + 35, 218);
  }
  const t = plates.value = new THREE.CanvasTexture(c);
  t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace;
  return t;
}

const VERT_PARS = `#include <common>
${TK_VERTEX_PARS}
attribute vec4 aTf;
flat varying vec4 vTfI;
flat varying int vTfM;
varying float vTfA;
varying float vTfCrush;
uniform vec4 uTfDent[${DENT_CARS * DENTS * 2}];`;
const VERT_BEGIN = `#include <begin_vertex>
vTfM = int(aTf.x + 0.5); vTfA = aTf.y / 255.0; vTfCrush = 0.0;
vTfI = getBatchingColor(getIndirectIndex(gl_DrawID));
{
  int slot = (int(vTfI.a + 0.5) / ${BIT.dent}) % 8;
  if (slot > 0) for (int j = 0; j < ${DENTS}; j++) {
    vec4 a = uTfDent[(slot - 1) * ${DENTS * 2} + j * 2], b = uTfDent[(slot - 1) * ${DENTS * 2} + j * 2 + 1];
    if (a.w <= 0.0) continue;
    vec3 q = position - a.xyz;
    float along = dot(q, b.xyz), r = length(q - b.xyz * along) / b.w, d = exp(-r * r * 1.15) * smoothstep(a.w * 1.6 + 0.55, 0.0, along) * a.w;
    float n = sin(q.x * 23.0 + q.y * 17.0 + a.x * 9.0) * sin(q.y * 29.0 - q.z * 19.0 + a.z * 7.0) + 0.6 * sin(q.x * 51.0 - q.z * 43.0) * sin(q.y * 47.0 + 1.3);
    transformed += b.xyz * d * (1.0 + 0.2 * n) + vec3(n, n * 0.7, -n) * d * 0.07;
    vTfCrush += d;
  }
}
${TK_VERTEX}`;

const FRAG_PARS = `#include <common>
${TK_FRAGMENT_PARS}
flat varying vec4 vTfI;
flat varying int vTfM;
varying float vTfA;
varying float vTfCrush;
uniform sampler2D uTfPlates;
uniform vec3 uEarth;
uniform float uTfWet;
${TABLES}
int tfBits, tfM;
float tfLit(int b) { return float((tfBits / b) & 1); }
vec2 tfCell(vec2 q, float f, out float seen) { vec2 u = q * f, w = fwidth(u); seen = clamp(1.4 - 1.6 * max(w.x, w.y), 0.0, 1.0); return fract(u) - 0.5; }`;

const COLOR = `
tfBits = int(vTfI.a + 0.5); tfM = vTfM;
vec4 tfC = TF_C[tfM], tfS = TF_S[tfM];
float tfAO = vTfA, tfWheel = tfLit(${BIT.wheel}), tfBump = tfS.w, tfNear = clamp(1.6 - length(vViewPosition) * 0.05, 0.0, 1.0);
vec3 tfLens = vec3(0.0);
tkInit(vTkPos, vTkNrm);
float tfSpeed = 1.0;
vec4 tfG = tkTap(4.0, 6.0), tfWide = tkTap(8.0, 0.37), tfFine = tkTap(8.0, 2.3);
if (tfM == ${M.paint}) { tfC.rgb = vec3(vTfI.rg, mod(vTfI.b + 0.001, 2.0) - 0.001); if (tfLit(${BIT.metal}) > 0.5) { tfS.x = 0.45; tfC.rgb *= 1.12; tfC.a = 0.4; } }
else if (tfM == ${M.plate}) {
  vec2 u = vec2(vTkPos.x * (vTkPos.z < 0.0 ? -1.0 : 1.0) / 0.52 + 0.5, vTfA);
  float id = float((tfBits / ${BIT.plate}) & 15);
  if (abs(tkN.z) > 0.7) { vec2 c = (vec2(mod(id, 4.0), 3.0 - floor(id / 4.0)) + clamp(u, 0.02, 0.98)) / 4.0; tfC.rgb *= textureGrad(uTfPlates, c, dFdx(u) / 4.0, dFdy(u) / 4.0).r; }
  tfAO = 0.8;
} else if (tfM == ${M.red} || tfM == ${M.amber} || tfM == ${M.white} || tfM == ${M.reflex}) {
  float seen; vec2 q = tfCell(tkQ, 46.0, seen);
  tfLens = vec3(q * 0.34 * seen, 0.0);
  float ring = smoothstep(0.62, 0.1, length(q));
  tfC.rgb *= mix(1.0, 0.78 + 0.45 * ring, seen);
} else if (tfM == ${M.bark}) {
  vec4 a = textureGrad(tTk, vec3(tkQ * vec2(0.9, 5.0), 8.0), tkQx * vec2(0.9, 5.0), tkQy * vec2(0.9, 5.0)), b = textureGrad(tTk, vec3(tkQ * vec2(2.2, 9.0), 8.0), tkQx * vec2(2.2, 9.0), tkQy * vec2(2.2, 9.0));
  float k = a.g * 0.6 + b.r * 0.5;
  tfC.rgb = mix(tfC.rgb * 0.45, vec3(0.2, 0.15, 0.1), k) * (0.8 + 0.5 * fract(sin(floor(vTkPos.y * 3.7) * 12.98) * 43758.5));
  tfAO *= 0.55 + 0.6 * k;
} else if (tfM == ${M.wood}) {
  float r = length(vTkPos.xy - floor(vTkPos.xy * 3.8 + 0.5) / 3.8);
  tfC.rgb *= (0.72 + 0.4 * tfFine.g) * (0.9 + 0.12 * sin(r * 380.0) * tfNear);
} else if (tfM == ${M.tyre}) {
  float ang = atan(vTkPos.z, vTkPos.y), R = length(vTkPos.yz), tread = smoothstep(0.9, 0.97, abs(dot(tkN.yz, vTkPos.yz / max(R, 1e-3)))), w = fwidth(ang * 11.0);
  float cut = smoothstep(0.1, 0.17, abs(fract(ang * 11.0 + abs(vTkPos.x) * 5.0) - 0.5));
  tfAO *= mix(1.0, 0.35 + 0.65 * cut, tread * clamp(1.4 - 3.0 * w, 0.0, 1.0));
} else if (tfM == ${M.board}) { tfC.rgb *= 0.93 + 0.1 * tfWide.g; }
diffuseColor.rgb = tfC.rgb;
float tfDirt = float((tfBits / ${BIT.dirt}) & 15) / 15.0 * tfS.z, tfFilm;
{
  float y = mix(vTkPos.y, 0.42, tfWheel), low = 1.0 - smoothstep(0.22, 1.05, y + 0.36 * (tfWide.g - 0.5)), up = smoothstep(0.45, 0.95, tkN.y) * (1.0 - tfWheel), back = smoothstep(0.5, 0.9, tkN.z) * (1.0 - tfWheel) * step(0.0, vTkPos.z);
  float t = tfDirt * (0.05 + 1.25 * low * low + up * (0.1 + 0.3 * tfWide.g) + back * (0.35 + 0.35 * tfWide.g) * smoothstep(1.7, 0.7, y) + 0.18 * tfWheel) * (0.4 + 0.8 * tfFine.g + 0.5 * tfWide.r);
  tfFilm = (1.0 - exp(-t)) * (1.0 - 0.45 * uTfWet);
  diffuseColor.rgb = mix(diffuseColor.rgb, uEarth * vec3(0.27, 0.225, 0.17) * (0.8 + 0.35 * tfFine.b) * (1.0 - 0.45 * uTfWet), tfFilm);
}`;

const EMIT = `
{
  float side = vTkPos.x < 0.0 ? tfLit(${BIT.left}) : tfLit(${BIT.right}), front = vTkPos.z < 0.0 ? 1.0 - tfLit(${BIT.frontOut}) : 1.0 - tfLit(${BIT.rearOut}), core = 0.45 + 1.1 * smoothstep(0.7, 0.05, length(tfLens.xy) / 0.34);
  if (tfM == ${M.red}) totalEmissiveRadiance += vec3(1.0, 0.03, 0.008) * (0.8 * tfLit(${BIT.tail}) + 2.8 * tfLit(${BIT.brake})) * core * front;
  else if (tfM == ${M.amber}) totalEmissiveRadiance += vec3(1.0, 0.3, 0.015) * 4.0 * side * core * front;
  else if (tfM == ${M.low}) totalEmissiveRadiance += vec3(1.0, 0.93, 0.8) * 7.0 * max(tfLit(${BIT.low}), 0.8 * tfLit(${BIT.high})) * front;
  else if (tfM == ${M.high}) totalEmissiveRadiance += vec3(1.0, 0.95, 0.86) * 12.0 * tfLit(${BIT.high}) * front;
  else if (tfM == ${M.day}) totalEmissiveRadiance += vec3(1.0, 0.98, 0.95) * (4.0 * tfLit(${BIT.day}) + 1.2 * tfLit(${BIT.tail})) * front;
  else if (tfM == ${M.plate} && vTkPos.z > 0.0) totalEmissiveRadiance += diffuseColor.rgb * 0.12 * tfLit(${BIT.tail}) * front;
}`;

function dress(mat, key, glass) {
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { tTk: surfaces.tTk, uTfDent: dents, uTfPlates: plates, uEarth: earth, uTfWet: wet });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', VERT_PARS).replace('#include <begin_vertex>', VERT_BEGIN);
    let f = sh.fragmentShader.replace('#include <common>', FRAG_PARS).replace('#include <color_fragment>', COLOR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(clamp(tfC.a + 0.12 * tfBump * (tfG.a - 0.5), 0.02, 1.0), 0.93, tfFilm);\nroughnessFactor = mix(roughnessFactor, roughnessFactor * 0.55, uTfWet * smoothstep(0.0, 0.7, tkN.y));')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = tfS.x * (1.0 - tfFilm);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = tkBend(normal, (tfG.rg * 2.0 - 1.0) * 0.45 * tfBump * tfNear + tfLens.xy);
if (vTfCrush > 0.004) { vec3 g = cross(dFdx(vViewPosition), dFdy(vViewPosition)); float l = length(g); if (l > 1e-12) { g /= l; if (dot(g, normal) < 0.0) g = -g; normal = normalize(mix(normal, g, min(0.9, vTfCrush * 9.0))); } }`);
    if (glass) f = f
      .replace('#include <opaque_fragment>', `float tfNV = abs(dot(normalize(vViewPosition), normal)), tfFr = pow(1.0 - tfNV, 5.0) * 0.95, tfVeil = clamp(tfFilm * 0.5, 0.0, 0.8);
float tfO = 1.0 - (1.0 - tfS.w) * (1.0 - tfVeil) * (1.0 - tfFr);
gl_FragColor = vec4(totalDiffuse * tfVeil + totalSpecular * (1.0 - tfVeil), tfO);`)
      .replace('#include <fog_fragment>', `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor * gl_FragColor.a, fogFactor );
#endif`).replace('#include <premultiplied_alpha_fragment>', '');
    else f = f.replace('#include <emissivemap_fragment>', EMIT)
      .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
#ifdef USE_CLEARCOAT
  if (vTfCrush > 0.004) clearcoatNormal = normal; else clearcoatNormal = tkBend(clearcoatNormal, (tkTap(4.0, 4.1).rg * 2.0 - 1.0) * 0.03 * tfNear);
#endif`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  material.clearcoat *= tfS.y * (1.0 - tfFilm);
#endif`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
{
  float k = tfAO * tfAO;
  irradiance *= tfAO; iblIrradiance *= tfAO; radiance *= min(1.0, k * 1.35);
  #ifdef USE_CLEARCOAT
    clearcoatRadiance *= min(1.0, k * 1.5);
  #endif
}`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= min(1.0, 0.25 + tfAO); reflectedLight.directSpecular *= min(1.0, 0.1 + tfAO * 1.2);')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\nfloat tfRide = floor(vTfI.b * 0.5 + 0.001);\nif (tfRide > 0.5) gl_FragColor.a = -1.0 - tfRide;`);
    sh.fragmentShader = f;
  };
  return mat;
}

export const solidLook = () => dress(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03 }), 'traffic-solid', false);
export const glassLook = () => dress(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.02, metalness: 0, transparent: true, depthWrite: false, premultipliedAlpha: true }), 'traffic-glass', true);

export function glowLook() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, uniforms: { uPix: { value: 0.0022 }, uHaze: { value: 0.0006 }, uHalo: { value: 0.02 } },
    vertexShader: `
attribute vec4 aAt;
attribute vec4 aDir;
attribute vec3 aCol;
varying vec2 vQ;
varying vec3 vC;
uniform float uPix, uHaze;
void main() {
  vec3 to = cameraPosition - aAt.xyz;
  float dist = length(to), face = dot(to / max(dist, 1e-3), aDir.xyz), spread = smoothstep(-0.05, 0.35, face) * mix(1.0, pow(max(face, 0.0), 6.0), aDir.w);
  float core = max(aAt.w, dist * uPix), power = min(1.0, pow(aAt.w / core, 1.1) * 2.2);
  vC = aCol * spread * power * exp(-dist * uHaze) * smoothstep(1.2, 5.0, dist);
  vec4 p = viewMatrix * vec4(aAt.xyz, 1.0);
  p.xyz *= 1.0 - min(0.5, 0.4 / max(dist, 0.5));
  vQ = position.xy * 10.0;
  p.xy += position.xy * 10.0 * core * (1.0 - min(0.5, 0.4 / max(dist, 0.5)));
  gl_Position = max(vC.r, vC.g) > 0.0008 ? projectionMatrix * p : vec4(2.0, 2.0, 2.0, 1.0);
}`,
    fragmentShader: `
varying vec2 vQ;
varying vec3 vC;
uniform float uHalo;
void main() {
  float r2 = dot(vQ, vQ), edge = max(0.0, 1.0 - r2 / 100.0);
  if (edge <= 0.0) discard;
  gl_FragColor = vec4(vC * (exp(-r2 * 1.6) + uHalo * edge * edge / (0.6 + r2)), 0.0);
}`,
  });
}
