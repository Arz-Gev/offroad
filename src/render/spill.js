import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { ORDER } from './order.js';
import { LAMP_AIR, LAMP_AIR_GLSL } from './lampAir.js';
import { STATE_GLSL } from '../plume.js';

const FLAT = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
const COPY = `
precision highp sampler2D;
uniform sampler2D tScene, tDepth;
uniform vec2 uNearFar;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * 2, lim = textureSize(tDepth, 0) - 1;
  vec3 c = vec3(0.0); float d = 1.0;
  for (int i = 0; i < 4; i++) { ivec2 q = min(at + ivec2(i & 1, i >> 1), lim); c += min(texelFetch(tScene, q, 0).rgb, vec3(8.0)); d = min(d, texelFetch(tDepth, q, 0).r); }
  gl_FragColor = vec4(c * 0.25, uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)));
}`;

const PART = `
uniform vec3 uSunDir, uSun;
uniform vec4 uSeenK;
${LAMP_AIR_GLSL}
${STATE_GLSL}
vec3 dyed(float c) { vec3 k = vec3(mod(c, 256.0), mod(floor(c / 256.0), 256.0), floor(c / 65536.0)) / 255.0; return k * k; }
`;

const SHEET_VERT = `
varying vec2 vP;
varying vec4 vL;
varying vec3 vT;
varying float vSeed, vZ;
varying vec4 vTurn;
uniform vec3 uEyeV;
uniform float uShut;
${PART}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vP = vec2(0.0); vL = vTurn = vec4(0.0); vT = vec3(0.0); vSeed = vZ = 0.0;
  ivec2 c = cellOf(gl_InstanceID);
  vec4 A = texelFetch(tA, c, 0), C = texelFetch(tC, c, 0);
  if (A.w < 0.0 || (int(C.z) & 7) != 3) return;
  vec4 B = texelFetch(tB, c, 0), D = texelFetch(tD, c, 0);
  vec3 P = A.xyz - uOff, a = (viewMatrix * vec4(P, 1.0)).xyz, v = mat3(viewMatrix) * B.xyz, seen = mat3(viewMatrix) * (B.xyz - uEyeV) * uShut;
  if (a.z > -0.3) return;
  float t = A.w / B.w, grow = 1.0 + 3.2 * A.w * (0.6 + 0.1 * length(B.xyz)), r = C.x * grow, sp = length(v.xy);
  vec2 d = sp > 0.05 ? v.xy / sp : vec2(0.0, 1.0);
  float l = r * (1.0 + 2.6 * min(1.0, sp * 0.12)) + 0.5 * length(seen.xy);
  vP = position.xy;
  a.xy += d * position.x * l + vec2(-d.y, d.x) * position.y * r;
  gl_Position = projectionMatrix * vec4(a, 1.0);
  vZ = -a.z; vSeed = fract(float(gl_InstanceID) * 0.618034); vTurn = vec4(d, t, l / r);
  vec3 look = normalize(P - cameraPosition), tint = dyed(C.y);
  float to = max(dot(look, uSunDir), 0.0), dirt = clamp(1.6 - 2.2 * dot(tint, vec3(0.333)), 0.0, 1.0);
  vL = vec4(tint * ((D.yzw + lampAir(P, look)) + uSun * D.x * (0.2 + 0.3 * to * to + 1.6 * pow(to, 10.0))), D.x);
  float thick = C.w * C.x / 0.022 / pow(grow, 1.35) * r / (r + 0.5 * length(seen.xy));
  vT = vec3(thick * smoothstep(0.0, 0.04, A.w) * smoothstep(0.35, 1.5, vZ), mix(0.16 + 0.3 * t, 1.0, dirt), 0.0);
}`;

const SHEET_FRAG = `
precision highp sampler2D;
layout(location = 1) out highp vec4 oLight;
varying vec2 vP;
varying vec4 vL;
varying vec3 vT;
varying float vSeed, vZ;
varying vec4 vTurn;
uniform sampler2D tBehind;
uniform vec4 uSeenK;
float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), f.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + 1.0), f.x), f.y); }
void main() {
  float d = dot(vP, vP);
  if (d > 1.0) discard;
  vec2 q = vec2(vP.x * vTurn.w * 0.55, vP.y * 3.4) + vSeed * 91.0;
  float n = 0.6 * n2(q * 1.3) + 0.4 * n2(q * 3.1 + 7.0), tear = mix(0.12, 1.7, smoothstep(0.3, 0.72, n));
  float z = textureLod(tBehind, gl_FragCoord.xy * uSeenK.zw, 0.0).a, w = vT.x * (1.0 - d) * tear * smoothstep(-0.02, 0.05, z - vZ);
  if (w < 0.004) discard;
  vec2 s = (vP + (vec2(n2(q * 2.0 + 3.0), n2(q * 2.0 + 19.0)) - 0.5) * 1.3), up = vTurn.xy * s.x + vec2(-vTurn.y, vTurn.x) * s.y;
  gl_FragColor = vec4(w, up * w, vT.y * w);
  oLight = vec4(vL.rgb * w, vL.a * w);
}`;

