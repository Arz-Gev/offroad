import * as THREE from 'three';
import { BARK } from './foliage.js';
import { makeBarkTexture, makeEndGrainTexture } from './textures.js';

// The wood of the trees, the fallen logs and the like. Bark photos (public/bark/, tools/bark-textures.py: the colour
// with the height in alpha in one AVIF, the normal map in another), each covering BARK's metres of a trunk (the
// geometry's uv are in those units, foliage.js tube()). A trunk's look by place comes in its aBark attribute: the
// other bark's share (BARK_ALT: a second photo, the birch's black foot or a snag's bare wood; BARK_TOP: a colour, the
// thin orange bark up a pine), moss and soil. Each shows where its share beats the bark's own height, so moss and the
// pine's orange fill the furrows first and the birch's black foot climbs them in tongues.

const KINDS = Object.keys(BARK);

// fetch and decode the photos (unpremultiplied: the alpha is height; flipped, as three's textures expect); null if any
// fails
export function loadBarkPhotos(base) {
  const get = async (f) => {
    const r = await fetch(`${base}bark/${f}`);
    if (!r.ok) throw new Error(`${f}: ${r.status}`);
    return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' });
  };
  return Promise.all(KINDS.map(async k => [k, { a: await get(k + '-a.avif'), n: await get(k + '-n.avif') }]))
    .then(Object.fromEntries)
    .catch(e => { console.warn('bark photos unavailable, plain bark stands in', e); return null; });
}

const texture = (img, srgb) => {
  const t = new THREE.Texture(img);
  t.flipY = false;   // (flipped when decoded)
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
};

// per bark: { a: colour + height, n: normal map (null for the procedural stand-in) }
export function makeBarkMaps(photos) {
  const maps = {};
  for (const k of KINDS) maps[k] = photos ? { a: texture(photos[k].a, true), n: texture(photos[k].n, false) } : { a: makeBarkTexture(k.startsWith('birch') ? 'birch' : 'conifer'), n: null };
  return maps;
}

const lin = (r, g, b) => new THREE.Color().setRGB(r, g, b);
const MOSS = lin(0.1, 0.14, 0.03);
// Each kind's wood: its bark, the other one (alt, gain: its colour's factor) or the upper bark's colour (top), the
// tint (linear: the photos are lit for themselves, this sets their albedo), roughness, relief (normal map scale)
const WOOD = {
  spruce: { bark: 'spruce', tint: lin(0.95, 0.92, 0.9), rough: 0.92, relief: 1.1 },
  pine: { bark: 'pine', top: lin(0.3, 0.115, 0.05), tint: lin(1.05, 1.02, 1.0), rough: 0.9, relief: 1.25 },
  birch: { bark: 'birch', alt: 'birchfoot', gain: lin(0.85, 0.85, 0.85), marks: true, tint: lin(0.76, 0.76, 0.75), rough: 0.78, relief: 1.0 },
  dead: { bark: 'pine', alt: 'wood', gain: lin(1.75, 1.8, 1.9), tint: lin(0.9, 0.9, 0.9), rough: 0.88, relief: 1.2 },
  apple: { bark: 'oak', tint: lin(1.3, 1.25, 1.2), rough: 0.92, relief: 1.1 },
  oak: { bark: 'oak', tint: lin(1.45, 1.4, 1.35), rough: 0.92, relief: 1.3 },
  log: { bark: 'spruce', tint: lin(0.85, 0.82, 0.8), rough: 0.94, relief: 1.2 },
  beam: { bark: 'wood', tint: lin(1.6, 1.6, 1.66), rough: 0.9, relief: 1.3 },   // hewn timber, weathered silver-grey
};

