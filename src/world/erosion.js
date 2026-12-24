import { smoothstep } from './noise.js';

const TAU = Math.PI * 2;
const HT = new Float32Array(65536 * 2);
{
  let a = 0x51f15e;
  for (let k = 0; k < HT.length; k++) {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    HT[k] = ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  }
}
const EXP = new Float32Array(257);
for (let k = 0; k <= 256; k++) EXP[k] = Math.max(0, Math.exp(-2 * k / 256 * 2.25) - 0.01111);

export const GULLIES = { size: 300, amp: 34, oct: 4, gain: 0.5, turn: 0.75, sharp: 0.55, from: 0.05, full: 0.5 };

export function gullyAt(x, z, gx, gz, o = GULLIES) {
  const sl = Math.hypot(gx, gz);
  if (sl <= o.from) return 0;
  let mask = smoothstep(o.from, o.full, sl), fr = 1 / o.size, amp = o.amp, h = 0, sx = gx, sz = gz;
  for (let k = 0; k < o.oct; k++) {
    const l = Math.hypot(sx, sz) || 1e-6, ux = -sz / l * TAU, uz = sx / l * TAU;
    const px = x * fr + k * 17.31, pz = z * fr - k * 9.77, ix = Math.floor(px), iz = Math.floor(pz), fx = px - ix, fz = pz - iz;
    let c = 0, s = 0, W = 0;
    for (let i = -1; i <= 2; i++) for (let j = -1; j <= 2; j++) {
      const q = ((Math.imul(ix + i, 73856093) ^ Math.imul(iz + j, 19349663) ^ Math.imul(k + 1, 83492791)) >>> 7 & 65535) * 2;
      const vx = fx - i - HT[q], vz = fz - j - HT[q + 1], d2 = vx * vx + vz * vz;
      if (d2 >= 2.25) continue;
      const w = EXP[d2 / 2.25 * 256 | 0], ph = vx * ux + vz * uz;
      c += w * Math.cos(ph); s += w * Math.sin(ph); W += w;
    }
    c /= W; s /= W;
    const m = Math.max(0.45, Math.hypot(c, s));
    c /= m; s /= m;
    const t = 1 - 2 * Math.abs(Math.atan2(s, c)) / Math.PI, v = c + (t - c) * o.sharp;
    h += amp * mask * v;
    const push = -Math.sign(s) * Math.min(1, Math.abs(s) * 1.6) * amp * mask * fr * TAU * o.turn / TAU;
    sx += ux * push; sz += uz * push;
    mask *= smoothstep(0, 0.75, Math.abs(s));
    amp *= o.gain; fr *= 2;
  }
  return h;
}
