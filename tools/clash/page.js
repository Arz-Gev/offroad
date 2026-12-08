import * as THREE from 'three';
import { weld, components, boundaryMask, holeSize, buildBVH, refit, transformTris, pairTest, newRes, signedDist, makeSamples, sampleGrid, depthInto, signedVolume } from './geo.js';

Error.stackTraceLimit = 80;
const srcOf = new WeakMap(), cloneSrc = new WeakMap(), meshSrc = new WeakMap(), pend = new Map();
let tagging = false;
const FRAME = /at (?:(.*?) \()?(?:https?:\/\/[^/]+)?(\/src\/[^?:)]+)(?:\?[^:)]*)?:(\d+):(\d+)\)?/;
const stackFrames = () => {
  const out = [];
  for (const l of new Error().stack.split('\n')) {
    const m = FRAME.exec(l);
    if (m) out.push({ fn: m[1] || '', file: m[2], line: +m[3] });
  }
  return out;
};
const vkey = (a, i) => a.getX(i) + ',' + a.getY(i) + ',' + a.getZ(i);
const BG = THREE.BufferGeometry.prototype, clone0 = BG.clone, nonIdx0 = BG.toNonIndexed, apply0 = BG.applyMatrix4, add0 = THREE.Object3D.prototype.add;
const keepSrc = (src, g) => { if (tagging) { cloneSrc.set(g, src); if (srcOf.has(src)) srcOf.set(g, srcOf.get(src)); } return g; };
BG.clone = function () { return keepSrc(this, clone0.call(this)); };
BG.toNonIndexed = function () { return keepSrc(this, nonIdx0.call(this)); };
BG.applyMatrix4 = function (m) {
  const r = apply0.call(this, m), s = tagging && cloneSrc.get(this), pos = this.attributes.position;
  if (s && pos && pos.count) {
    const k = vkey(pos, 0);
    if (!pend.has(k)) pend.set(k, []);
    pend.get(k).push({ geo: this, src: s });
  }
  return r;
};
function resolveMerged(g) {
  const pos = g.attributes.position, N = pos.count, ranges = [];
  let k = 0;
  while (k < N) {
    const list = pend.get(vkey(pos, k));
    let hit = null;
    if (list) for (let i = 0; i < list.length; i++) {
      const p2 = list[i].geo.attributes.position;
      if (!p2) continue;
      const n = p2.count;
      if (k + n > N || vkey(p2, 0) !== vkey(pos, k) || vkey(p2, n - 1) !== vkey(pos, k + n - 1)) continue;
      hit = list[i]; list.splice(i, 1); break;
    }
    const n = hit ? hit.geo.attributes.position.count : 3;
    ranges.push({ start: k, count: n, src: hit ? hit.src : null });
    k += n;
  }
  return ranges;
}
THREE.Object3D.prototype.add = function (...objs) {
  if (tagging) for (const o of objs) if (o && o.isMesh && o.geometry && !meshSrc.has(o)) {
    const fr = stackFrames(), merged = fr.some(f => f.fn === 'mergeStatic');
    if (!merged) meshSrc.set(o, fr);
    if (!srcOf.has(o.geometry)) srcOf.set(o.geometry, merged ? { ranges: resolveMerged(o.geometry) } : { frames: fr });
  }
  return add0.apply(this, objs);
};
function srcAt(info, vi) {
  for (let d = 0; d < 30 && info; d++) {
    if (info.frames) return info.frames;
    const R = info.ranges;
    let lo = 0, hi = R.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (R[mid].start <= vi) lo = mid; else hi = mid - 1; }
    const r = R[lo];
    if (!r || !r.src) return null;
    vi -= r.start;
    info = srcOf.get(r.src);
  }
  return null;
}

