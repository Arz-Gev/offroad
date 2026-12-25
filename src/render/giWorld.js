import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { MAP_SIZE, FAR_SIZE, FAR_CELL, FAR_N } from '../world/terrain.js';
import { ORIGIN, mod } from '../world/origin.js';
import { CLOUD_GLSL, cloudUniforms } from '../world/clouds.js';
import { SKYLINE, SKYLINE_GLSL, skylineUniforms } from './skyline.js';

export const GIW = { N: 64, LEVELS: 3, SPACING: [2, 8, 32], LAYERS: 4, HEIGHTS: [0.3, 1.6, 5, 14], RAYS: 16, TURNS: [8, 16, 16] };
const HN = 1024;
const MODEL_ROWS = 96, MODEL_TREES = 2500, UPLOAD_ROWS = 128;
const HALF = MAP_SIZE / 2, FN = FAR_N + 1, FAR_HALF = FAR_SIZE / 2;
const TW = GIW.N * GIW.LAYERS, TH = GIW.N * GIW.LEVELS;
const PW = (GIW.N + 2) * GIW.LAYERS, PH = (GIW.N + 2) * GIW.LEVELS;
const RAY_SIDE = 4;
const SIGMA = 0.32, LEAF = [0.07, 0.125, 0.04];
const CROWN = { spruce: 1, pine: 0.8, birch: 0.55, apple: 0.7, oak: 0.75, dead: 0.12 };
const f1 = v => v.toFixed(1);

const VERT = `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COPY_FRAG = `
precision highp float;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
uniform sampler2D tPrev0, tPrev1, tPrev2;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  o0 = texelFetch(tPrev0, px, 0); o1 = texelFetch(tPrev1, px, 0); o2 = texelFetch(tPrev2, px, 0);
}`;

const COMMON = `
#define GI_N ${GIW.N}
const float GI_SP[3] = float[3](${GIW.SPACING.map(f1).join(', ')});
const float GI_H[4] = float[4](${GIW.HEIGHTS.map(v => v.toFixed(2)).join(', ')});
uniform vec4 uGICenter[3];
uniform vec2 uGIShift[3];
uniform sampler2D tGIHeight;
ivec2 giTexel(int l, int k, ivec2 cell) {
  vec2 t = mod(vec2(cell) + uGIShift[l], float(GI_N));
  return ivec2(k * GI_N + int(t.x), l * GI_N + int(t.y));
}
float giGround(vec2 xz, float lod) {
  if (max(abs(xz.x), abs(xz.y)) < ${f1(HALF - 2)}) return textureLod(tGIHeight, xz / ${f1(MAP_SIZE)} + 0.5, lod).r;
  return textureLod(SKYLINE_TEX, vec3((xz.yx + ${f1(FAR_HALF + FAR_CELL / 2)}) / ${f1(FN * FAR_CELL)}, 0.0), 0.0).r;
}
float giLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 giIrradiance(vec3 A, vec3 Y, vec2 X, vec3 n) {
  return 3.14159265 * max(A + 0.6666667 * (Y * n.y + A * (dot(X, n.xz) / max(giLum(A), 1e-6))), 0.1 * A);
}
vec3 giRadiance(vec3 A, vec3 Y, vec2 X, vec3 w) { return max(A + Y * w.y + A * (dot(X, w.xz) / max(giLum(A), 1e-6)), vec3(0.0)); }
`;

export function giVolumeGLSL() {
  return COMMON + `
