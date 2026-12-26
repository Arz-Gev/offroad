import * as THREE from 'three';
import { LAMP_AIR, LAMP_AIR_GLSL } from './render/lampAir.js';
import { ORDER } from './render/order.js';

export const WATER = 0, MUD = 1, CRUMB = 2;
export const CLOSE = 10;
const MAX = 32768, F = 12, WATCH = 256, C = CLOSE, STEPS = [0.03, 0.07, 0.12, 0.19, 0.29, 0.43, 0.62, 0.9];
export const DENSE = [2.25e-4, 1.3e-4, 1.4e-4];
const rnd = Math.random, clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

function landing(k, g, c, h, t) {
  for (let i = 0; i < 4; i++) {
    const e = Math.exp(-k * t), d = -g + c * k * e;
    t = d < -1e-3 ? t - (h - g * t + c * (1 - e)) / d : t * 1.5;
    if (!(t > 0.01)) return 0.01;
    if (t > 6) return 6;
  }
  return t;
}

export const dye = (r, g, b) => Math.round(Math.sqrt(clamp(r, 0, 1)) * 255) + 256 * Math.round(Math.sqrt(clamp(g, 0, 1)) * 255) + 65536 * Math.round(Math.sqrt(clamp(b, 0, 1)) * 255);

export const DROP_VERT = `
precision highp sampler2DShadow;
varying vec2 vQ, vDir;
varying vec4 vC, vS;
varying vec3 vSun, vAmb, vSunV, vUpV;
varying vec2 vGlow;
uniform float uTime, uShut, uHalf, uShadowOn, uHere;
uniform vec3 uEyeV, uSunDir, uSun, uAmb;
uniform mat4 uShadowMat[2], uCarInv;
uniform vec4 uCascade[2];
uniform sampler2D tHere;
uniform sampler2DShadow tShadow;
${LAMP_AIR_GLSL}
void none() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vQ = vDir = vGlow = vec2(0.0); vC = vS = vec4(0.0); vSun = vAmb = vSunV = vUpV = vec3(0.0);
}
vec3 dyed(float c) { vec3 k = vec3(mod(c, 256.0), mod(floor(c / 256.0), 256.0), floor(c / 65536.0)) / 255.0; return k * k; }
void drop(vec3 P, vec3 V, float rad, float kind, float seed, vec3 col, float alpha, float age) {
  vec3 a = (viewMatrix * vec4(P, 1.0)).xyz;
  if (a.z > -0.12) return;
  vec3 b = a - mat3(viewMatrix) * (V - uEyeV) * uShut * (kind > 2.5 ? 3.2 : 1.0);
  b.z = min(b.z, -0.12);
  float f = projectionMatrix[1][1] * uHalf, r = rad / -a.z, R = max(r, 0.62 / f);
  vec2 pa = a.xy / -a.z, pb = b.xy / -b.z, d = pa - pb;
  float L = length(d), hl = 0.5 * (kind > 2.5 ? min(L, 7.0 * R) : L), own = kind > 0.5 && kind < 1.5 ? 2.4 * fract(seed * 5.7) * fract(seed * 5.7) : 0.0;
  if (kind > 0.5 && kind < 2.5) R *= mix(1.0, 1.3, smoothstep(0.6, 0.16, 1.0 / (f * R)));
  hl += own * r;
  vDir = L > 1e-6 ? d / L : vec2(0.0, 1.0);
  float pad = 1.0 / (f * R), cover = (3.14 * r * r + 2.0 * r * L) / (3.14 * R * R + 2.0 * R * L), bare = sqrt((2.0 * R) / (2.0 * R + L));
  vec2 q = vec2(position.x * (hl + R * (1.0 + pad)), position.y * R * (1.0 + pad)), s = 0.5 * (pa + pb) + vDir * q.x + vec2(-vDir.y, vDir.x) * q.y;
  float z = 0.5 * (a.z + b.z);
  gl_Position = projectionMatrix * vec4(s * -z, z, 1.0);
  vQ = q / R;
  vS = vec4(hl / R, pad, kind, seed);
  vC = vec4(col, alpha * cover * mix(bare, 1.0, kind < 0.5 ? 0.0 : kind > 2.5 ? 0.8 : kind > 1.5 ? 0.35 : 0.6) * smoothstep(0.2, 0.75 + 2.0 * rad, -a.z));
  float sh = 1.0;
  if (uShadowOn > 0.5) for (int i = 1; i >= 0; i--) {
    if (-a.z >= uCascade[i].x && -a.z < uCascade[i].y) {
      vec4 h = uShadowMat[i] * vec4(P, 1.0);
      h.xyz /= h.w;
      if (h.x > 0.0 && h.x < 1.0 && h.y > 0.0 && h.y < 1.0 && h.z < 1.0) sh = texture(tShadow, vec3(h.xy, h.z - 0.0006));
      break;
    }
  }
  vec3 look = normalize(P - cameraPosition);
  vSun = uSun * sh;
  vAmb = (uHere > 0.5 ? max(texelFetch(tHere, ivec2(0, 0), 0).rgb, 0.0) : uAmb) + lampAir(P, look);
  vSunV = mat3(viewMatrix) * uSunDir; vUpV = mat3(viewMatrix) * vec3(0.0, 1.0, 0.0);
  float to = max(dot(look, uSunDir), 0.0);
  vGlow = vec2(0.12 + 2.6 * pow(to, 10.0) + 0.35 * to * to, age);
}`;

