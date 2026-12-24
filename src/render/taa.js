import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const CARS = 2;
const VERT = `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const MOTION = {
  uInvVP: { value: new THREE.Matrix4() },
  uCurVP: { value: new THREE.Matrix4() },
  uPrevVP: { value: new THREE.Matrix4() },
  uCam: { value: new THREE.Vector3() },
  uCarNow: { value: Array.from({ length: CARS }, () => new THREE.Matrix4()) },
  uCarPrev: { value: Array.from({ length: CARS }, () => new THREE.Matrix4()) },
  uCarBody: { value: Array.from({ length: CARS }, () => new THREE.Vector4(0, 0, 0, -1)) },
};
export const MOTION_GLSL = `
#define CARS ${CARS}
uniform mat4 uInvVP, uCurVP, uPrevVP;
uniform vec3 uCam;
uniform mat4 uCarNow[CARS];
uniform mat4 uCarPrev[CARS];
uniform vec4 uCarBody[CARS];
vec2 motion(vec2 uv, float d) {
  vec4 w = uInvVP * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec3 P = w.xyz / w.w;
  if (d >= 0.9999985) P = uCam + normalize(P - uCam) * 1e5;
  vec4 cn = uCurVP * vec4(P, 1.0);
  for (int i = 0; i < CARS; i++) {
    vec4 bb = uCarBody[i];
    if (bb.w <= bb.z) continue;
    vec3 l = (uCarNow[i] * vec4(P, 1.0)).xyz;
    if (abs(l.x) < bb.x && abs(l.z) < bb.y && l.y > bb.z && l.y < bb.w) { P = (uCarPrev[i] * vec4(l, 1.0)).xyz; break; }
  }
  vec4 c = uPrevVP * vec4(P, 1.0);
  return c.w > 0.0 && cn.w > 0.0 ? (c.xy / c.w - cn.xy / cn.w) * 0.5 : vec2(-9.0);
}`;

export const COMPRESS_GLSL = `
vec3 compress(vec3 c) {
  c = max(c, vec3(0.0)); c /= 1.0 + max(c.r, max(c.g, c.b));
  return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b);
}
vec3 expand(vec3 y) {
  vec3 c = max(vec3(y.x + y.y - y.z, y.x + y.z, y.x - y.y - y.z), vec3(0.0));
  return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4);
}`;

const RESOLVE_FRAG = `
precision highp float;
precision highp sampler2D;
uniform sampler2D tCur, tHist, tMotion;
uniform vec2 uIn, uOut, uJit, uKernel;
uniform float uBlend, uReset;
${COMPRESS_GLSL}
vec4 history(vec2 uv) {
  vec2 sp = uv * uOut, t1 = floor(sp - 0.5) + 0.5, f = sp - t1;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t12 = (t1 + w2 / w12) / uOut, t0 = (t1 - 1.0) / uOut, t3 = (t1 + 2.0) / uOut;
  vec4 c = texture2D(tHist, t12);
  vec3 r = texture2D(tHist, vec2(t12.x, t0.y)).rgb * (w12.x * w0.y) + texture2D(tHist, vec2(t0.x, t12.y)).rgb * (w0.x * w12.y)
         + c.rgb * (w12.x * w12.y) + texture2D(tHist, vec2(t3.x, t12.y)).rgb * (w3.x * w12.y)
         + texture2D(tHist, vec2(t12.x, t3.y)).rgb * (w12.x * w3.y);
  return vec4(max(r / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y), vec3(0.0)), c.a);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uOut, sp = uv * uIn - uJit;
  ivec2 ip = ivec2(floor(sp)), lim = ivec2(uIn) - 1;
  vec2 f = sp - vec2(ip) - 0.5;
  vec4 near = vec4(0.0), wide = vec4(0.0);
  vec3 m1 = vec3(0.0), m2 = vec3(0.0);
  float wn = 1e-5, ww = 0.0, wm = 0.0, alo = 1e3, ahi = -1e3;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 q = clamp(ip + ivec2(i, j), ivec2(0), lim);
    vec4 s = texelFetch(tCur, q, 0);
    vec2 o = vec2(float(i), float(j)) - f;
    float r2 = dot(o, o), a = exp(-r2 * uKernel.x), b = exp(-r2 * uKernel.y);
    near += s * a; wn += a; wide += s * b; ww += b;
    float g = exp(-r2 * 0.8); m1 += s.rgb * g; m2 += s.rgb * s.rgb * g; wm += g;
    alo = min(alo, s.a); ahi = max(ahi, s.a);
  }
  near /= wn; wide /= ww;
  vec2 pq = uv + texelFetch(tMotion, clamp(ip, ivec2(0), lim), 0).xy;
  if (uReset > 0.5 || pq.x <= 0.0 || pq.y <= 0.0 || pq.x >= 1.0 || pq.y >= 1.0) { gl_FragColor = vec4(expand(wide.rgb), wide.a); return; }
  vec3 mu = m1 / wm, sd = sqrt(abs(m2 / wm - mu * mu));
  float px = length((pq - uv) * uOut), still = 1.0 - clamp(px / 6.0, 0.0, 1.0);
  vec3 e = mix(1.15, 1.7, still) * sd + mix(1e-4, min(0.03, 0.1 * mu.x), still * still) * vec3(1.0, 0.4, 0.4);
  vec4 h = history(pq);
  vec3 H = compress(h.rgb), v = H - mu, a = abs(v / e);
  float m = max(a.x, max(a.y, a.z));
  if (m > 1.0) H = mu + v / m;
  float k = mix(uBlend, 0.3, clamp(px / 40.0, 0.0, 1.0)) * min(wn, 1.0);
  float bad = clamp((m - 1.5) * 0.35, 0.0, 1.0) * (1.0 - still);
  vec3 C = mix(near.rgb, wide.rgb, bad);
  k = mix(k, max(k, 0.35), bad);
  gl_FragColor = vec4(expand(mix(H, C, k)), mix(clamp(h.a, alo, ahi), near.a, k));
}`;

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const JITTER = Array.from({ length: 32 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);
const _m = new THREE.Matrix4(), _t = new THREE.Matrix4();

export class TAA {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = false;
    this.width = 1; this.height = 1;
    this.outWidth = 1; this.outHeight = 1;
    this.jx = 0; this.jy = 0;
    this.blend = 0.12;
    const opt = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.rts = [new THREE.WebGLRenderTarget(1, 1, opt), new THREE.WebGLRenderTarget(1, 1, opt)];
    this.idx = 0;
    this.frame = 0;
    this.period = 8;
    this.reset = true;
    this.clean = new THREE.Matrix4();
    this.prevVP = new THREE.Matrix4();
    this.vp = new THREE.Matrix4();
    this.jittered = false;
    this.cars = [];
    this.carLast = Array.from({ length: CARS }, () => new THREE.Matrix4());
    this.carWas = Array.from({ length: CARS }, () => false);
    this.moved = true;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: RESOLVE_FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        tCur: { value: null }, tHist: { value: null }, tMotion: { value: null },
        uIn: { value: new THREE.Vector2(1, 1) }, uOut: { value: new THREE.Vector2(1, 1) }, uJit: { value: new THREE.Vector2() }, uKernel: { value: new THREE.Vector2(1.6, 1.5) }, uBlend: { value: 0.1 }, uReset: { value: 1 },
      },
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  get texture() { return this.rts[this.idx].texture; }

  setEnabled(on) { if (on !== this.enabled) { this.enabled = on; this.reset = true; } }

  setCars(list) { this.cars = list; }

  setSize(w, h, outW = w, outH = h) {
    if (w === this.width && h === this.height && outW === this.outWidth && outH === this.outHeight) return;
    this.width = w; this.height = h; this.outWidth = outW; this.outHeight = outH;
    const up = outH / h;
    this.period = Math.min(JITTER.length, Math.max(8, Math.round(8 * up * up)));
    this.mat.uniforms.uKernel.value.set(1.6 * up * up, 1.5);
    for (const rt of this.rts) rt.setSize(outW, outH);
    this.reset = true;
  }

  cut() { this.reset = true; this.moved = true; }

  shift(m) {
    this.prevVP.multiply(m);
    _m.copy(m).invert();
    for (const c of this.carLast) c.premultiply(_m);
  }

  jitter(camera) {
    this.clean.copy(camera.projectionMatrix);
    const [jx, jy] = JITTER[this.frame++ % this.period];
    this.jx = jx; this.jy = jy;
    const e = camera.projectionMatrix.elements;
    e[8] += jx * 2 / this.width; e[9] += jy * 2 / this.height;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.jittered = true;
  }

  unjitter(camera) {
    if (!this.jittered) return;
    camera.projectionMatrix.copy(this.clean);
    camera.projectionMatrixInverse.copy(this.clean).invert();
    this.jittered = false;
  }

  track(camera) {
    const M = MOTION, clean = this.jittered ? this.clean : camera.projectionMatrix;
    camera.updateMatrixWorld();
    _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    M.uInvVP.value.copy(_m).invert();
    this.vp.multiplyMatrices(clean, camera.matrixWorldInverse);
    M.uCurVP.value.copy(this.vp);
    M.uPrevVP.value.copy(this.moved ? this.vp : this.prevVP);
    M.uCam.value.copy(camera.position);
    for (let i = 0; i < CARS; i++) {
      const c = this.cars[i], bb = M.uCarBody.value[i];
      if (!c || !c.root.visible) { bb.set(0, 0, 0, -1); this.carWas[i] = false; continue; }
      c.root.updateWorldMatrix(true, false);
      _t.makeTranslation(c.c.x, 0, c.c.z);
      M.uCarNow.value[i].copy(c.root.matrixWorld).multiply(_t).invert();
      M.uCarPrev.value[i].copy(this.carWas[i] && !this.moved ? this.carLast[i] : c.root.matrixWorld).multiply(_t);
      bb.set(c.half.x + 0.15, c.half.z + 0.2, c.c.y - c.half.y - 0.1, c.c.y + c.half.y + 0.3);
      this.carLast[i].copy(c.root.matrixWorld);
      this.carWas[i] = true;
    }
    this.prevVP.copy(this.vp);
    this.moved = false;
  }

  resolve(scene, motion) {
    const u = this.mat.uniforms, r = this.renderer;
    u.uIn.value.set(this.width, this.height); u.uOut.value.set(this.outWidth, this.outHeight);
    u.uJit.value.set(this.jx, this.jy);
    u.uBlend.value = this.blend;
    u.uReset.value = this.reset ? 1 : 0;
    u.tCur.value = scene; u.tMotion.value = motion;
    u.tHist.value = this.rts[this.idx].texture;
    this.idx = 1 - this.idx;
    r.setRenderTarget(this.rts[this.idx]);
    this.quad.render(r);
    this.reset = false;
    return this.rts[this.idx].texture;
  }
}
