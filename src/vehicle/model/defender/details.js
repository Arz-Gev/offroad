import * as THREE from 'three';
import { D } from './dims.js';
import { mesh, rbox, span, bar, pipe, extrudePlan, extrudeFront, latheX } from '../geom.js';

const DOME = new THREE.SphereGeometry(0.0058, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.42, 1);
const UP = new THREE.Vector3(0, 1, 0);

export function rivets(add, mat, a, b, n, dir) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), q = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...dir).normalize());
  for (let k = 0; k < n; k++) {
    const m = mesh(DOME, mat);
    m.position.lerpVectors(A, B, n > 1 ? k / (n - 1) : 0.5);
    m.quaternion.copy(q);
    m.castShadow = false;
    add(m);
  }
}

const HEX = new THREE.CylinderGeometry(1, 1.04, 0.62, 6), WASH = new THREE.CylinderGeometry(1.5, 1.6, 0.2, 16);
export function bolts(add, mat, at, dir, r = 0.008) {
  const q = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...dir).normalize()), d = new THREE.Vector3(...dir).normalize();
  at.forEach((p, i) => {
    for (const [geo, h, k] of [[WASH, 0.1, 1], [HEX, 0.48, 1]]) {
      const m = mesh(geo, mat);
      m.scale.setScalar(r * k);
      m.quaternion.copy(q);
      if (geo === HEX) m.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(UP, i * 0.8 + r * 90));
      m.position.set(...p).addScaledVector(d, h * r);
      m.castShadow = false;
      add(m);
    }
  });
}

export function hinge(add, mats, at, out, lead = 0.05) {
  const O = new THREE.Vector3(...out), Y = UP, T = new THREE.Vector3().crossVectors(Y, O), P = new THREE.Vector3(...at);
  const side = out[0] ? out[0] * -1 : 1, q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(T, Y, O));
  const put = (o, t, y, o2) => { o.quaternion.copy(q); o.position.copy(P).addScaledVector(T, t * side).addScaledVector(Y, y).addScaledVector(O, o2); return add(o); };
  put(rbox(0.056, 0.074, 0.007, 0.003, mats.paint), 0.032, 0, 0.0045);
  if (lead) put(rbox(lead, 0.074, 0.007, 0.003, mats.paint), -lead / 2 - 0.004, 0, 0.0045);
  put(rbox(0.018, 0.03, 0.013, 0.003, mats.paint), 0.004, 0.0205, 0.0085);
  put(rbox(0.018, 0.03, 0.013, 0.003, mats.paint), -0.004, -0.0205, 0.0085);
  for (const y of [-0.0205, 0.0205]) put(mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.036, 16), mats.paint), 0, y, 0.0155);
  put(mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 0.084, 10), mats.zinc), 0, 0, 0.0155);
  const pts = [];
  for (const [t, n] of [[0.038, 1], [-lead * 0.62, lead ? 1 : 0]]) if (n) for (const y of [-0.021, 0.021]) pts.push(P.clone().addScaledVector(T, t * side).addScaledVector(Y, y).addScaledVector(O, 0.008).toArray());
  bolts(add, mats.paint, pts, out, 0.0062);
}

export function doorHandle(add, mats, s, W, y, z) {
  add(rbox(0.005, 0.046, 0.152, 0.002, mats.black, s * (W + 0.0025), y, z));
  const lever = extrudeFront([[-0.058, 0.004], [-0.052, 0.027], [-0.04, 0.0325], [0.034, 0.0325], [0.052, 0.029], [0.056, 0.022], [0.052, 0.0195], [0.034, 0.0225], [-0.032, 0.0225], [-0.04, 0.02], [-0.043, 0.004]], 0.024, mats.black, 0.004);
  lever.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(s, 0, 0), new THREE.Vector3(0, s, 0)));
  lever.position.set(s * W, y, z);
  add(lever);
  const b = add(latheX([[0.0115, 0.004], [0.0115, 0.0155], [0.0095, 0.018], [0.0005, 0.0185]], 20, mats.zinc));
  b.position.set(s * W, y, z + 0.0635);
  if (s < 0) b.rotation.y = Math.PI;
  add(span(s * (W + 0.0183), s * (W + 0.0189), y - 0.0055, y + 0.0055, z + 0.0625, z + 0.0645, mats.seal)).castShadow = false;
}

