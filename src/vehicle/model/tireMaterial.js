import * as THREE from 'three';
import { TIRE_FAN, TIRE_ROWS, TIRE_ROW_OFFSET } from '../tire.js';

export const TIRE_DUST = { value: 0.6 };
export const TIRE_WET = { value: 0 };

const NF = TIRE_FAN.length, NR = TIRE_ROWS.length;
const FAN0 = TIRE_FAN[0], FANSTEP = TIRE_FAN[1] - TIRE_FAN[0];

const GLSL_COMMON = `
uniform float uProf[${NR * NF}];
uniform float uSpin;
uniform mat4 uToWheel;
uniform mat4 uFromWheel;
uniform float uR;
uniform float uRim;
uniform float uHalfW;
float tireProf(int r, float fk) {
  int k0 = int(floor(fk));
  float t = fk - float(k0);
  float a = (k0 >= 0 && k0 < ${NF}) ? uProf[r * ${NF} + k0] : 0.0;
  float b = (k0 + 1 >= 0 && k0 + 1 < ${NF}) ? uProf[r * ${NF} + k0 + 1] : 0.0;
  return mix(a, b, t);
}
float tireRf = 0.0;
vec2 tireWall = vec2(0.0);
vec3 tireDeform(vec3 pos) {
  vec3 p = (uToWheel * vec4(pos, 1.0)).xyz;
  float cs = cos(uSpin), sn = sin(uSpin);
  vec3 q = vec3(p.x, cs * p.y + sn * p.z, -sn * p.y + cs * p.z);
  float r = length(q.yz);
  tireRf = clamp((r - uRim) / max(uR - uRim, 1e-4), 0.0, 1.0);
  tireWall = vec2(0.0);
  if (r <= uRim) return pos;
  float side = smoothstep(0.45, 0.95, abs(q.x) / uHalfW);
  tireWall.x = side;
  float th = atan(-q.z, -q.y);
  float fk = (th - ${FAN0.toFixed(6)}) / ${FANSTEP.toFixed(6)};
  float xr = clamp(q.x / (uHalfW * ${(2 * TIRE_ROW_OFFSET).toFixed(4)}), -1.0, 1.0);
  float d = max(xr < 0.0 ? mix(tireProf(1, fk), tireProf(0, fk), -xr) : mix(tireProf(1, fk), tireProf(2, fk), xr), 0.0);
  float dB = max(d, 0.55 * max(tireProf(1, fk - 1.5), tireProf(1, fk + 1.5)));
  if (dB <= 0.0) return pos;
  float w = smoothstep(uRim + 0.02 * uR, uRim + 0.55 * (uR - uRim), r);
  vec2 dir = q.yz / r;
  q.yz -= dir * (d * w);
  float wall = smoothstep(0.0, 0.45, tireRf) * (1.0 - 0.75 * smoothstep(0.6, 1.0, tireRf));
  q.x += sign(q.x) * dB * 0.75 * side * wall;
  tireWall.y = side * clamp(dB / (0.22 * (uR - uRim)), 0.0, 1.0);
  p = vec3(q.x, cs * q.y - sn * q.z, sn * q.y + cs * q.z);
  return (uFromWheel * vec4(p, 1.0)).xyz;
}
`;

const DUST = [0.2, 0.156, 0.108];

const RINGS = [0.2, 0.36, 0.7];
const WALL_GLSL = `
float tireDust = 0.0;
float tireHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float tireNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(tireHash(i), tireHash(i + vec3(1,0,0)), f.x), mix(tireHash(i + vec3(0,1,0)), tireHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(tireHash(i + vec3(0,0,1)), tireHash(i + vec3(1,0,1)), f.x), mix(tireHash(i + vec3(0,1,1)), tireHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float tireRing(float at, float w) {
  float aa = fwidth(vTireR) + 1e-4, d = vTireR - at;
  return (1.0 - smoothstep(w, w + aa, abs(d))) * clamp(w / aa, 0.25, 1.0);
}`;

