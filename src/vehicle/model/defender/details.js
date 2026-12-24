import * as THREE from 'three';
import { D } from './dims.js';
import { mesh, rbox, span, bar, pipe, extrudePlan } from '../geom.js';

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
    rivets(add, mats.paint, [x, 1.338, FRONT + 0.09], [x, 1.338, SCREEN - 0.05], 11, out);
    rivets(add, mats.paint, [x, 0.72, SCREEN - 0.036], [x, 1.3, SCREEN - 0.036], 8, out);
    rivets(add, mats.paint, [s * (W - 0.032), 0.93, REAR], [s * (W - 0.032), 1.34, REAR], 6, [0, 0, 1]);
    rivets(add, mats.paint, [s * 0.552, 0.76, REAR], [s * 0.552, 1.34, REAR], 8, [0, 0, 1]);
    add(span(s * (W - 0.0004), s * (W + 0.0016), 0.71, WAIST - 0.014, REAR - 0.078, REAR - 0.004, mats.paint));
    add(span(s * (W - 0.078), s * (W - 0.002), 0.9, WAIST - 0.014, REAR - 0.0004, REAR + 0.0016, mats.paint));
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
