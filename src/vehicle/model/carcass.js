import { NR, NS, FAN0, DTH } from '../contact.js';

export const NA = 64, WALL = 8, BELT = 7, NB = 2 * WALL + BELT;
export const WARP = 1.2, SPAN = Math.asinh(WARP * Math.PI);
const MID = NA / 2, NG = 56, REACH = 0.56, GS = (NG - 1) / (2 * REACH), KP = 6895;
const ROW_OF = [0, 0.5, 1.25, 2, 2.75, 3.5, 4];
const COS = new Float64Array(NA), SIN = new Float64Array(NA), TH = new Float64Array(NA), FC = new Float64Array(NS), FS = new Float64Array(NS);
for (let i = 0; i < NA; i++) { TH[i] = Math.sinh((2 * i / NA - 1) * SPAN) / WARP; COS[i] = Math.cos(TH[i]); SIN[i] = Math.sin(TH[i]); }
for (let j = 0; j < NS; j++) { const t = FAN0 + (j + 0.5) * DTH; FC[j] = Math.cos(t); FS[j] = Math.sin(t); }
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const LEAN = Array.from({ length: WALL + 1 }, (_, k) => Math.pow(k / WALL, 1.3)), EVEN = LEAN.map((_, k) => 1 - 0.5 * Math.abs(2 * k / WALL - 1));
const SHARE = [0.1625, 0.225, 0.225, 0.225, 0.1625];

export function sectionOf(S) {
  const out = [], len = [0];
  for (let i = 1; i < S.wall.length; i++) len.push(len[i - 1] + Math.hypot(S.wall[i][0] - S.wall[i - 1][0], S.wall[i][1] - S.wall[i - 1][1]));
  const L = len.at(-1);
  for (let k = 0; k < WALL; k++) {
    const want = L * k / WALL; let i = 1; while (len[i] < want) i++;
    const f = (want - len[i - 1]) / (len[i] - len[i - 1]);
    out.push([S.wall[i - 1][0] + (S.wall[i][0] - S.wall[i - 1][0]) * f, -(S.wall[i - 1][1] + (S.wall[i][1] - S.wall[i - 1][1]) * f)]);
  }
  for (let k = 0; k < BELT; k++) { const x = S.xe * (2 * k / (BELT - 1) - 1); out.push([k === 0 || k === BELT - 1 ? S.re : S.floorAt(Math.abs(x)), x]); }
  for (let k = WALL - 1; k >= 0; k--) out.push([out[k][0], -out[k][1]]);
  return out;
}

const cr = (a, b, c, d, t) => 0.5 * (2 * b + t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * b - a - 3 * c + d))));
const crd = (a, b, c, d, t) => 0.5 * (c - a + t * (2 * (2 * a - 5 * b + 4 * c - d) + 3 * t * (3 * b - a - 3 * c + d)));
export function sectionMap(S) {
  const P = sectionOf(S), n = NB - 1, pt = i => (i < 0 ? [2 * P[0][0] - P[1][0], 2 * P[0][1] - P[1][1]] : i > n ? [2 * P[n][0] - P[n - 1][0], 2 * P[n][1] - P[n - 1][1]] : P[i]);
  const at = u => { const k = Math.min(n - 1, Math.max(0, Math.floor(u))), t = u - k, [a, b, c, d] = [pt(k - 1), pt(k), pt(k + 1), pt(k + 2)]; return [cr(a[0], b[0], c[0], d[0], t), cr(a[1], b[1], c[1], d[1], t), crd(a[0], b[0], c[0], d[0], t), crd(a[1], b[1], c[1], d[1], t)]; };
  const M = 14, fine = Array.from({ length: n * M + 1 }, (_, i) => at(i / M));
  const find = (r, x) => {
    let best = 0, far = 1e9;
    for (let i = 0; i < fine.length; i++) { const d = (fine[i][0] - r) ** 2 + (fine[i][1] - x) ** 2; if (d < far) { far = d; best = i; } }
    let u = best / M, p = fine[best];
    for (let k = 0; k < 6; k++) { u = Math.min(n, Math.max(0, u + ((r - p[0]) * p[2] + (x - p[1]) * p[3]) / (p[2] * p[2] + p[3] * p[3]) * 0.8)); p = at(u); }
    const l = Math.hypot(p[2], p[3]), nr = p[3] / l, nx = -p[2] / l;
    return [u, (r - p[0]) * nr + (x - p[1]) * nx, Math.atan2(nx, nr)];
  };
  return { at, find };
}

