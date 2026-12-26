import * as THREE from 'three';
import { MOST_SHOTS } from '../shots.js';

const W = 256, HEAD = Math.ceil(MOST_SHOTS * 2 / W), CELL = 0.12, NEAR = 0.08;
const blank = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
blank.needsUpdate = true;
export const holeUniforms = () => ({ tHole: { value: blank }, uHoleLo: { value: new THREE.Vector4() }, uHoleN: { value: new THREE.Vector3() } });

export const HOLE_PARS = `
uniform highp sampler2D tHole;
uniform vec4 uHoleLo;
uniform vec3 uHoleN;
float fxGap = 1.0, fxLip = 0.0, fxRise = 0.0, fxHalo = 0.0, fxStar = 0.0, fxDark = 0.0;
void fxHoles(vec3 P, float part) {
  vec3 px = dFdx(P), py = dFdy(P);
  if (uHoleLo.w <= 0.0) return;
  vec3 c = floor((P - uHoleLo.xyz) * uHoleLo.w);
  if (any(lessThan(c, vec3(0.0))) || any(greaterThanEqual(c, uHoleN))) return;
  int at = int(c.x + uHoleN.x * (c.y + uHoleN.y * c.z) + 0.5);
  vec4 S = texelFetch(tHole, ivec2(at % ${W}, ${HEAD} + at / ${W}), 0);
  if (S.x < 0.5) return;
  vec3 N = cross(px, py);
  N *= inversesqrt(max(dot(N, N), 1e-24));
  float foot = max(length(px), length(py));
  uint own = 1u << uint(part + 0.5);
  for (int k = 0; k < 8; k++) {
    float pair = S[k / 2], id = (k & 1) == 0 ? mod(pair, 1024.0) : floor(pair / 1024.0);
    if (id < 0.5) continue;
    int j = int(id + 0.5) - 1;
    vec4 A = texelFetch(tHole, ivec2((j % ${W / 2}) * 2, j / ${W / 2}), 0), B = texelFetch(tHole, ivec2((j % ${W / 2}) * 2 + 1, j / ${W / 2}), 0);
    if ((uint(B.w + 0.5) & own) == 0u) continue;
    vec3 D = B.xyz - A.xyz, q = P - A.xyz;
    float L = length(D);
    D /= max(L, 1e-5);
    float s = dot(q, D);
    if (s < -0.06 || s > L) continue;
    vec3 o = q - D * s;
    float r = length(o);
    if (r > ${NEAR}) continue;
    vec3 X = normalize(cross(D, abs(D.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    float a = atan(dot(o, cross(D, X)), dot(o, X)), h = fract(dot(A.xyz, vec3(91.7, 47.3, 13.1))) * 6.2831853;
    float wob = 0.5 * sin(3.0 * a + h) + 0.3 * sin(5.0 * a + 2.3 * h) + 0.2 * sin(11.0 * a + 5.1 * h), out1 = smoothstep(0.05, 0.3, dot(N, D)), far = smoothstep(0.03, 0.6, s);
    float tooth = 1.0 - abs(fract(a * 0.95493 + h) - 0.5) * 2.0, R = A.w * (1.0 + 0.5 * far) * mix(1.0 + 0.09 * wob, 1.0 + 0.24 * wob + 0.55 * tooth * tooth, out1), e = r - R, w = A.w;
    fxGap = min(fxGap, e);
    float body = smoothstep(foot * 0.7, -foot * 0.7, e) * min(1.0, 2.4 * w / max(foot, 1e-5));
    fxDark = max(fxDark, body);
    fxLip = max(fxLip, 1.0 - smoothstep(0.35, 0.8, e / w + 0.22 * wob + 0.16 * sin(17.0 * a + h)));
    fxHalo = max(fxHalo, exp(-max(e, 0.0) / (1.5 * w)));
    fxRise += mix(-0.45, 0.8 * (0.55 + 0.45 * tooth), out1) * w * exp(-max(e, 0.0) / (0.75 * w));
    float ray = a * 1.7507 + h * 2.0, own1 = floor(ray), pick = fract(sin(own1 * 12.9898 + h * 7.7) * 437.585);
    float spoke = abs(fract(ray) - 0.5 - 0.5 * (pick - 0.5) - 0.018 * sin(r * 210.0 + pick * 6.0)) * 0.5712 * r;
    float thin = 0.00035 + 0.0008 * exp(-e / 0.02);
    fxStar = max(fxStar, (1.0 - smoothstep(thin, thin + max(foot, 0.0003), spoke)) * smoothstep(0.034 + 0.044 * pick, 0.026 + 0.044 * pick, r) * min(1.0, 0.0011 / max(foot, 1e-5) + 0.25));
    fxStar = max(fxStar, 0.85 * smoothstep(1.25, 0.5, e / w + 0.35 * wob));
  }
  if (fxDark > 0.5 && foot < 0.02) discard;
}
vec3 fxLean(vec3 N, vec3 P) {
  vec3 sx = dFdx(P), sy = dFdy(P), a = cross(sy, N), b = cross(N, sx);
  float d = dot(sx, a), hx = dFdx(fxRise), hy = dFdy(fxRise);
  return abs(d) > 1e-12 && fxHalo > 0.02 ? normalize(abs(d) * N - sign(d) * (hx * a + hy * b)) : N;
}
`;

