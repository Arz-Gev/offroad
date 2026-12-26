import * as THREE from 'three';

const _a = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion();
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class Dangle {
  constructor() { this.items = []; this.time = 0; }

  hang(o, { len = 0.08, k = 0, damp = 2, lo = -1.4, hi = 1.4, side = 0, wind = 0 } = {}) {
    this.items.push({ o, len, k, damp, lo, hi, side, wind, x: 0, vx: 0, z: 0, vz: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), a: new THREE.Vector3(), seen: 0 });
    return o;
  }

  whip(o, { high, hz = 2.3, damp = 1.1, wind = 0.0005 }) {
    const pos = o.geometry.attributes.position;
    this.items.push({ o, whip: true, high, w: 2 * Math.PI * hz, damp, wind, rest: pos.array.slice(), x: 0, vx: 0, z: 0, vz: 0, x2: 0, u2: 0, z2: 0, w2: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), a: new THREE.Vector3(), seen: 0 });
    return o;
  }

  update(view, v, dt) {
    if (!(dt > 0)) return;
    this.time += dt;
    const root = view.m.root, n = Math.min(12, Math.ceil(dt * 240)), h = Math.min(dt, 0.05) / n;
    _q.copy(root.quaternion).invert();
    const speed = v.vel ? v.vel.length() : 0, fwd = v.speed || 0;
    for (const e of this.items) {
      const { o } = e;
      _p.setFromMatrixPosition(o.parent.matrixWorld);
      if (!e.at) e.at = o.position.clone();
      _p.copy(e.at).applyMatrix4(o.parent.matrixWorld);
      if (e.seen < 2 || _p.distanceToSquared(e.p) > 9) { e.v.set(0, 0, 0); e.a.set(0, 0, 0); if (e.seen >= 2) e.seen = 0; } else {
        _a.subVectors(_p, e.p).divideScalar(dt);
        const vx = _a.x, vy = _a.y, vz = _a.z;
        _a.sub(e.v).divideScalar(dt).clampLength(0, 40);
        if (e.seen > 2) e.a.lerp(_a, 0.4);
        e.v.set(vx, vy, vz);
      }
      e.p.copy(_p); e.seen++;
      _a.set(-e.a.x, -9.81 - e.a.y, -e.a.z).applyQuaternion(_q);
      const push = fwd * Math.abs(fwd) * e.wind, flap = speed > 4 && e.wind ? Math.sin(this.time * (17 + speed) + (e.len || e.high) * 90) * Math.min(1, speed / 25) : 0;
      if (e.whip) {
        const W = e.w * e.w, W2 = W * 14, gx = _a.x * 0.09 * W / 90, gz = (_a.z * 0.09 + push * 9) * W / 90 + flap * 0.6;
        for (let i = 0; i < n; i++) {
          e.vx += (gx * 14 - W * e.x - e.damp * e.vx) * h; e.x += e.vx * h;
          e.vz += (gz * 14 - W * e.z - e.damp * e.vz) * h; e.z += e.vz * h;
          e.u2 += (-gx * 9 - W2 * e.x2 - e.damp * 3 * e.u2) * h; e.x2 += e.u2 * h;
          e.w2 += (-gz * 9 - W2 * e.z2 - e.damp * 3 * e.w2) * h; e.z2 += e.w2 * h;
        }
        e.x = clamp(e.x, -0.75, 0.75); e.z = clamp(e.z, -0.75, 0.75);
        const P = o.geometry.attributes.position, r = e.rest, H = e.high;
        for (let i = 0; i < P.count; i++) {
          const y = r[i * 3 + 1], t = clamp(y / H, 0, 1), b = t * t * (1.6 - 0.6 * t), s = Math.sin(t * 4.2) * t;
          const dx = (e.x * b + e.x2 * s) * H, dz = (e.z * b + e.z2 * s) * H;
          P.setXYZ(i, r[i * 3] + dx, y - (dx * dx + dz * dz) * 0.55 / H, r[i * 3 + 2] + dz);
        }
        P.needsUpdate = true;
        continue;
      }
      for (let i = 0; i < n; i++) {
        const c = Math.cos(e.x), s = Math.sin(e.x);
        e.vx += ((_a.y * s - (_a.z + push * 60 + flap * 5 * (e.wind ? 1 : 0)) * c) / e.len - e.k * e.x - e.damp * e.vx) * h;
        e.x += e.vx * h;
        if (e.x < e.lo) { e.x = e.lo; e.vx *= -0.35; } else if (e.x > e.hi) { e.x = e.hi; e.vx *= -0.35; }
        if (e.side) {
          e.vz += ((_a.x * Math.cos(e.z) + _a.y * Math.sin(e.z)) / e.len - e.damp * e.vz) * h;
          e.z = clamp(e.z + e.vz * h, -e.side, e.side);
          if (Math.abs(e.z) === e.side) e.vz *= -0.35;
        }
      }
      o.rotation.x = e.x; if (e.side) o.rotation.z = e.z;
    }
  }
}