uniform sampler2D tGIP0, tGIP1, tGIP2;
uniform vec3 uGIFallA, uGIFallY;
void giVolume(vec3 p, float h, out vec3 A, out vec4 Y, out vec2 X) {
  float k0 = 0.0, k1 = 0.0, kt = 0.0;
  if (h >= GI_H[3]) { k0 = 3.0; k1 = 3.0; }
  else if (h > GI_H[2]) { k0 = 2.0; k1 = 3.0; kt = (h - GI_H[2]) / (GI_H[3] - GI_H[2]); }
  else if (h > GI_H[1]) { k0 = 1.0; k1 = 2.0; kt = (h - GI_H[1]) / (GI_H[2] - GI_H[1]); }
  else if (h > GI_H[0]) { k1 = 1.0; kt = (h - GI_H[0]) / (GI_H[1] - GI_H[0]); }
  A = vec3(0.0); Y = vec4(0.0); X = vec2(0.0);
  float over = clamp((h - GI_H[3]) / 10.0, 0.0, 1.0), left = 1.0 - over;
  for (int l = 0; l < ${GIW.LEVELS}; l++) {
    vec2 f = p.xz / GI_SP[l], r = f - uGICenter[l].xy;
    float m = max(abs(r.x + 0.5), abs(r.y + 0.5));
    if (m >= ${f1(GIW.N / 2 - 1.5)}) continue;
    float wl = left * clamp((${f1(GIW.N / 2 - 1.5)} - m) / 5.0, 0.0, 1.0);
    vec2 t = mod(f + uGIShift[l], ${f1(GIW.N)}) + 1.5;
    vec2 u0 = (vec2(k0, float(l)) * ${f1(GIW.N + 2)} + t) / vec2(${f1(PW)}, ${f1(PH)});
    vec3 a = textureLod(tGIP0, u0, 0.0).rgb; vec4 y = textureLod(tGIP1, u0, 0.0); vec2 x = textureLod(tGIP2, u0, 0.0).xy;
    if (kt > 0.0) {
      vec2 u1 = (vec2(k1, float(l)) * ${f1(GIW.N + 2)} + t) / vec2(${f1(PW)}, ${f1(PH)});
      a = mix(a, textureLod(tGIP0, u1, 0.0).rgb, kt); y = mix(y, textureLod(tGIP1, u1, 0.0), kt); x = mix(x, textureLod(tGIP2, u1, 0.0).xy, kt);
    }
    A += a * wl; Y += y * wl; X += x * wl;
    left -= wl;
    if (left < 0.002) break;
  }
  A += uGIFallA * (left + over); Y += vec4(uGIFallY, 1.0) * (left + over);
}
`;
}

const HERE_FRAG = `
precision highp float;
precision highp sampler2D;
precision highp sampler2DArray;
uniform vec3 uPos;
${SKYLINE_GLSL}
${giVolumeGLSL()}
void main() {
  vec3 A; vec4 Y; vec2 X;
  giVolume(uPos, max(uPos.y - giGround(uPos.xz, 0.0), 0.0), A, Y, X);
  float k = mod(floor(gl_FragCoord.x), 3.0);
  gl_FragColor = k < 0.5 ? vec4(A, 1.0) : k < 1.5 ? Y : vec4(X, 0.0, 1.0);
}`;

const PUBLISH_FRAG = `
precision highp float;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
uniform sampler2D tPrev0, tPrev1, tPrev2;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy), tile = px / ${GIW.N + 2};
  ivec2 t = ivec2(mod(vec2(px - tile * ${GIW.N + 2} - 1), ${f1(GIW.N)})) + tile * ${GIW.N};
  o0 = texelFetch(tPrev0, t, 0); o1 = texelFetch(tPrev1, t, 0); o2 = texelFetch(tPrev2, t, 0);
}`;

const RAY_GLSL = `
vec3 hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
mat3 rotFrom(vec3 u) {
  float a = 6.2831853 * u.x, b = 6.2831853 * u.y, s = sqrt(u.z);
  vec3 v = vec3(cos(b) * s, sin(b) * s, sqrt(1.0 - u.z));
  float ca = cos(a), sa = sin(a);
  return (2.0 * outerProduct(v, v) - mat3(1.0)) * mat3(ca, sa, 0.0, -sa, ca, 0.0, 0.0, 0.0, 1.0);
}
vec3 rayDir(ivec2 probe, int i, float frame) {
  float z = 1.0 - (2.0 * float(i) + 1.0) / ${f1(GIW.RAYS)}, r = sqrt(1.0 - z * z), ph = float(i) * 2.39996323;
  return rotFrom(hash3(vec3(vec2(probe), frame))) * vec3(r * cos(ph), z, r * sin(ph));
}`;

const TRACE_FRAG = `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp samplerCube;
precision highp sampler2DArray;
layout(location = 0) out vec4 o0;
${CLOUD_GLSL}
${SKYLINE_GLSL}
${COMMON}
uniform sampler2D tPrev0, tPrev1, tPrev2, tCanopy, tAlbedo;
uniform samplerCube tSky;
${RAY_GLSL}
uniform vec3 uSunDir, uSunCol, uSkyE, uLeaf, uFallA, uFallY, uGroundAvg;
uniform float uFrame, uMaxH, uSkyK;
const float PI = 3.14159265, NEAR_LEAVES = 2.5;
bool inWindow(vec2 xz) { return max(abs(xz.x), abs(xz.y)) < ${f1(HALF - 2)}; }
vec4 canopyAt(vec2 xz, float lod) { return inWindow(xz) ? textureLod(tCanopy, xz / ${f1(MAP_SIZE)} + 0.5, lod) : vec4(0.0); }

