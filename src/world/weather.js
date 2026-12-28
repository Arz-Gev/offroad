import * as THREE from 'three';
import { RAIN } from '../render/quality.js';
import { Rain } from './rain.js';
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
    const TU = terrainView.uniforms;
    this.fall = new Rain({ tHeight: TU.tHeight, uMap: TU.uMap });
    this.shared = this.fall.u;
    this.group = this.fall.group;
    this.group.name = 'weather';
    this.group.visible = false;
    this.scene = null;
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
  configure(q) { this.density = RAIN[q.rain] ?? 1; this.fall.setDensity(this.density); }
  setViewport(heightPx, widthPx = heightPx) { this.shared.uHalfH.value = heightPx / 2; this.shared.uRes.value.set(widthPx, heightPx); }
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

    const amount = this.rain, u = this.shared, S = this.scene, was = this.group.visible, root = focus && S?.root();
    this.group.visible = amount > 0.002;
    if (root && (this.fall.body !== root || this.group.visible && !was)) { this.fall.body = root; this.fall.measure(S.renderer, root); }
    if (!this.group.visible) return;
    u.uFall.value = this.time % 512;
    u.uCam.value.copy(camera.position);
    u.uDrift.value.set((u.uDrift.value.x + u.uWind.value.x * dt) % 256, (u.uDrift.value.y + u.uWind.value.y * dt) % 256);
    u.uPour.value = this.pour;
    this.fall.update(amount, this.pour);
    if (!root) return;
    const v = S.vehicle();
    if (S.waterAt) this.fall.fill(camera.position.x, camera.position.z, S.waterAt, dt > 0 ? 160 : 4096);
    u.uCarM.value.copy(root.matrixWorld); u.uCarInv.value.copy(root.matrixWorld).invert();
    u.uCarV.value.set(v.vel.x, v.vel.y, v.vel.z); u.uEyeV.value.set(S.eye.vx, S.eye.vy, S.eye.vz);
    const L = S.light;
    u.uSun.value.copy(L.uSun.value); u.uAmb.value.copy(L.uAmb.value); u.uSunDir.value.copy(L.uSunDir.value);
    u.tHere.value = L.tHere.value || this.fall.bare; u.uHere.value = L.uHere.value; u.tCanopy.value = S.crowns();
    u.uFlash.value.setScalar(0.5 * this.lightning.flash);
  }

  shift() { this.lightning.shift(...arguments); this.fall.shift(); }
}

const rainOf = s => THREE.MathUtils.smoothstep(s, 0.72, 0.96);
