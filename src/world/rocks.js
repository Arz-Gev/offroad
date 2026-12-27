import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import { makeSimplex2D, mulberry32, fbm, smoothstep, hyp } from './noise.js';

export const ROCK_LIGHT = [[0.295, 0.287, 0.262], [0.27, 0.26, 0.242], [0.335, 0.255, 0.178], [0.24, 0.236, 0.214]];
export const ROCK_DARK = [[0.17, 0.165, 0.148], [0.155, 0.147, 0.135], [0.21, 0.14, 0.088], [0.13, 0.127, 0.112]];

const kindNoise = makeSimplex2D(9137), grit = makeSimplex2D(99);
export function rockKind(X, Z, x, z, regions, slate = true) {
  let kw = 1, ks = fbm(kindNoise, X * 0.0021 + 31, Z * 0.0021, 2) > 0.05 ? 1 / 3 : 0;
  const sl = slate ? fbm(kindNoise, X * 0.0017 - 17, Z * 0.0017, 2) : 0;
  if (sl > 0.25) { const w = smoothstep(0.25, 0.4, sl) * 4; kw += w; ks += w; }
  for (const r of regions) {
    const d = hyp(x - r.x, z - r.z);
    if (d < r.r1) { const w = smoothstep(r.r1, r.r0, d) * 4; kw += w; ks += w * r.k; }
  }
  return ks / kw;
}

function rockTone(kind, t) {
  const k = Math.max(0, Math.min(1, kind)) * 3, i = Math.min(2, Math.floor(k)), f = k - i;
  return [0, 1, 2].map(c => {
    const a = ROCK_DARK[i][c] * (1 - f) + ROCK_DARK[i + 1][c] * f, b = ROCK_LIGHT[i][c] * (1 - f) + ROCK_LIGHT[i + 1][c] * f;
    return a + (b - a) * t;
  });
}

const balls = new Map();
function ball(detail) {
  if (!balls.has(detail)) {
    const g = new THREE.IcosahedronGeometry(1, detail);
    g.deleteAttribute('normal'); g.deleteAttribute('uv');
    const m = mergeVertices(g);
    balls.set(detail, { dir: m.attributes.position.array, idx: Uint32Array.from(m.index.array) });
  }
  return balls.get(detail);
}

function reach(planes, x, y, z) {
  let m = 1e-9;
  for (let i = 0; i < planes.length; i++) { const p = planes[i], c = (p[0] * x + p[1] * y + p[2] * z) / p[3]; if (c > m) m = c; }
  return 1 / m;
}

function split(rnd) {
  const e = new THREE.Euler((rnd() - 0.5) * 0.5, 0, (rnd() - 0.5) * 0.5), planes = [], v = new THREE.Vector3();
  for (let a = 0; a < 3; a++) for (const s of [1, -1]) {
    v.set(a === 0 ? s : 0, a === 1 ? s : 0, a === 2 ? s : 0).applyEuler(e);
    v.x += (rnd() - 0.5) * 0.4; v.y += (rnd() - 0.5) * 0.4; v.z += (rnd() - 0.5) * 0.4;
    v.normalize();
    planes.push([v.x, v.y, v.z, 0.78 + rnd() * 0.22]);
  }
  const { dir } = ball(2);
  for (let k = 0, n = 9 + Math.floor(rnd() * 5); k < n; k++) {
    const a = rnd() * Math.PI * 2, y = (rnd() - 0.35) * 1.5, h = Math.sqrt(Math.max(0.05, 1 - Math.min(0.95, y * y)));
    v.set(Math.cos(a) * h, y, Math.sin(a) * h).normalize();
    let far = 0;
    for (let i = 0; i < dir.length; i += 3) { const c = dir[i] * v.x + dir[i + 1] * v.y + dir[i + 2] * v.z; if (c > 0) far = Math.max(far, c * reach(planes, dir[i], dir[i + 1], dir[i + 2])); }
    planes.push([v.x, v.y, v.z, far * (0.74 + rnd() * 0.2)]);
  }
  return planes;
}

function corners(planes) {
  const hull = new ConvexHull().setFromPoints(planes.map(p => new THREE.Vector3(p[0], p[1], p[2]).divideScalar(p[3]))), out = [], seen = new Set();
  for (const f of hull.faces) {
    if (f.constant < 1e-6) continue;
    const p = f.normal.clone().divideScalar(f.constant), key = p.toArray().map(q => Math.round(q * 500)).join();
    if (!seen.has(key)) { seen.add(key); out.push(p); }
  }
  return out;
}

const detailOf = r => r < 0.5 ? 4 : r < 0.9 ? 5 : r < 1.6 ? 8 : r < 2.6 ? 10 : 12;

