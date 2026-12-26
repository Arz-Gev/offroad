import * as THREE from 'three';
import { FIXED, OPEN } from './loose.js';

export const METAL = 1, SOFT = 2, GLASS = 3, BEAM = 4, ARMOUR = 5, TYRE = 6, RIM = 7, BLOCK = 8;
export const MOST_SHOTS = 1000;
const COST = { [METAL]: 700, [SOFT]: 120, [GLASS]: 160, [BEAM]: 3500, [ARMOUR]: 32000, [TYRE]: 500, [RIM]: 3500 };
const CELL = 0.16, SKIN = 0.012, REACH = 0.9, STEP = 0.2, IRON = 1.3e5, RAIL = 3e4, STRIDE = 32;
const V3 = THREE.Vector3;
const _o = new V3(), _d = new V3(), _a = new V3(), _b = new V3(), _p = new V3(), _n = new V3(), _c = new V3(), _m = new V3(), _q = new THREE.Quaternion(), _M = new THREE.Matrix4(), _I = new THREE.Matrix4();
const rnd = Math.random;

export class Target {
  constructor(count) { this.P = new Float32Array(count * 9); this.info = new Int32Array(count); this.n = 0; this.seen = new Uint32Array(count); this.turn = 0; }

  static async of(model, rest = () => null) {
    const { root, flex, batch } = model, list = [];
    root.updateMatrixWorld(true);
    if (flex) list.push(...flex.flexible);
    else {
      const wheels = new Set(model.wheels.map(w => w.steer)), own = o => { for (let q = o; q; q = q.parent) { if (wheels.has(q)) return false; if (q === root) return true; } return false; };
      for (const { parts } of batch?.batches || []) list.push(...parts.filter(own));
      root.traverse(o => { if (o.isMesh && !o.isBatchedMesh && o.layers.mask && own(o)) list.push(o); });
    }
    const indexOf = g => g.userData.coarse || (g.index ? g.index.array : null), sizeOf = g => (indexOf(g)?.length ?? g.attributes.position.count) / 3;
    const T = new Target(list.reduce((s, o) => s + sizeOf(o.geometry), 0));
    let todo = 0;
    for (const o of list) {
      const g = o.geometry, I = indexOf(g), N = sizeOf(g), pos = g.attributes.position, tag = g.attributes.aPart, e = _M.copy(o.matrix);
      for (let q = o.parent; q && q !== root; q = q.parent) e.premultiply(q.matrix);
      const m = [].concat(o.material)[0], k = !flex ? ARMOUR : m.transparent ? GLASS : { sheet: METAL, metal: METAL, beam: BEAM }[m.userData.fx] || SOFT, P = T.P, E = e.elements;
      for (let t = 0; t < N; t++) {
        let at = T.n * 9;
        for (let c = 0; c < 3; c++) {
          const i = I ? I[t * 3 + c] : t * 3 + c, x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          P[at++] = E[0] * x + E[4] * y + E[8] * z + E[12]; P[at++] = E[1] * x + E[5] * y + E[9] * z + E[13]; P[at++] = E[2] * x + E[6] * y + E[10] * z + E[14];
        }
        T.info[T.n++] = k | (tag ? tag.getX(I ? I[t * 3] : t * 3) + 0.5 | 0 : 0) << 4;
      }
      if ((todo += N) > 30000) { todo = 0; await rest(); }
    }
    await T.sort(rest);
    return T;
  }

