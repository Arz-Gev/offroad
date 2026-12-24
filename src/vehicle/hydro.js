import * as THREE from 'three';

const V3 = THREE.Vector3;
const RHO = 1000, G = 9.81;
const NX = 2, NZ = 3;
const CD = [1.1, 1.2, 0.9], SHADED = 0.12, BOW_LIFT = 0.45;
const FLOOD = 12, DRAIN = 6, MAX_G = 2.2;

const _p = new V3(), _v = new V3(), _f = new V3(), _r = new V3(), _q = new THREE.Quaternion();
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export class Hydro {
  constructor(v, water) {
    this.v = v;
    this.water = water;
    this.level = new Float64Array(v.nW).fill(-Infinity);
    this.depth = new Float64Array(v.nW);
    this.next = 0;
    this.flow = { x: 0, z: 0 };
    this.flood = 0;
    this.wetBrakes = 0;
    this.gulp = 0;
    this.wading = 0;
    this.drag = 0;
    this.F = new V3(); this.T = new V3(); this.Th = new V3();
    this.setBoxes(v.P.colliders);
  }

  setBoxes(list) {
    const hull = this.v.P.hull || {}, big = list.filter(([, , , hx, hy, hz]) => hx * hy * hz > 0.12);
    const z0 = Math.min(...big.map(b => b[2] - b[5])), z1 = Math.max(...big.map(b => b[2] + b[5])), low = Math.min(...big.map(b => b[1] - b[4]));
    this.cols = [];
    const add = ([cx, cy, cz, hx, hy, hz], fill, k) => {
      const front = cz - hz < z0 + 0.1, rear = cz + hz > z1 - 0.1;
      for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
        this.cols.push({
          x: cx + hx * (i ? 0.5 : -0.5), y: cy, z: cz + hz * 2 * ((j + 0.5) / NZ - 0.5), hx: hx / NX, hy, hz: hz / NZ, fill,
          front: j === 0 ? (front ? k : SHADED) : SHADED * 0.5, rear: j === NZ - 1 ? (rear ? k : SHADED) : SHADED * 0.5, side: i ? 1 : -1, wheel: (j * 2 >= NZ ? 2 * (this.v.nA - 1) : 0) + i,
        });
      }
    };
    for (const b of big) add(b, hull.sealed ? 0.92 : b[4] < 0.45 && !hull.sealed ? 0.25 : 0.5, 1);
    if (!hull.sealed) add([0, low - 0.14, 0, 0.5, 0.14, (z1 - z0) / 2 - 0.2], 0, 0.7);
  }

  reset() { this.level.fill(-Infinity); this.flood = this.wetBrakes = this.gulp = this.wading = 0; this.next = 0; }

  step(h) {
    const v = this.v, w = v.wheels[this.next];
    this.next = (this.next + 1) % v.nW;
    this.level[w.i] = this.water.level(w.hub.x, w.hub.z);
    let top = -Infinity;
    for (let i = 0; i < v.nW; i++) { const l = this.level[i]; if (l > top) top = l; }
    for (const ax of v.axles) ax.hFu = 0;
    for (const x of v.wheels) x.hFu = 0;
    this.wading = 0; this.drag = 0;
    if (!(top > v.pos.y - 3)) { this.dry(h); return; }
    const F = this.F.set(0, 0, 0), T = this.T.set(0, 0, 0), Th = this.Th.set(0, 0, 0), P = v.P, up = v.up;
    this.water.flow(v.pos.x, v.pos.z, this.flow);
    const fl = this.flow, R = v.R, W = P.tire.width, rim = Math.min(P.tire.rimRadius * R / P.tire.radius, 0.7 * R);
    let soaked = 0, wet = 0;
    for (const x of v.wheels) {
      const d = this.depth[x.i] = clamp(this.level[x.i] - (x.hub.y - R), 0, 2 * R);
      if (d <= 0) continue;
      wet = Math.max(wet, d);
      const c = 1 - d / R, seg = (Math.acos(clamp(c, -1, 1)) - c * Math.sqrt(Math.max(0, 1 - c * c))) / Math.PI;
      const lift = RHO * G * Math.PI * (R * R - 0.6 * rim * rim) * W * seg;
      if (x.axle.ind) x.hFu = lift * up.y; else { x.axle.hFu += lift * up.y; }
      if (d > 0.7 * R) soaked++;
      v.pointVel(x.hub, _v);
      _v.x -= fl.x; _v.z -= fl.z; _v.y = 0;
      const along = _v.dot(x.fwd), across = _v.dot(x.spinAxis), lead = x.axle.front === along > 0 ? 1 : 0.5;
      _f.copy(x.fwd).multiplyScalar(-0.5 * RHO * 0.9 * W * d * lead * Math.abs(along) * along)
        .addScaledVector(x.spinAxis, -0.5 * RHO * 1.0 * Math.PI * R * R * seg * Math.abs(across) * across);
      _f.y = 0;
      this.put(_f, x.hub);
    }
    let hull = 0;
    _q.copy(v.quat).invert();
    for (const c of this.cols) {
      _p.set(c.x, c.y, c.z).applyQuaternion(v.quat).add(v.pos);
      const e = Math.abs(up.y) * c.hy + Math.abs(v.right.y) * c.hx + Math.abs(v.back.y) * c.hz, lv = this.level[c.wheel];
      const f = clamp((lv - _p.y + e) / (2 * e), 0, 1);
      if (f <= 0) continue;
      _p.y += e * (f - 1);
      const vol = 8 * c.hx * c.hy * c.hz * f;
      hull = Math.max(hull, c.fill ? lv - _p.y : 0);
      v.pointVel(_p, _v);
      _v.x -= fl.x; _v.z -= fl.z;
      _v.applyQuaternion(_q);
      const ax = 4 * c.hy * c.hz * f * (Math.sign(_v.x) === c.side ? 1 : SHADED), ay = 4 * c.hx * c.hz * Math.min(1, 5 * f) * (c.fill ? 1 : 0.35), az = 4 * c.hx * c.hy * f * (_v.z < 0 ? c.front : c.rear);
      _f.set(-0.5 * RHO * CD[0] * ax * Math.abs(_v.x) * _v.x, -0.5 * RHO * CD[1] * ay * Math.abs(_v.y) * _v.y, -0.5 * RHO * CD[2] * az * Math.abs(_v.z) * _v.z);
      _f.y += BOW_LIFT * Math.abs(_f.z) * (1 - 0.6 * f);
      _f.applyQuaternion(v.quat);
      _f.y += RHO * G * vol * c.fill * (1 - this.flood);
      this.put(_f, _p);
    }
    const lim = MAX_G * v.totalMass * G, hd = Math.hypot(F.x, F.z), k = 1 / (1 + hd / lim);
    F.x *= k; F.z *= k; T.addScaledVector(Th, k); Th.set(0, 0, 0);
    this.drag = hd * k;
    if (P.hull?.jet) this.jet(P.hull.jet, hull);
    v.body.addForce(F, true); v.body.addTorque(T.add(Th), true);
    this.wading = wet;
    if (!P.hull?.sealed) {
      this.flood = hull > 0 ? Math.min(0.95, this.flood + h * (1 - this.flood) / FLOOD * Math.min(2, Math.sqrt(hull / 0.3))) : Math.max(0, this.flood - h / DRAIN);
      this.wetBrakes = Math.min(1, this.wetBrakes + h * soaked * 0.5);
    }
    this.drown(h);
  }

  put(f, p) {
    this.F.add(f);
    _r.subVectors(p, this.v.com);
    this.T.x -= _r.z * f.y; this.T.z += _r.x * f.y;
    this.Th.x += _r.y * f.z; this.Th.y += _r.z * f.x - _r.x * f.z; this.Th.z -= _r.y * f.x;
  }

  jet(max, hull) {
    const v = this.v, c = v.ctl, d = v.drivetrain;
    if (hull < 0.15 || !d.running) return;
    const back = d.gearLabel() === 'R' ? -0.5 : 1, a = c.steer * 1.6;
    _p.set(0, 0.5, v.P.axles[v.nA - 1].z + 1.1).applyQuaternion(v.quat).add(v.pos);
    _f.set(-Math.sin(a) * back, 0, -Math.cos(a) * back).applyQuaternion(v.quat).multiplyScalar(max * c.throttle);
    _f.y = 0;
    this.put(_f, _p);
  }

  dry(h) {
    this.depth.fill(0);
    this.flood = Math.max(0, this.flood - h / DRAIN);
    this.wetBrakes = Math.max(0, this.wetBrakes - h * (0.02 + 0.35 * this.v.ctl.brake * Math.min(1, Math.abs(this.v.speed) / 5)));
    this.gulp = 0;
    this.v.drivetrain.drowned = false;
  }

  drown(h) {
    const v = this.v, at = v.P.intake, d = v.drivetrain;
    if (!at) return;
    _p.set(at[0], at[1], at[2]).applyQuaternion(v.quat).add(v.pos);
    const under = this.level[at[2] < 0 ? (at[0] > 0 ? 1 : 0) : 2 * v.nA - 2 + (at[0] > 0 ? 1 : 0)] > _p.y;
    this.gulp = under ? this.gulp + h : Math.max(0, this.gulp - 2 * h);
    d.drowned = this.gulp > 0.05;
    if (this.gulp > 0.25 && d.running) d.drown();
  }
}
