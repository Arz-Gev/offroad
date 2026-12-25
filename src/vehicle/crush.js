import * as THREE from 'three';

const V3 = THREE.Vector3;
const DEPTH = 0.12, STEP = 0.6;
const K = 400, KX = 0.06, C_IN = 24, C_OUT = 80, KT = 1200, CT = 14;
const NEAR = 0.35;
const MU = 0.45;

const _c = new V3(), _n = new V3(), _p = new V3(), _r = new V3(), _v = new V3(), _f = new V3(), _t = new V3(), _q = new THREE.Quaternion();

const FRAME = /rail|frame|belly|tank|exhaust|tailpipe|steering|hitch|floor|lower/i;
export const shellDepth = ([, , , hx, hy, hz], name = '') => (FRAME.test(name) ? 0 : Math.min(DEPTH, 0.72 * Math.min(hx, hy, hz)));

function shellPoints([cx, cy, cz, hx, hy, hz, r]) {
  const nx = Math.max(1, Math.round(2 * hx / STEP)), ny = Math.max(1, Math.round(2 * hy / STEP)), nz = Math.max(1, Math.round(2 * hz / STEP));
  const out = [], q = 0.42 * r;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) for (let k = 0; k <= nz; k++) {
    const ex = i === 0 || i === nx, ez = k === 0 || k === nz, top = j === ny;
    if (!ex && !ez && !top) continue;
    const x = -hx + 2 * hx * i / nx, y = -hy + 2 * hy * j / ny, z = -hz + 2 * hz * k / nz;
    const e = (ex ? 1 : 0) + (ez ? 1 : 0) + (top ? 1 : 0), s = e > 1 ? q : 0;
    out.push(cx + (ex ? x - Math.sign(x) * s : x), cy + (top ? y - s : y), cz + (ez ? z - Math.sign(z) * s : z));
  }
  return Float64Array.from(out);
}

export class Crush {
  constructor(v) {
    this.v = v;
    this.boxes = [];
    this.F = new V3(); this.T = new V3();
    this.hits = []; this.n = 0;
    this.load = 0; this.peak = 0;
    this.stepNo = 0;
    this.grips = new Map();
    this.hfs = []; this.others = [];
    this.mid = new V3(); this.half = new V3();
    this.HF = v.RAPIER.ShapeType.HeightField;
    this.tgt = new v.RAPIER.ShapeContact(0, new V3(), new V3(), new V3(), new V3());
  }

  setBoxes(list) {
    const { RoundCuboid } = this.v.RAPIER, lo = new V3(Infinity, Infinity, Infinity), hi = new V3(-Infinity, -Infinity, -Infinity);
    this.boxes = list.map(({ i, box }) => {
      const pts = shellPoints(box), [cx, cy, cz, hx, hy, hz, r] = box;
      lo.min(_p.set(cx - hx, cy - hy, cz - hz)); hi.max(_p.set(cx + hx, cy + hy, cz + hz));
      return { i, box, pts, wc: new V3(), shape: new RoundCuboid(hx - r, hy - r, hz - r, r), u: new Float64Array(pts.length), seen: new Int32Array(pts.length / 3).fill(-9) };
    });
    this.mid.addVectors(lo, hi).multiplyScalar(0.5); this.half.subVectors(hi, lo).multiplyScalar(0.5);
    this.grips.clear();
  }

  reset() { this.n = 0; this.load = 0; this.grips.clear(); for (const b of this.boxes) b.seen.fill(-9); }

  hit(box, key, x, P, n, col) {
    const h = this.hits[this.n] || (this.hits[this.n] = { P: new V3(), n: new V3(), u: null, o: 0, x: 0, mu: 0, box: null, other: null, mat: 'soft', vn: 0, vt: 0, fn: 0 });
    this.n++;
    h.box = box; h.x = x; h.P.copy(P); h.n.copy(n); h.other = null;
    const surf = this.v.surfaceAt(col, P);
    h.mu = surf?.steel ?? MU;
    h.mat = this.v.hits.material(col, surf);
    const b = col.parent();
    if (b) h.other = b;
    if (typeof key === 'number') {
      h.u = box.u; h.o = key * 3;
      if (box.seen[key] < this.stepNo - 1) box.u[h.o] = box.u[h.o + 1] = box.u[h.o + 2] = 0;
      box.seen[key] = this.stepNo;
    } else {
      let g = this.grips.get(key);
      if (!g) this.grips.set(key, g = { u: new Float64Array(3), seen: -9 });
      if (g.seen < this.stepNo - 1) g.u.fill(0);
      g.seen = this.stepNo;
      h.u = g.u; h.o = 0;
    }
    return h;
  }

