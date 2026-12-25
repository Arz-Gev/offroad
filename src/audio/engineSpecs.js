const V8 = [0, 1, 1, 0, 1, 0, 0, 1], V8M = [0, 1, 0, 0, 1, 0, 1, 1], ROW = n => new Array(n).fill(0);
const CAST = [0.5, 0.14, 0.38, 0.38, 0.26, 0.26, 0.14, 0.5], LOG = [0.32, 0.22, 0.36, 0.2];
const BOX = (L, A, cut = 2600, g = 0.9) => [L, A, cut, g], TUBE = (L, cut = 6500, g = 0.97) => [L, 1, cut, g];

const petrol = { diesel: false, idleP: 0.15, pump: 0.07, jitter: 0.16, uneven: 0.09, ripple: 0.012, wander: 16, body: 0.5, crank: ['petrol'] };
const diesel = { diesel: true, idleP: 0.3, pump: 0.12, jitter: 0.08, uneven: 0.07, ripple: 0.03, wander: 7, body: 0.9, crank: ['diesel'] };

export const SOUND = {
  v8: {
    ...petrol, idle: 720, red: 5000, bank: V8, pop: 0.008, jitter: 0.24, crowd: 1.1, bankGain: [1, 0.7],
    exhaust: { hp: 24, runner: CAST, front: [1.25, 2.15], systems: 1, chain: [BOX(0.5, 5), TUBE(0.85), BOX(0.42, 4.5), TUBE(0.62)], evo: 128, width: 24, steep: 0.22, back: 0.62, valve: 0.35, hiss: 0.5, gain: 0.88 },
    engine: { throttled: true, click: 0.5, intake: { f: [92, 265], q: [1.6, 2.2], a: 0.55, noise: 0.5, hiss: 1300 }, fan: { blades: 7, ratio: 1.15, a: 0.12 }, gain: 1 },
  },
  works: {
    ...petrol, idle: 650, red: 6500, bank: V8M, pop: 0.02, jitter: 0.18, crowd: 1, bankGain: [1, 0.76],
    exhaust: { hp: 26, runner: [0.42, 0.38, 0.36, 0.42, 0.4, 0.36, 0.42, 0.38], front: [1.1, 1.75], systems: 1, chain: [BOX(0.4, 3, 4200, 0.94), TUBE(0.9), BOX(0.3, 2.6, 4800, 0.95), TUBE(0.5)], evo: 122, width: 21, steep: 0.3, back: 0.6, valve: 0.45, hiss: 0.65, gain: 0.4, top: 9000 },
    engine: { throttled: true, click: 0.4, intake: { f: [118, 330], q: [1.5, 2], a: 0.7, noise: 0.6, hiss: 1700 }, fan: { blades: 9, ratio: 0.9, a: 0.07 }, gain: 0.9 },
  },
  v35: {
    ...petrol, idle: 700, red: 4750, bank: V8, pop: 0.012, jitter: 0.28, uneven: 0.13, crowd: 1.1, bankGain: [1, 0.72],
    exhaust: { runner: CAST, front: [1.3, 2.2], systems: 1, chain: [BOX(0.55, 6, 2100, 0.88), TUBE(0.85), BOX(0.45, 5.5, 2100, 0.88), TUBE(0.7)], evo: 126, width: 28, steep: 0.16, back: 0.6, valve: 0.3, hiss: 0.45, gain: 1.15 },
    engine: { throttled: true, click: 0.85, intake: { f: [105, 240], q: [1.8, 2.4], a: 0.8, noise: 0.7, hiss: 1100 }, fan: { blades: 7, ratio: 1.15, a: 0.16 }, gain: 1.1 },
  },
  tdi300: {
    ...diesel, idle: 720, red: 4000, bank: ROW(4), ripple: 0.035,
    exhaust: { hp: 46, runner: LOG, front: [1.5], systems: 1, chain: [BOX(0.45, 5, 1700, 0.86), TUBE(1), BOX(0.45, 4.5, 2000, 0.88), TUBE(0.6)], evo: 140, width: 26, steep: 0.14, back: 0.5, valve: 0.25, hiss: 0.5, gain: 1.05, top: 5000 },
    engine: {
      knock: { a: 1, len: 0.0006, band: [520, 6200], peak: 1750, q: 15, hiss: 0.5, rattle: 3000 },
      click: 0.7, intake: { f: [130, 340], q: [1.5, 2], a: 0.25, noise: 0.35 }, fan: { blades: 9, ratio: 1.1, a: 0.17 },
      gear: { z: 34, a: 0.05 }, turbo: { f: [900, 2050], a: 0.06, hiss: 0.05, lag: 0.55, full: 2300 }, gain: 0.8, bay: 6000,
    },
  },
  td5: {
    ...diesel, idle: 760, red: 4300, bank: ROW(5), ripple: 0.024, jitter: 0.07,
    exhaust: { hp: 50, runner: [0.36, 0.28, 0.4, 0.2, 0.3], front: [1.4], systems: 1, chain: [BOX(0.45, 5, 1800, 0.87), TUBE(1), BOX(0.45, 4.5, 2100, 0.89), TUBE(0.6)], evo: 138, width: 25, steep: 0.16, back: 0.5, valve: 0.25, hiss: 0.5, gain: 1, top: 5500 },
    engine: {
      knock: { a: 0.75, len: 0.0004, band: [620, 7200], peak: 2300, q: 15, hiss: 0.45, rattle: 3800 },
      click: 1, intake: { f: [140, 360], q: [1.5, 2], a: 0.25, noise: 0.35 }, fan: { blades: 11, ratio: 1.1, a: 0.14 },
      gear: { z: 28, a: 0.03 }, turbo: { f: [1000, 2350], a: 0.075, hiss: 0.055, lag: 0.55, full: 2300 }, gain: 0.72,
    },
  },
  puma: {
    ...diesel, idle: 780, red: 4000, bank: ROW(4), ripple: 0.026, jitter: 0.05, idleP: 0.26,
    exhaust: { hp: 50, runner: LOG, front: [1.4], systems: 1, chain: [BOX(0.5, 6, 1500, 0.84), TUBE(1), BOX(0.45, 5, 1800, 0.87), TUBE(0.55)], evo: 140, width: 27, steep: 0.13, back: 0.5, valve: 0.2, hiss: 0.5, gain: 1.15, top: 5000 },
    engine: {
      knock: { a: 0.5, len: 0.0005, band: [700, 7800], peak: 2500, q: 14, hiss: 0.4, rattle: 4200 },
      click: 0.8, intake: { f: [150, 380], q: [1.5, 2], a: 0.22, noise: 0.35 }, fan: { blades: 9, ratio: 1, a: 0.11 },
      turbo: { f: [1200, 2900], a: 0.09, hiss: 0.07, lag: 0.45, full: 2000 }, gain: 1,
    },
  },
  g500: {
    ...petrol, idle: 650, red: 6000, bank: V8M, pop: 0.016, jitter: 0.12, idleP: 0.17, crowd: 1,
    exhaust: { hp: 26, runner: [0.2, 0.22, 0.26, 0.18, 0.2, 0.24, 0.18, 0.24], front: [1.5, 1.66], systems: 2, chain: [BOX(0.35, 3.4, 2300, 0.9), TUBE(0.7), BOX(0.4, 3.4, 2700, 0.91), TUBE(0.4)], evo: 124, width: 27, steep: 0.24, back: 0.5, valve: 0.35, hiss: 0.6, gain: 0.8, top: 6500 },
    engine: { throttled: true, click: 0.35, ticks: { modes: [[4200, 10, 0.6], [6400, 12, 0.6], [8200, 13, 0.4]] }, intake: { f: [110, 290], q: [1.5, 2], a: 0.35, noise: 0.5, hiss: 1900 }, fan: { blades: 9, ratio: 0.8, a: 0.05 }, turbo: { f: [1500, 3300], a: 0.035, hiss: 0.09, lag: 0.35, full: 2100, bov: 0.12 }, gain: 1 },
  },
  lancia: {
    ...petrol, crank: ['petrol', 1.14, 230], idle: 900, red: 6500, bank: ROW(4), pop: 0.03, jitter: 0.16, ripple: 0.02, idleP: 0.17,
    exhaust: { hp: 88, runner: [0.42, 0.34, 0.44, 0.32], front: [1.7], systems: 1, chain: [BOX(0.3, 2.6, 3800, 0.93), TUBE(1.1), BOX(0.38, 3.2, 3600, 0.92), TUBE(0.35)], evo: 120, width: 23, steep: 0.32, back: 0.55, valve: 0.5, hiss: 0.65, gain: 0.45, top: 8500 },
    engine: { throttled: true, click: 0.75, intake: { f: [145, 390], q: [1.6, 2.1], a: 0.5, noise: 0.7, hiss: 1900 }, fan: { blades: 7, ratio: 0, a: 0 }, gear: { z: 22, a: 0.03 }, turbo: { f: [1300, 3000], a: 0.085, hiss: 0.12, lag: 0.5, full: 3000, bov: 0.3 }, gain: 0.72, bay: 7500 },
  },
  kamaz: {
    ...diesel, idle: 600, red: 2600, bank: V8M, ripple: 0.012, jitter: 0.08, crowd: 0.5, crank: ['heavy', 1, 150], body: 1.1, rear: true,
    exhaust: { hp: 24, runner: [0.6, 0.44, 0.3, 0.5, 0.6, 0.34, 0.46, 0.3], front: [1.9, 2.1], systems: 2, chain: [BOX(0.9, 4.2, 1500, 0.88), TUBE(0.45)], evo: 138, width: 30, steep: 0.2, back: 0.5, valve: 0.35, hiss: 0.75, gain: 1.05, top: 4500, open: 1300 },
    engine: {
      knock: { a: 0.62, len: 0.001, band: [260, 4600], peak: 980, q: 17, hiss: 0.5, rattle: 2300 },
      click: 0.7, ticks: { modes: [[2100, 8, 0.8], [3300, 9, 0.6], [5200, 11, 0.35]] }, intake: { f: [85, 210], q: [1.5, 2], a: 0.35, noise: 0.5, hiss: 900 }, fan: { blades: 6, ratio: 1.4, a: 0.3 },
      gear: { z: 42, a: 0.09 }, turbo: { f: [650, 1500], a: 0.085, hiss: 0.09, lag: 0.95, full: 2000 }, gain: 0.72, bay: 5000,
    },
  },
  yamz: {
    ...diesel, idle: 550, red: 2100, bank: V8M, ripple: 0.012, jitter: 0.09, crowd: 0.5, crank: ['heavy', 0.92, 140], body: 1.2, idleP: 0.34, rear: true,
    exhaust: { hp: 24, runner: [0.6, 0.44, 0.3, 0.5, 0.6, 0.34, 0.46, 0.3], front: [1.9, 2.15], systems: 2, chain: [BOX(0.9, 3.6, 1900, 0.9), TUBE(0.45)], evo: 134, width: 28, steep: 0.24, back: 0.55, valve: 0.35, hiss: 0.6, gain: 1, top: 5000, open: 1400 },
    engine: {
      knock: { a: 0.8, len: 0.0011, band: [230, 4200], peak: 860, q: 17, hiss: 0.6, rattle: 2100 },
      click: 0.8, ticks: { modes: [[1900, 8, 0.8], [3000, 9, 0.6], [4800, 11, 0.35]] }, intake: { f: [80, 200], q: [1.5, 2], a: 0.55, noise: 0.6, hiss: 800 }, fan: { blades: 6, ratio: 1.4, a: 0.3 },
      gear: { z: 48, a: 0.1 }, gain: 0.6, bay: 5000,
    },
  },
};

export const soundSpec = preset => SOUND[preset] || SOUND.v8;
