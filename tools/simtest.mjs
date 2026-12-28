import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { makeCarParams, paramsFromDef } from '../src/vehicle/carParams.js';
import { CAR_IDS, carDef } from '../src/cars/index.js';
import '../src/vehicle/model/index.js';
import * as tuning from '../src/vehicle/tuning.js';
import { Turret, trajectory } from '../src/vehicle/turret.js';
import { SURFACES } from '../src/vehicle/tire.js';
import { frameTravel } from '../src/vehicle/gear.js';
import { tyreRoom } from '../src/vehicle/tyreRoom.js';
import { Particles } from '../src/particles.js';
import { Spray, WATER } from '../src/spray.js';
import { Plume } from '../src/plume.js';
import { Splash, HIT } from '../src/splash.js';
const { sanitize, applySetup, useCar } = tuning;
await RAPIER.init();

const H = 1 / 240;
const VERBOSE = !!process.env.VERBOSE;
function makeWorld(slopeDeg = 0, size = 1200, n = 300) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = H;
  const N = n + 1, heights = new Float32Array(N * N);
  const tan = Math.tan(slopeDeg * Math.PI / 180);
  for (let c = 0; c < N; c++) for (let r = 0; r < N; r++) {
    const z = -size / 2 + (r / n) * size;
    heights[c * N + r] = -z * tan;
  }
  world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, heights, { x: size, y: 1, z: size }).setFriction(0.8));
  world.step();
  return world;
}
function pitchTo(v, deg) {
  const a = deg * Math.PI / 180;
  v.body.setRotation({ x: Math.sin(a / 2), y: 0, z: 0, w: Math.cos(a / 2) }, true);
  v.readBody(); v.updateGeometry();
}
const raw = (o = {}) => ({ throttle: 0, brake: 0, steer: 0, clutch: 0, handbrake: 0, ...o });
function run(veh, world, secs, input, every, log) {
  const steps = Math.round(secs / H);
  for (let i = 0; i < steps; i++) {
    const inp = typeof input === 'function' ? input(i * H, veh) : input;
    veh.step(H, inp);
    world.step();
    if (VERBOSE && every && i % Math.round(every / H) === 0) log(i * H, veh);
  }
}
function loadShare(veh, world) {
  let sum = 0;
  for (let i = 0; i < 240; i++) { veh.step(H, raw()); world.step(); for (const w of veh.wheels) sum += w.FnAvg; }
  return sum / 240 / (veh.totalMass * 9.81);
}
const kmh = v => (v * 3.6).toFixed(1);
const rollDeg = v => Math.asin(Math.max(-1, Math.min(1, v.right.y))) * 57.3;
function status(t, v) {
  const d = v.drivetrain;
  const pitch = Math.asin(Math.max(-1, Math.min(1, v.fwd.y))) * 57.3;
  console.log(`  t=${t.toFixed(2)} v=${kmh(v.speed)}km/h rpm=${d.rpm.toFixed(0)} g=${d.gearLabel()} thr=${d.thr.toFixed(2)} ` +
    `y=${v.pos.y.toFixed(3)} pitch=${pitch.toFixed(2)} roll=${rollDeg(v).toFixed(2)} ` +
    `c=[${v.axles.map(a => a.c.toFixed(3)).join(',')}] phi=[${v.axles.map(a => (a.phi * 57.3).toFixed(1)).join(',')}] ` +
    `pen=[${v.wheels.map(w => (w.pen * 100).toFixed(1)).join(',')}]cm Fn=[${v.wheels.map(w => (w.FnAvg).toFixed(0)).join(',')}]`);
}

