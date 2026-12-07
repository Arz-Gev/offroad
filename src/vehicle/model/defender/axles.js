import * as THREE from 'three';
import { bar, pipe, extrudeProfile, extrudeShape, mergeStatic } from '../geom.js';
import { staticRide } from '../../tuning.js';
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

function springGeometry(R, wire, turns, h) {
  const n = Math.round(turns * 30), pts = [], f = 0.9 / turns;
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = t * turns * Math.PI * 2, u = Math.min(1, Math.max(0, (t - f) / (1 - 2 * f)));
    pts.push(new THREE.Vector3(Math.cos(a) * R, wire + u * (h - 2 * wire), Math.sin(a) * R));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, wire, 7, false).scale(1, 1 / h, 1);
}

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

function damper(M, bodyLen, rodLen, reservoir) {
  const body = solid(p => {
    p(cylX(0.018, 0.045, 12), M.rubber);
    p(cylY(0.02, 0.03, 0.0, 12, 0.03), M.zinc);
    p(cylY(0.03, bodyLen, 0.025, 18), M.zinc);
    p(cylY(0.022, 0.014, 0.025 + bodyLen, 14), M.rubber);
    if (reservoir) {
      p(cylY(0.022, 0.16, 0.035, 16), M.blackMetal, 0.056);
      for (const y of [0.035, 0.19]) p(cylY(0.024, 0.012, y - 0.006, 16), M.zinc, 0.056);
      p(new THREE.BoxGeometry(0.06, 0.03, 0.03), M.zinc, 0.028, 0.06, 0);
    }
  });
  const rod = solid(p => {
    p(cylX(0.018, 0.045, 12), M.rubber);
    p(cylY(0.022, 0.03, 0.0, 12, 0.018), M.zinc);
    p(cylY(0.011, rodLen, 0.02, 12), M.chrome);
    p(cylY(0.02, 0.025, 0.035, 12), M.rubber);
  });
  return { body, rod };
}

const rodEnd = M => solid(p => {
  p(new THREE.SphereGeometry(0.025, 14, 10).scale(1, 0.85, 1), M.axle);
  p(cylY(0.021, 0.09, 0.02, 12), M.axle);
  p(new THREE.BoxGeometry(0.05, 0.026, 0.05), M.zinc, 0, 0.09, 0);
  p(cylX(0.006, 0.065, 6), M.zinc, 0, 0.09, 0.016);
});

const propEnd = (M, slip) => solid(p => {
  p(cylY(0.056, 0.012, 0, 24), M.steel);
  for (let k = 0; k < 4; k++) { const a = (k + 0.5) / 4 * Math.PI * 2; p(hex(0.008, 0.012), M.zinc, Math.cos(a) * 0.043, 0.016, Math.sin(a) * 0.043); }
  for (const s of [-1, 1]) {
    p(new THREE.BoxGeometry(0.016, 0.046, 0.024), M.steel, s * 0.034, 0.034, 0);
    p(new THREE.BoxGeometry(0.024, 0.046, 0.016), M.steel, 0, 0.056, s * 0.034);
  }
  p(cylX(0.011, 0.084, 10), M.zinc, 0, 0.045, 0);
  p(cylZ(0.011, 0.084, 10), M.zinc, 0, 0.045, 0);
  p(cylY(0.036, 0.022, 0.076, 18), M.steel);
  if (slip) {
    p(cylY(0.042, 0.16, 0.098, 20), M.axle);
    p(cylY(0.036, 0.06, 0.258, 16, 0.032), M.rubber);
  }
});

