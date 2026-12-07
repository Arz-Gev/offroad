import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mesh, rbox, box, span, bar, pipe, extrudeShape, polyShape, rrPath, mergeStatic, warpGroup } from '../geom.js';

const V = a => new THREE.Vector3(...a);
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];

function seg(a, b, w, t, n0, mat, ext = 0) {
  const A = V(a), B = V(b), u = B.clone().sub(A), len = u.length();
  u.divideScalar(len);
  const s = new THREE.Vector3().crossVectors(u, V(n0)).normalize(), n = new THREE.Vector3().crossVectors(s, u);
  const g = new THREE.BoxGeometry(len + ext, t, w);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(u, n, s).setPosition(A.add(B).multiplyScalar(0.5)));
  return mesh(g, mat);
}

function band(g, pts, side, w, t, mat) {
  const S = V(side);
  for (let i = 1; i < pts.length; i++) {
    const u = V(pts[i]).sub(V(pts[i - 1])).normalize();
    g.add(seg(pts[i - 1], pts[i], w, t, new THREE.Vector3().crossVectors(S, u).toArray(), mat, t));
  }
}

function loop(g, x0, x1, z0, z1, y, c, w, t, mat) {
  const p = [[x0 + c, y, z0], [x1 - c, y, z0], [x1, y, z0 + c], [x1, y, z1 - c], [x1 - c, y, z1], [x0 + c, y, z1], [x0, y, z1 - c], [x0, y, z0 + c], [x0 + c, y, z0]];
  band(g, p, Y, w, t, mat);
}

function orient(o, ax, ay) {
  const a = V(ax), b = V(ay);
  o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(a, b, a.clone().cross(b)));
  return o;
}

const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };

const GLYPH = {
  A: [[[0, 0], [0.5, 1], [1, 0]], [[0.22, 0.42], [0.78, 0.42]]],
  C: [[[1, 1], [0, 1], [0, 0], [1, 0]]],
  D: [[[0, 0], [0, 1], [0.62, 1], [1, 0.7], [1, 0.3], [0.62, 0], [0, 0]]],
  E: [[[1, 1], [0, 1], [0, 0], [1, 0]], [[0, 0.5], [0.75, 0.5]]],
  F: [[[1, 1], [0, 1], [0, 0]], [[0, 0.5], [0.75, 0.5]]],
  H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]],
  I: [[[0.5, 0], [0.5, 1]]],
  K: [[[0, 0], [0, 1]], [[1, 1], [0, 0.4]], [[0.38, 0.62], [1, 0]]],
  L: [[[0, 1], [0, 0], [1, 0]]],
  M: [[[0, 0], [0, 1], [0.5, 0.45], [1, 1], [1, 0]]],
  N: [[[0, 0], [0, 1], [1, 0], [1, 1]]],
  O: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]],
  P: [[[0, 0], [0, 1], [1, 1], [1, 0.48], [0, 0.48]]],
  R: [[[0, 0], [0, 1], [1, 1], [1, 0.5], [0, 0.5]], [[0.45, 0.5], [1, 0]]],
  S: [[[1, 1], [0, 1], [0, 0.5], [1, 0.5], [1, 0], [0, 0]]],
  T: [[[0, 1], [1, 1]], [[0.5, 1], [0.5, 0]]],
  W: [[[0, 1], [0.22, 0], [0.5, 0.65], [0.78, 0], [1, 1]]],
};

function text(str, h, st, mat) {
  const g = new THREE.Group(), w = h * 0.62, adv = h * 0.9;
  const x0 = -((str.length - 1) * adv) / 2 - w / 2, y0 = -h / 2;
  [...str].forEach((ch, i) => {
    for (const line of GLYPH[ch] || []) for (let k = 1; k < line.length; k++) {
      const [a, b] = line[k - 1], [c, d] = line[k];
      const ax = x0 + i * adv + a * w, ay = y0 + b * h, bx = x0 + i * adv + c * w, by = y0 + d * h;
      const m = mesh(new THREE.BoxGeometry(Math.hypot(bx - ax, by - ay) + st, st, 0.0015), mat, (ax + bx) / 2, (ay + by) / 2, 0);
      m.rotation.z = Math.atan2(by - ay, bx - ax);
      g.add(m);
    }
  });
  return g;
}

const textWidth = (str, h) => (str.length - 1) * h * 0.9 + h * 0.62;

