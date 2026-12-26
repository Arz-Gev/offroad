import * as THREE from 'three';
import { ORDER } from '../render/order.js';
import { BASE } from './clouds.js';

const MAX = 420, BOLT = new THREE.Vector3(0.62, 0.74, 1.0);
const rnd = Math.random, between = (a, b) => a + (b - a) * rnd();

const VERT = `
attribute vec3 aEnd;
attribute vec4 aFx;
uniform float uHalfH, uWide;
varying float vSide, vLit, vDist;
void main() {
  vec4 a = viewMatrix * vec4(position, 1.0), b = viewMatrix * vec4(aEnd, 1.0), at = mix(a, b, aFx.x);
  vec2 dir = normalize(b.xy * -a.z - a.xy * -b.z + vec2(1e-5, 0.0)), side = vec2(-dir.y, dir.x);
  float px = -at.z / (projectionMatrix[1][1] * uHalfH), w = max(aFx.z * uWide, 1.1 * px);
  at.xy += side * aFx.y * w * 3.0 + dir * (aFx.x * 2.0 - 1.0) * w * 0.6;
  vSide = aFx.y * 3.0; vLit = aFx.w * min(1.0, aFx.z * uWide / w * 2.0 + 0.25); vDist = -at.z;
  gl_Position = -at.z > 1.0 ? projectionMatrix * at : vec4(0.0, 0.0, -2.0, 1.0);
}`;
const FRAG = `
uniform vec3 uCol;
uniform float uAir;
varying float vSide, vLit, vDist;
void main() {
  float core = smoothstep(1.0, 0.4, abs(vSide)), halo = exp(-abs(vSide) * 1.9) * (1.0 - smoothstep(2.0, 3.0, abs(vSide))) * 0.16;
  gl_FragColor = vec4(uCol * vLit * (core + halo) * exp(-vDist * uAir), 0.0);
}`;

