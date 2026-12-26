import * as THREE from 'three';
import { Lattice } from './lattice.js';
import { Reach } from './reach.js';
import { HIT } from './model/skin.js';

const V3 = THREE.Vector3;
const STEP = 0.17, NEAR = 0.15, SQUEEZE = 0.022, BACK = 0.15;
const C_IN = 18, C_OUT = 60, KT = 1200, CT = 14;
const MU = 0.5, DIG = 0.32;
const FRAME = /rail|frame|belly|tank|exhaust|tailpipe|steering|hitch|floor|lower/i;

export const ZONES = [
  [/turret|hull|glacis|nose|^tail$/i, { yield: 160000, cap: 4e6, room: 0.06, armour: true, metal: [1e6, 1e6, 1e6, 5] }],
  [/rack/i, { yield: 5200, cap: 60000, room: 0.24, metal: [1800, 3600, 900, 0.8] }],
  [/spare/i, { yield: 9000, cap: 130000, room: 0.12, metal: [12000, 12000, 12000, 2.5] }],
  [/bumper/i, { yield: 15000, cap: 130000, room: 0.3, metal: [9000, 12000, 9000, 3] }],
  [/engine|bonnet|wing/i, { yield: 5200, cap: 150000, room: 0.8, metal: [3600, 6500, 2200, 1.3] }],
  [/cabin|body|boot/i, { yield: 5000, cap: 130000, room: 0.6, metal: [4800, 15000, 1600, 1.8] }],
];
const PLAIN = { yield: 8000, cap: 150000, room: 0.2, metal: [4000, 6000, 3000, 1.5] };
const RAIL = { yield: 24000, cap: 150000, room: 0.7, frame: true, metal: [42000, 42000, 42000, 6] };
const HARDEN = [3, 2.2];
const WHEEL = { yield: 26000, cap: 170000, room: 0.12, wheel: true };
export const zoneOf = name => (FRAME.test(name || '') && !ZONES[0][0].test(name) ? RAIL : ZONES.find(z => z[0].test(name || ''))?.[1] || PLAIN);

export function coreBox([cx, cy, cz, hx, hy, hz, r], zone) {
  const m = zone.armour ? zone.room : zone.room * 1.9, ix = Math.min(m * 0.75, hx - 0.03), top = Math.min(m, 2 * hy - 0.06), end = Math.min(m, 2 * hz - 0.06), side = cz < -0.5 ? 1 : -1;
  if (zone.frame || 2 * hy < m + 0.1 || 2 * hz < m + 0.1) return null;
  return [cx, cy - top / 2, cz + side * end / 2, hx - ix, hy - top / 2, hz - end / 2, r];
}

const holds = ([cx, cy, cz, hx, hy, hz], x, y, z, m) => Math.abs(x - cx) < hx + m && Math.abs(y - cy) < hy + m && Math.abs(z - cz) < hz + m;
const HEAVY = /engine|sump|gearbox|transfer/i, KEEP = 0.62, NEARLY = 0.11;

function fabric(list, frame, mid) {
  const low = Math.min(...list.map(({ box }) => box[1] - box[4])), rails = [...list.filter(b => b.zone.frame), ...frame.filter(f => !HEAVY.test(f.name))], heavy = frame.filter(f => HEAVY.test(f.name));
  return (x, y, z) => {
    if (list.some(b => b.zone.armour)) return [1e6, 0];
    if (heavy.some(f => holds(f.box, x, y, z, NEARLY))) return [110000, 22];
    if (rails.some(f => holds(f.box, x, y, z, NEARLY))) return Math.abs(z - mid) < KEEP ? [60000, 0] : [42000, 6];
    if (!rails.length && y < low + 0.15 && Math.abs(z - mid) < KEEP) return [60000, 0];
    let Y = 0, m = 1.2;
    for (const { box, zone } of list) {
      if (!holds(box, x, y, z, NEARLY)) continue;
      const [cx, cy, cz, hx, hy, hz] = box, edge = (Math.abs(x - cx) > hx - NEARLY ? 1 : 0) + (Math.abs(y - cy) > hy - NEARLY ? 1 : 0) + (Math.abs(z - cz) > hz - NEARLY ? 1 : 0), [face, rim, core, kg] = zone.metal;
      const q = edge > 1 ? rim : edge ? face : core;
      if (q > Y) { Y = q; m = kg * (edge > 1 ? 1.6 : edge ? 1 : 0.7); }
    }
    return [Y || 2500, m];
  };
}

function beamsOf(list, parts) {
  const out = parts.filter(p => p.stuff === 'steel' && (!p.brittle || p.shear)).map(p => ({ boxes: p.in, hold: 0.3, slack: 0.03, rails: !!p.hang }));
  for (const { box: [cx, cy, cz, hx, hy, hz], zone } of list) if (cy + hy > 1.2 && zone.metal[1] === 15000) out.push({ boxes: [[cx - hx, cx + hx, cy + hy - 0.1, cy + hy, cz - hz, cz + hz]], hold: 0.12, slack: 0.05 });
  return out;
}

const _mq = new THREE.Quaternion(), _mr = new THREE.Quaternion(), _mo = new V3(), _mv = new V3(), _me = new V3(), _mm = new THREE.Matrix4();
const _c = new V3(), _n = new V3(), _p = new V3(), _r = new V3(), _v = new V3(), _f = new V3(), _t = new V3(), _q = new THREE.Quaternion();

