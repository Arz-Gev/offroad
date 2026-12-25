import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { makeCarParams } from '../src/vehicle/carParams.js';
import { SURFACES } from '../src/vehicle/tire.js';
await RAPIER.init();
const H = 1 / 240;
const make = (car, slope = 0, axis = 'x', surf = 'concrete') => {
  const w = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); w.timestep = H; const n = 200, size = 400, M = n + 1, h = new Float32Array(M * M);
  const k = Math.tan(slope / 57.2958), at = (x, z) => -(axis === 'x' ? x : z) * k;
  for (let c = 0; c < M; c++) for (let r = 0; r < M; r++) h[c * M + r] = at(-size / 2 + c / n * size, -size / 2 + r / n * size);
  w.createCollider(RAPIER.ColliderDesc.heightfield(n, n, h, { x: size, y: 1, z: size }).setFriction(0.8)); w.step();
  const v = new Vehicle(RAPIER, w, makeCarParams(car), { position: { x: 0, y: 0.35, z: 0 }, yaw: 0, surfaceAt: () => SURFACES[surf] });
  return { w, v, at };
};
const raw = o => ({ throttle: 0, brake: 0, steer: 0, clutch: 0, handbrake: 0, ...o });
for (const car of (process.argv[2] || 'defender,gclass,lancia').split(',')) {
  const { w, v } = make(car), P = v.P, L = P.wheelbase, M = v.totalMass, mu = P.axles.reduce((s, a) => s + a.mass, 0), hc = (P.bodyMass * P.com[1] + mu * P.tire.radius) / M;
  for (let i = 0; i < 3 / H; i++) { v.step(H, raw({ handbrake: 1 })); w.step(); }
  const F = () => [v.wheels[0].FnAvg + v.wheels[1].FnAvg, v.wheels[2].FnAvg + v.wheels[3].FnAvg], st = F(), pitch0 = Math.asin(v.fwd.y) * 57.3;
  v.body.setLinvel({ x: 0, y: 0, z: -25 }, true); for (let i = 2; i < v.drivetrain.nB; i++) v.drivetrain.w[i] = 25 / v.R; v.drivetrain.setSelector?.('N');
  let a = [0, 0, 0, 0, 0], n = 0;
  for (let i = 0; i < 1.6 / H; i++) { v.step(H, raw({ brake: 0.45 })); w.step(); v.readBody(); if (i > 0.9 / H) { const f = F(); a[0] += f[0]; a[1] += f[1]; a[2] += v.accel.dot(v.fwd); a[3] += Math.asin(v.fwd.y) * 57.3; n++; } }
  a = a.map(q => q / n);
  console.log(car, 'com real', hc.toFixed(2), 'used', P.com[1], 'static', st.map(q => q | 0).join('/'), 'brake', (a[2] / 9.81).toFixed(2), 'g: front +', (a[0] - st[0]) | 0, 'expected with com', P.com[1], ':', (-M * a[2] * P.com[1] / L) | 0, 'real', (-M * a[2] * hc / L) | 0, 'dive', (a[3] - pitch0).toFixed(2), 'deg');
}
const tip = (car, slopes) => { const o = []; for (const s of slopes) { const { w, v, at } = make(car, s, 'x', 'rock'); const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -s / 57.2958); v.reset({ x: 0, y: 0.05, z: 0 }, 0, q); let up = 0; for (let i = 0; i < 4 / H; i++) { v.step(H, raw({ handbrake: 1, brake: 1 })); w.step(); v.readBody(); } o.push(`${s}:${v.up.y < 0.4 ? 'over' : 'stands'} side ${Math.min(v.wheels[0].FnAvg + v.wheels[2].FnAvg, v.wheels[1].FnAvg + v.wheels[3].FnAvg) | 0}`); } return o.join('  '); };
for (const car of (process.argv[2] || 'defender,gclass,lancia').split(',')) { const P = makeCarParams(car); console.log(car, 'static tip angle by geometry', (Math.atan((P.track / 2 + P.tire.width * 0.35) / P.com[1]) * 57.3).toFixed(1), tip(car, car === 'lancia' ? [45, 50, 55, 60] : [34, 38, 42, 46, 50])); }
