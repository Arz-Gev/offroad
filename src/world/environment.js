import * as THREE from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import { Sky } from './sky.js';
import { scatter, transmittance } from './atmosphere.js';
import { ATMO, setVec4 } from '../render/shaderPatches.js';
import { CascadedSunShadow, installCascadeShadowChunks } from '../render/cascadeShadow.js';
import { Clouds, CLOUD } from './clouds.js';
import { VolumetricFog } from '../render/volumetricFog.js';
import { SKYLINE, updateSkyline, tickSkyline, skylineAt, skylineArea, skylineRound } from '../render/skyline.js';
import { GI } from '../render/gi.js';

export const QUICK_HOURS = { day: 13, dusk: 19, night: 23 };
export const QUICK_ORDER = ['day', 'dusk', 'night'];
const ANIM_TIME = 2.5;
const FLOW_STEP = 0.004;
const DULL = [0.98, 1, 1.03];
const veiled = (s) => s * s * (3 - 2 * s);
const grey = (v, tint, k) => { const l = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; return v.map((x, i) => x + (l * tint[i] - x) * k); };
const MOON_TINT = [0.62, 0.74, 1.0];

const DAY = {
  sunE: 4.4, moonE: 0, skyScale: 2.4, nightBase: [0, 0, 0],
  cover: 0.42, cloudAlpha: 0.95, stars: 0, fogD: 0.00012, fogFall: 0.008, haze: 0.00003, vista: 0.00004, fogMax: 1, env: 1, glow: 0.35, shafts: 0.03,
  exposure: 1.5, auto: 1, key: 0.265, minEx: 1.32, maxEx: 3.1, meter: 1, bloom: 0.04, bloomThr: 1.6, mist: 0.1, vmist: 0, vfog: 0.00018,
  sat: 0.94, contrast: 1.36, vignette: 0.16, tint: [1.0, 1.0, 1.0], lift: [0, 0, 0],
  fill: 0.13, fillCol: [0.55, 0.62, 1.0],
};
const DUSK = {
  sunE: 6.2, moonE: 0, skyScale: 2.3, nightBase: [0.0004, 0.0006, 0.0012],
  cover: 0.5, cloudAlpha: 1.0, stars: 0.08, fogD: 0.00022, fogFall: 0.012, haze: 0.00005, vista: 0.00006, fogMax: 1, env: 1.0, glow: 0.6, shafts: 0.08,
  exposure: 3.0, auto: 1, key: 0.245, minEx: 1.7, maxEx: 5.5, meter: 1, bloom: 0.05, bloomThr: 1.4, mist: 0.12, vmist: 0.0006, vfog: 0.0008,
  sat: 0.96, contrast: 1.36, vignette: 0.18, tint: [0.97, 1.0, 1.03], lift: [0, 0, 0],
  fill: 0.34, fillCol: [0.55, 0.6, 1.0],
};
const NIGHT = {
  sunE: 5.0, moonE: 0.22, skyScale: 2.4, nightBase: [0.0011, 0.0016, 0.003],
  cover: 0.32, cloudAlpha: 0.75, stars: 1, fogD: 0.0004, fogFall: 0.014, haze: 0.00005, vista: 0.0001, fogMax: 1, env: 1.0, glow: 0.3, shafts: 0,
  exposure: 3.6, auto: 1, key: 0.155, minEx: 1.9, maxEx: 7.2, meter: 0, bloom: 0.05, bloomThr: 1.4, mist: 0.12, vmist: 0.0015, vfog: 0.0009,
  sat: 0.92, contrast: 1.31, vignette: 0.2, tint: [0.94, 0.98, 1.08], lift: [0, 0, 0],
  fill: 0.01, fillCol: [0.4, 0.5, 1.0],
};

const SOUTH = 155.7;
const SUN_ARC = { lat: 55, dec: 8, transit: 13.5, south: SOUTH };
const MOON_ARC = { lat: 55, dec: 28, transit: 27.2, south: SOUTH };
const RAD = Math.PI / 180;
function arcPos(a, hour) {
  const sl = Math.sin(a.lat * RAD), cl = Math.cos(a.lat * RAD), sd = Math.sin(a.dec * RAD), cd = Math.cos(a.dec * RAD);
  const H = (hour - a.transit) * 15 * RAD;
  const elev = Math.asin(sl * sd + cl * cd * Math.cos(H)) / RAD;
  const A = Math.atan2(Math.sin(H) * cd, Math.cos(H) * sl * cd - sd * cl) / RAD;
  return [elev, a.south + A];
}
const wrapDeg = a => ((a + 540) % 360 + 360) % 360 - 180;
const wrapHour = h => ((h % 24) + 24) % 24;

