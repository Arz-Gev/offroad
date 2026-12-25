import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const VERT = `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BLUR_FRAG = `
precision highp float;
precision highp sampler2D;
uniform sampler2D tSrc, tMotion;
uniform highp sampler2D tDepth;
uniform vec2 uRes, uNearFar;
uniform float uShutter, uMaxPx, uFrame;
float linZ(float d) { return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec4 c0 = texelFetch(tSrc, ip, 0);
  vec2 uv = (vec2(ip) + 0.5) / uRes;
  vec2 v = texture2D(tMotion, uv).xy;
  if (v.x < -8.0) { gl_FragColor = c0; return; }
  vec2 v0 = v * uRes, vp = v0 * uShutter;
  float len = length(vp);
  if (len < 0.8) { gl_FragColor = c0; return; }
  if (len > uMaxPx) vp *= uMaxPx / len;
  v = vp / uRes;
  float z0 = linZ(texture2D(tDepth, uv).r);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(uFrame, 64.0), vec2(0.06711056, 0.00583715))));
  vec3 sum = c0.rgb; float ws = 1.0;
  for (int i = 0; i < TAPS; i++) {
    vec2 s = uv + v * ((float(i) + jit) / float(TAPS) - 0.5);
    float w = linZ(texture2D(tDepth, s).r) < z0 * 0.9 - 0.15 ? 0.0 : smoothstep(0.25, 0.55, dot(texture2D(tMotion, s).xy * uRes, v0) / dot(v0, v0));
    sum += texture2D(tSrc, s).rgb * w; ws += w;
  }
  gl_FragColor = vec4(sum / ws, c0.a);
}`;

export class MotionBlur {
  constructor(renderer) {
    this.renderer = renderer;
    this.shutter = 0;
    this.frame = 0;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: BLUR_FRAG, depthTest: false, depthWrite: false, defines: { TAPS: 10 },
      uniforms: {
        tSrc: { value: null }, tMotion: { value: null }, tDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNearFar: { value: new THREE.Vector2(0.1, 6000) },
        uShutter: { value: 0.4 }, uMaxPx: { value: 40 }, uFrame: { value: 0 },
      },
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  get enabled() { return this.shutter > 0; }

  setSize(w, h) { if (w !== this.rt.width || h !== this.rt.height) this.rt.setSize(w, h); }

  render(scene, motion, depth, camera) {
    const u = this.mat.uniforms, r = this.renderer;
    u.tSrc.value = scene; u.tMotion.value = motion; u.tDepth.value = depth;
    u.uRes.value.set(this.rt.width, this.rt.height);
    u.uNearFar.value.set(camera.near, camera.far);
    u.uShutter.value = this.shutter;
    u.uMaxPx.value = this.rt.height * 0.03;
    u.uFrame.value = this.frame++ % 1024;
    r.setRenderTarget(this.rt);
    this.quad.render(r);
    return this.rt.texture;
  }
}