export class HoleMap {
  constructor(u) { this.u = u; this.stamp = -1; this.turn = -1; }

  size(lo, hi) {
    const D = this.D = lo.map((l, k) => Math.ceil((hi[k] - l + 2 * NEAR) / CELL)), rows = HEAD + Math.ceil(D[0] * D[1] * D[2] / W);
    this.lo = lo.map(x => x - NEAR);
    this.data = new Float32Array(W * rows * 4);
    const t = this.tex = new THREE.DataTexture(this.data, W, rows, THREE.RGBAFormat, THREE.FloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter;
    this.u.tHole.value = t;
    this.u.uHoleN.value.set(...D);
  }

  slot(cell, id) {
    const o = (HEAD * W + cell) * 4, d = this.data;
    for (let k = 0; k < 8; k++) { const f = d[o + (k >> 1)]; if ((k & 1 ? Math.floor(f / 1024) : f % 1024) === id) return; }
    let k = 0;
    while (k < 8 && (k & 1 ? Math.floor(d[o + (k >> 1)] / 1024) : d[o + (k >> 1)] % 1024)) k++;
    if (k > 7) k = id % 8;
    const i = o + (k >> 1), f = d[i];
    d[i] = k & 1 ? f % 1024 + id * 1024 : Math.floor(f / 1024) * 1024 + id;
  }

  mark(A, i) {
    const o = i * 8, D = this.D, lo = this.lo, dx = A[o + 4] - A[o], dy = A[o + 5] - A[o + 1], dz = A[o + 6] - A[o + 2], n = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / 0.05));
    this.data.set(A.subarray(o, o + 8), i * 8);
    const done = new Set();
    for (let s = 0; s <= n; s++) {
      const p = [A[o] + dx * s / n, A[o + 1] + dy * s / n, A[o + 2] + dz * s / n], a = p.map((x, k) => Math.max(0, Math.floor((x - lo[k] - NEAR) / CELL))), b = p.map((x, k) => Math.min(D[k] - 1, Math.floor((x - lo[k] + NEAR) / CELL)));
      for (let z = a[2]; z <= b[2]; z++) for (let y = a[1]; y <= b[1]; y++) for (let x = a[0]; x <= b[0]; x++) {
        const c = x + D[0] * (y + D[1] * z);
        if (!done.has(c)) { done.add(c); this.slot(c, i + 1); }
      }
    }
  }

  sync(shots) {
    if (shots.stamp === this.stamp) return;
    this.stamp = shots.stamp;
    if (shots.turn !== this.turn) { this.turn = shots.turn; if (this.data) { this.data.fill(0); this.tex.needsUpdate = true; } }
    if (!shots.n) { this.u.uHoleLo.value.w = 0; shots.changed.length = 0; return; }
    if (!this.data) this.size(shots.target.lo, shots.target.hi);
    for (const i of shots.changed) this.mark(shots.A, i);
    shots.changed.length = 0;
    this.u.uHoleLo.value.set(...this.lo, 1 / CELL);
    this.tex.needsUpdate = true;
  }
}
