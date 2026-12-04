// A keyboard player on the trail: drives the classic map's main trail loop (or an endless window's longest road)
// with the keys only, the way a person does: W / S and A / D are on or off, pressed on what was seen a reaction
// time ago, never for less than a tap. Reports how the lap went (speed, trail departures, hits, rollovers,
// spins) and how it felt (roll and yaw rates, sideways jerk, steering taps).
//   node tools/keylap.mjs [kmh=60] [cornerG=0.35] [secs=120]
//   CAR=gclass|lancia|btr80   MODE=strong|light|off (steering assist)   ESC=0 (stability control off)
//   DELAY=0.18 (reaction time, s)   START=0 (m along the trail)   LOOK=1 (s the player looks ahead)
//   PAD=1: the same player on an analog stick, for comparison   TRACE=1 (four lines a second, and each mistake)
//   SA_<key>= / ESC_<key>= (JSON): one of STEER_ASSIST.strong's / STABILITY's numbers for this run
// Not a lap-time tool: the driver is deliberately ordinary. It answers "can the car be driven on a keyboard".
// A truck that leaves the trail for good (6 m), rolls over or gets stuck counts once and is put back on the
// trail. One lap is one sample: compare settings with tools/keylaps.mjs.
import RAPIER from '@dimforge/rapier3d-compat';
import { Vehicle, STEER_ASSIST, STABILITY } from '../src/vehicle/Vehicle.js';
import { makeCarParams } from '../src/vehicle/carParams.js';
import { useCar, applySetup, STOCK, clone } from '../src/vehicle/tuning.js';
import { buildProps } from '../src/world/props.js';
import { loadWindow, longestRoad } from './worldwindow.mjs';
await RAPIER.init();
// SA_<key>= / ESC_<key>= (JSON) change the steering assist's and the stability control's numbers for this run
for (const k of Object.keys(STEER_ASSIST.strong)) if (process.env['SA_' + k]) STEER_ASSIST.strong[k] = JSON.parse(process.env['SA_' + k]);
for (const k of Object.keys(STABILITY)) if (process.env['ESC_' + k]) STABILITY[k] = JSON.parse(process.env['ESC_' + k]);

const carParams = () => { if (!process.env.CAR) return makeCarParams('defender'); useCar(process.env.CAR); return applySetup(makeCarParams(), clone(STOCK)); };
const kmhCap = +(process.argv[2] || 60), cornerG = +(process.argv[3] || 0.35), secs = +(process.argv[4] || 120);
const DELAY = +(process.env.DELAY || 0.18), PAD = !!process.env.PAD, TRACE = !!process.env.TRACE;
const LOOK = +(process.env.LOOK || 1.0);
const LEFT = 6;   // m from the trail's centre line: off it for good
const H = 1 / 240, G = 9.81;

const world = new RAPIER.World({ x: 0, y: -G, z: 0 });
world.timestep = H;
const { terrain, win } = loadWindow();
terrain.createCollider(RAPIER, world);
const colliderSurface = new Map();
const props = buildProps(RAPIER, world, terrain, colliderSurface, null, win);
props.stream.ring = 99; props.stream.cur = -1; props.stream.update(0, 0);
world.step();
const surfaceAt = (col, p) => (col && colliderSurface.get(col.handle)) || terrain.surfaceAt(p.x, p.z);

let curve, loop = true;
if (!terrain.roads.length) curve = terrain.trailCurves[0];
else {
  const lr = longestRoad(terrain), rp = lr.road.path;
  curve = new (await import('../src/world/terrain.js')).Path(rp.xs.slice(lr.k0, lr.k1), rp.zs.slice(lr.k0, lr.k1));
  loop = false;
}
const LEN = curve.getLength(), NP = Math.round(LEN / 0.25), pts = curve.getSpacedPoints(NP), seg = LEN / NP;
const at = i => pts[loop ? ((i % NP) + NP) % NP : Math.max(0, Math.min(NP, i))];
// the trail's curvature (1 / m, + = right) over ~6 m, per point
const curv = new Float32Array(NP + 1);
{
  const k = Math.round(3 / seg);
  for (let i = 0; i <= NP; i++) {
    const a = at(i - k), b = at(i), c = at(i + k);
    let dh = Math.atan2(c.x - b.x, -(c.z - b.z)) - Math.atan2(b.x - a.x, -(b.z - a.z));
    while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    curv[i] = dh / (k * seg);
  }
}
const startI = Math.round((12 + +(process.env.START || 0)) / seg) % NP;
const place = i => { const p = at(i), q = at(i + Math.round(2.5 / seg)); return [{ x: p.x, y: terrain.heightAt(p.x, p.z) + 0.3, z: p.z }, Math.atan2(-(q.x - p.x), -(q.z - p.z))]; };
const P = carParams();
const [p0, yaw0] = place(startI);
const v = new Vehicle(RAPIER, world, P, { position: p0, yaw: yaw0, surfaceAt });
if (process.env.MODE) v.steerAssist = process.env.MODE;
if (process.env.ESC === '0') v.esc = false;

