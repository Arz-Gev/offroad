import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SURFACE_LAYERS, growSurfaces, surfaces } from '../vehicle/model/surface.js';

export const MUCK_LAYERS = 8;
export const STAMPS = 1280, STAMP = 16;
const W = 512, H = 2048, LEVELS = 4;
const glsl = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, fragmentShader, uniforms, depthTest: false, depthWrite: false, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', ...extra });

const COMMON = `
precision highp float;
precision highp int;
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
`;

const DAB_VERT = `
in vec4 iA, iB, iC, iD;
out vec2 vQ;
flat out vec4 vB, vC, vD;
void main() {
  vec2 q = position.xy * 1.35, r = vec2(iA.z * iA.w, iA.z), d = vec2(cos(iD.x), sin(iD.x));
  vec2 p = iA.xy + d * q.x * r.x + vec2(-d.y, d.x) * q.y * r.y;
  gl_Position = vec4(p / vec2(${W}.0, ${H}.0) * 2.0 - 1.0, 0.0, 1.0);
  vQ = q; vB = iB; vC = iC; vD = iD;
  ivec2 part = ivec2(iA.xy) / 256;
  vD.w = float(part.y * 2 + (part.y > 5 ? part.x : 0));
}`;
const DAB_FRAG = `${COMMON}
in vec2 vQ;
flat in vec4 vB, vC, vD;
uniform float uFine;
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
void main() {
  ivec2 part = ivec2(gl_FragCoord.xy * uFine) / 256;
  if (part.y * 2 + (part.y > 5 ? part.x : 0) != int(vD.w + 0.5)) discard;
  float r = length(vQ), a = atan(vQ.y, vQ.x), soft = vD.z, s = vD.y * 61.0;
  float lobes = 0.55 * noise(vec2(a * 1.9 + s, s)) + 0.45 * noise(vec2(a * 5.3 + s, s + 9.0));
  float edge = mix(0.62 + 0.7 * lobes, 1.0, soft), k = 1.0 - smoothstep(mix(0.55, 0.0, soft) * edge, edge, r);
  if (k <= 0.0) discard;
  k *= mix(0.7 + 0.6 * noise(vQ * 2.3 + s), 0.75 + 0.5 * noise(vQ * 1.6 + s), soft);
  oA = vB * k;
  oB = vec4(vC.rgb, 1.0) * (vC.w * k);
}`;

