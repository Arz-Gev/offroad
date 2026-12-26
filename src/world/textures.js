import * as THREE from 'three';
import { pp } from './origin.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { mulberry32 } from './noise.js';

export const LAYER = { grass: 0, dirt: 1, rock: 2, mud: 3, sand: 4, forest: 5, soil: 6, blocks: 7, slabs: 8, cliff: 9, canopy: 10, scree: 11, alpine: 12, crag: 13, clods: 14, tar: 15, craze: 16 };
export const LAYER_COUNT = 17;
export const LAYER_TILE = [2.2, 2.6, 2.3, 2.2, 2.4, 2.4, 1.8, 1, 12, 11, 128, 128, 128, 256, 0.85, 0.8, 2.7].map(pp);
const PHOTO = {
  0: { name: 'grass', rough: 0.92, nrm: 1.1, gain: 1.0, sat: 1.0, tint: [0.13, 0.2, 0.05], recolor: 0.85 },
  1: { name: 'dirt', rough: 0.86, nrm: 1.3, gain: 1.0, sat: 0.9, tint: [0.262, 0.209, 0.152], recolor: 0.8 },
  2: { name: 'rock', rough: 0.84, nrm: 1.0, gain: 1.0, sat: 1.0, relief: 2.6 },
  3: { name: 'mud', rough: 0.72, nrm: 1.2, gain: 1.0, sat: 0.85 },
  4: { name: 'sand', rough: 0.86, nrm: 1.2, gain: 1.0, sat: 0.8 },
  5: { name: 'forest', rough: 0.92, nrm: 1.2, gain: 1.0, sat: 0.85 },
  6: { name: 'soil', rough: 0.9, nrm: 1.3, gain: 1.0, sat: 0.9, tint: [0.186, 0.142, 0.1], recolor: 0.75 },
  9: { name: 'cliff', rough: 0.86, nrm: 1.0, gain: 1.0, sat: 1.0, relief: 3.4 },
  10: { name: 'canopy', rough: 0.95, nrm: 1.0, gain: 1.0, sat: 1.0, relief: 3.2 },
  11: { name: 'scree', rough: 0.93, nrm: 1.0, gain: 1.0, sat: 1.0, relief: 2.6 },
  12: { name: 'alpine', rough: 0.94, nrm: 1.0, gain: 1.0, sat: 1.0, relief: 2.2 },
  13: { name: 'crag', rough: 0.9, nrm: 1.0, gain: 1.0, sat: 1.0, relief: 3.4 },
  14: { name: 'clods', rough: 0.95, nrm: 1.0, gain: 1.0, sat: 1.0, relief: 3.6 },
  15: { name: 'tar', rough: 0.86, nrm: 1.0, gain: 1.0, sat: 1.0, relief: 1.7 },
  16: { name: 'craze', rough: 0.88, nrm: 1.0, gain: 1.0, sat: 1.0, relief: 3.0 },
};
const RECIPE = [0, 1, 2, 3, 4, 5, 1, 6, 7, 2, 5, 4, 0, 2, 1, 2, 2];

export function loadGroundPhotos(base) {
  const get = async (f) => {
    const r = await fetch(`${base}ground/${f}`);
    if (!r.ok) throw new Error(`${f}: ${r.status}`);
    return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  };
  return Promise.all(Object.entries(PHOTO).map(async ([l, p]) => [l, { a: await get(p.name + '-a.avif'), n: p.relief ? null : await get(p.name + '-n.avif') }]))
    .then(Object.fromEntries)
    .catch(e => { console.warn('ground photos unavailable, using the procedural layers', e); return null; });
}

