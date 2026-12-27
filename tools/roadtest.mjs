import RAPIER from '@dimforge/rapier3d-compat';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { CAR_IDS } from '../src/cars/index.js';
import { carParams, restY, pressures } from './car.mjs';
import { SURFACES } from '../src/vehicle/tire.js';
await RAPIER.init();

const H = 1 / 240, DEG = 180 / Math.PI, G = 9.81;
const ids = (process.argv[2] || process.env.CAR || CAR_IDS.join(',')).split(',');
const parts = (process.argv[3] || 'mass,accel,top,brake,straight,circle,corner,step').split(',');
const surface = SURFACES[process.argv[4] || 'asphalt'];
const plain = !!process.env.PLAIN;

function spawn(P, { length = 3000, width = 400, z = 0, x = 0 } = {}) {
  const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
  world.timestep = H;
  const nx = Math.max(8, Math.round(width / 20)), nz = Math.round(length / 20);
  world.createCollider(RAPIER.ColliderDesc.heightfield(nz, nx, new Float32Array((nx + 1) * (nz + 1)), { x: width, y: 1, z: length }));
  world.step();
  const v = new Vehicle(RAPIER, world, P, { position: { x, y: restY(P), z }, surfaceAt: () => surface });
  v.pressures = pressures();
  v.steerAssist = process.env.ASSIST || 'off'; v.esc = !!process.env.ASSIST;
  const idle = { throttle: 0, brake: 0, steer: 0, clutch: 0, handbrake: 0, analogSteer: true };
  const go = (o = {}) => { v.step(H, { ...idle, ...o }); world.step(); };
  for (let i = 0; i < 480; i++) go({ brake: 1 });
  if (v.drivetrain.mode === 'auto') v.drivetrain.setSelector('D');
  return { v, go, free: () => world.free() };
}
const share = (v, deg) => { const s = Math.abs(v.speed), lim = 1 / (1 + Math.max(0, s - 8) / 30); return Math.max(-1, Math.min(1, deg / DEG / (v.P.steer.maxAngle * lim))); };
const cruise = (v, kmh) => Math.max(0, Math.min(1, (kmh - v.speed * 3.6) * 0.25 + 0.25));
const lane = v => { const h = Math.atan2(v.vel.x, -v.vel.z), aim = Math.max(-0.05, Math.min(0.05, -0.01 * v.pos.x)); return share(v, Math.max(-6, Math.min(6, (aim - h) * DEG * 0.3))); };
const roll = v => Math.asin(Math.max(-1, Math.min(1, v.right.y))) * DEG;

