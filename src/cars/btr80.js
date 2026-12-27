const CORNER = { type: 'independent', mass: 460, k: 90000, arb: 0, travel: 0.32, rcHeight: 0.15, camberGain: -0.2,
  diff: 'lsd', diffLock: 0.35, stopScale: 3, damperKnee: 0.25, damperHigh: 0.5 };
const ONE_SHOCK = { bump: 3000, rebound: 5500 }, TWO_SHOCKS = { bump: 6000, rebound: 11000 };

export default {
  id: 'btr80',
  label: 'BTR-80',

  physics: {
    name: 'BTR-80',
    engine: { preset: 'kamaz', choices: ['kamaz', 'yamz'],
      starterTorque: 1500, starterRpm: 190, compressionTorque: 900, startFlare: 350, catchMin: 1, catchSpread: 0.4, fireRamp: 0.35, stallRpm: 250 },
    manualOnly: true,
    bodyMass: 11800, bodyInertia: [60000, 66000, 13500], com: [0, 1.12, 0.10], aero: { cdA: 6.0 },
    hull: { sealed: true, jet: 14000 },
    wheelbase: 4.44, track: 2.313,
    archTop: 1.22,
    axles: [
      { ...CORNER, ...TWO_SHOCKS, z: -2.22, steered: true, group: 0 },
      { ...CORNER, ...ONE_SHOCK, z: -0.88, steered: true, group: 1 },
      { ...CORNER, ...ONE_SHOCK, z: 0.88, group: 0 },
      { ...CORNER, ...TWO_SHOCKS, z: 2.22, group: 1 },
    ],
    tire: { print: 'chevron', size: 45, widthIn: 15.5, rimRadius: 0.2286, inertia: 25, pressure: 36, minPressure: 7, maxPressure: 43, kScale: 1.7, hubDrag: 9, hubDragV: 4.5, fnRef: 16000 },
    steer: { maxAngle: 0.40, ratio: 22, kingpinTrack: 2.0, centreZ: 1.55, rate: 0.42, casterTrail: 0.03, pneuTrail: 0.05, stiffness: 250000 },
    brakes: { front: 6500, rear: 5500, handbrake: 30000, handbrakeHold: 80000 },
    drive: { rwd: [], handbrake: [0, 1, 2, 3] },
    manual: { ratios: [7.82, 4.03, 2.50, 1.53, 1.00], reverse: 7.38 },
    auto: { ratios: [7.82, 4.03, 2.50, 1.53, 1.00, 1.00], reverse: 7.38 },
    transfer: { high: 1.0, low: 1.982 },
    finalDrive: 6.166,
    clutch: { capacity: 1250, inputInertia: 0.15 },
    turret: {
      yawRate: 12 * Math.PI / 180, pitchRate: 8 * Math.PI / 180, yawAccel: 1.0, pitchAccel: 0.8,
      pitchMin: -4 * Math.PI / 180, pitchMax: 60 * Math.PI / 180,
      weapons: [
        { id: 'kpvt', name: 'KPVT 14.5 mm', short: 'KPVT', v0: 1000, mass: 0.064, k: 2.6e-4, rpm: 600, belt: 50, ammo: 500, reload: 8,
          tracerEvery: 1, recoil: 110, recoilTravel: 0.035, spread: 0.0010, muzzle: 'muzzle', flash: 0.9, calibre: 14.5 },
        { id: 'pkt', name: 'PKT 7.62 mm', short: 'PKT', v0: 825, mass: 0.0096, k: 7.7e-4, rpm: 750, belt: 250, ammo: 2000, reload: 6,
          tracerEvery: 1, recoil: 12, spread: 0.0015, muzzle: 'pktMuzzle', flash: 0.45, calibre: 7.62 },
      ],
    },
    colliderFrame: 'hub',
    colliders: [
      ['Upper hull', [0, 0.97, 0.25, 1.36, 0.35, 3.2, 0.06]],
      ['Lower hull', [0, 0.215, 0.2, 0.88, 0.285, 3.1, 0.05]],
      ['Nose', [0, 0.675, -3.375, 1.0, 0.225, 0.475, 0.05]],
      ['Lower glacis', [0, 0.30, -3.075, 0.85, 0.2, 0.225, 0.04]],
      ['Turret', [-0.02, 1.60, -1.02, 0.62, 0.32, 0.66, 0.1]],
      ['Tail', [0, 0.76, 3.5, 1.1, 0.26, 0.1, 0.03]],
    ],
    load: { cargo: [0, 0.95, 0.6], roof: [0, 1.95, 1.2] },
  },

  look: {
    rigid: true,
    url: 'models/btr80.glb',
    author: 'Goga.Danelia',
    credit: 'BTR 80 by Goga.Danelia, CC BY 4.0, https://sketchfab.com/3d-models/2980ab7cbc4d41b7893e3233e9dcc1ce',
    gain: { 'BTR_80_Body_Green': [2.1, 2.25, 1.8], 'BTR_80_Body_Darck_Green': [2.1, 2.25, 1.8], 'BTR_80_Rims_Green_Rusty': [0.55, 0.52, 0.5] },
    wheel: { R: 0.5715, width: 0.40, tyre: 'chevron', hubSpins: true },
    suspension: { parts: 'wishbones', pivotLow: [0.600, -0.006], pivotUp: [0.600, 0.190] },
    turret: {
      yaw: 'BTR_80_B_Baked002', pitch: ['BTR_80_E_Baked002', 'BTR_80_C_Baked002'], recoil: 'LULA_Baked002',
      ring: [-0.018, 1.257, -1.044], trunnion: [-0.023, 1.761, -0.95],
      muzzles: { muzzle: [-0.023, 1.760, -3.04], pktMuzzle: [0.429, 1.866, -1.32] },
      sight: [-0.32, 0.77, -0.15],
    },
    chase: { dist: 11.5, target: 1.6 },
    eye: [-0.62, 2.22, -2.63],
    hoodEye: [0, 2.05, -2.45],
    lamps: { head: [0, 1.57, -3.90], rear: [0, 1.25, 3.65],
      lenses: { head: 'IR_Iluminator|Headlights', side: 'Blinkers_Red_0', amber: 'Blinkers_Yellow_0' } },
    searchlights: [
      { at: [0.352, 1.459, -2.466], r: 0.083, rim: 0.107 },
      { at: [-0.025, 1.991, -1.011], r: 0.083, rim: 0.107, turret: true },
    ],
  },

  was: { steering: { lock: 18.9076 } },

  tests: {
    road: { from: 60, stop: [20, 27], circle: [25, 28.5], kmh: 60 },
  },
};
