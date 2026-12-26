import * as THREE from 'three';
import { DROP_VERT, dropUniforms, dropMaterial } from './spray.js';
import { ORDER } from './render/order.js';

export const PLOUGH = 0, TREAD = 1, CROWN = 2, BOW = 3;
const N = 512, MAX = 512, F = 24, LIFE = [1.7, 1.3, 1.8, 1.4], D = 1 / 60, STILL = { x: 0, y: 0, z: 0 };

const VERT = `
attribute vec4 iA, iB, iC, iD, iE, iF;
uniform vec3 uGust, uBox[6];
uniform float uGrow;
${DROP_VERT}
uint mixed(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
vec4 rnd4(uint i) {
  uint a = mixed(i + floatBitsToUint(iE.w) * 747796405u), b = mixed(a + 2891336453u);
  return vec4(float(a & 65535u), float(a >> 16u), float(b & 65535u), float(b >> 16u)) / 65535.0;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float wave(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
bool boxed(vec3 P) {
  vec3 q = (uCarInv * vec4(P, 1.0)).xyz;
  for (int i = 0; i < 6; i += 2) { vec3 o = abs(q - uBox[i]) - uBox[i + 1]; if (max(o.x, max(o.y, o.z)) < 0.0) return true; }
  return false;
}
void main() {
  none();
  uint id = uint(position.z + 0.5);
  int mode = int(iE.x) / 4, kind = int(iE.x) % 4;
  vec4 h = rnd4(id * 3u);
  if (h.w > iE.y) return;
  bool clump = kind == 0 && fract(h.w * 61.0) < (mode == 1 ? 0.3 : 0.46);
  uint gang = clump ? 1u : kind == 1 ? 8u : kind == 0 ? 5u : 7u;
  float along = gang > 1u ? float(id % gang) / float(gang - 1u) : 0.0;
  vec4 g = rnd4((id / gang) * 3u + 1u), j = rnd4(id * 3u + 2u);
  float born = h.x * iB.w;
  if (gang > 1u) born = g.x * iB.w;
  float tb = iA.w + born, t = uTime - tb;
  if (t < 0.0 || t > iF.w) return;
  vec3 f = iC.xyz, s = iD.xyz, up = vec3(0.0, 1.0, 0.0), P0 = iA.xyz + iB.xyz * born, V0;
  float U = iC.w, W = iD.w, open = clamp(9.0 / max(U, 1.0), 0.32, 1.0), r, seed = j.w * 0.998 + 0.001, size = iE.z * uGrow;
  if (mode == 0) {
    float side = g.y < 0.7 ? 1.0 : -1.0, q = g.z;
    float jet = smoothstep(0.22, 0.8, 0.62 * wave(vec2(q * 5.0 + side * 3.0 + iF.z * 31.0, tb * 8.0)) + 0.38 * wave(vec2(q * 15.0 + iF.z * 17.0, tb * 21.0 + side * 9.0)));
    float az = 0.16 + 1.25 * q, el = 0.2 + 0.46 * sin(3.1416 * min(1.0, q * 0.8 + 0.14)) + 0.24 * jet + 0.16 * (j.x - 0.5);
    float u = U * (0.46 + 0.6 * jet) * (0.36 + 0.66 * sqrt(g.w)) + 0.4, ce = cos(el) * u;
    V0 = f * (ce * cos(az)) + s * (side * ce * sin(az)) + up * min(u * sin(el), 0.5 * U + 1.2);
    P0 += f * (0.26 * (1.0 - q)) + s * (side * W * (0.6 + 0.6 * q)) + up * 0.01;
    r = clump ? mix(0.011, 0.048, j.y * j.y) * (0.6 + 0.6 * jet) : 0.0009 + 0.0046 * pow(j.y, 3.0);
  } else if (mode == 1) {
    if (kind == 2 && wave(vec2(tb * 31.0, g.z * 2.6 + iF.z * 19.0)) < 0.44) return;
    float th = 0.05 + (kind == 2 ? 0.75 : 1.2) * open * pow(g.y, 1.35), off = g.z - 0.5, k = mix(kind == 2 ? 0.35 : 0.5, 1.0, g.w), u = U * k;
    V0 = iB.xyz * vec3(1.0, 0.6, 1.0) - f * (u * cos(th)) + up * (u * sin(th) + 0.1) + s * (off * (0.4 + 0.1 * U) + (j.x - 0.5) * (0.2 + 0.03 * U));
    P0 += s * (off * 2.0 * W) - f * (iF.z * sin(th) + 0.14 * j.z) + up * (iF.z * (1.0 - cos(th)) + 0.015);
    if (kind == 1 && fract(g.w * 37.0) < 0.36) {
      float o = fract(g.w * 91.0) < 0.74 ? 1.0 : -1.0, e = dot(iB.xyz, f);
      V0 = f * (e * mix(0.25, 0.95, g.y)) + s * (o * (U * mix(0.12, 0.46, g.z) + 0.3)) + up * min(4.5, U * mix(0.06, 0.36, fract(g.y * 13.0)) + mix(0.2, 0.9, g.z));
      P0 = iA.xyz + iB.xyz * born + s * (o * W) + up * 0.03;
    }
    r = clump ? mix(0.008, 0.03, j.y * j.y) : kind == 0 ? 0.0009 + 0.0036 * pow(j.y, 2.8) : kind == 1 ? 0.0022 + 0.012 * pow(j.y, 3.0) : 0.0006 + 0.0046 * pow(j.y, 2.6) + 0.02 * pow(j.y, 24.0);
  } else if (mode == 2) {
    float a = 6.2832 * g.y, jet = wave(vec2(a * 2.2, iE.w * 5.0)), u = U * (0.3 + 0.9 * jet * sqrt(g.z));
    V0 = iB.xyz * 0.25 + (f * cos(a) + s * sin(a)) * (u * mix(0.25, 0.75, g.w)) + up * (u * mix(1.05, 0.55, g.w));
    P0 += (f * cos(a) + s * sin(a)) * (W * (0.5 + 0.5 * g.w)) + up * 0.01;
    r = clump ? mix(0.014, 0.055, j.y * j.y) : 0.001 + 0.0055 * pow(j.y, 3.0);
  } else {
    float q = g.y * 2.0 - 1.0, jet = smoothstep(0.25, 0.8, 0.6 * wave(vec2(q * 4.0, tb * 7.0)) + 0.4 * wave(vec2(q * 13.0, tb * 19.0)));
    V0 = f * (U * mix(0.7, 1.2, g.z)) + s * (q * (0.6 + U * 0.4) + (j.x - 0.5) * 0.5) + up * min(4.2, U * (0.08 + 0.36 * jet * g.w) + 0.3);
    P0 += s * (q * W) + up * 0.01;
    r = clump ? mix(0.016, 0.055, j.y * j.y) : 0.0011 + 0.005 * pow(j.y, 2.8);
  }
  V0 *= 1.0 - (kind == 1 ? 0.45 : kind == 2 ? 0.16 : 0.3) * along;
  V0 += (vec3(j.x, j.z, fract(j.x * 57.0)) - 0.5) * (kind == 2 ? 0.22 : 0.06) * length(V0);
  if (gang > 1u && kind < 2) r *= 1.25 - 0.7 * along;
  float sp = length(V0), k = clump ? 1.1 + 1.8 * j.z : clamp((kind == 0 ? 2.25e-4 : 1.35e-4) * (0.6 * sp + 3.0) / r, 0.25, 16.0), e = exp(-k * t);
  vec3 vt = vec3(uGust.x, -9.81 / k, uGust.z), dv = V0 - vt, P = P0 + vt * t + dv * ((1.0 - e) / k), V = vt + dv * e;
  if (P.y < iF.y) return;
  float last = clump ? 0.3 + 0.75 * j.x : iF.w, age = min(t / last, 1.0);
  if (clump && t > last) return;
  if (boxed(P)) return;
  for (float i = 0.25; i < 0.9; i += 0.25) { float q = t * i, c = exp(-k * q); if (boxed(P0 + vt * q + dv * ((1.0 - c) / k) + iB.xyz * (t - q))) return; }
  float wide = clump ? 1.0 + 1.5 * t : 1.0, low = clump ? smoothstep(-0.05, 0.5, P.y - iF.y) : 1.0;
  drop(P, V, r * size * wide, clump ? 3.0 : float(kind), seed, dyed(iF.x) * (kind == 0 ? mix(0.55, 1.0, low) * (clump ? 0.7 + 0.45 * wave(P.xz * 1.7 + P.y * 2.1) : 1.0) : 0.75 + 0.5 * fract(seed * 7.31)), (clump ? 0.8 : smoothstep(iF.w, iF.w * 0.8, t)) * smoothstep(0.0, kind == 0 ? 0.03 : 0.05, t), age);
}`;