function jerry(m, word) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  const T = 0.156, L = 0.335, H = 0.44, y0 = 0.005;
  a(rbox(T, H, L, 0.02, m.olive, 0, y0 + H / 2, 0));
  a(span(-0.006, 0.006, y0 + H - 0.006, y0 + H + 0.005, -L / 2 - 0.005, L / 2 + 0.005, m.olive));
  a(span(-0.006, 0.006, 0, y0 + 0.006, -L / 2 - 0.005, L / 2 + 0.005, m.olive));
  for (const s of [-1, 1]) a(span(-0.006, 0.006, 0, y0 + H + 0.005, s * (L / 2 - 0.006), s * (L / 2 + 0.005), m.olive));
  for (const s of [-1, 1]) {
    const x = s * (T / 2 + 0.0015), n = [s, 0, 0], zb = L / 2 - 0.03, ya = y0 + 0.035, yb = y0 + H - 0.035;
    const r = [[x, ya, -zb], [x, yb, -zb], [x, yb, zb], [x, ya, zb], [x, ya, -zb]];
    for (let k = 1; k < r.length; k++) a(seg(r[k - 1], r[k], 0.016, 0.006, n, m.olive, 0.016));
    a(seg([x, ya + 0.02, -zb + 0.02], [x, yb - 0.02, zb - 0.02], 0.018, 0.006, n, m.olive));
    a(seg([x, ya + 0.02, zb - 0.02], [x, yb - 0.02, -zb + 0.02], 0.018, 0.006, n, m.olive));
  }
  for (const z of [-0.105, -0.04, 0.025]) a(pipe([[-0.052, y0 + H - 0.004, z], [-0.052, 0.462, z], [0.052, 0.462, z], [0.052, y0 + H - 0.004, z]], 0.0075, m.olive, 0.012, 6));
  a(mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.012, 12), m.olive, 0, y0 + H + 0.006, 0.11));
  a(mesh(new THREE.CylinderGeometry(0.029, 0.029, 0.014, 12), m.olive, 0, y0 + H + 0.017, 0.11));
  a(box(0.014, 0.007, 0.06, m.olive, 0, 0.4655, 0.07));
  a(mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.03, 6).rotateZ(Math.PI / 2), m.olive, 0, y0 + H + 0.012, 0.075));
  if (word) {
    const t = text(word, 0.028, 0.0052, m.stencil);
    t.rotation.y = Math.PI / 2;
    a(at(t, T / 2 + 0.0012, y0 + H * 0.78, 0));
  }
  return g;
}

function ammo(m, H = 0.19) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  const L = 0.272, W = 0.14, lid = 0.034, hb = H - lid;
  a(rbox(L, hb, W, 0.01, m.olive, 0, hb / 2, 0, 1));
  a(span(-L / 2 + 0.004, L / 2 - 0.004, hb - 0.003, hb + 0.004, -W / 2 + 0.004, W / 2 - 0.004, m.dark));
  a(rbox(L + 0.008, lid - 0.008, W + 0.008, 0.008, m.olive, 0, hb + 0.002 + (lid - 0.008) / 2, 0, 1));
  for (const s of [-1, 1]) for (const k of [0.32, 0.68]) a(box(L - 0.05, 0.01, 0.005, m.olive, 0, hb * k, s * (W / 2 + 0.0015)));
  for (const z of [-0.03, 0.03]) a(box(L - 0.07, 0.005, 0.012, m.olive, 0, H - 0.0055, z));
  for (const s of [-1, 1]) a(box(0.012, 0.006, 0.02, m.olive, s * 0.06, H - 0.003, 0));
  a(box(0.12, 0.004, 0.016, m.olive, 0, H - 0.002, 0));
  a(box(0.008, hb * 0.55, 0.05, m.olive, L / 2 + 0.006, hb * 0.62, 0));
  a(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.06, 8).rotateX(Math.PI / 2), m.olive, L / 2 + 0.005, hb + 0.01, 0));
  a(mesh(new THREE.CylinderGeometry(0.006, 0.006, W * 0.8, 8).rotateX(Math.PI / 2), m.olive, -L / 2 - 0.005, hb + 0.004, 0));
  for (const [y, w] of [[0.52, 0.13], [0.44, 0.09]]) a(box(w, 0.007, 0.0015, m.stencil, -0.02, hb * y, W / 2 + 0.0009));
  return g;
}

