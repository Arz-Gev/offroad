import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

const FACES = [
  [[1, 0, 0], [2, 1, 0], [1, 2, 1]], [[-1, 0, 0], [2, 1, 1], [1, 2, 1]],
  [[0, 1, 0], [0, 2, 1], [2, 0, 0]], [[0, -1, 0], [0, 2, 1], [2, 0, 1]],
  [[0, 0, 1], [0, 1, 1], [1, 0, 1]], [[0, 0, -1], [0, 1, 0], [1, 0, 1]],
];
const rounds = new Map();
function rounding(seg) {
  if (rounds.has(seg)) return rounds.get(seg);
  const cuts = seg * 2 + 1, p = new THREE.BoxGeometry(1, 1, 1, cuts, cuts, cuts).toNonIndexed().attributes.position.array, n = p.length / 3;
  const R = { n, sign: Float64Array.from(p, Math.sign), dir: new Float64Array(n * 3), turn: new Float64Array(n * 2), plus: new Uint8Array(n * 2) }, v = new THREE.Vector3(), q = new THREE.Vector3(), out = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.set(...[0, 1, 2].map(k => p[i * 3 + k] - R.sign[i * 3 + k] * 0.5 / cuts)).normalize().toArray(R.dir, i * 3);
    const [face, ...uv] = FACES[Math.floor(i * 6 / n)];
    uv.forEach(([axis, drop], k) => { q.copy(v).setComponent(drop, 0).normalize(); R.turn[i * 2 + k] = 1 - q.angleTo(out.fromArray(face)) / (Math.PI / 4); R.plus[i * 2 + k] = q.getComponent(axis) > 0 ? 1 : 0; });
  }
  rounds.set(seg, R);
  return R;
}

export function roundedBox(w, h, d, seg, radius) {
  const { n, sign, dir, turn, plus } = rounding(seg), size = [w, h, d], r = Math.min(w / 2, h / 2, d / 2, radius), arc = Math.PI * r / 2, core = size.map(s => s / 2 - r), flat = size.map(s => Math.max(s - 2 * r, 0));
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), bend = flat.map(m => 0.5 * arc / (arc + m)), run = flat.map(m => m / (arc + m));
  for (let i = 0; i < n * 3; i += 3) for (let k = 0; k < 3; k++) pos[i + k] = core[k] * sign[i + k] + dir[i + k] * r;
  for (let f = 0; f < 6; f++) for (let k = 0; k < 2; k++) {
    const [axis, , flip] = FACES[f][k + 1], b = bend[axis], m = run[axis];
    for (let i = f * n / 6 * 2 + k, end = (f + 1) * n / 6 * 2; i < end; i += 2) { const u = plus[i] ? turn[i] * b : m + b + b * (1 - turn[i]); uv[i] = flip ? 1 - u : u; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(dir), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

export const rbox = (w, h, d, r, mat, x = 0, y = 0, z = 0, seg = 2) =>
  mesh(roundedBox(w, h, d, seg, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)), mat, x, y, z);
export const box = (w, h, d, mat, x = 0, y = 0, z = 0) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);

export function span(x0, x1, y0, y1, z0, z1, mat, r = 0) {
  if (x0 > x1) [x0, x1] = [x1, x0];
  if (y0 > y1) [y0, y1] = [y1, y0];
  if (z0 > z1) [z0, z1] = [z1, z0];
  const w = x1 - x0, h = y1 - y0, d = z1 - z0;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  return r > 0 ? rbox(w, h, d, r, mat, cx, cy, cz) : box(w, h, d, mat, cx, cy, cz);
}

export function weighNormals(geo, crease = 0.72) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position.array, n = p.length / 9, F = new Float32Array(n * 4), at = new Map(), next = new Int32Array(n * 3).fill(-1);
  for (let f = 0; f < n; f++) {
    const k = f * 9, ax = p[k + 3] - p[k], ay = p[k + 4] - p[k + 1], az = p[k + 5] - p[k + 2], bx = p[k + 6] - p[k], by = p[k + 7] - p[k + 1], bz = p[k + 8] - p[k + 2];
    const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.sqrt(x * x + y * y + z * z) || 1e-20;
    F[f * 4] = x / l; F[f * 4 + 1] = y / l; F[f * 4 + 2] = z / l; F[f * 4 + 3] = l;
    for (let c = 0; c < 3; c++) {
      const key = (Math.round(p[k + c * 3] * 1e4) + 65536) + (Math.round(p[k + c * 3 + 1] * 1e4) + 65536) * 131072 + (Math.round(p[k + c * 3 + 2] * 1e4) + 65536) * 17179869184;
      next[f * 3 + c] = at.get(key) ?? -1;
      at.set(key, f * 3 + c);
    }
  }
  const out = new Float32Array(p.length);
  for (const head of at.values()) for (let i = head; i >= 0; i = next[i]) {
    const f = (i / 3 | 0) * 4, nx = F[f], ny = F[f + 1], nz = F[f + 2];
    let x = 0, y = 0, z = 0;
    for (let j = head; j >= 0; j = next[j]) {
      const e = (j / 3 | 0) * 4;
      if (F[e] * nx + F[e + 1] * ny + F[e + 2] * nz > crease) { const w = F[e + 3]; x += F[e] * w; y += F[e + 1] * w; z += F[e + 2] * w; }
    }
    const l = Math.sqrt(x * x + y * y + z * z) || 1;
    out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}

