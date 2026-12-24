import { shared } from './model/materials.js';
import { TIRE_DUST, TIRE_WET } from './model/tireMaterial.js';

const MAX = 1.5, DUST_MAX = 1.0;

export class Grime {
  constructor() {
    this.level = 0.6;
    this.fresh = 0;
  }

  update(dt, v, waterAt, rain = 0, wet = 0) {
    let mud = 0, dust = 0, ford = 0;
    for (const w of v.wheels) {
      const roll = Math.min(Math.abs(w.vcx || 0), 20), slip = Math.min(w.slipVel || 0, 10);
      const depth = waterAt ? waterAt(w.P.x, w.P.z) - w.P.y : -1;
      if (depth > 0.05) { ford += Math.min(depth, 0.8) * (0.02 + Math.min(roll, 6) * 0.03); continue; }
      if (!w.contact) continue;
      const s = w.surf || {};
      const soft = s.mud ? 1 : (s.soft || 0) * wet * 0.5;
      mud += soft * (roll * 0.0025 + slip * 0.008);
      dust += (s.dust || 0) * (1 - wet) * roll * 0.0004;
    }
    let L = this.level + (mud - ford - rain * 0.006) * dt;
    if (L < DUST_MAX) L = Math.min(DUST_MAX, L + dust * dt);
    this.level = Math.min(MAX, Math.max(0, L));
    this.fresh = Math.min(1, Math.max(0, this.fresh + (mud * 3 + ford * 10) * dt - dt / 90));
    shared.uDirt.value = this.level;
    shared.uMudWet.value = Math.max(this.fresh, rain);
    TIRE_DUST.value = 0.3 + 0.5 * Math.min(1, this.level) + 0.2 * this.fresh;
    TIRE_WET.value = shared.uMudWet.value;
  }
}
