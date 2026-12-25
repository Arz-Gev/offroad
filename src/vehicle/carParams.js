import { carDef, getCar } from '../cars/index.js';
import { PARAM_DEFAULTS, AXLE_DEFAULTS } from './defaults.js';
import { ENGINES } from './engines.js';
import { tireRadialStiffness, tyreRadius, tyreWidth } from './tire.js';
import { axleShares } from './suspension.js';

const G = 9.81;
const clone = o => JSON.parse(JSON.stringify(o));
const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
function merge(into, from) {
  for (const k of Object.keys(from)) into[k] = isObj(from[k]) && isObj(into[k]) ? merge(into[k], from[k]) : clone(from[k]);
  return into;
}

export function makeCarParams(id = getCar()) {
  return paramsFromDef(carDef(id));
}

export function paramsFromDef(def) {
  const c = def.physics;
  const { engine, axles, tire, colliders, frame = [], room = [], load, ...rest } = c;
  const P = merge(clone(PARAM_DEFAULTS), rest);
  P.car = def.id;

  const E = ENGINES[engine.preset];
  const { preset, choices, ...own } = engine;
  P.engine = merge(P.engine, { name: E.label, preset, fuel: E.fuel, torque: E.torque, idleRpm: E.idleRpm,
    limiterRpm: E.limiterRpm, redlineRpm: E.redlineRpm, shiftRpm: E.shiftRpm, inertia: E.inertia, ...own });
  P.engineChoices = [...choices];

  P.tire = merge(P.tire, tire);
  P.tire.radius = tyreRadius(tire.size);
  P.tire.width = tyreWidth(tire.widthIn);

  const nA = axles.length;
  P.axles = axles.map((a, i) => {
    const ax = merge(clone(AXLE_DEFAULTS), a);
    ax.name ??= nA === 2 ? ['front', 'rear'][i] : String(i + 1);
    ax.z ??= nA === 2 ? (i === 0 ? -1 : 1) * P.wheelbase / 2 : undefined;
    if (ax.z === undefined) throw new Error(`${def.id}: axle ${ax.name} needs z (more than two axles)`);
    if (ax.type === 'independent') { ax.springTrack ??= P.track; ax.damperTrack ??= P.track; }
    return ax;
  });

  const shares = axleShares(P), mt = P.axles.reduce((s, a) => s + a.mass, P.bodyMass);
  const kt = tireRadialStiffness(P.tire.pressure, P.tire.kScale ?? 1);
  const squash = P.axles.map((a, i) => mt * G * shares[i] / 2 / kt);
  P.axles.forEach((a, i) => {
    const compression = P.bodyMass * G * shares[i] / 2 / a.k - a.preload;
    a.droopY ??= P.tire.radius - squash[i] - compression - (P.raise || 0);
    if (a.type === 'independent') a.kinC0 = compression;
  });

  const hubY = P.tire.radius - squash.reduce((s, x) => s + x, 0) / nA;
  P.colliders = colliders.map(([, box]) => { const b = [...box]; if (P.colliderFrame === 'hub') b[1] += hubY; return b; });
  P.colliderNames = colliders.map(([name]) => name);
  P.stockColliders = P.colliders.map(b => [...b]);
  P.shell = def.shell || null;
  P.parts = def.parts || [];
  P.panes = def.panes || [];
  P.frame = frame.map(([, box]) => { const b = [...box]; if (P.colliderFrame === 'hub') b[1] += hubY; return b; });
  P.frameNames = frame.map(([name]) => name);
  P.room = room.map(([, s]) => s);
  P.roomNames = room.map(([name]) => name);
  P.load = clone(load);
  return P;
}