function skin(planes, detail, m, r, off) {
  const { dir, idx } = ball(detail), n = dir.length / 3, pos = new Float32Array(dir.length), v = new THREE.Vector3();
  const worn = Math.min(0.05, 0.034 / Math.pow(r, 0.75)), pit = Math.min(0.03, 0.035 / r);
  for (let i = 0; i < n; i++) {
    const x = dir[i * 3], y = dir[i * 3 + 1], z = dir[i * 3 + 2], near = reach(planes, x, y, z), edge = 1 / (near + worn * 6);
    let s = 0;
    for (let k = 0; k < planes.length; k++) { const p = planes[k], q = (p[0] * x + p[1] * y + p[2] * z) / p[3]; if (q > edge) s += Math.exp((near - 1 / q) / worn); }
    const rad = (near - worn * Math.log(s)) * (1 - pit * (0.5 + 0.5 * fbm(grit, x * 2.3 + off, z * 2.3 + y * 1.7 + off, 2)));
    v.set(x * rad, y * rad, z * rad).applyMatrix4(m).toArray(pos, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return { pos, nrm: g.attributes.normal.array, idx };
}

function buildRock({ seed, r, size }, turn) {
  const rnd = mulberry32(seed), planes = split(rnd), rim = corners(planes);
  const box = new THREE.Box3().setFromPoints(rim), c = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  for (const p of planes) p[3] -= p[0] * c.x + p[1] * c.y + p[2] * c.z;
  const m = new THREE.Matrix4().makeRotationFromQuaternion(turn).scale(new THREE.Vector3(size[0] / half.x, size[1] / half.y, size[2] / half.z));
  const pts = new Float32Array(rim.length * 3), off = rnd() * 100;
  rim.forEach((p, i) => p.sub(c).applyMatrix4(m).toArray(pts, i * 3));
  return { near: skin(planes, detailOf(r), m, r, off), far: skin(planes, 2, m, r, off), pts };
}

const FOOT = [0.52, 0.44, 0.35], around = Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)]);
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
const ROCK_CELL = 96;

function pack(terrain, made, lod) {
  let nv = 0, ni = 0;
  for (const { g } of made) { nv += g[lod].pos.length / 3; ni += g[lod].idx.length; }
  const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 4), col = new Uint8Array(nv * 4), idx = new Uint32Array(ni), cells = [];
  let v = 0, i = 0, cell = null, box = null;
  const close = () => { if (cell) Object.assign(cell, { nv: v - cell.v, ni: i - cell.i, x: (box[0] + box[3]) / 2, y: (box[1] + box[4]) / 2, z: (box[2] + box[5]) / 2, r: Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) / 2 }); };
  for (const { k, g, y, key, tone, lush, top } of made) {
    if (!cell || cell.key !== key) { close(); cells.push(cell = { key, v, i }); box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; }
    const s = g[lod], n = s.pos.length / 3, deep = 0.12 + 0.12 * Math.min(1, k.r);
    for (let a = 0; a < n; a++) {
      const o = (v + a) * 3, c = (v + a) * 4, x = pos[o] = s.pos[a * 3] + k.x, py = pos[o + 1] = s.pos[a * 3 + 1] + y, z = pos[o + 2] = s.pos[a * 3 + 2] + k.z;
      if (x < box[0]) box[0] = x; if (x > box[3]) box[3] = x; if (py < box[1]) box[1] = py; if (py > box[4]) box[4] = py; if (z < box[2]) box[2] = z; if (z > box[5]) box[5] = z;
      const soil = py > top ? 0 : 1 - smoothstep(-0.02, deep, py - terrain.heightAt(x, z) + 0.05 * Math.sin(x * 7.3 + z * 5.1));
      for (let q = 0; q < 3; q++) { nrm[c + q] = Math.round(127 * s.nrm[a * 3 + q]); col[c + q] = Math.round(255 * Math.min(1, tone[q] * (1 + (FOOT[q] - 1) * soil))); }
      col[c + 3] = Math.round(255 * lush);
    }
    for (let a = 0; a < s.idx.length; a++) idx[i + a] = s.idx[a] + v - cell.v;
    v += n; i += s.idx.length;
  }
  close();
  return { pos, nrm, col, idx, cells };
}

export function bakeRocks(terrain, list, kindAt, lushAt) {
  const made = list.map(k => {
    const turn = new THREE.Quaternion().setFromEuler(_e.set(k.lean, 0, 0)).multiply(_q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, k.yaw));
    const g = buildRock(k, turn), rnd = mulberry32(k.seed ^ 0x51ed27);
    let foot = terrain.heightAt(k.x, k.z), top = foot, low = 0, side = 0;
    for (let i = 0; i < g.pts.length; i += 3) { low = Math.min(low, g.pts[i + 1]); side = Math.max(side, hyp(g.pts[i], g.pts[i + 2])); }
    for (const [a, b] of around) {
      foot = Math.min(foot, terrain.heightAt(k.x + a * side * 0.62, k.z + b * side * 0.62));
      top = Math.max(top, terrain.heightAt(k.x + a * side, k.z + b * side));
    }
    const tone = rockTone(kindAt(k.x, k.z), 0.22 + rnd() * 0.5), gain = 0.9 + rnd() * 0.22, warm = (rnd() - 0.5) * 0.08;
    return { k, g, y: foot - low - k.sink * k.size[1], side, top: top + 0.5, tone: tone.map((t, q) => t * gain * (1 + warm * (1 - q))), lush: lushAt(k.x, k.z), key: Math.floor(k.x / ROCK_CELL) * 1000 + Math.floor(k.z / ROCK_CELL) };
  }).sort((a, b) => a.key - b.key);
  return { near: pack(terrain, made, 'near'), far: pack(terrain, made, 'far'), hulls: made.map(({ k, g, y, side }) => ({ x: k.x, y, z: k.z, r: side, pts: g.pts, id: k.id, size: k.r, sink: k.sink, half: k.size, near: g.near.pos.length / 3, far: g.far.pos.length / 3 })) };
}
