import * as THREE from 'three';
import { crownOf } from './leafLight.js';

export const STAND = 0, SWAY = 1, FALL = 2, DOWN = 3;
const YIELD = 0.035, STIFF = 2000, DAMP = 20, SINK = 0.15, KEEP = 95, WOKEN = 0.22, DRAWN = 330;
const KIND = {
  spruce: { rho: 780, root: 105, leaf: [0.055, 0.085, 0.03], twig: true },
  pine: { rho: 820, root: 140, leaf: [0.08, 0.11, 0.045], twig: true },
  birch: { rho: 900, root: 135, leaf: [0.2, 0.26, 0.05] },
  dead: { rho: 520, root: 50, leaf: [0.16, 0.12, 0.09], twig: true, bare: true },
  apple: { rho: 950, root: 190, leaf: [0.13, 0.2, 0.05] },
  oak: { rho: 1000, root: 260, leaf: [0.1, 0.16, 0.04] },
};
const GROUND_BIT = 0x0001, TREE_BIT = 0x0010;
const LOW = (TREE_BIT << 16) | (0xffff & ~GROUND_BIT), STEM = (TREE_BIT << 16) | 0xffff;
const V3 = THREE.Vector3, UP = new V3(0, 1, 0);
const _u = new V3(), _a = new V3(), _b = new V3(), _w = new V3(), _s = new V3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const rnd = Math.random, ss = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export function rootPlate() {
  const pos = [], col = [], idx = [], N = 40, RINGS = 14;
  const noise = (x, y, z) => Math.sin(x * 5.1 + y * 3.7) * Math.cos(z * 4.3 - x * 2.9) * 0.5 + Math.sin(z * 9.7 + y * 7.3 + x * 8.1) * 0.25 + Math.sin(x * 19 + z * 7) * Math.cos(z * 21 - y * 13) * 0.16;
  for (let r = 0; r <= RINGS; r++) for (let k = 0; k < N; k++) {
    const th = Math.PI * r / RINGS, a = k / N * Math.PI * 2, ring = Math.sin(th), x = Math.cos(a) * ring, z = Math.sin(a) * ring, y = Math.cos(th);
    const e = 0.94 + 0.34 * noise(x, y, z) + 0.12 * Math.sin(a * 9 + r);
    pos.push(x * e, y * (y > 0 ? 0.26 : 0.7) * (1 + 0.5 * noise(z, x, y)), z * e);
    const d = 0.75 + 0.5 * (0.5 + noise(x * 1.7, y, z * 1.7)), g = y > 0.35 ? 1 : 0;
    col.push((0.115 - 0.03 * g) * d, (0.082 + 0.01 * g) * d, (0.054 - 0.02 * g) * d);
  }
  for (let r = 0; r < RINGS; r++) for (let k = 0; k < N; k++) { const a = r * N + k, b = r * N + (k + 1) % N; idx.push(a, b, a + N, b, b + N, a + N); }
  for (let q = 0; q < 46; q++) {
    const thin = q > 13, a = q * 2.399, tilt = -0.05 - (thin ? 1.5 : 0.8) * ((q * 0.618) % 1), len = (thin ? 0.3 : 0.5) + (thin ? 0.55 : 0.85) * ((q * 0.377) % 1), r0 = (thin ? 0.02 : 0.075) * (0.6 + 0.8 * ((q * 0.73) % 1)), base = pos.length / 3, S = thin ? 6 : 7, W = thin ? 3 : 6;
    const dir = new V3(Math.cos(a), tilt, Math.sin(a)).normalize(), side = new V3().crossVectors(dir, UP).normalize(), up = new V3().crossVectors(side, dir), at = dir.clone().multiplyScalar(thin ? 0.78 : 0.6).setY(dir.y * 0.5), bend = thin ? 0.2 : 0.11;
    for (let i = 0; i <= S; i++) {
      const t = i / S, rr = r0 * (1 - 0.85 * t), c = at.clone().addScaledVector(dir, len * t).add(new V3(Math.sin(q + t * 5) * bend * t, -0.2 * t * t + Math.cos(q * 1.7 + t * 6) * bend * 0.6 * t, Math.cos(q * 2 + t * 4) * bend * t));
      for (let k = 0; k < W; k++) { const w = k / W * Math.PI * 2; pos.push(c.x + (side.x * Math.cos(w) + up.x * Math.sin(w)) * rr, c.y + (side.y * Math.cos(w) + up.y * Math.sin(w)) * rr, c.z + (side.z * Math.cos(w) + up.z * Math.sin(w)) * rr); const v = 0.65 + 0.45 * t; col.push(0.21 * v, 0.14 * v, 0.085 * v); }
      if (i) for (let k = 0; k < W; k++) { const p = base + (i - 1) * W + k, n = base + (i - 1) * W + (k + 1) % W; idx.push(p, p + W, n, n, p + W, n + W); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class Timber {
  constructor({ RAPIER, world, variants, host, earth }) {
    Object.assign(this, { R: RAPIER, world, variants, host });
    this.all = []; this.live = new Set(); this.hit = new Set();
    this.byIndex = new Map();
    this.stale = this.busy = false; this.wet = 0; this.events = []; this.moving = [];
    this.crowns = variants.map(v => crownOf(v.kind, v.geo));
    this.soil = this.bits = this.dust = this.bend = null;
    this.eye = new V3();
    this.plates = new THREE.InstancedMesh(rootPlate(), earth || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }), 64);
    this.plates.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.plates.count = 0; this.plates.frustumCulled = false; this.plates.castShadow = this.plates.receiveShadow = true; this.plates.name = 'root plates';
  }

  of(i) {
    let S = this.byIndex.get(i);
    if (S) return S;
    const t = this.host.tree(i), v = this.variants[t.v], K = KIND[v.kind] || KIND.birch, H = v.geo.height * t.s, r0 = v.geo.trunkR * t.s, stem = K.rho * 0.42 * Math.PI * (0.8 * r0) ** 2 * H, m = stem * (K.bare ? 1.05 : 1.2);
    S = {
      i, t: { x: t.x, y: t.y, z: t.z, s: t.s, yaw: t.yaw, v: t.v }, K, kind: v.kind, H, r: Math.max(0.12, r0 * 0.95), R: 0.32 + r0 * 3, m, L: 0.4 * H, I: 0.2 * m * H * H, Mc: K.root * m, Fs: K.root * m * 1.3,
      state: STAND, hold: 1, rest: new V3(0, 1, 0), q: new THREE.Quaternion().setFromAxisAngle(UP, t.yaw), M: new THREE.Matrix4(), body: null, cols: [], pin: null, at: null, gy: 0, px: 0, pz: 0, slip: 0,
      mx: 0, mz: 0, fx: 0, fz: 0, j: 0, push: 0, calm: 0, age: 0, was: 0, slot: -1, thuds: 0, last: -1, look: 0, lx: 0, ly: 0, lz: 0, ux: 0, uy: 0, uz: 0,
      lost: 0, bx: 0, bz: 0, vx: 0, vz: 0, sh: 0, tx: 0, tz: 0, f: 2 * Math.PI * Math.max(0.55, Math.min(2.4, 17 / H)),
    };
    this.byIndex.set(i, S);
    this.all.push(S);
    this.pose(S);
    return S;
  }

  strike(col, fx, fy, fz, P) {
    const i = this.host.index(col.handle);
    if (i === undefined) return;
    const S = this.of(i), y = P.y - S.t.y + SINK, x = P.x - S.t.x, z = P.z - S.t.z;
    S.mx += y * fz - z * fy; S.mz += x * fy - y * fx; S.fx += fx; S.fz += fz;
    this.hit.add(S);
  }

  shake(S, jx, jz) {
    const j = Math.hypot(jx, jz);
    if (j < 1) return;
    const k = 1.7 * (1 - Math.exp(-j / (S.m * 7))) / j;
    S.vx += jx * k; S.vz += jz * k;
    S.sh = Math.min(1, S.sh + k * j * 0.5);
    this.live.add(S);
  }

  wake(S) {
    const { R, world } = this, t = S.t;
    this.host.hide(S.i); this.stale = true;
    if (!S.pin) { S.pin = new V3(t.x, t.y - SINK, t.z); S.at = S.pin.clone(); S.gy = S.pin.y; S.px = t.x; S.pz = t.z; }
    const at = S.at, Ic = 0.04 * S.m * S.H * S.H, Ia = S.Ia = S.m * (0.5 * S.r * S.r + 0.12 * (this.crowns[t.v].rx * t.s * 0.5) ** 2) + 5;
    const b = S.body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).setRotation(S.q).setAngularDamping(S.state >= FALL ? 1.1 : 0.12).setCcdEnabled(true)
      .setAdditionalMassProperties(S.m, { x: 0, y: S.L, z: 0 }, { x: Ic, y: Ia, z: Ic }, { x: 0, y: 0, z: 0, w: 1 }));
    const add = (d, y, g) => { const c = world.createCollider(d.setTranslation(0, y, 0).setDensity(0).setFriction(0.75).setCollisionGroups(g), b); this.host.surface(c); S.cols.push(c); };
    const H = S.H, r = S.r, cr = this.crowns[t.v];
    add(R.ColliderDesc.cylinder(1.6, r), 1.4 + SINK, LOW);
    add(R.ColliderDesc.capsule((0.58 * H - 2.2) / 2, r * 0.68), (0.58 * H + 2.2) / 2, STEM);
    add(R.ColliderDesc.capsule(0.16 * H, Math.max(0.05, r * 0.4)), 0.75 * H, STEM);
    if (!S.K.bare) add(R.ColliderDesc.capsule(cr.ry * t.s * 0.45, cr.rx * t.s * 0.2), cr.cy * t.s, STEM);
    b.recomputeMassPropertiesFromColliders();
    if (S.state === STAND) S.state = SWAY;
    S.calm = 0;
    this.live.add(S);
  }

  roots(S, b, h) {
    const p = b.translation(), q = b.rotation(), w = b.angvel(), v = b.velocityAtPoint(p), A = S.pin, K = STIFF * S.m, C = DAMP * S.m, hold = S.hold * (1 - 0.3 * this.wet), awake = S.state !== DOWN;
    _q.set(q.x, q.y, q.z, q.w); _w.set(w.x, w.y, w.z); _u.copy(UP).applyQuaternion(_q);
    b.resetForces(false); b.resetTorques(false);
    let x = A.x - p.x, z = A.z - p.z;
    const go = Math.hypot(v.x, v.z), lean = go > 0.3 ? (_u.x * v.x + _u.z * v.z) / go : 0, dig = Math.max(0.3, Math.min(2.6, 1 + 3.2 * lean));
    const up = p.y - S.gy, grip = Math.max(0, 1 - Math.max(0, up) / 0.45), lim = (S.Fs * hold + 9 * S.m * dig) * grip, l = Math.hypot(x, z) * K;
    if (l > lim) {
      const k = 1 - lim / l;
      A.x -= x * k; A.z -= z * k; S.slip += Math.hypot(x, z) * k; x -= x * k; z -= z * k;
      const d = Math.hypot(A.x - S.px, A.z - S.pz);
      if (d > 0.05) { S.gy = (this.heightAt ? this.heightAt(A.x, A.z) : S.t.y) - SINK; S.trail = (S.trail || 0) + d; S.px = A.x; S.pz = A.z; }
      if (S.trail > 0.25 && S.state >= FALL && up < 0.3) { S.trail = 0; this.soil?.pit(A.x, A.z, S.R * 0.6, S.R * 0.09, 215); }
    }
    let fx = x * K - v.x * C * grip, fz = z * K - v.z * C * grip, fy = -up * K - v.y * C;
    const f = Math.hypot(fx, fz), top = lim * 1.15;
    if (f > top && f > 0) { fx *= top / f; fz *= top / f; }
    if (fy < 0 || up > 0.3) fy = Math.max(fy, -S.Fs * hold * 0.7 * Math.max(0, 1 - up / 0.6)), fy = up > 0.3 ? Math.min(0, fy) : fy;
    S.slip = Math.max(S.slip, up * 0.8);
    b.addForceAtPoint({ x: fx, y: fy, z: fz }, p, awake);
    const Mc = S.Mc * hold;
    const spin = _w.dot(_u);
    _a.set(0, 0, 0);
    if (hold > 0.06) {
      const k = Mc / YIELD;
      _a.crossVectors(_u, S.rest);
      const s = _a.length();
      let th = _u.dot(S.rest) < 0 ? 1.57 : Math.asin(Math.min(1, s));
      if (s > 1e-6) _a.multiplyScalar(1 / s);
      if (th > YIELD) { S.rest.applyAxisAngle(_a, YIELD - th).normalize(); th = YIELD; }
      const c = 0.2 * Math.sqrt(k * S.I);
      _a.multiplyScalar(k * th).addScaledVector(_w, -c).addScaledVector(_u, spin * c);
      const T = _a.length();
      if (T > Mc * 1.3) _a.multiplyScalar(Mc * 1.3 / T);
    }
    return _a.addScaledVector(_u, -spin * S.Ia * (S.state >= FALL ? 12 : 30));
  }

  sway(S, b, h) {
    const T = this.roots(S, b, h), tilt = Math.acos(Math.min(1, _u.y));
    b.addTorque(T, true);
    S.hold = Math.min(S.hold, 1 - 0.95 * ss(0.09, 0.36, tilt), 1 - 0.95 * ss(0.12, 1.3 * S.R, S.slip));
    if (S.hold < 0.5) { this.fall(S); return; }
    S.calm = _w.length() < 0.02 ? S.calm + h : 0;
    if (S.calm > 0.7) this.stand(S);
  }

  release(S) {
    for (const c of S.cols) this.host.surface(c, true);
    S.cols.length = 0;
    if (S.body) this.world.removeRigidBody(S.body);
    S.body = null;
  }

  fall(S) {
    S.state = FALL; S.age = 0; S.was = 0;
    this.soil?.pit(S.t.x, S.t.z, S.R * 1.05, S.R * 0.42);
    this.events.push({ type: 'crack', x: S.t.x, y: S.t.y + 0.6, z: S.t.z, size: S.r, H: S.H });
    this.shed(S, 40, 0.6);
  }

  stand(S) {
    const q = S.body.rotation();
    S.q.set(q.x, q.y, q.z, q.w); S.rest.copy(UP).applyQuaternion(S.q);
    if (S.slip > 0.03) { S.state = DOWN; S.body.resetForces(false); S.body.resetTorques(false); return; }
    this.release(S);
    S.pin = S.at = null; S.slip = 0;
    S.state = STAND; S.sh = Math.max(S.sh, 0.02);
    this.pose(S);
    this.host.show(S.i, S.M, S);
    this.stale = true;
  }

  step(h) {
    for (const S of this.hit) {
      const M = Math.hypot(S.mx, S.mz), Mc = S.Mc * S.hold * (1 - 0.3 * this.wet);
      if (S.state === STAND) {
        if (M > WOKEN * Mc) { this.wake(S); S.body.applyImpulseAtPoint({ x: S.fx * h, y: 0, z: S.fz * h }, { x: S.t.x, y: S.t.y - SINK + (S.fx * S.fx + S.fz * S.fz > 1 ? Math.max(0.2, Math.min(3, M / Math.hypot(S.fx, S.fz))) : 1), z: S.t.z }, true); }
        S.jx = (S.jx || 0) + S.fx * h; S.jz = (S.jz || 0) + S.fz * h; S.hot = 0.05;
      }
      S.mx = S.mz = S.fx = S.fz = 0;
      this.live.add(S);
    }
    this.hit.clear();
    for (const S of this.live) {
      if (S.hot > 0 && (S.hot -= h) <= 0) { this.shake(S, S.jx, S.jz); this.shed(S, 6 + 70 * Math.min(1, Math.hypot(S.jx, S.jz) / (S.m * 7)), 0.4); S.jx = S.jz = 0; }
      const b = S.body;
      if (!b) continue;
      if (S.state === SWAY) this.sway(S, b, h);
      else if (S.state === FALL) this.drop(S, b, h);
      else if (!b.isSleeping()) { this.roots(S, b, h); if (S.hold > 0.06) b.addTorque(_a, false); }
    }
  }

  drop(S, b, h) {
    const T = this.roots(S, b, h), sp = _w.length(), tilt = Math.acos(Math.max(-1, Math.min(1, _u.y)));
    S.age += h;
    S.hold = Math.min(S.hold, 1 - 0.95 * ss(0.09, 0.36, tilt), 1 - 0.95 * ss(0.12, 1.3 * S.R, S.slip));
    const drag = Math.max(0, 1 - S.age / 1.6) * S.Mc * 0.12 / Math.max(0.3, sp) + S.I * 0.03 * sp;
    b.addTorque(T.addScaledVector(_w, -drag).addScaledVector(_u, _w.dot(_u) * drag), true);
    if (S.was - sp > 0.02 && _u.y < 0.75) { S.lost += 0.5 * S.I * (S.was * S.was - sp * sp); b.setAngularDamping(1.1); }
    else if (S.lost > 0) { if (S.lost > 400) this.thud(S, S.lost, _u); S.lost = 0; }
    S.was = sp;
    if ((S.look += h) > 0.2) {
      const p = b.translation(), far = Math.abs(p.x - S.lx) + Math.abs(p.y - S.ly) + Math.abs(p.z - S.lz) + 5 * (Math.abs(_u.x - S.ux) + Math.abs(_u.y - S.uy) + Math.abs(_u.z - S.uz));
      S.calm = far < 0.012 ? S.calm + S.look : 0;
      S.look = 0; S.lx = p.x; S.ly = p.y; S.lz = p.z; S.ux = _u.x; S.uy = _u.y; S.uz = _u.z;
    }
    if (S.calm > 1 && S.age > 2 || S.age > 25) { S.state = DOWN; b.resetTorques(false); b.resetForces(false); S.rest.copy(_u); }
  }

  thud(S, E, dir) {
    if (E < 1200 || S.age - S.last < 0.2) return;
    S.last = S.age;
    const big = Math.min(1, E / 60000), top = S.H * 0.7, x = S.t.x + dir.x * top, z = S.t.z + dir.z * top, y = S.t.y + dir.y * top;
    this.events.push({ type: 'thud', x, y, z, size: S.r, H: S.H, power: big, energy: E, bx: S.t.x, bz: S.t.z, dx: dir.x, dz: dir.z, len: S.H });
    S.sh = Math.min(1, S.sh + 0.3 + 0.7 * big);
    if (S.thuds++ > 3) return;
    this.shed(S, 30 + 170 * big, 2.4);
    this.bend?.burst(x, z, 2.5 + S.H * 0.22, 5 * big);
  }

  shed(S, n, v) {
    if (!this.bits || S.K.bare && n > 30) n *= 0.3;
    const B = this.bits, c = this.crowns[S.t.v], s = S.t.s, K = S.K;
    if (!B || this.eye.distanceTo(_a.set(S.t.x, S.t.y, S.t.z)) > 70) return;
    this.pose(S);
    const share = Math.min(1, 1.25 - this.eye.distanceTo(_a) / 70);
    for (n = Math.round(n * share); n > 0; n--) {
      const a = rnd() * 6.283, y = rnd() * 1.7 - 1, r = Math.sqrt(Math.max(0.05, 1 - y * y)) * Math.sqrt(rnd()) * 0.9;
      _a.set(Math.cos(a) * r * c.rx, c.cy + y * c.ry, Math.sin(a) * r * c.rx).applyMatrix4(S.M);
      if (_a.y < S.t.y - 1) continue;
      const d = 0.75 + rnd() * 0.5, twig = K.twig && rnd() < 0.72, brown = rnd() < (K.twig ? 0.3 : 0.12);
      const col = brown ? [0.17 * d, 0.115 * d, 0.05 * d] : [K.leaf[0] * d, K.leaf[1] * d, K.leaf[2] * d];
      B.add(twig ? 6 : 5, _a.x, _a.y, _a.z, (rnd() - 0.5) * v * 2, (rnd() - 0.35) * v, (rnd() - 0.5) * v * 2, twig ? 0.03 + rnd() * 0.075 : 0.024 + rnd() * 0.03, col, 45);
    }
  }

  pose(S) {
    if (S.body) { const t = S.body.translation(), q = S.body.rotation(); S.q.set(q.x, q.y, q.z, q.w); S.M.compose(_a.set(t.x, t.y, t.z), S.q, _s.setScalar(S.t.s)); }
    else if (S.pin) S.M.compose(S.at, S.q, _s.setScalar(S.t.s));
    else S.M.compose(_a.set(S.t.x, S.t.y - SINK, S.t.z), S.q, _s.setScalar(S.t.s));
    if (S.pin && S.body) (S.at ||= new V3()).copy(_a);
    return S.M;
  }

  flex(S, dt) {
    let ax = 0, az = 0;
    if (S.body && S.state !== DOWN) {
      const w = S.body.angvel(), tx = -w.z * 10, tz = w.x * 10;
      ax = -(tx - S.tx) / dt; az = -(tz - S.tz) / dt; S.tx = tx; S.tz = tz;
      const l = Math.hypot(ax, az); if (l > 90) { ax *= 90 / l; az *= 90 / l; }
      S.sh = Math.max(S.sh, Math.min(0.8, Math.hypot(tx, tz) * 0.05));
    } else S.tx = S.tz = 0;
    const f = S.f, c = 2 * 0.085 * f;
    for (let n = dt > 0.02 ? 3 : 2, h = dt / n; n > 0; n--) {
      S.vx += (ax * 0.35 - f * f * S.bx - c * S.vx) * h; S.vz += (az * 0.35 - f * f * S.bz - c * S.vz) * h;
      S.bx += S.vx * h; S.bz += S.vz * h;
    }
    const l = Math.hypot(S.bx, S.bz), cap = 14 / S.H;
    if (l > cap) { S.bx *= cap / l; S.bz *= cap / l; S.vx *= 0.8; S.vz *= 0.8; }
    S.sh *= Math.exp(-1.5 * dt);
    if (S.sh > 0.12 && rnd() < S.sh * 26 * dt) this.shed(S, 1 + rnd() * 2, 0.5);
    return S.sh > 0.004 || l > 0.0015 || Math.hypot(S.vx, S.vz) > 0.01;
  }

  update(dt, eye) {
    this.eye.copy(eye);
    this.moving = []; this.busy = false;
    for (const S of this.live) {
      const busy = dt > 0 ? this.flex(S, Math.min(dt, 0.05)) : true;
      if (S.body) { this.pose(S); this.busy = true; }
      this.moving.push(S);
      if (!busy && !(S.hot > 0) && (S.state === STAND || S.state === DOWN && (S.body?.isSleeping() ?? true))) { S.bx = S.bz = S.vx = S.vz = S.sh = 0; this.live.delete(S); }
    }
    let n = 0;
    for (const S of this.all) {
      if (S.state === DOWN) {
        const d = Math.hypot(S.pin.x - eye.x, S.pin.z - eye.z);
        if (S.body && d > KEEP + 15) { this.pose(S); this.release(S); this.live.delete(S); }
        else if (!S.body && d < KEEP) { this.wake(S); if (S.cut) { S.cut = false; S.state = FALL; S.age = S.was = S.lost = 0; } else S.body.sleep(); }
        else if (S.body && !S.body.isSleeping()) this.live.add(S);
      }
      if (S.state >= FALL && n < 64 && Math.hypot(S.pin.x - eye.x, S.pin.z - eye.z) < DRAWN) { _m.makeScale(S.R, S.R, S.R); _m.setPosition(0, 0.06 * S.R, 0); this.plates.setMatrixAt(n++, _m.premultiply(_u4(S))); }
    }
    if (n || this.plates.count) { this.plates.count = n; this.plates.instanceMatrix.needsUpdate = true; }
  }

  list(out) { out.length = 0; for (const S of this.all) if (S.state !== STAND && Math.hypot(S.t.x - this.eye.x, S.t.z - this.eye.z) < DRAWN) out.push(S); return out; }

  shift(dx, dz) {
    for (const S of this.all) {
      S.t.x -= dx; S.t.z -= dz;
      for (const p of [S.pin, S.at]) if (p) { p.x -= dx; p.z -= dz; }
      if (S.pin) { S.px -= dx; S.pz -= dz; }
      const b = S.body;
      if (b) { const p = b.translation(); b.setTranslation({ x: p.x - dx, y: p.y, z: p.z - dz }, false); }
      this.pose(S);
    }
  }

  leave(S) {
    this.pose(S); this.release(S); this.live.delete(S);
    if (S.state === FALL) { S.state = DOWN; S.cut = true; return; }
    S.state = STAND; S.pin = S.at = null; S.slip = 0; S.rest.copy(UP).applyQuaternion(S.q);
    this.pose(S);
  }

  rebind(find) {
    this.byIndex.clear(); this.hit.clear();
    this.all = this.all.filter(S => S.state !== STAND || S.rest.y < 0.9999 || this.live.has(S));
    for (const S of this.all) {
      S.i = find(S.t.x, S.t.z);
      if (S.i < 0) { if (S.body && S.state < DOWN) this.leave(S); continue; }
      this.byIndex.set(S.i, S);
      if (S.state === STAND) this.host.show(S.i, S.M, S); else this.host.hide(S.i);
    }
    this.stale = true;
  }
}

const _one = new V3(1, 1, 1), _n = new THREE.Matrix4();
function _u4(S) { if (S.body) { const t = S.body.translation(); _a.set(t.x, t.y, t.z); } else _a.copy(S.at); return _n.compose(_a, S.q, _one); }

export function tagOf(S) {
  if (S.state <= SWAY) return 1;
  const e = S.M.elements, q = v => Math.max(0, Math.min(2047, Math.round((v + 16) * 64)));
  return -1 - q(e[12] - S.t.x) - 2048 * q(e[14] - S.t.z);
}