export const NOISE_GLSL = `
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float pnoise(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 g00 = hash22(mod(i, per)) * 2.0 - 1.0, g10 = hash22(mod(i + vec2(1, 0), per)) * 2.0 - 1.0;
  vec2 g01 = hash22(mod(i + vec2(0, 1), per)) * 2.0 - 1.0, g11 = hash22(mod(i + vec2(1, 1), per)) * 2.0 - 1.0;
  float a = dot(g00, f), b = dot(g10, f - vec2(1, 0)), c = dot(g01, f - vec2(0, 1)), d = dot(g11, f - vec2(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 1.4 + 0.5;
}
float pfbm(vec2 uv, float per, int oct) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= oct) break;
    s += a * pnoise(uv * per, per); n += a; a *= 0.5; per *= 2.0;
  }
  return s / n;
}
vec3 pvoronoi(vec2 uv, float per) {
  vec2 p = uv * per;
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0; float h = 0.0; vec2 mr = vec2(0.0); vec2 mg = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y);
    vec2 o = hash22(mod(i + g, per));
    vec2 r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; h = hash12(mod(i + g, per) + 7.7); mr = r; mg = g; }
    else if (d < d2) d2 = d;
  }
  float md = 8.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 g = mg + vec2(x, y);
    vec2 o = hash22(mod(i + g, per));
    vec2 r = g + o - f;
    if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
  }
  return vec3(sqrt(d1), md, h);
}
vec2 pebbles(vec2 uv, float per, float size) {
  vec3 v = pvoronoi(uv, per);
  float r = size * (0.55 + 0.45 * v.z);
  float h = clamp(1.0 - v.x / r, 0.0, 1.0);
  return vec2(sqrt(h) * (0.6 + 0.4 * v.z), v.z);
}
float blades(vec2 uv, float per, float seed) {
  vec2 p = uv * per;
  vec2 i = floor(p), f = fract(p);
  float s = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y);
    vec2 h = hash22(mod(i + g, per) + seed);
    vec2 c = g + h - f;
    float a = h.x * 6.2831;
    vec2 dir = vec2(cos(a), sin(a));
    float along = dot(c, dir), across = dot(c, vec2(-dir.y, dir.x));
    float len = 0.45 + 0.4 * h.y;
    float w = 0.05 + 0.03 * h.y;
    float b = smoothstep(w, 0.0, abs(across)) * smoothstep(len, 0.0, abs(along));
    s = max(s, b * (0.5 + 0.5 * h.y));
  }
  return s;
}
`;

export const STRUCT_GLSL = `
float blocksAt(vec2 uv, out vec3 data) {
  float ry = uv.y * 8.0, row = floor(ry), fy = fract(ry);
  float h1 = hash12(vec2(row, 3.7)), nb = floor(4.0 + h1 * 5.0);
  float ux = uv.x * nb + h1 * 7.0 + (pnoise(uv * 16.0, 16.0) - 0.5) * 0.3;
  float bi = mod(floor(ux), nb), fx = fract(ux);
  vec2 bh = hash22(vec2(bi, row) + 0.37);
  float ex = min(fx, 1.0 - fx) * 12.0 / nb, ey = min(fy, 1.0 - fy) * 1.5;
  float e = min(ex, ey);
  float bevel = sqrt(smoothstep(0.0, 0.2 + 0.25 * bh.x, ex)) * sqrt(smoothstep(0.0, 0.14 + 0.14 * bh.y, ey));
  float lean = (fx - 0.5) * (bh.x - 0.5) * 3.0 + (fy - 0.5) * (bh.y - 0.5) * 2.0;
  float sn = pfbm(uv, 24.0, 4);
  vec2 sp = vec2(uv.x * 40.0, uv.y * 2.0), si = floor(sp), sf = fract(sp), su = sf * sf * (3.0 - 2.0 * sf);
  vec2 P = vec2(40.0, 2.0);
  float streak = mix(mix(hash12(mod(si, P)), hash12(mod(si + vec2(1, 0), P)), su.x), mix(hash12(mod(si + vec2(0, 1), P)), hash12(mod(si + vec2(1, 1), P)), su.x), su.y);
  data = vec3(bh.y * 0.8 + sn * 0.2, 1.0 - smoothstep(0.0, 0.05, e), smoothstep(0.62, 0.9, streak) * (0.6 + 0.4 * fy));
  return 0.3 + 0.5 * bevel + lean * bevel + (sn - 0.5) * 0.25 * bevel;
}
float slabsAt(vec2 uv, out vec3 data) {
  vec2 p = uv * 4.0 + (vec2(pnoise(uv * 8.0, 8.0), pnoise(uv * 8.0 + 0.5, 8.0)) - 0.5) * 0.5;
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0; vec2 c1 = vec2(0.0), c2 = vec2(0.0), id = vec2(0.0), id2 = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), o = hash22(mod(i + g, 4.0)) * 0.9 + 0.05, r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; c2 = c1; id2 = id; d1 = d; c1 = r; id = mod(i + g, 4.0); } else if (d < d2) { d2 = d; c2 = r; id2 = mod(i + g, 4.0); }
  }
  float e = dot(0.5 * (c1 + c2), normalize(c2 - c1)) * 3.0;
  float open = step(0.32, hash12(id + id2 * 7.13 + 1.7)), eo = mix(9.0, e, open);
  vec2 ch = hash22(id + 11.3);
  float crack = smoothstep(0.02, 0.0, pvoronoi(uv + 0.37, 12.0).y) * smoothstep(0.45, 0.6, pfbm(uv + 0.2, 8.0, 3));
  float sn = pfbm(uv, 32.0, 4);
  float bevel = sqrt(smoothstep(0.0, 0.25 + 0.2 * ch.y, eo));
  float jw = 0.02 + 0.06 * pnoise(uv * 24.0, 24.0);
  data = vec3(ch.x * 0.8 + sn * 0.2, max(1.0 - smoothstep(0.0, jw, eo), max(crack * 0.7, (1.0 - open) * (1.0 - smoothstep(0.0, 0.02, e)) * 0.4)), crack * 0.7);
  return 0.3 + 0.45 * bevel + dot(-c1, ch - 0.5) * 2.0 * bevel + (sn - 0.5) * 0.2 - crack * 0.2;
}
`;

