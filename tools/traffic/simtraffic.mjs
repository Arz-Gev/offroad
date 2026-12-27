import fs from 'node:fs';
import { RoadGraph } from '../../src/traffic/graph.js';
import { fromNet } from '../../src/traffic/sources.js';
import { TrafficSim, DRIVE, HOME } from '../../src/traffic/sim.js';
import { testNet } from './testnet.mjs';

const { RoadNet } = await import(process.env.ROADNET || '../../src/world/region/roadNet.js');
const file = process.env.ROADS, data = file ? JSON.parse(fs.readFileSync(file)) : testNet();
const net = new RoadNet(data), graph = new RoadGraph().sync(fromNet(net));
const MIN = +(process.env.MIN || 60), HOUR = process.env.HOUR ? process.env.HOUR.split(',').map(Number) : [8, 13, 23], SEED = +(process.env.SEED || 1), MOST = +(process.env.MOST || 48), TRACE = process.env.TRACE;
let bad = 0;

const corners = c => { const L = c.half, W = c.wide / 2; return [[L, W], [L, -W], [-L, -W], [-L, W]].map(([a, b]) => [c.x + c.hx * a - c.hz * b, c.z + c.hz * a + c.hx * b]); };
export function overlap(a, b, slack = 0) {
  const A = corners(a), B = corners(b);
  for (const [ux, uz] of [[a.hx, a.hz], [-a.hz, a.hx], [b.hx, b.hz], [-b.hz, b.hx]]) {
    const p = A.map(([x, z]) => x * ux + z * uz), q = B.map(([x, z]) => x * ux + z * uz);
    if (Math.max(...p) - slack < Math.min(...q) || Math.max(...q) - slack < Math.min(...p)) return false;
  }
  return true;
}

let km = 0;
for (const e of graph.edges.values()) km += e.len / 1000;
console.log(`network: ${graph.edges.size} roads, ${km.toFixed(1)} km, ${[...graph.nodes.values()].filter(n => n.busy).length} junctions`);

