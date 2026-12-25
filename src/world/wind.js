import * as THREE from 'three';
import { PAT_PERIOD } from './origin.js';

const DIR = [0.8, 0.6];
const TWO_PI = Math.PI * 2;
const wave = (k, turn = 0) => {
  const c = Math.cos(turn), s = Math.sin(turn), x = DIR[0] * c - DIR[1] * s, z = DIR[0] * s + DIR[1] * c, u = TWO_PI / PAT_PERIOD;
  return [Math.round(x * k / u) * u, Math.round(z * k / u) * u];
};
const K1 = wave(0.07), K2 = wave(0.19, 0.22), K3 = wave(0.021, Math.PI / 2);
const U = { uWindK: { value: new THREE.Vector4(K1[0], K1[1], K2[0], K2[1]) }, uWindK2: { value: new THREE.Vector4(K3[0], K3[1], 0, 0) }, uSway: { value: new THREE.Vector3() } };
export const windUniforms = () => U;

const swaying = new Set();
let swayOn = false;
const markSway = (m) => { if (swayOn) m.defines.SWAY = ''; else delete m.defines.SWAY; m.needsUpdate = true; };
export function swayMaterial(m) { m.defines ??= {}; swaying.add(m); m.addEventListener('dispose', () => swaying.delete(m)); markSway(m); return m; }
export function swayLook(on) {
  const turn = v => { swayOn = v; for (const m of swaying) if (v) m.defines.SWAY = ''; else delete m.defines.SWAY; };
  return on === swayOn ? null : { enter: () => turn(on), leave: () => turn(!on) };
}
export function setSwayOn(on) { if (on !== swayOn) { swayOn = on; swaying.forEach(markSway); } }

export const WIND_FIELD_GLSL = `
uniform vec4 uWindK, uWindK2;
float windGust(vec2 q, float t) {
  float g = 0.5 + 0.5 * sin(dot(q, uWindK.xy) - t * 0.63 + 1.7 * sin(dot(q, uWindK2.xy) + t * 0.05));
  return 0.25 + 0.95 * g * g * (0.75 + 0.25 * sin(dot(q, uWindK.zw) - t * 1.52));
}
#ifdef SWAY
uniform vec3 uSway;
varying vec2 vSway;
void setSway(vec3 d, vec3 mv) {
  vSway = vec2(0.0);
  if (uSway.x <= 0.0 || uSway.y <= 0.0) return;
  vec4 a = projectionMatrix * vec4(mv, 1.0), b = projectionMatrix * vec4(mv - mat3(viewMatrix) * d, 1.0);
  if (a.w > 0.05 && b.w > 0.05) vSway = clamp((b.xy / b.w - a.xy / a.w) * 0.5 * uSway.yz, -4.0, 4.0);
}
#endif
`;

export const SWAY_PARS = `
#ifdef SWAY
uniform vec3 uSway;
varying vec2 vSway;
float swayCode(vec2 v) {
  ivec2 q = ivec2(round(sign(v) * sqrt(min(abs(v) * 0.25, 1.0)) * 63.0)) + 63;
  return unpackHalf2x16(uint(15361 + q.x * 128 + q.y)).x;
}
#endif
`;
export const SWAY_OUT = `
#ifdef SWAY
if (uSway.x > 0.0 && uSway.y > 0.0) gl_FragColor.a = swayCode(vSway);
#endif
`;
export const SWAY_READ_GLSL = `
vec2 swayOf(float a) {
  int c = int(packHalf2x16(vec2(a, 0.0)) & 0xffffu) - 15361;
  if (c < 0 || c > 16254) return vec2(0.0);
  vec2 v = vec2(ivec2(c / 128, c % 128) - 63) / 63.0;
  return sign(v) * v * v * 4.0;
}`;
