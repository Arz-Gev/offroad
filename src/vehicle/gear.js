import * as THREE from 'three';
import { Reach } from './reach.js';

const V3 = THREE.Vector3;
const SPACING = 0.08;
const MARGIN = 0.03;
const K = 1.5e6, K2 = 6e7, CN = 9000;
const FK = 6e6, FK2 = 2e8, FC = 25000;
const D_MAX = 0.05, OUT = 25, OUT_MAX = 1.2;
const KT = 2e5, CT = 3000, MU = 0.45;
const GROUND = 0, FRAME = 1;

const _a = new V3(), _b = new V3(), _p = new V3(), _n = new V3(), _r = new V3(), _u = new V3(), _v = new V3(), _w = new V3(), _m = new V3();
const _q = new THREE.Quaternion();
const Y = new V3(0, 1, 0), IDQ = { x: 0, y: 0, z: 0, w: 1 };
const vec = a => new V3(a[0], a[1], a[2]);

export function gearParts(ap) {
  return (ap.gear || []).map(([name, s]) => {
    const kind = s.ball ? 'ball' : s.link ? 'link' : 'seg';
    const ends = s.ball ? [s.ball] : s.link || s.seg;
    const a = vec(ends[0]), b = ends[1] ? vec(ends[1]) : null;
    const len = !b ? 0 : kind === 'link' ? Math.hypot(b.x - a.x, b.y - a.y - (ap.droopY ?? 0.3) - 0.1, b.z - a.z - (ap.z ?? 0)) : a.distanceTo(b);
    return { name, kind, a, b, r: s.r, steer: s.steer ?? null, n: b ? Math.max(1, Math.ceil(len / SPACING)) : 0 };
  });
}

export function axleToBody(out, droopY, c, phi, z, p) {
  const cs = Math.cos(phi), sn = Math.sin(phi);
  return out.set(p.x * cs - p.y * sn, p.x * sn + p.y * cs + droopY + c, p.z + z);
}

export function gearDrop(ap) {
  let low = Infinity;
  for (const p of gearParts(ap)) {
    if (p.kind === 'link') continue;
    low = Math.min(low, p.a.y - p.r, p.b ? p.b.y - p.r : Infinity);
  }
  return Number.isFinite(low) ? low : null;
}

export function frameTravel(P, ai, droopY = P.axles[ai].droopY) {
  const ap = P.axles[ai];
  if (ap.type === 'independent' || !P.frame?.length) return Infinity;
  let best = Infinity;
  for (const p of gearParts(ap)) {
    if (p.kind === 'link') continue;
    for (let i = 0; i <= p.n; i++) {
      const s = p.b ? _p.lerpVectors(p.a, p.b, i / p.n) : _p.copy(p.a);
      const x = s.x, z = s.z + ap.z;
      for (const [cx, cy, cz, hx, hy, hz] of P.frame) {
        const ex = Math.max(0, Math.abs(x - cx) - hx), ez = Math.max(0, Math.abs(z - cz) - hz), d = Math.hypot(ex, ez);
        if (d >= p.r) continue;
        best = Math.min(best, cy - hy - Math.sqrt(p.r * p.r - d * d) - droopY - s.y);
      }
    }
  }
  return best;
}

export function gearUnderside(P, axleY) {
  const pts = [];
  P.axles.forEach((ap, i) => {
    if (ap.type === 'independent') return;
    const y0 = axleY(ap, i);
    for (const p of gearParts(ap)) {
      _a.set(p.a.x, p.a.y + y0, p.a.z + ap.z);
      if (p.kind === 'link') _b.copy(p.b); else if (p.b) _b.set(p.b.x, p.b.y + y0, p.b.z + ap.z); else _b.copy(_a);
      for (let k = 0; k <= p.n; k++) { _p.lerpVectors(_a, _b, p.n ? k / p.n : 0); pts.push([_p.z, _p.y - p.r]); }
    }
  });
  return pts;
}

export function framePen(P, ai, Y, phi) {
  const ap = P.axles[ai];
  if (ap.type === 'independent' || !P.frame?.length) return 0;
  const c = Math.cos(phi), s = Math.sin(phi);
  let worst = 0;
  for (const p of gearParts(ap)) {
    if (p.kind === 'link' || p.steer != null) continue;
    for (let i = 0; i <= p.n; i++) {
      const q = p.b ? _p.lerpVectors(p.a, p.b, p.n ? i / p.n : 0) : _p.copy(p.a);
      const x = q.x * c - q.y * s, y = q.x * s + q.y * c + Y, z = q.z + ap.z;
      for (const [cx, cy, cz, hx, hy, hz] of P.frame) {
        const dx = Math.abs(x - cx) - hx, dy = Math.abs(y - cy) - hy, dz = Math.abs(z - cz) - hz;
        const out = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)), d = (out > 0 ? out : Math.max(dx, dy, dz)) - p.r;
        if (-d > worst) worst = -d;
      }
    }
  }
  return worst;
}

