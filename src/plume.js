import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { DROP_VERT, dropUniforms, dropMaterial } from './spray.js';
import { giVolumeGLSL } from './render/giWorld.js';
import { SKYLINE_GLSL, skylineUniforms } from './render/skyline.js';
import { WAKE_SPAN } from './world/wake.js';
import { ORDER } from './render/order.js';

export const PLOUGH = 0, TREAD = 1, CROWN = 2, BOW = 3;
const SIDE = 256, RECS = 48, POOLS = 32, BOXES = 8, MARKS = 512;
export const MARK_SPAN = 64;
const DROPS = 0, GRIT = 1, SHEET = 2, MIST = 3;
const ROWS = [236, 72, 56, 20], LAST = [2.2, 2.4, 1.6, 3.4], TALL = ROWS.reduce((a, b) => a + b);
const BASE = ROWS.map((_, i) => ROWS.slice(0, i).reduce((a, b) => a + b, 0) * SIDE), SIZE = ROWS.map(r => r * SIDE);
const SHARE = [[150, 0, 150, 7], [190, 130, 0, 10], [260, 0, 150, 12], [150, 0, 110, 9]];
const STILL = { x: 0, y: 0, z: 0 };

const FULL = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';

const SIM = `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
layout(location = 2) out vec4 oC;
layout(location = 3) out vec4 oD;
uniform sampler2D tA, tB, tC, tE, tPool, tHeight, tBehind, tHere;
uniform sampler2DShadow tShadow;
uniform float uDt, uTime, uShadowOn, uGI, uHere, uSeen;
uniform ivec4 uBase, uSize, uStart, uCount;
uniform int uRecs;
uniform vec4 uMap, uPool, uCascade[3], uSeenK, uRear, uWheel[8];
uniform mat4 uShadowMat[3], uCar, uCarInv, uCarWas, uSeenV;
uniform vec3 uOff, uGust, uCarV, uCarBox, uCarC, uAmb, uBox[${BOXES * 2}];
uniform float uTread;
${SKYLINE_GLSL}
${giVolumeGLSL()}
uint mixed(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
uint salt;
vec4 rnd4(uint i) {
  uint a = mixed(i + salt), b = mixed(a + 2891336453u);
  return vec4(float(a & 65535u), float(a >> 16u), float(b & 65535u), float(b >> 16u)) / 65536.0;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float wave(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
float cellH(ivec2 g) { g = clamp(g, ivec2(0), ivec2(int(uMap.z) - 1)); return texelFetch(tHeight, ivec2(g.y, g.x), 0).r; }
float landAt(vec2 xz) {
  vec2 f = (xz + uMap.x) / uMap.y;
  ivec2 i = ivec2(floor(f)); vec2 t = f - vec2(i);
  float a = cellH(i), b = cellH(i + ivec2(1, 0)), c = cellH(i + ivec2(0, 1)), d = cellH(i + ivec2(1, 1));
  return t.x + t.y <= 1.0 ? a + (b - a) * t.x + (c - a) * t.y : d + (c - d) * (1.0 - t.x) + (b - d) * (1.0 - t.y);
}
float poolAt(vec2 xz) {
  vec2 q = (xz - uPool.xy) + 0.5 * float(${POOLS});
  if (uPool.z < 0.5 || q.x < 0.0 || q.y < 0.0 || q.x >= ${POOLS}.0 || q.y >= ${POOLS}.0) return -1e8;
  return texelFetch(tPool, ivec2(q), 0).r;
}
vec3 swirl(vec3 p, float t) {
  return vec3(sin(p.y * 2.3 + t * 2.1) + cos(p.z * 1.9 - t * 1.3), 0.7 * (sin(p.z * 2.1 + t * 1.7) + cos(p.x * 2.6 + t)), sin(p.x * 2.2 - t * 1.9) + cos(p.y * 1.7 + t * 1.5));
}
vec3 airAt(vec3 P) {
  vec3 q = (uCarInv * vec4(P, 1.0)).xyz;
  float go = length(uCarV), b = q.z * sign(uRear.w) - uRear.x, along = b > 0.0 ? exp(-b / (3.0 + 0.16 * go)) : smoothstep(-2.0 * uRear.x - 0.5, -uRear.x, b) * 0.6;
  float wide = 1.0 + 0.1 * max(b, 0.0), w = along * exp(-pow(q.x / (uRear.y * wide), 2.0) * 0.8) * smoothstep(1.25 * uRear.z * wide, 0.6 * uRear.z, q.y);
  vec3 sw = swirl(P * 0.9, uTime * 1.1) + 0.6 * swirl(P.zxy * 2.7, uTime * 2.3);
  vec3 a = uGust * 0.8 + uCarV * (0.6 * w) + sw * (0.12 + go * 0.075 * w);
  a.y += go * 0.05 * w * smoothstep(3.0, 0.0, abs(b - 1.0));
  return a;
}
void fly(inout vec3 P, inout vec3 V, float r, int type, float dt) {
  vec3 A = airAt(P);
  float s = length(V - A), k = type == 4 ? 7.0 : type == 3 ? 0.35 + 0.03 * s : clamp((type == 0 ? 2.2e-4 : 1.35e-4) * (s + 1.0) / r + 8e-8 / (r * r), 0.15, 60.0);
  float e = exp(-k * dt);
  vec3 vt = A - vec3(0.0, type == 4 ? 0.12 : 9.81 / k, 0.0), dv = V - vt;
  P += vt * dt + dv * ((1.0 - e) / k);
  V = vt + dv * e;
}
bool boxed(vec3 q, out vec3 n, out float deep) {
  deep = 1e9;
  for (int i = 0; i < ${BOXES}; i++) {
    vec3 h = uBox[i * 2 + 1], d = q - uBox[i * 2], o = h - abs(d);
    float m = min(o.x, min(o.y, o.z));
    if (h.x <= 0.0 || m <= 0.0) continue;
    deep = m;
    n = o.x == m ? vec3(sign(d.x), 0.0, 0.0) : o.y == m ? vec3(0.0, sign(d.y), 0.0) : vec3(0.0, 0.0, sign(d.z));
    return true;
  }
  for (int i = 0; i < 8; i++) {
    if (uWheel[i].w <= 0.0) continue;
    vec3 d = q - uWheel[i].xyz;
    float l = length(d.yz), a = uWheel[i].w - l, b = uTread - abs(d.x);
    if (a <= 0.0 || b <= 0.0) continue;
    deep = min(a, b);
    n = b < a ? vec3(sign(d.x), 0.0, 0.0) : vec3(0.0, d.yz / max(l, 1e-3));
    return true;
  }
  return false;
}
bool nearCar(vec3 q, float m) { vec3 o = abs(q - uCarC) - uCarBox - m; return max(o.x, max(o.y, o.z)) < 0.0; }
vec3 seenAt(vec2 uv) { float z = textureLod(tBehind, uv, 0.0).a; return vec3((uv * 2.0 - 1.0) / uSeenK.xy * z, -z); }
bool struck(vec3 P, float reach, out vec3 n, out vec3 at) {
  vec3 c = (uSeenV * vec4(P, 1.0)).xyz;
  float z = -c.z;
  if (z < 0.2) return false;
  vec2 uv = c.xy * uSeenK.xy / z * 0.5 + 0.5;
  if (uv.x < 0.01 || uv.y < 0.01 || uv.x > 0.99 || uv.y > 0.99) return false;
  vec3 s = seenAt(uv);
  float gap = z + s.z;
  if (gap < 0.0 || gap > reach) return false;
  vec3 a = seenAt(uv + vec2(uSeenK.z, 0.0)) - s, a2 = s - seenAt(uv - vec2(uSeenK.z, 0.0)), b = seenAt(uv + vec2(0.0, uSeenK.w)) - s, b2 = s - seenAt(uv - vec2(0.0, uSeenK.w));
  if (abs(a2.z) < abs(a.z)) a = a2;
  if (abs(b2.z) < abs(b.z)) b = b2;
  n = cross(a, b);
  float l = length(n);
  if (!(l > 1e-9) || max(abs(a.z), abs(b.z)) > 0.5) return false;
  mat3 back = transpose(mat3(uSeenV));
  n = back * (n / l);
  at = P + back * vec3(0.0, 0.0, gap);
  return true;
}
float tile(int i, vec3 P) {
  vec4 h = uShadowMat[i] * vec4(P, 1.0);
  h.xyz /= h.w;
  return h.x > 0.0 && h.x < 1.0 && h.y > 0.0 && h.y < 1.0 && h.z < 1.0 ? texture(tShadow, vec3(h.xy, h.z - 0.0006)) : 1.0;
}
float sunAt(vec3 P) {
  if (uShadowOn < 0.5) return 1.0;
  float z = -(uSeenV * vec4(P, 1.0)).z, sh = 1.0;
  for (int i = 1; i >= 0; i--) if (z >= uCascade[i].x && z < uCascade[i].y) { sh = tile(i, P); break; }
  vec2 d = (uShadowMat[2] * vec4(P, 1.0)).xy * vec2(textureSize(tShadow, 0)) - uCascade[2].xy;
  if (uCascade[2].z > 0.0 && dot(d, d) < uCascade[2].z * uCascade[2].z) sh *= tile(2, P);
  return sh;
}
vec4 lightAt(vec3 P, float wide, vec4 j) {
  vec3 q = (uCarInv * vec4(P, 1.0)).xyz, o = max(abs(q - uCarC) - uCarBox, 0.0), amb = uHere > 0.5 ? max(texelFetch(tHere, ivec2(0), 0).rgb, 0.0) : uAmb;
  float d = length(o), below = smoothstep(uCarC.y + uCarBox.y, uCarC.y - uCarBox.y * 0.6, q.y), under = q.y < uCarC.y - uCarBox.y ? 1.0 : 0.62, sun;
  if (uGI > 0.5) {
    vec3 A; vec4 Y; vec2 X;
    giVolume(P, max(P.y - landAt(P.xz), 0.0), A, Y, X);
    amb = max(A, 0.0);
  }
  sun = sunAt(P);
  if (wide > 0.0) sun = (sun + sunAt(P + (j.xyz - 0.5) * wide) + sunAt(P + (j.yzw - 0.5) * wide)) / 3.0;
  return vec4(sun, amb * (1.0 - 0.78 * below * under / (1.0 + d * d * 3.0)));
}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  int id = px.y * ${SIDE} + px.x, pool = 0;
  for (int i = 1; i < 4; i++) if (id >= uBase[i]) pool = i;
  salt = uint(id) * 1973u + floatBitsToUint(uTime) * 747796405u;
  int k = (id - uBase[pool] - uStart[pool] + uSize[pool]) % uSize[pool];
  vec3 P, V, tint = vec3(0.0);
  float age, life, r, col, code, thin, dt = uDt;
  int type, gen, on = 0;
  if (k < uCount[pool]) {
    int rec = -1, nth = 0;
    for (int i = 0; i < uRecs; i++) {
      int a = int(texelFetch(tE, ivec2(6, i), 0)[pool]), n = int(texelFetch(tE, ivec2(7, i), 0)[pool]);
      if (k >= a && k < a + n) { rec = i; nth = k - a; break; }
    }
    if (rec < 0) { oA = vec4(0.0, 0.0, 0.0, -1.0); oB = oC = oD = vec4(0.0); return; }
    vec4 e0 = texelFetch(tE, ivec2(0, rec), 0), e1 = texelFetch(tE, ivec2(1, rec), 0), e2 = texelFetch(tE, ivec2(2, rec), 0), e3 = texelFetch(tE, ivec2(3, rec), 0), e4 = texelFetch(tE, ivec2(4, rec), 0), e5 = texelFetch(tE, ivec2(5, rec), 0);
    int mode = int(e4.x), kind = int(e4.y);
    vec3 f = e2.xyz, s = e3.xyz, up = vec3(0.0, 1.0, 0.0), car = e1.xyz;
    float U = e2.w, W = e3.w, size = e4.z, film = e4.w, R = e5.y, key = e5.z, open = clamp(9.0 / max(U, 1.0), 0.32, 1.0);
    uint who = uint(rec * 7919 + int(e5.w * 65536.0));
    int gang = pool == 0 ? 5 : pool == 1 ? (kind == 1 ? 8 : 7) : 1;
    vec4 h = rnd4(uint(nth) * 3u + 11u), j = rnd4(uint(nth) * 3u + 2u), g;
    salt = who; g = rnd4(uint(nth / gang) * 3u + 1u);
    salt = uint(id) * 1973u + who;
    float along = gang > 1 ? float(nth % gang) / float(gang - 1) : 0.0, back = (gang > 1 ? g.x : h.x) * e1.w, tb = uTime - back;
    P = e0.xyz - car * back; r = 0.001; life = ${LAST[0].toFixed(1)}; thin = 0.0;
    type = pool == 2 ? 3 : pool == 3 ? 4 : kind;
    if (mode == 0) {
      float side = g.y < 0.7 ? 1.0 : -1.0, q = g.z;
      float jet = smoothstep(0.2, 0.8, 0.6 * wave(vec2(q * 5.0 + side * 3.0 + key * 31.0, tb * 9.0)) + 0.4 * wave(vec2(q * 15.0 + key * 17.0, tb * 24.0 + side * 9.0)));
      float az = 0.16 + 1.25 * q, el = 0.24 + 0.46 * sin(3.1416 * min(1.0, q * 0.8 + 0.14)) + 0.28 * jet + (pool == 2 ? 0.05 : 0.16) * (j.x - 0.5);
      float u = U * (0.56 + 0.62 * jet) * (0.5 + 0.55 * sqrt(g.w)) + 0.4, ce = cos(el) * u;
      V = f * (ce * cos(az)) + s * (side * ce * sin(az)) + up * min(u * sin(el), 0.5 * U + 1.2);
      P += f * (0.26 * (1.0 - q)) + s * (side * W * (0.6 + 0.6 * q)) + up * 0.01;
      r = 0.0005 + 0.0048 * pow(j.y, 2.8); thin = jet * smoothstep(0.12, 0.7, 0.55 * wave(vec2(q * 34.0 + key * 9.0, tb * 26.0)) + 0.45 * wave(vec2(q * 80.0, tb * 70.0 + side)));
    } else if (mode == 1 && kind == 0) {
      float mean = mix(0.0011, 0.0003, smoothstep(6.0, 28.0, U)) * (0.8 + 0.5 * min(film, 3.0)), th = 0.04 + 1.15 * open * pow(g.y, 1.7), off = g.z - 0.5, u = U * mix(0.62, 1.0, g.w);
      V = car * vec3(1.0, 0.6, 1.0) - f * (u * cos(th)) + up * (u * sin(th) + 0.05) + s * (off * (0.3 + 0.07 * U) + (j.x - 0.5) * 0.02 * U);
      P += s * (off * 2.0 * W) - f * (R * sin(th)) + up * (R * (1.0 - cos(th)) + 0.012);
      if (fract(g.w * 37.0) < 0.16 + 0.3 * smoothstep(0.4, 2.0, film)) {
        float o = fract(g.w * 91.0) < 0.6 ? 1.0 : -1.0, a = g.y * g.y;
        V = car * mix(0.55, 0.95, g.z) + s * (o * U * mix(0.06, 0.32, fract(g.z * 7.0))) + up * (0.3 + U * 0.1 * a);
        P = e0.xyz - car * back + s * (o * W) + f * (0.1 * (g.x - 0.5)) + up * 0.008;
      }
      r = clamp(mean * exp(1.1 * (j.y + j.z + j.w - 1.5)), 0.00012, 0.0045);
      if (pool == 3) { P += up * (0.12 + 0.3 * h.y) - f * (0.3 * h.z); V = car * 0.55 + (V - car) * 0.3 + up * 0.5; }
    } else if (mode == 1) {
      if (kind == 2 && wave(vec2(tb * 31.0, g.z * 2.6 + key * 19.0)) < 0.44) { oA = vec4(0.0, 0.0, 0.0, -1.0); oB = oC = oD = vec4(0.0); return; }
      float th = 0.05 + (kind == 2 ? 0.75 : 1.2) * open * pow(g.y, 1.35), off = g.z - 0.5, u = U * mix(kind == 2 ? 0.35 : 0.5, 1.0, g.w);
      V = car * vec3(1.0, 0.6, 1.0) - f * (u * cos(th)) + up * (u * sin(th) + 0.1) + s * (off * (0.4 + 0.1 * U) + (j.x - 0.5) * (0.2 + 0.03 * U));
      P += s * (off * 2.0 * W) - f * (R * sin(th) + 0.14 * j.z) + up * (R * (1.0 - cos(th)) + 0.015);
      if (kind == 1 && fract(g.w * 37.0) < 0.36) {
        float o = fract(g.w * 91.0) < 0.74 ? 1.0 : -1.0, e = dot(car, f);
        V = f * (e * mix(0.25, 0.95, g.y)) + s * (o * (U * mix(0.12, 0.46, g.z) + 0.3)) + up * min(4.5, U * mix(0.06, 0.36, fract(g.y * 13.0)) + mix(0.2, 0.9, g.z));
        P = e0.xyz - car * back + s * (o * W) + up * 0.03;
      }
      r = kind == 1 ? 0.0022 + 0.012 * pow(j.y, 3.0) : 0.0006 + 0.0046 * pow(j.y, 2.6) + 0.02 * pow(j.y, 24.0);
    } else if (mode == 2) {
      float a = 6.2832 * g.y, jet = wave(vec2(a * 2.2, e5.w * 5.0)), u = U * (0.3 + 0.9 * jet * sqrt(g.z));
      V = car * 0.25 + (f * cos(a) + s * sin(a)) * (u * mix(0.25, 0.75, g.w)) + up * (u * mix(1.05, 0.55, g.w));
      P += (f * cos(a) + s * sin(a)) * (W * (0.5 + 0.5 * g.w)) + up * 0.01;
      r = 0.0004 + 0.0048 * pow(j.y, 2.8); thin = jet * smoothstep(0.1, 0.7, wave(vec2(a * 9.0 + e5.w * 30.0, g.w * 5.0)));
    } else {
      float q = g.y * 2.0 - 1.0, jet = smoothstep(0.25, 0.8, 0.6 * wave(vec2(q * 4.0, tb * 7.0)) + 0.4 * wave(vec2(q * 13.0, tb * 19.0)));
      V = f * (U * mix(0.7, 1.2, g.z)) + s * (q * (0.6 + U * 0.4) + (j.x - 0.5) * 0.5) + up * min(4.2, U * (0.08 + 0.36 * jet * g.w) + 0.3);
      P += s * (q * W) + up * 0.01;
      r = 0.0004 + 0.0045 * pow(j.y, 2.8); thin = jet * smoothstep(0.1, 0.7, wave(vec2(q * 40.0, tb * 30.0)));
    }
    V *= 1.0 - (type == 1 ? 0.45 : type == 2 ? 0.16 : type == 0 ? 0.26 : 0.0) * along;
    V += (vec3(j.x, j.z, fract(j.x * 57.0)) - 0.5) * (type == 2 ? 0.22 : type == 3 ? 0.02 : 0.06) * length(V);
    if (type == 1) r *= 1.25 - 0.7 * along;
    if (type == 0) r *= 1.3 - 0.6 * along;
    if (type == 3) { r = 0.013 + 0.02 * j.y * j.y; life = (0.22 + 0.5 * thin + 0.2 * h.y) * (0.6 + 0.5 * smoothstep(0.0, 6.0, U)); }
    if (type == 4) { if (mode != 1) V = V * 0.55 + up * 0.2; r = 0.07 + 0.09 * j.y; life = mix(1.1, ${LAST[3].toFixed(1)}, h.y) * (0.5 + 0.5 * smoothstep(5.0, 25.0, U)); }
    r *= size; col = e5.x; code = type == 3 ? thin : h.z; gen = 0; age = 0.0; dt = back;
    P -= vec3(0.0);
  } else {
    vec4 a = texelFetch(tA, px, 0), b = texelFetch(tB, px, 0), c = texelFetch(tC, px, 0);
    if (a.w < 0.0 || a.w >= b.w) { oA = vec4(0.0, 0.0, 0.0, -1.0); oB = oC = oD = vec4(0.0); return; }
    P = a.xyz - uOff; age = a.w; V = b.xyz; life = b.w; r = c.x; col = c.y; type = int(c.z) & 7; gen = int(c.z) >> 3 & 3; on = int(c.z) >> 5; code = c.w;
  }
  vec4 j = rnd4(uint(id) + 77u);
  float was = age;
  age += dt;
  if (on > 0) {
    vec3 q = (uCarInv * vec4(P, 1.0)).xyz;
    P += ((uCar * vec4((inverse(uCarWas) * vec4(P, 1.0)).xyz, 1.0)).xyz - P);
    V += vec3(0.0, -9.81 * 0.12, 0.0) * dt;
    V *= exp(-2.0 * dt);
    P += V * dt;
    if (j.x < dt * 1.6 || age >= life) { on = 0; V += uCarV; age = min(age, life * 0.6); r = max(r, 0.0011); }
  } else {
    float land = landAt(P.xz), water = poolAt(P.xz);
    fly(P, V, r, type, dt);
    land = landAt(P.xz); water = poolAt(P.xz);
    float floorY = max(land, water), vn = V.y;
    bool wet = water > land + 0.004;
    if (type == 3 && age > life * mix(0.75, 1.0, j.w)) { type = 0; r = 0.0009 + 0.0022 * j.x * j.x; life = ${LAST[2].toFixed(1)}; gen = 1; V += (j.yzw - 0.5) * 0.12 * length(V); }
    if (type == 4) {
      if (P.y < floorY + 0.12) { P.y = floorY + 0.12; V.y = max(V.y, 0.0); }
    } else if (P.y < floorY) {
      float sp = length(V);
      P.y = floorY;
      if (!wet && type == 0 && gen < 2 && r > 0.0005 && sp > 3.0 && j.x < 0.55) {
        float e = 1.5;
        vec3 n = normalize(vec3(landAt(P.xz - vec2(e, 0.0)) - landAt(P.xz + vec2(e, 0.0)), 2.0 * e, landAt(P.xz - vec2(0.0, e)) - landAt(P.xz + vec2(0.0, e))));
        float into = -dot(V, n);
        V = (V + n * into) * mix(0.25, 0.6, j.y) + n * (into * mix(0.08, 0.32, j.z) + 0.3) + (j.wxy - 0.5) * 0.22 * sp;
        P += n * 0.01; r *= 0.5; gen++;
      } else if (type == 2 && gen < 2 && vn < -1.2) {
        V = V * vec3(0.45, -0.22, 0.45) + (j.xyz - 0.5) * 0.5; P.y += 0.004; gen++;
      } else { oA = vec4(P, wet ? -3.0 : -2.0); oB = vec4(V, life); oC = vec4(r, col, float(type), code); oD = vec4(0.0); return; }
    }
    vec3 q = (uCarInv * vec4(P, 1.0)).xyz, n, at;
    float deep;
    if (age > 0.03 && nearCar(q, 0.5) && boxed(q, n, deep)) {
      n = mat3(uCar) * n;
      vec3 rel = V - uCarV;
      float into = -dot(rel, n), sp = length(rel);
      P += n * (deep + 0.004);
      if (type == 4) V = uCarV + rel + n * into;
      else if (type == 0 && gen < 2 && sp > 2.5 && j.x < 0.6) { V = uCarV + (rel + n * into) * mix(0.3, 0.7, j.y) + n * (into * mix(0.06, 0.3, j.z) + 0.2) + (j.wzx - 0.5) * 0.25 * sp; r *= 0.55; gen++; }
      else if (type == 0 && j.y < 0.35) { on = 1; V = (rel + n * into) * 0.08; age = 0.0; life = mix(0.5, 1.6, j.z); r = max(r, 0.0008); }
      else if (type == 2 && gen < 2) { V = uCarV + (rel + n * into) * 0.6 + n * max(into, 0.0) * 0.25; gen++; }
      else { oA = vec4(0.0, 0.0, 0.0, -1.0); oB = oC = oD = vec4(0.0); return; }
    } else if (uSeen > 0.5 && type != 4 && was > 0.045) {
      bool car = nearCar(q, 0.35);
      vec3 S = car ? (uCarWas * vec4(q, 1.0)).xyz : P, rel = car ? V - uCarV : V;
      if (P.y > floorY + 0.05 && struck(S, 0.12 + 1.3 * length(rel) * max(uDt, 0.008), n, at)) {
        float into = -dot(rel, n), sp = length(rel);
        if (into > 0.1) {
          P += at - S + n * 0.012;
          vec3 base = car ? uCarV : vec3(0.0);
          if (type == 0 && gen < 2 && sp > 2.5 && r > 0.0003 && j.x < 0.6) { V = base + (rel + n * into) * mix(0.25, 0.65, j.y) + n * (into * mix(0.08, 0.35, j.z) + 0.2) + (j.wzx - 0.5) * 0.25 * sp; r *= 0.55; gen++; }
          else if (type == 2 && gen < 2) { V = base + (rel + n * into) * 0.5 + n * into * 0.25; gen++; }
          else if (type < 3 && j.w < 0.3) { V = base + (rel + n * into) * 0.12; gen = 2; r = max(r, 0.0008); }
          else { oA = vec4(0.0, 0.0, 0.0, -1.0); oB = oC = oD = vec4(0.0); return; }
        }
      }
    }
  }
  if (!(age < life) || !(abs(P.x) + abs(P.y) + abs(P.z) < 1e5)) { oA = vec4(0.0, 0.0, 0.0, -1.0); oB = oC = oD = vec4(0.0); return; }
  oA = vec4(P, age); oB = vec4(V, life); oC = vec4(r, col, float(type + gen * 8 + on * 32), code);
  oD = lightAt(P, type == 4 ? 0.5 : type == 3 ? 0.08 : 0.0, j);
}`;

