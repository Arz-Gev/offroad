import * as light from './cars.mjs';
import * as heavy from './trucks.mjs';
import { wheel } from './shell.mjs';
import { KINDS } from '../../../src/traffic/kinds.js';
import { M } from './mats.mjs';
const cars = { ...light, ...heavy };
export const RIMS = { sedan: { style: 'five', spokes: 10 }, classic: { style: 'cover', spokes: 12, rim: 0.62, mat: M.steelrim }, hatch: { style: 'twin', spokes: 5 }, estate: { style: 'five', spokes: 5, rim: 0.71 }, suv: { style: 'twin', spokes: 5, rim: 0.68 }, boxer: { style: 'cover', spokes: 10, rim: 0.58, mat: M.steelrim }, pickup: { style: 'five', spokes: 6, rim: 0.6 }, van: { style: 'cover', spokes: 8, rim: 0.62, mat: M.steelrim }, lorry: { style: 'truck', rim: 0.6, mat: M.steelrim }, timber: { style: 'truck', rim: 0.6, mat: M.steelrim }, coach: { style: 'truck', rim: 0.6, mat: M.alloy } };
export function make(id) {
  const K = KINDS[id], body = cars[id](), b = K.base / 2, x = K.track / 2, front = wheel({ R: K.R, w: K.tyre, ...RIMS[id] }), rear = K.dual ? wheel({ R: K.R, w: K.tyre, ...RIMS[id], dual: true }) : front;
  const spin = d => wheel({ R: K.R, w: K.tyre, ...RIMS[id], dual: d, n: 40, fast: true, brake: false });
  return { body, front, rear, spinF: spin(false), spinR: K.dual ? spin(true) : null, wheels: [[-x, -b, front], [x, -b, front], ...(K.axles === 3 ? [b - K.bogie / 2, b + K.bogie / 2] : [b]).flatMap(z => [[-x, z, rear], [x, z, rear]])] };
}