function boxPoints([cx, cy, cz, hx, hy, hz, r], all = false) {
  const nx = Math.max(1, Math.round(2 * hx / STEP)), ny = Math.max(1, Math.round(2 * hy / STEP)), nz = Math.max(1, Math.round(2 * hz / STEP));
  const out = [], q = 0.42 * r;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) for (let k = 0; k <= nz; k++) {
    const ex = i === 0 || i === nx, ez = k === 0 || k === nz, top = j === ny;
    if (!ex && !ez && !top && !(all && j === 0)) continue;
    const x = -hx + 2 * hx * i / nx, y = -hy + 2 * hy * j / ny, z = -hz + 2 * hz * k / nz, s = (ex ? 1 : 0) + (ez ? 1 : 0) + (top ? 1 : 0) > 1 ? q : 0;
    out.push(cx + (ex ? x - Math.sign(x) * s : x), cy + (top ? y - s : all && j === 0 ? y + s : y), cz + (ez ? z - Math.sign(z) * s : z));
  }
  return out;
}

const THIN = 0.14;
const NONE = 0, BALL = 1, BOX = 2, TUBE = 3, HULL = 4;
const solids = new WeakMap();
function solidOf(c, T) {
  let s = solids.get(c);
  if (s) return s;
  const h = c.shape, t = h.type, e = h.halfExtents;
  s = { kind: NONE, a: 0, b: 0, c: 0, round: 0, thin: false, inv: new THREE.Quaternion(), rot: new THREE.Quaternion() };
  if (t === T.Ball) { s.kind = BALL; s.a = h.radius; s.thin = h.radius < THIN; }
  else if (t === T.Cuboid || t === T.RoundCuboid) { s.kind = BOX; s.round = h.borderRadius || 0; s.a = e.x + s.round; s.b = e.y + s.round; s.c = e.z + s.round; s.thin = Math.min(s.a, s.b, s.c) < THIN * 0.7; }
  else if (t === T.Cylinder || t === T.Capsule) { s.kind = TUBE; s.a = h.radius; s.b = h.halfHeight + (t === T.Capsule ? h.radius : 0); s.thin = h.radius < THIN; }
  else if (h.vertices) {
    s.kind = HULL;
    for (let i = 0; i < h.vertices.length; i += 3) { s.a = Math.max(s.a, Math.abs(h.vertices[i])); s.b = Math.max(s.b, Math.abs(h.vertices[i + 1])); s.c = Math.max(s.c, Math.abs(h.vertices[i + 2])); }
  }
  solids.set(c, s);
  return s;
}

function depthIn(S, c, p, t, out) {
  const l = out.set(p.x - t.x, p.y - t.y, p.z - t.z).applyQuaternion(S.inv), x = l.x, y = l.y, z = l.z;
  let s = 0;
  if (S.kind === TUBE) {
    const e = S.b - Math.abs(y), r = Math.hypot(x, z);
    s = S.a - r;
    if (e <= 0 || s <= 0) return 0;
    if (s <= e) out.set(x / (r || 1), 0, z / (r || 1)); else { s = e; out.set(0, Math.sign(y), 0); }
  } else if (S.kind === BOX) {
    const ex = S.a - Math.abs(x), ey = S.b - Math.abs(y), ez = S.c - Math.abs(z);
    if (ex <= 0 || ey <= 0 || ez <= 0) return 0;
    if (ex <= ey && ex <= ez) { s = ex; out.set(Math.sign(x), 0, 0); } else if (ey <= ez) { s = ey; out.set(0, Math.sign(y), 0); } else { s = ez; out.set(0, 0, Math.sign(z)); }
  } else if (S.kind === BALL) {
    const r = Math.hypot(x, y, z);
    s = S.a - r;
    if (s <= 0) return 0;
    out.set(x, y, z).multiplyScalar(1 / (r || 1));
  } else {
    if (S.kind === HULL && (Math.abs(x) > S.a || Math.abs(y) > S.b || Math.abs(z) > S.c)) return 0;
    const a = c.projectPoint(p, false);
    if (!a || !a.isInside) return 0;
    out.set(a.point.x - p.x, a.point.y - p.y, a.point.z - p.z);
    s = out.length();
    if (s < 1e-5) return 0;
    out.multiplyScalar(1 / s);
    return s;
  }
  out.applyQuaternion(S.rot);
  return s;
}

export class Crush {
  constructor(v) {
    this.v = v;
    this.boxes = [];
    this.F = new V3(); this.T = new V3();
    this.hits = []; this.n = 0;
    this.load = 0; this.crushed = 0; this.worst = 0;
    this.soft = true;
    this.stepNo = 0;
    this.grips = new Map();
    this.hfs = []; this.others = [];
    this.mid = new V3(); this.half = new V3();
    this.HF = v.RAPIER.ShapeType.HeightField;
    this.tgt = new v.RAPIER.ShapeContact(0, new V3(), new V3(), new V3(), new V3());
    this.lattice = null;
    this.off = new Uint8Array(32); this.sum = new Float64Array(32);
    this.jobs = []; this.vel = new V3(); this.ang = new V3();
    this.peers = []; this.blows = []; this.armour = false;
  }

  kin(c) { const b = c.parent(); if (!b) return false; for (const o of this.peers) if (o.body.handle === b.handle) return true; return false; }

