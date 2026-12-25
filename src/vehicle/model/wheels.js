import * as THREE from 'three';
import { createTireMaterial, makeTireMesh } from './tireMaterial.js';
import { mesh, grid, latheX, mergeStatic, mergeGeometries, weighNormals } from './geom.js';
import { cornerName } from '../suspension.js';
import { flatDirt } from './shell.js';

const RIM_DUST = [0.55, 0];

const PITCH = 22;
const BLOCKS = [
  [-0.0225, 0.5, [[-0.034, -0.022], [0.012, -0.030], [0.033, -0.012], [0.030, 0.014], [0.004, 0.029], [-0.032, 0.021]]],
  [0.0225, 0.0, [[0.034, 0.022], [-0.012, 0.030], [-0.033, 0.012], [-0.030, -0.014], [-0.004, -0.029], [0.032, -0.021]]],
  [-0.0905, 0.0, [[-0.043, -0.034], [0.020, -0.040], [0.036, -0.018], [0.026, 0.004], [0.037, 0.026], [0.022, 0.040], [-0.043, 0.036]]],
  [0.0905, 0.5, [[0.043, 0.034], [-0.020, 0.040], [-0.036, 0.018], [-0.026, -0.004], [-0.037, -0.026], [-0.022, -0.040], [0.043, -0.036]]],
];
const BITERS = [[0.0, [[0.338, -0.024], [0.352, -0.031], [0.401, -0.033], [0.401, 0.035], [0.352, 0.027], [0.338, 0.014]], 0.0055], [0.5, [[0.352, -0.012], [0.392, -0.019], [0.392, 0.019], [0.352, 0.010]], 0.0035]];
const WALL = [[0.205, 0.112], [0.213, 0.119], [0.225, 0.1245], [0.24, 0.1255], [0.262, 0.1295], [0.29, 0.133], [0.318, 0.1345], [0.345, 0.134], [0.364, 0.1315], [0.378, 0.128], [0.387, 0.1225], [0.392, 0.116], [0.396, 0.106], [0.398, 0.095], [0.399, 0.05]];
const wallX = r => { for (let i = 1; i < WALL.length; i++) if (r <= WALL[i][0]) { const [a, x] = WALL[i - 1], [b, y] = WALL[i]; return x + (y - x) * (r - a) / (b - a); } return 0.1; };

function lump(poly, inset, place) {
  const n = poly.length, cx = poly.reduce((s, p) => s + p[0], 0) / n, cy = poly.reduce((s, p) => s + p[1], 0) / n;
  const grow = d => poly.map(([x, y]) => { const l = Math.hypot(x - cx, y - cy), k = (l + d) / l; return [cx + (x - cx) * k, cy + (y - cy) * k]; });
  const rings = [grow(0.0025).map(p => place(p, 0)), poly.map(p => place(p, 1)), grow(-inset).map(p => place(p, 2))], c = place([cx, cy], 2), out = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    for (let k = 0; k < 2; k++) out.push(rings[k][i], rings[k][j], rings[k + 1][j], rings[k][i], rings[k + 1][j], rings[k + 1][i]);
    out.push(rings[2][i], rings[2][j], c);
  }
  return out;
}

let _tireGeo = null;
export function tireGeometry(R = 0.42) {
  if (_tireGeo) return _tireGeo;
  const pts = [...WALL.map(([r, x]) => [r, -x]), [0.399, 0], ...WALL.slice().reverse()];
  const carcass = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 80);
  carcass.rotateZ(-Math.PI / 2);
  const step = Math.PI * 2 / PITCH, tris = [];
  const put = (list, out) => {
    const [a, b, c] = list.slice(12, 15), flip = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).dot(out) < 0;
    for (let i = 0; i < list.length; i += 3) tris.push(list[i], list[i + (flip ? 2 : 1)], list[i + (flip ? 1 : 2)]);
  };
  const at = (x, r, th) => new THREE.Vector3(x, r * Math.cos(th), r * Math.sin(th));
  for (let k = 0; k < PITCH; k++) {
    for (const [ax, off, poly] of BLOCKS) {
      const mid = (k + off) * step, crown = x => 0.009 * THREE.MathUtils.smoothstep(Math.abs(x), 0.08, 0.137);
      put(lump(poly, 0.0035, ([p, q], ring) => { const x = ax + p; return at(x, ring === 0 ? Math.min(0.391, 0.394 - crown(x)) : R - crown(x) - (ring === 1 ? 0.003 : 0), mid + q / R); }), at(0, 1, mid));
    }
    for (const s of [-1, 1]) for (const [off, poly, high] of BITERS) {
      const mid = (k + off + (s > 0 ? 0.5 : 0)) * step;
      put(lump(poly, 0.0025, ([r, q], ring) => at(s * (wallX(r) + (ring === 0 ? -0.002 : ring === 1 ? high - 0.0015 : high)), r, mid + q / R)), new THREE.Vector3(s, 0, 0));
    }
  }
  const lugs = new THREE.BufferGeometry().setFromPoints(tris), shell = carcass.toNonIndexed();
  shell.deleteAttribute('uv');
  _tireGeo = mergeGeometries([shell, weighNormals(lugs)]);
  _tireGeo.computeBoundingSphere();
  return _tireGeo;
}