const KEYS = [
  { h: 1.5, ...NIGHT, nightBase: [0.0009, 0.0013, 0.0025], cover: 0.3, vmist: 0.0025 },
  { h: 6, ...NIGHT, moonE: 0.14, nightBase: [0.0008, 0.0012, 0.0024], cover: 0.36, cloudAlpha: 0.82, stars: 0.5,
    exposure: 5, key: 0.17, maxEx: 13, sat: 0.95, tint: [0.96, 0.99, 1.05], fill: 0.02, vmist: 0.004, vfog: 0.0016 },
  { h: 7.5, ...DUSK, fogD: 0.0003, pin: [4.5, 2 * SOUTH - 250], fill: 0.3, vmist: 0.0025, vfog: 0.0012 },
  { h: 10, ...DAY, cover: 0.46, exposure: 1.55, minEx: 1.36, maxEx: 3.2, fill: 0.14, shafts: 0.05, vmist: 0.0003, vfog: 0.0004 },
  { h: 13, ...DAY, pin: [40, 145] },
  { h: 18.25, ...DAY, sunE: 4.8, skyScale: 2.5, cover: 0.48, cloudAlpha: 0.98, fogD: 0.00016, haze: 0.00004,
    nightBase: [0.0001, 0.00015, 0.0003], exposure: 1.9, minEx: 1.6, maxEx: 3.5, key: 0.29, bloomThr: 1.5, glow: 0.5, shafts: 0.07,
    tint: [0.98, 1.0, 1.02], fill: 0.24, fillCol: [0.55, 0.6, 1.0], vmist: 0.0002, vfog: 0.0005 },
  { h: 19.5, ...DUSK, pin: [4.5, 250] },
  { h: 20.5, ...NIGHT, moonE: 0.18, nightBase: [0.0007, 0.001, 0.002], cover: 0.4, cloudAlpha: 0.88, stars: 0.4,
    exposure: 5, key: 0.17, maxEx: 13, sat: 0.97, tint: [0.96, 0.99, 1.05], fill: 0.05, fillCol: [0.45, 0.5, 1.0] },
  { h: 23, ...NIGHT, pin: [-16, 250] },
];
for (const k of KEYS) {
  const [e, a] = arcPos(SUN_ARC, k.h);
  k.sunDE = k.pin ? k.pin[0] - e : 0;
  k.sunDA = k.pin ? wrapDeg(k.pin[1] - a) : 0;
}

const FOG_AMOUNT = { off: 0, light: 0.45, normal: 0.8, thick: 1.4 };

const SCALARS = ['sunE', 'moonE', 'skyScale', 'cover', 'cloudAlpha', 'stars', 'fogD', 'fogFall', 'haze', 'vista', 'fogMax', 'env',
  'exposure', 'auto', 'key', 'minEx', 'maxEx', 'meter', 'bloom', 'bloomThr', 'mist', 'vmist', 'vfog', 'sat', 'contrast', 'vignette', 'glow', 'fill', 'shafts', 'sunDE', 'sunDA'];
const VECS = ['nightBase', 'tint', 'lift', 'fillCol'];
const CURVE_SRC = [...SCALARS.map(k => [k, key => key[k]]), ...VECS.flatMap(k => [0, 1, 2].map(i => [k + i, key => key[k][i]]))];
const NK = KEYS.length;
const SEG = KEYS.map((k, i) => (i === NK - 1 ? KEYS[0].h + 24 : KEYS[i + 1].h) - k.h);
const CURVES = Object.fromEntries(CURVE_SRC.map(([name, get]) => {
  const y = KEYS.map(get);
  const d = y.map((v, i) => (y[(i + 1) % NK] - v) / SEG[i]);
  const m = y.map((_, i) => {
    const p = (i + NK - 1) % NK;
    if (d[p] * d[i] <= 0) return 0;
    const w1 = 2 * SEG[i] + SEG[p], w2 = SEG[i] + 2 * SEG[p];
    return (w1 + w2) / (w1 / d[p] + w2 / d[i]);
  });
  return [name, { y, m }];
}));
function keySegment(hour) {
  let i = NK - 1;
  for (let j = 0; j < NK; j++) if (KEYS[j].h <= hour) i = j;
  const h = hour < KEYS[0].h ? hour + 24 : hour;
  return [i, (h - KEYS[i].h) / SEG[i]];
}
function hermite(c, i, t) {
  const j = (i + 1) % NK, h = SEG[i], t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * c.y[i] + (t3 - 2 * t2 + t) * h * c.m[i] + (-2 * t3 + 3 * t2) * c.y[j] + (t3 - t2) * h * c.m[j];
}

const _origin = new THREE.Vector3();
const dirFrom = (elev, azim, out = new THREE.Vector3()) => out.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elev), THREE.MathUtils.degToRad(azim));
const sstep = THREE.MathUtils.smoothstep;
const lowDir = d => [d[0], Math.max(d[1], -0.006), d[2]];

const SKY_RINGS = [[0, 14], [14, 32], [32, 54], [54, 90]].map(([a, b]) => [(a + b) / 2 * RAD, (Math.sin(b * RAD) ** 2 - Math.sin(a * RAD) ** 2) / 2]);
const LOW_FILL = [0.15, 0.6], CLOUD_AT = 2600, CLOUD_FILL = 0.14, SHADE_AIR = 0.2;
const SKY_AZ = [[0, 1], [60, 2], [120, 2], [180, 1]].map(([a, w]) => [a * RAD, w * Math.PI / 3]);

