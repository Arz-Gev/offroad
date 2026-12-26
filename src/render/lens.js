import * as THREE from 'three';
import { PUFF } from '../particles.js';
import { WATER, CLOSE, tint } from '../spray.js';
import { STONE, LEAF, CLOD, STRIDE as BS } from '../bits.js';
import { SWEEP } from '../vehicle/wipers.js';

const MAX = 380, S = 16, DROP = 0, SPLAT = 1, SPECK = 2, CRACK = 3, STUCK = 4, SHEET = 9, NEAR = 0.45, REACH = 1.3, UNIT = 0.6;
const rnd = Math.random, between = (a, b) => a + (b - a) * rnd(), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const jitter = s => { const v = Math.sin(s * 127.1) * 43758.5453; return v - Math.floor(v); };

const VERT = `
attribute vec4 iA, iB, iC;
varying vec2 vP;
varying vec4 vA, vB, vC;
uniform float uAspect;
uniform vec2 uHalf;
uniform mat4 uGlass;
void main() {
  vA = iA; vB = iB; vC = iC;
  if (iB.x > 8.5) { vP = position.xy * uHalf; gl_Position = uGlass * vec4(vP, 0.0, 1.0); return; }
  float tail = iB.z - 1.0;
  vP = position.xy * 1.35;
  if (vP.y > 0.0) vP.y *= 1.0 + 2.0 * tail;
  float c = cos(iB.w), s = sin(iB.w);
  vec2 q = iA.xy + vec2(vP.x * c - vP.y * s, vP.x * s + vP.y * c) * iA.z;
  gl_Position = uGlass * vec4(q, 0.0, 1.0);
}`;

