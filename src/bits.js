import * as THREE from 'three';
import { ORDER } from './render/order.js';

export const GLASS = 0, SHARD = 1, FLAKE = 2, CHIP = 3, SPLINTER = 4, LEAF = 5, TWIG = 6, STONE = 7, CLOD = 8, STRIDE = 20;
const MAX = 2200, S = STRIDE, SPARKS = 260, Q = 10;
const SHAPE = [[1, 0.8, 1], [1, 0.1, 0.7], [1, 0.05, 0.8], [1, 0.7, 0.8], [0.16, 0.11, 1], [1, 0.04, 0.66], [0.12, 0.08, 1], [1, 0.72, 0.86], [1, 0.78, 0.9]];
const GLOSS = [0.12, 0.45, 0.35, 2.9, 0.85, 0.7, 0.9, 2.86, 2.96], BOUNCE = [0.32, 0.22, 0.1, 0.35, 0.18, 0, 0.05, 0.34, 0.04], DRAG = [0.12, 0.5, 2.2, 0.05, 0.3, 6.2, 2.6, 0.04, 0.05];
const rnd = Math.random, between = (a, b) => a + (b - a) * rnd();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();

function chipGeometry() {
  const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = Math.sin(x * 7.1 + y * 3.3 + z * 11.7) * 0.5;
    p.setXYZ(i, x * (1 + 0.45 * k) + 0.12 * z, y, z * (1 - 0.4 * k) - 0.15 * x);
  }
  g.computeVertexNormals();
  const rock = new THREE.IcosahedronGeometry(1, 1), q = rock.attributes.position, d = new THREE.Vector3(), out = new THREE.BufferGeometry(), pad = a => { const l = new Float32Array(q.count * 3); l.set(a); return new THREE.BufferAttribute(l, 3); };
  const cuts = Array.from({ length: 13 }, (_, i) => { const y = 1 - (2 * i + 1) / 13, r = Math.sqrt(1 - y * y), a = i * 2.4 + Math.sin(i * 7.3) * 0.5; return [r * Math.cos(a), y, r * Math.sin(a), 0.4 + 0.12 * Math.sin(i * 12.9)]; });
  for (let i = 0; i < q.count; i++) {
    d.fromBufferAttribute(q, i).normalize();
    let r = 0.62;
    for (const [x, y, z, h] of cuts) { const c = d.x * x + d.y * y + d.z * z; if (c > 0.05) r = Math.min(r, h / c); }
    q.setXYZ(i, d.x * r, d.y * r, d.z * r);
  }
  rock.computeVertexNormals();
  out.setAttribute('position', pad(p.array)); out.setAttribute('normal', pad(g.attributes.normal.array));
  out.setAttribute('aRock', q); out.setAttribute('aRockN', rock.attributes.normal);
  return out;
}

export class Bits {
  constructor(scene, { heightAt, waterAt = null }) {
    this.heightAt = heightAt; this.waterAt = waterAt;
    this.enabled = true;
    this.wind = { x: 0, y: 0, z: 0 };
    this.p = new Float32Array(MAX * S); this.n = 0; this.live = 0;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
    mat.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float iGloss;\nattribute vec3 aRock, aRockN;\nvarying float vGloss;\nvarying vec3 vRock;').replace('#include <beginnormal_vertex>', 'vec3 objectNormal = iGloss > 1.5 ? aRockN : normal;').replace('#include <begin_vertex>', 'vec3 transformed = iGloss > 1.5 ? aRock : position;\nvGloss = iGloss; vRock = aRock * 5.0 + iGloss;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying float vGloss;
varying vec3 vRock;
float rh(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float rn(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rh(i), rh(i + vec3(1.0, 0.0, 0.0)), f.x), mix(rh(i + vec3(0.0, 1.0, 0.0)), rh(i + vec3(1.0, 1.0, 0.0)), f.x), f.y), mix(mix(rh(i + vec3(0.0, 0.0, 1.0)), rh(i + vec3(1.0, 0.0, 1.0)), f.x), mix(rh(i + vec3(0.0, 1.0, 1.0)), rh(i + 1.0), f.x), f.y), f.z);
}`).replace('#include <color_fragment>', '#include <color_fragment>\nif (vGloss > 1.5) diffuseColor.rgb *= 0.55 + 0.6 * rn(vRock) + 0.3 * rn(vRock * 3.1);')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vGloss > 1.5 ? vGloss - 2.0 : vGloss;');
    };
    mat.customProgramCacheKey = () => 'bits-v2';
    const g = chipGeometry();
    this.gloss = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iGloss', this.gloss);
    this.mesh = new THREE.InstancedMesh(g, mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    scene.add(this.mesh);

    this.k = new Float32Array(SPARKS * Q); this.m = 0;
    const sg = new THREE.InstancedBufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    sg.setIndex([0, 2, 1, 0, 3, 2]);
    this.sbuf = new THREE.InstancedInterleavedBuffer(new Float32Array(SPARKS * 8), 8).setUsage(THREE.DynamicDrawUsage);
    sg.setAttribute('iA', new THREE.InterleavedBufferAttribute(this.sbuf, 4, 0));
    sg.setAttribute('iB', new THREE.InterleavedBufferAttribute(this.sbuf, 4, 4));
    sg.instanceCount = 0;
    this.sparks = new THREE.Mesh(sg, new THREE.ShaderMaterial({
      vertexShader: `attribute vec4 iA, iB; varying vec2 vS; varying float vHeat;
