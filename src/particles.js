import * as THREE from 'three';
import { NO_SHADOW_MAP } from './render/cascadeShadow.js';
import { ORDER } from './render/order.js';
import { stain } from './world/earth.js';
import { LAMP_AIR, LAMP_AIR_GLSL, setLampAir } from './render/lampAir.js';

export const PUFF = 21;
const MAX = 640, S = PUFF, I = 12, PUFF_CAP = 420;
export const TINT = { dirt: [0.50, 0.41, 0.31], grass: [0.40, 0.35, 0.25], rock: [0.50, 0.49, 0.46], sand: [0.68, 0.60, 0.46], wood: [0.45, 0.4, 0.33], concrete: [0.55, 0.54, 0.51], asphalt: [0.5, 0.46, 0.4], mud: [0.36, 0.28, 0.2], gravel: [0.52, 0.47, 0.4] };
export const EARTH = { dirt: [0.23, 0.178, 0.125], grass: [0.17, 0.15, 0.085], sand: [0.5, 0.42, 0.29], mud: [0.15, 0.108, 0.07], gravel: [0.29, 0.245, 0.19] };
const STONY = { dirt: 1, gravel: 1.6, rock: 0.8, grass: 0.12, sand: 0.1 }, PEBBLE = { dirt: [0.27, 0.235, 0.195], gravel: [0.33, 0.31, 0.27], rock: [0.3, 0.295, 0.28], grass: [0.22, 0.2, 0.16], sand: [0.42, 0.36, 0.27] };
const VAPOUR = [0.62, 0.65, 0.66];
const i4 = (v, w) => v.wheels.indexOf(w);
const rnd = Math.random, times = x => Math.floor(x) + (rnd() < x % 1 ? 1 : 0), between = (a, b) => a + (b - a) * rnd(), clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const VERT = `
attribute vec4 iPos, iCol, iFx;
varying vec2 vUv, vCell, vSunUv;
varying vec4 vCol, vSh;
varying vec3 vO, vLamp;
varying float vBox, vPhase, vUp, vFree;
uniform float uShadowOn;
uniform vec3 uSunDir, uCarC, uCarBox;
uniform mat4 uShadowMat[2], uCarInv;
uniform vec4 uCascade[2];
${LAMP_AIR_GLSL}
void main() {
  vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
  float vz = -mv.z, c = cos(iFx.y), s = sin(iFx.y);
  vFree = iFx.z;
  vCol = iCol;
  vCol.a *= smoothstep(0.7, 5.0, vz - 0.25 * iPos.w);
  vUv = vCell = vSunUv = vec2(0.0); vSh = vec4(0.0); vO = vLamp = vec3(0.0); vBox = vPhase = vUp = 1.0;
  if (vCol.a < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 r = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * iPos.w;
  mv.xy += r;
  gl_Position = projectionMatrix * mv;
  vec3 W = iPos.xyz + vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * r.x + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * r.y;
  vCell = vec2(iFx.x * 0.25, 0.0);
  vUv = vCell + (position.xy + 0.5) * vec2(0.25, 1.0);
  vec2 sv = (mat3(viewMatrix) * uSunDir).xy;
  vSunUv = vec2(sv.x * c + sv.y * s, -sv.x * s + sv.y * c) * vec2(0.05, 0.2);
  vec3 look = normalize(iPos.xyz - cameraPosition);
  float to = max(dot(look, uSunDir), 0.0);
  vLamp = lampAir(iPos.xyz, look);
  vPhase = 0.8 + 1.1 * to * to * to;
  vUp = (W.y - iFx.w) / (0.3 * iPos.w + 0.05);
  if (uShadowOn > 0.5) for (int i = 1; i >= 0; i--) {
    if (vz >= uCascade[i].x && vz < uCascade[i].y) {
      vec4 q = uShadowMat[i] * vec4(W, 1.0);
      q.xyz /= q.w;
      vSh = vec4(q.xy, q.z - 0.0006, 1.0);
      break;
    }
  }
  vO = (uCarInv * vec4(W, 1.0)).xyz - uCarC;
  vec3 o = (uCarInv * vec4(iPos.xyz, 1.0)).xyz - uCarC, d = mat3(uCarInv) * uSunDir;
  vec3 inv = 1.0 / (d + step(abs(d), vec3(1e-4)) * 1e-4), t1 = (-uCarBox - o) * inv, t2 = (uCarBox - o) * inv;
  vec3 lo = min(t1, t2), hi = max(t1, t2);
  vBox = 1.0 - 0.9 * smoothstep(0.0, 0.7, min(hi.x, min(hi.y, hi.z)) - max(max(lo.x, max(lo.y, lo.z)), 0.0));
}`;

