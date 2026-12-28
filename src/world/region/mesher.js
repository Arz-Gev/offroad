export const SKIN = { plaster: 0, old: 1, brick: 2, stone: 3, slab: 4, concrete: 5, tile: 6, worn: 7, slate: 8, shingle: 9, sheet: 10, iron: 11, board: 12, siding: 13, paint: 14, cobble: 15, paving: 16, tar: 17, signs: 18, window: 24, plain: 25, glow: 26, hedge: 27, hay: 28 };
export const SKIN_SIZE = [2, 3, 4.5, 1.8, 1.5, 2.7, 3.2, 2, 1.5, 2, 2, 1.8, 1.4, 1.8, 1.7, 1.5, 1.8, 3, 1, 1];
export const SKIN_FILES = ['plaster', 'old', 'brick', 'stone', 'slab', 'concrete', 'tile', 'worn_tile', 'slate', 'shingle', 'sheet', 'iron', 'board', 'siding', 'paint', 'cobble', 'paving'];

const lin = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const hex = h => [lin((h >> 16 & 255) / 255), lin((h >> 8 & 255) / 255), lin((h & 255) / 255)];
export const mat = (skin, tint = [1, 1, 1], ao = 1, gloss = 0) => ({ skin: SKIN[skin], tint, ao, gloss });

export class Mesher {
  constructor(cap = 4096) {
    this.cap = cap; this.n = 0; this.m = 0; this.icap = cap * 2;
    this.pos = new Float32Array(cap * 3); this.nrm = new Int8Array(cap * 4); this.uv = new Float32Array(cap * 2); this.look = new Uint8Array(cap * 4); this.col = new Uint8Array(cap * 4); this.idx = new Uint32Array(this.icap);
    this.at(0, 0, 0, 0);
  }

  at(x, y, z, yaw = 0) { this.ox = x; this.oy = y; this.oz = z; this.c = Math.cos(yaw); this.s = Math.sin(yaw); return this; }

  grow(v, i) {
    if (this.n + v > this.cap) {
      this.cap = Math.max(this.cap * 2, this.n + v);
      for (const [k, w] of [['pos', 3], ['nrm', 4], ['uv', 2], ['look', 4], ['col', 4]]) { const a = new this[k].constructor(this.cap * w); a.set(this[k]); this[k] = a; }
    }
    if (this.m + i > this.icap) { this.icap = Math.max(this.icap * 2, this.m + i); const a = new Uint32Array(this.icap); a.set(this.idx); this.idx = a; }
  }

  vert(x, y, z, nx, ny, nz, u, v, m, ao = 1) {
    const k = this.n++, { c, s } = this;
    this.pos[k * 3] = this.ox + x * c + z * s; this.pos[k * 3 + 1] = this.oy + y; this.pos[k * 3 + 2] = this.oz - x * s + z * c;
    this.nrm[k * 4] = Math.round(127 * (nx * c + nz * s)); this.nrm[k * 4 + 1] = Math.round(127 * ny); this.nrm[k * 4 + 2] = Math.round(127 * (nz * c - nx * s));
    this.uv[k * 2] = u; this.uv[k * 2 + 1] = v;
    this.look[k * 4] = m.skin; this.look[k * 4 + 1] = m.a ?? 0; this.look[k * 4 + 2] = m.b ?? 0; this.look[k * 4 + 3] = Math.round(255 * Math.min(1, m.ao * ao));
    this.col[k * 4] = Math.round(255 * Math.sqrt(Math.min(1, m.tint[0]))); this.col[k * 4 + 1] = Math.round(255 * Math.sqrt(Math.min(1, m.tint[1]))); this.col[k * 4 + 2] = Math.round(255 * Math.sqrt(Math.min(1, m.tint[2]))); this.col[k * 4 + 3] = Math.round(255 * (m.gloss ?? 0));
    return k;
  }

