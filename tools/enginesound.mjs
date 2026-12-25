import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { soundSpec } from '../src/audio/engineSpecs.js';
import { exhaustIR, bayIR, engineMix } from '../src/audio/space.js';
import { ENGINES } from '../src/vehicle/engines.js';

const SR = 48000;
const preset = process.argv[2] || 'v8', out = process.argv[3] || 'engine.wav', view = process.argv[4] || 'behind';
const E = ENGINES[preset], spec = soundSpec(preset);

let Proc = null;
globalThis.sampleRate = SR;
globalThis.AudioWorkletProcessor = class {};
globalThis.registerProcessor = (_, cls) => { Proc = cls; };
await import(pathToFileURL(path.resolve('src/audio/engine-worklet.js')).href);
const p = new Proc({ processorOptions: { spec } });
const mix = engineMix({ inside: view === 'inside', ahead: view === 'front' ? 1 : -1, rear: spec.rear });

const lo = E.idleRpm, hi = E.redlineRpm, at = k => Math.round(lo + (hi - lo) * k);
const SCRIPT = [
  [3.0, lo, 0.12, 0, 'idle'],
  [0.6, at(0.35), 0.6, 0.6, 'blip up'],
  [1.4, lo, 0.0, 0, 'blip down'],
  [2.0, lo, 0.12, 0, 'idle'],
  [2.5, at(0.09), 0.95, 1, 'lugging'],
  [2.5, at(0.22), 0.35, 0.3, 'crawl'],
  [2.5, at(0.45), 0.3, 0.25, 'cruise'],
  [2.5, at(0.92), 1.0, 1, 'full'],
  [2.5, at(0.4), 0.0, 0, 'overrun'],
];
const total = SCRIPT.reduce((s, r) => s + r[0], 0);
const N = Math.round(total * SR);
const buf = new Float32Array(N), chans = Array.from({ length: 4 }, () => new Float32Array(N));
const block = 128;
const stats = [];
let i = 0;
for (const [secs, rpm, load, thr, label] of SCRIPT) {
  const n = Math.round(secs * SR), start = i;
  const params = { rpm: [rpm], load: [load], throttle: [thr], starter: [0], running: [1] };
  for (let k = 0; k < n; k += block) {
    const m = Math.min(block, n - k), ch = chans.map(c => c.subarray(i, i + m));
    p.process([], [ch], params);
    i += m;
  }
}
const lp = (x, f) => { const k = 1 - Math.exp(-2 * Math.PI * f / SR); let a = 0, b = 0; for (let j = 0; j < x.length; j++) { a += k * (x[j] - a); b += k * (a - b); x[j] = b; } return x; };
const conv = (x, h) => { const y = new Float32Array(x.length), T = []; h.forEach((g, j) => { if (Math.abs(g) > 2e-3) T.push([j, g]); }); for (const [j, g] of T) for (let q = j; q < x.length; q++) y[q] += x[q - j] * g; return y; };
const ex = lp(conv(chans[0], exhaustIR(SR)[0]), mix.exCut), en = lp(conv(chans[1], bayIR(SR)[0]), mix.enCut);
for (let j = 0; j < N; j++) buf[j] = ex[j] * mix.ex + en[j] * mix.en + chans[2][j] * mix.body + chans[3][j];
i = 0;
for (const [secs, , , , label] of SCRIPT) {
  const start = i; i += Math.round(secs * SR);
  let sum = 0, peak = 0;
  const a = Math.max(start, i - SR);
  for (let j = a; j < i; j++) { sum += buf[j] * buf[j]; peak = Math.max(peak, Math.abs(buf[j])); }
  const rms = Math.sqrt(sum / (i - a));
  stats.push(`${label.padEnd(18)} rms ${(20 * Math.log10(rms + 1e-9)).toFixed(1)} dBFS  peak ${(20 * Math.log10(peak + 1e-9)).toFixed(1)}  crest ${(peak / rms).toFixed(1)}`);
}
const data = Buffer.alloc(44 + N * 2);
data.write('RIFF', 0); data.writeUInt32LE(36 + N * 2, 4); data.write('WAVE', 8);
data.write('fmt ', 12); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
data.writeUInt32LE(SR, 24); data.writeUInt32LE(SR * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
data.write('data', 36); data.writeUInt32LE(N * 2, 40);
for (let j = 0; j < N; j++) data.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(buf[j] * 32767))), 44 + j * 2);
fs.writeFileSync(out, data);
console.log(stats.join('\n'));
console.log(`wrote ${out} (${total.toFixed(1)} s)`);
