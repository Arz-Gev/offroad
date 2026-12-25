import { staticRide } from './tuning.js';
import { steerRefLength, ackermann } from './suspension.js';

const NATIVE_R = 0.42, NATIVE_W = 0.27;
const RINGS = [[0, 0.4223, 0.112], [0.205, 0.25, 0.128], [0.25, 0.4223, 0.1349], [0.345, 0.4061, 0.142]];
const EDGES = [[0, 0.4223], [-0.0675, 0.4223], [0.0675, 0.4223], [-0.1349, 0.4223], [0.1349, 0.4223], [-0.142, 0.4061], [0.142, 0.4061]];
const ANG = 64;
const PHI_STEP = 0.02, PHI_N = 49;
const ST_STEP = Math.PI / 180, ST_N = 141;
const Y_SPAN = 0.6, MAXI = 4;
const LINK_STEP = 0.02, FR_MIN = 0.5;
const OPEN = 10;
const LINK = 0, SEG = 1, CAP = 2, SWING = 3;
const TOL = 0.0005, DEAD = 0.0015;
export const STOP = { k: 6e6, k2: 2e8, c: 25000, mu: 0.5, max: 80000 };

const cache = new Map();

export function tyreRoom(P) {
  if (!P.room?.length) return null;
  const ride = staticRide(P);
  const key = [P.car, P.tire.radius, P.tire.width, P.track, ...P.axles.map((a, i) => `${a.droopY}:${ride[i].hubH.toFixed(4)}`)].join('|');
  let r = cache.get(key);
  if (!r) {
    r = new Room(P, ride);
    cache.set(key, r);
    if (cache.size > 24) cache.delete(cache.keys().next().value);
  }
  return r;
}

const mirrorX = p => [-p[0], p[1], p[2]];

function cornerShapes(P, ai, s) {
  const za = P.axles[ai].z, X0 = s > 0 ? -0.05 : -1.5, X1 = s > 0 ? 1.5 : 0.05;
  const boxes = [], arches = [], links = [];
  for (const sh of P.room) {
    if (sh.arch) {
      const pts = sh.arch;
      if (pts[pts.length - 1][0] > za - 1.1 && pts[0][0] < za + 1.1) arches.push({ x0: sh.x[0], x1: sh.x[1], z: pts.map(p => p[0]), y: pts.map(p => p[1]) });
      continue;
    }
    for (const m of sh.mirror ? [1, -1] : [1]) {
      if (sh.box) {
        const [cx, cy, cz, hx, hy, hz] = sh.box, x = m * cx;
        const b = { x0: x - hx, x1: x + hx, y0: cy - hy, y1: cy + hy, z0: cz - hz, z1: cz + hz };
        if (b.x1 >= X0 && b.x0 <= X1 && b.z1 > za - 1.1 && b.z0 < za + 1.1) boxes.push(b);
      } else if ((sh.link || sh.seg) && sh.axle === ai) {
        const [a, b] = sh.link || sh.seg;
        const A = m < 0 ? mirrorX(a) : a, B = m < 0 ? mirrorX(b) : b;
        if (Math.sign(A[0]) === s) links.push({ a: A, b: B, r: sh.r, kind: sh.link ? LINK : SEG });
      } else if (sh.cap) {
        const [a, b] = sh.cap, A = m < 0 ? mirrorX(a) : a, B = m < 0 ? mirrorX(b) : b;
        if (Math.sign(A[0]) === s && Math.abs(A[2] - za) < 1.1) links.push({ a: A, b: B, r: sh.r, kind: CAP });
      } else if (sh.swing) {
        const w = sh.swing;
        if (Math.sign(w.pivot[0]) === s && Math.abs(w.pivot[2] - za) < 1.1) links.push({ a: w.pivot, b: [0, 0, 0], r: sh.r, kind: SWING, len: w.len, gain: w.gain, ref: w.wheel });
      }
    }
  }
  return { boxes, arches, links, any: boxes.length + arches.length + links.length > 0 };
}

function archY(A, z) {
  const Z = A.z, Yv = A.y, n = Z.length;
  if (z <= Z[0]) return Yv[0];
  if (z >= Z[n - 1]) return Yv[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (Z[m] <= z) lo = m; else hi = m; }
  return Yv[lo] + (Yv[hi] - Yv[lo]) * (z - Z[lo]) / (Z[hi] - Z[lo]);
}

