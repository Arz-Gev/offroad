import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { FOG_APPLY_GLSL } from './volumetricFog.js';
import { GI, GI_TRACED } from './gi.js';
import { ScreenReflect, REFLECT } from './reflect.js';
import { TAA, COMPRESS_GLSL, MOTION, MOTION_GLSL } from './taa.js';
import { SWAY_READ_GLSL, windUniforms, setSwayOn } from '../world/wind.js';
import { MotionBlur } from './motionBlur.js';
import { Lens, LENS_PARS } from './lens.js';
import { COVER_GLSL } from './spill.js';

const VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const mat = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({
  vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra,
});

const DOWN_FRAG = `
uniform sampler2D tSrc, tSrc2, tExposure;
uniform vec2 uTexel;
uniform float uThreshold, uKnee, uFirst;
varying vec2 vUv;
#ifdef PAIR
layout(location = 1) out highp vec4 gGlow;
#endif
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 karis(vec3 a, vec3 b, vec3 c, vec3 d) {
  float wa = 1.0 / (1.0 + luma(a)), wb = 1.0 / (1.0 + luma(b)), wc = 1.0 / (1.0 + luma(c)), wd = 1.0 / (1.0 + luma(d));
  return (a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd);
}
vec3 down(sampler2D src, bool first) {
#define TAP(x, y) texture2D(src, vUv + vec2(x, y) * uTexel).rgb
  vec3 A = TAP(-2.0, -2.0), B = TAP(0.0, -2.0), C = TAP(2.0, -2.0);
  vec3 D = TAP(-1.0, -1.0), E = TAP(1.0, -1.0);
  vec3 F = TAP(-2.0, 0.0), G = TAP(0.0, 0.0), H = TAP(2.0, 0.0);
  vec3 I = TAP(-1.0, 1.0), J = TAP(1.0, 1.0);
  vec3 K = TAP(-2.0, 2.0), L = TAP(0.0, 2.0), M = TAP(2.0, 2.0);
  if (first) return texture2D(tExposure, vec2(0.5)).r * (karis(D, E, I, J) * 0.5 + karis(A, B, F, G) * 0.125 + karis(B, C, G, H) * 0.125 + karis(F, G, K, L) * 0.125 + karis(G, H, L, M) * 0.125);
  return (D + E + I + J) * 0.125 + (A + C + K + M) * 0.03125 + (B + F + H + L) * 0.0625 + G * 0.125;
}
void main() {
#ifdef PAIR
  bool first = uFirst > 0.5;
  gl_FragColor = vec4(down(tSrc, false), 1.0);
  vec3 g = down(tSrc2, first);
  gGlow = vec4(first ? min(g, vec3(3.0)) : g, 1.0);
#else
  vec3 c = min(down(tSrc, true), vec3(60.0));
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  gl_FragColor = vec4(c * max(soft, br - uThreshold) / max(br, 1e-4), 1.0);
#endif
}`;

const UP_FRAG = `
uniform sampler2D tSrc, tSrc2;
uniform vec2 uTexel;
uniform float uRadius;
varying vec2 vUv;
#ifdef PAIR
layout(location = 1) out highp vec4 gGlow;
#endif
vec4 up(sampler2D src, vec2 r) {
  vec3 c = texture2D(src, vUv).rgb * 4.0;
  c += (texture2D(src, vUv + vec2(-r.x, 0.0)).rgb + texture2D(src, vUv + vec2(r.x, 0.0)).rgb + texture2D(src, vUv + vec2(0.0, -r.y)).rgb + texture2D(src, vUv + vec2(0.0, r.y)).rgb) * 2.0;
  c += texture2D(src, vUv - r).rgb + texture2D(src, vUv + r).rgb + texture2D(src, vUv + vec2(r.x, -r.y)).rgb + texture2D(src, vUv + vec2(-r.x, r.y)).rgb;
  return vec4(c / 16.0, 1.0);
}
void main() {
  gl_FragColor = up(tSrc, uTexel * uRadius);
#ifdef PAIR
  gGlow = up(tSrc2, uTexel);
#endif
}`;

const LUM_FRAG = `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uOwn;
varying vec2 vUv;
vec4 tap(float x, float y) { vec4 s = texture2D(tSrc, vUv + uTexel * vec2(x, y)); return vec4(s.rgb, 1.0) * (s.a < 0.0 && s.a > -1.5 ? uOwn : 1.0); }
void main() {
  vec4 c = tap(-0.25, -0.25) + tap(0.25, -0.25) + tap(-0.25, 0.25) + tap(0.25, 0.25);
  float l = dot(c.rgb / max(c.a, 1e-4), vec3(0.2126, 0.7152, 0.0722));
  vec2 d = (vUv - 0.5) * vec2(1.6, 2.0);
  float w = (exp(-dot(d, d) * 2.0) + 0.15) * c.a * 0.25;
  gl_FragColor = vec4(log2(max(l, 1e-5)) * w, w, min(l, 3.0) * w, 1.0);
}`;

const ADAPT_FRAG = `
uniform sampler2D tLum, tPrev;
uniform float uKey, uMin, uMax, uRate, uLevel, uReset, uBias, uExp, uAuto, uMean;
varying vec2 vUv;
void main() {
  vec3 s = textureLod(tLum, vec2(0.5), uLevel).rgb;
  float avgLog = mix(s.x / max(s.y, 1e-5), log2(max(s.z / max(s.y, 1e-5), 1e-5)), uMean);
  float target = log2(uExp);
  if (uAuto > 0.0) target = mix(target, clamp(log2(uKey) - avgLog + uBias, log2(uMin), log2(uMax)), uAuto);
  float prev = texture2D(tPrev, vec2(0.5)).g;
  float v = uReset > 0.5 ? target : mix(prev, target, target < prev ? min(1.0, uRate * 2.5) : uRate);
  gl_FragColor = vec4(exp2(v), v, 0.0, 1.0);
}`;

