import * as THREE from 'three';
import { RAIN } from '../render/quality.js';
import { ORDER } from '../render/order.js';
import { Lightning } from './lightning.js';

export const LEVELS = {
  fair: { s: 0, rain: 0, pour: 0, fury: 0, wind: 1, last: [240, 480], next: [['cloudy', 1]] },
  cloudy: { s: 0.56, rain: 0, pour: 0, fury: 0, wind: 1.3, last: [60, 130], next: [['fair', 0.3], ['drizzle', 0.35], ['rain', 0.35]] },
  drizzle: { s: 0.88, rain: 0.3, pour: 0, fury: 0, wind: 1.1, last: [60, 120], next: [['rain', 0.45], ['cloudy', 0.55]] },
  rain: { s: 1, rain: 1, pour: 0, fury: 0.1, wind: 1.6, last: [80, 160], next: [['downpour', 0.35], ['drizzle', 0.25], ['cloudy', 0.4]] },
  downpour: { s: 1, rain: 1, pour: 0.75, fury: 0.42, wind: 2.2, last: [50, 100], next: [['storm', 0.45], ['rain', 0.55]] },
  storm: { s: 1, rain: 1, pour: 1, fury: 1, wind: 3.4, last: [70, 140], next: [['downpour', 0.35], ['rain', 0.45], ['cloudy', 0.2]] },
};
const ease = (a, b, step) => (a < b ? Math.min(b, a + step) : Math.max(b, a - step));

const GROUND_GLSL = `
uniform highp sampler2D tHeight;
uniform vec4 uMap;
float wHgt(ivec2 g) { g = clamp(g, ivec2(0), ivec2(int(uMap.z) - 1)); return texelFetch(tHeight, ivec2(g.y, g.x), 0).r; }
float wGround(vec2 xz) {
  vec2 f = (xz + uMap.x) / uMap.y;
  ivec2 i = ivec2(floor(f)); vec2 t = f - vec2(i);
  float h00 = wHgt(i), h10 = wHgt(i + ivec2(1, 0)), h01 = wHgt(i + ivec2(0, 1)), h11 = wHgt(i + ivec2(1, 1));
  return t.x + t.y <= 1.0 ? h00 + (h10 - h00) * t.x + (h01 - h00) * t.y : h11 + (h01 - h11) * (1.0 - t.x) + (h10 - h11) * (1.0 - t.y);
}
vec2 wWrap(vec2 seed, float B) { return mod(seed * B - uCam.xz + 0.5 * B, B) - 0.5 * B + uCam.xz; }
`;

const RAIN_VERT = `
uniform float uTime, uBox, uTop, uHalfH, uPour;
uniform vec3 uCam, uCar;
uniform vec2 uWind;
${GROUND_GLSL}
attribute vec4 aSeed;
attribute vec2 aCorner;
varying float vA;
varying vec2 vC;
void main() {
  float FALL = 9.0;
  vec3 vel = vec3(uWind.x, -FALL, uWind.y);
  float tf = fract(aSeed.w + uTime * FALL / uTop) * uTop / FALL;
  vec2 xz = wWrap(aSeed.xz, uBox);
  vec3 p = vec3(xz.x, uCam.y + uTop * 0.62, xz.y) + vel * tf;
  vec3 a = normalize(vel);
  float len = (0.45 + aSeed.y * 0.35) * (1.0 + 0.5 * uPour);
  vec3 c = p - a * len * (1.0 - aCorner.y);
  vec3 rel = c - uCam;
  float dist = length(rel);
  vec3 side = normalize(cross(a, rel));
  float px = dist / (projectionMatrix[1][1] * uHalfH);
  float thick = 0.005 * (1.0 + 0.7 * uPour), w = max(thick, px * 0.8);
  c += side * aCorner.x * w;
  vA = min(1.0, thick / w) * smoothstep(0.5 * uBox, 0.3 * uBox, length(rel.xz)) * smoothstep(1.0, 3.5, dist);
  vA *= 1.0 - 0.55 * uPour * (0.5 + 0.5 * sin(dot(p.xz, normalize(uWind + 1e-4)) * 0.16 - uTime * 3.1 + 1.3 * sin(p.z * 0.11 + uTime * 0.7)));
  vA *= step(wGround(p.xz), p.y) * (1.0 - step(length(p.xz - uCar.xz), 2.7) * step(p.y, uCar.y + 2.3));
  vC = aCorner;
  gl_Position = projectionMatrix * viewMatrix * vec4(c, 1.0);
  if (vA < 0.003) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
}`;
const RAIN_FRAG = `
uniform vec3 uCol;
uniform float uAmount;
varying float vA;
varying vec2 vC;
void main() {
  float a = vA * uAmount * (1.0 - vC.x * vC.x) * smoothstep(0.0, 0.5, vC.y) * smoothstep(1.0, 0.8, vC.y) * 0.17;
  gl_FragColor = vec4(uCol * a, a);
}`;

