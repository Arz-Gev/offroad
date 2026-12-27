export const SURFACES = {
  dirt:     { name: 'Dirt',     mu: 0.72, steel: 0.55, crr: 0.026, kPeak: 0.15, aPeak: 0.16, C: 1.35, soft: 0.5, dust: 1.0, color: [0.54, 0.40, 0.26] },
  grass:    { name: 'Grass',    mu: 0.58, steel: 0.40, crr: 0.034, kPeak: 0.14, aPeak: 0.15, C: 1.40, soft: 0.4, dust: 0.25, color: [0.36, 0.40, 0.24] },
  rock:     { name: 'Rock',     mu: 0.98, steel: 0.45, crr: 0.013, kPeak: 0.11, aPeak: 0.13, C: 1.55, soft: 0.0, dust: 0.15, color: [0.5, 0.5, 0.5] },
  mud:      { name: 'Mud',      mu: 0.42, steel: 0.30, crr: 0.045, kPeak: 0.30, aPeak: 0.22, C: 1.05, soft: 1.0, dust: 0.0, mud: 1, color: [0.25, 0.18, 0.11] },
  sand:     { name: 'Sand',     mu: 0.62, steel: 0.50, crr: 0.032, kPeak: 0.24, aPeak: 0.20, C: 1.15, soft: 1.0, dust: 1.2, color: [0.75, 0.66, 0.48] },
  gravel:   { name: 'Gravel',   mu: 0.62, steel: 0.45, crr: 0.030, kPeak: 0.22, aPeak: 0.19, C: 1.18, soft: 0.6, dust: 0.7, color: [0.47, 0.45, 0.42] },
  wood:     { name: 'Wood',     mu: 0.68, steel: 0.40, crr: 0.012, kPeak: 0.10, aPeak: 0.13, C: 1.50, soft: 0.0, dust: 0.0, color: [0.4, 0.3, 0.2] },
  asphalt:  { name: 'Asphalt', paved: 1, mu: 1.0,  steel: 0.42, crr: 0.011, kPeak: 0.10, aPeak: 0.12, C: 1.50, soft: 0.0, dust: 0.12, color: [0.33, 0.33, 0.32] },
  concrete: { name: 'Concrete', paved: 1, mu: 0.98, steel: 0.50, crr: 0.011, kPeak: 0.10, aPeak: 0.12, C: 1.50, soft: 0.0, dust: 0.2, color: [0.6, 0.6, 0.58] },
};
for (const s of Object.values(SURFACES)) s.B = Math.tan(Math.PI / (2 * s.C));