export const DROP_FRAG = `
varying vec2 vQ, vDir;
varying vec4 vC, vS;
varying vec3 vSun, vAmb, vSunV, vUpV;
varying vec2 vGlow;
float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7)), dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7)), dot(i + 1.0, vec2(127.1, 311.7)))) * 43758.5);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
vec3 beads(vec2 p, float fill, float s) {
  vec2 i = floor(p), f = fract(p) - 0.5;
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i, vec2(269.5, 183.3)), dot(i, vec2(419.2, 371.9)), dot(i, vec2(83.7, 219.1)))) * 43758.5);
  float r = 0.16 + 0.32 * h.x * (0.5 + 0.5 * h.x);
  vec2 d = (f - (h.yz - 0.5) * (1.0 - 2.0 * r)) / r;
  return h.w < fill ? vec3(smoothstep(1.0, 0.5, length(d)), d) : vec3(0.0);
}
void main() {
  float pad = vS.y, big = smoothstep(0.6, 0.16, pad), seed = vS.w * 6.283;
  vec2 p = vec2(max(abs(vQ.x) - vS.x, 0.0) * sign(vQ.x), vQ.y);
  float d = length(p), grit = 0.5;
  vec3 c;
  float a;
  if (vS.z > 2.5) {
    vec2 q = vec2(vQ.x * 0.62, vQ.y) + seed * 17.0;
    float e = min(1.0, length(vec2(vQ.x / (vS.x + 1.0), vQ.y))), near = smoothstep(0.34, 0.07, pad), old = vGlow.y, thick = (1.0 - e * e) * (1.0 - 0.55 * old);
    float n = n2(q * 1.7), film = 0.75 * smoothstep(0.18, 0.75, n + 0.45 - 0.75 * e - 0.8 * old);
    vec3 b = beads(q * 2.3, 0.95 * thick + 0.06, 1.0), s = beads(q * 5.1 + 7.0, 1.1 * thick + 0.05, 0.0);
    float full = max(b.x, s.x * 0.9);
    a = mix(0.62 * thick, max(full, film * (1.0 - 0.35 * old)), near) * smoothstep(1.0, 0.86, e) * vC.a;
    if (a < 0.004) discard;
    vec2 g = b.x > s.x * 0.9 ? b.yz : s.yz;
    float up = dot(vDir * g.x + vec2(-vDir.y, vDir.x) * g.y, vUpV.xy), sun = dot(vDir * g.x + vec2(-vDir.y, vDir.x) * g.y, vSunV.xy), k = near * full / max(full + film, 1e-3);
    float lit = mix(0.42 + 0.4 * n, 0.62 - 0.42 * up, k);
    c = vC.rgb * (vAmb * (0.52 + 0.72 * lit) + vSun * (0.18 + 0.58 * lit + 0.6 * vGlow.x)) + vSun * (k * 1.1 * smoothstep(0.35, 0.75, sun));
    gl_FragColor = vec4(c * a, a);
    return;
  }
  if (vS.z > 0.5) {
    bool mud = vS.z < 1.5;
    vec2 g = vQ * vec2(mud ? 0.8 : 1.3, 1.3) + seed * 11.0;
    if (big > 0.0) {
      float lobe = n2(g), fine = n2(g * 3.1 + 5.0);
      grit = 0.55 * lobe + 0.45 * fine;
      if (mud) d = length(vec2(p.x, p.y / mix(1.0, 0.25 + 0.75 * smoothstep(-1.0, 0.45, vQ.x / (vS.x + 1.0)), big * min(1.0, vS.x))));
      d *= 1.0 + big * ((mud ? 0.95 : 0.8) * lobe * lobe + (mud ? 0.3 : 0.45) * fine);
    }
  }
  a = smoothstep(1.0 + pad, max(0.0, 1.0 - pad), d) * vC.a;
  if (a < 0.004) discard;
  float z = sqrt(max(0.0, 1.0 - min(d * d, 1.0)));
  vec3 n = vec3(vDir * p.x + vec2(-vDir.y, vDir.x) * p.y, z);
  float up = dot(n, vUpV) * big, s = dot(n, vSunV), spec = max(dot(reflect(vec3(0.0, 0.0, -1.0), normalize(n + 1e-4)), vSunV), 0.0);
  if (vS.z < 0.5) {
    float rim = pow(1.0 - z, 3.0) * big;
    c = vC.rgb * (vAmb * (mix(1.45, 0.62, smoothstep(-0.75, 0.6, up)) + 0.45 * rim) + vSun * vGlow.x) + vSun * (3.2 * big * pow(spec, 48.0) + 0.05);
    a *= 0.72 + 0.28 * rim;
  } else {
    float lit = mix(0.42, max(s, 0.0) + 0.08, big), wet = vS.z < 1.5 ? 1.0 : 0.0;
    c = vC.rgb * (0.62 + 0.76 * grit) * (vAmb * (0.72 + 0.34 * up) + vSun * lit) + wet * (vSun * 0.5 * pow(spec, 26.0) * big + vAmb * (0.035 + 0.16 * pow(1.0 - z, 3.0) * big));
  }
  gl_FragColor = vec4(c * a, a);
}`;