const NIGHT_ON = 0.7, NIGHT_OFF = 0.45;
export const PROBE = 256;

export class Environment {
  constructor(renderer, scene, pipeline) {
    this.renderer = renderer;
    this.scene = scene;
    this.pipeline = pipeline;
    this.sky = new Sky(renderer);
    scene.add(this.sky.dome);
    this.clouds = new Clouds(renderer, this.sky);
    this.clouds.enabled = false;
    if (pipeline) pipeline.clouds = this.clouds;
    this.fog = new VolumetricFog(renderer, this.clouds.noise.texture);
    this.fogAmount = FOG_AMOUNT.normal; this.fogQ = null;
    if (pipeline) pipeline.fog = this.fog;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.envJob = null;
    this.slicedProbe = true;

    this.sun = new SunLight(0xffffff, 3);
    this.sun.castShadow = true;
    if (installCascadeShadowChunks()) {
      this.sun.shadow = new CascadedSunShadow();
      this.sun.shadow.attach(renderer);
      this.sun.shadow.bias = 1.0;
      this.sun.shadow.normalBias = 1.5;
    } else {
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.05;
      this.sun.shadow.radius = 1.6;
    }
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.far = 170;
    this.sun.shadow.camera.near = 20;
    scene.add(this.sun);
    this.fog.sun = this.sun;
    this.hemi = new THREE.HemisphereLight(0x000000, 0x000000, 1);
    scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(0xc3d3e3, 0.002);

    this.hour = QUICK_HOURS.day;
    this.targetHour = this.hour;
    this.anim = null;
    this.dirty = true;
    this.soft = false;
    this.appliedHour = this.hour;
    this.traced = false;
    this.weather = null;
    this.appliedWeather = { s: -1, bow: -1 };
    this.cur = Object.fromEntries(VECS.map(k => [k, [0, 0, 0]]));
    this.flowLook = Object.fromEntries(VECS.map(k => [k, [0, 0, 0]]));
    this.darkness = 0;
    this.night = false;
    this.onNightChange = null;
    this.sunDir = new THREE.Vector3();
    this.moonDir = new THREE.Vector3();
    this.lightDir = new THREE.Vector3(0, 1, 0);
    this.sunVis = 1; this.sunCam = 1; this.sunArea = 1; this.appliedArea = 1;
    this.focus = new THREE.Vector3(); this.camPos = new THREE.Vector3(0, 2, 0);
    this.shaftBase = new THREE.Vector3();
    this.horizon = { at: new THREE.Vector3(1e9, 0, 0), land: -1, next: new Float32Array(32) };
    this.envDirty = true;
    this.cloudsDue = false;
    this.envTimer = 0;
    this.shadowScale = 1;
    this.flush();
  }