for (const hour of HOUR) {
  const at = (process.env.AT || '0,0').split(',').map(Number), sim = new TrafficSim(graph, { seed: SEED, most: MOST, hour, amount: +(process.env.AMOUNT || 1) });
  sim.eye = { x: at[0], y: 0, z: at[1] }; sim.dark = hour > 20 || hour < 6 ? 1 : 0;
  sim.reset();
  const hits = new Set(), stuck = new Map(), off = new Map(), why = {}, dt = 1 / 30;
  let worst = 0, speed = 0, n = 0, hard = 0, lat = 0, latN = 0, run = 0, off2 = 0, most = 0, ms = 0, waits = 0, trips = 0, jump = 0;
  const last = new Map(), tape = [];
  for (let t = 0; t < MIN * 60; t += dt) {
    const t0 = performance.now();
    sim.step(dt); sim.events.length = 0;
    ms += performance.now() - t0; run++;
    const C = sim.cars;
    most = Math.max(most, C.length);
    if (TRACE === 'tape') { tape.push([t, C.map(c => [c.id, c.K.id, c.v.toFixed(1), c.a.toFixed(1), c.plan[0].link ? `>${c.plan[0].b.edge.id}` : c.plan[0].edge.id, c.s.toFixed(1), (c.plan[0].len - c.s).toFixed(1), c.why, c.claim ? `claim ${c.claim.a.edge.id}>${c.claim.b.edge.id}` : '', c.wait.toFixed(1), c.halted ? 'halted' : '', c.lead?.id ?? '', c.pass ? 'pass' : '', c.d.toFixed(1)])]); if (tape.length > 180) tape.shift(); }
    for (const c of C) {
      const w = last.get(c.id);
      if (w) { const d = Math.hypot(c.x - w[0], c.z - w[1]); if (d > c.v * dt + 0.25) { jump++; if (TRACE === 'jump' && jump < 20) console.log('jump', c.id, c.K.id, d.toFixed(2), 'v', c.v.toFixed(1), c.plan[0].link, c.s.toFixed(1)); } w[0] = c.x; w[1] = c.z; } else last.set(c.id, [c.x, c.z]);
      speed += c.v; n++;
      if (c.a < -4.5) { hard++; why[c.why] = (why[c.why] || 0) + 1; }
      const g = c.v * c.v * Math.abs(c.k); lat = Math.max(lat, g); if (g > 4) latN++;
      const P = c.plan[0], e = c.d + c.wide / 2 - P.right, e2 = -c.d + c.wide / 2 - P.left;
      if (Math.max(e, e2) > 0.05) off2++;
      if (c.state === DRIVE && c.v < 0.3) { const s = (stuck.get(c.id) || 0) + dt; stuck.set(c.id, s); waits += dt; if (s > worst) worst = s; if (TRACE === 'stuck' && s > 90 && s - dt <= 90) console.log('stuck', c.id, c.K.id, c.why, 'link', !!c.plan[0].link, 'left', (c.plan[0].len - c.s).toFixed(1), 'lead', c.lead?.id, c.leadGap.toFixed(1), 'claim', !!c.claim, 'at', c.x.toFixed(0), c.z.toFixed(0), c.plan[0].edge?.id, 'halt', c.plan[0].halt, c.halted, 'claims', c.plan[1]?.node?.claims.map(q => q.id)); } else stuck.set(c.id, 0);
    }
    if (run % 3 === 0) for (let i = 0; i < C.length; i++) for (let j = i + 1; j < C.length; j++) {
      const a = C[i], b = C[j];
      if (Math.abs(a.x - b.x) > 14 || Math.abs(a.z - b.z) > 14 || Math.abs(a.y - b.y) > 2.2) continue;
      const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      if (!hits.has(key) && overlap(a, b, 0.05)) { hits.add(key); if (TRACE === 'tape' && hits.size < 6) { console.log('--- hit', t.toFixed(1), key); for (let q = 0; q < tape.length; q += 12) for (const r of tape[q][1]) if (r[0] === a.id || r[0] === b.id) console.log(tape[q][0].toFixed(1), r.join(' ')); } if (TRACE === 'hit') console.log('hit', t.toFixed(1), a.id, a.K.id, 'v', a.v.toFixed(1), 'd', a.d.toFixed(2), a.plan[0].link ? 'link' : a.plan[0].edge.id, a.s.toFixed(1), !!a.pass, a.why, '|', b.id, b.K.id, 'v', b.v.toFixed(1), 'd', b.d.toFixed(2), b.plan[0].link ? 'link' : b.plan[0].edge.id, b.s.toFixed(1), !!b.pass, b.why); }
    }
  }
  const stuckN = [...stuck.values()].filter(s => s > 90).length;
  console.log(`${String(hour).padStart(2)}:00  ${MIN} min  cars ${(n / run).toFixed(1)} (goal ${sim.goal.toFixed(1)}, most ${most})  made ${sim.stats.made}  mean ${(speed / n * 3.6).toFixed(0)} km/h  waiting ${(100 * waits / (n * dt)).toFixed(1)} %  longest wait ${worst.toFixed(0)} s  stuck ${stuckN}`);
  console.log(`       touches ${hits.size}  off the road ${(100 * off2 / n).toFixed(3)} %  hard braking ${(1000 * hard / n).toFixed(2)} per mille ${JSON.stringify(why)}  most side g ${(lat / 9.81).toFixed(2)}  over 0.41 g ${(1000 * latN / n).toFixed(2)} per mille  jumps ${jump}  overtakes ${sim.stats.passes}  ${(ms / run * 1000).toFixed(0)} us a step`);
  if (hits.size || stuckN || jump) bad++;
  sim.clear();
}
process.exit(bad ? 1 : 0);