  setBoxes(list, frame) {
    const { RoundCuboid } = this.v.RAPIER, P = this.v.P, lo = new V3(Infinity, Infinity, Infinity), hi = new V3(-Infinity, -Infinity, -Infinity);
    const key = JSON.stringify(list.map(b => b.box));
    if (key !== this.key) { this.key = key; this.lattice = list.length ? new Lattice(list.map(b => b.box), fabric(list, frame, P.axles.reduce((s, a) => s + a.z, 0) / P.axles.length), beamsOf(list, P.parts || [])) : null; }
    const S = P.shell, bins = list.map(() => []);
    if (S) for (let i = 0; i < S.length; i += 3) {
      const x = S[i] / 1000, y = S[i + 1] / 1000, z = S[i + 2] / 1000;
      let best = -1, near = 0.3;
      list.forEach(({ i: at, box, zone }, k) => {
        if (zone.frame) return;
        const st = P.stockColliders?.[at];
        if (st && st.some((q, j) => Math.abs(q - box[j]) > 1e-3)) return;
        const d = Math.hypot(...[x, y, z].map((q, j) => Math.max(0, Math.abs(q - box[j]) - box[j + 3])));
        if (d < near) { near = d; best = k; }
      });
      if (best >= 0) bins[best].push(x, y, z);
    }
    this.zoned = null; this.armour = list.some(b => b.zone.armour);
    this.boxes = list.map(({ i, box, zone }, b) => {
      const pts = Float64Array.from(bins[b].length > 30 ? bins[b] : boxPoints(box, zone.frame)), n = pts.length / 3, [cx, cy, cz, hx, hy, hz, r] = box;
      lo.min(_p.set(cx - hx, cy - hy, cz - hz)); hi.max(_p.set(cx + hx, cy + hy, cz + hz));
      const reach = new V3(hx, hy, hz), idx = new Int32Array(n * 8), wgt = new Float32Array(n * 8), give = new Float32Array(n), part = new Int8Array(n), pane = new Int8Array(n);
      for (let k = 0; k < n; k++) {
        const x = pts[k * 3], y = pts[k * 3 + 1], z = pts[k * 3 + 2];
        reach.max(_p.set(Math.abs(x - cx), Math.abs(y - cy), Math.abs(z - cz)));
        lo.min(_p.set(x, y, z)); hi.max(_p.set(x, y, z));
        this.lattice.locate(x, y, z, idx, wgt, k * 8);
        part[k] = this.v.loose.partAt(x, y, z); pane[k] = this.v.loose.paneAt(x, y, z);
        give[k] = zone.yield * (cy + hy > 1.2 && !zone.armour ? 1 + 0.7 * THREE.MathUtils.smoothstep(cy + hy - y, 0.45, 0.85) : 1);
      }
      const own = part[0], owner = own >= 0 && part.every(q => q === own) ? own : -1;
      return { i, box, zone, owner, pts, cur: Float64Array.from(pts), idx, wgt, give, part, pane, reach, depth: new Float32Array(n), wc: new V3(), sum: 0, scale: 1,
        shape: new RoundCuboid(Math.max(0.01, hx - r), Math.max(0.01, hy - r), Math.max(0.01, hz - r), r), u: new Float64Array(pts.length), seen: new Int32Array(n).fill(-9) };
    });
    const wide = P.track / 2 + P.tire.width / 2 + 0.05;
    lo.min(_p.set(-wide, 0, P.axles[0].z - P.tire.radius)); hi.max(_p.set(wide, 0, P.axles.at(-1).z + P.tire.radius));
    this.mid.addVectors(lo, hi).multiplyScalar(0.5); this.half.subVectors(hi, lo).multiplyScalar(0.5);
    this.grips.clear();
    this.shown = -1;
    this.follow();
  }

  still() { this.n = 0; this.blows.length = 0; this.load = 0; this.crushed = 0; this.worst = 0; this.grips.clear(); this.lattice?.sleep(); for (const b of this.boxes) b.seen.fill(-9); this.follow(); }

  reset() { this.off.fill(0); this.lattice?.reset(); this.still(); }

  drop(i) { this.off[i] = 1; }

  inside(c, p, out) {
    const S = solidOf(c, this.v.RAPIER.ShapeType), ro = c.rotation();
    S.rot.set(ro.x, ro.y, ro.z, ro.w); S.inv.copy(S.rot).invert();
    return depthIn(S, c, p, c.translation(), out);
  }

  follow() {
    const L = this.lattice;
    if (!L || this.shown === L.version) return;
    this.shown = L.version;
    const d = L.d;
    let worst = 0;
    for (const b of this.boxes) {
      const { pts, cur, idx, wgt, depth } = b;
      for (let k = 0, o = 0; o < pts.length; k++, o += 3) {
        let x = 0, y = 0, z = 0;
        for (let q = k * 8, e = q + 8; q < e; q++) { const w = wgt[q]; if (w > 0) { const i = idx[q] * 3; x += d[i] * w; y += d[i + 1] * w; z += d[i + 2] * w; } }
        cur[o] = pts[o] + x; cur[o + 1] = pts[o + 1] + y; cur[o + 2] = pts[o + 2] + z;
        const l = depth[k] = Math.sqrt(x * x + y * y + z * z);
        if (l > worst) worst = l;
      }
    }
    this.worst = worst;
  }