  async sort(rest) {
    const { P, n } = this, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n * 9; i++) { const k = i % 3; if (P[i] < lo[k]) lo[k] = P[i]; if (P[i] > hi[k]) hi[k] = P[i]; }
    this.lo = lo.map(x => x - 0.01); this.hi = hi.map(x => x + 0.01);
    const D = this.D = this.lo.map((l, k) => Math.max(1, Math.ceil((this.hi[k] - l) / CELL))), from = this.from = new Uint32Array(D[0] * D[1] * D[2] + 1), L = this.lo;
    const span = (t, f) => {
      const o = t * 9, r = [0, 1, 2].map(k => { const a = P[o + k], b = P[o + 3 + k], c = P[o + 6 + k]; return [Math.floor((Math.min(a, b, c) - L[k]) / CELL), Math.floor((Math.max(a, b, c) - L[k]) / CELL)]; });
      for (let z = r[2][0]; z <= r[2][1]; z++) for (let y = r[1][0]; y <= r[1][1]; y++) for (let x = r[0][0]; x <= r[0][1]; x++) f(x + D[0] * (y + D[1] * z));
    };
    for (let t = 0; t < n; t++) { span(t, c => { from[c + 1]++; }); if (t % 40000 === 39999) await rest(); }
    for (let c = 1; c < from.length; c++) from[c] += from[c - 1];
    const at = from.slice(), list = this.list = new Uint32Array(from[from.length - 1]);
    for (let t = 0; t < n; t++) { span(t, c => { list[at[c]++] = t; }); if (t % 40000 === 39999) await rest(); }
  }

  trace(a, b, ta, tb, mask, out) {
    const { P, info, seen, from, list, D, lo } = this, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, A = [a.x, a.y, a.z], V = [dx, dy, dz];
    let t0 = 0, t1 = 1;
    for (let k = 0; k < 3; k++) {
      const h = lo[k] + D[k] * CELL;
      if (Math.abs(V[k]) < 1e-9) { if (A[k] < lo[k] || A[k] > h) return; continue; }
      const u = (lo[k] - A[k]) / V[k], w = (h - A[k]) / V[k];
      t0 = Math.max(t0, Math.min(u, w)); t1 = Math.min(t1, Math.max(u, w));
    }
    if (t0 >= t1) return;
    const turn = ++this.turn, c = [], s = [], next = [], step = [];
    for (let k = 0; k < 3; k++) {
      c[k] = Math.max(0, Math.min(D[k] - 1, Math.floor((A[k] + V[k] * (t0 + 1e-7) - lo[k]) / CELL)));
      s[k] = V[k] > 0 ? 1 : -1; step[k] = Math.abs(V[k]) < 1e-9 ? 1e9 : CELL / Math.abs(V[k]);
      next[k] = Math.abs(V[k]) < 1e-9 ? 1e9 : (lo[k] + (c[k] + (s[k] > 0 ? 1 : 0)) * CELL - A[k]) / V[k];
    }
    for (;;) {
      const q = c[0] + D[0] * (c[1] + D[1] * c[2]);
      for (let i = from[q]; i < from[q + 1]; i++) {
        const t = list[i];
        if (seen[t] === turn) continue;
        seen[t] = turn;
        const tag = info[t] >> 4, part = tag % STRIDE;
        if (!(mask >> part & 1)) continue;
        const o = t * 9, x0 = P[o], y0 = P[o + 1], z0 = P[o + 2], e1x = P[o + 3] - x0, e1y = P[o + 4] - y0, e1z = P[o + 5] - z0, e2x = P[o + 6] - x0, e2y = P[o + 7] - y0, e2z = P[o + 8] - z0;
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-12) continue;
        const f = 1 / det, sx = a.x - x0, sy = a.y - y0, sz = a.z - z0, u = (sx * px + sy * py + sz * pz) * f;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) * f;
        if (v < 0 || u + v > 1) continue;
        const r = (e2x * qx + e2y * qy + e2z * qz) * f;
        if (r < 0 || r > 1) continue;
        let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        const l = (nx * dx + ny * dy + nz * dz > 0 ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1);
        out.push({ t: ta + (tb - ta) * r, kind: info[t] & 15, part, pane: tag / STRIDE | 0, nx: nx * l, ny: ny * l, nz: nz * l });
      }
      const k = next[0] < next[1] ? next[0] < next[2] ? 0 : 2 : next[1] < next[2] ? 1 : 2;
      if (next[k] > t1) return;
      c[k] += s[k];
      if (c[k] < 0 || c[k] >= D[k]) return;
      next[k] += step[k];
    }
  }
}

const slab = (o, d, lo, hi) => {
  let a = -1e9, b = 1e9;
  for (let k = 0; k < 3; k++) {
    const p = o.getComponent(k), v = d.getComponent(k);
    if (Math.abs(v) < 1e-9) { if (p < lo[k] || p > hi[k]) return null; continue; }
    const u = (lo[k] - p) / v, w = (hi[k] - p) / v;
    a = Math.max(a, Math.min(u, w)); b = Math.min(b, Math.max(u, w));
  }
  return a < b ? [a, b] : null;
};

