import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

// Temporal anti-aliasing. The camera is moved by a fraction of a pixel every frame (a Halton sequence), and each
// frame is blended into the image kept so far, at the place each pixel was the frame before (its depth puts it in the
// world, last frame's camera puts it on last frame's screen; what is inside a truck's box moves with the truck). Over
// a few frames every pixel gathers samples from all over its area: smooth edges, grass and leaves that no longer
// crawl, specks of light that no longer blink.
// What the kept image may hold is held to the colours round the pixel in the new frame (variance clipping in YCoCg),
// so what has moved, or come out from behind something, does not leave a trail. The kept image is read with a
// Catmull-Rom filter (a bilinear read every frame would blur it more every frame), and the blend is done on colours
// compressed by their brightness (a bright speck does not ring). On the scene's light before exposure, before the
// fog, the bloom and the depth of field: they work on the steady picture.

const CARS = 2;
const VERT = /* glsl */`
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// Where each pixel's point was on last frame's screen, for the TAA's resolve and the motion blur (motionBlur.js):
// shared uniform objects, filled once a frame (TAA.track)
export const MOTION = {
  uInvVP: { value: new THREE.Matrix4() },    // this frame's view-projection as drawn (with the jitter), inverted
  uCurVP: { value: new THREE.Matrix4() },    // this frame's, without the jitter
  uPrevVP: { value: new THREE.Matrix4() },   // last frame's, without the jitter
  uCam: { value: new THREE.Vector3() },
  uCarNow: { value: Array.from({ length: CARS }, () => new THREE.Matrix4()) },    // world to each truck's own frame (centred on its box across)
  uCarPrev: { value: Array.from({ length: CARS }, () => new THREE.Matrix4()) },   // and from there to where it was in the world last frame
  uCarBody: { value: Array.from({ length: CARS }, () => new THREE.Vector4(0, 0, 0, -1)) },   // its box: half width, half length, bottom, top in that frame (w <= z: none)
};
// motion(uv, depth): how far the point drawn at uv (a texel's centre) has moved on the screen since last frame, in uv
// units, both ends without the jitter (a still camera reads the kept image in place)
export const MOTION_GLSL = /* glsl */`
#define CARS ${CARS}
uniform mat4 uInvVP, uCurVP, uPrevVP;
uniform vec3 uCam;
uniform mat4 uCarNow[CARS];
uniform mat4 uCarPrev[CARS];
uniform vec4 uCarBody[CARS];
vec2 motion(vec2 uv, float d) {
  vec4 w = uInvVP * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec3 P = w.xyz / w.w;
  // the sky: a direction (only the camera's turn moves it)
  if (d >= 0.999999) P = uCam + normalize(P - uCam) * 1e5;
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

const RESOLVE_FRAG = /* glsl */`
precision highp float;
precision highp sampler2D;
uniform sampler2D tCur, tHist;
uniform highp sampler2D tDepth;
uniform vec2 uRes;
uniform float uBlend, uReset;
${MOTION_GLSL}
float maxc(vec3 c) { return max(c.r, max(c.g, c.b)); }
// colours compressed by their brightness, and back (Karis): blending and clipping in this space keeps a bright
// speck from ringing
vec3 comp(vec3 c) { return c / (1.0 + maxc(c)); }
vec3 uncomp(vec3 c) { return c / max(1.0 - maxc(c), 1e-4); }
vec3 ycocg(vec3 c) { return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }
vec3 rgb(vec3 c) { return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
vec3 cur(ivec2 q) { return ycocg(comp(max(texelFetch(tCur, clamp(q, ivec2(0), ivec2(uRes) - 1), 0).rgb, vec3(0.0)))); }
// the kept image, Catmull-Rom in five bilinear reads (Jimenez)
vec3 history(vec2 uv) {
  vec2 sp = uv * uRes, t1 = floor(sp - 0.5) + 0.5, f = sp - t1;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t12 = (t1 + w2 / w12) / uRes, t0 = (t1 - 1.0) / uRes, t3 = (t1 + 2.0) / uRes;
  vec3 r = texture2D(tHist, vec2(t12.x, t0.y)).rgb * (w12.x * w0.y) + texture2D(tHist, vec2(t0.x, t12.y)).rgb * (w0.x * w12.y)
         + texture2D(tHist, t12).rgb * (w12.x * w12.y) + texture2D(tHist, vec2(t3.x, t12.y)).rgb * (w3.x * w12.y)
         + texture2D(tHist, vec2(t12.x, t3.y)).rgb * (w12.x * w3.y);
  return max(r / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y), vec3(0.0));
}
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec4 c0 = texelFetch(tCur, ip, 0);
  vec3 C = cur(ip);
  // the neighbourhood: its colour's spread, and its nearest point (whose motion this pixel takes: an edge moves with
  // what is in front)
  vec3 m1 = C, m2 = C * C;
  float dn = texelFetch(tDepth, ip, 0).r; ivec2 qn = ip;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    if (i == 0 && j == 0) continue;
    ivec2 q = ip + ivec2(i, j);
    vec3 s = cur(q);
    m1 += s; m2 += s * s;
    float d = texelFetch(tDepth, clamp(q, ivec2(0), ivec2(uRes) - 1), 0).r;
    if (d < dn) { dn = d; qn = q; }
  }
  vec2 uv = (vec2(ip) + 0.5) / uRes;
  vec2 pq = uv + motion((vec2(qn) + 0.5) / uRes, dn);
  if (uReset > 0.5 || pq.x <= 0.0 || pq.y <= 0.0 || pq.x >= 1.0 || pq.y >= 1.0) { gl_FragColor = vec4(max(c0.rgb, vec3(0.0)), c0.a); return; }
  vec3 mu = m1 / 9.0, sd = sqrt(abs(m2 / 9.0 - mu * mu));
  // (the motion in pixels: in motion less of the kept image, and a tighter box)
  float px = length((pq - uv) * uRes);
  float g = mix(1.25, 0.85, clamp(px / 12.0, 0.0, 1.0));
  vec3 lo = mu - g * sd, hi = mu + g * sd;
  vec3 H = ycocg(comp(history(pq)));
  // clip the kept colour towards the mean, into the box
  vec3 e = 0.5 * (hi - lo) + 1e-5, v = H - 0.5 * (hi + lo), a = abs(v / e);
  float m = max(a.x, max(a.y, a.z));
  if (m > 1.0) H = 0.5 * (hi + lo) + v / m;
  float k = mix(uBlend, 0.35, clamp(px / 30.0, 0.0, 1.0));
  vec3 R = rgb(mix(H, C, k));
  gl_FragColor = vec4(uncomp(max(R, vec3(0.0))), c0.a);
}`;

// Halton (2, 3): 8 points in the pixel, centred
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const JITTER = Array.from({ length: 8 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);
const _m = new THREE.Matrix4(), _t = new THREE.Matrix4();

export class TAA {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = false;
    this.width = 1; this.height = 1;
    this.blend = 0.1;               // the new frame's share of the kept image (still)
    const opt = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.rts = [new THREE.WebGLRenderTarget(1, 1, opt), new THREE.WebGLRenderTarget(1, 1, opt)];
    this.idx = 0;
    this.frame = 0;
    this.reset = true;
    this.clean = new THREE.Matrix4();       // the camera's projection without the jitter
    this.prevVP = new THREE.Matrix4();      // last frame's view-projection, without the jitter
    this.vp = new THREE.Matrix4();
    this.jittered = false;
    this.cars = [];
    this.carLast = Array.from({ length: CARS }, () => new THREE.Matrix4());   // each truck's frame to the world last frame
    this.carWas = Array.from({ length: CARS }, () => false);
    this.moved = true;              // the motion is a cut this frame (no last frame to come from)
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: RESOLVE_FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        tCur: { value: null }, tHist: { value: null }, tDepth: { value: null },
        uRes: { value: new THREE.Vector2(1, 1) }, uBlend: { value: 0.1 }, uReset: { value: 1 },
        ...MOTION,
      },
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  get texture() { return this.rts[this.idx].texture; }

  setEnabled(on) { if (on !== this.enabled) { this.enabled = on; this.reset = true; } }

  // the trucks whose pixels move with them (up to CARS): [{ root, c: its box's centre in the root's frame, half }]
  setCars(list) { this.cars = list; }

  setSize(w, h) {
    if (w === this.width && h === this.height) return;
    this.width = w; this.height = h;
    for (const rt of this.rts) rt.setSize(w, h);
    this.reset = true;
  }

  cut() { this.reset = true; this.moved = true; }

  // the world moved (origin.js), m: from where things are now to where they were
  shift(m) {
    this.prevVP.multiply(m);
    _m.copy(m).invert();
    for (const c of this.carLast) c.premultiply(_m);
  }

  // before anything is drawn with the camera this frame: its projection moved by a fraction of a pixel
  jitter(camera) {
    this.clean.copy(camera.projectionMatrix);
    const [jx, jy] = JITTER[this.frame++ % JITTER.length];
    const e = camera.projectionMatrix.elements;
    e[8] += jx * 2 / this.width; e[9] += jy * 2 / this.height;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.jittered = true;
  }

  // after the frame: the camera as the rest of the game knows it
  unjitter(camera) {
    if (!this.jittered) return;
    camera.projectionMatrix.copy(this.clean);
    camera.projectionMatrixInverse.copy(this.clean).invert();
    this.jittered = false;
  }

  // once a frame, after the scene is drawn (whether the TAA is on or not: the motion blur reads it too): where the
  // camera and the trucks are now and were last frame (MOTION)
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
      // (the box's centre is not the root's origin: folded into the matrices)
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

  // the scene's light (before exposure) and its depth, drawn with the jittered camera; returns the steady picture
  resolve(scene, depth) {
    const u = this.mat.uniforms, r = this.renderer;
    u.uRes.value.set(this.width, this.height);
    u.uBlend.value = this.blend;
    u.uReset.value = this.reset ? 1 : 0;
    u.tCur.value = scene; u.tDepth.value = depth;
    u.tHist.value = this.rts[this.idx].texture;
    this.idx = 1 - this.idx;
    r.setRenderTarget(this.rts[this.idx]);
    this.quad.render(r);
    this.reset = false;
    return this.rts[this.idx].texture;
  }
}
