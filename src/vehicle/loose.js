import * as THREE from 'three';

const G = 9.81, STRIDE = 4;
export const FIXED = 0, OPEN = 1, GONE = 2;
const FAR = 160, KEEP = 240;
const V3 = THREE.Vector3;
const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _g = new V3(), _u = new V3(), _q = new THREE.Quaternion(), _i = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _r = new THREE.Matrix4(), ONE = new V3(1, 1, 1);
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);

const inBox = (b, x, y, z, m) => x >= b[0] - m && x <= b[1] + m && y >= b[2] - m && y <= b[3] + m && z >= b[4] - m && z <= b[5] + m;
const turn = (out, at, axis, angle, stretch = 1) => {
  out.makeRotationAxis(axis, angle);
  if (stretch !== 1) out.multiply(_r.makeScale(1, 1, stretch));
  out.setPosition(0, 0, 0);
  _c.copy(at).applyMatrix4(out);
  return out.setPosition(at.x - _c.x, at.y - _c.y, at.z - _c.z);
};

export class Loose {
  constructor(v) {
    this.v = v;
    this.parts = []; this.panes = [];
    this.stamp = 0; this.tick = 0; this.busy = false; this.wild = 0;
    this.events = [];
    this.skip = new Set();
    this.vel = new V3(); this.shock = 0;
    this.enabled = true;
  }

  setDefs(parts = [], panes = []) {
    this.clear();
    const find = n => parts.findIndex(p => p.name === n);
    this.parts = parts.map((d, i) => ({ d, i, up: d.up ? find(d.up) : d.of ? find(d.of) : -1, front: d.fold ? find(d.fold.name) : -1, state: FIXED, a: 0, w: 0, bend: 0, load: 0, hung: 0, age: 0,
      M: new THREE.Matrix4(), rest: new THREE.Matrix4(), body: null, pos: new V3(), quat: new THREE.Quaternion(), was: new V3(), wasQ: new THREE.Quaternion(), hingeV: new V3(), known: false,
      c: new V3(d.box?.[0], d.box?.[1], d.box?.[2]), at: d.hinge ? new V3(...d.hinge.at) : null, axis: new V3(...(d.hinge?.axis || d.hang?.axis || [0, 1, 0])).normalize() }));
    this.panes = panes.map((d, i) => ({ d, i, at: new V3(...d.at), hit: new V3(...d.at), level: 0, on: d.on ? find(d.on) : -1 }));
    this.stamp++;
  }

  partAt(x, y, z) { return this.parts.findIndex(p => p.d.in.some(b => inBox(b, x, y, z, 0.025))); }

  gone(i) { return this.parts[i].state === GONE; }

  clear() {
    for (const p of this.parts) if (p.body) { this.v.world.removeRigidBody(p.body); p.body = null; }
    this.skip.clear();
  }

  reset() {
    this.clear();
    for (const p of this.parts) { p.state = FIXED; p.a = p.w = p.bend = p.load = p.hung = p.age = 0; p.known = p.hidden = false; p.with = p.squash = undefined; p.col = null; p.M.identity(); }
    for (const g of this.panes) { g.level = 0; g.hit.copy(g.at); }
    this.shock = 0; this.busy = false; this.wild = 0;
    this.stamp++;
  }

  say(type, p, at, power = 1, name = '') { if (this.events.length < 24) this.events.push({ type, name: p?.d.name || name, kg: p?.d.kg || 0, x: at.x, y: at.y, z: at.z, power }); }
  take() { const e = this.events; this.events = []; return e; }

  world(p, out) { return out.applyQuaternion(this.v.quat).add(this.v.pos); }

  strain(points) {
    const L = this.v.crush.lattice;
    let s = 0;
    for (const q of points) s = Math.max(s, L.strain(q[0], q[1], q[2]));
    return s;
  }

  pound(i, fn) { const p = this.parts[i]; if (fn > p.load) p.load = fn; }