const _up = new THREE.Vector3(0, 1, 0);
export function bar(a, b, r, mat, seg = 10, r2 = r) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const m = mesh(new THREE.CylinderGeometry(r2, r, len, seg), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(_up, B.clone().sub(A).normalize());
  return m;
}

export function pipe(points, r, mat, rc = 0.06, seg = 8, closed = false) {
  const P = points.map(p => new THREE.Vector3(...p));
  const path = new THREE.CurvePath();
  const n = P.length;
  const corner = (i) => {
    const a = P[(i - 1 + n) % n], b = P[i], c = P[(i + 1) % n];
    const da = a.clone().sub(b), dc = c.clone().sub(b);
    const k = Math.min(rc, da.length() * 0.45, dc.length() * 0.45);
    return [b.clone().addScaledVector(da.normalize(), k), b, b.clone().addScaledVector(dc.normalize(), k)];
  };
  let prev = closed ? corner(0)[2] : P[0];
  const last = closed ? n : n - 1;
  for (let i = 1; i <= last; i++) {
    const idx = i % n;
    if (!closed && i === n - 1) { path.add(new THREE.LineCurve3(prev, P[idx])); break; }
    const [p0, p1, p2] = corner(idx);
    path.add(new THREE.LineCurve3(prev, p0));
    path.add(new THREE.QuadraticBezierCurve3(p0, p1, p2));
    prev = p2;
  }
  const lenTotal = path.getLength();
  const geo = new THREE.TubeGeometry(path, Math.max(8, Math.ceil(lenTotal / 0.05)), r, seg, false);
  if (closed) return mesh(geo, mat);
  const tube = geo.toNonIndexed(), src = geo.attributes.position, rings = src.count / (seg + 1), ends = [];
  for (const [ring, at, other] of [[0, P[0], P[1]], [rings - 1, P[n - 1], P[n - 2]]]) {
    const out = at.clone().sub(other).normalize(), rim = [];
    for (let j = 0; j <= seg; j++) rim.push(new THREE.Vector3().fromBufferAttribute(src, ring * (seg + 1) + j));
    const inner = rim.map(v => v.clone().lerp(at, 0.18).addScaledVector(out, r * 0.14)), mid = at.clone().addScaledVector(out, r * 0.17);
    for (let j = 0; j < seg; j++) for (const t of [[rim[j], rim[j + 1], inner[j + 1]], [rim[j], inner[j + 1], inner[j]], [inner[j], inner[j + 1], mid]]) {
      const f = t[1].clone().sub(t[0]).cross(t[2].clone().sub(t[0])).dot(out) < 0;
      ends.push(t[0], f ? t[2] : t[1], f ? t[1] : t[2]);
    }
  }
  const cap = weighNormals(new THREE.BufferGeometry().setFromPoints(ends), 0.5);
  tube.deleteAttribute('uv');
  return mesh(mergeGeometries([tube, cap]), mat);
}

