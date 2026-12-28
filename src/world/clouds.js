import * as THREE from 'three';
import { ORIGIN, mod } from './origin.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export const BASE = 1200, TOP = 3000;

const NOISE_CELLS = 64, CELL = 900;
const NOISE_N = 1024;
function makeCoverNoise(N = NOISE_N) {
  let seed = 4242;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const sum = new Float32Array(N * N);
  const W = [0.54, 0.27, 0.13, 0.06];
  for (let o = 0; o < 4; o++) {
    const C = NOISE_CELLS << o, lat = new Float32Array(C * C);
    for (let i = 0; i < lat.length; i++) lat[i] = rnd();
    for (let y = 0; y < N; y++) {
      const fy = y / N * C, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty), y0 = iy % C, y1 = (iy + 1) % C;
      for (let x = 0; x < N; x++) {
        const fx = x / N * C, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx), x0 = ix % C, x1 = (ix + 1) % C;
        const a = lat[y0 * C + x0] + (lat[y0 * C + x1] - lat[y0 * C + x0]) * sx;
        const b = lat[y1 * C + x0] + (lat[y1 * C + x1] - lat[y1 * C + x0]) * sx;
        sum[y * N + x] += (a + (b - a) * sy) * W[o];
      }
    }
  }
  const data = new Uint16Array(N * N);
  for (let i = 0; i < data.length; i++) data[i] = THREE.DataUtils.toHalfFloat(sum[i]);
  const t = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

export const CLOUD = {
  map: { x: 0, y: 0, z: 0.45, w: 0.0 },
  sun: { x: 0, y: 1, z: 0, w: (BASE + TOP) / 2 },
  noise: makeCoverNoise(),
};

export const CLOUD_GLSL = `
uniform vec4 uCloudMap;
uniform vec4 uCloudSun;
float cHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
#ifdef CLOUD_DFG
#define tCloudCover tCloudDFG
#else
uniform sampler2D tCloudNoise;
#define tCloudCover tCloudNoise
#endif
float cloudCover(vec2 xz) {
  float n = textureLod(tCloudCover, (xz + uCloudMap.xy) / ${(CELL * NOISE_CELLS).toFixed(1)}, 0.0).r;
  return smoothstep(1.0 - uCloudMap.z, 1.0 - uCloudMap.z + 0.22, n);
}
float cloudShadow(vec3 p) {
  if (uCloudMap.w <= 0.0) return 1.0;
  vec2 q = p.xz + uCloudSun.xz / max(uCloudSun.y, 0.12) * max(uCloudSun.w - p.y, 0.0);
  return 1.0 - uCloudMap.w * smoothstep(0.02, 0.5, cloudCover(q));
}
`;

export function cloudShadowAt(x, y, z) {
  if (CLOUD.map.w <= 0) return 1;
  const k = Math.max(CLOUD.sun.w - y, 0) / Math.max(CLOUD.sun.y, 0.12), P = CELL * NOISE_CELLS;
  const u = mod(x + CLOUD.sun.x * k + CLOUD.map.x, P) / P * NOISE_N - 0.5, v = mod(z + CLOUD.sun.z * k + CLOUD.map.y, P) / P * NOISE_N - 0.5;
  const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv, d = CLOUD.noise.image.data;
  const at = (a, b) => THREE.DataUtils.fromHalfFloat(d[mod(b, NOISE_N) * NOISE_N + mod(a, NOISE_N)]);
  const n = (at(iu, iv) * (1 - fu) + at(iu + 1, iv) * fu) * (1 - fv) + (at(iu, iv + 1) * (1 - fu) + at(iu + 1, iv + 1) * fu) * fv;
  const sst = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
  return 1 - CLOUD.map.w * sst(0.02, 0.5, sst(1 - CLOUD.map.z, 1 - CLOUD.map.z + 0.22, n));
}

export function cloudUniforms() {
  return { uCloudMap: { value: CLOUD.map }, uCloudSun: { value: CLOUD.sun }, tCloudNoise: { value: CLOUD.noise } };
}

