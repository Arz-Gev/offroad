import * as THREE from 'three';
import { mesh, rbox, span, bar, pipe, extrudeProfile, extrudeFront } from '../geom.js';
import { D } from './dims.js';

export const RG = {
  rail: [0.30, 0.38],
  front: {
    diffX: 0.15,
    kingpinX: 0.595,
    springX: 0.455, springTop: 0.765,
    shockTop: 0.965,
    armPivot: [0.34, 0.43, -0.40],
    armX: 0.33,
    panhard: [-0.34, 0.48, -1.507],
    panhardAxle: [0.40, 0.01, -0.11],
    dropArm: [-0.425, 0.68, -1.82],
    bumpX: 0.34,
  },
  rear: {
    diffX: 0.12,
    springX: 0.50, springTop: 0.725,
    shockX: 0.56, shockTop: [0.56, 0.725, 1.17],
    linkPivot: [0.34, 0.43, 0.55],
    linkX: 0.40,
    aFrame: [0.27, 0.58, 0.90],
    arbLink: [0.34, 0.565, 1.617],
    bumpX: 0.34,
  },
  transfer: { front: [0.15, 0.50, -0.17], rear: [0.15, 0.50, 0.45] },
};

const RAIL = [[-1.94, 0.78], [-1.15, 0.78], [-0.88, 0.64], [-0.80, 0.62], [0.80, 0.62], [1.10, 0.74], [2.33, 0.74],
  [2.33, 0.58], [1.05, 0.58], [0.75, 0.46], [-0.75, 0.46], [-1.05, 0.64], [-1.94, 0.64]];

const latheY = (pts, seg = 24) => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);
const latheZ = (pts, seg = 24) => latheY(pts, seg).rotateX(Math.PI / 2);
const hexY = (r, h) => new THREE.CylinderGeometry(r, r, h, 6);

