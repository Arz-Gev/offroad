export const SURFACES = {
  dirt:     { name: 'Dirt',     mu: 0.72, steel: 0.55, crr: 0.026, kPeak: 0.15, aPeak: 0.16, C: 1.35, soft: 0.5, dust: 1.0, color: [0.54, 0.40, 0.26] },
  grass:    { name: 'Grass',    mu: 0.58, steel: 0.40, crr: 0.034, kPeak: 0.14, aPeak: 0.15, C: 1.40, soft: 0.4, dust: 0.25, color: [0.36, 0.40, 0.24] },
  rock:     { name: 'Rock',     mu: 0.98, steel: 0.45, crr: 0.013, kPeak: 0.11, aPeak: 0.13, C: 1.55, soft: 0.0, dust: 0.15, color: [0.5, 0.5, 0.5] },
  mud:      { name: 'Mud',      mu: 0.42, steel: 0.30, crr: 0.10,  kPeak: 0.30, aPeak: 0.22, C: 1.05, soft: 1.0, dust: 0.0, mud: 1, color: [0.25, 0.18, 0.11] },
  sand:     { name: 'Sand',     mu: 0.62, steel: 0.50, crr: 0.085, kPeak: 0.24, aPeak: 0.20, C: 1.15, soft: 1.0, dust: 1.2, color: [0.75, 0.66, 0.48] },
  wood:     { name: 'Wood',     mu: 0.68, steel: 0.40, crr: 0.012, kPeak: 0.10, aPeak: 0.13, C: 1.50, soft: 0.0, dust: 0.0, color: [0.4, 0.3, 0.2] },
  concrete: { name: 'Concrete', mu: 0.98, steel: 0.50, crr: 0.011, kPeak: 0.10, aPeak: 0.12, C: 1.60, soft: 0.0, dust: 0.2, color: [0.6, 0.6, 0.58] },
};
for (const s of Object.values(SURFACES)) s.B = Math.tan(Math.PI / (2 * s.C));

const WET = { dirt: 0.76, grass: 0.72, rock: 0.8, mud: 0.88, sand: 1.04, wood: 0.6, concrete: 0.82 };
const SINK = {
  dirt: { still: [0, 0.012], dig: [0.04, 0.1], rate: [0.002, 0.007] },
  grass: { still: [0, 0.015], dig: [0.05, 0.12], rate: [0.003, 0.01] },
  mud: { still: [0.05, 0.065], dig: [0.2, 0.22], rate: [0.018, 0.02] },
  sand: { still: [0.035, 0.018], dig: [0.18, 0.12], rate: [0.016, 0.009] },
};
for (const k of Object.keys(SURFACES)) { SURFACES[k].wet = WET[k]; SURFACES[k].sink = SINK[k] || null; }

export function sinkRate(w, h, wet, psi, fnRef, R) {
  const S = w.surf.sink;
  if (!S || !w.ground || !w.contact || w.FnAvg < 200) { w.sink = Math.max(0, w.sink - h * (0.05 + Math.abs(w.vcx) * 0.25)); w.dug = Math.min(w.dug, w.sink); return; }
  const at = p => p[0] + (p[1] - p[0]) * wet, load = Math.min(1.6, w.FnAvg / fnRef);
  const still = at(S.still) * load * Math.pow(Math.max(psi, 4) / 20, 0.6);
  const roll = Math.min(1, Math.abs(w.vcx) * h / 0.6);
  w.dug = Math.min(at(S.dig), Math.max(0, w.dug * (1 - roll) + at(S.rate) * Math.min(8, w.slipVel || 0) * load * h));
  const to = Math.min(0.5 * R, still + w.dug);
  w.sink += Math.max(-0.4 * h, Math.min(0.25 * h, to - w.sink));
}

const FN_REF = 5200;

export const TIRE_FAN = [];
for (let i = -6; i <= 6; i++) TIRE_FAN.push((i / 6) * (80 * Math.PI / 180));
export const TIRE_ROWS = [-1, 0, 1];
export const TIRE_ROW_OFFSET = 0.34;
export const TIRE_SUB = 6;
export const TIRE_BELT = 1.0;