const MIST_VERT = `
varying vec2 vP;
varying vec4 vL;
varying float vZ, vSoft, vSeed;
${PART}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vP = vec2(0.0); vL = vec4(0.0); vZ = vSoft = vSeed = 0.0;
  ivec2 c = cellOf(gl_InstanceID);
  vec4 A = texelFetch(tA, c, 0), C = texelFetch(tC, c, 0);
  if (A.w < 0.0 || int(C.z) != 4) return;
  vec4 B = texelFetch(tB, c, 0), D = texelFetch(tD, c, 0);
  vec3 P = A.xyz - uOff, a = (viewMatrix * vec4(P, 1.0)).xyz;
  float t = A.w / B.w, r = C.x * (1.0 + 3.4 * sqrt(A.w) + 1.2 * A.w), z = -a.z;
  if (z < 0.25) return;
  vP = position.xy; a.xy += position.xy * r * 1.7;
  gl_Position = projectionMatrix * vec4(a, 1.0);
  vec3 look = normalize(P - cameraPosition);
  float to = max(dot(look, uSunDir), 0.0), ph = 0.1 + 0.35 * to * to + 2.4 * pow(to, 9.0);
  vL = vec4(dyed(C.y) * ((D.yzw + lampAir(P, look)) * 0.9 + uSun * D.x * ph), 0.0105 * (0.4 + 1.2 * C.w) / (r * r) * smoothstep(0.0, 0.12, A.w) * (1.0 - t) * (1.0 - t) * smoothstep(0.4, 2.2, z));
  vZ = z; vSoft = r; vSeed = C.w + 0.13 * A.w;
}`;
const MIST_FRAG = `
precision highp sampler2D;
varying vec2 vP;
varying vec4 vL;
varying float vZ, vSoft, vSeed;
uniform sampler2D tBehind;
uniform vec4 uSeenK;
float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), f.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + 1.0), f.x), f.y); }
void main() {
  vec2 q = vP * 1.9 + vec2(vSeed * 71.0, vSeed * 37.0);
  float d = dot(vP, vP), n = 0.62 * n2(q) + 0.38 * n2(q * 2.7 + 5.0), g = (exp(-3.2 * d) - 0.04) * smoothstep(0.22, 0.78, n) * 1.9;
  if (g <= 0.0) discard;
  float z = textureLod(tBehind, gl_FragCoord.xy * uSeenK.zw, 0.0).a, a = g * vL.a * smoothstep(-0.4 * vSoft, 0.8 * vSoft, z - vZ);
  gl_FragColor = vec4(vL.rgb * a, a);
}`;