export class Plume {
  constructor(scene, { light, wind }) {
    this.a = new Float32Array(MAX * F); this.end = new Float64Array(MAX); this.n = 0; this.t = 0; this.next = [];
    this.enabled = true; this.wind = wind; this.body = null;
    const quad = [-1, -1, 1, -1, 1, 1, -1, 1], p = new Float32Array(N * 12), ix = new Uint16Array(N * 6);
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < 4; j++) p.set([quad[j * 2], quad[j * 2 + 1], i], (i * 4 + j) * 3);
      ix.set([0, 1, 2, 0, 2, 3].map(q => i * 4 + q), i * 6);
    }
    const g = this.geo = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(new THREE.BufferAttribute(ix, 1));
    this.buf = new THREE.InstancedInterleavedBuffer(this.a, F).setUsage(THREE.DynamicDrawUsage);
    ['iA', 'iB', 'iC', 'iD', 'iE', 'iF'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0;
    this.mat = dropMaterial({ ...dropUniforms(light), uGrow: { value: 1 }, uBox: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) } }, VERT);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = ORDER.spray;
    scene.add(this.mesh);
  }

  setEnabled(on) { this.enabled = on; this.mesh.visible = on; if (!on) this.clear(); }

  setAmount(k) { this.geo.setDrawRange(0, 6 * Math.max(24, Math.round(N * k))); this.mat.uniforms.uGrow.value = Math.pow(k, -0.3); this.clear(); }

  clear() { this.n = this.t = this.next.length = 0; this.geo.instanceCount = 0; }

  begin(v) {
    if (this.body === v) return;
    this.body = v;
    const B = this.mat.uniforms.uBox.value, big = [...v.P.colliders].sort((a, b) => b[3] * b[4] * b[5] - a[3] * a[4] * a[5]);
    for (let i = 0; i < 3; i++) { const b = big[i]; if (b) { B[i * 2].set(b[0], b[1], b[2]); B[i * 2 + 1].set(b[3], b[4], b[5]).subScalar(0.02); } }
  }

  update(dt, eye, half) {
    const U = this.mat.uniforms, w = 1.6 * this.wind.z;
    this.dt = dt;
    for (let i = 0; i < this.n;) if (this.end[i] < this.t) { if (--this.n !== i) { this.a.copyWithin(i * F, this.n * F, this.n * F + F); this.end[i] = this.end[this.n]; } } else i++;
    if (!this.n) { if (this.t > 30) this.clear(); U.uGust.value.set(this.wind.x * w, 0, this.wind.y * w); }
    this.t += dt;
    U.uTime.value = this.t; U.uHalf.value = half; U.uEyeV.value.set(eye.vx, eye.vy, eye.vz);
  }

  due(slot) {
    const n = this.next[slot] ?? -1, t = this.t;
    if (t < n) return false;
    this.start = t - n > 0.06 ? t : n;
    this.span = Math.max(D, this.dt);
    this.next[slot] = this.start + this.span;
    return true;
  }

  add(mode, kind, x, y, z, vel, f, a, U, W, { strength = 1, size = 1, col, base = y, R = 0, side = 1, sign = 1, key = 0 }) {
    if (!this.enabled || this.n >= MAX || !(strength > 0.002)) return;
    const o = this.n * F, A = this.a, b = this.t - this.start;
    A[o] = x - vel.x * b; A[o + 1] = y - vel.y * b; A[o + 2] = z - vel.z * b; A[o + 3] = this.start;
    A[o + 4] = vel.x; A[o + 5] = vel.y; A[o + 6] = vel.z; A[o + 7] = this.span;
    A[o + 8] = f.x * sign; A[o + 9] = f.y * sign; A[o + 10] = f.z * sign; A[o + 11] = U;
    A[o + 12] = a.x * side; A[o + 13] = a.y * side; A[o + 14] = a.z * side; A[o + 15] = W;
    A[o + 16] = mode * 4 + kind + 0.1; A[o + 17] = Math.min(1, strength); A[o + 18] = size; A[o + 19] = Math.random();
    A[o + 20] = col; A[o + 21] = base; A[o + 22] = mode === TREAD ? R : key; A[o + 23] = LIFE[mode];
    this.end[this.n++] = this.start + this.span + LIFE[mode];
  }

  burst(kind, x, y, z, U, W, thin, strength, col, size = 1, later = 0) {
    this.start = this.t + later; this.span = D;
    this.add(CROWN, kind, x, y, z, STILL, { x: thin, y: 0, z: 0 }, { x: 0, y: 0, z: thin }, U, W / thin, { strength, size, col });
  }

  flush() {
    this.geo.instanceCount = this.n;
    if (!this.n) return;
    this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * F); this.buf.needsUpdate = true;
  }

  shift(dx, dz) { for (let i = 0; i < this.n; i++) { this.a[i * F] -= dx; this.a[i * F + 2] -= dz; } }
}
