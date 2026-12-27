import * as THREE from 'three';
import { SURFACES } from '../../vehicle/tire.js';
import { ORIGIN } from '../origin.js';
import { MAP_SIZE } from '../terrain.js';
import { mat } from './mesher.js';
import { drawSign } from './signs.js';

const EDGE = MAP_SIZE / 2 - 4, UP = new THREE.Vector3(0, 1, 0), hash = v => { const s = Math.sin(v * 12.9898) * 43758.5453; return s - Math.floor(s); };
const turnTo = (yaw, pitch = 0) => new THREE.Quaternion().setFromAxisAngle(UP, yaw).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch));

function fencePanel(r, net, off, s, e, seed, wire, last) {
  const at = (u, k) => { const f = net.at(r, u, {}); return [f.x - f.tz * off + (hash(seed + k * 1.7) - 0.5) * 0.12, f.z + f.tx * off + (hash(seed + k * 3.1) - 0.5) * 0.12]; }, A = at(s, 0), B = at(e, 1), H = wire ? 1.12 : 1.18, age = hash(Math.floor(seed / 97));
  return {
    kind: 'log', surface: 'wood', x: (A[0] + B[0]) / 2, z: (A[1] + B[1]) / 2, m: wire ? 14 : 30, size: 0.3, grip: wire ? 1500 : 2600,
    place(land) {
      const ya = land(...A), yb = land(...B), L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      this.a = [A[0] - this.x, (ya - yb) / 2 - 0.6, A[1] - this.z]; this.b = [B[0] - this.x, (yb - ya) / 2 - 0.6, B[1] - this.z];
      return { y: (ya + yb) / 2 + 0.6, half: [0.05, 0.55, L / 2], turn: turnTo(Math.atan2(B[0] - A[0], B[1] - A[1]), -Math.atan2(yb - ya, L)) };
    },
    draw(M) {
      const m = mat('board', [0.95 + 0.4 * age, 0.86 + 0.42 * age, 0.76 + 0.46 * age]), { a, b } = this;
      for (const [p, k] of last ? [[a, 0], [b, 1]] : [[a, 0]]) { const h = hash(seed + k * 1.7), t = (h - 0.5) * 0.09; M.beam([p[0], p[1] - 0.4, p[2]], [p[0] + t, p[1] + H + (h - 0.5) * 0.08, p[2] - t], wire ? 0.05 : 0.062, m, 6); }
      if (wire) for (const t of [0.35, 0.68, 1.02]) M.beam([a[0], a[1] + t, a[2]], [b[0], b[1] + t, b[2]], 0.006, mat('plain', [0.2, 0.2, 0.2], 1, 0.5), 3);
      else for (const [i, t] of [0.52, 0.98].entries()) { const d = (hash(seed + 5.3 + i) - 0.5) * 0.07; M.beam([a[0], a[1] + t + d, a[2]], [b[0], b[1] + t - d, b[2]], 0.048, m, 5); }
    },
  };
}

function bale([x, z, yaw]) {
  const R = 0.74, W = 0.62, N = 18, sn = Math.sin(yaw), cs = Math.cos(yaw), at = (a, u, k = 1) => [cs * u + sn * Math.sin(a) * R * k, Math.cos(a) * R * k, -sn * u + cs * Math.sin(a) * R * k];
  return {
    kind: 'log', surface: 'wood', x, z, m: 330, size: 0.5, grip: 300,
    place: land => ({ y: land(x, z) + 0.7, turn: null, pts: Float32Array.from(Array.from({ length: 12 }, (_, k) => [...at(k / 6 * Math.PI, -W), ...at(k / 6 * Math.PI, W)]).flat()) }),
    draw(M) {
      const t = 0.92 + 0.2 * hash(x), side = mat('hay', [t, t * 0.97, t * 0.9]);
      for (let k = 0; k < N; k++) {
        const a = k / N * 2 * Math.PI, b = (k + 1) / N * 2 * Math.PI, s = a * R, e = b * R;
        M.quad(at(a, -W), at(b, -W), at(b, W), at(a, W), side, [s, 0, e, W * 2]);
        for (const g of [-1, 1]) for (const [p, q] of [[1, 0.5], [0.5, 0]]) { const P = [at(a, g * W, p), at(b, g * W, p), at(b, g * W, q), at(a, g * W, q)]; M.quad(...(g > 0 ? P : [P[1], P[0], P[3], P[2]]), { ...side, ao: 0.86 }, [s * 2, p, e * 2, q]); }
      }
    },
  };
}

