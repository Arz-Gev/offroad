import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const SIZE = 256, SPAN = 24, TEXEL = SPAN / SIZE, HZ = 60, SPEED = 1.5, MAX_SRC = 32, REST = 9, between = (a, b) => a + (b - a) * Math.random();

const SIM = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tPrev;
uniform vec2 uShift;
uniform vec4 uNew[${MAX_SRC}], uOld[${MAX_SRC}];
uniform int uN;
const float E = 1.0 / ${SIZE}.0;
vec4 at(vec2 o) { return texture2D(tPrev, vUv + uShift + o * E); }
void main() {
  vec2 uv = vUv + uShift;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0); return; }
  vec4 c = at(vec2(0.0)), l = at(vec2(-1.0, 0.0)), r = at(vec2(1.0, 0.0)), d = at(vec2(0.0, -1.0)), u = at(vec2(0.0, 1.0));
  float diag = at(vec2(-1.0)).r + at(vec2(1.0)).r + at(vec2(-1.0, 1.0)).r + at(vec2(1.0, -1.0)).r;
  float lap = (4.0 * (l.r + r.r + d.r + u.r) + diag - 20.0 * c.r) / 6.0;
  float v = c.g * 0.985 + ${(SPEED / HZ / TEXEL) ** 2} * lap;
  float h = (c.r + v) * 0.997;
  float foam = c.b * 0.93 + 0.0175 * (l.b + r.b + d.b + u.b);
  foam = max(foam * 0.9945 - 0.0006, 0.0);
  vec2 p = vUv * ${SPAN.toFixed(1)};
  for (int i = 0; i < ${MAX_SRC}; i++) {
    if (i >= uN) break;
    vec2 a = (p - uNew[i].xy) / uNew[i].z, b = (p - uOld[i].xy) / uNew[i].z;
    float ga = exp(-dot(a, a)), gb = exp(-dot(b, b));
    h += uNew[i].w * (ga - gb);
    vec2 q = (p - uNew[i].xy) / uOld[i].z;
    foam += uOld[i].w * exp(-dot(q, q));
  }
  foam = min(foam + smoothstep(0.006, 0.03, abs(v)) * 0.02, 1.0);
  float edge = smoothstep(0.0, 0.08, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
  gl_FragColor = vec4(clamp(h, -0.35, 0.35) * mix(0.9, 1.0, edge), v * mix(0.9, 1.0, edge), foam, 1.0);
}`;

export const WAKE_LAYER = 6, WAKE_SPAN = SPAN;
export const WAKE = {
  tWake: { value: null }, tLace: { value: null }, uWake: { value: new THREE.Vector4(0, 0, 1 / SPAN, 0) },
};
export const WAKE_GLSL = `
uniform sampler2D tWake, tLace;
uniform vec4 uWake;
vec3 wakeAt(vec2 xz) {
  vec2 q = (xz - uWake.xy) * uWake.z + 0.5;
  if (uWake.w < 0.5 || q.x < 0.01 || q.y < 0.01 || q.x > 0.99 || q.y > 0.99) return vec3(0.0);
  const float e = 1.0 / ${SIZE}.0;
  float gx = texture2D(tWake, q + vec2(e, 0.0)).r - texture2D(tWake, q - vec2(e, 0.0)).r, gz = texture2D(tWake, q + vec2(0.0, e)).r - texture2D(tWake, q - vec2(0.0, e)).r;
  return vec3(vec2(gx, gz) * ${(0.5 / TEXEL).toFixed(4)}, texture2D(tWake, q).b);
}`;

export const WAKE_LAND = `
uniform vec4 uWake;
vec4 wakeCell(vec2 xz) {
  vec2 q = (xz - uWake.xy) * uWake.z + 0.5;
  if (uWake.w < 0.5 || q.x < 0.01 || q.y < 0.01 || q.x > 0.99 || q.y > 0.99) return vec4(0.0);
  return textureLod(tSoil, vec3(q * ${(SIZE / 1024).toFixed(4)}, ${WAKE_LAYER}.0), 0.0);
}
vec3 wakeLand(vec2 xz) {
  if (uWake.w < 0.5) return vec3(0.0);
  const float e = ${TEXEL.toFixed(5)};
  return vec3(wakeCell(xz + vec2(e, 0.0)).r - wakeCell(xz - vec2(e, 0.0)).r, wakeCell(xz + vec2(0.0, e)).r - wakeCell(xz - vec2(0.0, e)).r, 0.0) * ${(-0.5 / TEXEL).toFixed(4)} + vec3(0.0, 0.0, wakeCell(xz).r);
}
float wakeFoam(vec2 xz) { return wakeCell(xz).b; }
`;

export class Wake {
  constructor(renderer, base = '') {
    this.renderer = renderer;
    const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.a = new THREE.WebGLRenderTarget(SIZE, SIZE, o); this.b = new THREE.WebGLRenderTarget(SIZE, SIZE, o);
    this.news = Array.from({ length: MAX_SRC }, () => new THREE.Vector4()); this.olds = Array.from({ length: MAX_SRC }, () => new THREE.Vector4());
    this.mat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: SIM, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: { tPrev: { value: null }, uShift: { value: new THREE.Vector2() }, uNew: { value: this.news }, uOld: { value: this.olds }, uN: { value: 0 } },
    });
    this.quad = new FullScreenQuad(this.mat);
    this.c = { x: 0, z: 0 };
    this.last = new Map(); this.hits = [];
    this.acc = 0; this.idle = REST + 1;
    const lace = new THREE.TextureLoader().load(`${base}fx/foam.webp`);
    lace.wrapS = lace.wrapT = THREE.RepeatWrapping; lace.anisotropy = 4;
    WAKE.tLace.value = lace;
  }

  clear() {
    const r = this.renderer, prev = r.getRenderTarget(), col = new THREE.Color(), alpha = r.getClearAlpha();
    r.getClearColor(col); r.setClearColor(0, 0);
    for (const t of [this.a, this.b]) { r.setRenderTarget(t); r.clear(true, false, false); }
    r.setClearColor(col, alpha); r.setRenderTarget(prev);
    this.last.clear();
  }

  hit(x, z, r, high, foam) { if (this.hits.length < 24) this.hits.push([x, z, r, high, foam]); }

  sources(v, flow, dt) {
    const H = v.hydro, x0 = this.c.x - SPAN / 2, z0 = this.c.z - SPAN / 2;
    let n = 0;
    const put = (key, x, z, r, vol, foam, wide) => {
      if (n >= MAX_SRC) return;
      const o = this.last.get(key), ox = o ? o.x + flow.x * dt : x, oz = o ? o.z + flow.z * dt : z;
      if (o) { o.x = x; o.z = z; } else this.last.set(key, { x, z });
      this.news[n].set(x - x0, z - z0, r, vol / (Math.PI * r * r)); this.olds[n].set(ox - x0, oz - z0, wide, foam);
      n++;
    };
    const drip = (x, z, r, high, foam) => { if (n < MAX_SRC) { this.news[n].set(x - x0, z - z0, r, high); this.olds[n++].set(-1e3, -1e3, r * 1.3, foam); } };
    for (const [x, z, r, high, foam] of this.hits) if (Math.abs(x - this.c.x) < SPAN / 2 && Math.abs(z - this.c.z) < SPAN / 2) drip(x, z, r, high, foam);
    this.hits.length = 0;
    const W = v.P.tire.width, R = v.R;
    for (const w of v.wheels) {
      const d = H.depth[w.i];
      if (d < 0.02) { this.last.delete(w.i); continue; }
      const spin = Math.abs(v.drivetrain.w[2 + w.i] * v.R), move = Math.hypot(w.vcx || 0, w.vcy || 0);
      const near = Math.min(1, d / 0.12) * Math.max(0, 1 - Math.max(0, d - 1.4 * R) / 0.6);
      put(w.i, w.hub.x, w.hub.z, 0.3, 0.55 * W * Math.min(d, 1.5 * R) * 2 * Math.sqrt(Math.max(0.02, d * (2 * R - Math.min(d, 1.9 * R)))), near * Math.min(0.16, 0.009 * move + 0.02 * Math.abs(spin - move)) * between(0.3, 1.5), between(0.28, 0.5));
    }
    if (H.wading > 0.3) H.cols.forEach((c, i) => {
      if (c.hy < 0.1) return;
      const p = this.p ||= new THREE.Vector3();
      p.set(c.x, c.y - c.hy, c.z).applyQuaternion(v.quat).add(v.pos);
      const under = H.level[c.wheel] - p.y;
      if (!(under > 0.02) || under > 2 * c.hy + 0.5) { this.last.delete('c' + i); return; }
      const f = Math.min(under, 2 * c.hy);
      const r = Math.max(0.45, (c.hx + c.hz) * 0.6);
      put('c' + i, p.x, p.z, r, 4 * c.hx * c.hz * f * 0.35, Math.min(0.05, Math.abs(v.speed) * 0.006), r * 0.75);
    });
    for (const w of v.wheels) {
      const d = H.depth[w.i], move = Math.hypot(w.vcx || 0, w.vcy || 0);
      if (d < 0.03 || move < 2.5) continue;
      const wet = Math.min(1, d / 0.14) * Math.min(1, (move - 2) / 9);
      for (let i = 0; i < 2; i++) if (Math.random() < wet) {
        const t = between(0.2, 0.85), out = (Math.random() < 0.7 ? w.side : -w.side) * (0.25 + move * t * between(0.05, 0.55)), back = (w.vcx < 0 ? -1 : 1) * move * t * between(0.35, 0.8), r = between(0.1, 0.24);
        drip(w.hub.x - w.fc.x * back + w.sc.x * out, w.hub.z - w.fc.z * back + w.sc.z * out, r, between(0.004, 0.02) * wet, between(0.1, 0.42) * wet);
      }
    }
    return n;
  }

  update(dt, v) {
    const H = v.hydro;
    if (!H) return;
    if (H.wading > 0.02 || this.hits.length) {
      if (this.idle > REST) { this.c.x = Math.round(v.pos.x / TEXEL) * TEXEL; this.c.z = Math.round(v.pos.z / TEXEL) * TEXEL; this.clear(); }
      this.idle = 0;
    } else this.idle += dt;
    const on = this.idle <= REST;
    WAKE.uWake.value.w = on ? 1 : 0;
    if (!on) return;
    this.acc = Math.min(this.acc + dt, 3 / HZ);
    if (this.acc < 1 / HZ) return;
    const r = this.renderer, prev = r.getRenderTarget(), u = this.mat.uniforms;
    if (Math.hypot(v.pos.x - this.c.x, v.pos.z - this.c.z) > SPAN) { this.c.x = Math.round(v.pos.x / TEXEL) * TEXEL; this.c.z = Math.round(v.pos.z / TEXEL) * TEXEL; this.clear(); }
    const steps = Math.floor(this.acc * HZ), step = steps / HZ, flow = H.wading > 0.02 ? H.flow : { x: 0, z: 0 };
    this.acc -= step;
    const nx = Math.round((v.pos.x - this.c.x) / TEXEL), nz = Math.round((v.pos.z - this.c.z) / TEXEL);
    this.c.x += nx * TEXEL; this.c.z += nz * TEXEL;
    u.uN.value = this.sources(v, flow, step);
    for (let i = 0; i < steps; i++) {
      u.tPrev.value = this.a.texture;
      u.uShift.value.set((i ? 0 : nx) / SIZE - flow.x / HZ / SPAN, (i ? 0 : nz) / SIZE - flow.z / HZ / SPAN);
      if (i) u.uN.value = 0;
      r.setRenderTarget(this.b); this.quad.render(r);
      [this.a, this.b] = [this.b, this.a];
    }
    if (this.land) this.land.wake(this.a, SIZE);
    r.setRenderTarget(prev);
    WAKE.tWake.value = this.a.texture;
    WAKE.uWake.value.set(this.c.x, this.c.z, 1 / SPAN, 1);
  }

  shift(dx, dz) {
    this.c.x -= dx; this.c.z -= dz;
    for (const o of this.last.values()) { o.x -= dx; o.z -= dz; }
    for (const h of this.hits) { h[0] -= dx; h[1] -= dz; }
    WAKE.uWake.value.x -= dx; WAKE.uWake.value.y -= dz;
  }
}
