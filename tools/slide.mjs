import RAPIER from '@dimforge/rapier3d-compat';
import { Vehicle, STEER_ASSIST, STABILITY } from '../src/vehicle/Vehicle.js';
import { SURFACES } from '../src/vehicle/tire.js';
import { carParams, pressures, restY } from './car.mjs';
await RAPIER.init();
for (const [k, o] of [['SA_', STEER_ASSIST.strong], ['ESC_', STABILITY]]) for (const j in o) if (process.env[k + j]) o[j] = JSON.parse(process.env[k + j]);

const H = 1 / 240, DEG = 180 / Math.PI;
const [,, surfs = 'gravel,dirt,asphalt', speeds = '70', ways = 'brake'] = process.argv;
const SETUP = process.env.SETUP || 'locked', TRACE = !!process.env.TRACE, GOAL = +(process.env.ANGLE || (SETUP === 'rear' ? 18 : 25)), HOLD = 4, OUT = 4;
const TRIES = +(process.env.TRIES || 32), FROM = +(process.env.FROM || 0);
const vdc = (n, b) => { let v = 0, d = 1; while (n) { d *= b; v += (n % b) / d; n = Math.floor(n / b); } return v; };
const player = i => {
  const r = b => vdc(i + 1, b), at = (b, lo, hi) => lo + (hi - lo) * r(b);
  return { delay: at(2, 0.15, 0.25), base: SETUP === 'rear' ? at(3, -0.35, 0.1) : at(3, -0.6, 0.6), gain: at(5, 0.4, 1.6), calm: at(7, 0.1, 0.6), lift: SETUP === 'rear' ? at(11, -6, 8) : at(11, 4, 18), back: at(13, 0.6, 1.2), ease: at(17, 0, 0.4) };
};

function run(surf, kmh, way, me) {
  const P = carParams();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = H;
  world.createCollider(RAPIER.ColliderDesc.heightfield(100, 100, new Float32Array(101 * 101), { x: 4000, y: 1, z: 4000 }));
  world.step();
  const v = new Vehicle(RAPIER, world, P, { position: { x: 0, y: restY(P) + 0.02, z: 0 }, surfaceAt: () => SURFACES[surf] }), d = v.drivetrain;
  v.pressures = pressures();
  v.esc = v.tc = SETUP === 'stock';
  v.abs = true;
  if (SETUP === 'stock') v.steerAssist = 'strong';
  else if (SETUP === 'rear') { v.steerAssist = 'light'; if (d.layout.rwd.length) d.rwd = true; if (d.layout.lockers) d.rearLock = true; }
  else { v.steerAssist = 'off'; if (d.canLockCentre) d.centerLock = true; if (d.layout.lockers) d.locks.fill(true); }
  if (process.env.GEAR) { d.setGearbox('manual'); d.manualGear = 2; }
  const lock = P.steer.maxAngle * DEG, sr = P.engine.shiftRpm || 4800;
  const o = { in: null, band: 0, n: 0, sum: 0, sq: 0, speed: 0, taps: 0, roll: 0, over: 0, settle: 0 };
  const raw = { throttle: 0, brake: 0, steer: 0, clutch: 0, handbrake: 0, analogSteer: false };
  const keys = { w: 0, s: 0, a: 0, off: 0, since: 1 }, seen = [];
  const T0 = 1.2;
  let out = null, rate = 0, last = 0;
  for (let i = 0; i < 240 * 20; i++) {
    const t = i * H;
    if (i === 120) {
      v.body.setLinvel({ x: 0, y: 0, z: -kmh / 3.6 }, true);
      const w = kmh / 3.6 / v.wheels[0].Re;
      for (let k = 2; k < d.nB; k++) d.w[k] = w;
      const g = P.auto.ratios.findIndex((r, k) => w * Math.abs(d.ratioFor('auto', k + 1)) * 30 / Math.PI < 0.75 * sr);
      if (d.mode === 'auto') { d.selector = 'D'; d.autoGear = Math.max(0, g) + 1; }
      d.w[1] = w * d.currentRatio(); d.w[0] = Math.max(d.w[0], d.w[1]);
    }
    const sp = v.vel.length(), vx = v.vel.dot(v.fwd);
    const slide = sp > 2 ? -Math.atan2(v.vel.dot(v.right), vx) * DEG : 0, yaw = -v.angVel.dot(v.up) * DEG;
    if (i % 12 === 0) { const r = (slide - last) / (12 * H); last = slide; if (Math.abs(r) < 400) rate += (r - rate) * 0.5; }
    seen.push([slide, rate, yaw]);
    if (seen.length > me.delay / H) seen.shift();
    if (t < T0) keys.w = t > 0.5 && sp * 3.6 < kmh ? 1 : 0;
    else {
      const ph = t - T0, [b, db, y] = seen[0], soon = b + db * me.delay;
      let aim;
      raw.handbrake = 0; keys.s = 0;
      if (o.in === null) {
        if (ph > 5) break;
        keys.s = way === 'brake' && ph < 0.6 ? 1 : 0;
        raw.handbrake = way === 'hand' && ph > 0.15 && ph < 0.65 ? 1 : 0;
        keys.w = ph > 0.7 ? 1 : 0;
        aim = way === 'flick' && ph < 0.4 ? -lock : lock;
        if (soon > 0.5 * GOAL) o.in = ph;
      } else if (out === null) {
        if (soon > GOAL + me.lift) keys.off = 1; else if (soon < GOAL + me.lift - 5) keys.off = 0;
        keys.w = 1 - keys.off;
        aim = me.base * lock + me.gain * (GOAL - soon) - me.calm * db;
        if (ph > o.in + HOLD) out = ph;
      } else {
        keys.w = Math.abs(b) < 8 && ph - out > 0.5 ? 1 : 0;
        aim = Math.abs(b) < 3 && Math.abs(y) < 8 ? 0 : -me.back * soon - me.ease * db;
      }
      if (SETUP === 'stock' && o.in !== null) { aim = out === null ? lock : 0; keys.w = out === null ? 1 : keys.w; }
      aim = Math.max(-lock, Math.min(lock, aim));
      const side = Math.sign(aim), e = (aim - v.steerAngle * DEG) * side;
      let want = Math.abs(aim) < 3 ? 0 : SETUP === 'stock' ? side : e > 0.12 * lock ? side : e < -0.12 * lock ? 0 : keys.a === side ? side : 0;
      keys.since += H;
      if (want !== keys.a && keys.since > 0.07) { keys.a = want; keys.since = 0; if (want) o.taps++; }
      o.roll = Math.max(o.roll, Math.abs(Math.asin(v.right.y)) * DEG);
      if (o.in !== null && out === null && ph > o.in + 0.4) { o.n++; o.sum += slide; o.sq += slide * slide; o.speed += sp * 3.6; if (slide > 10 && slide < 45) o.band++; }
      if (out !== null) { o.over = Math.max(o.over, -slide); if (Math.abs(slide) > 4 || Math.abs(yaw) > 10) o.settle = ph - out; if (ph - out > OUT) break; }
      if (Math.abs(slide) > 90 && sp > 3) { o.spun = true; break; }
      if (v.up.y < 0.5) { o.rolled = true; break; }
      if (sp < 2.5) { o.stopped = true; break; }
    }
    raw.throttle += Math.max(-5 * H, Math.min(2.2 * H, keys.w - raw.throttle));
    raw.brake += Math.max(-6 * H, Math.min(3.5 * H, keys.s - raw.brake));
    raw.steer = keys.a;
    if (process.env.GEAR && !d.shift) { if (d.rpm > sr - 100 && d.manualGear < P.manual.ratios.length) d.requestShift(1); else if (d.rpm < 0.42 * sr && d.manualGear > 2) d.requestShift(-1); }
    v.step(H, raw);
    world.step();
    if (TRACE && t > T0 && i % 48 === 0) console.log(`${(t - T0).toFixed(1)} ${(sp * 3.6).toFixed(0).padStart(3)}km/h slide ${slide.toFixed(0).padStart(4)} yaw ${yaw.toFixed(0).padStart(4)} steer ${(v.steerAngle * DEG).toFixed(0).padStart(4)} key ${keys.a} W${keys.w} ${d.gearLabel()} ${d.rpm.toFixed(0)} roll ${(Math.asin(v.right.y) * DEG).toFixed(1)} slips ${v.wheels.map(w => w.slipNorm.toFixed(1)).join('/')}`);
  }
  world.free();
  o.held = o.n ? o.band / o.n : 0;
  o.done = out !== null && !o.spun && !o.rolled;
  o.good = o.done && o.held > 0.7 && o.settle < 2.5 && o.over < 20;
  return o;
}