const LAY_VERT = `
uniform float uOn;
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = uOn > 0.5 ? vec4(position.xy, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`;
const LAY_FRAG = `
precision highp sampler2D;
varying vec2 vUv;
uniform sampler2D tSheet, tLit, tMist, tBehind, tHere;
uniform vec2 uCell;
uniform float uHere;
uniform vec3 uAmb, uSun, uSunV, uUpV, uAspect;
void main() {
  vec4 m = textureLod(tMist, vUv, 0.0), f = textureLod(tSheet, vUv, 0.0);
  vec4 o = vec4(0.0);
  if (f.r > 0.03) {
    float x0 = textureLod(tSheet, vUv - vec2(uCell.x, 0.0), 0.0).r, x1 = textureLod(tSheet, vUv + vec2(uCell.x, 0.0), 0.0).r, y0 = textureLod(tSheet, vUv - vec2(0.0, uCell.y), 0.0).r, y1 = textureLod(tSheet, vUv + vec2(0.0, uCell.y), 0.0).r;
    float w = f.r, c = smoothstep(0.2, 0.42, w), edge = c * (1.0 - smoothstep(0.42, 1.1, w)), turb = f.a / w;
    vec4 L = textureLod(tLit, vUv, 0.0) / w;
    vec3 n = normalize(vec3(clamp(vec2(x0 - x1, y0 - y1) * 1.6, -2.0, 2.0) + f.gb / w * 0.9, 1.0));
    vec3 back = textureLod(tBehind, vUv - n.xy * uAspect.xy * (0.02 + 0.03 * min(w, 2.0)), 0.0).rgb, amb = uHere > 0.5 ? max(texelFetch(tHere, ivec2(0, 0), 0).rgb, 0.0) : uAmb;
    float up = dot(n, uUpV), F = 0.025 + 0.975 * pow(1.0 - n.z, 4.0);
    vec3 body = mix(back * 0.97, L.rgb, 1.0 - exp(-w * (0.06 + 1.5 * turb) - 0.22 * edge));
    body = mix(body, amb * mix(0.35, 1.5, smoothstep(-0.35, 0.65, up)), min(1.0, F * 1.4));
    body += uSun * L.a * 3.0 * pow(max(dot(reflect(vec3(0.0, 0.0, -1.0), n), uSunV), 0.0), 40.0);
    o = vec4(body * c, c);
  }
  if (m.a > 0.002) { float a = 1.0 - exp(-m.a); o = vec4(m.rgb / m.a * a + o.rgb * (1.0 - a), a + o.a * (1.0 - a)); }
  if (o.a < 0.002) discard;
  gl_FragColor = o;
}`;

export const COVER_GLSL = `
uniform sampler2D tSheet, tMist;
uniform float uSpill;
float spillCover(vec2 uv) { return uSpill > 0.5 ? 1.0 - exp(-textureLod(tMist, uv, 0.0).a) * (1.0 - smoothstep(0.2, 0.42, textureLod(tSheet, uv, 0.0).r)) : 0.0; }
`;

const _col = new THREE.Color();