let best = startI;
function nearest() {
  let bi = best, bd = 1e9;
  for (let k = -Math.round(15 / seg); k <= Math.round(50 / seg); k += 2) {
    const p = at(best + k), d = (p.x - v.pos.x) ** 2 + (p.z - v.pos.z) ** 2;
    if (d < bd) { bd = d; bi = best + k; }
  }
  best = loop ? ((bi % NP) + NP) % NP : Math.max(0, Math.min(NP, bi));
  return Math.sqrt(bd);
}

// ---- what the player sees and wants (no delay yet)
const BRAKE_G = 0.4;   // an ordinary player's braking for a corner
function see() {
  const sp = Math.max(v.speed, 0);
  // the turn the player wants: the trail's own bend where the truck will be in half a second, plus what takes
  // it back onto the trail: the turn towards a spot LOOK s ahead on the trail's direction (not on the trail
  // itself: aiming at the trail far ahead cuts every corner)
  const p = at(best), q = at(best + Math.round(1.5 / seg));
  let tx = q.x - p.x, tz = q.z - p.z; const tl = Math.hypot(tx, tz); tx /= tl; tz /= tl;
  const ey = (p.x - v.pos.x) * v.right.x + (p.z - v.pos.z) * v.right.z;          // the trail is this far to the right
  const epsi = Math.atan2(tx * v.right.x + tz * v.right.z, tx * v.fwd.x + tz * v.fwd.z);   // and turns right of the nose by this
  const Ld = Math.max(8, sp * LOOK);
  const kBack = 2 * (ey + Ld * Math.sin(epsi)) / (Ld * Ld);
  const kTrail = curv[loop ? (best + Math.round(sp * 0.5 / seg)) % NP : Math.min(NP, best + Math.round(sp * 0.5 / seg))];
  const kWant = kTrail + kBack;
  // how fast: the corners within braking distance
  let vt = kmhCap / 3.6;
  const reach = Math.round((sp * sp / (2 * BRAKE_G * G) + sp * 1.2 + 15) / seg);
  for (let k = 0; k <= reach; k += 4) {
    const c = Math.abs(curv[loop ? (best + k) % NP : Math.min(NP, best + k)]);
    if (c < 1e-4) continue;
    const vc = Math.sqrt(cornerG * G / c);
    vt = Math.min(vt, Math.sqrt(vc * vc + 2 * BRAKE_G * G * Math.max(0, k * seg - sp * 0.4)));
  }
  return { kWant, vt };
}