const BAKE_VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const ALBEDO_FRAG = `
${NOISE_GLSL}
${STRUCT_GLSL}
uniform int uLayer, uRise;
varying vec2 vUv;
vec3 srgb(vec3 c) { return pow(c, vec3(2.2)); }
void main() {
  vec2 uv = vUv;
  vec3 col; float h;
#ifdef STRUCT_ONLY
  vec3 d; h = uLayer == 6 ? blocksAt(uv, d) : slabsAt(uv, d); col = d;
#else
  if (uLayer == 0) {
    float m = pfbm(uv, 4.0, 4), m2 = pfbm(uv + 0.31, 12.0, 3);
    float b1 = blades(uv, 48.0, 1.0), b2 = blades(uv, 64.0, 5.0), b3 = blades(uv, 90.0, 9.0);
    float bl = max(b1, max(b2 * 0.9, b3 * 0.8));
    vec3 dark = srgb(vec3(0.25, 0.34, 0.13)), mid = srgb(vec3(0.41, 0.51, 0.20)), dry = srgb(vec3(0.60, 0.57, 0.31));
    vec3 g = mix(dark, mid, smoothstep(0.3, 0.7, m));
    g = mix(g, dry, smoothstep(0.55, 0.8, m2) * 0.55);
    vec3 soil = srgb(vec3(0.36, 0.29, 0.19));
    float gap = smoothstep(0.42, 0.3, m * 0.6 + m2 * 0.4) * (1.0 - bl);
    col = mix(g * (0.7 + 0.45 * bl), soil, gap * 0.55);
    col *= 0.9 + 0.2 * hash12(floor(uv * 256.0));
    h = 0.35 + 0.5 * bl + 0.15 * m - gap * 0.3;
  } else if (uLayer == 1) {
    float m = pfbm(uv, 3.0, 5), m2 = pfbm(uv + 0.5, 16.0, 3), m3 = pfbm(uv + 0.21, 40.0, 2);
    vec3 soil = mix(srgb(vec3(0.50, 0.40, 0.28)), srgb(vec3(0.64, 0.53, 0.38)), m);
    soil *= 0.88 + 0.24 * m2 + 0.1 * (m3 - 0.5);
    vec3 vf = pvoronoi(uv + 0.37, 150.0);
    float fine = smoothstep(0.34, 0.12, vf.x) * step(0.55, vf.z);
    vec3 vs = pvoronoi(uv, 12.0);
    float big = sqrt(clamp(1.0 - vs.x / (0.2 + 0.1 * vs.z), 0.0, 1.0)) * step(vs.z, 0.14);
    col = mix(soil, soil * (0.82 + 0.36 * fract(vf.z * 13.0)), fine * 0.5);
    col = mix(col, mix(srgb(vec3(0.40, 0.36, 0.31)), srgb(vec3(0.52, 0.47, 0.40)), fract(vs.z * 7.0)) * (0.7 + 0.45 * big), smoothstep(0.0, 0.3, big));
    float crack = smoothstep(0.025, 0.0, pvoronoi(uv, 5.0).y) * smoothstep(0.5, 0.7, m2);
    col *= 1.0 - crack * 0.35;
    h = 0.4 + 0.12 * m + 0.15 * fine + 0.5 * big - crack * 0.15;
  } else if (uLayer == 2) {
    float m = pfbm(uv, 2.0, 6), m2 = pfbm(uv + 0.2, 8.0, 4), m3 = pfbm(uv + 0.7, 32.0, 3);
    vec3 vor = pvoronoi(uv + vec2(m2 * 0.08), 4.0);
    float crack = smoothstep(0.022, 0.0, vor.y) * smoothstep(0.35, 0.6, pfbm(uv + 0.9, 6.0, 2));
    float strata = 0.5 + 0.5 * sin((uv.y + m * 0.22) * 6.2831 * 7.0);
    vec3 base = mix(srgb(vec3(0.38, 0.36, 0.33)), srgb(vec3(0.58, 0.55, 0.50)), m);
    base *= 0.88 + 0.2 * vor.z;
    base *= 0.92 + 0.1 * strata + 0.12 * (m3 - 0.5);
    float lichen = smoothstep(0.64, 0.74, pfbm(uv + 0.7, 10.0, 3));
    base = mix(base, srgb(vec3(0.60, 0.58, 0.38)), lichen * 0.45);
    float moss = smoothstep(0.58, 0.74, m2) * 0.45;
    base = mix(base, srgb(vec3(0.24, 0.30, 0.13)), moss);
    col = base * (1.0 - crack * 0.5);
    h = 0.5 + 0.3 * (m - 0.5) + 0.12 * vor.x + 0.12 * m3 - crack * 0.3 + 0.05 * strata;
  } else if (uLayer == 3) {
    float m = pfbm(uv, 3.0, 5), m2 = pfbm(uv + 0.4, 14.0, 3);
    float ridges = 0.5 + 0.5 * sin((uv.x + m * 0.3) * 6.2831 * 7.0);
    vec3 mud = mix(srgb(vec3(0.19, 0.14, 0.09)), srgb(vec3(0.33, 0.25, 0.16)), m * 0.7 + m2 * 0.3);
    h = 0.3 + 0.35 * m + 0.15 * ridges * m2;
    float wet = smoothstep(0.42, 0.3, h);
    col = mix(mud, mud * 0.55, wet);
  } else if (uLayer == 4) {
    float m = pfbm(uv, 3.0, 4);
    vec2 a = pebbles(uv, 34.0, 0.42), b = pebbles(uv + 0.5, 70.0, 0.45), c = pebbles(uv + 0.21, 14.0, 0.3);
    vec3 sand = mix(srgb(vec3(0.47, 0.42, 0.33)), srgb(vec3(0.60, 0.54, 0.44)), m);
    col = sand;
    col = mix(col, mix(srgb(vec3(0.34, 0.32, 0.30)), srgb(vec3(0.56, 0.53, 0.48)), b.y), smoothstep(0.0, 0.2, b.x) * 0.9);
    col = mix(col, mix(srgb(vec3(0.32, 0.29, 0.26)), srgb(vec3(0.52, 0.47, 0.41)), a.y), smoothstep(0.0, 0.15, a.x));
    col = mix(col, mix(srgb(vec3(0.38, 0.36, 0.34)), srgb(vec3(0.58, 0.55, 0.51)), c.y), smoothstep(0.0, 0.1, c.x));
    h = 0.25 + 0.1 * m + 0.35 * b.x + 0.45 * a.x + 0.6 * c.x;
  } else if (uLayer == 6) {
    vec3 d; h = blocksAt(uv, d); col = d;
  } else if (uLayer == 7) {
    vec3 d; h = slabsAt(uv, d); col = d;
  } else {
    float m = pfbm(uv, 3.0, 5), m2 = pfbm(uv + 0.6, 12.0, 3);
    vec3 hum = mix(srgb(vec3(0.27, 0.20, 0.12)), srgb(vec3(0.41, 0.31, 0.18)), m);
    float n1 = blades(uv, 70.0, 3.0), n2 = blades(uv, 110.0, 11.0), tw = blades(uv, 14.0, 17.0);
    vec3 needle = mix(srgb(vec3(0.56, 0.39, 0.20)), srgb(vec3(0.70, 0.52, 0.29)), hash12(floor(uv * 300.0)));
    col = mix(hum, needle, max(n1, n2 * 0.8) * 0.85);
    col = mix(col, srgb(vec3(0.42, 0.32, 0.20)), tw * 0.7);
    float moss = smoothstep(0.58, 0.72, m2);
    col = mix(col, srgb(vec3(0.33, 0.45, 0.15)), moss * 0.75);
    h = 0.3 + 0.2 * m + 0.25 * max(n1, n2) + 0.4 * tw + 0.15 * moss;
  }
#endif
  gl_FragColor = uRise == 1 ? vec4(h) : vec4(col, clamp(h, 0.0, 1.0));
}`;