// a kind's wood: the textures, defines and uniforms its materials take (the near trunks', the impostor bake's)
export function woodOf(kind, maps) {
  const w = WOOD[kind] || WOOD.spruce, m = maps[w.bark];
  const defines = {}, uniforms = { uMoss: { value: MOSS }, uBarkTop: { value: w.top || new THREE.Color(0, 0, 0) } };
  if (w.top) defines.BARK_TOP = '';
  if (w.marks) defines.BARK_MARKS = '';
  if (w.alt) {
    const am = maps[w.alt];
    defines.BARK_ALT = '';
    if (am.n && m.n) defines.BARK_ALT_N = '';
    uniforms.tBarkAlt = { value: am.a };
    uniforms.tBarkAltN = { value: am.n };
    uniforms.uAltGain = { value: w.gain };
    uniforms.uAltRep = { value: new THREE.Vector2(BARK[w.bark][0] / BARK[w.alt][0], BARK[w.bark][1] / BARK[w.alt][1]) };
  }
  return { kind, map: m.a, normalMap: m.n, tint: w.tint, rough: w.rough, relief: w.relief, defines, uniforms, key: Object.keys(defines).join('_') };
}

export const BARK_GLSL = /* glsl */`
uniform vec3 uMoss, uBarkTop;
#ifdef BARK_ALT
uniform sampler2D tBarkAlt;
uniform sampler2D tBarkAltN;
uniform vec2 uAltRep;
uniform vec3 uAltGain;
#endif
float barkAltK, barkTopK, barkMossK;
// value noise, periodic round the trunk (u's repeats are whole)
float barkHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float barkNoise(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float i0 = mod(i.x, per), i1 = mod(i.x + 1.0, per);
  return mix(mix(barkHash(vec2(i0, i.y)), barkHash(vec2(i1, i.y)), f.x), mix(barkHash(vec2(i0, i.y + 1.0)), barkHash(vec2(i1, i.y + 1.0)), f.x), f.y);
}
#ifdef BARK_MARKS
// the birch's black marks: bands and patches of its dark bark, wider than tall
float barkMarks(vec2 uv) {
  float n = barkNoise(vec2(uv.x * 3.0, uv.y * 2.2), 3.0) * 0.62 + barkNoise(vec2(uv.x * 7.0, uv.y * 6.0), 7.0) * 0.38;
  return smoothstep(0.66, 0.76, n);
}
#endif
// the wood's colour here: look = aBark (x the other bark's share, y moss, z soil)
vec3 barkAlbedo(sampler2D tMain, vec2 uv, vec3 look) {
  vec4 s = texture2D(tMain, uv);
  vec3 c = s.rgb;
  float h = s.a;
  barkAltK = 0.0; barkTopK = 0.0;
#ifdef BARK_MARKS
  look.x = max(look.x, barkMarks(uv));
#endif
#ifdef BARK_ALT
  vec4 o = texture2D(tBarkAlt, uv * uAltRep);
  barkAltK = smoothstep(-0.08, 0.08, (o.a - h) * 0.6 + (look.x * 2.0 - 1.0) * 1.1);
  c = mix(c, o.rgb * uAltGain, barkAltK);
  h = mix(h, o.a, barkAltK);
#endif
#ifdef BARK_TOP
  barkTopK = smoothstep(-0.1, 0.1, (0.55 - h) * 0.7 + (look.x * 2.0 - 1.0) * 1.1);
  c = mix(c, uBarkTop * (0.35 + 1.3 * h) * (0.75 + 0.5 * c / max(dot(c, vec3(0.33)), 0.02)), barkTopK);
#endif
  // (in patches, and in the furrows before it covers the ridges)
  barkMossK = smoothstep(0.3, 0.7, look.y + (0.5 - h) * 0.45 + (barkNoise(vec2(uv.x * 3.0, uv.y * 2.5), 3.0) - 0.5) * 0.7 * look.y);
  c = mix(c, uMoss * (0.65 + 0.7 * h), barkMossK);
  // soil splashed up the foot: darker and browner, most in the furrows
  c *= mix(vec3(1.0), vec3(0.5, 0.44, 0.38), look.z * (1.0 - 0.5 * h));
  return c;
}
`;