const _barrelMats = new WeakMap();
function barrelMat(m) {
  if (!_barrelMats.has(m)) { const c = m.clone(); c.side = THREE.DoubleSide; c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; _barrelMats.set(m, c); }
  return _barrelMats.get(m);
}

const DISH = [[0.183, 0.034], [0.178, 0.043], [0.168, 0.0505], [0.155, 0.0535], [0.143, 0.0545], [0.125, 0.0555], [0.112, 0.058], [0.104, 0.064], [0.097, 0.0695], [0.09, 0.0715]];
const dishX = r => { for (let i = 1; i < DISH.length; i++) if (r >= DISH[i][0]) { const [a, x] = DISH[i - 1], [b, y] = DISH[i]; return x + (y - x) * (r - a) / (b - a); } return DISH.at(-1)[1]; };

function rimGroup(mats) {
  const g = new THREE.Group(), S = barrelMat(mats.steel), add = o => { g.add(o); return o; };
  add(latheX([[0.2145, 0.117], [0.2168, 0.1195], [0.216, 0.1238], [0.2115, 0.1252], [0.2052, 0.1238], [0.2005, 0.119], [0.1988, 0.112], [0.1982, 0.094], [0.1958, 0.086], [0.1885, 0.079], [0.1845, 0.07], [0.183, 0.05], [0.183, 0.0], [0.186, -0.04], [0.196, -0.075], [0.1982, -0.09], [0.1988, -0.112], [0.2052, -0.1225], [0.2145, -0.121]], 64, S, true));
  const HOLES = 8, half = Math.PI / HOLES, r0 = 0.183, r1 = 0.09, rc = 0.143, rh = 0.0235, edge = [];
  const at = (r, a, x = dishX(r)) => [x, r * Math.cos(a), r * Math.sin(a)];
  for (let k = 0; k < 8; k++) edge.push([r0, -half + half * 2 * k / 8]);
  for (let k = 0; k < 7; k++) edge.push([r0 + (r1 - r0) * k / 7, half]);
  for (let k = 0; k < 5; k++) edge.push([r1, half - half * 2 * k / 5]);
  for (let k = 0; k < 7; k++) edge.push([r1 + (r0 - r1) * k / 7, -half]);
  const rings = [1, 0.8, 0.6, 0.4, 0.2, 0, -1, -2, -3];
  for (let k = 0; k < HOLES; k++) {
    const mid = (k + 0.5) * half * 2;
    add(grid(edge.length, rings.length, (i, j) => {
      const [R, A] = edge[i], y0 = R - rc, z0 = A * R, l = Math.hypot(y0, z0), c = y0 / l, s = z0 / l, f = rings[j];
      if (f < 0) { const h = rh + [0.0035, 0.0012, 0, 0][-f], y = rc + c * h; return at(y, mid + s * h / y, dishX(y) - [0, 0.0012, 0.0045, 0.011][-f]); }
      const h = rh + 0.0035, y = rc + c * h, a = s * h / y;
      return at(y + (R - y) * f, mid + a + (A - a) * f);
    }, S, { loop: true, crease: 0.6 }));
  }
  add(latheX([[0.09, 0.0715], [0.062, 0.0715], [0.0585, 0.0695], [0.0575, 0.06]], 48, S));
  add(latheX([[0.0572, 0.062], [0.0572, 0.074], [0.055, 0.0765], [0.028, 0.0765]], 40, mats.tool));
  add(latheX([[0.03, 0.0755], [0.029, 0.088], [0.0265, 0.095], [0.02, 0.0995], [0.0005, 0.1015]], 32, mats.blackMetal));
  const hex = new THREE.CylinderGeometry(0.0068, 0.0068, 0.008, 6).rotateZ(Math.PI / 2);
  for (let k = 0; k < 5; k++) {
    const a = (k + 0.5) / 5 * Math.PI * 2, y = Math.cos(a) * 0.0425, z = Math.sin(a) * 0.0425;
    add(mesh(hex, mats.zinc, 0.08, y, z));
  }
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * Math.PI * 2, y = Math.cos(a) * 0.0765, z = Math.sin(a) * 0.0765;
    const seat = add(latheX([[0.0155, 0], [0.0135, 0.004], [0.011, 0.005]], 16, mats.zinc)), nut = add(mesh(new THREE.CylinderGeometry(0.0122, 0.0128, 0.016, 6).rotateZ(-Math.PI / 2), mats.zinc, 0.0825, y, z));
    const dome = add(mesh(new THREE.SphereGeometry(0.0106, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(-Math.PI / 2), mats.zinc, 0.0905, y, z));
    seat.position.set(0.0712, y, z);
    nut.rotation.x = dome.rotation.x = k * 0.37;
  }
  const v = new THREE.Vector3(0.45, 0.0, -1).normalize(), stem = add(mesh(new THREE.CylinderGeometry(0.0035, 0.0055, 0.03, 10), mats.rubber, 0.093, 0, 0.186)), top = add(mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.009, 8), mats.zinc, 0.093 + v.x * 0.018, 0, 0.186 + v.z * 0.018));
  for (const o of [stem, top]) o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
  return g;
}

