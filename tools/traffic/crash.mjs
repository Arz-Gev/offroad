import RAPIER from '@dimforge/rapier3d-compat';
import { Vehicle } from '../../src/vehicle/Vehicle.js';
import { makeCarParams } from '../../src/vehicle/carParams.js';
import { SURFACES } from '../../src/vehicle/tire.js';
import { RoadGraph } from '../../src/traffic/graph.js';
import { TrafficSim, DRIVE } from '../../src/traffic/sim.js';
import { Bodies } from '../../src/traffic/body.js';
import { Crashes } from '../../src/traffic/crash.js';

const H = 1 / 240;
await RAPIER.init();
const line = (id, a, b, x0, z0, x1, z1) => { const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 2) + 1, f = (p, q) => Float64Array.from({ length: n }, (_, i) => p + (q - p) * i / (n - 1)); return { id, a, b, xs: f(x0, x1), ys: new Float64Array(n), zs: f(z0, z1), width: 7.9, laneW: 3.5, rank: 5, limit: 22, paved: true }; };
let bad = 0;
export function crash(name, { car = 'defender', kind = 'sedan', kmh = 50, their = 0, facing = 1, offset = 0, side = false, secs = 5, gap = 0, want = {} }) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.timestep = H;
  const N = 200, S = 600;
  world.createCollider(RAPIER.ColliderDesc.heightfield(N, N, new Float32Array((N + 1) * (N + 1)), { x: S, y: 1, z: S }).setFriction(0.9));
  world.step();
  const graph = new RoadGraph().sync({ nodes: [], edges: [side ? line('r', 'a', 'b', -250, -30, 250, -30) : line('r', 'a', 'b', -1.75, 250, -1.75, -250)] });
  const sim = new TrafficSim(graph, { seed: 4, amount: 0 }), bodies = new Bodies({ RAPIER, world, origin: { x: 0, z: 0 }, ground: () => 0, grip: () => 0.95 }), crashes = new Crashes(sim, bodies);
  const v = new Vehicle(RAPIER, world, makeCarParams(car), { position: { x: offset + (facing < 0 ? -3.5 : 0), y: 0.1, z: 0 }, surfaceAt: () => SURFACES.asphalt });
  const me = { x: 0, z: 0, vx: 0, vz: 0, hx: 0, hz: -1, long: 4.4, wide: 2 }, raw = { throttle: 0, brake: 0, steer: 0, clutch: 0, handbrake: 0 };
  v.drivetrain.setSelector('N');
  for (let i = 0; i < 0.5 / H; i++) { v.step(H, raw); world.step(); }
  const lane = graph.edges.get('r').lanes.find(l => (side ? l.hx[5] > 0 : l.hz[5] * -1 * facing > 0));
  lane.vs.fill(Math.max(0.01, their / 3.6)); lane.limit = 0.01;
  const at = lane.nearest(side ? -their / 3.6 * (30 / (kmh / 3.6)) + 1 : 0, side ? -30 : gap ? -gap : their ? -30 : -9).s, c = sim.make(lane, at, kind);
  c.v = their / 3.6; c.pace = 1; c.bias = c.d = c.dT = 0; sim.place(c); bodies.add(c, c.v);
  const vx = kmh / 3.6;
  v.body.setLinvel({ x: 0, y: 0, z: -vx }, true); for (let k = 2; k < v.drivetrain.nB; k++) v.drivetrain.w[k] = vx / v.R; v.hits.reset(); v.hits.time = 1;
  let t0 = null, gMe = 0, gThem = 0, wild = 0, heavy = 0;
  const p0 = [], was = [0, 0], them0 = c.body.linvel(), E0 = 0.5 * v.totalMass * vx * vx + 0.5 * c.K.mass * c.v * c.v;
  let mom = null;
  for (let i = 0; i < secs / H; i++) {
    const a = v.body.linvel(), b = c.body.linvel();
    v.step(H, raw); bodies.step(H); crashes.feel(v, H); world.step(); bodies.track();
    if (i % 4 === 3) { me.x = v.pos.x; me.z = v.pos.z; me.vx = v.vel.x; me.vz = v.vel.z; if (c.body) bodies.settle(c, 4 * H); crashes.update(4 * H); sim.step(4 * H); sim.events.length = 0; }
    if (!c.body) break;
    const a1 = v.body.linvel(), b1 = c.body.linvel(), da = Math.hypot(a1.x - a.x, a1.y - a.y, a1.z - a.z) / H / 9.81, db = Math.hypot(b1.x - b.x, b1.y - b.y, b1.z - b.z) / H / 9.81;
    if (t0 === null && v.crush.load > 0) t0 = i * H;
    gMe = Math.max(gMe, da); gThem = Math.max(gThem, db);
    if (t0 !== null && mom === null && i * H > t0 + 0.25) mom = [Math.hypot(a1.x, a1.z), Math.hypot(b1.x, b1.z), b1.z, a1.z];
    if (![a1.x, a1.y, a1.z, b1.x, b1.y, b1.z].every(Number.isFinite) || Math.hypot(b1.x, b1.y, b1.z) > 60 || b1.y > 8) wild++;
  }
  const q = c.body?.rotation(), up = q ? 1 - 2 * (q.x * q.x + q.z * q.z) : 1, E1 = mom ? 0.5 * v.totalMass * mom[0] ** 2 + 0.5 * c.K.mass * mom[1] ** 2 : E0;
  const res = { me: `${kmh} -> ${mom ? (mom[0] * 3.6).toFixed(0) : '?'} km/h`, them: `${their} -> ${mom ? (mom[1] * 3.6).toFixed(0) : '?'} km/h`, lost: `${(100 * (1 - E1 / E0)).toFixed(0)} %`, 'peak g': `${gMe.toFixed(0)} / ${gThem.toFixed(0)}`, 'my dent cm': (v.crush.worst * 100).toFixed(0), 'their dents': (c.dents || []).map(d => (d.deep * 100).toFixed(0)).join(' '), state: ['drives on', 'wreck', 'pulled over', 'home'][c.state], up: up.toFixed(2) };
  const ok = !wild && mom && E1 < E0 * 1.02 && (want.state === undefined || want.state.includes(c.state));
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ` + Object.entries(res).map(([k, x]) => `${k} ${x}`).join(', '));
  world.free();
}
crash('touch at 5 km/h from behind', { kmh: 6, secs: 8, gap: 5.2, want: { state: [0, 2] } });
crash('rear-end at 30', { kmh: 30, secs: 9, want: { state: [1, 2] } });
crash('rear-end at 70', { kmh: 70, want: { state: [1] } });
crash('rear-end at 70, they do 50', { kmh: 70, their: 50, gap: 9, secs: 6, want: { state: [1, 2] } });
crash('head-on, 50 and 50', { kmh: 50, their: 50, facing: -1, want: { state: [1] } });
crash('head-on, 90 and 80, half offset', { kmh: 90, their: 80, facing: -1, offset: 0.9, want: { state: [1] } });
crash('into the side at 60', { kmh: 60, their: 30, side: true, want: { state: [1] } });
crash('into a lorry from behind at 60', { kmh: 60, kind: 'lorry' });
crash('head-on with a timber truck, 60 and 60', { kmh: 60, their: 60, facing: -1, kind: 'timber' });
crash('BTR into a hatchback at 50', { car: 'btr80', kmh: 50, kind: 'hatch' });
crash('Lancia into a van at 50', { car: 'lancia', kmh: 50, kind: 'van' });
process.exit(bad ? 1 : 0);