const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
const f = (x, n = 0) => Number.isFinite(x) ? x.toFixed(n) : '-';
for (const surf of surfs.split(',')) for (const kmh of speeds.split(',').map(Number)) for (const way of ways.split(',')) {
  const all = Array.from({ length: TRIES }, (_, i) => run(surf, kmh, way, player(i + FROM)));
  const ran = all.filter(o => o.n > 100), done = all.filter(o => o.done), pct = a => f(100 * a.length / all.length).padStart(3) + '%';
  const rms = o => Math.sqrt(Math.max(0, o.sq / o.n - (o.sum / o.n) ** 2));
  if (process.env.EACH) all.forEach((o, i) => { const m = player(i + FROM); console.log(Object.entries(m).map(([k, x]) => `${k} ${x.toFixed(2)}`).join(' '), `| held ${f(100 * o.held)} at ${f(o.sum / o.n)}±${f(rms(o))} over ${f(o.over)} settle ${f(o.settle, 1)}`, o.spun ? 'SPUN' : '', o.good ? 'GOOD' : ''); });
  const best = all.map((o, i) => [o.good ? rms(o) + o.settle * 3 + o.over : 1e3, i]).sort((a, b) => a[0] - b[0])[0];
  console.log(`${(process.env.CAR || 'defender').padEnd(8)} ${SETUP.padEnd(6)} ${surf.padEnd(8)}${kmh} ${way.padEnd(5)} good ${pct(all.filter(o => o.good))} | slide starts ${pct(all.filter(o => o.in !== null))} after ${f(avg(all.filter(o => o.in !== null).map(o => o.in)), 1)} s, held ${f(100 * avg(ran.map(o => o.held)))}% at ${f(avg(ran.map(o => o.sum / o.n)))}±${f(avg(ran.map(rms)))}°, ${f(avg(ran.map(o => o.speed / o.n)))} km/h | comes back ${pct(done)}, swings ${f(avg(done.map(o => o.over)))}°, ${f(avg(done.map(o => o.settle)), 1)} s | roll ${f(Math.max(...all.map(o => o.roll)))}° spun ${pct(all.filter(o => o.spun))} rolled ${pct(all.filter(o => o.rolled))} | best ${best[0] < 1e3 ? best[1] + FROM : '-'}`);
}
