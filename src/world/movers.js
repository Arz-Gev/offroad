import * as THREE from 'three';
import { ORIGIN } from './origin.js';

const G = 9.81, MU = 0.7, V3 = THREE.Vector3;
const _p = new V3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _u = new V3();
export const HEAVIEST = 5200;

export class Movers {
  constructor({ RAPIER, world, surfaces }) {
    Object.assign(this, { R: RAPIER, world, surfaces });
    this.by = new Map(); this.live = new Set(); this.struck = new Set(); this.kept = new Map();
    this.events = []; this.wet = 0; this.busy = false; this.soil = null; this.heightAt = null;
  }

  make(o) {
    return Object.assign({ q: new THREE.Quaternion(), turn: null, body: null, c: null, fx: 0, fy: 0, fz: 0, ax: 0, ay: 0, az: 0, w: 0, calm: 0, vx: 0, vy: 0, vz: 0, hush: 0, tx: 0, tz: 0, moved: false, look: 0, lx: 0, ly: 0, lz: 0, qx: 0, qy: 0, qz: 0, qw: 1 }, o);
  }

  desc(it) {
    const d = it.shape();
    return d && d.setTranslation(it.x, it.y, it.z).setRotation(it.turn ? _q.copy(it.q).multiply(it.turn) : it.q).setFriction(it.mu);
  }

  strike(handle, fx, fy, fz, P) {
    const it = this.by.get(handle);
    if (!it) return false;
    const f = Math.abs(fx) + Math.abs(fy) + Math.abs(fz);
    it.fx += fx; it.fy += fy; it.fz += fz; it.w += f;
    it.ax += P.x * f; it.ay += P.y * f; it.az += P.z * f;
    this.struck.add(it);
    return true;
  }

  wake(it) {
    const { R, world } = this;
    it.stream.pull(it);
    const b = it.body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(it.x, it.y, it.z).setRotation(it.q).setLinearDamping(0.08).setAngularDamping(0.6).setCcdEnabled(true));
    const d = it.shape();
    if (it.turn) d.setRotation(it.turn);
    const c = it.c = world.createCollider(d.setDensity(it.rho).setFriction(it.mu).setRestitution(0.04), b);
    this.surfaces.set(c.handle, it.surface);
    b.recomputeMassPropertiesFromColliders();
    if (!it.moved) this.soil?.pit(it.x, it.z, it.size * 0.85, it.size * 0.2, 200);
    it.moved = true; it.calm = 0; it.tx = it.x; it.tz = it.z; it.vx = it.vy = it.vz = 0;
    this.live.add(it);
    this.events.push({ type: 'loose', kind: it.kind, x: it.x, y: it.y, z: it.z, m: it.m });
  }

  settle(it) {
    const b = it.body, p = b.translation(), q = b.rotation();
    it.x = p.x; it.y = p.y; it.z = p.z; it.q.set(q.x, q.y, q.z, q.w);
    this.surfaces.delete(it.c.handle);
    this.world.removeRigidBody(b);
    it.body = it.c = null; it.grip = it.grip * 0.3;
    this.live.delete(it);
    this.draw(it, true);
    this.kept.set(it.key, { x: it.x + ORIGIN.x, y: it.y, z: it.z + ORIGIN.z, q: it.q.clone(), grip: it.grip });
    it.stream.place(it);
  }

  settleAll() { for (const it of [...this.live]) this.settle(it); }

  restore(it) {
    const k = this.kept.get(it.key);
    if (!k) return;
    it.x = k.x - ORIGIN.x; it.y = k.y; it.z = k.z - ORIGIN.z; it.q.copy(k.q); it.grip = k.grip; it.moved = true;
    this.draw(it, true);
  }

  draw(it, all) {
    if (it.body) { const p = it.body.translation(), q = it.body.rotation(); _p.set(p.x, p.y, p.z); _q2.set(q.x, q.y, q.z, q.w); } else { _p.set(it.x, it.y, it.z); _q2.copy(it.q); }
    it.write(_p, _q2, all);
  }

  step(h) {
    if (this.struck.size) {
      for (const it of this.struck) {
        if (!it.body && it.w > 0) {
          const push = Math.hypot(it.fx, it.fz), hold = (it.m * G + Math.max(0, -it.fy)) * MU + it.grip * (1 - 0.4 * this.wet);
          if (push > hold) { this.wake(it); it.body.applyImpulseAtPoint({ x: it.fx * h, y: Math.max(0, it.fy) * h, z: it.fz * h }, { x: it.ax / it.w, y: it.ay / it.w, z: it.az / it.w }, true); }
        }
        it.fx = it.fy = it.fz = it.ax = it.ay = it.az = it.w = 0;
      }
      this.struck.clear();
    }
    for (const it of this.live) {
      const v = it.body.linvel(), dv = Math.hypot(v.x - it.vx, v.y - it.vy + G * h, v.z - it.vz);
      it.hush -= h;
      if (dv > 0.5 && it.hush <= 0) { const p = it.body.translation(); it.hush = 0.14; this.events.push({ type: 'knock', kind: it.kind, x: p.x, y: p.y, z: p.z, m: it.m, dv }); }
      it.vx = v.x; it.vy = v.y; it.vz = v.z;
      if ((it.look += h) > 0.15) {
        const p = it.body.translation(), q = it.body.rotation();
        it.calm = Math.abs(p.x - it.lx) + Math.abs(p.y - it.ly) + Math.abs(p.z - it.lz) + 0.4 * (1 - Math.abs(q.x * it.qx + q.y * it.qy + q.z * it.qz + q.w * it.qw)) < 0.006 ? it.calm + it.look : 0;
        it.look = 0; it.lx = p.x; it.ly = p.y; it.lz = p.z; it.qx = q.x; it.qy = q.y; it.qz = q.z; it.qw = q.w;
      }
      if (it.calm > 0.55) this.settle(it);
    }
  }

  update() {
    this.busy = this.live.size > 0;
    for (const it of this.live) {
      this.draw(it, false);
      const p = it.body.translation(), d = Math.hypot(p.x - it.tx, p.z - it.tz);
      if (d < it.size * 0.6) continue;
      it.tx = p.x; it.tz = p.z;
      if (this.heightAt && p.y - this.heightAt(p.x, p.z) < it.size) this.soil?.pit(p.x, p.z, it.size * 0.6, Math.min(0.06, 0.012 + it.m * 2e-5), 110);
    }
  }
}

