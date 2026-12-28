import * as THREE from 'three';
import { LAMP_AIR } from '../render/lampAir.js';
import { REFLECT } from '../render/reflect.js';
import { ORDER } from '../render/order.js';
import { MAP_SIZE } from './grid.js';

const LOOP = 512, PATCH = 64, CELL = 0.5, SPAN = PATCH * CELL, NONE = -1e4;
const TOP = { w: 64, h: 176, cell: 0.05 };
export const LAYERS = [
  { n: 26000, box: 16, top: 12, quad: [0, 0], near: [0.35, 1.1], far: [5.2, 8] },
  { n: 15000, box: 64, top: 28, quad: [0.8, 1.6], near: [5, 8], far: [24, 32] },
  { n: 2600, box: 128, top: 56, quad: [3.6, 6.5], near: [20, 34], far: [48, 64] },
];

const PLACE = `
uniform highp sampler2D tHeight, tLevel, tTop, tCanopy, tHere;
uniform vec4 uMap;
uniform vec3 uCam, uCarV, uSun, uAmb, uSunDir, uFlash;
uniform mat4 uCarInv, uCarM;
uniform vec2 uLevelC;
uniform float uFall, uHalfH, uHere, uPour;
uniform vec4 uLampP[4], uLampD[4], uLampC[4];
vec3 beamAt(vec3 P, vec3 look) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 c = uLampC[i].rgb;
    if (c.r + c.g + c.b <= 0.1) continue;
    vec3 v = P - uLampP[i].xyz, f = uLampD[i].xyz;
    float d2 = dot(v, v) + 0.3, d = sqrt(d2), al = dot(v, f) / d, k = d / uLampP[i].w, b;
    if (al <= 0.0) continue;
    if (uLampC[i].w > 0.5) {
      vec3 u = normalize(vec3(0.0, 1.0, 0.0) - f * f.y);
      float el = dot(v, u) / d, az = dot(v, cross(f, u)) / d, low = max(-el, 0.0) / 0.09;
      b = smoothstep(0.04, -0.02, el) / (1.0 + low * low) * exp(-az * az * 11.0) + (uLampC[i].w > 1.5 ? exp(-el * el * 220.0 - az * az * 24.0) : 0.0);
    } else b = smoothstep(uLampD[i].w, mix(uLampD[i].w, 1.0, 0.6), al);
    c *= 0.02 * b / d2 * pow(clamp(1.0 - k * k * k * k, 0.0, 1.0), 2.0) * (1.0 + 2.5 * pow(max(-dot(v, look) / d, 0.0), 6.0));
    sum += c / (1.0 + max(c.r, max(c.g, c.b)) / 2.4);
  }
  return sum;
}
float wHgt(ivec2 g) { g = clamp(g, ivec2(0), ivec2(int(uMap.z) - 1)); return texelFetch(tHeight, ivec2(g.y, g.x), 0).r; }
float wGround(vec2 xz) {
  vec2 f = (xz + uMap.x) / uMap.y;
  ivec2 i = ivec2(floor(f)); vec2 t = f - vec2(i);
  float h00 = wHgt(i), h10 = wHgt(i + ivec2(1, 0)), h01 = wHgt(i + ivec2(0, 1)), h11 = wHgt(i + ivec2(1, 1));
  return t.x + t.y <= 1.0 ? h00 + (h10 - h00) * t.x + (h01 - h00) * t.y : h11 + (h01 - h11) * (1.0 - t.x) + (h10 - h11) * (1.0 - t.y);
}
float wLevel(vec2 xz) {
  vec2 d = abs(xz - uLevelC);
  if (max(d.x, d.y) > ${(SPAN / 2 - CELL).toFixed(1)}) return ${NONE.toFixed(1)};
  return texelFetch(tLevel, ivec2(floor(xz / ${CELL.toFixed(1)})) & ${PATCH - 1}, 0).r;
}
vec3 crowns(vec2 xz) {
  vec2 u = xz / ${MAP_SIZE.toFixed(1)} + 0.5;
  if (u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0) return vec3(0.0);
  vec3 c = textureLod(tCanopy, u, 0.0).rgb;
  return c.r > 0.02 ? vec3(c.r, c.gb / c.r) : vec3(0.0);
}
float carTop(vec2 q) {
  ivec2 g = ivec2(floor(vec2(q.x, -q.y) / ${TOP.cell} + vec2(${TOP.w / 2}.0, ${TOP.h / 2}.0)));
  if (g.x < 0 || g.y < 0 || g.x >= ${TOP.w} || g.y >= ${TOP.h}) return -9.0;
  return texelFetch(tTop, g, 0).r - 10.0;
}
bool sheltered(vec3 P, vec3 V) {
  vec3 q = (uCarInv * vec4(P, 1.0)).xyz;
  if (abs(q.x) > 3.0 || abs(q.z) > 6.5 || q.y > 4.0) return false;
  vec3 d = normalize(mat3(uCarInv) * (uCarV - V));
  for (int i = 0; i < 5; i++) { vec3 r = q + d * (0.12 * float(i * i) + 0.04 * float(i)); if (r.y < carTop(r.xz) - 0.03) return true; }
  return false;
}
vec3 airAt(vec3 P) {
  vec3 look = normalize(P - cameraPosition);
  float to = max(dot(look, uSunDir), 0.0);
  vec3 amb = uAmb;
  if (uHere > 0.5) amb = mix(max(texelFetch(tHere, ivec2(0, 0), 0).rgb, 0.0), uAmb, smoothstep(3.0, 16.0, length(P - uCarM[3].xyz)));
  return amb + uFlash + uSun * (0.1 + 1.6 * pow(to, 8.0)) + beamAt(P, look);
}
vec4 mix4(vec4 p) { p = fract(p * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p += dot(p, p.wzxy + 33.33); return fract((p.xxyz + p.yzzw) * p.zywx); }
float wave2(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7)), dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7)), dot(i + 1.0, vec2(127.1, 311.7)))) * 43758.5);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
`;