const AO_FRAG = `
uniform sampler2D tDepth;
uniform mat4 uProjInv;
uniform vec2 uTexel;
uniform float uProjScale, uRadius, uIntensity, uMaxPx, uFadeFar;
varying vec2 vUv;
vec3 viewPos(vec2 uv) {
  uv = (floor(uv / uTexel) + 0.5) * uTexel;
  float d = texture2D(tDepth, uv).r;
  vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
float z0v(vec3 p) { return -p.z; }
void main() {
  float d0 = texture2D(tDepth, vUv).r;
  if (d0 >= 0.9999985) { gl_FragColor = vec4(1.0, 1e5, 0.0, 1.0); return; }
  vec3 P = viewPos(vUv);
  vec3 pr = viewPos(vUv + vec2(uTexel.x, 0.0)), pl = viewPos(vUv - vec2(uTexel.x, 0.0));
  vec3 pu = viewPos(vUv + vec2(0.0, uTexel.y)), pd = viewPos(vUv - vec2(0.0, uTexel.y));
  bool ex = abs(pr.z + pl.z - 2.0 * P.z) > 0.02 * z0v(P);
  bool ey = abs(pu.z + pd.z - 2.0 * P.z) > 0.02 * z0v(P);
  vec3 dx = ex ? (abs(pr.z - P.z) < abs(P.z - pl.z) ? pr - P : P - pl) : (pr - pl) * 0.5;
  vec3 dy = ey ? (abs(pu.z - P.z) < abs(P.z - pd.z) ? pu - P : P - pd) : (pu - pd) * 0.5;
  vec3 N = normalize(cross(dx, dy));
  if (dot(N, P) > 0.0) N = -N;
  float z = -P.z;
  float rpx = min(uRadius * uProjScale / z, uMaxPx);
  float fade = 1.0 - smoothstep(uFadeFar * 0.5, uFadeFar, z);
  if (rpx < 1.5 || fade <= 0.0) { gl_FragColor = vec4(1.0, z, 0.0, 1.0); return; }
  vec2 q = mod(floor(gl_FragCoord.xy), 4.0);
  vec2 lo = mod(q, 2.0), hi = floor(q * 0.5);
  float b = 4.0 * mod(2.0 * lo.x + 3.0 * lo.y, 4.0) + mod(2.0 * hi.x + 3.0 * hi.y, 4.0);
  float ang = 6.2831853 * (b + 0.5) / 16.0;
  float jit = fract(b * 0.618034);
  float occ = 0.0, r2 = uRadius * uRadius;
  for (int i = 0; i < AO_SAMPLES; i++) {
    float t = (float(i) + jit) / float(AO_SAMPLES);
    float a = ang + float(i) * 2.3999632;
    vec3 S = viewPos(vUv + vec2(cos(a), sin(a)) * (t * t * rpx + 1.0) * uTexel);
    vec3 v = S - P;
    float vv = dot(v, v);
    float h = dot(v, N) - (0.04 + 0.006 * z);
    occ += max(0.0, h * inversesqrt(vv + 1e-6) - 0.15) * max(0.0, 1.0 - vv / r2);
  }
  float ao = clamp(1.0 - uIntensity * occ / float(AO_SAMPLES), 0.0, 1.0);
  gl_FragColor = vec4(mix(1.0, ao, fade), z, 0.0, 1.0);
}`;

const AO_BLUR_FRAG = `
uniform sampler2D tSrc;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec2 c = texture2D(tSrc, vUv).rg;
  float sum = 0.0, wsum = 0.0;
  for (int j = -2; j <= 1; j++) for (int i = -2; i <= 1; i++) {
    vec2 s = texture2D(tSrc, vUv + uDir * vec2(float(i), float(j))).rg;
    float w = max(0.0, 1.0 - abs(s.g - c.g) / (0.04 * c.g + 0.05));
    sum += s.r * w; wsum += w;
  }
  gl_FragColor = vec4(wsum > 0.0 ? sum / wsum : 1.0, c.g, 0.0, 1.0);
}`;

const SHAFT_MASK_FRAG = `
uniform sampler2D tDepth, tClouds;
uniform vec2 uSun;
uniform float uAspect, uCloudsOn;
varying vec2 vUv;
void main() {
  float sky = step(0.9999985, texture2D(tDepth, vUv).r);
  if (uCloudsOn > 0.5) sky *= texture2D(tClouds, vUv).a;
  vec2 dv = (vUv - uSun) * vec2(uAspect, 1.0);
  gl_FragColor = vec4(sky * exp(-dot(dv, dv) * 5.0), 0.0, 0.0, 1.0);
}`;
const SHAFT_BLUR_FRAG = `
uniform sampler2D tSrc;
uniform vec2 uSun;
uniform float uLen;
varying vec2 vUv;
void main() {
  vec2 step = (uSun - vUv) * uLen / 24.0;
  vec2 p = vUv;
  float sum = 0.0, w = 1.0, wsum = 0.0;
  for (int i = 0; i < 24; i++) { sum += texture2D(tSrc, p).r * w; wsum += w; w *= 0.94; p += step; }
  gl_FragColor = vec4(sum / wsum, 0.0, 0.0, 1.0);
}`;