// ---- the hands: keys from what was seen DELAY ago
const seen = [];
const keys = { steer: 0, w: 0, s: 0, tSteer: 0, tW: 0, tS: 0, taps: 0 };
let kNow = 0, kRate = 0;
function drive(t) {
  const sp = v.speed;
  const yawRight = -v.angVel.dot(v.up);
  const k = Math.abs(sp) > 2 ? yawRight / sp : 0;
  kRate += ((k - kNow) / H - kRate) * Math.min(1, H / 0.12);
  kNow = k;
  seen.push({ t, ...see(), k, kRate, sp });
  while (seen.length > 1 && seen[1].t <= t - DELAY) seen.shift();
  const s = seen[0];
  if (PAD) {
    // analog stick: the road-wheel angle for that turn (with the understeer a driver learns), as a share of what
    // the stick gives at this speed
    const va = Math.abs(v.speed), span = v.steerAssist === 'off' ? P.steer.maxAngle / (1 + Math.max(0, va - 8) / 30) : v.steerSpan(va);
    const steer = Math.max(-1, Math.min(1, Math.atan(P.wheelbase * s.kWant) * (1 + 0.002 * va * va) / span));
    const dv = s.vt - s.sp;
    return { throttle: dv > 0 ? Math.min(1, 0.25 + dv * 0.35) : 0, brake: dv < -1.5 ? Math.min(1, -dv * 0.25) : 0, steer, clutch: 0, handbrake: 0, analogSteer: true };
  }
  // steering: is the truck turning as much as the trail needs? The player judges where it will be turning in a
  // moment (the turn is still building or fading), in units of sideways g
  const v2 = Math.max(s.sp, 4) ** 2;
  const need = (s.kWant - (s.k + 0.22 * s.kRate)) * v2 / G;
  const hold = t - keys.tSteer > 0.07;   // a key is down or up for at least a tap
  let want = keys.steer;
  if (keys.steer === 0) { if (Math.abs(need) > 0.1) want = Math.sign(need); }
  else if (Math.sign(need) !== keys.steer || Math.abs(need) < 0.04) want = Math.abs(need) > 0.2 ? Math.sign(need) : 0;
  if (want !== keys.steer && hold) { keys.steer = want; keys.tSteer = t; if (want) keys.taps++; }
  // pedals
  const dv = s.vt - s.sp;
  let w = keys.w, b = keys.s;
  if (dv > 0.6) w = 1; else if (dv < 0) w = 0;
  if (dv < -2.2) b = 1; else if (dv > -0.6) b = 0;
  if (b) w = 0;
  if (w !== keys.w && t - keys.tW > 0.1) { keys.w = w; keys.tW = t; }
  if (b !== keys.s && t - keys.tS > 0.1) { keys.s = b; keys.tS = t; }
  return null;
}
// the keys' own ramps (src/input.js)
const ramp = { thr: 0, brk: 0 };
function input() {
  ramp.thr = keys.w ? Math.min(1, ramp.thr + 2.2 * H) : Math.max(0, ramp.thr - 5 * H);
  ramp.brk = keys.s ? Math.min(1, ramp.brk + 3.5 * H) : Math.max(0, ramp.brk - 6 * H);
  return { throttle: ramp.thr, brake: ramp.brk, steer: keys.steer, clutch: 0, handbrake: 0, analogSteer: false };
}

