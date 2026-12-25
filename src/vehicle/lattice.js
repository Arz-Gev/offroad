const DIR = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, -1, 0], [1, 0, 1], [1, 0, -1], [0, 1, 1], [0, 1, -1], [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1]];
const ND = DIR.length;
const STIFF = [0.9, 0.9, 0.9, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.3, 0.3, 0.3, 0.3];
const SHORT = 0.012, LONG = 0.03, MIN = 0.32, MAX = 1.35;
const HOLD_GIVE = 0.012;
const STILL = 3e-4, SETTLE = 36;

const inside = (b, x, y, z, m) => Math.abs(x - b[0]) < b[3] + m && Math.abs(y - b[1]) < b[4] + m && Math.abs(z - b[2]) < b[5] + m;

export class Lattice {
  constructor(soft, core, cell = 0.2) {
    const lo = this.lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const b of soft) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b[k] - b[k + 3] - 0.02); hi[k] = Math.max(hi[k], b[k] + b[k + 3] + 0.02); }
    const n = this.n = lo.map((l, k) => Math.max(2, Math.round((hi[k] - l) / cell)));
    const s = this.s = lo.map((l, k) => (hi[k] - l) / n[k]);
    const X = this.X = n[0] + 1, Y = this.Y = n[1] + 1, Z = this.Z = n[2] + 1, N = this.N = X * Y * Z;
    this.off = DIR.map(([a, b, c]) => a + X * (b + Y * c));
    this.v = DIR.map(([a, b, c]) => [a * s[0], b * s[1], c * s[2]]);
    this.len = this.v.map(v => Math.hypot(...v));
    this.on = new Uint8Array(N);
    this.hold = new Float32Array(N);
    this.link = new Uint8Array(N * ND);
    this.d = new Float32Array(N * 3);
    this.o = new Float32Array(N * 3);
    this.rest = new Float32Array(N * ND);
    this.hurt = new Float32Array(N);
    this.awake = new Uint8Array(N);
    this.was = new Float32Array(N * 3);
    this.list = new Int32Array(N); this.mark = new Int32Array(N); this.turn = 0;
    this.live = 0; this.version = 0; this.bent = false;
    for (let c = 0; c < n[2]; c++) for (let b = 0; b < n[1]; b++) for (let a = 0; a < n[0]; a++) {
      const x = lo[0] + (a + 0.5) * s[0], y = lo[1] + (b + 0.5) * s[1], z = lo[2] + (c + 0.5) * s[2];
      if (!soft.some(q => inside(q, x, y, z, 0.03))) continue;
      const i = a + X * (b + Y * c);
      for (let k = 0; k < 8; k++) this.on[i + (k & 1) + X * ((k >> 1 & 1) + Y * (k >> 2))] = 1;
    }
    for (let c = 0; c < Z; c++) for (let b = 0; b < Y; b++) for (let a = 0; a < X; a++) {
      const i = a + X * (b + Y * c), x = lo[0] + a * s[0], y = lo[1] + b * s[1], z = lo[2] + c * s[2];
      if (!this.on[i]) continue;
      this.hold[i] = core.length ? (core.some(q => inside(q, x, y, z, 0.11)) ? 1 : 0) : b === 0 ? 1 : 0;
      for (let k = 0; k < ND; k++) {
        const [p, q, r] = DIR[k], a2 = a + p, b2 = b + q, c2 = c + r;
        if (a2 < 0 || b2 < 0 || c2 < 0 || a2 >= X || b2 >= Y || c2 >= Z) continue;
        if (this.on[i + this.off[k]]) this.link[i * ND + k] = 1;
      }
    }
    this.skirt = [];
    for (let c = 0; c < Z; c++) for (let b = 0; b < Y; b++) for (let a = 0; a < X; a++) {
      const i = a + X * (b + Y * c);
      if (this.on[i]) continue;
      const near = [];
      for (let r = -1; r <= 1; r++) for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
        const a2 = a + p, b2 = b + q, c2 = c + r;
        if (a2 < 0 || b2 < 0 || c2 < 0 || a2 >= X || b2 >= Y || c2 >= Z) continue;
        const j = a2 + X * (b2 + Y * c2);
        if (this.on[j]) near.push(j);
      }
      if (near.length) this.skirt.push([i, near]);
    }
    this.reset();
  }

  reset() {
    this.d.fill(0); this.o.fill(0); this.hurt.fill(0); this.awake.fill(0);
    for (let i = 0; i < this.N; i++) for (let k = 0; k < ND; k++) this.rest[i * ND + k] = this.len[k];
    this.live = 0; this.bent = false; this.version++;
  }

  locate(x, y, z, idx, wgt, at) {
    const { lo, s, n, X, Y } = this, f = [x, y, z].map((p, k) => Math.max(0, Math.min(n[k] - 1e-4, (p - lo[k]) / s[k])));
    const a = Math.floor(f[0]), b = Math.floor(f[1]), c = Math.floor(f[2]), u = f[0] - a, v = f[1] - b, w = f[2] - c;
    let sum = 0;
    for (let k = 0; k < 8; k++) {
      const i = a + (k & 1) + X * (b + (k >> 1 & 1) + Y * (c + (k >> 2)));
      const g = (k & 1 ? u : 1 - u) * (k >> 1 & 1 ? v : 1 - v) * (k >> 2 ? w : 1 - w) * (this.on[i] ? 1 : 0);
      idx[at + k] = i; wgt[at + k] = g; sum += g;
    }
    if (sum > 0) for (let k = 0; k < 8; k++) wgt[at + k] /= sum;
    return sum;
  }

  moved(x, y, z, out) {
    const i = this.oneI ||= new Int32Array(8), w = this.oneW ||= new Float32Array(8), d = this.d;
    out.set(0, 0, 0);
    if (!(this.locate(x, y, z, i, w, 0) > 0)) return out;
    for (let k = 0; k < 8; k++) { const q = i[k] * 3; out.x += d[q] * w[k]; out.y += d[q + 1] * w[k]; out.z += d[q + 2] * w[k]; }
    return out;
  }

  strain(x, y, z) {
    const i = this.oneI ||= new Int32Array(8), w = this.oneW ||= new Float32Array(8);
    if (!(this.locate(x, y, z, i, w, 0) > 0)) return 0;
    let h = 0;
    for (let k = 0; k < 8; k++) h += this.hurt[i[k]] * w[k];
    return h;
  }

  push(idx, wgt, at, nx, ny, nz, amount) {
    let q = 0;
    for (let k = 0; k < 8; k++) q += wgt[at + k] * wgt[at + k];
    if (!(q > 0)) return;
    const d = this.d, g = amount / q;
    for (let k = 0; k < 8; k++) {
      const w = wgt[at + k];
      if (w < 1e-4) continue;
      const i = idx[at + k], o = i * 3, a = g * w;
      d[o] += nx * a; d[o + 1] += ny * a; d[o + 2] += nz * a;
      this.awake[i] = 3;
    }
    this.live = SETTLE; this.bent = true;
  }

  relax(rounds = 1) {
    if (!this.live) return;
    const { d, o, was, rest, link, hold, off, v, len, awake, hurt, list, mark, X, Y, Z, N } = this;
    for (let round = 0; round < rounds; round++) {
      let n = 0;
      const turn = ++this.turn;
      for (let i = 0; i < N; i++) {
        if (!awake[i]) continue;
        const a = i % X, b = (i / X | 0) % Y, c = i / (X * Y) | 0;
        for (let r = c > 0 ? -1 : 0; r <= (c < Z - 1 ? 1 : 0); r++) for (let q = b > 0 ? -1 : 0; q <= (b < Y - 1 ? 1 : 0); q++) for (let p = a > 0 ? -1 : 0; p <= (a < X - 1 ? 1 : 0); p++) {
          const j = i + p + X * (q + Y * r);
          if (mark[j] !== turn) { mark[j] = turn; if (this.on[j]) list[n++] = j; }
        }
      }
      for (let e = 0; e < n; e++) { const i = list[e] * 3; was[i] = d[i]; was[i + 1] = d[i + 1]; was[i + 2] = d[i + 2]; }
      for (let e = 0; e < n; e++) {
        const i = list[e], i3 = i * 3, ik = i * ND, hi = hold[i];
        for (let k = 0; k < ND; k++) {
          if (!link[ik + k]) continue;
          const j = i + off[k], j3 = j * 3, V = v[k], L0 = len[k];
          const x = V[0] + d[j3] - d[i3], y = V[1] + d[j3 + 1] - d[i3 + 1], z = V[2] + d[j3 + 2] - d[i3 + 2];
          const L = Math.sqrt(x * x + y * y + z * z) || 1e-6;
          let R = rest[ik + k], g = L - R;
          if (g < 0) {
            const lim = L0 * SHORT * (k < 3 ? 1 : 2.2);
            if (g < -lim) {
              const to = Math.max(L0 * MIN, L + lim);
              if (to < R) { const lost = (R - to) / L0; hurt[i] += lost * 0.12; hurt[j] += lost * 0.12; R = rest[ik + k] = to; g = L - R; }
            }
          } else {
            const lim = L0 * LONG;
            if (g > lim) { const to = Math.min(L0 * MAX, L - lim); if (to > R) { const lost = (to - R) / L0; hurt[i] += lost * 0.1; hurt[j] += lost * 0.1; R = rest[ik + k] = to; g = L - R; } }
          }
          if (g > -1e-6 && g < 1e-6) continue;
          const wi = hi ? 0.06 : 1, wj = hold[j] ? 0.06 : 1, m = STIFF[k] * g / (L * (wi + wj)), a = m * wi, b = m * wj;
          d[i3] += x * a; d[i3 + 1] += y * a; d[i3 + 2] += z * a;
          d[j3] -= x * b; d[j3 + 1] -= y * b; d[j3 + 2] -= z * b;
        }
        if (hi) {
          const x = d[i3] - o[i3], y = d[i3 + 1] - o[i3 + 1], z = d[i3 + 2] - o[i3 + 2], l = Math.sqrt(x * x + y * y + z * z);
          if (l > HOLD_GIVE) { const f = (l - HOLD_GIVE) / l; o[i3] += x * f; o[i3 + 1] += y * f; o[i3 + 2] += z * f; }
          d[i3] = o[i3] + x * 0.5 * Math.min(1, HOLD_GIVE / Math.max(l, 1e-9)); d[i3 + 1] = o[i3 + 1] + y * 0.5 * Math.min(1, HOLD_GIVE / Math.max(l, 1e-9)); d[i3 + 2] = o[i3 + 2] + z * 0.5 * Math.min(1, HOLD_GIVE / Math.max(l, 1e-9));
        }
      }
      for (let e = 0; e < n; e++) {
        const i = list[e], q = i * 3;
        if (Math.abs(d[q] - was[q]) + Math.abs(d[q + 1] - was[q + 1]) + Math.abs(d[q + 2] - was[q + 2]) > STILL) awake[i] = 3; else if (awake[i]) awake[i]--;
      }
      this.moving = n;
    }
    if (--this.live <= 0) { this.live = 0; awake.fill(0); }
    this.version++;
  }
}