// into a MeshStandardMaterial's shader (onBeforeCompile): the colour from barkAlbedo, the other bark's normals where it
// shows, flatter under moss and the pine's thin upper bark
export function patchBark(sh, wood) {
  Object.assign(sh.uniforms, wood.uniforms);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 aBark;\nvarying vec3 vBark;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBark = aBark;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vBark;\n' + BARK_GLSL)
    .replace('#include <map_fragment>', 'diffuseColor.rgb *= barkAlbedo(map, vMapUv, vBark);')
    .replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', `vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
#ifdef BARK_ALT_N
	mapN = mix(mapN, texture2D(tBarkAltN, vNormalMapUv * uAltRep).xyz * 2.0 - 1.0, barkAltK);
#endif
	mapN.xy *= (1.0 - 0.65 * barkMossK) * (1.0 - 0.55 * barkTopK);`);
}

// a MeshStandardMaterial in a kind's wood (patch: the onBeforeCompile to add on top, e.g. the trees' wind)
export function woodMaterial(wood, extra = {}) {
  const m = new THREE.MeshStandardMaterial({ map: wood.map, normalMap: wood.normalMap, roughness: wood.rough, metalness: 0, color: wood.tint, ...extra });
  if (wood.normalMap) m.normalScale.setScalar(wood.relief);
  m.defines = { ...(m.defines || {}), ...wood.defines };
  return m;
}

// a kind's wood on its own (a log, a beam: no wind, no fade)
export function plainWoodMaterial(kind, maps) {
  const w = woodOf(kind, maps), m = woodMaterial(w);
  m.onBeforeCompile = (sh) => patchBark(sh, w);
  m.customProgramCacheKey = () => 'wood-' + w.key;
  return m;
}

let endMat = null;
// the sawn or broken end of a log or a beam: its rings (three's CylinderGeometry caps, groups 1 and 2)
export function endGrainMaterial() {
  return endMat ??= new THREE.MeshStandardMaterial({ map: makeEndGrainTexture(), roughness: 0.9, metalness: 0, color: 0xc8c0b8 });
}

const _up = new THREE.Vector3();
// A length of wood along its y (three's CylinderGeometry: the side's vertices come first, then the caps'): the side's
// uv in the bark's metres (once round, v along), and aBark by which way the side faces once laid down (up: the world's
// up in the geometry's own frame): moss along the top, soil underneath
export function woodLength(g, tile, up, moss = 1, soil = 1) {
  const p = g.parameters, side = (p.radialSegments + 1) * (p.heightSegments + 1);
  const uv = g.attributes.uv, N = g.attributes.normal, look = new Float32Array(uv.count * 3);
  _up.copy(up).normalize();
  for (let j = 0; j < side; j++) {
    uv.setY(j, (uv.getY(j) - 0.5) * p.height / tile[1]);
    const ny = N.getX(j) * _up.x + N.getY(j) * _up.y + N.getZ(j) * _up.z;
    look[j * 3 + 1] = moss * Math.min(1, Math.max(0, 0.15 + ny * 0.85));
    look[j * 3 + 2] = soil * Math.min(1, Math.max(0, -ny * 1.2 - 0.1));
  }
  g.setAttribute('aBark', new THREE.BufferAttribute(look, 3));
  return g;
}

// the impostor bake's wood (trees.js bakeImpostors): the same colour, the plain normals
export const BARK_BAKE_VERT = /* glsl */`
attribute vec3 aBark;
varying vec2 vUv; varying vec3 vN; varying vec3 vBark;
void main() {
  vUv = uv; vN = normal; vBark = aBark;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
export const BARK_BAKE_FRAG = /* glsl */`
uniform sampler2D tMap; uniform float uMode; uniform vec3 uTint;
varying vec2 vUv; varying vec3 vN; varying vec3 vBark;
${BARK_GLSL}
void main() {
  vec3 n = normalize(vN);
  gl_FragColor = uMode < 0.5 ? vec4(barkAlbedo(tMap, vUv, vBark) * uTint, 1.0) : vec4(n * 0.5 + 0.5, 1.0);
}`;
