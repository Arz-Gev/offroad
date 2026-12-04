// The steering assist and the stability control on flat ground: keyboard moves at speed, per surface and mode.
//   node tools/steerassist.mjs [surfaces=dirt] [modes=strong] [speeds=60,100] [moves=tap,hold,flick,slalom,gas,lift,brake]
//   e.g. node tools/steerassist.mjs dirt,concrete strong,light,off 60,80
//   CAR=gclass|lancia|btr80   ESC=0 (stability control off)   TRACE=1 (ten lines a second)
//   SA_<key>= / ESC_<key>= (JSON): one of STEER_ASSIST.strong's / STABILITY's numbers for this run
// The keys are on or off, as in the game; the truck first reaches the speed in a straight line. Moves:
//   tap    a 0.15 s and a 0.3 s touch of the key (what a correction on a straight costs)
//   hold   the key held for 4 s: the turn it settles at, then the release
//   flick  1 s right, 1 s left (the keyboard correction that used to spin the truck)
//   slalom right / left every second for 8 s
//   gas    the key held, then the throttle floored as well
//   lift   the key held, then off the throttle;  brake: then the brake held for 1.5 s
// Prints: heading change, peak yaw rate, peak sideways g, peak roll, peak body slip angle, time with a wheel in
// the air, how long the truck took to settle after the last key, and ROLLED / SPUN.
import RAPIER from '@dimforge/rapier3d-compat';
import { Vehicle, STEER_ASSIST, STABILITY } from '../src/vehicle/Vehicle.js';
import { makeCarParams } from '../src/vehicle/carParams.js';
import { useCar, applySetup, STOCK, clone } from '../src/vehicle/tuning.js';
import { SURFACES } from '../src/vehicle/tire.js';
await RAPIER.init();
for (const k of Object.keys(STEER_ASSIST.strong)) if (process.env['SA_' + k]) STEER_ASSIST.strong[k] = JSON.parse(process.env['SA_' + k]);
for (const k of Object.keys(STABILITY)) if (process.env['ESC_' + k]) STABILITY[k] = JSON.parse(process.env['ESC_' + k]);
const H = 1 / 240;
const carParams = () => { if (!process.env.CAR) return makeCarParams('defender'); useCar(process.env.CAR); return applySetup(makeCarParams(), clone(STOCK)); };

// a move: ph (s since the speed was reached) -> { key: -1 | 0 | 1, w / s: throttle / brake key (null: hold the speed) }
const MOVES = {
  tap15: ph => ({ key: ph < 0.15 ? 1 : 0 }),
  tap30: ph => ({ key: ph < 0.30 ? 1 : 0 }),
  hold: ph => ({ key: ph < 4 ? 1 : 0 }),
  flick: ph => ({ key: ph < 1 ? 1 : ph < 2 ? -1 : 0 }),
  slalom: ph => ({ key: Math.floor(ph) % 2 ? -1 : 1 }),
  gas: ph => ({ key: ph < 4 ? 1 : 0, w: ph > 0.5 ? 1 : null }),
  lift: ph => ({ key: ph < 4 ? 1 : 0, w: ph > 1.5 ? 0 : null }),
  brake: ph => ({ key: ph < 4 ? 1 : 0, w: ph > 1.5 ? 0 : null, s: ph > 1.5 && ph < 3 ? 1 : 0 }),
};
const expand = list => list.flatMap(m => (m === 'tap' ? ['tap15', 'tap30'] : [m]));