export class Shots {
  constructor(v) { this.v = v; this.A = new Float32Array(MOST_SHOTS * 8); this.events = []; this.target = null; this.clear(); }

  clear() { this.n = 0; this.made = 0; this.turn = (this.turn || 0) + 1; this.stamp = (this.stamp || 0) + 1; this.engine = 0; this.leak = 0; this.blocks = null; this.changed = []; }

  take() { const e = this.events; this.events = []; return e; }

  iron() {
    if (this.blocks) return this.blocks;
    const P = this.v.P, out = [];
    for (const [i, b] of (P.frame || []).entries()) { const name = P.frameNames?.[i] || ''; if (!/stop|floor/i.test(name)) out.push({ b, hot: /engine/i.test(name), rate: /engine|sump/i.test(name) ? IRON : RAIL }); }
    if (!out.some(x => x.hot) && !this.v.crush.armour) {
      const c = P.colliders[(P.colliderNames || []).findIndex(n => /bonnet|engine/i.test(n))];
      if (c) out.push({ b: [c[0], c[1], c[2] - 0.05, 0.2, Math.min(0.2, c[4] * 0.7), 0.32], hot: true, rate: IRON });
    }
    return this.blocks = out;
  }

  rest(p, out) {
    const L = this.v.crush.lattice;
    out.copy(p);
    if (L?.bent) for (let k = 0; k < 2; k++) { L.moved(out.x, out.y, out.z, _m); out.copy(p).sub(_m); }
    return out;
  }

  walls(limit, from, dir) {
    const v = this.v, T = this.target, parts = v.loose.parts, bent = v.crush.lattice?.bent, out = [], inv = _q.copy(v.quat).invert();
    _o.copy(from).sub(v.pos).applyQuaternion(inv); _d.copy(dir).applyQuaternion(inv);
    const box = slab(_o, _d, T.lo.map(x => x - (bent ? REACH : 0.05)), T.hi.map(x => x + (bent ? REACH : 0.05)));
    if (!box || box[1] < 0 || box[0] > limit) return null;
    const t0 = Math.max(0, box[0]), t1 = Math.min(limit, box[1]), n = bent ? Math.ceil((t1 - t0) / STEP) : 1;
    let mask = 1;
    for (const p of parts) if (p.state === FIXED) mask |= 1 << p.i + 1;
    this.mask = mask;
    this.path = [];
    for (let i = 0; i <= n; i++) this.path.push([t0 + (t1 - t0) * i / n, this.rest(_a.copy(_o).addScaledVector(_d, t0 + (t1 - t0) * i / n), new V3())]);
    for (let i = 0; i < n; i++) T.trace(this.path[i][1], this.path[i + 1][1], this.path[i][0], this.path[i + 1][0], mask, out);
    for (const p of parts) if (p.state === OPEN) {
      _I.copy(p.M).invert();
      const s = out.length;
      T.trace(_a.copy(_o).addScaledVector(_d, t0).applyMatrix4(_I), _b.copy(_o).addScaledVector(_d, t1).applyMatrix4(_I), t0, t1, 1 << p.i + 1, out);
      for (let i = s; i < out.length; i++) { out[i].open = p; _n.set(out[i].nx, out[i].ny, out[i].nz).transformDirection(p.M); out[i].nx = _n.x; out[i].ny = _n.y; out[i].nz = _n.z; }
    }
    for (const w of v.wheels) {
      const c = _c.copy(w.hub).sub(v.pos).applyQuaternion(inv), x = _n.copy(w.spinAxis).applyQuaternion(inv), R = w.R, half = v.P.tire.width / 2, rim = v.P.tire.rimRadius * v.R / v.P.tire.radius;
      const u = _a.copy(_o).sub(c), ax = u.dot(x), dx = _d.dot(x), uu = _b.copy(u).addScaledVector(x, -ax), px = uu.x, py = uu.y, pz = uu.z, ex = _d.x - x.x * dx, ey = _d.y - x.y * dx, ez = _d.z - x.z * dx;
      const tube = (r, kind) => {
        const A = ex * ex + ey * ey + ez * ez, B = px * ex + py * ey + pz * ez, C = px * px + py * py + pz * pz - r * r, D = B * B - A * C;
        if (D <= 0 || A < 1e-9) return;
        let a = (-B - Math.sqrt(D)) / A, b = (-B + Math.sqrt(D)) / A;
        if (Math.abs(dx) > 1e-6) { const p = (-half - ax) / dx, q = (half - ax) / dx; a = Math.max(a, Math.min(p, q)); b = Math.min(b, Math.max(p, q)); } else if (Math.abs(ax) > half) return;
        if (a < b && a > 0 && a < limit) out.push({ t: a, kind, wheel: w, part: 0, pane: 0, nx: -_d.x, ny: -_d.y, nz: -_d.z });
      };
      if (!w.gone) tube(R, TYRE);
      tube(rim, RIM);
    }
    if (bent || t1 > t0) for (const k of this.iron()) {
      const b = k.b, h = slab(this.path[0][1], _a.subVectors(this.path[n][1], this.path[0][1]).divideScalar(Math.max(1e-6, t1 - t0)), [b[0] - b[3], b[1] - b[4], b[2] - b[5]], [b[0] + b[3], b[1] + b[4], b[2] + b[5]]);
      if (h && h[1] > 0 && t0 + h[0] < limit) out.push({ t: t0 + Math.max(0, h[0]), kind: BLOCK, len: h[1] - Math.max(0, h[0]), iron: k, part: 0, pane: 0, nx: -_d.x, ny: -_d.y, nz: -_d.z });
    }
    return out.sort((a, b) => a.t - b.t);
  }

