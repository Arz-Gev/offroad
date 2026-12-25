import * as THREE from 'three';

export const LAYER = { vinyl: 0, leather: 1, cloth: 2, felt: 3, cast: 4, scratch: 5, tread: 6, lens: 7, dust: 8, splat: 9, spray: 10, cake: 11 };
const LAYERS = 12, N = 512, TW = 2048, TH = 256;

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
  tTyre: { value: arrayTexture(new Uint8Array(8).fill(128), 1, 1, 2) },
};

async function pixels(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const b = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d', { willReadFrequently: true, alpha: false });
  g.drawImage(b, 0, 0);
  b.close();
  return new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer);
}

let loading = null;
export function loadSurfaces(base) {
  if (typeof OffscreenCanvas === 'undefined') return Promise.resolve();
  loading ||= Promise.all([pixels(`${base}cars/surface.avif`), pixels(`${base}cars/tyre.avif`)]).then(([s, t]) => {
    const out = new Uint32Array(N * N * LAYERS);
    for (let y = 0, i = 0; y < N * LAYERS; y++) for (let x = 0, a = y * N * 2, b = a + N; x < N; x++, a++, b++) out[i++] = (s[a] & 0xffffff) | (s[b] << 24);
    surfaces.tTk.value = arrayTexture(new Uint8Array(out.buffer), N, N, LAYERS);
    surfaces.tTyre.value = arrayTexture(new Uint8Array(t.buffer), TW, TH, 2);
    surfaces.tTyre.value.wrapT = THREE.ClampToEdgeWrapping;
  }).catch(e => console.warn('surface textures unavailable', e));
  return loading;
}

export const TK_VERTEX_PARS = `
varying vec3 vTkPos;
varying vec3 vTkNrm;
varying vec3 vTkRoot;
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

export function tkVertex(sh, root = false) {
  sh.uniforms.tTk = surfaces.tTk;
  sh.vertexShader = (root ? '#define TK_ROOT\n' : '') + sh.vertexShader
    .replace('#include <common>', '#include <common>\n' + TK_VERTEX_PARS)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + TK_VERTEX);
}
