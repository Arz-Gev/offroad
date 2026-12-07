import * as THREE from 'three';

export const PAT_PERIOD = 2048;
export const pp = k => PAT_PERIOD / Math.round(PAT_PERIOD / k);
export const ppf = k => pp(k).toFixed(6);
export const ORIGIN = { x: 0, z: 0 };
export const PAT = { value: new THREE.Vector2() };
export const mod = (a, p) => ((a % p) + p) % p;

export function setOrigin(x, z) {
  ORIGIN.x = x; ORIGIN.z = z;
  PAT.value.set(mod(x, PAT_PERIOD), mod(z, PAT_PERIOD));
}

export const PAT_GLSL = 'uniform vec2 uPat;\n';
