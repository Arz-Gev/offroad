import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { MAP_SIZE, CELL, N, FAR_SIZE, FAR_CELL } from './terrain.js';
import { bakeGroundLayers, LAYER, LAYER_COUNT, LAYER_TILE } from './textures.js';
import { PAT, PAT_PERIOD, ppf, pp, ORIGIN } from './origin.js';
import { makeSimplex2D, fbm } from './noise.js';
import { cloudDFGTexture, CLOUD_DFG_GLSL, lightsFragmentBeginDFG } from './clouds.js';
import { setLightMap } from '../render/gi.js';
import { SKYLINE, setSkylineLand } from '../render/skyline.js';
import { REFLECT, SSR_GLSL } from '../render/reflect.js';
// three's DFG table (the source of its dfgLUT), for the terrain's copy of the cloud coverage (clouds.js)
import DFG_SRC from 'three/src/renderers/shaders/DFGLUTData.js?raw';

// Terrain renderer: CDLOD over the 1 km physics map and the 8 km render-only vista, drawn as one instanced grid
// patch (32x32 quads; level k has vertex spacing 0.5 * 2^k m). The CPU walks a quadtree each frame (frustum culled,
// ~150-300 patches) and writes one instance per patch.
// - The vertex shader reads heights from the physics heightfield (R32F texture); level 0 uses Rapier's cell split, so
//   wheels sit exactly on what you see. Odd vertices morph to the next level near each range limit (no cracks / pops).
// - Per-pixel normals come from a GPU-baked normal texture, so far patches keep full-resolution shading.
// - Material: seven ground layers (texture arrays, textures.js) blended by surface map, slope, canopy, trail distance
//   and height, with offset anti-tiling and distance LOD, coloured by the land data (bakeLand: lush or dry ground,
//   scree, litter, rock kind); rock of four kinds in beds, triplanar over the baked block and slab structures.
// - Two draws: patches with rock in reach use the full material, the rest a build without the rock code.

const P = 32;                         // quads per patch side
const LEVELS = 10;                    // 16 m ... 8192 m patches
const HALF = MAP_SIZE / 2, NN = N + 1;
const FAR_HALF = FAR_SIZE / 2, FN = FAR_SIZE / FAR_CELL + 1;

const NORMAL_FRAG = /* glsl */`
precision highp float;
uniform highp sampler2D tH, tTrail;
uniform float uN, uCell, uHasTrail;
varying vec2 vUv;
float h(ivec2 g) { g = clamp(g, ivec2(0), ivec2(int(uN) - 1)); return texelFetch(tH, ivec2(g.y, g.x), 0).r; }
void main() {
  ivec2 g = ivec2(floor(vUv * uN));
  float dx = h(g + ivec2(1, 0)) - h(g - ivec2(1, 0));
  float dz = h(g + ivec2(0, 1)) - h(g - ivec2(0, 1));
  vec3 n = normalize(vec3(-dx, 2.0 * uCell, -dz));
  // sky visibility: how much of the sky the terrain around hides (the horizon in 8 directions, out to ~35 m), so
  // gullies, the feet of slopes and cliffs and the floors of pits sit in their own soft shade
  float h0 = h(g), vis = 0.0;
  for (int d = 0; d < 8; d++) {
    float a = float(d) * 0.785398 + 0.39;
    vec2 dir = vec2(cos(a), sin(a));
    float mx = 0.0, r = 1.0;
    for (int s = 0; s < 10; s++) {
      mx = max(mx, (h(g + ivec2(round(dir * r))) - h0) / (r * uCell));
      r *= 1.6;
    }
    vis += 1.0 - mx * inversesqrt(1.0 + mx * mx);
  }
  // a: distance to the nearest trail centreline / 6 m
  float trail = uHasTrail > 0.5 ? texelFetch(tTrail, ivec2(g.y, g.x), 0).r : 1.0;
  gl_FragColor = vec4(n.x * 0.5 + 0.5, n.z * 0.5 + 0.5, vis / 8.0, trail);
}`;

function bakeNormalTexture(renderer, heightTex, n, cell, trailTex = null) {
  const rt = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  rt.texture.anisotropy = 4;
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: NORMAL_FRAG, depthTest: false, depthWrite: false,
    uniforms: { tH: { value: heightTex }, tTrail: { value: trailTex }, uHasTrail: { value: trailTex ? 1 : 0 }, uN: { value: n }, uCell: { value: cell } },
  });
  const q = new FullScreenQuad(mat), prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt); q.render(renderer); renderer.setRenderTarget(prev);
  mat.dispose(); q.dispose();
  rt.texture.userData.rt = rt;   // disposed with its target (applyWindow)
  return rt.texture;
}

