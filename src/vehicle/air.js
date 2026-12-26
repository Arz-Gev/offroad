import { TIRE_BELT, tireRadialStiffness } from './tire.js';

const ATM = 14.7, ROOM = 293, LOW = 6, FN = 5200;
const HOT = 85, MELT = 118;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class Air {
  constructor(v) { this.v = v; this.mend(); }

  target(w) { return this.v.pressures[w.axle.front ? 0 : 1]; }
  get breaks() { const v = this.v; return v.mech && v.P.axles.length <= 2 && v.crush.lattice !== null; }

  mend() {
    for (const w of this.v.wheels) {
      w.slam = w.knock = w.bruise = w.hole = w.torn = w.peel = w.heat = w.limp = w.flat = 0;
      w.gone = w.hot = false; w.scar = 0; w.struck = -1;
      w.want = w.cold = w.psi = this.target(w);
      w.R = this.v.R;
    }
  }

  fill(h) {
    const v = this.v, T = v.P.tire, k = v.R / T.radius, lip = (T.flange ?? T.rimRadius + 0.013) * k, full = v.R - T.rimRadius * k, fold = v.R - lip;
    for (const w of v.wheels) {
      const want = this.target(w);
      if (!w.hole) w.cold = want;
      else {
        if (want > w.want && w.hole < 0.2 && !w.torn) w.cold = Math.min(want, w.cold + want - w.want);
        w.cold = Math.max(0, w.cold - w.hole * Math.sqrt(20 * w.cold) * h);
        if (w.cold < 0.05) w.cold = 0;
      }
      w.want = want;
      w.psi = w.cold ? (w.cold + ATM) * (1 + w.heat / ROOM) - ATM : 0;
      w.limp = 1 - Math.min(1, w.psi / LOW);
      w.flat = w.psi < 4 ? 1 : 0;
      w.R = w.gone ? lip : v.R;
      w.belt = TIRE_BELT * clamp(0.35 + 0.65 * w.psi / T.pressure, 0.35, 1.2);
      w.kt = w.gone ? w.surf.soft ? 1.6e5 : 1.4e6 : tireRadialStiffness(w.psi, T.kScale ?? 1);
      w.stop = w.gone ? w.surf.soft ? 0.05 : 0.012 : 0.62 * full + w.limp * (0.82 * fold - 0.62 * full + (0.006 + 0.012 * w.torn) * Math.cos(w.spin - w.scar));
      w.stopK = w.gone ? 2.5e6 : 2.5e6 * (1 - 0.76 * w.limp);
    }
  }

  grip(w) {
    const co = w.co, q = w.limp;
    if (w.gone) { co.mu = w.surf.steel; co.crr = w.surf.soft ? 0.05 + 0.05 * w.surf.soft : 0.012; co.Lx *= 0.4; co.Ly *= 0.4; return; }
    if (!q) return;
    co.mu *= 1 - 0.3 * q; co.crr += 0.05 * q * (1 + 0.5 * w.torn);
    co.Lx *= 1 + 0.8 * q; co.Ly *= 1 + 1.5 * q;
  }

  pop(w, hole, type) {
    if (w.flat && type !== 'shred') return;
    w.hole = Math.max(w.hole, hole);
    w.scar = w.spin;
    this.v.loose.say(type, null, w.P, w.i);
  }

  hit(w) {
    const slam = Math.max((w.slam - 0.035) / 0.03, (w.knock - 0.05) / 0.04);
    w.slam = w.knock = 0;
    if (slam <= 0 || w.gone) return;
    w.bruise += slam * slam;
    if (w.bruise > 2.6) this.pop(w, 6, 'burst');
    else if (w.bruise > 1 && !w.hole) this.pop(w, 0.012 + 0.02 * (w.bruise - 1), 'leak');
  }

  wear(h) {
    const v = this.v, T = v.P.tire, big = (T.fnRef ?? FN) / FN, breaks = this.breaks;
    for (const w of v.wheels) {
      if (w.strike) { if (!w.surf.soft) w.slam = Math.max(w.slam, w.strike); w.strike = 0; }
      else if ((w.slam || w.knock) && w.struck !== v.stepNo) { if (breaks) this.hit(w); else w.slam = w.knock = 0; }
      const roll = Math.abs(v.drivetrain.w[2 + w.i]) * w.R, Fn = w.FnAvg, F = Math.hypot(w.Fx, w.Fy), fold = Math.max(0, w.pen) / (0.143 * v.R);
      const wet = v.hydro ? Math.min(1, v.hydro.depth[w.i] * 5) : 0;
      const work = Fn * roll * (0.011 * Math.sqrt(28 / Math.max(4, w.psi)) * (1 + Math.min(4, fold * fold * fold)) + 0.03 * w.limp) + 0.04 * F * w.slipVel;
      w.heat = clamp(w.heat + ((work - (14 + 3.2 * Math.abs(v.speed) + 400 * wet) * w.heat) / (12000 * big)) * h, 0, 180);
      if (w.gone && Fn > 0) v.hits.slide(w.surf.soft ? 'soft' : 'hard', Fn * (0.1 * roll + w.slipVel) * h / 0.06, roll);
      if (!breaks || w.gone) continue;
      if (w.heat > HOT && !w.hot && !w.flat) { w.hot = true; v.loose.say('hot', null, w.P, w.i); } else if (w.heat < HOT - 25) w.hot = false;
      if (w.heat > MELT && !w.flat) this.pop(w, 6, 'burst');
      if (!w.flat && w.psi < 14 && !w.surf.soft && w.contact) {
        const hold = (5000 + 850 * w.psi) * big, over = (Math.abs(w.Fy) - hold) / hold;
        w.peel = Math.max(0, w.peel + (over > 0 ? over : -0.5) * h);
        if (w.peel > 0.04) { w.peel = 0; this.pop(w, 3, 'bead'); }
      }
      if (w.flat && Fn > 0) {
        const was = w.torn, pace = roll / 12;
        w.torn += Fn / (FN * big) * (roll / 2200 * (w.surf.soft ? 0.7 : 1.6) * (1 + pace * pace) + Math.min(w.slipVel, 15) / 420) * h;
        if (w.torn >= 1 && was < 1) { w.torn = 1; w.gone = true; this.pop(w, 6, 'shred'); }
      }
    }
  }
}