export function bendOf(chord) {
  const d = 1 - Math.max(0.05, chord), x = 3 * (d + Math.sqrt(d * d + 3e-4)), q = 1 - x / 6;
  let p = Math.sqrt(x) * (1 + 0.03 * x);
  for (let i = 0; i < 3; i++) p -= (Math.sin(p) - q * p) / Math.min(-0.02, Math.cos(p) - q);
  return p;
}

const BOW = Array.from({ length: WALL + 1 }, (_, k) => 0.012 * Math.sin(Math.PI * k / WALL));

export class Carcass {
  constructor(S) {
    this.S = S;
    this.rest = sectionOf(S);
    this.Rc = S.floorAt(0.5 * S.xe);
    this.seg = 0;
    for (let k = 0; k < WALL; k++) this.seg += Math.hypot(this.rest[k + 1][0] - this.rest[k][0], this.rest[k + 1][1] - this.rest[k][1]) / WALL;
    this.cord = this.seg * WALL;
    const n = 2 * NA;
    this.x = new Float64Array(n); this.X = new Float64Array(n); this.f = new Float64Array(n); this.was = new Float64Array(n);
    this.A = new Float64Array(n * 6);
    this.L0 = new Float64Array(NA); this.ell = new Float64Array(NA); this.load = new Float64Array(NA);
    for (let i = 0; i < NA; i++) { this.X[2 * i] = this.Rc * SIN[i]; this.X[2 * i + 1] = -this.Rc * COS[i]; }
    for (let i = 0; i < NA; i++) { const j = (i + 1) % NA; this.L0[i] = Math.hypot(this.X[2 * j] - this.X[2 * i], this.X[2 * j + 1] - this.X[2 * i + 1]); }
    for (let i = 0; i < NA; i++) this.ell[i] = (this.L0[i] + this.L0[(i + NA - 1) % NA]) / 2;
    this.H = new Float64Array(NR * NG); this.hc = new Float64Array(NG);
    this.side = new Float64Array(NA); this.sa = new Float64Array(NA); this.sb = new Float64Array(NA);
    this.nx = new Float64Array(NA); this.ny = new Float64Array(NA);
    this.dip = new Float64Array(NA * NR); this.tmp = new Float64Array(NA * NR);
    this.w = new Float64Array(2 * NA * (WALL + 1) * 3); this.last = new Float64Array(2 * NA * 3); this.busy = new Uint8Array(2 * NA); this.order = new Uint8Array(NA); this.E = [0, 0, 0];
    this.arc = this.arcOf(); this.B = new Float64Array(2 * (WALL + 1));
    for (let k = 1; k < WALL; k++) {
      const { rest } = this, rx = rest[k + 1][0] - rest[k - 1][0], ry = rest[k - 1][1] - rest[k + 1][1], mx = rest[k][0] - (rest[k + 1][0] + rest[k - 1][0]) / 2, my = (rest[k + 1][1] + rest[k - 1][1]) / 2 - rest[k][1], l = Math.hypot(rx, ry);
      this.B[2 * k] = (mx * rx + my * ry) / l; this.B[2 * k + 1] = (my * rx - mx * ry) / l;
    }
    this.seen = new Float32Array(NR * NS).fill(9); this.wake = 0; this.at = [0, 0, 0];
    this.reset();
  }

