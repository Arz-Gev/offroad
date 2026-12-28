import * as THREE from 'three';
import { STRIDE } from './flex.js';
import { stamped } from '../../render/leanUniforms.js';

const MOST = 8, CELL = 0.12, VOX = 0.04, V3 = THREE.Vector3;

export const CABIN_PARS = `
uniform highp sampler3D tCab;
uniform mat4 uCabM;
uniform vec3 uCabO[${MOST}], uCabU[${MOST}], uCabV[${MOST}], uCabW[${MOST}];
uniform vec3 uCabLo, uCabK, uCabS, uCabBox[4];
uniform int uCabN;
float cabK = 0.0, cabVis[${MOST}];
vec3 cabP = vec3(0.0), cabN = vec3(0.0, 1.0, 0.0), cabGlow = vec3(0.0);
#ifdef CAB_REST
uniform float uFx;
#endif
float cabBox(vec3 q, vec3 lo, vec3 hi) { vec3 d = min(q - lo, hi - q); return smoothstep(-0.015, 0.015, min(d.x, min(d.y, d.z))); }
float cabHolds(vec3 q) {
  float k = max(cabBox(q, uCabBox[0], uCabBox[1]), cabBox(q, uCabBox[2], uCabBox[3]));
  if (k > 0.0) for (int i = 0; i < uCabN; i++) k *= smoothstep(-0.02, 0.02, dot(q - uCabO[i], uCabW[i]));
  return k;
}
void cabStart(vec3 P, vec3 N) {
  #ifdef CAB_REST
  vec3 seen = cross(dFdx(vViewPosition), dFdy(vViewPosition)), rest = cross(dFdx(CAB_REST), dFdy(CAB_REST));
  #endif
  if (uCabN < 1) return;
  cabP = (uCabM * vec4(P, 1.0)).xyz; cabN = mat3(uCabM) * N;
  cabK = cabHolds(cabP + cabN * 0.05);
  #ifdef CAB_REST
  if (uFx > 0.5 && cabK > 0.0) {
    float l = length(rest), side = dot((vec4(seen, 0.0) * viewMatrix).xyz, N) < 0.0 ? -0.05 : 0.05;
    cabK = min(cabK, cabHolds(CAB_REST + (l > 1e-20 ? rest * (side / l) : vec3(0.0))));
  }
  #endif
  if (cabK <= 0.0) return;
  vec3 g = clamp((cabP + cabN * 0.07 - uCabLo) * uCabK, uCabS, 1.0 - uCabS);
  vec4 a = texture(tCab, vec3(g.xy, g.z * 0.5)), b = texture(tCab, vec3(g.xy, g.z * 0.5 + 0.5));
  cabVis[0] = a.x; cabVis[1] = a.y; cabVis[2] = a.z; cabVis[3] = a.w; cabVis[4] = b.x; cabVis[5] = b.y; cabVis[6] = b.z; cabVis[7] = b.w;
}
vec3 cabEdge(vec3 a, vec3 b) {
  float x = dot(a, b), y = abs(x), v = (0.8543985 + (0.4965155 + 0.0145206 * y) * y) / (3.4175940 + (4.1616724 + y) * y);
  return cross(a, b) * (x > 0.0 ? v : 0.5 * inversesqrt(max(1.0 - x * x, 1e-7)) - v);
}
vec4 cabOpen(out float all) {
  vec4 s = vec4(0.0);
  all = 0.0;
  for (int i = 0; i < uCabN; i++) {
    if (cabVis[i] < 0.004) continue;
    vec3 o = uCabO[i] - cabP, u = uCabU[i], v = uCabV[i];
    vec3 a = normalize(o - u - v), b = normalize(o + u - v), c = normalize(o + u + v), d = normalize(o - u + v);
    vec3 F = cabEdge(a, b) + cabEdge(b, c) + cabEdge(c, d) + cabEdge(d, a);
    if (dot(F, o) < 0.0) F = -F;
    float l = length(F), w = max((l * l + dot(F, cabN)) / (l + 1.0), 0.0) * cabVis[i];
    s += vec4(F / max(l, 1e-4), 1.0) * w;
    all += l * cabVis[i];
  }
  s.xyz = s.xyz * mat3(uCabM);
  return s;
}
float cabSpan(float c, float s) { return max(min(c + s, 1.0) - max(c - s, -1.0), 0.0) / (2.0 * s); }
float cabOut(vec3 R, float rough) {
  float m = 0.0, w = max(rough * rough * 1.1, 0.01);
  for (int i = 0; i < uCabN; i++) {
    vec3 o = cabP - uCabO[i], U = uCabU[i], V = uCabV[i];
    float t = dot(o, uCabW[i]) / -dot(R, uCabW[i]);
    if (t <= 0.0) continue;
    vec3 q = o + R * t;
    float uu = dot(U, U), vv = dot(V, V);
    m += cabSpan(dot(q, U) / uu, (w * t + 0.01) / sqrt(uu)) * cabSpan(dot(q, V) / vv, (w * t + 0.01) / sqrt(vv)) * smoothstep(0.0, 0.35, cabVis[i]);
  }
  return min(m, 1.0);
}
vec3 cabSee(vec3 seen, vec3 viewR, float rough) { return mix(seen, seen * cabOut(mat3(uCabM) * (vec4(viewR, 0.0) * viewMatrix).xyz, rough) * 1.2 + cabGlow, cabK); }
`;

