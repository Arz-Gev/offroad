import * as THREE from 'three';
import { bar, pipe, extrudeProfile, extrudeShape, mergeStatic } from '../geom.js';
import { staticRide } from '../../tuning.js';
import { makeCarParams } from '../../carParams.js';
import { RG } from './chassis.js';

const UP = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
const _x = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();

const latheY = (pts, seg = 24) => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);
const latheZ = (pts, seg) => latheY(pts, seg).rotateX(Math.PI / 2);
const latheX = (pts, seg) => latheY(pts, seg).rotateZ(-Math.PI / 2);
const mirrorX = pts => pts.map(([r, h]) => [r, -h]).reverse();
const cylX = (r, len, seg = 16) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
const cylZ = (r, len, seg = 16) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);
const cylY = (r, len, y0, seg = 16, r2 = r) => new THREE.CylinderGeometry(r2, r, len, seg).translate(0, y0 + len / 2, 0);
const hex = (r, h) => new THREE.CylinderGeometry(r, r, h, 6);
const unitTube = (r, seg = 10) => cylY(r, 1, 0, seg);

function strut(o, a, b, stretch = true, side = null) {
  _d.subVectors(b, a);
  const len = _d.length() || 1e-6;
  _d.multiplyScalar(1 / len);
  o.position.copy(a);
  if (side) {
    _x.copy(side).addScaledVector(_d, -side.dot(_d)).normalize();
    _z.crossVectors(_x, _d);
    o.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _d, _z));
  } else o.quaternion.setFromUnitVectors(UP, _d);
  if (stretch) o.scale.set(1, len, 1);
  return len;
}

function springMesh(mat, R, turns) {
  const seg = 8, n = Math.round(turns * 28), vs = (n + 1) * (seg + 1);
  const geo = new THREE.BufferGeometry(), idx = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  geo.setIndex(idx);
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vs * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(vs * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vs * 2), 2));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.dynamic = true;
  mesh.frustumCulled = false;
  return { mesh, R, turns, seg, n, h: -1, wire: -1 };
}

const springTable = (n, seg, da) => {
  const ring = (count, span) => { const t = new Float64Array((count + 1) * 2); for (let i = 0; i <= count; i++) { t[i * 2] = Math.cos(i / count * span); t[i * 2 + 1] = Math.sin(i / count * span); } return t; };
  return { a: ring(n, da), b: ring(seg, Math.PI * 2) };
};
const _nb = new THREE.Vector3(), _nt = new THREE.Vector3();
function shapeSpring(sp, h, wire, tb, tt) {
  if (Math.abs(sp.h - h) < 3e-4 && Math.abs(sp.wire - wire) < 1e-5 && sp.tb && Math.abs(sp.tb.dot(tb)) > 1 - 2e-7 && Math.abs(sp.tt.dot(tt)) > 1 - 2e-7) return;
  sp.h = h; sp.wire = wire;
  (sp.tb ??= new THREE.Quaternion()).copy(tb);
  (sp.tt ??= new THREE.Quaternion()).copy(tt);
  _nb.set(0, 1, 0).applyQuaternion(tb);
  _nt.set(0, 1, 0).applyQuaternion(tt);
  const { R, turns, seg, n } = sp, f = 0.85 / turns, da = turns * Math.PI * 2, act = h - 2 * wire, S = sp.table ||= springTable(n, seg, da);
  const pos = sp.mesh.geometry.attributes.position, nor = sp.mesh.geometry.attributes.normal, P = pos.array, N = nor.array;
  const flip = tb.dot(tt) < 0 ? -1 : 1, rise = act / (1 - 2 * f);
  for (let i = 0, k = 0; i <= n; i++) {
    const t = i / n, ca = S.a[i * 2], sa = S.a[i * 2 + 1], u = Math.min(1, Math.max(0, (t - f) / (1 - 2 * f))), y = wire + u * act, dy = t > f && t < 1 - f ? rise : 0;
    let bx = -dy * sa, by = -R * da, bz = dy * ca;
    const bl = Math.sqrt(bx * bx + by * by + bz * bz) || 1;
    bx /= bl; by /= bl; bz /= bl;
    const q = y / h, q2 = q * q, e0 = h * (q2 * q - 2 * q2 + q), e1 = h * (q2 * q - q2), ox = e0 * _nb.x + e1 * _nt.x, oz = e0 * _nb.z + e1 * _nt.z;
    const m = q2 * (3 - 2 * q), g = m * flip, l = 1 - m;
    let qx = tb.x * l + tt.x * g, qy = tb.y * l + tt.y * g, qz = tb.z * l + tt.z * g, qw = tb.w * l + tt.w * g;
    const ql = 1 / Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
    qx *= ql; qy *= ql; qz *= ql; qw *= ql;
    const m0 = 1 - 2 * (qy * qy + qz * qz), m1 = 2 * (qx * qy - qz * qw), m2 = 2 * (qx * qz + qy * qw);
    const m3 = 2 * (qx * qy + qz * qw), m4 = 1 - 2 * (qx * qx + qz * qz), m5 = 2 * (qy * qz - qx * qw);
    const m6 = 2 * (qx * qz - qy * qw), m7 = 2 * (qy * qz + qx * qw), m8 = 1 - 2 * (qx * qx + qy * qy);
    const cx = R * (m0 * ca + m2 * sa) + ox, cy = R * (m3 * ca + m5 * sa) + y, cz = R * (m6 * ca + m8 * sa) + oz;
    const ux = -(m0 * ca + m2 * sa), uy = -(m3 * ca + m5 * sa), uz = -(m6 * ca + m8 * sa);
    const vx = m0 * bx + m1 * by + m2 * bz, vy = m3 * bx + m4 * by + m5 * bz, vz = m6 * bx + m7 * by + m8 * bz;
    for (let j = 0; j <= seg; j++, k += 3) {
      const c = S.b[j * 2], s = S.b[j * 2 + 1], nx = c * ux + s * vx, ny = c * uy + s * vy, nz = c * uz + s * vz;
      P[k] = cx + wire * nx; P[k + 1] = cy + wire * ny; P[k + 2] = cz + wire * nz;
      N[k] = nx; N[k + 1] = ny; N[k + 2] = nz;
    }
  }
  pos.needsUpdate = true; nor.needsUpdate = true;
}

