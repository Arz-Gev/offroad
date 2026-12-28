import { TrafficSound } from '../../src/traffic/sound.js';
import { KINDS } from '../../src/traffic/kinds.js';

window.pass = async ({ kind = 'sedan', v = 17, side = 4, secs = 9, hoot = 0, wet = 0, inside = false }) => {
  const sr = 48000, ctx = new OfflineAudioContext(2, sr * secs, sr), master = ctx.createGain(), echo = ctx.createGain(), audio = { ctx, master, echo, ready: true, muted: false };
  master.connect(ctx.destination);
  const S = new TrafficSound(), K = KINDS[kind], car = { K, look: 0.5, x: side, y: 0, z: v * secs / 2, hx: 0, hz: -1, v, a: 0.1, grade: 0, state: 'drive', plan: [{ edge: { paved: true } }], away: 0 };
  await S.make(audio);
  const state = { cars: [car], events: [], eye: { x: 0, y: 1.2, z: 0 }, vel: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, origin: { x: 0, z: 0 }, inside, wet }, dt = 1 / 50;
  const step = t => { car.z = v * (secs / 2 - t); car.away = Math.hypot(car.x, car.z); if (hoot && Math.abs(t - hoot) < dt / 2) state.events.push({ type: 'horn', car, long: 0.5 }); S.update(dt, audio, state); };
  step(0);
  for (let t = 0.02; t < secs - 0.05; t += dt) ctx.suspend(t).then(() => { step(t); ctx.resume(); });
  const out = await ctx.startRendering(), L = out.getChannelData(0), R = out.getChannelData(1), n = L.length, b = new Int16Array(n * 2);
  for (let i = 0; i < n; i++) { b[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767; b[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
  const u = new Uint8Array(b.buffer); let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return btoa(s);
};
window.ready = true;
