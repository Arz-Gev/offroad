const GRIP = {
  mud: [1.5, 1.55], grass: [1.22, 1.5], dirt: [1.1, 1.42], sand: [1.1, 1.12], gravel: [1.06, 1.1],
  rock: [0.86, 0.98], wood: [0.95, 1.25], asphalt: [0.76, 0.88], concrete: [0.76, 0.88],
};
const KEYS = new Map();

export const crossCount = R => Math.max(10, Math.round(2 * Math.PI * R / 0.235));

export function chainGrip(co, surf, wet, SURFACES) {
  let g = KEYS.get(surf);
  if (!g) { const k = Object.keys(SURFACES).find(n => SURFACES[n] === surf); KEYS.set(surf, g = GRIP[k] || [1, 1]); }
  co.mu *= g[0] + (g[1] - g[0]) * wet;
  co.crr = co.crr * 1.15 + 0.005;
}

export function chainBump(raw, spin, R, soft, FAN0, DTH, NS) {
  const n = crossCount(R), pitch = 2 * Math.PI / n, half = Math.max(DTH * 1.3, 0.018 / R), high = 0.021 * (1 - 0.75 * Math.min(1, soft));
  for (let j = 0; j < NS; j++) {
    if (raw[j] < -0.03) continue;
    const a = (FAN0 + (j + 0.5) * DTH + spin) / pitch, d = Math.abs(a - Math.round(a)) * pitch;
    if (d < half) raw[j] += high * Math.min(1, 1.6 * (1 - d / half));
  }
}