  step(h) {
    if (++this.tick % STRIDE || !this.parts.length) return;
    const dt = h * STRIDE, v = this.v, C = v.crush, L = C.lattice;
    const jolt = _a.copy(v.vel).sub(this.vel).length() / dt / G;
    this.vel.copy(v.vel);
    this.shock = Math.max(this.shock * Math.exp(-dt / 0.15), jolt < 400 ? jolt : 0);
    const hurt = this.enabled && L?.bent && C.soft;
    if (!hurt && !this.busy && !this.parts.some(p => p.load > (p.d.snap || 1e9))) { for (const p of this.parts) p.load = 0; return; }
    for (const p of this.parts) {
      if (p.d.of || p.state === GONE) continue;
      const d = p.d, up = p.up >= 0 ? this.parts[p.up] : null;
      if (up?.state === GONE) { this.follow(p, up); continue; }
      const strain = hurt ? this.strain(d.mounts) : 0, over = p.load / d.snap;
      p.load = 0;
      if (this.enabled && (over > 1 || strain > d.tear + (d.hang && p.state === FIXED ? 0 : d.hang ? 0.5 : 0))) {
        if (d.hang && p.state === FIXED && over <= 1) this.hang(p);
        else { this.tear(p, over > 1 ? 1 : 0.6); continue; }
      } else if (p.state === FIXED && d.hinge && this.enabled) {
        const s = hurt ? Math.max(L.strain(...d.latch), strain * 0.6) : 0;
        if (s + Math.max(0, this.shock - 14) * 0.012 > d.give) { p.state = OPEN; p.a = 0.01; p.w = 0.6; p.known = false; this.busy = true; this.say('latch', p, this.world(p, _b.set(...d.latch))); this.stamp++; }
      }
      if (d.fold && L) this.fold(p, L);
      if (p.state === OPEN) this.swing(p, dt);
    }
    if (hurt) this.glass(L);
    this.fly(dt);
    this.pose();
  }

  fold(p, L) {
    const D = p.d, h = D.hinge.at, l = D.latch;
    L.moved(l[0], l[1], l[2], _a); L.moved(h[0], h[1], h[2], _b);
    const full = Math.abs(l[2] - h[2]), short = THREE.MathUtils.clamp(_a.z - _b.z, 0, full * 0.55), bend = short > 0.012 ? Math.acos((full - short) / full) : 0;
    if (Math.abs(bend - p.bend) > 1e-3) { p.bend = bend; p.squash = full / (full - short); this.stamp++; }
  }

  hang(p) {
    const D = p.d.hang, L = this.v.crush.lattice, l = L.strain(...D.l), r = L.strain(...D.r);
    p.state = OPEN; p.hung = l > r ? 1 : -1; p.a = 0; p.w = 0.4; p.known = false;
    p.at = new V3(...(p.hung > 0 ? D.r : D.l)); p.axis.set(...D.axis).multiplyScalar(p.hung);
    this.busy = true; this.stamp++;
    this.say('latch', p, this.world(p, _b.copy(p.c)));
  }