function sign(q) {
  const H = q.up + q.h, hw = q.two ? q.w / 2 : 0.06;
  return {
    kind: 'sign', surface: 'concrete', x: q.x, z: q.z, m: q.two ? 22 : 9, size: 0.2, grip: q.two ? 2600 : 1300,
    place: land => ({ y: land(q.x, q.z) + H / 2, half: [hw, H / 2, 0.04], turn: turnTo(q.yaw) }),
    draw(M) { drawSign(M, { ...q, y: -H / 2 }, 0, 0); },
  };
}

export function looseThings({ RAPIER, movers, stream, group, net, places, signs, land, cellAt, put, Mesher }) {
  const items = [];
  for (const [id, list] of Object.entries(places.fences)) {
    const r = net.road(id);
    for (const [a, b, sd, wire] of list) { const n = Math.max(1, Math.round((b - a) / 3)); for (let k = 0; k < n; k++) items.push(fencePanel(r, net, sd * (r.half + 3.1), a + (b - a) * k / n, a + (b - a) * (k + 1) / n, Math.floor(a) * 97 + k * 0.618, wire, k === n - 1)); }
  }
  for (const b of places.bales) items.push(bale(b));
  for (const q of signs) items.push(sign(q));

  const inside = p => Math.abs(p.x - ORIGIN.x) < EDGE && Math.abs(p.z - ORIGIN.z) < EDGE;
  const spot = p => { if (!p.at || (p.rough && inside(p))) { p.rough = !inside(p); p.at = p.place(land); } return p.at; };
  const hide = p => {
    const g = p.cell.mesh?.[0]?.geometry, a = g?.attributes.position;
    if (!p.span || !a) return;
    const [n0, n1] = p.span, A = a.array;
    for (let k = n0; k < n1; k++) { A[k * 3] = A[n0 * 3]; A[k * 3 + 1] = A[n0 * 3 + 1]; A[k * 3 + 2] = A[n0 * 3 + 2]; }
    a.addUpdateRange(n0 * 3, (n1 - n0) * 3); a.needsUpdate = true;
  };
  const write = p => (at, q) => {
    if (!p.mesh) { const M = new Mesher(200); p.draw(M); p.mesh = put(M, 0, 0); hide(p); }
    p.mesh.position.set(at.x + ORIGIN.x, at.y, at.z + ORIGIN.z); p.mesh.quaternion.copy(q); p.mesh.updateMatrix(); p.mesh.updateMatrixWorld(true);
  };

  items.forEach((p, i) => {
    const c = p.cell = cellAt(p.x, p.z);
    c.loose = true;
    c.jobs.push(M => {
      const n0 = M.n, at = spot(p);
      if (p.rough) c.rough = true;
      M.at(p.x - c.x, at.y, p.z - c.z); p.draw(M); M.at(0, 0, 0);
      p.span = [n0, M.n];
    });
    (c.things ||= []).push(p);
    p.key = `a${i}`;
  });

  return {
    built(c) { for (const p of c.things || []) if (p.mesh) hide(p); },
    moved() {
      for (const p of items) {
        if (!inside(p)) continue;
        const at = spot(p), half = at.half, v = half ? 8 * half[0] * half[1] * half[2] : 2.1;
        const it = p.it ||= movers.make({ movers, key: p.key, kind: p.kind, shape: () => (half ? RAPIER.ColliderDesc.cuboid(...half) : RAPIER.ColliderDesc.convexHull(at.pts)), m: p.m, rho: p.m / v, mu: 0.7, size: p.size, grip: p.grip, write: write(p) });
        it.turn = at.turn;
        if (!it.moved) { it.x = p.x - ORIGIN.x; it.y = at.y; it.z = p.z - ORIGIN.z; }
        movers.restore(it);
        stream.add(it.x, it.z, null, SURFACES[p.surface], it);
      }
    },
  };
}