export function defenderAxle(root, mats, P, ai, wheels) {
  const M = mats, ap = P.axles[ai], t2 = P.track / 2, front = ai === 0;
  const C = front ? RG.front : RG.rear, DX = C.diffX, sides = [-1, 1];
  const hubY0 = staticRide(P)[ai].hubY;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  const axle = new THREE.Group();
  axle.position.set(0, ap.droopY, ap.z);
  root.add(axle);
  const keep = new Set();
  const A = (geo, mat, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; axle.add(o); return o; };
  const Ab = o => { axle.add(o); return o; };
  const inBody = (o, cast = false) => { o.castShadow = cast; o.receiveShadow = true; root.add(o); return o; };
  const tube = (r, mat, seg = 10) => inBody(new THREE.Mesh(unitTube(r, seg), mat));

  let pinion, sdMount = null, apex = null;
  if (front) {
    A(latheZ([[0, -0.118], [0.05, -0.115], [0.09, -0.104], [0.12, -0.086], [0.14, -0.06], [0.15, -0.03], [0.152, -0.008], [0.152, 0.008],
      [0.162, 0.008], [0.162, 0.022], [0.128, 0.024], [0.116, 0.05], [0.094, 0.085], [0.07, 0.118], [0.06, 0.13], [0.057, 0.175],
      [0.066, 0.178], [0.066, 0.19], [0.05, 0.192], [0.05, 0.203], [0.074, 0.205], [0.074, 0.218], [0, 0.218]], 32), M.axle, DX, 0, 0);
    for (let k = 0; k < 10; k++) { const a = (k + 0.5) / 10 * Math.PI * 2; A(cylZ(0.008, 0.012, 6), M.zinc, DX + Math.cos(a) * 0.145, Math.sin(a) * 0.145, 0.028); }
    A(hex(0.012, 0.012).rotateX(Math.PI / 2), M.zinc, DX + 0.07, 0.03, -0.112);
    pinion = V(DX, 0, 0.218);
    const g = Ab(band([[-0.135, 0.075], [-0.165, 0.0], [-0.16, -0.1], [-0.11, -0.172], [-0.02, -0.192], [0.08, -0.182], [0.135, -0.15]], 0.008, 0.27, M.steel));
    g.position.x = DX;
    for (const s of sides) {
      Ab(bar([DX + s * 0.12, -0.145, 0.115], [DX + s * 0.2, -0.03, 0.025], 0.011, M.steel, 8));
      Ab(bar([DX + s * 0.12, 0.05, -0.145], [DX + s * 0.19, 0.0, -0.04], 0.01, M.steel, 8));
      for (const [y, z] of [[-0.06, -0.162], [-0.15, -0.118]]) A(cylX(0.009, 0.01, 6), M.zinc, DX + s * 0.138, y, z);
    }
    const FX = 0.49, KX = C.kingpinX;
    for (const s of sides) {
      Ab(bar([DX + s * 0.125, 0, 0], [s * FX, 0, 0], 0.042, M.axle, 18));
      Ab(bar([DX + s * 0.112, 0, 0], [DX + s * 0.15, 0, 0], 0.056, M.axle, 18));
      Ab(bar([s * (FX - 0.014), 0, 0], [s * (FX + 0.004), 0, 0], 0.074, M.axle, 22));
      for (let k = 0; k < 6; k++) { const a = (k + 0.5) / 6 * Math.PI * 2; A(cylX(0.009, 0.012, 6), M.zinc, s * (FX - 0.02), Math.cos(a) * 0.062, Math.sin(a) * 0.062); }
      Ab(bar([s * FX, 0, 0], [s * (KX - 0.075), 0, 0], 0.062, M.axle, 20));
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
    A(new THREE.BoxGeometry(0.08, 0.07, 0.06), M.axle, px, 0.008, -0.06);
    A(cylZ(0.032, 0.06, 14), M.rubber, px, py, pz);
    A(cylZ(0.04, 0.05, 16), M.axle, px, py, pz);
    A(cylZ(0.008, 0.08, 6), M.zinc, px, py, pz);
    A(new THREE.BoxGeometry(0.035, 0.05, 0.075), M.axle, -0.08, -0.01, -0.07);
    A(cylX(0.007, 0.05, 6), M.zinc, -0.08, -0.01, -0.11);
    sdMount = V(-0.08, -0.01, -0.11);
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
      for (const ex of [-0.03, 0.03]) A(new THREE.BoxGeometry(0.008, 0.11, 0.14), M.axle, dx + ex, -0.075, -0.08);
      A(cylX(0.01, 0.08, 6), M.zinc, dx, -0.12, -0.13);
      A(new THREE.BoxGeometry(0.05, 0.05, 0.05), M.rubber, s * 0.28, -0.06, 0.16);
      A(new THREE.BoxGeometry(0.04, 0.05, 0.13), M.axle, s * 0.28, -0.035, 0.095);
      A(new THREE.SphereGeometry(0.017, 12, 8), M.blackMetal, s * RG.rear.arbLink[0], 0.005, 0.22);
    }
    Ab(pipe([[-0.34, 0.005, 0.22], [-0.32, -0.06, 0.16], [0.32, -0.06, 0.16], [0.34, 0.005, 0.22]], 0.017, M.blackMetal, 0.05, 10));
  }
  for (const s of sides) {
    const sx = s * C.springX;
    A(new THREE.CylinderGeometry(0.072, 0.072, 0.012, 24), M.axle, sx, 0.056, 0);
    A(new THREE.CylinderGeometry(0.05, 0.056, 0.016, 20), M.axle, sx, 0.07, 0);
    A(new THREE.BoxGeometry(0.1, 0.022, 0.05), M.axle, sx, 0.042, 0);
    A(new THREE.BoxGeometry(0.07, 0.012, 0.06), M.axle, s * C.bumpX, 0.048, front ? -0.035 : 0);
  }
  A(new THREE.CylinderGeometry(0.007, 0.007, 0.03, 8), M.zinc, -0.2, 0.055, 0);

  const rotors = [];
  for (const w of wheels) {
    w.steer.position.set(w.side * t2, 0, 0);
    w.steer.userData.isWheel = true;
    axle.add(w.steer);
    const r = rotor(M, w.side);
    w.steer.add(r);
    rotors.push({ r, i: ai * 2 + (w.side > 0 ? 1 : 0) });
    if (!front) w.steer.add(caliper(M, w.side));
  }
  const knuckles = [], KX = C.kingpinX, off = t2 - KX;
  const kLen = Math.hypot(off, hubY0), sinK = off / kLen, cosK = hubY0 / kLen;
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
        p(onPin(new THREE.CylinderGeometry(0.034, 0.034, 0.03, 16), t * 0.1), M.axle);
        p(onPin(new THREE.BoxGeometry(0.07, 0.008, 0.07), t * 0.117), M.axle);
        for (const [bx, bz] of [[-0.024, -0.024], [0.024, -0.024], [-0.024, 0.024], [0.024, 0.024]]) p(onPin(hex(0.006, 0.008).translate(bx, 0, bz), t * 0.124), M.zinc);
      }
      g.add(pipe([[-s * 0.046, 0.108, -0.028], [-s * 0.045, 0.085, -0.1], [-s * 0.035, 0.012, -0.17]], 0.016, M.axle, 0.04, 8));
      p(new THREE.CylinderGeometry(0.024, 0.024, 0.03, 14), M.axle, -s * 0.035, 0, -0.18);
      p(cylY(0.009, 0.03, -0.039, 10, 0.016), M.rubber, -s * 0.035, 0, -0.18);
      p(hex(0.013, 0.012), M.zinc, -s * 0.035, 0.021, -0.18);
      if (s > 0) {
        p(cylY(0.016, 0.022, 0.098, 10, 0.009), M.rubber, -0.045, 0, -0.1);
        p(hex(0.012, 0.012), M.zinc, -0.045, 0.066, -0.1);
      }
    });
    const cal = caliper(M, s);
    cal.position.x = s * off;
    k.add(cal);
    k.position.set(s * KX, 0, 0);
    axle.add(k);
    keep.add(k);
    knuckles.push({ k, s, u, w: wheels.find(w => w.side === s), tr: V(-s * 0.035, -0.045, -0.18), dl: s > 0 ? V(-0.045, 0.13, -0.1) : null });
  }

  const springs = [], dampers = [];
  for (const s of sides) {
    const sx = s * C.springX, seat = V(sx, 0.062, 0), top = V(sx, C.springTop, ap.z);
    const h0 = C.springTop - (hubY0 + 0.062);
    springs.push({ mesh: inBody(new THREE.Mesh(springGeometry(0.068, 0.0085, 7, h0), M.spring)), seat, top });
    const d = front ? damper(M, 0.29, 0.34, false) : damper(M, 0.27, 0.32, true);
    inBody(d.body); inBody(d.rod);
    dampers.push(front
      ? { ...d, low: V(sx, 0.062, 0), top: V(sx, C.shockTop, ap.z), side: V(-s, 0, 0) }
      : { ...d, low: V(s * C.shockX, -0.12, -0.13), top: V(s * C.shockTop[0], C.shockTop[1], C.shockTop[2]), side: V(-s, 0, -1).normalize() });
  }

  const links = [];
  const link = (r, mat, chassis, axleEnd, eye = null) => {
    links.push({ mesh: tube(r, mat, 12), chassis, axleEnd });
    if (eye) inBody(new THREE.Mesh(eye, M.axle)).position.copy(chassis);
  };
  if (front) {
    for (const s of sides) link(0.033, M.axle, V(s * C.armPivot[0], C.armPivot[1], C.armPivot[2]), V(s * C.armX, -0.01, 0.2), cylX(0.04, 0.056, 16));
    link(0.025, M.axle, V(...C.panhard), V(...C.panhardAxle), cylZ(0.04, 0.05, 16));
  } else {
    for (const s of sides) {
      link(0.028, M.axle, V(s * C.linkPivot[0], C.linkPivot[1], C.linkPivot[2]), V(s * C.linkX, -0.095, 0), cylX(0.037, 0.056, 16));
      link(0.024, M.axle, V(s * C.aFrame[0], C.aFrame[1], C.aFrame[2]), apex, cylZ(0.035, 0.05, 16));
      link(0.011, M.blackMetal, V(s * C.arbLink[0], C.arbLink[1], C.arbLink[2]), V(s * C.arbLink[0], 0.005, 0.22));
    }
  }
  const hoses = (front
    ? [...sides.map(s => [V(s * 0.38, 0.745, ap.z - 0.06), V(s * 0.42, 0.06, -0.02)]), [V(-0.26, 0.86, ap.z + 0.06), V(-0.2, 0.07, 0)]]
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
    const sd = damper(M, 0.2, 0.22, false);
    steering = {
      dropArm,
      trRod: onAxle(new THREE.Mesh(unitTube(0.019, 12), M.blackMetal)),
      trEnds: [onAxle(rodEnd(M)), onAxle(rodEnd(M))],
      sdBody: onAxle(sd.body), sdRod: onAxle(sd.rod),
      dlRod: tube(0.018, M.blackMetal, 12),
      dlEnds: [inBody(rodEnd(M)), inBody(rodEnd(M))],
    };
  }

  const prop = { a: inBody(propEnd(M, true)), b: inBody(propEnd(M, false)), tube: tube(0.03, M.axle, 14),
    from: V(...(front ? RG.transfer.front : RG.transfer.rear)) };
  let drum = null;
  if (!front) {
    drum = inBody(solid(p => {
      p(latheZ([[0, 0.3], [0.06, 0.3], [0.05, 0.34], [0.085, 0.35], [0.085, 0.425], [0.04, 0.43], [0.055, 0.438], [0.055, 0.45], [0, 0.45]], 24), M.steel);
      for (let k = 0; k < 4; k++) p(new THREE.TorusGeometry(0.086, 0.004, 4, 24), M.steel, 0, 0, 0.36 + k * 0.02);
      for (let k = 0; k < 6; k++) { const a = (k + 0.5) / 6 * Math.PI * 2; p(hex(0.007, 0.008).rotateX(Math.PI / 2), M.zinc, Math.cos(a) * 0.064, Math.sin(a) * 0.064, 0.4315); }
    }));
    drum.position.set(prop.from.x, prop.from.y, 0);
  }
  const sg = front ? -1 : 1, qs = new THREE.Quaternion();
  const wa = new THREE.Vector3(), wu = new THREE.Vector3(), wf = new THREE.Vector3(), wm = new THREE.Matrix4();
  let turn = 0, lastSpin = null;

  mergeStatic(axle, o => o.userData.isWheel || keep.has(o));

  const toBody = (p, out) => out.copy(p).applyMatrix4(axle.matrix);
  const tA = new THREE.Vector3(), tB = new THREE.Vector3(), tC = new THREE.Vector3(), tD = new THREE.Vector3();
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
      for (const s of springs) strut(s.mesh, toBody(s.seat, tA), s.top);
      for (const d of dampers) {
        toBody(d.low, tA);
        strut(d.body, d.top, tA, false, d.side);
        strut(d.rod, tA, d.top, false, d.side);
      }
      for (const l of links) strut(l.mesh, l.chassis, toBody(l.axleEnd, tA));
      for (const l of hoses) strut(l.mesh, l.chassis, toBody(l.axleEnd, tA));
      toBody(pinion, tB);
      strut(prop.a, prop.from, tB, false);
      prop.a.quaternion.multiply(qs.setFromAxisAngle(UP, sg * turn));
      strut(prop.b, tB, prop.from, false);
      prop.b.quaternion.multiply(qs.setFromAxisAngle(UP, -sg * turn));
      tC.subVectors(tB, prop.from).normalize();
      strut(prop.tube, tA.copy(prop.from).addScaledVector(tC, 0.09), tD.copy(tB).addScaledVector(tC, -0.09));
      if (!steering) return;
      for (const kn of knuckles) {
        const tn = Math.tan(-v.wheels[ai * 2 + (kn.s > 0 ? 1 : 0)].steer), ux = kn.u.x, uy = kn.u.y;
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
      const st = steering, [kl, kr] = knuckles;
      const trL = tA.copy(kl.tr).applyMatrix4(kl.k.matrix), trR = tB.copy(kr.tr).applyMatrix4(kr.k.matrix);
      strut(st.trRod, trL, trR);
      strut(st.trEnds[0], trL, trR, false);
      strut(st.trEnds[1], trR, trL, false);
      tC.lerpVectors(trL, trR, 0.15).add(SD_CLAMP);
      strut(st.sdBody, sdMount, tC, false, Y_FWD);
      strut(st.sdRod, tC, sdMount, false, Y_FWD);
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

const SD_CLAMP = new THREE.Vector3(0, 0.02, 0.03);
const Y_FWD = new THREE.Vector3(0, 1, 0);
