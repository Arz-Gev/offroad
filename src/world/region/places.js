const CELL = 64, key = (i, j) => i * 4096 + j;

function climbLine({ id, len, d }) {
  const n = d.length / 3, r = { id, class: 'track', climb: true, surface: 'dirt', half: 1.7, len, n, step: len / (n - 1), bridges: [], xs: new Float64Array(n), ys: new Float64Array(n), zs: new Float64Array(n) };
  for (let k = 0, x = 0, y = 0, z = 0; k < n; k++) { r.xs[k] = (x += d[k * 3]) / 100; r.ys[k] = (y += d[k * 3 + 1]) / 100; r.zs[k] = (z += d[k * 3 + 2]) / 100; }
  return r;
}

export class Places {
  constructor(d) {
    this.list = d.buildings.map(([t, x, y, z, yaw, w, dd, n, seed], id) => ({ id, type: d.types[t], x, y, z, yaw, w, d: dd, n, seed }));
    this.areas = d.areas.map(([surface, x, z, yaw, w, dd, y0, y1]) => ({ surface, x, z, yaw, w, d: dd, y0, y1 }));
    const q = d.square;
    if (q) this.areas.push({ surface: 'cobble', x: q.x, z: q.z, yaw: q.yaw, w: q.w, d: q.d, y0: q.y, y1: q.y + 0.1 });
    this.square = q; this.walks = d.walks; this.lamps = d.lamps; this.rails = d.rails; this.poles = d.poles; this.fences = d.fences || {}; this.bales = d.bales || [];
    this.climbs = (d.climbs || []).map(climbLine);
    this.gardens = (d.gardens || []).map(([x, z, yaw, len, w, n], id) => ({ id, x, z, yaw, w, d: len, n, c: Math.cos(yaw), s: Math.sin(yaw) }));
    this.cells = new Map();
    for (const r of [...this.list, ...this.areas]) {
      r.c = Math.cos(r.yaw); r.s = Math.sin(r.yaw);
      const R = Math.hypot(r.w, r.d) / 2 + 6;
      for (let i = Math.floor((r.x - R) / CELL) + 2048; i <= Math.floor((r.x + R) / CELL) + 2048; i++) for (let j = Math.floor((r.z - R) / CELL) + 2048; j <= Math.floor((r.z + R) / CELL) + 2048; j++) {
        const k = key(i, j);
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k).push(r);
      }
    }
  }

  outside(r, X, Z) {
    const dx = X - r.x, dz = Z - r.z, u = Math.abs(dx * r.c - dz * r.s) - r.w / 2, v = Math.abs(dx * r.s + dz * r.c) - r.d / 2;
    return u > 0 && v > 0 ? Math.hypot(u, v) : Math.max(u, v);
  }
  along(r, X, Z) { return ((X - r.x) * r.s + (Z - r.z) * r.c) / r.d + 0.5; }

  near(X, Z) { return this.cells.get(key(Math.floor(X / CELL) + 2048, Math.floor(Z / CELL) + 2048)); }
  builtAt(X, Z, m = 1.8) {
    const l = this.near(X, Z);
    return !!l && l.some(r => this.outside(r, X, Z) < m);
  }
  within(list, x0, z0, x1, z1) { return list.filter(r => { const R = Math.hypot(r.w, r.d) / 2 + 6; return r.x + R > x0 && r.x - R < x1 && r.z + R > z0 && r.z - R < z1; }); }
}