const SPLASH_VERT = `
uniform float uTime, uBox, uHalfH;
uniform vec3 uCam, uCar;
${GROUND_GLSL}
attribute vec4 aSeed;
varying float vA;
varying float vT;
float h1(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  const float LIFE = 0.32;
  float cyc = uTime / LIFE + aSeed.w * 17.0;
  float k = floor(cyc);
  vT = cyc - k;
  vec2 xz = wWrap(fract(aSeed.xz + vec2(h1(k * 1.7 + aSeed.x * 91.0), h1(k * 2.3 + aSeed.z * 57.0))), uBox);
  vec3 p = vec3(xz.x, wGround(xz) + 0.04, xz.y);
  vec3 rel = p - uCam;
  float dist = length(rel);
  vA = smoothstep(0.5 * uBox, 0.25 * uBox, length(rel.xz)) * smoothstep(0.8, 2.0, dist) * (1.0 - step(length(p.xz - uCar.xz), 2.4));
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.5, (0.03 + 0.1 * vT) * projectionMatrix[1][1] * uHalfH / max(0.3, -mv.z));
  if (vA < 0.003) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
}`;
const SPLASH_FRAG = `
uniform vec3 uCol;
uniform float uAmount;
varying float vA;
varying float vT;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  d.y *= 2.6;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float ring = smoothstep(0.35, 0.0, abs(r - mix(0.3, 0.9, vT)));
  float a = vA * uAmount * ring * (1.0 - vT) * 0.15;
  gl_FragColor = vec4(uCol * a, a);
}`;

function seeds(n, rnd) {
  const a = new Float32Array(n * 4);
  for (let i = 0; i < a.length; i++) a[i] = rnd();
  return a;
}

