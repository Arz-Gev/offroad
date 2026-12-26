import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { makeCarParams } from '../src/vehicle/carParams.js';
await RAPIER.init();
const H = 1 / 240, CAR = process.env.CAR || 'defender', FROM = +(process.argv[2] || 0), N = +(process.argv[3] || 10), SECS = +(process.argv[4] || 6), TRACE = +(process.env.TRACE || -1);
const rng = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const noise = (x, z) => 1.6 * Math.sin(x * 0.31 + 1.3 * Math.sin(z * 0.17)) + 0.7 * Math.sin(z * 0.83 + x * 0.41) + 0.35 * Math.sin(x * 1.9) * Math.cos(z * 1.7);
const hAt = (x, z) => { const s = Math.max(0, Math.min(1, (x + 30) / 60)); return -34 * s * s * (3 - 2 * s) + noise(x, z) * 0.7; };
const size = 240, n = 480, w = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); w.timestep = H;
{ const M = n + 1, h = new Float32Array(M * M); for (let c = 0; c < M; c++) for (let r = 0; r < M; r++) h[c * M + r] = hAt(-size / 2 + c / n * size, -size / 2 + r / n * size); w.createCollider(RAPIER.ColliderDesc.heightfield(n, n, h, { x: size, y: 1, z: size }).setFriction(0.8)); }
const SOLID = process.env.SOLID !== '0', rr = rng(77); for (let i = 0; i < 9; i++) rr();
const loose = [];
if (SOLID) for (let i = 0; i < 90; i++) {
  const x = -34 + 70 * rr(), z = -46 + 92 * rr(), y = hAt(x, z), k = i % 5;
  if (k === 0) w.createCollider(RAPIER.ColliderDesc.cylinder(4, 0.12 + 0.25 * rr()).setTranslation(x, y + 3, z).setFriction(0.7));
  else if (k === 1) w.createCollider(RAPIER.ColliderDesc.cuboid(0.4 + rr(), 0.3 + rr(), 0.4 + rr()).setTranslation(x, y + 0.2, z).setRotation({ x: 0, y: Math.sin(i), z: 0, w: Math.cos(i) }).setFriction(0.8));
  else if (k === 2) { const pts = []; const R = 0.4 + 0.9 * rr(); for (let j = 0; j < 24; j++) { const a = rr() * 6.28, b = Math.acos(2 * rr() - 1), q = R * (0.75 + 0.25 * rr()); pts.push(q * Math.sin(b) * Math.cos(a), q * Math.cos(b) * 0.7, q * Math.sin(b) * Math.sin(a)); } w.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(pts)).setTranslation(x, y + 0.2, z).setFriction(0.8)); }
  else if (k === 3) { const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y + 0.6, z).setRotation({ x: 0.7071, y: 0, z: 0, w: 0.7071 })); w.createCollider(RAPIER.ColliderDesc.cylinder(1.2, 0.18).setDensity(650).setFriction(0.7), b); b.recomputeMassPropertiesFromColliders(); loose.push([b, x, y + 0.6, z]); }
  else { const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y + 0.6, z)); w.createCollider(RAPIER.ColliderDesc.ball(0.35 + 0.3 * rr()).setDensity(2500).setFriction(0.8), b); b.recomputeMassPropertiesFromColliders(); loose.push([b, x, y + 0.6, z]); }
}
w.step();
const P = makeCarParams(CAR), v = new Vehicle(RAPIER, w, P, { position: { x: 0, y: 20, z: 0 }, yaw: 0 });
const LIM = { ang: 14.5, vz: 42, Om: 62, phi: 0.56, c: 0.7, v: 45, w: 425 };
let bad = 0; const all = [];
for (let k = FROM; k < FROM + N; k++) {
  const r = rng(k * 7919 + 13); for (let i = 0; i < 5; i++) r();
  const x = -24 + 26 * r(), z = -40 + 80 * r(), yaw = r() * 6.283, roll = (r() - 0.5) * 6.283 * (r() < 0.5 ? 0.3 : 1), pitch = (r() - 0.5) * 1.6;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
  v.reset({ x, y: hAt(x, z) + 1.5 + 3 * r(), z }, yaw, q);
  const kmh = r() * 60, sp = [r(), r(), r()].map(a => (a - 0.5) * 8), th = r() < 0.5 ? 1 : 0, br = r() < 0.2 ? 1 : 0;
  v.body.setLinvel({ x: v.fwd.x * kmh / 3.6, y: 0, z: v.fwd.z * kmh / 3.6 }, true); v.body.setAngvel({ x: sp[0], y: sp[1], z: sp[2] }, true); v.readBody();
  for (const [b, bx, by, bz] of loose) { b.setTranslation({ x: bx, y: by, z: bz }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true); }
  let wild = 0, saved0 = v.saved || 0;
  let peak = { ang: 0, vz: 0, Om: 0, phi: 0, c: 0, v: 0, w: 0 }, when = null, airSpin = 0; const H2 = [];
  for (let i = 0; i < SECS / H; i++) {
    let err = null;
    try { v.step(H, { throttle: th, brake: br, steer: 0, clutch: 0, handbrake: 0 }); w.step(); v.readBody(); } catch (e) { err = e; }
    const D = v.drivetrain, now = { ang: v.angVel.length(), v: v.vel.length(), vz: 0, Om: 0, phi: 0, c: 0, w: Math.max(...[...D.w].slice(2, D.nB).map(Math.abs)) };
    for (const a of v.axles) { if (a.ind) continue; now.vz = Math.max(now.vz, Math.abs(a.vz - a.vMountU)); now.Om = Math.max(now.Om, Math.abs(a.Om - a.rollRateBody)); now.phi = Math.max(now.phi, Math.abs(a.phi)); now.c = Math.max(now.c, Math.abs(a.c)); }
    for (const u of v.wheels) if (u.axle.ind) { now.vz = Math.max(now.vz, Math.abs(u.vz - u.vMountU)); now.c = Math.max(now.c, Math.abs(u.c)); }
    H2.push({ t: i * H, ...now, gFu: v.axles.map(a => a.gFu | 0), gM: v.axles.map(a => a.gM | 0), Fn: v.wheels.map(u => u.FnAvg | 0), hit: v.gear.contacts?.length ?? -1 }); if (H2.length > 700) H2.shift();
    for (const q of Object.keys(peak)) peak[q] = Math.max(peak[q], isFinite(now[q]) ? now[q] : 1e9);
    const trip = err || Object.keys(LIM).some(q => !(now[q] < LIM[q]));
    if (trip && !when) { when = [i * H, Object.keys(LIM).filter(q => !(now[q] < LIM[q])).join('+'), err?.message]; if (k === TRACE) { const s = H2.slice(-70); for (const o of s) console.log(o.t.toFixed(4), 'ang', o.ang.toFixed(1), 'v', o.v.toFixed(1), 'vz', o.vz.toFixed(1), 'Om', o.Om.toFixed(1), 'phi', o.phi.toFixed(2), 'c', o.c.toFixed(3), 'w', o.w.toFixed(0), 'gFu', o.gFu.join('/'), 'gM', o.gM.join('/'), 'Fn', o.Fn.join('/')); } if (err || !isFinite(now.ang) || !isFinite(now.c)) break; }
  }
  for (const [b] of loose) { const l = b.linvel(); wild = Math.max(wild, Math.hypot(l.x, l.y, l.z)); }
  let bend = 0; if (v.crush.lattice) for (const q of v.crush.lattice.d) bend = Math.max(bend, Math.abs(q));
  if ((v.saved || 0) > saved0 || bend > 1.2 || !isFinite(bend) || wild > 60) when ||= [SECS, 'saved ' + ((v.saved || 0) - saved0) + ' bend ' + bend.toFixed(2) + ' wild ' + wild.toFixed(0)];
  if (when) bad++;
  all.push(`${k}${when ? ' BAD t=' + when[0].toFixed(2) + ' ' + when[1] + (when[2] ? ' ' + when[2].slice(0, 60) : '') : ''} ang ${peak.ang.toFixed(0)} v ${peak.v.toFixed(0)} vz ${peak.vz.toFixed(0)} Om ${peak.Om.toFixed(0)} phi ${peak.phi.toFixed(2)} c ${peak.c.toFixed(2)} w ${peak.w.toFixed(0)} bend ${bend.toFixed(2)} y ${v.up.y.toFixed(2)}`);
  if (all.at(-1).includes('unreachable') || ![...v.drivetrain.w].every(isFinite)) { console.log(all.join('\n')); console.log('DEAD'); process.exit(); }
}
console.log((process.env.ALL ? all : all.filter(l => l.includes('BAD'))).join('\n')); console.log('bad', bad, 'of', N);