const STEP_FRAG = `${COMMON}
uniform sampler2D tA, tB, tDa, tDb;
uniform vec3 uG, uAxle;
uniform float uDt, uSeed, uPick, uRain, uDry, uShock, uFine, uRainOn[16], uRush, uCell, uY0, uHalf, uZc, uDrift;
uniform vec4 uPool, uMurk, uWipe[2];
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
int S, HALF;
int partOf(ivec2 c) { int r = c.y / HALF; return r > 5 ? 12 + (r - 6) * 2 + c.x / HALF : r * 2; }
vec2 pull(int part) {
  vec3 g = uG;
  if (part < 8) return vec2(g.z + uDrift, g.y);
  if (part == 8) return vec2(g.z, g.x);
  if (part == 10) return vec2(g.z, g.x);
  return vec2(g.x, g.y);
}
vec3 leaves(vec4 a, ivec2 c, float slope) {
  float wc = 0.03 + 0.07 * hash(vec2(c) + 3.1), fw = a.y > wc ? min(0.8, (a.y - wc) / a.y * min(slope, 1.2) * (4.0 + 70.0 * a.y) * uDt * uFine) : 0.0;
  float firm = mix(26.0, 3.4, smoothstep(0.3, 0.95, a.z)) * (0.6 + 0.8 * noise(vec2(c) * 0.23 * uFine)) / max(slope, 0.12), over = max(a.x - firm, 0.0);
  float slide = over * min(0.45, uDt * 2.6 * a.z * min(slope, 1.0));
  float cut = min(a.x * 0.35, fw * a.y * (0.02 + 0.13 * smoothstep(0.25, 0.9, a.z)));
  return vec3(min(slide + cut, a.x * 0.6), fw * a.y, a.w * fw * 0.5);
}
int sway(ivec2 c) { float h = hash(floor(vec2(c) / vec2(3.0)) + 17.0); return h < 0.22 ? -1 : h > 0.78 ? 1 : 0; }
void main() {
  S = textureSize(tA, 0).x; HALF = S / 2;
  ivec2 c = ivec2(gl_FragCoord.xy);
  int part = partOf(c), kind = part < 8 ? 0 : part < 12 ? 1 : 2;
  vec4 a = texelFetch(tA, c, 0), b = texelFetch(tB, c, 0), da = texelFetch(tDa, c, 0), db = texelFetch(tDb, c, 0);
  vec2 local = vec2(float(c.x % (kind == 2 ? HALF : S)), float(c.y % HALF)) * uFine + 0.5 * uFine;
  vec2 g = pull(part);
  if (part == 8) g.y += 0.16 * clamp((local.y - 128.0) * uCell / 0.25, -1.0, 1.0);
  float slope = length(g);
  float seen = abs(g.x) + abs(g.y);
  ivec2 dir = uPick * seen < abs(g.x) ? ivec2(g.x > 0.0 ? 1 : -1, 0) : ivec2(0, g.y > 0.0 ? 1 : -1), across = ivec2(dir.y, dir.x);
  vec3 gone = leaves(a, c, slope), got = vec3(0.0);
  vec4 stained = vec4(0.0);
  for (int j = -1; j <= 1; j++) {
    ivec2 s = c - dir - across * j;
    if (s.x < 0 || s.y < 0 || s.x >= S || s.y >= S * 4 || partOf(s) != part || sway(s) != j) continue;
    vec4 q = texelFetch(tA, s, 0);
    vec3 m = leaves(q, s, slope);
    got += m;
    float k = m.x + m.z * 1.4;
    stained += vec4(texelFetch(tB, s, 0).rgb, 1.0) * k;
  }
  float h = a.x - gone.x, w = a.y - gone.y + got.y + da.y, m = a.z, d = a.w - gone.z + got.z;
  float fresh = da.x * (1.0 - smoothstep(18.0, 34.0, h)), add = got.x + fresh, old = h;
  h += add;
  if (h > 1e-4) m = (old * m + add) / h;
  float wetted = smoothstep(0.02, 0.2, w) + step(0.1, h) * smoothstep(0.35, 0.7, m);
  d += da.z * (1.0 + 0.6 * min(wetted, 1.0));
  stained += db;
  vec3 col = b.rgb;
  if (stained.a > 1e-5) col = mix(col, stained.rgb / stained.a, stained.a / (stained.a + old + d * 1.4 + 0.04));
  if (d > 1.0) { h += (d - 1.0) * 0.8; d = 1.0; }
  float rub = exp(-da.w);
  h *= rub; d *= mix(1.0, rub, 0.8); w *= rub;

  float open = uRainOn[part];
  if (open > 0.0) {
    float p = uRain * open;
    if (hash(vec2(c) + uSeed * 911.7) < p * uDt * 0.24) { w += 0.55; d *= 0.72; h = max(0.0, h - 0.08 * m); }
    m += (1.0 - m) * min(1.0, p * uDt * 0.2 / (0.4 + 0.25 * h));
  }

  vec3 at = kind == 0 ? vec3((part & 2) == 0 ? -uHalf : uHalf, uY0 + local.y * uCell, uZc + (local.x - 256.0) * uCell)
    : kind == 1 ? vec3((local.y - 128.0) * uCell, part == 8 ? 1.0 : 0.6, uZc + (local.x - 256.0) * uCell)
    : vec3((local.x - 128.0) * uCell, uY0 + local.y * uCell, part == 12 ? uAxle.x - 0.6 : part == 13 ? uAxle.y + 0.6 : 0.0);
  if (part != 8) {
    float under = smoothstep(-0.02, 0.03, uPool.w - dot(uPool.xyz, at) + 0.025 * (noise(vec2(c) * 0.09 * uFine + uSeed * 5.0) - 0.5));
    if (under > 0.0) {
      float k = under * uDt;
      w = max(w, under);
      m += (1.0 - m) * min(1.0, k * 2.0 / (0.3 + 0.3 * h));
      h -= h * min(0.5, k * (0.06 + 0.3 * uRush) * smoothstep(0.2, 0.8, m) * (0.5 + noise(vec2(c) * 0.3 * uFine)));
      float left = 0.22 * uMurk.w, dn = mix(d, left, min(1.0, k * (0.35 + 0.7 * uRush)));
      col = mix(col, uMurk.rgb, clamp(uMurk.w * k * 0.3 / (h + 0.3), 0.0, 1.0));
      d = dn;
    }
  }

  if (part == 14 && uWipe[0].w > 0.0 && at.y > uWipe[0].z) {
    for (int i = 0; i < 2; i++) {
      vec2 q = vec2(at.x - uWipe[i].x, (at.y - uWipe[i].z) * 1.047);
      float r = length(q), t = atan(q.y, q.x);
      if (r > 0.07 && r < 0.482 && t > uWipe[i].y && t < uWipe[i].w) { h *= 0.12; d *= 0.3; w *= 0.25; }
    }
  }

  float soak = min(w, uDt * 0.5) * step(0.03, h) * (1.0 - m);
  w -= soak; m += soak * 2.0 / (0.4 + 0.5 * h);
  w = max(0.0, w - uDt * uDry * (0.6 + 2.0 * w));
  m -= uDt * uDry * (0.25 + 1.5 / (1.0 + h)) * (1.0 - min(1.0, w * 8.0));

  if (h > 1.2) {
    vec2 q = local + 5.0 * vec2(noise(local * 0.13), noise(local * 0.13 + 40.0));
    vec2 chunk = floor(q / (5.0 + 4.0 * hash(floor(q / 24.0))));
    float loose = smoothstep(0.35, 0.05, m) * (0.0012 + 0.5 * uShock) + smoothstep(9.0, 20.0, h) * 0.5 * uShock;
    if (hash(chunk + uSeed * 517.3 + float(part) * 3.0) < loose * uDt * 30.0 * min(1.0, h / 6.0) * 0.2) { h *= 0.05 + 0.1 * hash(vec2(c)); d = max(d, 0.55); }
  }
  oA = vec4(clamp(h, 0.0, 40.0), clamp(w, 0.0, 2.5), clamp(m, 0.0, 1.0), clamp(d, 0.0, 1.0));
  oB = vec4(clamp(col, 0.0, 1.0), 0.0);
}`;

