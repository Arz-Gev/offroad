import RAPIER from '@dimforge/rapier3d-compat';
import { RoadGraph } from '../../src/traffic/graph.js';
import { fromNet } from '../../src/traffic/sources.js';
import { TrafficSim, BODY } from '../../src/traffic/sim.js';
import { Bodies } from '../../src/traffic/body.js';
import { testNet, land } from './testnet.mjs';

const { RoadNet } = await import(process.env.ROADNET || '../../src/world/region/roadNet.js');
await RAPIER.init();
const graph = new RoadGraph().sync(fromNet(new RoadNet(testNet())));
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }), h = world.timestep = 1 / 240;
const origin = { x: 0, z: 0 }, MIN = +(process.env.MIN || 4), WET = +(process.env.WET || 0), KIND = process.env.KIND;
const sim = new TrafficSim(graph, { seed: +(process.env.SEED || 3), hour: 8, amount: 1.4, most: 50 }), bodies = new Bodies({ RAPIER, world, origin, ground: (x, z) => land(x, z), grip: () => (WET ? 0.62 : 0.95), blocked: null });
sim.wet = WET; sim.onRemove = c => bodies.remove(c);
let path = graph.edges.get(process.env.ROAD || 'A2').lanes[0], s = 100;
const eye = { x: 0, y: 0, z: 0, vx: 0, vz: 0 }, o = {};
path.at(s, o); sim.eye = { x: o.x, y: 0, z: o.z }; sim.reset();
let n = 0, off = 0, worst = 0, lost = 0, tip = 0, lat = 0, sum = 0, ms = 0, frames = 0, most = 0, late = 0, slide = 0, bounce = 0, hits = 0;
const route = [path];
for (let t = 0; t < MIN * 60; t += 1 / 60) {
  s += 14 / 60;
  while (s > path.len) { s -= path.len; const nx = path.link ? path.b : path.next[Math.floor(sim.rnd() * path.next.length)]; if (!nx) { path = graph.edges.get('A2').lanes[0]; s = 0; } else path = nx; }
  path.at(s, o);
  sim.eye.x = o.x; sim.eye.z = o.z;
  const who = [{ x: o.x, z: o.z, vx: o.hx * 14, vz: o.hz * 14 }];
  bodies.choose(sim.cars, who, () => true);
  const t0 = performance.now();
  for (let k = 0; k < 4; k++) { bodies.step(h); world.step(); }
  bodies.track();
  for (const c of [...bodies.live]) bodies.settle(c, 1 / 60);
  ms += performance.now() - t0; frames++;
  most = Math.max(most, bodies.live.length);
  hits += bodies.hits.length; if (process.env.TRACE && bodies.hits.length) for (const q of bodies.hits) console.log('hit', t.toFixed(1), q.car.id, q.car.K.id, q.dv.toFixed(2), 'v', q.car.v.toFixed(1)); bodies.hits.length = 0;
  sim.step(1 / 60);
  for (const c of bodies.live) {
    const e = Math.abs(c.d - c.ref), v = c.body.linvel(), side = Math.abs(-v.x * c.hz + v.z * c.hx);
    n++; sum += e; if (e > 0.35) { off++; if (process.env.TRACE === 'off' && e > 0.6 && !c.told) { c.told = 1; console.log('off', t.toFixed(1), c.id, c.K.id, 'v', c.v.toFixed(1), 'd', c.d.toFixed(2), 'ref', c.ref.toFixed(2), 'k', (1 / Math.abs(c.plan[0].k[Math.min(c.plan[0].n - 1, Math.round(c.s / c.plan[0].step))])).toFixed(0), c.plan[0].link, 'steer', c.steer.toFixed(2)); } } worst = Math.max(worst, e); if (c.lost > 0) lost++; if (c.tipped > 0) tip++; lat = Math.max(lat, side); if (side > 1) slide++; bounce = Math.max(bounce, Math.abs(v.y));
  }
}
console.log(`${MIN} min, up to ${most} bodies: mean off line ${(sum / n).toFixed(3)} m, over 0.35 m ${(100 * off / n).toFixed(2)} %, worst ${worst.toFixed(2)} m, lost ${lost}, tipped ${tip}, side slip over 1 m/s ${(100 * slide / n).toFixed(2)} % (most ${lat.toFixed(1)}), knocks ${hits}, ${(ms / frames).toFixed(2)} ms a frame`);
process.exit(lost || tip ? 1 : 0);
