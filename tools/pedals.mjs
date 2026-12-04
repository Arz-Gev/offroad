// Straight-line feel with the keys (pedals on or off, with the keys' own ramps): what the truck does, a few
// lines a second.
//   node tools/pedals.mjs [surface=dirt] [what=launch,kick,lift,brake]      CAR=
//   launch  W held from a standstill
//   kick    W held from a steady 60 km/h: how long the automatic takes to find its gear, and the jolt
//   lift    off the throttle at 80 km/h: the gear it holds, how much it slows
//   brake   S held from 80 km/h: the downshifts on the way, the stopping distance
// Prints time, speed, acceleration (g), gear, rpm, pedals, converter lock-up, pitch, TC / ABS.
import RAPIER from '@dimforge/rapier3d-compat';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { makeCarParams } from '../src/vehicle/carParams.js';
import { useCar, applySetup, STOCK, clone } from '../src/vehicle/tuning.js';
import { SURFACES } from '../src/vehicle/tire.js';
await RAPIER.init();
const H = 1 / 240;
const carParams = () => { if (!process.env.CAR) return makeCarParams('defender'); useCar(process.env.CAR); return applySetup(makeCarParams(), clone(STOCK)); };
const surf = process.argv[2] || 'dirt';

function make() {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.timestep = H;
  const n = 200, N = n + 1;
  world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, new Float32Array(N * N), { x: 8000, y: 1, z: 8000 }));
  world.step();
  const v = new Vehicle(RAPIER, world, carParams(), { position: { x: 0, y: 0.12, z: 3500 }, surfaceAt: () => SURFACES[surf] });
  return { world, v };
}
// keys(t, v) -> { w, s }
function sim(secs, keys, every = 0.25, label = '') {
  const { world, v } = make();
  let thr = 0, brk = 0;
  const rows = [];
  const marks = {};
  for (let i = 0; i < secs * 240; i++) {
    const t = i * H;
    const k = keys(t, v, marks);
    thr = k.w ? Math.min(1, thr + 2.2 * H) : Math.max(0, thr - 5 * H);
    brk = k.s ? Math.min(1, brk + 3.5 * H) : Math.max(0, brk - 6 * H);
    if (k.thr != null) thr = k.thr;
    v.step(H, { throttle: thr, brake: brk, steer: 0, clutch: 0, handbrake: 0, analogSteer: false });
    world.step();
    if (k.log && i % Math.round(every * 240) === 0) {
      const d = v.drivetrain;
      const ax = v.accel.dot(v.fwd) / 9.81;
      rows.push(`${t.toFixed(2).padStart(6)} ${(v.speed * 3.6).toFixed(1).padStart(6)} km/h  ax ${ax.toFixed(2).padStart(5)} g  ${d.gearLabel().padEnd(3)} ${d.rpm.toFixed(0).padStart(5)} rpm  thr ${thr.toFixed(2)} brk ${brk.toFixed(2)} lock ${d.lockup.toFixed(1)} pitch ${(Math.asin(v.fwd.y) * 57.3).toFixed(1)}${v.tcActive > 0 ? ' TC' : ''}${v.absActive > 0 ? ' ABS' : ''}`);
    }
  }
  console.log(label);
  console.log(rows.join('\n'));
  return { v, marks };
}

const what = process.argv[3] || 'launch,kick,lift,brake';
if (what.includes('launch')) sim(14, t => ({ w: t > 1, log: t > 0.9 }), 0.5, `--- launch: W held from t = 1 (${surf})`);
if (what.includes('kick')) sim(22, (t, v) => ({ w: t > 16, thr: t <= 16 ? Math.max(0, Math.min(1, (60 - v.speed * 3.6) * 0.3 + 0.15)) : null, log: t > 15.5 && t < 20 }), 0.125, '--- kickdown: steady 60 km/h, W held from t = 16');
if (what.includes('lift')) sim(26, (t, v) => ({ w: false, thr: t <= 18 ? Math.max(0, Math.min(1, (80 - v.speed * 3.6) * 0.3 + 0.2)) : null, log: t > 17.5 }), 0.5, '--- lift-off from 80 km/h at t = 18');
if (what.includes('brake')) {
  const r = sim(24, (t, v, m) => { if (t > 18 && m.z0 == null) { m.z0 = v.pos.z; m.v0 = v.speed; } if (m.z0 != null && m.z1 == null && v.speed < 0.3) { m.z1 = v.pos.z; m.t1 = t; } return { w: false, s: t > 18, thr: t <= 18 ? Math.max(0, Math.min(1, (80 - v.speed * 3.6) * 0.3 + 0.2)) : null, log: t > 17.8 && t < 22 }; }, 0.25, '--- full brake (S) from 80 km/h at t = 18');
  const m = r.marks;
  if (m.z1 != null) console.log(`stopped from ${(m.v0 * 3.6).toFixed(0)} km/h in ${Math.abs(m.z1 - m.z0).toFixed(1)} m, ${(m.t1 - 18).toFixed(2)} s`);
}