function zcase(m, { L, D, H, lid, word, beads = [0.3, 0.64] }) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  const hb = H - lid;
  a(rbox(L, hb, D, 0.014, m.metal, 0, hb / 2, 0));
  a(rbox(L - 0.006, 0.012, D - 0.006, 0.004, m.dark, 0, hb + 0.002, 0, 1));
  a(rbox(L + 0.006, lid - 0.01, D + 0.006, 0.014, m.metal, 0, hb + 0.006 + (lid - 0.01) / 2, 0));
  a(rbox(L - 0.09, 0.008, D - 0.09, 0.004, m.metal, 0, H - 0.004, 0, 1));
  for (const k of beads) a(rbox(L + 0.008, 0.013, D + 0.008, 0.006, m.metal, 0, hb * k, 0, 1));
  a(rbox(L + 0.012, 0.01, D + 0.012, 0.005, m.metal, 0, hb + 0.016, 0, 1));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    a(rbox(0.05, 0.04, 0.05, 0.012, m.dark, sx * (L / 2 - 0.019), H - 0.022, sz * (D / 2 - 0.019), 1));
    a(box(0.048, 0.036, 0.048, m.dark, sx * (L / 2 - 0.018), 0.018, sz * (D / 2 - 0.018)));
  }
  for (const sx of [-1, 1]) {
    a(box(0.008, 0.06, 0.17, m.metal, sx * (L / 2 + 0.004), hb - 0.055, 0));
    const xh = sx * (L / 2 + 0.016), xb = sx * (L / 2 + 0.007);
    a(pipe([[xb, hb - 0.035, -0.066], [xh, hb - 0.08, -0.066], [xh, hb - 0.08, 0.066], [xb, hb - 0.035, 0.066]], 0.0065, m.dark, 0.012, 6));
    const x = sx * L * 0.3;
    a(box(0.045, 0.05, 0.006, m.metal, x, hb - 0.03, D / 2 + 0.003));
    a(rbox(0.036, 0.034, 0.009, 0.004, m.metal, x, hb - 0.016, D / 2 + 0.009, 1));
    a(box(0.03, 0.018, 0.006, m.metal, x, hb + 0.02, D / 2 + 0.006));
    a(mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.07, 8).rotateZ(Math.PI / 2), m.metal, x, hb + 0.003, -D / 2 - 0.006));
  }
  if (word) {
    const yl = beads.length > 1 ? hb * 0.47 : hb * 0.62, th = beads.length > 1 ? 0.022 : 0.019;
    a(box(textWidth(word, th) + 0.03, th * 2.3, 0.002, m.label, 0, yl, D / 2 + 0.001));
    a(at(text(word, th, th * 0.18, m.ink), 0, yl, D / 2 + 0.0028));
  }
  return g;
}

function fridge(m) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  const W = 0.336, L = 0.58, S = 0.035;
  a(span(-0.19, 0.19, 0, 0.01, -0.32, 0.32, m.darker));
  for (const s of [-1, 1]) a(span(s * 0.17, s * 0.19, 0, S, -0.32, 0.32, m.metal));
  a(box(0.1, 0.01, 0.014, m.red, 0, 0.015, 0.305));
  a(mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.012, 10), m.metal, -0.04, 0.016, 0.305));
  a(rbox(W + 0.004, 0.05, L + 0.004, 0.022, m.darker, 0, S + 0.025, 0));
  a(rbox(W, 0.285, L, 0.028, m.light, 0, S + 0.045 + 0.1425, 0));
  a(rbox(W - 0.008, 0.012, L - 0.008, 0.005, m.dark, 0, 0.368, 0, 1));
  a(rbox(W + 0.006, 0.072, L + 0.006, 0.03, m.light, 0, 0.408, 0));
  a(rbox(W - 0.08, 0.008, L - 0.14, 0.004, m.light, 0, 0.446, 0, 1));
  a(box(0.016, 0.05, 0.07, m.dark, W / 2 + 0.008, 0.375, 0));
  for (const z of [-0.22, 0.22]) a(box(0.014, 0.034, 0.06, m.dark, -W / 2 - 0.006, 0.372, z));
  for (const s of [-1, 1]) {
    const z0 = s * (L / 2 - 0.02), z1 = s * (L / 2 + 0.02);
    a(pipe([[-W / 2 - 0.008, 0.32, z0], [-W / 2 - 0.008, 0.32, z1], [W / 2 + 0.008, 0.32, z1], [W / 2 + 0.008, 0.32, z0]], 0.008, m.metal, 0.03, 8));
    for (const sx of [-1, 1]) a(mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 10).rotateZ(Math.PI / 2), m.dark, sx * (W / 2 + 0.004), 0.32, z0));
  }
  a(box(0.15, 0.07, 0.006, m.darker, 0.05, 0.22, L / 2 + 0.002));
  a(mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.014, 12).rotateX(Math.PI / 2), m.dark, 0.02, 0.22, L / 2 + 0.009));
  a(box(0.012, 0.008, 0.006, m.red, 0.09, 0.238, L / 2 + 0.005));
  for (let k = 0; k < 5; k++) a(box(0.01, 0.07, 0.004, m.dark, -0.12 + k * 0.022, 0.17, L / 2 + 0.001));
  for (const z of [-0.15, 0.15]) {
    band(g, [[-0.18, S + 0.001, z], [-0.175, 0.09, z], [-0.175, 0.425, z], [-0.155, 0.447, z], [-0.13, 0.4525, z], [0.13, 0.4525, z], [0.155, 0.447, z], [0.175, 0.425, z], [0.175, 0.09, z], [0.18, S + 0.001, z]], Z, 0.035, 0.003, m.strap);
    a(box(0.006, 0.05, 0.045, m.buckle, 0.179, 0.25, z));
  }
  return g;
}