export function vertexParts(parts, x, y, z) {
  return (p, q, all) => {
    parts.forEach((L, k) => {
      if (k && !all) return;
      const P = L.geo.attributes.position, N = L.geo.attributes.normal, a = L.at, n = L.n;
      if (!L.p0) {
        if (!L.geo.attributes.aRest) {
          const c = P.count, R = new Float32Array(c * 4), M = N.array.slice();
          for (let i = 0; i < c; i++) { R[i * 4] = P.array[i * 3]; R[i * 4 + 1] = P.array[i * 3 + 1]; R[i * 4 + 2] = P.array[i * 3 + 2]; }
          L.geo.setAttribute('aRest', new THREE.BufferAttribute(R, 4)); L.geo.setAttribute('aRestN', new THREE.BufferAttribute(M, 4, true));
        }
        L.p0 = P.array.slice(a * 3, (a + n) * 3); L.n0 = N.array.slice(a * 4, (a + n) * 4);
        for (let i = 0; i < n * 3; i += 3) { L.p0[i] -= x; L.p0[i + 1] -= y; L.p0[i + 2] -= z; }
        L.geo.boundingSphere.radius += 6;
      }
      _m.makeRotationFromQuaternion(q);
      const e = _m.elements, o = L.p0, u = L.n0, A = P.array, B = N.array;
      for (let i = 0; i < n; i++) {
        const i3 = i * 3, i4 = i * 4, j = (a + i) * 3, j4 = (a + i) * 4;
        A[j] = e[0] * o[i3] + e[4] * o[i3 + 1] + e[8] * o[i3 + 2] + p.x;
        A[j + 1] = e[1] * o[i3] + e[5] * o[i3 + 1] + e[9] * o[i3 + 2] + p.y;
        A[j + 2] = e[2] * o[i3] + e[6] * o[i3 + 1] + e[10] * o[i3 + 2] + p.z;
        B[j4] = e[0] * u[i4] + e[4] * u[i4 + 1] + e[8] * u[i4 + 2];
        B[j4 + 1] = e[1] * u[i4] + e[5] * u[i4 + 1] + e[9] * u[i4 + 2];
        B[j4 + 2] = e[2] * u[i4] + e[6] * u[i4 + 1] + e[10] * u[i4 + 2];
      }
      P.addUpdateRange(a * 3, n * 3); P.needsUpdate = true;
      N.addUpdateRange(a * 4, n * 4); N.needsUpdate = true;
    });
  };
}

export function instancePart(mesh, i, r) {
  return (p, q) => {
    _m.compose(p, q, _u.set(r, r, 1));
    mesh.setMatrixAt(i, _m);
    mesh.instanceMatrix.addUpdateRange(i * 16, 16); mesh.instanceMatrix.needsUpdate = true;
    if (mesh.boundingSphere && !mesh.wide) { mesh.boundingSphere.radius += 8; mesh.wide = true; }
  };
}
