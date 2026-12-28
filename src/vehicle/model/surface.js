import * as THREE from 'three';

export const LAYER = { vinyl: 0, leather: 1, cloth: 2, felt: 3, cast: 4, scratch: 5, tread: 6, lens: 7, dust: 8, splat: 9, spray: 10, cake: 11 };
export const SURFACE_LAYERS = 12;
const LAYERS = SURFACE_LAYERS, N = 512, TW = 2048, TH = 512;

function arrayTexture(data, w, h, d) {
  const t = new THREE.DataArrayTexture(data, w, h, d);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export const surfaces = {
  tTk: { value: arrayTexture(new Uint8Array(4 * LAYERS).fill(128), 1, 1, LAYERS) },
};
export const tyreSkins = Object.fromEntries(['claw', 'mud', 'road', 'gravel', 'chevron'].map(k => [k, { value: arrayTexture(new Uint8Array(8).fill(128), 1, 1, 2) }]));

async function pixels(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const b = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d', { willReadFrequently: true, alpha: false });
  g.drawImage(b, 0, 0);
  b.close();
  return new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer);
}

const pack = (s, w, h) => {
  const out = new Uint32Array(w * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0, a = y * w * 2, b = a + w; x < w; x++, a++, b++) out[i++] = (s[a] & 0xffffff) | (s[b] << 24);
  return new Uint8Array(out.buffer);
};

const tyres = new Map();
export function loadTyre(base, kind) {
  if (typeof OffscreenCanvas === 'undefined') return Promise.resolve();
  if (!tyres.has(kind)) tyres.set(kind, pixels(`${base}cars/tyre-${kind}.avif`).then(p => {
    const t = arrayTexture(pack(p, TW, TH * 2), TW, TH, 2);
    t.wrapT = THREE.ClampToEdgeWrapping;
    tyreSkins[kind].value = t;
  }).catch(e => console.warn('tyre textures unavailable', e)));
  return tyres.get(kind);
}

let loading = null, photos = null;
export function loadSurfaces(base) {
  if (typeof OffscreenCanvas === 'undefined') return Promise.resolve();
  loading ||= pixels(`${base}cars/surface.avif`).then(s => { photos = pack(s, N, N * LAYERS); surfaces.tTk.value = arrayTexture(photos, N, N, LAYERS); }).catch(e => console.warn('surface textures unavailable', e));
  return loading;
}

export function growSurfaces(renderer, layers) {
  const was = surfaces.tTk.value;
  if (!photos || was.image.depth >= layers) return false;
  const all = new Uint8Array(N * N * 4 * layers);
  all.set(photos);
  const t = surfaces.tTk.value = arrayTexture(all, N, N, layers);
  renderer.initTexture(t);
  t.generateMipmaps = false;
  was.dispose();
  return true;
}

export const TK_VERTEX_PARS = `
varying vec3 vTkPos;
varying vec3 vTkNrm;
varying vec3 vTkRoot;
varying vec3 vMkPos;
varying vec3 vMkNrm;
flat varying vec3 vTkX;
flat varying vec3 vTkY;
flat varying vec3 vTkZ;
`;
export const TK_VERTEX = `
{
  mat3 tkM = normalMatrix;
  vTkPos = transformed; vTkNrm = objectNormal; vTkRoot = transformed;
#ifdef USE_BATCHING
  vTkRoot = (batchingMatrix * vec4(transformed, 1.0)).xyz;
  #ifdef TK_ROOT
    vTkPos = vTkRoot; vTkNrm = mat3(batchingMatrix) * objectNormal;
  #else
    tkM = normalMatrix * mat3(batchingMatrix);
  #endif
#endif
#ifdef USE_BATCHING
  vMkPos = vTkRoot; vMkNrm = mat3(batchingMatrix) * objectNormal;
#else
  mat4 tkR = uMuckM * modelMatrix;
  vMkPos = (tkR * vec4(transformed, 1.0)).xyz; vMkNrm = mat3(tkR) * objectNormal;
#endif
  vTkX = tkM[0]; vTkY = tkM[1]; vTkZ = tkM[2];
}
`;

export const TK_FRAGMENT_PARS = `
uniform highp sampler2DArray tTk;
${TK_VERTEX_PARS}
vec3 tkN, tkT, tkB;
vec2 tkQ, tkQx, tkQy;
void tkInit(vec3 p, vec3 n) {
  tkN = normalize(n + vec3(0.0, 1e-5, 0.0));
  vec3 a = abs(tkN), dx = dFdx(p), dy = dFdy(p);
  if (a.x > max(a.y, a.z)) { tkQ = p.zy; tkQx = dx.zy; tkQy = dy.zy; tkT = vTkZ; tkB = vTkY; }
  else if (a.y > a.z) { tkQ = p.xz; tkQx = dx.xz; tkQy = dy.xz; tkT = vTkX; tkB = vTkZ; }
  else { tkQ = p.xy; tkQx = dx.xy; tkQy = dy.xy; tkT = vTkX; tkB = vTkY; }
  tkT = normalize(tkT); tkB = normalize(tkB);
}
vec4 tkTap(float layer, float f) { return textureGrad(tTk, vec3(tkQ * f, layer), tkQx * f, tkQy * f); }
vec3 tkBend(vec3 N, vec2 s) { return normalize(N + tkT * s.x + tkB * s.y); }
`;

export function tkVertex(sh, muck, root = false) {
  Object.assign(sh.uniforms, muck.uniforms);
  sh.uniforms.tTk = surfaces.tTk;
  sh.vertexShader = (root ? '#define TK_ROOT\n' : '') + sh.vertexShader
    .replace('#include <common>', '#include <common>\nuniform mat4 uMuckM;\n' + TK_VERTEX_PARS)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + TK_VERTEX);
}
