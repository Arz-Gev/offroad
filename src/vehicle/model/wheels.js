import * as THREE from 'three';
import { tyreMesh } from './tyreMaterial.js';
import { TREADS } from './treadData.js';
import { mesh, grid, latheX, mergeStatic, mergeGeometries, weighNormals } from './geom.js';
import { cornerName } from '../suspension.js';
import { flatDirt } from './shell.js';

const RIM_DUST = [0.55, 0];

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

export function steelWheel(mats, side, skin, index, kind = 'mud') {
  const steer = new THREE.Group(), spin = new THREE.Group();
  steer.add(spin);
  const tyre = tyreMesh(kind, skin, index), rim = rimGroup(mats), { R, half, bead } = TREADS[kind];
  spin.add(tyre);
  mergeStatic(rim);
  rim.scale.set(bead[1] / 0.112, bead[0] / 0.205, bead[0] / 0.205);
  if (side < 0) rim.rotation.y = Math.PI;
  spin.add(rim);
  return { steer, spin, tyre, side, nativeR: R, nativeW: 2 * half };
}

export function modelWheels(shell, P, look, skin, mats) {
  const W = look.wheel, nA = P.axles.length, out = [];
  shell.updateMatrixWorld(true);
  for (let a = 0; a < nA; a++) for (const side of [-1, 1]) {
    const k = cornerName(a, side, nA);
    const steer = new THREE.Group(), spin = new THREE.Group();
    steer.add(spin);
    const holder = ['tire_', 'wheel_'].map(n => shell.getObjectByName(n + k)).find(n => n && n.position.lengthSq() > 0);
    const hub = holder ? holder.getWorldPosition(new THREE.Vector3()) : shell.localToWorld(new THREE.Vector3(side * P.track / 2, 0, P.axles[a].z));
    const toHub = new THREE.Matrix4().makeTranslation(-hub.x, -hub.y, -hub.z);
    for (const prefix of ['tire_', 'wheel_', 'hub_']) {
      const node = shell.getObjectByName(prefix + k);
      if (!node) continue;
      const parent = prefix === 'hub_' && !W.hubSpins ? steer : spin, meshes = [];
      node.traverse(o => { if (o.isMesh && prefix !== 'tire_' && o.material.name !== W.rubber) meshes.push(o); });
      for (const o of meshes) {
        const m = new THREE.Mesh(o.geometry, flatDirt(o.material, RIM_DUST));
        m.matrixAutoUpdate = false;
        m.matrix.multiplyMatrices(toHub, o.matrixWorld);
        m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.name = o.name;
        parent.add(m);
      }
      node.removeFromParent();
    }
    const tyre = tyreMesh(W.tyre, skin, out.length);
    spin.add(tyre);
    if (W.barrel) { const [r, h] = W.barrel; spin.add(latheX([[r, -h], [r - 0.004, 0.006 - h], [r - 0.014, 0.012 - h], [r - 0.017, 0.035 - h], [r - 0.036, 0.055 - h], [r - 0.036, h - 0.07], [r - 0.017, h - 0.05], [r - 0.014, h - 0.012], [r - 0.004, h - 0.006], [r, h]], 56, barrelMat(mats.steel))); }
    out.push({ steer, spin, tyre, side, axle: a, nativeR: W.R, nativeW: W.width });
  }
  return out;
}