const RUNS = {
  mass(P) {
    const { v, free } = spawn(P), F = v.wheels.map(w => w.FnAvg), tot = F.reduce((a, b) => a + b, 0);
    const half = F.slice(0, v.nW / 2).reduce((a, b) => a + b, 0), com = v.com.y;
    free();
    return { 'mass kg': v.totalMass, 'front %': 100 * half / tot, 'com m': com, 'tilt °': Math.atan(P.track / 2 / com) * DEG };
  },
  accel(P) {
    const { v, go, free } = spawn(P, { length: 3000, z: 1450, width: 160 }), o = {};
    let t = 0;
    while (t < 45 && !(o['0-100 s'])) { go({ throttle: 1, steer: lane(v) }); t += H; const k = v.speed * 3.6; if (k >= 60 && !o['0-60 s']) o['0-60 s'] = t; if (k >= 100) o['0-100 s'] = t; }
    if (o['0-100 s']) {
      let i = 0;
      while (v.speed > 80 / 3.6 && i++ < 240 * 60) go({ brake: v.speed * 3.6 > 82 ? 0.3 : 0, steer: lane(v) });
      for (i = 0; i < 480; i++) go({ throttle: cruise(v, 80), steer: lane(v) });
      let t0 = 0; while (v.speed < 120 / 3.6 && t0 < 40) { go({ throttle: Math.min(1, t0 / 0.15), steer: lane(v) }); t0 += H; }
      if (v.speed >= 120 / 3.6) o['80-120 s'] = t0;
    }
    free();
    return o;
  },
  top(P) {
    const { v, go, free } = spawn(P, { length: 12000, z: 5900, width: 160 });
    let t = 0, was = 0, best = 0;
    while (t < 170 && v.pos.z > -5800) { go({ throttle: 1, steer: lane(v) }); t += H; best = Math.max(best, v.speed); if (Math.round(t / H) % 2400 === 0) { if (t > 40 && v.speed - was < 0.12) break; was = v.speed; } }
    const o = { 'top km/h': best * 3.6 };
    const gear = v.drivetrain.gearLabel(), slow = Math.min(100, best * 3.6 * 0.98);
    for (let i = 0; i < 240 * 60 && v.speed * 3.6 > slow; i++) go({ brake: 0.15, steer: lane(v) });
    for (let i = 0; i < 240 * 6; i++) go({ throttle: cruise(v, slow), steer: lane(v) });
    o['gear at top'] = gear; o['rpm at 100'] = v.drivetrain.rpm; o['gear at 100'] = v.drivetrain.gearLabel();
    free();
    return o;
  },
  brake(P) {
    const { v, go, free } = spawn(P, { length: 6000, z: 2900, width: 160 }), o = {};
    for (const from of [60, 100]) {
      let i = 0;
      while (v.speed < (from + 0.5) / 3.6 && i++ < 240 * 60) go({ throttle: 1, steer: lane(v) });
      if (v.speed < from / 3.6) break;
      for (let k = 0; k < 24; k++) go();
      const v0 = v.speed, p0 = v.pos.clone(), y0 = v.yaw();
      let t = 0, dive = 0;
      while (v.speed > 0.15 && t < 15) { go({ brake: Math.min(1, t / 0.12) }); t += H; dive = Math.min(dive, Math.asin(v.fwd.y) * DEG); }
      o[`${from}-0 m`] = p0.distanceTo(v.pos) * (from / 3.6 / v0) ** 2;
      o[`dive ${from} °`] = -dive; o[`yaw ${from} °`] = Math.abs(v.yaw() - y0) * DEG;
      for (let k = 0; k < 240; k++) go();
    }
    free();
    return o;
  },
  straight(P) {
    const { v, go, free } = spawn(P, { length: 6000, z: 2900, width: 1000 }), o = {}, kmh = P.manualOnly ? 60 : 100;
    let t = 0;
    while (v.speed < kmh / 3.6 && t < 60) { go({ throttle: 1 }); t += H; }
    o['pull, full power m'] = Math.abs(v.pos.x); o['heading °'] = Math.abs(v.yaw()) * DEG;
    for (let i = 0; i < 960; i++) go({ throttle: cruise(v, kmh), steer: lane(v) });
    const x0 = v.pos.x, z0 = v.pos.z, y0 = v.yaw();
    for (let i = 0; i < 240 * 8; i++) go({ throttle: cruise(v, kmh) });
    const d = v.pos.clone(); d.x -= x0; d.z -= z0;
    o['drift, cruise 8 s m'] = Math.abs(d.x * Math.cos(y0) - d.z * Math.sin(y0));
    free();
    return o;
  },
  circle(P) {
    const { v, go, free } = spawn(P, { length: 400 });
    let R = 0, n = 0;
    for (let i = 0; i < 240 * 14; i++) {
      go({ steer: 1, throttle: v.speed < 1.6 ? 0.18 + 0.5 * Math.max(0, 1 - v.speed) : 0, brake: v.speed > 2.2 ? 0.2 : 0 });
      if (i > 240 * 8) { v.pointVel(v.wheels[0].hub, v._v3 ??= v.vel.clone()); R += Math.hypot(v._v3.x, v._v3.z) / Math.abs(v.angVel.y); n++; }
    }
    free();
    return { 'kerb circle m': 2 * R / n + P.tire.width, 'lock °': P.steer.maxAngle * DEG, 'turns': 2 * P.steer.maxAngle * P.steer.ratio / (2 * Math.PI) };
  },
  corner(P) {
    const kmh = P.manualOnly ? 50 : 80;
    const { v, go, free } = spawn(P, { length: 6000, width: 6000 });
    let i = 0;
    while (v.speed < kmh / 3.6 && i++ < 240 * 60) go({ throttle: cruise(v, kmh + 2) });
    for (let k = 0; k < 480; k++) go({ throttle: cruise(v, kmh) });
    let ay = 0, r = 0, best = 0, bestRoll = 0, low = 1e9, over = false, spun = false;
    const rows = [], L = P.steer.centreZ === undefined ? P.wheelbase : P.steer.centreZ - P.axles[0].z;
    for (let k = 0; k < 240 * 24; k++) {
      const d = k * H * 0.7;
      go({ steer: share(v, d), throttle: cruise(v, kmh) });
      const a = v.speed * -v.angVel.y / G;
      ay += (a - ay) * H / 0.25; r += (roll(v) - r) * H / 0.25;
      const beta = Math.atan2(v.vel.dot(v.right), Math.abs(v.speed)) * DEG;
      if (v.up.y < 0.6) { over = true; break; }
      if (Math.abs(beta) > 30) { spun = true; break; }
      if (v.speed * 3.6 < kmh * 0.75) break;
      if (k > 240 && ay > best) { best = ay; bestRoll = r; low = Math.min(...v.wheels.map(w => w.FnAvg)) / (v.totalMass * G / v.nW); }
      if (k % 60 === 0) rows.push([v.steerAngle * DEG, ay, Math.abs(r), v.speed]);
    }
    const at = g => { for (let q = 1; q < rows.length; q++) if (rows[q][1] >= g) { const [a, b] = [rows[q - 1], rows[q]], f = (g - a[1]) / (b[1] - a[1]); return a.map((x, n) => x + (b[n] - x) * f); } return null; };
    const a = at(0.1), b = at(0.35), us = a && b ? ((b[0] - L * 0.35 * G / b[3] ** 2 * DEG) - (a[0] - L * 0.1 * G / a[3] ** 2 * DEG)) / 0.25 : NaN;
    free();
    return { 'max lat g': best, 'roll °/g': a && b ? (b[2] - a[2]) / 0.25 : NaN, 'roll at max °': Math.abs(bestRoll), 'understeer °/g': us, 'inner wheel load': low, end: over ? 'ROLLED' : spun ? 'SPUN' : 'slides' };
  },
  step(P) {
    const kmh = P.manualOnly ? 50 : 80, o = {};
    const L = P.steer.centreZ === undefined ? P.wheelbase : P.steer.centreZ - P.axles[0].z;
    const { v, go, free } = spawn(P, { length: 6000, width: 6000 });
    let i = 0;
    while (v.speed < kmh / 3.6 && i++ < 240 * 60) go({ throttle: cruise(v, kmh + 2) });
    for (let k = 0; k < 720; k++) go({ throttle: cruise(v, kmh) });
    const d = (L / (v.speed ** 2) * 0.4 * G) * DEG + 1.0, trace = [], rs = [];
    for (let k = 0; k < 240 * 5; k++) { go({ steer: share(v, Math.min(d, k * H * 20)), throttle: cruise(v, kmh) }); trace.push(-v.angVel.y); rs.push(Math.abs(roll(v))); }
    const tail = trace.slice(-240).reduce((a, b) => a + b, 0) / 240, peak = Math.max(...trace), rTail = rs.slice(-240).reduce((a, b) => a + b, 0) / 240;
    o['yaw 90 % s'] = trace.findIndex(x => x > 0.9 * tail) * H; o['yaw overshoot %'] = 100 * (peak / tail - 1); o['roll overshoot %'] = 100 * (Math.max(...rs) / rTail - 1); o['step g'] = tail * v.speed / G;
    for (let k = 0; k < 240 * 4; k++) { go({ throttle: cruise(v, kmh) }); trace.push(-v.angVel.y); }
    const off = trace.slice(240 * 5); let settle = 0; off.forEach((x, k) => { if (Math.abs(x) > 0.05 * tail) settle = k; });
    o['settles s'] = settle * H;
    free();
    return o;
  },
};

for (const id of ids) {
  const P = () => carParams(id), out = {};
  for (const p of parts) Object.assign(out, RUNS[p](P()));
  if (process.env.JSON) { console.log(JSON.stringify({ id, ...out })); continue; }
  console.log(`${P().name}${plain ? ' (plain)' : ''} on ${surface.name.toLowerCase()}`);
  for (const [k, x] of Object.entries(out)) console.log(`  ${k.padEnd(18)} ${typeof x === 'number' ? (Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2)) : x}`);
}
