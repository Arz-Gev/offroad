// Proving ground drive test (the classic map, maps/classic/park.js): an autopilot (pure pursuit along a line, a
// speed target, low range where it matters) drives each obstacle in the running game. Same setup as
// tools/gfxbench.mjs (dev server on 5181, headless Chrome on 9341).
//   node tools/parkdrive.mjs [name,name...]      env: URL, CDP_PORT, CAR (that car at its stock setup)
// Each line: done or FAIL, time, how far along the line, max roll and pitch, longest stall (under 0.15 m/s) and
// airtime (no wheel touching), most off the line. FAIL: stalled 6 s, rolled past 70°, or ran out of time.
const port = process.env.CDP_PORT || 9341, url = process.env.URL || 'http://localhost:5181/';
const only = (process.argv[2] || '').split(',').filter(Boolean);
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pend = new Map(); const logs = [];
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  else if (m.method === 'Runtime.exceptionThrown') logs.push('EXC: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 600000 });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
};
await send('Runtime.enable'); await send('Page.enable');
const settings = { autoPause: false, quality: 'low', time: 13, hints: false, timeFlow: 'off', muted: true, map: 'classic', ...(process.env.CAR ? { car: process.env.CAR } : {}) };
const pre = await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('offroad.settings.v1', ${JSON.stringify(JSON.stringify(settings))}); localStorage.setItem('offroad.introSeen.v1', '1'); } catch {}` });
await send('Page.navigate', { url: url + '?t=' + Date.now() });
await evaluate(`new Promise((res, rej) => { (function poll() { const l = document.getElementById('loading'); if (window.game && (!l || l.classList.contains('done'))) return res(1); if (l && l.classList.contains('error')) return rej(new Error(l.textContent)); setTimeout(poll, 200); })(); })`);
await new Promise(r => setTimeout(r, 1500));
await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: pre.result.identifier });

// the runner, in the page: T = { name, pts: [[x, z]...], start?, v (m/s), range?, lock?, look?, secs }
await evaluate(`(async () => {
  window.__park = await import('/src/world/maps/classic/park.js');
  window.__parkDrive = (T) => {
    const g = game, v = g.vehicle, d = v.drivetrain, pts = T.pts;
    g.holdLoop = true; g.setPaused(false);
    const yaw = Math.atan2(-(pts[1][0] - pts[0][0]), -(pts[1][1] - pts[0][1]));
    g.placeVehicle(T.start?.[0] ?? pts[0][0], T.start?.[1] ?? pts[0][1], yaw);
    const ctl = (thr, brk, steer) => ({ throttle: thr, brake: brk, steer, clutch: 0, handbrake: 0, analogSteer: true, fire: 0, aimX: 0, aimY: 0 });
    g.autopilot = () => ctl(0, 1, 0);
    for (let i = 0; i < 60; i++) g.tick(1 / 60, false);
    if (d.range !== (T.range || 'high')) d.toggleRange(0);
    const locked = !!T.lock && d.canLock, centre = !!T.lock && d.canLockCentre && !d.centerLock;
    if (locked) { d.cycleAxleLockers(); d.cycleAxleLockers(); }
    if (centre) d.toggleCenterLock();
    const L = [0];
    for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = L[L.length - 1];
    const at = (s) => {
      s = Math.max(0, Math.min(total, s)); let k = 1;
      while (k < L.length - 1 && L[k] < s) k++;
      const u = (s - L[k - 1]) / (L[k] - L[k - 1] || 1);
      return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * u, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * u];
    };
    // distance along the line of its nearest point, and how far off it
    const along = (x, z) => {
      let best = 0, bd = 1e9;
      for (let i = 1; i < pts.length; i++) {
        const ax = pts[i - 1][0], az = pts[i - 1][1], abx = pts[i][0] - ax, abz = pts[i][1] - az, ab2 = abx * abx + abz * abz || 1e-9;
        const u = Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / ab2)), dd = (x - ax - abx * u) ** 2 + (z - az - abz * u) ** 2;
        if (dd < bd) { bd = dd; best = L[i - 1] + (L[i] - L[i - 1]) * u; }
      }
      return { s: best, off: Math.sqrt(bd) };
    };
    const R = { name: T.name, done: false, t: 0, s: 0, total, roll: 0, pitchUp: 0, pitchDown: 0, stall: 0, air: 0, off: 0, seesaw: null };
    let s = 0, stallT = 0, airT = 0;
    g.autopilot = (veh) => {
      s = along(veh.pos.x, veh.pos.z).s;
      const [tx, tz] = at(s + Math.max(T.look ?? 3.5, Math.abs(veh.speed) * 1.1)), dx = tx - veh.pos.x, dz = tz - veh.pos.z;
      const ang = Math.atan2(dx * veh.right.x + dz * veh.right.z, dx * veh.fwd.x + dz * veh.fwd.z), sp = veh.speed;
      return ctl(sp < T.v ? Math.min(1, (T.v - sp) * 0.5 + 0.3) : 0, sp > T.v + 0.4 ? Math.min(1, (sp - T.v - 0.4) * 0.5) : 0, Math.max(-1, Math.min(1, ang * 2)));
    };
    const ss = g.extras?.seesaw, deg = 180 / Math.PI;
    const th0 = ss ? ss.state.th : 0;
    for (let i = 0, n = Math.round(T.secs * 60); i < n; i++) {
      g.tick(1 / 60, false);
      R.t = (i + 1) / 60;
      const pitch = Math.asin(Math.max(-1, Math.min(1, v.fwd.y))) * deg;
      R.roll = Math.max(R.roll, Math.abs(Math.asin(Math.max(-1, Math.min(1, v.right.y))) * deg));
      R.pitchUp = Math.max(R.pitchUp, pitch); R.pitchDown = Math.min(R.pitchDown, pitch);
      R.off = Math.max(R.off, along(v.pos.x, v.pos.z).off);
      airT = v.wheels.some(w => w.contact) ? 0 : airT + 1 / 60; R.air = Math.max(R.air, airT);
      stallT = Math.abs(v.speed) < 0.15 && s < total - 2 ? stallT + 1 / 60 : 0; R.stall = Math.max(R.stall, stallT);
      if (s > total - 1.5) { R.done = true; break; }
      if (stallT > 6 || R.roll > 70) break;
    }
    if (ss && T.name === 'seesaw') R.seesaw = [th0 * deg, ss.state.th * deg].map(a => +a.toFixed(1));
    if (locked) d.cycleAxleLockers();
    if (centre) d.toggleCenterLock();
    g.autopilot = null; g.holdLoop = false;
    R.s = s;
    for (const k of ['t', 's', 'total', 'roll', 'pitchUp', 'pitchDown', 'stall', 'air', 'off']) R[k] = +R[k].toFixed(1);
    return R;
  };
})()`);

// the runs, built in the page from the layout
const runs = await evaluate(`(() => {
  const P = __park.PARK, R = __park.rampInfo(), H = P.hill;
  const course = (s0, s1) => { const a = []; for (let s = s0; s <= s1 + 1e-6; s += 2) { const p = __park.courseAt(s); a.push([p.x, p.z]); } return a; };
  const line = (a, b, n = 6) => { const o = []; for (let i = 0; i <= n; i++) o.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]); return o; };
  const rg = P.rocks, lineX = (z) => rg.x + Math.sin((z - rg.z1) / (rg.z0 - rg.z1) * Math.PI * 2.2 + 0.6) * 1.4;   // (bake.js parkRocks)
  const rocks = []; for (let z = rg.z0 + 5; z >= rg.z1 - 3; z -= 1) rocks.push([lineX(Math.max(rg.z1, Math.min(rg.z0, z))), z]);
  const low = { range: 'low', secs: 45 };
  return [
    { name: 'basin', pts: course(-4, 32), v: 3.5, secs: 30 },
    { name: 'basin-fast', pts: course(-4, 32), v: 8, secs: 20 },
    { name: 'whoops', pts: course(26, 52), v: 7, secs: 20 },
    { name: 'gravel-NE', pts: course(50, 76), v: 8, secs: 20 },
    { name: 'logs', pts: course(74, 100), v: 2.2, ...low },
    { name: 'rocky-NW', pts: course(97, 122), v: 4, secs: 25 },
    { name: 'washboard', pts: course(120, 148), v: 9, secs: 20 },
    { name: 'bridge', pts: course(150, 176), v: 4, secs: 25 },
    { name: 'track-bridge', pts: line([P.trackBridge.x, 12], [P.trackBridge.x, 40], 4), v: 1.6, look: 4, ...low },
    { name: 'gravel-SW', pts: course(170, 196), v: 8, secs: 20 },
    { name: 'mud', pts: course(193, 218), v: 5, secs: 30 },
    { name: 'ramp-up', pts: line([R.x, 26], [R.x, H.z]), v: 2.5, ...low },
    { name: 'ramp-down', pts: line([R.x, H.z + 1], [R.x, 22]), v: 2, ...low },
    ...[-3, 0, 3].map(dz => ({ name: 'rock-face' + (dz ? (dz > 0 ? '+' : '') + dz : ''), pts: line([-23, H.z + dz], [H.x + 1, H.z + dz]), v: 2, ...low })),
    { name: 'rock-face-lock', pts: line([-23, H.z], [H.x + 1, H.z]), v: 2, lock: true, ...low },
    { name: 'west-face-down', pts: line([H.x - 2, H.z], [-68, H.z]), v: 2, ...low },
    { name: 'west-face-up', pts: line([-68, H.z], [H.x - 1, H.z]), v: 2.5, ...low },
    { name: 'north-face-up', pts: line([H.x, -29], [H.x, H.z]), v: 2.5, ...low },
    { name: 'side-slope', pts: line([P.traverse.x, 9], [P.traverse.x, -24], 8), v: 2, ...low },
    { name: 'steps', pts: line([P.steps.x0 - 7, P.steps.z], [P.steps.x1 + 3, P.steps.z]), v: 1.3, ...low },
    { name: 'steps-back', pts: line([P.steps.x1 + 3, P.steps.z], [P.steps.x0 - 7, P.steps.z]), v: 1.3, ...low },
    { name: 'twister', pts: line([P.twister.x, P.twister.z0 + 5], [P.twister.x, P.twister.z1 - 4]), v: 1.5, ...low },
    { name: 'seesaw', pts: line([P.seesaw.x, P.seesaw.z + 12], [P.seesaw.x, P.seesaw.z - 10], 8), v: 1.0, look: 5, ...low, secs: 50 },
    { name: 'rock-garden', pts: rocks, v: 1.0, look: 3, ...low, secs: 60 },
    { name: 'rock-garden-lock', pts: rocks, v: 1.0, look: 3, lock: true, ...low, secs: 60 },
  ];
})()`);
let failed = 0;
for (const T of runs) {
  if (only.length && !only.includes(T.name)) continue;
  const r = await evaluate(`__parkDrive(${JSON.stringify(T)})`);
  if (!r.done) failed++;
  console.log(`${r.name.padEnd(17)} ${r.done ? 'done' : 'FAIL'}  ${String(r.t).padStart(5)} s  ${r.s}/${r.total} m  roll ${r.roll}°  pitch ${r.pitchDown}..${r.pitchUp}°  stall ${r.stall} s  air ${r.air} s  off ${r.off} m${r.seesaw ? `  seesaw ${r.seesaw[0]}° → ${r.seesaw[1]}°` : ''}`);
}
await send('Page.navigate', { url: 'about:blank' });
if (logs.length) console.log('LOGS>\n' + [...new Set(logs)].slice(0, 20).join('\n'));
ws.close();
process.exit(failed ? 1 : 0);