export function steelWheel(mats, side, deformable = true) {
  const steer = new THREE.Group();
  const spin = new THREE.Group();
  steer.add(spin);
  const tireMat = createTireMaterial();
  const tire = mesh(tireGeometry(), tireMat);
  makeTireMesh(tire, tireMat, { R: 0.42, rim: 0.205, width: 0.27 });
  spin.add(tire);
  const rim = rimGroup(mats);
  mergeStatic(rim);
  if (side < 0) rim.rotation.y = Math.PI;
  spin.add(rim);
  return { steer, spin, tire, tireMat, tireMats: deformable ? [tireMat] : [], rim, side, nativeR: 0.42, nativeW: 0.27 };
}

export function modelWheels(shell, P, look) {
  const W = look.wheel, nA = P.axles.length, out = [];
  const rim = W.rim ?? P.tire.rimRadius;
  shell.updateMatrixWorld(true);
  for (let a = 0; a < nA; a++) for (const side of [-1, 1]) {
    const k = cornerName(a, side, nA);
    const steer = new THREE.Group(), spin = new THREE.Group();
    steer.add(spin);
    const holder = ['tire_', 'wheel_'].map(n => shell.getObjectByName(n + k)).find(n => n && n.position.lengthSq() > 0);
    const hub = holder ? holder.getWorldPosition(new THREE.Vector3()) : shell.localToWorld(new THREE.Vector3(side * P.track / 2, 0, P.axles[a].z));
    const toHub = new THREE.Matrix4().makeTranslation(-hub.x, -hub.y, -hub.z);
    const tireMats = [], hasTire = !!shell.getObjectByName('tire_' + k);
    for (const prefix of ['tire_', 'wheel_', 'hub_']) {
      const node = shell.getObjectByName(prefix + k);
      if (!node) continue;
      const parent = prefix === 'hub_' && !W.hubSpins ? steer : spin;
      const deforms = prefix === 'tire_' || (prefix === 'wheel_' && !hasTire);
      const meshes = [];
      node.traverse(o => { if (o.isMesh) meshes.push(o); });
      for (const o of meshes) {
        const m = new THREE.Mesh(o.geometry, deforms ? o.material : flatDirt(o.material, RIM_DUST));
        m.matrixAutoUpdate = false;
        m.matrix.multiplyMatrices(toHub, o.matrixWorld);
        m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.name = o.name;
        if (deforms) {
          const mat = createTireMaterial(o.material);
          makeTireMesh(m, mat, { toWheel: m.matrix, R: W.R, rim, width: W.width });
          tireMats.push(mat);
        }
        parent.add(m);
      }
      node.removeFromParent();
    }
    out.push({ steer, spin, tireMats, side, axle: a, nativeR: W.R, nativeW: W.width });
  }
  return out;
}
