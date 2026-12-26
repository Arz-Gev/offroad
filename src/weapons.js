import * as THREE from 'three';
import { ballisticStep, trajectory } from './vehicle/turret.js';
import { SURFACES } from './vehicle/tire.js';
import { WATER, MUD, CRUMB, dye } from './spray.js';
import { ORDER } from './render/order.js';
import { NOT_BODY } from './vehicle/Vehicle.js';
import { ARMOUR, METAL, BEAM, RIM } from './vehicle/shots.js';

const MAX_ROUNDS = 400, MAX_TRACERS = 160, MAX_FX = 1600;
const TRACER_BURN = 3.0;
const SMOKE = [0.55, 0.55, 0.54], SPRAY = dye(0.88, 0.94, 0.96), BLAST = [0.5, 0.42, 0.32];
const FLASH_ROWS = 3, FLASH_FRONTS = 3;
const FLASH_CD = 200, GLOW_CD = 3, FLASH_RANGE = 45, GLOW_RANGE = 3.5, FLASH_DAY = 0.12;
const FLASH_ANGLE = 80 * Math.PI / 180;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1), AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0);
const _qa = new THREE.Quaternion(), _qy = new THREE.Quaternion(), _qg = new THREE.Quaternion(), _t = new THREE.Vector3(), _t2 = new THREE.Vector3();