function ivDepth(iv, o, n, Y) {
  for (let q = 0; q < n; q++) {
    const a = iv[o + 2 * q], b = iv[o + 2 * q + 1];
    if (Y > a && Y < b) return Math.min(Y - a, b - Y);
  }
  return 0;
}

class Room {
  constructor(P, ride) {
    this.P = P;
    this.R = P.tire.radius; this.Wd = P.tire.width;
    this.sr = this.R / NATIVE_R; this.sx = this.Wd / NATIVE_W;
    this.rings = RINGS.map(([a, b, w]) => [a * this.sr, b * this.sr, w * this.sx]);
    this.edges = EDGES.map(([w, r]) => [w * this.sx, r * this.sr]);
    this.rMax = 0.4223 * this.sr; this.wMax = 0.142 * this.sx;
    this.t2 = P.track / 2;
    this.L0 = steerRefLength(P);
    this.axles = P.axles.map((ap, ai) => {
      if (ap.type === 'independent') return null;
      const corners = [-1, 1].map(s => ({ s, ...cornerShapes(P, ai, s), n: new Int8Array(PHI_N * ST_N).fill(-1), n2: new Int8Array(PHI_N * ST_N), lo: new Float32Array(PHI_N * ST_N), top: new Float32Array(PHI_N).fill(NaN), iv: new Float32Array(PHI_N * ST_N * MAXI * 2), iv2: new Float32Array(PHI_N * ST_N * MAXI * 2) }));
      return { ap, ai, droopY: ap.droopY, s2: ap.springTrack / 2, hubH: ride[ai].hubH, corners, steered: !!ap.steered && ap.kingpinX != null };
    });
    this.C = new Float64Array(3); this.A = new Float64Array(3); this.U = new Float64Array(3); this.F = new Float64Array(3);
    this.pts = new Float64Array(ANG * EDGES.length * 3);
    this.cs = Array.from({ length: ANG }, (_, k) => [Math.cos(k / ANG * Math.PI * 2), Math.sin(k / ANG * Math.PI * 2)]);
    this.iv = [0, 0];
    this.bl = []; this.sb = []; this.ord = [];
    this.disc = [[0, 0, 1.003]];
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; this.disc.push([0.6 * Math.cos(a), 0.6 * Math.sin(a), 0.803], [Math.cos(a), Math.sin(a), 0.003]); }
  }

  pose(ax, s, Y, phi, st) {
    const ap = ax.ap, t2 = this.t2, C = this.C, A = this.A, U = this.U, F = this.F;
    let cx, cy, cz, ax_, ay, az, ux, uy, uz;
    if (ax.steered) {
      const KX = ap.kingpinX, off = t2 - KX, l = Math.hypot(off, ax.hubH);
      const kx = -s * off / l, ky = ax.hubH / l;
      const tn = Math.tan(-st), cb = -tn * ky * ky, rho = Math.hypot(ky, cb);
      const beta = Math.asin(Math.max(-1, Math.min(1, tn * kx * kx / rho))) - Math.atan2(cb, ky);
      const c = Math.cos(beta), sn = Math.sin(beta);
      ax_ = c + kx * kx * (1 - c); ay = kx * ky * (1 - c); az = -ky * sn;
      ux = -ay * ax_; uy = 1 - ay * ay; uz = -ay * az;
      const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
      cx = s * KX + ax_ * s * off; cy = ay * s * off; cz = az * s * off;
    } else {
      ax_ = Math.cos(st); ay = 0; az = Math.sin(st);
      ux = 0; uy = 1; uz = 0;
      cx = s * t2; cy = 0; cz = 0;
    }
    const c = Math.cos(phi), sn = Math.sin(phi);
    C[0] = cx * c - cy * sn; C[1] = cx * sn + cy * c + Y; C[2] = cz + ap.z;
    A[0] = ax_ * c - ay * sn; A[1] = ax_ * sn + ay * c; A[2] = az;
    U[0] = ux * c - uy * sn; U[1] = ux * sn + uy * c; U[2] = uz;
    F[0] = A[1] * U[2] - A[2] * U[1]; F[1] = A[2] * U[0] - A[0] * U[2]; F[2] = A[0] * U[1] - A[1] * U[0];
  }

  column(x, z, out) {
    const C = this.C, a = this.A;
    const dx = x - C[0], dy = -C[1], dz = z - C[2];
    const ad = a[0] * dx + a[1] * dy + a[2] * dz, ay = a[1], dd = dx * dx + dy * dy + dz * dz;
    let lo = Infinity, hi = -Infinity;
    const A2 = 1 - ay * ay, B2 = 2 * (dy - ad * ay), C0 = dd - ad * ad;
    for (const [ri, ro, hw] of this.rings) {
      let l0, h0;
      if (Math.abs(ay) < 1e-9) { if (Math.abs(ad) > hw) continue; l0 = -Infinity; h0 = Infinity; }
      else { const p = (-hw - ad) / ay, q = (hw - ad) / ay; l0 = Math.min(p, q); h0 = Math.max(p, q); }
      const disc = B2 * B2 - 4 * A2 * (C0 - ro * ro);
      if (disc < 0) continue;
      const sq = Math.sqrt(disc);
      const a = Math.max(l0, (-B2 - sq) / (2 * A2)), b = Math.min(h0, (-B2 + sq) / (2 * A2));
      if (a > b) continue;
      let top = b, bot = a;
      if (ri > 0) {
        const di = B2 * B2 - 4 * A2 * (C0 - ri * ri);
        if (di > 0) {
          const qi = Math.sqrt(di), i0 = (-B2 - qi) / (2 * A2), i1 = (-B2 + qi) / (2 * A2);
          if (i1 > a && i0 < b) {
            if (i1 >= b) { if (i0 <= a) continue; top = i0; }
            if (i0 <= a) bot = i1;
          }
        }
      }
      if (bot < lo) lo = bot;
      if (top > hi) hi = top;
    }
    if (lo > hi) return false;
    out[0] = lo; out[1] = hi;
    return true;
  }

  samples() {
    const C = this.C, A = this.A, U = this.U, F = this.F, pts = this.pts, rings = this.edges;
    let n = 0;
    for (const [c, s] of this.cs) {
      const dx = U[0] * c + F[0] * s, dy = U[1] * c + F[1] * s, dz = U[2] * c + F[2] * s;
      for (const [w, r] of rings) {
        pts[n++] = C[0] + A[0] * w + dx * r; pts[n++] = C[1] + A[1] * w + dy * r; pts[n++] = C[2] + A[2] * w + dz * r;
      }
    }
    return n;
  }

  footprint() {
    const C = this.C, A = this.A, r = this.rMax, w = this.wMax;
    const ex = Math.abs(A[0]) * w + Math.sqrt(Math.max(0, 1 - A[0] * A[0])) * r;
    const ez = Math.abs(A[2]) * w + Math.sqrt(Math.max(0, 1 - A[2] * A[2])) * r;
    return [C[0] - ex, C[0] + ex, C[2] - ez, C[2] + ez];
  }

  touchesSphere(qx, qy, qz, r) {
    const C = this.C, a = this.A;
    const dx = qx - C[0], dy = qy - C[1], dz = qz - C[2];
    const u = a[0] * dx + a[1] * dy + a[2] * dz;
    const rho = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - u * u)), au = Math.abs(u);
    for (const [ri, ro, hw] of this.rings) {
      const du = Math.max(0, au - hw), dr = rho > ro ? rho - ro : rho < ri ? ri - rho : 0;
      if (du * du + dr * dr < r * r) return true;
    }
    return false;
  }

  blocks(ax, cn, phi, st, out) {
    this.pose(ax, cn.s, 0, phi, st);
    const n = this.samples(), pts = this.pts, iv = this.iv, s = cn.s;
    const [fx0, fx1, fz0, fz1] = this.footprint();
    out.length = 0;
    for (const b of cn.boxes) {
      if (b.x1 < fx0 || b.x0 > fx1 || b.z1 < fz0 || b.z0 > fz1) continue;
      let top = -Infinity, bot = Infinity;
      for (let i = 0; i < n; i += 3) {
        const x = pts[i], z = pts[i + 2];
        if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) { const y = pts[i + 1]; if (y > top) top = y; if (y < bot) bot = y; }
      }
      const xa = Math.max(b.x0, fx0), xb = Math.min(b.x1, fx1), za = Math.max(b.z0, fz0), zb = Math.min(b.z1, fz1);
      const nx = Math.max(1, Math.ceil((xb - xa) / 0.01)), nz = Math.max(1, Math.ceil((zb - za) / 0.01));
      for (let k = 0; k <= nx; k++) {
        const x = xa + (xb - xa) * k / nx;
        for (const z of [b.z0, b.z1]) if (z >= fz0 && z <= fz1 && this.column(x, z, iv)) { if (iv[1] > top) top = iv[1]; if (iv[0] < bot) bot = iv[0]; }
      }
      for (let k = 0; k <= nz; k++) {
        const z = za + (zb - za) * k / nz;
        for (const x of [b.x0, b.x1]) if (x >= fx0 && x <= fx1 && this.column(x, z, iv)) { if (iv[1] > top) top = iv[1]; if (iv[0] < bot) bot = iv[0]; }
      }
      if (top >= bot) out.push(b.y0 - top, b.y1 - bot);
    }
    for (const A of cn.arches) { const t = this.archGap(A, s, n); if (t < Infinity) out.push(t, Infinity); }
    return out;
  }

  archGap(A, s, n) {
    const pts = this.pts, iv = this.iv, [fx0, fx1, fz0, fz1] = this.footprint();
    const ax0 = s > 0 ? A.x0 : -A.x1, ax1 = s > 0 ? A.x1 : -A.x0;
    if (ax1 < fx0 || ax0 > fx1) return Infinity;
    let t = Infinity;
    for (let i = 0; i < n; i += 3) {
      const x = pts[i];
      if (x < ax0 || x > ax1) continue;
      const d = archY(A, pts[i + 2]) - pts[i + 1];
      if (d < t) t = d;
    }
    const xa = Math.max(ax0, fx0), xb = Math.min(ax1, fx1), nz = Math.max(1, Math.ceil((fz1 - fz0) / 0.01));
    const top = x => (this.column(x, zc, iv) ? iv[1] : -Infinity);
    let zc = 0;
    for (let k = 0; k <= nz; k++) {
      zc = fz0 + (fz1 - fz0) * k / nz;
      let a = xa, b = xb, best = Math.max(top(a), top(b));
      for (let it = 0; it < 12; it++) {
        const m1 = a + (b - a) * 0.382, m2 = a + (b - a) * 0.618, t1 = top(m1), t2 = top(m2);
        if (t1 > best) best = t1;
        if (t2 > best) best = t2;
        if (t1 < t2) a = m1; else b = m2;
      }
      if (best > -Infinity) { const d = archY(A, zc) - best; if (d < t) t = d; }
    }
    return t;
  }

  roof(ax, cn, i) {
    if (!Number.isNaN(cn.top[i])) return cn.top[i];
    this.pose(ax, cn.s, 0, (i - (PHI_N - 1) / 2) * PHI_STEP, 0);
    const n = this.samples();
    let top = OPEN;
    for (const A of cn.arches) top = Math.min(top, this.archGap(A, cn.s, n));
    cn.top[i] = top;
    return cn.top[i];
  }

  fill() { for (const ax of this.axles) if (ax) for (const cn of ax.corners) if (cn.arches.length) for (let i = 0; i < PHI_N; i++) this.roof(ax, cn, i); }

  linkBlocks(ax, cn, phi, st, y0, out, outS) {
    this.pose(ax, cn.s, 0, phi, st);
    const c = Math.cos(phi), sn = Math.sin(phi), za = ax.ap.z, C = this.C, reach = this.rMax + this.wMax + 0.1, iv = this.iv, D = this.disc;
    for (const L of cn.links) {
      let ax0, ay0, az0, bx, by, bz;
      if (L.kind >= CAP) { ax0 = L.a[0]; ay0 = L.a[1]; az0 = L.a[2]; } else { ax0 = L.a[0] * c - L.a[1] * sn; ay0 = L.a[0] * sn + L.a[1] * c; az0 = L.a[2] + za; }
      if (L.kind === SWING) {
        const sr = L.ref === (cn.s > 0 ? 1 : 0) ? st : this.otherSteer(ax.ai, cn.s, st);
        const psi = Math.asin(Math.max(-1, Math.min(1, L.gain * Math.sin(sr))));
        bx = ax0 + L.len * Math.sin(psi); by = ay0 - L.len * Math.cos(psi); bz = az0;
      } else if (L.kind === LINK || L.kind === CAP) { bx = L.b[0]; by = L.b[1]; bz = L.b[2]; }
      else { bx = L.b[0] * c - L.b[1] * sn; by = L.b[0] * sn + L.b[1] * c; bz = L.b[2] + za; }
      const len = Math.hypot(bx - ax0, by - ay0, bz - az0), m = Math.max(1, Math.ceil(len / LINK_STEP)), r = L.r;
      for (let k = 0; k <= m; k++) {
        const fr = k / m, qx = ax0 + (bx - ax0) * fr, qy = ay0 + (by - ay0) * fr, qz = az0 + (bz - az0) * fr;
        if (Math.abs(qx - C[0]) > reach || Math.abs(qz - C[2]) > reach) continue;
        let lo = Infinity, hi = -Infinity;
        for (const [dx, dz, e] of D) {
          if (!this.column(qx + dx * r, qz + dz * r, iv)) continue;
          if (iv[0] - e * r < lo) lo = iv[0] - e * r;
          if (iv[1] + e * r > hi) hi = iv[1] + e * r;
        }
        if (lo > hi) continue;
        const rate = L.kind === LINK ? fr : L.kind === SEG ? 0 : 1;
        if (rate < 1e-6) { if (qy > lo && qy < hi) outS.push(y0 - 1, OPEN); continue; }
        (rate < FR_MIN ? outS : out).push((qy - hi) / rate, (qy - lo) / rate);
      }
    }
  }

  otherSteer(ai, s, st) {
    const P = this.P, k = s > 0 ? 1 : 0;
    let lo = -1.5, hi = 1.5;
    for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (ackermann(P, ai, m, this.L0)[k] < st) lo = m; else hi = m; }
    return ackermann(P, ai, (lo + hi) / 2, this.L0)[1 - k];
  }

  node(ax, cn, i, j) {
    const k = i * ST_N + j;
    if (cn.n[k] >= 0) return k;
    const phi = (i - (PHI_N - 1) / 2) * PHI_STEP, st = (j - (ST_N - 1) / 2) * ST_STEP;
    const y0 = ax.droopY + ax.s2 * Math.abs(Math.sin(phi)), y1 = ax.droopY + Y_SPAN;
    const bl = this.blocks(ax, cn, phi, st, this.bl), sb = this.sb;
    sb.length = 0;
    if (cn.links.length) this.linkBlocks(ax, cn, phi, st, y0, bl, sb);
    cn.n2[k] = this.merge(sb, y0, y1, cn.iv2, k * MAXI * 2);
    cn.n[k] = this.merge(bl, y0, y1, cn.iv, k * MAXI * 2);
    cn.lo[k] = ax.droopY - cn.s * ax.s2 * Math.sin(phi);
    return k;
  }

  merge(bl, y0, y1, iv, o) {
    const ord = this.ord;
    ord.length = 0;
    for (let q = 0; q < bl.length; q += 2) if (bl[q + 1] > y0 - 0.1 && bl[q] < y1) ord.push(q);
    ord.sort((p, q) => bl[p] - bl[q]);
    let m = 0;
    for (const q of ord) {
      const a = bl[q], b = bl[q + 1];
      if (m > 0 && a <= iv[o + 2 * m - 1]) { if (b > iv[o + 2 * m - 1]) iv[o + 2 * m - 1] = Math.min(b, OPEN); continue; }
      if (m === MAXI) { iv[o + 2 * m - 1] = Math.max(iv[o + 2 * m - 1], Math.min(b, OPEN)); continue; }
      iv[o + 2 * m] = a; iv[o + 2 * m + 1] = Math.min(b, OPEN); m++;
    }
    return m;
  }

  nodePen(cn, k, Y) {
    const n = cn.n[k], o = k * MAXI * 2, iv = cn.iv;
    for (let q = 0; q < n; q++) {
      const a = iv[o + 2 * q], b = iv[o + 2 * q + 1];
      if (Y > a && Y < b) return Math.max(0, Y - Math.max(a, cn.lo[k]));
    }
    return 0;
  }

  nodeDepth(cn, k, Y) {
    const o = k * MAXI * 2;
    return Math.max(this.nodePen(cn, k, Y), ivDepth(cn.iv2, o, cn.n2[k], Y));
  }

  pen(ai, s, Y, phi) {
    const ax = this.axles[ai];
    if (!ax) return 0;
    const cn = ax.corners[s > 0 ? 1 : 0];
    if (!cn.arches.length) return 0;
    const fi = Math.max(0, Math.min(PHI_N - 1.000001, phi / PHI_STEP + (PHI_N - 1) / 2));
    const i = Math.floor(fi), u = fi - i, a = this.roof(ax, cn, i), b = this.roof(ax, cn, i + 1);
    return a < OPEN && b < OPEN ? Math.max(0, Y - a * (1 - u) - b * u) : Math.max(0, Y - a) * (1 - u) + Math.max(0, Y - b) * u;
  }

  depth(ai, s, Y, phi, st, body = false) {
    const ax = this.axles[ai];
    if (!ax) return 0;
    const cn = ax.corners[s > 0 ? 1 : 0];
    if (!cn.any) return 0;
    if (body) {
      let fi = phi / PHI_STEP + (PHI_N - 1) / 2, fj = st / ST_STEP + (ST_N - 1) / 2;
      fi = Math.max(0, Math.min(PHI_N - 1.000001, fi)); fj = Math.max(0, Math.min(ST_N - 1.000001, fj));
      const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, f = k => ivDepth(cn.iv, k * MAXI * 2, cn.n[k], Y);
      return (f(this.node(ax, cn, i, j)) * (1 - u) + f(this.node(ax, cn, i + 1, j)) * u) * (1 - v) + (f(this.node(ax, cn, i, j + 1)) * (1 - u) + f(this.node(ax, cn, i + 1, j + 1)) * u) * v;
    }
    let fi = phi / PHI_STEP + (PHI_N - 1) / 2, fj = st / ST_STEP + (ST_N - 1) / 2;
    fi = Math.max(0, Math.min(PHI_N - 1.000001, fi)); fj = Math.max(0, Math.min(ST_N - 1.000001, fj));
    const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j;
    const a = this.nodeDepth(cn, this.node(ax, cn, i, j), Y), b = this.nodeDepth(cn, this.node(ax, cn, i + 1, j), Y);
    const c = this.nodeDepth(cn, this.node(ax, cn, i, j + 1), Y), d = this.nodeDepth(cn, this.node(ax, cn, i + 1, j + 1), Y);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  wheelLimit(ai, s, Y, phi, dir, need) {
    const ax = this.axles[ai], cn = ax.corners[s > 0 ? 1 : 0];
    if (!cn.any) return dir * Infinity;
    const thr = this.depth(ai, s, Y, phi, 0) + TOL;
    let fi = phi / PHI_STEP + (PHI_N - 1) / 2;
    fi = Math.max(0, Math.min(PHI_N - 1.000001, fi));
    const i = Math.floor(fi), u = fi - i, jc = (ST_N - 1) / 2;
    const row = j => this.nodeDepth(cn, this.node(ax, cn, i, j), Y) * (1 - u) + this.nodeDepth(cn, this.node(ax, cn, i + 1, j), Y) * u;
    let prev = row(jc), pj = jc;
    for (let j = jc + dir; j >= 0 && j < ST_N; j += dir) {
      const p = row(j);
      if (p > thr) {
        const fr = p > prev ? Math.max(0, Math.min(1, (thr - prev) / (p - prev))) : 0;
        return (pj - jc + dir * fr) * ST_STEP;
      }
      prev = p; pj = j;
      if (Math.abs(j - jc) * ST_STEP > need) return dir * Infinity;
    }
    return (pj - jc) * ST_STEP;
  }

  rack(ai, Y, phi, need, out) {
    const P = this.P, ap = P.axles[ai], ax = this.axles[ai];
    out.lo = -Infinity; out.hi = Infinity;
    if (!ax?.steered) return out;
    const rs = Math.sign(ap.z) * -(ap.rollSteer || 0) * phi;
    const La = P.steer.centreZ === undefined ? P.wheelbase : P.steer.centreZ - ap.z, T = P.steer.kingpinTrack, L0 = this.L0;
    const inv = (th, inner) => {
      if (!(th < Math.PI / 2)) return Infinity;
      if (th <= 0) return 0;
      const Rt = La / Math.tan(th) + (inner ? T / 2 : -T / 2);
      return Rt > 0 ? Math.atan(L0 / Rt) : Infinity;
    };
    const Rt = L0 / Math.tan(Math.max(1e-4, Math.min(need, 1.5)));
    const m = (Rt > T / 2 ? Math.atan(La / (Rt - T / 2)) : Math.PI / 2) + Math.abs(rs) + 0.05;
    const hiL = this.wheelLimit(ai, -1, Y, phi, 1, m) - rs, hiR = this.wheelLimit(ai, 1, Y, phi, 1, m) - rs;
    const loL = this.wheelLimit(ai, -1, Y, phi, -1, m) - rs, loR = this.wheelLimit(ai, 1, Y, phi, -1, m) - rs;
    out.hi = Math.min(inv(hiL, false), inv(hiR, true));
    out.lo = -Math.min(inv(-loL, true), inv(-loR, false));
    return out;
  }
}

