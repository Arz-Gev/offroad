import * as THREE from 'three';

const MOST = 8;
export const WHEEL_SHADE = {
  uFootP: { value: Array.from({ length: MOST }, () => new THREE.Vector4()) },
  uFootA: { value: Array.from({ length: MOST }, () => new THREE.Vector4()) },
  uFeet: { value: 0 },
};

export const WHEEL_SHADE_GLSL = `
uniform vec4 uFootP[${MOST}];
uniform vec4 uFootA[${MOST}];
uniform int uFeet;
float wheelShade(vec3 p) {
  float open = 1.0;
  for (int i = 0; i < uFeet; i++) {
    vec3 d = p - uFootP[i].xyz;
    if (dot(d.xz, d.xz) > 1.6) continue;
    vec4 a = uFootA[i];
    float x = max(abs(dot(d.xz, a.xy)) - a.z, 0.0), z = abs(dot(d.xz, vec2(-a.y, a.x))), z2 = z * z;
    float under = a.w * a.w / (z2 + a.w * a.w) * (1.0 - 0.63662 * atan(z, a.z * 1.6)) * (1.0 - smoothstep(0.0, 0.05 + 0.3 * z, x));
    float beside = 0.42 * exp(-x * 8.0) * exp(-z2 * 7.0 / (a.w * a.w * 5.6)) + 0.1 * exp(-(x * x + z2) * 5.0);
    open *= 1.0 - uFootP[i].w * max(under, beside);
  }
  return open;
}
`;

const _p = new THREE.Vector3(), _x = new THREE.Vector3();
export function setWheelShade(model, vehicle) {
  const P = WHEEL_SHADE.uFootP.value, A = WHEEL_SHADE.uFootA.value, R = vehicle.R, half = vehicle.P.tire.width / 2;
  let n = 0;
  for (let i = 0; i < model.wheels.length && n < MOST; i++) {
    const w = vehicle.wheels[i], e = model.wheels[i].spin.matrixWorld.elements;
    _p.set(e[12], e[13], e[14]); _x.set(e[0], 0, e[2]);
    const l = _x.length();
    if (l < 1e-3) continue;
    const up = w.contact ? Math.max(0, -w.pen) : Infinity, k = Number.isFinite(up) ? Math.exp(-up / 0.12) : 0;
    if (k < 0.02) continue;
    P[n].set(_p.x, _p.y - (w.R ?? R) + Math.max(0, w.pen), _p.z, 0.9 * k);
    A[n].set(_x.x / l, _x.z / l, half, R);
    n++;
  }
  WHEEL_SHADE.uFeet.value = n;
}
