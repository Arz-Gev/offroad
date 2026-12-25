import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export const SKY_Z = 3e4;

export const REFLECT = {
  tRefl: { value: null },
  reflVP: { value: new THREE.Matrix4() },
  reflInfo: { value: new THREE.Vector4(0, 0, 1, 1) },
};

export const SSR_GLSL = `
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
    if (d > 0.0 && d < 0.6 + 0.06 * t + 1.5 * dt) {
      float lo = tPrev, hi = t;
      for (int k = 0; k < 5; k++) {
        float m = 0.5 * (lo + hi);
        vec4 cm = reflVP * vec4(P + R * m, 1.0);
        if (cm.w > textureLod(tRefl, ssrUv(cm), dlod).a) hi = m; else lo = m;
      }
      vec4 ch = reflVP * vec4(P + R * hi, 1.0);
      vec2 uh = ssrUv(ch);
      float sh = textureLod(tRefl, uh, 0.0).a;
      if (sh > ${(SKY_Z * 0.5).toFixed(1)}) break;
      if (t > 4.0 || abs(ch.w - sh) < 0.1 + 0.05 * t) return vec4(textureLod(tRefl, uh, lod).rgb, ssrEdge(uh));
    }
    tPrev = t; t += dt; dt *= grow;
  }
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

const VERT = `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COPY_FRAG = `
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
  float z = d >= 0.9999985 ? ${SKY_Z.toFixed(1)} : uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x));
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
    REFLECT.reflInfo.value.x = 0;
  }

  cut() { REFLECT.reflInfo.value.x = 0; }

  setSize(w, h) {
    const cw = Math.max(1, Math.ceil(w / 2)), ch = Math.max(1, Math.ceil(h / 2));
    if (cw === this.rt.width && ch === this.rt.height) return;
    this.rt.setSize(cw, ch);
    REFLECT.reflInfo.value.set(0, 0, 1 / cw, 1 / ch);
  }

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

  shift(m) { REFLECT.reflVP.value.multiply(m); }
}
