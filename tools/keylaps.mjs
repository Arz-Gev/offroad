// Several keyboard laps at once (tools/keylap.mjs), summed: one lap is one sample of a chaotic thing (a mistake in
// one corner changes every corner after it), so compare the steering only over a handful of them.
//   node tools/keylaps.mjs "NAME: ENV=1 ENV2=2" "NAME2: ..."
//   e.g. node tools/keylaps.mjs "now: A=1" "no assists: MODE=off ESC=0" "quicker hands: SA_up=2.5"
//   PACE="60 0.35 90" (keylap's arguments)   CAR=   JOBS=6 (laps run side by side)
//   VARS="0.15:0,0.2:300,..." (reaction time : start along the trail in m, one lap each; default eight)
// Each name is a set of environment variables for keylap.mjs (MODE, ESC, SA_<key>, ESC_<key>, PAD, LOOK).
// Prints per name: mean speed, trail departures per km (and their count), share of the time on the trail's
// edge, hits, rollovers, spins, and how it felt (roll rate, yaw acceleration, sideways jerk, steering taps).
import { spawn } from 'node:child_process';
const configs = process.argv.slice(2).map(s => { const i = s.indexOf(':'); const name = s.slice(0, i).trim(); const env = Object.fromEntries(s.slice(i + 1).trim().split(/\s+/).filter(Boolean).map(kv => kv.split('='))); return { name, env }; });
const pace = (process.env.PACE || '60 0.35 90').split(' ');
const vars = (process.env.VARS || '0.15:0,0.2:300,0.25:700,0.2:1200,0.15:1600,0.25:2000,0.18:150,0.22:950').split(',').map(s => s.split(':'));
const JOBS = +(process.env.JOBS || 6);
const jobs = [];
for (const c of configs) for (const [delay, start] of vars) jobs.push({ c, delay, start });
const res = new Map(configs.map(c => [c.name, []]));
let next = 0, running = 0;
await new Promise(done => {
  const pump = () => {
    while (running < JOBS && next < jobs.length) {
      const j = jobs[next++];
      running++;
      const p = spawn(process.execPath, ['tools/keylap.mjs', ...pace], { env: { ...process.env, ...j.c.env, DELAY: j.delay, START: j.start } });
      let out = '';
      p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
      p.on('close', () => {
        const m = out.match(/([\d.]+) km at ([\d.]+) km\/h mean; left the trail (\d+) times \(([\d.]+) per km\), on its edge ([\d.]+)%; hits (\d+), rollovers (\d+), spins (\d+)/);
        const m2 = out.match(/roll rate rms ([\d.]+).*yaw accel rms ([\d.]+).*lateral jerk rms ([\d.]+)/);
        const m3 = out.match(/steering taps ([\d.]+)/);
        if (!m) console.log('FAILED', j.c.name, out.slice(-400));
        else res.get(j.c.name).push({ km: +m[1], kmh: +m[2], left: +m[3], off: +m[5], hits: +m[6], rolls: +m[7], spins: +m[8], rr: +m2[1], ya: +m2[2], jerk: +m2[3], taps: +m3[1] });
        running--;
        if (next >= jobs.length && running === 0) done(); else pump();
      });
    }
  };
  pump();
});
const mean = (a, k) => a.reduce((s, x) => s + x[k], 0) / Math.max(1, a.length);
const sum = (a, k) => a.reduce((s, x) => s + x[k], 0);
console.log(`pace ${pace.join(' ')}, ${vars.length} laps each${process.env.CAR ? ', ' + process.env.CAR : ''}`);
for (const c of configs) {
  const a = res.get(c.name);
  console.log(`${c.name.padEnd(26)} ${mean(a, 'kmh').toFixed(1).padStart(5)} km/h  left ${(sum(a, 'left') / sum(a, 'km')).toFixed(2).padStart(5)} /km (${sum(a, 'left')})  edge ${mean(a, 'off').toFixed(1).padStart(4)}%  hits ${String(sum(a, 'hits')).padStart(2)}  rolls ${sum(a, 'rolls')}  spins ${sum(a, 'spins')}  rollrate ${mean(a, 'rr').toFixed(1).padStart(5)}  yawacc ${mean(a, 'ya').toFixed(0).padStart(4)}  jerk ${mean(a, 'jerk').toFixed(2)}  taps ${mean(a, 'taps').toFixed(1)}`);
}