const LAT_LOAD_EXP = 0.35;
export const latPeak = (surf, Fn, ref = FN_REF) => surf.aPeak * Math.pow(Math.max(0.25, Math.min(2.5, Fn / ref)), LAT_LOAD_EXP);

export const tyreRadius = inches => 0.42 * inches / 33;
export const tyreWidth = inches => 0.27 * inches / 10.5;

export function tireRadialStiffness(psi, kScale = 1) {
  return (46000 + 6300 * psi) * kScale;
}

export function tireRadialDamping(tire, psi, treadSpeed) {
  const pressure = Math.pow(20 / Math.max(psi, 4), 0.6);
  const rolling = 1 + 2 * Math.exp(-Math.abs(treadSpeed) / 1.5);
  return (tire.damping ?? 650) * (tire.kScale ?? 1) * pressure * rolling;
}

export function tireCoefs(tire, psi, surf, out, wet = 0, dug = 0, R = 0.42) {
  const low = Math.max(0, Math.min(1, (30 - psi) / 24));
  const gripGain = 1 + low * (0.10 + 0.14 * surf.soft) + (surf === SURFACES.rock ? low * 0.08 : 0);
  out.mu = surf.mu * gripGain * (tire.grip ?? 1) * (1 + (surf.wet - 1) * wet);
  const hard = 1 - surf.soft;
  out.crr = surf.crr * (hard * Math.sqrt(28 / Math.max(psi, 4)) + surf.soft * Math.pow(Math.max(psi, 4) / 28, 0.6));
  if (surf.sink) out.crr = out.crr * (1 + (surf === SURFACES.sand ? -0.35 : 0.6) * surf.soft * wet) + 0.8 * dug / R;
  out.Lx = tire.relaxX * (1 + 0.6 * low);
  out.Ly = tire.relaxY * (1 + 0.7 * low);
  out.kt = tireRadialStiffness(psi, tire.kScale ?? 1);
  out.fnRef = tire.fnRef ?? FN_REF;
  return out;
}

export function tireForces(w, Fn, vsx, vsy, speed, surf, co) {
  if (Fn <= 0) { w.Fx = 0; w.Fy = 0; w.slipNorm = 0; return; }
  const loadFactor = Math.max(0.75, Math.min(1.12, 1 - 0.14 * (Fn / co.fnRef - 1)));
  const mu = co.mu * loadFactor;
  const sx = w.ux / (co.Lx * surf.kPeak);
  w.aPk = latPeak(surf, Fn, co.fnRef);
  const sy = w.uy / (co.Ly * w.aPk);
  const s = Math.hypot(sx, sy);
  let Fx = 0, Fy = 0;
  if (s > 1e-9) {
    const F = mu * Fn * Math.sin(surf.C * Math.atan(surf.B * s));
    Fx = F * sx / s;
    Fy = 0.95 * F * sy / s;
  }
  const fade = Math.max(0, 1 - speed / 2.5);
  if (fade > 0 && s < 1) {
    const c = 2.6 * Fn * fade;
    Fx += c * vsx;
    Fy += c * vsy;
  }
  const lim = mu * Fn;
  const m = Math.hypot(Fx, Fy);
  if (m > lim) { Fx *= lim / m; Fy *= lim / m; }
  w.Fx = Fx; w.Fy = Fy;
  w.slipNorm = s;
}

export function tireRelax(w, h, vsx, vsy, avx, surf, co) {
  w.ux = (w.ux + h * vsx) / (1 + h * avx / co.Lx);
  w.uy = (w.uy + h * vsy) / (1 + h * avx / co.Ly);
  const sx = w.ux / (co.Lx * surf.kPeak);
  const aPk = w.aPk || surf.aPeak;
  const sy = w.uy / (co.Ly * aPk);
  const s = Math.hypot(sx, sy);
  const vref = Math.max(avx, 0.6);
  const ss = Math.hypot((vsx / vref) / surf.kPeak, (vsy / vref) / aPk);
  const smax = Math.max(1, ss);
  if (s > smax) { const k = smax / s; w.ux *= k; w.uy *= k; }
  w.slipSteady = ss;
}
