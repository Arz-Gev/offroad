import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { makeCarParams } from '../src/vehicle/carParams.js';
import { SURFACES } from '../src/vehicle/tire.js';
await RAPIER.init();
const H = 1 / 240, CAR = process.env.CAR || 'defender', FROM = +(process.argv[2] || 0), N = +(process.argv[3] || 8), SECS = +(process.argv[4] || 12), GAS = +(process.env.GAS || 0), KIND = process.env.KIND || 'throw', SURF = SURFACES[process.env.SURF || 'dirt'], TRACE = +(process.env.TRACE ?? -1);
const rng = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const BUMP = +(process.env.BUMP || 0.12), hAt = (x, z) => BUMP * (Math.sin(x * 0.7) * Math.cos(z * 0.53) + 0.4 * Math.sin(x * 2.1 + z));
const size = 260, n = 520, w = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); w.timestep = H;
{ const M = n + 1, h = new Float32Array(M * M); for (let c = 0; c < M; c++) for (let r = 0; r < M; r++) h[c * M + r] = hAt(-size / 2 + c / n * size, -size / 2 + r / n * size); w.createCollider(RAPIER.ColliderDesc.heightfield(n, n, h, { x: size, y: 1, z: size }).setFriction(0.8)); }
w.step();
const P = makeCarParams(CAR), v = new Vehicle(RAPIER, w, P, { position: { x: 0, y: 1, z: 0 }, yaw: 0, surfaceAt: () => SURF });
const I = P.bodyInertia, om = new THREE.Vector3(), om2 = new THREE.Vector3(), qi = new THREE.Quaternion();
const pot = (p, x, k) => { let E = 0; const n = 24, d = x / n; for (let i = 0; i < n; i++) E += v.springForce(p, (i + 0.5) * d, 0, k) * d; return E; };
const energy = () => { om.copy(v.angVel).applyQuaternion(qi.copy(v.quat).invert()); let X = 0;
  for (const a of v.axles) { if (a.ind) continue; const s2 = a.p.springTrack / 2 * Math.sin(a.phi); { const cd = a.vz - v.pointVel(a.A, om2).dot(v.up); X += a.p.mass * cd * om2.dot(v.up) + 0.5 * a.p.mass * cd ** 2 + a.p.mass * 9.81 * (a.c - v.restOf(a)) * v.up.y; } X += 0.5 * a.p.rollInertia * (a.Om - a.rollRateBody) ** 2 + pot(a.p, a.c - s2, a.k) + pot(a.p, a.c + s2, a.k); }
  for (const u of v.wheels) { if (u.pen > 0) X += u.Fn * u.pen / 2.5; X += 0.5 * v.P.tire.inertia * v.drivetrain.w[2 + u.i] ** 2; }
  for (let i = 0; i < v.gear.n; i++) { const c = v.gear.pool[i]; if (c.d > 0) { const d = Math.min(c.d, 0.05); X += 0.5 * c.k * d * d + c.k2 * d ** 3 / 3; } }
  for (let i = 0; i < v.crush.n; i++) { const c = v.crush.hits[i]; X += 0.5 * c.fn * Math.min(c.x, c.fn / Math.max(1, c.stiff || 1)); }
  return X + 0.5 * v.totalMass * v.vel.lengthSq() + 0.5 * (I[0] * om.x ** 2 + I[1] * om.y ** 2 + I[2] * om.z ** 2) + v.totalMass * 9.81 * v.com.y; };
