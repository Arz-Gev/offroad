export const PARAM_DEFAULTS = {
  aero: { rho: 1.2 },
  tire: {
    damping: 650,
    loss: 0.22, lossIn: 0.2, lossOut: 0.5,
    relaxX: 0.22,
    relaxY: 0.55,
    minPressure: 6, maxPressure: 38,
    grip: 1,
  },
  steer: {
    casterTrail: 0.022, pneuTrail: 0.035, stiffness: 50000,
  },
  brakes: { handbrakeHold: 24000 },
  engine: {
    stallRpm: 280,
    starterTorque: 260, starterRpm: 265,
    compressionTorque: 120, startFlare: 700,
    catchMin: 0.75, catchSpread: 0.3, fireRamp: 0.2,
  },
  clutch: { capacity: 680, inputInertia: 0.035 },
  auto: {
    stallK: 112,
    turbineInertia: 0.06,
    lockupCapacity: 750,
    shiftTime: 0.38,
    shiftCapacity: 900,
  },
};

export const AXLE_DEFAULTS = {
  type: 'beam',
  preload: 0,
  damperKnee: 0.22, damperHigh: 0.55, reboundHigh: 0.8,
  stopZone: 0.09, stopDamp: 16000, stopMax: 22000, stopReturn: 0.3,
  rollSteer: 0,
  steered: false,
};
