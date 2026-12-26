import * as THREE from 'three';
import { D } from './dims.js';
import { mesh, rbox, span, bar, pipe, extrudeFront, latheX, punch, mergeStatic } from '../geom.js';
import { bolts } from './details.js';

export const HATCH = { x0: -0.612, x1: 0.612, z0: D.FRONT + 0.05, z1: D.SCREEN - 0.075 };

const ROOM = [HATCH.x0, HATCH.x1, 0.80, 1.372, HATCH.z0, HATCH.z1];

export function buildBay(mats, body, block) {
  punch(block, HATCH, 1.36);
  fillBay(mats, body);
}

export function bayFor(mats, [x0, x1, y0, y1, z0, z1], tag) {
  const g = new THREE.Group(), R = ROOM;
  fillBay({ ...mats, paint: mats.blackMetal }, g);
  g.scale.set((x1 - x0) / (R[1] - R[0]), (y1 - y0) / (R[3] - R[2]), (z1 - z0) / (R[5] - R[4]));
  g.position.set((x0 + x1) / 2, y0 - R[2] * g.scale.y, z0 - R[4] * g.scale.z);
  const out = new THREE.Group();
  out.add(g);
  tag(out);
  mergeStatic(out);
  return out.children.filter(o => o.isMesh);
}