const st = { n: 0, spd: 0, off: 0, rolls: 0, crashes: 0, spins: 0, air: 0, rollMax: 0, rollRate2: 0, yawAcc2: 0, jerk2: 0, latMax: 0, dist: 0, laps: 0, limited: 0, esc: 0, left: 0 };
let stuck = 0, spinT = 0, lastLat = 0, latF = 0, lastR = 0, yawAccF = 0, lastBest = best, hitCool = 0;
const steps = Math.round(secs / H);
for (let i = 0; i < steps; i++) {
  const t = i * H;
  const off = nearest();
  if (!loop && best > NP - Math.round(20 / seg)) break;
  const d = best - lastBest; st.dist += (d > NP / 2 ? d - NP : d < -NP / 2 ? d + NP : d) * seg; lastBest = best;
  const inp = drive(t) || input();
  v.step(H, inp);
  world.step();
  if (i < 240) continue;
  st.n++;
  st.spd += v.speed;
  if (off > 3.5) st.off++;
  if (v.steerLimited > 0) st.limited++;
  if (v.escActive > 0) st.esc++;
  if (v.wheels.some(w => !(w.FnAvg > 0))) st.air++;
  const roll = Math.asin(Math.max(-1, Math.min(1, v.right.y))) * 57.3;
  st.rollMax = Math.max(st.rollMax, Math.abs(roll));
  const rr = v.angVel.dot(v.fwd) * 57.3; st.rollRate2 += rr * rr;
  const r = v.angVel.dot(v.up) * 57.3;
  yawAccF += ((r - lastR) / H - yawAccF) * Math.min(1, H / 0.05); lastR = r; st.yawAcc2 += yawAccF * yawAccF;
  latF += (v.accel.dot(v.right) / G - latF) * Math.min(1, H / 0.1);
  const jerk = (latF - lastLat) / H; lastLat = latF; st.jerk2 += jerk * jerk;
  st.latMax = Math.max(st.latMax, Math.abs(latF));
  // spun: sliding more sideways than forwards
  const vx = v.vel.dot(v.fwd), vy = v.vel.dot(v.right);
  if (Math.hypot(vx, vy) > 4 && Math.abs(Math.atan2(vy, Math.abs(vx))) > 0.7) { if (spinT <= 0) { st.spins++; if (TRACE) console.log(`  spin at t=${t.toFixed(1)} ${(v.speed * 3.6).toFixed(0)} km/h`); } spinT = 2; }
  spinT -= H;
  // a hit: the body met something hard
  hitCool -= H;
  const az = Math.abs(v.accel.dot(v.fwd)) / G;
  if (az > 2.5 && hitCool <= 0) { st.crashes++; hitCool = 2; if (TRACE) console.log(`  hit at t=${t.toFixed(1)} ${(v.speed * 3.6).toFixed(0)} km/h, ${az.toFixed(1)} g`); }
  const over = v.up.y < 0.35;
  if (over) { st.rolls++; if (TRACE) console.log(`  rollover at t=${t.toFixed(1)} ${(v.speed * 3.6).toFixed(0)} km/h`); }
  stuck = Math.abs(v.speed) < 0.8 ? stuck + H : 0;
  // left the trail for good (or on its roof, or stopped against something): one mistake, counted once; back on
  // the trail a little further on
  if (over || stuck > 3 || off > LEFT) {
    st.left++;
    if (TRACE) console.log(`  ${over ? 'over' : off > LEFT ? 'left the trail' : 'stuck'} at t=${t.toFixed(1)}, ${(v.speed * 3.6).toFixed(0)} km/h, trail bend ${(curv[best] * 1000).toFixed(0)} /km, yaw rate ${(v.angVel.dot(v.up) * 57.3).toFixed(0)}°/s`);
    const [p, yaw] = place(best + Math.round(8 / seg));
    v.reset(p, yaw); stuck = 0; seen.length = 0; keys.steer = 0; spinT = 0; hitCool = 1;
  }
  if (TRACE && i % 60 === 0) console.log(`t=${t.toFixed(2)} ${(v.speed * 3.6).toFixed(0).padStart(3)} km/h off ${off.toFixed(1)} key ${String(inp.steer).padStart(2)} whl ${(v.steerAngle * 57.3).toFixed(1).padStart(5)} W${keys.w} S${keys.s} lat ${latF.toFixed(2)} yaw ${r.toFixed(0).padStart(4)} roll ${roll.toFixed(1).padStart(5)} ${v.drivetrain.gearLabel()}`);
}
const n = st.n, pc = x => (100 * x / n).toFixed(1) + '%';
console.log(`${P.name}, ${PAD ? 'analog stick' : `keys (assist ${v.steerAssist}, reaction ${DELAY} s)`}: cap ${kmhCap} km/h, corners ${cornerG} g, ${(n * H).toFixed(0)} s`);
console.log(`  ${(st.dist / 1000).toFixed(2)} km at ${(st.spd / n * 3.6).toFixed(1)} km/h mean; left the trail ${st.left} times (${(st.left / Math.max(st.dist / 1000, 0.01)).toFixed(1)} per km), on its edge ${pc(st.off)}; hits ${st.crashes}, rollovers ${st.rolls}, spins ${st.spins}`);
console.log(`  roll max ${st.rollMax.toFixed(1)}°, roll rate rms ${Math.sqrt(st.rollRate2 / n).toFixed(1)}°/s, yaw accel rms ${Math.sqrt(st.yawAcc2 / n).toFixed(0)}°/s², lateral jerk rms ${Math.sqrt(st.jerk2 / n).toFixed(2)} g/s, peak lateral ${st.latMax.toFixed(2)} g`);
console.log(`  a wheel in the air ${pc(st.air)}; steering taps ${(keys.taps / (n * H)).toFixed(1)} /s; assist working ${pc(st.limited)}; stability control ${pc(st.esc)}`);