const q = new URLSearchParams(location.search), car = q.get('car') || 'defender';
const W = +(q.get('w') || 1280), H = +(q.get('h') || 800);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8d97a0);
scene.add(new THREE.HemisphereLight(0xe8eeff, 0xb8ad98, 2.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(5, 9, -4); scene.add(sun);
const fill = new THREE.DirectionalLight(0xffffff, 1.8); fill.position.set(-4, -6, 3); scene.add(fill);
const fill2 = new THREE.DirectionalLight(0xffffff, 1.4); fill2.position.set(3, -5, -6); scene.add(fill2);
const camera = new THREE.PerspectiveCamera(40, W / H, 0.02, 50);

const { buildModel } = await import('/src/vehicle/model/index.js');
const { carDef } = await import('/src/cars/index.js');
const { paramsFromDef } = await import('/src/vehicle/carParams.js');
const { useCar, applySetup, STOCK, RANGES, staticRide, clone } = await import('/src/vehicle/tuning.js');
const { ackermann, steerRefLength } = await import('/src/vehicle/suspension.js');
const { VehicleView } = await import('/src/vehicle/vehicleView.js');
const { tyreRoom } = await import('/src/vehicle/tyreRoom.js');
const { framePen } = await import('/src/vehicle/gear.js');

const DEG = Math.PI / 180;
const def = carDef(car);
useCar(car);
const setup = clone(STOCK);
const P = applySetup(paramsFromDef(def), setup);
tagging = true;
const model = await buildModel(def);
tagging = false;
pend.clear();
scene.add(model.root);
const nA = P.axles.length;
const axles = P.axles.map((p, i) => ({ p, i, droopY: p.droopY, c: 0.1, phi: 0, ind: p.type === 'independent' }));
const v = {
  P, R: P.tire.radius, steerAngle: 0, speed: 0, ctl: { brake: 0, throttle: 0 },
  drivetrain: { rpm: 800, running: true, mode: 'auto', selector: 'D', manualGear: 1, range: 'high' },
  axles, turret: { yaw: 0, pitch: 0, recoil: 0 },
  wheels: Array.from({ length: 2 * nA }, (_, i) => ({ i, axle: axles[i >> 1], side: i % 2 ? 1 : -1, steer: 0, spin: 0, contact: true, pen: 0.03,
    c: 0.1, out: 0, camber: 0, nLocal: new THREE.Vector3(0, 1, 0), rayPen: null })),
};
const vview = new VehicleView(model, v);
const env = { night: false, darkness: 0, shadows: false };
const L0 = steerRefLength(P);
const droop0 = P.axles.map(a => a.droopY), travel0 = P.axles.map(a => a.travel), ride0 = staticRide(P).map(r => r.c);
const lock0 = P.steer.maxAngle, COMP = 0.06;
const LIFT = RANGES['suspension.lift'][1], TRAVEL = RANGES['suspension.travel'];
const lockMax = Math.max(lock0, RANGES['steering.lock'][1] * DEG);
const steerMax = lockMax + COMP;
const SZ = RANGES['tyres.size'], WD = RANGES['tyres.width'];
const TYRES = [[setup.tyres.size, setup.tyres.width], [SZ[0], WD[0]], [SZ[0], WD[1]], [SZ[1], WD[0]], [SZ[1], WD[1]]];
const CORNER = i => (nA === 2 ? ['F', 'R'][i >> 1] : String((i >> 1) + 1)) + (i % 2 ? 'R' : 'L');
const AXN = i => (nA === 2 ? ['front', 'rear'][i] : 'axle ' + (i + 1));
let curTy = 0;

function applyPose(p) {
  if (p.ty !== curTy) {
    setup.tyres.size = TYRES[p.ty][0]; setup.tyres.width = TYRES[p.ty][1];
    applySetup(P, setup);
    v.R = P.tire.radius; curTy = p.ty;
  }
  const st = nA > 0 ? ackermann(P, 0, p.st, L0) : [0, 0];
  for (let i = 0; i < nA; i++) {
    const a = axles[i], ap = P.axles[i], [hL, hR] = p.h[i], s2 = ap.springTrack / 2;
    a.droopY = droop0[i];
    a.c = (hL + hR) / 2;
    a.phi = Math.asin(Math.max(-1, Math.min(1, (hR - hL) / (2 * s2))));
    for (const w of [v.wheels[2 * i], v.wheels[2 * i + 1]]) {
      const sa = ap.steered ? ackermann(P, i, p.st, L0)[w.side < 0 ? 0 : 1] : 0;
      w.steer = sa + Math.sign(ap.z) * -(ap.rollSteer || 0) * a.phi;
      w.c = a.c + w.side * P.track / 2 * Math.sin(a.phi);
      w.spin = p.spin + w.i * 1.37;
    }
  }
  v.steerAngle = 0;
  vview.update(new THREE.Vector3(), new THREE.Quaternion(), 0, env);
  return st;
}

const restPose = (spin = 0) => ({ st: 0, h: ride0.map(c => [c, c]), spin, ty: 0 });
applyPose(restPose());
model.root.updateMatrixWorld(true);

const visibleChain = o => { for (let c = o; c; c = c.parent) if (!c.visible) return false; return true; };
const meshes = [];
model.root.traverse(o => { if (o.isMesh && !o.isBatchedMesh && !o.isInstancedMesh && visibleChain(o)) meshes.push(o); });
const matName = new Map(Object.entries(model.mats).map(([k, m]) => [m, k]));
const nameOfMat = m => matName.get(m) || (m.userData?.uniforms?.uProf ? 'tyre' : m.name || m.type);

const kitAxles = model.kits.filter(k => k.axle).map(k => k.axle);
const axleIndexOf = o => { const z = o.position.z; let best = 0; P.axles.forEach((a, i) => { if (Math.abs(a.z - z) < Math.abs(P.axles[best].z - z)) best = i; }); return best; };

const EXTREME = [a => [a.travel, a.travel], () => [0, 0], a => [0, a.travel], a => [a.travel, 0]];
const K = 6 + EXTREME.length, mats = meshes.map(() => []);
for (let k = 0; k < K; k++) {
  const r = (j) => ((k + 1) * 0.6180339887 * (j + 1.3)) % 1;
  const h = k < 6 ? P.axles.map((_, i) => [r(1 + i) * 0.2 - 0.02, r(3 + i) * 0.2]) : P.axles.map(a => EXTREME[k - 6](a));
  applyPose({ st: (r(0) * 2 - 1) * lock0, h, spin: r(5) * 6, ty: 0 });
  model.root.updateMatrixWorld(true);
  meshes.forEach((m, i) => mats[i].push(m.matrixWorld.clone()));
}
const closeM = (a, b, tol = 2e-5) => { for (let i = 0; i < 16; i++) if (Math.abs(a.elements[i] - b.elements[i]) > tol) return false; return true; };
const isStatic = i => !meshes[i].userData.dynamic && mats[i].every(m => closeM(m, mats[i][0]));
const groups = [];
const meshGid = meshes.map((m, i) => {
  if (isStatic(i)) {
    let g = groups.find(g => g.static);
    if (!g) { g = { id: groups.length, static: true, rep: i, members: [] }; groups.push(g); }
    g.members.push(i); return g.id;
  }
  const inv = new THREE.Matrix4(), rel = new THREE.Matrix4(), rel0 = new THREE.Matrix4();
  for (const g of groups) {
    if (g.static) continue;
    let ok = true;
    for (let k = 0; k < K && ok; k++) {
      inv.copy(mats[g.rep][k]).invert();
      rel.multiplyMatrices(inv, mats[i][k]);
      if (k === 0) rel0.copy(rel); else ok = closeM(rel, rel0, 1e-4);
    }
    if (ok) { g.members.push(i); return g.id; }
  }
  const g = { id: groups.length, static: false, rep: i, members: [i] };
  groups.push(g);
  return g.id;
});
applyPose(restPose());
model.root.updateMatrixWorld(true);
const axleBodyGid = kitAxles.map(ax => {
  const cnt = new Map();
  meshes.forEach((m, i) => { if (m.parent === ax) cnt.set(meshGid[i], (cnt.get(meshGid[i]) || 0) + 1); });
  let b = -1, bc = 0;
  for (const [g, c] of cnt) if (c > bc) { b = g; bc = c; }
  return b;
});
function meshLabel(m, mi) {
  const gid = meshGid[mi];
  if (groups[gid].static) return { label: 'body', axle: -1, scaled: false };
  for (let o = m; o; o = o.parent) {
    const wi = model.wheels.findIndex(w => w.spin === o);
    if (wi >= 0) return { label: CORNER(wi) + ' wheel', axle: wi >> 1, scaled: true };
    const si = model.wheels.findIndex(w => w.steer === o);
    if (si >= 0) return { label: CORNER(si) + ' hub', axle: si >> 1, scaled: false };
    const ki = kitAxles.indexOf(o);
    if (ki >= 0) { const ax = axleIndexOf(o); return { label: AXN(ax) + (gid === axleBodyGid[ki] ? ' axle' : ' steering'), axle: ax, scaled: false }; }
  }
  const c = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3());
  let ax = 0;
  P.axles.forEach((a, i) => { if (Math.abs(a.z - c.z) < Math.abs(P.axles[ax].z - c.z)) ax = i; });
  return { label: AXN(ax) + ' linkage', axle: ax, scaled: false };
}

const comps = [], chainKeys = new Map();
const chainOf = fr => {
  if (!fr || !fr.length) return { key: '?', frames: [] };
  const key = fr.map(f => f.file.split('/').pop() + ':' + f.line).join('<');
  if (!chainKeys.has(key)) chainKeys.set(key, { key, frames: fr.map(f => ({ fn: f.fn, file: f.file, line: f.line })) });
  return chainKeys.get(key);
};
const meshTriComp = new Map();
const _c = new THREE.Vector3();
meshes.forEach((mesh, mi) => {
  const g = mesh.geometry, pos = g.attributes.position, idx = g.index;
  const n = ((idx ? idx.count : pos.count) / 3) | 0;
  if (!n) return;
  const tl = new Float32Array(9 * n);
  for (let t = 0; t < n; t++) for (let c = 0; c < 3; c++) {
    const vi = idx ? idx.getX(3 * t + c) : 3 * t + c;
    tl[9 * t + 3 * c] = pos.getX(vi); tl[9 * t + 3 * c + 1] = pos.getY(vi); tl[9 * t + 3 * c + 2] = pos.getZ(vi);
  }
  const gi = srcOf.get(g), info = gi?.ranges ? gi : meshSrc.has(mesh) ? { frames: meshSrc.get(mesh) } : gi;
  const { vid, nv } = weld(tl, n);
  const { comp, count } = components(vid, n, nv);
  const lists = Array.from({ length: count }, () => []);
  for (let t = 0; t < n; t++) lists[comp[t]].push(t);
  const triComp = new Int32Array(n);
  const grp = groups[meshGid[mi]], lab = meshLabel(mesh, mi);
  const mname = nameOfMat(mesh.material);
  for (const tris of lists) {
    const m = tris.length, ctl = new Float32Array(9 * m), cvid = new Int32Array(3 * m), orig = new Int32Array(m);
    const votes = new Map();
    tris.forEach((t, i) => {
      for (let k = 0; k < 9; k++) ctl[9 * i + k] = tl[9 * t + k];
      for (let k = 0; k < 3; k++) cvid[3 * i + k] = vid[3 * t + k];
      orig[i] = t;
      const fr = info ? srcAt(info, idx ? 3 * t : 3 * t) : null;
      votes.set(fr, (votes.get(fr) || 0) + 1);
    });
    let fr = null, bestV = -1;
    for (const [k2, c] of votes) if (c > bestV || (c === bestV && k2 && !fr)) { fr = k2; bestV = c; }
    const bvh = buildBVH(ctl, m);
    const ptl = new Float32Array(9 * m), pvid = new Int32Array(3 * m), porig = new Int32Array(m);
    for (let i = 0; i < m; i++) {
      const s = bvh.idx[i];
      for (let k = 0; k < 9; k++) ptl[9 * i + k] = ctl[9 * s + k];
      for (let k = 0; k < 3; k++) pvid[3 * i + k] = cvid[3 * s + k];
      porig[i] = orig[s];
    }
    const { mask, open } = boundaryMask(pvid, m, nv);
    const vol = signedVolume(ptl, m), hole = open ? holeSize(pvid, ptl, mask, m) : 0;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < 9 * m; i += 3) {
      const x = ptl[i], y = ptl[i + 1], z = ptl[i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const C = {
      id: comps.length, mesh, mi, m, tl: ptl, tw: new Float32Array(9 * m), vid: pvid, orig: porig, bvh, bmask: mask, open,
      orient: vol >= 0 ? 1 : -1, vol: Math.abs(vol), gid: grp.id, label: lab.label, axle: lab.axle, mat: mname, chain: chainOf(fr),
      lc: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], le: [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2],
      solid: Math.abs(vol) > 1e-12 && (hole < 0.3 * Math.max(x1 - x0, y1 - y0, z1 - z0) || mname === 'tyre'), hole,
      wlo: new Float64Array(3), whi: new Float64Array(3), pid: -1, static: grp.static, scaled: lab.scaled, sTri: null,
    };
    for (let i = 0; i < m; i++) triComp[porig[i]] = C.id;
    comps.push(C);
  }
  meshTriComp.set(mesh, triComp);
});

let poseId = 0;
function compAABB(C) {
  const e = C.mesh.matrixWorld.elements, [cx, cy, cz] = C.lc, [ex, ey, ez] = C.le;
  const wx = e[0] * cx + e[4] * cy + e[8] * cz + e[12], wy = e[1] * cx + e[5] * cy + e[9] * cz + e[13], wz = e[2] * cx + e[6] * cy + e[10] * cz + e[14];
  const hx = Math.abs(e[0]) * ex + Math.abs(e[4]) * ey + Math.abs(e[8]) * ez;
  const hy = Math.abs(e[1]) * ex + Math.abs(e[5]) * ey + Math.abs(e[9]) * ez;
  const hz = Math.abs(e[2]) * ex + Math.abs(e[6]) * ey + Math.abs(e[10]) * ez;
  C.wlo[0] = wx - hx; C.wlo[1] = wy - hy; C.wlo[2] = wz - hz; C.whi[0] = wx + hx; C.whi[1] = wy + hy; C.whi[2] = wz + hz;
}
function ensureWorld(C) {
  if (C.pid === poseId || (C.static && C.pid >= 0)) return;
  if (C.mesh.userData.dynamic) {
    const g = C.mesh.geometry, pos = g.attributes.position, idx = g.index;
    for (let i = 0; i < C.m; i++) for (let c = 0; c < 3; c++) {
      const vi = idx ? idx.getX(3 * C.orig[i] + c) : 3 * C.orig[i] + c, o = 9 * i + 3 * c;
      C.tl[o] = pos.getX(vi); C.tl[o + 1] = pos.getY(vi); C.tl[o + 2] = pos.getZ(vi);
    }
    const lo = C.lc.map((c, j) => c - C.le[j]), hi = C.lc.map((c, j) => c + C.le[j]);
    for (let i = 0; i < 9 * C.m; i += 3) for (let j = 0; j < 3; j++) { const x = C.tl[i + j]; if (x < lo[j]) lo[j] = x; if (x > hi[j]) hi[j] = x; }
    C.lc = lo.map((l, j) => (l + hi[j]) / 2); C.le = lo.map((l, j) => (hi[j] - l) / 2);
    C.sTri = null;
  }
  transformTris(C.tl, C.tw, C.mesh.matrixWorld.elements);
  refit(C.bvh, C.tw);
  C.pid = C.static ? 1e9 : poseId;
  const wb = C.bvh.wb;
  for (let k = 0; k < 3; k++) { C.wlo[k] = wb[k]; C.whi[k] = wb[3 + k]; }
}
for (const C of comps) {
  ensureWorld(C);
  C.center = [(C.wlo[0] + C.whi[0]) / 2, (C.wlo[1] + C.whi[1]) / 2, (C.wlo[2] + C.whi[2]) / 2];
  const side = /^(F|R|\d)[LR] /.test(C.label) ? '' : C.center[0] < -0.04 ? 'L' : C.center[0] > 0.04 ? 'R' : 'C';
  C.side = side;
  C.key = `${C.label}|${side}|${C.mat}|${C.chain.key}`;
}
const labelComps = new Map();
for (const C of comps) { if (!labelComps.has(C.key)) labelComps.set(C.key, []); labelComps.get(C.key).push(C); }

const moving = comps.filter(C => !C.static);
let SPACING = 0.004, SAMPLE_CAP = 30000, PAD = 0.03, FULL_CAP = 800, FULL_PAD = 0.06;
const overlap = (a, b, m = 0) => a.wlo[0] <= b.whi[0] + m && b.wlo[0] <= a.whi[0] + m && a.wlo[1] <= b.whi[1] + m && b.wlo[1] <= a.whi[1] + m && a.wlo[2] <= b.whi[2] + m && b.wlo[2] <= a.whi[2] + m;
const inside = (a, b) => a.wlo[0] >= b.wlo[0] && a.whi[0] <= b.whi[0] && a.wlo[1] >= b.wlo[1] && a.whi[1] <= b.whi[1] && a.wlo[2] >= b.wlo[2] && a.whi[2] <= b.whi[2];

const CELL = 0.12;
let staticHash = null, staticCand = [];
const hkey = (x, y, z) => (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);
function hashInsert(map, C) {
  const x0 = Math.floor(C.wlo[0] / CELL), x1 = Math.floor(C.whi[0] / CELL), y0 = Math.floor(C.wlo[1] / CELL), y1 = Math.floor(C.whi[1] / CELL), z0 = Math.floor(C.wlo[2] / CELL), z1 = Math.floor(C.whi[2] / CELL);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
    const k = hkey(x, y, z);
    let l = map.get(k);
    if (!l) map.set(k, l = []);
    l.push(C);
  }
}
let stamp = 0;
function staticNear(C, out) {
  stamp++;
  const x0 = Math.floor(C.wlo[0] / CELL), x1 = Math.floor(C.whi[0] / CELL), y0 = Math.floor(C.wlo[1] / CELL), y1 = Math.floor(C.whi[1] / CELL), z0 = Math.floor(C.wlo[2] / CELL), z1 = Math.floor(C.whi[2] / CELL);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
    const l = staticHash.get(hkey(x, y, z));
    if (l) for (const S of l) if (S.stamp !== stamp) { S.stamp = stamp; if (overlap(C, S)) out.push(S); }
  }
}