const contact = () => ({ ax: null, part: null, kind: GROUND, aw: 1, bw: 0, d: 0, k: K, k2: K2, c: CN, mu: 0, u: null, other: null, fn: 0,
  P: new V3(), n: new V3(), Ea: new V3(), Eb: new V3(), rA: new V3(), rot: new V3(), vB: new V3(), vG: new V3(), F: new V3() });

export class Gear {
  constructor(vehicle) {
    this.v = vehicle;
    const R = vehicle.RAPIER;
    this.HF = R.ShapeType.HeightField;
    let idx = 0;
    this.sets = vehicle.axles.map(ax => ax.ind ? [] : gearParts(ax.p).map(p => Object.assign(p, {
      ax, idx: idx++, A: new V3(), B: new V3(), wA: new V3(), wB: new V3(), load: 0,
      shape: p.kind === 'ball' ? new R.Ball(p.r) : new R.Capsule(0.01, p.r),
    })));
    this.parts = this.sets.flat();
    this.frame = vehicle.P.frame || [];
    this.pool = []; this.n = 0;
    this.bristles = new Map();
    this.hfs = []; this.others = [];
    this.hfCache = new WeakMap();
    this.tgt = new R.ShapeContact(0, new V3(), new V3(), new V3(), new V3());
    this.F = new V3(); this.T = new V3();
    this.mid = new V3(); this.lo = new V3(); this.hi = new V3();
    this.stepNo = 0;
    for (const ax of vehicle.axles) { ax.gFu = 0; ax.gM = 0; }
  }

  reset() { this.bristles.clear(); this.n = 0; }

  steerPoint(out, part, pt) {
    const v = this.v, side = pt.x < 0 ? -1 : 1, kx = part.steer;
    const w = v.wheels[part.ax.i * 2 + (side > 0 ? 1 : 0)];
    const off = v.P.track / 2 - kx, h = v.R - 0.03, l = Math.hypot(off, h);
    const ux = -side * off / l, uy = h / l;
    const tn = Math.tan(-w.steer), cb = -tn * uy * uy, rho = Math.hypot(uy, cb);
    const beta = Math.asin(Math.max(-1, Math.min(1, tn * ux * ux / rho))) - Math.atan2(cb, uy);
    _r.set(pt.x - side * kx, pt.y, pt.z);
    _u.set(ux, uy, 0);
    const cs = Math.cos(beta), sn = Math.sin(beta), ud = _u.dot(_r);
    _w.crossVectors(_u, _r);
    out.copy(_r).multiplyScalar(cs).addScaledVector(_w, sn).addScaledVector(_u, ud * (1 - cs));
    out.x += side * kx;
    return out;
  }

  pose(p) {
    const v = this.v, ax = p.ax;
    axleToBody(p.A, ax.droopY, ax.c, ax.phi, ax.p.z, p.steer != null ? this.steerPoint(_p, p, p.a) : p.a);
    if (p.kind === 'seg') axleToBody(p.B, ax.droopY, ax.c, ax.phi, ax.p.z, p.steer != null ? this.steerPoint(_p, p, p.b) : p.b);
    else if (p.kind === 'link') p.B.copy(p.b);
    p.wA.copy(p.A).applyQuaternion(v.quat).add(v.pos);
    if (p.b) p.wB.copy(p.B).applyQuaternion(v.quat).add(v.pos);
  }

  hfData(c) {
    let d = this.hfCache.get(c);
    if (!d) {
      const sh = c.shape, s = sh.scale;
      d = { c, h: sh.heights, nr: sh.nrows, nc: sh.ncols, sx: s.x, sy: s.y, sz: s.z,
        tx: 0, ty: 0, tz: 0, rot: false, q: new THREE.Quaternion(), inv: new THREE.Quaternion() };
      this.hfCache.set(c, d);
    }
    const t = c.translation(), r = c.rotation();
    d.tx = t.x; d.ty = t.y; d.tz = t.z;
    d.rot = !!(r.x || r.y || r.z);
    if (d.rot) { d.q.set(r.x, r.y, r.z, r.w); d.inv.copy(d.q).invert(); }
    return d;
  }

