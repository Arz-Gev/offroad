import * as THREE from 'three';
import { TIRE_FAN, TIRE_ROWS, TIRE_ROW_OFFSET } from '../tire.js';
import { surfaces } from './surface.js';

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

const FRAG_PARS = `
varying float vTireR;
varying vec2 vTireWall;
varying vec3 vTirePos;
varying vec3 vTireNrm;
uniform float uTireDust;
uniform float uTireWet;
uniform float uR;
uniform highp sampler2DArray tTk;
uniform mat3 normalMatrix;
#ifdef TIRE_FACE
uniform highp sampler2DArray tTyre;
#endif
float tireDust = 0.0, tireCave = 1.0;
vec3 tireBend = vec3(0.0);
`;
const FACE = `
{
  vec3 q = vTirePos, qx = dFdx(q), qy = dFdy(q), nn = normalize(vTireNrm + vec3(1e-5, 0.0, 0.0));
  float r = max(length(q.yz), 1e-4);
  vec2 e = q.yz / r;
  float th = atan(e.y, e.x), top = smoothstep(0.55, 0.8, dot(nn.yz, e)), wall = smoothstep(0.55, 0.8, abs(nn.x));
  vec2 dt = vec2(e.x * qx.z - e.y * qx.y, e.x * qy.z - e.y * qy.y) / r, dr = vec2(dot(qx.yz, e), dot(qy.yz, e));
  bool flank = abs(nn.x) > 0.7071;
  float R = uR, k = R / 0.42;
  vec2 tq = flank ? q.zy : vec2(th * R, q.x), tx = flank ? qx.zy : vec2(dt.x * R, qx.x), ty = flank ? qy.zy : vec2(dt.y * R, qy.x);
  tq /= k; tx /= k; ty /= k;
  #ifdef TIRE_FACE
  {
    float s = sign(q.x), v = (r - 0.205) / 0.185;
    vec3 round = vec3(0.0, -e.y, e.x), out1 = vec3(0.0, e);
    if (flank) {
      vec4 t = textureGrad(tTyre, vec3(-s * th * 0.15915494, v, 0.0), vec2(-s * dt.x * 0.15915494, dr.x / 0.185), vec2(-s * dt.y * 0.15915494, dr.y / 0.185));
      float on = wall * (1.0 - smoothstep(0.86, 0.96, v));
      tireBend = (round * -s * (t.r * 2.0 - 1.0) + out1 * (t.g * 2.0 - 1.0)) * on;
      tireCave = mix(1.0, 0.55 + 0.9 * t.b, on);
      diffuseColor.rgb *= mix(1.0, 0.62 + 0.8 * t.b, on);
    } else {
      vec4 t = textureGrad(tTyre, vec3(th * 0.15915494, q.x / 0.27 + 0.5, 1.0), vec2(dt.x * 0.15915494, qx.x / 0.27), vec2(dt.y * 0.15915494, qy.x / 0.27));
      float on = top * smoothstep(0.402, 0.407, r);
      tireBend = (round * (t.r * 2.0 - 1.0) + vec3(1.0, 0.0, 0.0) * (t.g * 2.0 - 1.0)) * on;
      tireCave = mix(1.0, 0.25 + 0.75 * t.b, on);
    }
  }
  #endif
  vec4 g = textureGrad(tTk, vec3(tq * 7.0, 4.0), tx * 7.0, ty * 7.0), d = textureGrad(tTk, vec3(tq * 1.7, 8.0), tx * 1.7, ty * 1.7);
  vec4 c = textureGrad(tTk, vec3(tq * 2.3 + 0.31, 11.0), tx * 2.3, ty * 2.3), p = textureGrad(tTk, vec3(tq * 1.9, 9.0), tx * 1.9, ty * 1.9);
  vec3 a1 = flank ? vec3(0.0, 0.0, 1.0) : vec3(0.0, -e.y, e.x), a2 = flank ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  float gap = (1.0 - smoothstep(0.90, 0.965, vTireR)) * (1.0 - wall), lvl = uTireDust, bead = 1.0 - smoothstep(0.02, 0.3, vTireR);
  float film = lvl * (0.16 + 0.5 * gap + wall * (0.3 + 0.3 * bead)) * (0.35 + 0.8 * d.g + 0.55 * d.r) * (1.35 - 0.6 * tireCave);
  float amt = lvl * (0.1 + 0.78 * gap + 0.3 * wall * (0.35 + d.g) * smoothstep(0.1, 0.9, vTireR)) * (1.0 + 0.35 * uTireWet);
  float m = smoothstep(0.0, 0.1, amt - c.a), m2 = smoothstep(0.0, 0.05, lvl * 0.55 * wall - p.a);
  float mud = max(m, m2);
  tireDust = clamp(max(1.0 - exp(-film * 1.35), mud * 0.96), 0.0, 0.96);
  tireBend = tireBend * (1.0 - 0.8 * mud) + (a1 * (g.r * 2.0 - 1.0) + a2 * (g.g * 2.0 - 1.0)) * 0.22;
  vec4 w = m2 > m ? p : c;
  tireBend += (a1 * (w.r * 2.0 - 1.0) + a2 * (w.g * 2.0 - 1.0)) * 0.8 * mud;
  vec3 soil = mix(vec3(0.27, 0.212, 0.148) * (0.85 + 0.3 * d.b), vec3(0.17, 0.127, 0.086) * (0.5 + w.b), mud) * (1.0 - 0.55 * uTireWet);
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.86 + 0.28 * d.g) * (0.35 + 0.65 * tireCave), soil * (0.5 + 0.5 * tireCave), tireDust);
}`;

