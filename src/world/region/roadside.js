import { mat, SKIN } from './mesher.js';
import { crownAt } from './bridges.js';
import { drawSign } from './signs.js';

const CELL = 128, REACH = 420, WHITE = [0.78, 0.77, 0.72];

function pieces(net) {
  const out = [];
  for (const r of net.roads) for (let s = 0; s < r.len; s += 64) out.push({ road: r, s0: s, s1: Math.min(r.len, s + 64) });
  return out;
}

const hash = v => { const s = Math.sin(v * 12.9898) * 43758.5453; return s - Math.floor(s); };

export function roadside({ net, places, signs, put, solids, skin, ground, land, Mesher }) {
  const cells = new Map(), F = {};
  const cellAt = (x, z) => { const i = Math.floor(x / CELL), j = Math.floor(z / CELL), k = `${i},${j}`; if (!cells.has(k)) cells.set(k, { x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, jobs: [], marks: [], mesh: null, paint: null }); return cells.get(k); };
  const crossing = (x, z, r, m) => net.near(x, z, 9).some(q => q.road !== r && q.d < q.road.half + m);

  for (const p of pieces(net)) {
    const r = p.road, q = net.at(r, (p.s0 + p.s1) / 2, F), c = cellAt(q.x, q.z);
    if (r.surface === 'asphalt' && r.class !== 'lane') c.marks.push(M => markings(M, c, r, p.s0, p.s1));
    if (places.walks[r.id]) for (const sd of [-1, 1]) c.jobs.push(M => walk(M, c, r, p.s0, p.s1, sd));
  }

  const P = (c, f, off, y) => [f.x - f.tz * off - c.x, y, f.z + f.tx * off - c.z];

  function markings(M, c, r, s0, s1) {
    const w = mat('plain', WHITE, 1, 0.25), town = !!places.walks[r.id], on = 3, gap = town ? 3 : 6, lift = 0.012;
    const dash = (a, b, o0, o1) => {
      const n = Math.max(1, Math.ceil((b - a) / 1.5));
      let f = net.at(r, a, {});
      for (let k = 0; k < n; k++) {
        const g = net.at(r, a + (b - a) * (k + 1) / n, {});
        M.quad(P(c, f, o0, f.y + crownAt(r, o0) + lift), P(c, f, o1, f.y + crownAt(r, o1) + lift), P(c, g, o1, g.y + crownAt(r, o1) + lift), P(c, g, o0, g.y + crownAt(r, o0) + lift), w);
        f = g;
      }
    };
    for (let s = Math.ceil(s0 / (on + gap)) * (on + gap); s < s1; s += on + gap) {
      if (s < 7 || s + on > r.len - 7) continue;
      const f = net.at(r, s + on / 2, {});
      if (!crossing(f.x, f.z, r, 0.5)) dash(s, s + on, -0.06, 0.06);
    }
    for (const [node, end] of [[r.from, 0], [r.to, 1]]) {
      const a = net.node(node).arms.find(q => q.road === r.id && q.end === end);
      if (!a || !a.yield) continue;
      const s = end ? r.len - a.stop : a.stop;
      if (s < s0 || s >= s1) continue;
      const e = end ? 1 : -1;
      for (let o = 0.35; o < r.half - 0.6; o += 0.9) dash(s - 0.25, s + 0.25, Math.min(e * o, e * (o + 0.55)), Math.max(e * o, e * (o + 0.55)));
      if (town) for (let o = -r.half + 0.5; o < r.half - 0.5; o += 1.0) dash(s - e * 4.2 - 1.3, s - e * 4.2 + 1.3, o, o + 0.5);
    }
  }

  function walk(M, c, r, s0, s1, sd) {
    const W = 1.95, curb = mat('concrete', [1.15, 1.14, 1.1]), pav = mat('paving', [1.05, 1.03, 1]), n = Math.ceil((s1 - s0) / 1), h = 0.13;
    let was = null;
    for (let k = 0; k <= n; k++) {
      const s = s0 + (s1 - s0) * k / n, f = net.at(r, s, {}), x = f.x - f.tz * sd * (r.half + 1), z = f.z + f.tx * sd * (r.half + 1), bridge = r.bridges.some(b => s > b.s0 - 1 && s < b.s1 + 1);
      const ok = !bridge && !crossing(x, z, r, 0.12) && !crossing(f.x - f.tz * sd * (r.half + 0.05), f.z + f.tx * sd * (r.half + 0.05), r, 0.05);
      if (ok && was) {
        const a = was, g = f, e0 = r.half + 0.02, e1 = e0 + 0.16, e2 = e0 + W, q = (e, u, y) => P(c, u, sd * e, u.y + y), order = sd > 0 ? [a, g] : [g, a], [A, B] = order, t = order === null ? 0 : s;
        M.quad(q(e0, B, -0.12), q(e0, A, -0.12), q(e0, A, h), q(e0, B, h), curb, [t, 0, t + 1, 0.25]);
        M.quad(q(e0, A, h), q(e1, A, h), q(e1, B, h), q(e0, B, h), curb, [0, t, 0.16, t + 1]);
        M.quad(q(e1, A, h - 0.004), q(e2, A, h - 0.004), q(e2, B, h - 0.004), q(e1, B, h - 0.004), pav, [0, s, W - 0.16, s + 1]);
        M.quad(q(e2, A, h), q(e2, A, -0.3), q(e2, B, -0.3), q(e2, B, h), curb);
      }
      was = ok ? f : null;
    }
  }

  for (const [x, z, y, yaw] of places.lamps) {
    const c = cellAt(x, z), dx = Math.sin(yaw), dz = Math.cos(yaw);
    c.jobs.push(M => {
      const m = mat('plain', [0.03, 0.036, 0.034], 1, 0.6), X = x - c.x, Z = z - c.z;
      M.beam([X, y - 0.3, Z], [X, y + 0.75, Z], 0.1, m, 8); M.beam([X, y + 0.7, Z], [X, y + 4.6, Z], [0.06, 0.045], m, 8);
      M.beam([X, y + 4.5, Z], [X + dx * 0.55, y + 4.95, Z + dz * 0.55], 0.03, m, 5);
      M.beam([X + dx * 0.55, y + 4.98, Z + dz * 0.55], [X + dx * 0.55, y + 4.72, Z + dz * 0.55], [0.07, 0.26], m, 10); M.beam([X + dx * 0.55, y + 4.72, Z + dz * 0.55], [X + dx * 0.55, y + 4.6, Z + dz * 0.55], [0.17, 0.09], mat('glow', [1, 0.74, 0.42]), 8);
    });
    solids.push({ x, z, box: [0.08, 2.3, 0.08], y: y + 2.2, yaw, surface: 'concrete' });
  }

  for (const [id, list] of Object.entries(places.rails)) {
    const r = net.road(id), steel = mat('plain', [0.36, 0.375, 0.38], 1, 0.62), wood = r.surface !== 'asphalt';
    for (const [a, b, sd] of list) for (let s = a; s < b - 0.5; s += 24) {
      const e = Math.min(b, s + 24), q = net.at(r, (s + e) / 2, {}), c = cellAt(q.x, q.z), off = sd * (r.half + 0.55), n = Math.max(1, Math.round((e - s) / 2)), G = Array.from({ length: n + 1 }, (_, k) => net.at(r, s + (e - s) * k / n, {}));
      c.jobs.push(M => {
        const m = wood ? mat('board', [1.1, 0.95, 0.8]) : steel;
        for (let k = 0; k < n; k++) {
          const f = G[k], g = G[k + 1], A = P(c, f, off, f.y), B = P(c, g, off, g.y), yaw = Math.atan2(f.tx, f.tz);
          if (wood) { if (k % 2 === 0) M.box(A[0], A[1] - 0.6, A[2], 0.17, 1.5, 0.17, m, { yaw, skip: 'u' }); for (const y of [0.42, 0.78]) M.beam([A[0], A[1] + y, A[2]], [B[0], B[1] + y, B[2]], 0.075, m, 6); continue; }
          if (k % 2 === 0) M.box(A[0] - f.tz * sd * 0.12, A[1] - 0.6, A[2] + f.tx * sd * 0.12, 0.07, 1.28, 0.12, m, { yaw, skip: 'u' });
          const prof = [[0.02, 0.4], [-0.06, 0.45], [-0.06, 0.51], [0.02, 0.555], [-0.06, 0.6], [-0.06, 0.66], [0.02, 0.71]], O = (u, [o, y]) => P(c, u, off + sd * o, u.y + y);
          for (let i = 0; i < 6; i++) { const [L, R] = sd > 0 ? [g, f] : [f, g]; M.quad(O(L, prof[i]), O(R, prof[i]), O(R, prof[i + 1]), O(L, prof[i + 1]), m); M.quad(O(R, prof[i]), O(L, prof[i]), O(L, prof[i + 1]), O(R, prof[i + 1]), { ...m, ao: 0.8 }); }
        }
      });
      for (let k = 0; k < n; k += 2) {
        const f = G[k], g = G[Math.min(n, k + 2)], pts = [];
        for (const u of [f, g]) for (const o of [off - 0.06, off + 0.12]) for (const y of [-0.1, 0.78]) pts.push(u.x - u.tz * o, u.y + y, u.z + u.tx * o);
        solids.push({ x: (f.x + g.x) / 2, z: (f.z + g.z) / 2, pts: Float32Array.from(pts), surface: wood ? 'wood' : 'concrete' });
      }
    }
  }

  for (const row of places.poles) row.forEach(([x, y, z], i) => {
    const c = cellAt(x, z), next = row[i + 1], prev = row[i - 1], a = next || prev, yaw = Math.atan2(a[0] - x, a[2] - z), H = 8.4, ax = Math.cos(yaw), az = -Math.sin(yaw);
    solids.push({ x, z, box: [0.13, 4, 0.13], y: y + 3.6, yaw, surface: 'wood' });
    c.jobs.push(M => {
      const m = mat('board', [0.7, 0.6, 0.5]), X = x - c.x, Z = z - c.z, wire = mat('plain', [0.015, 0.015, 0.016], 1, 0.4);
      M.beam([X, y - 1, Z], [X, y + H, Z], [0.15, 0.1], m, 8); M.box(X, y + H - 0.75, Z, 1.9, 0.11, 0.1, m, { yaw });
      for (const o of [-0.85, 0, 0.85]) M.beam([X + ax * o, y + H - 0.64, Z + az * o], [X + ax * o, y + H - 0.44, Z + az * o], 0.045, mat('plain', [0.5, 0.52, 0.48], 1, 0.8), 6);
      if (!next || Math.hypot(next[0] - x, next[2] - z) > 90) return;
      const [nx, ny, nz] = [next[0] - c.x, next[1], next[2] - c.z];
      for (const o of [-0.85, 0, 0.85]) { let p = null; for (let k = 0; k <= 8; k++) { const t = k / 8, sag = 4 * t * (1 - t) * 0.75, q = [X + (nx - X) * t + ax * o, y + H - 0.44 + (ny - y) * t - sag, Z + (nz - Z) * t + az * o]; if (p) M.beam(p, q, 0.014, wire, 3); p = q; } }
    });
  });

  for (const [id, list] of Object.entries(places.fences)) {
    const r = net.road(id);
    for (const [a, b, sd, wire] of list) for (let s = a; s < b - 1; s += 30) {
      const e = Math.min(b, s + 30), q = net.at(r, (s + e) / 2, {}), c = cellAt(q.x, q.z), off = sd * (r.half + 3.1), n = Math.max(1, Math.round((e - s) / 3));
      c.jobs.push(M => {
        const age = hash(s * 0.37 + a), m = mat('board', [0.95 + 0.4 * age, 0.86 + 0.42 * age, 0.76 + 0.46 * age]), line = mat('plain', [0.2, 0.2, 0.2], 1, 0.5);
        let was = null;
        for (let k = 0; k <= n; k++) {
          const f = net.at(r, s + (e - s) * k / n, {}), h = hash(s + k * 1.7), x = f.x - f.tz * off + (h - 0.5) * 0.12, z = f.z + f.tx * off + (hash(s + k * 3.1) - 0.5) * 0.12, y = land(x, z), X = x - c.x, Z = z - c.z, H = wire ? 1.12 : 1.18, lean = (h - 0.5) * 0.09;
          if (k < n || e === b) M.beam([X, y - 0.4, Z], [X + lean, y + H + (h - 0.5) * 0.08, Z - lean], wire ? 0.05 : 0.062, m, 6);
          if (was) for (const [i, t] of (wire ? [0.35, 0.68, 1.02] : [0.52, 0.98]).entries()) {
            const d = wire ? 0 : (hash(s + k * 5.3 + i) - 0.5) * 0.07;
            if (wire) M.beam([was[0], was[1] + t, was[2]], [X, y + t, Z], 0.006, line, 3); else M.beam([was[0], was[1] + t + d, was[2]], [X, y + t - d, Z], 0.048, m, 5);
          }
          was = [X, y, Z];
        }
      });
    }
  }

  for (const [x, z, yaw] of places.bales) {
    const c = cellAt(x, z), y0 = ground(x, z);
    solids.push({ x, z, box: [0.62, 0.7, 0.55], y: y0 + 0.65, yaw, surface: 'dirt' });
    c.jobs.push(M => {
      const y = land(x, z) + 0.68, sn = Math.sin(yaw), cs = Math.cos(yaw), X = x - c.x, Z = z - c.z, t = 0.92 + 0.2 * hash(x), side = mat('hay', [t, t * 0.97, t * 0.9]), N = 18, R = 0.74, W = 0.62;
      const at = (a, u, k = 1) => [X + cs * u + sn * Math.sin(a) * R * k, y + Math.cos(a) * R * k, Z - sn * u + cs * Math.sin(a) * R * k];
      for (let k = 0; k < N; k++) {
        const a = k / N * 2 * Math.PI, b = (k + 1) / N * 2 * Math.PI, s = a * R, e = b * R;
        M.quad(at(a, -W), at(b, -W), at(b, W), at(a, W), side, [s, 0, e, W * 2]);
        for (const g of [-1, 1]) for (const [p, q] of [[1, 0.5], [0.5, 0]]) { const P = [at(a, g * W, p), at(b, g * W, p), at(b, g * W, q), at(a, g * W, q)]; M.quad(...(g > 0 ? P : [P[1], P[0], P[3], P[2]]), { ...side, ao: 0.86 }, [s * 2, p, e * 2, q]); }
      }
    });
  }

  for (const q of signs) { const c = cellAt(q.x, q.z); c.jobs.push(M => drawSign(M, q, q.x - c.x, q.z - c.z)); }

  const list = [...cells.values()];
  const update = (x, z, until) => {
    for (const c of list) {
      const d = Math.hypot(c.x - x, c.z - z);
      if (c.mesh && d > REACH + 120) { for (const m of c.mesh) { m.parent.remove(m); m.geometry.dispose(); } c.mesh = null; }
    }
    let best = null, bd = REACH;
    for (const c of list) if (!c.mesh) { const d = Math.hypot(c.x - x, c.z - z); if (d < bd) { bd = d; best = c; } }
    if (!best) return;
    const w = best.work ||= { M: new Mesher(4000), N: new Mesher(1000), j: 0, k: 0 };
    while (w.j < best.jobs.length && performance.now() < until) best.jobs[w.j++](w.M);
    while (w.j >= best.jobs.length && w.k < best.marks.length && performance.now() < until) best.marks[w.k++](w.N);
    if (w.j < best.jobs.length || w.k < best.marks.length) return;
    best.mesh = [];
    if (w.M.n) best.mesh.push(put(w.M, best.x, best.z));
    if (w.N.n) best.mesh.push(put(w.N, best.x, best.z, { cast: false, material: skin.decal }));
    for (const m of best.mesh) m.updateMatrixWorld(true);
    best.work = null;
  };
  return { update, cells };
}
