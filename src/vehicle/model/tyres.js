import * as THREE from 'three';
import { TREADS } from './treadData.js';
import { sectionMap, WALL } from './carcass.js';

const EDGE = 0.034, WALLS = 22;
const RINGS = [[-0.14, 0.0048], [0.03, 0.0026], [0.17, 0.0008], [0.85, -0.0004], [0.955, -0.0011], [1, -0.0028]];
const LOW = [[-0.3, 0.0022], [0.5, 0.0006], [1, -0.0012]];
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function tyreShape(kind) {
  const T = TREADS[kind], [rb, xb] = T.bead, [re, xe] = T.shoulder;
  const wall = T.wall.map(([t, x]) => [rb + (re - rb) * t, x * T.half]);
  wall[0] = [rb, xb];
  wall.push([re, xe]);
  const crown = x => T.crown[2] * smooth(T.crown[0], T.crown[1], Math.abs(x)) + 0.0012 * Math.min(1, Math.abs(x) / T.crown[0]) ** 2;
  const floorAt = x => T.R - T.depth - crown(x) * 0.8;
  const wallX = r => { for (let i = 1; i < wall.length; i++) if (r <= wall[i][0]) { const [a, x] = wall[i - 1], [b, y] = wall[i]; return lerp(x, y, (r - a) / (b - a)); } return xe; };
  const under = x => {
    const a = Math.abs(x);
    if (a <= T.edge) return floorAt(a);
    if (a <= xe) return lerp(floorAt(T.edge), re, (a - T.edge) / (xe - T.edge));
    for (let i = wall.length - 1; i > 0; i--) { const [r1, x1] = wall[i], [r0, x0] = wall[i - 1]; if (a <= x0) return lerp(r1, r0, (a - x1) / Math.max(1e-6, x0 - x1)); if (x0 < x1) return r1; }
    return re;
  };
  const chord = Math.hypot(re - rb, xe - xb), bulge = Math.max(...wall.map(([r, x]) => ((x - xb) * (re - rb) - (r - rb) * (xe - xb)) / chord));
  const bend = 2 * Math.atan(2 * bulge / chord);
  return { ...T, kind, wall, rb, xb, re, xe, crown, floorAt, wallX, under, bend, cord: chord * bend / Math.sin(bend) };
}

function outline(poly, round) {
  const n = poly.length, out = [];
  let area = 0;
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const P = area > 0 ? poly : poly.slice().reverse();
  const dir = i => { const a = P[(i + n) % n], b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, l]; };
  for (let i = 0; i < n; i++) {
    const p = P[i], a = dir(i - 1), b = dir(i), turn = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
    const t = Math.min(round * Math.tan(Math.abs(turn) / 2) + round * 0.35, 0.42 * Math.min(a[2], b[2]));
    const p0 = [p[0] - a[0] * t, p[1] - a[1] * t], p1 = [p[0] + b[0] * t, p[1] + b[1] * t];
    const n0 = [a[1], -a[0]], n1 = [b[1], -b[0]], m = [n0[0] + n1[0], n0[1] + n1[1]], l = Math.hypot(m[0], m[1]) || 1;
    out.push([...p0, ...n0]);
    if (Math.abs(turn) > 0.35) out.push([p0[0] * 0.25 + p[0] * 0.5 + p1[0] * 0.25, p0[1] * 0.25 + p[1] * 0.5 + p1[1] * 0.25, m[0] / l, m[1] / l]);
    out.push([...p1, ...n1]);
    const q = dir(i), c = dir(i + 1), next = Math.atan2(q[0] * c[1] - q[1] * c[0], q[0] * c[0] + q[1] * c[1]);
    const t2 = Math.min(round * Math.tan(Math.abs(next) / 2) + round * 0.35, 0.42 * Math.min(q[2], c[2])), run = q[2] - t - t2, cuts = Math.ceil(run / EDGE);
    for (let k = 1; k < cuts; k++) { const s = t + run * k / cuts; out.push([p[0] + q[0] * s, p[1] + q[1] * s, ...n1]); }
  }
  return out;
}

function corners(poly, round, edge) {
  let area = 0;
  poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1]; });
  const P = area > 0 ? poly : poly.slice().reverse(), n = P.length, out = [];
  P.forEach((p, i) => {
    const a = P[(i + n - 1) % n], b = P[(i + 1) % n], l = Math.hypot(p[0] - a[0], p[1] - a[1]), m = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const x = (p[1] - a[1]) / l + (b[1] - p[1]) / m, y = -(p[0] - a[0]) / l - (b[0] - p[0]) / m, k = Math.hypot(x, y) || 1, q = 0.6 * round * Math.min(1, 2 / k - 1);
    out.push([p[0] - x / k * q, p[1] - y / k * q, x / k, y / k]);
    for (let c = 1, cuts = Math.ceil(m / edge); c < cuts; c++) out.push([lerp(p[0], b[0], c / cuts), lerp(p[1], b[1], c / cuts), (b[1] - p[1]) / m, -(b[0] - p[0]) / m]);
  });
  return out;
}