function run(move, kmh, surf, mode) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.timestep = H;
  const n = 200, N = n + 1;
  world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, new Float32Array(N * N), { x: 4000, y: 1, z: 4000 }));
  world.step();
  const v = new Vehicle(RAPIER, world, carParams(), { position: { x: 0, y: 0.12, z: 1500 }, surfaceAt: () => SURFACES[surf] });
  v.steerAssist = mode;
  if (process.env.ESC === '0') v.esc = false;
  const o = { maxRoll: 0, maxYaw: 0, maxBeta: 0, maxAy: 0, lift: 0, rolled: false, spun: false, head: 0, settle: 0, esc: 0, rows: [] };
  let thr = 0, brk = 0, t0 = -1, head0 = 0, lastKey = 0;
  const T_ACC = 16, T_END = 8;
  for (let i = 0; i < 240 * (T_ACC + T_END); i++) {
    const t = i * H, sp = v.speed * 3.6;
    if (t0 < 0 && t > T_ACC) { t0 = t; head0 = v.yaw(); }
    const ph = t0 < 0 ? -1 : t - t0;
    const c = ph < 0 ? { key: 0 } : MOVES[move](ph);
    const key = c.key || 0;
    if (key) lastKey = ph;
    // the pedals: held at the speed until the move takes them (the keys' own ramps, src/input.js)
    if (c.w == null) thr = Math.max(0, Math.min(1, (kmh - sp) * 0.3 + 0.2)); else thr = c.w ? Math.min(1, thr + 2.2 * H) : Math.max(0, thr - 5 * H);
    brk = c.s ? Math.min(1, brk + 3.5 * H) : Math.max(0, brk - 6 * H);
    v.step(H, { throttle: thr, brake: brk, steer: key, clutch: 0, handbrake: 0, analogSteer: false });
    world.step();
    if (v.up.y < 0.4) { o.rolled = true; break; }
    if (ph < 0) continue;
    const vx = v.vel.dot(v.fwd), vy = v.vel.dot(v.right), r = v.angVel.dot(v.up) * 57.3;
    const beta = Math.atan2(vy, Math.abs(vx)) * 57.3, roll = Math.asin(Math.max(-1, Math.min(1, v.right.y))) * 57.3, ay = v.accel.dot(v.right) / 9.81;
    o.maxRoll = Math.max(o.maxRoll, Math.abs(roll)); o.maxYaw = Math.max(o.maxYaw, Math.abs(r));
    o.maxAy = Math.max(o.maxAy, Math.abs(ay));
    if (Math.abs(vx) > 3) o.maxBeta = Math.max(o.maxBeta, Math.abs(beta));
    if (Math.min(...v.wheels.map(w => w.FnAvg)) <= 0) o.lift += H;
    if (v.escActive > 0) o.esc += H;
    if (Math.abs(beta) > 45 && Math.abs(vx) > 3) o.spun = true;
    if (ph > lastKey && (Math.abs(r) > 1.5 || Math.abs(roll) > 0.8)) o.settle = ph - lastKey;
    let dh = v.yaw() - head0; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    o.head = dh * 57.3;
    if (process.env.TRACE && i % 24 === 0) o.rows.push(`  ${ph.toFixed(1).padStart(4)} key ${String(key).padStart(2)} wheel ${(v.steerAngle * 57.3).toFixed(1).padStart(5)}° ${sp.toFixed(0).padStart(3)} km/h  ${ay.toFixed(2).padStart(5)} g  yaw ${r.toFixed(1).padStart(6)}  slip ${beta.toFixed(1).padStart(5)}  roll ${roll.toFixed(1).padStart(5)}  Fn ${v.wheels.map(w => (w.FnAvg / 1000).toFixed(1)).join(',')}  ${v.drivetrain.gearLabel()} thr ${thr.toFixed(2)} x ${v.escCut.toFixed(2)}`);
  }
  o.end = v.speed * 3.6;
  return o;
}

const surfs = (process.argv[2] || 'dirt').split(',');
const modes = (process.argv[3] || 'strong').split(',');
const speeds = (process.argv[4] || '60,100').split(',').map(Number);
const moves = expand((process.argv[5] || 'tap,hold,flick,slalom,gas,lift,brake').split(','));
for (const surf of surfs) for (const mode of modes) {
  console.log(`${surf}, steering assist ${mode}${process.env.ESC === '0' ? ', stability control off' : ''}`);
  for (const move of moves) for (const kmh of speeds) {
    const o = run(move, kmh, surf, mode);
    if (o.rows.length) console.log(o.rows.join('\n'));
    console.log(`  ${move.padEnd(6)} ${String(kmh).padStart(3)} km/h  heading ${o.head.toFixed(0).padStart(5)}°  yaw ${o.maxYaw.toFixed(0).padStart(3)}°/s  ${o.maxAy.toFixed(2)} g  roll ${o.maxRoll.toFixed(1).padStart(4)}°  slip ${o.maxBeta.toFixed(1).padStart(4)}°  wheel up ${o.lift.toFixed(2)} s  settles in ${o.settle.toFixed(1)} s  ESC ${o.esc.toFixed(1)} s  ends at ${o.end.toFixed(0)} km/h${o.rolled ? '  ROLLED' : ''}${o.spun ? '  SPUN' : ''}`);
  }
}