const FRAG = `
precision highp sampler2DShadow;
varying vec2 vUv, vCell, vSunUv;
varying vec4 vCol, vSh;
varying vec3 vO, vLamp;
varying float vBox, vPhase, vUp, vFree;
uniform vec3 uSun, uAmb, uCarBox;
uniform float uHere;
uniform sampler2D tFx, tHere;
uniform sampler2DShadow tShadow;
void main() {
  vec4 t = texture2D(tFx, vUv);
  float gap = length(max(abs(vO) - uCarBox, 0.0)) + vFree;
  float a = t.a * vCol.a * smoothstep(0.0, 0.5, gap) * smoothstep(0.0, 1.0, vUp);
  if (a < 0.003) discard;
  float sun = vBox, lit = 1.0 + 0.8 * (t.a - textureLod(tFx, clamp(vUv + vSunUv, vCell + vec2(0.006, 0.024), vCell + vec2(0.244, 0.976)), 2.0).a);
  if (vSh.w > 0.5 && vSh.x > 0.0 && vSh.x < 1.0 && vSh.y > 0.0 && vSh.y < 1.0 && vSh.z < 1.0) sun *= texture(tShadow, vSh.xyz);
  vec3 amb = uHere > 0.5 ? max(texelFetch(tHere, ivec2(0, 0), 0).rgb, 0.0) : uAmb;
  gl_FragColor = vec4(vCol.rgb * (t.r * 2.0) * (uSun * (sun * lit * vPhase) + vLamp * lit + amb), a);
}`;