const NORMAL_FRAG = `
precision highp sampler2DArray;
uniform sampler2DArray tSrc;
uniform highp sampler2D tRise;
uniform int uLayer, uSlice;
uniform float uStrength, uRough, uWetRough;
uniform vec2 uTexel;
varying vec2 vUv;
float H(vec2 o) {
  vec2 u = fract(vUv + o * uTexel);
  return uLayer == 6 || uLayer == 7 ? texture(tRise, u).r : texture(tSrc, vec3(u, float(uSlice))).a;
}
void main() {
  float hl = H(vec2(-1, 0)), hr = H(vec2(1, 0)), hd = H(vec2(0, -1)), hu = H(vec2(0, 1));
  float hc = H(vec2(0));
  vec3 n = normalize(vec3((hl - hr) * uStrength, (hd - hu) * uStrength, 1.0));
  float avg = 0.0;
  for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; avg += H(vec2(cos(a), sin(a)) * 4.0); }
  avg /= 8.0;
  float ao = clamp(1.0 - (avg - hc) * 2.2, 0.35, 1.0);
  float rough = uRough;
  if (uLayer == 3) rough = mix(uWetRough, uRough, smoothstep(0.3, 0.45, hc));
  gl_FragColor = vec4(n.xy * 0.5 + 0.5, rough, ao);
}`;