  swing(p, dt) {
    const v = this.v, d = p.d, H = d.hinge || d.hang, L = v.crush.lattice;
    const at = _a.copy(p.at).add(L ? L.moved(p.at.x, p.at.y, p.at.z, _b) : _b.set(0, 0, 0));
    this.world(p, _b.copy(at));
    v.pointVel(_b, _c);
    if (!p.known) { p.hingeV.copy(_c); p.known = true; }
    _i.copy(v.quat).invert();
    const pull = _g.copy(_c).sub(p.hingeV).multiplyScalar(-1 / dt).clampLength(0, 600);
    p.hingeV.copy(_c);
    pull.y -= G;
    pull.applyQuaternion(_i);
    const wind = _c.negate().applyQuaternion(_i);
    turn(_m, at, p.axis, p.a);
    const arm = _d.copy(p.c).sub(at), I = Math.max(0.05, d.kg * 1.35 * (arm.lengthSq() - arm.dot(p.axis) ** 2));
    arm.copy(p.c).applyMatrix4(_m).sub(at);
    let tau = _u.crossVectors(arm, pull).dot(p.axis) * d.kg;
    if (d.face) {
      const n = _b.set(...d.face).transformDirection(_m), un = wind.dot(n), area = 4 * d.box[3] * d.box[4] * (Math.abs(d.face[2]) > 0.5 ? 1 : 0) + 4 * d.box[4] * d.box[5] * (Math.abs(d.face[0]) > 0.5 ? 1 : 0) + 4 * d.box[3] * d.box[5] * (Math.abs(d.face[1]) > 0.5 ? 1 : 0);
      tau += _u.crossVectors(arm, n).dot(p.axis) * 0.72 * area * un * wind.length();
    }
    const hold = (H.hold || 0) * dt / I;
    p.w += tau / I * dt;
    p.w *= Math.exp(-dt * 0.9);
    p.w = Math.abs(p.w) <= hold ? 0 : p.w - Math.sign(p.w) * hold;
    p.w = THREE.MathUtils.clamp(p.w, -22, 22);
    p.a += p.w * dt;
    const hard = Math.abs(p.w);
    if (p.a < 0) { p.a = 0; if (hard > 0.9) this.say('slam', p, this.world(p, _b.copy(arm).add(at)), hard / 6); p.w *= -0.28; }
    if (p.a > H.to) {
      p.a = H.to;
      if (hard > 1.4) this.say('slam', p, this.world(p, _b.copy(arm).add(at)), hard / 6);
      if (d.name === 'Bonnet' && hard > 4) this.crack('Windscreen', _b.set(0.1, 1.5, -0.66), 0.45 + hard * 0.05);
      if (hard > (d.hang ? 5 : 8.5)) { this.tear(p, 0.4); return; }
      p.w *= -0.2;
    }
    if (p.a > 0.06 && this.scrape(p, at, dt)) return;
    this.stamp++;
  }

  scrape(p, at, dt) {
    const v = this.v, C = v.crush, d = p.d, b = d.box;
    turn(_m, at, p.axis, p.a);
    for (let k = 0; k < 8; k++) {
      const q = _d.set(b[0] + (k & 1 ? b[3] : -b[3]), b[1] + (k & 2 ? b[4] : -b[4]), b[2] + (k & 4 ? b[5] : -b[5])).applyMatrix4(_m);
      _u.copy(q).sub(at);
      this.world(p, q);
      for (const f of C.hfs) {
        const s = v.gear.hfGap(f, q, _g);
        if (s > -0.004 || s < -1.2) continue;
        _i.copy(v.quat).invert(); _g.applyQuaternion(_i);
        const lever = _b.crossVectors(_u, _g).dot(p.axis);
        if (Math.abs(lever) < 0.05) { if (s < -0.12) { this.tear(p, 0.3); return true; } continue; }
        const fix = THREE.MathUtils.clamp(-s / lever, -0.09, 0.09);
        p.a += fix; p.w = p.w * 0.6 + fix * 4;
        if ((p.a < -0.02 || p.a > (d.hinge || d.hang).to + 0.02) && s < -0.1) { this.tear(p, 0.3); return true; }
        p.a = THREE.MathUtils.clamp(p.a, 0, (d.hinge || d.hang).to);
        this.rub = Math.min(1, v.vel.length() / 12);
      }
      for (const c of C.others) {
        if (this.skip.has(c.handle)) continue;
        const s = C.inside(c, q, _g);
        if (s > 0.02) { v.pointVel(q, _b); if (_b.length() > 2.5 || s > 0.15) { this.tear(p, 0.8); return true; } p.w -= Math.sign(p.w || 1) * 0.6; p.a = Math.max(0, p.a - 0.05); }
      }
    }
    return false;
  }

