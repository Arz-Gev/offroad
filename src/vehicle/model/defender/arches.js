import * as THREE from 'three';
import { D } from './dims.js';
import { mesh } from '../geom.js';

const crown = (t = D.ARCH_TOP) => {
  return [[0.430, t - 0.100], [0.405, t - 0.058], [0.356, t - 0.024], [0.27, t - 0.004], [0.15, t], [0.0, t],
    [-0.15, t], [-0.25, t - 0.004], [-0.33, t - 0.021], [-0.385, t - 0.052], [-0.42, t - 0.100]];
};
const legOut = (y, t = D.ARCH_TOP) => 0.430 + 0.12 * (t - 0.100 - y);
const legIn = (y, t = D.ARCH_TOP) => -0.42 - 0.34 * (t - 0.100 - y);

export function archOutline(zc, o, yOut, yIn, n = 56, t = D.ARCH_TOP) {
  const yl = t - 0.100;
  const ctl = [[legOut(yOut, t), yOut], [legOut((yOut + yl) / 2, t), (yOut + yl) / 2], ...crown(t), [legIn((yIn + yl) / 2, t), (yIn + yl) / 2], [legIn(yIn, t), yIn]];
  const curve = new THREE.CatmullRomCurve3(ctl.map(([u, y]) => new THREE.Vector3(u, y, 0)), false, 'centripetal');
  const pts = curve.getSpacedPoints(n).map(p => [zc + o * p.x, p.y]);
  return o < 0 ? pts.reverse() : pts;
}

export function outlineNormals(pts, zc, yc = 0.42) {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let nz = -(b[1] - a[1]), ny = b[0] - a[0];
    const l = Math.hypot(nz, ny) || 1;
    nz /= l; ny /= l;
    if (nz * (p[0] - zc) + ny * (p[1] - yc) < 0) { nz = -nz; ny = -ny; }
    return [nz, ny];
  });
}

export const offsetOutline = (pts, nrm, d) => pts.map(([z, y], i) => [z + nrm[i][0] * d, y + nrm[i][1] * d]);

const FW = 0.12, FH = 0.10;
const quarter = () => {
  const out = [];
  for (let k = 0; k <= 8; k++) {
    const th = k / 8 * Math.PI / 2, c = Math.cos(th), s = Math.sin(th);
    out.push([FW * Math.pow(c, 0.72), FH * Math.pow(s, 0.72)]);
  }
  return out;
};
const FLARE_GROUPS = () => [
  [...quarter(), [-0.008, FH - 0.003], [-0.0135, FH - 0.012], [-0.0145, FH - 0.034]],
  [[-0.0145, FH - 0.034], [0.0, FH - 0.041], [0.006, FH - 0.044]],
  [[0.006, FH - 0.044], [0.008, -0.03]],
  [[0.008, -0.03], [FW, 0.0]],
];

export function flareGeometry(outline, zc, side, x0, ext = 0.0) {
  let pts = outline.slice();
  if (ext > 0) {
    const grow = (p, q) => { const dz = p[0] - q[0], dy = p[1] - q[1], l = Math.hypot(dz, dy); return [p[0] + dz / l * ext, p[1] + dy / l * ext]; };
    pts = [grow(pts[0], pts[1]), ...pts, grow(pts[pts.length - 1], pts[pts.length - 2])];
  }
  const nrm = outlineNormals(pts, zc);
  const groups = FLARE_GROUPS();
  const pos = [], idx = [];
  const P = (i, [u, v]) => [side * (x0 + v), pts[i][1] + nrm[i][1] * u, pts[i][0] + nrm[i][0] * u];
  for (const g of groups) {
    const base = pos.length / 3, m = g.length;
    for (let i = 0; i < pts.length; i++) for (const uv of g) pos.push(...P(i, uv));
    for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < m - 1; k++) {
      const a = base + i * m + k, b = base + (i + 1) * m + k, c = b + 1, d = a + 1;
      idx.push(a, b, c, a, c, d);
    }
  }
  const ring = [];
  for (const g of groups) for (let k = 0; k < g.length - 1; k++) ring.push(g[k]);
  const tri = THREE.ShapeUtils.triangulateShape(ring.map(([u, v]) => new THREE.Vector2(u, v)), []);
  const capIdx = [];
  for (const end of [0, pts.length - 1]) {
    const base = pos.length / 3;
    for (const uv of ring) pos.push(...P(end, uv));
    for (const t of tri) capIdx.push(end === 0 ? [base + t[0], base + t[1], base + t[2]] : [base + t[0], base + t[2], base + t[1]]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const mid = Math.floor(pts.length / 2), probe = (mid * groups[0].length + 4) * 3;
  const pa = new THREE.Vector3().fromArray(pos, probe), pb = new THREE.Vector3().fromArray(pos, probe + groups[0].length * 3), pc = new THREE.Vector3().fromArray(pos, probe + groups[0].length * 3 + 3);
  const fn = pb.clone().sub(pa).cross(pc.clone().sub(pa));
  const want = new THREE.Vector3(side, nrm[mid][1] * 0.5, nrm[mid][0] * 0.5);
  if (fn.dot(want) < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  const t0 = new THREE.Vector3(0, pts[0][1] - pts[1][1], pts[0][0] - pts[1][0]);
  const c0 = capIdx[0], q = i => new THREE.Vector3().fromArray(pos, i * 3);
  const cn = q(c0[1]).sub(q(c0[0])).cross(q(c0[2]).sub(q(c0[0])));
  if (cn.dot(t0) < 0) for (const c of capIdx) [c[1], c[2]] = [c[2], c[1]];
  geo.setIndex([...idx, ...capIdx.flat()]);
  geo.computeVertexNormals();
  return { geo, pts, nrm };
}

export function flareBolts(pts, nrm, side, x0, mat, n = 8) {
  const out = [];
  const th = 1.1, c = Math.cos(th), s = Math.sin(th);
  const u = FW * Math.pow(c, 0.72), v = FH * Math.pow(s, 0.72);
  const du = -FW * 0.72 * Math.pow(c, -0.28) * s, dv = FH * 0.72 * Math.pow(s, -0.28) * c;
  const nl = Math.hypot(du, dv), nu = dv / nl, nv = -du / nl;
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = len[len.length - 1];
  const geo = new THREE.SphereGeometry(0.0105, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 1);
  for (let k = 0; k < n; k++) {
    const at = L * (0.06 + 0.88 * k / (n - 1));
    let i = 1; while (i < len.length - 1 && len[i] < at) i++;
    const f = (at - len[i - 1]) / (len[i] - len[i - 1]);
    const pz = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, py = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f;
    const nz = nrm[i - 1][0] + (nrm[i][0] - nrm[i - 1][0]) * f, ny = nrm[i - 1][1] + (nrm[i][1] - nrm[i - 1][1]) * f;
    const dir = new THREE.Vector3(side * nv, ny * nu, nz * nu).normalize();
    const b = mesh(geo, mat, side * (x0 + v), py + ny * u, pz + nz * u);
    b.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    b.position.addScaledVector(dir, -0.001);
    b.castShadow = false;
    out.push(b);
  }
  return out;
}
