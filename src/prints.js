import * as THREE from 'three';

const SEG = 600, I = 20, STEP = 0.2, WHEELS = 8, WIDE = 1.6;
const STYLES = { mud: 0, road: 1, gravel: 2, chevron: 3 };
const PRESS = { Dirt: [0.85, 1], Grass: [0.4, 0.4], Mud: [1, 1], Sand: [1, 0.8] };

const VERT = `
attribute vec4 a0, a1, a2, a3, a4;
varying vec4 vPos;
varying vec2 vM;
varying vec3 vK;
varying vec4 vSh;
varying vec2 vF;
uniform float uHead[${WHEELS}];
uniform float uShadowOn, uHalfW;
uniform mat4 uShadowMat[2];
uniform vec4 uCascade[2];
void main() {
  float s = position.x, t = position.y, age = uHead[int(a4.y + 0.5)] - a4.x;
  vec3 W = mix(mix(a0.xyz, a1.xyz, s), mix(a2.xyz, a3.xyz, s), t);
  vec4 mv = viewMatrix * vec4(W, 1.0);
  float d = length(mv.xyz), k = mix(a1.w, a3.w, t) * (1.0 - smoothstep(${(SEG * 0.75).toFixed(1)}, ${(SEG - 2).toFixed(1)}, age)) * (1.0 - smoothstep(45.0, 80.0, d));
  vK = vec3(k, a4.z, a4.w);
  vM = vec2((s * 2.0 - 1.0) * uHalfW * ${WIDE.toFixed(2)}, mix(a0.w, a2.w, t));
  vec2 f = a2.xz + a3.xz - a0.xz - a1.xz;
  vF = f / max(length(f), 1e-5);
  vPos = vec4(W, 1.0);
  vSh = vec4(0.0);
  if (uShadowOn > 0.5) for (int i = 1; i >= 0; i--) {
    if (-mv.z >= uCascade[i].x && -mv.z < uCascade[i].y) {
      vec4 q = uShadowMat[i] * vec4(W, 1.0);
      q.xyz /= q.w;
      vSh = vec4(q.xy, q.z - 0.0004, 1.0);
      break;
    }
  }
  gl_Position = k > 0.003 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FRAG = `
