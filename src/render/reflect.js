import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

// Screen-space reflections from last frame. After the scene and the clouds are drawn, the frame is copied at half
// size: its colour (light before exposure) and each texel's view depth in one texel, with mip levels (a rough or
// rippled surface reads a blurrier one). The next frame a reflective material marches its reflected ray through that
// copy, in the world: each point along the ray is put where it was on last frame's screen (the copy's camera), so the
// camera's move in between costs nothing. Where the ray passes behind something drawn there, that is what it sees.
// Where it runs out into the sky, the sky as drawn last frame in that direction (with its clouds); where it leaves
// the screen, the light probe as before.
// One sampler in the material (the copy); the uniforms are shared objects, put into each material as it compiles.

export const SKY_Z = 3e4;   // the sky's depth in the copy (a half float stays finite)

export const REFLECT = {
  tRefl: { value: null },
  reflVP: { value: new THREE.Matrix4() },               // the camera the copy was taken from (projection x view)
  reflInfo: { value: new THREE.Vector4(0, 0, 1, 1) },   // x: 1 while the copy holds a frame, y: the frame its march's jitter moves with (0: still), zw: 1 / its size
};

// The march, for a material that declares SSR_STEPS: from world point P along world direction R. rgb: the light,
// a: how sure (0 where nothing on last frame's screen was hit and the sky there was not seen either). lod: the mip of
// the copy the light is read at. ssrMarch: at most n steps (n <= SSR_STEPS), each `grow` times the last (a rough
// surface's blurred reflection does with fewer, longer ones).
export const SSR_GLSL = /* glsl */`
uniform sampler2D tRefl;
uniform mat4 reflVP;
uniform vec4 reflInfo;
vec2 ssrUv(vec4 c) { return c.xy / c.w * 0.5 + 0.5; }
float ssrEdge(vec2 uv) { vec2 e = smoothstep(0.0, 0.07, uv) * smoothstep(0.0, 0.07, 1.0 - uv); return e.x * e.y; }
vec4 ssrMarch(vec3 P, vec3 R, float jit, float lod, int n, float grow, float dlod) {
  if (reflInfo.x < 0.5) return vec4(0.0);
  float t = 0.2 + 0.3 * jit, dt = 0.3, tPrev = 0.0;
  for (int i = 0; i < SSR_STEPS; i++) {
    if (i >= n) break;
    vec4 c = reflVP * vec4(P + R * t, 1.0);
    if (c.w <= 0.05) break;
    vec2 uv = ssrUv(c);
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) break;
    float s = textureLod(tRefl, uv, dlod).a, d = c.w - s;
    // behind what was drawn there, and not by more than that thing is thick: a hit
    if (d > 0.0 && d < 0.6 + 0.06 * t + 1.5 * dt) {
      float lo = tPrev, hi = t;
      for (int k = 0; k < 5; k++) {
        float m = 0.5 * (lo + hi);
        vec4 cm = reflVP * vec4(P + R * m, 1.0);
        if (cm.w > textureLod(tRefl, ssrUv(cm), dlod).a) hi = m; else lo = m;
      }
      vec2 uh = ssrUv(reflVP * vec4(P + R * hi, 1.0));
      // (the sky is not a hit: what lies beyond it is looked up as sky below)
      if (textureLod(tRefl, uh, 0.0).a > ${(SKY_Z * 0.5).toFixed(1)}) break;
      return vec4(textureLod(tRefl, uh, lod).rgb, ssrEdge(uh));
    }
    tPrev = t; t += dt; dt *= grow;
  }
  // the sky in that direction, as drawn last frame (a direction projects as a point at infinity)
  vec4 cs = reflVP * vec4(R, 0.0);
  if (cs.w > 0.0) {
    vec2 us = ssrUv(cs);
    if (us.x > 0.0 && us.y > 0.0 && us.x < 1.0 && us.y < 1.0) {
      vec4 h = textureLod(tRefl, us, lod + 0.5);
      if (h.a > ${(SKY_Z * 0.5).toFixed(1)}) return vec4(h.rgb, ssrEdge(us));
    }
  }
  return vec4(0.0);
}
vec4 ssrTrace(vec3 P, vec3 R, float jit, float lod) { return ssrMarch(P, R, jit, lod, SSR_STEPS, 1.28, 0.0); }
`;

const VERT = /* glsl */`
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// A 2x2 block of the frame: its mean colour and its nearest depth (a hit test against the nearest misses nothing thin)
const COPY_FRAG = /* glsl */`
precision highp float;
precision highp sampler2D;
uniform sampler2D tScene, tDepth;
uniform vec2 uNearFar;
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * 2, lim = textureSize(tDepth, 0) - 1;
  vec3 c = vec3(0.0); float d = 1.0;
  for (int i = 0; i < 4; i++) {
    ivec2 q = min(base + ivec2(i & 1, i >> 1), lim);
    c += min(texelFetch(tScene, q, 0).rgb, vec3(6.0));
    d = min(d, texelFetch(tDepth, q, 0).r);
  }
  float z = d >= 0.999999 ? ${SKY_Z.toFixed(1)} : uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x));
  gl_FragColor = vec4(c * 0.25, z);
}`;

export class ScreenReflect {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = false;
    this.rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    });
    this.rt.texture.name = 'reflect';
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: COPY_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tScene: { value: null }, tDepth: { value: null }, uNearFar: { value: new THREE.Vector2(0.1, 6000) } },
    });
    this.quad = new FullScreenQuad(this.mat);
    REFLECT.tRefl.value = this.rt.texture;
  }

  setEnabled(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    REFLECT.reflInfo.value.x = 0;   // (on: from the next copy)
  }

  // a jump of the camera: last frame's copy shows another place
  cut() { REFLECT.reflInfo.value.x = 0; }

  setSize(w, h) {
    const cw = Math.max(1, Math.ceil(w / 2)), ch = Math.max(1, Math.ceil(h / 2));
    if (cw === this.rt.width && ch === this.rt.height) return;
    this.rt.setSize(cw, ch);
    REFLECT.reflInfo.value.set(0, 0, 1 / cw, 1 / ch);
  }

  // after the scene and the clouds: this frame's copy, for the next frame's reflections
  capture(scene, depth, camera) {
    if (!this.enabled) return;
    const u = this.mat.uniforms, r = this.renderer;
    u.tScene.value = scene; u.tDepth.value = depth;
    u.uNearFar.value.set(camera.near, camera.far);
    r.setRenderTarget(this.rt);
    this.quad.render(r);
    REFLECT.reflVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    REFLECT.reflInfo.value.x = 1;
  }

  // the world moved (origin.js), m: from where things are now to where they were
  shift(m) { REFLECT.reflVP.value.multiply(m); }
}