function poseNeeds(p, ax) {
  const out = { ax };
  if (ax < 0) { out.lift = 0; out.travel = 0; out.dist = (p.ty ? 1 : 0); out.stock = p.ty === 0; return out; }
  const [hL, hR] = p.h[ax], lift = Math.max(0, -Math.min(hL, hR)), travel = Math.max(hL, hR) + lift;
  const T0 = travel0[ax], steered = P.axles[ax].steered, as = Math.abs(p.st);
  out.lift = lift; out.travel = travel; out.lock = steered ? as : 0;
  out.dist = lift / LIFT + Math.max(0, travel - T0) / Math.max(1e-6, TRAVEL[1] - T0) + (steered ? Math.max(0, as - lock0) / (steerMax - lock0) : 0) + (p.ty ? 1 : 0);
  out.stockSusp = lift < 1e-9 && travel <= T0 + 1e-9 && p.ty === 0;
  out.stock = out.stockSusp && (!steered || as <= lock0 + 1e-9);
  out.stockComp = lift < 1e-9 && travel <= T0 + 1e-9 && (!steered || as <= lock0 + COMP + 1e-9) && p.ty === 0;
  return out;
}

const resA = { depth: 0 }, resB = { depth: 0 }, _inv = new THREE.Matrix4();
function intersect(a, b) {
  ensureWorld(a); ensureWorld(b);
  if (!overlap(a, b)) return null;
  const t0 = performance.now();
  const r = pairTest(a, b, newRes());
  stats.tPair += performance.now() - t0;
  r.contained = 0;
  if (r.n === 0) {
    if (inside(a, b) && b.solid && signedDist(b, a.tw[0], a.tw[1], a.tw[2]) < -1e-4) r.contained = 1;
    else if (inside(b, a) && a.solid && signedDist(a, b.tw[0], b.tw[1], b.tw[2]) < -1e-4) r.contained = 2;
    if (!r.contained) return null;
    const s = r.contained === 1 ? a : b;
    for (let k = 0; k < 3; k++) { r.lo[k] = s.wlo[k]; r.hi[k] = s.whi[k]; }
  }
  r.ext = r.n ? Math.hypot(r.hi[0] - r.lo[0], r.hi[1] - r.lo[1], r.hi[2] - r.lo[2]) : 0;
  return r;
}
function prepSamples(C) {
  if (C.sTri) return;
  makeSamples(C, SPACING, SAMPLE_CAP);
  sampleGrid(C);
}
function depthOf(a, b, r, cap, pad = PAD) {
  prepSamples(a); prepSamples(b);
  const lo = r.lo.map(x => x - pad), hi = r.hi.map(x => x + pad);
  const t0 = performance.now();
  const dA = b.solid ? depthInto(a, b, lo, hi, cap, resA, _inv.copy(a.mesh.matrixWorld).invert().elements) : 0;
  const dB = a.solid ? depthInto(b, a, lo, hi, cap, resB, _inv.copy(b.mesh.matrixWorld).invert().elements) : 0;
  stats.tDepth += performance.now() - t0; stats.nDepth++;
  const deep = dA >= dB ? resA : resB, depth = Math.max(dA, dB);
  const cn = Math.max(1, 2 * r.n);
  return {
    depth, n: r.n, contained: r.contained, ext: r.ext,
    at: depth > 0 ? [deep.x, deep.y, deep.z] : r.n ? [r.sx / cn, r.sy / cn, r.sz / cn] : [(r.lo[0] + r.hi[0]) / 2, (r.lo[1] + r.hi[1]) / 2, (r.lo[2] + r.hi[2]) / 2],
  };
}
function testPair(a, b, cap, pad) {
  const r = intersect(a, b);
  return r && depthOf(a, b, r, cap, pad);
}