precision highp sampler2DShadow;
varying vec4 vPos;
varying vec2 vM;
varying vec3 vK;
varying vec4 vSh;
varying vec2 vF;
uniform int uStyle;
uniform float uHalfW, uAmbFloor, uHere;
uniform vec3 uSun, uAmb, uSunDir;
uniform sampler2D tHere;
uniform sampler2DShadow tShadow;
float bar(vec2 p, vec2 h, float s) { vec2 d = abs(p) - h; return 1.0 - smoothstep(-s, s, max(d.x, d.y)); }
float rep(float x, float p) { return mod(x, p) - 0.5 * p; }
float tread(vec2 m, float s) {
  float a = abs(m.x), side = m.x < 0.0 ? 0.0 : 1.0, w = uHalfW;
  if (uStyle == 0) {
    float y = m.y + side * 0.06, k = a / w * 0.133;
    float lug = max(bar(vec2(k - 0.088, rep(y + k * 0.12, 0.12)), vec2(0.0425, 0.037), s), bar(vec2(k - 0.129, rep(y, 0.12)), vec2(0.012, 0.028), s));
    vec2 c = vec2(k - 0.022, rep(y + 0.055, 0.12));
    return max(lug, bar(vec2(c.x * 0.92 - c.y * 0.39, c.x * 0.39 + c.y * 0.92), vec2(0.024, 0.022), s));
  }
  if (uStyle == 1) {
    float x = a / w, rib = max(bar(vec2(x - 0.2, 0.0), vec2(0.15, 1.0), s * 5.0), bar(vec2(x - 0.6, 0.0), vec2(0.15, 1.0), s * 5.0));
    float sipe = bar(vec2(0.0, rep(m.y + a * 0.35, 0.034)), vec2(1.0, 0.0022), s);
    return max(rib * (1.0 - 0.8 * sipe), bar(vec2(x - 0.92, rep(m.y + side * 0.02, 0.04) / w), vec2(0.09, 0.0145 / w), s * 6.0));
  }
  if (uStyle == 2) {
    float x = m.x / w * 1.5, row = floor(x + 0.5);
    return bar(vec2((x - row) * w / 1.5, rep(m.y + row * 0.019 + (x - row) * 0.012, 0.056)), vec2(w * 0.27, 0.019), s);
  }
  return bar(vec2(a - w * 0.56, rep(m.y + a * 0.95 + side * 0.08, 0.16)), vec2(w * 0.46, 0.03), s);
}
float shape(vec2 m, float s, float deep) {
  float x = abs(m.x) / uHalfW;
  float w = sin(m.y * 7.3 + sign(m.x) * 2.0) * sin(m.y * 17.9 + 1.3) + 0.5 * sin(m.y * 41.0 + m.x * 30.0);
  x += w * 0.035;
  float rut = 1.0 - smoothstep(0.86, 1.1, x), lip = smoothstep(0.9, 1.16, x) * (1.0 - smoothstep(1.16, 1.55, x)) * (0.7 + 0.35 * w);
  return -tread(m, s) * rut * 0.013 * (1.0 - vK.z) - rut * deep * 0.02 + lip * deep * 0.013;
}
void main() {
  vec2 fw = fwidth(vM);
  float f = max(fw.x, fw.y), s = max(0.004, 0.8 * f), det = 1.0 - smoothstep(0.012, 0.04, f), k = vK.x, deep = vK.y;
  float x = abs(vM.x) / uHalfW, in_ = 1.0 - smoothstep(0.86, 1.06, x);
  float occ = in_ * (0.17 + 0.14 * deep);
  vec2 g = vec2(0.0);
  if (det > 0.01) {
    float e = max(0.004, f), h = shape(vM, s, deep), hx = shape(vM + vec2(e, 0.0), s, deep), hy = shape(vM + vec2(0.0, e), s, deep);
    g = vec2(hx - h, hy - h) / e * det;
    float t = tread(vM, s);
    occ += in_ * (t - 0.45) * 0.2 * det * (1.0 - vK.z);
  }
  float sun = 1.0;
  if (vSh.w > 0.5 && vSh.x > 0.0 && vSh.x < 1.0 && vSh.y > 0.0 && vSh.y < 1.0 && vSh.z < 1.0) sun = texture(tShadow, vSh.xyz);
  vec3 amb = max(uHere > 0.5 ? texelFetch(tHere, ivec2(0, 0), 0).rgb : uAmb, vec3(uAmbFloor));
  const vec3 L = vec3(0.2126, 0.7152, 0.0722);
  float S = dot(uSun, L) * 1.6 * max(uSunDir.y, 0.0) * sun, share = S / (S + dot(amb, L) + 1e-4);
  vec2 right = vec2(-vF.y, vF.x), slope = right * g.x + vF * g.y;
  float tilt = clamp(-dot(slope, uSunDir.xz) / max(uSunDir.y, 0.22), -0.75, 0.9);
  vec3 c = vec3(1.0 - occ * k) * (1.0 + tilt * share * k * (0.55 + 0.45 * deep));
  gl_FragColor = vec4(c * mix(vec3(1.0), vec3(1.0, 0.985, 0.955), in_ * k), 1.0);
}`;

const _l = new THREE.Vector3(), _r = new THREE.Vector3();

export class Prints {
  constructor(scene, terrain, light, { style = 'mud', width = 0.267, wheels = 4 } = {}) {
    this.terrain = terrain;
    this.half = width / 2;
    this.n = Math.min(WHEELS, wheels);
    this.data = new Float32Array(this.n * SEG * I);
    this.wheel = Array.from({ length: this.n }, () => ({ on: false, seq: 0, v: 0, k: 0, l: new THREE.Vector3(), r: new THREE.Vector3(), c: new THREE.Vector3() }));
    this.wet = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, I).setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 5; i++) g.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4));
    g.instanceCount = this.n * SEG;
    this.head = new Float32Array(WHEELS);
    const { uSun, uAmb, uSunDir, tHere, uHere, uAmbFloor, tShadow, uShadowOn, uShadowMat, uCascade } = light;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uSun, uAmb, uSunDir, tHere, uHere, uAmbFloor, tShadow, uShadowOn, uShadowMat, uCascade, uHead: { value: this.head }, uHalfW: { value: this.half }, uStyle: { value: STYLES[style] ?? 0 } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -2,
      blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0.6;
    scene.add(this.mesh);
  }

  edges(w, l, r) {
    const T = this.terrain, h = this.half * WIDE, y = (p) => { p.y = T.surfaceHeight(p.x, p.z) + 0.012; };
    l.copy(w.P).addScaledVector(w.sc, -h); r.copy(w.P).addScaledVector(w.sc, h);
    y(l); y(r);
  }

  write(i, s, l, r, k, v, deep, smear) {
    const o = (i * SEG + s.seq % SEG) * I, d = this.data;
    d[o] = s.l.x; d[o + 1] = s.l.y; d[o + 2] = s.l.z; d[o + 3] = s.v;
    d[o + 4] = s.r.x; d[o + 5] = s.r.y; d[o + 6] = s.r.z; d[o + 7] = s.k;
    d[o + 8] = l.x; d[o + 9] = l.y; d[o + 10] = l.z; d[o + 11] = v;
    d[o + 12] = r.x; d[o + 13] = r.y; d[o + 14] = r.z; d[o + 15] = k;
    d[o + 16] = s.seq; d[o + 17] = i; d[o + 18] = deep; d[o + 19] = smear;
    this.buf.addUpdateRange(o, I);
    this.buf.needsUpdate = true;
  }

  step(vehicle, live = false) {
    if (live) this.head.forEach((_, i) => { if (this.wheel[i]) this.head[i] = this.wheel[i].seq; });
    const waterAt = vehicle.hydro?.depth;
    for (let i = 0; i < this.n; i++) {
      const w = vehicle.wheels[i], s = this.wheel[i], press = PRESS[w.surf?.name];
      if (!w.contact || !w.ground || !press || w.FnAvg < 400 || waterAt?.[i] > 0.05) { s.on = false; continue; }
      const dist = Math.hypot(w.P.x - s.c.x, w.P.z - s.c.z);
      if (s.on && dist > 1.5) s.on = false;
      if (s.on && dist < (live ? 0.02 : STEP)) continue;
      const soft = press[0] + (press[1] - press[0]) * this.wet, load = Math.min(1.15, 0.75 + 0.25 * w.FnAvg / 5200);
      const k = soft * load, slip = Math.min(1, (w.slipVel || 0) / Math.max(1.5, Math.abs(w.vcx) * 0.6 + 0.5)), deep = Math.min(1.6, w.sink * 14);
      this.edges(w, _l, _r);
      if (!s.on) { s.on = true; s.seq++; s.v = 0; s.k = 0; s.l.copy(_l); s.r.copy(_r); s.c.copy(w.P); continue; }
      const v = s.v + dist * (Math.sign(w.vcx) || 1);
      this.write(i, s, _l, _r, k, v, deep, slip);
      if (live) continue;
      s.seq++; s.v = v % 96; s.k = k; s.l.copy(_l); s.r.copy(_r); s.c.copy(w.P);
    }
  }

  shift(dx, dz) {
    const d = this.data;
    for (let o = 0; o < d.length; o += I) for (let q = 0; q < 16; q += 4) { d[o + q] -= dx; d[o + q + 2] -= dz; }
    for (const s of this.wheel) for (const p of [s.l, s.r, s.c]) { p.x -= dx; p.z -= dz; }
    this.buf.clearUpdateRanges();
    this.buf.needsUpdate = true;
  }
}