  arcOf() {
    const { rest, cord } = this, out = [], b = rest[0], e = rest[WALL], cx = e[0] - b[0], cy = -(e[1] - b[1]), l = Math.hypot(cx, cy), ph = bendOf(l / cord);
    this.span = l;
    for (let k = 0; k <= WALL; k++) {
      const p = this.bow(l, ph, k / WALL), dx = rest[k][0] - b[0], dy = -(rest[k][1] - b[1]);
      out.push([(dx * cx + dy * cy) / l - p[0], (-dx * cy + dy * cx) / l - p[1]]);
    }
    return out;
  }

  bow(l, ph, u) { const t = ph * (2 * u - 1), k = 0.5 * l / Math.sin(ph); return [k * (Math.sin(t) + Math.sin(ph)), k * (Math.cos(t) - Math.cos(ph))]; }

  reset() {
    this.x.set(this.X); this.was.set(this.X); this.side.fill(0); this.dip.fill(0); this.load.fill(0);
    for (let s = 0; s < 2; s++) for (let i = 0; i < NA; i++) for (let k = 0; k <= WALL; k++) { const o = ((s * NA + i) * (WALL + 1) + k) * 3; this.w[o] = this.rest[k][0]; this.w[o + 1] = -this.rest[k][1]; this.w[o + 2] = 0; }
    this.fresh = true; this.busy.fill(24); this.wake = 24; this.last.fill(9);
  }

  ground(ring, scale) {
    const { H, S } = this;
    for (let r = 0; r < NR; r++) {
      const at = r * NG, o = r * NS;
      let lo = NS, hi = -1;
      for (let j = 0; j < NS; j++) if (ring[o + j] > -0.0595) { if (j < lo) lo = j; hi = j; }
      if (hi - lo < 3) { for (let q = 0; q < NG; q++) H[at + q] = -9; continue; }
      const sx = j => (S.R - ring[o + j] * scale) * FS[j], sy = j => -(S.R - ring[o + j] * scale) * FC[j];
      const slope = (a, b) => clamp((sy(b) - sy(a)) / Math.max(1e-3, sx(b) - sx(a)), -0.7, 0.7);
      const m0 = slope(lo, Math.min(hi, lo + 5)), m1 = slope(Math.max(lo, hi - 5), hi), x0 = sx(lo), y0 = sy(lo), x1 = sx(hi), y1 = sy(hi);
      for (let q = 0; q < NG; q++) { const s = q / GS - REACH; H[at + q] = s < x0 ? y0 + (s - x0) * m0 : s > x1 ? y1 + (s - x1) * m1 : -9; }
      let px = x0, py = y0;
      for (let j = lo + 1; j <= hi; j++) {
        const x = sx(j), y = sy(j), a = Math.min(px, x), b = Math.max(px, x);
        for (let q = Math.max(0, Math.ceil((a + REACH) * GS)), e = Math.min(NG - 1, Math.floor((b + REACH) * GS)); q <= e; q++) { const f = b - a > 1e-6 ? ((q / GS - REACH) - px) / (x - px) : 0, v = py + (y - py) * f; if (v > H[at + q]) H[at + q] = v; }
        px = x; py = y;
      }
      for (let q = 1; q < NG; q++) if (H[at + q] < -8) H[at + q] = H[at + q - 1];
    }
    for (let q = 0; q < NG; q++) {
      let a = 0, k = 0;
      for (let r = 0; r < NR; r++) if (H[r * NG + q] > -8) { a += SHARE[r] * H[r * NG + q]; k += SHARE[r]; }
      this.hc[q] = k > 0 ? a / k : -9;
    }
  }