function toolbox(m) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  const W = 0.5, D = 0.21;
  a(rbox(W, 0.165, D, 0.01, m.red, 0, 0.0825, 0));
  a(rbox(W - 0.006, 0.01, D - 0.006, 0.003, m.dark, 0, 0.168, 0, 1));
  for (const s of [-1, 1]) a(rbox(W / 2 - 0.003, 0.07, D + 0.002, 0.01, m.red, s * (W / 4 + 0.0015), 0.206, 0));
  a(span(-0.003, 0.003, 0.172, 0.236, -D / 2 + 0.004, D / 2 - 0.004, m.dark));
  for (const s of [-1, 1]) {
    a(box(0.016, 0.03, 0.028, m.metal, s * 0.12, 0.252, 0));
    a(box(0.006, 0.05, 0.05, m.metal, s * (W / 2 + 0.003), 0.17, 0));
    a(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 8).rotateZ(Math.PI / 2), m.metal, s * 0.15, 0.17, -D / 2 - 0.004));
  }
  a(bar([-0.13, 0.264, 0], [0.13, 0.264, 0], 0.011, m.dark, 8));
  a(box(0.09, 0.04, 0.002, m.label, -0.16, 0.09, D / 2 + 0.001));
  return g;
}

function tank(m) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  const W = 0.336, H = 0.18, L = 0.56;
  a(rbox(W, H, L, 0.04, m.darker, 0, H / 2, 0));
  for (const z of [-0.17, 0, 0.17]) a(rbox(W - 0.06, 0.01, 0.03, 0.005, m.darker, 0, H + 0.002, z, 1));
  a(mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.012, 16), m.light, 0.09, H + 0.004, -0.09));
  a(mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.025, 10).rotateX(Math.PI / 2), m.metal, 0.1, 0.035, L / 2 + 0.01));
  a(box(0.04, 0.008, 0.008, m.red, 0.1, 0.05, L / 2 + 0.02));
  a(at(text('WATER', 0.03, 0.0055, m.light), -0.04, 0.1, L / 2 + 0.001));
  for (const z of [-0.22, 0.22]) band(g, [[-W / 2 - 0.004, 0.002, z], [-W / 2 - 0.004, H - 0.04, z], [-W / 2 + 0.03, H + 0.0035, z], [W / 2 - 0.03, H + 0.0035, z], [W / 2 + 0.004, H - 0.04, z], [W / 2 + 0.004, 0.002, z]], Z, 0.035, 0.003, m.strap);
  return g;
}

function puff(W, H, L, kx, ky) {
  return (p, n) => {
    const a = Math.max(0, 1 - (2 * p.z / L) ** 2), b = Math.max(0, 1 - (2 * p.x / W) ** 2), c = Math.min(1, Math.max(0, p.y / H));
    const sx = 1 + kx * a * (0.6 + 0.4 * c), sy = 1 + ky * a * b;
    p.x *= sx; p.y *= sy;
    n.set(n.x / sx, n.y / sy, n.z).normalize();
  };
}

function bag(m, { W, H, L, body, trim, k = 0.1, ky = 0.06, ends = true, handles = true, webs = [] }) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  const W0 = W / (1 + k), H0 = (H - (handles ? 0.024 : 0.005)) / (1 + ky), r = Math.min(W0, H0) * 0.4, o = 0.003;
  const geo = new RoundedBoxGeometry(W0, H0, L, 3, r);
  geo.translate(0, H0 / 2, 0);
  a(mesh(geo, body));
  if (ends) for (const s of [-1, 1]) a(rbox(W0 * 0.84, H0 * 0.84, 0.01, r * 0.8, trim, 0, H0 / 2, s * (L / 2 - 0.004), 1));
  const ring = z => {
    const pts = [[-W0 / 2 - o, 0.006, z], [-W0 / 2 - o, H0 - r, z]];
    for (let i = 1; i <= 3; i++) { const t = Math.PI - i * Math.PI / 6; pts.push([-W0 / 2 + r + (r + o) * Math.cos(t), H0 - r + (r + o) * Math.sin(t), z]); }
    pts.push([W0 / 2 - r, H0 + o, z]);
    for (let i = 1; i <= 3; i++) { const t = Math.PI / 2 - i * Math.PI / 6; pts.push([W0 / 2 - r + (r + o) * Math.cos(t), H0 - r + (r + o) * Math.sin(t), z]); }
    pts.push([W0 / 2 + o, 0.006, z]);
    band(g, pts, Z, 0.03, 0.003, trim);
  };
  const zs = webs.length ? webs : [-L * 0.24, L * 0.24];
  for (const z of zs) ring(z);
  if (handles) {
    for (const x of [-0.022, 0.022]) a(pipe([[x, H0 + 0.004, zs[0]], [x, H0 + 0.014, zs[0] + 0.05], [x, H0 + 0.014, zs[1] - 0.05], [x, H0 + 0.004, zs[1]]], 0.006, trim, 0.03, 6));
    a(rbox(0.07, 0.018, 0.11, 0.008, trim, 0, H0 + 0.014, (zs[0] + zs[1]) / 2, 1));
  }
  a(box(0.01, 0.004, L * 0.78, m.dark, W0 * 0.24, H0 - 0.004, 0));
  a(box(0.012, 0.004, 0.03, m.buckle, W0 * 0.24, H0 - 0.002, L * 0.3));
  warpGroup(g, puff(W0, H0, L, k, ky));
  return g;
}