const PHOTO_ALBEDO_FRAG = `
uniform sampler2D tA;
uniform float uGain, uSat, uRecolor;
uniform vec3 uTint;
varying vec2 vUv;
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  vec4 a = texture2D(tA, vec2(vUv.x, 1.0 - vUv.y));
  vec3 avg = textureLod(tA, vec2(0.5), 12.0).rgb;
  vec3 c = mix(a.rgb, uTint * lum(a.rgb) / max(lum(avg), 1e-3) * mix(vec3(1.0), a.rgb / max(avg, vec3(1e-3)), 0.25), uRecolor);
  c *= uGain;
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSat);
  gl_FragColor = vec4(c, a.a);
}`;
const PHOTO_NORMAL_FRAG = `
uniform sampler2D tA, tN;
uniform float uStrength, uRough, uRelief;
uniform vec2 uTexel;
varying vec2 vUv;
float H(vec2 o) { return texture2D(tA, vec2(vUv.x, 1.0 - vUv.y) + o * uTexel).a; }
float HL(vec2 o, float l) { return textureLod(tA, vec2(vUv.x, 1.0 - vUv.y) + o * uTexel, l).a; }
void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  vec3 n;
  if (uRelief > 0.0) {
    vec2 g = vec2(0.0);
    for (int k = 0; k < 3; k++) {
      float r = k == 0 ? 1.5 : k == 1 ? 4.0 : 10.0, l = k == 0 ? 1.0 : k == 1 ? 2.0 : 3.3, m = k == 0 ? 0.3 : k == 1 ? 0.55 : 0.6;
      for (int i = -1; i <= 1; i++) {
        float w = (i == 0 ? 0.25 : 0.125) * m, f = float(i) * r;
        g += w * vec2(HL(vec2(-r, f), l) - HL(vec2(r, f), l), HL(vec2(f, r), l) - HL(vec2(f, -r), l));
      }
    }
    n = normalize(vec3(g * uRelief, 1.0));
  } else {
    n = texture2D(tN, uv).xyz * 2.0 - 1.0;
    n = normalize(vec3(n.xy * uStrength, max(n.z, 0.05)));
  }
  float hc = H(vec2(0.0)), avg = 0.0, avg2 = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785398;
    avg += H(vec2(cos(a), sin(a)) * 3.0); avg2 += H(vec2(cos(a + 0.39), sin(a + 0.39)) * 12.0);
  }
  float ao = clamp(1.0 - max(avg / 8.0 - hc, 0.0) * 2.4 - max(avg2 / 8.0 - hc, 0.0) * 1.2, 0.3, 1.0);
  if (uRelief > 0.0) ao = clamp(1.0 - max(avg2 / 8.0 - HL(vec2(0.0), 1.5), 0.0) * 1.3, 0.55, 1.0);
  float rough = clamp(uRough + (0.5 - hc) * 0.12, 0.3, 1.0);
  gl_FragColor = vec4(n.xy * 0.5 + 0.5, rough, ao);
}`;