export const STATE_GLSL = `
uniform highp sampler2D tA, tB, tC, tD;
uniform ivec3 uSpan;
uniform vec3 uOff, uCarV;
ivec2 cellOf(int n) { int i = uSpan.x + (uSpan.y + n) % uSpan.z; return ivec2(i % ${SIDE}, i / ${SIDE}); }`;

const DROPS_VERT = `
uniform float uGrow;
${DROP_VERT}
${STATE_GLSL}
void main() {
  none();
  ivec2 c = cellOf(gl_InstanceID);
  vec4 A = texelFetch(tA, c, 0), C = texelFetch(tC, c, 0);
  int type = int(C.z) & 7;
  if (A.w < 0.0 || type > 2) return;
  vec4 B = texelFetch(tB, c, 0), D = texelFetch(tD, c, 0);
  bool on = int(C.z) > 31;
  vec3 col = dyed(C.y);
  drop(A.xyz - uOff, on ? B.xyz + uCarV : B.xyz, C.x * uGrow, float(type), C.w * 0.998 + 0.001, type == 0 ? col : col * (0.75 + 0.5 * fract(C.w * 7.31)), smoothstep(B.w, B.w * 0.8, A.w), D.x, D.yzw);
}`;

const MARK_VERT = `
${STATE_GLSL}
uniform vec4 uTo;
varying float vHow;
void main() {
  ivec2 c = cellOf(gl_VertexID);
  vec4 A = texelFetch(tA, c, 0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vHow = 0.0;
  bool wet = uTo.w > 0.5;
  if (A.w > (wet ? -2.5 : -1.5) || A.w < (wet ? -3.5 : -2.5)) return;
  vec4 C = texelFetch(tC, c, 0);
  float mm = C.x * 1000.0;
  vec2 q = wet ? (A.xz - uTo.xy) * uTo.z + 0.5 : fract((A.xz - uOff.xz) * uTo.z);
  if (wet ? max(abs(q.x - 0.5), abs(q.y - 0.5)) > 0.49 : max(abs(A.x - uOff.x - uTo.x), abs(A.z - uOff.z - uTo.y)) > 30.0) return;
  gl_Position = vec4(q * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = wet ? 2.0 + min(mm, 3.0) : 3.0;
  vHow = min(mm * mm, 9.0) * (C.z > 0.5 ? 0.02 : 1.0);
}`;
const MARK_FRAG = `
uniform vec4 uTo;
varying float vHow;
void main() {
  float g = exp(-dot(gl_PointCoord - 0.5, gl_PointCoord - 0.5) * 9.0);
  gl_FragColor = uTo.w > 0.5 ? vec4(-0.0012 * min(vHow, 4.0) * g, 0.0, 0.006 * min(vHow, 3.0) * g, 0.0) : vec4(0.1 * vHow * g, 0.0, 0.0, 0.0);
}`;

