const rng = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

function shape(sr, secs, seed, { direct = 1, taps = [], early = 0, tau = 0.004, tail = 0, tailTau = 0.02, cut = 5000 }) {
  const n = Math.round(secs * sr), h = new Float32Array(n), r = rng(seed), k = 1 - Math.exp(-2 * Math.PI * cut / sr);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, hit = r() < 0.06 ? (r() * 2 - 1) * 2.4 : 0;
    lp += k * (hit * early * Math.exp(-t / tau) + (r() * 2 - 1) * tail * Math.exp(-t / tailTau) - lp);
    h[i] = i < 24 ? 0 : lp;
  }
  for (const [ms, g] of taps) { const p = ms * sr / 1000, i = Math.floor(p), f = p - i; h[i] += g * (1 - f) * 0.6; h[i + 1] += g * 0.7; h[i + 2] += g * f * 0.6; }
  h[0] += direct;
  return h;
}

export const exhaustIR = sr => [11, 29].map((s, i) => shape(sr, 0.06, s * 7919, { taps: [[0.92, 0.42], [2.3 + i * 0.6, 0.16], [4.1 - i * 0.9, -0.1]], early: 0.12, tau: 0.007, tail: 0.012, tailTau: 0.016, cut: 4200 }));
export const bayIR = sr => [17, 37].map((s, i) => shape(sr, 0.04, s * 6971, { direct: 0.8, taps: [[0.7 + i * 0.12, 0.35], [1.6 - i * 0.2, -0.22]], early: 0.26, tau: 0.005, tail: 0.02, tailTau: 0.009, cut: 5200 }));

export function outdoorIR(sr) {
  const n = Math.round(2.6 * sr), echoes = [[0.21, 0.5, 0.05], [0.37, 0.42, 0.07], [0.62, 0.36, 0.1], [0.95, 0.24, 0.14], [1.4, 0.14, 0.2]];
  return [41, 53].map((s, c) => {
    const h = new Float32Array(n), r = rng(s * 7001);
    let a = 0, b = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, x = r() * 2 - 1;
      let e = t < 0.045 ? 0 : 0.5 * Math.exp(-(t - 0.045) / 0.32);
      for (const [at, g, w] of echoes) { const u = (t - at * (1 + (c ? 0.06 : -0.03))) / w; if (u > 0) e += g * u * Math.exp(1 - u * 1.6); }
      const k = 1 - Math.exp(-2 * Math.PI * (2600 * Math.exp(-t / 0.7) + 260) / sr);
      a += k * (x * e - a); b += k * (a - b);
      h[i] = b * 0.09;
    }
    return h;
  });
}

export function engineMix({ inside = false, ahead = -1, dist = 7, rear = false }) {
  const side = rear ? 0.75 - 0.25 * ahead : 0.5 + 0.5 * ahead, far = Math.min(1.25, Math.pow(7 / Math.max(3, dist), 0.6));
  return inside
    ? { ex: 0.5, en: 0.62, body: 1, exCut: 750, enCut: 2300 }
    : { ex: (1.05 - 0.4 * side) * far, en: (0.5 + 0.6 * side) * far, body: 0.12, exCut: 14000 - 9000 * side, enCut: 4500 + 9000 * side };
}