const RAIN_VERT = `
uniform float uBox, uTop, uShut;
uniform vec2 uWind, uDrift, uQuad, uNear, uFar;
uniform vec3 uEyeV;
${PLACE}
attribute vec4 aSeed;
attribute vec2 aCorner;
varying vec2 vC;
varying vec4 vS;
varying vec3 vL;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vC = vec2(0.0); vS = vec4(0.0); vL = vec3(0.0);
  float mm = min(0.7 - 0.85 * log(1.0 - 0.985 * aSeed.y), 5.0), fall = 9.65 - 10.3 * exp(-0.6 * mm);
  vec3 P;
  P.xz = mod(aSeed.xz * uBox + uDrift - uCam.xz + 0.5 * uBox, uBox) - 0.5 * uBox + uCam.xz;
  P.y = uCam.y + mod((aSeed.w - fract(uFall * floor(fall / uTop * ${LOOP}.0 + 0.5) / ${LOOP}.0)) * uTop - uCam.y + 0.4 * uTop, uTop) - 0.4 * uTop;
  vec4 h = mix4(aSeed * 917.0 + 3.1);
  vec3 V = vec3(uWind.x, -fall, uWind.y);
  V.xz += (vec2(wave2(P.xz * 0.35 + uFall * 0.7), wave2(P.zx * 0.35 - uFall * 0.6)) - 0.5) * (1.1 + 0.25 * length(uWind)) + (h.xy - 0.5) * 0.7;
  vec3 a = (viewMatrix * vec4(P, 1.0)).xyz;
  float dist = -a.z, reach = length(P - uCam);
  if (dist < 0.2) return;
  float A = smoothstep(uNear.x, uNear.y, reach) * smoothstep(uFar.y, uFar.x, reach);
  if (A < 0.004) return;
  vec2 lim = vec2(1.0 / projectionMatrix[0][0], 1.0 / projectionMatrix[1][1]) * dist + 1.0 + uQuad.y;
  if (abs(a.x) > lim.x || abs(a.y) > lim.y) return;
  bool many = uQuad.x > 0.0;
  float gust = wave2((P.xz - uDrift) / 13.0 + 7.0) * 0.6 + wave2((P.xz - uDrift) / 41.0) * 0.4;
  A *= mix(1.0, smoothstep(0.1, 0.9, gust) * 1.6, many ? 0.25 + 0.35 * uPour : 0.2);
  float ground = max(wGround(P.xz), wLevel(P.xz));
  if (P.y < ground + (many ? 0.25 : 0.0)) return;
  vec3 cn = crowns(P.xz);
  float under = cn.x * smoothstep(cn.z, mix(cn.y, cn.z, 0.4), P.y);
  if (h.z < 0.85 * under || sheltered(P, V)) return;
  vec3 W = mat3(viewMatrix) * (V - uEyeV);
  float speed = length(W), len = speed * uShut;
  A *= pow(min(1.0, 9.0 / speed), many ? 1.0 : 0.65);
  vec3 b = a - W * (many ? uQuad.y / speed : uShut);
  b.z = min(b.z, -0.15); a.z = min(a.z, -0.15);
  vec2 pa = a.xy / -a.z, pb = b.xy / -b.z, d = pa - pb;
  float L = length(d), px = 1.0 / (projectionMatrix[1][1] * uHalfH);
  d = L > 1e-6 ? d / L : vec2(0.0, -1.0);
  float real = 0.0012 * mm / dist, w;
  if (many) {
    w = 0.5 * uQuad.x / dist;
    float cols = clamp(floor(2.0 * w / (1.7 * px)), 1.0, 40.0), cw = 2.0 * w / cols;
    vS = vec4(cols, min(1.45 * len / uQuad.y, 0.9), A * min(1.0, 2.0 * real / cw * 2.8), h.w);
  } else {
    float blur = 0.0016 * max(0.0, 1.0 / dist - 0.35);
    w = max(real + blur, 0.62 * px);
    vS = vec4(0.0, px / max(L, px), A * min(1.0, real / w), h.w);
  }
  vec2 n = vec2(-d.y, d.x), s = mix(pb - d * (many ? 0.0 : w), pa + d * (many ? 0.0 : w), aCorner.y) + n * aCorner.x * w;
  float z = mix(b.z, a.z, aCorner.y);
  gl_Position = projectionMatrix * vec4(s * -z, z, 1.0);
  vC = aCorner;
  vL = airAt(P) * (1.0 - 0.55 * under);
}`;
const RAIN_FRAG = `
uniform float uSolid, uGain;
uniform vec2 uRes;
uniform sampler2D tRefl;
uniform vec4 reflInfo;
varying vec2 vC;
varying vec4 vS;
varying vec3 vL;
void main() {
  float a;
  if (vS.x > 0.5) {
    float x = (vC.x * 0.5 + 0.5) * vS.x, i = floor(x), f = fract(x) * 2.0 - 1.0;
    vec3 h = fract(sin(vec3(i + 1.0, i + 37.0, i + 71.0) * (vS.w + 0.31) * 78.233) * 43758.5453);
    float l = vS.y * (0.6 + 0.6 * h.y), y = (vC.y - h.x * (1.0 - l)) / l;
    a = y > 0.0 && y < 1.0 ? (1.0 - f * f) * smoothstep(0.0, 0.35, y) * smoothstep(1.0, 0.75, y) * max(h.z - 0.35, 0.0) * 2.6 : 0.0;
  } else a = (1.0 - vC.x * vC.x) * smoothstep(0.0, 0.3, vC.y) * smoothstep(1.0, 0.82, vC.y) * (0.55 + 0.6 * vS.w);
  a = min(a * vS.z * uSolid, 0.85);
  if (a < 0.002) discard;
  vec3 c = vL * uGain;
  if (reflInfo.x > 0.5 && vS.x < 0.5) {
    vec2 uv = gl_FragCoord.xy / uRes;
    c = mix(c, max(c * 0.5, textureLod(tRefl, vec2(uv.x + 0.06 * vC.x, 1.0 - 0.7 * uv.y), 4.5).rgb), 0.3);
  }
  gl_FragColor = vec4(c * a, a);
}`;