export function grid(nu, nv, at, mat, { flip = false, crease = 0.72, loop = false, uv = null } = {}) {
  const P = [], pos = [], tex = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) P.push(at(i, j));
  const put = (a, b, c) => { for (const k of flip ? [a, c, b] : [a, b, c]) { pos.push(...P[k]); if (uv) tex.push(...uv(k / nv | 0, k % nv)); } };
  for (let i = 0; i < nu - (loop ? 0 : 1); i++) for (let j = 0; j < nv - 1; j++) {
    const a = i * nv + j, b = (i + 1) % nu * nv + j;
    put(a, b, b + 1);
    put(a, b + 1, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  return mesh(weighNormals(geo, crease), mat);
}

export function latheX(pts, seg, mat, flip = null, crease = 0.72) {
  if (flip === null) {
    const n = pts.length, cr = pts.reduce((s, p) => s + p[0], 0) / n * 0.5, cx = pts.reduce((s, p) => s + p[1], 0) / n;
    let out = 0;
    for (let k = 1; k < n; k++) { const [a, b] = [pts[k - 1], pts[k]]; out += (b[1] - a[1]) * ((a[0] + b[0]) / 2 - cr) - (b[0] - a[0]) * ((a[1] + b[1]) / 2 - cx); }
    flip = out < 0;
  }
  return grid(seg, pts.length, (i, j) => {
    const a = i / seg * Math.PI * 2, [r, x] = pts[j];
    return [x, r * Math.cos(a), r * Math.sin(a)];
  }, mat, { flip, crease, loop: true });
}

export function crown(o, axis, fn) {
  const p = o.geometry.attributes.position, n = o.geometry.attributes.normal, v = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(n, i);
    if (Math.abs(v.getComponent(axis)) < 0.92) continue;
    fn(v, q.fromBufferAttribute(p, i).add(o.position));
    v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return o;
}

export function reshape(o, fn) {
  const p = o.geometry.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { fn(v.fromBufferAttribute(p, i)); p.setXYZ(i, v.x, v.y, v.z); }
  o.geometry = weighNormals(o.geometry);
  return o;
}

export function punch(o, { x0, x1, z0, z1 }, above) {
  const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, names = Object.keys(g.attributes), A = names.map(k => g.attributes[k]), at = names.indexOf('position');
  const { x: ox, y: oy, z: oz } = o.position, out = names.map(() => []);
  const read = i => A.map(a => Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k)));
  const emit = poly => { for (let k = 2; k < poly.length; k++) for (const v of [poly[0], poly[k - 1], poly[k]]) v.forEach((x, i) => out[i].push(...x)); };
  const planes = [v => x0 - v[at][0] - ox, v => v[at][0] + ox - x1, v => z0 - v[at][2] - oz, v => v[at][2] + oz - z1];
  for (let t = 0; t < A[at].count; t += 3) {
    let poly = [read(t), read(t + 1), read(t + 2)];
    if (poly.some(v => v[at][1] + oy < above)) { emit(poly); continue; }
    for (const d of planes) {
      const keep = [], rest = [];
      poly.forEach((a, i) => {
        const b = poly[(i + 1) % poly.length], da = d(a), db = d(b);
        (da > 0 ? keep : rest).push(a);
        if ((da > 0) !== (db > 0)) { const f = da / (da - db), m = a.map((x, q) => x.map((y, k) => y + (b[q][k] - y) * f)); keep.push(m); rest.push(m); }
      });
      if (keep.length > 2) emit(keep);
      poly = rest;
      if (poly.length < 3) break;
    }
  }
  o.geometry = new THREE.BufferGeometry();
  names.forEach((k, i) => o.geometry.setAttribute(k, new THREE.Float32BufferAttribute(out[i], A[i].itemSize)));
  return o;
}

export function extrudeProfile(points, depth, mat, bevel = 0.015, holes = [], curveSegments = 6) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) shape.holes.push(h);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments });
  geo.translate(0, 0, -(depth - 2 * bevel) / 2);
  geo.rotateY(-Math.PI / 2);
  return mesh(weighNormals(geo), mat);
}

export function extrudeFront(points, depth, mat, bevel = 0.01, holes = [], curveSegments = 8) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) shape.holes.push(h);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(1e-4, depth - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments });
  geo.translate(0, 0, -(depth - 2 * bevel) / 2);
  return mesh(weighNormals(geo), mat);
}

export function extrudePlan(points, height, mat, bevel = 0.01, curveSegments = 8) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(1e-4, height - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments });
  geo.translate(0, 0, bevel);
  geo.rotateX(-Math.PI / 2);
  return mesh(weighNormals(geo), mat);
}

export function roundRect(shapeOrPath, x0, y0, x1, y1, r) {
  const s = shapeOrPath;
  r = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
  s.moveTo(x0 + r, y0);
  s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1);
  s.lineTo(x0 + r, y1); s.quadraticCurveTo(x0, y1, x0, y1 - r);
  s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}
export const rrShape = (x0, y0, x1, y1, r) => roundRect(new THREE.Shape(), x0, y0, x1, y1, r);
export const rrPath = (x0, y0, x1, y1, r) => roundRect(new THREE.Path(), x0, y0, x1, y1, r);

export function plate(x0, y0, x1, y1, r, depth, mat, bevel = 0.004, holes = []) {
  const s = rrShape(x0, y0, x1, y1, r);
  for (const h of holes) s.holes.push(h);
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, depth - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 6 });
  geo.translate(0, 0, -(depth - 2 * bevel) / 2);
  return mesh(weighNormals(geo), mat);
}

