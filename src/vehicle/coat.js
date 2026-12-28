import { stain } from '../world/earth.js';

export const STATIONS = 48;
export const COAT = 8;

export const TINT = {
  Dirt: [0.255, 0.19, 0.128], Grass: [0.185, 0.15, 0.09], Mud: [0.165, 0.12, 0.08], Sand: [0.42, 0.335, 0.23],
  Asphalt: [0.24, 0.2, 0.155], Gravel: [0.3, 0.27, 0.228], Rock: [0.29, 0.272, 0.245], Wood: [0.2, 0.15, 0.1], Concrete: [0.33, 0.32, 0.3],
};
const HALF = 0.36, TURN = Math.PI * 2, KEEP = 0.1;
const grow = (a, b, k) => a + (b - a) * (1 - Math.exp(-k));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export class Coat {
  constructor(v, level = 0.6) {
    this.n = v.wheels.length;
    this.a = new Float32Array(this.n * STATIONS * COAT);
    this.spin = v.wheels.map(w => w.spin);
    this.thrown = new Float32Array(this.n);
    this.reset(level);
  }

  reset(level) {
    for (let k = 0; k < this.a.length; k += COAT) {
      const q = k / COAT, i = q / STATIONS | 0, u = q % STATIONS / STATIONS * TURN, wave = 0.5 + 0.3 * Math.sin(u + i * 2.1) + 0.2 * Math.sin(3 * u - i);
      this.a.set([(0.12 + 0.3 * wave) * Math.min(1.2, level * 1.4), 0, Math.min(1, 0.3 + level * 0.75), Math.min(1, level * (0.35 + 0.5 * wave)), ...TINT.Dirt, 0], k);
    }
  }

  update(dt, v, waterAt, rain, wet) {
    if (!(dt > 0)) return;
    const { a, thrown } = this;
    for (let i = 0; i < this.n; i++) {
      const w = v.wheels[i], roll = w.spin - this.spin[i], om = Math.abs(roll) / dt, R = v.R;
      this.spin[i] = w.spin;
      const s = w.surf || {}, on = w.contact && w.Fn > 0 ? 1 : 0, mud = s.mud || 0, soft = s.soft || 0, sink = w.sink || 0;
      const deep = waterAt ? waterAt(w.P.x, w.P.z) - w.P.y : -1, ford = deep > 0.03, bed = mud || s.soil && !s.soil.grain ? 0.12 : 1;
      const stick = mud ? 1 : clamp(Math.max(w.mire || 0, soft * wet * (s.dust > 1 ? 0.7 : 1.5)), 0, 1), damp = mud ? 0.95 : clamp(wet, 0, 1), dusty = (s.dust || 0) * (1 - damp);
      const load = stick * (w.earth ? w.earth.cling : 1) * clamp(0.35 + 9 * sink, 0, 1.12), high = stick * clamp(0.2 + 8 * sink, 0, 1), tint = s.soil && !s.soil.grain ? stain(TINT[s.name] || TINT.Dirt, w) : TINT[s.name] || TINT.Dirt;
      const slip = Math.min(w.slipVel || 0, 12) * dt / (2 * HALF * R) * 0.5, gs = om * om * R / 9.81, turns = Math.abs(roll) / TURN;
      const shed = 1 - Math.exp(-Math.max(0, gs - 6) * 0.012 * dt), hub = R - Math.max(0, w.pen), speed = om * R, at = i * STATIONS * COAT;
      let gone = 0;
      for (let k = 0; k < STATIONS; k++) {
        const c = at + k * COAT;
        let th = (k / STATIONS * TURN - w.spin - Math.PI) % TURN;
        if (th > Math.PI) th -= TURN; else if (th < -Math.PI) th += TURN;
        if (on) {
          let e;
          if (turns >= 1) e = turns;
          else { const p = th + roll, lo = Math.min(th, p), hi = Math.max(th, p); e = Math.max(0, Math.min(hi, HALF) - Math.max(lo, -HALF)); e = (e + Math.max(0, Math.min(hi, HALF + TURN) - Math.max(lo, TURN - HALF)) + Math.max(0, Math.min(hi, HALF - TURN) - Math.max(lo, -TURN - HALF))) / (2 * HALF); }
          if (th < HALF && th > -HALF) e += slip;
          if (e > 0) {
            const got = Math.max(load - a[c], 0) + 0.3 * Math.max(dusty - a[c + 2], 0);
            if (load > a[c]) a[c] = grow(a[c], load, e * 0.4); else if (a[c] > KEEP) a[c] = grow(a[c], Math.max(KEEP, load), e * (0.015 + 0.05 * (1 - soft)));
            if (high > a[c + 3]) a[c + 3] = grow(a[c + 3], high, e * 0.35);
            a[c + 1] = grow(a[c + 1], damp, e * (damp > a[c + 1] ? 1.2 : 0.05));
            a[c + 2] = grow(a[c + 2], damp > 0.4 ? 0.15 : Math.min(1, dusty), e * (dusty > a[c + 2] ? 0.35 : damp > 0.4 ? 1.5 : 0.09));
            const m = Math.min(1, got * e * 0.8);
            for (let q = 0; q < 3; q++) a[c + 4 + q] += (tint[q] - a[c + 4 + q]) * m;
          }
        }
        if (ford && hub - R * Math.cos(th) < deep) {
          a[c + 1] = grow(a[c + 1], 1, dt * 25); a[c + 2] *= Math.exp(-dt * 8);
          a[c] *= Math.exp(-dt * bed * (0.2 + 0.3 * speed)); a[c + 3] *= Math.exp(-dt * bed * (0.1 + 0.2 * speed));
        }
        if (a[c] > KEEP) { const f = (a[c] - KEEP) * shed; a[c] -= f; gone += f; }
        a[c + 1] = clamp(a[c + 1] + (rain > a[c + 1] ? rain * 0.12 : -(1 - rain) * (0.005 + 0.0012 * Math.min(speed, 15))) * dt, 0, 1);
        if (rain > 0) a[c + 2] *= Math.exp(-rain * dt * 0.05);
      }
      thrown[i] = gone / STATIONS / dt;
    }
  }
}
