import { weld, pieces } from './remesh.js';

export const CAP = 16384, WIDE = 128, HIT = 12;
export const KINDS = {
  sheet: { r: [0.36, 0.18, 0.088], gap: [0.2, 0.1, 0.055], bend: [0.009, 0.0055, 0.0026], most: 60 },
  laminate: { r: [9, 0.088], gap: [9, 0.055], bend: [0.011, 0.0026], most: 240, slip: 0.03 },
  steel: { r: [9, 0.5, 0.26], gap: [9, 0.28, 0.15], bend: [0.045, 0.026, 0.01], most: 240, space: 0.1, slip: 0.12, hold: 0.06 },
  plastic: { r: [9, 0.3], gap: [9, 0.16], bend: [0.05, Infinity], most: 240, space: 0.085, slip: 0.035, hold: 0.02 },
  glass: { r: [9], gap: [9], bend: [Infinity], most: 240, space: 0.12, slip: 0.028, hold: 0.004 },
};
const ROOM = 1400, NIGH = 0.075;
const SPACE = 0.042, NEAR = 0.045, REACH = 0.11, LINED = 0.09, LOOSE = 0.15, SMALL = 0.17, CLUMP = 0.23, LEAST = 4e-6, SPARE = 26, COLS = 17, SLACK = 0.015, WHOLE = 0.4;

class Cells {
  constructor(size) { this.s = 1 / size; this.m = new Map(); }
  key(x, y, z) { return (Math.floor(x * this.s) + 512) + 1024 * ((Math.floor(y * this.s) + 512) + 1024 * (Math.floor(z * this.s) + 512)); }
  add(x, y, z, i) { const k = this.key(x, y, z), l = this.m.get(k); if (l) l.push(i); else this.m.set(k, [i]); }
  near(x, y, z, r, cb) {
    const s = this.s, n = Math.ceil(r * s), a = Math.floor(x * s) + 512, b = Math.floor(y * s) + 512, c = Math.floor(z * s) + 512;
    for (let k = -n; k <= n; k++) for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const l = this.m.get(a + i + 1024 * (b + j + 1024 * (c + k))); if (l) for (const q of l) cb(q); }
  }
}

const noise = (x, y, z) => Math.sin(x * 23.1 + 1.7 * Math.sin(z * 9.7) + 0.6) * Math.sin(z * 19.3 + 1.9 * Math.sin(y * 13.1 + x * 7.3)) * Math.sin(y * 21.7 + 1.3 * Math.sin(x * 11.9 + 2.1)) + 0.5 * Math.sin(x * 47 + z * 31 + 2) * Math.sin(y * 43 - z * 37);

export class Skin {
  constructor(meshes, tents = [], boxes = [], stuff = {}, panes = {}) {
    this.boxes = boxes; this.stuff = stuff; this.panes = panes;
    this.tented = new Set(tents.map(t => t.part));
    this.build(meshes);
    const N = this.N;
    this.pitch(tents);
    this.x = Float32Array.from(this.p); this.t = Float32Array.from(this.p); this.D = new Float32Array(N * 3); this.L = new Float32Array(N * 3);
    this.nor = Float32Array.from(this.n0); this.R = Float32Array.from(this.r0);
    this.on = new Uint8Array(N); this.list = new Int32Array(N); this.nOn = 0;
    this.wear = new Float32Array(N * 3); this.soil = new Float32Array(N); this.plane = new Float32Array(N * 4); this.hit = new Uint8Array(N);
    this.idx = new Int32Array(N * 8); this.wgt = new Float32Array(N * 8);
    this.live = 0; this.bent = false; this.turn = 0;
    this.K = { kick: 0.35, match: 0.92, pull: 0.9, push: 0.7, give: 0.03, flow: 0.12, least: 0.7, most: 1.1, set: 0.4, rest: 2 };
    this.patch();
    this.pix = [new Float32Array(CAP * 4), new Float32Array(CAP * 4), new Float32Array(CAP * 4)];
  }

