import { MAP_SIZE } from '../grid.js';
import { INNER } from './data.js';

const n = MAP_SIZE + 1, HALF = INNER.half, CELL = 2 * HALF / MAP_SIZE, REACH = 26;
export const OVERLAY = { half: HALF, size: 2 * HALF + CELL, reach: REACH };
const TYPE = { asphalt: 255, gravel: 170, dirt: 90 };

export function makeOverlay(W) {
  const out = new Uint8Array(n * n * 4), best = new Float32Array(n * n).fill(1e9), wet = new Float32Array(n * n).fill(-REACH);
  const near = (ax, az, bx, bz, put) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, l = Math.sqrt(l2);
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - REACH + HALF) / CELL)), i1 = Math.min(n - 1, Math.floor((Math.max(ax, bx) + REACH + HALF) / CELL));
    const j0 = Math.max(0, Math.ceil((Math.min(az, bz) - REACH + HALF) / CELL)), j1 = Math.min(n - 1, Math.floor((Math.max(az, bz) + REACH + HALF) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i * CELL - HALF - ax, z = j * CELL - HALF - az, u = Math.max(0, Math.min(1, (x * dx + z * dz) / l2)), ex = x - dx * u, ez = z - dz * u, d = Math.hypot(ex, ez);
      if (d < REACH) put(j * n + i, d, (dx * z - dz * x) / l < 0 ? -1 : 1);
    }
  };
  for (let k = 0; k < n * n; k++) { out[k * 4] = 255; out[k * 4 + 1] = 255; }
  for (const r of W.net.roads) for (let k = 0; k < r.n - 1; k += 3) {
    const e = Math.min(r.n - 1, k + 3), type = TYPE[r.surface];
    near(r.xs[k], r.zs[k], r.xs[e], r.zs[e], (o, d, side) => {
      if (d >= best[o]) return;
      best[o] = d;
      out[o * 4] = Math.round(127.5 + 127.5 * side * d / REACH); out[o * 4 + 1] = Math.round(255 * d / REACH); out[o * 4 + 3] = type;
    });
  }
  for (const l of W.waters) for (let k = 0; k < l.xs.length - 1; k += 3) {
    const e = Math.min(l.xs.length - 1, k + 3), w = l.kind === 'river' ? l.ws[k] : l.ws[k] - 0.6;
    if (w < 0.9) continue;
    near(l.xs[k], l.zs[k], l.xs[e], l.zs[e], (o, d) => { if (w - d > wet[o]) wet[o] = w - d; });
  }
  for (let k = 0; k < n * n; k++) out[k * 4 + 2] = Math.round(127.5 + 127.5 * Math.max(-1, Math.min(1, wet[k] / REACH)));
  return out;
}

export const overGLSL = tar => `
uniform vec2 uOver;
void overAt(vec2 q, float px, float slope, inout vec3 c, inout vec3 nW, inout float rough) {
  vec2 uv = (q + uOver + ${HALF.toFixed(1)} + ${(CELL / 2).toFixed(1)}) / ${OVERLAY.size.toFixed(1)};
  if (max(abs(uv.x - 0.5), abs(uv.y - 0.5)) > 0.499) return;
  vec4 o = textureLod(tGround, vec3(uv, 4.0), 0.0);
  float off = abs(o.r * 2.0 - 1.0) * ${REACH.toFixed(1)}, d = o.g * ${REACH.toFixed(1)}, wet = (o.b * 2.0 - 1.0) * ${REACH.toFixed(1)}, aa = max(px * 0.7, 0.35);
  float bar = smoothstep(-7.0, -2.0, wet), water = smoothstep(-aa, aa, wet);
  if (bar > 0.0) {
    c = mix(c, uAvg[4] * 1.1, bar * 0.75);
    c = mix(c, vec3(0.018, 0.045, 0.045), water); rough = mix(rough, 0.09, water); nW = normalize(mix(nW, vec3(0.0, 1.0, 0.0), water));
  }
  float half_ = o.a > 0.85 ? 4.0 : o.a > 0.5 ? 2.6 : 1.6;
  if (d < 14.0 && o.a > 0.1) {
    float edge = smoothstep(11.0, 5.0, d), k = (1.0 - smoothstep(half_ - aa, half_ + aa, off)) * (1.0 - smoothstep(8.0, 11.0, d)) * min(1.0, half_ * 2.0 / max(px, 0.01));
    c = mix(c, uAvg[0] * vec3(1.15, 1.1, 0.9), edge * 0.45);
    vec3 road = o.a > 0.85 ? uAvg[${tar}] * 1.25 : mix(uAvg[1], uAvg[4], o.a > 0.5 ? 0.6 : 0.1);
    c = mix(c, road, k); rough = mix(rough, 0.85, k);
  }
}
`;