function gasBottle(m) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  const prof = [[0.001, 0.018], [0.07, 0.018], [0.1, 0.026], [0.112, 0.045], [0.115, 0.07], [0.115, 0.17], [0.11, 0.2], [0.09, 0.222], [0.06, 0.234], [0.025, 0.24], [0.001, 0.241]];
  a(mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 20), m.red));
  a(mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.022, 20), m.red, 0, 0.011, 0));
  a(mesh(new THREE.LatheGeometry([[0.06, 0.226], [0.067, 0.226], [0.067, 0.278], [0.06, 0.278], [0.06, 0.226]].map(([r, y]) => new THREE.Vector2(r, y)), 16), m.red));
  a(mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.036, 10), m.metal, 0, 0.255, 0));
  a(at(mesh(new THREE.TorusGeometry(0.022, 0.005, 6, 14), m.dark), 0, 0.268, 0)).rotation.x = Math.PI / 2;
  a(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.03, 8).rotateZ(Math.PI / 2), m.metal, 0.02, 0.25, 0));
  a(at(mesh(new THREE.CylinderGeometry(0.1175, 0.1175, 0.05, 20, 1, true), m.label), 0, 0.12, 0));
  const pts = [[0.135, 0.16, 0.05]];
  for (let i = 0; i <= 12; i++) { const t = Math.PI * 0.2 + i / 12 * Math.PI * 1.6; pts.push([0.119 * Math.cos(t), 0.16, 0.119 * Math.sin(t)]); }
  pts.push([0.135, 0.16, -0.05]);
  band(g, pts, Y, 0.03, 0.003, m.strap);
  return g;
}

function board(m) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  const L = 1.15, W = 0.335;
  const sh = polyShape([[-L / 2, -0.13], [-L / 2 + 0.05, -W / 2], [L / 2 - 0.05, -W / 2], [L / 2, -0.13], [L / 2, 0.13], [L / 2 - 0.05, W / 2], [-L / 2 + 0.05, W / 2], [-L / 2, 0.13]], 0.02);
  for (const x of [-0.4, 0.4]) sh.holes.push(rrPath(x - 0.07, -0.02, x + 0.07, 0.02, 0.018));
  for (const z of [-0.085, 0.085]) sh.holes.push(rrPath(-0.07, z - 0.016, 0.07, z + 0.016, 0.014));
  a(at(extrudeShape(sh, 0.008, m.board, 'xz', 0, 4), 0, 0.014, 0));
  for (const z of [-0.05, 0.05]) a(box(L - 0.12, 0.01, 0.018, m.board, 0, 0.005, z));
  for (const s of [-1, 1]) a(box(L - 0.16, 0.012, 0.012, m.board, 0, 0.024, s * (W / 2 - 0.012)));
  const tooth = new THREE.ConeGeometry(0.0145, 0.014, 4, 1).rotateY(Math.PI / 4);
  for (let k = 0; k <= 16; k++) {
    const x = -0.5 + k * 0.0625;
    for (const z of [-0.125, 0.125]) a(mesh(tooth, m.board, x + (z > 0 ? 0.03 : 0), 0.025, z));
    if (Math.abs(x) > 0.11 && Math.abs(Math.abs(x) - 0.4) > 0.09) a(mesh(tooth, m.board, x, 0.025, 0));
  }
  return g;
}

function boards(m) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  a(board(m));
  a(at(board(m), 0, 0.023, 0));
  for (const s of [-1, 1]) {
    const x = s * 0.445;
    a(box(0.07, 0.012, 0.03, m.darker, s * 0.42, -0.031, 0));
    a(mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.094, 8), m.buckle, x, 0.016, 0));
    a(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.004, 14), m.buckle, x, 0.043, 0));
    a(mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.02, 14), m.dark, x, 0.055, 0));
    a(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.008, 8), m.buckle, x, 0.069, 0));
  }
  return g;
}

