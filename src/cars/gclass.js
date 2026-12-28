import shell from './shell/gclass.js';
import { parts, panes } from './parts/gclass.js';
import { ROAD_ENGINES } from '../vehicle/engines.js';

export default {
  id: 'gclass',
  shell,
  parts,
  panes,
  label: 'G-Class',
  suspensionV: 3,

  physics: {
    name: 'G-Class G 500',
    engine: { preset: 'g500', choices: ROAD_ENGINES },
    bodyMass: 2105, bodyInertia: [4100, 5300, 1300], com: [0, 0.86, -0.10], aero: { cdA: 1.65 },
    intake: [0.3, 1.16, -1.9],
    wheelbase: 2.907, track: 1.635,
    archTop: 0.86,
    axles: [
      { type: 'independent', linkage: 'wishbones', rcHeight: 0.10, camberGain: -0.3, steered: true, mass: 150,
        k: 59000, bump: 5700, rebound: 8000, arb: 9000, travel: 0.235 },
      { type: 'beam', mass: 195, rollInertia: 72, rollSteer: 0.06,
        k: 56000, bump: 5600, rebound: 7800, arb: 18000, travel: 0.24, springTrack: 1.08, damperTrack: 1.30,
        gear: [
          ['Diff', { ball: [0, 0, 0], r: 0.135 }],
          ['Pinion', { seg: [[0, 0, -0.21], [0, 0, -0.09]], r: 0.055 }],
          ['Axle tube L', { seg: [[-0.08, 0, 0], [-0.59, 0, 0]], r: 0.05 }],
          ['Axle tube R', { seg: [[0.08, 0, 0], [0.59, 0, 0]], r: 0.05 }],
          ['Hub L', { seg: [[-0.59, 0, 0], [-0.70, 0, 0]], r: 0.09 }],
          ['Hub R', { seg: [[0.59, 0, 0], [0.70, 0, 0]], r: 0.09 }],
          ['Link L', { link: [[-0.45, -0.06, 0], [-0.4, 0.5, 0.4035]], r: 0.035 }],
          ['Link R', { link: [[0.45, -0.06, 0], [0.4, 0.5, 0.4035]], r: 0.035 }],
          ['Panhard rod', { link: [[0.55, 0.06, -0.22], [-0.45, 0.62, 1.2335]], r: 0.025 }],
          ['Rear prop', { link: [[0, 0, -0.22], [0.06, 0.48, 0.3]], r: 0.03 }],
        ] },
    ],
    tire: { print: 'road', size: 31.5, widthIn: 11, rimRadius: 0.254, flange: 0.283, inertia: 3.0, pressure: 20 },
    steer: { maxAngle: 0.525, ratio: 16, kingpinTrack: 1.45 },
    brakes: { front: 3600, rear: 1800, handbrake: 3400 },
    auto: { ratios: [5.35, 3.24, 2.25, 1.64, 1.21, 1.00, 0.86, 0.72, 0.60], reverse: 4.80, shiftTime: 0.28, cruise: 1300 },
    manual: { ratios: [4.20, 2.50, 1.60, 1.15, 0.85], reverse: 3.9 },
    transfer: { high: 1.0, low: 2.93 },
    finalDrive: 3.45,
    topSpeed: 210,
    drive: { centreSplit: 0.4, rwd: [], loss: 0.16 },
    colliders: [
      ['Cabin and rear body', [0, 1.30, 0.825, 0.90, 0.68, 1.325, 0.06]],
      ['Bonnet and wings', [0, 0.96, -1.325, 0.90, 0.34, 0.825, 0.06]],
      ['Front bumper', [0, 0.70, -2.24, 0.80, 0.25, 0.14, 0.03]],
      ['Rear bumper', [0, 0.585, 2.175, 0.85, 0.165, 0.125, 0.03]],
      ['Chassis rails', [0, 0.52, 0.05, 0.45, 0.10, 2.05, 0.03]],
      ['Spare wheel', [0, 1.19, 2.375, 0.42, 0.39, 0.175, 0.06]],
      ['Belly', [0, 0.51, -0.625, 0.30, 0.09, 1.125, 0.04]],
    ],
    load: { cargo: [0, 0.95, 1.35], roof: [0, 2.10, 0.75] },
  },

  look: {
    url: 'models/gclass2021.glb',
    sheet: ['Paint_Color'],
    author: 'ItsDiyor',
    credit: 'Mercedes-Benz G-Class 2021 by ItsDiyor, CC BY 4.0, https://sketchfab.com/3d-models/1768618c049b49fcb0d09a86d6f67c8d',
    wheel: { R: 0.4015, width: 0.285, tyre: 'road', rubber: 'Index_0_2', barrel: [0.28, 0.122] },
    cabin: [[-0.81, 0.81, 0.55, 1.2, -0.72, 2.02], [-0.73, 0.73, 1.15, 1.9, -0.6, 2.02]],
    coat: { Paint_Color: { roughness: 0.42, metalness: 0.45 } },
    eye: [-0.40, 1.62, 0.10],
    screen: { lo: [1.326, -0.786], hi: [1.809, -0.485], half: 0.73 },
    hoodEye: [0, 1.68, -1.05],
    flake: [0.12, 0.12, 0.12],
    bay: [-0.63, 0.63, 0.50, 1.055, -2.0, -0.92],
    lamps: { head: [0, 0.95, -2.42], rear: [0, 0.80, 2.62],
      lenses: { head: '^lens_head', tail: '^lens_tail', brake: '^lens_tail' } },
    cockpit: { steeringWheel: 'steering_wheel' },
  },

  was: {
    gearbox: { autoRev: 4.0, final: 3.70 },
    suspension: { front: { k: 54000, bump: 4400, rebound: 7000, arb: 0, travel: 0.24 }, rear: { k: 51000, bump: 4300, rebound: 6800, arb: 20000, travel: 0.25 } },
    steering: { lock: 33.2316, ratio: 15.5 },
  },

  tests: {
    t100: [5.2, 6.4],
    road: { from: 100, stop: [36, 44], circle: [12.8, 14.2], kmh: 90, slide: [15, 42] },
  },
};