const LOOK_FRAG = `${COMMON}
uniform sampler2D tA, tB;
uniform float uCell, uFine;
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy), top = textureSize(tA, 0) - 1;
  vec4 a = texelFetch(tA, c, 0);
  float s[9];
  for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) s[j * 3 + i] = texelFetch(tA, clamp(c + ivec2(i - 1, j - 1), ivec2(0), top), 0).x;
  vec2 d = vec2(s[2] - s[0] + 2.0 * (s[5] - s[3]) + s[8] - s[6], s[6] - s[0] + 2.0 * (s[7] - s[1]) + s[8] - s[2]) * 0.125 * 0.001 / (uCell * uFine);
  oA = vec4(sqrt(a.x / 40.0), (clamp(d, -1.0, 1.0) * 127.0 + 128.0) / 255.0, mix(min(1.0, a.y * 4.0), max(a.z, min(1.0, a.y * 3.0)), smoothstep(0.02, 0.3, a.x)));
  oB = vec4(sqrt(texelFetch(tB, c, 0).rgb), a.w);
}`;

const HALVE_FRAG = `
precision highp float;
uniform sampler2D tA, tB;
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy) * 2, x = ivec2(1, 0), y = ivec2(0, 1);
  oA = 0.25 * (texelFetch(tA, c, 0) + texelFetch(tA, c + x, 0) + texelFetch(tA, c + y, 0) + texelFetch(tA, c + 1, 0));
  oB = 0.25 * (texelFetch(tB, c, 0) + texelFetch(tB, c + x, 0) + texelFetch(tB, c + y, 0) + texelFetch(tB, c + 1, 0));
}`;

