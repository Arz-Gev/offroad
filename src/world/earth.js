import { makeSimplex2D, fbm } from './noise.js';

const wide = makeSimplex2D(7411), spot = makeSimplex2D(7433);

const KINDS = [
  { name: 'silt', rgb: [1.14, 1.2, 1.24], dust: 1.7, dry: 1, wet: 0.9, sink: 1.15, cling: 0.85 },
  { name: 'loam', rgb: [1.12, 1.08, 0.98], dust: 1.15, dry: 0.98, wet: 1.1, sink: 0.75, cling: 0.7 },
  { name: 'brown', rgb: [1, 1, 1], dust: 1, dry: 1, wet: 1, sink: 1, cling: 1 },
  { name: 'clay', rgb: [1.02, 0.9, 0.78], dust: 0.9, dry: 1.05, wet: 0.82, sink: 1, cling: 1.3 },
  { name: 'peat', rgb: [0.56, 0.55, 0.54], dust: 0.4, dry: 0.94, wet: 0.92, sink: 1.25, cling: 1.1 },
];

export const earthKind = (X, Z) => Math.max(0, Math.min(1, 0.5 + 0.68 * fbm(wide, X * 0.0036, Z * 0.0036, 2) + 0.09 * spot(X * 0.027, Z * 0.027)));

const at = (e, get) => { const k = Math.max(0, Math.min(3.999, e * 4)), i = k | 0, u = k - i; return get(KINDS[i]) * (1 - u) + get(KINDS[i + 1]) * u; };
export function earthly(e, out) {
  out.e = e;
  for (const q of ['dust', 'dry', 'wet', 'sink', 'cling']) out[q] = at(e, k => k[q]);
  for (let c = 0; c < 3; c++) out.rgb[c] = at(e, k => k.rgb[c]);
  return out;
}
export const newEarth = () => ({ ...KINDS[2], e: 0.5, rgb: [1, 1, 1] });

export const stain = (col, w, k = 1) => (w.earth ? [col[0] * (1 + (w.earth.rgb[0] - 1) * k), col[1] * (1 + (w.earth.rgb[1] - 1) * k), col[2] * (1 + (w.earth.rgb[2] - 1) * k)] : col);

const v3 = a => `vec3(${a.map(x => x.toFixed(3)).join(', ')})`;
export const EARTH_GLSL = `
vec3 earthHue(float e) {
  float k = clamp(e, 0.0, 1.0) * 4.0;
  vec3 c = mix(${v3(KINDS[0].rgb)}, ${v3(KINDS[1].rgb)}, min(k, 1.0));
  c = mix(c, ${v3(KINDS[2].rgb)}, clamp(k - 1.0, 0.0, 1.0));
  c = mix(c, ${v3(KINDS[3].rgb)}, clamp(k - 2.0, 0.0, 1.0));
  return mix(c, ${v3(KINDS[4].rgb)}, clamp(k - 3.0, 0.0, 1.0));
}
`;