function fillBay(mats, body) {
  const add = o => { o.castShadow = false; body.add(o); return o; };
  const { x1: X, z0, z1 } = HATCH, sides = [-1, 1], Y1 = 1.372;
  const disc = (r, h, mat, x, y, z, seg = 28) => add(mesh(new THREE.CylinderGeometry(r, r, h, seg).rotateX(Math.PI / 2), mat, x, y, z));

  for (const s of sides) {
    add(span(s * (X - 0.004), s * (X + 0.012), 0.80, Y1, z0, z1, mats.paint));
    add(span(s * (X - 0.05), s * X, 1.0, 1.012, z0, z1, mats.paint));
    for (let k = 0; k < 5; k++) add(rbox(0.008, 0.2, 0.05, 0.003, mats.paint, s * (X - 0.007), 1.2, z0 + 0.2 + k * 0.21));
  }
  add(span(-X, X, 0.80, Y1, z1 - 0.004, z1 + 0.014, mats.paint));
  add(rbox(0.9, 0.24, 0.025, 0.01, mats.dashSoft, 0, 1.14, z1 - 0.018));
  add(rbox(2 * X, 0.045, 0.085, 0.008, mats.paint, 0, Y1 - 0.024, z0 + 0.043));
  add(rbox(0.07, 0.022, 0.05, 0.005, mats.zinc, 0, Y1 + 0.004, z0 + 0.045));

  const RZ = z0 + 0.1;
  add(rbox(0.84, 0.44, 0.05, 0.008, mats.black, 0, 1.08, RZ));
  for (let k = 0; k < 24; k++) add(span(-0.37 + k * 0.032, -0.362 + k * 0.032, 0.9, 1.27, RZ + 0.024, RZ + 0.03, mats.galv));
  add(rbox(0.86, 0.045, 0.075, 0.015, mats.galv, 0, 1.318, RZ));
  const cap = add(latheX([[0.0005, 0], [0.026, 0], [0.028, 0.006], [0.028, 0.016], [0.02, 0.022], [0.0005, 0.024]], 20, mats.zinc));
  cap.rotation.z = Math.PI / 2; cap.position.set(-0.3, 1.338, RZ);
  const shroud = add(latheX([[0.215, 0], [0.225, 0.004], [0.225, 0.07], [0.215, 0.074], [0.205, 0.07], [0.205, 0.004]], 40, mats.black));
  shroud.rotation.y = -Math.PI / 2; shroud.position.set(0, 1.07, RZ + 0.03);
  for (let k = 0; k < 7; k++) {
    const g = rbox(0.055, 0.17, 0.008, 0.003, mats.black, 0, 0.115, 0), h = new THREE.Group();
    g.rotation.y = 0.5; g.castShadow = false; h.add(g); h.rotation.z = k * Math.PI * 2 / 7; h.position.set(0, 1.07, RZ + 0.075); body.add(h);
  }
  disc(0.05, 0.06, mats.alloy, 0, 1.07, RZ + 0.09);

  const EZ = -1.27, EL = 0.56;
  add(rbox(0.34, 0.26, EL, 0.02, mats.axle, 0, 0.93, EZ));
  for (const s of sides) {
    const bank = new THREE.Group();
    bank.position.set(s * 0.17, 1.075, EZ); bank.rotation.z = -s * 0.78;
    body.add(bank);
    const on = o => { o.castShadow = false; bank.add(o); return o; };
    on(rbox(0.17, 0.12, EL - 0.02, 0.012, mats.alloy, 0, -0.02, 0));
    on(rbox(0.15, 0.07, EL - 0.05, 0.022, mats.blackMetal, 0, 0.07, 0));
    for (let k = 0; k < 6; k++) on(rbox(0.12, 0.008, 0.016, 0.003, mats.blackMetal, 0, 0.107, -0.2 + k * 0.08));
    const fill = on(latheX([[0.0005, 0], [0.024, 0], [0.026, 0.005], [0.026, 0.016], [0.0005, 0.02]], 18, mats.yellow));
    if (s > 0) { fill.rotation.z = Math.PI / 2; fill.position.set(0, 0.104, 0.17); } else bank.remove(fill);
    for (let k = 0; k < 4; k++) {
      const z = EZ - 0.2 + k * 0.133;
      add(pipe([[s * 0.255, 1.02, z], [s * 0.34, 1.0, z], [s * 0.36, 0.93, z], [s * 0.34, 0.86, z + 0.02]], 0.019, mats.exhaust, 0.04, 8));
      add(pipe([[s * 0.235, 1.115, z + 0.03], [s * 0.25, 1.19, z + 0.03], [s * 0.12, 1.255, -1.02 + k * 0.012], [s * 0.05, 1.245, -0.98]], 0.0055, mats.red || mats.caliper, 0.05, 6));
    }
    add(bar([s * 0.34, 0.86, EZ - 0.22], [s * 0.34, 0.85, EZ + 0.28], 0.034, mats.exhaust, 12));
  }
  add(rbox(0.2, 0.09, 0.4, 0.02, mats.alloy, 0, 1.13, EZ - 0.02));
  add(rbox(0.27, 0.095, 0.29, 0.03, mats.alloy, 0, 1.235, EZ - 0.03, 3));
  for (let k = 0; k < 7; k++) add(rbox(0.2, 0.008, 0.012, 0.003, mats.alloy, 0, 1.285, EZ - 0.13 + k * 0.034));
  bolts(add, mats.zinc, [[-0.115, 1.272, EZ - 0.15], [0.115, 1.272, EZ - 0.15], [-0.115, 1.272, EZ + 0.09], [0.115, 1.272, EZ + 0.09]], [0, 1, 0], 0.007);
  disc(0.045, 0.07, mats.black, 0, 1.235, -0.96, 20);
  for (const [r, x, y] of [[0.085, 0, 0.9], [0.055, 0, 1.07], [0.045, -0.2, 1.1], [0.05, 0.21, 1.04], [0.03, -0.1, 0.99]]) {
    disc(r, 0.03, mats.axle, x, y, EZ - EL / 2 - 0.04);
    disc(r * 0.45, 0.034, mats.zinc, x, y, EZ - EL / 2 - 0.042, 16);
  }
  add(pipe([[0, 0.812, -1.594], [0.262, 1.04, -1.594], [0.0, 1.128, -1.594], [-0.246, 1.115, -1.594], [-0.09, 0.95, -1.594]], 0.009, mats.rubber, 0.09, 6, true));
  add(mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.13, 24).rotateX(Math.PI / 2), mats.alloy, -0.27, 1.1, EZ - 0.22));
  add(mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.11, 24).rotateX(Math.PI / 2), mats.blackMetal, 0.28, 1.03, EZ - 0.22));

  add(mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.3, 30).rotateX(Math.PI / 2), mats.black, 0.46, 1.19, -1.2));
  for (const z of [-1.33, -1.07]) add(mesh(new THREE.TorusGeometry(0.106, 0.006, 8, 30), mats.zinc, 0.46, 1.19, z));
  add(pipe([[0.46, 1.19, -1.36], [0.46, 1.19, -1.44], [0.28, 1.27, -1.5], [0.0, 1.24, -1.5], [0.0, 1.235, -1.42]], 0.042, mats.rubber, 0.09, 14));
  add(pipe([[0.46, 1.19, -1.04], [0.46, 1.19, -0.97], [0.61, 1.19, -0.95]], 0.045, mats.black, 0.08, 14));

  add(rbox(0.18, 0.2, 0.27, 0.012, mats.black, -0.46, 1.1, -1.02));
  add(rbox(0.184, 0.03, 0.274, 0.008, mats.dash, -0.46, 1.205, -1.02));
  add(rbox(0.1, 0.002, 0.16, 0.0005, mats.yellow, -0.46, 1.2215, -1.02));
  for (const [dz, m] of [[-0.1, mats.caliper], [0.1, mats.black]]) add(rbox(0.045, 0.035, 0.05, 0.008, m, -0.51, 1.235, -1.02 + dz));
  add(pipe([[-0.51, 1.25, -1.12], [-0.51, 1.26, -1.2], [-0.4, 1.2, -1.4], [-0.29, 1.1, -1.42]], 0.0095, mats.caliper, 0.06, 8));
  add(bar([-0.55, 1.235, -0.9], [-0.37, 1.235, -0.9], 0.006, mats.zinc, 8));

  const bx = D.DX;
  disc(0.112, 0.07, mats.blackMetal, bx, 1.24, z1 - 0.05, 32);
  add(mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.13, 16).rotateX(Math.PI / 2), mats.alloy, bx, 1.24, z1 - 0.14));
  add(rbox(0.055, 0.05, 0.12, 0.014, mats.headliner, bx, 1.29, z1 - 0.145));
  add(rbox(0.045, 0.018, 0.045, 0.006, mats.black, bx, 1.322, z1 - 0.145));

  add(rbox(0.14, 0.2, 0.17, 0.03, mats.headliner, 0.49, 1.13, -1.68));
  add(latheX([[0.0005, 0], [0.03, 0], [0.032, 0.006], [0.032, 0.022], [0.0005, 0.026]], 18, mats.black)).position.set(0.49, 1.24, -1.68);
  body.children.at(-1).rotation.z = Math.PI / 2;
  add(rbox(0.13, 0.16, 0.16, 0.03, mats.headliner, -0.5, 1.12, -1.66));
  add(rbox(0.04, 0.02, 0.04, 0.006, mats.beacon ? mats.reflector : mats.black, -0.5, 1.21, -1.66));
  add(pipe([[0.24, 1.27, RZ + 0.03], [0.26, 1.28, RZ + 0.12], [0.16, 1.2, -1.62], [0.06, 1.16, -1.5]], 0.024, mats.rubber, 0.07, 12));
  add(pipe([[-0.32, 0.92, RZ + 0.03], [-0.32, 0.92, RZ + 0.15], [-0.18, 0.95, -1.6]], 0.024, mats.rubber, 0.07, 12));
  add(pipe([[0.49, 1.05, -1.6], [0.44, 1.0, -1.72], [0.36, 1.2, RZ + 0.06]], 0.0095, mats.rubber, 0.05, 8));
  add(rbox(0.2, 0.07, 0.13, 0.01, mats.black, 0.2, 1.3, z1 - 0.09));
  add(pipe([[-0.36, 1.21, -0.93], [-0.2, 1.3, -0.87], [0.12, 1.3, -0.87], [0.3, 1.26, -0.9], [0.5, 1.3, -1.0], [0.59, 1.32, -1.5], [0.56, 1.32, z0 + 0.14], [-0.5, 1.32, z0 + 0.14]], 0.011, mats.black, 0.08, 8));
  add(pipe([[-0.59, 1.31, -0.84], [-0.59, 1.31, z0 + 0.12]], 0.012, mats.black, 0.05, 8));
  add(extrudeFront([[-0.11, 0], [0.11, 0], [0.1, 0.05], [-0.1, 0.05]], 0.16, mats.black, 0.008)).position.set(-0.17, 1.3, z1 - 0.1);
}