export class TyreStops {
  constructor(v) {
    this.v = v;
    this.room = null;
    this.sig = null;
    this.acc = new Float64Array(v.nW);
    this.fn = new Float64Array(v.nW);
    this.rub = new Float64Array(v.nW);
    this.lim = { lo: -Infinity, hi: Infinity };
    this.lo = -Infinity; this.hi = Infinity;
    this.f = { x: 0, y: 0, z: 0 };
  }

  refresh() {
    const P = this.v.P;
    if (!P.room?.length) { this.lo = -Infinity; this.hi = Infinity; return (this.room = null); }
    const a = P.axles, vals = [P.tire.radius, P.tire.width, P.track, P.bodyMass, P.com[2], P.tire.pressure, P.steer.maxAngle];
    for (let i = 0; i < a.length; i++) vals.push(a[i].droopY, a[i].k, a[i].preload, a[i].travel);
    const sig = this.sig || (this.sig = new Float64Array(vals.length));
    let same = this.room !== null;
    for (let i = 0; i < vals.length; i++) if (sig[i] !== vals[i]) { same = false; sig[i] = vals[i]; }
    if (!same) { this.room = tyreRoom(P); this.lockStops(P); }
    return this.room;
  }

  lockStops(P) {
    const ride = staticRide(P);
    let lo = -Infinity, hi = Infinity;
    P.axles.forEach((ap, i) => {
      if (ap.type === 'independent' || !ap.steered) return;
      this.room.rack(i, ap.droopY + ride[i].c, 0, P.steer.maxAngle, this.lim);
      lo = Math.max(lo, this.lim.lo); hi = Math.min(hi, this.lim.hi);
    });
    this.lo = lo; this.hi = hi;
  }

