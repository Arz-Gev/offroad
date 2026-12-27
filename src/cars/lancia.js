import shell from './shell/lancia.js';
import { parts, panes } from './parts/lancia.js';
import { ROAD_ENGINES } from '../vehicle/engines.js';

export default {
  id: 'lancia',
  shell,
  parts,
  panes,
  label: 'Lancia Delta',
  suspensionV: 3,

  physics: {
    name: 'Delta HF Integrale',
    engine: { preset: 'lancia', choices: ROAD_ENGINES },
    bodyMass: 1170, bodyInertia: [1450, 1900, 450], com: [0, 0.50, -0.34], aero: { cdA: 0.82 },
    intake: [-0.4, 0.68, -1.7],
    wheelbase: 2.477, track: 1.401,
    archTop: 0.67,
    raise: 0.06,
    axles: [
      { type: 'independent', linkage: 'strut', rcHeight: 0.12, camberGain: -0.5, steered: true, mass: 88,
        k: 32500, bump: 4000, rebound: 5000, arb: 3000, travel: 0.22 },
      { type: 'independent', linkage: 'strut', rcHeight: 0.16, camberGain: -0.4, mass: 82, diff: 'lsd', diffLock: 0.4,
        k: 20500, bump: 2700, rebound: 3400, arb: 4500, travel: 0.22 },
    ],
    tire: { print: 'gravel', size: 23.5, widthIn: 9.5, rimRadius: 0.203, inertia: 1.0, pressure: 22, grip: 1.12 },
    steer: { maxAngle: 0.525, ratio: 16.5, kingpinTrack: 1.27 },
    brakes: { front: 2000, rear: 1000, handbrake: 1600 },
    auto: { ratios: [3.50, 2.20, 1.52, 1.13, 0.93, 0.78], reverse: 3.5, stallK: 165 },
    manual: { ratios: [3.50, 2.18, 1.52, 1.16, 0.92], reverse: 3.54 },
    transfer: { high: 1.0 },
    finalDrive: 3.11,
    drive: { centreSplit: 0.47, centre: 'viscous', viscous: 1.5, lockers: false, rwd: [], loss: 0.10 },
    colliders: [
      ['Cabin', [0, 0.805, 0.50, 0.79, 0.505, 0.85, 0.06]],
      ['Bonnet and wings', [0, 0.59, -1.175, 0.80, 0.29, 0.825, 0.06]],
      ['Boot', [0, 0.62, 1.625, 0.80, 0.32, 0.275, 0.05]],
      ['Front bumper', [0, 0.45, -1.92, 0.70, 0.17, 0.10, 0.03]],
      ['Rear bumper', [0, 0.44, 1.85, 0.72, 0.16, 0.10, 0.03]],
      ['Floor', [0, 0.24, 0, 0.55, 0.06, 1.6, 0.03]],
    ],
    load: { cargo: [0, 0.62, 1.45], roof: [0, 1.42, 0.40] },
  },

  look: {
    url: 'models/lancia-delta.glb',
    sheet: ['Paint'],
    author: 'TARANTULA',
    credit: 'Lancia Delta HF Integrale Evo 2 by TARANTULA, CC BY 4.0, https://sketchfab.com/3d-models/85614131e0dc4613a948472aaa935fc7',
    wheel: { R: 0.2965, width: 0.241, tyre: 'gravel', rubber: 'Tire' },
    cabin: [[-0.73, 0.73, 0.2, 0.97, -0.8, 1.45], [-0.62, 0.62, 0.9, 1.28, -0.5, 1.25]],
    chase: { dist: 5.6, target: 0.85 },
    eye: [-0.38, 1.10, 0.15],
    screen: { lo: [0.856, -0.889], hi: [1.253, -0.34], half: 0.58 },
    hoodEye: [0, 1.02, -1.05],
    flake: [0.62, 0.6, 0.55],
    bay: [-0.56, 0.56, 0.28, 0.715, -1.80, -0.97],
    lamps: { head: [0, 0.64, -2.08], aux: [0, 0.68, -2.09], rear: [0, 0.75, 2.0],
      lenses: { head: '^Light_Glass_Bump_LightBump_0$', aux: '^driving_lamps', tail: 'Bump001_LightBump_rear',
        brake: 'Bump001_LightBump_rear', amber: 'Bump002_LightBump_rear' } },
    cockpit: { steeringWheel: 'steering_wheel' },
  },

  was: {
    gearbox: { manual: [3.50, 2.18, 1.52, 1.13, 0.93], manualRev: 3.55 },
    suspension: { front: { k: 30000, bump: 3000, rebound: 3700, arb: 0 }, rear: { k: 22000, bump: 2200, rebound: 2700, arb: 2000 } },
    steering: { lock: 32.0856, ratio: 12 },
  },

  tests: {
    t100: [5.2, 6.8],
    road: { from: 100, stop: [35, 41], circle: [11, 12.2], kmh: 90, slide: [8, 30] },
  },
};