export class Lightning {
  constructor(ground, halfH) {
    this.ground = ground;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(MAX * 4 * 3), 3));
    g.setAttribute('aEnd', new THREE.Float32BufferAttribute(new Float32Array(MAX * 4 * 3), 3));
    g.setAttribute('aFx', new THREE.Float32BufferAttribute(new Float32Array(MAX * 4 * 4), 4));
    const idx = [];
    for (let i = 0; i < MAX; i++) { const o = i * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3); }
    g.setIndex(idx); g.setDrawRange(0, 0);
    g.instanceCount = 1;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { uHalfH: halfH, uWide: { value: 1 }, uCol: { value: new THREE.Vector3() }, uAir: { value: 0.00012 } },
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = ORDER.life;
    this.over = new THREE.Scene(); this.over.add(this.mesh); this.over.visible = false;
    this.at = new THREE.Vector3(0, -1e5, 0);
    this.live = []; this.coming = []; this.claps = [];
    this.flash = 0; this.glow = 0; this.wait = 3;
  }

  grow(bolt) {
    const P = this.mesh.geometry.getAttribute('position'), E = this.mesh.geometry.getAttribute('aEnd'), F = this.mesh.geometry.getAttribute('aFx');
    let n = 0;
    const seg = (a, b, w, lit) => {
      if (n >= MAX) return;
      for (let c = 0; c < 4; c++) { const k = n * 4 + c; P.setXYZ(k, a[0], a[1], a[2]); E.setXYZ(k, b[0], b[1], b[2]); F.setXYZW(k, c === 1 || c === 2 ? 1 : 0, c < 2 ? -1 : 1, w, lit); }
      n++;
    };
    const path = (a, b, rough, deep) => {
      let p = [a, b];
      for (let k = 0; k < deep; k++) {
        const q = [p[0]];
        for (let i = 1; i < p.length; i++) {
          const u = p[i - 1], v = p[i], l = Math.hypot(v[0] - u[0], v[1] - u[1], v[2] - u[2]) * rough, t = between(0.38, 0.62);
          q.push([u[0] + (v[0] - u[0]) * t + between(-l, l), u[1] + (v[1] - u[1]) * t + between(-l, l) * 0.35, u[2] + (v[2] - u[2]) * t + between(-l, l)], v);
        }
        p = q;
      }
      return p;
    };
    const lean = between(-0.35, 0.35) * BASE, turn = rnd() * 6.283, top = [bolt.x + Math.cos(turn) * lean, BASE + 60, bolt.z + Math.sin(turn) * lean];
    const main = path(top, [bolt.x, bolt.y, bolt.z], 0.17, 6), wide = 0.42;
    for (let i = 1; i < main.length; i++) seg(main[i - 1], main[i], wide, 1);
    for (let b = Math.floor(between(4, 9)); b > 0; b--) {
      const i = Math.floor(between(0.08, 0.8) * main.length), a = main[i], l = between(0.12, 0.42) * a[1], yaw = rnd() * 6.283, d = between(0.35, 0.8);
      const twig = path(a, [a[0] + Math.cos(yaw) * l * d, Math.max(bolt.y + 40, a[1] - l), a[2] + Math.sin(yaw) * l * d], 0.19, 4);
      for (let k = 1; k < twig.length; k++) seg(twig[k - 1], twig[k], wide * 0.45 * (1 - 0.6 * k / twig.length), 0.42 * (1 - 0.75 * k / twig.length));
      if (rnd() < 0.5) {
        const j = Math.floor(twig.length * between(0.2, 0.6)), s = twig[j], m = l * between(0.3, 0.6), w = yaw + between(-1, 1), fork = path(s, [s[0] + Math.cos(w) * m * 0.7, Math.max(bolt.y + 60, s[1] - m), s[2] + Math.sin(w) * m * 0.7], 0.2, 3);
        for (let k = 1; k < fork.length; k++) seg(fork[k - 1], fork[k], wide * 0.28, 0.2 * (1 - 0.7 * k / fork.length));
      }
    }
    P.needsUpdate = E.needsUpdate = F.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, n * 6);
  }

  strike(camera, dist = null, sheet = false) {
    const e = camera.matrixWorld.elements, face = Math.atan2(-e[8], -e[10]), d = dist ?? 260 * Math.pow(26, Math.pow(rnd(), 0.62)), a = rnd() < 0.62 ? face + between(-0.65, 0.65) : rnd() * 6.283;
    const x = camera.position.x + Math.sin(a) * d, z = camera.position.z + Math.cos(a) * d, y = Math.max(this.ground(x, z), -50);
    const pulses = [], many = sheet ? 2 + Math.floor(rnd() * 4) : 1 + Math.floor(rnd() * 4);
    let t = 0;
    for (let i = 0; i < many; i++) { pulses.push([t, i ? between(0.35, 0.85) : 1, between(0.05, sheet ? 0.16 : 0.09)]); t += between(0.045, 0.16); }
    const s = { x, y, z, d, sheet, t: 0, pulses, end: t + 0.4, k: sheet ? 0.28 : Math.min(1.5, Math.pow(900 / Math.max(250, d), 0.55)) };
    this.live.push(s); this.coming.push({ x, z, d, sheet, wait: d / 343 });
    this.at.set(x, sheet ? BASE + 700 : BASE + 250, z);
    if (!sheet) this.grow(s);
    return s;
  }

  update(dt, camera, fury) {
    this.flash = this.glow = 0;
    this.claps.length = 0;
    for (let i = this.coming.length; i--;) if ((this.coming[i].wait -= dt) <= 0) this.claps.push(...this.coming.splice(i, 1));
    let line = 0;
    if (fury > 0.3) {
      this.wait -= dt * fury * fury;
      if (this.wait <= 0) { const sheet = rnd() < 0.45; this.strike(camera, null, sheet); this.wait = between(1.8, 11) * (rnd() < 0.25 ? 0.25 : 1); }
    }
    for (let i = this.live.length; i--;) {
      const s = this.live[i];
      s.t += dt;
      let lit = 0;
      for (const [at, a, len] of s.pulses) if (s.t >= at) lit = Math.max(lit, a * Math.exp(-(s.t - at) / len));
      if (s.t > s.end) { this.live.splice(i, 1); continue; }
      this.flash = Math.max(this.flash, lit * s.k); this.glow = Math.max(this.glow, lit * (s.sheet ? 0.8 : 1.3));
      if (!s.sheet) { line = Math.max(line, lit); this.mesh.material.uniforms.uWide.value = 1 + 2.2 * Math.min(1, s.d / 5000); }
    }
    this.over.visible = line > 0.002;
    this.mesh.material.uniforms.uCol.value.copy(BOLT).multiplyScalar(90 * line * line);
  }

  shift(dx, dz) { this.live.length = 0; for (const c of this.coming) { c.x -= dx; c.z -= dz; } this.at.x -= dx; this.at.z -= dz; this.over.visible = false; }
}