  along(t, out) {
    const P = this.path;
    let i = 1;
    while (i < P.length - 1 && P[i][0] < t) i++;
    const [a, p] = P[i - 1], [b, q] = P[i];
    return out.copy(p).lerp(q, (t - a) / Math.max(1e-6, b - a));
  }

  shoot(w, from, vel, limit) {
    const v = this.v, speed = vel.length(), dir = _p.copy(vel).divideScalar(speed).clone(), W = this.walls(limit, from, dir);
    if (!W?.length) return null;
    const big = (w.calibre / 14.5) ** 2, E0 = 0.5 * Math.max(w.mass, 1e-5) * speed * speed, marks = v.crush.soft || v.crush.armour, T = v.loose, hard = v.mech;
    let E = E0, first = null, last = null, was = null, stop = false, seen = 0;
    const open = new Map(), cut = new Set();
    for (const h of W) {
      if (was && h.t - was.t < SKIN && h.kind === was.kind && h.part === was.part) { was.t = h.t; continue; }
      was = h;
      this.along(h.t, _a);
      const cost = h.kind === BLOCK ? h.iron.rate * h.len * big : COST[h.kind] * big * (h.wheel ? 1 : Math.min(3, 1 / Math.max(0.33, Math.abs(h.nx * _d.x + h.ny * _d.y + h.nz * _d.z)))), lost = Math.min(E, cost);
      const at = h.kind === BLOCK && cost > E ? h.t + h.len * E / cost : h.t;
      if (h.open) { const o = open.get(h.open); if (o) o[1] = h.t; else open.set(h.open, [h.t, h.t]); } else if (!h.wheel) { first ??= h.t; last = at; }
      E -= lost;
      if (marks) {
        if (h.kind === GLASS && h.pane) T.shot(h.pane - 1, _a);
        if (h.part && h.kind !== GLASS && !cut.has(h.part)) { cut.add(h.part); T.wound(h.part - 1, big, _a); }
        if (h.kind === TYRE && hard && v.air.breaks) v.air.pop(h.wheel, big > 0.5 ? 6 : 1.4, big > 0.5 ? 'burst' : 'leak');
        if (h.kind === BLOCK && h.iron.hot && hard) this.engine += lost / 26000;
      }
      if (h.kind !== BLOCK && (seen < 3 || h.kind === GLASS || h.kind === TYRE)) this.event(h, from, dir, big, seen);
      seen++;
      if (E < 60) { stop = true; break; }
    }
    if (!stop && was && was.kind !== TYRE && seen > 3) this.event(was, from, dir, big, -1);
    if (marks && first !== null) {
      const a = this.along(first, new V3()), b = this.along(last, new V3());
      _n.subVectors(b, a); const l = _n.length(); if (l > 1e-4) _n.divideScalar(l); else _n.copy(_d);
      this.add(a, b.addScaledVector(_n, stop && !v.crush.armour ? 0.012 : 0.04), w.calibre * 0.00072, this.mask);
      if (!v.crush.armour) {
        const soft = 1 / (1 + 7 * (v.crush.lattice?.strain(a.x, a.y, a.z) || 0));
        v.crush.blow(a.x, a.y, a.z, _d, 0.011 * big * soft);
        if (!stop) v.crush.blow(b.x, b.y, b.z, _d, 0.008 * big * soft);
      }
      const N = v.P.parts?.find(p => p.name === 'Bonnet');
      if (N && hard) { const q = [0, N.latch[1] - 0.24, N.latch[2] + 0.12], h = slab(a, _n, [q[0] - 0.36, q[1] - 0.22, q[2] - 0.08], [q[0] + 0.36, q[1] + 0.22, q[2] + 0.12]); if (h && h[1] > 0 && h[0] < l + 0.05) this.leak = Math.min(1, this.leak + 0.3 * big + 0.1); }
    }
    if (marks) for (const [p, [a, b]] of open) { _I.copy(p.M).invert(); const q = t => new V3().copy(_o).addScaledVector(_d, t).applyMatrix4(_I); this.add(q(a), q(b + 0.03), w.calibre * 0.00072, 1 << p.i + 1); }
    if (this.engine > 1 && !v.drivetrain.wrecked) { const d = v.drivetrain; d.wrecked = d.stalled = true; d.running = d.cranking = false; this.leak = Math.max(this.leak, 0.5); T.say('engine', null, _a.copy(v.pos)); }
    const left = stop ? 0 : Math.sqrt(E / E0), at = this.path[0][0] > was.t ? this.path[0][0] : was.t, P = new V3().copy(from).addScaledVector(dir, (first ?? was.t));
    const J = w.mass * speed * (1 - left);
    v.stir = true;
    v.body.applyImpulseAtPoint({ x: dir.x * J, y: dir.y * J, z: dir.z * J }, { x: P.x, y: P.y, z: P.z }, true);
    return { t: at + 0.02, left, stop, at: P, kind: W[0].kind };
  }