const STRENGTH = [2.2, 3.5, 5.0, 2.5, 4.0, 3.0, 8.5, 6.4];
const ROUGH = [0.92, 0.9, 0.82, 0.78, 0.88, 0.95, 0.8, 0.8];

export function bakeGroundLayers(renderer, size = 1024, anisotropy = 8, photos = null) {
  const opts = { depthBuffer: false, type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping };
  const albedo = new THREE.WebGLArrayRenderTarget(size, size, LAYER_COUNT, opts);
  const normal = new THREE.WebGLArrayRenderTarget(size, size, LAYER_COUNT, opts);
  for (const t of [albedo.texture, normal.texture]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
  }
  albedo.texture.colorSpace = THREE.SRGBColorSpace;
  const aMat = new THREE.ShaderMaterial({ vertexShader: BAKE_VERT, fragmentShader: ALBEDO_FRAG, defines: photos ? { STRUCT_ONLY: 1 } : {}, uniforms: { uLayer: { value: 0 }, uRise: { value: 0 } }, depthTest: false, depthWrite: false });
  const rise = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, format: THREE.RedFormat, type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const nMat = new THREE.ShaderMaterial({
    vertexShader: BAKE_VERT, fragmentShader: NORMAL_FRAG, depthTest: false, depthWrite: false,
    uniforms: { tSrc: { value: albedo.texture }, tRise: { value: rise.texture }, uLayer: { value: 0 }, uSlice: { value: 0 }, uStrength: { value: 3 }, uRough: { value: 0.9 }, uWetRough: { value: 0.25 }, uTexel: { value: new THREE.Vector2(1 / size, 1 / size) } },
  });
  const paMat = new THREE.ShaderMaterial({
    vertexShader: BAKE_VERT, fragmentShader: PHOTO_ALBEDO_FRAG, depthTest: false, depthWrite: false,
    uniforms: { tA: { value: null }, uGain: { value: 1 }, uSat: { value: 1 }, uRecolor: { value: 0 }, uTint: { value: new THREE.Vector3() } },
  });
  const pnMat = new THREE.ShaderMaterial({
    vertexShader: BAKE_VERT, fragmentShader: PHOTO_NORMAL_FRAG, depthTest: false, depthWrite: false,
    uniforms: { tA: { value: null }, tN: { value: null }, uStrength: { value: 1 }, uRough: { value: 0.85 }, uRelief: { value: 0 }, uTexel: { value: new THREE.Vector2() } },
  });
  const quad = new FullScreenQuad(aMat);
  const prev = renderer.getRenderTarget();
  const tex = [];
  const bitmapTex = (img, srgb) => {
    const t = new THREE.Texture(img);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.flipY = false; t.generateMipmaps = srgb; t.minFilter = srgb ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.needsUpdate = true; tex.push(t);
    return t;
  };
  for (let l = 0; l < LAYER_COUNT; l++) {
    const ph = photos?.[l], p = PHOTO[l];
    if (ph) {
      const ta = bitmapTex(ph.a, true), tn = ph.n && bitmapTex(ph.n, false);
      Object.assign(paMat.uniforms, { tA: { value: ta }, uGain: { value: p.gain }, uSat: { value: p.sat }, uRecolor: { value: p.recolor ?? 0 } });
      paMat.uniforms.uTint.value.fromArray(p.tint ?? [1, 1, 1]);
      quad.material = paMat;
      renderer.setRenderTarget(albedo, l); quad.render(renderer);
      Object.assign(pnMat.uniforms, { tA: { value: ta }, tN: { value: tn }, uStrength: { value: p.nrm }, uRough: { value: p.rough }, uRelief: { value: p.relief || 0 } });
      pnMat.uniforms.uTexel.value.set(1 / ph.a.width, 1 / ph.a.height);
      quad.material = pnMat;
      renderer.setRenderTarget(normal, l); quad.render(renderer);
    } else {
      aMat.uniforms.uLayer.value = RECIPE[l];
      quad.material = aMat;
      aMat.uniforms.uRise.value = 0;
      renderer.setRenderTarget(albedo, l); quad.render(renderer);
      aMat.uniforms.uRise.value = 1;
      renderer.setRenderTarget(rise); quad.render(renderer);
      nMat.uniforms.uLayer.value = RECIPE[l];
      nMat.uniforms.uSlice.value = l;
      nMat.uniforms.uStrength.value = STRENGTH[RECIPE[l]] * size / 512;
      nMat.uniforms.uRough.value = ROUGH[RECIPE[l]];
      quad.material = nMat;
      renderer.setRenderTarget(normal, l); quad.render(renderer);
    }
  }
  const avgRT = new THREE.WebGLRenderTarget(32, 1, { depthBuffer: false });
  const avgMat = new THREE.ShaderMaterial({
    vertexShader: BAKE_VERT, depthTest: false, depthWrite: false, uniforms: { tSrc: { value: albedo.texture } },
    fragmentShader: `precision highp sampler2DArray; uniform sampler2DArray tSrc; varying vec2 vUv;
      void main() { gl_FragColor = vec4(sqrt(textureLod(tSrc, vec3(0.5, 0.5, floor(vUv.x * 32.0)), 12.0).rgb), 1.0); }`,
  });
  quad.material = avgMat;
  renderer.setRenderTarget(avgRT); quad.render(renderer);
  const px = new Uint8Array(32 * 4);
  renderer.readRenderTargetPixels(avgRT, 0, 0, 32, 1, px);
  const avg = Array.from({ length: LAYER_COUNT }, (_, l) => new THREE.Vector3(...[0, 1, 2].map(k => (px[l * 4 + k] / 255) ** 2)));
  avgRT.dispose(); avgMat.dispose(); rise.dispose();
  renderer.setRenderTarget(prev);
  aMat.dispose(); nMat.dispose(); paMat.dispose(); pnMat.dispose(); quad.dispose();
  for (const t of tex) t.dispose();
  if (photos) for (const ph of Object.values(photos)) { ph.a.close(); ph.n?.close(); }
  return { albedo: albedo.texture, normal: normal.texture, avg, targets: [albedo, normal] };
}