const VERT = `
attribute vec4 iA, iB, iC;
uniform vec3 uGust, uCab[2];
${DROP_VERT}
void main() {
  none();
  float t = uTime - iA.w;
  if (t < 0.0 || t > iC.y) return;
  float k = iC.x, e = exp(-k * t);
  vec3 vt = vec3(uGust.x, -9.81 / k, uGust.z), dv = iB.xyz - vt, P = iA.xyz + vt * t + dv * ((1.0 - e) / k);
  vec3 o = abs((uCarInv * vec4(P, 1.0)).xyz - uCab[0]) - uCab[1];
  if (max(o.x, max(o.y, o.z)) < 0.0) return;
  float seed = fract(iC.w);
  drop(P, vt + dv * e, iB.w, floor(iC.w), seed, dyed(iC.z) * (0.8 + 0.4 * fract(seed * 7.31)), 1.0, 0.0);
}`;

export const dropUniforms = light => ({
  ...Object.fromEntries(['uSun', 'uAmb', 'uSunDir', 'tHere', 'uHere', 'tShadow', 'uShadowOn', 'uShadowMat', 'uCascade', 'uCarInv'].map(n => [n, light[n]])), ...LAMP_AIR,
  uTime: { value: 0 }, uShut: { value: 1 / 320 }, uHalf: { value: 540 }, uEyeV: { value: new THREE.Vector3() }, uGust: { value: new THREE.Vector3() },
});
export const dropMaterial = (uniforms, vertexShader) => new THREE.ShaderMaterial({
  uniforms, vertexShader, fragmentShader: DROP_FRAG, transparent: true, depthWrite: false,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
});

