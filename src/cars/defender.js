import { ROAD_ENGINES } from '../vehicle/engines.js';

export default {
  id: 'defender',
  label: 'Defender 110',
  saveKey: 'offroad.tuning.v1',

  physics: {
    name: 'Defender 110 V8',
    engine: { preset: 'v8', choices: ROAD_ENGINES },
    bodyMass: 1880,
    bodyInertia: [3400, 4400, 1040],
    com: [0, 0.90, -0.04],
    aero: { cdA: 2.15 },
    wheelbase: 2.794,
    track: 1.56,
    archTop: 1.01,

    axles: [
      {
        type: 'beam', steered: true,
        droopY: 0.29, travel: 0.24,
        mass: 185, rollInertia: 75,
        springTrack: 1.0, k: 50000,
        damperTrack: 1.24, bump: 4100, rebound: 6500,
        arb: 7500,
      },
      {
        type: 'beam',
        droopY: 0.27, travel: 0.25,
        mass: 175, rollInertia: 72,
        springTrack: 1.04, k: 47000,
        damperTrack: 1.24, bump: 4000, rebound: 6300,
        arb: 4000,
        rollSteer: 0.06,
      },
    ],

    tire: { size: 33, widthIn: 10.5, rimRadius: 0.205, inertia: 3.3, pressure: 20 },

    steer: { maxAngle: 0.62, kingpinTrack: 1.38, ratio: 17 },
    brakes: { front: 2700, rear: 1350, handbrake: 3200 },

    manual: { ratios: [3.585, 2.301, 1.507, 1.0, 0.83], reverse: 3.70 },
    auto: { ratios: [4.17, 2.34, 1.52, 1.14, 0.87, 0.69], reverse: 3.40 },
    transfer: { high: 1.211, low: 3.32 },
    finalDrive: 3.54,
    drive: {},

    colliders: [
      ['Cabin / rear body', [0, 1.33, 0.745, 0.89, 0.67, 1.585, 0.06]],
      ['Engine bay', [0, 1.00, -1.36, 0.87, 0.38, 0.64, 0.06]],
      ['Front bumper', [0, 0.6925, -2.0875, 0.985, 0.1375, 0.1375, 0.03]],
      ['Rear bumper', [0, 0.63, 2.4025, 0.955, 0.095, 0.0925, 0.03]],
      ['Chassis rails', [0, 0.54, -0.02, 0.48, 0.08, 0.90, 0.03]],
      ['Rear frame', [0, 0.66, 1.605, 0.40, 0.08, 0.725, 0.03]],
      ['Roof rack', [0, 2.20, 0.70, 0.84, 0.13, 1.58, 0.03]],
      ['Spare wheel', [0, 1.18, 2.62, 0.36, 0.38, 0.15, 0.06]],
      ['Belly', [0, 0.51, -0.625, 0.30, 0.09, 1.125, 0.04]],
      ['Fuel tank', [0.52, 0.593, 2.0, 0.12, 0.127, 0.20, 0.03]],
    ],
    load: { cargo: [0, 0.98, 1.45], roof: [0, 2.45, 0.75] },
  },

  look: {
    body: 'defender',
  },

  tests: {
    t100: [8.2, 9.3],
  },
};
