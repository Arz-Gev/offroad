import RAPIER from '@dimforge/rapier3d-compat';
import { readFileSync } from 'node:fs';
import { RoadGraph, onRoad } from '../../src/traffic/graph.js';
import { fromNet } from '../../src/traffic/sources.js';
import { TrafficSim, WRECK, PULLED } from '../../src/traffic/sim.js';
import { Bodies } from '../../src/traffic/body.js';
import { Crashes } from '../../src/traffic/crash.js';
import { openRegion } from '../../src/world/region/data.js';
import { RegionWorld } from '../../src/world/region/world.js';
import { RegionTerrain } from '../../src/world/region/terrain.js';

const env = process.env, [OX, OZ] = (env.WIN || '512,0').split(',').map(Number), MIN = +(env.MIN || 5), NODES = env.NODES?.split(','), TRACE = env.TRACE, dir = new URL('../../public/region/', import.meta.url), raw = f => readFileSync(new URL(f, dir)), json = f => JSON.parse(raw(f)), bin = f => new Uint8Array(raw(f)).buffer;
await RAPIER.init();
const land = new RegionWorld(await openRegion({ land: bin('land.bin'), cover: bin('cover.bin'), roads: json('roads.json'), water: json('water.json'), places: json('places.json') })), make = (x, z) => new RegionTerrain(land, x, z);
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }), h = world.timestep = 1 / 240, origin = { x: OX, z: OZ }, HALL = (0x0001 << 16) | 0xffff, graph = new RoadGraph().sync(fromNet(land.net)), WET = +(env.WET || 0);
let t = null;
const window_ = (x, z) => { if (t && origin.x === x && origin.z === z) return; if (t) world.removeCollider(t.collider, false); origin.x = x; origin.z = z; t = make(x, z); t.createCollider(RAPIER, world, HALL); };
let bad = 0, all = 0;
const spots = env.DRIVE ? env.DRIVE.split(',').flatMap(id => { const l = graph.edges.get(id).lanes[0], n = Math.max(1, Math.ceil(l.len / 640)); return Array.from({ length: n }, (_, k) => { const q = l.at(l.len * (k + 0.5) / n, {}); return { id: `${id} ${k + 1}/${n}`, edges: [], x: q.x, y: q.y, z: q.z, lane: l, s0: l.len * k / n, s1: l.len * (k + 1) / n }; }); }) : [...graph.nodes.values()].filter(n => n.busy && (NODES ? NODES.includes(n.id) : Math.abs(n.x - OX) < 440 && Math.abs(n.z - OZ) < 440));
for (const node of spots) {
  const here = NODES || node.lane, OX = here ? Math.round(node.x / 128) * 128 : origin.x, OZ = here ? Math.round(node.z / 128) * 128 : origin.z;
  window_(OX, OZ);
  const sim = new TrafficSim(graph, { seed: +(env.SEED || 3), hour: +(env.HOUR || 8), amount: 1.3, most: 48 }), floor = (x, z, y, c) => { const P = c.plan[0], s = c.s + (x + OX - c.x) * c.hx + (z + OZ - c.z) * c.hz; const q = P.at(Math.max(0, Math.min(P.len, s)), {}); return P.onDeck(s) || Math.abs(x) > 508 || Math.abs(z) > 508 ? q.y : onRoad(q, x + OX, z + OZ, t.surfaceHeight(x, z)); };
  const bodies = new Bodies({ RAPIER, world, origin, ground: floor, grip: () => 0.95 - 0.33 * WET, blocked: null }), crashes = new Crashes(sim, bodies);
  sim.wet = WET; sim.onRemove = c => bodies.remove(c); sim.eye = { x: node.x, y: node.y, z: node.z }; sim.reset();
  const who = [{ x: node.x, z: node.z, vx: 0, vz: 0 }], seen = new Set(), log = [];
  let passed = new Set(), off = 0, n = 0;
  for (let T = 0; T < (node.lane ? (node.s1 - node.s0) / 11 : MIN * 60); T += 1 / 60) {
    if (node.lane) { const q = node.lane.at(node.s0 + T * 11, {}); node.x = who[0].x = sim.eye.x = q.x; node.z = who[0].z = sim.eye.z = q.z; who[0].vx = q.hx * 11; who[0].vz = q.hz * 11; }
    bodies.choose(sim.cars, who, (x, z) => Math.abs(x) < 505 && Math.abs(z) < 505);
    for (let k = 0; k < 4; k++) { bodies.step(h); world.step(); }
    bodies.track();
    for (const c of [...bodies.live]) bodies.settle(c, 1 / 60);
    for (const { car: c, dv } of bodies.hits) {
      const with_ = new Set();
      if (c.body) for (let i = 0; i < c.body.numColliders(); i++) world.contactPairsWith(c.body.collider(i), q => { const p = q.parent(); const o = p && bodies.byHandle.get(p.handle); with_.add(o ? `${o.K.id} ${o.id} (v ${o.v.toFixed(1)} s ${o.s.toFixed(1)}/${o.plan[0].len.toFixed(1)} d ${o.d.toFixed(2)} ${o.plan[0].link ? `${o.plan[0].a.edge.id}>${o.plan[0].b.edge.id}` : o.plan[0].edge.id} ${o.why})` : 'ground'); });
      log.push([T.toFixed(0), c.id, c.K.id, 'dv', dv.toFixed(1), 'v', c.v.toFixed(1), 'd', c.d.toFixed(2), 'ref', c.ref.toFixed(2), 's', c.s.toFixed(1), c.why, c.plan[0].link ? `${c.plan[0].a.edge.id}>${c.plan[0].b.edge.id} tight ${c.plan[0].tight.toFixed(1)}` : c.plan[0].edge.id, `with ${[...with_].join(' + ')}`].join(' '));
    }
    crashes.update(1 / 60);
    sim.step(1 / 60);
    for (const c of bodies.live) { n++; if (Math.abs(c.d - c.ref) > 0.7) off++; if (Math.hypot(c.x - node.x, c.z - node.z) < 12) passed.add(c.id); if ((c.state === WRECK || c.state === PULLED) && !seen.has(c.id)) { seen.add(c.id); log.push(`      ${T.toFixed(0)} ${c.K.id} ${c.id} ${c.state === WRECK ? 'WRECK' : 'pulled over'} lost ${(c.lost || 0).toFixed(1)}`); } }
    for (const c of [...sim.cars]) if (seen.has(c.id) && c.body && c.v < 0.2 && (c.gone = (c.gone || 0) + 1) > 240) sim.remove(c);
    sim.events.length = 0;
  }
  sim.clear(); bodies.clear?.();
  bad += seen.size; all += passed.size;
  console.log(`${seen.size ? 'FAIL' : 'ok  '} ${node.id} (${node.edges.length} arms): ${passed.size} cars through, crashed ${seen.size}, knocks ${log.length}, over 0.7 m off line ${(100 * off / Math.max(1, n)).toFixed(2)} %`);
  if (TRACE) for (const l of log.slice(0, +TRACE)) console.log('   ', l);
}
console.log(`${spots.length} junctions, ${all} cars through, ${bad} crashed`);
process.exit(bad ? 1 : 0);