function makeValueNoise(period, seed) {
  const rnd = mulberry32(seed);
  const v = new Float32Array(period * period);
  for (let i = 0; i < v.length; i++) v[i] = rnd();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const tx = x - xi, ty = y - yi;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const x0 = ((xi % period) + period) % period, y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
    const a = v[y0 * period + x0], b = v[y0 * period + x1], c = v[y1 * period + x0], d = v[y1 * period + x1];
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
  };
}

function tileFbm(octaves, basePeriod, seed) {
  const layers = [];
  for (let o = 0; o < octaves; o++) layers.push(makeValueNoise(basePeriod << o, seed + o * 31));
  return (u, v) => {
    let s = 0, a = 1, n = 0;
    for (let o = 0; o < octaves; o++) {
      const p = basePeriod << o;
      s += a * layers[o](u * p, v * p);
      n += a; a *= 0.5;
    }
    return s / n;
  };
}

function canvasTex(size, paint, { srgb = true } = {}) {
  const data = new Uint8Array(size * size * 4);
  paint(data, size);
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function fill(data, size, fn) {
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [r, g, b, a] = fn(x / size, y / size, x, y);
    const i = (y * size + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a === undefined ? 255 : a;
  }
}
const cl = v => Math.max(0, Math.min(255, v));

export function makeRubberTexture() {
  return canvasTex(256, (d, size) => {
    const n = tileFbm(4, 8, 61);
    fill(d, size, (u, v) => { const a = n(u, v); const g = 48 + a * 26; return [cl(g), cl(g), cl(g + 2), 255]; });
  });
}

export function makeBarkTexture(kind = 'conifer') {
  return canvasTex(256, (d, size) => {
    const n = tileFbm(5, 4, kind === 'birch' ? 91 : 71), n2 = tileFbm(3, 16, 73);
    fill(d, size, (u, v) => {
      if (kind === 'birch') {
        const a = n(u * 2, v * 0.5), b = n2(u, v * 3);
        const mark = b > 0.66 ? 1 : 0;
        const g = 205 + a * 30 - mark * 150;
        return [cl(g), cl(g - 2), cl(g - 8), cl(180 - mark * 120)];
      }
      const f = n(u * 3, v * 0.35), b = n2(u, v);
      const furrow = Math.pow(Math.abs(Math.sin((u * 9 + f * 1.4) * Math.PI)), 0.6);
      const g = 40 + furrow * 50 + b * 18;
      return [cl(g + 16), cl(g + 2), cl(g - 10), cl(furrow * 220 + b * 30)];
    });
  });
}

export function makeEndGrainTexture() {
  return canvasTex(256, (d, size) => {
    const n = tileFbm(4, 6, 17), n2 = tileFbm(3, 24, 19);
    fill(d, size, (u, v) => {
      const x = u - 0.5, y = v - 0.5, r = Math.hypot(x, y) * 2, a = Math.atan2(y, x);
      const wob = (n(u, v) - 0.5) * 0.08;
      if (r > 0.9 + wob * 0.5) { const g = 52 + n2(u, v) * 40; return [cl(g + 10), cl(g), cl(g - 8)]; }
      const ring = Math.pow(0.5 + 0.5 * Math.cos((Math.pow(r, 0.85) + wob) * 30 * Math.PI), 3);
      let crack = 0;
      for (const [ca, cw] of [[0.6, 0.05], [2.4, 0.035], [4.3, 0.045]]) {
        let da = Math.abs(a + Math.PI - ca + wob * 3) % (Math.PI * 2);
        if (da > Math.PI) da = Math.PI * 2 - da;
        crack = Math.max(crack, (1 - Math.min(1, da * r / cw)) * Math.min(1, r * 2.5));
      }
      const heart = Math.max(0, 1 - r * 3) * 18;
      const g = 118 + (n2(u, v) - 0.5) * 30 - ring * 34 - heart - crack * 80 - (r > 0.78 ? 14 : 0);
      return [cl(g + 12), cl(g + 2), cl(g - 12)];
    });
  });
}

export { tileFbm };