function setPose(p) { applyPose(p); poseId++; for (const C of moving) compAABB(C); }

function candidatePairs(wheelOnly) {
  const out = [], near = [];
  for (const C of moving) {
    if (wheelOnly && !C.scaled) continue;
    near.length = 0;
    staticNear(C, near);
    for (const S of near) out.push(C, S);
  }
  const ms = moving.slice().sort((a, b) => a.wlo[0] - b.wlo[0]);
  for (let i = 0; i < ms.length; i++) {
    const a = ms[i];
    for (let j = i + 1; j < ms.length && ms[j].wlo[0] <= a.whi[0]; j++) {
      const b = ms[j];
      if (a.gid === b.gid || (wheelOnly && !a.scaled && !b.scaled)) continue;
      if (overlap(a, b)) out.push(a, b);
    }
  }
  return out;
}

const pairKey = (a, b) => (a.id < b.id ? a.id * 1e6 + b.id : b.id * 1e6 + a.id);
const baseline = new Map();
const F = new Map();
let GROWTH = 0.005, CAP = 64, MIN_DEPTH = 0.0005;
let jobs = [], jobAt = 0, stats = { pairs: 0, tests: 0, hits: 0, ms: 0, tPair: 0, tDepth: 0, nDepth: 0 };

function axleOfPair(a, b) {
  const xa = a.axle, xb = b.axle;
  return xa < 0 ? xb : xb < 0 ? xa : Math.min(xa, xb);
}
function poseCopy(p) { return { st: p.st, h: p.h.map(x => [x[0], x[1]]), spin: p.spin, ty: p.ty }; }

