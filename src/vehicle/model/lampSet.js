import * as THREE from 'three';
import { CARS } from '../../cars/index.js';
import { lampStandIns } from './lamps.js';

export const lampsOf = m => [m.lights.head, ...m.lights.aux, m.lights.rear];
const kinds = lamps => [lamps.filter(l => l.map && !l.castShadow).length, lamps.filter(l => !l.map).length];
const MOST = Object.values(CARS).map(c => kinds(lampStandIns(c))).reduce((a, b) => a.map((n, k) => Math.max(n, b[k])));
const dark = map => Object.assign(new THREE.SpotLight(0, 0), { map, visible: false });

export const everyLamp = () => { const cookie = new THREE.Texture(); return [Object.assign(new THREE.SpotLight(), { map: cookie, castShadow: true }), ...MOST.flatMap((n, k) => Array.from({ length: n }, () => Object.assign(new THREE.SpotLight(), { map: k ? null : cookie })))]; };

export class LampSet {
  constructor(scene) {
    const cookie = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    cookie.needsUpdate = true;
    this.spare = MOST.map((n, k) => Array.from({ length: n }, () => dark(k ? null : cookie)));
    this.on = [];
    scene.add(...this.spare.flat());
  }

  follow(model) {
    const own = kinds(lampsOf(model));
    for (const l of this.spare.flat()) l.visible = false;
    this.head = model.lights.head;
    this.on = this.spare.flatMap((list, k) => list.slice(0, MOST[k] - own[k]));
    this.sync();
    return [...lampsOf(model), ...this.on];
  }

  sync() { for (const l of this.on) l.visible = this.head.visible; }
}