function floatTex(data, n) {
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

// the ground data and the land data (windowBake.js), one texture of two layers: one sampler for both (the terrain
// has no texture unit to spare)
function groundTex(ground, land, n) {
  const data = new Uint8Array(n * n * 8);
  data.set(ground, 0); data.set(land, n * n * 4);
  const t = new THREE.DataArrayTexture(data, n, n, 2);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
function rgbaTex(data, n, mips) {
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.generateMipmaps = mips;
  t.needsUpdate = true;
  return t;
}

// The window's textures (heights, normals + sky visibility + trail distance, splat, ground and land
// data), made from a window's data (windowWorker.js) in a few steps, one per frame, so no frame uploads them all:
// prepare() returns the steps; each fills `next`.
function windowTextureSteps(renderer, terrain, win, floatLinear, next) {
  return [
    () => {
      const hTex = next.hTex = floatTex(terrain.heights, NN);
      // linear filtering lets the grass read a smooth height with one fetch (texelFetch ignores it)
      if (floatLinear) { hTex.magFilter = THREE.LinearFilter; hTex.minFilter = THREE.LinearFilter; }
      renderer.initTexture(hTex);
    },
    () => {
      // trail distance (0..6 m in 8 bits, same layout as the heights, windowWorker.js) for the ruts, verges and the
      // grass between the ruts: only the normal bake reads it (into the normal texture's alpha)
      const trailTex = new THREE.DataTexture(win.trailByte, NN, NN, THREE.RedFormat, THREE.UnsignedByteType);
      trailTex.unpackAlignment = 1;
      trailTex.needsUpdate = true;
      next.nTex = bakeNormalTexture(renderer, next.hTex, NN, CELL, trailTex);
      trailTex.dispose();
    },
    () => { next.splat = rgbaTex(win.splat, NN, true); renderer.initTexture(next.splat); },
    () => {
      next.groundTex = groundTex(win.groundData, win.landData, win.groundN); renderer.initTexture(next.groundTex);
    },
  ];
}

// terrain: the first window (terrain.js), win: its baked data (windowBake.js)
export function buildTerrainView(terrain, renderer, win, opts = {}) {
  const layers = bakeGroundLayers(renderer, opts.layerSize || 1024, opts.anisotropy || 8, opts.photos);
  const floatLinear = !!renderer.extensions.has('OES_texture_float_linear');
  const tex = {};
  for (const step of windowTextureSteps(renderer, terrain, win, floatLinear, tex)) step();
  setLightMap(renderer, win.light);   // the indirect light's map of this window (render/gi.js)
  // the vista (height, lushness, forest floor, rock kind: windowBake.js makeFarLand) is layer 0 of the texture whose
  // layer 1 is the land's far shadow (render/skyline.js): one sampler for both
  setSkylineLand(terrain, win.farLand);
  const DN = win.groundN;

  // ---- patch geometry: (P+1)^2 grid of integer coordinates, Rapier's diagonal (x1,z0)-(x0,z1)
  const V = P + 1;
  const pos = new Float32Array(V * V * 3);
  for (let i = 0; i < V; i++) for (let j = 0; j < V; j++) { const o = (i * V + j) * 3; pos[o] = i; pos[o + 1] = 0; pos[o + 2] = j; }
  const idx = [];
  for (let a = 0; a < P; a++) for (let b = 0; b < P; b++) {
    const v00 = a * V + b, v10 = (a + 1) * V + b, v01 = a * V + b + 1, v11 = (a + 1) * V + b + 1;
    idx.push(v00, v01, v10, v10, v01, v11);
  }
  // two lists of patches: those with rock in reach draw with the full material, the rest with a lighter build of it
  // without the rock (its code alone, even where no pixel runs it, slowed every terrain pixel by ~40 %)
  const MAX_INST = 2048;
  const posAttr = new THREE.BufferAttribute(pos, 3), lists = [];
  for (let l = 0; l < 2; l++) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', posAttr);
    geo.setIndex(idx);
    const data = new Float32Array(MAX_INST * 4), sent = new Float32Array(MAX_INST * 4);   // sent: last uploaded
    const attr = new THREE.InstancedBufferAttribute(data, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPatch', attr);
    geo.instanceCount = 0;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    lists.push({ geo, data, sent, attr, count: 0 });
  }

  // ---- material
  const morph = Array.from({ length: LEVELS }, () => new THREE.Vector2());
  const uniforms = {
    tHeight: { value: tex.hTex }, tFarHeight: { value: SKYLINE.tex }, tNrm: { value: tex.nTex }, tGround: { value: tex.groundTex },
    tSplat: { value: tex.splat }, tAlb: { value: layers.albedo }, tLNrm: { value: layers.normal },
    tNoise: { value: opts.noise || null },
    uMorph: { value: morph }, uCamXZ: { value: new THREE.Vector2() },
    uMap: { value: new THREE.Vector4(HALF, CELL, NN, MAP_SIZE) }, uFar: { value: new THREE.Vector4(FAR_HALF, FAR_CELL, FN, 0) },
    uTile: { value: LAYER_TILE.map(t => 1 / t) }, uEdge: { value: new THREE.Vector2(0.35, 0) }, uRockLines: { value: new THREE.Vector3(0, 0, 0) }, uAvg: { value: layers.avg }, uDetail: { value: 2 },
    uWet: { value: 0 }, uDew: { value: 0 }, uTrack: { value: null }, uTrackOrigin: { value: new THREE.Vector2() }, uTrackSize: { value: 64 },
    uStoneR: { value: new THREE.Vector2(1e5, 1e5) }, uStoneK: { value: new THREE.Vector4(0.9, 1.5, 0.8, 1.2) },
    uSnow: { value: 330 }, uPat: PAT, uDipOff: { value: ORIGIN.x * 0.035 - ORIGIN.z * 0.02 },
    tCloudDFG: { value: cloudDFGTexture(Uint16Array.from(DFG_SRC.slice(DFG_SRC.indexOf('DATA')).match(/0x[0-9a-f]{4}/gi).slice(0, 512), Number)) },
  };
  const onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, REFLECT);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aPatch;
uniform highp sampler2D tHeight;
uniform highp sampler2DArray tFarHeight;
uniform vec2 uMorph[${LEVELS}];
uniform vec2 uCamXZ;
uniform vec4 uMap, uFar;
varying vec3 vWPos;
varying vec3 vFarN;
varying vec3 vFarLand;   // the vista's lushness, forest floor, rock kind
float tHgtNear(vec2 xz) {
  ivec2 g = ivec2(round((xz + uMap.x) / uMap.y));
  g = clamp(g, ivec2(0), ivec2(int(uMap.z) - 1));
  return texelFetch(tHeight, ivec2(g.y, g.x), 0).r;
}
vec4 tFar4(vec2 xz) {
  vec2 f = clamp((xz + uFar.x) / uFar.y, vec2(0.0), vec2(uFar.z - 1.001));
  ivec2 i = ivec2(floor(f)); vec2 t = f - vec2(i);
  vec4 a = texelFetch(tFarHeight, ivec3(i.y, i.x, 0), 0), b = texelFetch(tFarHeight, ivec3(i.y, i.x + 1, 0), 0);
  vec4 c = texelFetch(tFarHeight, ivec3(i.y + 1, i.x, 0), 0), d = texelFetch(tFarHeight, ivec3(i.y + 1, i.x + 1, 0), 0);
  return mix(mix(a, b, t.x), mix(c, d, t.x), t.y);
}
float tHgtFar(vec2 xz) { return tFar4(xz).r; }
float tHgt(vec2 xz) { return max(abs(xz.x), abs(xz.y)) <= uMap.x + 0.01 ? tHgtNear(xz) : tHgtFar(xz); }`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', `
vec2 gIdx = position.xz;
float stp = aPatch.z;
vec2 wxz = aPatch.xy + gIdx * stp;
vec2 mm = uMorph[int(aPatch.w)];
float morphK = clamp((distance(wxz, uCamXZ) - mm.x) * mm.y, 0.0, 1.0);
vec2 frac2 = fract(gIdx * 0.5) * 2.0;
vec2 txz = aPatch.xy + (gIdx - frac2) * stp;
float h0 = tHgt(wxz);
float h1 = (frac2.x + frac2.y) > 0.0 ? tHgt(txz) : h0;
vec3 transformed = vec3(mix(wxz, txz, morphK), mix(h0, h1, morphK)).xzy;
vWPos = transformed;
// the vista's normal, per vertex (its heights are a 16 m grid; per pixel it cost four float fetches)
vFarN = vec3(0.0, 1.0, 0.0);
vFarLand = vec3(0.5, 0.0, 0.0);
if (max(abs(transformed.x), abs(transformed.z)) > uMap.x - 48.0) {
  float e = uFar.y;
  vec2 q = transformed.xz;
  vFarN = vec3(tHgtFar(q - vec2(e, 0.0)) - tHgtFar(q + vec2(e, 0.0)), 2.0 * e, tHgtFar(q - vec2(0.0, e)) - tHgtFar(q + vec2(0.0, e)));
  vFarLand = tFar4(q).gba;
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_fragment_begin>', lightsFragmentBeginDFG())
      .replace('#include <common>', `#include <common>
${CLOUD_DFG_GLSL}
precision highp sampler2DArray;
uniform highp sampler2DArray tFarHeight;
#define SKYLINE_TEX tFarHeight   // the far shadow is its second layer (render/skyline.js)
uniform sampler2D tNrm, tSplat, tNoise, uTrack;
uniform highp sampler2DArray tGround;   // layer 0: the ground data, 1: the land data
uniform sampler2DArray tAlb, tLNrm;
uniform vec4 uMap, uFar;
uniform float uTile[${LAYER_COUNT}];
uniform vec2 uEdge;   // the edges between layers: height-blend width, how far they wander (setGround)
uniform vec3 uRockLines;   // the rock's lines, 0..1: the slabs' wavy joints and their fine cracks from above, the beds down gentler slopes (setRockLines)
uniform vec3 uAvg[${LAYER_COUNT}];   // each layer's average colour
uniform float uDetail, uWet, uTrackSize, uSnow, uDipOff;
uniform vec2 uTrackOrigin, uPat;
uniform vec2 uStoneR;   // the 3D stones' radii (debris.js): small, big; painted stones beyond them
uniform vec4 uStoneK;   // the level's stone densities (debris.js LEVELS): scree, foot of rock, gravel, wet gravel
varying vec3 vWPos;
varying vec3 vFarN;
varying vec3 vFarLand;
float gRough; float gAO; float gCav; vec3 gN; float gWet; float gPud = 0.0; float gPomSh = 1.0; float gPomAO = 1.0;
// puddles and wet ground mirror last frame's picture (render/reflect.js; SSR: reflections on). Only without the lamps'
// cookies: with them the ground is at the 16 textures a material may read
#if defined(SSR) && NUM_SPOT_LIGHT_MAPS == 0
#define SSR_STEPS 20
${SSR_GLSL}
#endif
vec2 gDx, gDy;   // screen derivatives of the world xz (taken in uniform control flow)
vec3 gDpx, gDpy;
float gVar;      // anti-tiling: a low-frequency noise that picks each region's tile offset
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
const vec2 SUN_SIDE = vec2(0.41, -0.91);   // the midday sun's side (south), xz
// one layer, planar (xz). Each region of the ground reads the tile at its own offset; where the noise steps to the
// next offset the two are blended, favouring the higher texel (after Inigo Quilez, "texture repetition")
void layerAt(float l, vec2 xz, bool two, out vec4 alb, out vec4 nrm) {
  float t = uTile[int(l)];
  vec2 uv = xz * t, dx = gDx * t, dy = gDy * t;
  float k = gVar * 7.0, i = floor(k), f = fract(k);
  float b = uDetail > 0.5 ? smoothstep(0.3, 0.7, f) : 0.0;
  vec2 oa = uDetail > 0.5 ? sin(vec2(3.0, 7.0) * i) : vec2(0.0), ob = sin(vec2(3.0, 7.0) * (i + 1.0));
  if (!two) { if (b > 0.5) oa = ob; b = 0.0; }
  if (b < 0.999) { alb = textureGrad(tAlb, vec3(uv + oa, l), dx, dy); nrm = textureGrad(tLNrm, vec3(uv + oa, l), dx, dy); }
  if (b > 0.001) {
    vec4 a2 = textureGrad(tAlb, vec3(uv + ob, l), dx, dy), n2 = textureGrad(tLNrm, vec3(uv + ob, l), dx, dy);
    if (b >= 0.999) { alb = a2; nrm = n2; }
    else {
      b = clamp(b + (a2.a - alb.a) * b * (1.0 - b) * 3.0, 0.0, 1.0);
      alb = mix(alb, a2, b); nrm = mix(nrm, n2, b);
    }
  }
}
// parallax occlusion out to past the truck in the chase view: the dominant layer's height (its alpha, top 1) as
// relief round the surface, depth m from its tops to its pits with POM_RISE of that above the ground the wheels
// stand on (all below, the tyres floated over the pits), marched along the view ray V (POM_STEPS; the shadow
// POM_SHADOW). Returns the xz where the ray meets it; hitD its depth (0 top .. 1).
// The relief sinks along the ground's normal n, not straight down: on a steep slope seen from below, straight down
// stretched each stone into a long streak
// The relief's depth (0 top .. 1) at xz: the tile's two copies blended as layerAt blends them (b), so it runs on
// without a seam where one region's copy gives way to the next
vec4 gPomO; float gPomB;   // the two copies' offsets (xy, zw) and the blend
float gPomLod;             // the mip the march reads: one, filtered plainly (with the photos' anisotropic filter each of
                           // its steps cost several lookups, 2-4 ms a frame on an M1 Pro)
#define POM_RISE 0.4
// a layer's relief from tops to pits (m): a photo stretched over the ground (setGround) is deeper by as much, so a
// share of the width of its tile (grass, dirt, -, mud, sand and scree, forest, soil)
const float RELIEF[7] = float[7]( 0.008, 0.011, 0.0, 0.025, 0.015, 0.03, 0.012 );
float reliefOf(float l) { int i = int(l + 0.5); return clamp(RELIEF[i] / uTile[i], 0.035, 0.12); }
float pomH(float l, float t, vec2 xz) {
  vec2 uv = xz * t;
  float a = gPomB < 0.999 ? textureLod(tAlb, vec3(uv + gPomO.xy, l), gPomLod).a : 0.0;
  if (gPomB > 0.001) a = mix(a, textureLod(tAlb, vec3(uv + gPomO.zw, l), gPomLod).a, gPomB);
  return 1.0 - a;
}
vec2 pomAt(float l, vec2 xz, vec3 V, vec3 n, float depth, float dist, out float hitD) {
  float t = uTile[int(l)];
  gPomLod = floor(max(log2(t * float(textureSize(tAlb, 0).x) * sqrt(length(gDx) * length(gDy))), 0.0) + 0.5);
  float k = gVar * 7.0, i = floor(k);
  gPomO = uDetail > 0.5 ? vec4(sin(vec2(3.0, 7.0) * i), sin(vec2(3.0, 7.0) * (i + 1.0))) : vec4(0.0);
  gPomB = uDetail > 0.5 ? smoothstep(0.3, 0.7, fract(k)) : 0.0;
  vec2 whole = V.xz / max(-dot(V, n), 0.33) * depth;
  // up to twice the steps where the view runs along the ground (the stones' sides came out in little stairs there),
  // fewer further off, where a step is a pixel or less
  float steps = ceil(float(POM_STEPS) * mix(mix(2.0, 1.0, smoothstep(0.15, 0.55, -dot(V, n))), 0.75, smoothstep(5.0, 16.0, dist)));
  vec2 top = xz - whole * POM_RISE;   // where the ray passes the tops
  float lo = 0.0, gLo = pomH(l, t, top), hi = 1.0, gHi = -1e-3;   // g: how far above the relief the ray still is
  hitD = 0.0;
  if (gLo <= 0.0) return top;
  for (int s = 1; s <= 2 * POM_STEPS; s++) {
    float d = min(float(s) / steps, 1.0), g = pomH(l, t, top + whole * d) - d;
    if (g <= 0.0 || d >= 1.0) { hi = d; gHi = min(g, -1e-4); break; }
    lo = d; gLo = g;
  }
  // The ray crossed the relief in that last step: closed in on by the secant, halving the weight of the end that
  // stays (Illinois: as sure as halving the step, in half the lookups). One straight interpolation across the whole
  // step cut the stones' steep sides into terraces, one per step: striped stones
  for (int s = 0; s < POM_REFINE; s++) {
    float d = mix(lo, hi, gLo / (gLo - gHi)), g = pomH(l, t, top + whole * d) - d;
    if (g > 0.0) { lo = d; gLo = g; gHi *= 0.5; } else { hi = d; gHi = min(g, -1e-4); gLo *= 0.5; }
  }
  hitD = mix(lo, hi, gLo / (gLo - gHi));
  return top + whole * hitD;
}
// the relief's own shadow at the hit: does it rise above the ray towards the sun (Lw, world)?
float pomShadow(float l, vec2 xz, float hitD, vec3 Lw, vec3 n, float depth) {
  float ln = dot(Lw, n);
  if (ln < 0.05 || hitD <= 0.0) return 1.0;
  float t = uTile[int(l)];
  vec2 dir = Lw.xz / max(ln, 0.2) * depth;
  float sh = 0.0;
  for (int s = 1; s <= POM_SHADOW; s++) {
    float f = float(s) / float(POM_SHADOW) * hitD;
    float dS = pomH(l, t, xz + dir * f);
    sh = max(sh, (hitD - f - dS) * 6.0);
  }
  return 1.0 - clamp(sh, 0.0, 1.0) * 0.85;
}
// tangent-space detail normal (xy in [-1, 1]) on a base normal, planar xz projection (whiteout blend)
vec3 onPlanar(vec2 tn, vec3 n0) {
  float tz = sqrt(max(1.0 - dot(tn, tn), 0.0));
  return normalize(vec3(tn.x + n0.x, tz * n0.y, tn.y + n0.z));
}
// triplanar layer: albedo (rgba), material (rough, cavity in b, a) and the world normal on n0. Projections are
// mirrored on the negative side so the lighting reads the same way round on every face (Ben Golus' whiteout blend)
void triAt(float l, float t, vec3 p, vec3 n0, vec3 w, float nk, out vec4 alb, out vec4 mat, out vec3 nW) {
  vec3 sg = vec3(n0.x < 0.0 ? -1.0 : 1.0, n0.y < 0.0 ? -1.0 : 1.0, n0.z < 0.0 ? -1.0 : 1.0);
  alb = vec4(0.0); mat = vec4(0.0); vec3 acc = vec3(0.0); float ws = 0.0;
  if (w.x > 0.03) {
    vec2 uv = vec2(p.z * sg.x, p.y) * t, dx = vec2(gDpx.z * sg.x, gDpx.y) * t, dy = vec2(gDpy.z * sg.x, gDpy.y) * t;
    vec4 a = textureGrad(tAlb, vec3(uv, l), dx, dy), m = textureGrad(tLNrm, vec3(uv, l), dx, dy);
    vec2 tn = (m.xy * 2.0 - 1.0) * nk; tn.x *= sg.x;
    float tz = sqrt(max(1.0 - dot(tn, tn), 0.0));
    acc += vec3(tz * n0.x, tn.y + n0.y, tn.x + n0.z) * w.x; alb += a * w.x; mat += m * w.x; ws += w.x;
  }
  if (w.y > 0.03) {
    vec2 uv = vec2(p.x * sg.y, p.z) * t, dx = vec2(gDpx.x * sg.y, gDpx.z) * t, dy = vec2(gDpy.x * sg.y, gDpy.z) * t;
    vec4 a = textureGrad(tAlb, vec3(uv, l), dx, dy), m = textureGrad(tLNrm, vec3(uv, l), dx, dy);
    vec2 tn = (m.xy * 2.0 - 1.0) * nk; tn.x *= sg.y;
    float tz = sqrt(max(1.0 - dot(tn, tn), 0.0));
    acc += vec3(tn.x + n0.x, tz * n0.y, tn.y + n0.z) * w.y; alb += a * w.y; mat += m * w.y; ws += w.y;
  }
  if (w.z > 0.03) {
    vec2 uv = vec2(-p.x * sg.z, p.y) * t, dx = vec2(-gDpx.x * sg.z, gDpx.y) * t, dy = vec2(-gDpy.x * sg.z, gDpy.y) * t;
    vec4 a = textureGrad(tAlb, vec3(uv, l), dx, dy), m = textureGrad(tLNrm, vec3(uv, l), dx, dy);
    vec2 tn = (m.xy * 2.0 - 1.0) * nk; tn.x *= -sg.z;
    float tz = sqrt(max(1.0 - dot(tn, tn), 0.0));
    acc += vec3(tn.x + n0.x, tn.y + n0.y, tz * n0.z) * w.z; alb += a * w.z; mat += m * w.z; ws += w.z;
  }
  alb /= ws; mat /= ws; nW = normalize(acc);
}
// the colour of a ground layer by the land (a multiplier on its texture), worked out only for the layers drawn:
// - the meadow: golden on dry ridges and sunny slopes, deep green down the drainage lines, in hollows and by water,
//   with patches of clover (blue-green) and of thin, sun-bleached grass
// - soils: warmer or greyer by region, darker where damp; scree takes the colour of the rock above it
// - forest floor: mossy where damp; under broadleaves a warmer litter
vec3 rockTone(float k, float t);
vec3 tintOf(float l, float lush, vec4 nzP, float mac2, float kind, float kScree, float litter) {
  if (l < 0.5) {
    vec3 g = lush < 0.5 ? mix(vec3(0.27, 0.22, 0.075), vec3(0.13, 0.2, 0.05), lush * 2.0) : mix(vec3(0.13, 0.2, 0.05), vec3(0.055, 0.13, 0.035), lush * 2.0 - 1.0);
    g = mix(g, vec3(0.065, 0.15, 0.075), smoothstep(0.62, 0.72, nzP.r) * 0.55);
    g = mix(g, vec3(0.3, 0.26, 0.12), smoothstep(0.64, 0.76, nzP.g) * smoothstep(0.55, 0.25, lush) * 0.7);
    return g / vec3(0.13, 0.2, 0.05);
  }
  if (l < 3.5 || l > 5.5) return mix(vec3(1.08, 0.98, 0.88), vec3(0.9, 0.95, 1.02), mac2) * (1.08 - 0.22 * lush) * (l > 2.5 && l < 3.5 ? 0.95 : 1.0);
  if (l < 4.5) return mix(vec3(1.0), rockTone(kind, 0.55) / max(uAvg[4], vec3(0.02)), kScree * 0.75);
  return mix(vec3(1.0), vec3(0.75, 0.95, 0.6), smoothstep(0.55, 0.85, lush + (nzP.b - 0.5) * 0.5) * 0.6)
    * mix(vec3(1.0), vec3(1.15, 0.98, 0.78), step(0.25, litter));
}
// ---- rock. Kinds (k: 0 limestone, 1/3 granite, 2/3 sandstone, 1 slate) differ in colour, bedding and weathering.
// light and dark tones of each kind (linear)
// (weights of the four kinds: hat functions, so the blends are branch-free matrix products)
vec4 kindW(float k) { return max(1.0 - abs(vec4(clamp(k, 0.0, 1.0) * 3.0) - vec4(0.0, 1.0, 2.0, 3.0)), 0.0); }
const mat4x3 ROCK_L = mat4x3(0.36, 0.34, 0.29, 0.34, 0.31, 0.28, 0.42, 0.26, 0.14, 0.28, 0.27, 0.23);
const mat4x3 ROCK_D = mat4x3(0.17, 0.16, 0.14, 0.16, 0.145, 0.13, 0.22, 0.11, 0.055, 0.13, 0.125, 0.105);
vec3 rockTone(float k, float t) { vec4 w = kindW(k); return mix(ROCK_D * w, ROCK_L * w, t); }
// bedding by kind: band height (m), relief of the ledges, tone contrast between beds, joint spacing (m)
const mat4 BEDS = mat4(2.2, 0.55, 0.45, 2.60560, 4.5, 0.25, 0.25, 3.48299, 0.9, 0.9, 0.75, 1.79649, 0.55, 0.5, 0.35, 0.90062);
vec4 bedOf(float k) { return BEDS * kindW(k); }
// the rock's structure (textures.js layers 8, 9), triplanar: on the faces the rows of blocks follow the beds (v: the
// bedding coordinate sY, 8 beds to the tile; u along the face, 6 joint spacings jw to the tile). From above the slabs
// (12 m tile) only as far as uRockLines gives (x: their wavy joints, tilts and tones; y: their fine cracks alone): by
// default none, the joints wound about like snakes and the cracks drew a net of polygons (the player wanted them
// gone); the photos give that rock its grain. alb: tone, joint, streak, height; mat: normal xy, roughness, cavity;
// nW: the normal on n0
void structAt(vec3 p, vec3 n0, vec3 w, float sY, vec2 sYd, float jw, float nk, out vec4 alb, out vec4 mat, out vec3 nW) {
  vec3 sg = vec3(n0.x < 0.0 ? -1.0 : 1.0, n0.y < 0.0 ? -1.0 : 1.0, n0.z < 0.0 ? -1.0 : 1.0);
  alb = vec4(0.0); mat = vec4(0.0); vec3 acc = vec3(0.0); float ws = 0.0;
  float su = 1.0 / (jw * 6.0);
  if (w.x > 0.03) {
    vec2 uv = vec2(p.z * sg.x * su, sY * 0.125), dx = vec2(gDpx.z * sg.x * su, sYd.x * 0.125), dy = vec2(gDpy.z * sg.x * su, sYd.y * 0.125);
    vec4 a = textureGrad(tAlb, vec3(uv, ${LAYER.blocks}.0), dx, dy), m = textureGrad(tLNrm, vec3(uv, ${LAYER.blocks}.0), dx, dy);
    vec2 tn = (m.xy * 2.0 - 1.0) * nk; tn.x *= sg.x;
    float tz = sqrt(max(1.0 - dot(tn, tn), 0.0));
    acc += vec3(tz * n0.x, tn.y + n0.y, tn.x + n0.z) * w.x; alb += a * w.x; mat += m * w.x; ws += w.x;
  }
  if (w.y > 0.03) {
    vec4 a = vec4(0.5, 0.0, 0.0, 0.5), m = vec4(0.5, 0.5, 0.8, 1.0); vec3 nT = n0;
    if (uRockLines.x + uRockLines.y > 0.01) {
      vec2 uv = vec2(p.x * sg.y, p.z) / ${ppf(12)}, dx = vec2(gDpx.x * sg.y, gDpx.z) / ${ppf(12)}, dy = vec2(gDpy.x * sg.y, gDpy.z) / ${ppf(12)};
      vec4 sa = textureGrad(tAlb, vec3(uv, ${LAYER.slabs}.0), dx, dy), sm = textureGrad(tLNrm, vec3(uv, ${LAYER.slabs}.0), dx, dy);
      vec2 tn = (sm.xy * 2.0 - 1.0) * nk; tn.x *= sg.y;
      float tz = sqrt(max(1.0 - dot(tn, tn), 0.0));
      float ck = sa.b * uRockLines.y;
      a = mix(vec4(0.5, ck, 0.0, 0.5 - ck * 0.3), sa, uRockLines.x);
      m = mix(vec4(0.5, 0.5, 0.8, 1.0 - ck * 0.5), sm, uRockLines.x);
      nT = normalize(mix(n0, vec3(tn.x + n0.x, tz * n0.y, tn.y + n0.z), uRockLines.x));
    }
    acc += nT * w.y; alb += a * w.y; mat += m * w.y; ws += w.y;
  }
  if (w.z > 0.03) {
    vec2 uv = vec2(-p.x * sg.z * su, sY * 0.125), dx = vec2(-gDpx.x * sg.z * su, sYd.x * 0.125), dy = vec2(-gDpy.x * sg.z * su, sYd.y * 0.125);
    vec4 a = textureGrad(tAlb, vec3(uv, ${LAYER.blocks}.0), dx, dy), m = textureGrad(tLNrm, vec3(uv, ${LAYER.blocks}.0), dx, dy);
    vec2 tn = (m.xy * 2.0 - 1.0) * nk; tn.x *= -sg.z;
    float tz = sqrt(max(1.0 - dot(tn, tn), 0.0));
    acc += vec3(tn.x + n0.x, tn.y + n0.y, tz * n0.z) * w.z; alb += a * w.z; mat += m * w.z; ws += w.z;
  }
  alb /= ws; mat /= ws; nW = normalize(acc);
}
// rock at p on the heightfield normal n0: colour, normal, height (for blending), cavity, roughness, moss.
// sY: the bedding coordinate (height / bed height, warped), sYd its screen derivatives, sF its filter width (all taken
// in uniform flow)
void rockAt(vec3 p, vec3 n0, float dist, float nk, float kind, float lush, float sY, vec2 sYd, float sF, float sY2,
            out vec3 col, out vec3 nW, out float h, out float cav, out float rough, out float moss) {
  vec4 bed = bedOf(kind);
  vec3 w = pow(abs(n0), vec3(8.0)); w /= w.x + w.y + w.z;
  // weathering: large blotches of lighter and darker rock (Ultra: the 30 m cliff photo, its shapes and colour too)
  // (the photo at half strength: at full it took over the rock's own colour and beds)
  vec4 blot = textureGrad(tNoise, (p.xz + p.y * 0.7) / ${ppf(19)}, gDx / ${ppf(19)}, gDy / ${ppf(19)});
  #ifdef GROUND_ULTRA
  vec4 ma, mm; vec3 cN;
  triAt(${LAYER.cliff}.0, uTile[${LAYER.cliff}], p, n0, w, nk, ma, mm, cN);
  float photo = mix(1.0, clamp(lum(ma.rgb) / lum(uAvg[${LAYER.cliff}]), 0.25, 2.5), 0.5) * (0.82 + 0.36 * blot.g);
  cN = normalize(mix(n0, cN, 0.5)); mm.a = mix(1.0, mm.a, 0.5); ma.a = mix(blot.a, ma.a, 0.5);
  #else
  vec4 ma = blot, mm = vec4(0.5, 0.5, 0.85, 1.0);
  float photo = 0.65 + 0.7 * ma.g;
  vec3 cN = n0;
  #endif
  // the structure: blocks and joints on the faces. The beds (the rows of blocks, their ledges and tones) only on
  // near-vertical faces: they follow the height, so on rounder rock they wound about like the contour lines of a map
  // (uRockLines.z brings them back down gentler slopes, as far as everywhere)
  float steep = smoothstep(0.92, 0.6, n0.y), face = smoothstep(mix(0.6, 1.2, uRockLines.z), mix(0.35, 0.9, uRockLines.z), n0.y);
  vec3 wS = w * vec3(face, 1.0, face) + vec3(0.0, 1e-3, 0.0); wS /= wS.x + wS.y + wS.z;
  vec4 sa, sm;
  structAt(p, cN, wS, sY, sYd, bed.w, nk, sa, sm, nW);
  vec3 hn = normalize(vec3(n0.x, 0.0, n0.z) + vec3(1e-4, 0.0, 0.0));
  // beds: each one with its own tone and hardness; the harder ones stand out, so where the next bed juts out further
  // the face turns down under it (in shade), where it steps back the bed's top is a ledge (lit, mossy)
  float far = smoothstep(0.3, 0.7, sF);
  float bi = floor(sY), bf = fract(sY);
  float hb = hash11(bi), hN = hash11(bi + 1.0);
  float tone = mix(0.5, hb, bed.z * (1.0 - far) * face) * 0.6 + mix(0.5, hash11(floor(sY2) * 3.1 + 7.0), face) * 0.4;
  float tb = smoothstep(0.8, 1.0, bf), bell = 4.0 * tb * (1.0 - tb);
  float dr = (hN - hb) * bed.y;
  // (an overhang only where the rock is near upright: a slope of 30-40 degrees cannot hang over, and drawn there the
  // shade under each bed ran along the hillsides as black snakes, over the moss too)
  float sheer = smoothstep(0.66, 0.4, n0.y);
  float ledge = max(-dr, 0.0) * bell * 2.5 * face * mix(0.35, 1.0, sheer), under = max(dr, 0.0) * bell * 2.5 * face * sheer;
  nW = normalize(nW + vec3(0.0, 1.0, 0.0) * ((hb - 0.5) * 0.5 * bed.y + ledge * 1.6 - under * 1.6) * face * (1.0 - far) * nk);
  float sand = smoothstep(0.45, 0.67, kind) * smoothstep(0.9, 0.7, kind);
  col = rockTone(kind, clamp(tone + (sa.r - 0.5) * 0.35, 0.0, 1.0)) * mix(1.0, photo, 0.5 - 0.25 * sand);
  // sandstone beds run from cream to ochre to rust
  col = mix(col, vec3(0.4, 0.33, 0.22) * (0.85 + 0.3 * hash11(bi * 2.3)), sand * step(0.68, hash11(bi + 17.0)) * (1.0 - far) * face * 0.8);
  col *= (1.0 - 0.6 * sa.g) * (1.0 - 0.35 * under);
  // streaks: dark (limestone, granite, slate) or rusty (sandstone), from the lip of each ledge down the bed below
  vec3 stain = mix(vec3(0.42, 0.42, 0.44), vec3(0.8, 0.5, 0.3), sand);
  col = mix(col, col * stain, sa.b * steep * 0.85);
  // lichen: colonies of spots, pale grey-green on limestone and granite, with orange and yellow on the sunny side
  vec4 lh = textureGrad(tNoise, p.xz / ${ppf(2.3)} + p.y * 0.31, gDx / ${ppf(2.3)}, gDy / ${ppf(2.3)});
  float lich = smoothstep(0.5, 0.62, lh.r * 0.55 + lh.a * 0.45) * mix(1.0, 0.5, far);
  float sunSide = clamp(dot(hn.xz, SUN_SIDE), 0.0, 1.0);
  vec3 lc = mix(vec3(0.4, 0.42, 0.36), vec3(0.3, 0.31, 0.16), smoothstep(0.45, 0.6, lh.g));
  lc = mix(lc, vec3(0.45, 0.22, 0.06), smoothstep(0.62, 0.7, lh.b) * (0.3 + 0.7 * sunSide) * step(0.2, kind));
  float lichK = kind < 0.333 ? mix(0.55, 0.85, kind * 3.0) : mix(0.85, 0.15, clamp((kind - 0.333) * 3.0, 0.0, 1.0));
  col = mix(col, lc, lich * lichK * (1.0 - sa.g) * (1.0 - smoothstep(0.75, 0.95, nW.y) * 0.5));
  h = clamp(sa.a * 0.7 + ma.a * 0.3 + ledge * 0.3, 0.0, 1.0);
  cav = mm.a * sm.a * (1.0 - 0.5 * under);
  #ifdef GROUND_ULTRA
  rough = mix(mix(mm.b, sm.b, 0.5), 0.92, 0.4);
  #else
  rough = mix(sm.b, 0.92, 0.5);
  #endif
  float cav0 = cav;
  // close up, the rock-face photo's grain and cracks (~0.2-0.5 ms where there is rock near; the 30 m cliff photo under
  // it cost three times that for colour blotches the land already gives)
  float det = uDetail > 0.5 ? 1.0 - smoothstep(20.0, 50.0, dist) : 0.0;
  if (det > 0.0) {
    vec4 da, dm; vec3 dn;
    triAt(${LAYER.rock}.0, uTile[${LAYER.rock}], p, nW, w, nk, da, dm, dn);
    col *= mix(1.0, clamp(lum(da.rgb) / lum(uAvg[${LAYER.rock}]), 0.4, 1.8), det * 0.7);
    nW = normalize(mix(nW, dn, det * 0.6));
    h = mix(h, h * 0.5 + da.a * 0.5, det); cav = mix(cav, cav * dm.a, det);
  }
  // moss: where it stays damp: ledges and flat tops, the shady side, crevices, damp ground (lushness), rain. Bright
  // green patches (the player preferred them to darker cushions and lichen on the sunny tops). undergrowth.js grows
  // the rock grass in it from the same terms.
  float north = clamp(-dot(hn.xz, SUN_SIDE), 0.0, 1.0) * steep;
  vec4 mn = textureGrad(tNoise, p.xz / ${ppf(5.3)} + p.y * 0.07, gDx / ${ppf(5.3)}, gDy / ${ppf(5.3)});
  float drive = lush * 0.55 + north * 0.35 + ledge * 1.2 + smoothstep(0.55, 0.85, nW.y) * 0.45 + (1.0 - cav0) * 0.25 + sa.g * 0.3 + uWet * 0.2
    + smoothstep(0.75, 1.0, kind) * 0.25 - 0.62;
  moss = smoothstep(0.0, 0.18, drive + (mn.r - 0.5) * 0.5 + (blot.a - 0.5) * 0.3);
  // on a face it only holds in cushions, rock between them (it followed every joint and ledge to its end: bands of
  // dark paint along the cuttings)
  moss *= mix(1.0, smoothstep(0.48, 0.64, mn.b * 0.5 + lh.g * 0.3 + lh.a * 0.2), smoothstep(0.95, 0.78, n0.y));
  vec3 mossCol = mix(vec3(0.08, 0.13, 0.035), vec3(0.13, 0.17, 0.035), mn.g) * (1.0 + 0.3 * uWet);   // (darker, a mossy ledge in shade read as a band of black paint)
  col = mix(col, mossCol, moss);
  rough = mix(rough, 0.97, moss);
  nW = normalize(mix(nW, n0, moss * 0.6));
  cav = mix(cav, 1.0, moss * 0.6);   // (and fills the cracks)
}
// ---- painted stones: beyond the 3D ones (debris.js) the same stones, painted on the ground
vec4 hash42(vec2 p) { vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
// stones per m² and the share of big ones from the ground data, as debris.js stoneDensity (keep the two in step);
// rutQ: how much of a rut it is (none painted there)
float stoneDensOf(vec4 nt, vec4 sp, vec4 gd, vec4 ld, out float big, out float rutQ) {
  float td = nt.a * 6.0, trail = sp.r;
  float verge = smoothstep(1.05, 1.5, td) * (1.0 - smoothstep(2.4, 3.2, td));
  float crown = trail * (1.0 - smoothstep(0.3, 0.45, td));
  float d = verge * 2.6 + crown * 1.4 + trail * 0.2 + ld.g * uStoneK.x + sp.b * (1.0 - sp.b) * uStoneK.y + sp.a * uStoneK.z + gd.b * sp.a * uStoneK.w;
  d *= (1.0 - sp.g) * (1.0 - 0.6 * gd.a * (1.0 - trail) * (1.0 - verge));
  big = min(0.6, 0.015 + ld.g * 0.2 + sp.b * 0.08 + (crown + verge) * 0.16);
  rutQ = trail * exp(-pow((td - 0.8) / 0.3, 2.0));
  return d;
}
float stoneDens(vec2 q, out float big, out float rutQ) {
  vec2 uvN = ((q + uMap.x) / uMap.y + 0.5) / uMap.z, uvD = (q + uMap.x + 0.5) / (uMap.w + 1.0);
  return stoneDensOf(textureLod(tNrm, uvN, 0.0), textureLod(tSplat, uvN, 0.0), textureLod(tGround, vec3(uvD, 0.0), 0.0), textureLod(tGround, vec3(uvD, 1.0), 0.0), big, rutQ);
}
// one size class on a grid of cs m cells: at most one stone a cell, inside it with room for its shadow (the odds from
// the ground data at the cell's centre, so a stone is never cut by a change in the data). cls 0: the small ones
// (radius rr), 1: the big ones; fade: how much of it shows. Accumulates the stone's coverage, normal and colour, the
// contact shade round it (cav) and the sun's shadow (sh)
void stoneCell(vec2 xz, float cs, vec2 rr, float cls, float fade, vec3 n0, float kind, vec3 sunW,
               inout float cov, inout vec3 sn, inout vec3 scol, inout float cav, inout float sh) {
  // xz: the pattern position (origin.js); the hash reads the cell modulo the pattern period, the ground data the
  // local position
  vec2 cell = floor(xz / cs), cc = (cell + 0.5) * cs, hc = mod(cell, ${PAT_PERIOD}.0 / cs);
  vec4 h = hash42(hc + cls * 71.3);
  float big, rq;
  float d = stoneDens(cc - uPat, big, rq);
  if (h.x >= d * (cls > 0.5 ? big : 1.0 - big) * (1.0 - rq) * cs * cs) return;
  vec4 h2 = hash42(hc * 1.7 + cls * 13.1 + 5.0);
  float r = mix(rr.x, rr.y, h.y * h.y);
  vec2 o = cc + (h.zw - 0.5) * (cs - 3.4 * r);
  vec2 ax = vec2(cos(h2.x * 6.2832), sin(h2.x * 6.2832));
  float asp = 0.65 + 0.35 * h2.y;
  vec2 dv = xz - o;
  float e = length(vec2(dot(dv, ax), dot(dv, vec2(-ax.y, ax.x)) / asp)) / r;
  // the edge softened by the pixel's footprint across it (the ground far away is squeezed in one direction only)
  vec2 gr = dv / max(dot(dv, dv), 1e-6) * e;
  float aa = abs(dot(gr, gDx)) + abs(dot(gr, gDy)) + 0.04;
  float k = (1.0 - smoothstep(1.0 - aa, 1.0 + aa, e)) * fade;
  // a low, flat-topped stone: the normal leans out only near the edge (a rounder dome showed its far, unlit half and
  // read darker than the 3D stones)
  vec3 n = normalize(n0 * 2.4 * sqrt(max(1.0 - e * e, 0.03)) + vec3(dv.x, 0.0, dv.y) / r * 0.8);
  // the rock's colour with a little dust (as debris.js), each stone its own
  vec3 col = mix(rockTone(kind, 0.1 + 0.6 * h2.z), vec3(0.24, 0.16, 0.1), 0.14 + 0.18 * h2.w) * (0.75 + 0.3 * fract(h2.z * 7.31)) * vec3(1.0, 1.01, 0.95);
  scol = mix(scol, col, k); sn = normalize(mix(sn, n, k)); cov = max(cov, k);
  // a narrow contact shade and its shadow, only while the stone is a few pixels across: smaller, the stone fades into
  // its edge's softening but a hard shade and shadow stayed, dark pits where the stones had gone
  float res = 1.0 - smoothstep(0.12, 0.35, aa);
  cav *= 1.0 - 0.25 * smoothstep(1.35, 1.0, e) * (1.0 - k) * fade * res;
  // its shadow on the ground, away from the sun (a stone about half as high as it is wide)
  vec2 so = o - sunW.xz / max(sunW.y, 0.35) * 0.45 * r;
  vec2 ds = xz - so;
  float es = length(vec2(dot(ds, ax), dot(ds, vec2(-ax.y, ax.x)) / asp)) / r;
  sh *= 1.0 - 0.6 * (1.0 - smoothstep(1.0 - aa, 1.0 + aa, es)) * (1.0 - k) * fade * res * step(0.05, sunW.y);
}`)
      .replace('#include <map_fragment>', `
{
  // p: the pattern position (local + uPat, origin.js): every texture tile and noise tied to the ground reads it;
  // pL: the local position (the window's data maps, distances)
  vec3 pL = vWPos, p = vWPos + vec3(uPat.x, 0.0, uPat.y);
  gDpx = dFdx(pL); gDpy = dFdy(pL);
  gDx = gDpx.xz; gDy = gDpy.xz;
  float dist = length(pL - cameraPosition);
  bool inMap = max(abs(pL.x), abs(pL.z)) < uMap.x;
  // heightfield normal + sky visibility + trail distance, surface splat, ground and land data (sampled
  // unconditionally: mip selection needs uniform flow)
  vec2 uvN = ((pL.xz + uMap.x) / uMap.y + 0.5) / uMap.z;
  vec4 nt = texture2D(tNrm, uvN);
  vec4 sp = texture2D(tSplat, uvN);
  vec2 uvD = (pL.xz + uMap.x + 0.5) / (uMap.w + 1.0);
  vec4 gd = texture(tGround, vec3(uvD, 0.0));
  vec4 ld = texture(tGround, vec3(uvD, 1.0));
  vec4 nz0 = texture2D(tNoise, p.xz / ${ppf(23)});
  vec4 nzP = texture2D(tNoise, p.xz / ${ppf(53)} + 0.61);
  // macro variation (large scale) to break everything up; wq warps the rock beds
  vec4 m4 = texture2D(tNoise, p.xz / ${ppf(300)});
  float mac = m4.r;
  vec2 wq = m4.gb;
  float mac2 = texture2D(tNoise, p.xz / ${ppf(97)} + 0.3).g;
  vec3 nG = vec3(nt.r * 2.0 - 1.0, 0.0, nt.g * 2.0 - 1.0);   // (outside the window: its edge's, the textures clamp)
  nG.y = sqrt(max(0.0, 1.0 - nG.x * nG.x - nG.z * nG.z));
  float vistaK = inMap ? 0.0 : 1.0;   // how far the vista's own land has taken over
  if (!inMap) {
    #ifndef FAR_LAND
    // A map of one window (Classic): the vista goes on from the land at the edge and takes over over some tens of
    // metres, raggedly; from the first metre it was a straight line of other colours round the map, seen from the rim.
    // (Not on an endless map, whose edge moves with the window: its vista holds the same land.)
    float edgeOut = max(abs(pL.x), abs(pL.z)) - uMap.x;
    vistaK = smoothstep(5.0, 90.0, edgeOut + (mac2 - 0.5) * 90.0 * smoothstep(0.0, 30.0, edgeOut));
    vec3 nEdge = nG; vec4 spEdge = vec4(0.0, 0.0, sp.b, sp.a), gdEdge = vec4(gd.rg, 0.0, gd.a), ldEdge = ld;
    float visEdge = nt.b;
    #endif
    // vista: normals from its heights plus procedural detail (its heightmap is only 16 m); lushness and rock kind
    // from noise: higher is drier and stonier
    nG = normalize(vFarN);
    vec4 dz1 = textureGrad(tNoise, p.xz / ${ppf(41)}, gDx / ${ppf(41)}, gDy / ${ppf(41)}), dz2 = textureGrad(tNoise, p.xz / ${ppf(13)} + 0.5, gDx / ${ppf(13)}, gDy / ${ppf(13)});
    nG = normalize(nG + vec3(dz1.r - 0.5, 0.0, dz1.g - 0.5) * 0.7 + vec3(dz2.b - 0.5, 0.0, dz2.a - 0.5) * 0.35);
    sp = vec4(0.0); nt.b = 1.0;
    #ifdef FAR_LAND
    // the vista's land (windowBake.js makeFarLand): as the window's, from the coarse heights
    gd = vec4(1.0 - 0.3 * vFarLand.y, vFarLand.y, 0.0, 1.0 - 0.55 * vFarLand.y);
    ld = vec4(vFarLand.x, 0.0, 0.0, vFarLand.z);
    #else
    // a map without the vista's land (maps/index.js farLand): lushness and rock kind from noise, higher is drier and
    // stonier; forest by noise too (below)
    gd = vec4(1.0, 0.0, 0.0, 1.0);
    ld = vec4(clamp(0.45 + (mac2 - 0.5) * 0.8 - smoothstep(120.0, 320.0, p.y) * 0.35 - dot(nG.xz, SUN_SIDE) * 0.4, 0.0, 1.0), 0.0, 0.0,
              smoothstep(0.4, 0.6, mac) * 0.333 + smoothstep(0.62, 0.72, wq.g) * 0.4);
    nG = normalize(mix(nEdge, nG, smoothstep(0.0, 12.0, edgeOut)));
    sp = mix(spEdge, sp, vistaK); gd = mix(gdEdge, gd, vistaK); ld = mix(ldEdge, ld, vistaK); nt.b = mix(visEdge, 1.0, vistaK);
    #endif
  }
  float td = inMap ? nt.a * 6.0 : 6.0;
  float vis = nt.b;
  float kind = ld.a, lush = ld.r;
  gVar = nz0.a;
  // bedding of the rock (in uniform flow: its filter width comes from the screen derivatives): warped, dipping
  vec4 bed = bedOf(kind);
  vec2 dip = vec2(0.035, -0.02);
  float sY = (p.y + (wq.x - 0.5) * 14.0 + dot(pL.xz, dip) + uDipOff) / bed.x;
  vec2 sYd = vec2(dFdx(sY), dFdy(sY));
  float sF = abs(sYd.x) + abs(sYd.y);
  float sY2 = sY / 7.0;
  // layer weights
  float slope = 1.0 - nG.y;
  float wRock = max(sp.b, smoothstep(0.24, 0.36, slope + (mac2 - 0.5) * 0.08));
  float wMud = sp.g, wTrail = sp.r;
  float wScree = ld.g * (1.0 - wTrail) * (1.0 - wMud);
  float wSand = max(sp.a, wScree), kScree = wScree / max(wSand, 1e-3);
  // trails: compacted dirt in the wheel ruts, loose soil on the verges, grass between the ruts (where it grows:
  // the grass density)
  float rut = exp(-pow((td - 0.8) / 0.3, 2.0)) * wTrail;
  float verge = smoothstep(1.2, 2.3, td + (nz0.r - 0.5) * 0.8) * (1.0 - smoothstep(2.6, 3.2, td));
  float crown = smoothstep(0.5, 0.2, td) * smoothstep(0.05, 0.4, gd.a);
  float wDirt = wTrail * (1.0 - 0.8 * verge) * (1.0 - 0.85 * crown);
  float wSoil = wTrail * 0.8 * verge + smoothstep(0.17, 0.28, slope + (mac - 0.5) * 0.1) * 0.5 * (1.0 - wRock) * (1.0 - wTrail) * (1.0 - wScree);
  float wForest = gd.g * (1.0 - wTrail) * (1.0 - wMud);
  #ifndef FAR_LAND
  if (!inMap) wForest = mix(wForest, smoothstep(0.35, 0.65, mac2) * smoothstep(0.32, 0.18, slope) * smoothstep(260.0, 120.0, p.y), vistaK);
  #endif
  float wGrass = max(0.0, 1.0 - wDirt - wMud - wSand - wForest - wSoil);
  // colour of each layer by the land. The meadow: golden on dry ridges and sunny slopes, deep green down the drainage
  // lines, in hollows and by water, with patches of clover (blue-green) and of thin, sun-bleached grass
  #define TINT(L) tintOf(L, lush, nzP, mac2, kind, kScree, ld.b)
  // the two strongest layers, height-blended (more would cost registers and samples for little gain)
  float w1 = wGrass, l1 = 0.0, w2 = 0.0, l2 = 0.0;
  #define TOP2(W, L) if (W > w1) { w2 = w1; l2 = l1; w1 = W; l1 = L; } else if (W > w2) { w2 = W; l2 = L; }
  TOP2(wDirt, 1.0) TOP2(wMud, 3.0) TOP2(wSand, 4.0) TOP2(wForest, 5.0) TOP2(wSoil, 6.0)
  // detail normals fade out far away (mips average them anyway; this keeps them from sparkling)
  float nk = 1.0 - smoothstep(90.0, 320.0, dist);
  // the edges between layers wander by a few metres of noise: the land data is 1 m texels, and the height blend drew
  // its edges straight along them
  float wob = (textureGrad(tNoise, p.xz / ${ppf(9)}, gDx / ${ppf(9)}, gDy / ${ppf(9)}).b - 0.5) * uEdge.y;
  vec3 c; vec4 nn; float hgt = 0.5;
  vec3 nW = nG;
  if (dist < 600.0) {
    bool two = dist < 160.0;
    vec4 a1, n1, a2, n2;
    // near the camera the ground has depth: parallax occlusion on the dominant layer, with its own sun shadow
    vec2 pxz = p.xz;
    // (it reaches past the truck in the chase view, some 8-12 m off)
    #ifdef GROUND_ULTRA
    float pomK = (1.0 - smoothstep(20.0, 36.0, dist)) * (1.0 - smoothstep(0.3, 0.6, wRock));
    #else
    float pomK = (uDetail > 1.5 ? 1.0 - smoothstep(12.0, 21.0, dist) : 0.0) * (1.0 - smoothstep(0.3, 0.6, wRock));
    #endif
    // (fading out where the view runs along the ground: there the relief only smears; and where the dominant layer
    // changes, where it would jump from one layer's relief to the other's)
    vec3 V = normalize(pL - cameraPosition);
    pomK *= smoothstep(0.05, 0.25, -dot(V, nG)) * smoothstep(0.0, 0.3, w1 - w2);
    if (pomK > 0.0) {
      // (fading, it flattens: no swimming from the relief's place to the flat one)
      float pomD, pomZ = reliefOf(l1) * pomK;
      pxz = pomAt(l1, p.xz, V, nG, pomZ, dist, pomD);
      #if NUM_SUN_LIGHTS > 0
      float pomS = pomK * (1.0 - smoothstep(8.0, 14.0, dist));
      if (pomS > 0.0) gPomSh = mix(1.0, pomShadow(l1, pxz, pomD, normalize((vec4(sunLights[0].direction, 0.0) * viewMatrix).xyz), nG, pomZ), pomS);
      #endif
      gPomAO = 1.0 - 0.5 * pomK * smoothstep(0.4, 1.0, pomD);   // less of the sky down in the pits: relief in the shade too
    }
    layerAt(l1, pxz, two, a1, n1);
    a1.rgb *= TINT(l1);
    if (w2 > 0.02) {
      layerAt(l2, pxz, two, a2, n2);
      a2.rgb *= TINT(l2);
      float h1 = a1.a + w1 * 1.2, h2 = a2.a + w2 * 1.2 + wob, hm = max(h1, h2) - uEdge.x;
      float b1 = max(h1 - hm, 0.0) * w1, b2 = max(h2 - hm, 0.0) * w2;
      float k = b2 / max(b1 + b2, 1e-4);
      c = mix(a1.rgb, a2.rgb, k); nn = mix(n1, n2, k); hgt = mix(a1.a, a2.a, k);
    } else { c = a1.rgb; nn = n1; hgt = a1.a; }
    // the ruts are packed hard by the wheels: darker, smoother, with a dull sheen
    nn.xy = mix(nn.xy, vec2(0.5), rut * 0.45);
    c *= 1.0 - 0.1 * rut;
    nn.b = mix(nn.b, 0.6, rut * 0.6);
    // dried mud cracks into curled plates (the slab structure, small): round the mud holes and in the low spots of the
    // trails, when it hasn't rained
    float dryMud = (wMud * (1.0 - smoothstep(0.3, 0.6, gd.b)) + wTrail * smoothstep(0.6, 0.72, nzP.a) * 0.6) * (1.0 - uWet) * (1.0 - smoothstep(25.0, 45.0, dist));
    if (dryMud > 0.02) {
      vec2 cuv = p.xz / ${ppf(1.4)};
      vec4 ca = textureGrad(tAlb, vec3(cuv, ${LAYER.slabs}.0), gDx / ${ppf(1.4)}, gDy / ${ppf(1.4)}), cn = textureGrad(tLNrm, vec3(cuv, ${LAYER.slabs}.0), gDx / ${ppf(1.4)}, gDy / ${ppf(1.4)});
      c = mix(c, c * mix(1.25, 0.45, ca.g) * vec3(1.12, 1.0, 0.86), dryMud);
      nn = mix(nn, vec4(cn.xy, 0.9, cn.a), dryMud * 0.8);
      hgt = mix(hgt, ca.a, dryMud);
    }
    nW = onPlanar((nn.xy * 2.0 - 1.0) * nk, nG);
    // close up, the tyres' tread runs along the ruts (the trail's direction: across the gradient of the trail
    // distance), fresh in places and worn away in others
    if (rut > 0.05 && dist < 30.0) {
      vec2 e = vec2(1.0 / uMap.z, 0.0);
      vec2 tg = vec2(textureLod(tNrm, uvN + e, 0.0).a - textureLod(tNrm, uvN - e, 0.0).a, textureLod(tNrm, uvN + e.yx, 0.0).a - textureLod(tNrm, uvN - e.yx, 0.0).a);
      if (dot(tg, tg) > 1e-6) {
        vec2 dir = normalize(vec2(-tg.y, tg.x));
        float q = dot(p.xz, dir) / 0.11 + abs(td - 0.8) * 3.0;
        float fq = (abs(dot(gDx, dir)) + abs(dot(gDy, dir))) / 0.11;
        float tread = rut * (1.0 - smoothstep(0.1, 0.16, abs(td - 0.8))) * smoothstep(0.35, 0.65, nzP.b) * (1.0 - smoothstep(0.25, 0.6, fq));
        #define TREAD(x) (smoothstep(0.55, 0.62, x) * (1.0 - smoothstep(0.88, 0.95, x)))
        float gq = fract(q), groove = TREAD(gq), dg = TREAD(gq + 0.02) - TREAD(gq - 0.02);
        c *= 1.0 - 0.18 * groove * tread;
        nW = normalize(nW + vec3(dir.x, 0.0, dir.y) * dg * 1.2 * tread);
      }
    }
    // painted stones where the 3D ones shrink away (debris.js, between 0.72 and 1 of their radius) and beyond, drawn
    // while they are a pixel or two across; smaller, their average: the colour and the shade they add
    if (uDetail > 0.5 && inMap && dist > uStoneR.x * 0.72 && wTrail + sp.a + wRock + ld.g > 0.02) {
      float fw = min(length(gDx), length(gDy));   // metres a pixel, the way the ground is not squeezed
      vec3 sunW = vec3(0.0, 1.0, 0.0);
      #if NUM_SUN_LIGHTS > 0
      sunW = (vec4(sunLights[0].direction, 0.0) * viewMatrix).xyz;
      #endif
      float inS = smoothstep(uStoneR.x * 0.72, uStoneR.x, dist), inB = smoothstep(uStoneR.y * 0.72, uStoneR.y, dist);
      float kS = inS * smoothstep(0.5, 1.2, 0.06 / fw), kB = inB * smoothstep(0.5, 1.2, 0.17 / fw);
      float cov = 0.0, cavS = 1.0, shS = 1.0; vec3 sn = nG, scol = vec3(0.0);
      if (kS > 0.0) stoneCell(p.xz, ${ppf(0.4)}, vec2(0.03, 0.11), 0.0, kS, nG, kind, sunW, cov, sn, scol, cavS, shS);
      if (kB > 0.0) stoneCell(p.xz, ${ppf(1.25)}, vec2(0.11, 0.28), 1.0, kB, nG, kind, sunW, cov, sn, scol, cavS, shS);
      c = mix(c, scol, cov); nW = normalize(mix(nW, sn, cov));
      c *= cavS; nn.b = mix(nn.b, 0.8, cov); hgt = mix(hgt, 0.9, cov);
      gPomSh *= shS;
      // the rest: too small to draw, their average (the area they cover, their colour, a little shade)
      float bigP, rqP;
      float dP = stoneDensOf(nt, sp, gd, ld, bigP, rqP) * (1.0 - rqP);
      float fS = dP * (1.0 - bigP) * 0.0093 * inS * (1.0 - kS / max(inS, 1e-3)), fB = dP * bigP * 0.083 * inB * (1.0 - kB / max(inB, 1e-3));
      float f = min(0.6, fS + fB);
      c = mix(c, mix(rockTone(kind, 0.4), vec3(0.24, 0.16, 0.1), 0.2) * vec3(1.0, 1.01, 0.95), f);
    }
  } else {
    // far away: the layers' average colours (their last mip)
    vec3 tSoil = TINT(1.0);
    c = uAvg[0] * TINT(0.0) * wGrass + (uAvg[1] * wDirt + uAvg[3] * wMud * 0.95 + uAvg[6] * wSoil) * tSoil
      + uAvg[4] * TINT(4.0) * wSand + uAvg[5] * TINT(5.0) * wForest;
    c /= max(1e-3, wGrass + wDirt + wMud + wSand + wForest + wSoil);
    nn = vec4(0.5, 0.5, 0.9, 1.0);
  }
  // rock: blended in by height (it stands proud of the soil around it)
  float kRock = 0.0, rMoss = 0.0;
  if (wRock > 0.01) {
    vec3 rc, rn; float rh, rcav, rrough;
    #ifndef NO_ROCK
    if (dist < 600.0) rockAt(p, nG, dist, nk, kind, lush, sY, sYd, sF, sY2, rc, rn, rh, rcav, rrough, rMoss);
    else
    #endif
    {
      // far: the kind's colour by the coarse beds, a little moss on the gentler, damper parts
      rc = rockTone(kind, mix(0.5, hash11(floor(sY2) * 3.1 + 7.0), smoothstep(mix(0.6, 1.2, uRockLines.z), mix(0.35, 0.9, uRockLines.z), nG.y)) * 0.6 + 0.2);
      rMoss = smoothstep(0.55, 0.9, lush + nG.y * 0.4 - 0.25) * 0.6;
      rc = mix(rc, vec3(0.07, 0.11, 0.03), rMoss);
      rn = nG; rh = 0.5; rcav = 1.0; rrough = 0.85;
    }
    float hR = rh + wRock * 1.3 + wob, hB = hgt + (1.0 - wRock) * 1.3, hm = max(hR, hB) - uEdge.x * 0.86;
    float bR = max(hR - hm, 0.0) * wRock, bB = max(hB - hm, 0.0) * (1.0 - wRock);
    kRock = bR / max(bR + bB, 1e-4);
    c = mix(c, rc, kRock); nW = normalize(mix(nW, rn, kRock));
    nn = mix(nn, vec4(0.5, 0.5, rrough, rcav), kRock); hgt = mix(hgt, rh, kRock);
  }
  // vista snow on high flats
  if (!inMap) {
    float snow = smoothstep(uSnow, uSnow + 60.0, p.y + (mac - 0.5) * 80.0) * smoothstep(0.55, 0.3, slope);
    c = mix(c, vec3(0.42, 0.44, 0.48), snow * 0.8);
  }
  // macro brightness variation
  c *= 0.9 + 0.2 * mac2;
  // tyre tracks darken (and wet) the ground
  vec2 tuv = (pL.xz - uTrackOrigin) / uTrackSize + 0.5;
  float track = inMap ? texture2D(uTrack, tuv).r : 0.0;
  c *= 1.0 - track * 0.3;
  // wetness: shore, mud, rain. Soil drinks it in and goes dark and saturated, rock much less
  // after rain the ground dries unevenly: rock, slopes and ridges first (they shed the water), hollows, ruts, mud and
  // the shade under the trees last, in patches
  float hold = clamp(0.55 + 0.4 * (lush - 0.5) + 0.3 * rut + 0.3 * wMud + 0.25 * gd.g - 0.45 * kRock - 0.8 * slope + (nz0.g - 0.5) * 0.6, 0.0, 1.0);
  float rainWet = smoothstep(0.0, 0.3, uWet - (1.0 - hold) * 0.6);
  gWet = clamp(max(gd.b * 0.9, rainWet) + wMud * 0.4 + track * wMud * 0.4, 0.0, 1.0);
  float soak = gWet * (1.0 - 0.55 * kRock * (1.0 - rMoss));
  c *= 1.0 - 0.42 * soak;
  c = max(mix(vec3(lum(c)), c, 1.0 + 0.3 * soak), 0.0);
  gRough = mix(nn.b, mix(0.42 - 0.12 * hgt, 0.3, kRock * (1.0 - rMoss)), gWet * 0.9);
  // rain (uWet): water stands in the ruts, between the stones and in the low flat patches: dark, mirror smooth
  float pud = 0.0;
  if (uWet > 0.0) {
    // (the puddles shrink as the ground dries: the threshold rises)
    float basin = smoothstep(0.62, 0.7, texture2D(tNoise, p.xz / ${ppf(4.5)} + 0.71).b + (0.5 - mac2) * 0.2 - (1.0 - uWet) * 0.12);
    float inRut = rut * smoothstep(0.3, 0.55, nz0.b + (0.5 - hgt) * 0.4);
    float pock = smoothstep(0.3, 0.15, hgt - 0.25 * uWet);
    pud = uWet * max(max(basin, inRut), pock) * smoothstep(0.45, 0.85, wTrail + wMud + wSoil + wSand * 0.5)
        * smoothstep(0.1, 0.03, slope) * (1.0 - kRock) * (1.0 - smoothstep(80.0, 220.0, dist));
  }
  c *= 1.0 - 0.3 * pud;
  gPud = pud;
  gRough = mix(gRough, 0.03, pud);
  // ambient occlusion: the sky the terrain hides, texture cavities (gCav also shadows the direct light:
  // microshadows). The canopy's shade is the indirect light's (render/gi.js: the open sky, and the ground's own
  // colour for the light bounced onto slopes and faces from the ground around)
  gCav = mix(nn.a, 1.0, pud);
  // (the sky the land hides is in the traced light already: multiplied in again, squared, every bank and cutting in
  // the shade went black. What is left of it there is the metre or two the probes are too coarse for)
  gAO = mix(1.0, gCav, 0.8) * mix(gPomAO, 1.0, pud) * (giAtlas.x > 0.5 ? mix(1.0, vis, 0.15) : mix(1.0, vis * vis, 0.85));
  gN = normalize(mix(nW, nG, pud * 0.9));
  diffuseColor.rgb *= c;
  giLocal = vec4(mix(giGround.rgb, diffuseColor.rgb, 0.5), gd.r);
}`)

      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_begin>', `
float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
vec3 normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);
vec3 nonPerturbedNormal = normal;`)
      .replace('#include <normal_fragment_maps>', '')
      .replace('#include <aomap_fragment>', `
#if defined(SSR) && NUM_SPOT_LIGHT_MAPS == 0
{
  // puddles, and wet ground near by, mirror what last frame's picture shows along the reflected ray: the trees, the
  // truck, the clouds (the probe's light where the ray leaves the picture). Under the trees the wet trail no longer
  // shines with the sky. Rough wet ground reads a blurrier copy
  float ssrK = max(smoothstep(0.02, 0.4, gPud), smoothstep(0.25, 0.7, gWet) * (1.0 - smoothstep(35.0, 70.0, length(vWPos - cameraPosition))));
  if (ssrK > 0.01 && reflInfo.x > 0.5) {
    vec3 Rw = reflect(normalize(vWPos - cameraPosition), gN);
    Rw.y = abs(Rw.y);
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * reflInfo.y, vec2(0.06711056, 0.00583715))));
    // (a puddle: 20 steps out to ~150 m; wet ground: 12 longer ones, ~45 m, for a blurred reflection)
    bool pool = gPud > 0.3;
    vec4 hit = ssrMarch(vWPos + vec3(0.0, 0.02, 0.0), normalize(Rw), jit, 1.0 + 6.0 * material.roughness, pool ? 20 : 12, pool ? 1.28 : 1.42, pool ? 0.0 : 2.0);
    // (three's EnvironmentBRDF, with the DFG table read through dfgOf: dfgLUT would take a 16th texture)
    vec2 fab = dfgOf(material.roughness, clamp(dot(normal, geometryViewDir), 0.0, 1.0));
    if (hit.a > 0.0) reflectedLight.indirectSpecular += (hit.rgb - radiance) * (material.specularColorBlended * fab.x + material.specularF90 * fab.y) * hit.a * ssrK;
  }
}
#endif
reflectedLight.indirectDiffuse *= gAO;
reflectedLight.indirectSpecular *= gAO;
#if NUM_SUN_LIGHTS > 0
{
  // microshadows: the texture's crevices stay dark when the sun skims across them (Uncharted 4's approximation),
  // and the parallax relief's own shadow
  float nl = dot(normal, sunLights[0].direction);
  float ms = clamp(abs(nl) + 2.0 * gCav * gCav - 1.0, 0.0, 1.0) * gPomSh;
  reflectedLight.directDiffuse *= ms; reflectedLight.directSpecular *= ms;
}
#endif`);
  };
  // ground shading 3 (Ultra) compiles in the heavier parts: the cliff photo on the rock, deeper parallax further out
  let ultra = false, ssr = true;
  const defines = (lite) => ({ CLOUD_DFG: '', GI_LOCAL: '', ...(ssr ? { SSR: '' } : {}), ...(opts.farLand ? { FAR_LAND: '' } : {}), POM_STEPS: ultra ? 8 : 5, POM_REFINE: ultra ? 3 : 2, POM_SHADOW: ultra ? 4 : 3, ...(lite ? { NO_ROCK: '' } : {}), ...(ultra ? { GROUND_ULTRA: '' } : {}) });
  const makeMaterial = (lite) => {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
    m.userData.uniforms = uniforms;
    m.onBeforeCompile = onBeforeCompile;
    m.defines = defines(lite);   // CLOUD_DFG: at the 16-texture limit with the lamps' cookies (clouds.js)
    m.customProgramCacheKey = () => 'terrain-cdlod-v15' + (lite ? '-lite' : '') + (ultra ? '-ultra' : '') + (ssr ? '-ssr' : '') + (opts.farLand ? '-fl' : '');
    return m;
  };
  const material = makeMaterial(false), materialLite = makeMaterial(true);
  const mesh = new THREE.Group();
  for (const [l, mat] of [[0, material], [1, materialLite]]) {
    const m = new THREE.Mesh(lists[l].geo, mat);
    m.frustumCulled = false;
    m.receiveShadow = true;
    m.castShadow = false;
    m.matrixAutoUpdate = false;
    mesh.add(m);
  }
  mesh.name = 'terrain';

  // ---- min/max height pyramid at 16 m cells for culling (windowBake.js), and per cell whether rock is in reach
  const L0 = FAR_SIZE / 16; // 512 cells
  let mins = win.pyramid.mins, maxs = win.pyramid.maxs, rocks = win.pyramid.rocks;

  // ---- per-frame selection
  const ranges = new Float32Array(LEVELS);
  let lodScale = 1, lodK = 1;   // lodK: coarser while another camera's patches are drawn (captureLod)
  const setRanges = () => {
    for (let k = 0; k < LEVELS; k++) ranges[k] = 44 * lodScale * lodK * Math.pow(2, k);
    for (let k = 0; k < LEVELS; k++) {
      const end = ranges[k], prev = k > 0 ? ranges[k - 1] : 0;
      const start = prev + (end - prev) * 0.62;
      morph[k].set(start, 1 / Math.max(1e-3, end - start));
    }
  };
  setRanges();
  const frustum = new THREE.Frustum(), projView = new THREE.Matrix4(), box = new THREE.Box3();
  let camX = 0, camZ = 0;
  const select = (k, cx, cz) => {
    // node at level k, cell index (cx, cz) in that level's grid
    const size = 16 * (1 << k);
    const x0 = -FAR_HALF + cx * size, z0 = -FAR_HALF + cz * size;
    const n = L0 >> k;
    box.min.set(x0, mins[k][cz * n + cx], z0); box.max.set(x0 + size, maxs[k][cz * n + cx], z0 + size);
    if (!frustum.intersectsBox(box)) return;
    const dx = Math.max(x0 - camX, 0, camX - x0 - size), dz = Math.max(z0 - camZ, 0, camZ - z0 - size);
    const d = Math.hypot(dx, dz);
    if (k === 0 || d > ranges[k - 1]) {
      const L = lists[rocks[k][cz * n + cx] && d < 620 ? 0 : 1];
      if (L.count >= MAX_INST) return;
      const o = L.count * 4;
      L.data[o] = x0; L.data[o + 1] = z0; L.data[o + 2] = size / P; L.data[o + 3] = k;
      L.count++;
      return;
    }
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) select(k - 1, cx * 2 + a, cz * 2 + b);
  };

  const view = {
    mesh, material, uniforms, layers, groundN: DN, floatLinear,
    // the current window's textures and data (other systems read these: grass culling, debris, trees)
    splat: tex.splat, groundTex: tex.groundTex, heightTex: tex.hTex, normalTex: tex.nTex,
    groundData: win.groundData, landData: win.landData,
    get patchCount() { return lists[0].count + lists[1].count; },
    // a new window (streamer): the textures are made over a few frames (prepare's steps), then swapped in at once
    prepareWindow(terrain, w) {
      const next = { win: w };
      return { next, steps: windowTextureSteps(renderer, terrain, w, floatLinear, next) };
    },
    applyWindow(next) {
      const old = [uniforms.tHeight.value, uniforms.tNrm.value, uniforms.tSplat.value, uniforms.tGround.value];
      uniforms.tHeight.value = view.heightTex = next.hTex;
      uniforms.tNrm.value = view.normalTex = next.nTex;
      uniforms.tSplat.value = view.splat = next.splat;
      uniforms.tGround.value = view.groundTex = next.groundTex;
      view.groundData = next.win.groundData; view.landData = next.win.landData;
      setLightMap(renderer, next.win.light);
      setSkylineLand(terrain, next.win.farLand);
      mins = next.win.pyramid.mins; maxs = next.win.pyramid.maxs; rocks = next.win.pyramid.rocks;
      uniforms.uDipOff.value = ORIGIN.x * 0.035 - ORIGIN.z * 0.02;   // the rock beds' dip (shader: dip), in the local frame
      for (const L of lists) L.sent.fill(NaN);
      for (const t of old) (t.userData.rt || t).dispose();
    },
    configure(q) {
      lodScale = q.lodScale || 1; setRanges();
      uniforms.uDetail.value = q.terrainDetail ?? 2;
      const u = (q.terrainDetail ?? 2) >= 3, s = !!q.ssr;
      if (u !== ultra || s !== ssr) {
        ultra = u; ssr = s;
        material.defines = defines(false); materialLite.defines = defines(true);
        material.needsUpdate = materialLite.needsUpdate = true;
      }
    },
    update(dt, camera) {
      camera.updateMatrixWorld();
      projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projView);
      camX = camera.position.x; camZ = camera.position.z;
      uniforms.uCamXZ.value.set(camX, camZ);
      const prev = lists.map(L => L.count);
      for (const L of lists) L.count = 0;
      select(LEVELS - 1, 0, 0);
      lists.forEach((L, l) => {
        L.geo.instanceCount = L.count;
        // upload only when the patches changed (most frames with the camera still)
        let same = L.count === prev[l];
        for (let i = 0, n = L.count * 4; same && i < n; i++) same = L.data[i] === L.sent[i];
        if (same) return;
        L.sent.set(L.data.subarray(0, L.count * 4));
        L.attr.clearUpdateRanges();
        L.attr.addUpdateRange(0, L.count * 4);
        L.attr.needsUpdate = true;
      });
    },
    // Another camera draws the land for a while (the truck's reflection cube, render/carEnv.js): k < 1 picks coarser
    // patches until captureLod(1); update(0, camera) selects that camera's patches. The caller then selects the view
    // camera's patches again with update().
    captureLod(k) { if (k !== lodK) { lodK = k; setRanges(); } },
    groundDataChanged() { const d = view.groundTex.image.data; d.set(view.groundData, 0); d.set(view.landData, d.length / 2); view.groundTex.needsUpdate = true; },
    // the photos' size (times their real size: grass, road (track and soil), gravel) and the edges between layers
    // (soft, wander 0..1); each tile snapped to divide the pattern period (origin.js)
    setGround({ grass, road, gravel, soft, wander }) {
      const t = uniforms.uTile.value;
      t[LAYER.grass] = 1 / pp(LAYER_TILE[LAYER.grass] * grass);
      t[LAYER.dirt] = 1 / pp(LAYER_TILE[LAYER.dirt] * road); t[LAYER.soil] = 1 / pp(LAYER_TILE[LAYER.soil] * road);
      t[LAYER.sand] = 1 / pp(LAYER_TILE[LAYER.sand] * gravel);
      uniforms.uEdge.value.set(0.15 + soft, wander * 1.6);
    },
    // the rock's lines (0..1 each): the slabs' wavy joints and their fine cracks on rock seen from above, the beds
    // (rows of blocks, ledges, tones) down gentler slopes
    setRockLines({ joints, cracks, beds }) { uniforms.uRockLines.value.set(joints, cracks, beds); },
  };
  return view;
}