export class Spray {
  constructor(scene, { light, wind, ground, waterAt = null }) {
    this.a = new Float32Array(MAX * F);
    this.cap = MAX; this.head = 0; this.high = 0; this.t = 0; this.last = 0; this.fresh = 0; this.cut = [];
    this.amount = this.grow = 1; this.enabled = true; this.gx = this.gz = 0; this.pane = null; this.struck = [];
    this.ground = ground; this.waterAt = waterAt; this.wind = wind;
    this.eye = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, fresh: true };
    this.body = null; this.m = new Float64Array(12); this.boxes = []; this.at = new Float64Array(3);
    this.watch = new Int32Array(WATCH); this.nw = 0; this.close = new Float32Array(WATCH * C); this.nc = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf = new THREE.InstancedInterleavedBuffer(this.a, F).setUsage(THREE.DynamicDrawUsage);
    ['iA', 'iB', 'iC'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0;
    this.mat = dropMaterial({ ...dropUniforms(light), uCab: { value: [new THREE.Vector3(), new THREE.Vector3(1e-3, 1e-3, 1e-3)] } }, VERT);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = ORDER.spray;
    scene.add(this.mesh);
  }

  setEnabled(on) { this.enabled = on; this.mesh.visible = on; if (!on) this.clear(); }

  setAmount(k) { this.amount = k; this.grow = Math.pow(k, -0.25); this.cap = Math.min(MAX, Math.max(1024, Math.round(MAX * k))); this.clear(); }

  clear() { this.head = this.high = this.nw = this.nc = this.fresh = this.cut.length = this.struck.length = 0; this.t = this.last = 0; this.mesh.geometry.instanceCount = 0; }

  many(n) { n *= this.amount; return Math.floor(n) + (rnd() < n % 1 ? 1 : 0); }

  begin(v) {
    const e = this.m, q = v.quat, { x, y, z, w } = q;
    e[0] = 1 - 2 * (y * y + z * z); e[1] = 2 * (x * y + z * w); e[2] = 2 * (x * z - y * w);
    e[3] = 2 * (x * y - z * w); e[4] = 1 - 2 * (x * x + z * z); e[5] = 2 * (y * z + x * w);
    e[6] = 2 * (x * z + y * w); e[7] = 2 * (y * z - x * w); e[8] = 1 - 2 * (x * x + y * y);
    if (this.body === v) return;
    this.body = v; this.boxes = v.P.colliders;
    const cab = this.boxes.reduce((a, b) => (b[3] * b[4] * b[5] > a[3] * a[4] * a[5] ? b : a)), [c, h] = this.mat.uniforms.uCab.value;
    c.set(cab[0], cab[1], cab[2]); h.set(cab[3] - 0.05, cab[4] - 0.05, cab[5] - 0.05);
  }

  inside(x, y, z, vx, vy, vz, k, g, t) {
    const v = this.body, m = this.m, q = (1 - Math.exp(-k * t)) / k, L = v.vel, P = v.pos, wx = this.gx, wz = this.gz;
    const a = x + wx * t + (vx - wx) * q - P.x - L.x * t, b = y - g * t + (vy + g) * q - P.y - L.y * t, c = z + wz * t + (vz - wz) * q - P.z - L.z * t;
    const lx = this.at[0] = a * m[0] + b * m[1] + c * m[2], ly = this.at[1] = a * m[3] + b * m[4] + c * m[5], lz = this.at[2] = a * m[6] + b * m[7] + c * m[8];
    for (const o of this.boxes) if (Math.abs(lx - o[0]) < o[3] && Math.abs(ly - o[1]) < o[4] && Math.abs(lz - o[2]) < o[5]) return true;
    return false;
  }