function shovel(m) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  const blade = polyShape([[0.22, -0.088], [0.45, -0.094], [0.5, -0.045], [0.515, 0], [0.5, 0.045], [0.45, 0.094], [0.22, 0.088]], 0.015);
  a(at(extrudeShape(blade, 0.004, m.metal, 'xz', 0.001), 0, 0.016, 0));
  a(box(0.018, 0.012, 0.176, m.metal, 0.225, 0.024, 0));
  a(mesh(new THREE.CylinderGeometry(0.021, 0.028, 0.13, 10).rotateZ(Math.PI / 2), m.metal, 0.155, 0.03, 0));
  a(bar([-0.46, 0.03, 0], [0.095, 0.03, 0], 0.017, m.darker, 10));
  a(bar([-0.47, 0.03, -0.075], [-0.47, 0.03, 0.075], 0.015, m.darker, 10));
  a(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 10).rotateX(Math.PI / 2), m.dark, -0.47, 0.03, 0));
  a(box(0.05, 0.012, 0.06, m.darker, -0.4, 0.006, 0));
  band(g, [[-0.4, 0.012, -0.03], [-0.4, 0.04, -0.024], [-0.4, 0.051, 0], [-0.4, 0.04, 0.024], [-0.4, 0.012, 0.03]], X, 0.025, 0.004, m.dark);
  a(box(0.05, 0.012, 0.06, m.darker, 0.4, 0.006, 0));
  a(box(0.04, 0.008, 0.07, m.dark, 0.4, 0.022, 0));
  return g;
}

function hilift(m) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  const L = 1.22, W = 0.048, yb = 0.047;
  const sh = polyShape([[-L / 2, -W / 2], [L / 2, -W / 2], [L / 2, W / 2], [-L / 2, W / 2]], 0);
  for (let k = 0; k < 27; k++) { const x = -L / 2 + 0.06 + k * 0.042; const h = new THREE.Path(); h.absarc(x, 0, 0.0085, 0, Math.PI * 2, true); sh.holes.push(h); }
  a(at(extrudeShape(sh, 0.014, m.darker, 'xz', 0, 3), 0, yb, 0));
  for (const x of [-0.4, 0.4]) {
    a(box(0.05, yb - 0.007, 0.06, m.darker, x, (yb - 0.007) / 2, 0));
    a(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.03, 8), m.buckle, x, yb + 0.02, 0.0));
    a(box(0.05, 0.008, 0.012, m.dark, x, yb + 0.035, 0));
  }
  a(rbox(0.03, 0.1, 0.13, 0.006, m.darker, -L / 2 - 0.012, 0.05, 0, 1));
  a(rbox(0.05, 0.03, 0.06, 0.006, m.darker, L / 2 - 0.02, yb, 0, 1));
  a(rbox(0.2, 0.08, 0.1, 0.012, m.red, 0.16, yb, 0));
  a(rbox(0.06, 0.03, 0.07, 0.008, m.red, 0.09, yb, 0.075, 1));
  a(rbox(0.05, 0.015, 0.03, 0.005, m.red, 0.2, yb + 0.045, 0, 1));
  for (const x of [0.1, 0.21]) a(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.11, 8).rotateX(Math.PI / 2), m.buckle, x, yb - 0.02, 0));
  a(rbox(0.07, 0.03, 0.03, 0.006, m.red, 0.04, yb, -0.05, 1));
  a(bar([0.02, yb, -0.05], [-0.56, yb, -0.05], 0.012, m.buckle, 10));
  a(bar([-0.56, yb, -0.05], [-0.46, yb, -0.05], 0.0135, m.dark, 10));
  return g;
}

function roofCan(m, word, cx, z0) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  const c = orient(jerry(m, word), Y, [0, 0, -1]);
  a(at(c, cx, 2.137 + 0.0825, z0 + 0.475));
  for (const s of [-1, 1]) a(span(cx + s * 0.1765, cx + s * 0.1815, 2.137, 2.19, z0 + 0.03, z0 + 0.45, m.darker));
  const zm = z0 + 0.24;
  band(g, [[cx - 0.179, 2.186, zm], [cx - 0.179, 2.29, zm], [cx - 0.16, 2.304, zm], [cx + 0.16, 2.304, zm], [cx + 0.179, 2.29, zm], [cx + 0.179, 2.186, zm]], Z, 0.03, 0.004, m.darker);
  a(box(0.012, 0.01, 0.05, m.buckle, cx + 0.179, 2.197, zm));
  return g;
}

function rails(m, z0) {
  const g = new THREE.Group();
  for (const dz of [0.07, 0.4]) g.add(box(1.48, 0.006, 0.04, m.darker, 0, 2.134, z0 + dz));
  return g;
}

