import { CAR_IDS, DEFAULT_CAR } from './cars/index.js';
import { MAPS } from './world/maps/index.js';

const KEY = 'offroad.settings.v1';

export const DEFAULTS = {
  car: DEFAULT_CAR,
  map: MAPS[0].id,
  gearbox: 'auto',
  autoClutch: true,
  arcadeAuto: true,
  handbrake: 'auto',
  steerAssist: 'strong',
  camera: 'chase',
  fov: 62,
  time: 13,
  weather: 'changing',
  fog: 'normal',
  miniBlur: 2,
  dof: 'soft',
  motionBlur: 'light',
  brightness: 1,
  timeFlow: 'normal',
  muted: false,
  volume: 0.3,
  speedUnit: 'kmh',
  pressureUnit: 'psi',
  cluster: 'auto',
  hudScale: 1,
  hints: true,
  suspension: false,
  telemetry: false,
  fps: true,
  autoPause: true,
  menuPause: true,
  touchControls: 'auto',
  touchSteer: 'stick',
  quality: 'auto',
  renderScale: 1,
  gDpr: 1.5,
  gDynRes: false,
  gAA: 'taa',
  gUpscale: 'performance',
  gShadows: 'high',
  gTreeShadows: true,
  gGI: 'medium',
  gReflect: 'high',
  gClouds: 'high',
  gFog: 'medium',
  gBloom: true,
  gDof: 'medium',
  gVeg: 'high',
  gTerrain: 2,
  gViewDist: 1,
  groundGrass: 3.7, groundRoad: 4.1, groundGravel: 3.2, groundSoft: 0.45, groundWander: 1,
  rockJoints: 0.35, rockCracks: 1, rockBeds: 0.6,
  dust: true,
  name: '',
  solidTrucks: false,
};

const KEEP_ON_RESET = ['car', 'map', 'name'];

const OLD_TIMES = { day: 13, dusk: 19.5, night: 23 };

const CHOICES = {
  car: CAR_IDS,
  map: MAPS.map(m => m.id),
  gearbox: ['auto', 'manual'],
  handbrake: ['hold', 'toggle', 'auto'],
  steerAssist: ['strong', 'light', 'off'],
  camera: ['chase', 'cockpit', 'hood', 'wheel', 'orbit', 'gunner'],
  speedUnit: ['kmh', 'mph'],
  pressureUnit: ['psi', 'bar'],
  cluster: ['auto', 'full', 'compact'],
  touchControls: ['auto', 'on', 'off'],
  touchSteer: ['stick', 'tilt'],
  timeFlow: ['off', 'slow', 'normal', 'fast'],
  weather: ['fair', 'changing', 'rain'],
  fog: ['off', 'light', 'normal', 'thick'],
  dof: ['off', 'soft', 'strong', 'miniature'],
  motionBlur: ['off', 'light', 'strong'],
  miniBlur: [1, 2, 3, 4],
  quality: ['auto', 'mobile', 'low', 'medium', 'high', 'ultra', 'custom'],
  gAA: ['off', 'fxaa', 'msaa2', 'msaa4', 'taa'],
  gUpscale: ['off', 'quality', 'balanced', 'performance'],
  gShadows: ['off', 'low', 'medium', 'high', 'ultra'],
  gGI: ['off', 'ssao', 'low', 'medium', 'high'],
  gClouds: ['off', 'low', 'medium', 'high', 'ultra'],
  gFog: ['off', 'low', 'medium', 'high'],
  gDof: ['off', 'low', 'medium', 'high'],
  gReflect: ['off', 'low', 'high', 'ultra'],
  gVeg: ['off', 'low', 'medium', 'high', 'ultra'],
  gTerrain: [0, 1, 2, 3],
};
const RANGES = {
  time: [0, 24], fov: [45, 110], volume: [0, 1], hudScale: [0.7, 1.5], renderScale: [0.5, 1], brightness: [0.6, 2],
  gDpr: [1, 2], gViewDist: [0.6, 1.5],
  groundGrass: [1, 8], groundRoad: [1, 8], groundGravel: [1, 8], groundSoft: [0, 1], groundWander: [0, 1], rockJoints: [0, 1], rockCracks: [0, 1], rockBeds: [0, 1],
};

export const storage = {
  get(k) { try { return window.localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { window.localStorage.setItem(k, v); return true; } catch { return false; } },
  remove(k) { try { window.localStorage.removeItem(k); } catch {} },
};

function valid(k, v) {
  if (!(k in DEFAULTS) || typeof v !== typeof DEFAULTS[k]) return false;
  if (CHOICES[k]) return CHOICES[k].includes(v);
  if (RANGES[k]) return Number.isFinite(v) && v >= RANGES[k][0] && v <= RANGES[k][1];
  return true;
}

export class Settings {
  constructor() {
    this.v = { ...DEFAULTS };
    try {
      const saved = JSON.parse(storage.get(KEY) || '{}');
      if (typeof saved.time === 'string') saved.time = OLD_TIMES[saved.time];
      if (saved.vegetation === false && !('gVeg' in saved)) {
        saved.gVeg = 'off';
        if (saved.quality !== 'mobile') saved.quality = 'custom';
      }
      if ('gShadows' in saved && !('gClouds' in saved)) {
        const lvl = { medium: 'low', high: 'medium', ultra: 'high' }[saved.gShadows] || 'off';
        saved.gClouds = saved.gShadows; saved.gFog = lvl; saved.gDof = lvl;
        if (saved.gGI === 'off' && (saved.gSSAO === 'low' || saved.gSSAO === 'high')) saved.gGI = 'ssao';
      }
      for (const k in saved) if (valid(k, saved[k])) this.v[k] = saved[k];
    } catch {}
    this.subs = [];
  }

  get(k) { return this.v[k]; }
  get all() { return this.v; }

  set(k, value, opts = {}) {
    if (!valid(k, value)) return false;
    if (this.v[k] === value && !opts.force) return false;
    this.v[k] = value;
    this.save();
    for (const f of this.subs) f(k, value, opts);
    return true;
  }

  onChange(f) { this.subs.push(f); }
  applyAll(opts = {}) { for (const k in this.v) for (const f of this.subs) f(k, this.v[k], { silent: true, ...opts }); }
  save() { storage.set(KEY, JSON.stringify(this.v)); }
  reset() { for (const k in DEFAULTS) if (!KEEP_ON_RESET.includes(k)) this.set(k, DEFAULTS[k], { silent: true, reset: true }); }
}