function record(a, b, r, p, base) {
  const [A, B] = a.key <= b.key ? [a, b] : [b, a];
  const key = A.key + ' || ' + B.key;
  let f = F.get(key);
  const ax = axleOfPair(A, B);
  if (!f) {
    f = { key, a: A.key, b: B.key, ax, hits: 0, stockHits: 0, worst: null, stock: null, near: null, minStockSteer: Infinity, base: 0, designed: false, compsA: new Set(), compsB: new Set(), bySteer: {} };
    F.set(key, f);
  }
  f.hits++;
  f.compsA.add(A.id); f.compsB.add(B.id);
  if (base !== undefined) { f.designed = true; f.base = Math.max(f.base, base); }
  const need = poseNeeds(p, ax);
  const rec = () => ({ depth: r.depth, ext: r.ext, n: r.n, at: r.at, pose: poseCopy(p), need, ca: A.id, cb: B.id, base: base ?? 0 });
  if (!f.worst || r.depth > f.worst.depth) f.worst = rec();
  if (need.stock) {
    f.stockHits++;
    if (!f.stock || r.depth > f.stock.depth) f.stock = rec();
    if (P.axles[Math.max(0, ax)]?.steered) f.minStockSteer = Math.min(f.minStockSteer, Math.abs(p.st));
  }
  if (need.stockSusp && ax >= 0 && P.axles[ax].steered) { const k = (Math.ceil(Math.abs(p.st) / lock0 * 8 - 1e-6) / 8).toFixed(3); if (!(f.bySteer[k] >= r.depth)) f.bySteer[k] = r.depth; }
  if (!f.near || need.dist < f.near.need.dist - 1e-9 || (Math.abs(need.dist - f.near.need.dist) < 1e-9 && r.depth > f.near.depth)) f.near = rec();
}

function evalPose(p, wheelOnly, rest = false) {
  setPose(p);
  const pr = candidatePairs(wheelOnly);
  stats.pairs += pr.length / 2;
  for (let i = 0; i < pr.length; i += 2) {
    const a = pr[i], b = pr[i + 1];
    stats.tests++;
    const x = intersect(a, b);
    if (!x) continue;
    const k = pairKey(a, b), base = baseline.get(k);
    if (rest) {
      const r = depthOf(a, b, x, FULL_CAP, FULL_PAD);
      if (!base || r.depth > base.depth) baseline.set(k, { depth: r.depth, ext: Math.max(r.ext, base?.ext ?? 0), n: Math.max(r.n, base?.n ?? 0) });
      else { base.ext = Math.max(base.ext, r.ext); base.n = Math.max(base.n, r.n); }
      continue;
    }
    if (base && x.ext <= base.ext * 1.25 + 0.004 && !(x.contained && !base.depth)) continue;
    const r = depthOf(a, b, x, CAP);
    if (base && r.depth - base.depth < GROWTH) continue;
    if (!base && r.depth < MIN_DEPTH && !r.contained && r.ext < 0.002) continue;
    stats.hits++;
    record(a, b, r, p, base?.depth);
  }
}

function initStatic() {
  const sweep = new Map();
  const ext = [];
  const hs = [-LIFT, TRAVEL[1]];
  for (const st of [-steerMax, 0, steerMax]) for (const ty of [0, 3, 4, 1]) for (const [hL, hR] of [[hs[0], hs[0]], [hs[1], hs[1]], [hs[0], hs[0] + TRAVEL[1]], [hs[0] + TRAVEL[1], hs[0]], [0, TRAVEL[1]], [TRAVEL[1], 0]])
    ext.push({ st, h: P.axles.map(() => [hL, hR]), spin: 0, ty });
  for (const p of ext) {
    setPose(p);
    for (const C of moving) {
      let s = sweep.get(C.mi);
      if (!s) sweep.set(C.mi, s = { wlo: [Infinity, Infinity, Infinity], whi: [-Infinity, -Infinity, -Infinity] });
      for (let k = 0; k < 3; k++) { s.wlo[k] = Math.min(s.wlo[k], C.wlo[k] - 0.05); s.whi[k] = Math.max(s.whi[k], C.whi[k] + 0.05); }
    }
  }
  const sw = [...sweep.values()];
  staticCand = comps.filter(C => C.static && sw.some(s => overlap(C, s)));
  staticHash = new Map();
  for (const C of staticCand) hashInsert(staticHash, C);
  setPose(restPose());
}

