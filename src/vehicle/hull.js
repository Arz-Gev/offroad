import * as THREE from 'three';

const VOX = 0.04, STEP = VOX * 0.75, EDGE = 0.06;
export const SIDE = 256, BASE = 512;

const read = a => { if (!a.normalized && !a.isInterleavedBufferAttribute && a.itemSize === 3) return a.array; const out = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = a.getComponent(i, k); return out; };

export class Hull {
  constructor(lo, hi, axles) {
    this.lo = lo.map(x => x - EDGE); this.hi = hi.map(x => x + EDGE);
    this.n = this.lo.map((a, k) => Math.ceil((this.hi[k] - a) / VOX));
    const [a, b, c] = this.n;
    this.solid = new Uint8Array(a * b * c); this.lean = new Float32Array(a * b * c * 3);
    this.zc = (lo[2] + hi[2]) / 2; this.half = Math.max(-lo[0], hi[0]);
    this.front = axles[0]; this.rear = axles.at(-1);
  }

  static async of(meshes, root, axles, rest) {
    root.updateMatrixWorld(true);
    const inv = root.matrixWorld.clone().invert(), M = new THREE.Matrix4(), list = [], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const o of meshes) {
      const g = o.geometry, P = g?.attributes?.position;
      if (!P || !P.count) continue;
      const e = M.multiplyMatrices(inv, o.matrixWorld).elements, p = read(P), q = new Float32Array(P.count * 3);
      for (let i = 0; i < q.length; i += 3) for (let k = 0; k < 3; k++) {
        const v = q[i + k] = e[k] * p[i] + e[k + 4] * p[i + 1] + e[k + 8] * p[i + 2] + e[k + 12];
        if (v < lo[k]) lo[k] = v;
        if (v > hi[k]) hi[k] = v;
      }
      list.push([q, g.userData.coarse || g.index?.array || null]);
    }
    if (!list.length) return null;
    const H = new Hull(lo, hi, axles);
    let t0 = performance.now();
    for (const [q, I] of list) {
      H.fill(q, I);
      if (rest && performance.now() - t0 > 8) { await rest(); t0 = performance.now(); }
    }
    H.settle();
    return H;
  }

  cellAt(x, y, z) {
    const { lo, n } = this, i = Math.floor((x - lo[0]) / VOX), j = Math.floor((y - lo[1]) / VOX), k = Math.floor((z - lo[2]) / VOX);
    return i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2] ? -1 : i + n[0] * (j + n[1] * k);
  }

  at(x, y, z) { const c = this.cellAt(x, y, z); return c >= 0 && this.solid[c] === 1; }

  fill(q, I) {
    const { solid, lean } = this;
    for (let t = 0, end = I ? I.length : q.length / 3; t + 2 < end; t += 3) {
      const a = (I ? I[t] : t) * 3, b = (I ? I[t + 1] : t + 1) * 3, d = (I ? I[t + 2] : t + 2) * 3;
      const ax = q[a], ay = q[a + 1], az = q[a + 2], ux = q[b] - ax, uy = q[b + 1] - ay, uz = q[b + 2] - az, vx = q[d] - ax, vy = q[d + 1] - ay, vz = q[d + 2] - az;
      const nx = Math.abs(uy * vz - uz * vy), ny = Math.abs(uz * vx - ux * vz), nz = Math.abs(ux * vy - uy * vx);
      const N = Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz)) / STEP), k = 1 / ((N + 1) * (N + 2));
      for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) {
        const u = N ? i / N : 0, v = N ? j / N : 0, c = this.cellAt(ax + ux * u + vx * v, ay + uy * u + vy * v, az + uz * u + vz * v);
        if (c < 0) continue;
        solid[c] = 1; lean[c * 3] += nx * k; lean[c * 3 + 1] += ny * k; lean[c * 3 + 2] += nz * k;
      }
    }
  }

  settle() {
    const { solid, lean, lo, hi, n } = this, floor = n[0] * n[1], rows = new Int32Array(n[1]);
    for (let c = 0; c < solid.length; c++) if (solid[c]) rows[Math.floor(c % floor / n[0])]++;
    const deep = new Int32Array(n[0]);
    for (let c = 0; c < solid.length; c++) if (solid[c]) deep[c % n[0]]++;
    this.side = -(lo[0] + (deep.findIndex(r => r > 900) + 0.5) * VOX);
    const top = lo[1] + (rows.findLastIndex(r => r > 24) + 1) * VOX;
    this.cell = Math.max((hi[2] - lo[2]) / (BASE - 16), (top - lo[1]) / (SIDE - 10), 2 * this.half / (SIDE - 10), 0.0085);
    this.y0 = lo[1] - 4 * this.cell;
    for (let c = 0; c < solid.length; c++) if (solid[c]) {
      const o = c * 3, l = Math.hypot(lean[o], lean[o + 1], lean[o + 2]);
      if (l > 0) { lean[o] /= l; lean[o + 1] /= l; lean[o + 2] /= l; } else lean[o + 1] = 1;
    }
  }

  spots(x, y, z, nx, ny, nz, put) {
    const k = 1 / this.cell, u = (z - this.zc) * k + SIDE, v = Math.min((y - this.y0) * k, SIDE - 3), w = x * k + SIDE / 2;
    if (Math.abs(nx) > 0.35) {
      const right = nx > 0 ? SIDE : 0, outer = nx * x > 0 && Math.abs(x) > 0.5 * this.half;
      put(u, v + right + (outer ? 0 : BASE), Math.abs(nx));
    }
    if (Math.abs(ny) > 0.35) put(u, w + 2 * BASE + (ny > 0 ? 0 : SIDE), Math.abs(ny));
    if (Math.abs(nz) > 0.35) put(w + (nz > 0 ? SIDE : 0), v + 3 * BASE + ((nz < 0 ? z < this.front : z > this.rear) ? 0 : SIDE), Math.abs(nz));
  }
}