const START_FRAG = `${COMMON}
uniform vec4 uStart;
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
void main() { oA = vec4(0.0, 0.0, 0.0, uStart.w * (0.5 + noise(gl_FragCoord.xy * 0.05))); oB = vec4(uStart.rgb, 0.0); }`;

const v = value => ({ value });
const DUST = new THREE.Vector4(0.27, 0.215, 0.15, 0.05);

export class MuckMap {
  constructor(renderer) {
    this.renderer = renderer; this.cars = []; this.slots = []; this.fine = 1; this.full = true;
    this.ok = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    if (!this.ok) return;
    const geo = this.geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.stamps = new Float32Array(STAMPS * STAMP);
    this.buf = new THREE.InstancedInterleavedBuffer(this.stamps, STAMP).setUsage(THREE.DynamicDrawUsage);
    ['iA', 'iB', 'iC', 'iD'].forEach((k, i) => geo.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    const state = { tA: v(null), tB: v(null), uFine: v(1), uCell: v(0.01) };
    this.mats = {
      dab: glsl(DAB_FRAG, { uFine: state.uFine }, { vertexShader: DAB_VERT, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide }),
      step: glsl(STEP_FRAG, { ...state, tDa: v(null), tDb: v(null), uG: v(new THREE.Vector3(0, -1, 0)), uAxle: v(new THREE.Vector3()), uDt: v(1 / 30), uSeed: v(0), uPick: v(0), uRain: v(0), uDry: v(0.01), uShock: v(0), uRainOn: v(new Float32Array(16)), uRush: v(0), uY0: v(0), uHalf: v(1), uZc: v(0), uDrift: v(0), uPool: v(new THREE.Vector4(0, 1, 0, -99)), uMurk: v(new THREE.Vector4()), uWipe: v([new THREE.Vector4(), new THREE.Vector4()]) }),
      look: glsl(LOOK_FRAG, state), halve: glsl(HALVE_FRAG, { tA: v(null), tB: v(null) }), start: glsl(START_FRAG, { uStart: v(DUST) }),
    };
    for (const m of Object.values(this.mats)) m.blending = m === this.mats.dab ? m.blending : THREE.NoBlending;
    this.quad = new FullScreenQuad(this.mats.start);
    this.dabs = new THREE.Mesh(geo, this.mats.dab); this.dabs.frustumCulled = false;
    this.eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.make();
  }

  target(fine, type, w = W, h = H) {
    const t = new THREE.WebGLRenderTarget(w / fine, h / fine, { count: 2, type, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    for (const x of t.textures) x.colorSpace = THREE.NoColorSpace;
    return t;
  }

  make() {
    const f = this.fine;
    this.spare?.dispose(); this.fall?.dispose(); this.shown?.forEach(t => t.dispose());
    this.spare = this.target(f, THREE.HalfFloatType); this.fall = this.target(f, THREE.HalfFloatType);
    this.shown = [];
    for (let k = f; k <= 1 << (LEVELS - 1); k *= 2) this.shown.push(this.target(k, THREE.UnsignedByteType));
  }

  within(f) {
    const r = this.renderer, t = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel(), auto = r.autoClear, sm = r.shadowMap, sa = sm.autoUpdate, sn = sm.needsUpdate, was = r.getClearColor(new THREE.Color()), thin = r.getClearAlpha();
    r.autoClear = false; sm.autoUpdate = sm.needsUpdate = false;
    try { return f(r); } finally { r.setClearColor(was, thin); r.setRenderTarget(t, face, mip); r.autoClear = auto; sm.autoUpdate = sa; sm.needsUpdate = sn; }
  }

  pass(name, to) { this.renderer.setRenderTarget(to); this.quad.material = this.mats[name]; this.quad.render(this.renderer); }

  setFine(fine) {
    if (!this.ok || fine === this.fine) return;
    this.fine = fine;
    this.make();
    for (const c of this.cars) { c.state.dispose(); c.state = this.target(fine, THREE.HalfFloatType); this.clean(c); }
  }

  add(model) {
    if (!this.ok || !model.hull || !(surfaces.tTk.value.image.width > 1)) return null;
    let slot = this.slots.indexOf(null);
    if (slot < 0) slot = this.slots.length;
    const c = { model, hull: model.hull, slot, look: model.muck, state: this.target(this.fine, THREE.HalfFloatType) };
    this.slots[slot] = c; this.cars.push(c);
    if (growSurfaces(this.renderer, SURFACE_LAYERS + MUCK_LAYERS * this.slots.length)) for (const q of this.cars) if (q !== c) this.within(() => this.show(q));
    if (!this.warm) { this.warm = true; this.step(c, 1, () => {}); }
    this.clean(c);
    c.look.seat(model.hull, SURFACE_LAYERS + MUCK_LAYERS * slot, Math.log2(this.fine));
    return c;
  }

  remove(model) {
    const i = this.cars.findIndex(c => c.model === model);
    if (i < 0) return;
    const [c] = this.cars.splice(i, 1);
    this.slots[c.slot] = null; c.state.dispose();
  }

  clean(c, dust = DUST) {
    this.mats.start.uniforms.uStart.value = dust;
    this.within(() => { this.pass('start', c.state); this.show(c); });
    c.look.uniforms.uMuckZ.value.z = Math.log2(this.fine);
  }

  step(c, n, set) {
    const U = this.mats.step.uniforms, h = c.hull;
    set(U);
    U.uCell.value = h.cell; U.uFine.value = this.fine; U.uY0.value = h.y0; U.uHalf.value = h.half; U.uZc.value = h.zc; U.uAxle.value.set(h.front, h.rear, 0);
    U.uSeed.value = Math.random(); U.uPick.value = Math.random();
    this.within(r => {
      r.setRenderTarget(this.fall); r.setClearColor(0, 0); r.clear(true, false, false);
      if (n) {
        this.geo.instanceCount = n;
        this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, n * STAMP); this.buf.needsUpdate = true;
        r.render(this.dabs, this.eye);
      }
      const from = c.state;
      U.tA.value = from.textures[0]; U.tB.value = from.textures[1]; U.tDa.value = this.fall.textures[0]; U.tDb.value = this.fall.textures[1];
      this.pass('step', this.spare);
      c.state = this.spare; this.spare = from;
      this.show(c);
    });
  }

  show(c) {
    const { mats, shown, renderer: r } = this, L = mats.look.uniforms, D = mats.halve.uniforms, base = SURFACE_LAYERS + MUCK_LAYERS * c.slot, box = new THREE.Box2(), at = new THREE.Vector3(), first = Math.log2(this.fine);
    L.tA.value = c.state.textures[0]; L.tB.value = c.state.textures[1]; L.uCell.value = c.hull.cell; L.uFine.value = this.fine;
    this.pass('look', shown[0]);
    for (let i = 1; i < shown.length; i++) { D.tA.value = shown[i - 1].textures[0]; D.tB.value = shown[i - 1].textures[1]; this.pass('halve', shown[i]); }
    r.setRenderTarget(null);
    shown.forEach((t, i) => {
      const s = t.width;
      for (let q = 0; q < 2; q++) for (let k = 0; k < 4; k++) {
        box.min.set(0, k * s); box.max.set(s, k * s + s); at.set(0, 0, base + q * 4 + k);
        r.copyTextureToTexture(t.textures[q], surfaces.tTk.value, box, at, 0, first + i);
      }
    });
  }
}