  changed(ring, psi, Fx, Fy, on) {
    const { seen, at } = this;
    let d = 0;
    if (on) for (let i = 0; i < ring.length; i++) { const e = Math.abs(ring[i] - seen[i]); if (e > d) d = e; }
    this.stir = d > 2e-4;
    if (this.stir || on !== this.on || Math.abs(psi - at[0]) > 0.05 || Math.abs(Fx - at[1]) + Math.abs(Fy - at[2]) > 40) {
      if (on) seen.set(ring);
      at[0] = psi; at[1] = Fx; at[2] = Fy; this.on = on; this.wake = psi < 3 ? 40 : 12;
    }
    return this.wake > 0;
  }

  solve(ring, scale, psi, Fx, Fy, dt, on = true) {
    if (!this.changed(ring, psi, Fx, Fy, on)) return false;
    this.wake--;
    const S = this.S, big = S.R / 0.42;
    if (on) this.ground(ring, scale); else { this.H.fill(-9); this.hc.fill(-9); }
    this.was.set(this.x);
    for (let k = this.fresh ? 14 : 2; k > 0; k--) this.belt(psi, Fx, dt, this.fresh ? 0 : 1, big);
    this.lateral(psi, Fy, big);
    this.across(ring, scale, on);
    this.walls(psi, this.fresh ? 60 : psi > 3 ? 3 : 8);
    this.fresh = false;
    return true;
  }