function fill(ring, edge) {
  const pts = ring.map(p => new THREE.Vector2(p[0], p[1])), tris = THREE.ShapeUtils.triangulateShape(pts, []);
  for (let guard = 0; guard < 400; guard++) {
    const at = new Map();
    let far = edge * edge * 1.7, cut = null;
    tris.forEach((t, k) => { for (let c = 0; c < 3; c++) { const a = t[c], b = t[(c + 1) % 3], key = a < b ? a * 4096 + b : b * 4096 + a; (at.get(key) || at.set(key, []).get(key)).push([k, c]); } });
    for (const [key, uses] of at) if (uses.length === 2) { const a = Math.floor(key / 4096), b = key % 4096, l = pts[a].distanceToSquared(pts[b]); if (l > far) { far = l; cut = [a, b, uses]; } }
    if (!cut) break;
    const m = pts.length;
    pts.push(pts[cut[0]].clone().lerp(pts[cut[1]], 0.5));
    for (const [k, c] of cut[2]) { const t = tris[k], a = t[c], b = t[(c + 1) % 3], d = t[(c + 2) % 3]; tris[k] = [a, m, d]; tris.push([m, b, d]); }
  }
  return { pts, tris };
}

class Mesh {
  constructor(fine) { this.fine = fine; this.p = []; this.lug = []; this.t = []; this.g = []; }
  add(v, lug) { this.p.push(v); this.lug.push(lug); return this.p.length - 1; }
  tri(a, b, c, g) { this.t.push([a, b, c]); this.g.push(g); }
}

function solid(M, poly, round, all, place, lugOf, g, flip, edge = 1e3) {
  const { fine } = M, rings = fine ? all : all.length > 3 ? [all[0], ...all.slice(-2)] : [all[0], all.at(-1)];
  const O = fine ? outline(poly, round) : corners(poly, round, edge), n = O.length, rows = rings.map(([h, off]) => O.map(([x, y, nx, ny]) => { const a = x + nx * off, b = y + ny * off; return M.add(place(a, b, h), lugOf(h, a)); }));
  const tri = (a, b, c, s) => (flip ? M.tri(a, c, b, s) : M.tri(a, b, c, s));
  for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(rows[k][i], rows[k][j], rows[k + 1][j], g); tri(rows[k][i], rows[k + 1][j], rows[k + 1][i], g); }
  const [h, off] = rings.at(-1), { pts, tris } = fill(O.map(([x, y, nx, ny]) => [x + nx * off, y + ny * off]), fine ? EDGE : edge), top = rows.at(-1);
  const id = pts.map((p, i) => (i < n ? top[i] : M.add(place(p.x, p.y, h), lugOf(h, p.x))));
  for (const [a, b, c] of tris) tri(id[a], id[b], id[c], g);
}

function normals(M, crease) {
  const { p, t } = M, F = t.map(([a, b, c]) => { const n = new THREE.Vector3().subVectors(p[b], p[a]).cross(new THREE.Vector3().subVectors(p[c], p[a])), area = n.length(); return { n: n.divideScalar(area || 1), area }; });
  const at = Array.from(p, () => []);
  t.forEach((q, k) => { for (const v of q) at[v].push(k); });
  const pos = [], nrm = [], lug = [], idx = [], made = new Map(), v = new THREE.Vector3();
  t.forEach((q, k) => {
    for (const i of q) {
      v.set(0, 0, 0);
      for (const f of at[i]) if (F[f].n.dot(F[k].n) > crease) v.addScaledVector(F[f].n, F[f].area);
      v.normalize();
      const key = `${i},${Math.round(v.x * 40)},${Math.round(v.y * 40)},${Math.round(v.z * 40)}`;
      let id = made.get(key);
      if (id === undefined) { id = lug.length; made.set(key, id); pos.push(p[i].x, p[i].y, p[i].z); nrm.push(v.x, v.y, v.z); lug.push(M.lug[i]); }
      idx.push(id);
    }
  });
  return { pos, nrm, lug, idx };
}

function pitchOf(S, fine) {
  const step = Math.PI * 2 / S.n, M = new Mesh(fine);
  const at = (x, r, a) => new THREE.Vector3(x, r * Math.cos(a), r * Math.sin(a));
  const top = x => S.R - S.crown(x);
  const turn = side => (S.vee ? 1 : side), front = side => S.vee && side < 0;
  const block = (b, rings, h1, side, g) => {
    const mid = (b.at[1] + (side < 0 ? 0.5 : 0)) * step;
    solid(M, b.poly, b.round, rings, (p, q, h) => {
      const x = b.at[0] + p, lo = S.under(x), hi = lo + (top(x) - lo) * h1, r = h < 0 ? lo + h * S.depth : lerp(lo, hi, h);
      return at(side * x, r, mid + turn(side) * q / S.R);
    }, h => Math.max(0, h) * h1, g, !front(side));
  };
  for (const side of [1, -1]) {
    for (const b of S.blocks) if (side > 0 || !b.solo) block(b, RINGS, 1, side, 1);
    for (const b of S.steps) block(b, RINGS.slice(1), b.h, side, 1);
    for (const b of S.bars) block(b, LOW, b.h, side, 1);
    for (const b of S.biters) {
      const mid = (b.off + (side < 0 ? 0.5 : 0)) * step, H = S.re - S.rb;
      solid(M, b.poly.map(([t, q]) => [S.rb + H * t, q]), b.round, [[-0.5, 0.0012], [0.55, 0.0004], [0.86, -0.0006], [1, -0.002]], (r, q, h) => at(side * (S.wallX(r) + b.high * h), r, mid + turn(side) * q / S.R), (h, r) => -Math.max(0.001, (S.re - r) / H), 1, front(side), EDGE * 0.8);
    }
  }
  return normals(M, 0.7);
}

