import { shared } from './model/materials.js';
import { Coat } from './coat.js';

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
      const bed = w.surf?.soil && !w.surf.soil.grain;
      if (depth > 0.05 && !(bed && depth < 0.35)) { ford += Math.min(depth, 0.8) * (0.02 + Math.min(roll, 6) * 0.03); continue; }
      if (!w.contact) continue;
      const s = w.surf || {};
      const soft = s.mud ? 1 : Math.max(0.7 * (w.mire || 0), (s.soft || 0) * wet * 0.5);
      mud += soft * (roll * 0.005 + slip * 0.014);
      dust += (s.dust || 0) * (1 - wet) * roll * 0.0004;
    }
    let L = this.level + (mud - ford - rain * 0.006) * dt;
    if (L < DUST_MAX) L = Math.min(DUST_MAX, L + dust * dt);
    this.level = Math.min(MAX, Math.max(0, L));
    this.fresh = Math.min(1, Math.max(0, this.fresh + (mud * 3 + ford * 10) * dt - dt / 90));
    shared.uDirt.value = this.level;
    shared.uMudWet.value = Math.max(this.fresh, rain);
    v.coat ||= new Coat(v, this.level);
    v.coat.update(dt, v, waterAt, rain, wet);
  }
}
