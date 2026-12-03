import { CAR_IDS, DEFAULT_CAR } from './cars/index.js';
import { MAPS } from './world/maps/index.js';

// Player settings, persisted in localStorage. Every storage access is wrapped: private windows,
// blocked site data or sandboxed frames can throw, and the game must still run with the defaults.

const KEY = 'offroad.settings.v1';

export const DEFAULTS = {
  car: DEFAULT_CAR,         // src/cars/; changing it reloads the game
  map: MAPS[0].id,          // src/world/maps/; changing it reloads the game
  gearbox: 'auto',          // 'auto' | 'manual'
  autoClutch: true,
  arcadeAuto: true,         // automatic gearbox: hold S at a stop to reverse (off: select R like a real car)
  handbrake: 'auto',        // 'hold' (while pressed) | 'toggle' | 'auto' (tap toggles, long press holds)
  steerAssist: 'strong',    // keyboard steering at speed: 'strong' (~0.75 g) | 'light' (gamepad curve) | 'off' (full lock)
  camera: 'chase',
  fov: 62,                  // vertical field of view in degrees (hood and wheel cameras use 2 less)
  time: 13,                 // time of day in hours, 0..24 (13 = day, 19.5 = dusk, 23 = night)
  weather: 'changing',      // 'fair' | 'changing' (passing showers) | 'rain'
  fog: 'normal',            // the volumetric fog's amount: 'off' | 'light' | 'normal' | 'thick' (environment.js FOG_AMOUNT)
  miniBlur: 2,              // the Miniature depth of field's strength, 1..4 (main.js MINI_LEVELS)
  dof: 'soft',              // depth of field, the far land softening: 'off' | 'soft' | 'strong' (main.js DOF_AMOUNT)
  motionBlur: 'light',      // the shutter's blur along each pixel's motion: 'off' | 'light' | 'strong' (render/motionBlur.js)
  brightness: 1,            // the picture's gamma (main.js: 1 = gamma 0.75 on the grade), 0.6..2
  timeFlow: 'normal',       // the day goes by: 'off' | 'slow' (a day in 48 min) | 'normal' (24 min) | 'fast' (8 min)
  muted: false,
  volume: 0.3,              // 0..1 (1 = the original mix level); 30% on a first start so it isn't loud
  speedUnit: 'kmh',         // 'kmh' | 'mph'
  pressureUnit: 'psi',      // 'psi' | 'bar'
  cluster: 'auto',          // 'auto' (compact in cockpit / small windows) | 'full' | 'compact'
  hudScale: 1,              // multiplier on the automatic window-size scale
  hints: true,              // key hints in the top-left corner
  suspension: false,        // wheel load / travel panel
  telemetry: false,
  fps: true,
  autoPause: true,          // pause when the window loses focus
  menuPause: true,          // opening the menu pauses the game; closing it resumes
  touchControls: 'auto',    // on-screen controls (touch.js): 'auto' (while you use the touch screen) | 'on' | 'off'
  touchSteer: 'stick',      // touch steering: 'stick' (left thumb slides) | 'tilt' (turn the device like a wheel)
  quality: 'auto',          // graphics preset: 'auto' | 'mobile' | 'low' | 'medium' | 'high' | 'ultra' | 'custom'
  renderScale: 1,           // resolution scale on top of the pixel-ratio cap (0.5..1)
  // graphics options (render/quality.js presetToGfx); a preset overwrites them, editing one makes it 'custom'
  gDpr: 1.5,                // device pixel ratio cap
  gAA: 'taa',               // 'off' | 'fxaa' | 'msaa2' | 'msaa4' | 'taa' (temporal)
  gShadows: 'high',         // 'off' | 'low' | 'medium' | 'high' | 'ultra'
  gSSAO: 'low',             // screen-space ambient occlusion: 'off' | 'low' | 'high'
  gGI: 'medium',            // the traced indirect light: 'off' | 'low' | 'medium' | 'high'
  gReflect: 'high',         // reflections (water, the truck): 'off' | 'low' | 'high' | 'ultra'
  gBloom: true,
  gViewDist: 1,             // terrain LOD distance scale
  gTerrain: 2,              // terrain shading detail 0..3
  gTreeShadows: true,       // distant (impostor) trees cast shadows
  gVeg: 'high',             // grass and bushes preset: 'off' | 'low' | 'medium' | 'high' | 'ultra' (render/quality.js)
  // ground photos' size (times their real size) and the edges between the ground's layers (terrainView setGround);
  // tuning sliders while the player picks the look
  groundGrass: 3.7, groundRoad: 4.1, groundGravel: 3.2, groundSoft: 0.45, groundWander: 1,
  rockJoints: 0.35, rockCracks: 1, rockBeds: 0.6,   // the rock's lines (terrainView setRockLines), the same kind of sliders
  dust: true,               // dust, mud and water splashes from the tyres (Graphics; not part of the presets)
  name: '',                 // multiplayer name over the truck ('' = pick one on the first join)
  solidTrucks: false,       // multiplayer: friends' trucks are solid (off: ghosts)
};

const KEEP_ON_RESET = ['car', 'map', 'name'];

// saved games may still hold the old preset names
const OLD_TIMES = { day: 13, dusk: 19.5, night: 23 };

const CHOICES = {
  car: CAR_IDS,
  map: MAPS.map(m => m.id),
  gearbox: ['auto', 'manual'],
  handbrake: ['hold', 'toggle', 'auto'],
  steerAssist: ['strong', 'light', 'off'],
  camera: ['chase', 'cockpit', 'hood', 'wheel', 'orbit', 'gunner'],   // gunner: turret vehicles only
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
  gShadows: ['off', 'low', 'medium', 'high', 'ultra'],
  gSSAO: ['off', 'low', 'high'],
  gGI: ['off', 'low', 'medium', 'high'],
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
  remove(k) { try { window.localStorage.removeItem(k); } catch { /* ignore */ } },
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
      // the Grass and bushes switch (`vegetation`, outside the presets) became the gVeg preset
      if (saved.vegetation === false && !('gVeg' in saved)) {
        saved.gVeg = 'off';
        if (saved.quality !== 'mobile') saved.quality = 'custom';     // keep it off: a preset would turn it on
      }
      for (const k in saved) if (valid(k, saved[k])) this.v[k] = saved[k];
    } catch { /* corrupt entry: keep defaults */ }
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
  // Reset in the menu: the options go back, the game being played stays (the car and map need a restart to
  // change, and the name is the player's own)
  reset() { for (const k in DEFAULTS) if (!KEEP_ON_RESET.includes(k)) this.set(k, DEFAULTS[k], { silent: true, reset: true }); }
}