  tear(p, kick) {
    const v = this.v, R = v.RAPIER, d = p.d, b = d.box, L = v.crush.lattice;
    if (p.state !== OPEN) this.matrix(p);
    p.rest.makeTranslation(-b[0], -b[1], -b[2]);
    _n.compose(v.pos, v.quat, ONE).multiply(p.M).multiply(_m.makeTranslation(b[0], b[1], b[2]));
    if (L) L.moved(b[0], b[1], b[2], _d); else _d.set(0, 0, 0);
    _n.decompose(_a, _q, _b); _q.normalize();
    const c = R.ColliderDesc.roundCuboid(Math.max(0.012, b[3] - 0.012), Math.max(0.012, b[4] - 0.012), Math.max(0.012, b[5] - 0.012), 0.012).setTranslation(_d.x, _d.y, _d.z).setDensity(d.kg / Math.max(0.004, 8 * b[3] * b[4] * b[5])).setFriction(0.62).setRestitution(0.12)
      .setCollisionGroups((8 << 16) | 0xffff);
    p.body = v.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(_a.x, _a.y, _a.z).setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }).setAngularDamping(0.35).setLinearDamping(0.04).setCcdEnabled(true));
    p.col = v.world.createCollider(c, p.body);
    this.skip.add(p.col.handle);
    v.pointVel(_a, _c);
    const out = _b.copy(p.c).sub(_u.set(0, 1.1, 0.2)).normalize().applyQuaternion(v.quat), s = Math.sin(this.tick * 1.7 + p.i * 2.3), k = (0.8 + 1.6 * kick) * Math.min(1.4, 0.4 + v.vel.length() * 0.09);
    p.body.setLinvel({ x: _c.x + out.x * k, y: _c.y + out.y * k + 0.9 * k, z: _c.z + out.z * k }, true);
    p.body.setAngvel({ x: 2.4 * k * s, y: 2.1 * k * Math.cos(s * 9), z: 2.6 * k * Math.sin(s * 5) }, true);
    p.state = GONE; p.age = 0; p.a = 0; p.bend = p.d.fold ? p.bend : 0;
    p.pos.copy(_a); p.quat.copy(_q); p.was.copy(_a); p.wasQ.copy(_q);
    this.busy = true; this.wild++; this.stamp++;
    this.say('tear', p, _a, kick);
    if (d.light) this.v.crush.drop?.(p.i);
    if (d.name === 'Tailgate') this.spare = true;
  }

  follow(p, up) {
    p.state = GONE; p.with = up.i; p.age = 0;
    if (p.d.light) this.v.crush.drop?.(p.i);
    this.stamp++;
  }

  glass(L) {
    for (const g of this.panes) {
      if (g.level >= 2) continue;
      const q = g.d.at, on = g.on >= 0 ? this.parts[g.on] : null, s = L.strain(q[0], q[1], q[2]) + (on && !on.d.of ? 0.25 * L.strain(...on.d.mounts[0]) : 0);
      if (g.d.lamp) { if (s > 0.14) { g.level = 2; this.say('lamp', null, this.world(null, _b.copy(g.at)), 1, g.d.name); this.stamp++; } continue; }
      if (g.d.layered) {
        const want = s > 0.06 ? Math.min(1, 0.25 + s * 1.6) : 0;
        if (want > g.level + 0.02) { if (g.level < 0.01) this.say('crack', null, this.world(null, _b.copy(g.at)), 1, g.d.name); g.level = want; this.stamp++; }
      } else if (s > 0.16) { g.level = 2; this.say('glass', null, this.world(null, _b.copy(g.at)), 1, g.d.name); this.stamp++; }
    }
  }

  crack(name, at, level) {
    const g = this.panes.find(x => x.d.name === name);
    if (!g || g.level >= level) return;
    if (g.level < 0.01) g.hit.copy(at);
    g.level = g.d.layered ? Math.min(1, level) : 2;
    this.say(g.d.layered ? 'crack' : 'glass', null, this.world(null, _b.copy(g.at)), 1, name);
    this.stamp++;
  }

  track() {
    if (!this.wild) return;
    for (const p of this.parts) {
      if (!p.body) continue;
      const t = p.body.translation(), q = p.body.rotation();
      p.was.copy(p.pos); p.wasQ.copy(p.quat);
      p.pos.set(t.x, t.y, t.z); p.quat.set(q.x, q.y, q.z, q.w);
    }
  }

  fly(dt) {
    const v = this.v;
    for (const p of this.parts) {
      if (p.state !== GONE || !p.body) continue;
      p.age += dt;
      const t = p.body.translation();
      _a.set(t.x, t.y, t.z);
      if (p.col && this.skip.has(p.col.handle) && p.age > 0.5) {
        if (_a.distanceTo(v.pos) > 3.4 || p.age > 3) this.skip.delete(p.col.handle);
      }
      if (_a.distanceTo(v.pos) > FAR || p.age > KEEP || !Number.isFinite(t.y) || t.y < v.pos.y - 200) { v.world.removeRigidBody(p.body); p.body = null; p.col = null; p.hidden = true; }
      this.stamp++;
    }
  }

  matrix(p) {
    const d = p.d, L = this.v.crush.lattice, up = p.up >= 0 && !d.of ? this.parts[p.up] : null;
    p.M.identity();
    if (d.hinge || p.hung) {
      const at = _a.copy(p.at).add(L ? L.moved(p.at.x, p.at.y, p.at.z, _b) : _b.set(0, 0, 0)), a = p.a + (d.fold ? p.bend : 0);
      if (a) turn(p.M, at, p.axis, a, d.fold && p.bend ? p.squash : 1);
      if (d.fold) {
        const f = this.parts[p.front], z = d.fold.z;
        f.M.copy(p.M);
        if (p.bend) { L.moved(0, d.fold.y, z, _d); f.M.multiply(turn(_n, _d.add(_b.set(0, d.fold.y, z)), p.axis, -2 * p.bend)); }
        f.state = p.state;
      }
    }
    if (up) p.M.premultiply(up.M);
  }

  pose() { for (const p of this.parts) if (!p.d.of && p.state !== GONE) this.matrix(p); }

  write(uPart, uPane, pos = this.v.pos, quat = this.v.quat, k = 1) {
    const inv = _m.compose(pos, quat, ONE).invert();
    for (const p of this.parts) {
      if (p.d.of) continue;
      const M = uPart[p.i + 1];
      if (p.state !== GONE || p.with !== undefined && this.parts[p.with].state !== GONE) M.copy(p.M);
      else {
        const o = p.with !== undefined ? this.parts[p.with] : p;
        if (!o.body) M.copy(NOWHERE);
        else M.compose(_a.lerpVectors(o.was, o.pos, k), _q.slerpQuaternions(o.wasQ, o.quat, k), ONE).multiply(o.rest).premultiply(inv);
      }
      if (p.front >= 0) {
        const f = this.parts[p.front], F = uPart[p.front + 1];
        if (p.state !== GONE) F.copy(f.M);
        else { F.copy(M); if (p.bend) F.multiply(_n.copy(p.M).invert()).multiply(f.M); }
      }
    }
    for (const g of this.panes) uPane[g.i + 1].set(g.hit.x, g.hit.y, g.hit.z, g.level);
  }

  lampsLeft(re) {
    let n = 0, on = 0;
    for (const g of this.panes) if (g.d.lamp && re.test(g.d.name)) { n++; if (!(g.level > 0.5 || g.on >= 0 && this.parts[g.on].state === GONE)) on++; }
    return n ? on / n : 1;
  }

  lampDead(name) { const g = this.panes.find(x => x.d.name === name); return !!g && (g.level > 0.5 || g.on >= 0 && this.parts[g.on].state === GONE); }

  shift(dx, dz) {
    this.vel.copy(this.v.vel);
    for (const p of this.parts) {
      if (!p.body) continue;
      const t = p.body.translation();
      p.body.setTranslation({ x: t.x - dx, y: t.y, z: t.z - dz }, false);
      for (const q of [p.pos, p.was]) { q.x -= dx; q.z -= dz; }
    }
    this.stamp++;
  }
}
