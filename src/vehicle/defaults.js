export const PARAM_DEFAULTS = {
  aero: { rho: 1.2 },
  tire: {
    damping: 650,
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
    compressionTorque: 120, startFlare: 1000,
    catchMin: 0.35, catchSpread: 0.15, fireRamp: 0.2,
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
  damperKnee: 0.22, damperHigh: 0.55,
  rollSteer: 0,
  steered: false,
};