export function wiper(add, mats, at, tilt, { turn = 0.055, size = 1, rear = false } = {}) {
  const g = new THREE.Group();
  g.position.copy(at);
  g.rotation.set(tilt, rear ? Math.PI : 0, 0);
  g.scale.setScalar(size);
  add(g);
  const M = mats.black, put = o => { g.add(o); return o; };
  put(mesh(new THREE.CylinderGeometry(0.0125, 0.0145, 0.02, 18).rotateX(Math.PI / 2), M, 0, 0, 0.004));
  put(mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.01, 6).rotateX(Math.PI / 2), mats.zinc, 0, 0, -0.01));
  const a = new THREE.Group();
  a.rotation.z = turn;
  g.add(a);
  const on = o => { a.add(o); return o; };
  const arm = on(extrudeFront([[-0.012, -0.0095], [0.085, -0.008], [0.09, -0.0045], [0.255, -0.003], [0.255, 0.003], [0.09, 0.0045], [0.085, 0.008], [-0.012, 0.0095]], 0.006, M, 0.0015));
  arm.position.z = -0.0125;
  on(rbox(0.05, 0.011, 0.007, 0.002, M, 0.06, 0, -0.0165));
  on(rbox(0.02, 0.009, 0.016, 0.002, M, 0.252, 0, -0.008));
  const L = 0.215, mid = 0.268;
  on(rbox(0.17, 0.0065, 0.0055, 0.002, M, mid, 0, -0.0055));
  for (const s of [-1, 1]) {
    on(rbox(0.105, 0.0055, 0.0045, 0.002, M, mid + s * 0.128, 0, -0.0015)).rotation.y = s * 0.035;
    on(rbox(0.012, 0.009, 0.008, 0.002, M, mid + s * 0.082, 0, -0.0035));
    on(rbox(0.008, 0.008, 0.006, 0.002, M, mid + s * 0.176, 0, 0.002));
  }
  on(rbox(2 * L, 0.004, 0.0065, 0.001, mats.rubber, mid, 0, 0.005));
  g.traverse(o => { if (o.isMesh) o.castShadow = false; });
  return { g, arm: a };
}

export function shackle(add, mats, x, y, z, dir) {
  const plate2 = extrudeFront([[-0.034, -0.03], [-0.022, -0.045], [0.012, -0.045], [0.024, -0.03], [0.03, 0.0], [0.03, 0.075], [-0.034, 0.075]], 0.026, mats.blackMetal, 0.004);
  plate2.rotation.y = Math.PI / 2;
  plate2.position.set(x, y + 0.02, z);
  add(plate2);
  const pz = z + dir * 0.012, py = y - 0.004, bow = new THREE.CatmullRomCurve3([[-0.03, 0.004], [-0.033, -0.022], [-0.041, -0.047], [-0.034, -0.076], [0, -0.09], [0.034, -0.076], [0.041, -0.047], [0.033, -0.022], [0.03, 0.004]].map(([u, v]) => new THREE.Vector3(u, v, 0)));
  const b = add(mesh(new THREE.TubeGeometry(bow, 40, 0.0092, 12, false), mats.zinc, x, py, pz));
  b.rotation.x = -dir * 0.12;
  for (const s of [-1, 1]) add(mesh(new THREE.CylinderGeometry(0.0165, 0.0165, 0.016, 18).rotateZ(Math.PI / 2), mats.zinc, x + s * 0.029, py, pz));
  add(mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.088, 14).rotateZ(Math.PI / 2), mats.zinc, x + 0.002, py, pz));
  add(mesh(new THREE.CylinderGeometry(0.0145, 0.0145, 0.008, 18).rotateZ(Math.PI / 2), mats.zinc, x + 0.044, py, pz));
}