export class Particles {
  constructor(scene, { base = '', heightAt = null, waterAt = null } = {}) {
    this.p = new Float32Array(MAX * S);
    this.n = 0; this.turn = 0; this.pings = []; this.bits = null; this.eye = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ready: false };
    this.enabled = true; this.wet = 0; this.ready = false;
    this.heightAt = heightAt; this.waterAt = waterAt;
    this.wind = { x: 0, y: 0, z: 0 };
    this.keys = new Float64Array(MAX);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX * I), I).setUsage(THREE.DynamicDrawUsage);
    ['iPos', 'iCol', 'iFx'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0;
    const tex = new THREE.TextureLoader().load(`${base}fx/particles.webp`, () => { this.ready = true; this.mesh.visible = this.enabled; });
    tex.anisotropy = 2;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tFx: { value: tex }, uSun: { value: new THREE.Vector3(1, 1, 1) }, uAmb: { value: new THREE.Vector3() }, tHere: { value: null }, uHere: { value: 0 }, ...LAMP_AIR, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        tShadow: { value: NO_SHADOW_MAP }, uShadowOn: { value: 0 }, uShadowMat: { value: [new THREE.Matrix4(), new THREE.Matrix4()] }, uCascade: { value: [new THREE.Vector4(), new THREE.Vector4()] },
        uCarInv: { value: new THREE.Matrix4() }, uCarC: { value: new THREE.Vector3() }, uCarBox: { value: new THREE.Vector3(1, 1, 2.3) },
      },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = ORDER.dust;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  setEnabled(on) {
    this.enabled = on;
    this.mesh.visible = on && this.ready;
    if (!on) { this.n = 0; this.mesh.geometry.instanceCount = 0; }
  }

  emit(x, y, z, vx, vy, vz, size, life, col, alpha, spread, drag, grav, ground = y - 0.3, wet = 0) {
    if (!this.enabled || this.n >= MAX) return;
    const p = this.p, k = this.n++ * S, shade = between(0.88, 1.1);
    p[k] = x; p[k + 1] = y; p[k + 2] = z; p[k + 3] = vx; p[k + 4] = vy; p[k + 5] = vz;
    p[k + 6] = 0; p[k + 7] = life; p[k + 8] = size; p[k + 9] = spread; p[k + 10] = alpha;
    p[k + 11] = rnd() * 6.283; p[k + 12] = between(-0.25, 0.25);
    p[k + 13] = rnd() * 4 | 0; p[k + 14] = ground; p[k + 15] = drag; p[k + 16] = grav;
    p[k + 17] = col[0] * shade; p[k + 18] = col[1] * shade; p[k + 19] = col[2] * shade; p[k + 20] = wet;
  }

  fall(x, z, dx, dz, len, big, tint) {
    const dry = 1 - 0.8 * (this.wet || 0);
    for (let n = times((8 + 34 * big) * dry); n > 0; n--) {
      const u = between(0.12, 1), side = rnd() < 0.5 ? -1 : 1, out = side * between(0.6, 2.6) * (0.4 + big), px = x + dx * len * u, pz = z + dz * len * u, y = this.heightAt(px, pz);
      this.emit(px - dz * side * 0.3, y + 0.15, pz + dx * side * 0.3, -dz * out + dx * between(0, 1), between(0.2, 1.1), dx * out + dz * between(0, 1), between(0.5, 1.1), between(1.2, 2.8), tint, 0.16 + 0.22 * big, 1.1 + 1.2 * big, 1.4, -0.005, y - 0.05);
    }
  }

  aim(w, key) {
    const E = this.eye, P = w.P, size = between(0.022, 0.05), dx = E.x - P.x, dz = E.z - P.z, far = Math.hypot(dx, dz), t = clamp(far / between(11, 15), 0.3, 0.9);
    E.ready = false;
    this.bits.add(7, P.x, P.y + 0.08, P.z, E.vx + (dx + between(-0.35, 0.35)) / t, E.vy + (E.y + between(-0.3, 0.2) - P.y - 0.08) / t + 4.905 * t, E.vz + (dz + between(-0.35, 0.35)) / t, size, PEBBLE[key] || PEBBLE.dirt, 9);
  }

  kick(v, w, T, key) {
    const sg = T < 0 ? -1 : 1, speed = Math.abs(T), P = w.P, f = w.fc, a = w.sc, W = v.P.tire.width, off = between(-0.5, 0.5), size = 0.011 + 0.034 * Math.pow(rnd(), 2.4);
    const squeezed = rnd() < 0.22, th = between(0.12, 0.95), k = between(0.35, 0.9), back = squeezed ? between(-1, 1) : -sg * speed * Math.cos(th) * k;
    const side = squeezed ? Math.sign(off) * between(1.5, 3 + Math.min(5, speed * 0.35)) : off * (0.8 + 0.16 * speed), up = squeezed ? between(0.4, 2) : Math.min(8, speed * Math.sin(th) * k) + rnd();
    this.bits.add(7, P.x - f.x * sg * 0.14 + a.x * off * W, P.y + 0.05, P.z - f.z * sg * 0.14 + a.z * off * W,
      v.vel.x + f.x * back + a.x * side, v.vel.y * 0.5 + up, v.vel.z + f.z * back + a.z * side, size, PEBBLE[key] || PEBBLE.dirt, 9);
    if (rnd() < 0.16) this.pings.push(Math.min(1, (0.2 + size * 14) * (0.3 + speed * 0.05)), i4(v, w));
  }

  puff(v, w, T, slip, size, life, col, alpha, spread, rise, wet = 0) {
    const P = w.P, f = w.fc, a = w.sc, sg = T < 0 ? -1 : 1, back = sg * Math.min(slip, 9) * between(0.15, 0.4), off = between(-0.5, 0.5);
    this.emit(P.x - f.x * sg * between(0.1, 0.45) + a.x * off * 0.35, P.y + between(0.08, 0.25), P.z - f.z * sg * between(0.1, 0.45) + a.z * off * 0.35,
      v.vel.x * between(0.12, 0.34) - f.x * back + a.x * off * 1.6, rise * between(0.4, 1.2), v.vel.z * between(0.12, 0.34) - f.z * back + a.z * off * 1.6,
      size, life, col, alpha, spread, 1.5, -0.006, P.y - 0.02, wet);
  }

  spawnFromVehicle(v, dt) {
    this.pings.length = 0;
    const wet = this.wet || 0, dry = Math.pow(1 - wet, 1.5);
    for (let i = 0; i < v.wheels.length; i++) {
      const w = v.wheels[i];
      if (!w.contact || w.FnAvg < 300) continue;
      const T = v.drivetrain.w[2 + i] * v.R, spin = Math.abs(T), s = w.surf, key = s.name.toLowerCase();
      if (this.waterAt) {
        const depth = this.waterAt(w.P.x, w.P.z) - w.P.y;
        if (depth > 0.03) continue;
      }
      const slip = Math.min(w.slipVel || 0, 14), load = Math.min(1.5, w.FnAvg / 5200), roll = Math.max(spin, Math.abs(w.vcx));
      const room = Math.max(0, 1 - this.n / PUFF_CAP), lead = w.axle.front ? 0.55 : 1;
      const loose = s.dust * (s.soil && w.earth ? w.earth.dust : 1) * dry * (1 - (this.damp?.[i] || 0));
      if (loose > 0.02 && roll > 0.6) {
        const tint = s.soil && !s.soil.grain ? stain(TINT[key] || TINT.dirt, w, 0.7) : TINT[key] || TINT.dirt, fast = Math.min(roll, 24);
        for (let n = times((fast * 1.05 + Math.min(slip, 7) * 4) * loose * lead * room * dt); n > 0; n--)
          this.puff(v, w, T, slip, between(0.3, 0.65), between(1.4, 2.6) + fast * 0.13, tint, 0.26 + 0.013 * fast + 0.02 * Math.min(slip, 7), 0.55 + 0.075 * fast + 0.04 * slip, 0.7 + 0.1 * fast);
      }
      const stony = STONY[key] || 0;
      if (stony && this.bits) for (let n = times((Math.max(0, slip - 1.1) * 3.2 + Math.max(0, roll - 6) * 0.3) * stony * load * dt); n > 0; n--) this.kick(v, w, T || 0.5, key);
      const E = this.eye;
      if (stony && this.bits && E.ready && spin + slip > 9) {
        const dx = E.x - w.P.x, dz = E.z - w.P.z, back = -(dx * w.fc.x + dz * w.fc.z) * (T < 0 ? -1 : 1), beside = Math.abs(dx * w.sc.x + dz * w.sc.z);
        if (back > 1.5 && back < 13 && beside < 1 + back * 0.4 && E.y - w.P.y < 6 && rnd() < (0.05 + 0.03 * Math.min(8, slip)) * stony * dt) this.aim(w, key);
      }
      if (wet > 0.2 && roll > 5) {
        const hard = EARTH[key] ? 0.6 : 1.5;
        for (let n = times((roll - 5) * 1.1 * wet * hard * room * dt); n > 0; n--) this.puff(v, w, T, slip, between(0.25, 0.55), between(0.5, 1.1), VAPOUR, 0.07 + 0.005 * roll, 1.0 + 0.05 * roll, 1.2, 1);
      }
      if (s.name === 'Concrete' && wet < 0.3 && slip > 5) for (let n = times(slip * 1.2 * room * dt); n > 0; n--) this.puff(v, w, T, slip * 0.4, between(0.25, 0.5), between(0.9, 1.8), [0.62, 0.62, 0.63], 0.16, 1.1, 0.9);
    }
  }

  setLight(sun, amb, sunDir, sunLight, car, carC, carHalf, here = null, sill = 0.55, lamps = null) {
    const u = this.mat.uniforms;
    u.uSun.value.fromArray(sun); u.uAmb.value.fromArray(amb); u.uSunDir.value.copy(sunDir);
    u.tHere.value = here; u.uHere.value = here ? 1 : 0;
    setLampAir(lamps);
    const sh = sunLight?.shadow, on = !!(sunLight?.castShadow && sh?.map && sh._cascadeData);
    u.uShadowOn.value = on ? 1 : 0;
    u.tShadow.value = on ? sh.map.depthTexture : NO_SHADOW_MAP;
    if (on) for (let i = 0; i < 2; i++) { u.uShadowMat.value[i].copy(sh._matrices[i]); u.uCascade.value[i].copy(sh._cascadeData[i]); }
    u.uCarInv.value.copy(car.matrixWorld).invert();
    u.uCarC.value.set(carC.x, carC.y + sill / 2, carC.z); u.uCarBox.value.set(carHalf.x * 0.9, carHalf.y - sill / 2, carHalf.z * 0.96);
  }

  update(dt, camera) {
    const p = this.p, wx = this.wind.x * this.wind.z * 1.6, wz = this.wind.y * this.wind.z * 1.6;
    let n = this.n;
    this.turn = (this.turn + 1) % 8;
    for (let i = 0; i < n;) {
      const k = i * S, age = p[k + 6] += dt;
      if (age >= p[k + 7]) { if (--n !== i) p.copyWithin(k, n * S, n * S + S); continue; }
      const d = Math.exp(-p[k + 15] * dt);
      p[k + 3] = wx + (p[k + 3] - wx) * d; p[k + 5] = wz + (p[k + 5] - wz) * d;
      p[k + 4] = p[k + 4] * d - 9.81 * p[k + 16] * dt;
      p[k] += p[k + 3] * dt; p[k + 1] += p[k + 4] * dt; p[k + 2] += p[k + 5] * dt;
      p[k + 11] += p[k + 12] * dt;
      if (this.heightAt && i % 8 === this.turn && p[k + 14] > -9e3) p[k + 14] = this.heightAt(p[k], p[k + 2]);
      i++;
    }
    this.n = n;
    const g = this.mesh.geometry;
    g.instanceCount = n;
    if (!n) return;
    const e = camera.matrixWorld.elements, keys = this.keys, out = this.buf.array;
    const cx = e[12], cy = e[13], cz = e[14], fx = e[8], fy = e[9], fz = e[10];
    for (let i = 0; i < n; i++) {
      const k = i * S, depth = -((p[k] - cx) * fx + (p[k + 1] - cy) * fy + (p[k + 2] - cz) * fz);
      keys[i] = Math.round((4000 - Math.max(-500, Math.min(3500, depth))) * 64) * MAX + i;
    }
    keys.subarray(0, n).sort();
    for (let j = 0; j < n; j++) {
      const k = (keys[j] % MAX) * S, o = j * I, age = p[k + 6], t = age / p[k + 7], size = p[k + 8] + p[k + 9] * Math.sqrt(age);
      out[o] = p[k]; out[o + 1] = p[k + 1]; out[o + 2] = p[k + 2]; out[o + 3] = size;
      out[o + 4] = p[k + 17]; out[o + 5] = p[k + 18]; out[o + 6] = p[k + 19];
      out[o + 7] = p[k + 10] * Math.min(1, age * 7) * Math.pow(1 - t, 1.3) * Math.min(1, 2 / (0.8 + size));
      out[o + 8] = p[k + 13]; out[o + 9] = p[k + 11]; out[o + 10] = p[k + 14] < -9e3 ? 1 : 0; out[o + 11] = p[k + 14];
    }
    this.buf.clearUpdateRanges();
    this.buf.addUpdateRange(0, n * I);
    this.buf.needsUpdate = true;
  }

  shift(dx, dz) {
    const p = this.p, o = this.buf.array;
    for (let i = 0; i < this.n; i++) { p[i * S] -= dx; p[i * S + 2] -= dz; o[i * I] -= dx; o[i * I + 2] -= dz; }
    this.buf.clearUpdateRanges();
    this.buf.needsUpdate = true;
  }
}