  put(kind, x, y, z, vx, vy, vz, r, col, { back = 0, own = true, life = 0, light = 1 } = {}) {
    if (!this.enabled) return -1;
    const E = this.eye, wx = this.gx, wz = this.gz, sp = Math.sqrt(vx * vx + vy * vy + vz * vz), k = clamp(DENSE[kind] * light * (0.6 * sp + 3) / r, 0.25, 16), g = 9.81 / k;
    if (!life) {
      const c = (vy + g) / k;
      let floor = this.under(x, z);
      life = landing(k, g, c, y - floor, (vy + Math.sqrt(Math.max(0, vy * vy + 19.62 * (y - floor)))) / 9.81 + 0.02);
      if (Math.abs(vx) + Math.abs(vz) > 1 && life > 0.12) {
        const q = (1 - Math.exp(-k * life)) / k, f2 = this.under(x + wx * life + (vx - wx) * q, z + wz * life + (vz - wz) * q);
        if (Math.abs(f2 - floor) > 0.03) life = landing(k, g, c, y - f2, life);
      }
    }
    const car = own && this.body !== null, near = (x - E.x) ** 2 + (z - E.z) ** 2 < 200;
    let seen = false;
    if (car || near) for (let i = 0; i < STEPS.length; i++) {
      const t = STEPS[i];
      if (t > life) break;
      if (car && this.inside(x, y, z, vx, vy, vz, k, g, t)) {
        let a = i ? STEPS[i - 1] : 0, b = t;
        for (let j = 0; j < 4; j++) { const m = (a + b) / 2; if (this.inside(x, y, z, vx, vy, vz, k, g, m)) b = m; else a = m; }
        life = b;
        const G = this.pane;
        if (G && this.struck.length < 160) {
          this.inside(x, y, z, vx, vy, vz, k, g, b);
          const [lx, ly, lz] = this.at;
          if (Math.abs(lx) < G.half && ly > G.y0 - 0.04 && ly < G.y1 + 0.04 && lz < G.z1 + 0.1) this.struck.push({ t: this.t - back + b, x: lx, y: ly, r, kind, col });
        }
        break;
      }
      if (near && !seen) {
        const q = (1 - Math.exp(-k * t)) / k, a = x + wx * t + (vx - wx) * q - E.x - E.vx * t, b = y - g * t + (vy + g) * q - E.y - E.vy * t, c = z + wz * t + (vz - wz) * q - E.z - E.vz * t;
        seen = a * a + b * b + c * c < 5;
      }
    }
    if (life - back < 0.012) return -1;
    const i = this.head, o = i * F, A = this.a;
    A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = this.t - back; A[o + 4] = vx; A[o + 5] = vy; A[o + 6] = vz; A[o + 7] = r * this.grow;
    A[o + 8] = k; A[o + 9] = life; A[o + 10] = col; A[o + 11] = kind + 0.001 + 0.998 * rnd();
    this.fresh++;
    if (++this.head >= this.cap) this.head = 0;
    if (i + 1 > this.high) this.high = i + 1;
    if (this.t + life > this.last) this.last = this.t + life;
    if (seen && this.nw < WATCH) this.watch[this.nw++] = i;
    return i;
  }

