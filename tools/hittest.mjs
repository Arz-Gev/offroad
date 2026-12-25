import RAPIER from '@dimforge/rapier3d-compat';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { makeCarParams } from '../src/vehicle/carParams.js';
import { SURFACES } from '../src/vehicle/tire.js';

const H = 1 / 240, car = process.argv[2] || 'defender';
await RAPIER.init();

function run(name, { kmh = 0, drop = 0, block = null, bumps = 0, secs = 3, roll = 0, surf = SURFACES.dirt }) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.timestep = H;
  const N = 200, S = 200, ht = new Float32Array((N + 1) * (N + 1));
  if (bumps) for (let i = 0; i < ht.length; i++) ht[i] = bumps * (Math.sin(i * 1.7) * 0.5 + Math.sin(i * 0.31 + 2) * 0.5);
  world.createCollider(RAPIER.ColliderDesc.heightfield(N, N, ht, { x: S, y: 1, z: S }));
  const mats = new Map();
  if (block) { const c = world.createCollider(block.shape.setTranslation(...block.at)); mats.set(c.handle, block.surf); }
  world.step();
  const v = new Vehicle(RAPIER, world, makeCarParams(car), { position: { x: 0, y: 0.15 + drop + bumps, z: 0 }, surfaceAt: c => (c && mats.get(c.handle)) || surf });
  v.drivetrain.setSelector('N');
  const raw = { throttle: 0, brake: 0, steer: 0, clutch: 0, handbrake: 0 }, out = [];
  let rub = 0;
  for (let i = 0; i < (secs + 1) / H; i++) {
    if (i === 1 / H && !drop) { v.body.setLinvel({ x: 0, y: 0, z: -kmh / 3.6 }, true); if (roll) v.body.setAngvel({ x: 0, y: 0, z: roll }, true); for (let k = 2; k < v.drivetrain.nB; k++) v.drivetrain.w[k] = kmh / 3.6 / v.R; v.hits.reset(); v.hits.time = 1; }
    v.step(H, raw); world.step();
    rub = Math.max(rub, v.hits.rub.hard + v.hits.rub.wood + v.hits.rub.soft);
    if (i % 4 === 3) for (const e of v.hits.take()) out.push(`${(i * H - 1).toFixed(2)}s ${e.kind}/${e.mat} ${e.s.toFixed(1)}`);
  }
  console.log(`${name}: ${out.length} hits, scrape up to ${(rub / 1000).toFixed(1)} kW\n   ${out.slice(0, 14).join(', ')}${out.length > 14 ? ' ...' : ''}`);
  world.free();
}

const wall = (surf, x = 0) => ({ shape: RAPIER.ColliderDesc.cuboid(2, 1.5, 0.5), at: [x, 1.5, -12], surf });
const tree = x => ({ shape: RAPIER.ColliderDesc.cylinder(4, 0.22), at: [x, 4, -12], surf: SURFACES.wood });
run('flat road at 60 km/h', { kmh: 60, secs: 4 });
run('rough ground at 35 km/h', { kmh: 35, bumps: 0.09, secs: 5 });
run('wall at 5 km/h', { kmh: 5, block: wall(SURFACES.rock), secs: 10 });
run('wall at 25 km/h', { kmh: 25, block: wall(SURFACES.rock) });
run('wall at 70 km/h', { kmh: 70, block: wall(SURFACES.concrete) });
run('tree at 30 km/h, on the corner', { kmh: 30, block: tree(0.6) });
run('along a wall at 40 km/h', { kmh: 40, block: { ...wall(SURFACES.rock, 2.86) }, secs: 3 });
run('drop from 1 m', { drop: 1 });
run('drop from 3 m', { drop: 3 });
run('rolled over', { roll: 7, secs: 4 });