const HOP_VERT = `
uniform float uBox, uShut, uOnCar;
uniform vec2 uDrift, uWind;
uniform vec3 uEyeV;
${PLACE}
attribute vec4 aSeed;
attribute vec2 aCorner;
varying vec2 vC;
varying vec4 vS;
varying vec3 vL;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vC = vec2(0.0); vS = vec4(0.0); vL = vec3(0.0);
  float LIFE = 0.34 + 0.12 * aSeed.w, cyc = uFall / LIFE + aSeed.w * 17.0, k = floor(cyc), t = (cyc - k) * LIFE;
  vec4 r = mix4(vec4(aSeed.x * 811.0, aSeed.z * 733.0, k, aSeed.w * 97.0 + k * 0.37));
  float drop = aSeed.y;
  vec4 j = mix4(vec4(r.x * 517.0, drop * 91.0 + 3.0, r.y * 373.0, k + drop * 7.0));
  vec3 P, up = vec3(0.0, 1.0, 0.0), base = vec3(0.0);
  float wet = 0.0;
  if (uOnCar > 0.5) {
    vec2 q = (r.xy - 0.5) * vec2(${(TOP.w * TOP.cell).toFixed(2)}, ${(TOP.h * TOP.cell).toFixed(2)});
    float y = carTop(q);
    if (y < -0.3) return;
    P = (uCarM * vec4(q.x, y + 0.01, q.y, 1.0)).xyz;
    if (crowns(P.xz).x > 0.2 + r.z) return;
    base = uCarV;
    wet = 0.6;
  } else {
    P.xz = mod(r.xy * uBox - uCam.xz + 0.5 * uBox, uBox) - 0.5 * uBox + uCam.xz;
    float g = wGround(P.xz), l = wLevel(P.xz);
    wet = l > g ? 1.0 : 0.0;
    P.y = max(g, l) + 0.004;
    vec3 cn = crowns(P.xz);
    if (r.z < 0.85 * cn.x || sheltered(P + vec3(0.0, 0.05, 0.0), vec3(uWind.x, -8.0, uWind.y))) return;
  }
  float reach = length(P - uCam), A = smoothstep(0.5, 1.2, reach) * (uOnCar > 0.5 ? smoothstep(26.0, 14.0, reach) : smoothstep(0.5 * uBox, 0.3 * uBox, reach));
  if (A < 0.004) return;
  float big = 0.4 + 0.9 * r.w * r.w + 0.35 * uPour, jet = drop < 0.12 ? wet : 0.0;
  float az = 6.2832 * (drop + 0.13 * j.x + r.z), el = mix(mix(0.75, 1.15, j.y), 1.5, jet), u = (0.55 + 0.75 * j.z) * mix(0.75, 1.25, wet) * (0.7 + 0.6 * big) * mix(1.0, 1.2, jet);
  vec3 V0 = vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el)) * u, V = V0 - vec3(0.0, 9.81 * t, 0.0);
  V0.xz += 0.12 * uWind;
  vec3 Q = P + V0 * t - vec3(0.0, 4.905 * t * t, 0.0);
  if (uOnCar > 0.5) { Q -= normalize(uCarV + 1e-4) * min(length(uCarV), 30.0) * 1.4 * t * t; V -= uCarV * 2.8 * t; }
  if (Q.y < P.y - (uOnCar > 0.5 ? 0.08 : 0.0) || t > 2.4 * u / 9.81 + (uOnCar > 0.5 ? 0.06 : 0.0)) return;
  vec3 a = (viewMatrix * vec4(Q, 1.0)).xyz, b = a - mat3(viewMatrix) * (V + base - uEyeV) * uShut;
  if (a.z > -0.25) return;
  b.z = min(b.z, -0.2);
  vec2 pa = a.xy / -a.z, pb = b.xy / -b.z, d = pa - pb;
  float L = length(d), px = 1.0 / (projectionMatrix[1][1] * uHalfH), real = (0.0007 + 0.0016 * j.w * j.w + 0.0008 * jet) * (0.75 + 0.5 * big) / -a.z, w = max(real, 0.62 * px);
  d = L > 1e-6 ? d / L : vec2(0.0, 1.0);
  vec2 s = mix(pb - d * w, pa + d * w, aCorner.y) + vec2(-d.y, d.x) * aCorner.x * w;
  gl_Position = projectionMatrix * vec4(s * -a.z, a.z, 1.0);
  vC = aCorner;
  vS = vec4(0.0, 1.0, A * min(1.0, 1.7 * real / w) * min(1.0, 4.0 / length(V + base - uEyeV)), 1.0);
  vL = airAt(Q);
}`;