export function mirrorGlass(w, h, r, mat, opts = {}) {
  const geo = new THREE.ShapeGeometry(rrShape(-w / 2, -h / 2, w / 2, h / 2, r), 6), p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 - p.getX(i) / w, p.getY(i) / h + 0.5);
  const m = mesh(geo, mat);
  m.castShadow = false;
  m.userData = { keep: true, dynamic: true, mirror: { w, h, ...opts } };
  return m;
}

export function frame(x0, y0, x1, y1, r, w, depth, mat, bevel = 0.003) {
  return plate(x0 - w, y0 - w, x1 + w, y1 + w, r + w, depth, mat, bevel, [rrPath(x0, y0, x1, y1, r)]);
}

export function warpGroup(group, fn) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const m = new THREE.Matrix4(), nm = new THREE.Matrix3();
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  group.traverse(o => {
    if (!o.isMesh) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    const g = o.geometry.clone();
    g.applyMatrix4(m);
    nm.getNormalMatrix(m);
    const pos = g.attributes.position, nor = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      n.fromBufferAttribute(nor, i);
      fn(p, n);
      pos.setXYZ(i, p.x, p.y, p.z);
      nor.setXYZ(i, n.x, n.y, n.z);
    }
    o.geometry = g;
    const parentInv = new THREE.Matrix4().copy(o.parent.matrixWorld).invert();
    const local = new THREE.Matrix4().multiplyMatrices(parentInv, group.matrixWorld);
    local.decompose(o.position, o.quaternion, o.scale);
  });
}

export function tumblehome(y0, k) {
  return (p, n) => {
    const a = 1 - k * Math.max(0, p.y - y0);
    const active = p.y > y0 ? 1 : 0;
    const x = p.x;
    p.x = x * a;
    if (active) {
      const nx = n.x / a, ny = n.y + (k * x * n.x) / a;
      n.set(nx, ny, n.z).normalize();
    }
  };
}

export function mergeStatic(group, skip = () => false) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  const remove = [];
  const visit = (o) => {
    for (const c of [...o.children]) {
      if (skip(c)) continue;
      if (c.isMesh && c.children.length === 0 && !c.isInstancedMesh) {
        const g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld));
        for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        if (c.userData.tag !== undefined) {
          g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(c.userData.tag), 1));
        }
        g.morphAttributes = {};
        const key = c.material.uuid + (c.castShadow ? 'c' : 'n') + (c.userData.tag !== undefined ? 'p' : '');
        if (!buckets.has(key)) buckets.set(key, { mat: c.material, geos: [], cast: c.castShadow });
        buckets.get(key).geos.push(g);
        remove.push(c);
      } else if (!c.isLight) visit(c);
    }
  };
  visit(group);
  for (const c of remove) c.parent.remove(c);
  const out = [];
  for (const { mat, geos, cast } of buckets.values()) {
    const merged = mergeGeometries(geos);
    merged.computeBoundingSphere();
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = cast && !mat.transparent;
    m.receiveShadow = true;
    group.add(m);
    out.push(m);
  }
  return out;
}

export { mergeGeometries };

export function roundPoly(target, pts, r) {
  const n = pts.length;
  const V = pts.map(([a, b]) => new THREE.Vector2(a, b));
  if (!(r > 0)) {
    V.forEach((p, i) => (i === 0 ? target.moveTo(p.x, p.y) : target.lineTo(p.x, p.y)));
    target.closePath();
    return target;
  }
  for (let i = 0; i < n; i++) {
    const p = V[i], a = V[(i - 1 + n) % n], c = V[(i + 1) % n];
    const da = a.clone().sub(p), dc = c.clone().sub(p);
    const k = Math.min(r, da.length() * 0.45, dc.length() * 0.45);
    const p0 = p.clone().addScaledVector(da.normalize(), k), p2 = p.clone().addScaledVector(dc.normalize(), k);
    if (i === 0) target.moveTo(p0.x, p0.y); else target.lineTo(p0.x, p0.y);
    target.quadraticCurveTo(p.x, p.y, p2.x, p2.y);
  }
  target.closePath();
  return target;
}
export const polyShape = (pts, r = 0) => roundPoly(new THREE.Shape(), pts, r);
export const polyPath = (pts, r = 0) => roundPoly(new THREE.Path(), pts, r);

export function extrudeShape(shape, depth, mat, plane = 'zy', bevel = 0.006, curveSegments = 6) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(1e-4, depth - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments });
  geo.translate(0, 0, -(depth - 2 * bevel) / 2);
  if (plane === 'zy') geo.rotateY(-Math.PI / 2);
  else if (plane === 'xz') geo.rotateX(Math.PI / 2);
  return mesh(weighNormals(geo), mat);
}