  belt(psi, Fx, dt, calm, big) {
    const { x, X, f, A, L0, ell, hc, was, load, Rc, S } = this, n = 2 * NA, W = 6;
    const pb = psi * KP * 0.62 * 2 * S.xe, T0 = pb * Rc, EA = 2.2e6 * big, EC = 1.6e5 * big, EI = 5.5 * big * big * (1 + 0.02 * psi);
    const kr0 = 0.55e5, kr = 2.4e4 * psi, kt = 0.5e5 + 0.9e4 * psi, kc = 5e6, cv = calm * 5e3 / Math.max(dt, 1 / 240), lift = S.depth;
    f.fill(0); A.fill(0);
    const add = (i, j, v) => { if (i >= j) A[i * W + i - j] += v; };
    for (let i = 0; i < NA; i++) {
      const j = (i + 1) % NA, a = 2 * i, b = 2 * j, dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], L = Math.sqrt(dx * dx + dy * dy) || 1e-6, ux = dx / L, uy = dy / L, e = L / L0[i] - 1;
      const K = (e < 0 ? EC + T0 : EA) / L0[i], T = T0 + (e < 0 ? EC + T0 : EA) * e, G = Math.max(0, T) / L;
      f[a] += T * ux; f[a + 1] += T * uy; f[b] -= T * ux; f[b + 1] -= T * uy;
      const px = -0.5 * pb * -dy, py = -0.5 * pb * dx;
      f[a] += px; f[a + 1] += py; f[b] += px; f[b + 1] += py;
      const xx = K * ux * ux + G * uy * uy, xy = (K - G) * ux * uy, yy = K * uy * uy + G * ux * ux;
      add(a, a, xx); add(a + 1, a, xy); add(a + 1, a + 1, yy); add(b, b, xx); add(b + 1, b, xy); add(b + 1, b + 1, yy);
      if (j > i) { add(b, a, -xx); add(b, a + 1, -xy); add(b + 1, a, -xy); add(b + 1, a + 1, -yy); }
    }
    for (let i = 0; i < NA; i++) {
      const h = (i + NA - 1) % NA, j = (i + 1) % NA, a = 2 * h, b = 2 * i, c = 2 * j, p = 1 / L0[h], q = 1 / L0[i], k = EI / ell[i];
      const tx = x[c] - x[a], ty = x[c + 1] - x[a + 1], tl = Math.sqrt(tx * tx + ty * ty) || 1, nx = ty / tl, ny = -tx / tl, turn = ell[i] / Rc;
      const rx = p * x[a] - (p + q) * x[b] + q * x[c] + turn * nx, ry = p * x[a + 1] - (p + q) * x[b + 1] + q * x[c + 1] + turn * ny;
      this.nx[i] = nx; this.ny[i] = ny;
      const m = [p, -(p + q), q], id = [a, b, c];
      for (let u = 0; u < 3; u++) {
        f[id[u]] -= k * m[u] * rx; f[id[u] + 1] -= k * m[u] * ry;
        for (let v = 0; v < 3; v++) { if (u !== v && (j < i && (u === 2 || v === 2) || h > i && (u === 0 || v === 0))) continue; const g = k * m[u] * m[v]; add(id[u], id[v], g); add(id[u] + 1, id[v] + 1, g); }
      }
    }
    let sum = 0;
    for (let i = 0; i < NA; i++) {
      const a = 2 * i, s = SIN[i], c = -COS[i], l = ell[i], qx = x[a] - X[a], qy = x[a + 1] - X[a + 1], u = qx * s + qy * c, v = -qx * c + qy * s;
      const soft = kr0 / (1 + Math.abs(u) / 0.05), over = Math.max(0, u - 0.007 * big), kk = kr + soft + (over > 0 ? 4e6 : 0), fr = -((kr + soft) * u + 4e6 * over) * l, ft = -kt * v * l;
      f[a] += fr * s - ft * c; f[a + 1] += fr * c + ft * s;
      add(a, a, l * (kk * s * s + kt * c * c + cv)); add(a + 1, a, l * (kk - kt) * s * c); add(a + 1, a + 1, l * (kk * c * c + kt * s * s + cv));
      f[a] -= l * cv * (x[a] - was[a]); f[a + 1] -= l * cv * (x[a + 1] - was[a + 1]);
      const at = (x[a] + REACH) * GS;
      load[i] = 0;
      if (at > 0 && at < NG - 1 && x[a + 1] < 0) {
        const g = at | 0, h0 = hc[g], h1 = hc[g + 1];
        if (h0 > -8 && h1 > -8) {
          const m = clamp((h1 - h0) * GS, -2.5, 2.5), nl = 1 / Math.sqrt(1 + m * m), gap = (x[a + 1] - h0 - (h1 - h0) * (at - g)) * nl - lift;
          if (gap < 0) { const F = -gap * kc * l, gx = -m * nl; load[i] = F; sum += F; f[a] += F * gx; f[a + 1] += F * nl; add(a, a, kc * l * gx * gx); add(a + 1, a, kc * l * gx * nl); add(a + 1, a + 1, kc * l * nl * nl); }
        }
      }
    }
    if (sum > 0) for (let i = 1; i < NA; i++) { load[i] /= sum; if (load[i]) f[2 * i] += Fx * load[i]; }
    for (let i = 0; i < n; i++) {
      const at = i * W, lo = Math.max(0, i - 5);
      for (let j = lo; j <= i; j++) {
        let v = A[at + i - j]; const jt = j * W;
        for (let k = Math.max(lo, j - 5); k < j; k++) v -= A[at + i - k] * A[jt + j - k];
        A[at + i - j] = j === i ? Math.sqrt(Math.max(v, 1e-6)) : v / A[jt];
      }
    }
    for (let i = 0; i < n; i++) { let v = f[i]; for (let k = Math.max(0, i - 5); k < i; k++) v -= A[i * W + i - k] * f[k]; f[i] = v / A[i * W]; }
    for (let i = n - 1; i >= 0; i--) { let v = f[i]; for (let k = Math.min(n - 1, i + 5); k > i; k--) v -= A[k * W + k - i] * f[k]; f[i] = v / A[i * W]; }
    let most = 0;
    for (let i = 0; i < n; i++) most = Math.max(most, Math.abs(f[i]));
    const k = most > 0.05 ? 0.05 / most : 1;
    for (let i = 0; i < n; i++) x[i] += f[i] * k;
    this.moved = most;
  }

  lateral(psi, Fy, big) {
    const { side, sa, sb, L0, ell, load } = this, T = 900 + psi * KP * 0.62 * 2 * this.S.xe * this.Rc, k = (3.5e4 + 1.35e4 * psi) * big;
    let p = 0, q = 0;
    for (let i = 1; i < NA; i++) {
      const a = T / L0[i - 1], c = i < NA - 1 ? T / L0[i] : 0, b = T / L0[i - 1] + T / L0[i] + k * ell[i], d = b - a * p;
      p = sa[i] = c / d; q = sb[i] = (Fy * load[i] + a * q) / d;
    }
    const lim = 0.5 * this.cord;
    let v = 0;
    for (let i = NA - 1; i > 0; i--) { v = sb[i] + sa[i] * v; side[i] = clamp(v, -lim, lim); }
  }

  across(ring, scale, on) {
    const { dip, tmp, load } = this;
    if (!on) { dip.fill(0); return; }
    for (let i = 0; i < NA; i++) {
      const g = (TH[i] - FAN0) / DTH - 0.5, j = Math.floor(g), f = g - j;
      let m = 0;
      for (let r = 0; r < NR; r++) {
        const v = j >= 0 && j < NS - 1 ? ring[r * NS + j] * (1 - f) + ring[r * NS + j + 1] * f : -0.06;
        tmp[i * NR + r] = Math.max(v, -0.02) * scale; m += SHARE[r] * tmp[i * NR + r];
      }
      const near = load[i] > 0 || load[(i + 1) % NA] > 0 || load[(i + NA - 1) % NA] > 0 ? 1 : 0;
      for (let r = 0; r < NR; r++) tmp[i * NR + r] = near * clamp(tmp[i * NR + r] - m, -0.07, 0.07);
    }
    for (let i = 0; i < NA; i++) { const a = (i + NA - 1) % NA, b = (i + 1) % NA; for (let r = 0; r < NR; r++) dip[i * NR + r] = 0.25 * tmp[a * NR + r] + 0.5 * tmp[i * NR + r] + 0.25 * tmp[b * NR + r]; }
  }

  shoulder(i, s, out) {
    const { S, Rc, x, nx, ny, side, dip } = this, a = 2 * i, n0 = nx[i], n1 = ny[i], h = S.re - Rc - dip[i * NR + (s ? 4 : 0)];
    const px = x[a] + n0 * h, py = x[a + 1] + n1 * h;
    out[0] = px * SIN[i] - py * COS[i]; out[1] = S.xe + (s ? 1 : -1) * side[i]; out[2] = px * COS[i] + py * SIN[i];
  }

  walls(psi, rounds) {
    const { w, rest, seg, cord, S, B, last, busy, H, order } = this, E = this.E, N = WALL + 1, N3 = N * 3, air = clamp((psi - 0.5) / 7, 0, 1), pull = this.fresh ? 1 : air * air * (3 - 2 * air);
    const firm = pull > 0.97 && !this.fresh, lipR = S.rb + 0.011, lipX = S.xb + 0.0135, least = 1.25 * seg, near = least * least, wide = 0.45 * S.half, wq = 1 / (0.5 * wide), sqrt = Math.sqrt, KB = 0.1 * (1 - 0.95 * pull), soft = this.fresh || psi < 3;
    for (let s = 0; s < 2; s++) {
      const sg = s ? 1 : -1;
      let many = 0;
      for (let i = 0; i < NA; i++) {
        const c = s * NA + i, at = c * N3, e = c * 3, end = at + WALL * 3;
        this.shoulder(i, s, E);
        const d0 = E[0] - last[e], d1 = E[1] - last[e + 1], d2 = E[2] - last[e + 2];
        if (d0 * d0 + d1 * d1 + d2 * d2 > 2.5e-8 || this.stir && COS[i] > 0.2) busy[c] = soft ? 24 : 5; else if (busy[c] > 0) busy[c]--; else continue;
        last[e] = E[0]; last[e + 1] = E[1]; last[e + 2] = E[2];
        w[end] = E[0]; w[end + 1] = E[1]; w[end + 2] = E[2];
        for (let k = 1; k < WALL; k++) w[at + k * 3 + 2] = E[2] * LEAN[k];
        if (pull > 0) {
          const cx = E[0] - w[at], cy = E[1] - w[at + 1], cz = E[2], l = Math.max(0.02, sqrt(cx * cx + cy * cy)), ph = bendOf(sqrt(l * l + cz * cz) / cord), a0 = cx / l, a1 = cy / l, sp = Math.sin(ph), cp = Math.cos(ph), g = 0.5 * l / sp;
          for (let k = 1; k < WALL; k++) {
            const t = ph * (2 * k / WALL - 1), u = g * (Math.sin(t) + sp) + this.arc[k][0], v = g * (Math.cos(t) - cp) + this.arc[k][1], o = at + k * 3;
            w[o] += (w[at] + a0 * u - a1 * v - w[o]) * pull; w[o + 1] += (w[at + 1] + a1 * u + a0 * v - w[o + 1]) * pull;
          }
        }
        if (!firm || this.rubs(s, at, SIN[i], COS[i], lipR, lipX, wide, wq)) order[many++] = i;
      }
      for (let n = 0; n < rounds; n++) {
        for (let q = 0; q < many; q++) {
          const i = order[q], at = (s * NA + i) * N3, sn = SIN[i], cs = COS[i];
          for (let k = 1; k < WALL; k++) {
            const o = at + k * 3, first = k > 1, final = k < WALL - 1;
            let ax = w[o + 3] - w[o - 3], ay = w[o + 4] - w[o - 2];
            const al = 1 / sqrt(ax * ax + ay * ay + 1e-12), t = B[k * 2] * al, u = B[k * 2 + 1] * al;
            const ex = ((w[o + 3] + w[o - 3]) * 0.5 + ax * t - ay * u - w[o]) * KB, ey = ((w[o + 4] + w[o - 2]) * 0.5 + ay * t + ax * u - w[o + 1]) * KB;
            w[o] += ex; w[o + 1] += ey;
            if (first) { w[o - 3] -= ex * 0.5; w[o - 2] -= ey * 0.5; }
            if (final) { w[o + 3] -= ex * 0.5; w[o + 4] -= ey * 0.5; }
            ax = w[o + 3] - w[o - 3]; ay = w[o + 4] - w[o - 2];
            const bl = ax * ax + ay * ay;
            if (bl < near) { const c = 0.5 * (least / sqrt(bl + 1e-10) - 1); if (first) { w[o - 3] -= ax * c; w[o - 2] -= ay * c; } if (final) { w[o + 3] += ax * c; w[o + 4] += ay * c; } }
          }
          for (let m = 0; m < 2 * WALL; m++) {
            const k = m < WALL ? m : 2 * WALL - 1 - m, o = at + k * 3, dx = w[o + 3] - w[o], dy = w[o + 4] - w[o + 1], dz = w[o + 5] - w[o + 2], c = (1 - seg / sqrt(dx * dx + dy * dy + dz * dz + 1e-12)) * (k === 0 || k === WALL - 1 ? 1 : 0.5);
            if (k > 0) { w[o] += dx * c; w[o + 1] += dy * c; }
            if (k < WALL - 1) { w[o + 3] -= dx * c; w[o + 4] -= dy * c; }
          }
          const x0 = w[at + 1], x1 = (w[at + WALL * 3 + 1] - x0) / WALL;
          for (let k = 1; k < WALL; k++) {
            const o = at + k * 3, r = w[o], out = x0 + x1 * k + BOW[k], x = w[o + 1] < out ? w[o + 1] = out : w[o + 1], t = w[o + 2];
            if (x < lipX && r < lipR) { if (lipR - r < lipX - x || k > 2) w[o] = lipR; else w[o + 1] = lipX; }
            if (cs < 0.05) continue;
            const g0 = clamp((r * sn + t * cs + REACH) * GS, 0, NG - 1.001), g = g0 | 0, f = g0 - g, h = s ? 4 * NG + g : g, y0 = H[h] + (H[h + 1] - H[h]) * f;
            if (y0 < -8) continue;
            const hi = s ? 3 * NG + g : NG + g, y1 = H[hi] + (H[hi + 1] - H[hi]) * f, y = y0 + (y1 > -8 ? clamp((y0 - y1) * wq, -0.6, 0.6) * clamp(x - wide * 2, -0.05, 0.12) : 0);
            const gap = -r * cs + t * sn - y - 0.004 - (k > WALL - 3 ? 0.006 * (k - WALL + 3) : 0);
            if (gap < 0) w[o] += gap / Math.max(0.3, cs);
          }
        }
        for (let k = 1; k < WALL; k++) {
          const f = 0.08 * (1 - 0.6 * pull) * EVEN[k];
          for (let q = 0; q < many; q++) {
            const i = order[q], o = (s * NA + i) * N3 + k * 3, a = (s * NA + (i ? i - 1 : NA - 1)) * N3 + k * 3, b = (s * NA + (i < NA - 1 ? i + 1 : 0)) * N3 + k * 3;
            w[o] += f * (w[a] + w[b] - 2 * w[o]); w[o + 1] += f * (w[a + 1] + w[b + 1] - 2 * w[o + 1]);
          }
        }
      }
    }
  }

  rubs(s, at, sn, cs, lipR, lipX, wide, wq) {
    const { w, H } = this;
    for (let k = 1; k < WALL; k++) {
      const o = at + k * 3, r = w[o], x = w[o + 1], t = w[o + 2];
      if (x < lipX && r < lipR) return true;
      if (cs < 0.05) continue;
      const g0 = clamp((r * sn + t * cs + REACH) * GS, 0, NG - 1.001), g = g0 | 0, f = g0 - g, h = s ? 4 * NG + g : g, y0 = H[h] + (H[h + 1] - H[h]) * f;
      if (y0 < -8) continue;
      const hi = s ? 3 * NG + g : NG + g, y1 = H[hi] + (H[hi + 1] - H[hi]) * f, y = y0 + (y1 > -8 ? clamp((y0 - y1) * wq, -0.6, 0.6) * clamp(x - wide * 2, -0.05, 0.12) : 0);
      if (-r * cs + t * sn - y - 0.004 - (k > WALL - 3 ? 0.006 * (k - WALL + 3) : 0) < -0.001) return true;
    }
    return false;
  }

  write(out, at) {
    const { w, x, nx, ny, side, dip, rest, Rc } = this, N = WALL + 1;
    for (let i = 0; i < NA; i++) {
      let o = at + i * NB * 4;
      const sn = SIN[i], cs = COS[i], n0 = nx[i], n1 = ny[i];
      for (let j = 0; j < NB; j++, o += 4) {
        const wall = j < WALL ? 0 : j >= WALL + BELT ? 1 : -1;
        if (wall >= 0) {
          const p = ((wall * NA + i) * N + (wall ? NB - 1 - j : j)) * 3, r = w[p], t = w[p + 2];
          out[o] = wall ? w[p + 1] : -w[p + 1]; out[o + 1] = -r * cs + t * sn; out[o + 2] = -r * sn - t * cs;
        } else {
          const q = ROW_OF[j - WALL], a = Math.min(NR - 2, q | 0), f = q - a, h = rest[j][0] - Rc - (dip[i * NR + a] * (1 - f) + dip[i * NR + a + 1] * f);
          out[o] = rest[j][1] + side[i]; out[o + 1] = x[2 * i + 1] + n1 * h; out[o + 2] = -x[2 * i] - n0 * h;
        }
        out[o + 3] = 0;
      }
    }
  }
}
