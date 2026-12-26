export const SWEEP = [0.055, 2.09];

export class Wipers {
  constructor(model) {
    this.arms = model.wipers || []; this.screen = model.screen || null;
    this.t = 0; this.dir = 1; this.half = 0.8; this.waited = 1e3; this.need = this.lag = 0; this.moving = false;
    this.angle = this.from = SWEEP[0]; this.turns = [];
  }

  splash(k) {
    if (this.need < 0.04 && !this.moving && this.waited > 4) this.lag = 0.35 + 0.5 * Math.random();
    this.need = Math.max(this.need, Math.min(1, k));
  }

  update(dt, rain, on) {
    this.turns.length = 0;
    this.from = this.angle;
    if (!this.arms.length || !(dt > 0)) return;
    this.need = Math.max(0, this.need - dt / 3.2);
    const want = on ? Math.max(rain, this.need) : 0;
    if (!this.moving) {
      this.waited += dt; this.lag -= dt;
      if (want < 0.04 || this.lag > 0 || this.waited < (want > 0.7 ? 0.05 : want > 0.3 ? 1.5 : 3.6)) return;
      this.moving = true; this.t = 0; this.dir = 1; this.half = want > 0.7 ? 0.64 : 0.9;
      this.turns.push(1);
    }
    this.t += this.dir * dt / this.half;
    if (this.t >= 1) { this.t = Math.max(0, 2 - this.t); this.dir = -1; this.turns.push(-1); }
    else if (this.t <= 0) { this.t = 0; this.dir = 1; this.moving = false; this.waited = 0; this.turns.push(0); }
    this.angle = SWEEP[0] + (SWEEP[1] - SWEEP[0]) * (0.5 - 0.5 * Math.cos(Math.PI * this.t));
    for (const a of this.arms) a.rotation.z = this.angle;
  }
}