function roofStrap(m, z, pts, ratchetX) {
  const g = new THREE.Group(), a = o => (g.add(o), o);
  band(g, pts.map(([x, y]) => [x, y, z]), Z, 0.035, 0.003, m.strap);
  for (const [x, y] of [pts[0], pts[pts.length - 1]]) a(at(mesh(new THREE.TorusGeometry(0.02, 0.004, 6, 10, Math.PI * 1.4), m.buckle), x, y, z)).rotation.z = x < 0 ? Math.PI * 0.3 : -Math.PI * 0.7;
  if (ratchetX !== undefined) {
    let top = -Infinity;
    for (const [x, y] of pts) if (Math.abs(x - ratchetX) < 0.2) top = Math.max(top, y);
    a(box(0.075, 0.016, 0.046, m.buckle, ratchetX, top + 0.01, z));
    a(mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.05, 10).rotateX(Math.PI / 2), m.buckle, ratchetX + 0.03, top + 0.012, z));
    a(at(box(0.07, 0.008, 0.03, m.darker, 0, 0, 0), ratchetX - 0.03, top + 0.021, z)).rotation.z = 0.12;
  }
  return g;
}

function caseStrap(m, cx, cz, L, y0, y1) {
  const g = new THREE.Group(), x0 = cx - L / 2 - 0.009, x1 = cx + L / 2 + 0.009, yt = y1 + 0.0045;
  band(g, [[x0 - 0.004, y0 + 0.006, cz], [x0, y0 + 0.04, cz], [x0, y1 - 0.02, cz], [x0 + 0.025, yt, cz], [x1 - 0.025, yt, cz], [x1, y1 - 0.02, cz], [x1, y0 + 0.04, cz], [x1 + 0.004, y0 + 0.006, cz]], Z, 0.035, 0.003, m.strap);
  for (const x of [x0 - 0.01, x1 + 0.006]) g.add(box(0.016, 0.006, 0.04, m.buckle, x, y0 + 0.003, cz));
  g.add(box(0.006, 0.05, 0.045, m.buckle, x1 + 0.002, (y0 + y1) / 2, cz));
  return g;
}