  quad(a, b, c, d, m, uv = null, ao = null) {
    this.grow(4, 6);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx === 0 && ny === 0 && nz === 0) { const wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2]; nx = uy * wz - uz * wy; ny = uz * wx - ux * wz; nz = ux * wy - uy * wx; }
    const l = Math.hypot(nx, ny, nz) || 1, w = Math.hypot(ux, uy, uz), h = Math.hypot(vx, vy, vz);
    nx /= l; ny /= l; nz /= l;
    const [u0, v0, u1, v1] = uv || [0, 0, w, h], w2 = Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2]), sk = uv || w < 1e-6 ? 0 : (w - w2) / 2;
    const k = this.vert(a[0], a[1], a[2], nx, ny, nz, u0, v0, m, ao?.[0]);
    this.vert(b[0], b[1], b[2], nx, ny, nz, u1, uv?.[4] ?? v0, m, ao?.[1]); this.vert(c[0], c[1], c[2], nx, ny, nz, u1 - sk, v1, m, ao?.[2]); this.vert(d[0], d[1], d[2], nx, ny, nz, u0 + sk, v1, m, ao?.[3]);
    this.idx.set([k, k + 1, k + 2, k, k + 2, k + 3], this.m); this.m += 6;
  }

  tri(a, b, c, m, uv) { this.quad(a, b, c, c, m, uv); this.m -= 3; }

  box(cx, y0, cz, w, h, d, m, { yaw = 0, skip = '', turn = false } = {}) {
    const c = Math.cos(yaw), s = Math.sin(yaw), P = (x, y, z) => [cx + x * c + z * s, y0 + y, cz - x * s + z * c], x = w / 2, z = d / 2, U = turn ? (a, b) => [0, 0, b, a] : null;
    if (!skip.includes('f')) this.quad(P(-x, 0, z), P(x, 0, z), P(x, h, z), P(-x, h, z), m, U && null);
    if (!skip.includes('b')) this.quad(P(x, 0, -z), P(-x, 0, -z), P(-x, h, -z), P(x, h, -z), m);
    if (!skip.includes('l')) this.quad(P(-x, 0, -z), P(-x, 0, z), P(-x, h, z), P(-x, h, -z), m);
    if (!skip.includes('r')) this.quad(P(x, 0, z), P(x, 0, -z), P(x, h, -z), P(x, h, z), m);
    if (!skip.includes('t')) this.quad(P(-x, h, z), P(x, h, z), P(x, h, -z), P(-x, h, -z), m);
    if (!skip.includes('u')) this.quad(P(-x, 0, -z), P(x, 0, -z), P(x, 0, z), P(-x, 0, z), m);
  }

  beam(a, b, r, m, sides = 6, up = [0, 1, 0]) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1, t = d.map(v => v / L), f = Math.abs(t[1]) > 0.95 ? [1, 0, 0] : up;
    let p = [t[1] * f[2] - t[2] * f[1], t[2] * f[0] - t[0] * f[2], t[0] * f[1] - t[1] * f[0]];
    const pl = Math.hypot(...p); p = p.map(v => v / pl);
    const q = [p[1] * t[2] - p[2] * t[1], p[2] * t[0] - p[0] * t[2], p[0] * t[1] - p[1] * t[0]];
    this.grow((sides + 1) * 2, sides * 6);
    const k0 = this.n;
    for (let i = 0; i <= sides; i++) {
      const g = i / sides * Math.PI * 2, c = Math.cos(g), s = Math.sin(g), n = [0, 1, 2].map(e => p[e] * c + q[e] * s), r0 = Array.isArray(r) ? r[0] : r, r1 = Array.isArray(r) ? r[1] : r;
      this.vert(a[0] + n[0] * r0, a[1] + n[1] * r0, a[2] + n[2] * r0, n[0], n[1], n[2], g * r0, 0, m);
      this.vert(b[0] + n[0] * r1, b[1] + n[1] * r1, b[2] + n[2] * r1, n[0], n[1], n[2], g * r0, L, m);
    }
    for (let i = 0; i < sides; i++) { const k = k0 + i * 2; this.idx.set([k, k + 1, k + 2, k + 2, k + 1, k + 3], this.m); this.m += 6; }
  }

  take() { return { pos: this.pos.slice(0, this.n * 3), nrm: this.nrm.slice(0, this.n * 4), uv: this.uv.slice(0, this.n * 2), look: this.look.slice(0, this.n * 4), col: this.col.slice(0, this.n * 4), idx: this.idx.slice(0, this.m) }; }
}