vec3 lastLight(vec3 p, vec3 n) {
  for (int l = 0; l < ${GIW.LEVELS}; l++) {
    vec2 f = p.xz / GI_SP[l], r = f - uGICenter[l].zw;
    if (max(abs(r.x + 0.5), abs(r.y + 0.5)) >= ${f1(GIW.N / 2 - 1.5)}) continue;
    ivec2 q = giTexel(l, 0, ivec2(floor(f + 0.5)));
    return giIrradiance(texelFetch(tPrev0, q, 0).rgb, texelFetch(tPrev1, q, 0).rgb, texelFetch(tPrev2, q, 0).xy, n);
  }
  return giIrradiance(uFallA, uFallY, vec2(0.0), n);
}
float sunOver(vec3 p) { return skylineShade(p) * cloudShadow(p); }
float sunThrough(vec3 p) {
  float tau = 0.0, sy = max(uSunDir.y, 0.15);
  for (int i = 0; i < 2; i++) {
    float hr = i == 0 ? 4.0 : 12.0, dh = i == 0 ? 8.0 : 12.0;
    vec4 cn = canopyAt(p.xz + uSunDir.xz * (hr / sy), 1.0);
    if (cn.r > 0.004) tau += ${SIGMA} * cn.r * max(min(hr + 0.5 * dh, cn.b / cn.r) - max(hr - 0.5 * dh, cn.g / cn.r), 0.0) / sy;
  }
  return exp(-tau);
}
vec3 groundLight(vec3 p) {
  vec3 alb = uGroundAvg, n;
  if (inWindow(p.xz)) {
    vec2 uv = p.xz / ${f1(MAP_SIZE)} + 0.5;
    alb = textureLod(tAlbedo, uv, 0.0).rgb; alb *= alb;
    n.xz = textureLod(tGIHeight, uv, 0.0).gb;
    n.y = sqrt(max(1.0 - dot(n.xz, n.xz), 0.0));
  } else {
    const float e = ${f1(FAR_CELL)};
    n = normalize(vec3(giGround(p.xz - vec2(e, 0.0), 0.0) - giGround(p.xz + vec2(e, 0.0), 0.0), 2.0 * e,
      giGround(p.xz - vec2(0.0, e), 0.0) - giGround(p.xz + vec2(0.0, e), 0.0)));
  }
  vec3 E = lastLight(p, n);
  float ndl = dot(n, uSunDir);
  if (ndl > 0.0 && uSunCol.r + uSunCol.g + uSunCol.b > 1e-5) {
    float v = sunOver(p + vec3(0.0, 0.5, 0.0));
    if (v > 0.003) v *= sunThrough(p);
    E += uSunCol * (ndl * v);
  }
  return alb * E * (1.0 / PI);
}
vec3 trace(vec3 o, vec3 d, float h0, out float sky) {
  float t = 0.0, st = 0.25, trans = 1.0, hPrev = h0, sunK = -1.0;
  vec3 L = vec3(0.0), p = o;
  bool hit = true;
  sky = 0.0;
  for (int i = 0; i < 40; i++) {
    float tn = t + st;
    p = o + d * tn;
    float lod = clamp(log2(st), 0.0, 8.0);
    float h = giGround(p.xz, lod);
    if (p.y < h) {
      if (st <= 0.5) break;
      st *= 0.5;
      continue;
    }
    vec4 cn = t + 0.5 * st > NEAR_LEAVES ? canopyAt(o.xz + d.xz * (t + 0.5 * st), lod) : vec4(0.0);
    if (cn.r > 0.004) {
      float bot = cn.g / cn.r, top = cn.b / cn.r;
      float y0 = o.y + d.y * t - hPrev, y1 = p.y - h, lo = min(y0, y1), hi = max(y0, y1);
      float frac = hi - lo > 0.05 ? clamp((min(hi, top) - max(lo, bot)) / (hi - lo), 0.0, 1.0) : (lo > bot && lo < top ? 1.0 : 0.0);
      float tau = ${SIGMA} * cn.r * st * frac;
      if (tau > 0.001) {
        vec3 pm = o + d * (t + 0.5 * st);
        if (sunK < 0.0) sunK = sunOver(pm);
        float od = ${SIGMA} * cn.r * max(top - clamp(0.5 * (y0 + y1), bot, top), 0.0);
        vec3 E = uSkyE * exp(-od) + uSunCol * (0.5 * sunK * exp(-od / max(uSunDir.y, 0.2)));
        float a = 1.0 - exp(-tau);
        L += uLeaf * E * (trans * a / PI);
        trans *= 1.0 - a;
        if (trans < 0.02) { trans = 0.0; hit = false; break; }
      }
    }
    hPrev = h; t = tn; st = min(max(st * 1.25, 0.7 * (p.y - h)), 160.0);
    if ((p.y > uMaxH && d.y > 0.0) || t > 800.0) { hit = false; break; }
  }
  if (trans <= 0.0) return L;
  if (hit) {
    float a = t, b = t + st;
    for (int i = 0; i < 3; i++) { float m = 0.5 * (a + b); vec3 q = o + d * m; if (q.y < giGround(q.xz, 0.0)) b = m; else a = m; }
    p = o + d * a;
    p.y = giGround(p.xz, 0.0);
    return L + groundLight(p) * trans;
  }
  sky = trans;
  return L + textureLod(tSky, d, 1.0).rgb * (uSkyK * trans);
}
void main() {
  ivec2 rp = ivec2(gl_FragCoord.xy), px = rp / ${RAY_SIDE};
  int l = px.y / GI_N, k = px.x / GI_N;
  ivec2 t = ivec2(px.x - k * GI_N, px.y - l * GI_N);
  vec2 base = uGICenter[l].xy - ${f1(GIW.N / 2)};
  vec2 xz = (base + mod(vec2(t) - uGIShift[l] - base, float(GI_N))) * GI_SP[l];
  float g = giGround(xz, 0.0), sky;
  vec3 d = rayDir(px, (rp.x - px.x * ${RAY_SIDE}) + ${RAY_SIDE} * (rp.y - px.y * ${RAY_SIDE}), uFrame);
  o0 = vec4(min(trace(vec3(xz.x, g + GI_H[k], xz.y), d, g, sky), vec3(64.0)), sky);
}`;

const MIX_FRAG = `
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
uniform sampler2D tPrev0, tPrev1, tPrev2, tRays;
uniform vec4 uGICenter[3];
uniform vec2 uGIShift[3];
uniform float uFrame, uMaxN;
${RAY_GLSL}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  int l = px.y / ${GIW.N};
  vec2 t = vec2(px.x % ${GIW.N}, px.y % ${GIW.N});
  vec2 base = uGICenter[l].xy - ${f1(GIW.N / 2)}, baseP = uGICenter[l].zw - ${f1(GIW.N / 2)};
  vec2 cell = base + mod(t - uGIShift[l] - base, ${f1(GIW.N)}), cellP = baseP + mod(t - uGIShift[l] - baseP, ${f1(GIW.N)});
  bool fresh = any(greaterThan(abs(cell - cellP), vec2(0.5)));
  mat3 R = rotFrom(hash3(vec3(vec2(px), uFrame)));
  vec3 A = vec3(0.0), Y = vec3(0.0); vec2 X = vec2(0.0); float V = 0.0;
  for (int i = 0; i < ${GIW.RAYS}; i++) {
    float z = 1.0 - (2.0 * float(i) + 1.0) / ${f1(GIW.RAYS)}, r = sqrt(1.0 - z * z), ph = float(i) * 2.39996323;
    vec3 d = R * vec3(r * cos(ph), z, r * sin(ph));
    vec4 Li = texelFetch(tRays, px * ${RAY_SIDE} + ivec2(i % ${RAY_SIDE}, i / ${RAY_SIDE}), 0);
    A += Li.rgb; Y += Li.rgb * d.y; X += dot(Li.rgb, vec3(0.2126, 0.7152, 0.0722)) * d.xz; V += Li.a;
  }
  A *= ${(1 / GIW.RAYS).toFixed(6)}; Y *= ${(3 / GIW.RAYS).toFixed(6)}; X *= ${(3 / GIW.RAYS).toFixed(6)}; V *= ${(1 / GIW.RAYS).toFixed(6)};
  vec4 p0 = texelFetch(tPrev0, px, 0), p1 = texelFetch(tPrev1, px, 0), p2 = texelFetch(tPrev2, px, 0);
  float n = fresh ? 0.0 : min(p0.a, uMaxN), a = 1.0 / (n + 1.0);
  o0 = vec4(mix(p0.rgb, A, a), n + 1.0);
  o1 = mix(p1, vec4(Y, V), a);
  o2 = vec4(mix(p2.xy, X, a), 0.0, 1.0);
}`;

const _strip = new THREE.Box2(), _v0 = new THREE.Vector2(), _v1 = new THREE.Vector2(), _v2 = new THREE.Vector2();

export class WorldGI {
  constructor(renderer) {
    this.renderer = renderer;
    const rt = () => new THREE.WebGLRenderTarget(TW, TH, { count: 3, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
    this.rt = [rt(), rt()];
    this.cur = 0;
    this.frame = 0;
    this.maxN = 12;
    this.hurry = 0;
    this.centers = Array.from({ length: GIW.LEVELS }, () => new THREE.Vector4());
    this.shifts = Array.from({ length: GIW.LEVELS }, () => new THREE.Vector2());
    this.abs = null;
    this.heightTex = new THREE.DataTexture(new Float32Array(HN * HN * 4), HN, HN, THREE.RGBAFormat, THREE.FloatType);
    this.heightTex.minFilter = THREE.LinearMipmapLinearFilter; this.heightTex.magFilter = THREE.LinearFilter;
    this.heightTex.generateMipmaps = false;
    this.canopyTex = new THREE.DataTexture(new Float32Array(HN * HN * 4), HN, HN, THREE.RGBAFormat, THREE.FloatType);
    this.canopyTex.minFilter = THREE.LinearMipmapLinearFilter; this.canopyTex.magFilter = THREE.LinearFilter;
    this.canopyTex.generateMipmaps = true;
    this.sky = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.skyCam = new THREE.CubeCamera(0.1, 1000, this.sky);
    this.skyOf = null;
    this.uniforms = {
      uGICenter: { value: this.centers }, uGIShift: { value: this.shifts }, tGIHeight: { value: this.heightTex },
      tGIP0: { value: this.rt[0].textures[0] }, tGIP1: { value: this.rt[0].textures[1] }, tGIP2: { value: this.rt[0].textures[2] },
      uGIFallA: { value: new THREE.Vector3() }, uGIFallY: { value: new THREE.Vector3() },
      tSkyline: { value: SKYLINE.tex }, uSkyline: { value: SKYLINE.on },
    };
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: TRACE_FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        ...cloudUniforms(), ...skylineUniforms(),
        uGICenter: this.uniforms.uGICenter, uGIShift: this.uniforms.uGIShift, tGIHeight: this.uniforms.tGIHeight,
        tPrev0: { value: null }, tPrev1: { value: null }, tPrev2: { value: null }, tCanopy: { value: this.canopyTex }, tAlbedo: { value: null },
        tSky: { value: this.sky.texture },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Vector3() }, uSkyE: { value: new THREE.Vector3() },
        uLeaf: { value: new THREE.Vector3(...LEAF) }, uFallA: this.uniforms.uGIFallA, uFallY: this.uniforms.uGIFallY, uGroundAvg: { value: new THREE.Vector3(0.13, 0.13, 0.07) },
        uFrame: { value: 0 }, uMaxN: { value: 12 }, uMaxH: { value: 200 }, uSkyK: { value: 1 },
      },
    });
    this.mat.uniforms.uSkyline = { value: { x: 1, y: 0, z: 1, w: 0 } };
    this.copyMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: COPY_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tPrev0: this.mat.uniforms.tPrev0, tPrev1: this.mat.uniforms.tPrev1, tPrev2: this.mat.uniforms.tPrev2 },
    });
    this.rays = new THREE.WebGLRenderTarget(TW * RAY_SIDE, TH * RAY_SIDE, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
    this.mixMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: MIX_FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        tPrev0: this.mat.uniforms.tPrev0, tPrev1: this.mat.uniforms.tPrev1, tPrev2: this.mat.uniforms.tPrev2, tRays: { value: this.rays.texture },
        uGICenter: this.uniforms.uGICenter, uGIShift: this.uniforms.uGIShift, uFrame: this.mat.uniforms.uFrame, uMaxN: this.mat.uniforms.uMaxN,
      },
    });
    this.pub = new THREE.WebGLRenderTarget(PW, PH, { count: 3, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false });
    this.pubMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: PUBLISH_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tPrev0: { value: null }, tPrev1: { value: null }, tPrev2: { value: null } },
    });
    this.pubQuad = new FullScreenQuad(this.pubMat);
    this.uniforms.tGIP0.value = this.pub.textures[0]; this.uniforms.tGIP1.value = this.pub.textures[1]; this.uniforms.tGIP2.value = this.pub.textures[2];
    this.hereRT = new THREE.WebGLRenderTarget(3, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
    this.hereMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: HERE_FRAG, depthTest: false, depthWrite: false,
      uniforms: { ...this.uniforms, uPos: { value: new THREE.Vector3() } },
    });
    this.hereQuad = new FullScreenQuad(this.hereMat);
    this.copyQuad = new FullScreenQuad(this.copyMat);
    this.quad = new FullScreenQuad(this.mat);
    this.mixQuad = new FullScreenQuad(this.mixMat);
    this.turns = GIW.TURNS.slice();
    this.row = GIW.TURNS.map(() => 0);
  }

  modelSteps(terrain, trees, kinds) {
    const NN = terrain.NN, H = terrain.heights, steps = [];
    const next = { base: null, mips: null, canopy: null, top: -1e9 };
    let mx, dens, bot, tp;
    steps.push(() => {
      next.base = new Float32Array(HN * HN * 4); next.canopy = new Float32Array(HN * HN * 4); mx = new Float32Array(HN * HN);
    });
    for (let z0 = 0; z0 < HN; z0 += MODEL_ROWS) steps.push(() => {
      const base = next.base;
      let top = next.top;
      for (let kz = z0, z1 = Math.min(HN, z0 + MODEL_ROWS); kz < z1; kz++) for (let kx = 0; kx < HN; kx++) {
        const o = (2 * kx + 1) * NN + 2 * kz + 1, q = (kz * HN + kx) * 4, h = H[o], a = H[o - NN], b = H[o + NN], c = H[o - 1], d = H[o + 1];
        const nx = a - b, nz = c - d, il = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
        base[q] = h; base[q + 1] = nx * il; base[q + 2] = nz * il;
        let m = h;
        if (a > m) m = a; if (b > m) m = b; if (c > m) m = c; if (d > m) m = d;
        if (H[o - NN - 1] > m) m = H[o - NN - 1];
        if (H[o - NN + 1] > m) m = H[o - NN + 1];
        if (H[o + NN - 1] > m) m = H[o + NN - 1];
        if (H[o + NN + 1] > m) m = H[o + NN + 1];
        mx[kz * HN + kx] = m;
        if (m > top) top = m;
      }
      next.top = top;
    });
    let src, n = HN;
    const halve = () => {
      const m = n >> 1, dst = new Float32Array(m * m), d4 = new Float32Array(m * m * 4);
      for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
        const o = 2 * j * n + 2 * i;
        d4[(j * m + i) * 4] = dst[j * m + i] = Math.max(src[o], src[o + 1], src[o + n], src[o + n + 1]);
      }
      next.mips.push({ data: d4, width: m, height: m });
      src = dst; n = m;
    };
    steps.push(() => { next.mips = [{ data: next.base, width: HN, height: HN }]; src = mx; halve(); });
    steps.push(() => {
      while (n > 1) halve();
      for (let i = 0; i < terrain.far.heights.length; i += 7) next.top = Math.max(next.top, terrain.far.heights[i]);
    });

    steps.push(() => { dens = new Float32Array(HN * HN); bot = new Float32Array(HN * HN).fill(1e9); tp = new Float32Array(HN * HN); });
    for (let i0 = 0; i0 < trees.length; i0 += 7 * MODEL_TREES) steps.push(() => {
      for (let i = i0, i1 = Math.min(trees.length, i0 + 7 * MODEL_TREES); i < i1; i += 7) {
        const x = trees[i] + HALF, z = trees[i + 2] + HALF, sc = trees[i + 3], kd = kinds[trees[i + 5]];
        if (!kd) continue;
        const Ht = kd.height * sc, cb = kd.crownBase * sc, R = Math.max(1.2, kd.crownR * sc), dn = CROWN[kd.kind] ?? 0.7, cone = kd.kind === 'spruce';
        const x0 = Math.max(0, Math.floor(x - R)), x1 = Math.min(HN - 1, Math.ceil(x + R)), z0 = Math.max(0, Math.floor(z - R)), z1 = Math.min(HN - 1, Math.ceil(z + R));
        for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
          const ex = cx + 0.5 - x, ez = cz + 0.5 - z, d = Math.sqrt(ex * ex + ez * ez) / R;
          if (d >= 1) continue;
          let b, t;
          if (cone) { b = cb; t = cb + (Ht - cb) * (1 - d); }
          else { const c = (cb + Ht) / 2, q = (Ht - cb) / 2 * Math.sqrt(1 - d * d); b = c - q; t = c + q; }
          const o = cz * HN + cx;
          dens[o] = Math.max(dens[o], dn * Math.min(1, (1 - d) * 4));
          if (b < bot[o]) bot[o] = b;
          if (t > tp[o]) tp[o] = t;
        }
      }
    });
    for (let z0 = 0; z0 < HN; z0 += 2 * MODEL_ROWS) steps.push(() => {
      const cd = next.canopy;
      for (let o = z0 * HN, o1 = Math.min(HN, z0 + 2 * MODEL_ROWS) * HN; o < o1; o++) {
        const d = dens[o], q = o * 4;
        cd[q] = d; cd[q + 1] = d > 0 ? d * bot[o] : 0; cd[q + 2] = d * tp[o]; cd[q + 3] = 1;
      }
    });
    return { next, steps };
  }

  setWindow(terrain, trees, kinds) {
    const { next, steps } = this.modelSteps(terrain, trees, kinds);
    for (const step of steps) step();
    this.heightTex.image = { data: next.base, width: HN, height: HN };
    this.heightTex.mipmaps = next.mips;
    this.heightTex.needsUpdate = true;
    this.canopyTex.image = { data: next.canopy, width: HN, height: HN };
    this.canopyTex.needsUpdate = true;
    this.mat.uniforms.uMaxH.value = next.top + 30;
    this.hurry = 12;
  }

  prepareWindow(terrain, trees, kinds) {
    const { next, steps } = this.modelSteps(terrain, trees, kinds), r = this.renderer;
    steps.push(() => this.makeSpare());
    const strips = (pick, size, level, tex, rows = UPLOAD_ROWS) => {
      for (let y0 = 0; y0 < size; y0 += rows) steps.push(() => {
        const dst = this.spare[tex], y1 = Math.min(size, y0 + rows);
        const from = new THREE.DataTexture(pick(), size, size, THREE.RGBAFormat, THREE.FloatType);
        const mipmapped = dst.generateMipmaps;
        dst.generateMipmaps = mipmapped && y1 === size;
        r.copyTextureToTexture(from, dst, _strip.set(_v0.set(0, y0), _v1.set(size, y1)), _v2.set(0, y0), 0, level);
        dst.generateMipmaps = mipmapped;
      });
    };
    strips(() => next.base, HN, 0, 'height');
    strips(() => next.mips[1].data, HN >> 1, 1, 'height', 2 * UPLOAD_ROWS);
    steps.push(() => {
      for (let l = 2; l < next.mips.length; l++) {
        const m = next.mips[l];
        r.copyTextureToTexture(new THREE.DataTexture(m.data, m.width, m.height, THREE.RGBAFormat, THREE.FloatType), this.spare.height, null, null, 0, l);
      }
    });
    strips(() => next.canopy, HN, 0, 'canopy');
    return { next, steps };
  }

  makeSpare() {
    if (this.spare) return;
    const make = (like, mipmaps) => {
      const t = new THREE.DataTexture(null, HN, HN, THREE.RGBAFormat, THREE.FloatType);
      t.minFilter = like.minFilter; t.magFilter = like.magFilter; t.generateMipmaps = !mipmaps;
      if (mipmaps) t.mipmaps = mipmaps;
      t.source.dataReady = false;
      t.needsUpdate = true;
      this.renderer.initTexture(t);
      return t;
    };
    this.spare = {
      height: make(this.heightTex, Array.from({ length: Math.log2(HN) + 1 }, (_, l) => ({ data: null, width: HN >> l, height: HN >> l }))),
      canopy: make(this.canopyTex, null),
    };
  }

  applyWindow(next) {
    const old = { height: this.heightTex, canopy: this.canopyTex };
    this.heightTex = this.spare.height; this.canopyTex = this.spare.canopy;
    this.spare = old;
    this.heightTex.image = { data: next.base, width: HN, height: HN };
    this.heightTex.mipmaps = next.mips;
    this.canopyTex.image = { data: next.canopy, width: HN, height: HN };
    this.heightTex.source.dataReady = this.canopyTex.source.dataReady = true;
    for (const t of [old.height, old.canopy]) { t.source.dataReady = false; t.image = { data: null, width: HN, height: HN }; }
    old.height.mipmaps = old.height.mipmaps.map(m => ({ data: null, width: m.width, height: m.height }));
    this.uniforms.tGIHeight.value = this.heightTex;
    this.mat.uniforms.tCanopy.value = this.canopyTex;
    this.mat.uniforms.uMaxH.value = next.top + 30;
  }

  reset() { this.abs = null; }

  update(camera, env, GI) {
    const r = this.renderer, u = this.mat.uniforms;
    if (env.envRT && this.skyOf !== env.envRT && !env.envJob) {
      this.skyOf = env.envRT;
      this.skyCam.update(r, env.sky.envScene);
    }
    const fwd = _v.set(0, 0, -1).applyQuaternion(camera.quaternion); fwd.y = 0;
    if (fwd.lengthSq() > 1e-6) fwd.normalize();
    const first = !this.abs;
    if (first) this.abs = GIW.SPACING.map(() => [1e7, 1e7]);
    for (let l = 0; l < GIW.LEVELS; l++) {
      const S = GIW.SPACING[l], lead = 0.22 * GIW.N * S;
      const ax = Math.round((camera.position.x + fwd.x * lead + ORIGIN.x) / (2 * S)) * 2, az = Math.round((camera.position.z + fwd.z * lead + ORIGIN.z) / (2 * S)) * 2;
      const ox = ORIGIN.x / S, oz = ORIGIN.z / S, prev = this.abs[l];
      this.centers[l].set(ax - ox, az - oz, prev[0] - ox, prev[1] - oz);
      this.shifts[l].set(mod(ox, GIW.N), mod(oz, GIW.N));
      prev[0] = ax; prev[1] = az;
    }
    const sun = env.sun;
    u.uSunDir.value.copy(SKYLINE.dir);
    u.uSunCol.value.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(sun.intensity);
    u.uSkyE.value.set(GI.sky.x, GI.sky.y, GI.sky.z);
    u.uSkyK.value = env.scene.environmentIntensity ?? 1;
    u.uGroundAvg.value.set(GI.ground.x, GI.ground.y, GI.ground.z);
    u.tAlbedo.value = GI.map;
    const k = 1 / Math.PI;
    const sx = GI.sky.x * k, sy = GI.sky.y * k, sz = GI.sky.z * k;
    const gx = GI.ground.x * (GI.sun.x * GI.sun.w + GI.sky.x) * k, gy = GI.ground.y * (GI.sun.y * GI.sun.w + GI.sky.y) * k, gz = GI.ground.z * (GI.sun.z * GI.sun.w + GI.sky.z) * k;
    this.uniforms.uGIFallA.value.set((sx + gx) / 2, (sy + gy) / 2, (sz + gz) / 2);
    this.uniforms.uGIFallY.value.set(0.75 * (sx - gx), 0.75 * (sy - gy), 0.75 * (sz - gz));
    u.uFrame.value = this.frame++ % 1024;
    u.uMaxN.value = this.hurry > 0 ? 2 : this.maxN;

    const src = this.rt[this.cur], dst = this.rt[1 - this.cur];
    u.tPrev0.value = src.textures[0]; u.tPrev1.value = src.textures[1]; u.tPrev2.value = src.textures[2];
    const ac = r.autoClear, N = GIW.N, rects = [];
    const due = (x, y, w, h) => rects.push([x, y, w, h]);
    const spans = (a, n, f) => { a = mod(a, N); if (n >= N) f(0, N); else if (a + n <= N) f(a, n); else { f(a, N - a); f(0, a + n - N); } };
    for (let l = 0; l < GIW.LEVELS; l++) {
      const c = this.centers[l], sh = this.shifts[l], y0 = l * N;
      const dx = c.x - c.z, dz = c.y - c.w;
      if (this.hurry > 0 || Math.abs(dx) >= N || Math.abs(dz) >= N) { due(0, y0, TW, N); continue; }
      const rows = Math.ceil(N / this.turns[l]);
      spans(this.row[l], rows, (a, n) => due(0, y0 + a, TW, n));
      this.row[l] = (this.row[l] + rows) % N;
      if (dx) spans((dx > 0 ? c.x + N / 2 - dx : c.x - N / 2) + sh.x, Math.abs(dx), (a, n) => { for (let k = 0; k < GIW.LAYERS; k++) due(k * N + a, y0, n, N); });
      if (dz) spans((dz > 0 ? c.y + N / 2 - dz : c.y - N / 2) + sh.y, Math.abs(dz), (a, n) => due(0, y0 + a, TW, n));
    }
    if (this.hurry > 0) this.hurry--;
    r.autoClear = false;
    const rays = this.rays;
    rays.scissorTest = true;
    for (const [x, y, w, h] of rects) { rays.scissor.set(x * RAY_SIDE, y * RAY_SIDE, w * RAY_SIDE, h * RAY_SIDE); r.setRenderTarget(rays); this.quad.render(r); }
    dst.scissorTest = false;
    r.setRenderTarget(dst);
    this.copyQuad.render(r);
    dst.scissorTest = true;
    for (const [x, y, w, h] of rects) { dst.scissor.set(x, y, w, h); r.setRenderTarget(dst); this.mixQuad.render(r); }
    dst.scissorTest = false;
    r.autoClear = ac;
    this.cur = 1 - this.cur;
    const pu = this.pubMat.uniforms;
    pu.tPrev0.value = dst.textures[0]; pu.tPrev1.value = dst.textures[1]; pu.tPrev2.value = dst.textures[2];
    r.setRenderTarget(this.pub);
    this.pubQuad.render(r);
  }

  renderHere(p) {
    const r = this.renderer;
    this.hereMat.uniforms.uPos.value.copy(p);
    r.setRenderTarget(this.hereRT);
    this.hereQuad.render(r);
  }

  writeHere(atlas, partW) {
    const r = this.renderer, ac = r.autoClear;
    atlas.viewport.set(3 * partW, 0, 3, 1); atlas.scissor.set(3 * partW, 0, 3, 1); atlas.scissorTest = true;
    r.autoClear = false;
    r.setRenderTarget(atlas);
    this.hereQuad.render(r);
    r.autoClear = ac;
    atlas.viewport.set(0, 0, atlas.width, atlas.height); atlas.scissor.set(0, 0, atlas.width, atlas.height); atlas.scissorTest = false;
  }

  probe(l, k, x, z) {
    const S = GIW.SPACING[l], cx = Math.round(x / S), cz = Math.round(z / S);
    const tx = mod(cx + this.shifts[l].x, GIW.N), ty = mod(cz + this.shifts[l].y, GIW.N);
    const rt = this.rt[this.cur], hf = THREE.DataUtils.fromHalfFloat, out = [];
    for (let i = 0; i < 3; i++) { const b = new Uint16Array(4); this.renderer.readRenderTargetPixels(rt, k * GIW.N + tx, l * GIW.N + ty, 1, 1, b, undefined, i); out.push(Array.from(b, hf)); }
    return { A: out[0], Y: out[1], X: out[2] };
  }
}
const _v = new THREE.Vector3();