const rubberStop = () => latheY([[0, 0], [0.02, 0], [0.024, 0.12], [0.02, 0.24], [0.027, 0.38], [0.022, 0.52], [0.03, 0.66], [0.026, 0.8], [0.034, 0.92], [0.034, 1], [0, 1]], 16);

function band(pts, th, w, mat) {
  const inner = pts.map(([z, y]) => { const l = Math.hypot(z, y); return [z * (l - th) / l, y * (l - th) / l]; });
  return extrudeProfile([...pts, ...inner.reverse()], w, mat, 0.003);
}

function solid(build, cast = false) {
  const g = new THREE.Group();
  build((geo, mat, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); g.add(o); return o; }, g);
  g.traverse(o => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = true; } });
  mergeStatic(g);
  return g;
}

function rotor(M, s) {
  return solid(p => {
    p(cylX(0.15, 0.026, 40), M.disc, -s * 0.05);
    p(new THREE.CylinderGeometry(0.1503, 0.1503, 0.009, 40, 1, true).rotateZ(Math.PI / 2), M.seal, -s * 0.05);
    p(cylX(0.088, 0.034, 28), M.axle, -s * 0.02);
    p(cylX(0.07, 0.05, 24), M.axle, -s * 0.088);
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * Math.PI * 2;
      p(new THREE.BoxGeometry(0.003, 0.042, 0.0045).rotateX(a + s * 0.5), M.seal, -s * 0.0632, Math.cos(a) * 0.12, Math.sin(a) * 0.12);
    }
  });
}

function caliper(M, s) {
  return solid(p => {
    const a0 = 0.65 - 0.42, a1 = 0.65 + 0.42, sh = new THREE.Shape();
    sh.moveTo(Math.cos(a0) * 0.168, Math.sin(a0) * 0.168);
    sh.absarc(0, 0, 0.168, a0, a1, false);
    sh.lineTo(Math.cos(a1) * 0.098, Math.sin(a1) * 0.098);
    sh.absarc(0, 0, 0.098, a1, a0, true);
    p(extrudeShape(sh, 0.088, M.caliper, 'zy', 0.007, 10).geometry, M.caliper, -s * 0.05);
    for (const a of [a0 + 0.08, a1 - 0.08]) p(cylX(0.0075, 0.1, 8), M.zinc, -s * 0.05, Math.sin(a) * 0.157, Math.cos(a) * 0.157);
    p(hex(0.006, 0.02), M.zinc, -s * 0.09, Math.sin(0.65) * 0.16, Math.cos(0.65) * 0.16);
  });
}

function damper(M, reservoir, r = 0.03) {
  const g = new THREE.Group(), add = o => { g.add(o); return o; };
  add(solid(p => {
    p(cylX(0.018, 0.045, 12), M.rubber);
    p(cylY(0.02, 0.03, 0.0, 12, r), M.zinc);
    if (reservoir) {
      p(cylY(0.022, 0.16, 0.035, 16), M.blackMetal, 0.056);
      for (const y of [0.035, 0.19]) p(cylY(0.024, 0.012, y - 0.006, 16), M.zinc, 0.056);
      p(new THREE.BoxGeometry(0.06, 0.03, 0.03), M.zinc, 0.028, 0.06, 0);
    }
  }));
  const tube = add(new THREE.Mesh(unitTube(r, 18), M.zinc));
  tube.position.y = 0.025;
  const seal = add(solid(p => p(cylY(r * 0.73, 0.014, 0, 14), M.rubber)));
  const rod = add(new THREE.Mesh(unitTube(r * 0.37, 12), M.chrome));
  const low = add(solid(p => {
    p(cylX(0.018, 0.045, 12), M.rubber);
    p(cylY(0.022, 0.03, 0.0, 12, 0.018), M.zinc);
    p(cylY(0.02, 0.025, 0.035, 12), M.rubber);
  }));
  low.rotation.x = Math.PI;
  for (const o of [tube, rod]) { o.castShadow = false; o.receiveShadow = true; }
  return { g, tube, seal, rod, low, body: 0.3 };
}

function setDamper(d, L) {
  const bl = Math.max(0.05, Math.min(d.body, L - 0.09));
  d.tube.scale.y = bl;
  d.seal.position.y = 0.025 + bl;
  const r0 = bl - 0.005;
  d.rod.position.y = r0;
  d.rod.scale.y = Math.max(0.01, L - 0.02 - r0);
  d.low.position.y = L;
}

