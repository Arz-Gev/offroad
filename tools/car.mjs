import { makeCarParams } from '../src/vehicle/carParams.js';
import * as tuning from '../src/vehicle/tuning.js';

const env = k => process.env[k] ? JSON.parse(process.env[k]) : null;
const lay = (into, from) => { for (const k in from) into[k] = from[k] && typeof from[k] === 'object' && !Array.isArray(from[k]) ? lay(into[k] ?? {}, from[k]) : from[k]; return into; };

export function setParams(P, list) {
  for (const k in list) {
    const path = k.split('.'), last = path.pop(), o = path.reduce((o, x) => o[x], P), v = list[k];
    o[last] = typeof v === 'string' && v[0] === 'x' ? o[last] * +v.slice(1) : v;
  }
  return P;
}

export function carParams(id = process.env.CAR || 'defender') {
  tuning.useCar(id);
  const s = lay(tuning.clone(process.env.PLAIN ? tuning.PLAIN : tuning.STOCK), env('TUNE'));
  return setParams(tuning.applySetup(makeCarParams(), s), env('P'));
}

export const pressures = () => { const t = (process.env.PLAIN ? tuning.PLAIN : tuning.STOCK).tyres; return [t.pressF, t.pressR]; };

export const restY = P => Math.max(...P.axles.map(a => P.tire.radius - a.droopY));
