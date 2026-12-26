const DIR = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, -1, 0], [1, 0, 1], [1, 0, -1], [0, 1, 1], [0, 1, -1], [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1]];
const ND = DIR.length;
const SHARE = [1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.3, 0.3, 0.3, 0.3];
const EASE = 0.008, MIN = 0.3, MAX = 1.25, WORK = 1.6, FAR = 1.15, FAST = 30, SCALE = 8, PULL = 5;
const PARTS = 2, REST = 48, CALM = 72, QUIET = 0.05, CREEP = 0.03, SET = 0.35, GRIP = 0.5, HEFT = 10, FLAT = 0.24, FLOW = 0.03, CALMER = 0.3, GUIDE = 0.3;

const inside = (b, x, y, z, m) => Math.abs(x - b[0]) < b[3] + m && Math.abs(y - b[1]) < b[4] + m && Math.abs(z - b[2]) < b[5] + m;

export class Lattice {
  constructor(soft, stuff, beams = [], cell = 0.2) {
    const lo = this.lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const b of soft) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b[k] - b[k + 3] - 0.02); hi[k] = Math.max(hi[k], b[k] + b[k + 3] + 0.02); }
    const n = this.n = lo.map((l, k) => Math.max(2, Math.round((hi[k] - l) / cell)));
    const s = this.s = lo.map((l, k) => (hi[k] - l) / n[k]);
    const X = this.X = n[0] + 1, Y = this.Y = n[1] + 1, Z = this.Z = n[2] + 1, N = this.N = X * Y * Z;
    this.off = DIR.map(([a, b, c]) => a + X * (b + Y * c));
    this.v = DIR.map(([a, b, c]) => [a * s[0], b * s[1], c * s[2]]);
    this.len = this.v.map(v => Math.hypot(...v));
    this.on = new Uint8Array(N);
    this.im = new Float32Array(N);
    this.d = new Float32Array(N * 3);
    this.u = new Float32Array(N * 3);
    this.was = new Float32Array(N * 3);
    this.act = new Uint8Array(N);
    this.grip = new Float32Array(N);
    this.hurt = new Float32Array(N);
    this.live = 0; this.version = 0; this.bent = false;
    this.pull = new Float64Array(12);
    for (let c = 0; c < n[2]; c++) for (let b = 0; b < n[1]; b++) for (let a = 0; a < n[0]; a++) {
      const x = lo[0] + (a + 0.5) * s[0], y = lo[1] + (b + 0.5) * s[1], z = lo[2] + (c + 0.5) * s[2];
      if (!soft.some(q => inside(q, x, y, z, 0.03))) continue;
      const i = a + X * (b + Y * c);
      for (let k = 0; k < 8; k++) this.on[i + (k & 1) + X * ((k >> 1 & 1) + Y * (k >> 2))] = 1;
    }
    const yields = new Float32Array(N), nodes = [], heavy = [], A = [], B = [], K = [], W = [];
    for (let c = 0; c < Z; c++) for (let b = 0; b < Y; b++) for (let a = 0; a < X; a++) {
      const i = a + X * (b + Y * c);
      if (!this.on[i]) continue;
      const [y, m] = stuff(lo[0] + a * s[0], lo[1] + b * s[1], lo[2] + c * s[2]);
      yields[i] = y; this.im[i] = m > 0 ? 1 / (m * SCALE) : 0; nodes.push(i);
      this.grip[i] = y * GRIP * this.im[i];
      if (m >= HEFT) heavy.push(i);
    }
    this.nodes = Int32Array.from(nodes); this.heavy = Int32Array.from(heavy);
    this.from = new Int32Array(ND + 1);
    for (let k = 0; k < ND; k++) {
      const [p, q, r] = DIR[k];
      this.from[k] = A.length;
      for (const i of nodes) {
        const a = i % X + p, b = (i / X | 0) % Y + q, c = (i / (X * Y) | 0) + r, j = i + this.off[k];
        if (a < 0 || b < 0 || c < 0 || a >= X || b >= Y || c >= Z || !this.on[j] || !(this.im[i] + this.im[j])) continue;
        A.push(i); B.push(j); K.push(k); W.push(Math.sqrt(yields[i] * yields[j]) * SHARE[k]);
      }
    }
    this.from[ND] = A.length;
    this.a = Int32Array.from(A); this.b = Int32Array.from(B); this.y = Float32Array.from(W); this.k = Uint8Array.from(K); this.R = new Float32Array(A.length);
    this.beams = beams.map(({ boxes, hold, slack, rails }) => {
      const ids = nodes.filter(i => this.im[i] && boxes.some(q => { const x = lo[0] + (i % X) * s[0], y = lo[1] + ((i / X | 0) % Y) * s[1], z = lo[2] + (i / (X * Y) | 0) * s[2]; return x > q[0] - 0.06 && x < q[1] + 0.06 && y > q[2] - 0.06 && y < q[3] + 0.06 && z > q[4] - 0.06 && z < q[5] + 0.06; }));
      let cx = 0, cy = 0, cz = 0;
      const r0 = new Float64Array(ids.length * 3);
      ids.forEach((i, k) => { cx += r0[k * 3] = lo[0] + (i % X) * s[0]; cy += r0[k * 3 + 1] = lo[1] + ((i / X | 0) % Y) * s[1]; cz += r0[k * 3 + 2] = lo[2] + (i / (X * Y) | 0) * s[2]; });
      const at = Float64Array.from(r0), n = ids.length;
      ids.forEach((_, k) => { r0[k * 3] -= cx / n; r0[k * 3 + 1] -= cy / n; r0[k * 3 + 2] -= cz / n; });
      return { ids: Int32Array.from(ids), at, r0, r: Float64Array.from(r0), q: [0, 0, 0, 1], y: cy / n, hold, slack, rails };
    }).filter(B => B.ids.length > 5);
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
    this.d.fill(0); this.u.fill(0); this.hurt.fill(0); this.act.fill(0);
    for (let e = 0; e < this.R.length; e++) this.R[e] = this.len[this.k[e]];
    this.live = 0; this.calm = 0; this.bent = false; this.version++;
    for (const B of this.beams) { B.r.set(B.r0); B.q = [0, 0, 0, 1]; }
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

  wake() { this.live = REST; }

  step(h, jobs, n) {
    const { d, u, was, im, act, grip, nodes, heavy, pull, lo, s, X, Y } = this, dt = h / PARTS, damp = Math.exp(-14 * dt), M = nodes.length, dt2 = dt * dt;
    const f = 1 / Math.sqrt(SCALE), ox = pull[9], oy = pull[10], oz = pull[11], ax = pull[0] / SCALE, ay = pull[1] / SCALE, az = pull[2] / SCALE;
    const wx = pull[3] * f, wy = pull[4] * f, wz = pull[5] * f, bx = pull[6] / SCALE, by = pull[7] / SCALE, bz = pull[8] / SCALE, ww = wx * wx + wy * wy + wz * wz;
    let fast = 0, drive = 0;
    for (let q = 0; q < n; q++) {
      const j = jobs[q], D = j.idx, w = j.wgt, at = j.at;
      let p = 0, g = 0;
      for (let k = at; k < at + 8; k++) { const f = w[k]; if (f > 1e-4) { const i = D[k], o = i * 3; act[i] = 1; p += (d[o] * j.x + d[o + 1] * j.y + d[o + 2] * j.z) * f; g += f * f * im[i]; } }
      j.p = p; j.g = g; drive += j.over;
    }
    const jolt = ax * ax + ay * ay + az * az > 170;
    for (let part = 1; part <= PARTS; part++) {
      if (jolt) for (let q = 0; q < heavy.length; q++) {
        const i = heavy[q], o = i * 3, rx = lo[0] + (i % X) * s[0] + d[o] - ox, ry = lo[1] + ((i / X | 0) % Y) * s[1] + d[o + 1] - oy, rz = lo[2] + (i / (X * Y) | 0) * s[2] + d[o + 2] - oz, wr = wx * rx + wy * ry + wz * rz;
        act[i] = 1;
        u[o] += (ax - (by * rz - bz * ry) - (wx * wr - rx * ww)) * dt; u[o + 1] += (ay - (bz * rx - bx * rz) - (wy * wr - ry * ww)) * dt; u[o + 2] += (az - (bx * ry - by * rx) - (wz * wr - rz * ww)) * dt;
      }
      for (let q = 0; q < M; q++) {
        const i = nodes[q], o = i * 3;
        was[o] = d[o]; was[o + 1] = d[o + 1]; was[o + 2] = d[o + 2];
        if (!act[i] || !im[i]) continue;
        d[o] += (u[o] *= damp) * dt; d[o + 1] += (u[o + 1] *= damp) * dt; d[o + 2] += (u[o + 2] *= damp) * dt;
      }
      this.hold(jobs, n, part / PARTS);
      this.links(dt, drive > 0 ? CREEP : SET);
      for (const B of this.beams) this.stiffen(B);
      for (let q = 0; q < M; q++) {
        const i = nodes[q], o = i * 3, x = d[o] - was[o], y = d[o + 1] - was[o + 1], z = d[o + 2] - was[o + 2];
        if (x === 0 && y === 0 && z === 0) continue;
        const l = Math.sqrt(x * x + y * y + z * z), f = grip[i] * dt2 / l;
        if (f >= 1) { d[o] = was[o]; d[o + 1] = was[o + 1]; d[o + 2] = was[o + 2]; } else { d[o] -= x * f; d[o + 1] -= y * f; d[o + 2] -= z * f; }
      }
      this.hold(jobs, n, part / PARTS);
      for (let q = 0; q < M; q++) {
        const i = nodes[q], o = i * 3;
        let x = d[o], y = d[o + 1], z = d[o + 2], vx = x - was[o], vy = y - was[o + 1], vz = z - was[o + 2];
        if (vx === 0 && vy === 0 && vz === 0) { act[i] = 0; u[o] = u[o + 1] = u[o + 2] = 0; continue; }
        const l = x * x + y * y + z * z;
        if (!(l < FAR * FAR)) { if (l > 0 && l < 1e6) { const f = FAR / Math.sqrt(l); x *= f; y *= f; z *= f; } else { x = was[o]; y = was[o + 1]; z = was[o + 2]; } d[o] = x; d[o + 1] = y; d[o + 2] = z; vx = x - was[o]; vy = y - was[o + 1]; vz = z - was[o + 2]; }
        vx /= dt; vy /= dt; vz /= dt;
        const v = vx * vx + vy * vy + vz * vz;
        if (v > FAST * FAST) { const f = FAST / Math.sqrt(v); vx *= f; vy *= f; vz *= f; }
        if (v > fast) fast = v;
        act[i] = 1; u[o] = vx; u[o + 1] = vy; u[o + 2] = vz;
      }
    }
    this.speed = Math.sqrt(fast);
    this.bent = true; this.version++;
    if (drive > 0 || jolt) { this.live = REST; this.calm = 0; } else if (this.speed > QUIET) this.live = Math.max(this.live, 8);
    if (--this.live <= 0 || ++this.calm > CALM) this.sleep();
  }

  hold(jobs, n, t) {
    const { d, im } = this;
    for (let q = 0; q < n; q++) {
      const j = jobs[q], D = j.idx, w = j.wgt, at = j.at;
      if (!(j.g > 0)) continue;
      let p = 0;
      for (let k = at; k < at + 8; k++) { const f = w[k]; if (f > 1e-4) { const o = D[k] * 3; p += (d[o] * j.x + d[o + 1] * j.y + d[o + 2] * j.z) * f; } }
      const need = (j.p + j.over * t - p) / j.g;
      if (need <= 0) continue;
      for (let k = at; k < at + 8; k++) { const f = w[k]; if (f > 1e-4) { const i = D[k], o = i * 3, g = need * f * im[i]; d[o] += j.x * g; d[o + 1] += j.y * g; d[o + 2] += j.z * g; } }
    }
  }

  links(dt, set) {
    const { d, im, act, a, b, y: Y, R, hurt, v, len, from } = this, dt2 = dt * dt;
    for (let k = 0; k < ND; k++) {
      const V = v[k], Vx = V[0], Vy = V[1], Vz = V[2], L0 = len[k], ease = EASE * L0, tight = MIN * L0, wide = MAX * L0, flat = FLAT * L0 * L0, s0 = from[k], n = from[k + 1] - s0;
      for (let q = 0; q < n; q++) {
        const e = s0 + q, i = a[e], j = b[e];
        if (!(act[i] | act[j])) continue;
        const i3 = i * 3, j3 = j * 3, wi = im[i], wj = im[j], w = wi + wj, r = R[e];
        let x = Vx + d[j3] - d[i3], y = Vy + d[j3 + 1] - d[i3 + 1], z = Vz + d[j3 + 2] - d[i3 + 2];
        const p = x * Vx + y * Vy + z * Vz;
        if (p < flat) {
          const f = (flat - p) / (L0 * L0), fi = f * wi / w, fj = f * wj / w;
          d[i3] -= Vx * fi; d[i3 + 1] -= Vy * fi; d[i3 + 2] -= Vz * fi;
          d[j3] += Vx * fj; d[j3 + 1] += Vy * fj; d[j3 + 2] += Vz * fj;
          x += Vx * f; y += Vy * f; z += Vz * f;
        }
        const L = Math.sqrt(x * x + y * y + z * z) || 1e-6, g = L - r;
        if (g < 2e-5 && g > -2e-5) continue;
        const bent = r > L0 ? r - L0 : L0 - r;
        let lim = Y[e] * dt2 * (1 + WORK * bent / L0) * (g > 0 ? PULL : 1);
        if (L < tight * 1.15) lim *= 1 + 24 * Math.min(1, (tight * 1.15 - L) / (0.15 * tight)); else if (L > wide) lim *= 5;
        let m = g / (w + ease / lim);
        if (m > lim) m = lim; else if (m < -lim) m = -lim;
        const f = m / L, fi = f * wi, fj = f * wj;
        d[i3] += x * fi; d[i3 + 1] += y * fi; d[i3 + 2] += z * fi;
        d[j3] -= x * fj; d[j3 + 1] -= y * fj; d[j3 + 2] -= z * fj;
        const l = L - m * w - r;
        if (l < ease && l > -ease) { if (bent > 0.012 * L0) R[e] = r + l * set; continue; }
        if (l > ease) { const to = r + l - ease < wide ? r + l - ease : wide; if (to > r) { R[e] = to; const lost = (to - r) / L0 * 0.1; hurt[i] += lost; hurt[j] += lost; } }
        else if (l < -ease) { const to = r + l + ease > tight ? r + l + ease : tight; if (to < r) { R[e] = to; const lost = (r - to) / L0 * 0.12; hurt[i] += lost; hurt[j] += lost; } }
      }
    }
  }

  stiffen(B) {
    const { d, was, act } = this, { ids, at, r, q, hold, slack } = B, n = ids.length, still = hold * 0.94;
    let busy = false;
    for (let k = 0; k < n; k++) if (act[ids[k]]) { busy = true; break; }
    if (!busy) return;
    let cx = 0, cy = 0, cz = 0, a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0, a6 = 0, a7 = 0, a8 = 0;
    for (let k = 0, o = 0; k < n; k++, o += 3) {
      const i = ids[k] * 3, x = at[o] + d[i], y = at[o + 1] + d[i + 1], z = at[o + 2] + d[i + 2], u = r[o], v = r[o + 1], w = r[o + 2];
      cx += x; cy += y; cz += z; a0 += x * u; a1 += x * v; a2 += x * w; a3 += y * u; a4 += y * v; a5 += y * w; a6 += z * u; a7 += z * v; a8 += z * w;
    }
    cx /= n; cy /= n; cz /= n;
    if (B.rails) cy -= (cy - B.y) * GUIDE;
    let [qx, qy, qz, qw] = q, r0, r1, r2, r3, r4, r5, r6, r7, r8;
    for (let t = 0; ; t++) {
      r0 = 1 - 2 * (qy * qy + qz * qz); r1 = 2 * (qx * qy - qw * qz); r2 = 2 * (qx * qz + qw * qy); r3 = 2 * (qx * qy + qw * qz); r4 = 1 - 2 * (qx * qx + qz * qz); r5 = 2 * (qy * qz - qw * qx); r6 = 2 * (qx * qz - qw * qy); r7 = 2 * (qy * qz + qw * qx); r8 = 1 - 2 * (qx * qx + qy * qy);
      if (t === 2) break;
      const f = 1 / (Math.abs(r0 * a0 + r3 * a3 + r6 * a6 + r1 * a1 + r4 * a4 + r7 * a7 + r2 * a2 + r5 * a5 + r8 * a8) + 1e-9);
      let x = (r3 * a6 - r6 * a3 + r4 * a7 - r7 * a4 + r5 * a8 - r8 * a5) * f, y = (r6 * a0 - r0 * a6 + r7 * a1 - r1 * a7 + r8 * a2 - r2 * a8) * f, z = (r0 * a3 - r3 * a0 + r1 * a4 - r4 * a1 + r2 * a5 - r5 * a2) * f;
      const l = Math.hypot(x, y, z), h = (l > 0.8 ? 0.8 / l : 1) * 0.5; x *= h; y *= h; z *= h;
      const nx = qx + x * qw + y * qz - z * qy, ny = qy + y * qw + z * qx - x * qz, nz = qz + z * qw + x * qy - y * qx, nw = qw - x * qx - y * qy - z * qz, m = 1 / Math.hypot(nx, ny, nz, nw);
      qx = nx * m; qy = ny * m; qz = nz * m; qw = nw * m;
    }
    if (B.rails) { qx *= 1 - GUIDE; const m = 1 / Math.hypot(qx, qy, qz, qw); qx *= m; qy *= m; qz *= m; qw *= m; r0 = 1 - 2 * (qy * qy + qz * qz); r1 = 2 * (qx * qy - qw * qz); r2 = 2 * (qx * qz + qw * qy); r3 = 2 * (qx * qy + qw * qz); r4 = 1 - 2 * (qx * qx + qz * qz); r5 = 2 * (qy * qz - qw * qx); r6 = 2 * (qx * qz - qw * qy); r7 = 2 * (qy * qz + qw * qx); r8 = 1 - 2 * (qx * qx + qy * qy); }
    q[0] = qx; q[1] = qy; q[2] = qz; q[3] = qw;
    for (let k = 0, o = 0; k < n; k++, o += 3) {
      const i = ids[k] * 3, u = r[o], v = r[o + 1], w = r[o + 2], x = cx + r0 * u + r1 * v + r2 * w - at[o] - d[i], y = cy + r3 * u + r4 * v + r5 * w - at[o + 1] - d[i + 1], z = cz + r6 * u + r7 * v + r8 * w - at[o + 2] - d[i + 2], l = Math.sqrt(x * x + y * y + z * z);
      d[i] += x * hold; d[i + 1] += y * hold; d[i + 2] += z * hold;
      was[i] += x * still + (d[i] - was[i] - x * hold) * CALMER; was[i + 1] += y * still + (d[i + 1] - was[i + 1] - y * hold) * CALMER; was[i + 2] += z * still + (d[i + 2] - was[i + 2] - z * hold) * CALMER;
      if (l > slack) { const f = FLOW * (slack / l - 1); r[o] += (r0 * x + r3 * y + r6 * z) * f; r[o + 1] += (r1 * x + r4 * y + r7 * z) * f; r[o + 2] += (r2 * x + r5 * y + r8 * z) * f; }
    }
  }

  sleep() {
    const { d, a, b, k, v, R, len } = this;
    this.live = 0; this.u.fill(0); this.act.fill(0);
    for (let e = 0; e < R.length; e++) {
      const i = a[e] * 3, j = b[e] * 3, V = v[k[e]], L0 = len[k[e]];
      R[e] = Math.max(MIN * L0, Math.min(MAX * L0, Math.hypot(V[0] + d[j] - d[i], V[1] + d[j + 1] - d[i + 1], V[2] + d[j + 2] - d[i + 2])));
    }
  }
}
