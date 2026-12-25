import * as THREE from 'three';
import { MAP_SIZE } from './world/terrain.js';

export class Tracks {
  constructor(terrainMaterial, res = 2048) {
    this.res = res;
    this.data = new Uint8Array(res * res);
    this.tex = new THREE.DataTexture(this.data, res, res, THREE.RedFormat, THREE.UnsignedByteType);
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.needsUpdate = true;
    const u = terrainMaterial.userData.uniforms;
    u.uTrack.value = this.tex;
    u.uTrackOrigin.value.set(0, 0);
    u.uTrackSize.value = MAP_SIZE;
    this.timer = 0;
    this.dirty = false;
    this.box = [res, res, -1, -1];
  }

  shift(dx, dz) {
    const res = this.res, k = res / MAP_SIZE, sx = Math.round(dx * k), sz = Math.round(dz * k), d = this.data;
    const x0 = Math.max(0, -sx), x1 = Math.min(res, res - sx);
    const row = (z) => {
      const z0 = z + sz, o = z * res;
      if (z0 < 0 || z0 >= res || x1 <= x0) { d.fill(0, o, o + res); return; }
      d.copyWithin(o + x0, z0 * res + x0 + sx, z0 * res + x1 + sx);
      if (x0 > 0) d.fill(0, o, o + x0);
      if (x1 < res) d.fill(0, o + x1, o + res);
    };
    if (sz >= 0) for (let z = 0; z < res; z++) row(z); else for (let z = res - 1; z >= 0; z--) row(z);
    this.tex.clearUpdateRanges();
    this.tex.needsUpdate = true;
    this.box = [res, res, -1, -1];
    this.dirty = false;
  }

  stamp(v, dt) {
    const res = this.res, half = MAP_SIZE / 2, k = res / MAP_SIZE;
    for (const w of v.wheels) {
      if (!w.contact || w.FnAvg < 500) continue;
      const s = w.surf;
      if (s.soft < 0.3 && !s.mud && s.dust < 0.9) continue;
      const depth = (s.mud ? 2.2 : s.soft) * Math.min(1.5, w.FnAvg / 5000) * (1 + Math.min(2, (w.slipVel || 0) * 0.3));
      const add = depth * dt * 260;
      const cx = (w.P.x + half) * k, cz = (w.P.z + half) * k;
      const r = 0.75;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const px = Math.floor(cx + dx), pz = Math.floor(cz + dz);
        if (px < 0 || pz < 0 || px >= res || pz >= res) continue;
        const dd = Math.hypot(px + 0.5 - cx, pz + 0.5 - cz);
        if (dd > r + 0.5) continue;
        const i = pz * res + px;
        this.data[i] = Math.min(220, this.data[i] + add * (1 - dd / (r + 0.6)));
        const b = this.box;
        if (px < b[0]) b[0] = px; if (pz < b[1]) b[1] = pz; if (px > b[2]) b[2] = px; if (pz > b[3]) b[3] = pz;
      }
      this.dirty = true;
    }
    this.timer -= dt;
    if (this.dirty && this.timer <= 0) {
      const b = this.box, res = this.res;
      this.tex.clearUpdateRanges();
      for (let z = b[1]; z <= b[3]; z++) this.tex.addUpdateRange((z * res + b[0]) * 4, (b[2] - b[0] + 1) * 4);
      this.tex.needsUpdate = true;
      this.box = [res, res, -1, -1];
      this.dirty = false; this.timer = 0.25;
    }
  }
}