const TUNED = !!process.env.TUNE;
let failed = 0, passed = 0, skipped = 0;
function check(label, value, lo, hi, { unit = '', baseline = true } = {}) {
  const shown = typeof value === 'number' ? (Number.isFinite(value) ? +value.toFixed(3) : value) : value;
  const band = `[${lo} … ${hi}]${unit}`;
  if (baseline && TUNED) { skipped++; console.log(`  info  ${label}: ${shown}${unit}`); return; }
  const ok = typeof value === 'number' && Number.isFinite(value) && value >= lo && value <= hi;
  if (ok) passed++; else failed++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}: ${shown}${unit}  ${band}`);
}

const test = process.argv[2] || 'all';
const want = name => test === name || test === 'all';
const P = TUNED ? applySetup(makeCarParams('defender'), sanitize(JSON.parse(process.env.TUNE))) : makeCarParams('defender');
if (TUNED) console.log('setup', process.env.TUNE);

if (want('settle')) {
  console.log('--- settle on flat ground');
  const world = makeWorld();
  const v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: 0.15, z: 0 } });
  const t0 = performance.now();
  run(v, world, 4, raw(), 0.5, status);
  console.log('  ms per step', ((performance.now() - t0) / (4 / H)).toFixed(3));
  const sumFn = v.wheels.reduce((a, w) => a + w.FnAvg, 0), weight = v.totalMass * 9.81;
  check('tyre load sum / weight', sumFn / weight, 0.99, 1.01, { baseline: false });
  check('vertical speed (settled on the springs)', Math.abs(v.vel.dot(v.up)), 0, 0.05, { unit: ' m/s', baseline: false });
  check('tyre squash', v.wheels.reduce((a, w) => a + w.pen, 0) / 4 * 100, 2, 4.5, { unit: ' cm' });
}

if (want('accel')) {
  console.log('--- full throttle, automatic');
  const world = makeWorld();
  const v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: 0.1, z: 500 } });
  run(v, world, 1.5, raw());
  let t100 = null;
  run(v, world, 30, (t, veh) => { if (t100 === null && veh.speed >= 100 / 3.6) t100 = t; return raw({ throttle: 1 }); }, 1, status);
  check('0-100 km/h', t100, 9.2, 10.6, { unit: ' s' });
  check('speed after 30 s', v.speed * 3.6, 140, 165, { unit: ' km/h' });
}

if (want('brake')) {
  console.log('--- braking from 80 km/h');
  const world = makeWorld();
  const v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: 0.1, z: 500 } });
  run(v, world, 1, raw());
  let i = 0;
  while (v.speed < 80 / 3.6 && i++ < 10000) { v.step(H, raw({ throttle: 1 })); world.step(); }
  const p0 = v.pos.clone(), fwd0 = v.fwd.clone(), right0 = v.right.clone(), yaw0 = v.yaw();
  let t = 0;
  while (v.speed > 0.1 && t < 10) {
    v.step(H, raw({ brake: 1 })); world.step(); t += H;
    if (VERBOSE && Math.round(t / H) % 60 === 0) status(t, v);
  }
  const moved = v.pos.clone().sub(p0);
  check('stop distance', moved.dot(fwd0), 31, 37, { unit: ' m' });
  check('sideways drift', Math.abs(moved.dot(right0)), 0, 0.5, { unit: ' m', baseline: false });
  check('yaw change', Math.abs(v.yaw() - yaw0) * 57.3, 0, 3, { unit: '°', baseline: false });
}

if (want('slope')) {
  for (const deg of [20, 30]) {
    console.log(`--- parked on ${deg} deg slope with handbrake (engine off, in P)`);
    const world = makeWorld(deg);
    const v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: 0.1, z: 0 } });
    pitchTo(v, deg);
    v.drivetrain.running = false; v.drivetrain.setSelector('P');
    run(v, world, 0.05, raw({ brake: 1 }));
    const z0 = v.pos.z;
    run(v, world, 5, raw({ handbrake: 1 }), 1, status);
    check(`creep on ${deg}°`, Math.abs(v.pos.z - z0) * 100, 0, 3, { unit: ' cm' });
    check(`still moving on ${deg}°`, Math.abs(v.speed), 0, 0.02, { unit: ' m/s', baseline: false });
  }
}

if (want('climb')) {
  for (const [label, lock, mode, minUp] of [
    ['open centre, auto', false, 'auto', 6], ['centre locked, auto', true, 'auto', 8], ['centre locked, manual 1st low', true, 'manual', 8],
  ]) {
    console.log('--- low range climb 30 deg,', label);
    const world = makeWorld(30);
    const v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: 0.1, z: 0 } });
    pitchTo(v, 30);
    const d = v.drivetrain;
    d.range = 'low';
    d.centerLock = lock;
    if (mode === 'manual') d.toggleMode();
    run(v, world, 1, raw({ handbrake: 1 }));
    if (mode === 'manual') { d.requestShift(1); run(v, world, 0.5, raw({ handbrake: 1 })); }
    const z0 = v.pos.z;
    run(v, world, 8, raw({ throttle: 0.5 }), 1, (t, veh) => { status(t, veh); console.log('   wheel w', Array.from(veh.drivetrain.w).slice(2).map(x => x.toFixed(2)).join(',')); });
    check(`${label}: engine running`, d.running ? 1 : 0, 1, 1, { baseline: false });
    check(`${label}: distance up the slope in 8 s`, z0 - v.pos.z, minUp, 60, { unit: ' m' });
    run(v, world, 4, raw({}), 1, status);
    if (mode === 'auto') check(`${label}: speed 4 s after lift-off`, v.speed * 3.6, -8, 10, { unit: ' km/h' });
    else console.log(`  info  ${label}: speed 4 s after lift-off: ${kmh(v.speed)} km/h (auto-clutch open, rolls back)`);
  }
}

if (want('chains')) {
  console.log('--- tyre chains');
  useCar('defender');
  const stop = (chains, surf) => {
    const world = makeWorld(), v = new Vehicle(RAPIER, world, applySetup(makeCarParams('defender'), tuning.STOCK), { position: { x: 0, y: 0.5, z: 500 } });
    v.chains = chains; v.surfaceAt = () => surf;
    run(v, world, 3, raw());
    const load = loadShare(v, world);
    let t = 0, sum = 0, n = 0, was = 0, rip = 0;
    while (v.speed < 50 / 3.6 && t < 20) { run(v, world, 0.1, raw({ throttle: 0.7 })); t += 0.1; }
    run(v, world, 2, () => { const a = (v.vel.y - was) / H; was = v.vel.y; sum += a * a; rip += Math.abs(v.wheels[0].FnAvg / 6500 - 1); n++; return raw({ throttle: 0.25 }); });
    const z0 = v.pos.z, v0 = v.speed;
    t = 0;
    while (v.speed > 0.3 && t < 12) { run(v, world, 0.05, raw({ brake: 1 })); t += 0.05; }
    return { load, buzz: Math.sqrt(sum / n), rip: rip / n, d: (z0 - v.pos.z) * (13.9 / v0) ** 2, x: Math.abs(v.pos.x), up: v.up.y };
  };
  const bare = stop(false, SURFACES.dirt), on = stop(true, SURFACES.dirt), slick = stop(false, SURFACES.asphalt), loud = stop(true, SURFACES.asphalt), stuck = stop(false, SURFACES.mud), bites = stop(true, SURFACES.mud);
  console.log('  info', JSON.stringify({ slick, loud, stuck, bites }));
  check('chains: tyre load sum / weight', on.load, 0.97, 1.06, { baseline: false });
  check('chains: stopping distance against bare tyres on dirt', on.d / bare.d, 0.8, 0.98);
  check('chains: stopping distance against bare tyres in mud', bites.d / stuck.d, 0.55, 0.85);
  check('chains: stopping distance against bare tyres on asphalt', loud.d / slick.d, 1.01, 1.5);
  check('chains: body shake on asphalt against bare tyres', loud.buzz / slick.buzz, 1.5, 20);
  check('chains: drift against bare tyres', Math.abs(loud.x - slick.x), 0, 0.5, { unit: ' m' });
}

if (want('turn')) {
  console.log('--- steady turn at ~40 km/h');
  const world = makeWorld();
  const v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: 0.1, z: 500 } });
  run(v, world, 1, raw());
  const latAt = {};
  run(v, world, 30, (t, veh) => {
    const yawRate = veh.angVel.dot(veh.up);
    if (Math.abs(t - 19.5) < H / 2) latAt.part = Math.abs(veh.speed * yawRate / 9.81);
    if (Math.abs(t - 29.5) < H / 2) latAt.full = Math.abs(veh.speed * yawRate / 9.81);
    return raw({ throttle: veh.speed < 40 / 3.6 ? 0.6 : 0.15, steer: t > 8 ? (t > 20 ? 1 : 0.35) : 0, analogSteer: t <= 20 });
  }, 2, (t, veh) => {
    status(t, veh);
    const yawRate = veh.angVel.dot(veh.up);
    console.log('   yawRate', yawRate.toFixed(3), 'latAcc g', (veh.speed * yawRate / 9.81).toFixed(2), 'steer', veh.steerAngle.toFixed(3));
  });
  check('lateral g, 35 % stick', latAt.part, 0.25, 0.45, { unit: ' g' });
  check('lateral g, full keyboard steer', latAt.full, 0.45, 0.74, { unit: ' g' });
  check('body roll at full steer', Math.abs(rollDeg(v)), 0, 12, { unit: '°' });
}

if (want('manual')) {
  console.log('--- manual with auto clutch, launch in 1st and shift up');
  const world = makeWorld();
  const v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: 0.1, z: 500 } });
  const d = v.drivetrain;
  d.toggleMode();
  run(v, world, 1, raw());
  d.requestShift(1);
  run(v, world, 0.5, raw());
  let topGear = 0;
  run(v, world, 20, (t, veh) => {
    if (d.rpm > (P.engine.shiftRpm || 4800) - 200 && !d.shift && d.manualGear < 5) d.requestShift(1);
    topGear = Math.max(topGear, d.manualGear);
    return raw({ throttle: 1 });
  }, 0.5, (t, veh) => { status(t, veh); console.log('   clutch', d.clutchPedal.toFixed(2), 'slip', d.clutchSlip.toFixed(1)); });
  check('engine running', d.running ? 1 : 0, 1, 1, { baseline: false });
  check('highest gear reached', topGear, 4, 5);
  check('speed after 20 s', v.speed * 3.6, 120, 145, { unit: ' km/h' });
}

if (want('cars') && !TUNED) {
  for (const id of CAR_IDS) {
    const t100Band = carDef(id).tests.t100;
    console.log(`--- ${id}: settle and 0-100`);
    const world = makeWorld();
    useCar(id);
    const Pc = applySetup(makeCarParams(id), tuning.PLAIN);
    const v = new Vehicle(RAPIER, world, Pc, { position: { x: 0, y: 0.1, z: 500 } });
    run(v, world, 3, raw(), 0.5, status);
    check(`${id}: tyre load sum / weight`, loadShare(v, world), 0.99, 1.01, { baseline: false });
    check(`${id}: ride height error`, Math.abs(v.pos.y - (Pc.raise || 0)) * 100, 0, 3, { unit: ' cm' });
    if (!t100Band) continue;
    let t100 = null;
    run(v, world, 20, (t, veh) => { if (t100 === null && veh.speed >= 100 / 3.6) t100 = t; return raw({ throttle: 1 }); }, 2, status);
    check(`${id}: 0-100 km/h`, t100, ...t100Band, { unit: ' s' });
  }
  {
    useCar('defender');
    const world = makeWorld(), P = applySetup(makeCarParams('defender'), tuning.STOCK), v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: 0.5, z: 0 } }), up = tuning.rideRaise(P);
    run(v, world, 3, raw());
    check('defender as built: ride height error', Math.abs(v.pos.y - up) * 100, 0, 3, { unit: ' cm' });
    let t100 = null;
    run(v, world, 20, (t, veh) => { if (t100 === null && veh.speed >= 100 / 3.6) t100 = t; return raw({ throttle: 1 }); }, 2, status);
    check('defender as built: 0-100 km/h', t100, 10, 12, { unit: ' s' });
  }
  useCar('defender');
}

if (want('road') && !TUNED) {
  const stock = id => { useCar(id); return applySetup(makeCarParams(id), tuning.clone(tuning.STOCK)); };
  const flat = (id, surf, { size = 4000, z = 1900 } = {}) => {
    const P = stock(id), world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = H;
    world.createCollider(RAPIER.ColliderDesc.heightfield(100, 100, new Float32Array(101 * 101), { x: size, y: 1, z: size }));
    world.step();
    const v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: Math.max(...P.axles.map(a => P.tire.radius - a.droopY)) + 0.02, z }, surfaceAt: () => SURFACES[surf] });
    v.pressures = [tuning.STOCK.tyres.pressF, tuning.STOCK.tyres.pressR];
    const go = o => { v.step(H, raw(o)); world.step(); };
    return { v, world, go };
  };
  const slip = v => Math.atan2(v.vel.dot(v.right), Math.max(1, v.vel.dot(v.fwd))) * 57.3;
  const reach = (v, go, k) => { for (let i = 0; i < 240 * 40 && v.speed < k / 3.6; i++) go({ throttle: 1 }); };
  for (const id of CAR_IDS) {
    const T = carDef(id).tests?.road;
    if (!T) continue;
    console.log(`--- ${id} on the road, as the player gets it`);
    {
      const { v, world, go } = flat(id, 'asphalt');
      reach(v, go, T.from + 1);
      while (v.speed > T.from / 3.6) go();
      const p = v.pos.clone();
      for (let i = 0; i < 240 * 12 && v.speed > 0.15; i++) go({ brake: Math.min(1, i * H / 0.12) });
      check(`${id}: ${T.from}-0 km/h on asphalt`, p.distanceTo(v.pos), ...T.stop, { unit: ' m' });
      world.free();
    }
    {
      const { v, world, go } = flat(id, 'asphalt', { size: 200, z: 0 });
      let R = 0, n = 0;
      for (let i = 0; i < 240 * 12; i++) {
        go({ steer: 1, throttle: v.speed < 1.6 ? 0.18 + 0.5 * Math.max(0, 1 - v.speed) : 0, brake: v.speed > 2.2 ? 0.2 : 0 });
        if (i < 240 * 8) continue;
        const u = v.vel.clone(); v.pointVel(v.wheels[0].hub, u);
        R += Math.hypot(u.x, u.z) / Math.abs(v.angVel.y); n++;
      }
      check(`${id}: turning circle, outer front wheel`, 2 * R / n + v.P.tire.width, ...T.circle, { unit: ' m' });
      world.free();
    }
    {
      const { v, world, go } = flat(id, 'asphalt');
      reach(v, go, T.kmh);
      let lean = 0, out = 0;
      for (let i = 0; i < 240 * 7; i++) {
        go({ steer: i > 240 * 5 ? 0 : Math.floor(i / 240) % 2 ? -1 : 1, throttle: v.speed < T.kmh / 3.6 ? 0.6 : 0 });
        lean = Math.max(lean, Math.abs(rollDeg(v))); out = Math.max(out, Math.abs(slip(v)));
      }
      check(`${id}: lean in a slalom on the keys at ${T.kmh} km/h`, lean, 0, 17, { unit: ' deg' });
      check(`${id}: slide in that slalom`, out, 0, 22, { unit: ' deg' });
      world.free();
    }
    if (T.slide) {
      const { v, world, go } = flat(id, 'gravel');
      reach(v, go, 70);
      let most = 0, back = 0;
      for (let i = 0; i < 240 * 9; i++) {
        const t = i * H, on = t < 5;
        go({ steer: on ? 1 : 0, handbrake: t > 0.15 && t < 0.65 ? 1 : 0, throttle: t > 0.7 && on ? 1 : 0 });
        most = Math.max(most, Math.abs(slip(v)));
        if (!on && Math.abs(slip(v)) > 4) back = t - 5;
      }
      check(`${id}: handbrake, then gas and steering held for 4 s: deepest slide on gravel, helpers on`, most, ...T.slide, { unit: ' deg' });
      check(`${id}: straight again after letting go`, back, 0, 2, { unit: ' s' });
      world.free();
    }
  }
  {
    console.log('--- Light steering in a slide');
    const { v, world, go } = flat('defender', 'gravel', { z: 0 });
    v.steerAssist = 'light'; v.esc = false; v.drivetrain.rwd = true; v.drivetrain.rearLock = true;
    for (let i = 0; i < 240; i++) go();
    const a = 20 / 57.3;
    v.body.setLinvel({ x: -Math.sin(a) * 18, y: 0, z: -Math.cos(a) * 18 }, true);
    for (let k = 0; k < v.nW; k++) v.drivetrain.w[2 + k] = 17 / v.wheels[k].Re;
    let most = 0;
    for (let i = 0; i < 240 * 0.8; i++) { go({ steer: -1 }); most = Math.min(most, v.steerAngle * 57.3); }
    check('countersteer it allows in a 20 deg slide at 65 km/h', -most, 17, 36, { unit: ' deg' });
    world.free();
  }
  console.log('--- setups saved before the cars were set up again');
  for (const id of CAR_IDS) {
    useCar(id);
    const was = carDef(id).was;
    if (!was) continue;
    const s = tuning.clone(tuning.STOCK), into = (a, b) => { for (const k in b) if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) into(a[k], b[k]); else a[k] = b[k]; };
    into(s, was); s.v = 5;
    check(`${id}: an untouched one becomes the new stock`, JSON.stringify(sanitize(s)) === JSON.stringify(tuning.STOCK) ? 1 : 0, 1, 1);
    s.suspension.front.k += 5000;
    check(`${id}: a changed spring stays`, sanitize(s).suspension.front.k - s.suspension.front.k, 0, 0);
  }
  useCar('defender');
}

if (want('suspension') && !TUNED) {
  const indep = (a, rc, gain) => { Object.assign(a, { type: 'independent', rcHeight: rc, camberGain: gain }); for (const k of ['springTrack', 'damperTrack', 'droopY', 'rollInertia', 'rollSteer']) delete a[k]; };
  const variants = [
    ['defender, double wishbones in front', 'defender', ph => indep(ph.axles[0], 0.10, -0.3)],
    ['gclass, double wishbones in front', 'gclass', () => {}],
    ['lancia, struts all round', 'lancia', () => {}],
  ];
  for (const [label, id, change] of variants) {
    console.log(`--- ${label}`);
    const def = JSON.parse(JSON.stringify(carDef(id)));
    change(def.physics);
    const Pv = paramsFromDef(def);
    const world = makeWorld();
    const v = new Vehicle(RAPIER, world, Pv, { position: { x: 0, y: 0.1, z: 500 } });
    run(v, world, 3, raw(), 0.5, status);
    check(`${label}: tyre load sum / weight`, loadShare(v, world), 0.99, 1.01, { baseline: false });
    check(`${label}: ride height error`, Math.abs(v.pos.y - (Pv.raise || 0)) * 100, 0, 3, { unit: ' cm', baseline: false });
    let lat = 0, minUp = 1;
    run(v, world, 10, (t, veh) => {
      if (t > 6) { lat = Math.max(lat, Math.abs(veh.accel.dot(veh.right)) / 9.81); minUp = Math.min(minUp, veh.up.y); }
      return raw({ throttle: veh.speed < 40 / 3.6 ? 0.5 : 0.1, steer: t > 4 ? 0.5 : 0 });
    });
    check(`${label}: lateral g in a 40 km/h turn`, lat, 0.3, 1.0, { unit: ' g', baseline: false });
    check(`${label}: stays upright (up.y)`, minUp, 0.8, 1, { baseline: false });
  }
  useCar('defender');
}

if (want('layouts') && !TUNED) {
  const SHARE = { awd: [0.48, 0.52], parttime: [0, 0.001], rwd: [0, 0.001], fwd: [0.999, 1] };
  for (const layout of ['awd', 'parttime', 'rwd', 'fwd']) {
    console.log(`--- layout ${layout}: full throttle from rest`);
    const world = makeWorld();
    useCar('defender');
    const Pl = applySetup(makeCarParams('defender'), tuning.PLAIN);
    Pl.drive = { ...Pl.drive, layout };
    const v = new Vehicle(RAPIER, world, Pl, { position: { x: 0, y: 0.1, z: 500 } });
    run(v, world, 1, raw());
    let f = 0, t = 0;
    run(v, world, 4, (time, veh) => {
      if (time > 1) for (let a = 0; a < 2; a++) { const T = veh.drivetrain.axleDrive[a]; t += T; if (a === 0) f += T; }
      return raw({ throttle: 1 });
    }, 1, status);
    check(`${layout}: front share of the drive torque`, f / t, ...SHARE[layout], { baseline: false });
    check(`${layout}: speed after 4 s`, v.speed * 3.6, layout === 'fwd' ? 30 : 35, 75, { unit: ' km/h' });
    if (layout === 'parttime') {
      v.drivetrain.toggleRwd(0);
      let maxD = 0;
      const w = v.drivetrain.w;
      run(v, world, 4, time => {
        if (time > 0.5) maxD = Math.max(maxD, Math.abs((w[2] + w[3]) / 2 - (w[4] + w[5]) / 2));
        return raw({ throttle: 0.4, steer: Math.sin(time * 2) * 0.6 });
      });
      check('parttime 4WD: front - rear wheel speed (rad/s)', maxD, 0, 0.05, { baseline: false });
    }
  }
  useCar('defender');
}

const bit = n => want('btr') || test === 'btr' + n;
if (/^(btr\d?|all)$/.test(test) && !TUNED) {
  useCar('btr80');
  const PB = () => applySetup(makeCarParams('btr80'), tuning.STOCK);
  const spawn = (world, z = 0, P0 = PB()) => new Vehicle(RAPIER, world, P0, { position: { x: 0, y: 0.1, z } });
  const minLoad = v => Math.min(...v.wheels.map(w => w.FnAvg)) / (v.totalMass * 9.81 / v.wheels.length);

  if (bit(1)) {
    console.log('--- btr80: static ride');
    const world = makeWorld();
    const v = spawn(world, 500);
    run(v, world, 4, raw(), 1, status);
    const loads = v.wheels.map(w => w.FnAvg), mean = loads.reduce((a, b) => a + b) / loads.length;
    check('btr80: tyre load sum / weight', loads.reduce((a, b) => a + b) / (v.totalMass * 9.81), 0.99, 1.01, { baseline: false });
    check('btr80: ride height error', Math.abs(v.pos.y) * 100, 0, 2, { unit: ' cm' });
    check('btr80: wheel load spread (max / min)', Math.max(...loads) / Math.min(...loads), 1, 1.35);
    check('btr80: body pitch', Math.asin(v.fwd.y) * 57.3, -0.6, 0.6, { unit: '°' });
    check('btr80: tyre squash at 36 psi', v.wheels.reduce((a, w) => a + w.pen, 0) / v.wheels.length * 100, 3, 6.5, { unit: ' cm' });
    console.log(`  info  btr80: mean wheel load ${(mean / 1000).toFixed(1)} kN, mass ${v.totalMass.toFixed(0)} kg`);
  }

  if (bit(2)) {
    console.log('--- btr80: 0-60 and top speed (4 km strip, automatic shifting)');
    const world = makeWorld(0, 4000, 400);
    const v = spawn(world, 1950);
    run(v, world, 2, raw());
    let t60 = null, v100 = 0;
    run(v, world, 150, (t, veh) => {
      if (t60 === null && veh.speed >= 60 / 3.6) t60 = t;
      if (Math.abs(t - 100) < H / 2) v100 = veh.speed * 3.6;
      return raw({ throttle: 1 });
    }, 10, status);
    check('btr80: 0-60 km/h', t60, 22, 34, { unit: ' s' });
    check('btr80: speed after 100 s', v100, 74, 82, { unit: ' km/h' });
    check('btr80: speed after 150 s (top, real 80)', v.speed * 3.6, 77, 84, { unit: ' km/h' });
    check('btr80: gear at top speed', v.drivetrain.manualGear, 5, 5);
  }

  if (bit(1)) {
    console.log('--- btr80: braking from 60 km/h');
    const world = makeWorld();
    const v = spawn(world, 500);
    run(v, world, 1, raw());
    let i = 0;
    while (v.speed < 60 / 3.6 && i++ < 20000) { v.step(H, raw({ throttle: 1 })); world.step(); }
    const p0 = v.pos.clone(), f0 = v.fwd.clone(), r0 = v.right.clone();
    let t = 0;
    while (v.speed > 0.1 && t < 15) { v.step(H, raw({ brake: 1 })); world.step(); t += H; }
    const moved = v.pos.clone().sub(p0);
    check('btr80: 60-0 stop distance', moved.dot(f0), 18, 32, { unit: ' m' });
    check('btr80: sideways drift', Math.abs(moved.dot(r0)), 0, 0.5, { unit: ' m', baseline: false });
  }

  for (const [label, locks, run4] of [['centre open', false, 4], ['centre locked', true, 5]]) {
    if (!bit(run4)) continue;
    console.log(`--- btr80: 30° climb from a run-up, low range, ${label}`);
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = H;
    const n = 300, N = n + 1, size = 600, heights = new Float32Array(N * N), tan = Math.tan(30 * Math.PI / 180);
    for (let c = 0; c < N; c++) for (let r = 0; r < N; r++) heights[c * N + r] = Math.max(0, -(-size / 2 + (r / n) * size) - 0) * tan;
    world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, heights, { x: size, y: 1, z: size }).setFriction(0.8));
    world.step();
    const v = spawn(world, 12);
    const d = v.drivetrain;
    d.range = 'low';
    d.centerLock = locks;
    run(v, world, 1, raw());
    let back = 0;
    run(v, world, 25, (t, veh) => { if (veh.pos.y > 2 && veh.speed < -0.2) back = 1; return raw({ throttle: 1 }); }, 2, status);
    check(`btr80: ${label}: engine running`, d.running ? 1 : 0, 1, 1, { baseline: false });
    check(`btr80: ${label}: height climbed in 25 s`, v.pos.y, locks ? 10 : 7, 100, { unit: ' m' });
    check(`btr80: ${label}: speed on the ramp at the end`, v.speed * 3.6, locks ? 4.5 : 3, 8, { unit: ' km/h' });
    check(`btr80: ${label}: rolled back on the ramp`, back, 0, 0, { baseline: false });
  }

  if (bit(1)) {
    console.log('--- btr80: parked on 30° with the handbrake (engine off)');
    const world = makeWorld(30);
    const v = spawn(world);
    pitchTo(v, 30);
    v.drivetrain.running = false;
    run(v, world, 0.05, raw({ brake: 1 }));
    const z0 = v.pos.z;
    run(v, world, 6, raw({ handbrake: 1 }), 1, status);
    check('btr80: creep on 30°', Math.abs(v.pos.z - z0) * 100, 0, 3, { unit: ' cm' });
  }

  if (bit(1)) {
    console.log('--- btr80: across a 25° side slope (real limit 25°), parked');
    const world = makeWorld(25);
    const v = spawn(world);
    const a = 25 * Math.PI / 180, qy = { x: 0, y: -Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }, qx = { x: Math.sin(a / 2), y: 0, z: 0, w: Math.cos(a / 2) };
    const q = { w: qx.w * qy.w - qx.x * qy.x - qx.y * qy.y - qx.z * qy.z, x: qx.w * qy.x + qx.x * qy.w + qx.y * qy.z - qx.z * qy.y,
      y: qx.w * qy.y - qx.x * qy.z + qx.y * qy.w + qx.z * qy.x, z: qx.w * qy.z + qx.x * qy.y - qx.y * qy.x + qx.z * qy.w };
    v.body.setRotation(q, true); v.readBody(); v.updateGeometry();
    v.drivetrain.running = false;
    run(v, world, 6, raw({ handbrake: 1 }), 1, status);
    check('btr80: side slope: body roll', Math.abs(rollDeg(v)), 22, 30, { unit: '°' });
    check('btr80: side slope: least loaded wheel / mean', minLoad(v), 0.3, 1);
    check('btr80: side slope: slide in 6 s', Math.abs(v.vel.length()), 0, 0.02, { unit: ' m/s', baseline: false });
  }

  if (bit(1)) {
    console.log('--- btr80: articulation (25 cm blocks under diagonal wheels: front left, 2nd right, 3rd left)');
    const world = makeWorld();
    const P0 = PB();
    for (const [x, z] of [[-1, P0.axles[0].z], [1, P0.axles[1].z], [-1, P0.axles[2].z]]) {
      world.createCollider(RAPIER.ColliderDesc.cuboid(0.45, 0.125, 0.45).setTranslation(x * P0.track / 2, 0.125, z).setFriction(0.9));
    }
    world.step();
    const v = spawn(world, 0, P0);
    v.body.setTranslation({ x: 0, y: 0.35, z: 0 }, true); v.readBody(); v.updateGeometry();
    run(v, world, 5, raw(), 1, status);
    check('btr80: articulation: wheels on the ground', v.wheels.filter(w => w.contact && w.FnAvg > 500).length, 8, 8);
    check('btr80: articulation: least loaded wheel / mean', minLoad(v), 0.15, 1);
    check('btr80: articulation: most loaded wheel / mean', Math.max(...v.wheels.map(w => w.FnAvg)) / (v.totalMass * 9.81 / 8), 1, 2.2);
  }

  if (bit(3)) {
    console.log('--- btr80: turning circle at walking pace, full lock');
    const world = makeWorld();
    const v = spawn(world, 500);
    v.steerAssist = 'off';
    run(v, world, 1, raw());
    let rad = 0;
    run(v, world, 25, (t, veh) => {
      if (t > 20) { const w = veh.wheels[0], at = veh.pointVel(w.hub, veh.vel.clone()); rad = Math.hypot(at.x, at.z) / Math.max(1e-3, Math.abs(veh.angVel.dot(veh.up))); }
      return raw({ throttle: veh.speed < 2.5 ? 0.4 : 0, steer: t > 3 ? 1 : 0 });
    }, 2, status);
    check('btr80: turning radius of the outer front wheel (real 13.2 m)', rad, 12.4, 14, { unit: ' m' });
  }

  if (bit(3)) {
    console.log('--- btr80: steady turn at ~40 km/h');
    const world = makeWorld();
    const v = spawn(world, 500);
    run(v, world, 1, raw());
    let lat = 0, lift = 0;
    run(v, world, 40, (t, veh) => {
      if (t > 25) { lat = Math.max(lat, Math.abs(veh.speed * veh.angVel.dot(veh.up) / 9.81)); if (veh.wheels.some(w => !w.contact || w.FnAvg < 200)) lift += H; }
      return raw({ throttle: veh.speed < 40 / 3.6 ? 0.8 : 0.2, steer: t > 15 ? 0.6 : 0 });
    }, 4, status);
    check('btr80: lateral g', lat, 0.25, 0.6, { unit: ' g' });
    check('btr80: body roll', Math.abs(rollDeg(v)), 1, 10, { unit: '°' });
    check('btr80: time with a wheel off the ground', lift, 0, 0.1, { unit: ' s' });
  }

  if (bit(3)) {
    console.log('--- btr80: turret');
    const S = PB().turret, tu = new Turret(S), h = 1 / 240;
    tu.aim(Math.PI / 2, 30 * Math.PI / 180, 0, 0, h);
    let tYaw = null, tPitch = null, t = 0;
    while (t < 20 && (tYaw === null || tPitch === null)) {
      tu.step(h, false); t += h;
      if (tYaw === null && Math.abs(tu.yaw - Math.PI / 2) < 0.2 * Math.PI / 180) tYaw = t;
      if (tPitch === null && Math.abs(tu.pitch - 30 * Math.PI / 180) < 0.2 * Math.PI / 180) tPitch = t;
    }
    check('turret: 90° traverse', tYaw, 7.2, 9, { unit: ' s' });
    check('turret: 0 → 30° elevation', tPitch, 3.6, 5, { unit: ' s' });
    tu.aim(0, 2, 0, 0, h); for (let i = 0; i < 20 / h; i++) tu.step(h, false);
    check('turret: elevation limit', tu.pitch * 57.3, 59.9, 60.1, { unit: '°' });
    tu.aim(0, -2, 0, 0, h); for (let i = 0; i < 20 / h; i++) tu.step(h, false);
    check('turret: depression limit', tu.pitch * 57.3, -4.1, -3.9, { unit: '°' });
    const tk = new Turret(S);
    let n3 = 0, n10 = 0, n20 = 0;
    for (let i = 1; i <= 20 / h; i++) { tk.step(h, true); const n = tk.guns[0].count; if (i === Math.round(3 / h)) n3 = n; if (i === Math.round(10 / h)) n10 = n; n20 = n; }
    check('KPVT: rounds in 3 s (600 rpm)', n3, 29, 31);
    check('KPVT: rounds in 10 s (one belt of 50, then reloading)', n10, 50, 50);
    check('KPVT: rounds in 20 s (8 s reload)', n20, 95, 101);
    const kp = trajectory(S.weapons[0], [500, 1000, 2000]), pk = trajectory(S.weapons[1], [500]);
    console.log(`  info  KPVT ${kp.map(r => `${r.d} m: ${r.t.toFixed(2)} s, ${r.v.toFixed(0)} m/s, drop ${r.drop.toFixed(1)} m`).join('; ')}`);
    check('KPVT: velocity at 1000 m (B-32 ~770 m/s)', kp[1].v, 740, 800, { unit: ' m/s' });
    check('KPVT: time of flight to 1000 m', kp[1].t, 1.05, 1.25, { unit: ' s' });
    check('PKT: velocity at 500 m (~560 m/s)', pk[0].v, 530, 590, { unit: ' m/s' });
  }
  useCar('defender');
}

if (want('gear') && !TUNED) {
  useCar('defender');
  const PG = () => applySetup(makeCarParams('defender'), tuning.PLAIN);
  const Yv = new THREE.Vector3(0, 1, 0);
  const shapeOf = p => {
    if (!p.b) return [new RAPIER.Ball(p.r), p.wA, { x: 0, y: 0, z: 0, w: 1 }];
    const d = p.wB.clone().sub(p.wA), len = d.length();
    return [new RAPIER.Capsule(len / 2, p.r), p.wA.clone().add(p.wB).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(Yv, d.normalize())];
  };
  const gapTo = (v, col) => {
    let best = Infinity, name = '';
    for (const p of v.gear.parts) {
      const h = col.contactShape(...shapeOf(p), 1);
      if (h && h.distance < best) { best = h.distance; name = `${p.ax.i ? 'rear' : 'front'} ${p.name}`; }
    }
    return [best, name];
  };
  const load = (v, ai, re) => v.gear.parts.reduce((s, p) => s + (p.ax.i === ai && re.test(p.name) ? p.load : 0), 0);
  const depth = v => { let d = 0; for (let i = 0; i < v.gear.n; i++) { const c = v.gear.pool[i]; if (c.kind === 0 && c.fn > 0) d = Math.max(d, c.d); } return d; };
  const loop = (v, world, secs, input, each) => {
    for (let i = 0, n = Math.round(secs / H); i < n; i++) {
      v.step(H, typeof input === 'function' ? input(i * H, v) : input);
      each?.(i * H, v);
      world.step();
    }
  };
  const settleStats = (v, world, secs) => {
    let vr = 0, wr = 0, n = 0, lo = Infinity, hi = -Infinity;
    loop(v, world, secs, raw({ handbrake: 1 }), (t, veh) => {
      vr += veh.vel.lengthSq(); wr += veh.angVel.lengthSq(); n++;
      const g = veh.gear.parts.reduce((s, p) => s + p.load, 0);
      lo = Math.min(lo, g); hi = Math.max(hi, g);
    });
    return { v: Math.sqrt(vr / n), w: Math.sqrt(wr / n), lo, hi };
  };
  const P0 = PG(), zf = P0.axles[0].z, zr = P0.axles[1].z, axleW = i => (P0.bodyMass * 9.81 * (i ? 1 - (P0.wheelbase / 2 - P0.com[2]) / P0.wheelbase : (P0.wheelbase / 2 - P0.com[2]) / P0.wheelbase) + P0.axles[i].mass * 9.81);

  console.log('--- gear: flat ground, accelerate, turn and brake (the running gear stays clear)');
  {
    const world = makeWorld();
    const v = new Vehicle(RAPIER, world, PG(), { position: { x: 0, y: 0.1, z: 500 } });
    let peak = 0;
    loop(v, world, 14, t => raw({ throttle: t < 8 ? 1 : 0, brake: t > 8 ? 1 : 0, steer: t > 4 && t < 7 ? 0.3 : 0 }), (t, veh) => { for (const p of veh.gear.parts) peak = Math.max(peak, p.load); });
    check('flat: largest running gear load', peak, 0, 0, { unit: ' N' });
  }

  console.log('--- gear: dropped high-centred on the front diff (block between the front wheels)');
  {
    const world = makeWorld();
    const top = 0.32, block = world.createCollider(RAPIER.ColliderDesc.cuboid(0.2, top / 2, 0.5).setTranslation(0.15, top / 2, zf));
    world.step();
    const v = new Vehicle(RAPIER, world, PG(), { position: { x: 0, y: 0.67, z: 0 } });
    let worst = Infinity;
    loop(v, world, 6, raw({ handbrake: 1 }), (t, veh) => { worst = Math.min(worst, gapTo(veh, block)[0]); });
    const st = settleStats(v, world, 2);
    const fl = v.wheels[0].FnAvg + v.wheels[1].FnAvg, diff = load(v, 0, /^Diff/);
    console.log(`  info  front diff load ${(diff / 1000).toFixed(2)} kN, front axle weight ${(axleW(0) / 1000).toFixed(2)} kN, front tyres ${fl.toFixed(0)} N, front c ${v.axles[0].c.toFixed(3)}, rear tyres ${((v.wheels[2].FnAvg + v.wheels[3].FnAvg) / 1000).toFixed(2)} kN`);
    check('high-centred: front tyres load', fl, 0, 50, { unit: ' N' });
    check('high-centred: front diff carries the front axle weight', diff / axleW(0), 0.85, 1.15);
    check('high-centred: deepest overlap with the block', -worst * 100, -5, 2.5, { unit: ' cm' });
    check('high-centred at rest: body speed rms', st.v * 1000, 0, 2, { unit: ' mm/s' });
    check('high-centred at rest: body rotation rms', st.w * 1000, 0, 2, { unit: ' mrad/s' });
    check('high-centred at rest: running gear load swing', (st.hi - st.lo) / st.hi * 100, 0, 1, { unit: ' %' });
  }

  console.log('--- gear: driving onto a 30 cm ledge between the wheels, low range');
  {
    const world = makeWorld();
    const zs = zf - 1.2, x0 = -0.08, x1 = 0.38, top = 0.30;
    const pts = [];
    for (const x of [x0, x1]) pts.push(x, 0, zs, x, top, zs - 2.5, x, top, zs - 9, x, 0, zs - 9);
    const ledge = world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(pts)));
    world.step();
    const v = new Vehicle(RAPIER, world, PG(), { position: { x: 0, y: 0.1, z: 0 } });
    const dl = v.drivetrain;
    dl.range = 'low'; dl.centerLock = true; dl.frontLock = true; dl.rearLock = true;
    loop(v, world, 1, raw());
    let worst = Infinity, hang = 0, peakDiff = 0;
    loop(v, world, 16, (t, veh) => raw({ throttle: veh.speed < 1.2 ? 0.6 : 0 }), (t, veh) => {
      worst = Math.min(worst, gapTo(veh, ledge)[0]);
      const fl = veh.wheels[0].FnAvg + veh.wheels[1].FnAvg, dl = load(veh, 0, /^Diff/);
      peakDiff = Math.max(peakDiff, dl);
      if (fl < 100 && dl > 0.8 * axleW(0)) hang += H;
    });
    console.log(`  info  front axle ${(zs - v.pos.z - zf).toFixed(2)} m along the ledge, speed ${kmh(v.speed)} km/h, peak diff load ${(peakDiff / 1000).toFixed(1)} kN`);
    check('ledge: time with the front wheels hanging on the diff', hang, 2, 20, { unit: ' s' });
    check('ledge: deepest overlap', -worst * 100, -5, 2.5, { unit: ' cm' });
  }

  console.log('--- gear: log under the rear trailing links');
  {
    const world = makeWorld();
    const r = 0.22, zl = 0.95;
    const log = world.createCollider(RAPIER.ColliderDesc.cylinder(0.55, r).setTranslation(0, r, zl).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }).setFriction(0.7));
    world.step();
    const v = new Vehicle(RAPIER, world, PG(), { position: { x: 0, y: 0.13, z: 0 } });
    let worst = Infinity, who = '';
    loop(v, world, 3, raw({ handbrake: 1 }), (t, veh) => { const [g, n] = gapTo(veh, log); if (g < worst) { worst = g; who = n; } });
    const st = settleStats(v, world, 1);
    const links = load(v, 1, /Trailing link|Link bush|prop/);
    console.log(`  info  links ${(links / 1000).toFixed(2)} kN, rear tyres ${((v.wheels[2].FnAvg + v.wheels[3].FnAvg) / 1000).toFixed(2)} kN, deepest ${who}`);
    check('log: rear links carry the truck', links, 3000, 30000, { unit: ' N' });
    check('log: deepest overlap', -worst * 100, -5, 2, { unit: ' cm' });
    check('log at rest: body speed rms', st.v * 1000, 0, 1, { unit: ' mm/s' });
  }

  console.log('--- gear: driving over a log between the axles, low range, all locked');
  {
    const world = makeWorld();
    const r = 0.17, zl = zf - 2;
    const log = world.createCollider(RAPIER.ColliderDesc.cylinder(1.5, r).setTranslation(0, r, zl).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }).setFriction(0.7));
    world.step();
    const v = new Vehicle(RAPIER, world, PG(), { position: { x: 0, y: 0.1, z: 0 } });
    const d = v.drivetrain;
    d.range = 'low'; d.centerLock = true; d.frontLock = true; d.rearLock = true;
    loop(v, world, 1, raw());
    let worst = Infinity, who = '', touched = new Set();
    loop(v, world, 30, (t, veh) => raw({ throttle: veh.speed < 1 ? 0.6 : 0 }), (t, veh) => {
      const [g, n] = gapTo(veh, log); if (g < worst) { worst = g; who = n; }
      for (const p of veh.gear.parts) if (p.load > 0) touched.add(`${p.ax.i ? 'rear' : 'front'} ${p.name}`);
    });
    console.log(`  info  truck ${(zl - v.pos.z).toFixed(2)} m past the log, touched: ${[...touched].join(', ') || 'nothing'}; deepest ${who}`);
    check('log crossing: deepest overlap', -worst * 100, -5, 3, { unit: ' cm' });
    check('log crossing: running gear touched the log', touched.size, 1, 99);
  }

  for (const [label, kph, coast] of [['crawl, low range', 0, false], ['25 km/h, coasting', 25, true]]) {
    console.log(`--- gear: diff scraping over a rock (${label})`);
    const world = makeWorld();
    const zk = -6, h = 0.27, base = 0.4, Rs = (base * base + h * h) / (2 * h), pts = [];
    for (let i = 0; i <= 8; i++) {
      const y = h * i / 8, rr = Math.sqrt(Math.max(0, Rs * Rs - (y - (h - Rs)) ** 2));
      for (let k = 0; k < (i === 8 ? 1 : 16); k++) { const a = k / 16 * Math.PI * 2; pts.push(0.15 + Math.cos(a) * rr, y, zk + Math.sin(a) * rr); }
    }
    const rock = world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(pts)).setFriction(0.9));
    world.step();
    const v = new Vehicle(RAPIER, world, PG(), { position: { x: 0, y: 0.1, z: zk + (kph ? 20 : 4) } });
    if (!kph) v.drivetrain.range = 'low';
    loop(v, world, 1, raw());
    let worst = Infinity, who = '', front = 0, rear = 0, deep = 0, coasting = false;
    loop(v, world, kph ? 14 : 24, (t, veh) => {
      if (kph && veh.speed >= kph / 3.6) coasting = true;
      return raw({ throttle: coasting ? 0 : kph ? 0.6 : veh.speed < 1.2 ? 0.6 : 0 });
    }, (t, veh) => {
      const [g, n] = gapTo(veh, rock); if (g < worst) { worst = g; who = n; }
      front = Math.max(front, load(veh, 0, /^Diff/)); rear = Math.max(rear, load(veh, 1, /^Diff/));
      deep = Math.max(deep, depth(veh));
    });
    const after = v.gear.parts.reduce((s, p) => s + p.load, 0);
    console.log(`  info  peak diff loads front ${(front / 1000).toFixed(1)} kN, rear ${(rear / 1000).toFixed(1)} kN, deepest ${who}, ${(zk - v.pos.z).toFixed(1)} m past, ${kmh(v.speed)} km/h`);
    check(`rock (${label}): front diff touched`, front, 500, 1e6, { unit: ' N' });
    check(`rock (${label}): rear diff touched`, rear, 500, 1e6, { unit: ' N' });
    check(`rock (${label}): deepest overlap`, -worst * 100, -5, 3, { unit: ' cm' });
    check(`rock (${label}): truck past the rock`, zk - v.pos.z, 3, 1000, { unit: ' m' });
    check(`rock (${label}): running gear clear afterwards`, after, 0, 0, { unit: ' N' });
  }

  console.log('--- gear: frame stops an axle with more travel than the chassis has room for');
  {
    const Pf = PG();
    const stockLimit = frameTravel(Pf, 0);
    const s = JSON.parse(JSON.stringify(tuning.PLAIN));
    s.suspension.front.travel = 0.36;
    const Pl = applySetup(makeCarParams('defender'), sanitize(s));
    check('frame: front metal-to-metal travel (stock travel 0.24)', stockLimit, 0.241, 0.26, { unit: ' m' });
    const world = makeWorld();
    const v = new Vehicle(RAPIER, world, Pl, { position: { x: 0, y: 0.9, z: 0 } });
    pitchTo(v, -6);
    let cMax = 0, frame = 0;
    loop(v, world, 5, raw({ brake: 1, handbrake: 1 }), (t, veh) => { cMax = Math.max(cMax, veh.axles[0].c); for (let i = 0; i < veh.gear.n; i++) if (veh.gear.pool[i].kind === 1 && veh.gear.pool[i].fn > 0) frame = Math.max(frame, veh.gear.pool[i].fn / 4); });
    console.log(`  info  front axle rose to ${cMax.toFixed(3)} m (frame at ${stockLimit.toFixed(3)}), peak frame force ${(frame / 1000).toFixed(0)} kN`);
    check('frame: drop onto the nose, front axle compression', cMax, +(stockLimit - 0.03).toFixed(3), +(stockLimit + 0.02).toFixed(3), { unit: ' m' });
    check('frame: stands still after', Math.abs(v.vel.length()), 0, 0.01, { unit: ' m/s' });
  }
  useCar('defender');
}

if (want('tyres') && !TUNED) {
  useCar('defender');
  const DG = 180 / Math.PI;
  const setup = ({ size, width, lift, travel, lock, built } = {}) => {
    const s = tuning.clone(built ? tuning.STOCK : tuning.PLAIN);
    if (size) { s.tyres.size = size; s.tyres.width = width; }
    s.suspension.lift = lift ?? s.suspension.lift;
    if (travel) s.suspension.front.travel = s.suspension.rear.travel = travel;
    if (lock) s.steering.lock = lock;
    return applySetup(makeCarParams('defender'), sanitize(s));
  };
  const loop = (v, world, secs, input, each) => {
    for (let i = 0, n = Math.round(secs / H); i < n; i++) {
      v.step(H, typeof input === 'function' ? input(i * H, v) : input);
      each?.(i * H, v);
      world.step();
    }
  };

  console.log('--- tyres: room in the wheel arches, stock');
  {
    const P = setup(), room = tyreRoom(P), ride = tuning.staticRide(P), lim = {};
    let worst = 0;
    for (const ai of [0, 1]) for (const s of [-1, 1]) worst = Math.max(worst, room.depth(ai, s, P.axles[ai].droopY + ride[ai].c, 0, 0, true));
    room.rack(0, P.axles[0].droopY + ride[0].c, 0, P.steer.maxAngle, lim);
    const atRide = Math.min(-lim.lo, lim.hi) * DG;
    room.rack(0, P.axles[0].droopY + P.axles[0].travel, 0, P.steer.maxAngle, lim);
    const atBump = Math.min(-lim.lo, lim.hi) * DG;
    console.log(`  info  stock lock ${(P.steer.maxAngle * DG).toFixed(1)} deg, tyre-limited lock at ride ${atRide.toFixed(1)}, at full bump ${atBump.toFixed(1)}`);
    check('tyres: stock wheels clear of the body at ride height', worst * 1000, 0, 0, { unit: ' mm' });
    check('tyres: stock lock at ride height', atRide, 34, 38, { unit: ' deg' });
    check('tyres: stock lock at full bump', atBump, 20, 32, { unit: ' deg' });
  }

  console.log('--- tyres: 38x13.5 at stock height, 0.36 m travel, dropped onto the nose');
  {
    const P = setup({ size: 38, width: 13.5, travel: 0.36 }), room = tyreRoom(P);
    let cT = 0;
    while (cT < 0.4 && room.depth(0, 1, P.axles[0].droopY + cT, 0, 0, true) <= 0) cT += 0.001;
    const world = makeWorld();
    const v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: 0.9, z: 0 } });
    pitchTo(v, -6);
    let cMax = 0, fMax = 0, rub = 0, deep = 0;
    loop(v, world, 5, raw({ brake: 1, handbrake: 1 }), (t, veh) => {
      const a = veh.axles[0];
      cMax = Math.max(cMax, a.c);
      for (let i = 0; i < 2; i++) { fMax = Math.max(fMax, veh.stops.fn[i]); rub = Math.max(rub, veh.stops.rub[i]); }
      for (const w of veh.wheels.slice(0, 2)) deep = Math.max(deep, room.depth(0, w.side, a.droopY + a.c, a.phi, w.steer, true));
    });
    console.log(`  info  tyre meets the arch at front compression ${cT.toFixed(3)} m (frame ${frameTravel(P, 0).toFixed(3)} m), axle rose to ${cMax.toFixed(3)} m, peak tyre stop ${(fMax / 1000).toFixed(0)} kN`);
    check('tyres: big tyres stop the axle at the arch', cMax, +(cT - 0.03).toFixed(3), +(cT + 0.01).toFixed(3), { unit: ' m' });
    check('tyres: deepest tyre overlap with the body', deep * 1000, 0, 15, { unit: ' mm' });
    check('tyres: rubbing tyre drags', rub, 1, 1e6, { unit: ' N m' });
    check('tyres: stands still after', v.vel.length(), 0, 0.01, { unit: ' m/s' });
  }

  console.log('--- tyres: 38x13.5 with 48 deg lock, full lock at walking pace');
  {
    const P = setup({ size: 38, width: 13.5, lock: 48 }), room = tyreRoom(P), ride = tuning.staticRide(P), lim = {};
    room.rack(0, P.axles[0].droopY + ride[0].c, 0, P.steer.maxAngle, lim);
    const world = makeWorld();
    const v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: 0.1, z: 0 } });
    v.drivetrain.range = 'low';
    loop(v, world, 1, raw());
    let st = 0, held = 9;
    loop(v, world, 10, (t, veh) => raw({ steer: 1, throttle: veh.speed < 1.5 ? 0.5 : 0 }), (t, veh) => {
      for (const w of veh.wheels.slice(0, 2)) st = Math.max(st, Math.abs(w.steer));
      if (t > 2) held = Math.min(held, veh.steerAngle);
    });
    console.log(`  info  tyre-limited lock at ride ${(lim.hi * DG).toFixed(1)} deg (set 48), widest wheel ${(st * DG).toFixed(1)} deg`);
    check('tyres: 48 deg lock cut where big tyres touch', lim.hi * DG, 5, 30, { unit: ' deg' });
    check('tyres: lock held at the stop', (lim.hi - held) * DG, -0.01, 0.01, { unit: ' deg' });
  }

  for (const [label, o] of [['stock', {}], ['35x12.5', { size: 35, width: 12.5 }], ['as built', { built: true }]]) for (const side of [1, -1]) {
    console.log(`--- tyres: ${label}, full lock ${side > 0 ? 'right' : 'left'} over bumps at 25 km/h`);
    const P = setup(o), size = 200, n = 400, N = n + 1, heights = new Float32Array(N * N);
    for (let c = 0; c < N; c++) for (let r = 0; r < N; r++) {
      const x = c * size / n, z = r * size / n;
      heights[c * N + r] = 0.06 * (Math.sin(x * 1.1 + 1) * Math.cos(z * 0.9) + 0.6 * Math.sin(x * 2.3 + z * 1.7 + 2) + 0.35 * Math.sin(z * 3.9 - x * 3.1));
    }
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = H;
    world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, heights, { x: size, y: 1, z: size }).setFriction(0.8));
    world.step();
    const v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: 0.5, z: 0 } });
    v.steerAssist = 'off';
    let prev = 0, kick = 0, low = 9, hits = 0, on = false;
    loop(v, world, 11, (t, veh) => raw({ steer: t > 3 ? side : 0, throttle: veh.speed < 25 / 3.6 ? 0.5 : 0 }), (t, veh) => {
      const a = veh.steerAngle * side;
      if (t > 4) { kick = Math.max(kick, prev - a); low = Math.min(low, a); }
      const touch = veh.stops.fn[0] + veh.stops.fn[1] > 0;
      if (t > 4 && touch && !on) hits++;
      on = touch;
      prev = a;
    });
    check(`tyres (${label}): steering kicked back in one step`, kick * DG, 0, 0.35, { unit: ' deg' });
    check(`tyres (${label}): lowest steering angle`, low * DG, 24, 36, { unit: ' deg' });
    check(`tyres (${label}): tyre hits on the arch`, hits, 0, 3);
    world.free();
  }
  useCar('defender');
}

if (want('splash') && !TUNED) {
  console.log('--- spray off a wet road, and what of it hits the truck');
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  const drive = (speed, wet, level) => {
    const world = makeWorld(), v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: 0.1, z: 300 }, ...(level === undefined ? {} : { water: { level: () => level, flow: (x, z, o) => { o.x = o.z = 0; } } }) });
    run(v, world, 1, raw());
    v.body.setLinvel({ x: 0, y: 0, z: -speed }, true);
    for (let i = 2; i < v.drivetrain.w.length; i++) v.drivetrain.w[i] = speed / v.R;
    const scene = new THREE.Scene(), wind = { x: 0, y: 0, z: 0 }, waterAt = () => level ?? -Infinity, dust = new Particles(scene, { heightAt: () => 0, waterAt }), light = dust.mat.uniforms;
    const spray = new Spray(scene, { light, wind, ground: () => 0, waterAt }), plume = new Plume(scene, { light, wind }), thrown = { water: 0, haze: 0 };
    plume.due = () => true; plume.add = (m, kind, x, y, z, vel, f, a, U, W, o) => { if (kind === WATER) { thrown.water += o.strength; thrown.haze += o.strength * (o.haze || 0); } };
    const splash = new Splash({ spray, plume, dust, bits: null, soil: { news: new Float32Array(0), fresh: 0 }, movers: null, waterAt }), cam = new THREE.PerspectiveCamera(), B = P.colliders, out = { ml: 0, off: 0, nan: 0 };
    dust.wet = wet;
    const all = v.wheels.map(w => w.surf);
    for (let i = 0; i < 90; i++) {
      run(v, world, 1 / 60, raw({ throttle: 0.3 }));
      for (const w of v.wheels) w.surf = SURFACES.asphalt;
      spray.update(1 / 60, cam, 500); splash.update(v, 1 / 60);
      const { a, n } = splash.hits;
      for (let k = 0; k < n; k++) {
        const o = k * HIT, on = B.some(b => [0, 1, 2].every(q => Math.abs(a[o + q] - b[q]) < b[q + 3] + 0.06));
        out.ml += a[o + 9]; if (!on) out.off++; for (let q = 0; q < HIT; q++) if (!Number.isFinite(a[o + q])) out.nan++;
      }
    }
    v.wheels.forEach((w, i) => { w.surf = all[i]; });
    world.free();
    return { ...thrown, ...out };
  };
  const dry = drive(22, 0), slow = drive(8, 1), fast = drive(25, 1), ford = drive(8, 0, 0.3);
  check('dry road: water thrown', dry.water + dry.ml, 0, 0);
  check('wet road: haze at 90 km/h over 30 km/h', fast.haze / slow.haze, 5, 400);
  check('wet road: water at 90 km/h over 30 km/h', fast.water / slow.water, 2, 12);
  check('wet road at 90 km/h: water on the truck', fast.ml, 5, 5000, { unit: ' ml' });
  check('ford at 30 km/h: water on the truck', ford.ml, 5, 50000, { unit: ' ml' });
  check('hits off the body or not a number', dry.off + slow.off + fast.off + ford.off + dry.nan + slow.nan + fast.nan + ford.nan, 0, 0);
}

console.log(`\n${passed} passed, ${failed} failed${skipped ? `, ${skipped} not checked (TUNE)` : ''}`);
if (failed) process.exit(1);