const rodEnd = M => solid(p => {
  p(new THREE.SphereGeometry(0.025, 14, 10).scale(1, 0.85, 1), M.axle);
  p(cylY(0.021, 0.09, 0.02, 12), M.axle);
  p(new THREE.BoxGeometry(0.05, 0.026, 0.05), M.zinc, 0, 0.09, 0);
  p(cylX(0.006, 0.065, 6), M.zinc, 0, 0.09, 0.016);
});

const ujFlange = M => solid(p => {
  p(cylY(0.056, 0.012, 0, 24), M.steel);
  for (let k = 0; k < 4; k++) { const a = (k + 0.5) / 4 * Math.PI * 2; p(hex(0.008, 0.012), M.zinc, Math.cos(a) * 0.043, 0.016, Math.sin(a) * 0.043); }
  for (const s of [-1, 1]) p(new THREE.BoxGeometry(0.016, 0.046, 0.024), M.steel, s * 0.034, 0.034, 0);
  p(cylX(0.011, 0.084, 10), M.zinc, 0, 0.045, 0);
});

const ujShaft = (M, slip) => solid(p => {
  for (const s of [-1, 1]) p(new THREE.BoxGeometry(0.024, 0.046, 0.016), M.steel, 0, 0.011, s * 0.034);
  p(cylZ(0.011, 0.084, 10), M.zinc, 0, 0, 0);
  p(cylY(0.036, 0.022, 0.031, 18), M.steel);
  if (slip) {
    p(cylY(0.042, 0.16, 0.053, 20), M.axle);
    p(cylY(0.036, 0.06, 0.213, 16, 0.032), M.rubber);
  }
});