function patch(sh, uniforms, depth = false, face = false) {
  Object.assign(sh.uniforms, uniforms);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + GLSL_COMMON + (depth ? '' : 'varying float vTireR;\nvarying vec2 vTireWall;\nvarying vec3 vTirePos;\nvarying vec3 vTireNrm;\n'));
  if (depth) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = tireDeform(position);');
  else sh.vertexShader = sh.vertexShader
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vec3 tirePos = tireDeform(position);
vTireR = tireRf;
vTirePos = (uToWheel * vec4(position, 1.0)).xyz;
vTireNrm = mat3(uToWheel) * objectNormal;
vTireWall = tireWall;
{
  vec3 tn = normalize(objectNormal);
  vec3 t1 = normalize(cross(tn, abs(tn.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), t2 = cross(tn, t1);
  float te = 0.012 * uR * length(uFromWheel[0].xyz);
  vec3 nn = cross(tireDeform(position + t1 * te) - tirePos, tireDeform(position + t2 * te) - tirePos);
  if (dot(nn, nn) > 1e-24) objectNormal = normalize(nn);
}`)
    .replace('#include <begin_vertex>', 'vec3 transformed = tirePos;');
  if (depth) return;
  sh.uniforms.tTk = surfaces.tTk;
  if (face) sh.uniforms.tTyre = surfaces.tTyre;
  sh.fragmentShader = (face ? '#define TIRE_FACE\n' : '') + sh.fragmentShader
    .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
    .replace('#include <map_fragment>', '#include <map_fragment>' + FACE)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize(normal + normalize(normalMatrix * vec3(1.0, 0.0, 0.0)) * tireBend.x + normalize(normalMatrix * vec3(0.0, 1.0, 0.0)) * tireBend.y + normalize(normalMatrix * vec3(0.0, 0.0, 1.0)) * tireBend.z);`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, mix(0.95, 0.5, uTireWet), tireDust);`)
    .replace('#include <aomap_fragment>', `#include <aomap_fragment>
{
  float upper = smoothstep(0.02, 0.3, vTireR) * (1.0 - smoothstep(0.36, 0.56, vTireR));
  float under = smoothstep(0.5, 0.78, vTireR);
  float k = max(1.0 + vTireWall.y * (1.5 * upper - 0.72 * under), 0.0);
  k *= 0.4 + 0.6 * tireCave;
  reflectedLight.indirectDiffuse *= k; reflectedLight.indirectSpecular *= k;
  reflectedLight.directDiffuse *= 1.0 - 0.35 * vTireWall.y * under;
}`);
}

export function createTireMaterial(base = null) {
  const mat = base ? base.clone() : new THREE.MeshStandardMaterial({ color: 0x2f2f30, roughness: 0.8, metalness: 0.0 });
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
  const own = base?.userData.realBlack || null;
  mat.onBeforeCompile = sh => { own?.(sh); patch(sh, uniforms, false, !base); };
  mat.customProgramCacheKey = () => own ? 'tire-deform-v6-real-black' : base ? 'tire-deform-v6' : 'tire-deform-v6-face';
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