export class Spill {
  constructor({ renderer, camera, scene, light, giOn }) {
    Object.assign(this, { renderer, camera, gi: giOn, plume: null, scale: 0.5 });
    const hf = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.back = new THREE.WebGLRenderTarget(1, 1, hf); this.sheet = new THREE.WebGLRenderTarget(1, 1, { ...hf, count: 2 }); this.mist = new THREE.WebGLRenderTarget(1, 1, hf);
    this.behind = { value: this.back.texture }; this.frame = { value: new THREE.Vector3() }; this.seen = { value: 0 }; this.seenV = { value: new THREE.Matrix4() }; this.seenK = { value: new THREE.Vector4(1, 1, 1, 1) };
    this.cover = { tSheet: { value: this.sheet.textures[0] }, tMist: { value: this.mist.texture }, uSpill: { value: 0 } };
    this.copy = new THREE.ShaderMaterial({ vertexShader: FLAT, fragmentShader: COPY, depthTest: false, depthWrite: false, uniforms: { tScene: { value: null }, tDepth: { value: null }, uNearFar: { value: new THREE.Vector2() } } });
    this.quad = new FullScreenQuad(this.copy);
    this.light = light;
    this.lay = new THREE.ShaderMaterial({
      vertexShader: LAY_VERT, fragmentShader: LAY_FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { ...this.cover, tLit: { value: this.sheet.textures[1] }, tBehind: this.behind, tHere: light.tHere, uHere: light.uHere, uAmb: light.uAmb, uSun: light.uSun, uSunV: { value: new THREE.Vector3() }, uUpV: { value: new THREE.Vector3() }, uAspect: { value: new THREE.Vector3() }, uCell: { value: new THREE.Vector2() }, uOn: { value: 0 } },
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mesh = new THREE.Mesh(g, this.lay); this.mesh.name = 'spill'; this.mesh.frustumCulled = false; this.mesh.renderOrder = ORDER.spray - 0.02; this.mesh.visible = false;
    this.mesh.onBeforeRender = (r, s, cam) => { this.lay.uniforms.uOn.value = this.draw(r, cam) ? 1 : 0; this.lay.uniformsNeedUpdate = true; };
    scene.add(this.mesh);
  }

  use(plume) {
    this.plume = plume;
    if (!plume.ok) return;
    const add = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
    const own = { ...plume.state, ...LAMP_AIR, uSpan: { value: new THREE.Vector3() }, uSunDir: this.light.uSunDir, uSun: this.light.uSun, tBehind: this.behind, uSeenK: { value: new THREE.Vector4() }, uEyeV: plume.dropMat.uniforms.uEyeV, uShut: plume.dropMat.uniforms.uShut };
    this.sheetMat = new THREE.ShaderMaterial({ vertexShader: SHEET_VERT, fragmentShader: SHEET_FRAG, uniforms: { ...own, uSpan: { value: new THREE.Vector3() }, uSeenK: { value: new THREE.Vector4() } }, ...add });
    this.mistMat = new THREE.ShaderMaterial({ vertexShader: MIST_VERT, fragmentShader: MIST_FRAG, uniforms: { ...own, uSpan: { value: new THREE.Vector3() }, uSeenK: { value: new THREE.Vector4() } }, ...add });
    const part = m => { const g = new THREE.InstancedBufferGeometry(), q = plume.draws[0].geometry; g.setAttribute('position', q.attributes.position); g.setIndex(q.index); const o = new THREE.Mesh(g, m); o.frustumCulled = false; return o; };
    this.sheets = part(this.sheetMat); this.mists = part(this.mistMat);
  }

  get materials() { return [this.copy, ...(this.sheetMat ? [this.sheetMat, this.mistMat] : [])]; }

  setLevel(k) { this.scale = k > 0.5 ? 0.75 : 0.5; }

  cut() { this.seen.value = 0; }

  want(on) {
    this.mesh.visible = on;
    if (!on) { this.cut(); this.frame.value.z = 0; this.cover.uSpill.value = 0; }
  }

  resolve(r, rt) {
    if (!(rt.samples > 0)) return;
    const gl = r.getContext(), p = r.properties.get(rt), s = r.state;
    s.bindFramebuffer(gl.READ_FRAMEBUFFER, p.__webglMultisampledFramebuffer); s.bindFramebuffer(gl.DRAW_FRAMEBUFFER, p.__webglFramebuffer);
    gl.blitFramebuffer(0, 0, rt.width, rt.height, 0, 0, rt.width, rt.height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    s.bindFramebuffer(gl.READ_FRAMEBUFFER, null); s.bindFramebuffer(gl.DRAW_FRAMEBUFFER, p.__webglMultisampledFramebuffer);
  }

  draw(r, cam) {
    const rt = r.getRenderTarget();
    if (cam !== this.camera || !rt?.depthTexture) return false;
    const w = rt.width, h = rt.height, P = this.plume, e = cam.projectionMatrix.elements, ac = r.autoClear, ca = r.getClearAlpha();
    const fit = (t, k) => { const a = Math.max(1, Math.round(w * k)), b = Math.max(1, Math.round(h * k)); if (t.width !== a || t.height !== b) t.setSize(a, b); };
    fit(this.back, 0.5); fit(this.sheet, this.scale); fit(this.mist, 0.34);
    this.resolve(r, rt);
    const C = this.copy.uniforms;
    C.tScene.value = rt.texture; C.tDepth.value = rt.depthTexture; C.uNearFar.value.set(cam.near, cam.far);
    r.autoClear = false;
    r.setRenderTarget(this.back); this.quad.render(r);
    C.tScene.value = C.tDepth.value = null;
    this.frame.value.set(1 / w, 1 / h, 1);
    this.seenV.value.copy(cam.matrixWorldInverse); this.seenK.value.set(e[0], e[5], 2 / this.back.width, 2 / this.back.height); this.seen.value = 1;
    const on = !!P?.busy;
    this.cover.uSpill.value = on ? 1 : 0;
    if (on) {
      r.getClearColor(_col); r.setClearColor(0, 0);
      const go = (mesh, mat, pool, t) => {
        P.span(mat, pool); mesh.geometry.instanceCount = P.live[pool].n; mat.uniforms.uSeenK.value.set(e[0], e[5], 1 / t.width, 1 / t.height);
        r.setRenderTarget(t); r.clear(true, false, false);
        if (P.live[pool].n) r.render(mesh, cam);
      };
      go(this.sheets, this.sheetMat, 2, this.sheet); go(this.mists, this.mistMat, 3, this.mist);
      r.setClearColor(_col, ca);
      const U = this.lay.uniforms;
      U.uCell.value.set(1.25 / this.sheet.width, 1.25 / this.sheet.height); U.uAspect.value.set(h / w, 1, 0);
      U.uSunV.value.copy(this.light.uSunDir.value).transformDirection(cam.matrixWorldInverse); U.uUpV.value.set(0, 1, 0).transformDirection(cam.matrixWorldInverse);
    }
    r.autoClear = ac;
    r.setRenderTarget(rt);
    return on;
  }
}
