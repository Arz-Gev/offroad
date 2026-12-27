import { RoadGraph } from '../../src/traffic/graph.js';
import { fromNet } from '../../src/traffic/sources.js';
import { TrafficSim, WRECK } from '../../src/traffic/sim.js';
import { testNet } from './testnet.mjs';

const { RoadNet } = await import(process.env.ROADNET || '../../src/world/region/roadNet.js');
const graph = new RoadGraph().sync(fromNet(new RoadNet(testNet()))), lane = (id, dir) => graph.edges.get(id).lanes.find(l => l.dir === dir);
const box = (o, L, W) => [[L, W], [L, -W], [-L, -W], [-L, W]].map(([a, b]) => [o.x + o.hx * a - o.hz * b, o.z + o.hz * a + o.hx * b]);
const meet = (a, b) => { const A = box(a, a.half ?? a.long / 2, a.wide / 2), B = box(b, b.half ?? b.long / 2, b.wide / 2); for (const [ux, uz] of [[a.hx, a.hz], [-a.hz, a.hx], [b.hx, b.hz], [-b.hz, b.hx]]) { const p = A.map(([x, z]) => x * ux + z * uz), q = B.map(([x, z]) => x * ux + z * uz); if (Math.max(...p) < Math.min(...q) || Math.max(...q) < Math.min(...p)) return false; } return true; };
let bad = 0;
function run(name, { from, dir = 1, s0, d = 0, speed = 0, flip = 1, secs = 240, hour = 13, amount = 1.2, wreck = false, want, share = 0 }) {
  const out = [];
  for (const seed of [1, 2, 3]) {
    const L = lane(from, dir), sim = new TrafficSim(graph, { seed, hour, amount, most: 45 }), o = {}, me = { long: 4.6, wide: 2, vx: 0, vz: 0 };
    let v = speed, s = s0, path = L, hits = new Set(), wide = 0, passed = 0, nearest = 99, last = new Map(), queue = 0, horn = 0;
    const put = () => { path.at(s, o); me.x = o.x - o.hz * d; me.z = o.z + o.hx * d; me.hx = o.hx * flip; me.hz = o.hz * flip; me.vx = me.hx * v; me.vz = me.hz * v; me.y = o.y; };
    put();
    sim.eye = { x: me.x, y: 0, z: me.z };
    if (!wreck) sim.others.push(me);
    sim.reset();
    let w = null;
    if (wreck) { w = sim.make(L, s0, 'sedan'); w.state = WRECK; w.v = 0; w.hazard = true; }
    const dt = 1 / 60;
    for (let t = 0; t < secs; t += dt) {
      let room = 99;
      if (speed && flip > 0) for (const c of sim.cars) { const dx = c.x - me.x, dz = c.z - me.z, al = dx * me.hx + dz * me.hz; if (al > 0 && al < 60 && Math.abs(-dx * me.hz + dz * me.hx) < 1.9 && c.hx * me.hx + c.hz * me.hz > 0.3) room = Math.min(room, al - c.half - 2.3); }
      v += Math.max(-6 * dt, Math.min(2 * dt, Math.min(speed, Math.sqrt(Math.max(0, 8 * (room - 3)))) - v));
      s += v * flip * dt;
      if (s > path.len - 30 || s < 30) break;
      put();
      sim.eye = { x: me.x, y: 0, z: me.z };
      sim.step(dt);
      horn += sim.events.length; sim.events.length = 0;
      const T = wreck ? w : me;
      for (const c of sim.cars) {
        if (c === w) continue;
        const dx = c.x - T.x, dz = c.z - T.z, r = Math.hypot(dx, dz);
        if (r > 40) continue;
        const al = dx * T.hx + dz * T.hz, was = last.get(c.id);
        if (was !== undefined && was * al < 0 && r < 8) passed++;
        last.set(c.id, al);
        if (r < 12 && meet(c, T) && !hits.has(c.id)) { hits.add(c.id); if (c.K.big) wide++; if (process.env.TRACE) console.log('  hit', name, seed, t.toFixed(1), c.id, c.K.id, 'v', c.v.toFixed(1), 'a', c.a.toFixed(1), 'd', c.d.toFixed(2), 'dT', c.dT.toFixed(2), 'al', al.toFixed(1), c.why, 'pass', c.pass && { b: c.pass.beside, st: c.pass.stopped, d: c.pass.d }); }
        if (r < 30 && c.v < 0.3) queue += dt;
      }
    }
    sim.clear();
    out.push({ seed, wide, touches: hits.size, passed, horns: horn, 'waiting near s': Math.round(queue) });
  }
  const bump = out.reduce((n, r) => n + r.touches, 0), over = out.reduce((n, r) => n + r.passed, 0), big = out.reduce((n, r) => n + r.wide, 0), ok = bump - big <= share * over && (share || !big) && (want === undefined || over >= want);
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: touches ${bump}${big ? ` (${big} by lorries and coaches)` : ''}, went past ${over}, horns ${out.map(r => r.horns)}, waiting near ${out.map(r => r['waiting near s'])} s`);
}
run('stopped in the lane, main road', { from: 'A1', s0: 1000, want: 6 });
run('stopped half on the verge', { from: 'A1', s0: 1000, d: 1.6, want: 6 });
run('stopped across the lane in town', { from: 'M1', s0: 45, secs: 200, want: 3 });
run('crawling at 25 km/h', { from: 'A2', s0: 60, speed: 7, want: 1, amount: 1.8 });
run('driving at 60 km/h', { from: 'A1', s0: 100, speed: 16.7, secs: 120 });
run('wrong way in their lane at 40 km/h', { from: 'A1', s0: 2200, flip: -1, speed: 11, secs: 150, amount: 1.8, share: 0.05 });
run('wrong way in their lane at 80 km/h', { from: 'A1', s0: 2200, flip: -1, speed: 22, secs: 90, amount: 1.8, share: 0.05 });
run('a wreck in the lane', { from: 'A1', s0: 1000, wreck: true, want: 6 });
process.exit(bad ? 1 : 0);