const DFG_X = 8, DFG_Y = 8, DFG_BIAS = 32;
let coverDFG = null;
export function cloudDFGTexture(dfg) {
  if (coverDFG) return coverDFG;
  if (dfg.length !== 512) console.warn('clouds: three\'s DFG table is not 16 x 16 any more');
  const N = NOISE_N, src = CLOUD.noise.image.data, data = new Uint16Array(N * N * 2);
  for (let i = 0; i < N * N; i++) data[i * 2] = src[i];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const o = (DFG_Y + y) * N + DFG_X + x, i = (y * 16 + x) * 2;
    data[o * 2 + 1] = dfg[i];
    data[(o + DFG_BIAS) * 2 + 1] = dfg[i + 1];
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return coverDFG = t;
}

export const CLOUD_DFG_GLSL = `
uniform sampler2D tCloudDFG;
vec2 dfgOf(float roughness, float dotNV) {
  vec2 t = (clamp(vec2(roughness, dotNV) * 16.0 - 0.5, 0.0, 15.0) + vec2(${DFG_X + 0.5}, ${DFG_Y + 0.5})) / ${NOISE_N.toFixed(1)};
  return vec2(textureLod(tCloudDFG, t, 0.0).g, textureLod(tCloudDFG, t + vec2(${(DFG_BIAS / NOISE_N).toFixed(6)}, 0.0), 0.0).g);
}`;

export function lightsFragmentBeginDFG() {
  const c = THREE.ShaderChunk.lights_fragment_begin, from = 'texture2D( dfgLUT, vec2( material.roughness, dotNVms ) )';
  if (!c.includes(from)) console.warn('clouds: lights_fragment_begin layout changed, the terrain still binds dfgLUT (17 texture units with the lamps)');
  return c.replace(from, 'dfgOf( material.roughness, dotNVms )');
}

const NOISE_FRAG = `
precision highp float;
uniform float uZ;
varying vec2 vUv;
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float worley(vec3 p, float per) {
  p *= per;
  vec3 c = floor(p), f = fract(p);
  float d = 1.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 fp = h33(mod(c + o, per) + 0.5);
    d = min(d, length(o + fp - f));
  }
  return clamp(1.0 - d, 0.0, 1.0);
}
float grad(vec3 c, vec3 f, float per) { vec3 g = h33(mod(c, per) + 7.7) * 2.0 - 1.0; return dot(normalize(g), f); }
float perlin(vec3 p, float per) {
  p *= per;
  vec3 c = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = grad(c, f, per), n100 = grad(c + vec3(1, 0, 0), f - vec3(1, 0, 0), per);
  float n010 = grad(c + vec3(0, 1, 0), f - vec3(0, 1, 0), per), n110 = grad(c + vec3(1, 1, 0), f - vec3(1, 1, 0), per);
  float n001 = grad(c + vec3(0, 0, 1), f - vec3(0, 0, 1), per), n101 = grad(c + vec3(1, 0, 1), f - vec3(1, 0, 1), per);
  float n011 = grad(c + vec3(0, 1, 1), f - vec3(0, 1, 1), per), n111 = grad(c + vec3(1, 1, 1), f - vec3(1, 1, 1), per);
  return mix(mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y), mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y), u.z);
}
void main() {
  vec3 p = vec3(vUv, uZ);
  float pf = perlin(p, 4.0) * 0.6 + perlin(p, 8.0) * 0.3 + perlin(p, 16.0) * 0.15;
  pf = clamp(pf * 0.8 + 0.5, 0.0, 1.0);
  float wl = worley(p, 4.0) * 0.625 + worley(p, 8.0) * 0.25 + worley(p, 16.0) * 0.125;
  float pw = clamp(wl + pf * (1.0 - wl) - 0.25, 0.0, 1.0) / 0.75;
  float w1 = worley(p, 6.0) * 0.625 + worley(p, 12.0) * 0.25 + worley(p, 24.0) * 0.125;
  float w2 = worley(p, 12.0) * 0.625 + worley(p, 24.0) * 0.25 + worley(p, 48.0) * 0.125;
  float w3 = worley(p, 20.0) * 0.625 + worley(p, 40.0) * 0.25 + worley(p, 80.0) * 0.125;
  gl_FragColor = vec4(pw, w1, w2, w3);
}`;