  hfGap(d, p, nOut) {
    let x = p.x - d.tx, y = p.y - d.ty, z = p.z - d.tz;
    if (d.rot) { _m.set(x, y, z).applyQuaternion(d.inv); x = _m.x; y = _m.y; z = _m.z; }
    const cw = d.sx / d.nc, cl = d.sz / d.nr;
    const fx = (x + d.sx / 2) / cw, fz = (z + d.sz / 2) / cl;
    if (!(fx >= 0 && fx <= d.nc && fz >= 0 && fz <= d.nr)) return NaN;
    const ix = Math.min(d.nc - 1, Math.floor(fx)), iz = Math.min(d.nr - 1, Math.floor(fz)), tx = fx - ix, tz = fz - iz;
    const H = d.h, R = d.nr + 1, i = ix * R + iz, sy = d.sy;
    const h00 = H[i] * sy, h10 = H[i + R] * sy, h01 = H[i + 1] * sy, h11 = H[i + R + 1] * sy;
    let h, gx, gz;
    if (tx + tz <= 1) { gx = (h10 - h00) / cw; gz = (h01 - h00) / cl; h = h00 + (h10 - h00) * tx + (h01 - h00) * tz; }
    else { gx = (h11 - h01) / cw; gz = (h11 - h10) / cl; h = h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz); }
    const l = Math.hypot(gx, 1, gz);
    nOut.set(-gx / l, 1 / l, -gz / l);
    if (d.rot) nOut.applyQuaternion(d.q);
    return (y - h) / l;
  }

  detect(h) {
    const v = this.v;
    this.n = 0; this.stepNo++; this.far?.clear();
    this.F.set(0, 0, 0); this.T.set(0, 0, 0);
    for (const ax of v.axles) { ax.gFu = 0; ax.gM = 0; }
    if (!this.parts.length) return;
    let rel = 0;
    for (const ax of v.axles) if (!ax.ind) rel = Math.max(rel, Math.abs(ax.vz - ax.vMountU) + Math.abs(ax.Om - ax.rollRateBody) * 0.8);
    const margin = MARGIN + 1.5 * h * (v.vel.length() + 2 * v.angVel.length() + rel + 2);
    const hfs = this.hfs, others = this.others;
    const cb = this.cb || (this.cb = c => {
      const pb = c.parent();
      if (pb && (pb.handle === this.v.body.handle || this.v.crush.kin(c))) return true;
      if (c.shape.type === this.HF) hfs.push(this.hfData(c)); else others.push(c);
      return true;
    });
    for (const set of this.sets) {
      if (!set.length) continue;
      const lo = this.lo.set(Infinity, Infinity, Infinity), hi = this.hi.set(-Infinity, -Infinity, -Infinity);
      for (const p of set) {
        this.pose(p);
        _r.setScalar(p.r);
        lo.min(_a.copy(p.wA).sub(_r)); hi.max(_a.copy(p.wA).add(_r));
        if (p.b) { lo.min(_a.copy(p.wB).sub(_r)); hi.max(_a.copy(p.wB).add(_r)); }
      }
      hfs.length = 0; others.length = 0;
      this.mid.addVectors(lo, hi).multiplyScalar(0.5);
      _b.subVectors(hi, lo).multiplyScalar(0.5).addScalar(margin);
      v.world.collidersWithAabbIntersectingAabb(this.mid, _b, cb);
      for (const p of set) {
        if (hfs.length) this.hfContacts(p, margin);
        for (const c of others) this.shapeContact(p, c, margin);
        if (this.frame.length && p.kind !== 'link') this.frameContacts(p, margin);
      }
    }
    if (this.bristles.size) for (const [k, b] of this.bristles) if (b.seen !== this.stepNo) this.bristles.delete(k);
  }

  hfContacts(p, margin) {
    for (let i = 0; i <= p.n; i++) {
      const t = p.n ? i / p.n : 0;
      if (p.b) _p.lerpVectors(p.wA, p.wB, t); else _p.copy(p.wA);
      let best = Infinity, bd = null;
      for (const d of this.hfs) {
        const g = this.hfGap(d, _p, _n);
        if (g < best) { best = g; bd = d; _a.copy(_n); }
      }
      const s = best - p.r;
      if (s < margin) this.add(p, GROUND, t, _b.copy(_p).addScaledVector(_a, -p.r), _a, -s, bd.c, p.idx * 256 + i);
    }
  }

  shapeContact(p, col, margin) {
    if (col.isSensor()) return;
    const sh = p.shape;
    let pos = p.wA, rot = IDQ, len = 0;
    if (p.b) {
      _r.subVectors(p.wB, p.wA);
      len = _r.length();
      sh.halfHeight = len / 2;
      _q.setFromUnitVectors(Y, _r.multiplyScalar(1 / Math.max(len, 1e-9)));
      pos = this.mid.lerpVectors(p.wA, p.wB, 0.5);
      rot = _q;
    }
    const hit = col.contactShape(sh, pos, rot, margin, this.tgt);
    if (!hit) return;
    _b.set(hit.point2.x, hit.point2.y, hit.point2.z);
    _a.set(hit.normal1.x, hit.normal1.y, hit.normal1.z);
    let t = 0;
    if (len > 0) t = Math.max(0, Math.min(1, _r.dot(_w.subVectors(_b, p.wA)) / len));
    this.add(p, GROUND, t, _b, _a, -hit.distance, col, p.idx + ':' + col.handle);
  }

  frameContacts(p, margin) {
    const v = this.v, A = p.A, B = p.b ? p.B : p.A, e = p.r + margin;
    const x0 = Math.min(A.x, B.x) - e, x1 = Math.max(A.x, B.x) + e, y0 = Math.min(A.y, B.y) - e, y1 = Math.max(A.y, B.y) + e;
    const z0 = Math.min(A.z, B.z) - e, z1 = Math.max(A.z, B.z) + e;
    for (const box of this.frame) {
      const cx = box[0], cy = box[1], cz = box[2], hx = box[3], hy = box[4], hz = box[5];
      if (x1 < cx - hx || x0 > cx + hx || y1 < cy - hy || y0 > cy + hy || z1 < cz - hz || z0 > cz + hz) continue;
      for (let i = 0; i <= p.n; i++) {
        const t = p.n ? i / p.n : 0;
        _p.lerpVectors(A, B, t);
        const qx = _p.x - cx, qy = _p.y - cy, qz = _p.z - cz;
        const dx = Math.abs(qx) - hx, dy = Math.abs(qy) - hy, dz = Math.abs(qz) - hz;
        let s;
        if (dx > 0 || dy > 0 || dz > 0) {
          const ex = Math.max(dx, 0), ey = Math.max(dy, 0), ez = Math.max(dz, 0);
          s = Math.hypot(ex, ey, ez);
          if (s - p.r >= margin) continue;
          _a.set(Math.sign(qx) * ex / s, Math.sign(qy) * ey / s, Math.sign(qz) * ez / s);
        } else if (dx >= dy && dx >= dz) { s = dx; _a.set(Math.sign(qx), 0, 0); }
        else if (dy >= dz) { s = dy; _a.set(0, Math.sign(qy), 0); }
        else { s = dz; _a.set(0, 0, Math.sign(qz)); }
        s -= p.r;
        if (s >= margin) continue;
        _a.applyQuaternion(v.quat);
        _b.copy(_p).applyQuaternion(v.quat).add(v.pos).addScaledVector(_a, -p.r);
        this.add(p, FRAME, t, _b, _a, -s, null, 0);
      }
    }
  }

  add(part, kind, t, P, n, d, col, key) {
    const v = this.v, ax = part.ax;
    const c = this.pool[this.n] || (this.pool[this.n] = contact());
    this.n++;
    c.ax = ax; c.part = part; c.kind = kind; c.d = d;
    c.P.copy(P); c.n.copy(n);
    const link = part.kind === 'link';
    c.aw = link ? 1 - t : 1; c.bw = link ? t : 0;
    c.Ea.copy(link ? part.wA : P);
    if (link) c.Eb.copy(part.wB);
    c.rA.subVectors(c.Ea, ax.A);
    c.rot.crossVectors(v.back, c.rA);
    v.pointVel(P, c.vB);
    c.F.set(0, 0, 0); c.fn = 0; c.other = null; c.col = col;
    if (kind === FRAME) {
      c.vG.copy(c.vB); c.mu = 0; c.u = null; c.k = FK; c.k2 = FK2; c.c = FC;
      return;
    }
    c.k = K; c.k2 = K2; c.c = CN;
    c.vG.set(0, 0, 0);
    const b = col.parent();
    if (b && b.isDynamic()) {
      c.other = b;
      const far = (this.far ||= new Reach()).of(b);
      const lv = b.linvel(), av = b.angvel(), wc = b.worldCom();
      c.vG.set(P.x - wc.x, P.y - wc.y, P.z - wc.z);
      c.imO = far.along(c.vG.x, c.vG.y, c.vG.z, n);
      c.vG.set(av.y * c.vG.z - av.z * c.vG.y + lv.x, av.z * c.vG.x - av.x * c.vG.z + lv.y, av.x * c.vG.y - av.y * c.vG.x + lv.z);
    }
    const surf = v.surfaceAt(col, P);
    c.mu = surf?.steel ?? MU;
    c.mat = v.hits.material(col, surf);
    let br = this.bristles.get(key);
    if (!br) { br = { u: new V3(), seen: 0 }; this.bristles.set(key, br); }
    else if (br.seen < this.stepNo - 1) br.u.set(0, 0, 0);
    br.seen = this.stepNo;
    c.u = br.u;
  }

  relVel(c, up, dv = 0, dw = 0) {
    const ax = c.ax;
    return _v.copy(c.vB).sub(c.vG).addScaledVector(up, (ax.vz - ax.vMountU + dv) * c.aw).addScaledVector(c.rot, (ax.Om - ax.rollRateBody + dw) * c.aw);
  }

  forces(hs) {
    const v = this.v;
    for (const ax of v.axles) { ax.gFu = 0; ax.gM = 0; ax.dv = 0; ax.dw = 0; }
    if (!this.n) return;
    const up = v.up, back = v.back, com = v.com, F = this.F, T = this.T, imB = 2.5 / v.totalMass, top = v.rimMax;
    for (let i = 0; i < this.n; i++) {
      const c = this.pool[i], ax = c.ax, n = c.n;
      const vr = this.relVel(c, up, ax.dv, ax.dw), vn = vr.dot(n);
      let fn = 0;
      if (c.d > 0) {
        const d = Math.min(c.d, D_MAX), lu = c.aw * up.dot(n), lr = c.aw * c.rot.dot(n);
        const im = lu * lu / ax.p.mass + lr * lr / ax.p.rollInertia + imB + (c.other ? c.imO : 0);
        fn = Math.max(0, Math.min(d * (c.k + c.k2 * d) - c.c * vn, (Math.min(OUT_MAX, OUT * c.d) - vn) / (im * hs), c.kind === FRAME ? 3 * top : top));
      }
      _w.copy(n).multiplyScalar(fn);
      if (c.u) {
        if (fn > 0) {
          vr.addScaledVector(n, -vn);
          c.u.addScaledVector(vr, hs);
          c.u.addScaledVector(n, -c.u.dot(n));
          const lim = c.mu * fn, su = KT * c.u.length();
          if (su > lim) c.u.multiplyScalar(lim / su);
          _u.copy(c.u).multiplyScalar(-KT).addScaledVector(vr, -CT);
          const ft = _u.length();
          if (ft > lim) _u.multiplyScalar(lim / ft);
          _w.add(_u);
        } else c.u.set(0, 0, 0);
      }
      c.F.add(_w); c.fn += fn;
      if (c.other) c.vG.addScaledVector(_w, -hs * c.imO);
      if (c.aw > 0) {
        _a.copy(_w).multiplyScalar(c.aw);
        const fu = _a.dot(up);
        _r.crossVectors(c.rA, _a);
        const m = _r.dot(back);
        ax.gFu += fu; ax.gM += m;
        ax.dv += hs * fu / ax.p.mass; ax.dw += hs * m / ax.p.rollInertia;
        _a.addScaledVector(up, -fu);
        F.add(_a);
        T.add(_b.subVectors(ax.A, com).cross(_a)).add(_r).addScaledVector(back, -m);
      }
      if (c.bw > 0) {
        _a.copy(_w).multiplyScalar(c.bw);
        F.add(_a);
        T.add(_b.subVectors(c.Eb, com).cross(_a));
      }
      if (c.kind === FRAME) {
        F.sub(_w);
        T.sub(_b.subVectors(c.P, com).cross(_w));
      }
    }
  }

  advance(hs) {
    const up = this.v.up;
    for (let i = 0; i < this.n; i++) {
      const c = this.pool[i];
      c.d -= hs * this.relVel(c, up).dot(c.n);
    }
  }

  apply(h, inv) {
    for (const p of this.parts) p.load = 0;
    if (!this.n) return;
    for (let i = 0; i < this.n; i++) {
      const c = this.pool[i];
      c.part.load += c.fn * inv;
      if (c.col && !c.other) this.v.crush.onStill?.(c.col, -c.F.x * inv, -c.F.y * inv, -c.F.z * inv, c.P);
      if (c.other) c.other.applyImpulseAtPoint({ x: -c.F.x * inv * h, y: -c.F.y * inv * h, z: -c.F.z * inv * h }, c.P, true);
    }
    const b = this.v.body;
    b.addForce(this.F.multiplyScalar(inv), true);
    b.addTorque(this.T.multiplyScalar(inv), true);
  }

  touches(cb) {
    for (let i = 0; i < this.n; i++) { const c = this.pool[i]; if (c.fn > 0 && c.kind === GROUND) cb(c.P, c); }
  }
}