const TOP_VERT = `
#include <common>
#include <batching_pars_vertex>
uniform mat4 uInv;
varying float vY;
void main() {
  #include <batching_vertex>
  vec3 transformed = position;
  vec4 w = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    w = batchingMatrix * w;
  #endif
  #ifdef USE_INSTANCING
    w = instanceMatrix * w;
  #endif
  w = modelMatrix * w;
  vY = (uInv * w).y;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const PREMUL = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
const HOPS = 7, SPLASHES = 4500, ON_CAR = 900, HOP_BOX = 32;

function quads(n) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, 0, 1, 0, 1, 1, -1, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
  g.instanceCount = 0;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return g;
}

export class Rain {
  constructor(heights) {
    this.group = new THREE.Group();
    this.density = 0;
    this.level = new THREE.DataTexture(new Float32Array(PATCH * PATCH).fill(NONE), PATCH, PATCH, THREE.RedFormat, THREE.FloatType);
    this.level.needsUpdate = true;
    this.own = new Int32Array(PATCH * PATCH * 2).fill(1 << 30); this.turn = 0;
    const bare = this.bare = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType); bare.needsUpdate = true;
    this.top = new THREE.WebGLRenderTarget(TOP.w, TOP.h, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    this.body = null; this.stage = null;
    const v3 = () => ({ value: new THREE.Vector3() }), v2 = () => ({ value: new THREE.Vector2() });
    this.u = {
      ...heights, ...LAMP_AIR, tRefl: REFLECT.tRefl, reflInfo: REFLECT.reflInfo,
      tLevel: { value: this.level }, uLevelC: v2(), tTop: { value: this.top.texture }, tCanopy: { value: bare }, tHere: { value: bare }, uHere: { value: 0 },
      uCam: v3(), uCarV: v3(), uSun: v3(), uAmb: v3(), uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uFlash: v3(), uEyeV: v3(),
      uCarInv: { value: new THREE.Matrix4().makeTranslation(0, 1e4, 0) }, uCarM: { value: new THREE.Matrix4() }, uWind: { value: new THREE.Vector2(1.6, 0.9) }, uDrift: v2(), uRes: { value: new THREE.Vector2(1, 1) },
      uFall: { value: 0 }, uHalfH: { value: 500 }, uPour: { value: 0 }, uShut: { value: 1 / 40 },
    };
    this.layers = LAYERS.map(L => {
      const mesh = new THREE.Mesh(quads(L.n), new THREE.ShaderMaterial({ vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, side: THREE.DoubleSide, ...PREMUL,
        uniforms: { ...this.u, uSolid: { value: 0.8 }, uGain: { value: 1.25 }, uBox: { value: L.box }, uTop: { value: L.top }, uQuad: { value: new THREE.Vector2(...L.quad) }, uNear: { value: new THREE.Vector2(...L.near) }, uFar: { value: new THREE.Vector2(...L.far) } } }));
      return this.add(mesh);
    });
    const hop = { vertexShader: HOP_VERT, fragmentShader: RAIN_FRAG, side: THREE.DoubleSide, ...PREMUL };
    this.hops = [SPLASHES, ON_CAR].map((n, i) => this.add(new THREE.Mesh(quads(n * HOPS), new THREE.ShaderMaterial({ ...hop, uniforms: { ...this.u, uSolid: { value: i ? 0.6 : 0.8 }, uGain: { value: 1.35 }, uBox: { value: HOP_BOX }, uOnCar: { value: i } } }))));
    this.topMat = new THREE.ShaderMaterial({ vertexShader: TOP_VERT, fragmentShader: 'varying float vY;\nvoid main() { gl_FragColor = vec4(vY + 10.0, 0.0, 0.0, 1.0); }', side: THREE.DoubleSide, uniforms: { uInv: { value: new THREE.Matrix4() } } });
    this.setDensity(1);
  }

  add(mesh) { mesh.frustumCulled = false; mesh.renderOrder = ORDER.rain; this.group.add(mesh); return mesh; }

  setDensity(k) {
    if (k === this.density) return;
    this.density = k;
    let seed = 12345;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this.layers.forEach((m, i) => {
      const a = m.geometry.attributes.aSeed, n = Math.round(LAYERS[i].n * k);
      m.geometry.userData.n = n;
      for (let q = 0; q < n; q++) a.setXYZW(q, rnd(), q < 0.5 * n ? 0.5 * rnd() : q < 0.75 * n ? 0.95 * rnd() : 0.3 + 0.7 * rnd(), rnd(), rnd());
      a.needsUpdate = true;
    });
    this.hops.forEach((m, i) => {
      const a = m.geometry.attributes.aSeed, n = Math.round((i ? ON_CAR : SPLASHES) * k);
      m.geometry.userData.n = n;
      for (let q = 0; q < n; q++) { const x = rnd(), z = rnd(), w = rnd(); for (let j = 0; j < HOPS; j++) a.setXYZW(q * HOPS + j, x, j / HOPS, z, w); }
      a.needsUpdate = true;
    });
  }

  measure(renderer, root) {
    if (!this.stage) {
      this.stage = new THREE.Scene(); this.stage.matrixWorldAutoUpdate = false; this.stage.overrideMaterial = this.topMat;
      const hw = TOP.w * TOP.cell / 2, hh = TOP.h * TOP.cell / 2;
      this.cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 0, 12); this.cam.matrixAutoUpdate = this.cam.matrixWorldAutoUpdate = false; this.cam.layers.enableAll();
      this.down = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)).setPosition(0, 6, 0);
    }
    const { cam, stage } = this, prev = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate, need = renderer.shadowMap.needsUpdate, clear = renderer.autoClear;
    root.updateMatrixWorld(true);
    cam.matrixWorld.multiplyMatrices(root.matrixWorld, this.down); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    this.topMat.uniforms.uInv.value.copy(root.matrixWorld).invert();
    stage.children.length = 0; stage.children.push(root);
    renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false; renderer.autoClear = true;
    renderer.setRenderTarget(this.top);
    try { renderer.render(stage, cam); } finally {
      stage.children.length = 0;
      renderer.setRenderTarget(prev); renderer.shadowMap.autoUpdate = auto; renderer.shadowMap.needsUpdate = need; renderer.autoClear = clear;
    }
  }

  fill(x, z, waterAt, budget) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), { own } = this, D = this.level.image.data, H = PATCH / 2;
    this.u.uLevelC.value.set(cx * CELL, cz * CELL);
    let left = budget;
    const put = (i, j) => {
      const o = (j & PATCH - 1) * PATCH + (i & PATCH - 1), l = waterAt((i + 0.5) * CELL, (j + 0.5) * CELL);
      own[o * 2] = i; own[o * 2 + 1] = j; D[o] = l > NONE ? l : NONE; left--;
    };
    for (let j = cz - H; j < cz + H && left > 0; j++) for (let i = cx - H; i < cx + H && left > 0; i++) {
      const o = ((j & PATCH - 1) * PATCH + (i & PATCH - 1)) * 2;
      if (own[o] !== i || own[o + 1] !== j) put(i, j);
    }
    for (let k = Math.min(left, 24); k > 0; k--) { const t = this.turn = (this.turn + 1) % (PATCH * PATCH); put(cx - H + t % PATCH, cz - H + (t / PATCH | 0)); }
    this.level.needsUpdate = true;
  }

  shift() { this.own.fill(1 << 30); this.level.image.data.fill(NONE); }

  update(amount, pour) {
    const k = 0.5 * Math.min(1, amount / 0.3) + 0.25 * THREE.MathUtils.smoothstep(amount, 0.25, 1) + 0.25 * pour;
    for (const m of this.layers) m.geometry.instanceCount = Math.round(m.geometry.userData.n * k);
    for (const m of this.hops) m.geometry.instanceCount = HOPS * Math.round(m.geometry.userData.n * (0.6 * amount + 0.4 * pour));
  }
}