function makeNoise3D(renderer, N = 64) {
  const rt = new THREE.WebGL3DRenderTarget(N, N, N, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false });
  const t = rt.texture;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: NOISE_FRAG, uniforms: { uZ: { value: 0 } }, depthTest: false, depthWrite: false,
  });
  const q = new FullScreenQuad(mat), prev = renderer.getRenderTarget();
  for (let z = 0; z < N; z++) {
    mat.uniforms.uZ.value = (z + 0.5) / N;
    renderer.setRenderTarget(rt, z);
    q.render(renderer);
  }
  renderer.setRenderTarget(prev);
  mat.dispose(); q.dispose();
  return rt;
}

const PHOTO_W = 4096;
export const CLOUD_PHOTO_GLSL = `
uniform sampler2D tCloudPhoto;
uniform vec4 uPhoto;
uniform vec3 uPhotoLit, uPhotoShade;
vec4 photoClouds(vec3 dir, float pixAngle) {
  float up = asin(clamp(dir.y, 0.0, 1.0)) / 1.5707963;
  vec4 p = textureLod(tCloudPhoto, vec2(atan(dir.x, dir.z) / 6.2831853 + uPhoto.y, up), log2(max(pixAngle * ${(PHOTO_W / (2 * Math.PI)).toFixed(1)}, 1.0)));
  float a = smoothstep(uPhoto.z, uPhoto.z + 0.9, p.a) * step(0.0, dir.y), l = 4.0 * p.r * p.r;
  return vec4((uPhotoShade * min(l, 0.45) + uPhotoLit * max(l - 0.45, 0.0)) * a, 1.0 - a);
}`;
const photoUniforms = { tCloudPhoto: { value: null }, uPhoto: { value: new THREE.Vector4(0, 0, 0, 0) }, uPhotoLit: { value: new THREE.Vector3() }, uPhotoShade: { value: new THREE.Vector3() } };

export function loadCloudPhoto(base) {
  return fetch(`${base}sky/cumulus.webp`)
    .then(r => { if (!r.ok) throw new Error(`cumulus.webp: ${r.status}`); return r.blob(); })
    .then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' }))
    .then(img => {
      const t = new THREE.Texture(img);
      t.flipY = false; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
      t.needsUpdate = true;
      photoUniforms.tCloudPhoto.value = t;
      return t;
    })
    .catch(e => { console.warn('cloud photo unavailable, drawn clouds stand in', e); return null; });
}

const COMP_FRAG = `
uniform sampler2D tClouds;
uniform vec2 uTexel;
uniform mat4 uInvViewProj;
uniform vec3 uCam;
uniform float uPixAngle;
varying vec2 vUv;
${CLOUD_PHOTO_GLSL}
void main() {
  if (uPhoto.x > 0.999) {
    vec4 wp = uInvViewProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
    gl_FragColor = photoClouds(normalize(wp.xyz / wp.w - uCam), uPixAngle);
    return;
  }
  vec2 o = uTexel * 0.5;
  gl_FragColor = 0.25 * (texture2D(tClouds, vUv + vec2(-o.x, -o.y)) + texture2D(tClouds, vUv + vec2(o.x, -o.y))
    + texture2D(tClouds, vUv + vec2(-o.x, o.y)) + texture2D(tClouds, vUv + vec2(o.x, o.y)));
}`;
export const cloudCompMaterial = () => ({ fragmentShader: COMP_FRAG, uniforms: { tClouds: { value: null }, uTexel: { value: new THREE.Vector2() }, uInvViewProj: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uPixAngle: { value: 0.001 }, ...photoUniforms } });