const GLYPHS = {
  D: [[0, 0, 0, 1], [0, 1, 0.68, 1], [0.68, 1, 1, 0.74], [1, 0.74, 1, 0.26], [1, 0.26, 0.68, 0], [0.68, 0, 0, 0]],
  E: [[0, 0, 0, 1], [0, 1, 1, 1], [0, 0.5, 0.8, 0.5], [0, 0, 1, 0]],
  F: [[0, 0, 0, 1], [0, 1, 1, 1], [0, 0.5, 0.8, 0.5]],
  N: [[0, 0, 0, 1], [0, 1, 1, 0], [1, 0, 1, 1]],
  R: [[0, 0, 0, 1], [0, 1, 0.72, 1], [0.72, 1, 1, 0.8], [1, 0.8, 1, 0.7], [1, 0.7, 0.72, 0.5], [0.72, 0.5, 0, 0.5], [0.42, 0.5, 1, 0]],
};
export function lettering(add, mat, word, { x, y, z, dir = 1, size = 1, depth = 0.004 }) {
  const lw = 0.03 * size, lh = 0.034 * size, adv = 0.05 * size, st = 0.0065 * size, x0 = -(word.length - 1) * adv / 2 - lw / 2, y0 = y - lh / 2;
  [...word].forEach((ch, i) => {
    for (const [a, b, c, d] of GLYPHS[ch]) {
      const ax = x + dir * (x0 + i * adv + a * lw), ay = y0 + b * lh, bx = x + dir * (x0 + i * adv + c * lw), by = y0 + d * lh;
      const m = add(mesh(new THREE.BoxGeometry(Math.hypot(bx - ax, by - ay) + st, st, depth), mat, (ax + bx) / 2, (ay + by) / 2, z));
      m.rotation.z = Math.atan2(by - ay, bx - ax);
      m.castShadow = false;
    }
  });
}

function plateTexture(text) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const face = (x, y, w, h, bg, lines, px) => {
    g.fillStyle = '#3a3a3a'; g.fillRect(x, y, w, h);
    g.fillStyle = bg; g.beginPath(); g.roundRect(x + 5, y + 5, w - 10, h - 10, 16); g.fill();
    g.strokeStyle = '#16171a'; g.lineWidth = 5; g.beginPath(); g.roundRect(x + 14, y + 14, w - 28, h - 28, 12); g.stroke();
    g.fillStyle = '#15161a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${px}px "Bahnschrift", "DIN Alternate", "Arial Narrow", Arial, sans-serif`;
    lines.forEach((t, i) => {
      const cy = y + h * (i + 0.5 + (lines.length > 1 ? (i ? -0.035 : 0.035) : 0)) / lines.length + px * 0.04;
      g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowOffsetX = 2; g.shadowOffsetY = 3;
      g.fillText(t, x + w / 2, cy, w - 60);
      g.shadowColor = 'transparent';
    });
  };
  face(0, 0, 1024, 212, '#e9e7dd', [text.join(' ')], 170);
  face(0, 220, 412, 288, '#e9e7dd', text, 126);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function plate(mat, w, h, u0, v0, u1, v1) {
  const geo = new THREE.BoxGeometry(w, h, 0.0024), uv = geo.attributes.uv, n = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(n.getZ(i)) > 0.5) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    else uv.setXY(i, 0.002, 0.999);
  }
  return mesh(geo, mat);
}

