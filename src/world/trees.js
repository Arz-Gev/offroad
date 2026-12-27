import { slices, runAll } from './slices.js';
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { MAP_SIZE } from './terrain.js';
import { SURFACES } from '../vehicle/tire.js';
import { makeFoliageAtlas, BARK } from './foliage.js';
import { TREE_KINDS, TREE_TWINS, twinOf } from './treeKinds.js';
import { PAT_GLSL, PAT, PAT_PERIOD } from './origin.js';

export const SUB_FADE = [220, 260];
import { woodOf, woodMaterial, patchBark, plainWoodMaterial, endGrainMaterial, woodLength, BARK_BAKE_VERT, BARK_BAKE_FRAG } from './bark.js';
import { ColliderStream } from './colliderStream.js';
import { SHADOW_LAYER } from '../render/cascadeShadow.js';
import { CLOUD } from './clouds.js';
import { LEAF_PARS, LEAF_PATH_GLSL, leafLightsBegin, crownOf, LEAF_SKY } from './leafLight.js';
import { WIND_FIELD_GLSL, SWAY_PARS, SWAY_OUT, windUniforms, swayMaterial } from './wind.js';
import { SOIL, SOIL_GLSL } from '../render/soilMap.js';
import { BEND, BEND_GLSL } from './bend.js';
import { Timber, tagOf } from './timber.js';
import { instancePart } from './movers.js';

const HALF = MAP_SIZE / 2;
const VIEWS = 8, CELL_W = 256, CELL_H = 512;
const CHUNK = 32, CN = MAP_SIZE / CHUNK;

const LEAF_LOD = { off: [6, 26, 0.32, 0.17], low: [6, 26, 0.36, 0.19], medium: [9, 32, 0.62, 0.32], high: [12, 36, 0.95, 0.42], ultra: [20, 48, 1, 0.55] };
const CROWN_PARTS = 3, FADE_FROM = 0.92;
const TWIGS = { off: 12, low: 14, medium: 22, high: 32, ultra: 60 };
const TREE_LEAN = 0.6;
const WIND_GLSL = `
#define TREE_LEAN ${TREE_LEAN.toFixed(3)}
uniform vec4 uWind;
${WIND_FIELD_GLSL}
${PAT_GLSL}${SOIL_GLSL}${BEND_GLSL}attribute float aWind;
attribute vec4 aFlex;
vec3 windBlow(vec3 objPos, float w, float t) {
  vec3 ip = instanceMatrix[3].xyz;
  vec2 pq = ip.xz + uPat;
  float ph = dot(pq, vec2(0.070563, 0.113515));
  float gust = windGust(pq, t - 0.5);
  float sway = 0.75 + 0.25 * sin(t * 0.85 + ph) + 0.12 * sin(t * 1.9 + ph * 1.7);
  vec3 ww = vec3(uWind.x, 0.0, uWind.y) * uWind.z * gust * sway * w * TREE_LEAN;
  float bph = dot(objPos, vec3(0.9, 0.55, 0.75)) + ph, bough = sin(t * 2.1 + bph) + 0.4 * sin(t * 3.3 + bph * 1.6);
  ww += vec3(uWind.x * 0.5, 0.4, uWind.y * 0.5) * uWind.z * gust * bough * w * w * 0.16;
  ww += vec3(sin(t * 5.3 + dot(objPos, vec3(2.1, 1.7, 2.9)) + ph), sin(t * 4.1 + dot(objPos, vec3(1.3, 2.3, 1.1))), cos(t * 4.7 + dot(objPos, vec3(2.7, 1.1, 1.9)))) * (0.025 + 0.05 * gust) * w * w * uWind.z;
  return ww;
}
vec3 windOffset(vec3 ww) {
  float s2 = dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);
  return (transpose(mat3(instanceMatrix)) * ww) / s2;
}
vec2 treeSpot() {
  vec2 at = instanceMatrix[3].xz + uPat;
  if (aFlex.w < 0.0) { float q = -aFlex.w - 1.0, b = floor(q / 2048.0); at -= vec2(q - b * 2048.0, b) / 64.0 - 16.0; }
  return at;
}
vec3 treeFlex(vec3 p, float t) {
  vec3 o = vec3(0.0);
  float sc = length(instanceMatrix[0].xyz), h = p.y * sc;
  if (dot(aFlex.xyz, aFlex.xyz) > 1e-7) {
    float ph = dot(p, vec3(2.3, 1.1, 1.7));
    o.xz += aFlex.xy * h * h * 0.01;
    o += vec3(sin(t * 27.0 + ph), 0.6 * sin(t * 31.0 + ph * 1.3), cos(t * 24.0 + ph * 0.8)) * (aFlex.z * aWind * aWind * 0.22);
  }
  if (uBend.z > 0.0 && h < 4.8 && aFlex.w > 0.5) {
    vec4 b = bendAt((instanceMatrix * vec4(p, 1.0)).xz, uPat);
    float k = smoothstep(4.8, 1.8, h) * smoothstep(0.35, 1.3, length(p.xz) * sc);
    vec2 q = bendShake(b, t, h) * k;
    o += vec3(q.x, -0.22 * dot(q, q), q.y) * 0.75;
  }
  return o;
}
`;

export const NO_FLIP_NORMAL = THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '');

