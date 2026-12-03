import { shared } from './model/materials.js';

// The mud on the truck (materials.js: uDirt, uMudWet). It builds up from the tyres: fast on mud and on soft ground
// gone wet in the rain, more with wheelspin; dry tracks only lay a film of dust (no more than the usual dirt of a
// driven truck). Water washes it off: a ford by how deep the wheels run in it and how fast, rain slowly. Fresh mud is
// wet, dark and glossy, and dries in a minute or two (in the rain everything on the truck stays wet).
// level: 0 clean, 1 the usual dirt of a driven truck (the look it always had), 1.5 caked well up the doors.

const MAX = 1.5, DUST_MAX = 1.0;

export class Grime {
  constructor() {
    this.level = 0.6;   // a light film from the drive here
    this.fresh = 0;     // how wet the mud on it is, 0 .. 1
  }

  // v: the vehicle (its wheels' contact, surface, rolling speed, wheelspin); waterAt(x, z): the water level there or
  // below the ground; rain: falling now, 0 .. 1; wet: how soaked the ground is, 0 .. 1 (weather.js)
  update(dt, v, waterAt, rain = 0, wet = 0) {
    let mud = 0, dust = 0, ford = 0;
    for (const w of v.wheels) {
      const roll = Math.min(Math.abs(w.vcx || 0), 20), slip = Math.min(w.slipVel || 0, 10);
      const depth = waterAt ? waterAt(w.P.x, w.P.z) - w.P.y : -1;
      if (depth > 0.05) { ford += Math.min(depth, 0.8) * (0.02 + Math.min(roll, 6) * 0.03); continue; }
      if (!w.contact) continue;
      const s = w.surf || {};
      const soft = s.mud ? 1 : (s.soft || 0) * wet * 0.5;   // soft ground gone wet throws some too
      mud += soft * (roll * 0.0025 + slip * 0.008);
      dust += (s.dust || 0) * (1 - wet) * roll * 0.0004;
    }
    let L = this.level + (mud - ford - rain * 0.006) * dt;
    if (L < DUST_MAX) L = Math.min(DUST_MAX, L + dust * dt);
    this.level = Math.min(MAX, Math.max(0, L));
    // fresh mud is wet, and what a ford leaves on it; it dries over a minute or two (not while it rains)
    this.fresh = Math.min(1, Math.max(0, this.fresh + (mud * 3 + ford * 10) * dt - dt / 90));
    shared.uDirt.value = this.level;
    shared.uMudWet.value = Math.max(this.fresh, rain);
  }
}