const FRAG = `
layout(location = 1) out highp vec4 gMud;
varying vec2 vP;
varying vec4 vA, vB, vC;
uniform vec3 uSun, uAmb, uSunView;
uniform vec4 uSheet, uWipe, uArc, uPivot, uSmear;
uniform float uAspect, uPx, uSeed, uFill;
uniform sampler2D tDepth;
uniform vec3 uMask;
float unwiped(vec2 p) {
  float t = 1e3;
  if (uArc.y > 0.0) for (int i = 0; i < 2; i++) {
    vec2 d = p - (i == 0 ? uPivot.xy : uPivot.zw);
    float r = length(d), s = (atan(d.y, d.x) - uArc.z) / (uArc.w - uArc.z);
    if (r < uArc.x || r > uArc.y || s < 0.0 || s > 1.0) continue;
    s = acos(1.0 - 2.0 * s) / 3.14159265;
    float u = uWipe.x;
    t = min(t, uWipe.y > 0.0 ? (u > s ? u - s : u + s) * uWipe.z + (u > s ? 0.0 : uWipe.w) : (s > u ? s - u : 2.0 - s - u) * uWipe.z);
  }
  return t;
}
float h1(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
vec2 h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), f.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec2 turn(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
float glint(vec2 q, float S) {
  vec2 L = uSunView.xy * mix(0.75, 0.55, S);
  return exp(-dot(q - L, q - L) * mix(26.0, 7.0, S)) * smoothstep(-0.3, 0.7, -uSunView.z) * mix(1.0, 0.22, S);
}
void bead(vec2 q, float r, float k, float ang, inout vec4 bend, inout vec3 light) {
  float d = length(q), soft = clamp(1.5 * uPx / r, 0.0, 0.5), S = 1.0 - uMask.z;
  float a = smoothstep(1.0, mix(0.8 - soft, 0.3, S), d) * k;
  vec2 o = -q * (r + 0.4 * min(1.0, r / 0.012)) * (0.45 + 0.55 * d * d);
  o = turn(o, ang);
  float rim = mix(0.12 - 0.7 * smoothstep(0.5, 0.98, d) * (0.75 + 0.25 * q.y), 0.07 - 0.2 * smoothstep(0.2, 0.9, d) * (0.7 + 0.3 * q.y), S);
  bend = vec4(vec3(o.x / uAspect, o.y, rim) * a, a) + bend * (1.0 - a);
  light += uSun * (glint(turn(q, ang), S) * a * 0.9 * smoothstep(1.5 * uPx, 5.0 * uPx, r));
}
void main() {
  if (uMask.z > 0.5 && texture2D(tDepth, gl_FragCoord.xy * uMask.xy).r < gl_FragCoord.z) discard;
  vec4 bend = vec4(0.0), mud = vec4(0.0);
  vec2 p = vP;
  float kind = vB.x, k = vB.y, seed = vA.w, r = vA.z;
  if (kind < 0.5) {
    float tail = vB.z - 1.0;
    vec2 q = p;
    if (q.y > 0.0) { q.y /= 1.0 + 2.0 * tail; q.x *= 1.0 + 0.9 * min(1.0, tail) * q.y; }
    float a = atan(q.y, q.x), s = seed * 6.283;
    q *= 1.0 + 0.09 * sin(a * 2.0 + s) + 0.06 * sin(a * 3.0 + s * 3.0) + 0.03 * sin(a * 5.0 + s * 7.0);
    vec3 light = vec3(0.0);
    bead(q, r, k, vB.w, bend, light);
    mud = vec4(light, 0.0);
  } else if (kind < 1.5) {
    float l = length(p), n = 0.65 * vn(p * 1.5 + seed * 37.0) + 0.35 * vn(p * 3.4 + seed * 91.0), a;
    vec3 c;
    if (uMask.z < 0.5) {
      a = smoothstep(1.05, 0.3, l * (0.74 + 0.6 * n)); a *= a * (3.0 - 2.0 * a) * k * 0.62;
      c = vC.rgb * (uAmb * (0.2 + 0.45 * (1.0 - a)) + uSun * 0.03);
    } else {
      float big = smoothstep(0.007, 0.03, r), fine = vn(p * 6.5 + seed * 20.0);
      vec2 q = p + (vec2(vn(p * 1.9 + seed * 50.0), vn(p * 1.9 + seed * 80.0 + 9.0)) - 0.5) * 0.75 * big + (vec2(fine, vn(p * 6.5 + seed * 44.0 + 3.0)) - 0.5) * 0.2 * big;
      q.y *= mix(1.0, q.y > 0.0 ? 0.62 : 0.85, big);
      float R = 0.6, m = length(q), body = smoothstep(R, R * 0.82, m), run = smoothstep(0.16, 0.05, abs(p.x + 0.12 * sin(p.y * 4.0 + seed * 9.0) - 0.3 * (seed - 0.5))) * smoothstep(-1.25, -0.7, p.y) * step(p.y, 0.0) * step(0.62, fract(seed * 13.7)) * big;
      vec2 g = p * 5.4 + seed * 31.0, i = floor(g), h = h2(i);
      float far = step(0.66, h1(i + 3.0)) * smoothstep(0.34 * h.x + 0.06, 0.24 * h.x, length(fract(g) - 0.5 - (h - 0.5) * 0.5)) * smoothstep(1.35, 0.6, l) * smoothstep(-0.5, 0.35, p.y) * big, thick = body * smoothstep(R, 0.12, m) * (0.45 + 0.55 * n);
      a = max(max(body * (0.7 + 0.3 * smoothstep(0.05, 0.4, thick)), far * 0.8), run * 0.75) * k;
      c = vC.rgb * (uAmb * mix(0.85, 0.32, thick) + uSun * (0.04 + 0.12 * n));
    }
    mud = vec4(c * a, a);
  } else if (kind < 2.5) {
    float a = smoothstep(1.0, 0.25, length(p)) * k;
    mud = vec4(vC.rgb * (uAmb * 0.4 + uSun * 0.06) * a, a);
  } else if (kind < 3.5) {
    float l = length(p) + 1e-4, a = atan(p.y, p.x), leg = 0.0, w = max(0.012, 0.8 * uPx / r), jag = 0.85 + 0.35 * vn(vec2(a * 2.6 + seed * 40.0, seed * 7.0));
    float pit = smoothstep(0.17, 0.08, l * jag), cone = smoothstep(0.44, 0.14, l * jag), to = dot(p / l, normalize(uSunView.xy + vec2(0.001, 0.35)));
    for (int i = 0; i < 5; i++) {
      vec2 h = h2(vec2(float(i) + 1.0, seed * 97.0));
      float t = (float(i) + 0.8 * h.x) * 1.2566, d = sin(a - t) * l + 0.02 * sin(l * 9.0 + h.x * 20.0) * l;
      if (cos(a - t) > 0.0) leg = max(leg, smoothstep(w, 0.0, abs(d)) * smoothstep(0.3 + 0.7 * h.y, 0.15, l) * (d > 0.0 ? 1.0 : 0.6));
    }
    vec2 o = -p * 0.35 * cone * r;
    float cover = max(max(cone * 0.9, leg * 0.75), pit) * k;
    bend = vec4(vec3(o.x / uAspect, o.y, 0.34 * to * cone * (1.0 - pit) - 0.42 * pit + 0.4 * leg * (to * 0.5 + 0.35)) * cover, cover);
    mud = vec4(uSun * (0.35 * pit * smoothstep(0.55, 0.9, to) * k), 0.0);
  } else if (kind < 4.5) {
    p.x += 0.16 * sin(p.y * 2.1 + seed * 6.0);
    float e = abs(p.x) / max(0.58 * (1.0 - p.y * p.y) * (0.9 + 0.3 * vn(p.yy * 7.0 + seed)), 1e-3), a = p.y * p.y < 1.0 ? smoothstep(1.15, 0.15, e) * smoothstep(1.0, 0.6, abs(p.y)) : 0.0;
    a *= 0.95 * k;
    vec3 c = vC.rgb * (uAmb * 0.7 + uSun * 0.14) * (0.7 + 0.6 * vn(p * 2.4 + seed * 17.0));
    mud = vec4(c * a, a);
  } else {
    vec3 light = vec3(0.0);
    float dry = uMask.z > 0.5 ? unwiped(p) : 1e3, many = uSheet.w * max(step(900.0, dry), smoothstep(0.0, uFill, dry));
    if (uMask.z > 0.5 && dry < 0.4 && uSheet.w > 0.05) {
      vec2 d0 = p - uPivot.xy, d1 = p - uPivot.zw;
      float r0 = length(d0), rr = r0 < uArc.y && atan(d0.y, d0.x) > uArc.z ? r0 : length(d1), a = (1.0 - smoothstep(0.0, 0.4, dry)) * uSheet.w * (0.35 + 0.65 * smoothstep(0.35, 0.75, vn(vec2(rr * 70.0, 3.0 + floor(uSheet.z)))));
      bend = vec4(0.012 * (vn(vec2(rr * 46.0, 1.0)) - 0.5), 0.02 * (vn(vec2(rr * 31.0, 9.0)) - 0.5), 0.05, 1.0) * a * 0.75;
      bend.a = a * 0.75;
    }
    if (many > 0.0) for (int L = 0; L < 3; L++) {
      if (L == 2 && uMask.z < 0.5) break;
      float cell = L == 0 ? 0.058 : L == 1 ? 0.027 : 0.015;
      if (uMask.z > 0.5) cell *= 0.78;
      vec2 g = p / cell + float(L) * 19.0 + uSeed * 7.0, i = floor(g), h = h2(i + uSeed);
      float on = h1(i * 1.7 + 5.0 + uSeed), R = (uMask.z > 0.5 ? 0.15 + 0.27 * h.x * h.y : 0.09 + 0.27 * h.x * h.y) * smoothstep(0.0, 0.12, many - on);
      vec2 q = (fract(g) - 0.36 - 0.28 * h) / max(R, 0.02);
      q.x *= 1.0 + 0.35 * (h1(i + 3.0) - 0.5); q += 0.16 * sin(q.yx * 2.3 + h * 6.0);
      if (R > 0.02) bead(q, R * cell, 0.95, 0.0, bend, light);
    }
    if (uSheet.x > 0.0) {
      float t = uSheet.z, fall = 0.4 * (vn(vec2(p.x * 9.0, 3.0 + t * 0.4)) - 0.5) + 0.16 * (vn(vec2(p.x * 31.0, 7.0)) - 0.5);
      float m = smoothstep(-0.1, 0.12, uSheet.y - p.y + fall) * uSheet.x * smoothstep(0.0, 0.3, dry);
      if (m > 0.0) {
        vec2 e = vec2(0.035, 0.0);
        vec2 s = vec2(p.x * 5.5, p.y * 2.0 + t * 2.6), s2 = vec2(p.x * 15.0 + 4.0, p.y * 4.6 + t * 4.4);
        float h0 = vn(s) + 0.35 * vn(s2);
        vec2 gr = vec2(vn(s + e * 5.5) + 0.35 * vn(s2 + e * 15.0) - h0, vn(s + e.yx * 2.0) + 0.35 * vn(s2 + e.yx * 4.6) - h0);
        vec2 o = gr * 0.55 * m;
        float a = min(1.0, m * 1.15), edge = smoothstep(0.5, 0.0, abs(m / max(uSheet.x, 1e-3) - 0.5)) * uSheet.x;
        o.y += edge * 0.05;
        bend = vec4(vec3(o.x / uAspect, o.y, -0.25 * edge + 0.1 * (h0 - 0.65)) * a, a) + bend * (1.0 - a);
      }
    }
    mud = vec4(light, 0.0);
    if (uSmear.w > 0.004 && dry < 900.0) {
      vec2 d0 = p - uPivot.xy, d1 = p - uPivot.zw;
      float r0 = length(d0), t0 = atan(d0.y, d0.x);
      bool left = r0 < uArc.y && r0 > uArc.x && t0 > uArc.z && t0 < uArc.w;
      float rr = left ? r0 : length(d1), t = left ? t0 : atan(d1.y, d1.x), e = left ? 3.0 : 11.0;
      float broad = vn(vec2(rr * 17.0 + e, t * 0.7)), fine = vn(vec2(rr * 95.0, e + t * 1.4)), hair = vn(vec2(rr * 260.0, e + t * 2.2)), grit = vn(p * 160.0);
      float a = smoothstep(1.04 - 0.8 * uSmear.w, 1.3, 0.62 * broad + 0.5 * fine + 0.24 * hair + 0.12 * grit) * (0.35 + 0.5 * uSmear.w);
      a += 0.34 * uSmear.w * smoothstep(0.955, 0.995, rr / uArc.y) * (0.4 + 0.6 * fine);
      a = min(a, 0.85);
      mud = vec4(mud.rgb * (1.0 - a) + uSmear.rgb * (uAmb * 0.75 + uSun * 0.1) * a, a);
    }
  }
  if (bend.a + mud.a + mud.r + mud.g < 0.002) discard;
  if (uMask.z > 0.5) {
    vec2 at = gl_FragCoord.xy * uMask.xy;
    if (texture2D(tDepth, at + bend.xy * 1.15).r < gl_FragCoord.z) { bend.x = -bend.x; if (texture2D(tDepth, at + bend.xy * 1.15).r < gl_FragCoord.z) bend.xy *= 0.1; }
  }
  gl_FragColor = bend;
  gMud = mud;
}`;