void main() {
  vec4 a = viewMatrix * vec4(iA.xyz, 1.0), b = viewMatrix * vec4(iA.xyz - iB.xyz * 0.022, 1.0);
  vec2 d = b.xy / -b.z - a.xy / -a.z;
  d = dot(d, d) > 1e-12 ? normalize(d) : vec2(0.0, 1.0);
  vec4 p = mix(a, b, position.y);
  p.xy += vec2(-d.y, d.x) * position.x * max(0.0028, 0.0011 * -p.z);
  vS = position.xy; vHeat = iA.w;
  gl_Position = projectionMatrix * p;
}`,
      fragmentShader: `varying vec2 vS; varying float vHeat;
void main() {
  float a = (1.0 - vS.x * vS.x) * (1.0 - 0.85 * vS.y);
  gl_FragColor = vec4(mix(vec3(3.2, 0.7, 0.08), vec3(11.0, 6.4, 2.6), vHeat) * a * min(1.0, vHeat * 3.0), 1.0);
}`, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.sparks.frustumCulled = false; this.sparks.renderOrder = ORDER.spark;
    scene.add(this.sparks);
  }

  add(kind, x, y, z, vx, vy, vz, size, col, life = 40) {
    if (!this.enabled) return;
    const i = this.n < MAX ? this.n++ : (rnd() * MAX) | 0, k = i * S, p = this.p, sh = SHAPE[kind], a = between(0.7, 1.3), b = between(0.7, 1.3);
    p[k] = x; p[k + 1] = y; p[k + 2] = z; p[k + 3] = vx; p[k + 4] = vy; p[k + 5] = vz;
    p[k + 6] = rnd() * 6.28; p[k + 7] = rnd() * 6.28; p[k + 8] = rnd() * 6.28;
    const w = kind === LEAF || kind === TWIG ? 7 : kind === FLAKE ? 14 : 22;
    p[k + 9] = between(-w, w); p[k + 10] = between(-w, w); p[k + 11] = between(-w, w);
    p[k + 12] = size * sh[0] * a; p[k + 13] = size * sh[1]; p[k + 14] = size * sh[2] * b; p[k + 15] = kind; p[k + 16] = life * between(0.7, 1.2); p[k + 17] = 0; p[k + 18] = 1;
    const shade = between(0.75, 1.15), c = this.mesh.instanceColor.array;
    c[i * 3] = col[0] * shade; c[i * 3 + 1] = col[1] * shade; c[i * 3 + 2] = col[2] * shade;
    this.gloss.array[i] = GLOSS[kind];
    this.fresh = true;
  }

  spark(x, y, z, vx, vy, vz, life) {
    if (!this.enabled || this.m >= SPARKS) return;
    this.k.set([x, y, z, vx, vy, vz, life, life, 0, 0], this.m++ * Q);
  }

  update(dt) {
    const p = this.p, M = this.mesh, C = M.instanceColor.array, G = this.gloss.array;
    let n = this.n, lo = MAX, hi = -1;
    for (let i = 0; i < n;) {
      const k = i * S, kind = p[k + 15];
      p[k + 16] -= dt;
      if (p[k + 16] <= 0) {
        if (--n !== i) { p.copyWithin(k, n * S, n * S + S); p[k + 18] = 1; C.copyWithin(i * 3, n * 3, n * 3 + 3); G[i] = G[n]; this.fresh = true; }
        continue;
      }
      const fade = p[k + 16] < 1 ? p[k + 16] : 1;
      if (!p[k + 17]) {
        const d = Math.exp(-DRAG[kind] * dt);
        p[k + 3] *= d; p[k + 4] = p[k + 4] * d - 9.81 * dt; p[k + 5] *= d;
        if (kind === LEAF || kind === TWIG) { const f = (kind === LEAF ? 11 : 3) * dt, w = this.wind, g = DRAG[kind] * dt * w.z; p[k + 3] += Math.sin(p[k + 6] * 1.3) * f + w.x * g; p[k + 5] += Math.cos(p[k + 8] * 1.1) * f + w.y * g; }
        p[k] += p[k + 3] * dt; p[k + 1] += p[k + 4] * dt; p[k + 2] += p[k + 5] * dt;
        p[k + 6] += p[k + 9] * dt; p[k + 7] += p[k + 10] * dt; p[k + 8] += p[k + 11] * dt;
        const ground = this.heightAt(p[k], p[k + 2]) + p[k + 13] * 0.5, wl = this.waterAt ? this.waterAt(p[k], p[k + 2]) : -1e9;
        if (wl > p[k + 1] && wl > ground) p[k + 16] = Math.min(p[k + 16], 0.15);
        if (p[k + 1] < ground) {
          p[k + 1] = ground;
          const e = BOUNCE[kind] * between(0.6, 1.2), vy = p[k + 4];
          p[k + 4] = -vy * e; const keep = kind === CLOD ? 0.15 : 0.55; p[k + 3] = p[k + 3] * keep + between(-0.2, 0.2) * -vy * e; p[k + 5] = p[k + 5] * keep + between(-0.2, 0.2) * -vy * e;
          p[k + 9] *= 0.6; p[k + 10] *= 0.6; p[k + 11] *= 0.6;
          if (p[k + 4] < 0.35 && Math.hypot(p[k + 3], p[k + 5]) < 0.5) { p[k + 17] = 1; p[k + 6] = between(-0.12, 0.12); p[k + 8] = between(-0.12, 0.12); }
        }
        p[k + 18] = 1;
      }
      if (p[k + 18] || fade < 1) {
        M.instanceMatrix.array.set(_m.compose(_p.set(p[k], p[k + 1], p[k + 2]), _q.setFromEuler(_e.set(p[k + 6], p[k + 7], p[k + 8])), _s.set(p[k + 12], p[k + 13], p[k + 14]).multiplyScalar(fade)).elements, i * 16);
        p[k + 18] = 0;
        if (i < lo) lo = i; if (i > hi) hi = i;
      }
      i++;
    }
    this.n = M.count = n;
    if (hi >= lo) { M.instanceMatrix.clearUpdateRanges(); M.instanceMatrix.addUpdateRange(lo * 16, (hi - lo + 1) * 16); M.instanceMatrix.needsUpdate = true; }
    if (this.fresh) {
      this.fresh = false;
      M.instanceColor.clearUpdateRanges(); M.instanceColor.addUpdateRange(0, n * 3); M.instanceColor.needsUpdate = true;
      this.gloss.clearUpdateRanges(); this.gloss.addUpdateRange(0, n); this.gloss.needsUpdate = true;
    }
    const s = this.k, out = this.sbuf.array;
    let m = this.m;
    for (let i = 0; i < m;) {
      const k = i * Q, o = i * 8;
      s[k + 6] -= dt;
      if (s[k + 6] <= 0) { if (--m !== i) s.copyWithin(k, m * Q, m * Q + Q); continue; }
      s[k + 4] -= 9.81 * dt;
      const d = Math.exp(-1.6 * dt);
      s[k + 3] *= d; s[k + 4] *= d; s[k + 5] *= d;
      s[k] += s[k + 3] * dt; s[k + 1] += s[k + 4] * dt; s[k + 2] += s[k + 5] * dt;
      if (s[k + 4] < 0 && s[k + 1] < this.heightAt(s[k], s[k + 2])) { s[k + 4] *= -0.45; s[k + 3] *= 0.7; s[k + 5] *= 0.7; }
      out[o] = s[k]; out[o + 1] = s[k + 1]; out[o + 2] = s[k + 2]; out[o + 3] = s[k + 6] / s[k + 7];
      out[o + 4] = s[k + 3]; out[o + 5] = s[k + 4]; out[o + 6] = s[k + 5];
      i++;
    }
    if (m || this.m) { this.sbuf.clearUpdateRanges(); this.sbuf.addUpdateRange(0, m * 8); this.sbuf.needsUpdate = true; }
    this.m = this.sparks.geometry.instanceCount = m;
  }

  setEnabled(on) { this.enabled = on; if (!on) { this.n = this.m = this.mesh.count = this.sparks.geometry.instanceCount = 0; } }

  shift(dx, dz) {
    for (let i = 0; i < this.n; i++) { this.p[i * S] -= dx; this.p[i * S + 2] -= dz; this.p[i * S + 18] = 1; }
    for (let i = 0; i < this.m; i++) { this.k[i * Q] -= dx; this.k[i * Q + 2] -= dz; }
  }
}