const out = []; let bad = 0;
for (let k = FROM; k < FROM + N; k++) {
  const r = rng(k * 7919 + 13); for (let i = 0; i < 5; i++) r();
  const yaw = r() * 6.283; let roll, pitch, y, vel, sp;
  if (KIND === 'throw') { roll = (r() - 0.5) * 6.283; pitch = (r() - 0.5) * 1.2; y = 1.2 + 1.2 * r(); vel = r() * 17; sp = [r(), r(), r()].map(a => (a - 0.5) * 14); }
  else { roll = Math.PI + (r() - 0.5) * 0.6; pitch = (r() - 0.5) * 0.3; y = 2.0; vel = r() * 4; sp = [0, (r() - 0.5) * 16, 0]; }
  v.reset({ x: 0, y, z: 0 }, yaw, new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ')));
  if (!GAS) { v.drivetrain.running = false; v.drivetrain.setSelector?.('N'); for (let i = 0; i < v.drivetrain.nB; i++) v.drivetrain.w[i] = 0; }
  const va = r() * 6.283; v.body.setLinvel({ x: Math.sin(va) * vel, y: 0, z: Math.cos(va) * vel }, true); v.body.setAngvel({ x: sp[0], y: sp[1], z: sp[2] }, true); v.readBody();
  let prev = 0, jumps = [], lo = Infinity, gain = 0, gainT = 0, rest = -1, two = 0, twoMax = 0; const E0 = energy();
  for (let i = 0; i < SECS / H; i++) {
    v.step(H, { throttle: GAS, brake: 0, steer: 0, clutch: 0, handbrake: 0 }); w.step(); v.readBody();
    const E = energy(), t = i * H; if (i && E - prev > 900) jumps.push([t.toFixed(3), ((E - prev) / 1000).toFixed(1), 'Fn ' + v.wheels.map(u => u.FnAvg | 0).join('/'), 'gear ' + v.gear.n, 'hits ' + v.crush.n, 'vz ' + v.axles.map(a => (a.vz - a.vMountU).toFixed(1)).join('/'), 'c ' + v.axles.map(a => a.c.toFixed(2)).join('/'), 'phi ' + v.axles.map(a => a.phi.toFixed(2)).join('/'), 'gFu ' + v.axles.map(a => a.gFu | 0).join('/'), 'w ' + v.angVel.length().toFixed(1)].join(' ')); prev = E; if (E < lo) lo = E; if (E - lo > gain) { gain = E - lo; gainT = t; }
    const quiet = v.vel.length() < 0.25 && v.angVel.length() < 0.15; if (!quiet) rest = -1; else if (rest < 0) rest = t;
    const L = v.wheels[0].FnAvg + v.wheels[2].FnAvg, R = v.wheels[1].FnAvg + v.wheels[3].FnAvg, tilt = v.up.y < 0.94 && v.up.y > 0.35 && (L > 2000) !== (R > 2000);
    two = tilt ? two + H : 0; twoMax = Math.max(twoMax, two);
    if (k === TRACE && i % 24 === 0) console.log(t.toFixed(1), 'v', v.vel.length().toFixed(2), 'w', v.angVel.toArray().map(q => q.toFixed(1)).join(' '), 'up', v.up.y.toFixed(2), 'E', (E / 1000).toFixed(1), 'Fn', v.wheels.map(u => u.FnAvg | 0).join('/'), 'hits', v.crush.n, 'gear', v.gear.n, 'wh', [...v.drivetrain.w].slice(2).map(q => q.toFixed(0)).join('/'));
  }
  const spin = v.angVel.length(), b = (!GAS && (rest < 0 || gain > 6000)) || twoMax > 2;
  if (b) bad++; if (process.env.JUMPS) console.log(k, 'jumps', jumps.length, '\n  ' + jumps.slice(0, 14).join('\n  '));
  out.push(`${k}${b ? ' BAD' : ''} rest ${rest < 0 ? 'never' : rest.toFixed(1)} v ${v.vel.length().toFixed(2)} spin ${spin.toFixed(2)} up ${v.up.y.toFixed(2)} E0 ${(E0 / 1000).toFixed(0)}k gain ${(gain / 1000).toFixed(1)}k at ${gainT.toFixed(1)} two ${twoMax.toFixed(1)} saved ${v.saved}`);
}
console.log(out.join('\n')); console.log('bad', bad, 'of', N);