  reset() { this.acc.fill(0); this.fn.fill(0); this.rub.fill(0); }

  forces() {
    const room = this.room;
    if (!room) return;
    const v = this.v, t2 = v.P.track / 2;
    for (const ax of v.axles) {
      if (ax.ind) continue;
      const Y = ax.droopY + ax.c, arm = t2 * Math.cos(ax.phi);
      for (let k = 0; k < 2; k++) {
        const w = v.wheels[ax.i * 2 + k], s = w.side;
        const d = room.pen(ax.i, s, Y, ax.phi) - DEAD;
        if (d <= 0) continue;
        const rate = ax.vz - ax.vMountU + s * arm * (ax.Om - ax.rollRateBody);
        const fn = Math.min(STOP.max, Math.max(0, d * (STOP.k + STOP.k2 * d) + STOP.c * rate * Math.min(1, d / 0.002)));
        ax.gFu -= fn;
        ax.gM -= s * arm * fn;
        this.acc[w.i] += fn;
      }
    }
  }

  apply(inv) {
    const v = this.v, up = v.up, f = this.f;
    for (let i = 0; i < this.acc.length; i++) {
      const fn = this.acc[i] * inv;
      this.acc[i] = 0;
      this.fn[i] = fn;
      this.rub[i] = STOP.mu * Math.abs(fn) * v.R;
      if (fn !== 0) { f.x = up.x * fn; f.y = up.y * fn; f.z = up.z * fn; v.body.addForceAtPoint(f, v.wheels[i].hub, true); }
    }
  }
}