const _v = new THREE.Vector3(), _m = new THREE.Matrix4();

export class Plume {
  constructor(scene, { light, wind, renderer = null, ground = null, waterAt = null, gi = null, look = null, wake = null, soilMap = null }) {
    Object.assign(this, { wind, renderer, waterAt, gi, look, wake, soilMap });
    this.enabled = true; this.body = null; this.t = 0; this.dt = 0; this.recs = 0; this.amount = 1; this.wait = [];
    this.ok = !!renderer && renderer.extensions.has('EXT_color_buffer_float') && renderer.capabilities.maxVertexTextures >= 8;
    this.live = ROWS.map(() => ({ head: 0, tail: 0, n: 0, fresh: 0, log: [] }));
    this.group = this.mesh = new THREE.Group(); this.group.name = 'plume'; this.group.visible = false;
    scene.add(this.group);
    if (!this.ok) return;
    const rt = () => new THREE.WebGLRenderTarget(SIDE, TALL, { count: 4, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
    this.rt = [rt(), rt()]; this.cur = 0;
    this.e = new Float32Array(RECS * 32);
    this.tE = new THREE.DataTexture(this.e, 8, RECS, THREE.RGBAFormat, THREE.FloatType);
    this.pool = new Float32Array(POOLS * POOLS).fill(-1e8); this.next = new Float32Array(POOLS * POOLS); this.row = -1; this.poolAt = new THREE.Vector4();
    this.tPool = new THREE.DataTexture(this.pool, POOLS, POOLS, THREE.RedFormat, THREE.FloatType); this.tPool.needsUpdate = true;
    this.off = new THREE.Vector3();
    this.state = { tA: { value: null }, tB: { value: null }, tC: { value: null }, tD: { value: null }, uOff: { value: this.off }, uCarV: { value: new THREE.Vector3() } };
    const L = light, ivec = () => ({ value: new THREE.Vector4() });
    this.sim = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: FULL, fragmentShader: SIM, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: {
        tA: this.state.tA, tB: this.state.tB, tC: this.state.tC, tE: { value: this.tE }, tPool: { value: this.tPool }, tHeight: ground.tHeight, uMap: ground.uMap, tBehind: look.behind, uSeenV: look.seenV, uSeenK: look.seenK, uSeen: look.seen,
        tHere: L.tHere, uHere: L.uHere, uAmb: L.uAmb, tShadow: L.tShadow, uShadowOn: L.uShadowOn, uShadowMat: L.uShadowMat, uCascade: L.uCascade, uCarInv: { value: new THREE.Matrix4() }, uCar: { value: new THREE.Matrix4() }, uCarWas: { value: new THREE.Matrix4() },
        ...skylineUniforms(), ...(gi?.uniforms || {}), uGI: { value: 0 },
        uDt: { value: 0 }, uTime: { value: 0 }, uRecs: { value: 0 }, uBase: { value: new THREE.Vector4(...BASE) }, uSize: { value: new THREE.Vector4(...SIZE) }, uStart: ivec(), uCount: ivec(),
        uPool: { value: this.poolAt }, uOff: this.state.uOff, uGust: { value: new THREE.Vector3() }, uCarV: this.state.uCarV, uCarBox: { value: new THREE.Vector3(1, 1, 2) }, uCarC: { value: new THREE.Vector3() }, uRear: { value: new THREE.Vector4(2, 1, 2, 1) },
        uBox: { value: Array.from({ length: BOXES * 2 }, () => new THREE.Vector3()) }, uWheel: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, uTread: { value: 0.1 },
      },
    });
    this.quad = new FullScreenQuad(this.sim);
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.dropMat = dropMaterial({ ...dropUniforms(light, look), ...this.state, uSpan: { value: new THREE.Vector3() }, uGrow: { value: 1 } }, DROPS_VERT);
    this.draws = [DROPS, GRIT, SHEET].map(p => {
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', quad.attributes.position); g.setIndex(quad.index); g.instanceCount = 0;
      const m = new THREE.Mesh(g, this.dropMat);
      m.frustumCulled = false; m.renderOrder = ORDER.spray; m.userData.pool = p;
      m.onBeforeRender = () => { this.span(this.dropMat, p); };
      this.group.add(m);
      return m;
    });
    this.wet = new THREE.WebGLRenderTarget(MARKS, MARKS, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
    this.dryness = 0; this.marked = 0; this.center = null;
    const pg = this.dots = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SIZE[DROPS] * 3), 3));
    this.markMat = new THREE.ShaderMaterial({ vertexShader: MARK_VERT, fragmentShader: MARK_FRAG, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { ...this.state, uSpan: { value: new THREE.Vector3() }, uTo: { value: new THREE.Vector4() } } });
    this.points = new THREE.Points(pg, this.markMat); this.points.frustumCulled = false;
    this.dry = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader: 'uniform vec4 uKeep;\nvoid main() { gl_FragColor = uKeep; }', depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor, uniforms: { uKeep: { value: new THREE.Vector4(1, 1, 1, 1) } } }));
    this.full = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader: 'void main() { gl_FragColor = vec4(3.0); }', depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MinEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }));
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    look.plume = this;
  }

  get busy() { return this.ok && this.live.some(p => p.n > 0); }
  get materials() { return this.ok ? [this.sim, this.markMat, this.dry.material, this.full.material] : []; }

  span(mat, p) {
    const L = this.live[p];
    mat.uniforms.uSpan.value.set(BASE[p], L.tail, SIZE[p]);
    mat.uniformsNeedUpdate = true;
  }

  setEnabled(on) { this.enabled = on; if (!on) this.clear(); }

  setAmount(k) { this.amount = k; if (this.ok) this.dropMat.uniforms.uGrow.value = Math.pow(k, -0.22); this.clear(); }

  clear() {
    this.recs = this.wait.length = 0;
    for (const p of this.live) { p.head = p.tail = p.n = p.fresh = p.log.length = 0; }
    this.group.visible = false;
  }

  begin(v) {
    if (!this.ok) return;
    const U = this.sim.uniforms, W = U.uWheel.value;
    for (let i = 0; i < 8; i++) {
      const w = v.wheels[i];
      if (!w || w.gone) { W[i].w = 0; continue; }
      _v.set(w.hub.x - v.pos.x, w.hub.y - v.pos.y, w.hub.z - v.pos.z).applyQuaternion(_q.copy(v.quat).invert());
      W[i].set(_v.x, _v.y, _v.z, v.R - 0.012);
    }
    U.uTread.value = v.P.tire.width * 0.5;
    U.uCarWas.value.copy(this.body === v ? U.uCar.value : _m.compose(_p.set(v.pos.x, v.pos.y, v.pos.z), v.quat, ONE));
    U.uCar.value.compose(_p.set(v.pos.x, v.pos.y, v.pos.z), v.quat, ONE); U.uCarInv.value.copy(U.uCar.value).invert();
    U.uCarV.value.set(v.vel.x, v.vel.y, v.vel.z);
    U.uRear.value.w = v.vel.dot(v.fwd) < -0.5 ? -1 : 1;
    this.at = v.pos;
    if (this.body === v) return;
    this.body = v;
    const B = U.uBox.value, big = [...v.P.colliders].sort((a, b) => b[3] * b[4] * b[5] - a[3] * a[4] * a[5]), lo = [9, 9, 9], hi = [-9, -9, -9];
    for (let i = 0; i < BOXES; i++) { const b = big[i]; if (b) { B[i * 2].set(b[0], b[1], b[2]); B[i * 2 + 1].set(b[3], b[4], b[5]).subScalar(0.01); } else B[i * 2 + 1].setScalar(-1); }
    for (const b of big) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b[k] - b[k + 3]); hi[k] = Math.max(hi[k], b[k] + b[k + 3]); }
    U.uCarC.value.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2); U.uCarBox.value.set((hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2);
    U.uRear.value.set(hi[2], U.uCarBox.value.x, hi[1] + 0.6, U.uRear.value.w);
  }

  update(dt, eye, half) {
    this.dt = dt; this.t += dt;
    if (!this.ok) return;
    const w = 1.6 * this.wind.z, D = this.dropMat.uniforms;
    this.sim.uniforms.uGust.value.set(this.wind.x * w, 0, this.wind.y * w);
    D.uHalf.value = half; D.uEyeV.value.set(eye.vx, eye.vy, eye.vz);
    for (let i = this.wait.length - 1; i >= 0; i--) if (this.wait[i][0] <= this.t) this.burst(...this.wait.splice(i, 1)[0][1]);
  }

  due() { return this.dt > 0; }

  add(mode, kind, x, y, z, vel, f, a, U, W, { strength = 1, size = 1, col, film = 1, haze = 1, R = 0, side = 1, sign = 1, key = 0 }) {
    if (!this.ok || !this.enabled || this.recs >= RECS || !(strength > 0.002)) return;
    const o = this.recs * 32, A = this.e, share = SHARE[mode], s = Math.min(1, strength) * this.amount * Math.min(2, this.dt * 60 || 1);
    let any = false;
    for (let p = 0; p < 4; p++) {
      let n = kind !== 0 ? (p === GRIT ? share[1] || share[0] : 0) : p === GRIT ? 0 : p === SHEET && mode === TREAD ? 40 * Math.min(1, Math.max(0, film - 2.5)) : share[p];
      n *= s * (p === MIST ? haze / Math.max(0.5, this.amount) : 1);
      n = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
      const L = this.live[p];
      n = Math.min(n, SIZE[p] - 1 - L.fresh);
      A[o + 24 + p] = L.fresh; A[o + 28 + p] = n; L.fresh += n; any ||= n > 0;
    }
    if (!any) return;
    A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = 0;
    A[o + 4] = vel.x; A[o + 5] = vel.y; A[o + 6] = vel.z; A[o + 7] = Math.max(this.dt, 1e-3);
    A[o + 8] = f.x * sign; A[o + 9] = (f.y || 0) * sign; A[o + 10] = f.z * sign; A[o + 11] = U;
    A[o + 12] = a.x * side; A[o + 13] = (a.y || 0) * side; A[o + 14] = a.z * side; A[o + 15] = W;
    A[o + 16] = mode + 0.1; A[o + 17] = kind + 0.1; A[o + 18] = size; A[o + 19] = film;
    A[o + 20] = col; A[o + 21] = R; A[o + 22] = key; A[o + 23] = Math.random();
    this.recs++;
  }

  burst(kind, x, y, z, U, W, thin, strength, col, size = 1, later = 0) {
    if (later > 0) { this.wait.push([this.t + later, [kind, x, y, z, U, W, thin, strength, col, size]]); return; }
    this.add(CROWN, kind, x, y, z, STILL, { x: thin, y: 0, z: 0 }, { x: 0, y: 0, z: thin }, U, W / thin, { strength, size, col });
  }

  levels() {
    const P = this.at;
    if (!this.waterAt || !P) return;
    const read = (row, cx, cz, to) => { for (let i = 0; i < POOLS; i++) { const l = this.waterAt(cx - POOLS / 2 + i + 0.5, cz - POOLS / 2 + row + 0.5); to[row * POOLS + i] = l > -1e7 ? l : -1e8; } };
    const show = () => { this.pool.set(this.next); this.tPool.needsUpdate = true; this.poolAt.set(this.cx, this.cz, 1, 0); this.row = -1; };
    if (this.row < 0) { this.cx = Math.round(P.x); this.cz = Math.round(P.z); this.row = 0; }
    const all = !this.poolAt.z || Math.hypot(this.poolAt.x - P.x, this.poolAt.y - P.z) > 12;
    if (all) { this.cx = Math.round(P.x); this.cz = Math.round(P.z); this.row = 0; }
    for (let i = 0; i < (all ? POOLS : 4); i++) read(this.row++, this.cx, this.cz, this.next);
    if (this.row >= POOLS) show();
  }

  flush() {
    if (!this.ok) return;
    const fresh = this.recs > 0;
    for (let p = 0; p < 4; p++) {
      const L = this.live[p], U = this.sim.uniforms;
      U.uStart.value.setComponent(p, L.head); U.uCount.value.setComponent(p, L.fresh);
      if (L.fresh) { L.log.push(this.t, L.fresh); L.head = (L.head + L.fresh) % SIZE[p]; L.n += L.fresh; }
      while (L.log.length && (this.t - L.log[0] > LAST[p] + 0.1 || L.n >= SIZE[p])) { L.n -= L.log[1]; L.log.splice(0, 2); }
      L.tail = (L.head - L.n + SIZE[p]) % SIZE[p]; L.fresh = 0;
    }
    const on = this.busy;
    this.group.visible = on && this.enabled;
    for (const m of this.draws) m.geometry.instanceCount = this.live[m.userData.pool].n;
    if (!on) { this.poolAt.z = 0; this.off.set(0, 0, 0); this.age(); this.recs = 0; return; }
    if (!(this.dt > 0)) return;
    this.levels();
    const r = this.renderer, U = this.sim.uniforms, prev = r.getRenderTarget(), to = this.rt[1 - this.cur], from = this.rt[this.cur];
    if (fresh) this.tE.needsUpdate = true;
    U.uRecs.value = this.recs; U.uDt.value = this.dt; U.uTime.value = this.t;
    U.uGI.value = this.gi && this.look.gi() ? 1 : 0;
    this.bind(from); this.state.tD.value = null;
    r.setRenderTarget(to); this.quad.render(r);
    this.cur = 1 - this.cur; this.bind(to); this.off.set(0, 0, 0); this.recs = 0;
    this.stamp();
    r.setRenderTarget(prev);
  }

  bind(t) { ['tA', 'tB', 'tC', 'tD'].forEach((k, i) => { this.state[k].value = t.textures[i]; }); }

  stamp() {
    const r = this.renderer, U = this.markMat.uniforms, ac = r.autoClear;
    r.autoClear = false;
    const put = (to, x, y, z, w) => {
      U.uTo.value.set(x, y, z, w);
      r.setRenderTarget(to);
      for (const p of [DROPS, GRIT, SHEET]) { const n = this.live[p].n; if (!n || (w && p === GRIT)) continue; this.span(this.markMat, p); this.dots.setDrawRange(0, n); r.render(this.points, this.cam); }
    };
    put(this.wet, this.at.x, this.at.z, 1 / MARK_SPAN, 0);
    this.marked = 1;
    const w = this.wake;
    if (w && w.idle <= 9 && w.a) put(w.a, w.c.x, w.c.z, 1 / WAKE_SPAN, 1);
    r.autoClear = ac;
    this.age();
  }

  age() {
    if (this.marked < 0.01) return;
    this.dryness += this.dt;
    const P = this.at, H = MARK_SPAN / 2, r = this.renderer, prev = r.getRenderTarget(), ac = r.autoClear, t = this.wet, K = this.dry.material.uniforms.uKeep.value;
    r.autoClear = false;
    if (P) {
      const cx = Math.floor(P.x), cz = Math.floor(P.z), was = this.center;
      const wipe = (x, y, w, h) => { t.scissorTest = true; t.scissor.set(x, y, w, h); r.setRenderTarget(t); K.set(0, 0, 0, 0); this.dry.render(r); t.scissorTest = false; t.scissor.set(0, 0, MARKS, MARKS); };
      const px = MARKS / MARK_SPAN, wrap = i => ((i % MARK_SPAN) + MARK_SPAN) % MARK_SPAN;
      if (!was || Math.abs(cx - was[0]) >= H || Math.abs(cz - was[1]) >= H) wipe(0, 0, MARKS, MARKS);
      else {
        for (let i = Math.min(cx, was[0]); i < Math.max(cx, was[0]); i++) wipe(wrap(cx > was[0] ? i + H : i - H) * px, 0, px, MARKS);
        for (let i = Math.min(cz, was[1]); i < Math.max(cz, was[1]); i++) wipe(0, wrap(cz > was[1] ? i + H : i - H) * px, MARKS, px);
      }
      this.center = [cx, cz];
    }
    if (this.dryness > 0.25) {
      const k = Math.exp(-this.dryness / 38);
      K.set(k, k, k, k); r.setRenderTarget(t); this.dry.render(r); this.full.render(r);
      this.marked *= k; this.dryness = 0;
    }
    this.soilMap?.wetness(t, MARKS);
    r.autoClear = ac;
    r.setRenderTarget(prev);
  }

  shift(dx, dz) {
    if (!this.ok) return;
    this.off.x += dx; this.off.z += dz; this.poolAt.z = 0; this.row = -1;
    this.sim.uniforms.uCar.value.elements[12] -= dx; this.sim.uniforms.uCar.value.elements[14] -= dz;
    if (this.center) { this.center[0] -= dx; this.center[1] -= dz; }
    this.look.cut();
  }
}
const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
