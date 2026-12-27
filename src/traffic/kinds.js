const car = o => ({ axles: 2, acc: 1.7, brake: 2.2, stop: 8.5, power: 62, lat: 2.5, top: 38, share: [0, 0, 1, 1, 1, 1], dual: false, voice: 'petrol', cg: 0.55, ...o });

export const KINDS = {
  sedan: car({ len: 4.62, wide: 1.79, high: 1.45, base: 2.7, track: 1.53, R: 0.317, tyre: 0.205, mass: 1420, share: [0, 0.4, 1, 1.1, 1.2, 1.3] }),
  classic: car({ len: 4.13, wide: 1.62, high: 1.44, base: 2.42, track: 1.36, R: 0.298, tyre: 0.175, mass: 1040, acc: 1.35, power: 44, lat: 2.1, top: 30, share: [0, 1.1, 0.7, 0.6, 0.55, 0.4] }),
  hatch: car({ len: 4.02, wide: 1.73, high: 1.47, base: 2.52, track: 1.49, R: 0.305, tyre: 0.195, mass: 1160, share: [0, 0.4, 1.3, 1.2, 1.1, 1] }),
  estate: car({ len: 4.7, wide: 1.81, high: 1.49, base: 2.74, track: 1.55, R: 0.321, tyre: 0.215, mass: 1520, voice: 'diesel', share: [0, 0.4, 0.8, 0.8, 1, 1.1] }),
  suv: car({ len: 4.56, wide: 1.87, high: 1.69, base: 2.68, track: 1.6, R: 0.354, tyre: 0.235, mass: 1690, cg: 0.65, voice: 'diesel', share: [0, 0.8, 0.9, 0.9, 1.2, 1.2] }),
  boxer: car({ len: 3.78, wide: 1.69, high: 1.67, base: 2.21, track: 1.43, R: 0.342, tyre: 0.185, mass: 1240, acc: 1.3, power: 46, lat: 2, top: 29, cg: 0.66, share: [0, 2.2, 0.7, 0.6, 0.7, 0.5] }),
  pickup: car({ len: 5.28, wide: 1.86, high: 1.81, base: 3.15, track: 1.56, R: 0.381, tyre: 0.255, mass: 2050, acc: 1.5, cg: 0.72, lat: 2.1, voice: 'diesel', share: [0, 1.8, 0.4, 0.4, 0.8, 0.7] }),
  van: car({ len: 5.62, wide: 2.02, high: 2.47, base: 3.42, track: 1.72, R: 0.343, tyre: 0.225, mass: 2450, acc: 1.25, brake: 1.9, stop: 7.5, power: 36, lat: 1.8, top: 30, cg: 0.85, voice: 'diesel', share: [0, 0.4, 0.6, 0.6, 0.7, 0.7] }),
  lorry: car({ len: 7.7, wide: 2.48, high: 3.3, base: 4.2, track: 2.0, R: 0.48, tyre: 0.27, mass: 9800, acc: 0.8, brake: 1.5, stop: 6, power: 15.5, lat: 1.35, top: 23, cg: 1.25, dual: true, voice: 'truck', share: [0, 0, 0, 0.2, 0.35, 0.5] }),
  timber: car({ len: 9.35, wide: 2.5, high: 3.35, base: 5.25, track: 2.03, R: 0.52, tyre: 0.3, mass: 21500, acc: 0.6, brake: 1.4, stop: 5.5, power: 11, lat: 1.2, top: 22, cg: 1.5, axles: 3, bogie: 1.35, dual: true, voice: 'truck', share: [0, 0.35, 0, 0, 0.3, 0.35] }),
  coach: car({ len: 11.6, wide: 2.55, high: 3.36, base: 6.1, track: 2.08, R: 0.505, tyre: 0.295, mass: 15500, acc: 0.8, brake: 1.4, stop: 6, power: 17, lat: 1.35, top: 25, cg: 1.2, dual: true, voice: 'truck', share: [0, 0, 0, 0.12, 0.15, 0.22] }),
};
for (const [id, k] of Object.entries(KINDS)) { k.id = id; k.big = k.len > 5.4; }

export const PAINTS = [
  [0.72, 0.73, 0.73, 22], [0.5, 0.515, 0.525, 15], [0.21, 0.22, 0.232, 13], [0.021, 0.022, 0.024, 15], [0.028, 0.052, 0.125, 8], [0.3, 0.016, 0.014, 6],
  [0.07, 0.11, 0.19, 5], [0.045, 0.08, 0.055, 3], [0.36, 0.32, 0.25, 4], [0.13, 0.028, 0.03, 3], [0.15, 0.135, 0.115, 2], [0.02, 0.17, 0.33, 2], [0.5, 0.2, 0.03, 1],
];
export const OLD_PAINTS = [[0.68, 0.67, 0.62, 20], [0.52, 0.47, 0.34, 9], [0.36, 0.03, 0.02, 9], [0.07, 0.16, 0.26, 9], [0.05, 0.12, 0.07, 7], [0.22, 0.36, 0.4, 5], [0.3, 0.09, 0.03, 4], [0.03, 0.035, 0.05, 4]];
export const WORK_PAINTS = [[0.75, 0.76, 0.76, 40], [0.5, 0.51, 0.52, 8], [0.04, 0.09, 0.23, 9], [0.34, 0.02, 0.015, 8], [0.62, 0.36, 0.02, 6], [0.05, 0.13, 0.08, 6], [0.02, 0.022, 0.025, 4]];
export const paintsOf = id => (id === 'classic' || id === 'boxer' ? OLD_PAINTS : id === 'van' || id === 'lorry' || id === 'timber' || id === 'coach' ? WORK_PAINTS : PAINTS);