export class Weather {
  constructor({ env, terrainView, water, dust }) {
    this.env = env;
    this.dust = dust;
    this.terrainView = terrainView;
    this.water = water;
    this.now = 'fair';
    this.shifts = true;
    this.quick = false;
    this.goal = LEVELS.fair;
    this.s = 0;
    this.rain = this.pour = this.fury = 0;
    this.wind = 1; this.gust = 0; this.sway = 0;
    this.air = new THREE.Vector3();
    this.wet = 0;
    this.recent = 0;
    this.bow = 0;
    this.left = 240 + Math.random() * 240;
    this.density = 1;
    this.time = 0;
    let seed = 12345;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

    const TU = terrainView.uniforms;
    this.shared = {
      tHeight: TU.tHeight, uMap: TU.uMap,
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uCar: { value: new THREE.Vector3(0, -1e4, 0) },
      uWind: { value: new THREE.Vector2(1.6, 0.9) }, uHalfH: { value: 500 }, uPour: { value: 0 }, uCol: { value: new THREE.Vector3(0.5, 0.5, 0.5) }, uAmount: { value: 0 },
    };
    this.group = new THREE.Group();
    this.group.name = 'weather';
    this.group.visible = false;

    this.maxDrops = 22000;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    g.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, 0, 1, 0, 1, 1, -1, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds(this.maxDrops, rnd), 4));
    g.instanceCount = 0;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const blend = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
    this.drops = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, side: THREE.DoubleSide, ...blend,
      uniforms: { ...this.shared, uBox: { value: 36 }, uTop: { value: 22 } },
    }));
    this.drops.frustumCulled = false; this.drops.renderOrder = ORDER.rain;
    this.group.add(this.drops);

    this.maxSplash = 3600;
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('aSeed', new THREE.BufferAttribute(seeds(this.maxSplash, rnd), 4));
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.maxSplash * 3), 3));
    sg.setDrawRange(0, 0);
    sg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.splashes = new THREE.Points(sg, new THREE.ShaderMaterial({
      vertexShader: SPLASH_VERT, fragmentShader: SPLASH_FRAG, ...blend,
      uniforms: { ...this.shared, uBox: { value: 22 } },
    }));
    this.splashes.frustumCulled = false; this.splashes.renderOrder = ORDER.rain;
    this.group.add(this.splashes);
    this.lightning = new Lightning(terrainView.heightAt ?? (() => 0), this.shared.uHalfH);
    env.weather = this;
  }

  get flash() { return this.lightning.flash; }

  pick(id, { quick = true, now = false } = {}) {
    if (!LEVELS[id]) return;
    this.now = id; this.goal = LEVELS[id]; this.quick = quick; this.frozen = false;
    const [a, b] = this.goal.last;
    this.left = a + Math.random() * (b - a);
    if (quick) this.env.clouds.rush = 1;
    if (now) { const { s, rain, pour, fury, wind } = this.goal; Object.assign(this, { s, rain, pour, fury, wind }); this.wet = Math.max(this.wet, Math.min(1, rain * 1.4)); this.recent = rain; this.env.dirty = true; }
  }
  configure(q) { this.density = RAIN[q.rain] ?? 1; }
  setViewport(heightPx) { this.shared.uHalfH.value = heightPx / 2; }
  set({ s = this.s, wet = this.wet, bow = this.bow, recent, rain = rainOf(s), pour = 0, fury = 0, wind = 1 } = {}) {
    Object.assign(this, { s, wet, bow, rain, pour, fury, wind });
    this.recent = recent ?? bow;
    this.frozen = true;
    this.env.dirty = true;
  }

  schedule(dt) {
    if (!this.shifts || (this.left -= dt) > 0) return;
    let r = Math.random();
    for (const [id, p] of this.goal.next) if ((r -= p) <= 0) { this.pick(id, { quick: false }); return; }
    this.pick(this.goal.next[0][0], { quick: false });
  }

  blow(dt) {
    const w = this.wind, t = this.time, gale = Math.max(0, w - 1.4);
    this.sway += dt * (0.8 + 0.2 * w);
    this.gust = 0.62 + 0.38 * Math.sin(t * 0.41) * Math.sin(t * 0.17 + 1.1) + (0.24 * Math.sin(t * 1.3 + 2 * Math.sin(t * 0.23)) + 0.14 * Math.sin(t * 2.9)) * Math.min(1, gale);
    this.air.set(0.8, 0, 0.6).multiplyScalar(5.6 * w * this.gust);
    if (this.leaves) this.leaves.z = w * (1 + 0.35 * (this.gust - 0.62) * Math.min(1, w - 0.6));
    this.shared.uWind.value.set(1.6 + 3.1 * gale * this.gust, 0.9 + 2.3 * gale * this.gust);
  }

  update(dt, camera, focus) {
    this.time += dt;
    if (!this.frozen) {
      this.schedule(dt);
      const G = this.goal, q = this.quick, roof = THREE.MathUtils.smoothstep(this.s, 0.5, 0.8);
      this.s = ease(this.s, this.rain > 0.25 && G.s < 0.6 ? Math.max(G.s, 0.6) : G.s, dt / (q ? 5 : 50));
      const wet = G.rain * roof;
      this.rain = ease(this.rain, wet, dt / (q ? (wet < this.rain ? 1.6 : 2.6) : 22));
      this.pour = ease(this.pour, G.pour * roof, dt / (q ? 2.6 : 20));
      this.fury = ease(this.fury, G.fury * roof, dt / (q ? 5 : 30));
      this.wind = ease(this.wind, G.wind, dt * (q ? 0.6 : 0.12));
      this.wet = Math.min(1, Math.max(0, this.wet + dt * (this.rain / 40 + this.pour / 18 - (1 - Math.min(1, this.rain * 2)) * (1 - 0.7 * this.s) / 200)));
      this.recent = Math.max(this.recent - dt / 200, this.rain);
      this.bow = this.recent * (1 - this.rain) ** 2 * (1 - THREE.MathUtils.smoothstep(this.s, 0.35, 0.85));
    }
    this.blow(dt);
    this.lightning.update(dt, camera, this.fury);
    const e = this.env;
    if (Math.abs(this.s - (e.appliedWeather?.s ?? -1)) > 0.004 || Math.abs(this.fury - (e.appliedWeather?.fury ?? -1)) > 0.006 || Math.abs(this.pour - (e.appliedWeather?.pour ?? -1)) > 0.01 || Math.abs(this.bow - (e.appliedWeather?.bow ?? -1)) > 0.004) { e.soften?.(); e.dirty = true; }

    this.terrainView.uniforms.uWet.value = this.wet * 0.85;
    this.terrainView.uniforms.uRainT.value.set(this.time % 4096, this.rain);
    const h = e.hour, ss = THREE.MathUtils.smoothstep;
    this.terrainView.uniforms.uDew.value = Math.max(ss(h, 4.8, 6.3) * (1 - ss(h, 8.5, 10.5)), this.wet * (1 - this.rain) * 0.7);
    if (this.dust) this.dust.wet = this.wet;
    if (this.water?.setRain) this.water.setRain(this.rain);

    const amount = this.rain;
    this.group.visible = amount > 0.002 || this.lightning.live.length > 0;
    if (!this.group.visible) return;
    const u = this.shared;
    u.uTime.value = this.time;
    u.uCam.value.copy(camera.position);
    if (focus) u.uCar.value.copy(focus); else u.uCar.value.set(0, -1e4, 0);
    u.uAmount.value = Math.min(1, amount * 1.6) * (1 + 0.7 * this.pour + 2.5 * this.lightning.flash);
    u.uPour.value = this.pour;
    const amb = e.sky.uniforms.uCloudAmb.value;
    const sc = e.sun.color, si = e.sun.intensity * e.sunVis * 0.04;
    u.uCol.value.set(amb.x * 0.9 + sc.r * si, amb.y * 0.9 + sc.g * si, amb.z * 0.9 + sc.b * si);
    this.drops.geometry.instanceCount = Math.round(this.maxDrops * this.density * Math.min(1, amount * 0.6 + 0.4 * this.pour));
    this.splashes.geometry.setDrawRange(0, Math.round(this.maxSplash * this.density * (0.5 * amount + 0.5 * this.pour)));
  }
}

const rainOf = s => THREE.MathUtils.smoothstep(s, 0.72, 0.96);