  build(meshes) {
    const { stuff, panes } = this, GLASS = 100, of = this.of = a => { a = Math.round(a); const g = a >> 5; return panes[g] ? GLASS + g : a % 32; };
    this.kindOf = k => (k >= GLASS ? panes[k - GLASS] : stuff[k] || 'sheet');
    const thin = this.thin = (m, i) => { const k = of(m.part[i]); return k >= GLASS ? panes[k - GLASS] === 'laminate' : m.sheet && !stuff[k]; };
    const sheets = meshes.filter(m => { const n = m.car.length / 3; m.thin = new Uint8Array(n); let any = false; for (let i = 0; i < n; i++) if (thin(m, i)) { m.thin[i] = 1; any = true; } return any; });
    let nv = 0, nt = 0;
    for (const m of sheets) { nv += m.car.length / 3; for (let i = 0; i < m.index.length; i += 3) nt += m.thin[m.index[i]]; }
    const P = new Float32Array(nv * 3), K = new Float32Array(nv * 3), I = new Int32Array(nt * 3), part = new Uint8Array(nv);
    let v0 = 0, t0 = 0;
    for (const m of sheets) {
      m.at = v0;
      P.set(m.car, v0 * 3);
      for (let i = 0; i < m.car.length / 3; i++) { part[v0 + i] = of(m.part[i]); K[(v0 + i) * 3] = m.car[i * 3] + (part[v0 + i] >= 100 ? part[v0 + i] - 68 : part[v0 + i]) * 8; K[(v0 + i) * 3 + 1] = m.car[i * 3 + 1]; K[(v0 + i) * 3 + 2] = m.car[i * 3 + 2]; }
      for (let i = 0; i < m.index.length; i += 3) if (m.thin[m.index[i]]) for (let k = 0; k < 3; k++) I[t0++] = m.index[i + k] + v0;
      v0 += m.car.length / 3;
    }
    const { id, first } = weld(K, nv, 2000), used = new Uint8Array(nv); for (const v of I) used[v] = 1;
    const live = new Uint8Array(first.length); for (let v = 0; v < nv; v++) if (used[v]) live[id[v]] = 1;
    const nW = first.length, W = new Float32Array(nW * 3), wp = new Uint8Array(nW), sum = new Float64Array(nW * 4), F = new Float32Array(nt * 3);
    first.forEach((v, i) => { W[i * 3] = P[v * 3]; W[i * 3 + 1] = P[v * 3 + 1]; W[i * 3 + 2] = P[v * 3 + 2]; wp[i] = part[v]; });
    for (let t = 0; t < nt; t++) {
      const a = id[I[t * 3]] * 3, b = id[I[t * 3 + 1]] * 3, c = id[I[t * 3 + 2]] * 3, ux = W[b] - W[a], uy = W[b + 1] - W[a + 1], uz = W[b + 2] - W[a + 2], vx = W[c] - W[a], vy = W[c + 1] - W[a + 1], vz = W[c + 2] - W[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z);
      F[t * 3] = x; F[t * 3 + 1] = y; F[t * 3 + 2] = z;
      for (const q of [a, b, c]) { const o = q / 3 * 4; sum[o] += x; sum[o + 1] += y; sum[o + 2] += z; sum[o + 3] += l; }
    }
    const sharp = new Float32Array(nW), order = [[], [], []];
    for (let i = 0; i < nW; i++) { const o = i * 4, s = sharp[i] = sum[o + 3] > 0 ? 1 - Math.hypot(sum[o], sum[o + 1], sum[o + 2]) / sum[o + 3] : 1; if (live[i]) order[s > 0.32 ? 0 : s > 0.06 ? 1 : 2].push(i); }

    const cells = new Cells(SPACE), seed = [], S2 = SPACE * SPACE;
    for (const list of order) for (const i of list) {
      if (seed.length >= CAP - ROOM) break;
      const x = W[i * 3], y = W[i * 3 + 1], z = W[i * 3 + 2];
      let free = true;
      cells.near(x, y, z, SPACE, q => { const j = seed[q]; if (free && wp[j] === wp[i] && (W[j * 3] - x) ** 2 + (W[j * 3 + 1] - y) ** 2 + (W[j * 3 + 2] - z) ** 2 < S2) free = false; });
      if (free) { cells.add(x, y, z, seed.length); seed.push(i); }
    }
    const Ns = this.Ns = seed.length, body = this.solids(meshes, Ns), N = this.N = Ns + body.length, p = this.p = new Float32Array(N * 3), sp = this.part = new Uint8Array(N), edge = this.edge = new Float32Array(N);
    body.forEach(([x, y, z, k], i) => { p.set([x, y, z], (Ns + i) * 3); sp[Ns + i] = k; });
    seed.forEach((i, k) => { p[k * 3] = W[i * 3]; p[k * 3 + 1] = W[i * 3 + 1]; p[k * 3 + 2] = W[i * 3 + 2]; sp[k] = wp[i]; });
    const label = new Int32Array(nW).fill(-1);
    for (let i = 0; i < nW; i++) {
      if (!live[i]) continue;
      const x = W[i * 3], y = W[i * 3 + 1], z = W[i * 3 + 2];
      let best = 1e9;
      cells.near(x, y, z, SPACE, q => { if (sp[q] !== wp[i]) return; const d = (p[q * 3] - x) ** 2 + (p[q * 3 + 1] - y) ** 2 + (p[q * 3 + 2] - z) ** 2; if (d < best) { best = d; label[i] = q; } });
      if (label[i] >= 0) edge[label[i]] = Math.max(edge[label[i]], sharp[i]);
    }

    const tris = [], known = new Map(), pair = new Map(), bond = (a, b) => { const k = a < b ? a * CAP + b : b * CAP + a; pair.set(k, (pair.get(k) || 0) + 1); };
    for (let t = 0; t < nt; t++) {
      const a = label[id[I[t * 3]]], b = label[id[I[t * 3 + 1]]], c = label[id[I[t * 3 + 2]]];
      if (a < 0 || b < 0 || c < 0) continue;
      if (a !== b && b !== c && c !== a) {
        const s = [a, b, c].sort((q, w) => q - w), key = s[0] * CAP * CAP + s[1] * CAP + s[2];
        if (known.has(key)) continue;
        known.set(key, 1);
        const A = a * 3, B = b * 3, C = c * 3, ux = p[B] - p[A], uy = p[B + 1] - p[A + 1], uz = p[B + 2] - p[A + 2], vx = p[C] - p[A], vy = p[C + 1] - p[A + 1], vz = p[C + 2] - p[A + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, mz = p[A + 2], out = nx * p[A] + ny * (p[A + 1] - 1.05) * 1.2 + nz * (mz - Math.max(-1.3, Math.min(1.5, mz)));
        if (Math.hypot(nx, ny, nz) < 2e-5) { bond(a, b); bond(b, c); bond(c, a); continue; }
        tris.push(a, out < 0 ? c : b, out < 0 ? b : c);
        bond(a, b); bond(b, c); bond(c, a);
      } else if (a !== b) bond(a, b); else if (b !== c) bond(b, c);
    }
    this.T = Int32Array.from(tris);
    const links = [];
    for (const [k, n] of pair) { const a = Math.floor(k / CAP), b = k % CAP; links.push([a, b]); if (n < 2) { edge[a] = Math.max(edge[a], 0.2); edge[b] = Math.max(edge[b], 0.2); } }
    for (let i = 0; i < Ns; i++) cells.near(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], SPACE * 1.25, q => {
      if (q <= i || sp[q] !== sp[i] || pair.has(i * CAP + q)) return;
      const d = Math.hypot(p[q * 3] - p[i * 3], p[q * 3 + 1] - p[i * 3 + 1], p[q * 3 + 2] - p[i * 3 + 2]);
      if (d < SPACE * 1.25) { pair.set(i * CAP + q, 1); links.push([i, q]); }
    });
    links.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const E = this.E = links.length;
    this.a = Int32Array.from(links, l => l[0]); this.b = Int32Array.from(links, l => l[1]);
    this.r0 = Float32Array.from(links, ([a, b]) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]));
    const deg = new Int32Array(N + 1);
    for (const [a, b] of links) { deg[a + 1]++; deg[b + 1]++; }
    for (let i = 0; i < N; i++) deg[i + 1] += deg[i];
    const fill = deg.slice(), nb = this.nb = new Int32Array(E * 2);
    for (const [a, b] of links) { nb[fill[a]++] = b; nb[fill[b]++] = a; }
    this.deg = deg;
    this.n0 = new Float32Array(N * 3); this.normals(p, this.n0, null);
    const n0 = this.n0, cr = this.cr = new Float32Array(N), ref = this.ref = new Int32Array(N).fill(-1);
    for (let i = 0; i < N; i++) {
      const o = i * 3, s = deg[i], e = deg[i + 1];
      let x = 0, y = 0, z = 0, best = 0;
      for (let k = s; k < e; k++) {
        const j = nb[k] * 3, dx = p[j] - p[o], dy = p[j + 1] - p[o + 1], dz = p[j + 2] - p[o + 2], q = dx * n0[o] + dy * n0[o + 1] + dz * n0[o + 2], flat = Math.hypot(dx - q * n0[o], dy - q * n0[o + 1], dz - q * n0[o + 2]);
        x -= dx; y -= dy; z -= dz;
        if (flat > best) { best = flat; ref[i] = nb[k]; }
      }
      cr[i] = e > s ? (x * n0[o] + y * n0[o + 1] + z * n0[o + 2]) / (e - s) : 0;
    }
    this.seedOf = { cells };
    this.embed(meshes, id, label);
    this.seedOf = null;
  }

  embed(meshes, id, label) {
    const { p, Ns: N, T, part, boxes, of, stuff, panes } = this, cells = this.seedOf.cells, far = new Cells(0.13), own = Array.from({ length: N }, () => []);
    for (let i = 0; i < N; i++) far.add(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], i);
    const lined = (x, y, z) => { let s = 0; for (const b of boxes) s = Math.max(s, Math.min(1, 1 - Math.max(b[0] - x, x - b[1], b[2] - y, y - b[3], b[4] - z, z - b[5]) / 0.05)); return s; };
    for (let t = 0; t < T.length; t += 3) for (let k = 0; k < 3; k++) own[T[t + k]].push(t);
    const q = [0, 0, 0, 0, 0];
    const onto = (x, y, z, l) => {
      const o = l * 3;
      q[0] = q[1] = q[2] = l; q[3] = 1; q[4] = 0;
      if ((x - p[o]) ** 2 + (y - p[o + 1]) ** 2 + (z - p[o + 2]) ** 2 < 2.5e-7) return;
      let best = Infinity;
      for (const t of own[l]) {
        const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], wx = x - p[a], wy = y - p[a + 1], wz = z - p[a + 2];
        const uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz, wu = wx * ux + wy * uy + wz * uz, wv = wx * vx + wy * vy + wz * vz, d = uu * vv - uv * uv;
        if (!(d > 1e-12)) continue;
        let g = (vv * wu - uv * wv) / d, h = (uu * wv - uv * wu) / d;
        g = Math.max(0, Math.min(1, g)); h = Math.max(0, Math.min(1, h)); if (g + h > 1) { const s = g + h; g /= s; h /= s; }
        const e = (wx - ux * g - vx * h) ** 2 + (wy - uy * g - vy * h) ** 2 + (wz - uz * g - vz * h) ** 2;
        if (e < best) { best = e; q[0] = T[t]; q[1] = T[t + 1]; q[2] = T[t + 2]; q[3] = 1 - g - h; q[4] = g; }
      }
    };
    const put = (A, i, f) => {
      const u = Math.max(0, Math.min(63, Math.round(f * 63)));
      let a = Math.round(q[3] * 255), b = Math.min(255 - a, Math.round(q[4] * 255));
      if (!(a + b)) { q[0] = q[2]; a = 255; }
      A[i * 4] = q[0] | (u & 3) << 14; A[i * 4 + 1] = q[1] | (u >> 2 & 3) << 14; A[i * 4 + 2] = q[2] | (u >> 4 & 3) << 14;
      A[i * 4 + 3] = a | b << 8;
    };
    const todo = new Map(), clumps = new Map();
    for (const m of meshes) {
      if (m.sheet && m.thin.every(q => q)) continue;
      const n = m.car.length / 3, C = m.car;
      const w = weld(C, n, 2000), nV = w.first.length, tv = new Int32Array(m.index.length);
      for (let i = 0; i < tv.length; i++) tv[i] = w.id[m.index[i]];
      const find = pieces(tv, tv.length / 3, nV), box = new Map();
      for (let i = 0; i < nV; i++) { const r = find(i), o = w.first[i] * 3; let b = box.get(r); if (!b) box.set(r, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity, 0, null]); for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], C[o + k]); b[k + 3] = Math.max(b[k + 3], C[o + k]); } }
      todo.set(m, { w, find, box });
      if (this.groups.size) for (let i = 0; i < n; i++) {
        const k = of(m.part[i]);
        if (m.thin[i] || !this.groups.has(k)) continue;
        const b = box.get(find(w.id[i]));
        if (b[8]) continue;
        b[8] = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
        if (Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) < CLUMP) { const l = clumps.get(k); if (l) l.push(b); else clumps.set(k, [b]); }
      }
    }
    for (const l of clumps.values()) {
      const span = b => Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]), sets = [];
      l.sort((a, b) => span(b) - span(a));
      for (const b of l) {
        let to = null;
        for (const c of sets) {
          let ok = true;
          for (let k = 0; k < 3 && ok; k++) ok = b[k] < c[k + 3] + 0.005 && b[k + 3] > c[k] - 0.005 && Math.max(b[k + 3], c[k + 3]) - Math.min(b[k], c[k]) < CLUMP + 0.02;
          if (ok) { to = c; break; }
        }
        if (!to) { sets.push([...b.slice(0, 6), b[8]]); continue; }
        for (let k = 0; k < 3; k++) { to[k] = Math.min(to[k], b[k]); to[k + 3] = Math.max(to[k + 3], b[k + 3]); }
        b[8] = to[6];
      }
    }
    for (const m of meshes) {
      const n = m.car.length / 3, A = m.skin = new Uint16Array(n * 4), C = m.car;
      if (m.at !== undefined) for (let i = 0; i < n; i++) if (m.thin[i]) { const l = label[id[m.at + i]]; if (l >= 0) { onto(C[i * 3], C[i * 3 + 1], C[i * 3 + 2], l); put(A, i, 1); } }
      if (m.sheet && m.thin.every(q => q)) continue;
      const { w, find, box } = todo.get(m);
      const close = (x, y, z, at, r) => { let best = r * r, l = -1; (r > 0.13 ? far : cells).near(x, y, z, r, k => { if (part[k] !== at) return; const d = (p[k * 3] - x) ** 2 + (p[k * 3 + 1] - y) ** 2 + (p[k * 3 + 2] - z) ** 2; if (d < best) { best = d; l = k; } }); return [l, Math.sqrt(best)]; };
      const fade = (d, s) => 1 - Math.max(0, Math.min(1, (d - NEAR - s * LINED) / (REACH - NEAR + s * (LOOSE - LINED)))), seen = new Map();
      for (let i = 0; i < n; i++) {
        if (m.thin[i]) continue;
        const b = box.get(find(w.id[i])), size = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]), own = of(m.part[i]), G = this.groups.get(own);
        if (G) { this.stick(G, C, i, b, size, A, m); continue; }
        const at = Math.round(m.part[i]) % 32, all = this.tented.has(at);
        const slim = Math.min(b[3] - b[0], b[4] - b[1], b[5] - b[2]) < 0.012 && size > 0.03;
        if (size < SMALL && !(all && slim)) {
          if (!b[7]) { const x = (b[0] + b[3]) / 2, y = (b[1] + b[4]) / 2, z = (b[2] + b[5]) / 2, half = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2, s = m.clear ? 0 : lined(x, y, z), [l, d] = close(x, y, z, at, all ? WHOLE : REACH + s * LOOSE + half * 0.7); b[7] = [l, l < 0 ? 0 : all ? 1 : fade(d - half * 0.7, s)]; }
          if (b[7][0] >= 0) { q[0] = q[1] = q[2] = b[7][0]; q[3] = 1; q[4] = 0; put(A, i, b[7][1]); }
          continue;
        }
        const was = seen.get(w.id[i]);
        if (was !== undefined && was[0] === at) { for (let k = 0; k < 4; k++) A[i * 4 + k] = A[was[1] * 4 + k]; continue; }
        seen.set(w.id[i], [at, i]);
        const x = C[i * 3], y = C[i * 3 + 1], z = C[i * 3 + 2], s = m.clear ? 0 : lined(x, y, z), [l, d] = close(x, y, z, at, all ? WHOLE : REACH + s * LOOSE);
        if (l >= 0) { onto(x, y, z, l); put(A, i, all ? 1 : fade(d, s)); }
      }
    }
  }

  solids(meshes, Ns) {
    const { of, stuff, panes } = this, sets = new Map(), out = [];
    for (const m of meshes) {
      const n = m.car.length / 3;
      m.thin ||= new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const k = of(m.part[i]);
        if (m.thin[i] || !(k >= 100 ? panes[k - 100] : stuff[k])) continue;
        let g = sets.get(k); if (!g) sets.set(k, g = { cells: new Cells(KINDS[this.kindOf(k)].space), at: [], all: [], host: Math.round(m.part[i]) % 32 });
        const x = m.car[i * 3], y = m.car[i * 3 + 1], z = m.car[i * 3 + 2], s = KINDS[this.kindOf(k)].space;
        let free = true;
        g.cells.near(x, y, z, s, q => { const o = g.at[q]; if (free && (o[0] - x) ** 2 + (o[1] - y) ** 2 + (o[2] - z) ** 2 < s * s) free = false; });
        if (free) { g.cells.add(x, y, z, g.at.length); g.at.push([x, y, z, k]); }
        if (k >= 100) g.all.push([x, y, z]);
      }
    }
    this.groups = new Map();
    for (const [k, g] of sets) {
      const room = CAP - 1 - Ns - out.length;
      if (room < 8) break;
      const at = g.at.length > room ? g.at.slice(0, room) : g.at;
      this.groups.set(k, { k, kind: this.kindOf(k), host: k >= 100 ? g.host : -1, all: g.all, a: Ns + out.length, n: at.length, at, bonds: 0, off: 0, slack: 0 });
      out.push(...at);
    }
    return out;
  }

  stick(G, C, i, b, size, A, m) {
    if (G.kind === 'glass') (m.rim ||= new Uint8Array(m.car.length / 3).fill(255))[i] = Math.round(Math.min(1, this.rim(G, C[i * 3], C[i * 3 + 1], C[i * 3 + 2]) / 0.16) * 255);
    const small = size < CLUMP, [x, y, z] = small ? b[8] : [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]];
    let a = -1, c = -1, e = -1, da = 1e9, dc = 1e9, de = 1e9;
    for (let k = 0; k < G.n; k++) {
      const o = G.at[k], d = (o[0] - x) ** 2 + (o[1] - y) ** 2 + (o[2] - z) ** 2;
      if (d < da) { e = c; de = dc; c = a; dc = da; a = k; da = d; } else if (d < dc) { e = c; de = dc; c = k; dc = d; } else if (d < de) { e = k; de = d; }
    }
    if (small || c < 0) { c = e = a; dc = de = 1e9; } else if (e < 0) { e = a; de = 1e9; }
    const wa = 1 / (da + 1e-6), wc = 1 / (dc + 1e-6), we = 1 / (de + 1e-6), w = wa + wc + we, u = Math.round(wa / w * 255), v = Math.min(255 - u, Math.round(wc / w * 255));
    A[i * 4] = G.a + a | 3 << 14; A[i * 4 + 1] = G.a + c | 3 << 14; A[i * 4 + 2] = G.a + e | 3 << 14; A[i * 4 + 3] = u | v << 8;
  }

  rim(G, x, y, z) {
    if (!G.hull) {
      const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (const o of G.all) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], o[k]); hi[k] = Math.max(hi[k], o[k]); }
      const thin = [0, 1, 2].sort((a, b) => hi[a] - lo[a] - hi[b] + lo[b])[0], [u, v] = [0, 1, 2].filter(k => k !== thin);
      const pts = G.all.map(o => [o[u], o[v]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), half = l => { const h = []; for (const q of l) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
      const h = [...half(pts), ...half(pts.reverse())];
      G.hull = { u, v, e: h.map((a, i) => { const b = h[(i + 1) % h.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [a[0], a[1], -(b[1] - a[1]) / l, (b[0] - a[0]) / l]; }) };
    }
    const { u, v, e } = G.hull, q = [x, y, z];
    let d = 1;
    for (const [a, b, nx, ny] of e) d = Math.min(d, (q[u] - a) * nx + (q[v] - b) * ny);
    return Math.max(0, d);
  }

  patch() {
    const { N, Ns, p, part, nb, deg, groups } = this, start = [0], mem = [], lvl = [], lim = [], end = [], sets = new Map(), seen = new Int32Array(N).fill(-1), queue = new Int32Array(N);
    for (let i = 0; i < Ns; i++) { const k = part[i]; let l = sets.get(k); if (!l) sets.set(k, l = []); l.push(i); }
    for (const G of groups.values()) sets.set(G.k, Array.from({ length: G.n }, (_, i) => G.a + i));
    const rnd = i => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
    const close = (ids, kind, l, id) => {
      const n = ids.length, most = kind.most, keep = n > most ? most / n : 1, from = mem.length;
      for (let q = 0; q < n; q++) if (keep === 1 || q === 0 || rnd(ids[q] + start.length * 7.31) < keep) mem.push(ids[q]);
      if (mem.length - from < 4) { mem.length = from; return; }
      lvl.push(l); lim.push(kind.bend[l] * (0.75 + 0.5 * rnd(id * 3.7 + l))); end.push(l === kind.r.length - 1 ? 1 : 0); start.push(mem.length);
    };
    const range = new Map();
    for (const [k, ids] of sets) {
      const kind = KINDS[this.kindOf(k)], solid = groups.has(k), p0 = lvl.length;
      kind.r.forEach((r, l) => {
        if (r > 5) { close(ids, kind, l, k); return; }
        const cells = new Cells(kind.gap[l]), g2 = kind.gap[l] ** 2, r2 = r * r;
        for (const i of ids) {
          const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
          let free = true;
          cells.near(x, y, z, kind.gap[l], q => { if (free && (p[q * 3] - x) ** 2 + (p[q * 3 + 1] - y) ** 2 + (p[q * 3 + 2] - z) ** 2 < g2) free = false; });
          if (!free) continue;
          cells.add(x, y, z, i);
          const got = [i], mark = i + N * l;
          if (solid) { for (const j of ids) if (j !== i && (p[j * 3] - x) ** 2 + (p[j * 3 + 1] - y) ** 2 + (p[j * 3 + 2] - z) ** 2 < r2) got.push(j); } else {
            let a = 0, b = 1; queue[0] = i; seen[i] = mark;
            while (a < b) { const j = queue[a++]; for (let e = deg[j]; e < deg[j + 1]; e++) { const o = nb[e]; if (seen[o] === mark) continue; seen[o] = mark; if ((p[o * 3] - x) ** 2 + (p[o * 3 + 1] - y) ** 2 + (p[o * 3 + 2] - z) ** 2 < r2) { queue[b++] = o; got.push(o); } } }
          }
          close(got, kind, l, i);
        }
      });
      range.set(k, [p0, lvl.length]);
    }
    const M = mem.length, n = this.nP = lvl.length;
    this.ps = Int32Array.from(start); this.pm = Int32Array.from(mem); this.pl = Uint8Array.from(lvl); this.py = Float32Array.from(lim); this.pe = Uint8Array.from(end);
    this.pr0 = new Float32Array(M * 3); this.pq = new Float32Array(n * 4); this.dead = new Uint8Array(n); this.busyP = new Int32Array(n); this.nBusy = 0; this.res = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const s = start[k], e = start[k + 1];
      let x = 0, y = 0, z = 0;
      for (let q = s; q < e; q++) { const o = mem[q] * 3; x += p[o]; y += p[o + 1]; z += p[o + 2]; }
      x /= e - s; y /= e - s; z /= e - s;
      for (let q = s; q < e; q++) { const o = mem[q] * 3; this.pr0[q * 3] = p[o] - x; this.pr0[q * 3 + 1] = p[o + 1] - y; this.pr0[q * 3 + 2] = p[o + 2] - z; }
      this.pq[k * 4 + 3] = 1;
    }
    this.pr = Float32Array.from(this.pr0);
    this.acc = new Float32Array(N * 3); this.cnt = new Float32Array(N); this.nq = new Float32Array(N * 4); this.cool = new Int32Array(N * 3);
    const near = new Cells(NIGH), bonds = [];
    for (let i = 0; i < Ns; i++) if (part[i] < 100) near.add(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], i);
    const tie = (i, at) => { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2]; let best = NIGH * NIGH, f = -1; near.near(x, y, z, NIGH, j => { if (at >= 0 && part[j] !== at) return; const d = (p[j * 3] - x) ** 2 + (p[j * 3 + 1] - y) ** 2 + (p[j * 3 + 2] - z) ** 2; if (d < best) { best = d; f = j; } }); return f; };
    this.lam = [...sets.keys()].filter(k => k >= 100 && !groups.has(k)).map(k => ({ k, kind: 'laminate', host: 0, bonds: 0, off: 0, slack: 0 }));
    for (const G of [...groups.values(), ...this.lam]) {
      G.b0 = bonds.length;
      for (const i of sets.get(G.k)) { const f = tie(i, G.host); if (f >= 0) bonds.push([i, f]); }
      G.bonds = bonds.length - G.b0; G.slip = KINDS[G.kind].slip; G.ids = Int32Array.from(sets.get(G.k)); [G.p0, G.p1] = range.get(G.k); G.act = false;
    }
    this.bi = Int32Array.from(bonds, b => b[0]); this.bf = Int32Array.from(bonds, b => b[1]); this.cutB = new Uint8Array(bonds.length);
    this.all = [...groups.values(), ...this.lam];
    this.keep = new Uint8Array(n); for (const G of this.all) this.keep[G.p0] = 1;
  }

  pitch(tents) {
    const { p, N, part } = this;
    this.tents = tents.flatMap(({ part: at, y0, z0, y1, z1, zf }) => {
      const ids = [];
      let x0 = Infinity, x1 = -Infinity, low = z1;
      for (let i = 0; i < N; i++) if (part[i] === at) { ids.push(i); x0 = Math.min(x0, p[i * 3]); x1 = Math.max(x1, p[i * 3]); low = Math.min(low, p[i * 3 + 2]); }
      if (ids.length < 20) return [];
      y1 += (y1 - y0) / (z1 - z0) * (low - z1); z1 = low;
      const len = Math.hypot(y1 - y0, z1 - z0), dy = (y1 - y0) / len, dz = (z1 - z0) / len, n = ids.length, s = new Float32Array(n), off = new Float32Array(n), col = new Float32Array(n), near = (zf - z0) / dz;
      ids.forEach((i, k) => { const y = p[i * 3 + 1] - y0, z = p[i * 3 + 2] - z0; s[k] = Math.max(0, Math.min(len, y * dy + z * dz)); off[k] = -y * dz + z * dy; col[k] = Math.min(COLS - 1.001, (p[i * 3] - x0) / (x1 - x0) * (COLS - 1)); });
      return [{ ids: Int32Array.from(ids), s, off, col, len, near, x0, x1, y0, z0, y1, z1, idx: new Int32Array(COLS * 16), wgt: new Float32Array(COLS * 16), C: new Float32Array(COLS * 6), to: new Float32Array(n * 3), up: false }];
    });
    this.tentOf = new Int32Array(N).fill(-1);
    this.tents.forEach((T, q) => T.ids.forEach((i, k) => { this.tentOf[i] = q * CAP + k; }));
  }

  raise(d) {
    for (const T of this.tents) {
      const { C, idx, wgt, ids, s, off, col, len, near, y0, z0, y1, z1, to } = T;
      let most = 0, mean = 0;
      for (let k = 0; k < COLS * 2; k++) { let a = 0, b = 0, c = 0; for (let q = k * 8; q < k * 8 + 8; q++) { const j = idx[q] * 3, w = wgt[q]; a += d[j] * w; b += d[j + 1] * w; c += d[j + 2] * w; } C[k * 3] = a; C[k * 3 + 1] = b; C[k * 3 + 2] = c; }
      const chord = new Float32Array(COLS);
      for (let k = 0; k < COLS; k++) { const h = k * 3, f = (k + COLS) * 3; chord[k] = Math.hypot(y1 + C[f + 1] - y0 - C[h + 1], z1 + C[f + 2] - z0 - C[h + 2]); most = Math.max(most, len - chord[k]); mean += chord[k] / COLS; }
      T.up = most > SLACK;
      if (!T.up) continue;
      const first = near, last = len - near;
      for (let k = 0; k < ids.length; k++) {
        const u = Math.floor(col[k]), v = col[k] - u, h = u * 3, f = (u + COLS) * 3, mix = (o, q) => C[o + q] * (1 - v) + C[o + 3 + q] * v;
        const hy = y0 + mix(h, 1), hz = z0 + mix(h, 2), fy = y1 + mix(f, 1), fz = z1 + mix(f, 2), cy = fy - hy, cz = fz - hz, c = Math.hypot(cy, cz) || 1e-3, ey = cy / c, ez = cz / c;
        const real = Math.min(len, (chord[u] * (1 - v) + chord[u + 1] * v) * 0.6 + mean * 0.4 + SLACK), a = Math.max(-first, Math.min(first, (first * first - last * last + real * real) / (2 * real))), rise = Math.sqrt(Math.max(0, first * first - a * a));
        const ay = hy + ey * a * c / real - ez * rise, az = hz + ez * a * c / real + ey * rise, back = s[k] <= first, by = back ? hy : ay, bz = back ? hz : az, gy = back ? ay - hy : fy - ay, gz = back ? az - hz : fz - az, g = Math.hypot(gy, gz) || 1e-3, t = back ? s[k] / first : (s[k] - first) / last;
        to[k * 3] = mix(h, 0) * (1 - s[k] / len) + mix(f, 0) * s[k] / len;
        to[k * 3 + 1] = by + gy * t - gz / g * off[k]; to[k * 3 + 2] = bz + gz * t + gy / g * off[k];
      }
    }
  }

  normals(x, out, mark) {
    const T = this.T, N = this.N;
    if (!mark) out.fill(0); else for (let q = 0; q < this.nOn; q++) { const o = this.list[q] * 3; out[o] = out[o + 1] = out[o + 2] = 0; }
    for (let t = 0; t < T.length; t += 3) {
      const i = T[t], j = T[t + 1], k = T[t + 2];
      if (mark && !(mark[i] | mark[j] | mark[k])) continue;
      const a = i * 3, b = j * 3, c = k * 3, ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2], vx = x[c] - x[a], vy = x[c + 1] - x[a + 1], vz = x[c + 2] - x[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (!mark || mark[i]) { out[a] += nx; out[a + 1] += ny; out[a + 2] += nz; }
      if (!mark || mark[j]) { out[b] += nx; out[b + 1] += ny; out[b + 2] += nz; }
      if (!mark || mark[k]) { out[c] += nx; out[c + 1] += ny; out[c + 2] += nz; }
    }
    const one = o => { const l = Math.sqrt(out[o] * out[o] + out[o + 1] * out[o + 1] + out[o + 2] * out[o + 2]); if (l > 1e-12) { out[o] /= l; out[o + 1] /= l; out[o + 2] /= l; } else if (this.n0 && out !== this.n0) { out[o] = this.n0[o]; out[o + 1] = this.n0[o + 1]; out[o + 2] = this.n0[o + 2]; } else out[o + 1] = 1; };
    if (!mark) for (let i = 0; i < N; i++) one(i * 3); else for (let q = 0; q < this.nOn; q++) one(this.list[q] * 3);
  }

  seat({ lo, s, n, X, Y }) {
    this.pin(this.p, this.N, this.idx, this.wgt, lo, s, n, X, Y);
    for (const T of this.tents) {
      const q = new Float32Array(COLS * 6);
      for (let k = 0; k < COLS; k++) { const x = T.x0 + (T.x1 - T.x0) * k / (COLS - 1); q.set([x, T.y0, T.z0], k * 3); q.set([x, T.y1 - 0.03, T.z1 + 0.02], (k + COLS) * 3); }
      this.pin(q, COLS * 2, T.idx, T.wgt, lo, s, n, X, Y);
    }
  }

  pin(p, N, idx, wgt, lo, s, n, X, Y) {
    for (let i = 0; i < N; i++) {
      const f = [0, 1, 2].map(k => Math.max(0, Math.min(n[k] - 1e-4, (p[i * 3 + k] - lo[k]) / s[k]))), a = Math.floor(f[0]), b = Math.floor(f[1]), c = Math.floor(f[2]), u = f[0] - a, v = f[1] - b, w = f[2] - c;
      for (let k = 0; k < 8; k++) { idx[i * 8 + k] = a + (k & 1) + X * (b + (k >> 1 & 1) + Y * (c + (k >> 2))); wgt[i * 8 + k] = (k & 1 ? u : 1 - u) * (k >> 1 & 1 ? v : 1 - v) * (k >> 2 ? w : 1 - w); }
    }
  }

  wake(d) {
    const { N, p, x, t, D, L, idx, wgt, on, nb, deg, tents, tentOf } = this;
    let moved = false;
    this.raise(d);
    for (let i = 0; i < N; i++) {
      let a = 0, b = 0, c = 0;
      for (let k = i * 8, e = k + 8; k < e; k++) { const w = wgt[k]; if (w > 0) { const j = idx[k] * 3; a += d[j] * w; b += d[j + 1] * w; c += d[j + 2] * w; } }
      const o = i * 3, q = tentOf[i];
      L[o] = a; L[o + 1] = b; L[o + 2] = c;
      if (q >= 0) { const T = tents[Math.floor(q / CAP)], k = q % CAP * 3; if (T.up) { a = T.to[k]; b = T.to[k + 1] - p[o + 1]; c = T.to[k + 2] - p[o + 2]; } }
      const da = a - D[o], db = b - D[o + 1], dc = c - D[o + 2];
      if (da * da + db * db + dc * dc < 1e-10) continue;
      D[o] = a; D[o + 1] = b; D[o + 2] = c; t[o] = p[o] + a; t[o + 1] = p[o + 1] + b; t[o + 2] = p[o + 2] + c;
      x[o] += da; x[o + 1] += db; x[o + 2] += dc;
      moved = true;
      if (a * a + b * b + c * c > LEAST) on[i] |= 2;
    }
    if (!moved) return false;
    for (let ring = 0; ring < 2; ring++) {
      for (let i = 0; i < N; i++) if (on[i] & 2) for (let k = deg[i]; k < deg[i + 1]; k++) on[nb[k]] |= 4;
      for (let i = 0; i < N; i++) if (on[i] & 4) on[i] |= 2;
    }
    for (const G of this.all) {
      if (!G.act) { for (const i of G.ids) if (on[i]) { G.act = true; break; } }
      if (!G.act) for (let b = G.b0; b < G.b0 + G.bonds; b++) if (on[this.bf[b]]) { G.act = true; break; }
      if (G.act) for (const i of G.ids) on[i] = 1;
    }
    let n = 0;
    for (let i = 0; i < N; i++) if (on[i]) { on[i] = 1; this.list[n++] = i; }
    if (n !== this.nOn) {
      const { ps, pm, nP, busyP } = this;
      let m = 0;
      for (let k = 0; k < nP; k++) for (let q = ps[k]; q < ps[k + 1]; q++) if (on[pm[q]]) { busyP[m++] = k; break; }
      this.nBusy = m;
    }
    this.nOn = n; this.bent = true;
    if (!this.hold) {
      const hold = this.hold = new Float32Array(N), far = this.far = new Float32Array(N), seed = this.seed = new Float32Array(N);
      for (let i = 0; i < this.Ns; i++) { const e = this.edge[i], k = e > 0.19 ? 2 : e > 0.06 ? 1 : 0; hold[i] = [0.006, 0.014, 0.03][k]; far[i] = [0.11, 0.075, 0.05][k] * (this.tentOf[i] >= 0 ? 1.8 : 1); seed[i] = noise(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); }
      for (const G of this.all) for (const i of G.ids) { hold[i] = G.kind === 'laminate' ? 0.003 : G.bonds > 3 ? KINDS[G.kind].hold * 0.2 : KINDS[G.kind].hold; far[i] = 0.35; seed[i] = 0; }
    }
    return true;
  }

  touch(hits, n) {
    const { list, nOn, x, plane, hit } = this, near = new Cells(0.13);
    for (let q = 0; q < this.nOn; q++) hit[list[q]] = 0;
    for (let k = 0; k < n; k++) near.add(hits[k * HIT], hits[k * HIT + 1], hits[k * HIT + 2], k);
    if (n) for (let q = 0; q < nOn; q++) {
      const i = list[q], a = x[i * 3], b = x[i * 3 + 1], c = x[i * 3 + 2];
      let best = 0.0169, k = -1;
      near.near(a, b, c, 0.13, j => { const o = j * HIT, d = (hits[o] - a) ** 2 + (hits[o + 1] - b) ** 2 + (hits[o + 2] - c) ** 2; if (d < best) { best = d; k = j; } });
      if (k < 0) continue;
      const o = k * HIT, nx = hits[o + 3], ny = hits[o + 4], nz = hits[o + 5], dx = a - hits[o], dy = b - hits[o + 1], dz = c - hits[o + 2], s = dx * nx + dy * ny + dz * nz, side = Math.max(0, best - s * s);
      plane[i * 4] = nx; plane[i * 4 + 1] = ny; plane[i * 4 + 2] = nz; plane[i * 4 + 3] = hits[o] * nx + hits[o + 1] * ny + hits[o + 2] * nz - side * hits[o + 6] * 0.5;
      hit[i] = 1;
      if (s < 0.012) this.rub(i, hits, o, 1);
    }
  }

  match(last) {
    const { x, pr, ps, pm, py, pe, pq, keep, dead, acc, cnt, list, nOn, busyP, nBusy, res, K } = this;
    for (let q = 0; q < nOn; q++) { const i = list[q], o = i * 3; acc[o] = acc[o + 1] = acc[o + 2] = cnt[i] = 0; }
    for (let b = 0; b < nBusy; b++) {
      const k = busyP[b], s = ps[k], e = ps[k + 1], n = e - s, dud = dead[k];
      if (dud && !keep[k]) continue;
      let cx = 0, cy = 0, cz = 0, a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0, a6 = 0, a7 = 0, a8 = 0;
      for (let q = s; q < e; q++) {
        const o = pm[q] * 3, r = q * 3, X = x[o], Y = x[o + 1], Z = x[o + 2], u = pr[r], v = pr[r + 1], w = pr[r + 2];
        cx += X; cy += Y; cz += Z;
        a0 += X * u; a1 += X * v; a2 += X * w; a3 += Y * u; a4 += Y * v; a5 += Y * w; a6 += Z * u; a7 += Z * v; a8 += Z * w;
      }
      cx /= n; cy /= n; cz /= n;
      const Q = k * 4;
      let qx = pq[Q], qy = pq[Q + 1], qz = pq[Q + 2], qw = pq[Q + 3], r0, r1, r2, r3, r4, r5, r6, r7, r8;
      for (let t = 0; ; t++) {
        const xx = qx * qx, yy = qy * qy, zz = qz * qz, xy = qx * qy, xz = qx * qz, yz = qy * qz, wx = qw * qx, wy = qw * qy, wz = qw * qz;
        r0 = 1 - 2 * (yy + zz); r1 = 2 * (xy - wz); r2 = 2 * (xz + wy); r3 = 2 * (xy + wz); r4 = 1 - 2 * (xx + zz); r5 = 2 * (yz - wx); r6 = 2 * (xz - wy); r7 = 2 * (yz + wx); r8 = 1 - 2 * (xx + yy);
        if (t === 2) break;
        const f = 1 / (Math.abs(r0 * a0 + r3 * a3 + r6 * a6 + r1 * a1 + r4 * a4 + r7 * a7 + r2 * a2 + r5 * a5 + r8 * a8) + 1e-9);
        let ox = (r3 * a6 - r6 * a3 + r4 * a7 - r7 * a4 + r5 * a8 - r8 * a5) * f, oy = (r6 * a0 - r0 * a6 + r7 * a1 - r1 * a7 + r8 * a2 - r2 * a8) * f, oz = (r0 * a3 - r3 * a0 + r1 * a4 - r4 * a1 + r2 * a5 - r5 * a2) * f;
        const l = Math.sqrt(ox * ox + oy * oy + oz * oz);
        if (l < 1e-6) break;
        const h = (l > 0.8 ? 0.8 / l : 1) * 0.5; ox *= h; oy *= h; oz *= h;
        const nx = qx + ox * qw + oy * qz - oz * qy, ny = qy + oy * qw + oz * qx - ox * qz, nz = qz + oz * qw + ox * qy - oy * qx, nw = qw - ox * qx - oy * qy - oz * qz, m = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
        qx = nx * m; qy = ny * m; qz = nz * m; qw = nw * m;
      }
      pq[Q] = qx; pq[Q + 1] = qy; pq[Q + 2] = qz; pq[Q + 3] = qw;
      if (dud) continue;
      let err = 0;
      for (let q = s; q < e; q++) {
        const i = pm[q], o = i * 3, r = q * 3, u = pr[r], v = pr[r + 1], w = pr[r + 2];
        const dx = cx + r0 * u + r1 * v + r2 * w - x[o], dy = cy + r3 * u + r4 * v + r5 * w - x[o + 1], dz = cz + r6 * u + r7 * v + r8 * w - x[o + 2];
        acc[o] += dx; acc[o + 1] += dy; acc[o + 2] += dz; cnt[i]++;
        err += dx * dx + dy * dy + dz * dz;
      }
      if (!last) continue;
      err = res[k] = Math.sqrt(err / n);
      if (pe[k] && err > py[k]) {
        const f = -K.set * (1 - py[k] / err);
        for (let q = s; q < e; q++) {
          const o = pm[q] * 3, r = q * 3, u = pr[r], v = pr[r + 1], w = pr[r + 2], dx = (cx + r0 * u + r1 * v + r2 * w - x[o]) * f, dy = (cy + r3 * u + r4 * v + r5 * w - x[o + 1]) * f, dz = (cz + r6 * u + r7 * v + r8 * w - x[o + 2]) * f;
          pr[r] = u + r0 * dx + r3 * dy + r6 * dz; pr[r + 1] = v + r1 * dx + r4 * dy + r7 * dz; pr[r + 2] = w + r2 * dx + r5 * dy + r8 * dz;
        }
      }
    }
    const g = K.match;
    for (let q = 0; q < nOn; q++) { const i = list[q], c = cnt[i]; if (c) { const o = i * 3, f = g / c; x[o] += acc[o] * f; x[o + 1] += acc[o + 1] * f; x[o + 2] += acc[o + 2] * f; } }
  }

  yield() {
    const { ps, pm, pl, pe, py, res, dead, cool, busyP, nBusy, K } = this, weak = [], turn = ++this.turn;
    for (let b = 0; b < nBusy; b++) { const k = busyP[b]; if (!dead[k] && !pe[k] && res[k] > py[k] && cool[pm[ps[k]] * 3 + pl[k]] < turn) weak.push(k); }
    weak.sort((a, b) => res[b] / py[b] - res[a] / py[a]);
    let n = 0;
    for (const k of weak) {
      const l = pl[k];
      if (cool[pm[ps[k]] * 3 + l] >= turn) continue;
      dead[k] = 1; n++;
      for (let q = ps[k]; q < ps[k + 1]; q++) cool[pm[q] * 3 + l] = turn + K.rest;
    }
    return n;
  }

  pull(last) {
    const { x, p, bi, bf, cutB, pq, on } = this;
    for (const G of this.all) {
      if (!G.act || !G.bonds) continue;
      const Q = G.p0 * 4, a = pq[Q], b = pq[Q + 1], c = pq[Q + 2], w = pq[Q + 3], most = G.slip;
      let off = 0, sum = 0;
      for (let k = G.b0, e = G.b0 + G.bonds; k < e; k++) {
        if (cutB[k]) { off++; continue; }
        const i = bi[k] * 3, f = bf[k] * 3, u = p[i] - p[f], v = p[i + 1] - p[f + 1], t = p[i + 2] - p[f + 2], tx = 2 * (b * t - c * v), ty = 2 * (c * u - a * t), tz = 2 * (a * v - b * u);
        const dx = x[f] + u + w * tx + b * tz - c * ty - x[i], dy = x[f + 1] + v + w * ty + c * tx - a * tz - x[i + 1], dz = x[f + 2] + t + w * tz + a * ty - b * tx - x[i + 2], d = dx * dx + dy * dy + dz * dz;
        sum += Math.min(d, 0.01);
        if (last && G.kind !== 'glass' && d > most * most) { cutB[k] = 1; continue; }
        x[i] += dx * 0.5; x[i + 1] += dy * 0.5; x[i + 2] += dz * 0.5;
      }
      if (last) { G.off = off / G.bonds; G.slack = Math.sqrt(sum / Math.max(1, G.bonds - off)); }
    }
  }

  relax(rounds) {
    const { x, t, on, list, nOn, a: A, b: B, R, r0, E, nor, hold, far, seed, plane, hit, K } = this;
    const links = this.busy ||= new Int32Array(E);
    let nL = 0;
    for (let e = 0; e < E; e++) if (on[A[e]] | on[B[e]]) links[nL++] = e;
    this.normals(x, nor, on);
    for (let q = 0; q < nL; q++) {
      const e = links[q], i = A[e], j = B[e], i3 = i * 3, j3 = j * 3, l = Math.sqrt((x[i3] - x[j3]) ** 2 + (x[i3 + 1] - x[j3 + 1]) ** 2 + (x[i3 + 2] - x[j3 + 2]) ** 2), s = (R[e] - l) / R[e];
      if (s < 0.01) continue;
      const k = Math.min(0.012, s * R[e] * K.kick);
      if (on[i]) { const m = seed[i] * k; x[i3] += nor[i3] * m; x[i3 + 1] += nor[i3 + 1] * m; x[i3 + 2] += nor[i3 + 2] * m; }
      if (on[j]) { const m = seed[j] * k; x[j3] += nor[j3] * m; x[j3 + 1] += nor[j3 + 1] * m; x[j3 + 2] += nor[j3 + 2] * m; }
    }
    for (let r = 0; r < rounds; r++) {
      const last = r === rounds - 1;
      this.match(last);
      for (let q = 0; q < nL; q++) {
        const e = links[q], i = A[e], j = B[e], i3 = i * 3, j3 = j * 3, dx = x[j3] - x[i3], dy = x[j3 + 1] - x[i3 + 1], dz = x[j3 + 2] - x[i3 + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, g = l - R[e], rr = r0[e];
        const wi = on[i], wj = on[j], m = g / l * (g > 0 ? K.pull : K.push) / (wi + wj);
        if (wi) { x[i3] += dx * m; x[i3 + 1] += dy * m; x[i3 + 2] += dz * m; }
        if (wj) { x[j3] -= dx * m; x[j3 + 1] -= dy * m; x[j3 + 2] -= dz * m; }
        const s = g / rr;
        if (s < -K.give) { R[e] += (s + K.give) * rr * K.flow; if (R[e] < K.least * rr) R[e] = K.least * rr; } else if (s > K.give) { R[e] += (s - K.give) * rr * K.flow; if (R[e] > K.most * rr) R[e] = K.most * rr; }
      }
      this.pull(last);
      for (let q = 0; q < nOn; q++) {
        const i = list[q], o = i * 3;
        let dx = x[o] - t[o], dy = x[o + 1] - t[o + 1], dz = x[o + 2] - t[o + 2];
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz), f = l > far[i] ? 1 - far[i] / l * (1 - hold[i]) : hold[i];
        x[o] -= dx * f; x[o + 1] -= dy * f; x[o + 2] -= dz * f;
        if (hit[i]) { const h = i * 4, d = x[o] * plane[h] + x[o + 1] * plane[h + 1] + x[o + 2] * plane[h + 2] - plane[h + 3]; if (d < 0) { x[o] -= plane[h] * d; x[o + 1] -= plane[h + 1] * d; x[o + 2] -= plane[h + 2] * d; } }
      }
    }
    this.normals(x, nor, on);
    if (this.yield()) this.live = Math.max(this.live, 24);
  }

  shatter(k) { const G = this.groups.get(k); if (!G || G.broken) return; G.broken = true; this.dead[G.p0] = 1; if (G.act) this.live = Math.max(this.live, 12); }

  state() { return this.all.filter(G => G.act).map(G => [G.k, G.off, G.slack, this.dead[G.p0]]); }

  turned(P, Q) {
    const { ps, pm, pq, dead, nq, x, pr, p, L } = this;
    for (const G of this.all) {
      if (!G.act || G.kind === 'laminate') continue;
      if (G.kind === 'glass') {
        const k = G.p0, s = ps[k], e = ps[k + 1], O = k * 4, a = pq[O], b = pq[O + 1], c = pq[O + 2], w = pq[O + 3], n = e - s, g = w < 0 ? -1 : 1;
        let cx = 0, cy = 0, cz = 0;
        for (let m = s; m < e; m++) { const j = pm[m] * 3; cx += x[j]; cy += x[j + 1]; cz += x[j + 2]; }
        const f = pm[s] * 3, fx = pr[s * 3], fy = pr[s * 3 + 1], fz = pr[s * 3 + 2];
        for (const i of G.ids) {
          const o = i * 3;
          if (!G.broken) {
            const u = fx + p[o] - p[f], v = fy + p[o + 1] - p[f + 1], t = fz + p[o + 2] - p[f + 2], tx = 2 * (b * t - c * v), ty = 2 * (c * u - a * t), tz = 2 * (a * v - b * u);
            P[i * 4] = cx / n + u + w * tx + b * tz - c * ty - p[o] - L[o]; P[i * 4 + 1] = cy / n + v + w * ty + c * tx - a * tz - p[o + 1] - L[o + 1]; P[i * 4 + 2] = cz / n + t + w * tz + a * ty - b * tx - p[o + 2] - L[o + 2];
          }
          Q[i * 4] = a * g; Q[i * 4 + 1] = b * g; Q[i * 4 + 2] = c * g; Q[i * 4 + 3] = 0;
        }
        continue;
      }
      for (const i of G.ids) nq[i * 4] = nq[i * 4 + 1] = nq[i * 4 + 2] = nq[i * 4 + 3] = 0;
      for (let k = G.p0; k < G.p1; k++) {
        if (dead[k]) continue;
        const O = k * 4;
        for (let m = ps[k]; m < ps[k + 1]; m++) {
          const o = pm[m] * 4, g = nq[o] * pq[O] + nq[o + 1] * pq[O + 1] + nq[o + 2] * pq[O + 2] + nq[o + 3] * pq[O + 3] < 0 ? -1 : 1;
          nq[o] += pq[O] * g; nq[o + 1] += pq[O + 1] * g; nq[o + 2] += pq[O + 2] * g; nq[o + 3] += pq[O + 3] * g;
        }
      }
      for (const i of G.ids) {
        const o = i * 4, l = Math.hypot(nq[o], nq[o + 1], nq[o + 2], nq[o + 3]);
        if (l < 1e-6) { Q[o] = Q[o + 1] = Q[o + 2] = Q[o + 3] = 0; continue; }
        const g = (nq[o + 3] < 0 ? -1 : 1) / l;
        Q[o] = nq[o] * g; Q[o + 1] = nq[o + 1] * g; Q[o + 2] = nq[o + 2] * g; Q[o + 3] = 0;
      }
    }
  }

  write() {
    const { N, x, p, L, nor, n0, ref, wear, soil, cr, nb, deg, pix: [P, Q, W], on } = this;
    for (let i = 0; i < N; i++) {
      const o = i * 3, q = i * 4;
      W[q] = wear[o]; W[q + 1] = wear[o + 1]; W[q + 2] = wear[o + 2]; P[q + 3] = soil[i];
      if (!on[i]) continue;
      P[q] = x[o] - p[o] - L[o]; P[q + 1] = x[o + 1] - p[o + 1] - L[o + 1]; P[q + 2] = x[o + 2] - p[o + 2] - L[o + 2];
      const r = ref[i] * 3;
      if (r < 0) { Q[q] = Q[q + 1] = Q[q + 2] = Q[q + 3] = 0; continue; }
      let mx = 0, my = 0, mz = 0;
      for (let k = deg[i]; k < deg[i + 1]; k++) { const j = nb[k] * 3; mx += x[j]; my += x[j + 1]; mz += x[j + 2]; }
      const nn = deg[i + 1] - deg[i], fold = (x[o] - mx / nn) * nor[o] + (x[o + 1] - my / nn) * nor[o + 1] + (x[o + 2] - mz / nn) * nor[o + 2] - cr[i];
      const ax = n0[o], ay = n0[o + 1], az = n0[o + 2], bx = nor[o], by = nor[o + 1], bz = nor[o + 2];
      let ex = p[r] - p[o], ey = p[r + 1] - p[o + 1], ez = p[r + 2] - p[o + 2], k = ex * ax + ey * ay + ez * az;
      ex -= ax * k; ey -= ay * k; ez -= az * k; k = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1; ex /= k; ey /= k; ez /= k;
      let fx = x[r] - x[o], fy = x[r + 1] - x[o + 1], fz = x[r + 2] - x[o + 2]; k = fx * bx + fy * by + fz * bz;
      fx -= bx * k; fy -= by * k; fz -= bz * k; k = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1; fx /= k; fy /= k; fz /= k;
      const gx = ay * ez - az * ey, gy = az * ex - ax * ez, gz = ax * ey - ay * ex, hx = by * fz - bz * fy, hy = bz * fx - bx * fz, hz = bx * fy - by * fx;
      const m00 = fx * ex + hx * gx + bx * ax, m11 = fy * ey + hy * gy + by * ay, m22 = fz * ez + hz * gz + bz * az, tr = m00 + m11 + m22;
      const m21 = fz * ey + hz * gy + bz * ay, m12 = fy * ez + hy * gz + by * az, m02 = fx * ez + hx * gz + bx * az, m20 = fz * ex + hz * gx + bz * ax, m10 = fy * ex + hy * gx + by * ax, m01 = fx * ey + hx * gy + bx * ay;
      let w, X, Y, Z;
      if (tr > -0.5) { const s = Math.sqrt(tr + 1) * 2; w = s / 4; X = (m21 - m12) / s; Y = (m02 - m20) / s; Z = (m10 - m01) / s; }
      else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; w = (m21 - m12) / s; X = s / 4; Y = (m01 + m10) / s; Z = (m02 + m20) / s; }
      else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; w = (m02 - m20) / s; X = (m01 + m10) / s; Y = s / 4; Z = (m12 + m21) / s; }
      else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; w = (m10 - m01) / s; X = (m02 + m20) / s; Y = (m12 + m21) / s; Z = s / 4; }
      const g = w < 0 ? -1 : 1;
      Q[q] = X * g; Q[q + 1] = Y * g; Q[q + 2] = Z * g; Q[q + 3] = Math.abs(fold);
    }
    this.turned(P, Q);
  }

  rub(i, hits, o, much) {
    const W = this.wear, q = i * 3, a = hits[o + 7] * much, soft = hits[o + 11];
    let x = hits[o + 8], y = hits[o + 9], z = hits[o + 10], b = a * (1 - 0.72 * soft);
    if (W[q] * x + W[q + 1] * y + W[q + 2] * z < 0) b = -b;
    x = W[q] + x * b; y = W[q + 1] + y * b; z = W[q + 2] + z * b;
    const l = Math.sqrt(x * x + y * y + z * z), k = l > 2 ? 2 / l : 1;
    W[q] = x * k; W[q + 1] = y * k; W[q + 2] = z * k;
    this.soil[i] = Math.min(1, this.soil[i] + a * soft * 1.4);
  }

  scrape(hits, n) {
    const { N, p, on } = this, near = new Cells(0.13);
    let any = false;
    for (let k = 0; k < n; k++) if (hits[k * HIT + 7] > 0.004) { near.add(hits[k * HIT], hits[k * HIT + 1], hits[k * HIT + 2], k); any = true; }
    if (!any) return false;
    let did = false;
    for (let i = 0; i < N; i++) {
      if (on[i]) continue;
      const o = i * 3, a = p[o] + this.D[o], b = p[o + 1] + this.D[o + 1], c = p[o + 2] + this.D[o + 2];
      let best = 0.0169, k = -1;
      near.near(a, b, c, 0.13, j => { const h = j * HIT, d = (hits[h] - a) ** 2 + (hits[h + 1] - b) ** 2 + (hits[h + 2] - c) ** 2; if (d < best) { best = d; k = j; } });
      if (k < 0) continue;
      const h = k * HIT;
      if ((a - hits[h]) * hits[h + 3] + (b - hits[h + 1]) * hits[h + 4] + (c - hits[h + 2]) * hits[h + 5] < 0.015) { this.rub(i, hits, h, 1 - best / 0.0169); did = true; }
    }
    return did;
  }

  step(d, hits, nHits) {
    if (this.wake(d)) this.live = 36;
    const marked = nHits > 0 && this.scrape(hits, nHits);
    if (this.live <= 0) { if (marked) this.write(); return marked; }
    this.live--;
    const rounds = Math.max(6, Math.min(14, Math.floor(SPARE / (this.cost || 2)))), from = performance.now();
    this.touch(hits, nHits);
    this.relax(rounds);
    this.cost = (performance.now() - from) / rounds;
    this.write();
    return true;
  }

  reset() {
    this.x.set(this.p); this.t.set(this.p); this.D.fill(0); this.L.fill(0); this.nor.set(this.n0); this.R.set(this.r0);
    this.on.fill(0); this.nOn = 0; this.wear.fill(0); this.soil.fill(0); this.live = 0; this.bent = false; this.nBusy = 0; this.turn = 0;
    this.pr.set(this.pr0); this.dead.fill(0); this.res.fill(0); this.cool.fill(0); this.cutB.fill(0); this.pq.fill(0);
    for (let k = 3; k < this.pq.length; k += 4) this.pq[k] = 1;
    for (const G of this.all) { G.act = G.broken = false; G.off = G.slack = 0; }
  }
}