const WET = { dirt: 0.76, grass: 0.72, rock: 0.8, mud: 0.95, sand: 1.04, gravel: 0.96, wood: 0.6, asphalt: 0.8, concrete: 0.82 };
const SOIL = {
  dirt: { z0: [0.002, 0.08], n: [1.4, 0.85], deep: [0.21, 0.3], cut: [0.0038, 0.011], sod: [1, 1], top: [0.006, 0.012], berm: [0.3, 0.7], bow: [0, 0.55], thick: [2e3, 9e3], print: [0.85, 1], firm: [1.6, 0.95], loose: [0.72, 0.55], ooze: [0, 0.0014], slick: 0.2 },
  grass: { z0: [0.002, 0.045], n: [1.3, 0.85], deep: [0.2, 0.28], cut: [0.0055, 0.012], sod: [0.55, 0.7], top: [0, 0], berm: [0.25, 0.55], bow: [0, 0.4], thick: [3e3, 9e3], print: [0.4, 0.6], firm: [2.2, 1.3], loose: [0.9, 0.7], ooze: [0, 0.0009], slick: 0.12 },
  mud: { z0: [0.1, 0.21], n: [0.8, 0.85], deep: [0.27, 0.34], cut: [0.013, 0.018], sod: [1, 1], top: [0.01, 0.016], berm: [0.7, 0.75], bow: [0.4, 0.55], thick: [16e3, 13e3], print: [1, 1], firm: [1, 0.62], loose: [0.6, 0.38], ooze: [0.001, 0.0032], slick: 0, mud: 1 },
  sand: { z0: [0.036, 0.018], n: [0.9, 1], deep: [0.3, 0.27], cut: [0.022, 0.014], sod: [1, 1], top: [0.014, 0.004], berm: [0.5, 0.4], bow: [0.15, 0.1], thick: [3e3, 4e3], print: [0.9, 0.9], firm: [0.66, 1.3], loose: [0.6, 0.8], ooze: [0, 0], slick: 0, grain: 1 },
  gravel: { z0: [0.007, 0.008], n: [1.1, 1.1], deep: [0.27, 0.27], cut: [0.016, 0.016], sod: [1, 1], top: [0.03, 0.03], berm: [0.5, 0.5], bow: [0, 0], thick: [3e3, 3e3], print: [0.22, 0.25], firm: [0.85, 0.9], loose: [0.72, 0.76], ooze: [0, 0], slick: 0, grain: 1 },
  hard: { z0: [0, 0], firm: [99, 99], loose: [0.7, 0.8], ooze: [0, 0], slick: 0 },
};
export const SOIL_LIST = Object.values(SOIL);
SOIL_LIST.forEach((s, i) => { s.id = i; });
export const HARD = SOIL.hard.id;
for (const k of Object.keys(SURFACES)) { SURFACES[k].wet = WET[k]; SURFACES[k].soil = SOIL[k] || null; }

const FN_REF = 5200, WIDTH_REF = 10.5;
const SIDE = 0.95;
export const PAVED = { claw: [0.8, 0.8], mud: [0.88, SIDE], chevron: [0.9, SIDE], road: [1.15, 0.84], gravel: [1, SIDE] };

export const TIRE_BELT = 1.0;

const LAT_LOAD_EXP = 0.35;
export const latPeak = (surf, Fn, ref = FN_REF) => surf.aPeak * Math.pow(Math.max(0.25, Math.min(2.5, Fn / ref)), LAT_LOAD_EXP);

export const tyreRadius = inches => 0.42 * inches / 33;
export const tyreWidth = inches => 0.27 * inches / 10.5;

export function tireRadialStiffness(psi, kScale = 1) {
  return (46000 * Math.min(1, 0.3 + 0.7 * psi / 6) + 6300 * psi) * kScale;
}

export function tireRadialDamping(tire, psi, treadSpeed) {
  const pressure = Math.pow(20 / Math.max(psi, 4), 0.6);
  const rolling = 1 + 2 * Math.exp(-Math.abs(treadSpeed) / 1.5);
  return (tire.damping ?? 650) * (tire.kScale ?? 1) * pressure * rolling;
}

export function tireCoefs(tire, psi, surf, out, wet = 0) {
  const low = Math.max(0, Math.min(1, (30 - psi) / 24));
  const gripGain = 1 + low * (0.10 + 0.14 * surf.soft) + (surf === SURFACES.rock ? low * 0.08 : 0);
  const tread = surf.paved ? PAVED[tire.print ?? 'mud'] : null;
  out.side = tread ? tread[1] : SIDE;
  out.mu = surf.mu * gripGain * (tire.grip ?? 1) * (tread ? tread[0] : 1) * (1 + (surf.wet - 1) * wet);
  const hard = 1 - surf.soft;
  out.crr = surf.crr * (hard * Math.sqrt(28 / Math.max(psi, 4)) + surf.soft * Math.pow(Math.max(psi, 4) / 28, 0.6));
  out.Lx = tire.relaxX * (1 + 0.6 * low);
  out.Ly = tire.relaxY * (1 + 0.7 * low);
  out.fnRef = tire.fnRef ?? FN_REF * (tire.widthIn ?? WIDTH_REF) / WIDTH_REF;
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
    Fy = co.side * F * sy / s;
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