const DARK = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);
DARK.needsUpdate = true;

const numbers = a => { if (!a.normalized && !a.isInterleavedBufferAttribute) return a.array; const s = a.itemSize; return Float32Array.from({ length: a.count * s }, (_, i) => a.getComponent(Math.floor(i / s), i % s)); };
const fit = (rows, y) => {
  const n = rows.length, k = rows[0].length, m = Array.from({ length: k }, () => new Float64Array(k + 1));
  for (let i = 0; i < n; i++) for (let a = 0; a < k; a++) { for (let b = 0; b < k; b++) m[a][b] += rows[i][a] * rows[i][b]; m[a][k] += rows[i][a] * y[i]; }
  for (let a = 0; a < k; a++) m[a][a] += 1e-6;
  for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) if (a !== b) { const f = m[b][a] / m[a][a]; for (let c = a; c <= k; c++) m[b][c] -= f * m[a][c]; }
  return m.map((r, a) => r[k] / r[a]);
};

export class Cabin {
  constructor(car) {
    this.boxes = car.look.cabin || null;
    this.panes = new Map((car.panes || []).map((p, i) => [i + 1, p]).filter(([, p]) => !p.lamp));
    const list = () => ({ value: stamped(Array.from({ length: MOST }, () => new V3())) }), v = () => ({ value: new V3(1, 1, 1) });
    this.uniforms = { tCab: { value: DARK }, uCabM: { value: new THREE.Matrix4() }, uCabO: list(), uCabU: list(), uCabV: list(), uCabW: list(),
      uCabLo: v(), uCabK: v(), uCabS: v(), uCabBox: { value: stamped(Array.from({ length: 4 }, () => new V3())) }, uCabN: { value: 0 } };
  }

  place(root) { if (this.uniforms.uCabN.value) this.uniforms.uCabM.value.copy(root.matrixWorld).invert(); }