const PEN_OK = 0.002, physCache = new Map(), physLim = {};
function physFor(ty, lift) {
  const L = Math.ceil(lift * 100 - 1e-6) / 100, key = ty + '|' + L;
  let e = physCache.get(key);
  if (!e) {
    const st = clone(setup);
    st.tyres.size = TYRES[ty][0]; st.tyres.width = TYRES[ty][1]; st.suspension.lift = L;
    const Q = applySetup(paramsFromDef(def), st);
    e = { Q, room: tyreRoom(Q) };
    physCache.set(key, e);
  }
  return e;
}
function physOK(p) {
  let lift = 0;
  for (const [hL, hR] of p.h) lift = Math.max(lift, -Math.min(hL, hR));
  const { Q, room } = physFor(p.ty, lift);
  for (let i = 0; i < nA; i++) {
    const ap = Q.axles[i];
    if (ap.type === 'independent') continue;
    const [hL, hR] = p.h[i], Y = droop0[i] + (hL + hR) / 2, phi = Math.asin(Math.max(-1, Math.min(1, (hR - hL) / ap.springTrack)));
    if (framePen(Q, i, Y, phi) > PEN_OK) return false;
    if (!room) continue;
    const ack = ap.steered ? ackermann(Q, i, p.st, L0) : [0, 0], rs = Math.sign(ap.z) * -(ap.rollSteer || 0) * phi;
    if (room.depth(i, -1, Y, phi, ack[0] + rs, true) > PEN_OK || room.depth(i, 1, Y, phi, ack[1] + rs, true) > PEN_OK) return false;
    if (ap.steered) {
      room.rack(i, Y, phi, Math.abs(p.st), physLim);
      if (p.st > physLim.hi + 1e-4 || p.st < physLim.lo - 1e-4) return false;
    }
  }
  return true;
}
function domainOK(hL, hR) {
  const lift = Math.max(0, -Math.min(hL, hR));
  return lift <= LIFT + 1e-9 && Math.max(hL, hR) + lift <= TRAVEL[1] + 1e-9 && Math.min(hL, hR) >= -LIFT - 1e-9;
}
function hGrid(n) {
  const vals = [], out = [];
  for (let i = 0; i < n; i++) vals.push(-LIFT + (TRAVEL[1] + LIFT) * i / (n - 1));
  for (const hL of vals) for (const hR of vals) if (domainOK(hL, hR)) out.push([hL, hR]);
  return out;
}
function steerList(fr) {
  const a = [0];
  for (const f of fr) a.push(f * lock0, -f * lock0);
  for (const s of [lock0 + 4 * DEG, lockMax, steerMax]) a.push(s, -s);
  return a;
}
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

function plan(o = {}) {
  const hn = o.hn ?? 12, hnT = o.hnTyre ?? 7, rnd = o.random ?? 600;
  const fr = o.steerFr ?? [0.25, 0.5, 0.625, 0.75, 0.875, 1];
  const frT = o.steerFrTyre ?? [0.5, 0.75, 1];
  const steered = P.axles.map(a => !!a.steered), anySteer = steered.some(Boolean);
  const H = hGrid(hn), HT = hGrid(hnT);
  const S = anySteer ? steerList(fr) : [0], ST = anySteer ? steerList(frT) : [0];
  jobs = [];
  let k = 0;
  const spin = () => (k++ * 0.6180339887 % 1) * Math.PI * 2;
  const add = (Hs, Ss, ty, wheelOnly) => {
    const n = Math.max(...P.axles.map((a, i) => (steered[i] ? Hs.length * Ss.length : Hs.length)));
    for (let j = 0; j < n; j++) {
      const h = P.axles.map((a, i) => { const idx = steered[i] ? Math.floor(j / Ss.length) % Hs.length : (j * 7 + i * 3) % Hs.length; return Hs[idx].slice(); });
      const p = { st: Ss[j % Ss.length], h, spin: spin(), ty };
      if (physOK(p)) jobs.push({ p, wheelOnly });
    }
  };
  add(H, S, 0, false);
  for (let ty = 1; ty < TYRES.length; ty++) add(HT, ST, ty, true);
  for (let i = 1, n = 0; n < rnd; i++) {
    const st = (halton(i, 2) * 2 - 1) * steerMax;
    const h = P.axles.map((_, ax) => [-LIFT + halton(i, [3, 7, 11, 13][ax % 4]) * (TRAVEL[1] + LIFT), -LIFT + halton(i, [5, 17, 19, 23][ax % 4]) * (TRAVEL[1] + LIFT)]);
    if (!h.every(([a, b]) => domainOK(a, b))) continue;
    const p = { st, h, spin: spin(), ty: 0 };
    if (!physOK(p)) continue;
    jobs.push({ p, wheelOnly: false });
    n++;
  }
  jobAt = 0;
  return { jobs: jobs.length, grid: H.length, steer: S.length, tyreGrid: HT.length, tyreSteer: ST.length };
}

function run(n = 50) {
  const t0 = performance.now();
  for (let i = 0; i < n && jobAt < jobs.length; i++, jobAt++) evalPose(jobs[jobAt].p, jobs[jobAt].wheelOnly);
  stats.ms += performance.now() - t0;
  return { done: jobAt, total: jobs.length, ms: Math.round(stats.ms), findings: F.size, pairs: stats.pairs, tests: stats.tests, tPair: Math.round(stats.tPair), tDepth: Math.round(stats.tDepth), nDepth: stats.nDepth };
}

function rest() {
  const t0 = performance.now();
  baseline.clear();
  for (let k = 0; k < 12; k++) evalPose(restPose(k / 12 * Math.PI * 2 / 3), false, true);
  return { pairs: baseline.size, ms: Math.round(performance.now() - t0) };
}

function evalFinding(f, p, full = true) {
  setPose(p);
  const A = labelComps.get(f.a), B = labelComps.get(f.b);
  let best = null;
  for (const a of A) {
    if (a.static) { if (!B.some(b => !b.static && overlap(a, b))) continue; }
    for (const b of B) {
      if (a === b || a.gid === b.gid || !overlap(a, b)) continue;
      const r = testPair(a, b, full ? FULL_CAP : CAP, full ? FULL_PAD : PAD);
      if (!r) continue;
      const base = baseline.get(pairKey(a, b));
      if (base && r.depth - base.depth < GROWTH) continue;
      if (!best || r.depth > best.depth) best = { ...r, ca: a.id, cb: b.id, base: base?.depth ?? 0 };
    }
  }
  return best;
}