export function defenderAxle(root, mats, P, ai, wheels) {
  const M = mats, ap = P.axles[ai], t2 = P.track / 2, front = ai === 0;
  const C = front ? RG.front : RG.rear, DX = C.diffX, sides = [-1, 1];
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  const axle = new THREE.Group();
  axle.position.set(0, ap.droopY, ap.z);
  root.add(axle);
  const keep = new Set();
  const A = (geo, mat, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; axle.add(o); return o; };
  const Ab = o => { axle.add(o); return o; };
  const inBody = (o, cast = false) => { o.castShadow = cast; o.receiveShadow = true; root.add(o); return o; };
  const tube = (r, mat, seg = 10) => inBody(new THREE.Mesh(unitTube(r, seg), mat));

  let pinion, sdMount = null, apex = null, panhard = null;
  if (front) {
    A(latheZ([[0, -0.1], [0.05, -0.098], [0.09, -0.09], [0.12, -0.077], [0.14, -0.056], [0.15, -0.03], [0.152, -0.008], [0.152, 0.008],
      [0.162, 0.008], [0.162, 0.022], [0.128, 0.024], [0.116, 0.05], [0.094, 0.085], [0.07, 0.118], [0.06, 0.13], [0.057, 0.175],
      [0.066, 0.178], [0.066, 0.19], [0.05, 0.192], [0.05, 0.203], [0.074, 0.205], [0.074, 0.218], [0, 0.218]], 32), M.axle, DX, 0, 0);
    for (let k = 0; k < 10; k++) { const a = (k + 0.5) / 10 * Math.PI * 2; A(cylZ(0.008, 0.012, 6), M.zinc, DX + Math.cos(a) * 0.145, Math.sin(a) * 0.145, 0.028); }
    A(hex(0.012, 0.012).rotateX(Math.PI / 2), M.zinc, DX + 0.06, -0.05, -0.092);
    pinion = V(DX, 0, 0.218);
    const g = Ab(band([[-0.142, -0.118], [-0.11, -0.168], [-0.04, -0.19], [0.04, -0.192], [0.1, -0.178], [0.135, -0.15]], 0.008, 0.27, M.steel));
    g.position.x = DX;
    for (const s of sides) {
      Ab(bar([DX + s * 0.12, -0.145, 0.115], [DX + s * 0.2, -0.03, 0.025], 0.011, M.steel, 8));
      Ab(bar([DX + s * 0.12, -0.118, -0.135], [DX + s * 0.19, -0.035, -0.035], 0.01, M.steel, 8));
      for (const [y, z] of [[-0.14, -0.122], [-0.186, -0.04]]) A(cylX(0.009, 0.01, 6), M.zinc, DX + s * 0.138, y, z);
    }
    const FX = 0.49, KX = C.kingpinX;
    for (const s of sides) {
      Ab(bar([DX + s * 0.125, 0, 0], [s * FX, 0, 0], 0.042, M.axle, 18));
      Ab(bar([DX + s * 0.112, 0, 0], [DX + s * 0.15, 0, 0], 0.056, M.axle, 18));
      Ab(bar([s * (FX - 0.014), 0, 0], [s * (FX + 0.004), 0, 0], 0.074, M.axle, 22));
      for (let k = 0; k < 6; k++) { const a = (k + 0.5) / 6 * Math.PI * 2; A(cylX(0.009, 0.012, 6), M.zinc, s * (FX - 0.02), Math.cos(a) * 0.058, Math.sin(a) * 0.058); }
      Ab(bar([s * FX, 0, 0], [s * (KX - 0.1), 0, 0], 0.052, M.axle, 20));
      A(new THREE.SphereGeometry(0.092, 32, 20), M.chrome, s * KX, 0, 0);
      const rx = s * C.armX, J = [rx, -0.01, 0.2];
      for (const [y, z] of [[0.075, 0.035], [-0.075, 0.03]]) {
        A(new THREE.BoxGeometry(0.075, 0.055, 0.06), M.axle, rx, y / 2 + Math.sign(y) * 0.01, z);
        A(cylX(0.03, 0.068, 14), M.rubber, rx, y, z);
        A(cylX(0.008, 0.09, 6), M.zinc, rx, y, z);
        Ab(bar([rx, y, z], J, 0.024, M.axle, 10));
      }
      A(new THREE.SphereGeometry(0.038, 14, 10), M.axle, ...J);
      A(new THREE.BoxGeometry(0.02, 0.02, 0.03), M.axle, s * 0.42, 0.05, -0.02);
    }
    const [px, py, pz] = C.panhardAxle;
    for (const dz of [-0.036, 0.036]) A(new THREE.BoxGeometry(0.07, 0.07, 0.008), M.axle, px, py - 0.005, pz + dz);
    A(new THREE.BoxGeometry(0.07, 0.008, 0.08), M.axle, px, py - 0.044, pz + 0.004);
    A(new THREE.BoxGeometry(0.07, 0.07, 0.05), M.axle, px, py - 0.005, -0.033);
    A(cylZ(0.028, 0.06, 14), M.rubber, px, py, pz);
    A(cylZ(0.036, 0.05, 16), M.axle, px, py, pz);
    A(cylZ(0.008, 0.088, 6), M.zinc, px, py, pz);
    A(hex(0.013, 0.01).rotateX(Math.PI / 2), M.zinc, px, py, pz - 0.045);
    A(new THREE.BoxGeometry(0.035, 0.065, 0.06), M.axle, -0.08, -0.05, -0.075);
    A(cylX(0.007, 0.05, 6), M.zinc, -0.08, -0.075, -0.1);
    sdMount = V(-0.08, -0.075, -0.1);
  } else {
    A(latheZ([[0, -0.232], [0.074, -0.232], [0.074, -0.219], [0.05, -0.217], [0.05, -0.206], [0.066, -0.204], [0.066, -0.192], [0.058, -0.188],
      [0.06, -0.15], [0.085, -0.122], [0.115, -0.088], [0.138, -0.05], [0.148, -0.01], [0.148, 0.03], [0.142, 0.062], [0.158, 0.064],
      [0.158, 0.078], [0.142, 0.082], [0.12, 0.1], [0.085, 0.116], [0.045, 0.124], [0, 0.126]], 32), M.axle, DX, 0, 0);
    for (let k = 0; k < 10; k++) { const a = (k + 0.5) / 10 * Math.PI * 2; A(cylZ(0.0085, 0.012, 6), M.zinc, DX + Math.cos(a) * 0.15, Math.sin(a) * 0.15, 0.084); }
    A(hex(0.012, 0.012).rotateX(Math.PI / 2), M.zinc, DX + 0.05, 0.035, 0.121);
    pinion = V(DX, 0, -0.232);
    const g = Ab(band([[-0.15, -0.05], [-0.13, -0.128], [-0.07, -0.17], [0.02, -0.18], [0.1, -0.162], [0.15, -0.1]], 0.008, 0.26, M.steel));
    g.position.x = DX;
    for (const s of sides) Ab(bar([DX + s * 0.12, -0.16, 0.0], [DX + s * 0.2, -0.03, 0.0], 0.011, M.steel, 8));
    A(new THREE.BoxGeometry(0.13, 0.02, 0.1), M.axle, DX, 0.152, -0.01);
    A(new THREE.SphereGeometry(0.04, 18, 12), M.axle, DX, 0.178, -0.01);
    for (const [bx, bz] of [[-0.05, -0.045], [0.05, -0.045], [-0.05, 0.025], [0.05, 0.025]]) A(hex(0.007, 0.01), M.zinc, DX + bx, 0.166, bz);
    apex = V(DX, 0.178, -0.01);
    const HX = 0.64;
    for (const s of sides) {
      Ab(bar([DX + s * 0.13, 0, 0], [s * HX, 0, 0], 0.046, M.axle, 18));
      Ab(bar([DX + s * 0.118, 0, 0], [DX + s * 0.155, 0, 0], 0.058, M.axle, 18));
      Ab(bar([s * (HX - 0.016), 0, 0], [s * (HX + 0.004), 0, 0], 0.08, M.axle, 22));
      for (let k = 0; k < 6; k++) { const a = (k + 0.5) / 6 * Math.PI * 2; A(cylX(0.009, 0.012, 6), M.zinc, s * (HX - 0.022), Math.cos(a) * 0.066, Math.sin(a) * 0.066); }
      Ab(bar([s * HX, 0, 0], [s * (t2 - 0.113), 0, 0], 0.066, M.axle, 20));
      const lx = s * C.linkX;
      A(new THREE.BoxGeometry(0.075, 0.075, 0.06), M.axle, lx, -0.06, 0);
      A(cylX(0.028, 0.068, 14), M.rubber, lx, -0.095, 0);
      A(cylX(0.036, 0.05, 16), M.axle, lx, -0.095, 0);
      A(cylX(0.008, 0.09, 6), M.zinc, lx, -0.095, 0);
      const dx = s * C.shockX;
      for (const ex of [-0.05, 0.05]) A(new THREE.BoxGeometry(0.008, 0.11, 0.14), M.axle, dx + ex, -0.075, -0.08);
      A(cylX(0.01, 0.12, 6), M.zinc, dx, -0.12, -0.13);
      for (const ex of [-0.034, 0.034]) A(cylX(0.016, 0.024, 12), M.zinc, dx + ex, -0.12, -0.13);
      A(new THREE.BoxGeometry(0.05, 0.05, 0.05), M.rubber, s * 0.28, -0.06, 0.16);
      A(new THREE.BoxGeometry(0.04, 0.05, 0.13), M.axle, s * 0.28, -0.035, 0.095);
      A(new THREE.SphereGeometry(0.017, 12, 8), M.blackMetal, s * 0.34, 0.005, 0.22);
      A(cylX(0.007, 0.04, 6), M.zinc, s * 0.352, 0.005, 0.22);
    }
    Ab(pipe([[-0.34, 0.005, 0.22], [-0.32, -0.06, 0.16], [0.32, -0.06, 0.16], [0.34, 0.005, 0.22]], 0.017, M.blackMetal, 0.05, 10));
  }
  for (const s of sides) {
    const sx = s * C.springSeatX;
    A(new THREE.CylinderGeometry(0.054, 0.054, 0.012, 24), M.axle, sx, 0.056, 0);
    A(new THREE.CylinderGeometry(0.04, 0.045, 0.016, 20), M.axle, sx, 0.07, 0);
    A(new THREE.BoxGeometry(0.085, 0.022, 0.05), M.axle, sx, 0.042, 0);
    A(new THREE.BoxGeometry(0.075, 0.008, 0.065), M.axle, s * C.bumpX, 0.046, front ? -0.03 : 0);
  }
  A(new THREE.CylinderGeometry(0.007, 0.007, 0.03, 8), M.zinc, -0.2, 0.055, 0);

  const rotors = [], calipers = [];
  for (const w of wheels) {
    w.steer.position.set(w.side * t2, 0, 0);
    w.steer.userData.isWheel = true;
    axle.add(w.steer);
    const r = rotor(M, w.side);
    w.steer.add(r);
    rotors.push({ r, i: ai * 2 + (w.side > 0 ? 1 : 0) });
    if (!front) calipers.push(w.steer.add(caliper(M, w.side)).children.at(-1));
  }
  const knuckles = [], KX = C.kingpinX, off = t2 - KX;
  let sinK = 0, cosK = 1;
  const setAxis = h => {
    const l = Math.hypot(off, h);
    sinK = off / l; cosK = h / l;
    for (const kn of knuckles) kn.u.set(-kn.s * sinK, cosK, 0);
  };
  setAxis(staticRide(P)[ai].hubH);
  if (front) for (const s of sides) {
    const u = V(-s * sinK, cosK, 0), qU = new THREE.Quaternion().setFromUnitVectors(UP, u);
    const onPin = (geo, t) => geo.translate(0, t, 0).applyQuaternion(qU);
    const k = solid((p, g) => {
      const prof = [];
      for (let i = 0; i <= 12; i++) { const x = -0.058 + i / 12 * 0.118; prof.push([Math.sqrt(0.104 * 0.104 - x * x), x]); }
      prof.push([0.09, 0.064], [0.1, 0.07], [0.1, 0.082], [0.088, 0.086], [0.066, 0.088], [0.046, 0.092], [0.046, 0.118], [0, 0.12]);
      p(latheX(s > 0 ? prof : mirrorX(prof), 32), M.axle);
      p(new THREE.TorusGeometry(0.0795, 0.0078, 6, 32).rotateY(Math.PI / 2), M.seal, -s * 0.056);
      for (const t of [1, -1]) {
        p(onPin(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 16), t * 0.1), M.axle);
        p(onPin(new THREE.CylinderGeometry(0.031, 0.031, 0.008, 20), t * 0.117), M.axle);
        for (let b = 0; b < 4; b++) { const a = (b + 0.5) / 4 * Math.PI * 2; p(onPin(hex(0.005, 0.008).translate(Math.cos(a) * 0.022, 0, Math.sin(a) * 0.022), t * 0.124), M.zinc); }
      }
      g.add(pipe([[-s * 0.046, 0.108, -0.028], [-s * 0.03, 0.085, -0.11], [-s * 0.006, 0.02, -0.247]], 0.016, M.axle, 0.05, 8));
      p(new THREE.CylinderGeometry(0.024, 0.024, 0.03, 14), M.axle, 0, 0, -0.26);
      p(cylY(0.009, 0.03, -0.045, 10, 0.016), M.rubber, 0, 0, -0.26);
      p(hex(0.013, 0.012), M.zinc, 0, 0.021, -0.26);
      if (s > 0) {
        p(cylY(0.009, 0.017, 0.045, 10, 0.016), M.rubber, -0.028, 0, -0.125);
        p(hex(0.012, 0.012), M.zinc, -0.028, 0.1, -0.125);
      }
    });
    const cal = caliper(M, s);
    cal.position.x = s * off;
    k.add(cal);
    calipers.push(cal);
    k.position.set(s * KX, 0, 0);
    axle.add(k);
    keep.add(k);
    knuckles.push({ k, s, u, w: wheels.find(w => w.side === s), tr: V(0, -0.058, -0.26), dl: s > 0 ? V(-0.028, 0.035, -0.125) : null });
  }

  const springs = [], dampers = [], stops = [];
  const stock = makeCarParams(P.car), k0 = stock.axles[ai].k, damp0 = stock.axles[ai].bump + stock.axles[ai].rebound;
  const brake0 = front ? stock.brakes.front : stock.brakes.rear, stopMount = front ? 0.625 : 0.605;
  for (const s of sides) {
    const sx = s * C.springSeatX, tx = s * C.springX, sp = springMesh(M.spring, 0.055, 7);
    inBody(sp.mesh);
    springs.push({ sp, seat: V(sx, 0.062, 0), top: V(tx, C.springTop, ap.z) });
    const d = damper(M, !front, front ? 0.027 : 0.03);
    inBody(d.g);
    dampers.push(front
      ? { d, low: V(sx, 0.062, 0), top: V(tx, C.shockTop, ap.z), side: V(-s, 0, 0) }
      : { d, low: V(s * C.shockX, -0.12, -0.13), top: V(s * C.shockTop[0], C.shockTop[1], C.shockTop[2]), side: V(-s, 0, -1).normalize() });
    const pz = front ? -0.03 : 0;
    stops.push({ can: inBody(new THREE.Mesh(unitTube(0.028, 14), M.axle)), rub: inBody(new THREE.Mesh(rubberStop(), M.rubber)),
      x: s * C.bumpX, z: ap.z + pz, pad: V(s * C.bumpX, 0.05, pz), padIn: V(s * (C.bumpX - 0.0375), 0.05, pz), padOut: V(s * (C.bumpX + 0.0375), 0.05, pz) });
  }

  const links = [], arbLinks = [];
  const link = (r, mat, chassis, axleEnd, eye = null) => {
    links.push({ mesh: tube(r, mat, 12), chassis, axleEnd });
    return links.at(-1).mesh;
    if (eye) inBody(new THREE.Mesh(eye, M.axle)).position.copy(chassis);
  };
  if (front) {
    for (const s of sides) link(0.033, M.axle, V(s * C.armPivot[0], C.armPivot[1], C.armPivot[2]), V(s * C.armX, -0.01, 0.2), cylX(0.04, 0.056, 16));
    const pc = V(...C.panhard), rod = tube(0.02, M.axle, 12), crank = tube(0.02, M.axle, 12), elbow = inBody(new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8), M.axle));
    const pe = V(...C.panhardAxle), peB = V(pe.x, ap.droopY + staticRide(P)[ai].c + pe.y, ap.z + pe.z);
    const Y0 = V(0, 0, 0).subVectors(peB, pc), L0 = Y0.length();
    Y0.normalize();
    const X0 = V(0, 0, 0).copy(FWD).addScaledVector(Y0, -FWD.dot(Y0)).normalize(), Z0 = V(0, 0, 0).crossVectors(X0, Y0);
    const cr = V(C.panhardCrank[0], pc.y + (C.panhardCrank[0] - pc.x) / (peB.x - pc.x) * (peB.y - pc.y), ap.z + C.panhardCrank[1]).sub(pc);
    panhard = { pc, pe, L0, cx: cr.dot(X0), cy: cr.dot(Y0), cz: cr.dot(Z0), rod, crank, elbow, c: V(0, 0, 0), y: V(0, 0, 0), x: V(0, 0, 0), z: V(0, 0, 0) };
  } else {
    for (const s of sides) {
      link(0.028, M.axle, V(s * C.linkPivot[0], C.linkPivot[1], C.linkPivot[2]), V(s * C.linkX, -0.095, 0), cylX(0.037, 0.056, 16));
      link(0.024, M.axle, V(s * C.aFrame[0], C.aFrame[1], C.aFrame[2]), apex, cylZ(0.035, 0.05, 16));
      arbLinks.push(link(0.011, M.blackMetal, V(s * C.arbLink[0], C.arbLink[1], C.arbLink[2]), V(s * C.arbLink[0], 0.005, 0.22)));
    }
  }
  const hoses = (front
    ? [...sides.map(s => [V(s * 0.405, 0.745, ap.z - 0.11), V(s * 0.405, 0.06, -0.085)]), [V(-0.2, 0.86, ap.z - 0.03), V(-0.2, 0.07, 0)]]
    : [[V(-0.06, 0.74, ap.z - 0.18), V(-0.07, 0.05, -0.03)], [V(-0.2, 0.745, ap.z + 0.12), V(-0.2, 0.07, 0)]])
    .map(([chassis, axleEnd]) => ({ mesh: tube(0.0055, M.rubber, 6), chassis, axleEnd }));

  let steering = null;
  if (front) {
    const onAxle = o => { axle.add(o); keep.add(o); o.castShadow = false; return o; };
    const dropArm = solid(p => {
      p(cylZ(0.032, 0.034, 18), M.blackMetal);
      p(new THREE.BoxGeometry(0.032, 0.17, 0.024).translate(0, -0.085, 0), M.blackMetal);
      p(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 14), M.blackMetal, 0, -0.17, 0);
    });
    dropArm.position.set(...C.dropArm);
    inBody(dropArm);
    const sd = damper(M, false, 0.024);
    onAxle(sd.g);
    steering = {
      dropArm, sd,
      trRod: onAxle(new THREE.Mesh(unitTube(0.019, 12), M.blackMetal)),
      trEnds: [onAxle(rodEnd(M)), onAxle(rodEnd(M))],
      dlRod: tube(0.018, M.blackMetal, 12),
      dlEnds: [inBody(rodEnd(M)), inBody(rodEnd(M))],
    };
  }

  const prop = { fa: inBody(ujFlange(M)), sa: inBody(ujShaft(M, true)), fb: inBody(ujFlange(M)), sb: inBody(ujShaft(M, false)),
    tube: tube(0.03, M.axle, 14), from: V(...(front ? RG.transfer.front : RG.transfer.rear)),
    axA: V(0, 0, front ? -1 : 1), axB: V(0, 0, front ? 1 : -1) };
  const qFA = new THREE.Quaternion().setFromUnitVectors(UP, prop.axA), qFB = new THREE.Quaternion().setFromUnitVectors(UP, prop.axB);
  const ujA = new THREE.Vector3(), ujB = new THREE.Vector3(), pdir = new THREE.Vector3(), qBend = new THREE.Quaternion(), qSpin = new THREE.Quaternion();
  const seatN = new THREE.Vector3(), qTilt = new THREE.Quaternion(), qTop = new THREE.Quaternion(), qInv = new THREE.Quaternion();
  let drum = null;
  if (!front) {
    drum = inBody(solid(p => {
      p(latheZ([[0, 0.3], [0.06, 0.3], [0.05, 0.34], [0.085, 0.35], [0.085, 0.425], [0.04, 0.43], [0.055, 0.438], [0.055, 0.45], [0, 0.45]], 24), M.steel);
      for (let k = 0; k < 4; k++) p(new THREE.TorusGeometry(0.086, 0.004, 4, 24), M.steel, 0, 0, 0.36 + k * 0.02);
      for (let k = 0; k < 6; k++) { const a = (k + 0.5) / 6 * Math.PI * 2; p(hex(0.007, 0.008).rotateX(Math.PI / 2), M.zinc, Math.cos(a) * 0.064, Math.sin(a) * 0.064, 0.4315); }
    }));
    drum.position.set(prop.from.x, prop.from.y, 0);
  }
  const sg = front ? -1 : 1;
  const wa = new THREE.Vector3(), wu = new THREE.Vector3(), wf = new THREE.Vector3(), wm = new THREE.Matrix4();
  const tA = new THREE.Vector3(), tB = new THREE.Vector3(), tC = new THREE.Vector3(), tD = new THREE.Vector3();
  let turn = 0, lastSpin = null, lastR = P.tire.radius, lastDroop = null, lastTravel = null;
  const lenAt = (d, y) => tA.copy(d.low).add(tB.set(0, y, ap.z)).distanceTo(d.top);
  const poseKnuckles = (stL, stR) => {
    for (const kn of knuckles) {
      const tn = Math.tan(-(kn.s > 0 ? stR : stL)), ux = kn.u.x, uy = kn.u.y;
      const cb = -tn * uy * uy, rho = Math.hypot(uy, cb);
      const beta = Math.asin(Math.max(-1, Math.min(1, tn * ux * ux / rho))) - Math.atan2(cb, uy);
      kn.k.quaternion.setFromAxisAngle(kn.u, beta);
      kn.k.updateMatrix();
      wa.set(1, 0, 0).applyQuaternion(kn.k.quaternion);
      wu.set(0, 1, 0).addScaledVector(wa, -wa.y).normalize();
      wf.crossVectors(wa, wu);
      kn.w.steer.quaternion.setFromRotationMatrix(wm.makeBasis(wa, wu, wf));
      kn.w.steer.position.copy(kn.k.position).addScaledVector(wa, kn.s * off);
    }
  };
  const clampAt = out => {
    const [kl, kr] = knuckles;
    tA.copy(kl.tr).applyMatrix4(kl.k.matrix);
    tB.copy(kr.tr).applyMatrix4(kr.k.matrix);
    return out.lerpVectors(tA, tB, 0.15).add(SD_CLAMP);
  };
  if (steering) {
    let lo = Infinity;
    for (let d = -1; d <= 1.0001; d += 0.05) { poseKnuckles(d, d); lo = Math.min(lo, clampAt(tC).distanceTo(sdMount)); }
    steering.sd.body = lo - 0.1;
    poseKnuckles(0, 0);
  }

  mergeStatic(axle, o => o.userData.isWheel || keep.has(o));

  const toBody = (p, out) => out.copy(p).applyMatrix4(axle.matrix);
  return {
    axle,
    update(view, v) {
      const a = v.axles[ai], wl = v.wheels[ai * 2], wr = v.wheels[ai * 2 + 1];
      for (const r of rotors) r.r.rotation.x = -(v.wheels[r.i].spin || 0);
      const sp = ((wl.spin || 0) + (wr.spin || 0)) / 2;
      turn = (turn + (sp - (lastSpin ?? sp)) * (v.P?.finalDrive ?? P.finalDrive)) % (Math.PI * 2);
      lastSpin = sp;
      if (drum) drum.rotation.z = turn;
      axle.position.set(0, a.droopY + a.c, ap.z);
      axle.rotation.set(0, 0, a.phi);
      axle.updateMatrix();
      const PP = v.P ?? P, travel = PP.axles[ai].travel;
      if (PP.tire.radius !== lastR) { lastR = PP.tire.radius; setAxis(staticRide(PP)[ai].hubH); }
      if (a.droopY !== lastDroop || travel !== lastTravel) {
        lastDroop = a.droopY; lastTravel = travel;
        for (const d of dampers) d.d.body = lenAt(d, a.droopY + travel) - 0.12;
      }
      const wire = 0.0085 * Math.pow(PP.axles[ai].k / k0, 0.25);
      seatN.set(-Math.sin(a.phi), Math.cos(a.phi), 0);
      for (const s of springs) {
        const h = strut(s.sp.mesh, toBody(s.seat, tA), s.top, false);
        qInv.copy(s.sp.mesh.quaternion).invert();
        qTilt.setFromUnitVectors(UP, tB.copy(seatN).applyQuaternion(qInv));
        qTop.setFromUnitVectors(UP, tB.copy(UP).applyQuaternion(qInv));
        shapeSpring(s.sp, h, wire, qTilt, qTop);
      }
      const ax = PP.axles[ai], dr = Math.min(1.25, Math.max(0.85, Math.pow((ax.bump + ax.rebound) / damp0, 0.35)));
      for (const d of dampers) {
        d.d.tube.scale.x = d.d.tube.scale.z = d.d.seal.scale.x = d.d.seal.scale.z = dr;
        setDamper(d.d, strut(d.d.g, d.top, toBody(d.low, tA), false, d.side));
      }
      for (const l of arbLinks) l.visible = ax.arb > 1;
      const bf = Math.min(1.18, (PP.tire.radius * 0.4357 - 0.003) / 0.168, Math.max(0.9, Math.pow((front ? PP.brakes.front : PP.brakes.rear) / brake0, 0.3)));
      for (const r of rotors) r.r.scale.set(1, bf, bf);
      for (const c of calipers) c.scale.set(1, bf, bf);
      const room = stopMount - (a.droopY + travel - 0.05 + 0.05);
      const free = Math.max(0.04, Math.min(0.085, room)), spacer = Math.max(0, room - 0.085), stopTop = stopMount - spacer;
      for (const b of stops) {
        b.can.visible = spacer > 0.002;
        b.can.position.set(b.x, stopTop, b.z);
        b.can.scale.y = Math.max(spacer, 1e-3);
        const padY = Math.max(toBody(b.padIn, tA).y, toBody(b.padOut, tA).y);
        const len = Math.max(free * 0.3, Math.min(free, stopTop - padY)), k = 1 + 0.15 * (1 - len / free);
        b.rub.position.set(b.x, stopTop - len, b.z);
        b.rub.scale.set(k, len, k);
      }
      for (const l of links) strut(l.mesh, l.chassis, toBody(l.axleEnd, tA));
      if (panhard) {
        const ph = panhard, e = toBody(ph.pe, tA), L = ph.y.subVectors(e, ph.pc).length();
        ph.y.multiplyScalar(1 / L);
        ph.x.copy(FWD).addScaledVector(ph.y, -FWD.dot(ph.y)).normalize();
        ph.z.crossVectors(ph.x, ph.y);
        ph.c.copy(ph.pc).addScaledVector(ph.x, ph.cx).addScaledVector(ph.y, ph.cy + L - ph.L0).addScaledVector(ph.z, ph.cz);
        strut(ph.rod, ph.pc, ph.c);
        strut(ph.crank, ph.c, e);
        ph.elbow.position.copy(ph.c);
      }
      for (const l of hoses) strut(l.mesh, l.chassis, toBody(l.axleEnd, tA));
      toBody(pinion, tB);
      ujA.copy(prop.from).addScaledVector(prop.axA, 0.045);
      ujB.copy(tB).addScaledVector(prop.axB, 0.045);
      pdir.subVectors(ujB, ujA).normalize();
      prop.fa.position.copy(prop.from);
      prop.fa.quaternion.copy(qFA).multiply(qSpin.setFromAxisAngle(UP, sg * turn));
      prop.sa.position.copy(ujA);
      prop.sa.quaternion.copy(qBend.setFromUnitVectors(prop.axA, pdir)).multiply(prop.fa.quaternion);
      prop.fb.position.copy(tB);
      prop.fb.quaternion.copy(qFB).multiply(qSpin.setFromAxisAngle(UP, -sg * turn));
      prop.sb.position.copy(ujB);
      prop.sb.quaternion.copy(qBend.setFromUnitVectors(prop.axB, tC.copy(pdir).negate())).multiply(prop.fb.quaternion);
      strut(prop.tube, tA.copy(ujA).addScaledVector(pdir, 0.06), tD.copy(ujB).addScaledVector(pdir, -0.06));
      if (!steering) return;
      poseKnuckles(wl.steer, wr.steer);
      const st = steering, [kl, kr] = knuckles;
      const trL = tA.copy(kl.tr).applyMatrix4(kl.k.matrix), trR = tB.copy(kr.tr).applyMatrix4(kr.k.matrix);
      strut(st.trRod, trL, trR);
      strut(st.trEnds[0], trL, trR, false);
      strut(st.trEnds[1], trR, trL, false);
      tC.lerpVectors(trL, trR, 0.15).add(SD_CLAMP);
      setDamper(st.sd, strut(st.sd.g, sdMount, tC, false, Y_FWD));
      const sr = v.wheels[ai * 2 + 1].steer;
      st.dropArm.rotation.z = Math.asin(Math.max(-1, Math.min(1, 0.59 * Math.sin(sr))));
      st.dropArm.updateMatrix();
      const ball = tC.set(0, -0.17, 0).applyMatrix4(st.dropArm.matrix);
      const dl = toBody(tD.copy(kr.dl).applyMatrix4(kr.k.matrix), tD);
      strut(st.dlRod, ball, dl);
      strut(st.dlEnds[0], ball, dl, false);
      strut(st.dlEnds[1], dl, ball, false);
    },
  };
}

const SD_CLAMP = new THREE.Vector3(0, -0.032, 0.022);
const Y_FWD = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, -1);