  strand(kind, n, x, y, z, vx, vy, vz, r, col, opt = {}) {
    const sp = Math.sqrt(vx * vx + vy * vy + vz * vz), w = (opt.loose ?? 0.05) * sp;
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) : 0, f = 1 - (opt.pull ?? 0.4) * u, big = r * (1 - 0.65 * u) * (0.6 + 0.8 * rnd());
      this.put(kind, x, y, z, vx * f + (rnd() - 0.5) * w, vy * f + (rnd() - 0.5) * w, vz * f + (rnd() - 0.5) * w, big, col, opt);
    }
  }

  under(x, z) { const h = this.ground(x, z); if (!this.waterAt) return h; const w = this.waterAt(x, z); return w > h ? w : h; }

  kill(i) { this.a[i * F + 9] = 0; this.cut.push(i); }

  update(dt, camera, half) {
    const E = this.eye, e = camera.matrixWorld.elements, U = this.mat.uniforms, A = this.a, G = this.wind, w = 1.6 * G.z;
    if (dt > 0) {
      const x = (e[12] - E.x) / dt, y = (e[13] - E.y) / dt, z = (e[14] - E.z) / dt;
      if (E.fresh) { E.vx = E.vy = E.vz = 0; E.fresh = false; }
      else if (Math.hypot(x - E.vx, y - E.vy, z - E.vz) < 14 || Math.hypot(x - E.rx, y - E.ry, z - E.rz) < 14) { E.vx = x; E.vy = y; E.vz = z; }
      E.rx = x; E.ry = y; E.rz = z;
    }
    E.x = e[12]; E.y = e[13]; E.z = e[14];
    if (this.t >= this.last && this.high) this.clear();
    this.t += dt;
    U.uTime.value = this.t; U.uHalf.value = half; U.uEyeV.value.set(E.vx, E.vy, E.vz);
    if (!this.high) { this.gx = G.x * w; this.gz = G.y * w; U.uGust.value.set(this.gx, 0, this.gz); }
    this.nc = 0;
    for (let q = 0; q < this.nw;) {
      const i = this.watch[q], o = i * F, t = this.t - A[o + 3], c = this.nc * C;
      if (t > A[o + 9]) { this.watch[q] = this.watch[--this.nw]; continue; }
      q++;
      if (t < 0) continue;
      const k = A[o + 8], x = Math.exp(-k * t), s = (1 - x) / k, g = 9.81 / k, N = this.close;
      N[c] = A[o] + this.gx * t + (A[o + 4] - this.gx) * s; N[c + 1] = A[o + 1] - g * t + (A[o + 5] + g) * s; N[c + 2] = A[o + 2] + this.gz * t + (A[o + 6] - this.gz) * s;
      N[c + 3] = this.gx + (A[o + 4] - this.gx) * x; N[c + 4] = -g + (A[o + 5] + g) * x; N[c + 5] = this.gz + (A[o + 6] - this.gz) * x;
      N[c + 6] = A[o + 7]; N[c + 7] = Math.floor(A[o + 11]); N[c + 8] = A[o + 10]; N[c + 9] = i;
      this.nc++;
    }
  }

  flush() {
    const B = this.buf, all = this.fresh >= this.cap || B.updateRanges.length > 60, from = this.head - this.fresh;
    this.mesh.geometry.instanceCount = this.high;
    if (!this.fresh && !this.cut.length) return;
    if (all) { B.clearUpdateRanges(); B.addUpdateRange(0, this.high * F); }
    else {
      if (from >= 0) B.addUpdateRange(from * F, this.fresh * F); else { B.addUpdateRange((from + this.cap) * F, -from * F); if (this.head) B.addUpdateRange(0, this.head * F); }
      for (const i of this.cut) B.addUpdateRange(i * F, F);
    }
    B.needsUpdate = true;
    this.fresh = this.cut.length = 0;
  }

  shift(dx, dz) {
    const A = this.a, E = this.eye;
    E.x -= dx; E.z -= dz;
    if (!this.high) return;
    for (let i = 0; i < this.high; i++) { A[i * F] -= dx; A[i * F + 2] -= dz; }
    this.fresh = this.cap;
  }
}

export const tint = c => { const q = Math.floor(c), a = (q % 256) / 255, b = (Math.floor(q / 256) % 256) / 255, d = Math.floor(q / 65536) / 255; return [a * a, b * b, d * d]; };