export function buildDetails(mats, body) {
  const { W, WAIST, FRONT, REAR, SCREEN } = D;
  const add = o => { body.add(o); return o; };
  const sides = [-1, 1];

  for (const s of sides) {
    const x = s * (W + 0.0005), out = [s, 0, 0];
    rivets(add, mats.paint, [x, WAIST - 0.026, 1.0], [x, WAIST - 0.026, REAR - 0.05], 12, out);
    rivets(add, mats.paint, [x, 0.75, REAR - 0.062], [x, 1.33, REAR - 0.062], 8, out);
    rivets(add, mats.paint, [x, 1.338, FRONT + 0.09], [x, 1.338, SCREEN - 0.075], 11, out);
    rivets(add, mats.paint, [x, 0.72, SCREEN - 0.075], [x, 1.3, SCREEN - 0.075], 8, out);
    rivets(add, mats.paint, [s * (W - 0.032), 0.93, REAR], [s * (W - 0.032), 1.34, REAR], 6, [0, 0, 1]);
    rivets(add, mats.paint, [s * 0.552, 0.76, REAR], [s * 0.552, 1.34, REAR], 8, [0, 0, 1]);
  }

  const L = mats.blackMetal, lx = [0.574, 0.772], lz = REAR + 0.075, ly = 0.95;
  for (const x of lx) {
    add(pipe([[x, ly, lz], [x, 1.55, lz], [x * 0.965, 1.95, lz], [x * 0.95, 2.115, lz - 0.05], [x * 0.95, 2.115, lz - 0.22]], 0.0125, L, 0.07, 8));
    for (const [y, k] of [[1.0, 1], [1.405, 1], [1.9, 0.97]]) {
      add(bar([x * k, y, lz], [x * k, y, REAR + 0.002], 0.009, L, 8));
      add(rbox(0.04, 0.05, 0.006, 0.002, L, x * k, y, REAR + 0.004));
    }
  }
  for (let k = 0; k < 5; k++) {
    const y = 1.0 + k * 0.215, q = y > 1.55 ? 1 - 0.035 * (y - 1.55) / 0.4 : 1;
    add(bar([lx[0] * q, y, lz], [lx[1] * q, y, lz], 0.011, L, 8));
    add(rbox((lx[1] - lx[0]) * q - 0.03, 0.006, 0.03, 0.002, mats.black, (lx[0] + lx[1]) / 2 * q, y + 0.011, lz, 1));
  }

  const plateMat = mats.plate;
  plateMat.map = plateTexture(['OF', '110 RD']);
  const back = add(plate(plateMat, 0.28, 0.196, 0, 4 / 512, 412 / 1024, 292 / 512));
  back.position.set(-0.668, 0.994, REAR + 0.006);
  back.rotation.x = -0.02;
  back.castShadow = false;
  add(rbox(0.12, 0.026, 0.03, 0.008, mats.black, -0.668, 1.105, REAR + 0.016));
  add(rbox(0.06, 0.008, 0.016, 0.003, mats.sideLens, -0.668, 1.0905, REAR + 0.018)).castShadow = false;
  const front = add(plate(plateMat, 0.52, 0.108, 0, 300 / 512, 1, 1));
  front.rotation.y = Math.PI;
  front.position.set(0, 0.632, FRONT - 0.2272);
  front.castShadow = false;
  for (const [p, dx, sz] of [[back, 0.115, 1], [front, 0.235, -1]]) for (const s of sides) {
    const m = add(mesh(DOME, mats.zinc, p.position.x + s * dx, p.position.y, p.position.z + sz * 0.0012));
    m.rotation.x = sz * Math.PI / 2; m.castShadow = false;
  }

  {
    const x = -(W + 0.0005), y = 1.215, z = -0.86;
    add(rbox(0.012, 0.118, 0.176, 0.005, mats.black, x - 0.001, y, z));
    for (let k = 0; k < 5; k++) add(rbox(0.012, 0.007, 0.15, 0.003, mats.seal, x - 0.007, y - 0.04 + k * 0.02, z)).rotation.z = -0.5;
  }

  {
    const x = -0.79 - 0.042, y = 2.18, zc = 0.95, T = mats.handle;
    add(bar([x, y, zc - 0.62], [x, y, zc + 0.36], 0.0155, T, 10));
    add(bar([x - 0.0, y - 0.062, zc - 0.66], [x, y + 0.062, zc - 0.66], 0.014, T, 10));
    for (const s of sides) add(bar([x, y + s * 0.055, zc - 0.66], [x, y + s * 0.008, zc - 0.6], 0.0095, mats.galv, 8));
    const blade = extrudePlan([[-0.098, 0], [0.098, 0], [0.1, 0.2], [0.05, 0.275], [0, 0.295], [-0.05, 0.275], [-0.1, 0.2]], 0.004, mats.tool, 0.001);
    blade.rotation.z = Math.PI / 2;
    blade.position.set(x, y, zc + 0.42);
    add(blade);
    add(bar([x, y, zc + 0.3], [x, y, zc + 0.5], 0.0205, mats.tool, 10, 0.012));
    for (const z of [zc - 0.45, zc + 0.27]) {
      add(rbox(0.05, 0.05, 0.034, 0.008, mats.black, x + 0.012, y, z));
      add(rbox(0.012, 0.062, 0.02, 0.004, mats.rubber, x - 0.018, y, z));
    }
  }

  for (const s of sides) {
    add(rbox(0.034, 0.012, 0.052, 0.004, mats.black, s * 0.36, 1.4995 - 0.0655, FRONT + 0.34));
    add(mesh(new THREE.SphereGeometry(0.006, 8, 6), mats.black, s * 0.36, 1.4445, FRONT + 0.336)).castShadow = false;
  }
}