  build(root, eye) {
    if (!this.boxes || !this.panes.size) return;
    root.updateMatrixWorld(true);
    const U = this.uniforms, B = this.boxes, lo = [0, 2, 4].map(k => Math.min(...B.map(b => b[k])) - 0.06), hi = [1, 3, 5].map(k => Math.max(...B.map(b => b[k])) + 0.06);
    const n = lo.map((a, k) => Math.ceil((hi[k] - a) / VOX)), solid = new Uint8Array(n[0] * n[1] * n[2]), glass = new Map();
    const at = (x, y, z) => { const i = Math.floor((x - lo[0]) / VOX), j = Math.floor((y - lo[1]) / VOX), k = Math.floor((z - lo[2]) / VOX); return i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2] ? -1 : i + n[0] * (j + n[1] * k); };
    const inv = root.matrixWorld.clone().invert(), M = new THREE.Matrix4(), step = VOX * 0.7, ball = new THREE.Sphere();
    const far = g => { if (!g.boundingSphere) g.computeBoundingSphere(); const { center: c, radius: r } = ball.copy(g.boundingSphere).applyMatrix4(M); return lo.some((a, k) => c.getComponent(k) + r < a || c.getComponent(k) - r > hi[k]); };
    root.traverse(o => {
      const g = o.geometry, m = [].concat(o.material)[0];
      if (!o.isMesh || !g?.attributes?.position || o.userData.mirror) return;
      const { position: P, aPart: T } = g.attributes, I = g.index?.array, c = P.count, e = M.multiplyMatrices(inv, o.matrixWorld).elements;
      if (!m.transparent && far(g)) return;
      const p = numbers(P), q = new Float32Array(c * 3);
      for (let i = 0, j = 0; i < c * 3; i += 3, j += P.itemSize) {
        const x = p[j], y = p[j + 1], z = p[j + 2];
        q[i] = e[0] * x + e[4] * y + e[8] * z + e[12]; q[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; q[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      }
      if (m.transparent) {
        if (T) for (let i = 0; i < c; i++) { const id = Math.floor(T.getX(i) / STRIDE); if (this.panes.has(id)) { if (!glass.has(id)) glass.set(id, []); glass.get(id).push([q[i * 3], q[i * 3 + 1], q[i * 3 + 2]]); } }
        return;
      }
      for (let t = 0, end = I ? I.length : c; t < end; t += 3) {
        const a = (I ? I[t] : t) * 3, b = (I ? I[t + 1] : t + 1) * 3, d = (I ? I[t + 2] : t + 2) * 3;
        let out = false, long = 0;
        for (let k = 0; k < 3; k++) {
          if (Math.max(q[a + k], q[b + k], q[d + k]) < lo[k] || Math.min(q[a + k], q[b + k], q[d + k]) > hi[k]) { out = true; break; }
          long = Math.max(long, Math.abs(q[a + k] - q[b + k]), Math.abs(q[b + k] - q[d + k]), Math.abs(q[d + k] - q[a + k]));
        }
        if (out) continue;
        const N = Math.ceil(long / step);
        for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) {
          const u = N ? i / N : 0, v = N ? j / N : 0, w = 1 - u - v, s = at(q[a] * w + q[b] * u + q[d] * v, q[a + 1] * w + q[b + 1] * u + q[d + 1] * v, q[a + 2] * w + q[b + 2] * u + q[d + 2] * v);
          if (s >= 0) solid[s] = 1;
        }
      }
    });
    const W = this.windows(glass, B);
    if (!W.length) return;
    const within = (x, y, z) => B.some(b => x > b[0] && x < b[1] && y > b[2] && y < b[3] && z > b[4] && z < b[5]) && W.every(w => (x - w.O.x) * w.W.x + (y - w.O.y) * w.W.y + (z - w.O.z) * w.W.z > 0.01);
    const air = new Uint8Array(solid.length), todo = [];
    const spot = i => { const x = i % n[0], y = Math.floor(i / n[0]) % n[1], z = Math.floor(i / n[0] / n[1]); return [lo[0] + (x + 0.5) * VOX, lo[1] + (y + 0.5) * VOX, lo[2] + (z + 0.5) * VOX, x, y, z]; };
    const seed = at(eye.x, eye.y, eye.z);
    if (seed >= 0) { air[seed] = 1; todo.push(seed); }
    const D = [1, -1, n[0], -n[0], n[0] * n[1], -n[0] * n[1]];
    while (todo.length) {
      const i = todo.pop(), [, , , x, y, z] = spot(i);
      for (let k = 0; k < 6; k++) {
        if (k === 0 && x === n[0] - 1 || k === 1 && !x || k === 2 && y === n[1] - 1 || k === 3 && !y || k === 4 && z === n[2] - 1 || k === 5 && !z) continue;
        const j = i + D[k];
        if (air[j] || solid[j]) continue;
        const p = spot(j);
        if (!within(p[0], p[1], p[2])) continue;
        air[j] = 1; todo.push(j);
      }
    }
    const c = lo.map((a, k) => Math.max(2, Math.ceil((hi[k] - a) / CELL))), size = lo.map((a, k) => (hi[k] - a) / c[k]), cells = c[0] * c[1] * c[2], see = new Float32Array(cells * MOST), good = new Uint8Array(cells);
    const aims = W.map(w => { const r = []; for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const u = (i + 0.5) / 2 - 1, v = (j + 0.5) * 2 / 3 - 1; r.push([w.O.x + w.U.x * u + w.V.x * v + w.W.x * 0.05, w.O.y + w.U.y * u + w.V.y * v + w.W.y * 0.05, w.O.z + w.U.z * u + w.V.z * v + w.W.z * 0.05]); } return r; });
    for (let k = 0; k < c[2]; k++) for (let j = 0; j < c[1]; j++) for (let i = 0; i < c[0]; i++) {
      const cx = lo[0] + (i + 0.5) * size[0], cy = lo[1] + (j + 0.5) * size[1], cz = lo[2] + (k + 0.5) * size[2], id = i + c[0] * (j + c[1] * k);
      let best = -1, bd = 9;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) { const s = at(cx + a * VOX, cy + b * VOX, cz + d * VOX), r = a * a + b * b + d * d; if (s >= 0 && air[s] && r < bd) { bd = r; best = s; } }
      if (best < 0) continue;
      good[id] = 1;
      const [px, py, pz] = spot(best);
      for (let w = 0; w < W.length; w++) {
        let open = 0;
        for (const [tx, ty, tz] of aims[w]) {
          const dx = tx - px, dy = ty - py, dz = tz - pz, L = Math.hypot(dx, dy, dz), N = Math.floor(L / (VOX * 0.9));
          let free = true;
          for (let q = 1; q < N; q++) { const f = q / N, s = at(px + dx * f, py + dy * f, pz + dz * f); if (s >= 0 && solid[s] && s !== best) { free = false; break; } }
          if (free) open++;
        }
        see[id * MOST + w] = open / aims[w].length;
      }
    }
    for (let pass = 0; pass < 12; pass++) {
      const add = [];
      for (let k = 0; k < c[2]; k++) for (let j = 0; j < c[1]; j++) for (let i = 0; i < c[0]; i++) {
        const id = i + c[0] * (j + c[1] * k);
        if (good[id]) continue;
        const sum = new Float32Array(MOST); let m = 0;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) {
          const x = i + a, y = j + b, z = k + d;
          if (x < 0 || y < 0 || z < 0 || x >= c[0] || y >= c[1] || z >= c[2]) continue;
          const q = x + c[0] * (y + c[1] * z);
          if (!good[q]) continue;
          const f = 1 / (a * a + b * b + d * d); m += f;
          for (let w = 0; w < MOST; w++) sum[w] += see[q * MOST + w] * f;
        }
        if (m) add.push([id, sum.map(v => v / m)]);
      }
      if (!add.length) break;
      for (const [id, s] of add) { good[id] = 1; see.set(s, id * MOST); }
    }
    const data = new Uint8Array(cells * MOST);
    for (let id = 0; id < cells; id++) for (let w = 0; w < MOST; w++) data[((w >> 2) * cells + id) * 4 + (w & 3)] = Math.round(see[id * MOST + w] * 255);
    const tex = new THREE.Data3DTexture(data, c[0], c[1], c[2] * 2);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.unpackAlignment = 1; tex.needsUpdate = true;
    U.tCab.value = tex;
    U.uCabLo.value.fromArray(lo); U.uCabK.value.set(1 / (hi[0] - lo[0]), 1 / (hi[1] - lo[1]), 1 / (hi[2] - lo[2])); U.uCabS.value.set(0.5 / c[0], 0.5 / c[1], 0.5 / c[2]);
    [B[0], B[1] || B[0]].forEach((b, i) => { U.uCabBox.value[i * 2].set(b[0], b[2], b[4]); U.uCabBox.value[i * 2 + 1].set(b[1], b[3], b[5]); });
    W.forEach((w, i) => { U.uCabO.value[i].copy(w.O); U.uCabU.value[i].copy(w.U); U.uCabV.value[i].copy(w.V); U.uCabW.value[i].copy(w.W); });
    U.uCabN.value = W.length;
    for (const k of ['uCabBox', 'uCabO', 'uCabU', 'uCabV', 'uCabW']) U[k].value.rev++;
    this.air = { data, c, lo, size, W };
  }

  windows(glass, B) {
    const cz = (Math.min(...B.map(b => b[4])) + Math.max(...B.map(b => b[5]))) / 2, groups = new Map(), box = p => [0, 1, 2].map(k => [Math.min(...p.map(v => v[k])), Math.max(...p.map(v => v[k]))]);
    const list = [...glass.values()].map(p => { const b = box(p), s = b.map(([a, c]) => c - a); return { p, b, kind: s[1] < 0.4 * Math.min(s[0], s[2]) ? 'roof' : s[2] < s[0] ? (b[2][0] + b[2][1] < 2 * cz ? 'front' : 'back') : b[0][0] + b[0][1] < 0 ? 'left' : 'right' }; });
    for (const side of ['left', 'right']) { const own = list.filter(w => w.kind === side).sort((a, b) => a.b[2][0] - b.b[2][0]); own.slice(1).forEach(w => { w.kind += 'Behind'; }); }
    for (const w of list) groups.set(w.kind, [...(groups.get(w.kind) || []), ...w.p]);
    const middle = new V3((B[0][0] + B[0][1]) / 2, (B[0][2] + B[0][3]) / 2, cz), out = [];
    for (const [kind, p] of groups) {
      const b = box(p), m = b.map(([a, c]) => (a + c) / 2), h = b.map(([a, c]) => (c - a) / 2), O = new V3(...m), U = new V3(), V = new V3();
      if (kind === 'roof') { const [k, a, d] = fit(p.map(v => [1, v[2], v[0]]), p.map(v => v[1])); O.y = k + a * m[2] + d * m[0]; U.set(h[0], d * h[0], 0); V.set(0, a * h[2], h[2]); }
      else if (kind === 'front' || kind === 'back') { const [k, a, d] = fit(p.map(v => [1, v[1], v[0]]), p.map(v => v[2])); O.z = k + a * m[1] + d * m[0]; U.set(h[0], 0, d * h[0]); V.set(0, h[1], a * h[1]); }
      else { const [k, a, d] = fit(p.map(v => [1, v[1], v[2]]), p.map(v => v[0])); O.x = k + a * m[1] + d * m[2]; U.set(d * h[2], 0, h[2]); V.set(a * h[1], h[1], 0); }
      const N = new V3().crossVectors(U, V).normalize();
      if (N.dot(middle.clone().sub(O)) < 0) N.negate();
      out.push({ kind, O, U, V, W: N });
    }
    return out.slice(0, MOST);
  }
}