function feasible(p, stock) {
  for (let i = 0; i < nA; i++) {
    const [hL, hR] = p.h[i];
    if (!domainOK(hL, hR)) return false;
    if (stock && (Math.min(hL, hR) < -1e-9 || Math.max(hL, hR) > travel0[i] + 1e-9)) return false;
  }
  if (Math.abs(p.st) > (stock ? lock0 : steerMax) + 1e-9) return false;
  return physOK(p);
}

function refineOne(f, stock) {
  const start = stock ? f.stock : f.worst;
  if (!start) return null;
  const ax = Math.max(0, f.ax), steered = !!P.axles[ax].steered;
  let p = poseCopy(start.pose);
  let cur = evalFinding(f, p);
  let best = cur ? cur.depth : 0, bestR = cur;
  const step = [0.04, 0.02, 0.02, 0.2];
  const minStep = [0.002, 0.001, 0.001, 0.01];
  const apply = (q, i, d) => {
    if (i === 0) q.st += d;
    else if (i === 1) q.h[ax][0] += d;
    else if (i === 2) q.h[ax][1] += d;
    else q.spin += d;
  };
  let evals = 0;
  for (let round = 0; round < 30 && evals < 90; round++) {
    let improved = false;
    for (let i = steered ? 0 : 1; i < 4; i++) for (const s of [1, -1]) {
      const qq = poseCopy(p);
      apply(qq, i, s * step[i]);
      if (!feasible(qq, stock)) continue;
      const r = evalFinding(f, qq);
      evals++;
      if (r && r.depth > best + 1e-5) { best = r.depth; bestR = r; p = qq; improved = true; }
    }
    if (!improved) {
      let any = false;
      for (let i = 0; i < 4; i++) { step[i] /= 2; if (step[i] >= minStep[i]) any = true; }
      if (!any) break;
    }
  }
  if (!bestR) return null;
  return { depth: bestR.depth, ext: bestR.ext, n: bestR.n, at: bestR.at, pose: p, need: poseNeeds(p, f.ax), ca: bestR.ca, cb: bestR.cb, base: bestR.base, evals };
}

function onset(f) {
  if (!f.stock || f.ax < 0 || !P.axles[f.ax].steered) return null;
  const p0 = poseCopy(f.stock.pose), sw = p0.st;
  const at = t => { const q = poseCopy(p0); q.st = sw * t; const r = evalFinding(f, q, false); return r && (r.depth >= MIN_DEPTH || r.ext > 0.002); };
  if (at(0)) return 0;
  let lo = 0, hi = 1;
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (at(m)) hi = m; else lo = m; }
  return Math.abs(sw * hi);
}

let refined = [];
function refine(o = {}) {
  const all = [...F.values()].filter(f => (f.worst?.depth ?? 0) >= (o.min ?? 0.001) || (f.worst?.ext ?? 0) > 0.004);
  const top = new Set(all.slice().sort((x, y) => y.worst.depth - x.worst.depth).slice(0, o.limit ?? 60));
  refined = all.filter(f => f.stock || top.has(f)).map(f => ({ f, worst: top.has(f) }));
  return refined.length;
}
function refineStep(i) {
  const e = refined[i];
  if (!e) return null;
  const f = e.f, t0 = performance.now();
  if (e.worst) { const w = refineOne(f, false); if (w && w.depth > f.worst.depth) f.worst = w; }
  if (f.stock) {
    const s = refineOne(f, true);
    if (s && s.depth > f.stock.depth) f.stock = s;
    if (f.stock.depth > f.worst.depth) f.worst = f.stock;
  }
  f.onset = onset(f);
  return { i, ms: Math.round(performance.now() - t0) };
}

const fmtV = a => a && a.map(x => +x.toFixed(3));
function describePose(rec, ax) {
  if (!rec) return null;
  const p = rec.pose, out = { steerDeg: +(p.st / DEG).toFixed(1), steerOfStockLock: +(p.st / lock0).toFixed(3), tyre: TYRES[p.ty], spin: +p.spin.toFixed(2) };
  const [l, r] = ackermann(P, 0, p.st, L0);
  out.wheelSteerDeg = [+(l / DEG).toFixed(1), +(r / DEG).toFixed(1)];
  out.axles = p.h.map(([hL, hR], i) => {
    const lift = Math.max(0, -Math.min(hL, hR)), s2 = P.axles[i].springTrack / 2, sphi = (hR - hL) / (2 * s2), c = (hL + hR) / 2 + lift;
    return { springH: [+hL.toFixed(3), +hR.toFixed(3)], liftNeeded: +lift.toFixed(3), travelNeeded: +(Math.max(hL, hR) + lift).toFixed(3),
      cSpring: [+(hL + lift).toFixed(3), +(hR + lift).toFixed(3)], cWheel: [+(c - P.track / 2 * sphi).toFixed(3), +(c + P.track / 2 * sphi).toFixed(3)], rollDeg: +(Math.asin(Math.max(-1, Math.min(1, sphi))) / DEG).toFixed(1) };
  });
  out.need = rec.need;
  return out;
}
const labelInfo = key => {
  const C = labelComps.get(key)[0];
  return { key, group: C.label, side: C.side, mat: C.mat, frames: C.chain.frames, count: labelComps.get(key).length, center: fmtV(C.center), size: fmtV(C.le.map(x => 2 * x)) };
};
const recOut = (r, ax) => r && { depth: +r.depth.toFixed(4), ext: +(r.ext || 0).toFixed(4), n: r.n, at: fmtV(r.at), base: +(r.base || 0).toFixed(4), pose: r.pose, desc: describePose(r, ax) };
function findings() {
  return [...F.values()].map(f => ({
    key: f.key, a: labelInfo(f.a), b: labelInfo(f.b), axle: f.ax >= 0 ? AXN(f.ax) : 'body', hits: f.hits, stockHits: f.stockHits, designed: f.designed, base: +f.base.toFixed(4),
    worst: recOut(f.worst, f.ax), stock: recOut(f.stock, f.ax), near: recOut(f.near, f.ax),
    minStockSteerOfLock: isFinite(f.minStockSteer) ? +(f.minStockSteer / lock0).toFixed(3) : null,
    bySteer: Object.fromEntries(Object.entries(f.bySteer).map(([k, d]) => [k, +d.toFixed(4)]).sort((x, y) => x[0] - y[0])),
    onsetOfLock: f.onset == null ? null : +(f.onset / lock0).toFixed(3),
  })).sort((x, y) => y.worst.depth - x.worst.depth);
}
function restContacts(min = 0.003) {
  const agg = new Map();
  for (const [k, bd] of baseline) {
    const d = bd.depth;
    if (d < min) continue;
    const a = comps[Math.floor(k / 1e6)], b = comps[k % 1e6];
    const [A, B] = a.key <= b.key ? [a, b] : [b, a];
    const key = A.key + ' || ' + B.key;
    const e = agg.get(key);
    if (!e || d > e.depth) agg.set(key, { a: labelInfo(A.key), b: labelInfo(B.key), depth: +d.toFixed(4), at: fmtV(A.center) });
  }
  return [...agg.values()].sort((x, y) => y.depth - x.depth);
}

