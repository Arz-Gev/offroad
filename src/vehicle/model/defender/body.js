import * as THREE from 'three';
import { D } from './dims.js';
import { REAR_WIPER } from '../materials.js';
import {
  mesh, rbox, span, bar, pipe, extrudeProfile, extrudeFront, extrudePlan, extrudeShape,
  plate, frame, mirrorGlass, rrPath, polyShape, polyPath, warpGroup, tumblehome, grid, latheX, crown, reshape,
} from '../geom.js';
import { archOutline, outlineNormals, offsetOutline, flareGeometry, flareBolts } from './arches.js';
import { RG, buildChassis } from './chassis.js';
import { buildBay } from './bay.js';
import { buildDetails, rivets, bolts, hinge, doorHandle, wiper, shackle, lettering } from './details.js';

const clipBelow = (poly, y0) => {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const [z, y] = poly[i];
    if (i > 0) {
      const [zp, yp] = poly[i - 1];
      if ((yp - y0) * (y - y0) < 0) out.push([zp + (z - zp) * (y0 - yp) / (y - yp), y0]);
    }
    if (y >= y0) out.push([z, y]);
  }
  return out;
};

export function buildExterior(mats, body) {
  const { W, WG, SILL, WAIST, EAVE, ROOF, FRONT, REAR, SCREEN, ARCH_F, ARCH_R } = D;
  const add = (o, p = body) => { p.add(o); return o; };
  const sides = [-1, 1];
  const out = { headLens: [], anchors: {} };
  const AF = archOutline(ARCH_F, -1, 0.80, SILL), AR = archOutline(ARCH_R, 1, 0.68, SILL);
  const AFh = archOutline(ARCH_F, -1, 0.80, SILL, 56, D.ARCH_TOP + 0.042), ARh = archOutline(ARCH_R, 1, 0.68, SILL, 56, D.ARCH_TOP + 0.028);

  const nose = [];
  for (let k = 0; k <= 6; k++) { const a = Math.PI - k / 6 * Math.PI / 2; nose.push([FRONT + 0.045 + 0.045 * Math.cos(a), 1.333 + 0.045 * Math.sin(a)]); }
  const WING = -0.757, POST = [-0.752, -0.690], DOOR_F = [-0.684, 0.226], DOOR_R = [0.234, 0.971], QUART = 0.979;
  const side = (n, p) => { n.y += (p.y - 1.12) * 0.34; n.z += Math.sin((p.z + 0.2) * 2.1) * 0.012; };
  const block = add(crown(reshape(extrudeProfile([
    [FRONT, 0.80], ...nose, [WING, 1.383], [WING, SILL],
    ...AFh, [FRONT + 0.02, 0.80],
  ], 2 * W, mats.paint, 0.022), v => { if (v.z > WING - 0.0225) v.z = WING - (WING - v.z) * 0.2; }), 0, side));
  add(crown(extrudeProfile([[POST[0], SILL], [POST[0], 1.381], [POST[1], 1.381], [POST[1], SILL]], 2 * W - 0.008, mats.paint, 0.005), 0, side));
  for (const s of sides) {
    const c = extrudeProfile([...AF, ...AFh.slice().reverse()], 0.04, mats.paint, 0);
    c.position.x = s * (W - 0.02);
    add(c);
  }
  {
    const top = WAIST - 0.012, low = 0.697, legF = AR.slice().reverse().filter(p => p[1] > low && p[0] < DOOR_R[1] - 0.004), tail = AR.filter(p => p[0] > QUART);
    const c = 0.014, d = (x0, x1) => [[x0, low + c], [x0, top - c], [x0 + c, top], [x1 - c, top], [x1, top - c]];
    for (const s of sides) {
      for (const pts of [
        [...d(...DOOR_F), [DOOR_F[1], low + c], [DOOR_F[1] - c, low], [DOOR_F[0] + c, low]],
        [...d(...DOOR_R), [DOOR_R[1], legF.at(-1)[1]], ...legF.slice().reverse(), [legF[0][0] - 0.002, low], [DOOR_R[0] + c, low]],
        [[QUART, tail.at(-1)[1]], [QUART, WAIST], [REAR - 0.012, WAIST], [REAR, WAIST - 0.012], [REAR, 0.70], [REAR - 0.03, 0.68], ...tail],
        [[POST[1] + 0.004, SILL], [POST[1] + 0.004, 0.689], [0.896, 0.689], [0.884, SILL]],
      ]) {
        const p = extrudeProfile(pts, 0.04, mats.paint, pts.length > 4 ? 0.006 : 0.005);
        p.position.x = s * (W - 0.02 - (pts.length > 4 ? 0 : 0.004));
        add(crown(p, 0, side));
      }
      for (const z of [(POST[1] + DOOR_F[0]) / 2, (DOOR_F[1] + DOOR_R[0]) / 2, (DOOR_R[1] + QUART) / 2]) add(span(s * (W - 0.036), s * (W - 0.016), z > 0.9 ? 0.86 : SILL + 0.004, WAIST - 0.004, z - 0.02, z + 0.02, mats.seal));
      add(span(s * (W - 0.036), s * (W - 0.016), low - 0.02, low + 0.012, DOOR_F[0], 0.9, mats.seal));
      add(span(s * (W - 0.036), s * (W - 0.018), top - 0.008, WAIST + 0.002, DOOR_F[0], DOOR_R[1], mats.seal));
    }
  }
  {
    const E = 0.034, DX = 0.516, y0 = 0.724, y1 = WAIST - 0.004, back = (x0, x1, a, b) => { const q = extrudeFront([[x0, a], [x1, a], [x1, b], [x0, b]], 0.04, mats.paint, 0.006); q.position.z = REAR - 0.02; return add(crown(q, 2, (n, p) => { n.y += (p.y - 1.05) * 0.2; n.x += p.x * 0.02; })); };
    for (const s of sides) back(Math.min(s * 0.523, s * (W - 0.004)), Math.max(s * 0.523, s * (W - 0.004)), 0.70, WAIST);
    back(-0.5225, 0.5225, 0.70, y0 - 0.007);
    back(-DX, DX, y0, y1);
    for (const s of sides) add(span(s * 0.50, s * 0.54, 0.705, WAIST, REAR - E, REAR - 0.016, mats.seal));
    add(span(-0.52, 0.52, 0.706, 0.735, REAR - E, REAR - 0.016, mats.seal));
    add(span(-0.52, 0.52, WAIST - 0.02, WAIST + 0.014, REAR - E, REAR - 0.016, mats.seal));
  }
  for (const [x, z0, z1, y0] of [[W - 0.03, SCREEN, ARCH_R - 0.6, SILL], [0.503, ARCH_R - 0.6, ARCH_R + 0.6, 0.75], [W - 0.03, ARCH_R + 0.6, REAR - 0.03, 0.75]]) {
    add(span(-x, x, y0, D.FLOOR - 0.012, z0, z1, mats.chassis));
    add(span(-x + 0.01, x - 0.01, D.FLOOR - 0.012, D.FLOOR, z0, z1, mats.carpet));
  }
  add(span(-W + 0.03, W - 0.03, D.FLOOR, WAIST - 0.01, SCREEN - 0.012, SCREEN + 0.02, mats.cabinPaint));
  for (const s of sides) for (const [z0, z1] of [[DOOR_F[0] + 0.012, DOOR_F[1]], DOOR_R, [QUART, REAR - 0.006]]) add(span(s * (WG - 0.01), s * (W + 0.003), WAIST - 0.007, WAIST + 0.008, z0, z1, mats.paint, 0.006));
  for (const [x0, x1] of [[-W - 0.002, -0.523], [-0.516, 0.516], [0.523, W + 0.002]]) add(span(x0, x1, WAIST - 0.004, WAIST + 0.011, REAR - 0.05, REAR + 0.005, mats.paint, 0.006));

  const well = (A, H, zc, x0, x1, y0 = 0) => {
    const n = outlineNormals(A, zc), nh = outlineNormals(H, zc);
    const outer = offsetOutline(H, nh, -0.004), inner = offsetOutline(H, nh, -0.018), edge = offsetOutline(A, n, -0.004);
    const f = H[0], l = H[H.length - 1];
    for (const s of sides) {
      const roofP = extrudeProfile([...outer, ...inner.slice().reverse()], x1 - x0, mats.chassis, 0);
      roofP.position.x = s * (x0 + x1) / 2;
      add(roofP);
      const lip = extrudeProfile([...offsetOutline(A, n, 0.025), ...edge.slice().reverse()], 0.034, mats.chassis, 0);
      lip.position.x = s * (x1 - 0.017);
      add(lip);
      const wall = extrudeProfile(y0 ? clipBelow(H, y0) : [...H, [l[0], l[1] - 0.02], [f[0], f[1] - 0.02]], 0.012, mats.chassis, 0);
      wall.position.x = s * x0;
      add(wall);
    }
  };
  well(AF, AFh, ARCH_F, RG.rail[0] + 0.02, W + 0.002);
  well(AR, ARh, ARCH_R, 0.509, W + 0.002, 0.75);
  add(span(-W + 0.012, W - 0.012, SILL - 0.004, SILL + 0.001, AF[0][0] - 0.004, SCREEN - 0.012, mats.chassis));
  add(span(-W + 0.008, W - 0.008, 0.79, 0.799, FRONT + 0.04, AF[AF.length - 1][0] + 0.008, mats.chassis));

  const BON_Y = 1.383, NZ = FRONT - 0.028;
  {
    const hw = 0.645, z1 = SCREEN - 0.045, rf = 0.024, re = 0.011, lo = 1.31, sm = THREE.MathUtils.smoothstep;
    const wide = z => 0.372 + 0.128 * THREE.MathUtils.clamp((z - NZ) / (SCREEN - 0.075 - NZ), 0, 1);
    const cols = [], rows = [], half = [[0, 0], [0.3, 0], [0.62, 0], [0.86, 0], [1, -0.022], [1, -0.017], [1, -0.012], [1, -0.007], [1, -0.002], [1, 0.003], [1, 0.008], [1, 0.013]];
    for (const [k, d] of half) cols.push(z => [wide(z) * k + d, 0]);
    for (const k of [0.35, 0.7]) cols.push(z => { const a = wide(z) + 0.013; return [a + (hw - re - a) * k, 0]; });
    for (let k = 0; k <= 5; k++) { const b = k / 5 * Math.PI / 2; cols.push(() => [hw - re + re * Math.sin(b), re * (1 - Math.cos(b))]); }
    cols.push(() => [hw, 0.05]);
    const all = [...cols.slice(1).reverse().map(f => z => { const [x, d] = f(z); return [-x, d]; }), ...cols];
    const lift = (x, z) => (1 - sm(Math.abs(x) - wide(z), -0.02, 0.011)) * (1 - sm(z, z1 - 0.05, z1 - 0.012));
    const top = (x, z) => BON_Y + 0.0145 - 0.007 * (x / hw) ** 2 - 0.004 * sm(z, NZ + 0.5, NZ) + 0.030 * lift(x, z);
    rows.push((x, d) => [lo, FRONT + 0.012], () => [lo, NZ + 0.004], () => [lo + 0.004, NZ]);
    for (const k of [0.35, 0.7, 1]) rows.push((x, d) => { const h = top(x, NZ + rf) - rf - d; return [lo + 0.004 + (h - lo - 0.004) * k, NZ]; });
    for (let k = 1; k <= 6; k++) { const a = k / 6 * Math.PI / 2; rows.push((x, d) => [top(x, NZ + rf) - d - rf * (1 - Math.sin(a)), NZ + rf * (1 - Math.cos(a))]); }
    for (let k = 1; k <= 16; k++) { const z = NZ + rf + (z1 - 0.055 - NZ - rf) * k / 16; rows.push((x, d) => [top(x, z) - d, z]); }
    for (let k = 1; k <= 6; k++) { const z = z1 - 0.055 + 0.05 * k / 6; rows.push((x, d) => [top(x, z) - d, z]); }
    rows.push((x, d) => [top(x, z1) - 0.004 - d, z1], () => [BON_Y - 0.004, z1]);
    add(grid(rows.length, all.length, (i, j) => {
      let z = i < 12 ? NZ + rf : 0, x, d;
      if (!z) z = rows[i](0, 0)[1];
      [x, d] = all[j](z);
      const [y, zz] = rows[i](x, Math.min(d, 0.011));
      return [x, d > 0.02 ? Math.min(y, zz < FRONT + 0.03 ? lo : BON_Y - 0.004) : y, zz];
    }, mats.paint, { crease: 0.6 }));
    lettering(add, mats.black, 'DEFENDER', { x: 0, y: 1.367, z: NZ - 0.001, dir: -1 });
    const nu = 13, nv = 11, iz = i => NZ + 0.02 + (z1 - 0.02 - NZ - 0.02) * i / (nu - 1), ix = j => -(hw - 0.014) + 2 * (hw - 0.014) * j / (nv - 1);
    const under = (x, z) => { const a = Math.abs(x), rib = Math.max(sm(0.035 - Math.abs(a - 0.3), 0, 0.02), sm(0.035 - Math.abs(z + 1.4), 0, 0.02), sm(a, hw - 0.075, hw - 0.05), sm(z, z1 - 0.075, z1 - 0.05), sm(-z, -NZ - 0.075, -NZ - 0.05)); return top(x, z) - 0.010 - 0.014 * rib; };
    add(grid(nu * 3 - 2, nv * 3 - 2, (i, j) => { const z = iz(i / 3), x = ix(j / 3); return [x, under(x, z), z]; }, mats.paint, { flip: true, crease: 0.6 }));
  }
  for (const s of sides) add(span(s * 0.6465 - 0.003, s * 0.6465 + 0.003, BON_Y - 0.006, BON_Y + 0.008, FRONT + 0.1, SCREEN - 0.04, mats.seal));
  add(span(-0.647, 0.647, BON_Y - 0.006, BON_Y + 0.008, SCREEN - 0.046, SCREEN - 0.04, mats.seal));
  {
    const z0 = FRONT + 0.05, z1 = SCREEN - 0.1, zc = (z0 + z1) / 2;
    const slope = 0.005 / (SCREEN - 0.012 - FRONT - 0.045), yTop = 1.378 + slope * (zc - FRONT - 0.045);
    for (const s of sides) {
      const cp = add(rbox(0.212, 0.006, z1 - z0, 0.002, mats.chequer, s * 0.774, yTop + 0.0024, zc));
      cp.rotation.x = -Math.atan(slope);
      for (const x of [0.684, 0.774, 0.864]) bolts(add, mats.zinc, [[s * x, yTop + 0.0054 + slope * (z0 + 0.03 - zc), z0 + 0.03], [s * x, yTop + 0.0054 + slope * (z1 - 0.03 - zc), z1 - 0.03]], [0, 1, 0], 0.0065);
    }
  }
  const vent = (x0, x1, z0, z1, n) => {
    add(span(x0, x1, BON_Y - 0.003, BON_Y + 0.006, z0, z1, mats.black, 0.003));
    for (let k = 0; k < n; k++) {
      const z = z0 + (z1 - z0) * (k + 0.5) / n;
      add(span(x0 + 0.012, x1 - 0.012, BON_Y + 0.004, BON_Y + 0.014, z - 0.008, z + 0.008, mats.black, 0.003));
    }
  };
  for (const s of sides) vent(s * 0.548, s * 0.626, -1.02, -0.90, 3);

  const FZ = FRONT;
  {
    const GX = 0.455, GY0 = 0.885, GY1 = 1.30;
    add(span(-GX + 0.012, GX - 0.012, GY0 + 0.01, GY1 - 0.01, FZ - 0.008, FZ + 0.004, mats.seal));
    add(rbox(2 * GX, 0.052, 0.034, 0.008, mats.black, 0, GY1 - 0.026, FZ - 0.017));
    add(rbox(2 * GX, 0.024, 0.034, 0.006, mats.black, 0, GY0 + 0.012, FZ - 0.017));
    for (const s of sides) add(rbox(0.03, GY1 - GY0, 0.036, 0.008, mats.black, s * (GX - 0.015), (GY0 + GY1) / 2, FZ - 0.018));
    for (let k = 0; k < 5; k++) add(span(-0.36 + k * 0.18 - 0.006, -0.36 + k * 0.18 + 0.006, GY0 + 0.02, GY1 - 0.05, FZ - 0.012, FZ - 0.004, mats.black));
    const NS = 9, sy0 = GY0 + 0.037, sy1 = GY1 - 0.066;
    for (let k = 0; k < NS; k++) {
      const sl = add(rbox(2 * GX - 0.05, 0.016, 0.03, 0.006, mats.black, 0, sy0 + (sy1 - sy0) * k / (NS - 1), FZ - 0.021));
      sl.rotation.x = -0.32;
    }
  }
  const lathe = (pts, mat, seg = 40) => {
    const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
    g.rotateX(-Math.PI / 2);
    const o = mesh(g, mat);
    o.castShadow = false;
    return o;
  };
  const headlamp = () => {
    const g = new THREE.Group();
    g.add(lathe([[0.104, -0.042], [0.106, -0.012], [0.105, -0.004], [0.1, 0], [0.093, -0.001], [0.089, -0.007]], mats.black));
    g.add(lathe([[0.089, -0.007], [0.08, -0.016], [0.066, -0.025], [0.05, -0.031], [0.036, -0.034]], mats.chrome));
    g.add(lathe([[0.036, -0.034], [0.0005, -0.034]], mats.black, 24));
    const pj = new THREE.SphereGeometry(0.05, 24, 6, 0, Math.PI * 2, 0, 0.8);
    pj.rotateX(-Math.PI / 2);
    pj.translate(0, 0, 0.034 + 0.05 * Math.cos(0.8));
    g.add(Object.assign(mesh(pj, mats.headLens), { castShadow: false }));
    g.add(Object.assign(mesh(new THREE.TorusGeometry(0.038, 0.0042, 8, 32), mats.chrome, 0, 0, 0.031), { castShadow: false }));
    g.add(Object.assign(mesh(new THREE.TorusGeometry(0.0805, 0.0042, 8, 48), mats.sideLens, 0, 0, 0.013), { castShadow: false }));
    g.add(lathe([[0.0005, 0.018], [0.03, 0.0168], [0.055, 0.0135], [0.075, 0.0085], [0.088, 0.002], [0.0935, -0.004]].reverse().map(([r, y]) => [r, y]), mats.glassClear, 48));
    for (const a of [0.6, 2.7, 4.71]) g.add(Object.assign(mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.004, 10).rotateX(Math.PI / 2), mats.zinc, Math.cos(a) * 0.099, Math.sin(a) * 0.099, -0.001), { castShadow: false }));
    return g;
  };
  for (const s of sides) {
    const px = s * 0.675, py = 1.1175;
    add(plate(-0.2, -0.1975, 0.2, 0.1975, 0.03, 0.016, mats.black)).position.set(px, py, FZ - 0.006);
    add(frame(-0.184, -0.1815, 0.184, 0.1815, 0.022, 0.016, 0.012, mats.black)).position.set(px, py, FZ - 0.018);
    const hl = add(headlamp());
    hl.position.set(s * 0.628, py, FZ - 0.056);
    out.headLens.push(hl);
    for (const [y, m] of [[py + 0.078, mats.sideLens], [py - 0.082, mats.amber]]) {
      add(mesh(new THREE.TorusGeometry(0.031, 0.0065, 8, 24), mats.black, s * 0.807, y, FZ - 0.03)).castShadow = false;
      add(mesh(new THREE.CylinderGeometry(0.027, 0.028, 0.02, 24).rotateX(Math.PI / 2), m, s * 0.807, y, FZ - 0.025)).castShadow = false;
    }
    for (let k = 0; k < 3; k++) add(span(s * 0.789, s * 0.825, py - 0.027 + k * 0.021, py - 0.018 + k * 0.021, FZ - 0.021, FZ - 0.012, mats.seal));
  }

  {
    const BZ = FZ - 0.225, BT = 0.83;
    const ends = v => { const k = Math.max(0, Math.abs(v.x) - 0.56), d = THREE.MathUtils.clamp((0.72 - v.y) / 0.165, 0, 1); v.y += k * 0.26 * d; };
    for (const s of sides) {
      const arm = extrudePlan([[s * 0.302, FZ + 0.05], [s * 0.302, BZ], [s * 0.56, BZ], [s * 0.86, BZ], [s * 0.985, FZ - 0.07], [s * 0.985, FZ + 0.05]], BT - 0.555, mats.blackMetal, 0.013);
      arm.position.y = 0.555;
      add(reshape(arm, v => { v.y += 0.555; ends(v); v.y -= 0.555; }));
      add(span(s * 0.30, s * 0.306, 0.70, BT - 0.012, BZ + 0.02, FZ + 0.03, mats.blackMetal));
      bolts(add, mats.zinc, [[s * 0.34, 0.80, BZ - 0.0005], [s * 0.34, 0.60, BZ - 0.0005], [s * 0.82, 0.785, BZ - 0.0005]], [0, 0, -1], 0.009);
    }
    add(rbox(0.612, 0.166, 0.27, 0.01, mats.blackMetal, 0, 0.638, FZ - 0.088));
    add(span(-0.302, 0.302, 0.70, 0.79, BZ + 0.001, BZ + 0.02, mats.blackMetal, 0.006));
    {
      const n = 34, w = 0.32, pts = [];
      for (let k = 0; k <= n * 4; k++) { const u = k / (n * 4); pts.push([0.0535 + 0.0048 * Math.abs(Math.sin(u * n * Math.PI)) + 0.004 * Math.sin(u * 7), -w / 2 + u * w]); }
      const rope = add(latheX(pts, 26, mats.tool));
      rope.position.set(0, 0.79, FZ - 0.105);
      for (const s of sides) {
        const f = add(latheX([[0.03, 0], [0.078, 0], [0.08, 0.003], [0.08, 0.009], [0.077, 0.012], [0.03, 0.012]], 36, mats.blackMetal));
        f.position.set(s > 0 ? 0.162 : -0.174, 0.79, FZ - 0.105);
        const h = add(latheX([[0.0005, 0], [0.064, 0], [0.071, 0.006], [0.073, 0.02], [0.073, 0.075], [0.071, 0.085], [0.0005, 0.085]], 32, mats.blackMetal));
        h.position.set(s > 0 ? 0.174 : -0.259, 0.79, FZ - 0.105);
        for (let k = 0; k < 5; k++) { const x = s * (0.187 + k * 0.0125), q = add(latheX([[0.071, -0.0022], [0.0765, -0.0018], [0.0772, 0], [0.0765, 0.0018], [0.071, 0.0022]], 32, mats.blackMetal)); q.position.set(x, 0.79, FZ - 0.105); }
      }
      for (const y of [0.7345, 0.7695]) {
        const r = add(latheX([[0.004, -0.088], [0.012, -0.088], [0.0145, -0.085], [0.0145, 0.085], [0.012, 0.088], [0.004, 0.088]], 18, mats.zinc));
        r.position.set(0, y, BZ - 0.026);
      }
      for (const s of sides) {
        add(mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 0.058, 16), mats.zinc, s * 0.105, 0.752, BZ - 0.026));
        add(rbox(0.012, 0.086, 0.042, 0.004, mats.zinc, s * 0.127, 0.752, BZ - 0.02));
      }
      for (const y of [0.7115, 0.7925]) add(rbox(0.262, 0.007, 0.042, 0.003, mats.zinc, 0, y, BZ - 0.02));
      add(rbox(0.262, 0.088, 0.006, 0.003, mats.seal, 0, 0.752, BZ - 0.002));
      bolts(add, mats.zinc, [[-0.12, 0.7965, BZ - 0.02], [0.12, 0.7965, BZ - 0.02]], [0, 1, 0], 0.006);
      const HZ = BZ - 0.0525;
      add(pipe([[0.033, 0.752, BZ - 0.012], [0.033, 0.7535, HZ + 0.006]], 0.0042, mats.tool, 0.012, 8));
      const eye = add(mesh(new THREE.TorusGeometry(0.0095, 0.0036, 8, 18), mats.reflector, 0.033, 0.7475, HZ));
      eye.rotation.y = 0.5;
      add(pipe([[0.033, 0.739, HZ], [0.034, 0.724, HZ], [0.0525, 0.713, HZ], [0.047, 0.695, HZ + 0.001], [0.026, 0.69, HZ + 0.002], [0.0135, 0.702, HZ + 0.002], [0.0175, 0.714, HZ + 0.002]], 0.0058, mats.reflector, 0.012, 8));
    }
    const AZ = BZ + 0.055;
    add(pipe([[-0.44, BT - 0.01, AZ], [-0.44, 1.015, AZ + 0.025], [0.44, 1.015, AZ + 0.025], [0.44, BT - 0.01, AZ]], 0.03, mats.blackMetal, 0.08, 12));
    for (const s of sides) {
      add(pipe([[s * 0.855, BT - 0.012, AZ + 0.045], [s * 0.70, 0.888, AZ + 0.032], [s * 0.44, 0.94, AZ + 0.015]], 0.024, mats.blackMetal, 0.08, 14));
      for (const [x, z, r] of [[0.44, AZ, 0.045], [0.85, AZ + 0.045, 0.038]]) {
        const f = add(mesh(new THREE.CylinderGeometry(r, r, 0.008, 22), mats.blackMetal, s * x, BT + 0.002, z));
        f.castShadow = false;
        bolts(add, mats.zinc, [[s * x - r * 0.75, BT + 0.006, z], [s * x + r * 0.75, BT + 0.006, z]], [0, 1, 0], 0.005);
      }
    }
    for (const s of sides) {
      const x = s * 0.22, y = 1.107, z = AZ + 0.02;
      add(rbox(0.014, 0.05, 0.035, 0.004, mats.blackMetal, x, 1.045, z + 0.01));
      add(rbox(0.17, 0.115, 0.085, 0.022, mats.black, x, y, z));
      add(frame(-0.07, -0.043, 0.07, 0.043, 0.012, 0.008, 0.014, mats.chrome)).position.set(x, y, z - 0.045);
      add(rbox(0.142, 0.088, 0.012, 0.006, mats.driveLens, x, y, z - 0.044)).castShadow = false;
    }
    for (const s of sides) shackle(add, mats, s * 0.445, 0.545, FZ - 0.21, -1);
    for (const s of sides) {
      add(mesh(new THREE.TorusGeometry(0.05, 0.009, 10, 32), mats.black, s * 0.64, 0.665, BZ - 0.004)).castShadow = false;
      add(mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.012, 28).rotateX(Math.PI / 2), mats.driveLens, s * 0.64, 0.665, BZ - 0.002)).castShadow = false;
    }
    for (const s of sides) {
      const ind = add(rbox(0.085, 0.03, 0.016, 0.007, mats.amber, s * 0.9225, 0.77, FZ - 0.1475));
      ind.rotation.y = -s * Math.atan2(0.155, 0.125);
      ind.position.add(new THREE.Vector3(s * 0.778, 0, -0.628).multiplyScalar(0.004));
      ind.castShadow = false;
    }
  }

  const flareEdge = {};
  for (const [key, A, zc] of [['F', AF, ARCH_F], ['R', AR, ARCH_R]]) {
    for (const s of sides) {
      const { geo, pts, nrm } = flareGeometry(A, zc, s, W, 0.015);
      add(mesh(geo, mats.black));
      for (const b of flareBolts(pts, nrm, s, W, mats.zinc, 8)) add(b);
      if (s > 0) flareEdge[key] = offsetOutline(pts, nrm, 0.12);
    }
  }
  for (const s of sides) {
    const x = s * 0.925, z0 = ARCH_F + 0.64, z1 = ARCH_R - 0.64;
    add(pipe([[s * 0.86, 0.545, z0 - 0.05], [x, 0.545, z0 + 0.06], [x, 0.545, z1 - 0.06], [s * 0.86, 0.545, z1 + 0.05]], 0.032, mats.blackMetal, 0.08, 10));
    add(span(s * 0.82, s * 0.94, 0.57, 0.59, z0 + 0.08, z1 - 0.08, mats.blackMetal, 0.008));
    for (let k = 0; k < 7; k++) add(span(s * 0.83, s * 0.93, 0.589, 0.594, z0 + 0.14 + k * 0.2, z0 + 0.2 + k * 0.2, mats.black));
    for (const z of [z0 + 0.2, 0.0, z1 - 0.2]) add(bar([x, 0.545, z], [s * RG.rail[1], 0.56, z], 0.022, mats.blackMetal, 8));
    const mf = add(rbox(0.25, 0.34, 0.012, 0.01, mats.rubber, s * 0.79, 0.45, ARCH_R + 0.62));
    mf.castShadow = true;
  }

  for (const s of sides) {
    for (const [z, lead] of [[(POST[1] + DOOR_F[0]) / 2, 0.05], [(DOOR_F[1] + DOOR_R[0]) / 2, 0]]) for (const y of [0.86, 1.22]) hinge(add, mats, [s * (W - 0.002), y, z], [s, 0, 0], lead);
    for (const z of [0.115, 0.86]) doorHandle(add, mats, s, W, 1.165, z);
    add(rbox(0.012, 0.026, 0.065, 0.006, mats.amber, s * (W + 0.006), 1.22, -1.62)).castShadow = false;
    add(frame(-0.0335, -0.0135, 0.0335, 0.0135, 0.005, 0.005, 0.008, mats.black)).position.set(s * (W + 0.003), 1.22, -1.62);
    body.children.at(-1).rotation.y = Math.PI / 2;
  }
  {
    const f = o => { o.position.add(new THREE.Vector3(W, 1.12, 2.0)); return add(o); };
    const rim = f(frame(-0.0575, -0.065, 0.0575, 0.065, 0.03, 0.012, 0.012, mats.black, 0.004)), dish = f(plate(-0.058, -0.0655, 0.058, 0.0655, 0.03, 0.004, mats.black, 0));
    rim.rotation.y = dish.rotation.y = Math.PI / 2;
    rim.position.x += 0.003; dish.position.x += 0.0015;
    f(latheX([[0.047, 0.002], [0.047, 0.01], [0.0455, 0.014], [0.038, 0.0165], [0.0005, 0.0175]], 36, mats.black));
    f(rbox(0.012, 0.018, 0.078, 0.006, mats.black, 0.0205, 0, 0)).rotation.x = 0.5;
    f(mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.004, 12).rotateZ(Math.PI / 2), mats.zinc, 0.0272, 0, 0));
    bolts(add, mats.zinc, [[W + 0.0092, 1.12 - 0.071, 2.0], [W + 0.0092, 1.12 + 0.071, 2.0]], [1, 0, 0], 0.0045);
  }

  const gh = new THREE.Group();
  body.add(gh);
  const g = o => add(o, gh);
  const pz = D.pillarZ;
  const winY0 = 1.445, winY1 = 1.885;
  const windows = [
    [[pz(winY0) + 0.085, winY0], [0.135, winY0], [0.135, winY1], [pz(winY1) + 0.085, winY1]],
    [[0.335, winY0], [0.895, winY0], [0.895, winY1], [0.335, winY1]],
    [[1.135, winY0], [2.105, winY0], [2.105, winY1], [1.135, winY1]],
  ];
  const grow = (poly, d) => {
    const n = poly.length, outP = [];
    const cz = poly.reduce((a, p) => a + p[0], 0) / n, cy = poly.reduce((a, p) => a + p[1], 0) / n;
    for (let i = 0; i < n; i++) {
      const p = poly[i], a = poly[(i - 1 + n) % n], c = poly[(i + 1) % n];
      const e1 = new THREE.Vector2(p[0] - a[0], p[1] - a[1]).normalize(), e2 = new THREE.Vector2(c[0] - p[0], c[1] - p[1]).normalize();
      let n1 = new THREE.Vector2(e1.y, -e1.x), n2 = new THREE.Vector2(e2.y, -e2.x);
      if (n1.dot(new THREE.Vector2(p[0] - cz, p[1] - cy)) < 0) { n1.negate(); n2.negate(); }
      const m = n1.clone().add(n2).normalize();
      const k = d / Math.max(0.3, m.dot(n1));
      outP.push([p[0] + m.x * k, p[1] + m.y * k]);
    }
    return outP;
  };
  for (const s of sides) {
    const top = EAVE - 0.018, A = 0.046;
    for (const [outline, hole] of [
      [[[pz(WAIST), WAIST], [pz(WAIST) + A, WAIST], [pz(top + 0.006) + A, top + 0.006], [QUART, top + 0.006], [QUART, WAIST], [REAR, WAIST], [REAR, EAVE], [pz(EAVE), EAVE]], windows[2]],
      [[[pz(WAIST) + A + 0.007, WAIST + 0.003], [DOOR_F[1], WAIST + 0.003], [DOOR_F[1], top - 0.012], [DOOR_F[1] - 0.012, top], [pz(top) + A + 0.007, top]], windows[0]],
      [[[DOOR_R[0], WAIST + 0.003], [DOOR_R[1], WAIST + 0.003], [DOOR_R[1], top - 0.012], [DOOR_R[1] - 0.012, top], [DOOR_R[0] + 0.012, top], [DOOR_R[0], top - 0.012]], windows[1]],
    ]) {
      const sh = polyShape(outline, 0);
      sh.holes.push(polyPath(hole, 0.035));
      const panel = extrudeShape(sh, 0.035, mats.paint, 'zy', 0.006);
      panel.position.x = s * (WG - 0.0175);
      g(panel);
    }
    {
      const x0 = s * (WG - 0.032), x1 = s * (WG - 0.014);
      for (const z of [(DOOR_F[1] + DOOR_R[0]) / 2, (DOOR_R[1] + QUART) / 2]) g(span(x0, x1, WAIST, EAVE - 0.006, z - 0.016, z + 0.016, mats.seal));
      g(span(x0, x1, top - 0.012, top + 0.014, pz(EAVE) + 0.03, QUART, mats.seal));
      const slat = extrudeProfile([[pz(WAIST) + 0.03, WAIST], [pz(WAIST) + 0.068, WAIST], [pz(top) + 0.068, top], [pz(top) + 0.03, top]], 0.018, mats.seal, 0);
      slat.position.x = (x0 + x1) / 2;
      g(slat);
    }
    for (const [wi, w] of windows.entries()) {
      const seal = extrudeShape((() => { const sh = polyShape(grow(w, 0.022), 0.05); sh.holes.push(polyPath(w, 0.035)); return sh; })(), 0.014, mats.seal, 'zy', 0.004);
      seal.position.x = s * (WG + 0.002);
      g(seal);
      const gl = extrudeShape(polyShape(grow(w, 0.006), 0.04), 0.006, wi === 0 ? mats.glassClear : mats.glass, 'zy', 0);
      gl.position.x = s * (WG - 0.012);
      gl.castShadow = false;
      g(gl);
    }
    for (const z of [0.615, 1.62]) g(span(s * (WG - 0.016), s * (WG - 0.004), winY0, winY1, z - 0.012, z + 0.012, mats.seal));
    const x = s * (WG + 0.0005);
    g(span(s * (WG - 0.004), s * (WG + 0.018), EAVE - 0.004, EAVE + 0.014, pz(EAVE) - 0.03, REAR - 0.002, mats.paint, 0.005));
    rivets(g, mats.paint, [x, EAVE - 0.028, QUART + 0.04], [x, EAVE - 0.028, REAR - 0.04], 12, [s, 0, 0]);
    rivets(g, mats.paint, [x, WAIST + 0.028, 1.02], [x, WAIST + 0.028, REAR - 0.05], 10, [s, 0, 0]);
  }
  const CH = 0.085;
  {
    const sec = [[-WG, EAVE - 0.012], [WG, EAVE - 0.012], [WG, EAVE], [WG - CH, ROOF], [-(WG - CH), ROOF], [-WG, EAVE]];
    const z0 = pz(EAVE) - 0.045, z1 = REAR + 0.004;
    const roof = extrudeFront(sec, z1 - z0, mats.paint, 0.012);
    roof.position.z = (z0 + z1) / 2;
    g(roof);
    for (const x of [-0.42, 0, 0.42]) g(rbox(0.05, 0.016, z1 - z0 - 0.25, 0.007, mats.paint, x, ROOF + 0.004, (z0 + z1) / 2 + 0.06));
    const nx = (ROOF - EAVE) / Math.hypot(CH, ROOF - EAVE), ny = CH / Math.hypot(CH, ROOF - EAVE);
    for (const s of sides) {
      for (const [za, zb] of [[-0.36, 0.10], [0.36, 0.86], [1.18, 2.08]]) {
        const t0 = 0.16, t1 = 0.86;
        const p0 = [WG - CH * t0, EAVE + (ROOF - EAVE) * t0], p1 = [WG - CH * t1, EAVE + (ROOF - EAVE) * t1];
        const o = 0.004;
        const q = [[p0[0] + nx * o, p0[1] + ny * o], [p0[0] + nx * (o + 0.006), p0[1] + ny * (o + 0.006)], [p1[0] + nx * (o + 0.006), p1[1] + ny * (o + 0.006)], [p1[0] + nx * o, p1[1] + ny * o]];
        const pts = q.map(([a, b]) => [s * a, b]);
        if (s < 0) pts.reverse();
        const aw = extrudeFront(pts, zb - za, mats.glassDark, 0);
        aw.castShadow = false;
        aw.position.z = (za + zb) / 2;
        g(aw);
      }
    }
  }
  {
    const holes = [[-0.795, 1.43, -0.585, 1.83, 0.045], [0.585, 1.43, 0.795, 1.83, 0.045], [-0.43, 1.43, 0.43, 1.87, 0.035]];
    const DX = 0.516, G = 0.523, dt = 1.931;
    const around = polyShape([[-WG, WAIST], [-G, WAIST], [-G, dt + 0.007], [G, dt + 0.007], [G, WAIST], [WG, WAIST], [WG, EAVE], [WG - CH, ROOF - 0.002], [-(WG - CH), ROOF - 0.002], [-WG, EAVE]], 0);
    const door = polyShape([[-DX, WAIST + 0.003], [DX, WAIST + 0.003], [DX, dt], [-DX, dt]], 0);
    for (const [i, [x0, y0, x1, y1, r]] of holes.entries()) (i < 2 ? around : door).holes.push(rrPath(x0, y0, x1, y1, r));
    for (const sh of [around, door]) {
      const rf = extrudeShape(sh, 0.035, mats.paint, 'xy', 0.006);
      rf.position.z = REAR - 0.0175;
      g(rf);
    }
    for (const s of sides) g(span(s * 0.502, s * 0.538, WAIST, 1.945, REAR - 0.031, REAR - 0.014, mats.seal));
    g(span(-0.53, 0.53, 1.92, 1.948, REAR - 0.031, REAR - 0.014, mats.seal));
    for (const [x0, y0, x1, y1, r] of holes) {
      const sealF = frame(x0, y0, x1, y1, r, 0.02, 0.012, mats.seal);
      sealF.position.z = REAR + 0.002;
      g(sealF);
      const gl = plate(x0 - 0.006, y0 - 0.006, x1 + 0.006, y1 + 0.006, r, 0.006, mats.glass, 0);
      gl.position.z = REAR - 0.012;
      gl.castShadow = false;
      g(gl);
    }
    out.cbl = g(rbox(0.26, 0.032, 0.03, 0.01, mats.brake, 0, 1.955, REAR + 0.006));
  }
  {
    const ws = new THREE.Group();
    ws.position.set(0, WAIST, SCREEN);
    const ang = Math.atan2(D.RAKE, EAVE - WAIST);
    ws.rotation.x = ang;
    gh.add(ws);
    const L = Math.hypot(D.RAKE, EAVE - WAIST) + 0.012;
    const hx = WG - 0.072, hy0 = 0.045, hy1 = L - 0.078;
    const sh = polyShape([[-WG, 0], [WG, 0], [WG, L], [-WG, L]], 0);
    sh.holes.push(rrPath(-hx, hy0, hx, hy1, 0.035));
    const fr = extrudeShape(sh, 0.05, mats.paint, 'xy', 0.01);
    fr.position.z = 0.0;
    add(fr, ws);
    const sealF = frame(-hx, hy0, hx, hy1, 0.035, 0.018, 0.012, mats.seal);
    sealF.position.z = -0.026;
    add(sealF, ws);
    const gl = plate(-hx - 0.006, hy0 - 0.006, hx + 0.006, hy1 + 0.006, 0.035, 0.006, mats.glassClear, 0);
    gl.position.z = -0.012;
    gl.castShadow = false;
    add(gl, ws);
    for (const s of sides) add(rbox(0.07, 0.03, 0.03, 0.008, mats.paint, s * 0.45, 0.015, -0.03), ws);
  }
  warpGroup(gh, tumblehome(WAIST, D.TUMBLE));

  {
    const t = Math.atan2(D.RAKE, EAVE - WAIST);
    const at = [-0.56, 0.02], y = WAIST + 0.048, c = Math.cos(t), s = Math.sin(t), top = Math.hypot(D.RAKE, EAVE - WAIST) - 0.066, on = u => [WAIST + u * c + 0.012 * s, SCREEN + u * s - 0.012 * c];
    out.wipers = at.map(x0 => wiper(add, mats, new THREE.Vector3(x0, y, SCREEN - 0.030 + 0.048 * Math.tan(t)), t));
    out.screen = { lo: on(0.045), hi: on(top), half: WG - 0.072, pivots: at.map(x => [x, y]), r: [0.053, 0.485] };
    wiper(add, mats, new THREE.Vector3(REAR_WIPER.x, REAR_WIPER.y, REAR + 0.003), 0, { turn: -0.2, size: REAR_WIPER.size, rear: true });
  }

  out.mirrors = [];
  for (const s of sides) {
    add(pipe([[s * (W - 0.02), WAIST + 0.02, -0.63], [s * (W + 0.1), WAIST + 0.06, -0.635], [s * (W + 0.14), 1.50, -0.62]], 0.013, mats.black, 0.05, 8));
    const head = new THREE.Group();
    head.position.set(s * (W + 0.19), 1.595, -0.6);
    head.rotation.set(0.02, s < 0 ? 0.35 : -0.5, 0, 'YXZ');
    add(head);
    head.add(rbox(0.164, 0.238, 0.05, 0.022, mats.black, 0, 0, -0.012));
    head.add(rbox(0.12, 0.19, 0.05, 0.024, mats.black, 0, 0, -0.036));
    head.add(frame(-0.0675, -0.1025, 0.0675, 0.1025, 0.014, 0.011, 0.012, mats.black)).children.at(-1).position.set(0, 0, 0.012);
    const glass = mirrorGlass(0.137, 0.207, 0.015, mats.mirror, { wide: 0.42 });
    glass.position.z = 0.0135;
    head.add(glass);
    out.mirrors.push(glass);
  }

  {
    const x0 = W + 0.03;
    add(rbox(0.07, 0.34, 0.25, 0.03, mats.black, x0, 1.17, -0.85));
    const tw = y => WG * D.tumble(y) + 0.06;
    const pts = [[x0, 1.30, -0.82], [x0 + 0.002, 1.40, -0.76], [tw(1.5), 1.52, pz(1.52) - 0.035], [tw(1.75), 1.75, pz(1.75) - 0.035], [tw(1.95), 1.97, pz(1.97) - 0.03]];
    add(pipe(pts, 0.046, mats.black, 0.12, 14));
    const top = pts[pts.length - 1];
    add(pipe([top, [top[0], 2.06, top[2]], [top[0], 2.08, top[2] - 0.06]], 0.046, mats.black, 0.05, 14));
    add(rbox(0.13, 0.14, 0.21, 0.035, mats.black, top[0], 2.085, top[2] - 0.08));
    add(rbox(0.105, 0.09, 0.02, 0.01, mats.seal, top[0], 2.08, top[2] - 0.188));
    for (const y of [1.6, 1.86]) add(bar([tw(y), y, pz(y) - 0.035], [WG * D.tumble(y) - 0.01, y, pz(y) + 0.01], 0.01, mats.black, 6));
  }

  {
      for (const s of sides) {
      add(rbox(0.1, 0.1, 0.02, 0.012, mats.black, s * 0.828, 1.14, REAR + 0.008));
      add(rbox(0.075, 0.075, 0.016, 0.01, mats.amber, s * 0.828, 1.14, REAR + 0.016)).castShadow = false;
      add(rbox(0.27, 0.12, 0.022, 0.014, mats.black, s * 0.745, 0.835, REAR + 0.008));
      const cx = [0.835, 0.75, 0.665];
      const cm = [mats.amber, mats.tail, mats.brake];
      for (let k = 0; k < 3; k++) add(rbox(0.074, 0.092, 0.016, 0.008, cm[k], s * cx[k], 0.835, REAR + 0.017)).castShadow = false;
      if (s > 0) add(rbox(0.06, 0.03, 0.01, 0.006, mats.reflector, s * 0.69, 0.925, REAR + 0.006));
    }
    for (const y of [0.92, 1.24, 1.56]) hinge(add, mats, [y > WAIST ? 0.5195 * D.tumble(y) : 0.5195, y, REAR - 0.001], [0, 0, 1], 0.045);
    add(rbox(0.15, 0.045, 0.006, 0.003, mats.black, -0.37, 1.12, REAR + 0.003));
    add(pipe([[-0.43, 1.12, REAR + 0.004], [-0.425, 1.12, REAR + 0.034], [-0.325, 1.12, REAR + 0.036], [-0.31, 1.12, REAR + 0.02]], 0.0095, mats.black, 0.014, 10));
    add(mesh(new THREE.CylinderGeometry(0.0105, 0.0115, 0.016, 16).rotateX(Math.PI / 2), mats.zinc, -0.47, 1.12, REAR + 0.008));
    add(rbox(0.36, 0.36, 0.06, 0.02, mats.blackMetal, 0, 1.17, REAR + 0.04));
    const bp = extrudePlan([[-0.955, REAR - 0.02], [-0.955, REAR + 0.11], [-0.9, REAR + 0.165], [0.9, REAR + 0.165], [0.955, REAR + 0.11], [0.955, REAR - 0.02]], 0.19, mats.blackMetal, 0.014);
    bp.position.y = 0.535;
    add(bp);
    for (const s of sides) {
      const lx = [0.86, 0.785, 0.71], lm = [mats.amber, mats.brake, mats.reverse];
      add(rbox(0.235, 0.075, 0.012, 0.008, mats.seal, s * 0.785, 0.64, REAR + 0.164));
      for (let k = 0; k < 3; k++) add(rbox(0.065, 0.06, 0.014, 0.006, lm[k], s * lx[k], 0.64, REAR + 0.168)).castShadow = false;
      shackle(add, mats, s * 0.47, 0.525, REAR + 0.15, 1);
    }
    add(span(-0.06, 0.06, 0.55, 0.62, REAR + 0.12, REAR + 0.24, mats.blackMetal, 0.008));
    add(span(-0.035, 0.035, 0.565, 0.605, REAR + 0.238, REAR + 0.242, mats.seal));
    add(span(-0.16, 0.16, 0.70, 0.725, REAR + 0.02, REAR + 0.15, mats.black, 0.005));
  }

  const rack = new THREE.Group();
  body.add(rack);
  const rk = o => add(o, rack);
  const RY0 = ROOF + 0.10, RY1 = ROOF + 0.30, RX = 0.79, RZ0 = -0.56, RZ1 = 2.27;
  rk(pipe([[-RX, RY0, RZ0], [RX, RY0, RZ0], [RX, RY0, RZ1], [-RX, RY0, RZ1]], 0.019, mats.blackMetal, 0.1, 8, true));
  rk(pipe([[-RX - 0.01, RY1, RZ0 + 0.1], [RX + 0.01, RY1, RZ0 + 0.1], [RX + 0.01, RY1, RZ1], [-RX - 0.01, RY1, RZ1]], 0.019, mats.blackMetal, 0.13, 8, true));
  const posts = [RZ0 + 0.1, 0.05, 0.5, 0.95, 1.4, 1.85, RZ1];
  for (const s of sides) {
    rk(bar([s * RX, RY0 + 0.1, RZ0 + 0.12], [s * RX, RY0 + 0.1, RZ1], 0.014, mats.blackMetal, 8));
    for (const z of posts) rk(bar([s * RX, RY0, z], [s * (RX + 0.01), RY1, z], 0.016, mats.blackMetal, 8));
    for (const z of [-0.32, 0.35, 1.0, 1.62, 2.18]) {
      const xg = WG * D.tumble(EAVE) + 0.006;
      rk(rbox(0.05, 0.03, 0.07, 0.008, mats.blackMetal, s * xg, EAVE + 0.02, z));
      rk(bar([s * xg, EAVE + 0.03, z], [s * (RX - 0.01), RY0, z], 0.014, mats.blackMetal, 8));
    }
  }
  for (let k = 0; k <= 4; k++) { const z = RZ0 + 0.06 + (RZ1 - RZ0 - 0.12) * k / 4; rk(bar([-RX, RY0, z], [RX, RY0, z], 0.016, mats.blackMetal, 8)); }
  for (const x of [-0.4, 0.4]) rk(bar([x, RY0 + 0.018, RZ0 + 0.05], [x, RY0 + 0.018, RZ1 - 0.05], 0.012, mats.blackMetal, 6));
  const LBZ = RZ0 - 0.04, LBY = RY0 + 0.05;
  rk(bar([-0.74, LBY - 0.035, LBZ + 0.03], [0.74, LBY - 0.035, LBZ + 0.03], 0.02, mats.blackMetal, 8));
  for (const s of sides) rk(bar([s * 0.74, LBY - 0.035, LBZ + 0.03], [s * RX, RY0, RZ0 + 0.06], 0.018, mats.blackMetal, 8));
  out.auxLens = [];
  for (const x of [-0.56, -0.28, 0.28, 0.56]) {
    rk(rbox(0.18, 0.135, 0.1, 0.02, mats.black, x, LBY + 0.04, LBZ));
    rk(rbox(0.012, 0.05, 0.04, 0.004, mats.black, x, LBY - 0.035, LBZ + 0.02));
    rk(frame(-0.07, -0.051, 0.07, 0.051, 0.01, 0.008, 0.014, mats.chrome)).position.set(x, LBY + 0.04, LBZ - 0.05);
    const lens = rk(rbox(0.142, 0.104, 0.014, 0.006, mats.auxLens, x, LBY + 0.04, LBZ - 0.048));
    lens.castShadow = false;
    out.auxLens.push(lens);
  }
  rk(rbox(0.1, 0.03, 0.08, 0.01, mats.black, 0, LBY - 0.01, LBZ + 0.02));
  const bc = rk(mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.075, 18), mats.beacon, 0, LBY + 0.04, LBZ + 0.02));
  bc.castShadow = false;
  rk(mesh(new THREE.SphereGeometry(0.045, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mats.beacon, 0, LBY + 0.077, LBZ + 0.02)).castShadow = false;
  for (const s of sides) {
    rk(rbox(0.11, 0.08, 0.07, 0.012, mats.black, s * 0.6, RY1 + 0.03, RZ1 + 0.02));
    rk(rbox(0.09, 0.06, 0.012, 0.005, mats.workLens, s * 0.6, RY1 + 0.03, RZ1 + 0.058)).castShadow = false;
  }
  out.rack = rack;

  buildBay(mats, body, block);
  buildDetails(mats, body);
  buildChassis(mats, add);
  add(span(-0.4, 0.4, 0.8, 1.2, FRONT + 0.06, FRONT + 0.12, mats.chassis));

  out.anchors = {
    head: [0, 1.0, FRONT - 0.31],
    aux: [0, LBY + 0.04, LBZ - 0.12],
    rear: [0, 0.82, REAR + 0.3],
  };
  return out;
}
