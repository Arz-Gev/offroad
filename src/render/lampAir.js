import * as THREE from 'three';

const MOST = 4;
export const LAMP_AIR = {
  uLampP: { value: Array.from({ length: MOST }, () => new THREE.Vector4()) },
  uLampD: { value: Array.from({ length: MOST }, () => new THREE.Vector4()) },
  uLampC: { value: Array.from({ length: MOST }, () => new THREE.Vector4()) },
};

export const LAMP_AIR_GLSL = `
uniform vec4 uLampP[${MOST}], uLampD[${MOST}], uLampC[${MOST}];
vec3 lampAir(vec3 W, vec3 look) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MOST}; i++) {
    vec3 c = uLampC[i].rgb;
    if (c.r + c.g + c.b <= 0.0) continue;
    vec3 v = W - uLampP[i].xyz, f = uLampD[i].xyz;
    float d2 = dot(v, v) + 0.2, d = sqrt(d2), al = dot(v, f) / d, k = d / uLampP[i].w, b;
    if (uLampC[i].w > 0.5) {
      vec3 u = normalize(vec3(0.0, 1.0, 0.0) - f * f.y);
      float el = dot(v, u) / d, az = dot(v, cross(f, u)) / d, low = max(-el, 0.0) / 0.07, wide = exp(-az * az * 4.0);
      b = al > 0.0 ? smoothstep(0.035, -0.02, el) / (1.0 + low * low) * wide + 0.05 * exp(-el * el * 16.0) * wide + (uLampC[i].w > 1.5 ? exp(-el * el * 280.0 - az * az * 25.0) : 0.0) : 0.0;
    } else b = smoothstep(uLampD[i].w, mix(uLampD[i].w, 1.0, 0.6), al);
    c *= b / d2 * pow(clamp(1.0 - k * k * k * k, 0.0, 1.0), 2.0);
    float e = max(c.r, max(c.g, c.b)), to = max(-dot(v, look) / d, 0.0);
    sum += c * inversesqrt(1.0 + e * e * 0.25) * (0.6 + 2.0 * to * to * to);
  }
  return sum * 0.2;
}`;

const _p = new THREE.Vector3(), _d = new THREE.Vector3();
export function setLampAir(rig) {
  const { uLampP: { value: P }, uLampD: { value: D }, uLampC: { value: C } } = LAMP_AIR;
  let n = 0;
  if (rig) for (const L of [rig.head, rig.rear, ...rig.aux]) {
    if (n >= MOST || !L?.visible || !(L.intensity > 0)) continue;
    _p.setFromMatrixPosition(L.matrixWorld); _d.setFromMatrixPosition(L.target.matrixWorld).sub(_p).normalize();
    P[n].set(_p.x, _p.y, _p.z, L.distance || 200); D[n].set(_d.x, _d.y, _d.z, Math.cos(L.angle));
    C[n].set(L.color.r * L.intensity, L.color.g * L.intensity, L.color.b * L.intensity, !L.map ? 0 : L === rig.head && L.map === rig.cookies.low ? 1 : 2);
    n++;
  }
  for (; n < MOST; n++) C[n].set(0, 0, 0, 0);
}