  detect() {
    const v = this.v, gear = v.gear, hfs = this.hfs, others = this.others, R = v.right, U = v.up, B = v.back, H = this.half;
    this.n = 0; this.stepNo++;
    if (!this.boxes.length) return;
    hfs.length = others.length = 0;
    _c.copy(this.mid).applyQuaternion(v.quat).add(v.pos);
    _r.set(Math.abs(R.x) * H.x + Math.abs(U.x) * H.y + Math.abs(B.x) * H.z, Math.abs(R.y) * H.x + Math.abs(U.y) * H.y + Math.abs(B.y) * H.z,
      Math.abs(R.z) * H.x + Math.abs(U.z) * H.y + Math.abs(B.z) * H.z);
    v.world.collidersWithAabbIntersectingAabb(_c, _r, this.near || (this.near = c => {
      const pb = c.parent();
      if (pb && pb.handle === this.v.body.handle || c.isSensor()) return true;
      if (c.shape.type === this.HF) hfs.push(gear.hfData(c)); else others.push(c);
      return true;
    }));
    for (const b of this.boxes) {
      const [cx, cy, cz, hx, hy, hz] = b.box, P = b.pts;
      b.wc.set(cx, cy, cz).applyQuaternion(v.quat).add(v.pos);
      for (const d of hfs) {
        const g = gear.hfGap(d, b.wc, _n);
        if (!(g < 1e9) || g - Math.abs(_n.dot(R)) * hx - Math.abs(_n.dot(U)) * hy - Math.abs(_n.dot(B)) * hz > NEAR) continue;
        for (let i = 0, o = 0; o < P.length; i++, o += 3) {
          _p.set(P[o], P[o + 1], P[o + 2]).applyQuaternion(v.quat).add(v.pos);
          const s = gear.hfGap(d, _p, _n);
          if (s < 0 && s > -1.5) this.hit(b, i, -s, _p, _n, d.c);
        }
      }
      for (const c of others) {
        const t = c.contactShape(b.shape, b.wc, v.quat, 0, this.tgt);
        if (!t || t.distance >= 0) continue;
        this.hit(b, b.i + ':' + c.handle, -t.distance, _p.copy(t.point2), _n.copy(t.normal1), c);
        for (let i = 0, o = 0; o < P.length; i++, o += 3) {
          _p.set(P[o], P[o + 1], P[o + 2]).applyQuaternion(v.quat).add(v.pos);
          const q = c.projectPoint(_p, false);
          if (!q || !q.isInside) continue;
          _n.set(q.point.x - _p.x, q.point.y - _p.y, q.point.z - _p.z);
          const s = _n.length();
          if (s > 1e-5) this.hit(b, i, s, _p, _n.multiplyScalar(1 / s), c);
        }
      }
    }
    if (this.grips.size) for (const [k, g] of this.grips) if (g.seen !== this.stepNo) this.grips.delete(k);
  }

  apply(h) {
    this.load = 0;
    if (!this.n) return;
    const v = this.v, m = v.totalMass, I = v.P.bodyInertia, F = this.F.set(0, 0, 0), T = this.T.set(0, 0, 0);
    const share = 1 / Math.sqrt(this.n), iMin = Math.min(I[0], I[1], I[2]), inv = _q.copy(v.quat).invert();
    for (let i = 0; i < this.n; i++) {
      const c = this.hits[i], n = c.n;
      v.pointVel(c.P, _v);
      const b = c.other;
      if (b) {
        const lv = b.linvel(), av = b.angvel(), wc = b.worldCom(), x = c.P.x - wc.x, y = c.P.y - wc.y, z = c.P.z - wc.z;
        _v.x -= lv.x + av.y * z - av.z * y; _v.y -= lv.y + av.z * x - av.x * z; _v.z -= lv.z + av.x * y - av.y * x;
      }
      const vn = _v.dot(n);
      _r.subVectors(c.P, v.com);
      _t.crossVectors(_r, n).applyQuaternion(inv);
      const im = 1 / m + _t.x * _t.x / I[0] + _t.y * _t.y / I[1] + _t.z * _t.z / I[2];
      const C = (C_IN + (C_OUT - C_IN) * Math.max(0, Math.min(1, vn * 5))) * m * share;
      const fn = Math.max(0, (K * m * share * c.x * (1 + (c.x / KX) ** 2) - C * vn) / (1 + C * h * im * this.n));
      c.vn = -vn; c.fn = fn;
      const o = c.o, u = c.u, vx = _v.x - n.x * vn, vy = _v.y - n.y * vn, vz = _v.z - n.z * vn;
      c.vt = Math.hypot(vx, vy, vz);
      let ux = u[o] + vx * h, uy = u[o + 1] + vy * h, uz = u[o + 2] + vz * h;
      const un = ux * n.x + uy * n.y + uz * n.z;
      ux -= n.x * un; uy -= n.y * un; uz -= n.z * un;
      const lim = c.mu * fn, kt = KT * m * share, ct = CT * m * share / (1 + CT * m * share * h * (1 / m + _r.lengthSq() / iMin) * this.n);
      const l = Math.hypot(ux, uy, uz) * kt;
      if (l > lim) { const s = lim / l; ux *= s; uy *= s; uz *= s; }
      u[o] = ux; u[o + 1] = uy; u[o + 2] = uz;
      _f.set(-kt * ux - ct * vx, -kt * uy - ct * vy, -kt * uz - ct * vz);
      const ft = _f.length();
      if (ft > lim) _f.multiplyScalar(lim / ft);
      _f.addScaledVector(n, fn);
      F.add(_f);
      T.add(_t.crossVectors(_r, _f));
      this.load += fn;
      if (b && b.isDynamic()) b.applyImpulseAtPoint({ x: -_f.x * h, y: -_f.y * h, z: -_f.z * h }, c.P, true);
    }
    v.body.addForce(F, true);
    v.body.addTorque(T, true);
  }

  touches(cb) { for (let i = 0; i < this.n; i++) cb(this.hits[i].P, this.hits[i].box); }
}