const MARCH_FRAG = `
precision highp float;
precision highp sampler3D;
${CLOUD_GLSL}
${CLOUD_PHOTO_GLSL}
uniform sampler3D tShape;
uniform sampler2D tLUT, tPrev, tDepth;
uniform mat4 uInvViewProj, uPrevViewProj;
uniform vec3 uCam, uLight, uLightCol, uAmbTop, uAmbBot, uOvercastCol, uHazeCol;
uniform float uOvercast, uFury;
uniform vec4 uBolt;
uniform vec2 uWind3, uTexel;
uniform float uFrame, uDensity, uBlend, uHaze, uSteps, uSunGain, uPixAngle;
varying vec2 vUv;
const float BASE = ${BASE.toFixed(1)}, TOP = ${TOP.toFixed(1)};
vec3 lut(vec3 d) {
  float el = asin(clamp(d.y, -1.0, 1.0));
  float t = sign(el) * sqrt(abs(el) / 1.5707963);
  return texture2D(tLUT, vec2(fract(atan(d.x, d.z) / 6.2831853), t * 0.5 + 0.5)).rgb;
}
float cTop = 0.3;
float cMass = 0.5, cHeavy = 0.5, cLump = 0.5;
bool cKeep = false;
vec2 rolled(vec2 xz) { return vec2(dot(xz, vec2(0.8, 0.6)) * 0.55, dot(xz, vec2(-0.6, 0.8))); }
float massAt(vec2 xz) { return smoothstep(0.34, 0.66, textureLod(tCloudCover, (xz + uCloudMap.xy) / ${(CELL * NOISE_CELLS * 4.5).toFixed(1)} + 0.31, 0.0).r); }
float cRaw = 1.0;
float cLod = 0.0;
float bump(float v) { return clamp((v - 0.3) * 1.8, 0.0, 1.0); }
float density(vec3 p, float detail) {
  float h = (p.y - BASE) / (TOP - BASE);
  if (h < 0.0 || h > 1.0) return 0.0;
  float raw = (textureLod(tCloudCover, (p.xz + uCloudMap.xy) / ${(CELL * NOISE_CELLS).toFixed(1)}, 0.0).r - 1.0 + uCloudMap.z) / 0.3;
  if (raw < 0.01) return 0.0;
  cRaw = raw;
  float tall = 0.3 + 0.55 * uCloudMap.z * uCloudMap.z, y = max(h - 0.01, 0.0) / tall;
  cTop = min(raw, 1.0) * tall;
  float body = (min(raw, 1.5) * 1.3 - y * 0.5 - y * y * 0.9) * smoothstep(0.0, 0.015, h);
  if (uOvercast > 0.0) {
    if (!cKeep) {
      vec2 r = rolled(p.xz + uWind3);
      vec4 l0 = textureLod(tShape, vec3(r / 7400.0, 0.2), 0.0), l1 = textureLod(tShape, vec3((r.yx + l0.ba * 420.0) / 3100.0, 0.7), 0.0);
      cMass = massAt(p.xz);
      cLump = smoothstep(0.26, 0.7, l0.g * 0.62 + l1.g * 0.38);
      cHeavy = clamp(cMass * 0.62 + cLump * 0.38 + (l1.b - 0.45) * 0.26 + (l1.a - 0.45) * 0.2, 0.0, 1.0);
    }
    float full = smoothstep(0.55, 1.0, uOvercast), hang = 0.005 + (1.0 - cLump) * (0.06 + 0.06 * uFury) + (1.0 - cMass) * 0.03;
    float slab = mix(-0.75 + 1.9 * cMass, 0.55 + 0.95 * cMass, full) - y * mix(1.6, 1.25 - 0.4 * cMass, full);
    body = max(body, uOvercast * slab * smoothstep(hang, hang + 0.03, h));
  }
  if (body <= 0.0) return 0.0;
  vec3 q = vec3(p.x + uWind3.x, p.y, p.z + uWind3.y);
  float up = clamp(y * 2.5, 0.0, 1.0);
  float carve = bump(1.0 - textureLod(tShape, q / 900.0, cLod - 2.0).g) * 0.35;
  if (detail > 0.0) {
    float mid = dot(textureLod(tShape, q / 450.0 + 0.37, cLod - 1.0).gba, vec3(0.62, 0.28, 0.1));
    float fine = dot(textureLod(tShape, q / 180.0, cLod + 0.4).gba, vec3(0.55, 0.3, 0.15));
    carve += bump(1.0 - mid) * 0.4 + bump(mix(fine, 1.0 - fine, up)) * 0.2;
  } else carve += 0.21;
  carve *= (1.0 - 0.4 * smoothstep(0.5, 1.2, body)) * mix(0.7, 1.0, up);
  return clamp((body - carve) / (1.0 - carve) * 4.0 * mix(0.3, 1.0, smoothstep(0.05, 0.5, raw)), 0.0, 1.0);
}
float hg(float mu, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * 3.14159265 * pow(1.0 + g2 - 2.0 * g * mu, 1.5)); }
void main() {
  float sky = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = (vec2(float(i & 1), float(i >> 1)) - 0.5) * uTexel;
    sky = max(sky, step(0.9999985, texture2D(tDepth, vUv + o).r));
  }
  vec4 ndc = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 wp = uInvViewProj * ndc;
  vec3 dir = normalize(wp.xyz / wp.w - uCam);
  vec4 res = vec4(0.0, 0.0, 0.0, 1.0);
  if (uPhoto.x > 0.999) { gl_FragColor = sky > 0.0 ? photoClouds(dir, uPixAngle) : res; return; }
  if (sky > 0.0 && dir.y > -0.03) {
    float topY = BASE + (TOP - BASE) * min(0.3 + 0.55 * uCloudMap.z * uCloudMap.z, 1.0);
    float t0 = (BASE - uCam.y) / max(dir.y, 1e-4), t1 = (topY - uCam.y) / max(dir.y, 1e-4);
    if (dir.y < 1e-4) { t0 = 0.0; t1 = 0.0; }
    t1 = min(t1, min(t0 + 14000.0, 42000.0));
    if (t1 > t0) {
      float n = uSteps * mix(1.0, 1.5, smoothstep(3000.0, 12000.0, t1 - t0));
      float dt = (t1 - t0) / n;
      float jit = fract(cHash(gl_FragCoord.xy * 0.731) + uFrame * 0.6180340);
      float t = t0 + dt * jit;
      float detail = 1.0 - smoothstep(6000.0, 14000.0, t0);
      float mu = dot(dir, uLight);
      float ph0 = hg(mu, 0.72) * 0.65 + hg(mu, -0.2) * 0.35;
      float ph1 = hg(mu, 0.36) * 0.65 + hg(mu, -0.1) * 0.35;
      float ph2 = 1.0 / (4.0 * 3.14159265);
      vec3 col = vec3(0.0); float T = 1.0, dsum = 0.0, tw = 0.0;
      for (int i = 0; i < 144; i++) {
        if (float(i) >= n || T < 0.02) break;
        vec3 p = uCam + dir * t;
        cLod = log2(max(t * uPixAngle / 3.75, 1.0));
        float d = density(p, detail) * uDensity, top = cTop, deep = mix(1.0, mix(1.9, 0.36 - 0.17 * uFury, smoothstep(0.2 - 0.1 * uFury, 0.74 - 0.1 * uFury, cHeavy)), uOvercast);
        if (d > 0.002) {
          float od = 0.0, ls = 22.0, at = 0.0;
          cKeep = true;
          for (int j = 0; j < 6; j++) { od += density(p + uLight * (at + ls * jit), j < 3 ? detail : 0.0) * uDensity * ls; at += ls; ls *= 1.75; }
          cKeep = false;
          float sigma = 0.026;
          float tau = od * sigma;
          float sun = exp(-tau) * ph0 + 0.5 * exp(-tau * 0.4) * ph1 + 0.25 * exp(-tau * 0.16) * ph2;
          float powder = 1.0 - exp(-tau * 2.0);
          float hr = clamp((p.y - BASE) / max(top * (TOP - BASE), 60.0), 0.0, 1.0);
          vec3 S = uLightCol * sun * mix(1.0, powder, 0.5) * uSunGain + mix(uAmbBot, uAmbTop, hr) * (0.25 + 0.75 * hr * hr) * deep;
          if (uBolt.w > 0.001) { vec3 bd = p - uBolt.xyz; float r2 = dot(bd, bd); S += vec3(0.6, 0.72, 1.0) * uBolt.w * (2.2 * exp(-r2 / 1.1e6) + 0.5 * exp(-r2 / 1.2e7)); }
          float ext = exp(-d * sigma * dt);
          col += T * S * (1.0 - ext);
          T *= ext;
          dsum += t * (1.0 - ext); tw += 1.0 - ext;
        }
        t += dt;
      }
      float dist = tw > 0.0 ? dsum / tw : t0;
      float fog = 1.0 - exp(-dist * uHaze);
      vec3 hz = mix(uHazeCol, uOvercastCol * (0.6 + 0.4 * max(dir.y, 0.0)), smoothstep(0.0, 0.3, dir.y));
      col = mix(col, mix(lut(dir), hz, uOvercast) * (1.0 - T), fog);
      res = vec4(col, max(T - 0.02, 0.0) / 0.98);
    }
  }
  if (uPhoto.x > 0.0 && sky > 0.0) res = mix(res, photoClouds(dir, uPixAngle), uPhoto.x);
  if (uFury > 0.01 && sky > 0.0 && dir.y > -0.03 && dir.y < 0.4) {
    vec2 flat2 = dir.xz / max(length(dir.xz), 1e-3);
    for (int i = 0; i < 3; i++) {
      float D = i == 0 ? 3200.0 : i == 1 ? 5600.0 : 9500.0;
      vec2 at = uCam.xz + flat2 * D;
      float y = uCam.y + D * dir.y / max(length(dir.xz), 1e-3), k = massAt(at + vec2(1700.0, 900.0));
      float lean = (BASE - y) * 0.22, n = textureLod(tCloudCover, vec2(dot(at, vec2(-flat2.y, flat2.x)) + lean, float(i) * 777.0) / 21000.0, 0.0).r;
      float veil = smoothstep(0.42, 0.8, k) * smoothstep(0.3, 0.62, n) * (1.0 - smoothstep(BASE * 0.7, BASE * 1.05, y)) * uFury * 0.62;
      vec3 grey = uOvercastCol * 0.5 + uHazeCol * 0.12 * float(i);
      res.rgb = mix(res.rgb, grey, veil); res.a *= 1.0 - veil;
    }
  }
  vec4 pp = uPrevViewProj * vec4(uCam + dir * 2000.0, 1.0);
  vec2 puv = pp.xy / pp.w * 0.5 + 0.5;
  if (uBlend < 1.0 && pp.w > 0.0 && all(greaterThan(puv, vec2(0.0))) && all(lessThan(puv, vec2(1.0)))) {
    res = mix(texture2D(tPrev, puv), res, uBlend);
  }
  gl_FragColor = res;
}`;

