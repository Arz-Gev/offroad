import * as THREE from 'three';
import { NR, NS, FAN0, DTH } from '../contact.js';
import { surfaces } from './surface.js';

export const TIRE_DUST = { value: 0.6 };
export const TIRE_WET = { value: 0 };

const NA = NS / 2 + 1, STEP = 2 * DTH;

const GLSL_COMMON = `
uniform vec4 uRing[${2 * NA}];
uniform vec4 uLean;
uniform float uSpin;
uniform mat4 uToWheel;
uniform mat4 uFromWheel;
uniform float uR;
uniform float uRim;
uniform float uHalfW;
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
  float side = smoothstep(0.45, 0.95, abs(q.x) / uHalfW), th = atan(-q.z, -q.y);
  tireWall.x = side;
  float near = exp(-th * th * 1.1), flex = clamp(tireRf / 0.82, 0.0, 1.0);
  float give = flex * (0.5 + 0.5 * flex);
  float f = (th - ${FAN0.toFixed(6)}) / ${STEP.toFixed(6)};
  if (f > 0.0 && f < ${(NA - 1).toFixed(1)}) {
    int k = int(f), i0 = max(k - 1, 0), i2 = k + 1, i3 = min(k + 2, ${NA - 1});
    float t = f - float(k), t2 = t * t, t3 = t2 * t;
    vec4 w = vec4(t2 - 0.5 * (t + t3), 1.0 - 2.5 * t2 + 1.5 * t3, 0.5 * t + 2.0 * t2 - 1.5 * t3, 0.5 * (t3 - t2));
    vec4 a = w.x * uRing[i0] + w.y * uRing[k] + w.z * uRing[i2] + w.w * uRing[i3];
    vec4 b = w.x * uRing[i0 + ${NA}] + w.y * uRing[k + ${NA}] + w.z * uRing[i2 + ${NA}] + w.w * uRing[i3 + ${NA}];
    float x = clamp(q.x / (uHalfW * 0.9), -1.0, 1.0) * 2.0, ax = abs(x);
    vec2 e = x < 0.0 ? a.yx : a.zw;
    float d = max(ax < 1.0 ? mix(b.x, e.x, ax) : mix(e.x, e.y, ax - 1.0), 0.0), out1 = max(x < 0.0 ? b.y : b.z, 0.0);
    q.yz *= 1.0 - d * give / r;
    float u = clamp(tireRf / 0.94, 0.0, 1.0), wall = sin(3.14159265 * pow(u, 0.9)) + 0.22 * smoothstep(0.55, 0.9, u);
    q.x += sign(q.x) * out1 * side * wall;
    tireWall.y = side * clamp(out1 / (0.13 * (uR - uRim)), 0.0, 1.0);
  }
  q.x += uLean.x * near * give;
  float turn = uLean.y * near * give;
  q.yz = vec2(q.y - turn * q.z, q.z + turn * q.y);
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
    uRing: { value: new Float32Array(8 * NA) },
    uLean: { value: new THREE.Vector4(0, 0, 0, 0) },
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
  mat.customProgramCacheKey = () => own ? 'tire-ring-real-black' : base ? 'tire-ring' : 'tire-ring-face';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = sh => patch(sh, uniforms, true);
  depth.customProgramCacheKey = () => 'tire-ring-depth';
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

const row = Array.from({ length: NR }, () => new Float32Array(NA)), wallL = new Float32Array(NA), wallR = new Float32Array(NA);
const SPREAD = [6, 5, 3, 1.5];

export function setTireContact(mat, w, R, scale, spin) {
  const u = mat.userData.uniforms, out = u.uRing.value, lean = u.uLean.value;
  u.uSpin.value = spin;
  if (!w.contact || !(w.pen > 0)) { if (u.on !== 0) { out.fill(0); lean.set(0, 0, 0, 0); u.on = 0; } return; }
  u.on = 1;
  for (let r = 0; r < NR; r++) for (let k = 0; k < NA; k++) {
    let d;
    if (w.ring) { const j = r * NS + 2 * k; d = k === 0 ? w.ring[j] : k === NA - 1 ? w.ring[j - 1] : (w.ring[j - 1] + w.ring[j]) / 2; }
    else { const c = Math.cos(FAN0 + k * STEP); d = c > 0.05 ? R - (R - w.pen) / c : 0; }
    row[r][k] = d > 0 ? d * scale : 0;
  }
  const H = u.uR.value - u.uRim.value, c0 = 0.8 * H, b0 = 0.08 * c0, arc = c0 + 8 / 3 * b0 * b0 / c0;
  for (const [to, a, b] of [[wallL, row[0], row[1]], [wallR, row[NR - 1], row[NR - 2]]]) for (let k = 0; k < NA; k++) {
    let d = 0, n = 0;
    for (let q = -3; q <= 3; q++) { const i = k + q, g = SPREAD[q < 0 ? -q : q]; n += g; if (i >= 0 && i < NA) d += g * (0.6 * a[i] + 0.4 * b[i]); }
    d /= n;
    const c = Math.max(0.15 * c0, c0 - d);
    to[k] = d <= 0 ? 0 : 0.35 * (Math.sqrt(0.375 * c * (arc - c)) - b0) * Math.min(1, d / (0.03 * H)) + 0.36 * d;
  }
  for (let k = 0; k < NA; k++) {
    const o = 4 * k, q = 4 * (NA + k);
    out[o] = row[0][k]; out[o + 1] = row[1][k]; out[o + 2] = row[3][k]; out[o + 3] = row[4][k];
    out[q] = row[2][k]; out[q + 1] = wallL[k]; out[q + 2] = wallR[k];
  }
  const lim = 0.3 * H, soft = w.kEff ? 1 / (0.75 * w.kEff) : 0;
  lean.x += (Math.max(-lim, Math.min(lim, (w.Fy || 0) * soft * scale)) - lean.x) * 0.5;
  lean.y += (Math.max(-0.09, Math.min(0.09, (w.Fx || 0) * soft * 0.35 / R)) - lean.y) * 0.5;
}