const made = new Map();
export function tyreGeometry(kind) {
  if (made.has(kind)) return made.get(kind);
  const S = tyreShape(kind), step = Math.PI * 2 / S.n, full = pitchOf(S, true), plain = pitchOf(S, false), map = sectionMap(S), seg = S.n * Math.ceil(170 / S.n), ring = [];
  const half = Array.from({ length: WALLS + 1 }, (_, k) => { const [r, x] = k ? map.at(WALL * k / WALLS) : S.wall[0]; return [r, Math.abs(x), k === WALLS ? -0.001 : Math.min(-0.001, -(S.re - r) / (S.re - S.rb))]; });
  for (const k of [1, 0.82, 0.62, 0.42, 0.21, 0]) half.push([S.floorAt(S.edge * k), S.edge * k, 0]);
  for (const [r, x, l] of half) ring.push([r, -x, l]);
  for (const [r, x, l] of half.slice(0, -1).reverse()) ring.push([r, x, l]);
  const rn = ring.map((_, i) => { const a = ring[Math.max(0, i - 1)], b = ring[Math.min(ring.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; });
  const nC = ring.length * seg, nV = (full.lug.length + plain.lug.length) * S.n + nC, pos = new Float32Array(nV * 3), nrm = new Float32Array(nV * 3), lug = new Float32Array(nV), sec = new Float32Array(nV * 3);
  const many = full.idx.length * S.n, wall = (ring.length - 1) * seg * 6, few = plain.idx.length * S.n, idx = new (nV > 65535 ? Uint32Array : Uint16Array)(many + wall + few);
  let v = 0, f = 0;
  const blocks = pitch => {
    const nP = pitch.lug.length, at = Array.from({ length: nP }, (_, i) => map.find(Math.hypot(pitch.pos[i * 3 + 1], pitch.pos[i * 3 + 2]), pitch.pos[i * 3]));
    for (let k = 0; k < S.n; k++) {
      const c = Math.cos(k * step), s = Math.sin(k * step), base = v;
      for (let i = 0; i < nP; i++, v++) {
        const o = i * 3, y = pitch.pos[o + 1], z = pitch.pos[o + 2], ny = pitch.nrm[o + 1], nz = pitch.nrm[o + 2];
        pos[v * 3] = pitch.pos[o]; pos[v * 3 + 1] = y * c - z * s; pos[v * 3 + 2] = y * s + z * c;
        nrm[v * 3] = pitch.nrm[o]; nrm[v * 3 + 1] = ny * c - nz * s; nrm[v * 3 + 2] = ny * s + nz * c;
        lug[v] = pitch.lug[i]; sec.set(at[i], v * 3);
      }
      for (const i of pitch.idx) idx[f++] = base + i;
    }
  };
  blocks(full);
  const base = v, where = ring.map(([r, x]) => map.find(r, x));
  for (let k = 0; k < seg; k++) {
    const a = k / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    ring.forEach(([r, x, l], i) => { pos[v * 3] = x; pos[v * 3 + 1] = r * c; pos[v * 3 + 2] = r * s; nrm[v * 3] = rn[i][1]; nrm[v * 3 + 1] = rn[i][0] * c; nrm[v * 3 + 2] = rn[i][0] * s; sec.set(where[i], v * 3); lug[v++] = l; });
  }
  for (let k = 0; k < seg; k++) for (let i = 0; i + 1 < ring.length; i++) {
    const a = base + k * ring.length + i, b = base + (k + 1) % seg * ring.length + i;
    idx[f++] = a; idx[f++] = b; idx[f++] = b + 1; idx[f++] = a; idx[f++] = b + 1; idx[f++] = a + 1;
  }
  blocks(plain);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('aLug', new THREE.BufferAttribute(lug, 1));
  geo.setAttribute('aSec', new THREE.BufferAttribute(sec, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  geo.boundingSphere.radius *= 1.12;
  geo.userData.shape = S;
  geo.userData.levels = [[0, many + wall], [many, wall + few]];
  geo.setDrawRange(0, many + wall);
  made.set(kind, geo);
  return geo;
}