const overlays = [];
function clearOverlays() { for (const o of overlays) { o.removeFromParent(); o.geometry.dispose(); } overlays.length = 0; }
function overlay(C, color) {
  ensureWorld(C);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(C.tw.slice(), 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, side: THREE.DoubleSide }));
  const x = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
  x.renderOrder = 5;
  scene.add(m, x); overlays.push(m, x);
}
function caption(lines) {
  const c2 = document.createElement('canvas');
  c2.width = W; c2.height = H;
  const x = c2.getContext('2d');
  x.drawImage(renderer.domElement, 0, 0);
  x.font = '15px Consolas, monospace';
  const rows = [];
  lines.forEach((l, i) => {
    let cur = '';
    for (const w of l.split(' ')) {
      const t = cur ? cur + ' ' + w : w;
      if (x.measureText(t).width > W - 20 && cur) { rows.push([cur, i]); cur = '  ' + w; } else cur = t;
    }
    rows.push([cur, i]);
  });
  const lh = 20, hgt = rows.length * lh + 12;
  x.fillStyle = 'rgba(0,0,0,0.62)'; x.fillRect(0, 0, W, hgt);
  rows.forEach(([l, i], k) => { x.fillStyle = i === 0 ? '#ffd27a' : '#f2f2f2'; x.fillText(l, 10, 22 + k * lh); });
  return c2.toDataURL('image/jpeg', 0.9);
}
function shot(key, which = 'worst', lines = []) {
  const f = F.get(key);
  if (!f) return null;
  const rec = f[which] || f.worst;
  setPose(rec.pose);
  const A = comps[rec.ca], B = comps[rec.cb];
  const wheelInvolved = A.scaled || B.scaled || /hub$/.test(A.label) || /hub$/.test(B.label);
  for (const w of model.wheels) w.spin.visible = wheelInvolved;
  clearOverlays();
  for (const C of labelComps.get(A.key)) if (overlap(C, A, 0.3)) overlay(C, 0xe0302a);
  for (const C of labelComps.get(B.key)) if (overlap(C, B, 0.3)) overlay(C, 0x2a8ae0);
  const mk = new THREE.Mesh(new THREE.SphereGeometry(0.012, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffee00, depthTest: false }));
  mk.position.set(...rec.at); mk.renderOrder = 10; scene.add(mk); overlays.push(mk);
  const tgt = new THREE.Vector3(...rec.at);
  const sz = Math.max(...A.le, ...B.le, 0.05);
  const D = Math.min(1.6, Math.max(0.45, sz * 2.4));
  const sx = tgt.x < 0 ? -1 : 1;
  const dirs = [[sx, -0.35, -0.6], [sx, -0.6, 0.5], [0.3 * sx, -1, -0.35], [0.3 * sx, -1, 0.45], [sx, 0.25, -0.7], [sx, 0.3, 0.7], [-sx, -0.5, -0.6], [-sx, -0.5, 0.6], [0, -0.45, -1], [0, -0.45, 1], [sx, 0.9, 0.1], [0.2, 1, -0.4]]
    .map(d => new THREE.Vector3(...d).normalize());
  const rc = new THREE.Raycaster();
  const targets = [];
  model.root.traverse(o => { if (o.isMesh && visibleChain(o)) targets.push(o); });
  const own = new Set([...labelComps.get(A.key), ...labelComps.get(B.key)].map(C => C.id));
  let best = null;
  dirs.forEach((d, k) => {
    const eye = tgt.clone().addScaledVector(d, D);
    rc.set(eye, d.clone().negate()); rc.near = 0; rc.far = D - 0.03;
    const hits = rc.intersectObjects(targets, false).filter(h => { const tc = meshTriComp.get(h.object); const cid = tc ? tc[h.faceIndex] : -1; return !own.has(cid); });
    const score = hits.length * 10 + k * 0.5;
    if (!best || score < best.score) best = { score, eye, d, far: hits.length ? hits[hits.length - 1].distance : 0 };
  });
  camera.position.copy(best.eye);
  camera.up.set(0, 1, 0);
  camera.lookAt(tgt);
  camera.near = best.far > 0 ? Math.min(D - 0.06, best.far + 0.01) : 0.02;
  camera.far = 30;
  camera.fov = 40;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  const url = caption(lines);
  clearOverlays();
  for (const w of model.wheels) w.spin.visible = true;
  return url;
}

function info() {
  return {
    car, meshes: meshes.length, comps: comps.length, moving: moving.length, staticCand: staticCand.length, groups: groups.map(g => ({ id: g.id, static: !!g.static, n: g.members.length, labels: [...new Set(g.members.map(i => meshLabel(meshes[i], i).label))] })),
    lock0Deg: +(lock0 / DEG).toFixed(2), lockMaxDeg: +(lockMax / DEG).toFixed(2), steerMaxDeg: +(steerMax / DEG).toFixed(2), compDeg: +(COMP / DEG).toFixed(2),
    droop0, travel0, ride0: ride0.map(x => +x.toFixed(4)), lift: LIFT, travel: TRAVEL, tyres: TYRES, unresolved: comps.filter(C => C.chain.key === '?').length,
  };
}
function configure(o = {}) {
  if (o.spacing) SPACING = o.spacing;
  if (o.cap != null) CAP = o.cap;
  if (o.growth != null) GROWTH = o.growth;
  if (o.minDepth != null) MIN_DEPTH = o.minDepth;
  if (o.pad != null) PAD = o.pad;
  return { SPACING, CAP, GROWTH, MIN_DEPTH, PAD };
}

initStatic();
window.clash = { info, configure, rest, plan, run, refine, refineStep, findings, restContacts, shot, evalPose, setPose, comps, labelComps, F, model, P, v, dbg: { candidatePairs, testPair, intersect, restPose, ensureWorld, baseline, staticCand } };
window.THREE = THREE;
window.ready = true;