  get active() { return !!this.anim || this.dirty || this.envDirty || !!this.envJob; }
  get hourText() { const m = Math.round(this.hour * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }

  setHour(h, { instant = false } = {}) {
    h = wrapHour(+h);
    if (!Number.isFinite(h)) return;
    this.targetHour = h;
    this.soft = false;
    this.lightJump = true;
    if (instant || h === this.hour) { if (Math.abs(wrapHour(h - this.hour + 12) - 12) > 0.2) this.clouds.rush = 1; this.hour = h; this.anim = null; }
    else this.anim = { from: this.hour, dist: wrapHour(h - this.hour), t: 0 };
    this.dirty = true;
  }
  setCloudQuality(q) {
    const on = !!q;
    if (q) { this.clouds.scale = q.scale; this.clouds.steps = q.steps; this.clouds.reset = true; }
    if (on !== this.clouds.enabled) { this.clouds.enabled = on; this.dirty = true; }
  }

  setFogQuality(q) {
    this.fogQ = q;
    this.fog.enabled = !!q && this.fogAmount > 0;
    if (q) { this.fog.scale = q.scale; this.fog.steps = q.steps; this.fog.reset = true; }
  }

  setFogAmount(name) {
    this.fogAmount = FOG_AMOUNT[name] ?? FOG_AMOUNT.normal;
    this.fog.enabled = !!this.fogQ && this.fogAmount > 0;
    this.fog.reset = true;
    this.dirty = true;
  }

  soften() { if (!this.dirty) this.soft = true; }

  flush() { this.dirty = false; this.apply(); }

  nightAt(hour) { const [i, t] = keySegment(hour); return 1 - sstep(arcPos(SUN_ARC, hour)[0] + hermite(CURVES.sunDE, i, t), -10, 4.5) > NIGHT_ON; }

  evalLook(hour, c = this.cur) {
    const [i, t] = keySegment(hour);
    for (const k of SCALARS) c[k] = hermite(CURVES[k], i, t);
    for (const k of VECS) for (let j = 0; j < 3; j++) c[k][j] = hermite(CURVES[k + j], i, t);
    c.auto = Math.min(1, Math.max(0, c.auto));
    const [se, sa] = arcPos(SUN_ARC, hour);
    c.sunElev = se + c.sunDE; c.sunAzim = sa + c.sunDA;
    [c.moonElev, c.moonAzim] = arcPos(MOON_ARC, hour);
    this.weatherLook(c);
    return c;
  }

  weatherLook(c) {
    const s = this.weather?.s ?? 0;
    c.storm = s; c.fury = this.weather?.fury ?? 0;
    const pour = this.weather?.pour ?? 0, f = c.fury;
    c.sunDim = 0.8 * s * s * (3 - 2 * s);
    if (s <= 0) return;
    const k = s * s * (3 - 2 * s);
    c.cover = c.cover + (0.97 - c.cover) * k;
    c.cloudAlpha = c.cloudAlpha + (1 - c.cloudAlpha) * k;
    c.fogD *= 1 + 2.2 * k; c.haze *= 1 + 7 * k; c.vista *= 1 + 4 * k;
    c.exposure *= 1 + 0.3 * k; c.minEx *= 1 + 0.3 * k; c.maxEx *= 1 + 0.3 * k;
    if (c.meter > 0.5) { c.key *= 1 - (this.traced ? 0.16 : 0.28) * k; c.maxEx += (c.minEx - c.maxEx) * 0.5 * k; }
    c.sat += (0.9 - c.sat) * k; c.contrast += (1.24 - c.contrast) * k;
    c.mist += 0.15 * k; c.vfog *= 1 + 1.5 * k; c.glow *= 1 - 0.85 * k; c.shafts *= 1 - k; c.stars *= 1 - k;
    c.fill += 0.1 * k;
    c.sunDim += (0.97 - c.sunDim) * f * 0.8;
    c.fogD *= 1 + 2.4 * pour; c.vfog *= 1 + 2.6 * pour; c.haze *= 1 + 0.9 * pour; c.vista *= 1 + 2.2 * pour;
    if (c.meter > 0.5) { c.key *= 1 - 0.24 * f; c.maxEx *= 1 - 0.18 * f; c.minEx *= 1 - 0.18 * f; }
    c.sat -= 0.08 * f; c.contrast += 0.05 * f;
    for (let i = 0; i < 3; i++) c.tint[i] *= 1 + ([-0.045, 0.012, 0.018][i]) * f;
  }

  apply() {
    const c = this.evalLook(this.hour);
    this.appliedHour = this.hour;
    this.appliedWeather.s = c.storm; this.appliedWeather.fury = c.fury; this.appliedWeather.pour = this.weather?.pour ?? 0; this.appliedWeather.bow = this.weather?.bow ?? 0;
    this.darkness = 1 - sstep(c.sunElev, -10, 4.5);
    const night = this.night ? this.darkness > NIGHT_OFF : this.darkness > NIGHT_ON;
    const flipped = night !== this.night;
    this.night = night;
    const { sd, md, sunUp, moonUp, Ts, Tm, sunRGB, moonTint } = this.applyLight(c);

    const sky = this.sky, S = c.skyScale;
    const sunE = new THREE.Vector3(c.sunE * S, c.sunE * S, c.sunE * S);
    const moonE = new THREE.Vector3(c.moonE * S * moonTint[0] * 0.5, c.moonE * S * moonTint[1] * 0.5, c.moonE * S * moonTint[2] * 0.5);
    const nb = new THREE.Vector3(...c.nightBase);
    sky.updateLUT(this.sunDir, sunE, this.moonDir, moonE, nb);
    const su = sky.uniforms;
    su.uMoonDisc.value.set(0.9, 0.93, 1.0).multiplyScalar(c.moonE * 1.2 * sstep(c.moonElev, -1, 2) * (1 - c.storm) ** 2);
    su.uStars.value = c.stars;
    su.uCover.value = c.cover;
    su.uCloudAlpha.value = this.clouds.enabled ? 0 : c.cloudAlpha;

    const parts = [];
    const wTwi = sstep(c.sunElev, -14, -2);
    if (wTwi > 0) parts.push({ L: sd, lE: c.sunE * S, tint: [1, 1, 1], w: wTwi });
    if (c.moonE * moonUp > 1e-6) parts.push({ L: md, lE: c.moonE * S * 0.5, tint: moonTint, w: moonUp });
    const side = [0, 0, 0], away = [0, 0, 0], toward = [0, 0, 0], zen = [0, 0, 0], Lf = new THREE.Vector3();
    for (const { L, lE, tint, w } of parts) {
      const az = Math.atan2(L[0], L[2]);
      const hz = (da, el = 0.03) => { const q = az + da; return [Math.cos(el) * Math.sin(q), Math.sin(el), Math.cos(el) * Math.cos(q)]; };
      const col = da => scatter(hz(da), L, 16).map((v, i) => v * lE * tint[i] * w);
      const sd_ = col(Math.PI / 2), aw = col(Math.PI), tw = col(0), zn = scatter([0, 1, 0], L, 12);
      for (let i = 0; i < 3; i++) { side[i] += sd_[i]; away[i] += aw[i]; toward[i] += tw[i]; zen[i] += zn[i] * lE * tint[i] * w; }
      Lf.x += L[0] * Math.max(...sd_); Lf.y += L[1] * Math.max(...sd_); Lf.z += L[2] * Math.max(...sd_);
    }
    for (let i = 0; i < 3; i++) { side[i] += c.nightBase[i] * 0.9; away[i] += c.nightBase[i] * 0.9; toward[i] += c.nightBase[i] * 0.9; zen[i] += c.nightBase[i]; }
    for (let i = 0; i < 3; i++) toward[i] = Math.min(toward[i], side[i] * 2.2 + 1e-4);
    if (Lf.lengthSq() < 1e-18) Lf.copy(this.sunDir); else Lf.normalize();
    if (c.storm > 0) {
      for (const v of [side, away, toward, zen]) {
        const l = 0.3 * v[0] + 0.55 * v[1] + 0.15 * v[2];
        for (let i = 0; i < 3; i++) v[i] += (l * [0.36, 0.39, 0.43][i] - v[i]) * 0.85 * c.storm;
      }
      for (const v of [away, toward]) for (let i = 0; i < 3; i++) v[i] += (side[i] - v[i]) * 0.9 * c.storm;
    }
    const gloom = 1 - 0.6 * c.fury;
    if (c.fury > 0) for (const v of [side, away, toward, zen]) for (let i = 0; i < 3; i++) v[i] *= gloom * [0.96, 1, 1.02][i];
    const skyE = [0, 0, 0];
    for (const { L, lE, tint, w } of parts) {
      const az = Math.atan2(L[0], L[2]);
      for (const [el, wEl] of SKY_RINGS) for (const [da, wAz] of SKY_AZ) {
        const q = az + da, ce = Math.cos(el), s = scatter([ce * Math.sin(q), Math.sin(el), ce * Math.cos(q)], L, 8);
        for (let i = 0; i < 3; i++) skyE[i] += s[i] * lE * tint[i] * w * wEl * wAz;
      }
    }
    for (let i = 0; i < 3; i++) {
      skyE[i] += c.nightBase[i] * Math.PI * 0.8;
      if (c.storm > 0) skyE[i] += ((zen[i] * 0.8 + side[i] * 0.9) * Math.PI * 1.1 - skyE[i]) * c.storm;
    }
    const Cs = transmittance(sd, CLOUD_AT), Cm = transmittance(md, CLOUD_AT), cl = Cs.map((v, i) => 0.58 * (v * c.sunE + Cm[i] * c.moonE * moonTint[i])), lit = c.storm > 0 ? grey(cl, DULL, veiled(c.storm)) : cl;
    if (this.clouds.enabled) for (let i = 0; i < 3; i++) skyE[i] += lit[i] * CLOUD_FILL * (1 - c.storm);
    GI.sky.x = skyE[0]; GI.sky.y = skyE[1]; GI.sky.z = skyE[2];
    const area = this.appliedArea = GI.sun.w = this.sunArea;
    const bk = 1 / (Math.PI * Math.max(c.env, 1e-3));
    su.uBounce.value.set(GI.ground.x * (GI.sun.x * area + skyE[0]) * bk, GI.ground.y * (GI.sun.y * area + skyE[1]) * bk, GI.ground.z * (GI.sun.z * area + skyE[2]) * bk);
    const lowDay = LOW_FILL[0] + (LOW_FILL[1] - LOW_FILL[0]) * Math.max(1 - sstep(c.sunElev, 6, 26), c.storm);
    su.uLowFill.value = lowDay * (0.2 + 0.8 * area) * (1 - this.darkness) + 0.92 * this.darkness;
    const k = 0.92;
    setVec4(ATMO.atmoSun, Lf.x, Lf.y, Lf.z, c.fogFall);
    const sh = 1 - area, hid = 0.85 * sh * (1 - c.storm), air = (v) => v.map((x, i) => (x + (skyE[i] * SHADE_AIR - x) * hid) * k);
    setVec4(ATMO.atmoAway, ...air(away), 0);
    setVec4(ATMO.atmoSide, ...air(side), c.haze);
    setVec4(ATMO.atmoToward, ...air(toward), c.fogMax);
    const gk = c.glow * sunUp * 0.004 * (0.3 + 0.7 * area);
    setVec4(ATMO.atmoGlow, sunRGB[0] * gk, sunRGB[1] * gk, sunRGB[2] * gk, 0.75);
    setVec4(ATMO.atmoMist, Math.max(0, c.vmist), 0.11, -6, 0);
    ATMO.atmoVista.x = c.vista * 0.45;
    const F = this.fog.params;
    F.density = c.vfog * this.fogAmount; F.falloff = 0.022; F.floor = 0;
    const sl = 0.2126 * side[0] + 0.7152 * side[1] + 0.0722 * side[2];
    F.amb.set(...air(side.map(v => v + (sl - v) * 0.4))).multiplyScalar(0.8);

    this.scene.fog.density = c.fogD;
    this.scene.fog.color.setRGB(side[0], side[1], side[2]);

    su.uCloudLit.value.set(...lit);
    su.uCloudAmb.value.set(zen[0] * 3.2 + side[0] * 0.8, zen[1] * 3.2 + side[1] * 0.8, zen[2] * 3.2 + side[2] * 0.8);
    su.uOvercast.value = c.storm;
    su.uOvercastCol.value.set(zen[0] * 0.8 + side[0] * 0.9, zen[1] * 0.8 + side[1] * 0.9, zen[2] * 0.8 + side[2] * 0.9).multiplyScalar(1.3);
    const cwu = this.clouds.mat.uniforms;
    su.uHazeCol.value.set(side[0] * k, side[1] * k, side[2] * k);
    cwu.uFury.value = c.fury; su.uFury.value = c.fury;
    cwu.uOvercast.value = c.storm; cwu.uOvercastCol.value.copy(su.uOvercastCol.value); cwu.uHazeCol.value.copy(su.uHazeCol.value);
    su.uGround.value.set(side[0] * 0.25 + 0.002, side[1] * 0.25 + 0.002, side[2] * 0.25 + 0.0015);
    su.uSunSize.value = 0.0125 * (1 + (1 - sstep(c.sunElev, 0, 15)) * 0.4);

    const cu = this.clouds.mat.uniforms;
    CLOUD.map.z = c.cover;
    CLOUD.map.w = this.clouds.enabled ? (0.68 + 0.24 * c.storm) * sstep(c.sunElev, -4, 6) : 0;
    cu.uDensity.value = 1 + 0.6 * c.storm;
    cu.uHaze.value = 0.00004 * (1 + 0.5 * (this.weather?.pour ?? 0));
    cu.uLightCol.value.copy(su.uCloudLit.value);
    cu.uAmbTop.value.copy(su.uCloudAmb.value);
    cu.uAmbBot.value.copy(su.uCloudAmb.value).multiplyScalar(0.42).lerp(su.uOvercastCol.value.clone().multiplyScalar(3.4), c.storm);
    this.clouds.picture(cu.uLight.value, su.uCloudLit.value, su.uCloudAmb.value, this.cur.storm, CLOUD.map.z);

    const bounce = (c.sunE * sunUp * Ts[1] + c.moonE * moonUp * Tm[1]) * 0.04 * (0.15 + 0.85 * area);
    this.hemi.groundColor.setRGB(0.36 * bounce, 0.30 * bounce, 0.22 * bounce);
    this.hemi.userData.level = bounce;
    const fill = this.traced ? 0 : c.fill;
    if (this.traced) this.hemi.groundColor.setRGB(0, 0, 0);
    this.hemi.color.setRGB(c.fillCol[0] * fill, c.fillCol[1] * fill, c.fillCol[2] * fill);
    this.calm = null;

    if (this.pipeline) {
      const P = this.pipeline.params;
      const shadeEx = 1 + (this.traced ? 0.8 : 0.25) * sh * (1 - this.darkness);
      const woodEx = this.traced ? 1 + 0.9 * sstep(c.meter, 0.2, 0.8) : 1;
      P.exposure = c.exposure * shadeEx;
      P.auto = c.auto;
      P.autoExposure = c.auto > 0.001;
      P.key = c.key; P.minExposure = c.minEx * shadeEx; P.maxExposure = c.maxEx * shadeEx * woodEx; P.meterMean = Math.min(1, Math.max(0, c.meter));
      P.bloomStrength = c.bloom; P.bloomThreshold = c.bloomThr; P.mist = c.mist; P.mistRef = c.meter > 0.5 ? c.minEx : 1e6;
      P.saturation = c.sat; P.contrast = c.contrast; P.vignette = c.vignette;
      P.night = this.darkness;
      P.tint.setRGB(...c.tint); P.lift.setRGB(...c.lift);
      const bow = (this.weather?.bow ?? 0) * sunUp * this.sunVis * (1 - sstep(c.sunElev, 30, 44));
      P.bow.set(-this.sunDir.x, -this.sunDir.y, -this.sunDir.z, bow);
      P.bowCol.set(sunRGB[0], sunRGB[1], sunRGB[2]).multiplyScalar(0.12 * bow);
      const sunK = this.sun.intensity * Math.max(this.lightDir.y, 0.1) * this.sunVis, sc = this.sun.color;
      P.waterLight.set(sc.r * sunK + zen[0] * Math.PI, sc.g * sunK + zen[1] * Math.PI, sc.b * sunK + zen[2] * Math.PI);
      if (!this.soft) this.pipeline.resetExposure = true;
      this.soft = false;
    }
    this.envDirty = true;
    if (flipped && this.onNightChange) this.onNightChange(night);
  }

  applyLight(c) {
    dirFrom(c.sunElev, c.sunAzim, this.sunDir);
    dirFrom(c.moonElev, c.moonAzim, this.moonDir);
    const sd = this.sunDir.toArray(), md = this.moonDir.toArray();

    const sunUp = sstep(c.sunElev, -2, 1.5);
    const moonUp = sstep(c.moonElev, -1, 3);
    const Ts = transmittance(lowDir(sd)), Tm = transmittance(lowDir(md));
    const moonTint = MOON_TINT;
    const veil = veiled(c.storm), low = 1 - sstep(c.sunElev, 3, 24);
    const sunRGB = grey(Ts.map(v => v * c.sunE), DULL, veil).map(v => v * (1 - 0.75 * veil * low));
    const moonRGB = Tm.map((v, i) => v * c.moonE * moonTint[i]);
    const rgb = sunRGB.map((v, i) => (v * sunUp + moonRGB[i] * moonUp) * (1 - c.sunDim));
    const I = Math.max(rgb[0], rgb[1], rgb[2], 1e-6);
    this.sun.color.setRGB(rgb[0] / I, rgb[1] / I, rgb[2] / I);
    this.sun.intensity = I;
    this.calmSun = null;
    const sy = Math.max(sd[1], 0) * sunUp * (1 - c.sunDim), my = Math.max(md[1], 0) * moonUp * (1 - c.sunDim);
    GI.sun.x = sunRGB[0] * sy + moonRGB[0] * my; GI.sun.y = sunRGB[1] * sy + moonRGB[1] * my; GI.sun.z = sunRGB[2] * sy + moonRGB[2] * my;
    const sideK = 0.2 * (1 - c.sunDim), ss = Math.hypot(sd[0], sd[2]) * sunUp * sideK, ms = Math.hypot(md[0], md[2]) * moonUp * sideK;
    GI.side.x = sunRGB[0] * ss + moonRGB[0] * ms; GI.side.y = sunRGB[1] * ss + moonRGB[1] * ms; GI.side.z = sunRGB[2] * ss + moonRGB[2] * ms;
    const sunW = Math.max(...sunRGB) * sunUp, moonW = Math.max(...moonRGB) * moonUp;
    this.lightDir.set(0, 0, 0).addScaledVector(this.sunDir, sunW).addScaledVector(this.moonDir, moonW);
    if (sunW + moonW > 0) updateSkyline(sunW >= moonW ? this.sunDir : this.moonDir);
    if (this.lightDir.lengthSq() < 1e-12) this.lightDir.copy(this.sunDir); else this.lightDir.normalize();
    if (this.lightDir.y < 0.1) { this.lightDir.y = 0.1; this.lightDir.normalize(); }
    this.sun.position.copy(this.lightDir);
    const lh = Math.hypot(this.lightDir.x, this.lightDir.z) || 1;
    GI.dir.x = this.lightDir.x / lh; GI.dir.z = this.lightDir.z / lh;

    const su = this.sky.uniforms;
    su.uSunDir.value.copy(this.sunDir); su.uMoonDir.value.copy(this.moonDir);
    su.uSunDisc.value.set(sunRGB[0], sunRGB[1], sunRGB[2]).multiplyScalar(5000 * sunUp * (1 - this.cur.storm) ** 2);
    const Lc = this.sunDir.y > -0.05 ? this.sunDir : this.moonDir;
    CLOUD.sun.x = Lc.x; CLOUD.sun.y = Lc.y; CLOUD.sun.z = Lc.z;
    this.clouds.mat.uniforms.uLight.value.copy(Lc);
    this.clouds.picture(Lc, su.uCloudLit.value, su.uCloudAmb.value, this.cur.storm, CLOUD.map.z);
    const lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    this.fog.params.lightDir.copy(Lc);
    this.fog.params.lightCol.set(rgb[0] + (lum - rgb[0]) * 0.45, rgb[1] + (lum - rgb[1]) * 0.45, rgb[2] + (lum - rgb[2]) * 0.45);
    if (this.pipeline) {
      const P = this.pipeline.params;
      P.shaftDir.copy(this.sunDir);
      this.shaftBase.set(sunRGB[0], sunRGB[1], sunRGB[2]).multiplyScalar(c.shafts * sunUp);
    }
    this.shadeHere();
    return { sd, md, sunUp, moonUp, Ts, Tm, sunRGB, moonTint };
  }

  shadeHere() {
    const f = this.focus, cp = this.camPos;
    this.sunVis = this.sun.userData.vis = skylineAt(f.x, f.y + 1, f.z);
    this.sunCam = skylineAt(cp.x, cp.y, cp.z);
    SKYLINE.on.z = this.sunVis;
    this.sunArea = skylineArea(f.x, f.z);
    const hz = this.horizon;
    if (hz.land !== SKYLINE.land || hz.at.distanceToSquared(f) > 24 * 24) {
      hz.at.copy(f); hz.land = SKYLINE.land;
      const cur = this.sky.uniforms.uHoriz.value, next = skylineRound(f.x, f.y + 2, f.z, hz.next);
      let d = 0;
      for (let i = 0; i < 32; i++) d = Math.max(d, Math.abs(next[i] - cur[i]));
      if (d > 0.015) { cur.set(next); this.envDirty = true; }
    }
    if (this.pipeline) this.pipeline.params.shaftCol.copy(this.shaftBase).multiplyScalar(this.sunCam);
  }

  flow(dh) {
    if (this.anim || !(dh > 0)) return;
    this.hour = this.targetHour = wrapHour(this.hour + dh);
    if (this.dirty || wrapHour(this.hour - this.appliedHour) >= FLOW_STEP) { this.soften(); this.dirty = true; }
    else this.applyLight(this.evalLook(this.hour, this.flowLook));
  }

  update(dt, focus, camera) {
    if (focus) this.focus.copy(focus);
    tickSkyline();
    if (camera) this.camPos.copy(camera.position);
    const an = this.anim;
    if (an) {
      an.t = Math.min(1, an.t + dt / ANIM_TIME);
      const s = an.t * an.t * (3 - 2 * an.t);
      this.hour = an.t >= 1 ? this.targetHour : wrapHour(an.from + an.dist * s);
      if (an.t >= 1) this.anim = null;
      this.dirty = true;
    }
    if (!this.dirty) {
      this.shadeHere();
      if (Math.abs(this.sunArea - this.appliedArea) > 0.04) { this.soften(); this.dirty = true; }
    }
    if (this.dirty) this.flush();
    this.flashNow();
    if (camera) this.sky.update(dt, camera);
    const w = this.weather?.wind ?? 1;
    this.clouds.update(dt, 5.5 * (0.4 + 0.6 * w), 3.2 * (0.4 + 0.6 * w));
    this.fog.update(dt, 1.2 * w, 0.7 * w);
    this.updateProbe(dt);
  }

  flashNow() {
    const L = this.weather?.lightning, f = L ? L.flash : 0, cu = this.clouds.mat.uniforms, su = this.sky.uniforms;
    if (f <= 0 && !this.flashing) return;
    this.flashing = f > 0;
    this.calmSun ||= { c: this.sun.color.clone(), i: this.sun.intensity };
    this.calm ||= this.hemi.color.clone();
    const { c, i } = this.calmSun, dark = 0.14 + 0.86 * (1 - this.darkness), k = 6 * f * dark, r = c.r * i + 0.72 * k, g = c.g * i + 0.84 * k, b = c.b * i + k, m = Math.max(r, g, b, 1e-6);
    this.sun.color.setRGB(r / m, g / m, b / m); this.sun.intensity = m;
    this.hemi.color.copy(this.calm); this.hemi.color.r += 0.5 * k; this.hemi.color.g += 0.6 * k; this.hemi.color.b += 0.78 * k;
    const glow = L.glow * dark;
    cu.uBolt.value.set(L.at.x, L.at.y, L.at.z, glow); su.uFlash.value = 0.55 * glow;
    this.clouds.rush = Math.max(this.clouds.rush, f > 0 ? 0.75 : 0.5);
  }

  updateProbe(dt) {
    if (this.envJob) { this.probeStep(); return; }
    this.envTimer -= dt;
    if (!(this.envDirty || this.cloudsDue && this.clouds.ready) || this.envTimer > 0) return;
    if (!this.envRT || !this.probeStart()) { this.probeSync(); return; }
    this.envDirty = false;
    this.probeStep();
  }

  seeClouds() {
    const u = this.sky.envUniforms, cube = this.clouds.enabled ? this.clouds.skyCube(this.camPos) : null;
    u.uEnvClouds.value = cube ? 1 : 0;
    if (cube) u.tEnvClouds.value = cube;
    this.cloudsDue = this.clouds.enabled && !cube;
  }

  probeSync() {
    this.seeClouds();
    this.setProbe(this.pmrem.fromScene(this.sky.envScene, 0, 0.1, 1000, { size: PROBE }));
    this.envDirty = false;
  }

  setProbe(rt) {
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = this.cur.env;
    this.envTimer = 0.05;
  }

  probeStart() {
    const p = this.pmrem;
    if (this.slicedProbe === false || !p._setSize || !p._allocateTargets || !p._sceneToCubeUV || !p._applyGGXFilter) return false;
    p._setSize(PROBE);
    const rt = p._allocateTargets();
    rt.depthBuffer = true;
    this.envJob = { rt, step: 0 };
    return true;
  }

  probeStep() {
    const job = this.envJob, p = this.pmrem, r = this.renderer;
    const prevRT = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel(), autoClear = r.autoClear;
    try {
      if (job.step === 0) this.seeClouds();
      if (job.step === 0) p._sceneToCubeUV(this.sky.envScene, 0.1, 1000, job.rt, _origin);
      else { r.autoClear = false; p._applyGGXFilter(job.rt, job.step - 1, job.step); }
    } catch (e) {
      console.warn('sliced PMREM failed, using fromScene', e);
      this.slicedProbe = false; this.envJob = null; r.autoClear = autoClear; r.setRenderTarget(prevRT, face, mip);
      job.rt.dispose(); this.probeSync();
      return;
    }
    r.autoClear = autoClear;
    r.setRenderTarget(prevRT, face, mip);
    if (++job.step >= p._lodMeshes.length) {
      const rt = job.rt;
      rt.scissorTest = false;
      rt.viewport.set(0, 0, rt.width, rt.height);
      rt.scissor.set(0, 0, rt.width, rt.height);
      this.envJob = null;
      this.setProbe(rt);
    }
  }

  settle() {
    if (this.dirty) this.flush();
    while (this.envJob) this.probeStep();
    if (this.envDirty) this.probeSync();
  }
}
