import * as THREE from 'three';
import { D } from './dims.js';
import { mesh, rbox, bar, pipe, span, latheX, extrudePlan } from '../geom.js';
import { bolts } from './details.js';
import { Dangle } from '../dangle.js';

export function shackleBow(mats) {
  const g = new THREE.Group();
  const bow = new THREE.CatmullRomCurve3([[-0.03, 0.004], [-0.033, -0.022], [-0.041, -0.047], [-0.034, -0.076], [0, -0.09], [0.034, -0.076], [0.041, -0.047], [0.033, -0.022], [0.03, 0.004]].map(([a, b]) => new THREE.Vector3(a, b, 0)));
  g.add(mesh(new THREE.TubeGeometry(bow, 40, 0.0105, 12, false), mats.caliper));
  for (const s of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.016, 18).rotateZ(Math.PI / 2), mats.caliper, s * 0.029, 0, 0));
  return g;
}

export function buildGear(mats, body) {
  const add = o => { body.add(o); return o; }, sides = [-1, 1], swing = new Dangle(), riders = [];
  const { W, FRONT, REAR, ARCH_F, ARCH_R } = D, BZ = FRONT - 0.225, AZ = BZ + 0.055, iron = mats.blackMetal;

  add(pipe([[-0.5, 0.82, AZ + 0.005], [-0.485, 1.355, AZ + 0.03], [0.485, 1.355, AZ + 0.03], [0.5, 0.82, AZ + 0.005]], 0.031, iron, 0.13, 14));
  add(bar([-0.488, 1.225, AZ + 0.025], [0.488, 1.225, AZ + 0.025], 0.019, iron, 12));
  for (const s of sides) add(bar([s * 0.17, 1.225, AZ + 0.025], [s * 0.17, 1.355, AZ + 0.03], 0.016, iron, 10));

  for (const s of sides) {
    const lo = [s * 0.485, 1.36, AZ + 0.03], hi = [s * 0.765, 2.115, -0.5], a = new THREE.Vector3(...lo), b = new THREE.Vector3(...hi), at = t => a.clone().lerp(b, t).toArray();
    add(bar(lo, hi, 0.0042, mats.zinc, 8));
    add(bar(at(0.03), at(0.13), 0.0095, mats.zinc, 8));
    for (const t of [0.03, 0.13, 0.985]) add(mesh(new THREE.SphereGeometry(0.011, 10, 6), mats.zinc, ...at(t)));
  }

  for (const s of sides) {
    const z0 = ARCH_F + 0.66, z1 = ARCH_R - 0.66, x = s * 1.005, y = 0.56;
    add(pipe([[s * 0.86, y, z0 - 0.02], [x, y, z0 + 0.1], [x, y, z1 - 0.3], [s * 1.055, y + 0.012, z1 - 0.12], [s * 0.86, y, z1 + 0.02]], 0.03, iron, 0.09, 12));
    add(span(s * 0.945, s * 0.985, y + 0.004, y + 0.016, z0 + 0.13, z1 - 0.22, mats.chequer, 0.003));
    for (const z of [z0 + 0.22, -0.18, 0.2, z1 - 0.28]) add(bar([s * 0.88, y - 0.004, z], [x, y - 0.002, z], 0.019, iron, 8));
  }

  for (const s of sides) {
    const g = new THREE.Group();
    g.position.set(s * 0.835, 0.625, ARCH_R + 0.63);
    g.add(rbox(0.34, 0.4, 0.011, 0.01, mats.rubber, 0, -0.2, 0));
    g.add(rbox(0.33, 0.03, 0.017, 0.003, iron, 0, -0.012, 0));
    g.add(rbox(0.3, 0.035, 0.014, 0.003, mats.zinc, 0, -0.365, 0));
    bolts(o => g.add(o), mats.zinc, [[-0.12, -0.012, 0.0085], [0, -0.012, 0.0085], [0.12, -0.012, 0.0085]], [0, 0, 1], 0.007);
    add(g);
    riders.push([swing.hang(g, { len: 0.27, k: 26, damp: 3.2, lo: -1.3, hi: 0.75, wind: 0.00035 })]);
    add(rbox(0.36, 0.045, 0.03, 0.005, iron, s * 0.82, 0.645, ARCH_R + 0.63));
  }

  for (const [x, y, z, part] of [[0.445, 0.541, FRONT - 0.222, 'Front bumper'], [0.47, 0.521, REAR + 0.162, 'Rear bumper']]) for (const s of sides) {
    const g = shackleBow(mats);
    g.position.set(s * x, y, z);
    add(g);
    riders.push([swing.hang(g, { len: 0.075, damp: 1.6, lo: -1.45, hi: 1.45 }), part]);
  }

  const mast = (x, y, z, high, r, part) => {
    const pts = Array.from({ length: 19 }, (_, i) => [Math.max(0.0011, r * (1 - 0.72 * i / 18)), high * i / 18]);
    const geo = new THREE.LatheGeometry([...pts.map(([a, b]) => new THREE.Vector2(a, b)), new THREE.Vector2(0.0028, high), new THREE.Vector2(0.0028, high + 0.008), new THREE.Vector2(0.0001, high + 0.011)], 7);
    const o = mesh(geo, mats.black, x, y, z);
    o.userData.dynamic = true;
    add(o);
    add(latheX([[0.0005, 0], [0.016, 0], [0.017, 0.012], [0.012, 0.03], [0.0105, 0.06], [0.006, 0.075]], 16, mats.zinc)).applyMatrix4(new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(x, y - 0.06, z));
    riders.push([swing.whip(o, { high }), part]);
  };
  mast(-0.8, 1.44, -0.86, 1.25, 0.0042);
  mast(0.8, 2.36, 2.2, 1.45, 0.0046, 'Rack');
  add(rbox(0.05, 0.02, 0.05, 0.004, iron, -0.8, 1.375, -0.86));

  return { kit: { update: (view, v, dt) => swing.update(view, v, dt) }, riders, swing };
}