let flashMaps = null;
function flashTextures() {
  if (flashMaps) return flashMaps;
  const L = new THREE.TextureLoader(), base = import.meta.env.BASE_URL + 'fx/';
  const load = f => { const t = L.load(base + f); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  return (flashMaps = { side: load('muzzle-side.png'), front: load('muzzle-front.png') });
}

class MuzzleFlash {
  constructor(scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1], 3));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const T = flashTextures();
    this.u = {
      tSide: { value: T.side }, tFront: { value: T.front },
      uO: { value: new THREE.Vector3() }, uA: { value: new THREE.Vector3(0, 0, -1) },
      uLen: { value: 1 }, uWid: { value: 0.5 }, uFront: { value: 0.4 }, uRot: { value: 0 }, uFlip: { value: 1 },
      uRow: { value: 0 }, uCell: { value: 0 }, uI: { value: 0 }, uFrontI: { value: 1 }, uTint: { value: new THREE.Color(1, 1, 1) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: `uniform vec3 uO, uA; uniform float uLen, uWid, uFront, uRot, uFlip;
        varying vec2 vUv; varying float vKind, vW;
        void main() {
          vec3 V = normalize(cameraPosition - uO);
          float facing = abs(dot(V, uA));
          vec3 P;
          if (position.z < 0.5) {
            vec3 side = cross(uA, V);
            side = dot(side, side) > 1e-8 ? normalize(side) : vec3(0.0, 1.0, 0.0);
            P = uO + uA * (position.x * uLen) + side * (position.y * uWid * 0.5);
            vUv = vec2(position.x, position.y * uFlip * 0.5 + 0.5);
            vW = sqrt(max(0.0, 1.0 - facing * facing));
          } else {
            vec3 r = normalize(cross(abs(V.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), V)), up = cross(V, r);
            float c = cos(uRot), s = sin(uRot);
            vec2 q = vec2(c * position.x - s * position.y, s * position.x + c * position.y);
            float sz = uFront * (0.35 + 0.65 * facing);
            P = uO + uA * (sz * 0.3) + (r * q.x + up * q.y) * sz;
            vUv = position.xy * 0.5 + 0.5;
            vW = 0.05 + 0.95 * facing * facing * facing;
          }
          vKind = position.z;
          gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
        }`,
      fragmentShader: `uniform sampler2D tSide, tFront; uniform float uRow, uCell, uI, uFrontI; uniform vec3 uTint;
        varying vec2 vUv; varying float vKind, vW;
        void main() {
          vec3 c;
          if (vKind < 0.5) c = texture2D(tSide, vec2(vUv.x, (3.0 - uRow + vUv.y) * 0.25)).rgb;
          else {
            c = texture2D(tFront, (vUv + vec2(mod(uCell, 2.0), 1.0 - floor(uCell * 0.5))) * 0.5).rgb * uFrontI;
            c *= 1.0 - smoothstep(0.08, 0.35, length(vUv - 0.5)) * (1.0 - vW);
          }
          float l = max(c.r, max(c.g, c.b));
          c = mix(vec3(1.0, 0.45, 0.12) * l, c, smoothstep(0.35, 0.95, l));
          gl_FragColor = vec4(c * uTint * (uI * vW * (0.35 + 0.9 * l * l)), 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = ORDER.flash;
    scene.add(this.mesh);
    this.age = 0; this.frames = 0; this.on = false; this.peak = 0; this.last = -1;
  }
  fire(anchor, size) {
    const u = this.u, rnd = Math.random;
    let row = Math.floor(rnd() * FLASH_ROWS);
    if (row === this.last) row = (row + 1 + Math.floor(rnd() * (FLASH_ROWS - 1))) % FLASH_ROWS;
    this.last = row;
    u.uRow.value = row; u.uCell.value = Math.floor(rnd() * FLASH_FRONTS);
    u.uFlip.value = rnd() < 0.5 ? 1 : -1; u.uRot.value = rnd() * Math.PI * 2;
    this.len = size * 1.35 * (0.7 + rnd() * 0.6);
    this.wid = size * 0.8 * (0.75 + rnd() * 0.5);
    this.front = size * 0.62 * (0.75 + rnd() * 0.5);
    this.peak = 0.8 + rnd() * 0.45;
    u.uTint.value.setRGB(1, 0.86 + rnd() * 0.14, 0.7 + rnd() * 0.3);
    this.anchor = anchor; this.size = size;
    this.age = 0; this.frames = 0; this.on = true;
  }
  update(dt, near = 1) {
    if (!this.on) return 0;
    if (this.frames > 0) this.age += dt;
    if (this.frames > 0 && this.age > 0.02) { this.on = false; this.mesh.visible = false; return 0; }
    const k = this.frames === 0 ? 1 : 0.35 * Math.exp(-this.age / 0.012);
    const grow = 1 + this.age * 8;
    this.frames++;
    const u = this.u;
    this.anchor.getWorldPosition(u.uO.value);
    this.anchor.getWorldDirection(u.uA.value).negate();
    u.uLen.value = this.len * grow; u.uWid.value = this.wid * grow; u.uFront.value = this.front * grow * (0.4 + 0.6 * near);
    u.uI.value = this.peak * k; u.uFrontI.value = 0.2 + 0.8 * near;
    this.mesh.visible = true;
    return this.peak * k;
  }
}

class Fx {
  shift(dx, dz) { for (let i = 0; i < this.pos.length; i += 3) { this.pos[i] -= dx; this.pos[i + 2] -= dz; } }
  constructor(scene) {
    const n = MAX_FX;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.col = new Float32Array(n * 3);
    this.size = new Float32Array(n); this.alpha = new Float32Array(n); this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.grav = new Float32Array(n); this.drag = new Float32Array(n); this.grow = new Float32Array(n);
    this.next = 0; this.live = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uHalfH: { value: 360 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying float vA; varying vec3 vC; uniform float uHalfH;
        void main() { vA = alpha; vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vA *= smoothstep(3.0, 12.0, -mv.z);
          gl_PointSize = max(1.5, size * projectionMatrix[1][1] * uHalfH / max(0.3, -mv.z)); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; varying vec3 vC;
        void main() { vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; if (r > 1.0) discard;
          gl_FragColor = vec4(vC, vA * (1.0 - r)); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false; this.points.renderOrder = ORDER.spark;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, size, life, r, g, b, grav = 1, drag = 0, grow = 0) {
    const i = this.next; this.next = (this.next + 1) % MAX_FX;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.col.set([r, g, b], i * 3);
    this.size[i] = size; this.life[i] = life; this.max[i] = life; this.grav[i] = grav; this.drag[i] = drag; this.grow[i] = grow;
    this.live = MAX_FX;
  }
  update(dt) {
    if (!this.live) return;
    let any = 0;
    for (let i = 0; i < MAX_FX; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) this.alpha[i] = 0; continue; }
      any++;
      this.life[i] -= dt;
      const k = Math.exp(-this.drag[i] * dt), j = i * 3;
      this.vel[j] *= k; this.vel[j + 1] = this.vel[j + 1] * k - 9.81 * this.grav[i] * dt; this.vel[j + 2] *= k;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const f = Math.max(0, this.life[i] / this.max[i]);
      this.alpha[i] = Math.min(1, f * 1.6);
    }
    if (!any) this.live = 0;
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.size.needsUpdate = a.alpha.needsUpdate = a.color.needsUpdate = true;
  }
}

export class Gunnery {
  constructor(api) {
    Object.assign(this, api);
    this.mount(api.vehicle, api.model);
    this.ray = new api.RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.rounds = [];
    this.hits = 0;
    this.lastHit = null;
    const S = this.scene;
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
    this.tracerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 1.3, 0.22), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false });
    this.tracers = new THREE.InstancedMesh(geo, this.tracerMat, MAX_TRACERS);
    this.tracers.frustumCulled = false; this.tracers.count = 0; this.tracers.renderOrder = ORDER.flash;
    S.add(this.tracers);
    this.flashes = this.spec.weapons.map(() => new MuzzleFlash(S));
    this.friendFlash = null;
    const warm = new THREE.Color(1, 0.62, 0.32);
    this.light = new THREE.SpotLight(warm, 0, FLASH_RANGE, FLASH_ANGLE, 0.5, 2);
    this.glow = new THREE.PointLight(warm, 0, GLOW_RANGE, 2);
    this.lights = [this.light, this.glow];
    this.sparks = new Fx(S);
    this.recoilForce = 0;
  }

  mount(vehicle, model) {
    this.v = vehicle; this.model = model; this.T = vehicle.turret;
    if (this.spec === vehicle.P.turret) return;
    this.spec = vehicle.P.turret;
    const D = [200, 400, 600, 800, 1000, 1200, 1500, 2000];
    this.marks = this.spec.weapons.map(w => trajectory(w, D).map(r => ({ d: r.d, a: Math.atan2(r.drop, r.d) })));
  }

  show(on) { if (on) this.scene.add(this.light, this.light.target, this.glow); else for (const o of [this.light, this.light.target, this.glow]) o.removeFromParent(); }

  setViewport(h) { this.sparks.mat.uniforms.uHalfH.value = h / 2; }


  muzzle(pos, quat, T, weapon, outP, outDir, outTrun) {
    const M = this.model.turret, w = this.spec.weapons[weapon];
    const muz = M[w.muzzle] || M.muzzle;
    _qy.copy(quat).multiply(_qa.setFromAxisAngle(AY, -T.yaw));
    _qg.copy(_qy).multiply(_qa.setFromAxisAngle(AX, T.pitch));
    const trun = _t.copy(M.pitch.position).applyQuaternion(_qy).add(_t2.copy(M.yaw.position).applyQuaternion(quat)).add(pos);
    if (outTrun) outTrun.copy(trun);
    outP.copy(muz.position).applyQuaternion(_qg).add(trun);
    outDir.set(0, 0, -1).applyQuaternion(_qg);
    return outP;
  }

  step(h, fire) {
    const T = this.T, v = this.v;
    T.step(h, fire);
    for (const e of T.events) this.fire(e);
  }

  fire(e) {
    const w = this.spec.weapons[e.weapon], v = this.v;
    const p = new THREE.Vector3(), dir = new THREE.Vector3(), trun = new THREE.Vector3();
    this.muzzle(v.pos, v.quat, this.T, e.weapon, p, dir, trun);
    const r = w.spread * Math.sqrt(-2 * Math.log(1 - Math.random() * 0.999)) * 0.6, a = Math.random() * Math.PI * 2;
    const ax = _v.set(1, 0, 0).applyQuaternion(_q.setFromUnitVectors(Z, dir));
    const ay = _v2.set(0, 1, 0).applyQuaternion(_q);
    dir.addScaledVector(ax, r * Math.cos(a)).addScaledVector(ay, r * Math.sin(a)).normalize();
    const vel = dir.clone().multiplyScalar(w.v0);
    v.pointVel(p, _v);
    vel.add(_v);
    if (this.rounds.length < MAX_ROUNDS) this.rounds.push({ p, prev: p.clone(), v: vel, w, tracer: e.tracer, age: 0, bounces: 0 });
    v.body.applyImpulseAtPoint({ x: -dir.x * w.recoil, y: -dir.y * w.recoil, z: -dir.z * w.recoil }, { x: trun.x, y: trun.y, z: trun.z }, true);
    this.recoilForce += w.recoil;
    const M = this.model.turret;
    this.flashes[e.weapon].fire(M[w.muzzle] || M.muzzle, w.flash);
    if (e.weapon === 0 || this.T.gun.count % 3 === 0) {
      const big = e.weapon === 0, rnd = Math.random;
      for (let i = big ? 3 : 1; i > 0; i--) {
        const s = 0.2 + rnd() * (big ? 1.4 : 0.6), k = 3 + rnd() * 6;
        this.dust.emit(p.x + dir.x * s, p.y + dir.y * s, p.z + dir.z * s, dir.x * k + (rnd() - 0.5) * 1.6, dir.y * k + 0.4 + rnd() * 0.6, dir.z * k + (rnd() - 0.5) * 1.6,
          big ? 0.45 : 0.25, (big ? 1.3 : 0.8) + rnd() * 1.2, SMOKE, big ? 0.55 : 0.32, big ? 1.4 : 0.8, 2.4, -0.03, -1e4);
      }
      const gx = p.x + dir.x * 1.2, gz = p.z + dir.z * 1.2, gy = this.terrain.heightAt(gx, gz);
      if (big && p.y - gy < 3.2 && !(this.terrain.waterLevelAt?.(gx, gz) > gy)) for (let i = 0; i < 2; i++) {
        const a = rnd() * 6.283, sp = 1.5 + rnd() * 2.5;
        this.dust.emit(gx + Math.cos(a) * 0.5, gy + 0.12, gz + Math.sin(a) * 0.5, Math.cos(a) * sp + dir.x * 2, 0.4 + rnd() * 0.5, Math.sin(a) * sp + dir.z * 2, 0.5, 1.6 + rnd() * 1.6, BLAST, 0.26, 1.2, 1.8, -0.004, gy);
      }
    }
    this.audio?.gunshot?.(w.id);
  }

  fly(h) {
    const R = this.rounds, world = this.world, ray = this.ray, body = this.v.body;
    for (let i = R.length - 1; i >= 0; i--) {
      const b = R[i];
      b.age += h;
      b.prev.copy(b.p);
      ballisticStep(b.p, b.v, b.w.k, h);
      const dx = b.p.x - b.prev.x, dy = b.p.y - b.prev.y, dz = b.p.z - b.prev.z;
      const len = Math.hypot(dx, dy, dz);
      if (b.age > 8 || len < 1e-6 || b.p.y < -200) { R.splice(i, 1); continue; }
      const wl = this.terrain.waterLevelAt?.(b.p.x, b.p.z) ?? -Infinity;
      if (b.prev.y > wl && b.p.y <= wl) {
        const f = (b.prev.y - wl) / Math.max(1e-6, b.prev.y - b.p.y);
        this.splash(b.prev.x + dx * f, wl, b.prev.z + dz * f, b.w);
        R.splice(i, 1);
        continue;
      }
      ray.origin.x = b.prev.x; ray.origin.y = b.prev.y; ray.origin.z = b.prev.z;
      ray.dir.x = dx / len; ray.dir.y = dy / len; ray.dir.z = dz / len;
      const car = this.car(b, len);
      if (car) { if (car.stop) R.splice(i, 1); continue; }
      const hit = world.castRayAndGetNormal(ray, len, true, undefined, NOT_BODY, undefined, body);
      if (!hit) continue;
      const t = hit.timeOfImpact;
      const p = _v.set(b.prev.x + ray.dir.x * t, b.prev.y + ray.dir.y * t, b.prev.z + ray.dir.z * t);
      const n = _v2.set(hit.normal.x, hit.normal.y, hit.normal.z);
      const surf = this.surfaceAt(hit.collider, p) || SURFACES.dirt;
      const speed = Math.hypot(b.v.x, b.v.y, b.v.z);
      const rb = hit.collider.parent();
      if (rb && rb.isDynamic()) {
        const m = b.w.mass;
        rb.applyImpulseAtPoint({ x: b.v.x * m, y: b.v.y * m, z: b.v.z * m }, { x: p.x, y: p.y, z: p.z }, true);
      }
      this.hits++;
      this.lastHit = { x: p.x, y: p.y, z: p.z, surf: surf.name, speed, t: b.age };
      const cosI = -(b.v.x * n.x + b.v.y * n.y + b.v.z * n.z) / speed;
      const hard = surf === SURFACES.rock || surf === SURFACES.concrete;
      this.impact(p, n, surf, b.w, speed, hard && cosI < 0.2);
      if (surf.soil && !rb?.isDynamic()) { const big = b.w.calibre > 10 ? 1 : 0.42; this.v.soil.blast(p, n, 0.17 * big, (surf.mud ? 0.1 : 0.07) * big, 9 * big + 1, surf.soil.id); }
      if (hard && cosI < 0.2 && b.bounces < 2 && Math.random() < 0.7) {
        const vn = b.v.x * n.x + b.v.y * n.y + b.v.z * n.z;
        b.v.x -= 2 * vn * n.x; b.v.y -= 2 * vn * n.y; b.v.z -= 2 * vn * n.z;
        const k = 0.3 + Math.random() * 0.15;
        b.v.x = b.v.x * k + (Math.random() - 0.5) * speed * 0.05; b.v.y = b.v.y * k + Math.random() * speed * 0.04; b.v.z = b.v.z * k + (Math.random() - 0.5) * speed * 0.05;
        b.p.copy(p).addScaledVector(n, 0.02);
        b.bounces++;
        continue;
      }
      R.splice(i, 1);
    }
  }

  car(b, len) {
    const ray = this.ray, d = _t.set(ray.dir.x, ray.dir.y, ray.dir.z);
    const near = [];
    for (const u of this.cars()) {
      if (u.v === this.v || b.past === u || !u.v.shots.target) continue;
      const c = _t2.copy(u.v.pos).sub(b.prev), R = u.reach + 1, m = c.dot(d), off = c.lengthSq() - m * m;
      if (off < R * R && m + R > 0 && m - R < len) near.push({ u, R, m, off });
    }
    if (near.length > 1) near.sort((p, q) => p.m - q.m);
    for (const { u, R, m, off } of near) {
      const chord = Math.sqrt(R * R - off), far = m + chord, wall = this.world.castRay(ray, far, true, undefined, NOT_BODY, undefined, this.v.body)?.timeOfImpact ?? far;
      b.past = u;
      const hit = u.v.shots.shoot(b.w, b.prev, b.v, wall);
      if (!hit) continue;
      this.hits++;
      this.lastHit = { x: hit.at.x, y: hit.at.y, z: hit.at.z, surf: u.v.P.name, speed: b.v.length(), t: b.age, car: u.id, kind: hit.kind, left: hit.left };
      if (b.w.calibre > 10 && [METAL, BEAM, RIM, ARMOUR].includes(hit.kind)) this.sparks.emit(hit.at.x - d.x * 0.06, hit.at.y - d.y * 0.06, hit.at.z - d.z * 0.06, 0, 0, 0, hit.kind === METAL ? 0.34 : 0.6, 0.045, 9, 6.4, 3.4, 0, 0, 2);
      b.p.copy(b.prev).addScaledVector(d, hit.t);
      if (hit.stop) return hit;
      const s = b.v.length();
      b.v.multiplyScalar(hit.left);
      const k = (1 - hit.left) * s * 0.12;
      b.v.x += (Math.random() - 0.5) * k; b.v.y += (Math.random() - 0.5) * k; b.v.z += (Math.random() - 0.5) * k;
      return hit;
    }
    return null;
  }

  impact(p, n, surf, w, speed, glance) {
    const big = w.calibre > 10 ? 1 : 0.45, rnd = Math.random;
    const [r, g, b] = surf.color || [0.5, 0.45, 0.35], pale = [r * 0.95, g * 0.95, b * 0.95], dark = surf === SURFACES.wood ? [0.4, 0.29, 0.17] : [r * 0.45, g * 0.42, b * 0.4];
    const hard = surf === SURFACES.rock || surf === SURFACES.concrete;
    const nPuff = Math.round((hard ? 4 : 9) * big);
    for (let i = 0; i < nPuff; i++) {
      const up = (hard ? 2 : 4 + rnd() * 5) * big;
      this.dust.emit(p.x + n.x * 0.05, p.y + n.y * 0.05, p.z + n.z * 0.05,
        n.x * up + (rnd() - 0.5) * 2.5, n.y * up + rnd() * 1.5, n.z * up + (rnd() - 0.5) * 2.5,
        (0.3 + rnd() * 0.35) * big, 1.1 + rnd() * 1.8, pale, 0.42, 1.1 * big, 2.4, 0.02, p.y - 0.05);
    }
    const S = this.spray, col = dye(...dark), wide = hard ? 5 : 3;
    for (let i = S ? S.many((surf.soft > 0.3 || surf.mud ? 320 : 130) * big) : 0; i > 0; i--) {
      const s = (2 + rnd() * rnd() * 11) * big;
      S.put(surf.mud ? MUD : CRUMB, p.x, p.y, p.z, n.x * s + (rnd() - 0.5) * wide, n.y * s + rnd() * 2, n.z * s + (rnd() - 0.5) * wide, (0.0014 + 0.009 * Math.pow(rnd(), 3)) * big, col, { own: false });
    }
    if (hard || glance) {
      const ns = Math.round((glance ? 14 : 9) * big);
      for (let i = 0; i < ns; i++) {
        const s = 6 + rnd() * 14;
        this.sparks.emit(p.x, p.y, p.z, n.x * s * 0.6 + (rnd() - 0.5) * s, n.y * s * 0.6 + rnd() * s * 0.5, n.z * s * 0.6 + (rnd() - 0.5) * s,
          0.025 + rnd() * 0.02, 0.15 + rnd() * 0.35, 6, 3.2, 1.2, 1.0, 0.8, 0);
      }
    }
    this.audio?.impact?.(hard ? 'hard' : 'soft', p);
  }

  splash(x, y, z, w) {
    const big = w.calibre > 10 ? 1 : 0.5, rnd = Math.random;
    const S = this.spray;
    for (let i = S ? S.many(140 * big) : 0; i > 0; i--) {
      const s = (1 + 8 * rnd() * rnd()) * big + 0.6, a = rnd() * 6.283, out = 0.35 + 1.1 * rnd() * rnd();
      S.put(WATER, x, y + 0.01, z, Math.cos(a) * out, s, Math.sin(a) * out, (0.0014 + 0.005 * Math.pow(rnd(), 2.5)) * (0.6 + 0.4 * big), SPRAY, { own: false });
    }
    this.plume?.burst(WATER, x, y, z, 10 * big, 0.1 * big, 0.28, big * big, SPRAY, 0.5 + 0.35 * big);
    this.audio?.impact?.('water', { x, y, z });
  }

  shift(dx, dz) {
    for (const b of this.rounds) { b.p.x -= dx; b.p.z -= dz; b.prev.x -= dx; b.prev.z -= dz; }
    this.sparks.shift(dx, dz);
  }

  update(dt, camera, darkness = 0) {
    let n = 0;
    const cp = camera.position;
    for (const b of this.rounds) {
      if (!b.tracer || b.age > TRACER_BURN || n >= MAX_TRACERS) continue;
      const speed = b.v.length();
      const len = Math.min(speed * 0.009, Math.max(0, b.age * speed - 3));
      if (len < 0.5) continue;
      _v.copy(b.v).multiplyScalar(-1 / speed);
      const d = cp.distanceTo(b.p);
      const wdt = Math.max(b.w.calibre > 10 ? 0.035 : 0.025, d * 0.0009);
      _q.setFromUnitVectors(Z, _v);
      _m.compose(b.p, _q, _s.set(wdt, wdt, len));
      this.tracers.setMatrixAt(n++, _m);
    }
    this.tracers.count = n;
    if (n) this.tracers.instanceMatrix.needsUpdate = true;
    let li = 0, lf = null;
    this.flashes.forEach(f => {
      if (!f.on) return;
      const near = Math.min(1, Math.max(0, (camera.position.distanceTo(f.u.uO.value) - 2) / 6));
      const k = f.update(dt, near) * f.size;
      if (k > li) { li = k; lf = f; }
    });
    if (this.friendFlash?.on) this.friendFlash.update(dt, 1);
    const L = this.light, G = this.glow;
    if (lf) {
      const u = lf.u, day = FLASH_DAY + (1 - FLASH_DAY) * darkness;
      L.position.copy(u.uO.value).addScaledVector(u.uA.value, u.uLen.value * 0.3);
      G.position.copy(L.position);
      L.target.position.copy(u.uA.value).add(_v.set(0, -0.8, 0)).add(L.position);
      L.target.updateMatrixWorld();
      L.intensity = FLASH_CD * li * day;
      G.intensity = GLOW_CD * li * day;
    } else L.intensity = G.intensity = 0;
    this.sparks.update(dt);
  }

  friendShots(model, proxy, n) {
    const M = model.turret;
    if (!M) return;
    const w = this.spec?.weapons?.[0] || { v0: 1000, k: 2.6e-4, calibre: 14.5, flash: 0.9 };
    for (let i = 0; i < Math.min(n, 4); i++) {
      const p = new THREE.Vector3(), d = new THREE.Vector3();
      M.muzzle.getWorldPosition(p); M.muzzle.getWorldDirection(d).negate();
      this.rounds.push({ p, prev: p.clone(), v: d.multiplyScalar(w.v0), w: { ...w, mass: 0, recoil: 0 }, tracer: true, age: 0, bounces: 9, ghost: true });
    }
    (this.friendFlash ||= new MuzzleFlash(this.scene)).fire(M.muzzle, w.flash);
    this.audio?.gunshot?.('far');
  }
}