const PROBE_N = 48, SUN_TURN = 214.23 / 360;

export class Clouds {
  constructor(renderer, sky) {
    this.renderer = renderer;
    this.sky = sky;
    this.enabled = true;
    this.scale = 0.25;
    this.steps = 48;
    this.noise = makeNoise3D(renderer);
    const opt = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.rts = [new THREE.WebGLRenderTarget(1, 1, opt), new THREE.WebGLRenderTarget(1, 1, opt)];
    this.idx = 0;
    this.frame = 0;
    this.reset = true; this.rush = 0;
    this.wind = new THREE.Vector2();
    this.prevViewProj = new THREE.Matrix4();
    this.mat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: MARCH_FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        ...cloudUniforms(), ...photoUniforms,
        tShape: { value: this.noise.texture }, tLUT: { value: sky.lut.texture }, tPrev: { value: null }, tDepth: { value: null },
        uInvViewProj: { value: new THREE.Matrix4() }, uPrevViewProj: { value: new THREE.Matrix4() },
        uCam: { value: new THREE.Vector3() }, uLight: { value: new THREE.Vector3(0, 1, 0) }, uLightCol: { value: new THREE.Vector3(1, 1, 1) },
        uAmbTop: { value: new THREE.Vector3(0.3, 0.35, 0.45) }, uAmbBot: { value: new THREE.Vector3(0.2, 0.2, 0.25) }, uOvercast: { value: 0 }, uFury: { value: 0 }, uBolt: { value: new THREE.Vector4(0, 0, 0, 0) }, uOvercastCol: { value: new THREE.Vector3() }, uHazeCol: { value: new THREE.Vector3() },
        uWind3: { value: new THREE.Vector2() }, uTexel: { value: new THREE.Vector2() },
        uFrame: { value: 0 }, uDensity: { value: 1 }, uBlend: { value: 1 }, uHaze: { value: 0.00004 }, uSteps: { value: 48 }, uSunGain: { value: 10 }, uPixAngle: { value: 0.003 },
      },
    });
    this.quad = new FullScreenQuad(this.mat);
    this.width = 1; this.height = 1;
    this.cube = null;
  }
  get ready() { return !!this.renderer.properties.get(this.mat).currentProgram?.isReady(); }
  skyCube(at) {
    const r = this.renderer, u = this.mat.uniforms;
    if (!this.ready) return null;
    if (!this.cube) {
      const rt = new THREE.WebGLCubeRenderTarget(PROBE_N, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      const cam = new THREE.CubeCamera(1, 10, rt), clear = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      cam.coordinateSystem = r.coordinateSystem; cam.updateCoordinateSystem(); cam.updateMatrixWorld(true);
      clear.needsUpdate = true;
      this.cube = { rt, clear, faces: cam.children.map(c => new THREE.Matrix4().multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse)) };
    }
    const { rt, clear, faces } = this.cube, prev = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel();
    u.uCam.value.copy(at);
    this.blow();
    u.uTexel.value.set(1 / PROBE_N, 1 / PROBE_N);
    u.uFrame.value = 0; u.uBlend.value = 1; u.uSteps.value = 40; u.uPixAngle.value = 2 / PROBE_N;
    u.tDepth.value = clear; u.tPrev.value = null;
    faces.forEach((m, i) => {
      if (i === 3) return;
      u.uInvViewProj.value.makeTranslation(at.x, at.y, at.z).multiply(m);
      r.setRenderTarget(rt, i);
      this.quad.render(r);
    });
    r.setRenderTarget(prev, face, mip);
    return rt.texture;
  }
  picture(light, lit, amb, overcast, cover) {
    const u = photoUniforms, g = 0.2126 * amb.x + 0.7152 * amb.y + 0.0722 * amb.z;
    u.uPhoto.value.set(u.tCloudPhoto.value ? 1 - THREE.MathUtils.smoothstep(overcast, 0.02, 0.3) : 0, SUN_TURN - Math.atan2(light.x, light.z) / (2 * Math.PI) + 0.03 * Math.sin((this.wind.x + this.wind.y) / 9000), Math.max(0, 0.5 - cover) * 1.4, 0);
    u.uPhotoLit.value.copy(lit).multiplyScalar(0.42);
    u.uPhotoShade.value.setScalar(g).lerp(amb, 0.4).multiplyScalar(0.72).addScaledVector(lit, 0.04);
  }
  compose(u, camera, height) {
    u.uInvViewProj.value.copy(this.mat.uniforms.uInvViewProj.value); u.uCam.value.copy(camera.position);
    u.uPixAngle.value = 2 * Math.tan(camera.fov * Math.PI / 360) / height;
  }
  blow() { this.mat.uniforms.uWind3.value.set(mod(this.wind.x * 1.35 + ORIGIN.x, 3600), mod(this.wind.y * 1.35 + ORIGIN.z, 3600)); }
  get texture() { return this.rts[this.idx].texture; }
  setSize(w, h) {
    const cw = Math.max(1, Math.round(w * this.scale)), ch = Math.max(1, Math.round(h * this.scale));
    if (cw === this.width && ch === this.height) return;
    this.width = cw; this.height = ch;
    for (const rt of this.rts) rt.setSize(cw, ch);
    this.reset = true;
  }
  update(dt, windX, windZ) {
    this.wind.x += windX * dt; this.wind.y += windZ * dt;
    const P = CELL * NOISE_CELLS;
    CLOUD.map.x = mod(this.wind.x + ORIGIN.x, P); CLOUD.map.y = mod(this.wind.y + ORIGIN.z, P);
  }
  render(camera, depthTexture) {
    const u = this.mat.uniforms, r = this.renderer;
    _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uInvViewProj.value.copy(_vp).invert();
    u.uPrevViewProj.value.copy(this.reset ? _vp : this.prevViewProj);
    u.uCam.value.copy(camera.position);
    this.blow();
    u.uTexel.value.set(1 / this.width, 1 / this.height);
    u.uFrame.value = this.frame++ % 1024;
    u.uBlend.value = this.reset ? 1 : 0.06 + 0.5 * this.rush;
    this.rush = Math.max(0, this.rush - 0.08);
    u.uSteps.value = this.steps;
    u.uPixAngle.value = 2 * Math.tan(camera.fov * Math.PI / 360) / this.height;
    u.tDepth.value = depthTexture;
    u.tPrev.value = this.rts[this.idx].texture;
    this.idx = 1 - this.idx;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.rts[this.idx]);
    this.quad.render(r);
    r.setRenderTarget(prev);
    this.prevViewProj.copy(_vp);
    this.reset = false;
  }
}
const _vp = new THREE.Matrix4();
