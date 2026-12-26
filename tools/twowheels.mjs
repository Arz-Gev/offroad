import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { makeCarParams } from '../src/vehicle/carParams.js';
import { SURFACES } from '../src/vehicle/tire.js';
await RAPIER.init();
const H = 1 / 240, CAR = process.env.CAR || 'defender', AID = process.env.AID || 'strong', ESC = process.env.ESC !== '0', TRACE = process.env.TRACE;
const surfs = (process.argv[2] || 'dirt,grass,rock').split(','), speeds = (process.argv[3] || '60,80,100').split(',').map(Number), grounds = (process.argv[4] || 'flat,bumps,bank,trip').split(',');
const G = { flat: () => 0, bumps: (x, z) => 0.10 * Math.sin(x * 0.9) * Math.cos(z * 0.8) + 0.05 * Math.sin(x * 2.3 + z * 1.7), bank: x => -0.36 * x, trip: x => Math.abs(x) > 5 ? Math.min(0.28, (Math.abs(x) - 5) * 1.6) : 0 };
const moves = { hold: t => [1, 1], flick: t => [t < 0.7 ? 1 : -1, 1], slalom: t => [Math.floor(t / 0.9) % 2 ? -1 : 1, 1], lift: t => [1, t < 0.8 ? 1 : 0], brake: t => [1, t < 0.6 ? 1 : 0, t > 0.6 ? 1 : 0] };
const out = [];
for (const g of grounds) {
  const size = 500, n = 1000, M = n + 1, w = new RAPIER.World({ x: 0, y: -9.81, z: 0 }), h = new Float32Array(M * M); w.timestep = H;
  for (let c = 0; c < M; c++) for (let r = 0; r < M; r++) h[c * M + r] = G[g](-size / 2 + c / n * size, -size / 2 + r / n * size);
  w.createCollider(RAPIER.ColliderDesc.heightfield(n, n, h, { x: size, y: 1, z: size }).setFriction(0.8)); w.step();
  let S = SURFACES.dirt; const v = new Vehicle(RAPIER, w, makeCarParams(CAR), { position: { x: 0, y: 1, z: 0 }, yaw: 0, surfaceAt: () => S }); v.steerAssist = AID; v.esc = ESC;
  for (const s of surfs) for (const kmh of speeds) for (const [name, f] of Object.entries(moves)) {
    S = SURFACES[s]; const q = new THREE.Quaternion(); if (g === 'bank') q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.atan(0.36));
    v.reset({ x: 0, y: G[g](0, 180) + 0.1, z: 180 }, 0, q); v.steerAngle = 0; v.steerU = 0; for (let i = 0; i < 0.4 / H; i++) { v.step(H, { throttle: 0, brake: 0, steer: 0, clutch: 0, handbrake: 0 }); w.step(); }
    v.body.setLinvel({ x: 0, y: 0, z: -kmh / 3.6 }, true); for (let i = 2; i < v.drivetrain.nB; i++) v.drivetrain.w[i] = kmh / 3.6 / v.R; v.readBody();
    let two = 0, best = 0, at = 0, sum = 0, peak = 0, nb = 0, sway = [], over = -1, tr = [];
    for (let i = 0; i < 7 / H; i++) {
      const t = i * H, [st, th, br] = f(t); v.step(H, { throttle: th, brake: br || 0, steer: st, clutch: 0, handbrake: 0, analogSteer: false }); w.step(); v.readBody();
      const L = v.wheels[0].FnAvg + v.wheels[2].FnAvg, R = v.wheels[1].FnAvg + v.wheels[3].FnAvg, roll = Math.asin(Math.max(-1, Math.min(1, v.right.y))) * 57.3 + (g === 'bank' ? 19.8 : 0), a = Math.abs(roll);
      if (over < 0 && v.up.y < 0.25) over = t;
      if (over < 0 && a > 14 && v.up.y > 0.25 && v.vel.length() > 1.5) { two += H; nb++; if (two > best) { best = two; at = t; } } else two = 0;
      if (over < 0) peak = Math.max(peak, a);
      if (TRACE === `${g},${s},${kmh},${name}` && i % 12 === 0) tr.push(`${t.toFixed(2)} v ${(v.vel.length() * 3.6).toFixed(0)} roll ${roll.toFixed(1)} rate ${(-v.angVel.dot(v.back) * 57.3).toFixed(0)} yawr ${(v.angVel.y * 57.3).toFixed(0)} steer ${(v.steerAngle * 57.3).toFixed(1)} Fn ${v.wheels.map(u => u.FnAvg | 0).join('/')} Fy ${v.wheels.map(u => u.Fy | 0).join('/')} esc ${v.escCut.toFixed(2)} ${v.escT.reduce((q, r) => q + r, 0) | 0} hits ${v.crush.n}/${v.gear.n}`);
    }
    if (tr.length) console.log(tr.join('\n'));
    out.push([best, `${g} ${s} ${kmh} ${name}: tilted ${best.toFixed(2)} s (till ${at.toFixed(1)}) peak ${peak.toFixed(0)} ${over < 0 ? 'stayed up' : 'rolled at ' + over.toFixed(1)}`]);
  }
}
const bad = out.filter(o => o[0] > 0.9).sort((a, b) => b[0] - a[0]);
console.log(`runs ${out.length}, tilted over 0.9 s: ${bad.length}, rolled ${out.filter(o => o[1].includes('rolled')).length}`); console.log(bad.slice(0, +(process.env.TOP || 14)).map(o => o[1]).join('\n'));