export function buildChassis(mats, add) {
  const G = mats.galv, A = mats.alloy, sides = [-1, 1];
  const [RI, RO] = RG.rail, RX = (RI + RO) / 2;
  const { ARCH_F, ARCH_R } = D;
  const F = RG.front, R = RG.rear;
  const quiet = o => { o.castShadow = false; return add(o); };

  for (const s of sides) {
    const r = extrudeProfile(RAIL, RO - RI, G, 0.008);
    r.position.x = s * RX;
    add(r);
  }
  add(span(-RI, RI, 0.64, 0.78, -1.94, -1.86, G));
  add(span(-RO, RO, 0.58, 0.74, 2.22, 2.33, G));
  for (const [x0, x1, y0, y1] of [[-RI, 0.05, 0.50, 0.56], [0.05, 0.25, 0.545, 0.58], [0.25, RI, 0.50, 0.56]]) add(span(x0, x1, y0, y1, -0.33, -0.27, G));
  for (const x of [-0.07, 0.07]) quiet(rbox(0.06, 0.02, 0.05, 0.006, mats.rubber, x, 0.575, -0.30));
  for (const s of sides) for (const [z, y0, y1] of [[-0.70, 0.58, 0.66], [0.20, 0.585, 0.66], [2.10, 0.62, 0.75]]) {
    if (s > 0 && z > 2) continue;
    const o = extrudeFront([[s * RO, y0], [s * 0.86, y1 - 0.03], [s * 0.86, y1], [s * RO, y1]], 0.06, G, 0.004);
    o.position.z = z;
    add(o);
  }
  for (const s of sides) add(span(s * 0.70, s * 0.88, 0.615, 0.69, ARCH_R + 0.606, ARCH_R + 0.628, mats.blackMetal));

  for (const s of sides) {
    const sx = s * F.springX, fz = ARCH_F;
    add(span(s * RO, sx + s * 0.1, F.springTop, 0.78, fz - 0.1, fz + 0.1, G));
    for (const dz of [-0.085, 0.085]) {
      const gs = extrudeFront([[s * RO, F.springTop], [sx + s * 0.085, F.springTop], [s * RO, 0.65]], 0.01, G, 0.002);
      gs.position.z = fz + dz;
      add(gs);
    }
    add(mesh(latheY([[0.1, 0], [0.1, 0.01], [0.092, 0.014], [0.054, 0.19], [0.048, 0.2], [0, 0.2]], 28), G, sx, 0.78, fz));
    for (let k = 0; k < 6; k++) {
      const a = (k + 0.5) / 6 * Math.PI * 2;
      quiet(mesh(hexY(0.009, 0.012), mats.zinc, sx + Math.cos(a) * 0.088, 0.788, fz + Math.sin(a) * 0.088));
    }
    quiet(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 12), mats.rubber, sx, 0.99, fz));
    quiet(mesh(hexY(0.012, 0.02), mats.zinc, sx, 1.01, fz));
    quiet(mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.15, 14), mats.blackMetal, sx, 0.88, fz - 0.115));
    for (const y of [0.81, 0.955]) quiet(mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.012, 14), mats.zinc, sx, y, fz - 0.115));
    quiet(pipe([[sx, 0.96, fz - 0.115], [sx, 0.99, fz - 0.09], [sx, 0.985, fz - 0.03]], 0.0065, mats.rubber, 0.02, 6));
    for (const dx of [-0.04, 0.04]) add(span(s * F.armPivot[0] + dx - 0.004, s * F.armPivot[0] + dx + 0.004, 0.395, 0.47, -0.45, -0.35, G));
    quiet(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.072, 14).rotateZ(Math.PI / 2), mats.rubber, s * F.armPivot[0], F.armPivot[1], F.armPivot[2]));
    quiet(bar([s * F.armPivot[0] - 0.05, F.armPivot[1], F.armPivot[2]], [s * F.armPivot[0] + 0.05, F.armPivot[1], F.armPivot[2]], 0.008, mats.zinc, 6));
    add(span(s * (RX - 0.035), s * (RX + 0.035), 0.625, 0.64, fz - 0.07, fz, G));
    quiet(mesh(new THREE.CylinderGeometry(0.024, 0.034, 0.03, 12), mats.rubber, s * RX, 0.61, fz - 0.035));
  }
  {
    const [x, y, z] = F.panhard;
    for (const dz of [-0.04, 0.04]) add(span(x - 0.04, x + 0.04, y - 0.035, 0.645, z + dz - 0.004, z + dz + 0.004, G));
    quiet(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.07, 14).rotateX(Math.PI / 2), mats.rubber, x, y, z));
    quiet(bar([x, y, z - 0.05], [x, y, z + 0.05], 0.008, mats.zinc, 6));
  }
  {
    const [x, y, z] = F.dropArm;
    add(rbox(0.09, 0.12, 0.1, 0.012, mats.blackMetal, -0.425, 0.72, -1.88));
    add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 18).rotateX(Math.PI / 2), mats.blackMetal, x, y, z - 0.015));
    add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 14).rotateZ(Math.PI / 2), mats.blackMetal, -0.39, 0.74, -1.88));
    add(bar([-0.40, 0.77, -1.84], [-0.30, 0.93, -1.74], 0.014, mats.steel, 8));
    quiet(rbox(0.036, 0.036, 0.036, 0.006, mats.steel, -0.40, 0.77, -1.84));
  }

  for (const s of sides) {
    const sx = s * R.springX, rz = ARCH_R;
    add(span(s * RO, sx + s * 0.1, R.springTop, 0.74, rz - 0.1, rz + 0.1, G));
    for (const dz of [-0.085, 0.085]) {
      const gs = extrudeFront([[s * RO, R.springTop], [sx + s * 0.085, R.springTop], [s * RO, 0.62]], 0.01, G, 0.002);
      gs.position.z = rz + dz;
      add(gs);
    }
    const [dx, dy, dz] = R.shockTop;
    add(span(s * RO, s * (dx + 0.035), dy - 0.03, 0.74, dz - 0.03, dz - 0.022, G));
    add(span(s * RO, s * (dx + 0.035), dy - 0.03, 0.74, dz + 0.022, dz + 0.03, G));
    add(span(s * RO, s * (dx + 0.035), 0.732, 0.74, dz - 0.03, dz + 0.03, G));
    quiet(bar([s * (dx - 0.04), dy, dz], [s * (dx + 0.04), dy, dz], 0.009, mats.zinc, 6));
    const [lx, ly, lz] = R.linkPivot;
    for (const ddx of [-0.04, 0.04]) add(span(s * lx + ddx - 0.004, s * lx + ddx + 0.004, 0.395, 0.47, lz - 0.05, lz + 0.05, G));
    quiet(mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.072, 14).rotateZ(Math.PI / 2), mats.rubber, s * lx, ly, lz));
    const [ax, ay, az] = R.aFrame;
    for (const ddz of [-0.035, 0.035]) add(span(s * RI, s * (ax - 0.04), ay - 0.045, ay + 0.04, az + ddz - 0.004, az + ddz + 0.004, G));
    quiet(mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.062, 14).rotateX(Math.PI / 2), mats.rubber, s * ax, ay, az));
    const [bx, by, bz] = R.arbLink;
    add(span(s * (bx - 0.03), s * (bx + 0.03), by + 0.005, 0.585, bz - 0.025, bz + 0.025, G));
    quiet(mesh(new THREE.SphereGeometry(0.017, 12, 8), mats.blackMetal, s * bx, by, bz));
    add(span(s * (RX - 0.035), s * (RX + 0.035), 0.565, 0.58, rz - 0.035, rz + 0.035, G));
    quiet(mesh(new THREE.CylinderGeometry(0.024, 0.034, 0.03, 12), mats.rubber, s * RX, 0.55, rz));
  }

  {
    const v8 = extrudeFront([[-0.16, 0.70], [0.16, 0.70], [0.25, 0.80], [0.30, 0.93], [0.29, 1.04], [0.16, 1.10], [-0.16, 1.10], [-0.29, 1.04], [-0.30, 0.93], [-0.25, 0.80]], 1.0, A, 0.02);
    v8.position.z = -1.35;
    add(v8);
    add(span(-0.15, 0.15, 1.10, 1.16, -1.75, -0.95, A, 0.02));
    add(span(-0.15, 0.15, 0.665, 0.705, -1.80, -1.20, mats.chassis, 0.01));
    add(span(-0.19, 0.05, 0.45, 0.705, -1.20, -0.88, mats.chassis, 0.02));
    quiet(mesh(hexY(0.012, 0.012), mats.zinc, -0.07, 0.445, -1.0));
    for (const s of sides) add(rbox(0.11, 0.06, 0.08, 0.01, mats.rubber, s * 0.245, 0.73, -1.55));
    add(mesh(latheZ([[0, -0.85], [0.2, -0.85], [0.2, -0.80], [0.18, -0.72], [0.15, -0.64], [0.14, -0.62], [0, -0.62]], 28), A, 0, 0.79, 0));
    add(rbox(0.25, 0.18, 0.56, 0.03, A, 0, 0.67, -0.34));
    for (const z of [-0.52, -0.38, -0.24]) add(rbox(0.268, 0.19, 0.014, 0.004, A, 0, 0.67, z));
    add(rbox(0.33, 0.29, 0.36, 0.035, A, 0.095, 0.575, 0.12));
    add(rbox(0.12, 0.08, 0.1, 0.02, A, 0.0, 0.69, 0.14));
    const [tx, ty] = RG.transfer.front;
    add(mesh(latheZ([[0, -0.17], [0.055, -0.17], [0.055, -0.158], [0.042, -0.155], [0.05, -0.1], [0.06, -0.06], [0, -0.06]], 20), A, tx, ty, 0));
    add(mesh(latheZ([[0, 0.3], [0.06, 0.3], [0.05, 0.34], [0.085, 0.35], [0.085, 0.425], [0.04, 0.43], [0.055, 0.438], [0.055, 0.45], [0, 0.45]], 24), mats.steel, tx, ty, 0));
    for (let k = 0; k < 4; k++) {
      const fin = mesh(new THREE.TorusGeometry(0.086, 0.004, 4, 24), mats.steel, tx, ty, 0.36 + k * 0.02);
      fin.castShadow = false;
      add(fin);
    }
  }

  {
    const E = mats.exhaust;
    add(pipe([[-0.275, 0.82, -1.42], [-0.27, 0.66, -1.28], [-0.25, 0.50, -1.02], [-0.24, 0.47, -0.70], [-0.24, 0.47, 0.42], [-0.24, 0.525, 0.615]], 0.027, E, 0.12, 10));
    add(pipe([[0.275, 0.82, -1.42], [0.27, 0.66, -1.28], [0.26, 0.58, -1.0], [0.18, 0.555, -0.80], [-0.12, 0.555, -0.76], [-0.235, 0.48, -0.62]], 0.024, E, 0.1, 10));
    const box = (x, y, z, rx, ry, len) => add(mesh(new THREE.CylinderGeometry(1, 1, len, 22).rotateX(Math.PI / 2).scale(rx, ry, 1), E, x, y, z));
    box(-0.24, 0.525, 0.735, 0.085, 0.065, 0.24);
    box(-0.225, 0.68, 1.88, 0.09, 0.06, 0.40);
    add(pipe([[-0.24, 0.525, 0.855], [-0.24, 0.49, 0.95], [-0.24, 0.49, 1.02], [-0.24, 0.66, 1.20], [-0.24, 0.69, 1.40], [-0.23, 0.68, 1.68]], 0.026, E, 0.1, 10));
    add(pipe([[-0.225, 0.64, 2.08], [-0.27, 0.56, 2.15], [-0.50, 0.55, 2.16], [-0.64, 0.545, 2.16]], 0.026, E, 0.06, 10));
    quiet(rbox(0.025, 0.16, 0.012, 0.004, mats.rubber, -0.24, 0.578, 0.30));
    quiet(rbox(0.025, 0.04, 0.012, 0.004, mats.rubber, -0.24, 0.733, 1.40));
    add(rbox(0.24, 0.24, 0.40, 0.025, mats.blackMetal, 0.52, 0.60, 2.0));
    add(span(0.39, 0.65, 0.466, 0.478, 1.79, 2.21, G, 0.004));
    for (const z of [1.86, 2.14]) {
      add(span(0.39, 0.65, 0.466, 0.478 + 0.004, z - 0.02, z + 0.02, G));
      add(span(0.643, 0.651, 0.466, 0.62, z - 0.02, z + 0.02, G));
    }
  }

  quiet(pipe([[-0.295, 0.70, -1.62], [-0.295, 0.70, -1.15], [-0.295, 0.585, -0.85], [-0.295, 0.585, 0.85], [-0.295, 0.70, 1.12], [-0.295, 0.70, 1.30]], 0.004, mats.zinc, 0.08, 5));
}