const CLOUD_VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }`;
const CLOUD_COMP_FRAG = `
uniform sampler2D tClouds;
uniform vec2 uTexel;
varying vec2 vUv;
${COVER_GLSL}
void main() {
  vec2 p = vUv / uTexel - 0.5, f = fract(p), c = (floor(p) + 0.5) * uTexel;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (1.5 * f - 2.5), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (0.5 * f - 0.5), w12 = w1 + w2;
  vec2 a = c - uTexel, m = c + uTexel * w2 / w12, b = c + 2.0 * uTexel;
  vec4 mid = texture2D(tClouds, m), s = mid * w12.x * w12.y + texture2D(tClouds, vec2(m.x, a.y)) * w12.x * w0.y + texture2D(tClouds, vec2(m.x, b.y)) * w12.x * w3.y
    + texture2D(tClouds, vec2(a.x, m.y)) * w0.x * w12.y + texture2D(tClouds, vec2(b.x, m.y)) * w3.x * w12.y;
  s /= w12.x * w12.y + w12.x * (w0.y + w3.y) + w12.y * (w0.x + w3.x);
  float cover = spillCover(vUv);
  gl_FragColor = vec4(max(s.rgb, 0.0) * (1.0 - cover), mix(clamp(s.a, 0.0, 1.0), 1.0, cover));
}`;

const PREP_FRAG = `
precision highp float;
precision highp sampler2D;
uniform sampler2D tScene, tDepth, tAO;
layout(location = 1) out highp vec4 gMotion;
uniform float uAOOn, uCompress, uMove;
uniform vec2 uSwayPx;
uniform vec4 uDof;
uniform vec3 uDofMini;
varying vec2 vUv;
${FOG_APPLY_GLSL}
${COMPRESS_GLSL}
${MOTION_GLSL}
${SWAY_READ_GLSL}
float dofCoc(float d) {
  if (d >= 0.9999985) return uDof.x * (uDofMini.y > 0.5 ? 1.0 : 0.3);
  float z = fogLinZ(d);
  if (uDofMini.y > 0.5) return sign(z - uDofMini.x) * uDof.x * min(max(abs(z - uDofMini.x) - 3.0, 0.0) / z * uDofMini.z, 1.0);
  return uDof.x * clamp((z - uDof.y) / (z + uDof.z), 0.0, 1.0);
}
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(tScene, q, 0);
  vec3 c = s.rgb;
  if (uAOOn > 0.5) c *= texture2D(tAO, vUv).r;
  if (uFogOn > 0.5) { vec4 f = fogAt(vUv, tDepth); c = c * f.a + f.rgb; }
  float coc = uDof.w > 0.5 ? dofCoc(texelFetch(tDepth, q, 0).r) * (s.a < 0.0 ? 1.0 : smoothstep(0.9, 1.0, s.a)) : 0.0;
  gl_FragColor = vec4(uCompress > 0.5 ? compress(c) : c, coc);
  gMotion = vec4(0.0);
  if (uMove > 0.5) {
    ivec2 size = textureSize(tDepth, 0), qn = q;
    float dn = 2.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      ivec2 k = clamp(q + ivec2(i, j), ivec2(0), size - 1);
      float d = texelFetch(tDepth, k, 0).r;
      if (d < dn) { dn = d; qn = k; }
    }
    float id = texelFetch(tScene, qn, 0).a;
    gMotion.xy = motion((vec2(qn) + 0.5) / vec2(size), dn, id);
    if (gMotion.x > -8.0) gMotion.xy += swayOf(id) * uSwayPx;
  }
}`;
const DOF_PRE_FRAG = `
uniform sampler2D tScene;
uniform vec2 uIn;
uniform float uDofScale;
void main() {
  vec2 base = floor(gl_FragCoord.xy) * 2.0;
  vec3 sum = vec3(0.0); float ws = 0.0, cmax = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 sc = texture2D(tScene, min(base + vec2(float(i & 1), float(i >> 1)) + 0.5, uIn - 0.5) / uIn);
    float w = abs(sc.a) + 0.05;
    sum += sc.rgb * w; ws += w;
    if (abs(sc.a) > abs(cmax)) cmax = sc.a;
  }
  gl_FragColor = vec4(sum / ws, cmax * 0.5 * uDofScale);
}`;
const DOF_GATHER_FRAG = `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uMaxTaps, uRmax;
varying vec2 vUv;
void main() {
  vec4 c0 = texture2D(tSrc, vUv);
  float c = c0.a, ac = abs(c), R = max(ac, uRmax);
  if (R < 0.5) { gl_FragColor = vec4(c0.rgb, ac); return; }
  float n = clamp(floor(R * R * 2.0), 8.0, uMaxTaps);
  float lod = max(log2(R / sqrt(n) * 1.3), 0.0);
  vec3 sum = c0.rgb; float ws = 1.0, nw = 0.0, nr = 0.0;
  for (int i = 0; i < 128; i++) {
    float fi = float(i);
    if (fi >= n) break;
    float r = R * sqrt((fi + 0.5) / n), a = fi * 2.39996323;
    vec4 s = textureLod(tSrc, vUv + vec2(cos(a), sin(a)) * r * uTexel, lod);
    float as = abs(s.a);
    bool front = s.a < c - 0.5;
    float w = clamp((front ? as : min(as, ac)) - r + 1.0, 0.0, 1.0);
    sum += s.rgb * w; ws += w;
    if (front) { nw += w; nr += w * as; }
  }
  float nearCover = nw > 0.0 ? nr / nw * clamp(nw / ws * 2.0, 0.0, 1.0) : 0.0;
  gl_FragColor = vec4(sum / ws, max(ac, nearCover));
}`;

const COMPOSITE_FRAG = `
uniform sampler2D tScene, tBloom, tExposure, tShafts, tMist, tDepth, tDof, tGIDbg;
uniform float uGIDbg, uNight, uSharp;
uniform vec2 uDofTexel;
uniform vec3 uShaftCol, uBowCol;
uniform vec4 uBow;
uniform mat4 uProjInv;
uniform mat3 uCamRot;
uniform float uMist, uMistRef, uBloom, uVignette, uSat, uTime, uBloomOn, uGamma;
uniform vec3 uTint, uLift, uCurve;
uniform vec4 uWater;
uniform vec2 uRes;
varying vec2 vUv;
uniform vec2 uNearFar;
uniform vec4 uDof;
uniform vec3 uDofMini;
uniform float uDofScale;
float fogLinZ(float d) { return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }
vec4 dofAt(float coc) {
  vec2 q = vUv / uDofTexel - 0.5, f = fract(q), b = (floor(q) + 0.5) * uDofTexel;
  float h = coc * 0.5 * uDofScale;
  vec4 s = vec4(0.0); float ws = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i & 1), float(i >> 1));
    vec4 d = texture2D(tDof, b + o * uDofTexel);
    float w = (o.x > 0.0 ? f.x : 1.0 - f.x) * (o.y > 0.0 ? f.y : 1.0 - f.y) / (0.2 + abs(d.a - h)) + 1e-5;
    s += d * w; ws += w;
  }
  return s / ws;
}
${LENS_PARS}
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
vec3 film(vec3 c) {
  c = max(c, 0.0);
  float l = max(dot(c, LUMA), 1e-6);
  vec4 q = pow(vec4(c, l), vec4(uCurve.x));
  q = q / (pow(q, vec4(0.978)) * uCurve.y + uCurve.z);
  vec3 r = mix(q.rgb, c * (q.a / l), mix(0.9, 0.35, smoothstep(0.4, 3.0, l)));
  float y = dot(r, LUMA), m = max(r.r, max(r.g, r.b)), top = 1.0 - 0.2 * exp((0.8 - max(m, 0.8)) * 5.0);
  if (m > 0.8) r = y + (r - y) * clamp((top - y) / max(m - y, 1e-5), 0.0, 1.0);
  return clamp(r, 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 cie(float l) {
  float t1 = (l - 442.0) * (l < 442.0 ? 0.0624 : 0.0374), t2 = (l - 599.8) * (l < 599.8 ? 0.0264 : 0.0323), t3 = (l - 501.1) * (l < 501.1 ? 0.0490 : 0.0382);
  float u1 = (l - 568.8) * (l < 568.8 ? 0.0213 : 0.0247), u2 = (l - 530.9) * (l < 530.9 ? 0.0613 : 0.0322);
  float v1 = (l - 437.0) * (l < 437.0 ? 0.0845 : 0.0278), v2 = (l - 459.0) * (l < 459.0 ? 0.0385 : 0.0725);
  return vec3(0.362 * exp(-0.5 * t1 * t1) + 1.056 * exp(-0.5 * t2 * t2) - 0.065 * exp(-0.5 * t3 * t3),
              0.821 * exp(-0.5 * u1 * u1) + 0.286 * exp(-0.5 * u2 * u2),
              1.217 * exp(-0.5 * v1 * v1) + 0.681 * exp(-0.5 * v2 * v2));
}
vec3 rainbow(float th) {
  if (th > 57.0) return vec3(0.0);
  const mat3 XYZ2RGB = mat3(3.2406, -0.9689, 0.0557, -1.5372, 1.8758, -0.2040, -0.4986, 0.0415, 1.0570);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    float f = (float(i) + 0.5) / 12.0, l = 400.0 + 300.0 * f;
    float a1 = (th - (40.6 + 1.75 * f)) / 0.6, a2 = (th - (53.8 - 3.2 * f)) / 0.8;
    sum += XYZ2RGB * cie(l) * (exp(-a1 * a1) + 0.42 * exp(-a2 * a2));
  }
  sum = max(sum / 12.0, 0.0);
  return sum + vec3(0.06) * smoothstep(41.0, 36.0, th);
}
void main() {
  float ex = texture2D(tExposure, vec2(0.5)).r;
  vec4 sc = texture2D(tScene, vUv);
  vec3 c = sc.rgb;
  if (uSharp > 0.0) {
    vec2 t = 1.0 / uRes;
    vec3 n = texture2D(tScene, vUv + vec2(0.0, t.y)).rgb, s = texture2D(tScene, vUv - vec2(0.0, t.y)).rgb;
    vec3 e = texture2D(tScene, vUv + vec2(t.x, 0.0)).rgb, w = texture2D(tScene, vUv - vec2(t.x, 0.0)).rgb;
    vec3 k = c / (1.0 + c), kn = n / (1.0 + n), ks = s / (1.0 + s), ke = e / (1.0 + e), kw = w / (1.0 + w);
    vec3 lo = min(k, min(min(kn, ks), min(ke, kw))), hi = max(k, max(max(kn, ks), max(ke, kw)));
    k = clamp(k + uSharp * (k - 0.25 * (kn + ks + ke + kw)), lo, hi);
    c = k / max(1.0 - k, 1e-4);
  }
  if (uGIDbg > 0.5) {
    vec3 ga = texture2D(tGIDbg, vec2(vUv.x / 3.0, vUv.y)).rgb, gy = texture2D(tGIDbg, vec2((vUv.x + 1.0) / 3.0, vUv.y)).rgb;
    c = uGIDbg > 1.5 ? ga : 0.5 * max(ga + 0.6666667 * gy, 0.1 * ga);
  }
  if (uDof.w > 0.5) {
    float coc = abs(sc.a), t = smoothstep(0.6, 2.4, coc);
    if (uDofMini.y > 0.5) {
      vec4 b = dofAt(coc);
      c = mix(c, b.rgb, max(t, smoothstep(0.3, 1.2, b.a / uDofScale)));
    } else if (t > 0.0) c = mix(c, dofAt(coc).rgb, t);
  }
  if (uWater.w > 0.0) {
    vec3 Tw = exp(-min(fogLinZ(texture2D(tDepth, vUv).r), 300.0) * uWater.w * vec3(1.7, 0.8, 0.65));
    c = c * Tw + uWater.rgb * (1.0 - Tw);
  }
  if (uLens > 0.5) c = throughLens(c);
  c *= ex;
  if (uNight > 0.0) {
    float rods = dot(c, vec3(0.03, 0.57, 0.40));
    float k = uNight * (1.0 - smoothstep(0.02, 0.3, max(rods, dot(c, vec3(0.2126, 0.7152, 0.0722)))));
    c = mix(c, rods * vec3(0.8, 0.97, 1.22), 0.88 * k);
  }
  if (uBloomOn > 0.5) c += texture2D(tBloom, vUv).rgb * uBloom;
  c += texture2D(tShafts, vUv).r * uShaftCol * ex;
  if (uBow.w > 0.0) {
    float dz = texture2D(tDepth, vUv).r;
    vec4 vp = uProjInv * vec4(vUv * 2.0 - 1.0, dz * 2.0 - 1.0, 1.0);
    vec3 v = vp.xyz / vp.w;
    float far = dz >= 0.9999985 ? 1.0 : smoothstep(120.0, 400.0, length(v));
    float th = degrees(acos(clamp(dot(normalize(uCamRot * v), uBow.xyz), -1.0, 1.0)));
    c += rainbow(th) * uBowCol * ex * far;
  }
  if (uMist > 0.0) c += uMist * min(1.0, uMistRef / ex) * max(texture2D(tMist, vUv).rgb * 0.2 - c, 0.0);
  c = max(c * uTint + uLift, 0.0);
  c = film(c);
  c = clamp(mix(vec3(dot(c, LUMA)), c, uDofMini.y > 0.5 ? uSat * 1.18 : uSat), 0.0, 1.0);
  vec2 v = vUv - 0.5;
  c *= 1.0 - uVignette * smoothstep(0.08, 0.6, dot(v, v));
  vec3 s = toSRGB(c);
  s = pow(s, vec3(1.0 / uGamma));
  vec2 p = gl_FragCoord.xy + fract(uTime) * 61.0;
  s += (hash(p) + hash(p + 17.31) - 1.0) / 255.0;
  gl_FragColor = vec4(s, 1.0);
}`;

const GREY = 0.18, WHITE = 9;
function filmCurve(a, out) {
  const d = 0.978, m = GREY ** a, md = m ** d, w = WHITE ** a, wd = w ** d, k = (wd - md) * GREY;
  return out.set(a, (w * GREY - m) / k, (wd * m - w * md * GREY) / k);
}

const COPY_FRAG = `
uniform sampler2D tSrc;
varying vec2 vUv;
void main() { gl_FragColor = texture2D(tSrc, vUv); }`;

const _sunNdc = new THREE.Vector3(), _camFwd = new THREE.Vector3(), _giP = new THREE.Vector3();

function followTruck(screen) {
  screen.trackCars();
  const c = screen.cars[0], at = GI_TRACED.giCarAt.value;
  GI_TRACED.giCarMove.value.copy(screen.carMove);
  if (!c?.root.visible) { at.w = 0; return; }
  _giP.copy(c.c).applyMatrix4(c.root.matrixWorld);
  at.set(_giP.x, _giP.y, _giP.z, Math.max(c.half.z - c.half.x, 0.01));
  GI_TRACED.giCarDir.value.set(0, 0, 1).transformDirection(c.root.matrixWorld);
}

export class RenderPipeline {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quad = new FullScreenQuad(null);
    this.width = 1; this.height = 1;
    this.outWidth = 1; this.outHeight = 1;
    this.upscale = 1;
    this.touch = true;
    this.msaa = 4;
    this.fxaa = false;
    this.bloomLevels = 6;
    this.params = {
      bloom: true, softGlow: true, rays: true, bloomStrength: 0.06, bloomThreshold: 1.6, bloomKnee: 0.6, bloomRadius: 1.0,
      mist: 0,
      mistRef: 1e6,
      exposure: 0.72, autoExposure: false, auto: 1, key: 0.18, minExposure: 0.72, maxExposure: 0.72, adaptRate: 1.5, exposureBias: 0,
      meterMean: 0,
      vignette: 0.15, gamma: 1, saturation: 1.0, contrast: 1.3, tint: new THREE.Color(1, 1, 1), lift: new THREE.Color(0, 0, 0),
      shaftDir: new THREE.Vector3(0, 1, 0), shaftCol: new THREE.Vector3(),
      bow: new THREE.Vector4(0, -1, 0, 0), bowCol: new THREE.Vector3(),
      dof: 0, dofStart: 60, dofRoll: 400, dofMini: false, dofFocus: 10, dofMiniSlope: 4,
      night: 0,
      taaSharp: 0.6,
      motionBlur: 0,
      underwater: 0, waterCol: new THREE.Color(0.02, 0.072, 0.076), waterLight: new THREE.Vector3(1, 1, 1), waterDensity: 0.3,
    };
    this.time = 0;
    this.resetExposure = true;
    const hf = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.hdr = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.msaa, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.hdr.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType);
    this.ssao = false;
    this.ao = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { ...hf }));
    this.hdr.texture.name = 'hdr';
    this.prep = new THREE.WebGLRenderTarget(1, 1, { ...hf, count: 2 });
    this.prep.texture.name = 'prep';
    Object.assign(this.prep.textures[1], { name: 'motion', format: THREE.RGFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.ldr = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.mips = [];
    for (let i = 0; i < this.bloomLevels; i++) this.mips.push(new THREE.WebGLRenderTarget(1, 1, { ...hf, count: i ? 2 : 1 }));
    this.lum = new THREE.WebGLRenderTarget(128, 128, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
    this.adapt = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }));
    this.adaptIdx = 0;
    this.dofTaps = 0;
    this.dofRT = [0, 1].map(i => new THREE.WebGLRenderTarget(1, 1, { ...hf, ...(i === 0 ? { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true } : {}) }));

const down = () => ({ tSrc: { value: null }, tSrc2: { value: null }, tExposure: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 }, uKnee: { value: 0.5 }, uFirst: { value: 0 } });
    this.downMat = mat(DOWN_FRAG, down()); this.downPairMat = mat('#define PAIR\n' + DOWN_FRAG, down());
    const up = () => ({ tSrc: { value: null }, tSrc2: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1 } });
    const add = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true };
    this.upMat = mat(UP_FRAG, up(), add); this.upPairMat = mat('#define PAIR\n' + UP_FRAG, up(), add);
    this.lumMat = mat(LUM_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uOwn: { value: 1 } });
    this.adaptMat = mat(ADAPT_FRAG, { tLum: { value: this.lum.texture }, tPrev: { value: null }, uKey: { value: 0.18 }, uMin: { value: 1 }, uMax: { value: 1 }, uRate: { value: 0.05 }, uLevel: { value: 7 }, uReset: { value: 1 }, uBias: { value: 0 }, uExp: { value: 1 }, uAuto: { value: 0 }, uMean: { value: 0 } });
    this.compMat = mat(COMPOSITE_FRAG, {
      tScene: { value: this.hdr.texture }, tBloom: { value: this.mips[0].texture }, tExposure: { value: null }, tMist: { value: this.mips[1].textures[1] }, uMist: { value: 0 }, uMistRef: { value: 1e6 },
      tDepth: { value: this.hdr.depthTexture }, uBow: { value: new THREE.Vector4() }, uBowCol: { value: new THREE.Vector3() }, uProjInv: { value: new THREE.Matrix4() }, uCamRot: { value: new THREE.Matrix3() },
      uBloom: { value: 0.05 }, uBloomOn: { value: 1 }, uVignette: { value: 0.25 }, uGamma: { value: 1 }, uSat: { value: 1 }, uCurve: { value: new THREE.Vector3(1.3, 1, 0.5) }, uTime: { value: 0 },
      uTint: { value: new THREE.Color(1, 1, 1) }, uLift: { value: new THREE.Color(0, 0, 0) }, uRes: { value: new THREE.Vector2() },
      uWater: { value: new THREE.Vector4() }, tGIDbg: { value: null }, uGIDbg: { value: 0 }, uNight: { value: 0 }, uSharp: { value: 0 },
    });
    this.aoMat = mat(AO_FRAG, {
      tDepth: { value: this.hdr.depthTexture }, uProjInv: { value: new THREE.Matrix4() }, uTexel: { value: new THREE.Vector2() },
      uProjScale: { value: 1 }, uRadius: { value: 1.4 }, uIntensity: { value: 1.8 }, uMaxPx: { value: 80 }, uFadeFar: { value: 160 },
    });
    this.aoMat.defines = { AO_SAMPLES: 16 };
    this.aoBlurMat = mat(AO_BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.shafts = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }));
    this.shaftMaskMat = mat(SHAFT_MASK_FRAG, { tDepth: { value: this.hdr.depthTexture }, tClouds: { value: null }, uCloudsOn: { value: 0 }, uSun: { value: new THREE.Vector2() }, uAspect: { value: 1 } });
    this.clouds = null;
    this.fog = null;
    this.gi = null;
    this.blackTex = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.blackTex.needsUpdate = true;
    this.cloudCompMat = new THREE.ShaderMaterial({
      vertexShader: CLOUD_VERT, fragmentShader: CLOUD_COMP_FRAG, uniforms: { tClouds: { value: null }, uTexel: { value: new THREE.Vector2() }, tSheet: { value: this.blackTex }, tMist: { value: this.blackTex }, uSpill: { value: 0 } },
      depthTest: true, depthWrite: false, depthFunc: THREE.LessEqualDepth, transparent: true,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.shaftBlurMat = mat(SHAFT_BLUR_FRAG, { tSrc: { value: null }, uSun: { value: new THREE.Vector2() }, uLen: { value: 1 } });
    this.compMat.uniforms.tShafts = { value: this.blackTex };
    this.compMat.uniforms.uShaftCol = { value: new THREE.Vector3() };
    this.compMat.uniforms.uNearFar = { value: new THREE.Vector2(0.1, 6000) };
    this.fxaaMat = new THREE.ShaderMaterial({ ...FXAAShader, uniforms: THREE.UniformsUtils.clone(FXAAShader.uniforms), depthTest: false, depthWrite: false });
    this.copyMat = mat(COPY_FRAG, { tSrc: { value: null } });
    const dofU = { value: new THREE.Vector4() }, dofMiniU = { value: new THREE.Vector3() };
    const dofScaleU = { value: 1 };
    this.prepMat = mat(PREP_FRAG, {
      tScene: { value: this.hdr.texture }, tDepth: { value: this.hdr.depthTexture }, tAO: { value: this.ao[1].texture }, uAOOn: { value: 0 }, uCompress: { value: 0 }, uMove: { value: 0 }, uSwayPx: { value: new THREE.Vector2() }, ...MOTION,
      tFog: { value: this.blackTex }, uFogSize: { value: new THREE.Vector2(1, 1) }, uNearFar: this.compMat.uniforms.uNearFar, uFogOn: { value: 0 }, uDof: dofU, uDofMini: dofMiniU,
    });
    this.dofPreMat = mat(DOF_PRE_FRAG, { tScene: { value: null }, uIn: { value: new THREE.Vector2(1, 1) }, uDofScale: dofScaleU });
    this.dofGatherMat = mat(DOF_GATHER_FRAG, { tSrc: { value: this.dofRT[0].texture }, uTexel: { value: new THREE.Vector2() }, uMaxTaps: { value: 48 }, uRmax: { value: 0 } });
    Object.assign(this.compMat.uniforms, { tDof: { value: this.dofRT[1].texture }, uDofTexel: { value: new THREE.Vector2() }, uDof: dofU, uDofMini: dofMiniU, uDofScale: dofScaleU });
    this.gpuTimer = null;
    this.reflect = new ScreenReflect(renderer);
    this.taa = new TAA(renderer);
    this.motionBlur = new MotionBlur(renderer);
    this.lens = new Lens(renderer);
    Object.assign(this.compMat.uniforms, { uLens: { value: 0 }, tLens: { value: this.lens.rt.textures[0] }, tLensMud: { value: this.lens.rt.textures[1] }, tLensScene: { value: this.lens.small.texture } });
  }

  configure({ msaa, fxaa, taa, upscale, ssao, dofTaps }) {
    if (upscale !== undefined) this.upscale = upscale;
    if (taa !== undefined) this.taa.setEnabled(!!taa);
    if (dofTaps !== undefined) this.dofTaps = dofTaps;
    if (ssao !== undefined) this.ssao = !!ssao;
    if (msaa !== undefined && msaa !== this.msaa) {
      this.msaa = msaa;
      this.hdr.dispose();
      this.hdr.samples = msaa;
    }
    if (fxaa !== undefined) this.fxaa = fxaa;
  }

  setSize(outW, outH) {
    outW = Math.max(1, Math.round(outW)); outH = Math.max(1, Math.round(outH));
    const k = this.taa.enabled ? this.upscale : 1, w = Math.max(1, Math.round(outW * k)), h = Math.max(1, Math.round(outH * k));
    this.outWidth = outW; this.outHeight = outH;
    this.width = w; this.height = h;
    GI_TRACED.giLod.value = Math.log2(h / outH);
    this.hdr.setSize(w, h);
    this.prep.setSize(w, h);
    this.ldr.setSize(outW, outH);
    let mw = w, mh = h;
    for (const m of this.mips) { mw = Math.max(1, mw >> 1); mh = Math.max(1, mh >> 1); m.setSize(mw, mh); }
    for (const t of this.ao) t.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    for (const t of this.shafts) t.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
    for (const t of this.dofRT) t.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.clouds?.setSize(w, h);
    this.reflect.setSize(w, h);
    this.taa.setSize(w, h, outW, outH);
    this.motionBlur.setSize(outW, outH);
    this.lens.setSize(outW, outH);
    this.fxaaMat.uniforms.resolution.value.set(1 / outW, 1 / outH);
    this.compMat.uniforms.uRes.value.set(outW, outH);
  }

  useSpill(spill) { Object.assign(this.cloudCompMat.uniforms, spill.cover); }

  passes() {
    const { gi, clouds, fog, reflect, taa, motionBlur } = this, giOn = !!gi?.enabled, cloudsOn = !!clouds?.enabled, taaOn = taa.enabled, fxaa = this.fxaa && !taaOn;
    const all = o => Object.values(o).filter(v => v?.isShaderMaterial);
    const skip = new Set([this.compMat, this.fxaaMat, this.copyMat]), off = new Set();
    if (!this.ssao || giOn) { off.add(this.aoMat); off.add(this.aoBlurMat); }
    if (!this.dofTaps) { off.add(this.dofPreMat); off.add(this.dofGatherMat); }
    if (!cloudsOn) off.add(this.cloudCompMat);
    const now = [[fxaa ? this.fxaaMat : this.compMat, true]], later = [[fxaa ? this.compMat : this.fxaaMat, true]];
    (fxaa ? now : later).push([this.compMat, false]);
    for (const m of all(this)) if (!skip.has(m)) (off.has(m) ? later : now).push([m, false]);
    for (const [on, o] of [[giOn, gi?.screen], [giOn, gi?.world], [cloudsOn, clouds], [fog?.active, fog], [reflect.enabled, reflect], [taaOn, taa], [this.params.motionBlur > 0, motionBlur], [true, this.lens]]) if (o) (on ? now : later).push(...all(o).map(m => [m, false]));
    return { now, later };
  }

  pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  render(dt = 1 / 60) {
    const r = this.renderer, P = this.params;
    this.time += dt;
    const prevAutoClear = r.autoClear;
    r.autoClear = true;
    const gi = this.gi, giOn = !!(gi && gi.enabled);
    let cut = false;
    if (this.resetExposure) { this.reflect.cut(); this.taa.cut(); }
    const taaOn = this.taa.enabled;
    if (taaOn) this.taa.jitter(this.camera);
    const sway = windUniforms().uSway.value;
    sway.y = taaOn ? this.outWidth : 0; sway.z = this.outHeight;
    setSwayOn(taaOn);
    REFLECT.reflInfo.value.y = taaOn ? this.taa.frame % 64 : 0;
    GI_TRACED.giTouch.value.x = taaOn && this.touch ? 0.9 : 0;
    GI_TRACED.giTouch.value.y = this.taa.frame % 64;
    if (giOn) {
      if (gi.env.lightJump || gi.env.anim) { gi.world.hurry = Math.max(gi.world.hurry, 10); gi.env.lightJump = false; }
      cut = gi.screen.cut || !gi.screen.ready;
      if (cut) gi.world.hurry = Math.max(gi.world.hurry, 8);
      gi.world.update(this.camera, gi.env, GI);
      gi.screen.setSize(this.width, this.height);
      if (gi.focus) { gi.world.renderHere(_giP.copy(gi.focus).setY(gi.focus.y + 1)); gi.world.writeHere(gi.screen.atlas, gi.screen.w); }
      GI_TRACED.giPart.value = gi.screen.part;
      GI_TRACED.tGI.value = gi.screen.atlas.texture;
      GI_TRACED.giPrevVP.value.copy(gi.screen.viewProj);
      GI_TRACED.giAtlas.value.set(gi.screen.ready && !gi.noForward ? 1 : 0, 0.5 / gi.screen.w, 1 / this.width, 1 / this.height);
      GI_TRACED.giRes.value.set(gi.screen.w, gi.screen.h);
      followTruck(gi.screen);
    } else GI_TRACED.giAtlas.value.x = 0;
    r.setRenderTarget(this.hdr);
    r.render(this.scene, this.camera);
    if (giOn) {
      gi.screen.render(this.camera, this.hdr.texture, this.hdr.depthTexture);
      if (cut) {
        GI_TRACED.giPrevVP.value.copy(gi.screen.viewProj);
        followTruck(gi.screen);
        GI_TRACED.giAtlas.value.x = gi.noForward ? 0 : 1;
        GI_TRACED.tGI.value = gi.screen.atlas.texture;
        if (gi.focus) gi.world.writeHere(gi.screen.atlas, gi.screen.w);
        r.setRenderTarget(this.hdr);
        r.render(this.scene, this.camera);
        gi.screen.cut = true;
        gi.screen.render(this.camera, this.hdr.texture, this.hdr.depthTexture);
      }
    }

    sway.x = 0;
    const cloudsOn = !!(this.clouds && this.clouds.enabled);
    if (cloudsOn) {
      this.clouds.setSize(this.width, this.height);
      this.clouds.render(this.camera, this.hdr.depthTexture);
      this.cloudCompMat.uniforms.tClouds.value = this.clouds.texture;
      this.cloudCompMat.uniforms.uTexel.value.set(1 / this.clouds.width, 1 / this.clouds.height);
      r.autoClear = false;
      this.pass(this.cloudCompMat, this.hdr);
      r.autoClear = true;
    }
    if (this.over?.visible) {
      r.autoClear = false;
      r.setRenderTarget(this.hdr);
      r.render(this.over, this.camera);
      r.autoClear = true;
    }
    this.shaftMaskMat.uniforms.uCloudsOn.value = cloudsOn ? 1 : 0;
    this.reflect.capture(this.hdr.texture, this.hdr.depthTexture, this.camera);
    this.taa.track(this.camera);

    const fogOn = !!(this.fog && this.fog.active);
    if (fogOn) {
      this.fog.giOn = giOn;
      this.fog.setSize(this.width, this.height);
      this.fog.render(this.camera, this.hdr.depthTexture);
    }
    this.shaftMaskMat.uniforms.tClouds.value = cloudsOn ? this.clouds.texture : null;

    const aoOn = this.ssao && !giOn;
    if (aoOn) {
      const au = this.aoMat.uniforms, cam = this.camera;
      au.uProjInv.value.copy(cam.projectionMatrixInverse);
      au.uTexel.value.set(1 / this.width, 1 / this.height);
      au.uProjScale.value = cam.projectionMatrix.elements[5] * 0.5 * this.height;
      au.uMaxPx.value = this.height * 0.08;
      this.pass(this.aoMat, this.ao[0]);
      const bm = this.aoBlurMat.uniforms;
      bm.tSrc.value = this.ao[0].texture; bm.uDir.value.set(1 / this.ao[0].width, 1 / this.ao[0].height);
      this.pass(this.aoBlurMat, this.ao[1]);
    }

    const cu = this.compMat.uniforms;
    cu.uNearFar.value.set(this.camera.near, this.camera.far);
    const dofOn = this.dofTaps > 0 && P.dof > 0;
    cu.uDof.value.set(P.dof * 0.006 * this.outHeight, P.dofStart, P.dofRoll, dofOn ? 1 : 0);
    cu.uDofMini.value.set(P.dofFocus, P.dofMini ? 1 : 0, P.dofMiniSlope);
    cu.uDofScale.value = this.height / this.outHeight;
    let scene = this.hdr.texture;
    this.motionBlur.shutter = P.motionBlur;
    const move = taaOn || this.motionBlur.enabled;
    if (move || fogOn || aoOn || dofOn) {
      const pu = this.prepMat.uniforms;
      pu.uAOOn.value = aoOn ? 1 : 0;
      pu.uFogOn.value = fogOn ? 1 : 0;
      if (fogOn) { pu.tFog.value = this.fog.texture; pu.uFogSize.value.set(this.fog.width, this.fog.height); }
      pu.uCompress.value = taaOn ? 1 : 0;
      pu.uMove.value = move ? 1 : 0;
      pu.uSwayPx.value.set(1 / this.outWidth, 1 / this.outHeight);
      this.pass(this.prepMat, this.prep);
      scene = this.prep.texture;
    }
    const moved = this.prep.textures[1];
    if (taaOn) scene = this.taa.resolve(scene, moved);
    if (this.motionBlur.enabled) scene = this.motionBlur.render(scene, moved, this.hdr.depthTexture, this.camera);

    const cu0 = this.compMat.uniforms;
    cu0.tShafts.value = this.blackTex;
    if (P.rays && P.shaftCol.lengthSq() > 1e-8) {
      const cam = this.camera;
      _sunNdc.copy(P.shaftDir).multiplyScalar(1000).add(cam.position).project(cam);
      cam.getWorldDirection(_camFwd);
      const facing = THREE.MathUtils.smoothstep(_camFwd.dot(P.shaftDir), 0.0, 0.35);
      const onScreen = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(_sunNdc.x), Math.abs(_sunNdc.y)), 0.9, 1.8);
      const k = facing * onScreen;
      if (k > 0.001) {
        const sx = _sunNdc.x * 0.5 + 0.5, sy = _sunNdc.y * 0.5 + 0.5;
        const mm = this.shaftMaskMat.uniforms;
        mm.uSun.value.set(sx, sy); mm.uAspect.value = this.width / this.height;
        this.pass(this.shaftMaskMat, this.shafts[0]);
        const bm2 = this.shaftBlurMat.uniforms;
        bm2.uSun.value.set(sx, sy);
        bm2.tSrc.value = this.shafts[0].texture; bm2.uLen.value = 0.9;
        this.pass(this.shaftBlurMat, this.shafts[1]);
        bm2.tSrc.value = this.shafts[1].texture; bm2.uLen.value = 0.25;
        this.pass(this.shaftBlurMat, this.shafts[0]);
        cu0.tShafts.value = this.shafts[0].texture;
        cu0.uShaftCol.value.copy(P.shaftCol).multiplyScalar(k);
      }
    }

    const prev = this.adapt[this.adaptIdx], next = this.adapt[1 - this.adaptIdx];
    this.adaptIdx = 1 - this.adaptIdx;
    const am = this.adaptMat.uniforms;
    if (P.autoExposure) {
      this.lumMat.uniforms.tSrc.value = this.hdr.texture;
      this.lumMat.uniforms.uTexel.value.set(1 / 128, 1 / 128); this.lumMat.uniforms.uOwn.value = this.seated ? 0.02 : 1;
      this.pass(this.lumMat, this.lum);
      am.uMin.value = P.minExposure; am.uMax.value = P.maxExposure; am.uKey.value = P.key; am.uBias.value = P.exposureBias;
      am.uAuto.value = P.auto; am.uMean.value = P.meterMean;
    } else {
      am.uMin.value = am.uMax.value = P.exposure; am.uBias.value = 0;
      am.uAuto.value = 0;
    }
    am.uExp.value = P.exposure;
    am.tPrev.value = prev.texture;
    am.uRate.value = 1 - Math.exp(-dt * P.adaptRate);
    am.uReset.value = this.resetExposure ? 1 : 0;
    this.resetExposure = false;
    this.pass(this.adaptMat, next);
    const exposureTex = next.texture;

    const bloomOn = P.bloom && P.bloomStrength > 0, mistOn = P.softGlow && P.mist > 0, { mips } = this;
    if (bloomOn) {
      const dm = this.downMat.uniforms;
      dm.tExposure.value = exposureTex;
      dm.uThreshold.value = P.bloomThreshold; dm.uKnee.value = P.bloomKnee;
      dm.tSrc.value = scene; dm.uTexel.value.set(1 / this.width, 1 / this.height);
      this.pass(this.downMat, mips[0]);
    }
    if (bloomOn || mistOn) {
      const dm = this.downPairMat.uniforms, um = this.upPairMat.uniforms;
      dm.tExposure.value = exposureTex;
      for (let i = 1; i < mips.length; i++) {
        const s = mips[i - 1];
        dm.tSrc.value = s.texture; dm.tSrc2.value = i === 1 ? scene : s.textures[1];
        dm.uTexel.value.set(1 / s.width, 1 / s.height); dm.uFirst.value = i === 1 ? 1 : 0;
        this.pass(this.downPairMat, mips[i]);
      }
      r.autoClear = false;
      um.uRadius.value = this.upMat.uniforms.uRadius.value = P.bloomRadius;
      for (let i = mips.length - 1; i > (bloomOn ? 0 : 1); i--) {
        const s = mips[i], m = i > 1 ? this.upPairMat : this.upMat, u = m.uniforms;
        u.tSrc.value = s.texture; u.tSrc2.value = s.textures[1]; u.uTexel.value.set(1 / s.width, 1 / s.height);
        this.pass(m, mips[i - 1]);
      }
      r.autoClear = true;
    }

    if (dofOn) {
      const pu = this.dofPreMat.uniforms;
      pu.tScene.value = scene;
      pu.uIn.value.set(this.width, this.height);
      this.pass(this.dofPreMat, this.dofRT[0]);
      const gu = this.dofGatherMat.uniforms;
      gu.uTexel.value.set(1 / this.dofRT[0].width, 1 / this.dofRT[0].height);
      gu.uMaxTaps.value = P.dofMini ? Math.max(this.dofTaps, 96) : this.dofTaps;
      gu.uRmax.value = P.dofMini ? cu.uDof.value.x * 0.5 * cu.uDofScale.value : 0;
      this.pass(this.dofGatherMat, this.dofRT[1]);
      cu.uDofTexel.value.copy(gu.uTexel.value);
    }

    const lens = this.lens, lensOn = lens.active;
    cu.uLens.value = lensOn ? 1 : 0;
    if (lensOn) {
      lens.smallMat.uniforms.tSrc.value = scene; lens.smallMat.uniforms.uTexel.value.set(1 / this.width, 1 / this.height);
      this.pass(lens.smallMat, lens.small);
      lens.render(this.camera, this.hdr.depthTexture);
    }

    cu.tExposure.value = exposureTex;
    cu.tScene.value = scene;
    cu.uSharp.value = taaOn ? P.taaSharp : 0;
    cu.uBloomOn.value = bloomOn ? 1 : 0;
    cu.uBloom.value = P.bloomStrength;
    cu.uMist.value = mistOn ? P.mist : 0; cu.uMistRef.value = P.mistRef;
    cu.uBow.value.copy(P.bow); cu.uBowCol.value.copy(P.bowCol);
    cu.uWater.value.set(P.waterCol.r * P.waterLight.x, P.waterCol.g * P.waterLight.y, P.waterCol.b * P.waterLight.z, P.waterDensity * P.underwater);
    if (P.bow.w > 0) { cu.uProjInv.value.copy(this.camera.projectionMatrixInverse); cu.uCamRot.value.setFromMatrix4(this.camera.matrixWorld); }
    cu.uVignette.value = P.vignette; cu.uGamma.value = P.gamma; cu.uSat.value = P.saturation; filmCurve(P.contrast, cu.uCurve.value);
    cu.uTint.value.copy(P.tint); cu.uLift.value.copy(P.lift);
    cu.uTime.value = this.time;
    cu.uNight.value = P.night || 0;
    cu.uGIDbg.value = giOn ? (P.giDebug || 0) : 0; cu.tGIDbg.value = giOn ? gi.screen.atlas.texture : null;
    if (this.fxaa && !taaOn) {
      this.pass(this.compMat, this.ldr);
      this.fxaaMat.uniforms.tDiffuse.value = this.ldr.texture;
      this.pass(this.fxaaMat, null);
    } else {
      this.pass(this.compMat, null);
    }
    r.autoClear = prevAutoClear;
    if (taaOn) this.taa.unjitter(this.camera);
  }

  dispose() {
    for (const t of [this.hdr, this.prep, this.ldr, this.lum, ...this.mips, ...this.adapt, ...this.ao, ...this.shafts, ...this.dofRT]) t.dispose();
  }
}