export function buildLoad(M, body) {
  const I = { olive: M.oliveCab, metal: M.cabinMetal, dark: M.seatTrim, darker: M.dash, fabric: M.seat, light: M.headliner, red: M.cabinPaint, strap: M.seatTrim, buckle: M.cabinMetal, label: M.headliner, ink: M.seatTrim, stencil: M.headliner };
  const O = { olive: M.olive, metal: M.galv, dark: M.black, darker: M.blackMetal, fabric: M.black, light: M.galv, red: M.caliper, strap: M.orange, buckle: M.zinc, label: M.black, ink: M.galv, stencil: M.galv, board: M.orange };
  const cargo = [], roof = [];
  const item = (list, kg, ...objs) => {
    const g = new THREE.Group();
    for (const o of objs) g.add(o);
    body.add(g);
    g.traverse(o => { if (o.isMesh && o.material === M.oliveCab) o.castShadow = false; });
    const parts = mergeStatic(g);
    for (const m of parts) { m.userData.keep = true; m.visible = false; body.add(m); }
    g.removeFromParent();
    list.push({ kg, parts });
  };

  const F = 0.781, J = 1.161;
  const tall = { L: 0.6, D: 0.4, H: 0.45, lid: 0.075 }, flat = { L: 0.6, D: 0.4, H: 0.19, lid: 0.06, beads: [0.25] };
  item(cargo, 14, at(bag(I, { W: 0.26, H: 0.28, L: 0.62, body: I.fabric, trim: I.dark }), 0.695, J, 1.62));
  item(cargo, 12, at(bag(I, { W: 0.25, H: 0.26, L: 0.42, body: I.dark, trim: I.red, k: 0.08 }), -0.695, J, 1.53));
  item(cargo, 45, at(fridge(I), -0.325, F, 1.945));
  item(cargo, 24, at(jerry(I, 'WATER'), -0.4325, F, 1.4425));
  {
    const belt = new THREE.Group();
    loop(belt, -0.523, -0.17, 1.262, 1.623, F + 0.3, 0.02, 0.035, 0.003, I.strap);
    item(cargo, 24, at(jerry(I, 'WATER'), -0.2605, F, 1.4425), belt);
  }
  item(cargo, 11, at(bag(I, { W: 0.25, H: 0.27, L: 0.46, body: I.dark, trim: I.fabric }), -0.695, J, 2.005));
  item(cargo, 36, at(zcase(I, { ...tall, word: 'KITCHEN' }), 0.205, F, 1.605), caseStrap(I, 0.205, 1.725, 0.6, F, F + 0.45));
  item(cargo, 11, at(gasBottle(I), 0.695, J, 2.08));
  item(cargo, 38, at(toolbox(I), 0.19, F, 1.285));
  item(cargo, 75, at(zcase(I, { ...tall, word: 'SPARES' }), 0.205, F, 2.055), caseStrap(I, 0.205, 2.175, 0.6, F, F + 0.45));
  const T2 = F + 0.471;
  for (const x of [-0.4325, -0.2605]) item(cargo, 17, at(orient(ammo(I), Z, Y), x, T2, 1.455));
  const C2 = F + 0.456;
  item(cargo, 45, at(zcase(I, { ...flat, word: 'TOOLS' }), 0.205, C2, 1.605), caseStrap(I, 0.205, 1.485, 0.6, F, C2 + 0.19));
  item(cargo, 41, at(tank(I), -0.325, F + 0.455, 1.95));
  item(cargo, 56, at(zcase(I, { ...flat, word: 'SPARES' }), 0.205, C2, 2.055), caseStrap(I, 0.205, 1.935, 0.6, F, C2 + 0.19));

  const lay = (yb, cx, cz, h) => at(orient(jerry(I, 'WATER'), Y, [h, 0, 0]), cx - 0.235 * h, yb + 0.0825, cz);
  const layer = (yb, ammoY) => {
    const xs = [-0.48, 0, 0.48], hs = [1, -1, -1];
    for (const cz of [1.5325, 1.8875]) xs.forEach((cx, i) => {
      const last = cz > 1.6 && i === 2;
      const extra = [];
      if (last) { const b = new THREE.Group(); loop(b, -0.723, 0.723, 1.352, 2.068, yb + 0.0825, 0.03, 0.035, 0.003, I.strap); extra.push(b); }
      item(cargo, 24, lay(yb, cx, cz, hs[i]), ...extra);
    });
    for (const cx of [-0.45, -0.15, 0.15, 0.45]) item(cargo, 17, at(ammo(I), cx, ammoY, 2.155));
  };
  const Y3 = T2 + 0.191;
  layer(Y3, Y3);
  layer(Y3 + 0.167, Y3 + 0.191);

  const R = 2.131;
  item(roof, 7.6, at(boards(O), 0, R, -0.3325));
  item(roof, 2.7, at(shovel(O), 0, R, -0.065));
  item(roof, 13.6, at(hilift(O), 0, R, 0.155));
  const canRow = (z0, word, kg) => [-0.1825, 0.1825, -0.5475, 0.5475].forEach((cx, i) => {
    if (i === 0) item(roof, kg, roofCan(O, word, cx, z0), rails(O, z0));
    else item(roof, kg, roofCan(O, word, cx, z0));
  });
  canRow(0.28, 'DIESEL', 23.5);
  for (const s of [-1, 1]) {
    const cx = s * 0.36, x0 = cx - s * 0.309, x1 = cx + s * 0.309;
    const pts = [[s * 0.79, 2.2], [x1 + s * 0.004, 2.27], [x1, R + 0.17 - 0.02], [x1 - s * 0.025, R + 0.1745], [x0 + s * 0.025, R + 0.1745], [x0, R + 0.15], [x0, R + 0.03], [s * 0.035, 2.1]];
    item(roof, 26, at(zcase(O, { L: 0.6, D: 0.4, H: 0.17, lid: 0.055, beads: [0.25], word: s < 0 ? 'CAMP' : 'FOOD' }), cx, R, 1.0), roofStrap(O, 0.855, pts, cx + s * 0.12));
  }
  canRow(1.25, 'WATER', 26.7);
  {
    const W0 = 1.18 / 1.02, H0 = 0.165 / 1.12, bz = 1.995;
    const strap = z => {
      const a = 1 - (2 * (z - bz) / 0.44) ** 2, top = x => R + H0 * (1 + 0.12 * a * Math.max(0, 1 - (2 * x / W0) ** 2)) + 0.0035;
      const mid = [];
      for (let k = -4; k <= 4; k++) mid.push([k * 0.125 * (1 + 0.016 * a), top(k * 0.125)]);
      return [[-0.79, 2.2], [-0.597, R + 0.09], [-0.575, R + 0.13], ...mid, [0.575, R + 0.13], [0.597, R + 0.09], [0.79, 2.2]];
    };
    item(roof, 20, at(bag(O, { W: 1.18, H: 0.17, L: 0.44, body: O.fabric, trim: O.dark, k: 0.02, ky: 0.12, ends: false, handles: false, webs: [-0.14, 0.14] }), 0, R, bz),
      roofStrap(O, 1.92, strap(1.92), 0.42), roofStrap(O, 2.1, strap(2.1), -0.42));
  }

  const pick = (list, kg) => {
    let best = 0, bd = kg, s = 0;
    for (let i = 0; i < list.length; i++) { s += list[i].kg; const d = Math.abs(s - kg); if (d < bd) { bd = d; best = i + 1; } }
    return best;
  };
  const show = (list, n) => list.forEach((it, i) => { for (const m of it.parts) m.visible = i < n; });
  let lastC = -1, lastR = -1;
  return {
    kit: {
      cargo, roof, pick,
      update(view, v) {
        const p = v.P.payload, c = p ? p.cargo : 0, r = p ? p.roof : 0;
        if (c !== lastC) { lastC = c; show(cargo, pick(cargo, c)); }
        if (r !== lastR) { lastR = r; show(roof, pick(roof, r)); }
      },
    },
  };
}