const FADE_GLSL = `
uniform vec2 uFade;
uniform vec3 uViewPos;
varying float vTreeDist;
float ditherHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;

const WIDE_GLSL = `
float treeWide(vec2 at) {
  vec3 q = fract(vec3(floor(mod(at, ${PAT_PERIOD.toFixed(1)}) * 2.0).yxx) * vec3(0.0973, 0.1031, 0.1099));
  q += dot(q, q.yzx + 19.19);
  return 0.84 + 0.34 * fract((q.x + q.y) * q.z);
}`;

const CARD_LOD_GLSL = `
attribute vec4 aCard;
uniform vec4 uLeafLod;
vec3 cardLod(float dist) {
  float keep = mix(uLeafLod.z, uLeafLod.w, smoothstep(uLeafLod.x, uLeafLod.y, dist));
  return aCard.xyz * (clamp((keep * 1.09 - aCard.w) * 12.0, 0.0, 1.0) / sqrt(keep) - 1.0);
}`;

const HASH_GLSL = 'float leafHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }';
const GRAIN_GLSL = `
${HASH_GLSL}
vec2 leafGrain(vec2 uv, vec2 size) {
  vec2 q = uv * size, dx = dFdx(q), dy = dFdy(q);
  float l = max(0.5 * log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-6)), 0.0), l0 = floor(l);
  return vec2(mix(leafHash(floor(q / exp2(l0))), leafHash(floor(q / exp2(l0 + 1.0)) + 71.0), l - l0) - 0.5, smoothstep(0.7, 2.4, l));
}`;

const TINT_GLSL = `
vec3 treeTint(vec2 at) {
  vec3 q = fract(vec3(floor(mod(at, ${PAT_PERIOD.toFixed(1)}) * 2.0).xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  vec2 h = fract((q.xx + q.yz) * q.zy);
  return mix(vec3(0.9, 0.98, 1.06), vec3(1.12, 1.02, 0.88), h.x) * (0.8 + 0.4 * h.y);
}`;

function patchTreeMaterial(mat, kind, uniforms, opts = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const lift = opts.height !== undefined;
    if (lift) sh.uniforms.uTreeH = { value: opts.height };
    if (opts.wood) patchBark(sh, opts.wood);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + WIND_GLSL + FADE_GLSL + WIDE_GLSL + (opts.lod ? CARD_LOD_GLSL : '') + (lift ? 'uniform float uTreeH;\nvarying float vTreeLift;\n' : ''))
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vTreeDist = distance(instanceMatrix[3].xyz, uViewPos);${opts.lod ? '\ntransformed += cardLod(vTreeDist);' : ''}
if (aFlex.w < 0.5) vTreeDist = 0.0;
transformed.xz *= treeWide(treeSpot());
vec3 blown = aFlex.w > 0.5 ? windBlow(position, aWind, uWind.w) : vec3(0.0);
transformed += windOffset(blown + treeFlex(position, uWind.w));${lift ? '\nvTreeLift = smoothstep(0.25, 0.9, position.y / uTreeH);' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
#ifdef SWAY
setSway(uSway.x > 0.0 && aFlex.w > 0.5 ? blown - windBlow(position, aWind, uWind.w - uSway.x) : vec3(0.0), mvPosition.xyz);
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FADE_GLSL + SWAY_PARS + (lift ? 'varying float vTreeLift;\n' : ''))
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>' + SWAY_OUT)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (ditherHash(gl_FragCoord.xy) < smoothstep(uFade.x, uFade.y, vTreeDist)) discard;${lift ? '\ngiLift = vTreeLift;' : ''}`);
    const own = opts.lod && !opts.translucent ? 'varying vec3 vViewPosition;\n' : '';
    if (own) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + own).replace('#include <project_vertex>', '#include <project_vertex>\nvViewPosition = -mvPosition.xyz;');
    if (opts.lod) sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uSee;\nuniform float uCore;\n' + own + GRAIN_GLSL)
      .replace('#include <alphatest_fragment>', `if (uSee.w > 0.0) {
  float along = -dot(vViewPosition, uSee.xyz), off = length(vViewPosition + along * uSee.xyz) / (0.45 + 0.2 * along);
  if (along < uSee.w && ditherHash(gl_FragCoord.xy) > smoothstep(0.75, 1.15, off) + smoothstep(uSee.w - 1.0, uSee.w, along)) discard;
}
{
  vec2 gr = leafGrain(vMapUv, vec2(textureSize(map, 0)));
  float edge = alphaTest + (gr.x + 0.1) * 1.35 * gr.y, soft = 0.5 * fwidth(diffuseColor.a) + 1e-4;
#ifdef ALPHA_TO_COVERAGE
  diffuseColor.a = smoothstep(edge - soft, edge + soft, diffuseColor.a);
  if (diffuseColor.a < 0.02) discard;
#else
  if (diffuseColor.a < edge + uCore * (1.3 * soft + 0.01)) discard;
#endif
  diffuseColor.rgb *= 1.0 + gr.x * gr.y;
}`);
    if (opts.translucent) {
      const cr = opts.crown;
      sh.uniforms.uCrownSun = { value: CLOUD.sun };
      sh.uniforms.uCrown = { value: new THREE.Vector4(cr.cy, cr.rx, cr.ry, cr.sigma) };
      sh.uniforms.uCrownLet = { value: cr.through };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
uniform vec4 uCrownSun, uCrown;
varying vec3 vTint;
${TINT_GLSL}
varying vec2 vLeaf;
${LEAF_PATH_GLSL}`)
        .replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
{
  float lsc = length(instanceMatrix[0].xyz);
  vec3 lo = normalize(transpose(mat3(instanceMatrix)) * uCrownSun.xyz);
  vec3 lc = vec3(0.0, uCrown.x, 0.0), lr = uCrown.yzy;
  float lp = leafPath(position, lo, lc, lr) * lsc;
  vLeaf = vec2(lp, min(length((position - lc) / lr), 1.0));
  vTint = treeTint(treeSpot());
#ifdef USE_SHADOWMAP
  vSunPush = lp + 1.2 * lsc;
#endif
}`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', NO_FLIP_NORMAL)
        .replace('#include <common>', '#include <common>\nuniform vec4 uCrown;\nuniform float uCrownLet;\nvarying vec2 vLeaf;\nvarying vec3 vTint;\n' + LEAF_PARS)
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vTint;')
        .replace('#include <lights_fragment_begin>', 'leafSelf = exp(-uCrown.w * vLeaf.x); leafThrough = uCrownLet;\n' + leafLightsBegin())
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= ${LEAF_SKY.toFixed(2)} * (0.68 + 0.32 * vLeaf.y * vLeaf.y); reflectedLight.indirectSpecular *= 0.6;`);
    }
  };
  mat.customProgramCacheKey = () => 'tree-' + kind + (opts.wood ? '-w' + opts.wood.key : '') + '-flex';
}

function shadowCrown(geo, every = 4, scale = 1.9) {
  const P = geo.attributes.position, N = geo.attributes.normal, UV = geo.attributes.uv, W = geo.attributes.aWind;
  const cards = P.count / 4, keep = Math.ceil(cards / every);
  const pos = new Float32Array(keep * 12), nor = new Float32Array(keep * 12), uvs = new Float32Array(keep * 8), wind = new Float32Array(keep * 4), idx = [];
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  let k = 0;
  for (let i = 0; i < cards; i += every, k++) {
    c.set(0, 0, 0);
    for (let j = 0; j < 4; j++) c.add(v.fromBufferAttribute(P, i * 4 + j));
    c.multiplyScalar(0.25);
    for (let j = 0; j < 4; j++) {
      const a = i * 4 + j, b = k * 4 + j;
      v.fromBufferAttribute(P, a).sub(c).multiplyScalar(scale).add(c);
      pos.set([v.x, v.y, v.z], b * 3);
      nor.set([N.getX(a), N.getY(a), N.getZ(a)], b * 3);
      uvs.set([UV.getX(a), UV.getY(a)], b * 2);
      wind[b] = W.getX(a);
    }
    const o = k * 4;
    idx.push(o, o + 2, o + 1, o + 2, o + 3, o + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('aWind', new THREE.BufferAttribute(wind, 1));
  g.setIndex(idx);
  return g;
}

const BAKE_VERT = `
varying vec2 vUv; varying vec3 vN; varying vec3 vCol;
void main() {
  vUv = uv; vN = normal; vCol = vec3(1.0);
#ifdef USE_COLOR
  vCol = color;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const BAKE_FRAG = `
uniform sampler2D tMap; uniform float uMode, uAlphaTest; uniform vec3 uTint;
varying vec2 vUv; varying vec3 vN; varying vec3 vCol;
${HASH_GLSL}
void main() {
  vec4 c = texture2D(tMap, vUv);
  vec2 q = vUv * vec2(textureSize(tMap, 0));
  float gr = mix(leafHash(floor(q / 18.0)), leafHash(floor(q / 41.0) + 71.0), 0.5) - 0.5;
  if (c.a < uAlphaTest + (gr + 0.1) * 1.8) discard;
  c.rgb *= 1.0 + 1.1 * gr;
  vec3 n = normalize(vN);
  gl_FragColor = uMode < 0.5 ? vec4(c.rgb * uTint * vCol, 1.0) : vec4(n * 0.5 + 0.5, 1.0);
}`;

const SS = 4;
const SHRINK_FRAG = `
uniform sampler2D tSrc; uniform float uMode; uniform vec2 uAt;
void main() {
  ivec2 b = ivec2(gl_FragCoord.xy - uAt) * ${SS};
  vec4 s = vec4(0.0), one = vec4(0.0);
  for (int y = 0; y < ${SS}; y++) for (int x = 0; x < ${SS}; x++) {
    ivec2 at = b + ivec2(x, y);
    vec4 q = texelFetch(tSrc, at, 0);
    s += vec4(q.rgb, 1.0) * q.a;
    float h = q.a * (0.01 + fract(sin(dot(vec2(at), vec2(12.9898, 78.233))) * 43758.5453));
    if (h > one.a) one = vec4(q.rgb, h);
  }
  vec3 c = mix(s.rgb / max(s.a, 1e-3), one.rgb, 0.6);
  if (uMode > 0.5) c = normalize(c * 2.0 - 1.0 + vec3(0.0, 1e-4, 0.0)) * 0.5 + 0.5;
  gl_FragColor = s.a > 0.0 ? vec4(c, s.a / ${(SS * SS).toFixed(1)}) : vec4(0.0);
}`;
const PAD_FRAG = `
uniform sampler2D tSrc; uniform int uStep;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), hi = textureSize(tSrc, 0) - 1;
  vec4 c = texelFetch(tSrc, p, 0);
  if (c.a < 0.004) {
    vec4 s = vec4(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec4 q = texelFetch(tSrc, clamp(p + ivec2(x, y) * uStep, ivec2(0), hi), 0);
      s += vec4(q.rgb, 1.0) * step(0.004, q.a);
    }
    if (s.a > 0.0) c = vec4(s.rgb / s.a, 0.008);
  }
  gl_FragColor = c;
}`;
function padEdges(renderer, rt) {
  const tmp = new THREE.WebGLRenderTarget(rt.width, rt.height, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  tmp.texture.colorSpace = rt.texture.colorSpace;
  const mat = new THREE.ShaderMaterial({ vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: PAD_FRAG, uniforms: { tSrc: { value: null }, uStep: { value: 1 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const quad = new FullScreenQuad(mat);
  [1, 1, 2, 3, 6, 12].forEach((step, k) => {
    mat.uniforms.tSrc.value = (k % 2 ? tmp : rt).texture; mat.uniforms.uStep.value = step;
    renderer.setRenderTarget(k % 2 ? rt : tmp); quad.render(renderer);
  });
  mat.dispose(); quad.dispose(); tmp.dispose();
}

function crownTop(v) {
  const p = v.geo.crown.getAttribute('position');
  let y = v.geo.height;
  for (let i = 0; i < p.count; i++) y = Math.max(y, p.getY(i));
  return y * 1.02;
}

function impostorWidth(v) {
  const p = v.geo.crown.getAttribute('position');
  let r = 0;
  for (let i = 0; i < p.count; i++) r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i)));
  return Math.max(0.5, (2 * r * 1.04) / v.top);
}

function bakeImpostors(renderer, variants) {
  const rows = variants.length;
  const W = VIEWS * CELL_W, Hh = rows * CELL_H;
  const mk = (srgb) => {
    const rt = new THREE.WebGLRenderTarget(W, Hh, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    rt.texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    rt.texture.anisotropy = 4;
    return rt;
  };
  const albedo = mk(true), normal = mk(false);
  const big = new THREE.WebGLRenderTarget(CELL_W * SS, CELL_H * SS, { depthBuffer: true, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const shrink = new THREE.ShaderMaterial({ vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: SHRINK_FRAG, uniforms: { tSrc: { value: big.texture }, uMode: { value: 0 }, uAt: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const quad = new FullScreenQuad(shrink);
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const spent = [];
  const prevRT = renderer.getRenderTarget();
  const prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  for (const [rt, mode] of [[albedo, 0], [normal, 1]]) {
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    for (let r = 0; r < rows; r++) {
      const v = variants[r], shell = crownOf(v.kind, v.geo);
      const mats = [
        new THREE.ShaderMaterial({ vertexShader: BARK_BAKE_VERT, fragmentShader: BARK_BAKE_FRAG, side: THREE.DoubleSide, defines: { ...v.wood.defines }, uniforms: { ...v.wood.uniforms, tMap: { value: v.wood.map }, uMode: { value: mode }, uCrown: { value: new THREE.Vector3(shell.cy, shell.rx, shell.ry) }, uTint: { value: v.wood.tint } } }),
        new THREE.ShaderMaterial({ vertexShader: BAKE_VERT, fragmentShader: BAKE_FRAG, side: THREE.DoubleSide, uniforms: { tMap: { value: v.atlas }, uMode: { value: mode }, uAlphaTest: { value: 0.45 }, uTint: { value: new THREE.Color(1, 1, 1) } }, vertexColors: !!v.geo.crown.attributes.color }),
      ];
      const t = new THREE.Mesh(v.geo.trunk, mats[0]), c = new THREE.Mesh(v.geo.crown, mats[1]);
      scene.add(t, c);
      const H = v.top, hw = H * v.impW / 2;
      cam.left = -hw; cam.right = hw; cam.top = H; cam.bottom = 0; cam.updateProjectionMatrix();
      for (let k = 0; k < VIEWS; k++) {
        const a = k / VIEWS * Math.PI * 2;
        cam.position.set(Math.sin(a) * 100, 0, Math.cos(a) * 100);
        cam.lookAt(0, 0, 0);
        rt.viewport.set(k * CELL_W, (rows - 1 - r) * CELL_H, CELL_W, CELL_H);
        rt.scissor.copy(rt.viewport);
        rt.scissorTest = true;
        renderer.setRenderTarget(big);
        renderer.clear();
        renderer.render(scene, cam);
        shrink.uniforms.uMode.value = mode; shrink.uniforms.uAt.value.set(rt.viewport.x, rt.viewport.y);
        renderer.setRenderTarget(rt);
        quad.render(renderer);
      }
      scene.remove(t, c);
      spent.push(...mats);
    }
  }
  for (const rt of [albedo, normal]) { rt.viewport.set(0, 0, W, Hh); rt.scissor.set(0, 0, W, Hh); rt.scissorTest = false; padEdges(renderer, rt); }
  spent.forEach(m => m.dispose());
  big.dispose(); shrink.dispose(); quad.dispose();
  renderer.setRenderTarget(prevRT);
  renderer.setClearColor(prevClear, prevAlpha);
  return { albedo: albedo.texture, normal: normal.texture, rows };
}

export function makeTreeModels(renderer, leafPhoto, bark, scan) {
  const atlas = makeFoliageAtlas(leafPhoto), needles = scan ? makeFoliageAtlas(scan.photo, scan.grid) : atlas;
  const variants = [...TREE_KINDS, ...TREE_TWINS].map(k => ({ kind: k.kind, geo: k.build(scan), wood: woodOf(k.kind, bark) }));
  for (const v of variants) { v.atlas = v.kind === 'spruce' || v.kind === 'pine' ? needles : atlas; v.top = crownTop(v); v.impW = impostorWidth(v); }
  return { atlas, variants, bark, imp: bakeImpostors(renderer, variants) };
}

export function buildTrees(RAPIER, world, colliderSurface, cull, windUniform, win, { atlas, variants, imp, bark }, earth, movers = null) {
  const group = new THREE.Group(); group.name = 'trees';

  const fade = { value: new THREE.Vector2(43, 50) }, see = { value: new THREE.Vector4() }, core = { value: 0 };
  const viewPos = { value: new THREE.Vector3() };
  const leafLod = { value: new THREE.Vector4(18, 44, 1, 0.5) };
  const uniformsT = { ...SOIL, ...BEND, uLeafLod: leafLod, uWind: windUniform, uFade: fade, uViewPos: viewPos, uPat: PAT, uSee: see, uCore: core, ...windUniforms() };
  const nearGroup = new THREE.Group();
  group.add(nearGroup);
  const near = variants.map((v, i) => {
    const trunkMat = woodMaterial(v.wood);
    patchTreeMaterial(trunkMat, 'trunk', uniformsT, { height: v.geo.height, wood: v.wood });
    const crownMat = new THREE.MeshStandardMaterial({ map: v.atlas, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.82, metalness: 0, color: 0xffffff, vertexColors: !!v.geo.crown.attributes.color });
    crownMat.defines = { TK_THIN: '', GI_LEAF: '', SUN_PUSH: '' };
    swayMaterial(crownMat); swayMaterial(trunkMat);
    patchTreeMaterial(crownMat, 'crown', uniformsT, { lod: true, translucent: true, crown: crownOf(v.kind, v.geo), height: v.geo.height });
    const depthT = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    patchTreeMaterial(depthT, 'trunkDepth', uniformsT);
    const depthC = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: v.atlas, alphaTest: 0.42, side: THREE.DoubleSide });
    patchTreeMaterial(depthC, 'crownDepth', uniformsT);
    const firstC = new THREE.MeshBasicMaterial({ map: v.atlas, alphaTest: 0.42, side: THREE.DoubleSide, colorWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 4 });
    patchTreeMaterial(firstC, 'crownFirst', uniformsT, { lod: true });
    const MAXN = 1600;
    const flex = new THREE.InstancedBufferAttribute(new Float32Array(MAXN * 4), 4).setUsage(THREE.DynamicDrawUsage);
    for (let k = 3; k < MAXN * 4; k += 4) flex.array[k] = 1;
    const part = (geo, index) => { const g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a); g.setAttribute('aFlex', flex); g.setIndex(index || geo.index); return g; };
    const trunk = new THREE.InstancedMesh(part(v.geo.trunk), trunkMat, MAXN), twigs = new THREE.InstancedMesh(part(v.geo.trunk), trunkMat, 1), thick = v.geo.trunk.userData.thick;
    trunk.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    trunk.geometry.setDrawRange(0, thick); twigs.geometry.setDrawRange(thick, v.geo.trunk.index.count - thick);
    const crowns = Array.from({ length: CROWN_PARTS }, () => new THREE.InstancedMesh(part(v.geo.crown), crownMat, 1));
    const firsts = crowns.map(c => new THREE.InstancedMesh(c.geometry, firstC, 1));
    const crownShadow = new THREE.InstancedMesh(part(shadowCrown(v.geo.crown)), crownMat, 1), trunkShadow = new THREE.InstancedMesh(part(v.geo.trunk, v.geo.trunk.userData.shadow), trunkMat, 1);
    crownShadow.layers.set(SHADOW_LAYER); trunkShadow.layers.set(SHADOW_LAYER);
    for (const m of [trunk, twigs, ...firsts, ...crowns, crownShadow, trunkShadow]) {
      m.instanceMatrix = trunk.instanceMatrix;
      m.count = 0; m.visible = false; m.frustumCulled = false;
    }
    for (const m of crowns) { m.receiveShadow = true; m.renderOrder = 0.2; }
    for (const m of firsts) m.renderOrder = 0.15;
    for (const m of [trunk, twigs]) { m.receiveShadow = true; m.renderOrder = 0.1; }
    crownShadow.castShadow = trunkShadow.castShadow = true;
    nearGroup.add(trunk, twigs, ...firsts, ...crowns); group.add(crownShadow, trunkShadow);
    trunkShadow.customDepthMaterial = depthT;
    crownShadow.customDepthMaterial = depthC;
    return { trunk, twigs, crowns, firsts, crownShadow, trunkShadow, crownMat, MAXN, flex, odd: [], reach: Math.max(v.geo.height, v.geo.crownR * 2) * 0.6, all: 0, seen: 0, empty: [] };
  });

  const impGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const impMat = new THREE.MeshStandardMaterial({ map: imp.albedo, alphaTest: 0.45, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  impMat.defines = { TK_THIN: '', GI_LEAF: '', SUN_PUSH: '' };
  const heights = variants.map(v => v.top), widths = variants.map(v => v.impW);
  const softs = variants.map(v => v.kind === 'apple' || v.kind === 'oak' ? 0.6 : 0);
  const WOOD_SUN = { spruce: 0.25, pine: 0.9, birch: 0.75, dead: 1, apple: 0.55, oak: 0.45 };
  const woodSun = variants.map(v => WOOD_SUN[v.kind] ?? 1);
  const subFade = { value: new THREE.Vector2(SUB_FADE[0], SUB_FADE[1]) };
  const impUniforms = { tImpN: { value: imp.normal }, uImpRows: { value: imp.rows }, uImpH: { value: heights }, uImpW: { value: widths }, uImpSoft: { value: softs }, uImpCrown: { value: variants.map(v => { const c = crownOf(v.kind, v.geo); return new THREE.Vector4(c.cy, c.rx, c.ry, c.sigma); }) }, uImpThrough: { value: variants.map(v => crownOf(v.kind, v.geo).through) }, uImpWood: { value: woodSun }, uImpSun: { value: CLOUD.sun }, uFade: fade, uViewPos: viewPos, uSubFade: subFade, uWind: windUniform, uPat: PAT, ...windUniforms() };
  const IMP_VERT = `
attribute float aVar;
attribute float aSub;
uniform vec2 uSubFade;
varying float vSubKeep;
uniform float uImpRows;
uniform float uImpH[${variants.length}];
uniform float uImpW[${variants.length}];
uniform float uImpSoft[${variants.length}];
uniform vec4 uImpCrown[${variants.length}];
uniform float uImpThrough[${variants.length}];
uniform float uImpWood[${variants.length}];
uniform vec4 uImpSun;
uniform vec4 uWind;
uniform vec2 uPat;
${WIND_FIELD_GLSL}
varying vec3 vImpL;
varying vec3 vImpPos;
varying vec4 vImpCrown;
varying vec3 vTint;
${TINT_GLSL}
${WIDE_GLSL}
uniform vec2 uFade;
uniform vec3 uViewPos;
varying vec2 vImpUv;
varying float vImpYaw;
varying float vTreeDist;
varying vec3 vImpRound;
varying float vImpSoft;
varying float vImpWood;
varying float vImpLift;
`;
  const patchImp = (m, depth) => {
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, impUniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + IMP_VERT)
        .replace('#include <uv_vertex>', `
vec3 ip = instanceMatrix[3].xyz;
float isc = length(instanceMatrix[0].xyz);
float yaw = atan(-instanceMatrix[0].z, instanceMatrix[0].x);
vec3 toCam = ${depth ? 'uImpSun.xyz + vec3(1e-4, 0.0, 0.0)' : 'cameraPosition - ip'};
float azW = atan(toCam.x, toCam.z);
float vf = (azW - yaw) / 6.2831853 * ${VIEWS}.0;
float view = mod(floor(vf + 0.5), ${VIEWS}.0);
vTreeDist = distance(ip, uViewPos);
float subK = smoothstep(uSubFade.x, uSubFade.y, vTreeDist);
vSubKeep = aSub > 0.5 ? 1.0 : 1.0 - subK;
float H = uImpH[int(aVar)] * isc * (aSub > 0.5 ? 1.0 + 0.22 * subK : 1.0);
vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x));
vImpYaw = yaw;
vImpSoft = uImpSoft[int(aVar)];
vImpWood = uImpWood[int(aVar)];
vTint = treeTint(ip.xz + uPat);
float wide = treeWide(ip.xz + uPat);
vImpLift = smoothstep(0.25, 0.9, position.y);
{
  vec3 fwdL = normalize(vec3(toCam.x, 0.0, toCam.z));
  float isc2 = H / uImpH[int(aVar)];
  vImpL = vec3(dot(uImpSun.xyz, right), uImpSun.y, dot(uImpSun.xyz, fwdL));
  vImpPos = vec3(position.x * H * uImpW[int(aVar)] * wide, position.y * H, uImpThrough[int(aVar)]);
  vImpCrown = vec4(uImpCrown[int(aVar)].xyz * isc2, uImpCrown[int(aVar)].w);
}
{
  vec2 q = vec2(position.x * 2.0, (position.y - 0.62) / 0.38);
  vec3 fwd = normalize(vec3(toCam.x, 0.0, toCam.z));
  vImpRound = right * q.x + vec3(0.0, 0.8 * q.y, 0.0) + fwd * sqrt(max(0.0, 1.0 - 0.5 * dot(q, q)));
}
vec2 cuv = vec2(position.x + 0.5, position.y);
vImpUv = vec2((view + cuv.x) / ${VIEWS}.0, (uImpRows - 1.0 - aVar + cuv.y) / uImpRows);
#ifdef USE_MAP
vMapUv = vImpUv;
#endif`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(toCam.x, 0.0, toCam.z));')
        .replace('#include <begin_vertex>', `vec3 transformed = right * position.x * H * uImpW[int(aVar)] * wide + vec3(0.0, position.y * H, 0.0);
{
  vec2 wq = ip.xz + uPat;
  float wph = dot(wq, vec2(0.070563, 0.113515));
  float wsway = 0.75 + 0.25 * sin(uWind.w * 0.85 + wph) + 0.12 * sin(uWind.w * 1.9 + wph * 1.7);
  transformed.xz += uWind.xy * (uWind.z * windGust(wq, uWind.w - 0.5) * wsway * ${TREE_LEAN.toFixed(3)} * position.y * position.y * 0.9);
}`)
        .replace('#include <project_vertex>', `
vec4 mvPosition = viewMatrix * vec4(ip + transformed, 1.0);
gl_Position = min(vSubKeep, vTreeDist - uFade.x) > 0.0 ? projectionMatrix * mvPosition : vec4(2.0, 2.0, 2.0, 1.0);`)
        .replace('#include <worldpos_vertex>', `
#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
vec4 worldPosition = vec4(ip + transformed, 1.0);
#endif`)
        .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalMatrix * objectNormal;')
        .replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
#if defined( SUN_PUSH ) && defined( USE_SHADOWMAP )
vSunPush = 0.5 * H * uImpW[int(aVar)];
#endif`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform sampler2D tImpN;
uniform vec2 uFade;
varying vec2 vImpUv;
varying float vImpYaw;
varying float vTreeDist;
varying vec3 vImpRound;
varying float vImpSoft;
varying float vImpWood;
varying float vImpLift;
varying float vSubKeep;
varying vec3 vImpL;
varying vec3 vImpPos;
varying vec4 vImpCrown;
varying vec3 vTint;
${depth ? '' : LEAF_PARS + LEAF_PATH_GLSL + GRAIN_GLSL}
float ditherHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (ditherHash(gl_FragCoord.xy) >= min(smoothstep(uFade.x, uFade.y, vTreeDist), vSubKeep)) discard;`);
      if (!depth) sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', `{
  vec2 gr = leafGrain(vImpUv, vec2(textureSize(map, 0)));
  if (diffuseColor.a < alphaTest * (1.0 - 0.3 * gr.y) + gr.x * 0.6) discard;
  diffuseColor.rgb *= 1.0 + gr.x * 0.55;
}`);
      if (!depth) sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vTint;').replace('#include <normal_fragment_begin>', `
float faceDirection = 1.0;
giLift = vImpLift;
vec3 nObj = texture2D(tImpN, vImpUv).xyz * 2.0 - 1.0;
float cy = cos(vImpYaw), sy = sin(vImpYaw);
vec3 nW = normalize(vec3(cy * nObj.x + sy * nObj.z, nObj.y, -sy * nObj.x + cy * nObj.z));
nW = normalize(mix(nW, normalize(vImpRound), 0.55 * vImpSoft));
vec3 normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
vec3 nonPerturbedNormal = normal;`)
        .replace('#include <lights_fragment_begin>', `{
  vec3 lr = vec3(vImpCrown.y, vImpCrown.z, vImpCrown.y);
  vec2 lq = vec2(vImpPos.x / lr.x, (vImpPos.y - vImpCrown.x) / lr.y);
  float lz = sqrt(max(0.0, 1.0 - dot(lq, lq))) * lr.z;
  leafSelf = exp(-vImpCrown.w * leafPath(vec3(vImpPos.xy, lz), vImpL, vec3(0.0, vImpCrown.x, 0.0), lr));
  leafK = smoothstep(-1.15, -0.9, lq.y); leafThrough = vImpPos.z; woodShade = vImpWood;
}
` + leafLightsBegin())
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= mix(1.0, ${(LEAF_SKY * 0.9).toFixed(2)}, leafK);`);
    };
    m.customProgramCacheKey = () => 'impostor-' + (depth ? 'd' : 'c') + '-v15';
  };
  patchImp(impMat, false);
  const impDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: imp.albedo, alphaTest: 0.45, side: THREE.DoubleSide });
  patchImp(impDepth, true);
  const mtx = new THREE.Matrix4(), qq = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

  const LOG_LEN = [4.2, 6.5, 9.0];
  const logMats = [plainWoodMaterial('log', bark), endGrainMaterial(), endGrainMaterial()];
  const logGeos = LOG_LEN.map((L) => woodLength(new THREE.CylinderGeometry(1, 1.06, L, 16, 1, false).rotateX(Math.PI / 2), BARK.spruce, new THREE.Vector3(0, 1, 0)));
  const logStream = new ColliderStream(RAPIER, world, colliderSurface);
  logStream.movers = movers;
  const qX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

  const cur = { trees: [], matrices: new Float32Array(0), impMesh: null, chunks: [], logMeshes: [], logItems: [] };
  const activeChunks = new Map();
  let physChunk = -1, lastX = 1e9, lastZ = 1e9, nearR = 50, impShadow = true, version = 0, seen = -1, partFrom = [Infinity, 0, 0], twigsTo = 60;

  const EDGE = HALF + 140, CELL_NEAR = 32, CELL_FAR = 128;
  const gather = function* (M, V, S, n) {
    const ids = new Map(), cells = [], of = new Uint32Array(n);
    for (let i = 0, o = 0; i < n; i++, o += 16) {
      if ((i & 255) === 255) yield;
      const x = M[o + 12], y = M[o + 13], z = M[o + 14], H = heights[V[i]] * Math.sqrt(M[o] * M[o] + M[o + 2] * M[o + 2]) * 1.22, r = H * 0.4;
      const size = Math.max(Math.abs(x), Math.abs(z)) < HALF ? CELL_NEAR : CELL_FAR, k = (size === CELL_NEAR ? 0 : 1e8) + Math.floor(z / size + 2048) * 4096 + Math.floor(x / size + 2048);
      let c = ids.get(k);
      if (c === undefined) { ids.set(k, c = cells.length); cells.push({ n: 0, at: 0, d: 0, x: 0, z: 0, r: 0, x0: 1e9, y0: 1e9, z0: 1e9, x1: -1e9, y1: -1e9, z1: -1e9 }); }
      const q = cells[of[i] = c];
      q.n++;
      q.x0 = Math.min(q.x0, x - r); q.x1 = Math.max(q.x1, x + r); q.z0 = Math.min(q.z0, z - r); q.z1 = Math.max(q.z1, z + r); q.y0 = Math.min(q.y0, y); q.y1 = Math.max(q.y1, y + H);
    }
    let at = 0;
    for (const q of cells) { q.at = at; at += q.n; q.n = 0; q.x = (q.x0 + q.x1) / 2; q.z = (q.z0 + q.z1) / 2; q.r = Math.hypot(q.x1 - q.x0, q.z1 - q.z0) / 2; }
    const m = new Float32Array(n * 16), v = new Float32Array(n), s = new Float32Array(n);
    for (let i = 0; i < n; i++) { if ((i & 255) === 255) yield; const q = cells[of[i]], k = q.at + q.n++; m.set(M.subarray(i * 16, i * 16 + 16), k * 16); v[k] = V[i]; s[k] = S[i]; }
    return { cells, m, v, s };
  };

  const prepare = (w) => {
    const next = {};
    return { next, steps: [slices(function* () {
      const T = w.trees, n = T.length / 7, F = w.farTrees || new Float32Array(0), nf = F.length / 6, total = n + nf;
      const trees = new Array(n), matrices = new Float32Array(n * 16), aVar = new Float32Array(Math.max(1, total)), aSub = new Float32Array(Math.max(1, total));
      const geo = impGeo.clone();
      const impMesh = new THREE.InstancedMesh(geo, impMat, Math.max(1, total));
      for (let i = 0; i < n; i++) {
        if ((i & 127) === 0) yield;
        const t = trees[i] = { x: T[i * 7], y: T[i * 7 + 1], z: T[i * 7 + 2], s: T[i * 7 + 3], yaw: T[i * 7 + 4], v: twinOf(T[i * 7 + 5], T[i * 7] + (w.ox || 0), T[i * 7 + 2] + (w.oz || 0)) };
        qq.setFromAxisAngle(up, t.yaw); sc.setScalar(t.s); ps.set(t.x, t.y - 0.15, t.z);
        mtx.compose(ps, qq, sc);
        mtx.toArray(matrices, i * 16);
        impMesh.setMatrixAt(i, mtx);
        aVar[i] = t.v; aSub[i] = T[i * 7 + 6];
      }
      const close = i => Math.max(Math.abs(F[i * 6]), Math.abs(F[i * 6 + 2])) < EDGE;
      let nc = 0;
      for (let i = 0; i < nf; i++) if (close(i)) nc++;
      for (let i = 0, a = n, b = n + nc; i < nf; i++) {
        if ((i & 127) === 0) yield;
        const k = close(i) ? a++ : b++;
        qq.setFromAxisAngle(up, F[i * 6 + 4]); sc.setScalar(F[i * 6 + 3]); ps.set(F[i * 6], F[i * 6 + 1] - 0.15, F[i * 6 + 2]);
        mtx.compose(ps, qq, sc);
        impMesh.setMatrixAt(k, mtx);
        aVar[k] = twinOf(F[i * 6 + 5], F[i * 6] + (w.ox || 0), F[i * 6 + 2] + (w.oz || 0)); aSub[k] = 1;
      }
      impMesh.count = n + nc;
      geo.setAttribute('aVar', new THREE.InstancedBufferAttribute(aVar, 1));
      geo.setAttribute('aSub', new THREE.InstancedBufferAttribute(aSub, 1));
      impMesh.frustumCulled = false;
      impMesh.castShadow = impShadow; impMesh.receiveShadow = true;
      impMesh.customDepthMaterial = impDepth;
      impMesh.layers.set(SHADOW_LAYER);
      const seenGeo = impGeo.clone(), impSeen = new THREE.InstancedMesh(seenGeo, impMat, Math.max(1, total)), dyn = (n) => new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, total)), n).setUsage(THREE.DynamicDrawUsage);
      seenGeo.setAttribute('aVar', dyn(1)); seenGeo.setAttribute('aSub', dyn(1));
      impSeen.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      impSeen.frustumCulled = false; impSeen.castShadow = false; impSeen.receiveShadow = true;
      impSeen.renderOrder = 0.25; impSeen.count = 0;
      yield;
      const chunks = Array.from({ length: CN * CN }, () => []);
      trees.forEach((t, i) => {
        const cx = Math.min(CN - 1, Math.max(0, Math.floor((t.x + HALF) / CHUNK))), cz = Math.min(CN - 1, Math.max(0, Math.floor((t.z + HALF) / CHUNK)));
        chunks[cz * CN + cx].push(i);
      });
      Object.assign(next, { trees, matrices, impMesh, impSeen, chunks, total });
    }), slices(function* () {
      const g = next.impMesh.geometry.attributes;
      next.far = yield* gather(next.impMesh.instanceMatrix.array, g.aVar.array, g.aSub.array, next.total);
    }), () => {
      const L7 = w.logs, nl = L7.length / 7, counts = [0, 0, 0];
      for (let i = 0; i < nl; i++) counts[L7[i * 7 + 6]]++;
      const logMeshes = logGeos.map((g, k) => {
        const m = new THREE.InstancedMesh(g, logMats, Math.max(1, counts[k]));
        m.count = 0; m.castShadow = true; m.receiveShadow = true;
        return m;
      });
      const e = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3(), logItems = [];
      for (let i = 0; i < nl; i++) {
        const [x, y, z, yaw, pitch, r, k] = L7.subarray(i * 7, i * 7 + 7);
        e.set(-pitch, yaw, 0, 'YXZ'); qq.setFromEuler(e);
        mtx.compose(P.set(x, y, z), qq, S.set(r, r, 1));
        const m = logMeshes[k];
        m.setMatrixAt(m.count++, mtx);
        const q = qq.clone().multiply(qX), len = LOG_LEN[k];
        const mover = movers && movers.make({ movers, key: `l${Math.round((x + (w.ox || 0)) * 4)}_${Math.round((z + (w.oz || 0)) * 4)}`, kind: 'log', shape: () => RAPIER.ColliderDesc.cylinder(len / 2, r), turn: qX, x, y, z, m: 620 * Math.PI * r * r * len, rho: 620, mu: 0.7, size: r * 1.6, grip: 700 * len, write: instancePart(m, m.count - 1, r) });
        if (mover) mover.q.copy(qq);
        logItems.push({ mover, x, z, make: () => RAPIER.ColliderDesc.cylinder(LOG_LEN[k] / 2, r).setTranslation(x, y, z).setRotation(q).setFriction(0.7) });
      }
      for (const m of logMeshes) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); }
      Object.assign(next, { logMeshes, logItems });
    }] };
  };
  const apply = (next) => {
    const old = [cur.impMesh, cur.impSeen].filter(Boolean), logs = cur.logMeshes;
    group.remove(...old, ...logs);
    Object.assign(cur, next);
    group.add(cur.impMesh, cur.impSeen);
    for (const m of cur.logMeshes) group.add(m);
    for (const k of [...activeChunks.keys()]) removeChunk(k);
    logStream.clear();
    for (const it of next.logItems) { if (it.mover) movers.restore(it.mover); logStream.add(it.mover ? it.mover.x : it.x, it.mover ? it.mover.z : it.z, it.make, SURFACES.wood, it.mover); }
    physChunk = -1; lastX = 1e9; seen = -1;
    version++;
    timber.rebind((x, z) => { if (Math.max(Math.abs(x), Math.abs(z)) > HALF) return -1; for (const i of cur.chunks[chunkAt(x, z)]) { const t = cur.trees[i]; if (Math.abs(t.x - x) < 0.05 && Math.abs(t.z - z) < 0.05) return i; } return -1; });
    return [() => { for (const m of old) { m.geometry.dispose(); m.dispose(); } for (const m of logs) m.dispose(); }];
  };

  const standing = new Map(), lifted = new THREE.Vector3(), turned = new THREE.Quaternion();
  const trunk = (i) => {
    const t = cur.trees[i], v = variants[t.v], r = Math.max(0.12, v.geo.trunkR * t.s * 0.95), d = RAPIER.ColliderDesc.cylinder(1.6, r).setFriction(0.6);
    if (t.lean) { turned.copy(t.lean); lifted.set(0, 1.55, 0).applyQuaternion(turned); d.setTranslation(t.x + lifted.x, t.y - 0.15 + lifted.y, t.z + lifted.z).setRotation(turned); } else d.setTranslation(t.x, t.y + 1.4, t.z);
    const c = world.createCollider(d);
    colliderSurface.set(c.handle, SURFACES.wood); standing.set(c.handle, i);
    return c;
  };
  const cutDown = (c) => { colliderSurface.delete(c.handle); standing.delete(c.handle); world.removeCollider(c, false); };
  const addChunk = (ci) => { activeChunks.set(ci, cur.chunks[ci].filter(i => !cur.trees[i].down).map(trunk)); };
  function removeChunk(ci) {
    for (const c of activeChunks.get(ci)) cutDown(c);
    activeChunks.delete(ci);
  }
  const chunkAt = (x, z) => Math.min(CN - 1, Math.max(0, Math.floor((z + HALF) / CHUNK))) * CN + Math.min(CN - 1, Math.max(0, Math.floor((x + HALF) / CHUNK)));
  const imprint = (i, M) => {
    const t = cur.trees[i], e = M ? M.elements : null, put = (a, o) => { if (e) a.set(e, o); else a.fill(0, o, o + 16); };
    put(cur.matrices, i * 16);
    const A = cur.impMesh.instanceMatrix;
    put(A.array, i * 16); A.addUpdateRange(i * 16, 16); A.needsUpdate = true;
    const { cells, m } = cur.far;
    if (t.far === undefined) { t.far = -1; for (const c of cells) if (t.x >= c.x0 && t.x <= c.x1 && t.z >= c.z0 && t.z <= c.z1) for (let k = c.at; k < c.at + c.n; k++) if (Math.abs(m[k * 16 + 12] - t.x) < 2e-3 && Math.abs(m[k * 16 + 14] - t.z) < 2e-3) t.far = k; }
    if (t.far >= 0) put(m, t.far * 16);
    seen = -1; lastX = 1e9;
  };
  const timber = new Timber({ RAPIER, world, variants, earth, host: {
    tree: i => cur.trees[i], index: h => standing.get(h),
    surface(c, off) { if (off) colliderSurface.delete(c.handle); else colliderSurface.set(c.handle, SURFACES.wood); },
    hide(i) {
      if (i < 0 || cur.trees[i].down) return;
      const t = cur.trees[i], list = activeChunks.get(chunkAt(t.x, t.z)), k = list ? list.findIndex(c => standing.get(c.handle) === i) : -1;
      if (k >= 0) cutDown(list.splice(k, 1)[0]);
      imprint(i, null);
      t.down = true;
    },
    show(i, M, S) {
      if (i < 0) return;
      const t = cur.trees[i];
      t.down = false; t.lean = S.q.clone();
      imprint(i, M);
      const list = activeChunks.get(chunkAt(t.x, t.z));
      if (list) { const k = list.findIndex(c => standing.get(c.handle) === i); if (k >= 0) cutDown(list.splice(k, 1)[0]); list.push(trunk(i)); }
    },
  } });
  group.add(timber.plates);
  { const first = prepare(win); runAll(first.steps); apply(first.next); }

  const updatePhysics = (x, z) => {
    logStream.update(x, z);
    const cx = Math.floor((x + HALF) / CHUNK), cz = Math.floor((z + HALF) / CHUNK);
    const ci = cz * CN + cx;
    if (ci === physChunk) return;
    physChunk = ci;
    const want = new Set();
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const x2 = cx + a, z2 = cz + b;
      if (x2 >= 0 && z2 >= 0 && x2 < CN && z2 < CN) want.add(z2 * CN + x2);
    }
    for (const k of [...activeChunks.keys()]) if (!want.has(k)) removeChunk(k);
    for (const k of want) if (!activeChunks.has(k)) addChunk(k);
  };

  const found = variants.map(() => []), odd = [];
  const seenCells = [];
  function farTrees() {
    const { far: { cells, m: M, v: V, s: S }, impSeen: B } = cur, m = B.instanceMatrix, v = B.geometry.attributes.aVar, s = B.geometry.attributes.aSub, hide = fade.value.x - cull.margin;
    seenCells.length = 0;
    for (const c of cells) {
      if (!cull.box(c.x0, c.y0, c.z0, c.x1, c.y1, c.z1) || cull.behindHill(c.x, c.z, c.r, c.y1)) continue;
      c.d = cull.distance(c.x0, c.z0, c.x1, c.z1);
      seenCells.push(c);
    }
    seenCells.sort((a, b) => a.d - b.d);
    let k = 0;
    const take = (a, n) => { m.array.set(M.subarray(a * 16, (a + n) * 16), k * 16); v.array.set(V.subarray(a, a + n), k); s.array.set(S.subarray(a, a + n), k); k += n; };
    for (const c of seenCells) {
      if (c.d >= hide) { take(c.at, c.n); continue; }
      for (let i = c.at; i < c.at + c.n; i++) { const o = i * 16; if (Math.hypot(M[o + 12] - cull.x, M[o + 13] - cull.y, M[o + 14] - cull.z) >= hide) take(i, 1); }
    }
    B.count = k;
    for (const a of [m, v, s]) { a.clearUpdateRanges(); a.addUpdateRange(0, k * a.itemSize); a.needsUpdate = true; }
  }
  const pin = (n, S, k) => { const F = n.flex.array, o = k * 4; F[o] = S.bx; F[o + 1] = S.bz; F[o + 2] = S.sh; F[o + 3] = tagOf(S); n.odd.push(k); };
  const stir = () => {
    for (const S of timber.moving) {
      const n = near[S.t.v], k = S.slot, F = n.flex, im = n.trunk.instanceMatrix;
      if (k < 0) continue;
      const o = k * 4;
      F.array[o] = S.bx; F.array[o + 1] = S.bz; F.array[o + 2] = S.sh; F.array[o + 3] = tagOf(S);
      if (!n.odd.includes(k)) n.odd.push(k);
      F.addUpdateRange(o, 4); F.needsUpdate = true;
      if (S.body) { im.array.set(S.M.elements, k * 16); im.addUpdateRange(k * 16, 16); im.needsUpdate = true; }
    }
  };
  const api = {
    kinds: variants.map(v => ({ kind: v.kind, height: v.geo.height, crownR: v.geo.crownR, crownBase: v.geo.crownBase ?? v.geo.height * 0.3 })),
    group, variants, near, atlas, fade, updatePhysics, timber,
    get trees() { return cur.trees; },
    get impMesh() { return cur.impMesh; },
    get impSeen() { return cur.impSeen; },
    get logs() { return cur.logItems; },
    get version() { return version; },
    prepareWindow: prepare, applyWindow: apply,
    get colliderCount() { let n = 0; for (const l of activeChunks.values()) n += l.length; return n; },
    look(q) {
      const on = q.msaa > 0, turn = v => { for (const n of near) n.crownMat.alphaToCoverage = v; };
      return near[0] && near[0].crownMat.alphaToCoverage !== on ? { enter: () => turn(on), leave: () => turn(!on) } : null;
    },
    configure(q) {
      const r = q.treeNear || 50;
      fade.value.set(r * FADE_FROM, r);
      leafLod.value.set(...(LEAF_LOD[q.veg] || LEAF_LOD.high));
      const { x: a, y: b, z: most, w: least } = leafLod.value, steps = [b, a + (b - a) * 0.68, a + (b - a) * 0.36];
      const share = d => { const t = Math.min(1, Math.max(0, (d - a) / (b - a))); return most + (least - most) * t * t * (3 - 2 * t); };
      partFrom = [Infinity, steps[1] + 1, steps[2] + 1]; twigsTo = TWIGS[q.veg] || TWIGS.high;
      for (const n of near) {
        const cards = n.crowns[0].geometry.index.count / 6, end = [share(steps[1]), share(steps[2]), most].map(s => Math.min(cards, Math.ceil(cards * s * 1.09) + 1));
        n.crowns.forEach((c, k) => { const from = k ? end[k - 1] : 0; c.geometry.setDrawRange(from * 6, (end[k] - from) * 6); n.empty[k] = end[k] <= from; });
      }
      nearR = r;
      impShadow = !!q.impostorShadows;
      if (cur.impMesh) cur.impMesh.castShadow = impShadow;
      lastX = 1e9; seen = -1;
      for (const n of near) n.crownMat.alphaToCoverage = q.msaa > 0;
      core.value = q.msaa > 0 ? 1 : 0;
    },
    around(x, z, r, cb) {
      const a0 = Math.max(0, Math.floor((x - r + HALF) / CHUNK)), a1 = Math.min(CN - 1, Math.floor((x + r + HALF) / CHUNK)), b0 = Math.max(0, Math.floor((z - r + HALF) / CHUNK)), b1 = Math.min(CN - 1, Math.floor((z + r + HALF) / CHUNK));
      for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) for (const i of cur.chunks[b * CN + a]) {
        const t = cur.trees[i];
        if (!t.down && Math.abs(t.x - x) < r && Math.abs(t.z - z) < r) cb(i, t, variants[t.v].kind, variants[t.v].geo);
      }
    },
    seeThrough(camera, target, on) {
      if (!on) { see.value.w = 0; return; }
      const v = lifted.copy(target).setY(target.y + 1).applyMatrix4(camera.matrixWorldInverse), l = v.length();
      see.value.set(v.x / l, v.y / l, v.z / l, l - 1.2);
    },
    asPictures(on) {
      nearGroup.visible = !on; fade.value.set(on ? -1 : nearR * FADE_FROM, on ? 0 : nearR);
      cur.impMesh.layers.set(on ? 0 : SHADOW_LAYER); cur.impSeen.visible = !on;
    },
    update(dt, camera) {
      viewPos.value.copy(camera.position);
      const cx = camera.position.x, cz = camera.position.z;
      timber.update(dt, camera.position);
      if (Math.hypot(cx - lastX, cz - lastZ) < 0.75 && cull.epoch === seen && !timber.stale) { stir(); return; }
      timber.stale = false;
      lastX = cx; lastZ = cz;
      if (cull.epoch !== seen) farTrees();
      seen = cull.epoch;
      for (const l of found) l.length = 0;
      const R = nearR + 2, R2 = R * R, { trees, matrices, chunks } = cur;
      const c0x = Math.max(0, Math.floor((cx - R + HALF) / CHUNK)), c1x = Math.min(CN - 1, Math.floor((cx + R + HALF) / CHUNK));
      const c0z = Math.max(0, Math.floor((cz - R + HALF) / CHUNK)), c1z = Math.min(CN - 1, Math.floor((cz + R + HALF) / CHUNK));
      for (let a = c0x; a <= c1x; a++) for (let b = c0z; b <= c1z; b++) {
        for (const i of chunks[b * CN + a]) {
          const t = trees[i], dx = t.x - cx, dz = t.z - cz, d2 = dx * dx + dz * dz;
          if (d2 > R2 || t.down) continue;
          const r = near[t.v].reach * t.s;
          found[t.v].push([cull.sees(t.x, t.y + near[t.v].reach * 0.8 * t.s, t.z, r, t.y + 2 * r) ? d2 : d2 + 1e6, i]);
        }
      }
      timber.list(odd).forEach((S, k) => {
        const e = S.M.elements, r = S.H * 0.62, x = e[12] + e[4] / S.t.s * S.H * 0.5, y = e[13] + e[5] / S.t.s * S.H * 0.5, z = e[14] + e[6] / S.t.s * S.H * 0.5, d2 = (x - cx) ** 2 + (z - cz) ** 2;
        S.slot = -1;
        found[S.t.v].push([cull.ball(x, y, z, r) ? d2 : d2 + 1e6, -1 - k]);
      });
      for (const S of timber.moving) S.slot = -1;
      near.forEach((n, vi) => {
        const l = found[vi].sort((a, b) => a[0] - b[0]), im = n.trunk.instanceMatrix, F = n.flex.array;
        for (const k of n.odd) { F.fill(0, k * 4, k * 4 + 3); F[k * 4 + 3] = 1; }
        const touched = n.odd.length > 0;
        n.odd.length = 0;
        n.all = Math.min(l.length, n.MAXN); n.seen = 0;
        for (let k = 0; k < n.all; k++) {
          const i = l[k][1], S = i < 0 ? odd[-1 - i] : timber.byIndex.size ? timber.byIndex.get(i) : undefined;
          if (i < 0) im.array.set(S.M.elements, k * 16); else im.array.set(matrices.subarray(i * 16, i * 16 + 16), k * 16);
          if (S) { S.slot = k; pin(n, S, k); }
          if (l[k][0] < 1e6) n.seen++;
        }
        if (touched || n.odd.length) { n.flex.clearUpdateRanges(); n.flex.needsUpdate = true; }
        const within = d => { let m = n.seen; while (m > 0 && l[m - 1][0] > d * d) m--; return m; };
        n.trunk.count = n.seen; n.trunk.visible = n.seen > 0;
        n.twigs.count = within(twigsTo); n.twigs.visible = n.twigs.count > 0;
        for (let p = 0; p < CROWN_PARTS; p++) {
          const m = n.crowns[p].count = n.firsts[p].count = within(partFrom[p]);
          n.crowns[p].visible = n.firsts[p].visible = m > 0 && !n.empty[p];
        }
        n.crownShadow.count = n.trunkShadow.count = n.all;
        n.crownShadow.visible = n.trunkShadow.visible = n.all > 0;
        im.clearUpdateRanges();
        im.addUpdateRange(0, n.all * 16);
        im.needsUpdate = true;
      });
    },
  };
  return api;
}