function patch(sh, uniforms, depth = false) {
  Object.assign(sh.uniforms, uniforms);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + GLSL_COMMON + (depth ? '' : 'varying float vTireR;\nvarying vec2 vTireWall;\nvarying vec3 vTirePos;\n'));
  if (depth) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = tireDeform(position);');
  else sh.vertexShader = sh.vertexShader
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vec3 tirePos = tireDeform(position);
vTireR = tireRf;
vTirePos = (uToWheel * vec4(position, 1.0)).xyz;
vTireWall = tireWall;
{
  vec3 tn = normalize(objectNormal);
  vec3 t1 = normalize(cross(tn, abs(tn.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), t2 = cross(tn, t1);
  float te = 0.012 * uR * length(uFromWheel[0].xyz);
  vec3 nn = cross(tireDeform(position + t1 * te) - tirePos, tireDeform(position + t2 * te) - tirePos);
  if (dot(nn, nn) > 1e-24) objectNormal = normalize(nn);
}`)
    .replace('#include <begin_vertex>', 'vec3 transformed = tirePos;');
  if (!depth) sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vTireR;\nvarying vec2 vTireWall;\nvarying vec3 vTirePos;\nuniform float uTireDust;\nuniform float uTireWet;\n' + WALL_GLSL)
    .replace('#include <map_fragment>', `#include <map_fragment>
{
  float ridge = ${RINGS.map(r => `tireRing(${r.toFixed(3)}, 0.016)`).join(' + ')};
  float groove = ${RINGS.map(r => `tireRing(${(r + 0.04).toFixed(3)}, 0.013)`).join(' + ')};
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.25 + vec3(0.035, 0.032, 0.028), min(ridge, 1.0) * vTireWall.x);
  diffuseColor.rgb *= 1.0 - 0.45 * min(groove, 1.0) * vTireWall.x;
  vec3 q = vTirePos;
  vec2 cd = normalize(q.yz + 1e-5);
  float blot = tireNoise(q * 9.0 + 3.0), speck = tireNoise(q * 60.0), rad = tireNoise(vec3(cd * 7.0, vTireR * 1.6 + sign(q.x) * 3.0));
  float gap = 1.0 - smoothstep(0.915, 0.975, vTireR), wall = vTireWall.x * (1.0 - smoothstep(0.86, 0.94, vTireR));
  float film = (0.26 + 0.6 * gap) * (0.45 + 0.8 * blot) + wall * (0.35 * rad - 0.12) + 0.22 * (speck - 0.5);
  tireDust = clamp(film * uTireDust * 1.7, 0.0, 0.94);
  vec3 soil = vec3(${DUST.join(', ')}) * (0.75 + 0.5 * speck) * (1.0 - 0.55 * uTireWet);
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.85 + 0.3 * blot), soil, tireDust);
}`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, mix(0.95, 0.5, uTireWet), tireDust);`)
    .replace('#include <aomap_fragment>', `#include <aomap_fragment>
{
  float upper = smoothstep(0.02, 0.3, vTireR) * (1.0 - smoothstep(0.36, 0.56, vTireR));
  float under = smoothstep(0.5, 0.78, vTireR);
  float k = max(1.0 + vTireWall.y * (1.5 * upper - 0.72 * under), 0.0);
  reflectedLight.indirectDiffuse *= k; reflectedLight.indirectSpecular *= k;
  reflectedLight.directDiffuse *= 1.0 - 0.35 * vTireWall.y * under;
}`);
}

export function createTireMaterial(base) {
  const mat = base?.isMaterial ? base.clone() : new THREE.MeshStandardMaterial({ color: 0xffffff, map: base || null, roughness: 0.78, metalness: 0.0 });
  const uniforms = {
    uProf: { value: new Float32Array(NR * NF) },
    uSpin: { value: 0 },
    uToWheel: { value: new THREE.Matrix4() },
    uFromWheel: { value: new THREE.Matrix4() },
    uR: { value: 0.42 },
    uRim: { value: 0.205 },
    uHalfW: { value: 0.135 },
    uTireDust: TIRE_DUST,
    uTireWet: TIRE_WET,
  };
  mat.userData.uniforms = uniforms;
  const own = base?.isMaterial && base.userData.realBlack ? base.onBeforeCompile : null;
  mat.onBeforeCompile = sh => { own?.(sh); patch(sh, uniforms); };
  mat.customProgramCacheKey = () => own ? 'tire-deform-v5-real-black' : 'tire-deform-v5';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = sh => patch(sh, uniforms, true);
  depth.customProgramCacheKey = () => 'tire-deform-depth-v4';
  mat.userData.depth = depth;
  return mat;
}

export function makeTireMesh(mesh, mat, { toWheel = null, R, rim, width }) {
  const u = mat.userData.uniforms;
  if (toWheel) { u.uToWheel.value.copy(toWheel); u.uFromWheel.value.copy(toWheel).invert(); }
  u.uR.value = R; u.uRim.value = rim; u.uHalfW.value = width / 2;
  mesh.material = mat;
  mesh.customDepthMaterial = mat.userData.depth;
  return mesh;
}

export function setTireContact(mat, w, R, scale, spin) {
  const u = mat.userData.uniforms, out = u.uProf.value;
  u.uSpin.value = spin;
  if (w.rayPen && w.contact) {
    for (let i = 0; i < out.length; i++) out[i] = Math.max(0, w.rayPen[i]) * scale;
    return;
  }
  if (!w.contact || !(w.pen > 0)) { out.fill(0); return; }
  const h = R - w.pen, tilt = w.nTilt || 0;
  for (let r = 0; r < NR; r++) for (let k = 0; k < NF; k++) {
    const c = Math.cos(TIRE_FAN[k] - tilt);
    out[r * NF + k] = c > 0.05 ? Math.max(0, R - h / c) * scale : 0;
  }
}