const SMALL_FRAG = `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = min(texture2D(tSrc, vUv + vec2(-1.0, -1.0) * uTexel).rgb, vec3(40.0)) + min(texture2D(tSrc, vUv + vec2(1.0, -1.0) * uTexel).rgb, vec3(40.0))
         + min(texture2D(tSrc, vUv + vec2(-1.0, 1.0) * uTexel).rgb, vec3(40.0)) + min(texture2D(tSrc, vUv + vec2(1.0, 1.0) * uTexel).rgb, vec3(40.0));
  gl_FragColor = vec4(c * 0.25, 1.0);
}`;

export const LENS_PARS = `
uniform sampler2D tLens, tLensMud, tLensScene;
uniform float uLens;
vec3 throughLens(vec3 c) {
  vec4 b = texture2D(tLens, vUv), m = texture2D(tLensMud, vUv);
  if (b.a > 0.003) {
    vec3 s = textureLod(tLensScene, vUv + b.xy, 1.5 * b.a).rgb;
    c = mix(c, s * max(0.0, 1.0 + b.z / b.a), min(1.0, b.a));
  }
  return c * (1.0 - min(1.0, m.a)) + m.rgb;
}
`;

const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3(), _v = new THREE.Vector3();

export class Lens {
  constructor(renderer) {
    this.renderer = renderer;
    this.p = new Float32Array(MAX * S); this.n = 0;
    this.amount = 1; this.aspect = 1; this.wind = 0; this.sheet = 0; this.line = 0; this.mist = 0; this.film = this.pass = 0; this.time = 0; this.wasUnder = 0;
    this.glass = null; this.pending = []; this.fill = 1e3; this.wet = 0;
    this.water = this.dirt = 1; this.stoneT = this.chipT = 0; this.area = this.load = 0;
    this.events = [];
    this.at = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.fresh = true;
    const hf = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.rt = new THREE.WebGLRenderTarget(1, 1, { ...hf, count: 2 });
    this.small = new THREE.WebGLRenderTarget(1, 1, { ...hf, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping });
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array((MAX + 1) * 12), 12).setUsage(THREE.DynamicDrawUsage);
    ['iA', 'iB', 'iC'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0;
    this.dropMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uAspect: { value: 1 }, uPx: { value: 1 / 500 }, uSun: { value: new THREE.Vector3() }, uAmb: { value: new THREE.Vector3() }, uSunView: { value: new THREE.Vector3() }, uSheet: { value: new THREE.Vector4() }, uSeed: { value: 0 },
        uHalf: { value: new THREE.Vector2(0.5, 0.5) }, uGlass: { value: new THREE.Matrix4() }, uMask: { value: new THREE.Vector3() }, tDepth: { value: null }, uFill: { value: 3 },
        uWipe: { value: new THREE.Vector4(0, 1, 1, 1e3) }, uArc: { value: new THREE.Vector4() }, uPivot: { value: new THREE.Vector4() }, uSmear: { value: new THREE.Vector4() } },
    });
    this.smallMat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: SMALL_FRAG,
      depthTest: false, depthWrite: false, uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } },
    });
    this.mesh = new THREE.Mesh(g, this.dropMat); this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.mesh); this.scene.matrixWorldAutoUpdate = false;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.black = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.black.needsUpdate = true;
  }

  get active() { return this.amount > 0 && (this.n > 0 || this.sheet > 0.004 || this.mist > 0.004 || this.film > 0.004); }

  setSize(w, h) {
    this.w = w; this.h = h; this.aspect = w / h;
    this.small.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    this.fit();
  }

  fit() {
    const { w, h, glass: G, aspect } = this, k = Math.min(1, (G ? 860 : 560) / h), U = this.dropMat.uniforms;
    this.rt.setSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    U.uAspect.value = aspect; U.uPx.value = 1 / this.rt.height;
    this.hw = G ? G.hw : aspect / 2; this.hh = G ? G.hh : 0.5;
    U.uHalf.value.set(this.hw, this.hh);
    U.uMask.value.set(1 / this.rt.width, 1 / this.rt.height, G ? 1 : 0);
    if (G) { U.uArc.value.fromArray(G.arc); U.uPivot.value.fromArray(G.pivots); }
    else U.uGlass.value.makeScale(1 / this.hw, 1 / this.hh, 1);
  }

  behind(screen, root) {
    if ((this.glass?.screen || null) === screen) return;
    this.glass = null;
    if (screen) {
      const [y0, z0] = screen.lo, [y1, z1] = screen.hi, L = Math.hypot(y1 - y0, z1 - z0), c = (y1 - y0) / L, s = (z1 - z0) / L, ym = (y0 + y1) / 2, piv = screen.pivots || [];
      const M = new THREE.Matrix4().makeBasis(new THREE.Vector3(UNIT, 0, 0), new THREE.Vector3(0, c * UNIT, s * UNIT), new THREE.Vector3(0, -s * UNIT, c * UNIT)).setPosition(0, ym, (z0 + z1) / 2);
      const P = piv.map(([x, y]) => [x / UNIT, (y - ym) / c / UNIT]);
      this.glass = { screen, root, M, hw: screen.half / UNIT, hh: L / 2 / UNIT, P, pivots: P.length ? [...P[0], ...P[1]] : [0, 0, 0, 0], pane: { half: screen.half, y0, y1, z1 }, ym, c, arc: P.length ? [screen.r[0] / UNIT, screen.r[1] / UNIT, SWEEP[0] - 0.02, SWEEP[1] + 0.03] : [0, -1, 0, 1], inv: new THREE.Matrix4() };
    }
    this.clear(); this.fit();
  }

  setAmount(a) { this.amount = a; if (!a) this.clear(); }

  clear() { this.n = 0; this.sheet = this.mist = this.film = this.pass = 0; this.fresh = true; this.stoneT = 0; this.pending.length = 0; }

  shift(dx, dz) { this.at.x -= dx; this.at.z -= dz; }

  put(kind, x, y, r, life, col = null, strength = 1, angle = 0) {
    if (this.n >= MAX) return null;
    const k = this.n++ * S, p = this.p;
    p.fill(0, k, k + S);
    p[k] = x; p[k + 1] = y; p[k + 2] = r; p[k + 5] = kind; p[k + 6] = rnd(); p[k + 8] = life; p[k + 9] = strength;
    if (col) { p[k + 11] = col[0]; p[k + 12] = col[1]; p[k + 13] = col[2]; }
    p[k + 14] = 1; p[k + 15] = angle;
    return k;
  }

  drops(x, y, size) {
    if (this.water < 1) return;
    this.water--;
    this.put(DROP, x, y, clamp(size * between(0.7, 1.4), 0.006, 0.042), between(7, 16));
    for (let i = (rnd() * 4 * this.amount) | 0; i > 0; i--) this.put(DROP, x + between(-3, 3) * size, y + between(-3, 3) * size, between(0.003, 0.012), between(3, 9));
    this.events.push({ type: 'drop', power: Math.min(1, size / 0.03), x });
  }

  splat(x, y, size, col, wet = 1) {
    if (this.dirt < 1 || this.area > (this.glass ? 0.22 : 0.11) * this.amount) return;
    this.dirt--;
    const mid = Math.min(1, 0.55 + Math.hypot(x, y) * 1.1), near = !this.glass, r0 = clamp(size * between(0.75, 1.45), 0.007, 0.09) * mid, r = near ? r0 + 0.012 : r0, thin = near ? Math.min(1, 0.22 + (r0 / r) ** 2 * 1.5) : 1;
    this.put(SPLAT, x, y, r, near ? between(4, 9) : between(18, 45), col, between(0.86, 0.99) * thin, near ? rnd() * 6.28 : -0.45 * x + between(-0.4, 0.4));
    if (near) wet *= 0.4;
    for (let i = (between(1, 5) * wet) | 0; i > 0; i--) {
      const a = rnd() * 6.28, d = r * between(1.1, 3);
      this.put(rnd() < 0.5 ? SPLAT : SPECK, x + Math.cos(a) * d, y + Math.sin(a) * d, r * between(0.08, 0.3), near ? between(4, 9) : between(14, 40), col, between(0.7, 0.95), rnd() * 6.28);
    }
    this.events.push({ type: 'mud', power: Math.min(1, size / 0.05), x });
  }

  stone(x, y, size, speed) {
    this.stoneT = between(5, 12); this.chipT = 1.5;
    const power = clamp(speed * (0.3 + size * 12) / 16, 0.15, 1);
    if (this.glass) { if (power > 0.3) this.put(CRACK, x, y, between(0.016, 0.034) * (0.6 + 0.8 * power), between(14, 24), null, 1, rnd() * 6.28); }
    else this.put(SPLAT, x, y, between(0.014, 0.03) * (0.6 + 0.6 * power), between(2.5, 4), [0.42, 0.37, 0.31], 0.55, rnd() * 6.28);
    this.events.push({ type: 'stone', power, x, y });
    return power;
  }

  soak(k) { if (!(this.amount > 0)) return; this.events.push({ type: 'wash', power: Math.min(1, k) }); if (this.sheet < 0.05) { this.line = 0.75; } else this.line = Math.min(0.75, this.line + k * 0.5); this.sheet = Math.min(1, this.sheet + k); }

  flood(r, S, dt) {
    this.load += Math.min(6, (r / 0.0035) ** 2) / S.amount;
    if (this.load < 34) return;
    this.load = 0;
    this.soak(between(0.3, 0.7) * this.amount);
  }

  onGlass(v, S, splash, rain, dt) {
    const G = this.glass, V = Math.abs(v.speed), H = S.struck, { hw, hh } = this;
    for (let i = H.length - 1; i >= 0; i--) {
      const h = H[i];
      if (h.t > S.t) continue;
      H[i] = H[H.length - 1]; H.pop();
      const x = h.x / UNIT, y = clamp((h.y - G.ym) / G.c / UNIT, -hh, hh);
      if (h.kind === WATER) { this.drops(x, y, 0.003 + h.r * between(2, 3.6)); this.wet = 1; this.flood(h.r, S, dt); }
      else if (rnd() < this.amount) { this.splat(x, y, 0.007 + h.r * between(3.6, 7.5), tint(h.col)); this.wet = Math.max(this.wet, 0.6); }
    }
    for (let i = 0; i < splash.plunges.length; i += 2) if (v.wheels[splash.plunges[i]].axle.front) this.pending.push({ t: between(0.1, 0.3), k: splash.plunges[i + 1] });
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if ((p.t -= dt) > 0) continue;
      this.pending.splice(i, 1);
      if (p.k < 0.12) continue;
      this.soak((0.35 + 0.65 * p.k) * this.amount); this.wet = 1; this.mist = Math.max(this.mist, 0.5 * p.k * this.amount);
      for (let j = 0; j < 26 * p.k * this.amount; j++) this.put(DROP, between(-1, 1) * hw, between(-0.8, 1) * hh, between(0.004, 0.018), between(4, 12));
    }
    if (rain > 0.02) {
      for (let m = rain * this.amount * (34 + 4 * V) * dt; m > 0; m--) if (rnd() < m) this.put(DROP, between(-1, 1) * hw, between(-1, 1) * hh, between(0.005, 0.0125) * (rnd() < 0.16 ? 1.5 : 1), between(3, 10));
      this.mist += ((G.P.length ? 0.85 : 0.4) * this.amount * Math.min(1, rain * 1.4) - this.mist) * (1 - Math.exp(-dt * 0.4));
    }
    this.fill = 1.6 / Math.max(rain, 1e-4);
  }

  wipe(W) {
    const G = this.glass, p = this.p, U = this.dropMat.uniforms;
    U.uWipe.value.set(W.t, W.dir, W.half, W.waited);
    for (let i = W.turns.length; i > 0; i--) { this.pass++; this.film *= this.sheet > 0.05 ? 0.3 : 0.74; }
    if (!G.P.length || W.angle === W.from) return;
    const a0 = Math.min(W.angle, W.from) - 0.035, a1 = Math.max(W.angle, W.from) + 0.035, [r0, r1] = G.arc;
    for (let i = 0; i < this.n;) {
      const k = i * S;
      let hit = false;
      if (p[k + 5] !== CRACK) for (const q of G.P) {
        const x = p[k] - q[0], y = p[k + 1] - q[1], r = Math.hypot(x, y);
        if (r > r1 + p[k + 2] * 0.3 || r < r0) continue;
        const a = Math.atan2(y, x);
        if (a > a0 && a < a1) { hit = true; break; }
      }
      if (hit && p[k + 5] !== DROP) {
        if (p[k + 4] === this.pass) hit = false;
        else {
          const add = Math.min(0.16, p[k + 2] ** 2 * 90) * p[k + 9], s = add / Math.max(1e-6, this.film + add), F = U.uSmear.value;
          F.x += (p[k + 11] - F.x) * s; F.y += (p[k + 12] - F.y) * s; F.z += (p[k + 13] - F.z) * s;
          this.film = Math.min(1, this.film + add); p[k + 4] = this.pass; p[k + 9] *= 0.42; p[k + 2] *= 0.85; hit = p[k + 9] < 0.2;
        }
      }
      if (hit) this.drop(i); else i++;
    }
  }

  catch(S, dust, bits, dt) {
    const { at, vel, aspect } = this, hh = REACH * this.tan, half = aspect / 2 + 0.04;
    const near = (px, py, pz, vx, vy, vz, wide) => {
      const x = px - at.x, y = py - at.y, z = pz - at.z, d = x * _f.x + y * _f.y + z * _f.z, close = (vel.x - vx) * _f.x + (vel.y - vy) * _f.y + (vel.z - vz) * _f.z;
      if (!(d <= NEAR && d + close * dt > NEAR)) return false;
      this.hx = (x * _r.x + y * _r.y + z * _r.z) / (2 * hh * wide); this.hy = (x * _u.x + y * _u.y + z * _u.z) / (2 * hh * wide); this.hv = close;
      return Math.abs(this.hx) < half && Math.abs(this.hy) < 0.54;
    };
    const N = S.close;
    for (let i = 0; i < S.nc; i++) {
      const k = i * CLOSE;
      if (!near(N[k], N[k + 1], N[k + 2], N[k + 3], N[k + 4], N[k + 5], 1)) continue;
      const r = N[k + 6];
      if (N[k + 7] === WATER) { this.drops(this.hx, this.hy, 0.005 + r * between(2, 5.5)); this.flood(r, S, dt); }
      else if (rnd() < this.amount) this.splat(this.hx, this.hy, 0.006 + r * between(2, 4.5), tint(N[k + 8]), N[k + 7] === 1 ? 1 : 0.6);
      S.kill(N[k + 9]);
    }
    let vapour = 0;
    const f = dust.p;
    for (let i = 0; i < dust.n; i++) {
      const k = i * PUFF, x = f[k] - at.x, y = f[k + 1] - at.y, z = f[k + 2] - at.z;
      if (x * x + y * y + z * z > 2.4) continue;
      if (f[k + 20]) vapour += f[k + 10];
      else if (rnd() < dt * 0.5 * this.amount) this.put(SPECK, between(-half, half), between(-0.5, 0.5), between(0.0015, 0.004), between(4, 8), [f[k + 17] * 0.6, f[k + 18] * 0.6, f[k + 19] * 0.6], between(0.35, 0.7));
    }
    this.mist = Math.min(0.75, this.mist + Math.min(1, vapour * 2.2) * dt * 1.4 * this.amount);
    const b = bits.p;
    for (let i = 0; i < bits.n; i++) {
      const k = i * BS, kind = b[k + 15];
      if (b[k + 17] || (kind !== STONE && kind !== LEAF && kind !== CLOD)) continue;
      if (kind === CLOD) {
        if (near(b[k], b[k + 1], b[k + 2], b[k + 3], b[k + 4], b[k + 5], 0.62)) { const c = bits.mesh.instanceColor.array; this.splat(this.hx, this.hy, 0.02 + b[k + 12], [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]]); b[k + 16] = 0; }
      } else if (kind === STONE) {
        if (this.chipT > 0 || !near(b[k], b[k + 1], b[k + 2], b[k + 3], b[k + 4], b[k + 5], 0.62) || this.hv < 4) continue;
        this.hit = this.stone(this.hx, this.hy, b[k + 12], this.hv);
        for (let j = 0; j < 3; j++) b[k + 3 + j] = vel.getComponent(j) + _f.getComponent(j) * this.hv * 0.25 + between(-1.5, 1.5);
        b[k] += _f.x * 0.2; b[k + 1] += _f.y * 0.2; b[k + 2] += _f.z * 0.2;
      } else if (rnd() < 0.3 && near(b[k], b[k + 1], b[k + 2], b[k + 3], b[k + 4], b[k + 5], 0.5)) {
        const c = bits.mesh.instanceColor.array;
        this.put(STUCK, this.hx, this.hy, between(0.05, 0.1), between(0.35, 1.2), [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]], 1, rnd() * 6.28);
        b[k + 16] = 0;
      }
    }
  }

  update(dt, { camera, vehicle, wipers, spray, splash, dust, bits, outside, under, rain, sun, amb, sunDir }) {
    if (!(dt > 0)) return;
    spray.pane = this.amount > 0 && this.glass?.pane || null;
    if (!spray.pane) spray.struck.length = 0;
    const e = camera.matrixWorld.elements, U = this.dropMat.uniforms;
    _r.set(e[0], e[1], e[2]); _u.set(e[4], e[5], e[6]); _f.set(-e[8], -e[9], -e[10]);
    _v.set(e[12], e[13], e[14]);
    this.hit = 0;
    if (this.fresh || _v.distanceTo(this.at) > 1.5 + 60 * dt) { this.vel.set(0, 0, 0); this.wind = 0; this.fresh = false; this.wasUnder = under; }
    else this.vel.subVectors(_v, this.at).multiplyScalar(1 / dt);
    this.at.copy(_v);
    if (!(this.amount > 0)) return;
    this.time += dt;
    this.tan = Math.tan(camera.fov * Math.PI / 360);
    this.wind += (Math.max(0, this.vel.dot(_f)) - this.wind) * (1 - Math.exp(-dt * 4));
    this.water = Math.min(8, this.water + 34 * this.amount * dt); this.dirt = Math.min(this.glass ? 12 : 5, this.dirt + (this.glass ? 30 : 11) * this.amount * dt); this.stoneT -= dt; this.chipT -= dt;
    const E = dust.eye;
    E.x = _v.x; E.y = _v.y; E.z = _v.z; E.vx = this.vel.x; E.vy = this.vel.y; E.vz = this.vel.z;
    this.wet = 0;
    if (this.glass) this.wind = Math.max(0, vehicle.speed);
    if (this.stoneT <= 0 && !E.ready) { E.ready = outside && this.wind < 60; this.stoneT = 2.5; }
    this.load *= Math.exp(-dt * 5);
    if (outside && under <= 0) this.catch(spray, dust, bits, dt);
    if (this.glass && under <= 0) this.onGlass(vehicle, spray, splash, rain, dt);
    if (this.wasUnder > 0.5 && under < 0.5 && outside) {
      this.soak(1);
      for (let i = 0; i < 46 * this.amount; i++) this.put(DROP, between(-0.5, 0.5) * this.aspect, between(-0.45, 0.5), between(0.004, 0.028) * between(0.5, 1), between(4, 14));
      this.mist = Math.max(this.mist, 0.35 * this.amount);
    }
    if (under > 0.5) { this.n = 0; this.sheet = this.mist = 0; }
    this.wasUnder = under;
    if (outside && rain > 0.02 && under <= 0) {
      const facing = clamp(0.35 - _f.y * 0.2 + _f.y + this.wind * 0.05, 0.15, 2);
      for (let m = rain * this.amount * (5 + this.wind * 0.9) * facing * dt; m > 0; m--) if (rnd() < m) {
        const x = between(-0.5, 0.5), y = between(-0.5, 0.5), edge = Math.hypot(x, y);
        if (rnd() < 0.35 + edge) this.put(DROP, x * this.aspect, y, between(0.0045, 0.014) * (rnd() < 0.14 ? 1.8 : 1), between(4, 12));
      }
      this.mist = Math.max(this.mist, Math.min(0.22, this.mist + rain * dt * 0.05) * this.amount);
    }
    this.move(dt, rain);
    if (this.glass) this.wipe(wipers);
    U.uFill.value = this.fill;
    this.film = Math.max(0, this.film - dt * (0.004 + 0.12 * rain + 0.9 * this.sheet)); U.uSmear.value.w = this.glass ? this.film : 0;
    if (this.mist > 0.0005) this.mist -= dt * (0.012 + 0.03 * this.mist + 0.002 * this.wind) * (rain > 0.02 && (outside || this.glass) ? 0.3 : 1);
    else if (this.mist !== 0) { this.mist = 0; U.uSeed.value = Math.floor(rnd() * 90); }
    if (this.sheet > 0) { this.line -= dt * (this.glass ? 0.8 : 0.55 + 0.03 * this.wind); this.sheet -= dt * (this.line < -0.4 ? 3 : 0.22); if (this.sheet < 0.005) this.sheet = 0; }
    U.uSheet.value.set(this.sheet, this.line, this.time, this.mist);
    U.uSun.value.fromArray(sun); U.uAmb.value.fromArray(amb);
    U.uSunView.value.set(sunDir.dot(_r), sunDir.dot(_u), -sunDir.dot(_f));
  }

  drop(i) { const p = this.p; if (--this.n !== i) p.copyWithin(i * S, this.n * S, this.n * S + S); }

  move(dt, rain) {
    const p = this.p, G = this.glass, air = Math.min(2.6, (this.wind / 22) ** 2 * 1.4), half = this.hw, tall = this.hh + (G ? 0.02 : 0.12), rise = (this.wind / 17) ** 2;
    let area = 0;
    for (let i = 0; i < this.n;) {
      const k = i * S, kind = p[k + 5], age = p[k + 7] += dt;
      if (age > p[k + 8] || p[k + 9] <= 0.01) { this.drop(i); continue; }
      const x = p[k], y = p[k + 1], r = p[k + 2], far = Math.hypot(x, y) + 1e-3;
      if (kind === DROP) {
        const push = air * (0.35 + 1.3 * far) * (0.5 + r / 0.03), lift = rise * (0.35 + r / 0.012), fx = G ? x * 0.45 * lift : x / far * push, fy = G ? 0.85 * lift - r / 0.0095 : y / far * push - r / 0.017, f = Math.hypot(fx, fy);
        const hold = 0.7 + 0.75 * jitter(p[k + 6] + Math.floor(y * 11) * 0.37 + Math.floor(x * 7) * 0.11);
        const go = f > hold ? Math.min(1.9, (f - hold) * 0.55 + 0.03) / f : 0, e = 1 - Math.exp(-dt * (go ? 7 : 16));
        p[k + 3] += (fx * go - p[k + 3]) * e; p[k + 4] += (fy * go - p[k + 4]) * e;
        const sp = Math.hypot(p[k + 3], p[k + 4]);
        p[k] += p[k + 3] * dt; p[k + 1] += p[k + 4] * dt;
        p[k + 14] += (1 + Math.min(1.3, sp * 2.2) - p[k + 14]) * (1 - Math.exp(-dt * 6));
        if (sp > 0.03) {
          const a = Math.atan2(p[k + 3], -p[k + 4]);
          p[k + 15] += Math.atan2(Math.sin(a - p[k + 15]), Math.cos(a - p[k + 15])) * (1 - Math.exp(-dt * 10));
          p[k + 7] -= dt * 0.8;
          p[k + 10] += sp * dt;
          if (p[k + 10] > r * 2.6 && r > 0.006) {
            p[k + 10] = -rnd() * r * 3;
            const t = r * between(0.12, 0.34);
            this.put(DROP, x + between(-0.25, 0.25) * r, y + between(0.4, 1) * r, t, between(2, 7));
            p[k + 2] = Math.sqrt(Math.max(0, r * r - t * t * 0.9));
          }
          for (let j = 0; j < this.n; j++) {
            const q = j * S;
            if (j === i) continue;
            const dx = p[q] - p[k], dy = p[q + 1] - p[k + 1], R = r + p[q + 2] * 0.7;
            if (dx * dx + dy * dy > R * R) continue;
            if (p[q + 5] === DROP) { if (p[q + 2] < r && p[q + 7] > 0.25) { p[k + 2] = Math.min(0.04, Math.sqrt(p[k + 2] ** 2 + p[q + 2] ** 2 * 0.7)); p[q + 9] = 0; } }
            else if (p[q + 5] !== CRACK) p[q + 9] -= dt * 5;
          }
        }
        p[k + 2] -= p[k + 2] * dt * (0.012 + 0.05 * air);
        if (p[k + 2] < 0.0013) { this.drop(i); continue; }
      } else if (kind !== CRACK) {
        const wash = rain * 0.26 + this.sheet * 2.2 + this.mist * 0.03;
        p[k + 9] -= wash * dt;
        const slip = kind === STUCK ? 0.35 + air * 1.6 : age < 1.2 ? 0.02 * r / 0.03 : 0.0015, out = kind === STUCK ? air : air * 0.012 * Math.max(0, 1 - r / 0.03);
        p[k] += x / far * out * dt; p[k + 1] += (y / far * out - slip * (kind === STUCK ? 0.35 : 1)) * dt;
        if (kind === STUCK) p[k + 15] += dt * 1.2 * (p[k + 6] - 0.5);
        if (kind === SPLAT) area += r * r * 2.2 / this.aspect;
      }
      if (Math.abs(p[k]) > half + (G ? 0.02 : 0.12) || Math.abs(p[k + 1]) > tall) { this.drop(i); continue; }
      i++;
    }
    this.area = area;
  }

  render(camera, depth) {
    const G = this.glass, U = this.dropMat.uniforms;
    if (G) { U.uGlass.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(G.root.matrixWorld).multiply(G.M); U.tDepth.value = depth; }
    const r = this.renderer, p = this.p, o = this.buf.array, full = this.sheet > 0.004 || this.mist > 0.004 || U.uSmear.value.w > 0.004;
    let m = 0;
    if (full) { o.fill(0, 0, 12); o[4] = SHEET; o[5] = 1; m = 1; }
    for (const mud of [1, 0]) for (let i = 0; i < this.n; i++) {
      const k = i * S, kind = p[k + 5];
      if ((kind === DROP) === !!mud) continue;
      const q = m++ * 12, left = p[k + 8] - p[k + 7], fade = kind === CRACK ? Math.min(1, left / 2.5) : kind === STUCK ? Math.min(1, left * 8) : Math.min(1, left / (kind === DROP ? 1.2 : 3)), hit = Math.min(1, p[k + 7] * 14 + 0.35);
      o[q] = p[k]; o[q + 1] = p[k + 1]; o[q + 2] = p[k + 2] * (kind === CRACK ? 1 : hit) * (kind === DROP ? 0.4 + 0.6 * fade : 1); o[q + 3] = p[k + 6];
      o[q + 4] = kind; o[q + 5] = p[k + 9] * fade; o[q + 6] = p[k + 14]; o[q + 7] = p[k + 15];
      o[q + 8] = p[k + 11]; o[q + 9] = p[k + 12]; o[q + 10] = p[k + 13]; o[q + 11] = p[k + 7];
    }
    this.mesh.geometry.instanceCount = m;
    this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, m * 12); this.buf.needsUpdate = true;
    const c = r.getClearColor(_c), a = r.getClearAlpha();
    r.setClearColor(0, 0);
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.cam);
    r.setClearColor(c, a);
  }

  dispose() { this.rt.dispose(); this.small.dispose(); }
}
const _c = new THREE.Color();
