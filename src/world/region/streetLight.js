import * as THREE from 'three';
import { ORIGIN } from '../origin.js';

const N = 8, REACH = 130;
export const STREET = { value: Array.from({ length: N }, () => new THREE.Vector4()) };

export const STREET_GLSL = `
uniform vec4 uStreet[${N}];
vec3 streetLight(vec3 p, vec3 n) {
  if (uStreet[0].w <= 0.0) return vec3(0.0);
  float sum = 0.0;
  for (int i = 0; i < ${N}; i++) {
    vec3 d = uStreet[i].xyz - p;
    float q = dot(d, d) + 0.05, l = inversesqrt(q), down = d.y * l;
    sum += uStreet[i].w * max(dot(n, d) * l, 0.0) * smoothstep(0.12, 0.62, down) / q * smoothstep(900.0, 250.0, q);
  }
  return vec3(1.0, 0.63, 0.32) * sum;
}
`;

export function lampStream(lamps) {
  const list = lamps.map(([x, z, y, yaw]) => ({ x: x + Math.sin(yaw) * 0.55, y: y + 4.6, z: z + Math.cos(yaw) * 0.55, d: 0 }));
  let near = [], wait = 0;
  return (x, z, night) => {
    if (night <= 0) { if (STREET.value[0].w) for (const v of STREET.value) v.w = 0; return; }
    if (--wait < 0) { wait = 6; for (const l of list) l.d = Math.hypot(l.x - x, l.z - z); near = list.filter(l => l.d < REACH).sort((a, b) => a.d - b.d).slice(0, N + 1); }
    const edge = near.length > N ? Math.min(REACH, near[N].d) : REACH;
    STREET.value.forEach((v, i) => { const l = near[i]; if (l) { const d = Math.hypot(l.x - x, l.z - z); v.set(l.x - ORIGIN.x, l.y, l.z - ORIGIN.z, 13 * night * Math.min(1, Math.max(0, (edge - d) / 14))); } else v.w = 0; });
    if (near.length && STREET.value[0].w <= 0) STREET.value[0].w = 1e-4;
  };
}