  hit(box, key, x, P, n, col) {
    const h = this.hits[this.n] || (this.hits[this.n] = { P: new V3(), n: new V3(), u: null, o: 0, k: 0, x: 0, mu: 0, soft: 0, box: null, other: null, mat: 'soft', vn: 0, vt: 0, fn: 0, fe: 0, stiff: 0 });
    this.n++;
    h.box = box; h.x = x; h.P.copy(P); h.n.copy(n); h.other = null; h.half = 1; h.tyre = null;
    const surf = this.v.surfaceAt(col, P);
    h.c = col; h.mu = (surf?.steel ?? MU) + (surf?.soft ? DIG * Math.min(1, surf.soft) : 0); h.soft = Math.min(1, surf?.soft || 0);
    h.mat = this.v.hits.material(col, surf);
    const b = col.parent();
    if (b) h.other = b;
    if (typeof key === 'number') {
      h.u = box.u; h.k = key; h.o = key * 3;
      if (box.seen[key] < this.stepNo - 1) box.u[h.o] = box.u[h.o + 1] = box.u[h.o + 2] = 0;
      box.seen[key] = this.stepNo;
    } else {
      let g = this.grips.get(key);
      if (!g) this.grips.set(key, g = { u: new Float64Array(3), seen: -9 });
      if (g.seen < this.stepNo - 1) g.u.fill(0);
      g.seen = this.stepNo;
      h.u = g.u; h.o = 0; h.k = -1;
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
      if (pb && pb.handle === this.v.body.handle || c.isSensor() || this.v.loose.skip.has(c.handle) || this.kin(c)) return true;
      if (c.shape.type === this.HF) hfs.push(gear.hfData(c)); else others.push(c);
      return true;
    }));
    const q = v.quat, px = v.pos.x, py = v.pos.y, pz = v.pos.z;
    const m00 = R.x, m10 = R.y, m20 = R.z, m01 = U.x, m11 = U.y, m21 = U.z, m02 = B.x, m12 = B.y, m22 = B.z;
    for (const b of this.boxes) {
      const [cx, cy, cz] = b.box, P = b.cur, E = b.reach, part = b.part, off = this.off;
      b.wc.set(cx, cy, cz).applyQuaternion(q).add(v.pos);
      for (const d of hfs) {
        const g = gear.hfGap(d, b.wc, _n);
        if (!(g < 1e9) || g - Math.abs(_n.dot(R)) * E.x - Math.abs(_n.dot(U)) * E.y - Math.abs(_n.dot(B)) * E.z > NEAR) continue;
        for (let i = 0, o = 0; o < P.length; i++, o += 3) {
          const x = P[o], y = P[o + 1], z = P[o + 2];
          _p.set(px + m00 * x + m01 * y + m02 * z, py + m10 * x + m11 * y + m12 * z, pz + m20 * x + m21 * y + m22 * z);
          const s = gear.hfGap(d, _p, _n);
          if (s < 0 && s > -1.5 && !(part[i] >= 0 && off[part[i]])) this.hit(b, i, -s, _p, _n, d.c);
        }
      }
      for (const c of others) {
        const t = c.contactShape(b.shape, b.wc, q, 0.3, this.tgt);
        if (!t) continue;
        const first = this.n, S = solidOf(c, v.RAPIER.ShapeType), tr = c.translation(), ro = c.rotation(), hull = S.kind === HULL || S.kind === NONE;
        S.rot.set(ro.x, ro.y, ro.z, ro.w); S.inv.copy(S.rot).invert();
        const f = _f.set(m00, m10, m20).applyQuaternion(S.inv), a00 = f.x, a10 = f.y, a20 = f.z;
        f.set(m01, m11, m21).applyQuaternion(S.inv); const a01 = f.x, a11 = f.y, a21 = f.z;
        f.set(m02, m12, m22).applyQuaternion(S.inv); const a02 = f.x, a12 = f.y, a22 = f.z;
        f.set(px - tr.x, py - tr.y, pz - tr.z).applyQuaternion(S.inv); const ox = f.x, oy = f.y, oz = f.z;
        for (let i = 0, o = 0; o < P.length; i++, o += 3) {
          if (part[i] >= 0 && off[part[i]]) continue;
          const x = P[o], y = P[o + 1], z = P[o + 2];
          const lx = ox + a00 * x + a01 * y + a02 * z, ly = oy + a10 * x + a11 * y + a12 * z, lz = oz + a20 * x + a21 * y + a22 * z;
          let s = 0;
          if (S.kind === TUBE) {
            const e = S.b - Math.abs(ly);
            if (e <= 0) continue;
            const l = Math.hypot(lx, lz);
            s = S.a - l;
            if (s <= 0) continue;
            if (s <= e) _n.set(lx / (l || 1), 0, lz / (l || 1)); else { s = e; _n.set(0, Math.sign(ly), 0); }
          } else if (S.kind === BOX) {
            const ex = S.a - Math.abs(lx), ey = S.b - Math.abs(ly), ez = S.c - Math.abs(lz);
            if (ex <= 0 || ey <= 0 || ez <= 0) continue;
            if (ex <= ey && ex <= ez) { s = ex; _n.set(Math.sign(lx), 0, 0); } else if (ey <= ez) { s = ey; _n.set(0, Math.sign(ly), 0); } else { s = ez; _n.set(0, 0, Math.sign(lz)); }
          } else if (S.kind === BALL) {
            const l = Math.hypot(lx, ly, lz);
            s = S.a - l;
            if (s <= 0) continue;
            _n.set(lx, ly, lz).multiplyScalar(1 / (l || 1));
          } else if (S.kind === HULL && (Math.abs(lx) > S.a || Math.abs(ly) > S.b || Math.abs(lz) > S.c)) continue;
          _p.set(px + m00 * x + m01 * y + m02 * z, py + m10 * x + m11 * y + m12 * z, pz + m20 * x + m21 * y + m22 * z);
          if (hull) {
            const a = c.projectPoint(_p, false);
            if (!a || !a.isInside) continue;
            _n.set(a.point.x - _p.x, a.point.y - _p.y, a.point.z - _p.z);
            s = _n.length();
            if (s < 1e-5) continue;
            _n.multiplyScalar(1 / s);
          } else _n.applyQuaternion(S.rot);
          this.hit(b, i, s, _p, _n, c);
        }
        if (this.n === first && t.distance < 0 && S.thin) {
          _p.copy(t.point2); _n.copy(t.normal1);
          let deep = 0;
          if (this.lattice.bent) {
            _v.subVectors(_p, v.pos).applyQuaternion(_q.copy(q).invert());
            let near = 1e9;
            for (let i = 0, o = 0; o < P.length; i++, o += 3) { const w = (b.pts[o] - _v.x) ** 2 + (b.pts[o + 1] - _v.y) ** 2 + (b.pts[o + 2] - _v.z) ** 2; if (w < near) { near = w; deep = b.depth[i]; } }
          }
          if (-t.distance - deep > 0) this.hit(b, b.i + ':' + c.handle, -t.distance - deep, _p, _n, c);
        }
      }
    }
    if (others.length || hfs.length) this.wheels(others, hfs);
    for (const o of this.peers) if (o !== v) this.meet(o);
    if (this.grips.size) for (const [k, g] of this.grips) if (g.seen !== this.stepNo) this.grips.delete(k);
  }

  meet(o) {
    const v = this.v, C = o.crush, reach = this.half.length() + C.half.length();
    if (!C.boxes.length || Math.abs(v.pos.x - o.pos.x) > reach || Math.abs(v.pos.z - o.pos.z) > reach || Math.abs(v.pos.y - o.pos.y) > reach) return;
    const inv = _mr.copy(o.quat).invert(), M = _mm.makeRotationFromQuaternion(_mq.copy(inv).multiply(v.quat)).elements, off = _mo.subVectors(v.pos, o.pos).applyQuaternion(inv);
    const span = (cx, cy, cz, E, H, mid, m) => {
      const x = off.x + M[0] * cx + M[4] * cy + M[8] * cz - mid.x, y = off.y + M[1] * cx + M[5] * cy + M[9] * cz - mid.y, z = off.z + M[2] * cx + M[6] * cy + M[10] * cz - mid.z;
      return Math.abs(x) < H.x + m + Math.abs(M[0]) * E.x + Math.abs(M[4]) * E.y + Math.abs(M[8]) * E.z && Math.abs(y) < H.y + m + Math.abs(M[1]) * E.x + Math.abs(M[5]) * E.y + Math.abs(M[9]) * E.z && Math.abs(z) < H.z + m + Math.abs(M[2]) * E.x + Math.abs(M[6]) * E.y + Math.abs(M[10]) * E.z;
    };
    if (!span(this.mid.x, this.mid.y, this.mid.z, this.half, C.half, C.mid, 0.1)) return;
    if (v.vel.lengthSq() + v.angVel.lengthSq() > 0.004) { o.stir = true; if (o.body.isSleeping()) o.body.wakeUp(); }
    const share = this.armour === C.armour ? 0.5 : this.armour ? 0 : 1, H = C.half, mid = C.mid, col = o.chassisColliders[0], gone = this.off;
    const put = (b, i, s, x, y, z, half) => {
      const p = b.cur, q = i * 3;
      _p.set(p[q], p[q + 1], p[q + 2]).applyQuaternion(v.quat).add(v.pos); _mv.set(x, y, z).applyQuaternion(o.quat);
      const h = this.hit(b, i, s, _p, _mv, col);
      h.mu = 0.45; h.soft = 0; h.mat = 'metal'; h.other = o.body; h.half = half;
      return h;
    };
    for (const b of this.boxes) {
      const [cx, cy, cz] = b.box;
      if (!span(cx, cy, cz, b.reach, H, mid, 0.05)) continue;
      const P = b.cur, part = b.part;
      for (let i = 0, k = 0; k < P.length; i++, k += 3) {
        if (part[i] >= 0 && gone[part[i]]) continue;
        const x = off.x + M[0] * P[k] + M[4] * P[k + 1] + M[8] * P[k + 2], y = off.y + M[1] * P[k] + M[5] * P[k + 1] + M[9] * P[k + 2], z = off.z + M[2] * P[k] + M[6] * P[k + 1] + M[10] * P[k + 2];
        if (Math.abs(x - mid.x) > H.x || Math.abs(y - mid.y) > H.y || Math.abs(z - mid.z) > H.z) continue;
        let s = share ? C.within(x, y, z, _me) : 0;
        if (s > 0) { put(b, i, s * share, _me.x, _me.y, _me.z, share); continue; }
        for (const w of o.wheels) {
          const R = w.R * 0.97, wide = o.P.tire.width * 0.46;
          _p.copy(w.hub).sub(o.pos).applyQuaternion(inv); const dx = x - _p.x, dy = y - _p.y, dz = z - _p.z;
          if (dx * dx + dy * dy + dz * dz > R * R + wide * wide) continue;
          _p.copy(w.spinAxis).applyQuaternion(inv);
          const a = dx * _p.x + dy * _p.y + dz * _p.z, rx = dx - _p.x * a, ry = dy - _p.y * a, rz = dz - _p.z * a, r = Math.hypot(rx, ry, rz) || 1e-4, e = wide - Math.abs(a);
          s = R - r;
          if (e <= 0 || s <= 0) continue;
          const g = Math.sign(a) || 1, h = s < e ? put(b, i, s * 0.8, rx / r, ry / r, rz / r, 1) : put(b, i, e * 0.8, _p.x * g, _p.y * g, _p.z * g, 1);
          h.tyre = w; h.peer = o; h.mu = 0.7;
          break;
        }
      }
    }
  }

  within(x, y, z, out) {
    const L = this.lattice;
    if (L?.bent) for (let k = 0, a = x, b = y, c = z; k < 2; k++) { L.moved(x, y, z, _mv); x = a - _mv.x; y = b - _mv.y; z = c - _mv.z; }
    const has = (px, py, pz) => { for (const b of this.boxes) { if (b.owner >= 0 && this.off[b.owner]) continue; const B = b.box; if (Math.abs(px - B[0]) < B[3] && Math.abs(py - B[1]) < B[4] && Math.abs(pz - B[2]) < B[5]) return B; } return null; };
    const first = has(x, y, z);
    if (!first) return 0;
    let best = Infinity;
    for (let k = 0; k < 6; k++) {
      const axis = k >> 1, g = k & 1 ? 1 : -1, p = [x, y, z];
      let B = first, d = 0;
      for (let n = 0; B && n < 4 && d < best; n++) { const s = B[axis + 3] - g * (p[axis] - B[axis]) + 0.004; d += s; p[axis] += g * s; B = has(p[0], p[1], p[2]); }
      if (d < best) { best = d; out.set(axis === 0 ? g : 0, axis === 1 ? g : 0, axis === 2 ? g : 0); }
    }
    return best;
  }

  blow(x, y, z, dir, over, steps = 3) {
    if (!this.lattice || !this.soft || this.armour || this.blows.length > 40) return;
    const j = { idx: new Int32Array(8), wgt: new Float32Array(8), at: 0, x: dir.x, y: dir.y, z: dir.z, over: over / steps, p: 0, g: 0, left: steps };
    if (this.lattice.locate(x, y, z, j.idx, j.wgt, 0) > 0) { this.blows.push(j); this.lattice.wake(); }
  }

  wheels(others, hfs) {
    const v = this.v, gear = v.gear, half = v.P.tire.width * 0.42;
    if (!this.rims) this.rims = v.wheels.map(w => ({ i: 'r' + w.i, w, box: null, zone: WHEEL, depth: [0], sum: 0, scale: 1, deep: 0, touch: 0 }));
    for (const Z of this.rims) {
      const w = Z.w, A = w.spinAxis, U = w.up, D = w.fwd, H = w.hub, r = w.R - 0.1 * v.R / 0.42;
      for (const d of hfs) {
        const g = gear.hfGap(d, H, _n);
        if (!(g < w.R + 0.1) || _n.dot(U) > 0.45) continue;
        const rg = w.R - 0.02, hg = v.P.tire.width * 0.48;
        for (let k = 0; k < 24; k++) {
          const a = (k >> 1) * Math.PI / 6, cs = Math.cos(a) * rg, sn = Math.sin(a) * rg, o = k & 1 ? hg : -hg;
          _p.set(H.x + A.x * o + U.x * cs + D.x * sn, H.y + A.y * o + U.y * cs + D.y * sn, H.z + A.z * o + U.z * cs + D.z * sn);
          const s = gear.hfGap(d, _p, _n);
          if (s < 0 && s > -1.5) this.hit(Z, Z.i + ':' + k + ':' + d.c.handle, -s, _p, _n, d.c);
        }
      }
      for (const c of others) {
        const S = solidOf(c, v.RAPIER.ShapeType), t = c.translation(), reach = S.kind === NONE ? 50 : Math.hypot(S.a, S.b, S.c) + v.R + 0.1;
        if (Math.abs(t.x - H.x) > reach || Math.abs(t.y - H.y) > reach || Math.abs(t.z - H.z) > reach) continue;
        const ro = c.rotation();
        S.rot.set(ro.x, ro.y, ro.z, ro.w); S.inv.copy(S.rot).invert();
        for (let k = 0; k < 24; k++) {
          const a = (k >> 1) * Math.PI / 6, cs = Math.cos(a) * r, sn = Math.sin(a) * r, o = k & 1 ? half : -half;
          _p.set(H.x + A.x * o + U.x * cs + D.x * sn, H.y + A.y * o + U.y * cs + D.y * sn, H.z + A.z * o + U.z * cs + D.z * sn);
          const s = depthIn(S, c, _p, t, _n);
          if (s > 0) this.hit(Z, Z.i + ':' + k + ':' + c.handle, s, _p, _n, c);
        }
      }
    }
  }

  apply(h) {
    this.load = 0; this.crushed = 0;
    const L = this.lattice;
    if (L) this.swing(h, L);
    if (!this.n) { if (L?.live) { this.stepped(h, L, 0); } return; }
    let jobs = 0;
    const v = this.v, m = v.totalMass, I = v.P.bodyInertia, F = this.F.set(0, 0, 0), T = this.T.set(0, 0, 0);
    const share = 1 / Math.sqrt(this.n), iMin = Math.min(I[0], I[1], I[2]), inv = _q.copy(v.quat).invert();
    const all = this.rims ? this.zoned ||= [...this.boxes, ...this.rims] : this.boxes;
    for (const b of all) { b.sum = 0; b.deep = 0; b.touch = 0; }
    const loose = v.loose, defs = loose.parts, sum = this.sum.fill(0), far = this.far ||= new Reach();
    far.clear();
    for (let i = 0; i < this.n; i++) { const b = this.hits[i].other; this.hits[i].free = b && b.isDynamic() ? b.handle : -1; }
    for (let i = 0; i < this.n; i++) {
      const c = this.hits[i], n = c.n, B = c.box;
      v.pointVel(c.P, _v);
      const b = c.other;
      let imO = 0;
      if (b) {
        const lv = b.linvel(), av = b.angvel(), wc = b.worldCom(), x = c.P.x - wc.x, y = c.P.y - wc.y, z = c.P.z - wc.z;
        _v.x -= lv.x + av.y * z - av.z * y; _v.y -= lv.y + av.z * x - av.x * z; _v.z -= lv.z + av.x * y - av.y * x;
        if (c.free >= 0) {
          if (far.of(b).n === 0) for (let j = i; j < this.n; j++) if (this.hits[j].free === c.free) far.n++;
          imO = far.along(x, y, z, n) * far.n;
        }
      }
      c.imO = imO;
      const vn = _v.dot(n), dep = c.k >= 0 ? B.depth[c.k] : 0, room = B.zone.room, give = (c.k >= 0 ? B.give[c.k] : B.zone.wheel ? B.zone.yield : B.zone.yield * 2.5) * (1 + Math.min(HARDEN[0], 2.2 * (dep / room) ** 2));
      _r.subVectors(c.P, v.com);
      _t.crossVectors(_r, n).applyQuaternion(inv);
      const im = 1 / m + _t.x * _t.x / I[0] + _t.y * _t.y / I[1] + _t.z * _t.z / I[2];
      const C = (vn < 0 ? C_IN : C_OUT) * m * share, k = give / SQUEEZE;
      const back = 1 - (1 - BACK) * Math.max(0, Math.min(1, vn * 6));
      c.fe = k * c.x; c.stiff = k; c.lim = give * (vn < 0 ? 1 + Math.min(0.5, -vn * 0.05) : 1);
      c.fn = Math.max(0, Math.min(c.lim, imO > 0 ? (c.fe * back - (C + k * h) * vn) / (1 + C * h * im * this.n + (C + k * h) * h * imO) : (c.fe * back - C * vn) / (1 + C * h * im * this.n)));
      c.fn *= c.half; c.vn = -vn; c.vx = _v.x; c.vy = _v.y; c.vz = _v.z;
      B.sum += c.fn; B.touch++;
      if (dep > B.deep) B.deep = dep;
    }
    for (const b of all) if (b.touch) { const cap = b.zone.cap * (1 + Math.min(HARDEN[1], 1.6 * (b.deep / b.zone.room) ** 2)); b.scale = b.sum > cap ? cap / b.sum : 1; }
    let pushed = false;
    for (let i = 0; i < this.n; i++) {
      const c = this.hits[i], n = c.n, B = c.box, b = c.other;
      const fn = c.fn *= B.scale, vn = -c.vn, pi = c.k >= 0 ? B.part[c.k] : -1;
      _r.subVectors(c.P, v.com);
      const o = c.o, u = c.u, vx = c.vx - n.x * vn, vy = c.vy - n.y * vn, vz = c.vz - n.z * vn;
      c.vt = Math.hypot(vx, vy, vz);
      let ux = u[o] + vx * h, uy = u[o + 1] + vy * h, uz = u[o + 2] + vz * h;
      const un = ux * n.x + uy * n.y + uz * n.z;
      ux -= n.x * un; uy -= n.y * un; uz -= n.z * un;
      const lim = c.mu * fn, kt = KT * m * share / (1 + KT * m * share * h * h * c.imO), ct = CT * m * share / (1 + CT * m * share * h * ((1 / m + _r.lengthSq() / iMin) * this.n + c.imO));
      const l = Math.hypot(ux, uy, uz) * kt;
      if (l > lim) { const s = lim / l; ux *= s; uy *= s; uz *= s; }
      u[o] = ux; u[o + 1] = uy; u[o + 2] = uz;
      _f.set(-kt * ux - ct * vx, -kt * uy - ct * vy, -kt * uz - ct * vz);
      const ft = _f.length();
      if (ft > lim) _f.multiplyScalar(lim / ft);
      if (c.k >= 0 && B.pane[c.k] >= 0 && fn > 300) loose.bang(B.pane[c.k], fn, c.P);
      if (pi >= 0) sum[pi] += defs[pi].d.shear ? fn * Math.sqrt(Math.max(0, 1 - n.dot(v.up) ** 2)) + Math.min(ft, lim) : fn;
      if (this.soft && !B.zone.wheel && !B.zone.armour && !(pi >= 0 && defs[pi].d.brittle)) {
        const over = c.x - Math.max(fn / c.half, c.lim * B.scale) / c.stiff;
        if (over > 0.0005 || L.live && fn > 200) {
          _t.copy(n).addScaledVector(_f, 0.35 / Math.max(fn, 1)).normalize().applyQuaternion(inv);
          this.lay(jobs++, c, Math.max(0, Math.min(0.09, over)), _t);
          if (over > 0.0005) { this.crushed += over * fn; pushed = true; }
        }
      }
      else if (this.soft && B.zone.wheel && c.x * c.stiff > c.lim * B.scale * 1.05) this.onWheel?.(B.w, c.x - c.lim * B.scale / c.stiff, _t.copy(n).applyQuaternion(inv), c.P);
      _f.addScaledVector(n, fn);
      F.add(_f);
      T.add(_t.crossVectors(_r, _f));
      this.load += fn;
      if (c.tyre && fn > WHEEL.yield) c.peer.crush.onWheel?.(c.tyre, Math.min(0.01, (fn - WHEEL.yield) / 1.2e6), _mv.copy(n).negate().applyQuaternion(_mr.copy(c.peer.quat).invert()), c.P);
      if (!b) this.onStill?.(c.c, -_f.x, -_f.y, -_f.z, c.P);
      if (b && b.isDynamic()) b.applyImpulseAtPoint({ x: -_f.x * h, y: -_f.y * h, z: -_f.z * h }, c.P, true);
    }
    v.body.addForce(F, true);
    v.body.addTorque(T, true);
    for (let i = 0; i < defs.length; i++) if (sum[i] > 0) loose.pound(i, sum[i]);
    if (pushed) L.wake();
    if (L.live) this.stepped(h, L, jobs);
  }

  stepped(h, L, n) {
    if (this.blows.length) {
      for (const j of this.blows) { this.spare ||= []; if (this.jobs[n]) this.spare[n] = this.jobs[n]; this.jobs[n++] = j; j.left--; }
      L.step(h, this.jobs, n);
      for (let k = n - this.blows.length; k < n; k++) { if (this.spare[k]) this.jobs[k] = this.spare[k]; else delete this.jobs[k]; this.spare[k] = null; }
      this.blows = this.blows.filter(j => j.left > 0);
    } else L.step(h, this.jobs, n);
    this.follow();
  }

  lay(q, c, over, dir) {
    const B = c.box, j = this.jobs[q] || (this.jobs[q] = { idx: null, wgt: null, at: 0, x: 0, y: 0, z: 0, over: 0, p: 0, g: 0, I: new Int32Array(8), W: new Float32Array(8) });
    j.x = dir.x; j.y = dir.y; j.z = dir.z; j.over = over;
    if (c.k >= 0) { j.idx = B.idx; j.wgt = B.wgt; j.at = c.k * 8; return; }
    const p = _p.subVectors(c.P, this.v.pos).applyQuaternion(_q);
    j.idx = j.I; j.wgt = j.W; j.at = 0;
    if (!(this.lattice.locate(p.x, p.y, p.z, j.I, j.W, 0) > 0)) j.W.fill(0);
  }

  swing(h, L) {
    const v = this.v, A = L.pull;
    if (L.live) {
      const inv = _q.copy(v.quat).invert();
      _v.subVectors(this.vel, v.vel).multiplyScalar(1 / h); _v.y -= 9.81;
      _v.clampLength(0, 600).applyQuaternion(inv); A[0] = _v.x; A[1] = _v.y; A[2] = _v.z;
      _t.copy(v.angVel).clampLength(0, 14).applyQuaternion(inv); A[3] = _t.x; A[4] = _t.y; A[5] = _t.z;
      _t.subVectors(v.angVel, this.ang).multiplyScalar(1 / h).clampLength(0, 250).applyQuaternion(inv); A[6] = _t.x; A[7] = _t.y; A[8] = _t.z;
      _t.subVectors(v.com, v.pos).applyQuaternion(inv); A[9] = _t.x; A[10] = _t.y; A[11] = _t.z;
    }
    this.vel.copy(v.vel); this.ang.copy(v.angVel);
  }

  marks(out, most) {
    const inv = _q.copy(this.v.quat).invert(), at = this.v.pos;
    let n = 0; this.rub = 0;
    for (let i = 0; i < this.n && n < most; i++) {
      const c = this.hits[i], o = n * HIT;
      if (c.box.zone.wheel || !(c.fn > 0)) continue;
      _p.copy(c.P).addScaledVector(c.n, c.x).sub(at).applyQuaternion(inv); _r.copy(c.n).applyQuaternion(inv);
      const S = solids.get(c.c), work = c.fn * c.vt;
      out[o] = _p.x; out[o + 1] = _p.y; out[o + 2] = _p.z; out[o + 3] = _r.x; out[o + 4] = _r.y; out[o + 5] = _r.z;
      out[o + 6] = S && (S.kind === TUBE || S.kind === BALL) ? 1 / S.a : 0; out[o + 7] = Math.min(0.5, work * 2.4e-6);
      const vn = c.vx * c.n.x + c.vy * c.n.y + c.vz * c.n.z, k = 1 / Math.max(0.05, c.vt);
      _r.set((c.vx - c.n.x * vn) * k, (c.vy - c.n.y * vn) * k, (c.vz - c.n.z * vn) * k).applyQuaternion(inv);
      out[o + 8] = _r.x; out[o + 9] = _r.y; out[o + 10] = _r.z; out[o + 11] = c.soft;
      if (work > this.rub) this.rub = work;
      n++;
    }
    return n;
  }

  touches(cb) { for (let i = 0; i < this.n; i++) cb(this.hits[i].P, this.hits[i].box); }
}