  event(h, from, dir, big, k) {
    if (this.events.length > 40) return;
    _n.set(h.nx, h.ny, h.nz).applyQuaternion(this.v.quat);
    this.events.push({ type: 'shot', kind: h.kind, big, first: k === 0, out: k < 0, x: from.x + dir.x * h.t, y: from.y + dir.y * h.t, z: from.z + dir.z * h.t, nx: _n.x, ny: _n.y, nz: _n.z, dx: dir.x, dy: dir.y, dz: dir.z, power: big });
  }

  add(a, b, r, mask) {
    const A = this.A, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = Math.hypot(dx, dy, dz) || 1;
    for (let i = 0; i < this.n; i++) {
      const o = i * 8;
      if (A[o + 7] !== mask && (A[o + 7] & mask) === 0 || Math.hypot(a.x - A[o], a.y - A[o + 1], a.z - A[o + 2]) > 1.1 * Math.max(r, A[o + 3])) continue;
      const ex = A[o + 4] - A[o], ey = A[o + 5] - A[o + 1], ez = A[o + 6] - A[o + 2], m = Math.hypot(ex, ey, ez) || 1;
      if ((ex * dx + ey * dy + ez * dz) / (l * m) < 0.985 || A[o + 3] > 0.03) continue;
      A[o + 3] = Math.min(0.034, Math.hypot(A[o + 3], r * 0.75));
      if (l > m) { A[o + 4] = b.x; A[o + 5] = b.y; A[o + 6] = b.z; }
      this.changed.push(i); this.stamp++;
      return;
    }
    const i = this.made++ % MOST_SHOTS;
    A.set([a.x, a.y, a.z, r * (0.92 + 0.16 * rnd()), b.x, b.y, b.z, mask], i * 8);
    this.n = Math.max(this.n, i + 1);
    this.changed.push(i); this.stamp++;
  }
}
