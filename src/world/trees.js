import * as THREE from 'three';
import { MAP_SIZE } from './terrain.js';
import { SURFACES } from '../vehicle/tire.js';
import { makeFoliageAtlas, BARK } from './foliage.js';
import { TREE_KINDS } from './treeKinds.js';
import { PAT_GLSL, PAT, PAT_PERIOD } from './origin.js';

// m from the camera: past these only the far share of the trees is drawn (windowBake.js SUB_SHARE)
export const SUB_FADE = [220, 260];
import { makeBarkMaps, woodOf, woodMaterial, patchBark, BARK_BAKE_VERT, BARK_BAKE_FRAG } from './bark.js';
import { makeEndGrainTexture } from './textures.js';
import { ColliderStream } from './colliderStream.js';
import { SHADOW_LAYER } from '../render/cascadeShadow.js';
import { CLOUD } from './clouds.js';
import { LEAF_PARS, LEAF_PATH_GLSL, leafLightsBegin, crownOf, LEAF_SKY } from './leafLight.js';
import { WIND_FIELD_GLSL, windUniforms } from './wind.js';

// Trees and undergrowth. ~12k trees in forests (spruce, pine, birch, dead snags), and out in the meadows lone oaks
// and small groups of apple trees; each with a trunk collider.
// - Near the camera (preset radius, 40-50 m) trees are real geometry: bark trunks and branches plus alpha-tested
//   foliage cards, swaying in the wind (also in the shadow pass, where a crown casts from a lighter twin).
// - Beyond that every tree is an impostor: a camera-facing card baked from 8 directions at startup (albedo +
//   normals, so it is lit like the real tree), cross-faded with a dither.
// - Undergrowth and fallen logs near the camera. The forest also writes the ground data map (forest floor under crowns).

const HALF = MAP_SIZE / 2;
const VIEWS = 8, CELL_W = 192, CELL_H = 384;
const CHUNK = 32, CN = MAP_SIZE / CHUNK;

// (the phases by the tree's place: in the pattern frame, origin.js, at frequencies that repeat over its period)
const TREE_LEAN = 0.6;   // how far a tree's top leans in a full gust (m, x the gust); the far cards alike
const WIND_GLSL = /* glsl */`
#define TREE_LEAN ${TREE_LEAN.toFixed(3)}
uniform vec4 uWind;   // dir x, dir z, strength, time
${WIND_FIELD_GLSL}
${PAT_GLSL}attribute float aWind;
vec3 windOffset(vec3 objPos, float w) {
  vec3 ip = instanceMatrix[3].xyz;
  vec2 pq = ip.xz + uPat;
  float ph = dot(pq, vec2(0.070563, 0.113515));
  float t = uWind.w;
  // the gust at the tree (the same field as the grass, wind.js; a tree answers half a second late) and its own
  // slow rocking in it
  float gust = windGust(pq, t - 0.5);
  float sway = 0.75 + 0.25 * sin(t * 0.85 + ph) + 0.12 * sin(t * 1.9 + ph * 1.7);
  vec3 ww = vec3(uWind.x, 0.0, uWind.y) * uWind.z * gust * sway * w * TREE_LEAN;
  // each bough on its own swing, up and down as it goes
  float bph = dot(objPos, vec3(0.9, 0.55, 0.75)) + ph, bough = sin(t * 2.1 + bph) + 0.4 * sin(t * 3.3 + bph * 1.6);
  ww += vec3(uWind.x * 0.5, 0.4, uWind.y * 0.5) * uWind.z * gust * bough * w * w * 0.16;
  // tips flutter, most in a gust
  ww += vec3(sin(t * 5.3 + dot(objPos, vec3(2.1, 1.7, 2.9)) + ph), sin(t * 4.1 + dot(objPos, vec3(1.3, 2.3, 1.1))), cos(t * 4.7 + dot(objPos, vec3(2.7, 1.1, 1.9)))) * (0.025 + 0.05 * gust) * w * w * uWind.z;
  // world -> object space (yaw + uniform scale)
  float s2 = dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);
  return (transpose(mat3(instanceMatrix)) * ww) / s2;
}
`;

export const NO_FLIP_NORMAL = THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '');

const FADE_GLSL = /* glsl */`
uniform vec2 uFade;   // near-mesh / impostor cross-fade band (distance from the camera, m)
uniform vec3 uViewPos; // the view camera (also in the shadow pass, where cameraPosition is the light's)
varying float vTreeDist;
float ditherHash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

// each tree its own green, from where it stands (the near mesh and the far card alike): a wood all of one colour read
// as copies
const TINT_GLSL = /* glsl */`
vec3 treeTint(vec2 at) {
  vec3 q = fract(vec3(floor(mod(at, ${PAT_PERIOD.toFixed(1)}) * 2.0).xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  vec2 h = fract((q.xx + q.yz) * q.zy);
  return mix(vec3(0.84, 0.98, 1.1), vec3(1.16, 1.03, 0.76), h.x) * (0.8 + 0.4 * h.y);
}`;

function patchTreeMaterial(mat, kind, uniforms, opts = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    // the indirect light (render/gi.js): the foot of a tree stands in the wood's shade, its top is out in the open sky
    const lift = opts.height !== undefined;
    if (lift) sh.uniforms.uTreeH = { value: opts.height };
    if (opts.wood) patchBark(sh, opts.wood);   // (bark.js: the trunk's bark, moss and soil by place)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + WIND_GLSL + FADE_GLSL + (lift ? 'uniform float uTreeH;\nvarying float vTreeLift;\n' : ''))
      .replace('#include <begin_vertex>', `#include <begin_vertex>
transformed += windOffset(position, aWind);
vTreeDist = distance(instanceMatrix[3].xyz, uViewPos);${lift ? '\nvTreeLift = smoothstep(0.25, 0.9, position.y / uTreeH);' : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FADE_GLSL + (lift ? 'varying float vTreeLift;\n' : ''))
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (ditherHash(gl_FragCoord.xy) < smoothstep(uFade.x, uFade.y, vTreeDist)) discard;${lift ? '\ngiLift = vTreeLift;' : ''}`);
    if (opts.translucent) {
      // The sun on the crown (leafLight.js): what the crown itself lets through comes from the length of the sun's
      // way through it (the crown as an ellipsoid of leaves), per vertex. The shadow map is then asked beyond the
      // crown, towards the light: it holds the crown's own twin (1.35x larger), which shaded card by card; the
      // shade of the trees around still lands.
      const cr = opts.crown;
      sh.uniforms.uCrownSun = { value: CLOUD.sun };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
uniform vec4 uCrownSun;
varying vec3 vTint;
${TINT_GLSL}
varying vec2 vLeaf;   // x: the sun's way through the crown to here (m), y: 0 at the crown's centre .. 1 at its surface
${LEAF_PATH_GLSL}`)
        .replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
{
  float lsc = length(instanceMatrix[0].xyz);
  vec3 lo = normalize(transpose(mat3(instanceMatrix)) * uCrownSun.xyz);
  const vec3 lc = vec3(0.0, ${cr.cy.toFixed(2)}, 0.0), lr = vec3(${cr.rx.toFixed(2)}, ${cr.ry.toFixed(2)}, ${cr.rx.toFixed(2)});
  float lp = leafPath(position, lo, lc, lr) * lsc;
  vLeaf = vec2(lp, min(length((position - lc) / lr), 1.0));
  vTint = treeTint(instanceMatrix[3].xz + uPat);
#if defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0
  vSunShadowWorldPosition.xyz += uCrownSun.xyz * (lp + 1.2 * lsc);
#endif
}`);
      // foliage cards: both faces keep the outward (crown-volume) normal; DoubleSide's flip shaded back faces as if
      // they faced into the crown
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', NO_FLIP_NORMAL)
        .replace('#include <common>', '#include <common>\nvarying vec2 vLeaf;\nvarying vec3 vTint;\n' + LEAF_PARS)
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vTint;')
        .replace('#include <lights_fragment_begin>', `leafSelf = exp(-${cr.sigma.toFixed(3)} * vLeaf.x); leafThrough = ${cr.through.toFixed(2)};\n` + leafLightsBegin())
        // (deep in the crown a little less of the sky's light arrives: the traced light has the crowns' shade already)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= ${LEAF_SKY.toFixed(2)} * (0.68 + 0.32 * vLeaf.y * vLeaf.y); reflectedLight.indirectSpecular *= 0.6;`);
    }
  };
  mat.customProgramCacheKey = () => 'tree-' + kind + (opts.wood ? '-w' + opts.wood.key : '') + (opts.crown ? '-c' + [opts.crown.cy, opts.crown.rx, opts.crown.ry, opts.crown.sigma, opts.crown.through].map(v => v.toFixed(2)).join('_') : '') + '-v9';
}

// The crown's shadow comes from a lighter twin: every other card, scaled up about its centre (the shadow is soft,
// so half the cards cast nearly the same shadow at half the cost). Drawn only into shadow maps (SHADOW_LAYER).
function shadowCrown(geo, scale = 1.35) {
  const P = geo.attributes.position, N = geo.attributes.normal, UV = geo.attributes.uv, W = geo.attributes.aWind;
  const cards = P.count / 4, keep = Math.ceil(cards / 2);
  const pos = new Float32Array(keep * 12), nor = new Float32Array(keep * 12), uvs = new Float32Array(keep * 8), wind = new Float32Array(keep * 4), idx = [];
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  let k = 0;
  for (let i = 0; i < cards; i += 2, k++) {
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

// ---------------------------------------------------------------- impostor baking
const BAKE_VERT = /* glsl */`
varying vec2 vUv; varying vec3 vN; varying vec3 vCol;
void main() {
  vUv = uv; vN = normal; vCol = vec3(1.0);
#ifdef USE_COLOR
  vCol = color;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const BAKE_FRAG = /* glsl */`
uniform sampler2D tMap; uniform float uMode, uAlphaTest; uniform vec3 uTint;
varying vec2 vUv; varying vec3 vN; varying vec3 vCol;
void main() {
  vec4 c = texture2D(tMap, vUv);
  if (c.a < uAlphaTest) discard;
  vec3 n = normalize(vN);
  gl_FragColor = uMode < 0.5 ? vec4(c.rgb * uTint * vCol, 1.0) : vec4(n * 0.5 + 0.5, 1.0);
}`;

// the impostor's width over its height: half for the slim conifers, wider for a round crown
function impostorWidth(v) {
  const p = v.geo.crown.getAttribute('position');
  let r = 0;
  for (let i = 0; i < p.count; i++) r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i)));
  return Math.max(0.5, (2 * r * 1.04) / (v.geo.height * 1.04));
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
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const prevRT = renderer.getRenderTarget();
  const prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  for (const [rt, mode] of [[albedo, 0], [normal, 1]]) {
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    for (let r = 0; r < rows; r++) {
      const v = variants[r];
      const mats = [
        new THREE.ShaderMaterial({ vertexShader: BARK_BAKE_VERT, fragmentShader: BARK_BAKE_FRAG, side: THREE.DoubleSide, defines: { ...v.wood.defines }, uniforms: { ...v.wood.uniforms, tMap: { value: v.wood.map }, uMode: { value: mode }, uTint: { value: v.wood.tint } } }),
        new THREE.ShaderMaterial({ vertexShader: BAKE_VERT, fragmentShader: BAKE_FRAG, side: THREE.DoubleSide, uniforms: { tMap: { value: v.atlas }, uMode: { value: mode }, uAlphaTest: { value: 0.45 }, uTint: { value: new THREE.Color(1, 1, 1) } }, vertexColors: !!v.geo.crown.attributes.color }),
      ];
      const t = new THREE.Mesh(v.geo.trunk, mats[0]), c = new THREE.Mesh(v.geo.crown, mats[1]);
      scene.add(t, c);
      const H = v.geo.height * 1.04, hw = H * v.impW / 2;
      cam.left = -hw; cam.right = hw; cam.top = H; cam.bottom = 0; cam.updateProjectionMatrix();
      for (let k = 0; k < VIEWS; k++) {
        const a = k / VIEWS * Math.PI * 2;
        cam.position.set(Math.sin(a) * 100, 0, Math.cos(a) * 100);
        cam.lookAt(0, 0, 0);
        rt.viewport.set(k * CELL_W, (rows - 1 - r) * CELL_H, CELL_W, CELL_H);
        rt.scissor.copy(rt.viewport);
        rt.scissorTest = true;
        renderer.setRenderTarget(rt);
        renderer.render(scene, cam);
      }
      scene.remove(t, c);
      mats.forEach(m => m.dispose());
    }
  }
  for (const rt of [albedo, normal]) { rt.viewport.set(0, 0, W, Hh); rt.scissor.set(0, 0, W, Hh); rt.scissorTest = false; }
  renderer.setRenderTarget(prevRT);
  renderer.setClearColor(prevClear, prevAlpha);
  return { albedo: albedo.texture, normal: normal.texture, rows };
}

// ---------------------------------------------------------------- the forest
// win: the first window's data (windowBake.js: tree placements, logs). Each new window: prepareWindow / applyWindow
export function buildTrees(RAPIER, world, colliderSurface, renderer, windUniform, win, leafPhoto = null, barkPhotos = null) {
  const group = new THREE.Group(); group.name = 'trees';
  const atlas = makeFoliageAtlas(leafPhoto);
  const bark = makeBarkMaps(barkPhotos);
  const variants = TREE_KINDS.map(k => ({ kind: k.kind, geo: k.build(), wood: woodOf(k.kind, bark) }));
  for (const v of variants) { v.atlas = atlas; v.impW = impostorWidth(v); }

  // ---- near meshes (per variant: trunk + crown instanced)
  const fade = { value: new THREE.Vector2(43, 50) };
  const viewPos = { value: new THREE.Vector3() };
  const uniformsT = { uWind: windUniform, uFade: fade, uViewPos: viewPos, uPat: PAT, ...windUniforms() };
  const near = variants.map((v, i) => {
    const trunkMat = woodMaterial(v.wood);
    patchTreeMaterial(trunkMat, 'trunk', uniformsT, { height: v.geo.height, wood: v.wood });
    const crownMat = new THREE.MeshStandardMaterial({ map: atlas, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.82, metalness: 0, color: v.kind === 'birch' ? 0xf0ffe0 : 0xffffff, vertexColors: !!v.geo.crown.attributes.color });
    // the lamps light the cards from whichever side faces them (lamps.js), as on the grass: the cards' normals point
    // out of the crown, mostly up, so the undersides of the branches stood black in the headlamps
    crownMat.defines = { TK_THIN: '', GI_LEAF: '' };
    patchTreeMaterial(crownMat, 'crown', uniformsT, { translucent: true, crown: crownOf(v.kind, v.geo), height: v.geo.height });
    const depthT = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    patchTreeMaterial(depthT, 'trunkDepth', uniformsT);
    const depthC = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: atlas, alphaTest: 0.42, side: THREE.DoubleSide });
    patchTreeMaterial(depthC, 'crownDepth', uniformsT);
    const MAXN = 1600;
    const trunk = new THREE.InstancedMesh(v.geo.trunk, trunkMat, MAXN);
    trunk.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const crown = new THREE.InstancedMesh(v.geo.crown, crownMat, MAXN);
    // the crown casts from its lighter twin, which only the shadow maps draw (its depth material takes the
    // crown material's map, alpha test and side)
    const crownShadow = new THREE.InstancedMesh(shadowCrown(v.geo.crown), crownMat, MAXN);
    crownShadow.layers.set(SHADOW_LAYER);
    for (const m of [trunk, crown, crownShadow]) {
      m.instanceMatrix = trunk.instanceMatrix;   // one buffer, uploaded once
      m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
      group.add(m);
    }
    crown.castShadow = false;
    crownShadow.receiveShadow = false;
    trunk.customDepthMaterial = depthT;
    crownShadow.customDepthMaterial = depthC;
    return { trunk, crown, crownShadow, crownMat, MAXN };
  });

  // ---- impostors (all trees; the shader hides the ones the near meshes cover)
  const imp = bakeImpostors(renderer, variants);
  const impGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const impMat = new THREE.MeshStandardMaterial({ map: imp.albedo, alphaTest: 0.45, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  impMat.defines = { TK_THIN: '', GI_LEAF: '' };   // lit by the lamps and the sky like the near crowns
  const heights = variants.map(v => v.geo.height * 1.04), widths = variants.map(v => v.impW);
  const softs = variants.map(v => v.kind === 'apple' || v.kind === 'oak' ? 0.6 : 0);
  // the sun on the trunk under the kind's own crown (on the near tree the crown's twin shades it in the shadow map;
  // the card can't: lit in full, a spruce's trunk stood out pale under its skirt)
  const WOOD_SUN = { spruce: 0.25, pine: 0.9, birch: 0.75, dead: 1, apple: 0.55, oak: 0.45 };
  const woodSun = variants.map(v => WOOD_SUN[v.kind] ?? 1);
  // uImpSun: towards the sun (or moon), clouds.js keeps it current
  // uSubFade: past x..y m only the far share of the trees is drawn (windowBake.js SUB_SHARE: the far ring has only
  // those), a little bigger to fill in; so the window moving (its trees replacing the ring's) shows nothing
  const subFade = { value: new THREE.Vector2(SUB_FADE[0], SUB_FADE[1]) };
  const impUniforms = { tImpN: { value: imp.normal }, uImpRows: { value: imp.rows }, uImpH: { value: heights }, uImpW: { value: widths }, uImpSoft: { value: softs }, uImpCrown: { value: variants.map(v => { const c = crownOf(v.kind, v.geo); return new THREE.Vector4(c.cy, c.rx, c.ry, c.sigma); }) }, uImpThrough: { value: variants.map(v => crownOf(v.kind, v.geo).through) }, uImpWood: { value: woodSun }, uImpSun: { value: CLOUD.sun }, uFade: fade, uViewPos: viewPos, uSubFade: subFade, uWind: windUniform, uPat: PAT, ...windUniforms() };
  const IMP_VERT = /* glsl */`
attribute float aVar;
attribute float aSub;
uniform vec2 uSubFade;
varying float vSubKeep;
uniform float uImpRows;
uniform float uImpH[${variants.length}];
uniform float uImpW[${variants.length}];
uniform float uImpSoft[${variants.length}];
uniform vec4 uImpCrown[${variants.length}];   // the crown's ellipsoid: centre height, radii across and up (m), density (leafLight.js)
uniform float uImpThrough[${variants.length}];
uniform float uImpWood[${variants.length}];
uniform vec4 uImpSun;
uniform vec4 uWind;
uniform vec2 uPat;
${WIND_FIELD_GLSL}
varying vec3 vImpL;       // towards the light, in the card's frame (right, up, towards the viewer)
varying vec3 vImpPos;     // this point of the card in that frame (m); z: how much light its leaves let through
varying vec4 vImpCrown;   // the crown's ellipsoid at this tree's size
varying vec3 vTint;
${TINT_GLSL}
uniform vec2 uFade;
uniform vec3 uViewPos;
varying vec2 vImpUv;
varying float vImpYaw;
varying float vTreeDist;
varying vec3 vImpRound;   // a round crown's normal (world), for the soft meadow trees
varying float vImpSoft;
varying float vImpWood;
varying float vImpLift;   // 0 at the foot .. 1 at the top (the indirect light, render/gi.js)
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
vec3 toCam = ${depth ? 'uImpSun.xyz + vec3(1e-4, 0.0, 0.0)' : 'cameraPosition - ip'};   // (in the shadow pass a card faces the light: by that camera's place it turned as the player moved, its shadow with it)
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
vImpLift = smoothstep(0.25, 0.9, position.y);
{
  vec3 fwdL = normalize(vec3(toCam.x, 0.0, toCam.z));
  float isc2 = H / uImpH[int(aVar)];
  vImpL = vec3(dot(uImpSun.xyz, right), uImpSun.y, dot(uImpSun.xyz, fwdL));
  vImpPos = vec3(position.x * H * uImpW[int(aVar)], position.y * H, uImpThrough[int(aVar)]);
  vImpCrown = vec4(uImpCrown[int(aVar)].xyz * isc2, uImpCrown[int(aVar)].w);
}
{
  // the crown as a ball (centre at 0.62 of the height): left / right, up / down and towards the viewer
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
        .replace('#include <begin_vertex>', `vec3 transformed = right * position.x * H * uImpW[int(aVar)] + vec3(0.0, position.y * H, 0.0);
// the far trees lean in the same gusts as the near ones (wind.js): the card sheared, most at the top
{
  vec2 wq = ip.xz + uPat;
  float wph = dot(wq, vec2(0.070563, 0.113515));
  float wsway = 0.75 + 0.25 * sin(uWind.w * 0.85 + wph) + 0.12 * sin(uWind.w * 1.9 + wph * 1.7);
  transformed.xz += uWind.xy * (uWind.z * windGust(wq, uWind.w - 0.5) * wsway * ${TREE_LEAN.toFixed(3)} * position.y * position.y * 0.9);
}`)
        .replace('#include <project_vertex>', `
vec4 mvPosition = viewMatrix * vec4(ip + transformed, 1.0);
gl_Position = projectionMatrix * mvPosition;`)
        .replace('#include <worldpos_vertex>', `
#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
vec4 worldPosition = vec4(ip + transformed, 1.0);
#endif`)
        .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalMatrix * objectNormal;')
        // the card is flat, so its own sun-facing twin (the shadow pass) shades its far half: look the shadow up
        // a crown's radius towards the light, outside the tree; shade from the trees around still lands
        .replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
#if defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0
vSunShadowWorldPosition.xyz += uImpSun.xyz * (0.5 * H * uImpW[int(aVar)]);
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
${depth ? '' : LEAF_PARS + LEAF_PATH_GLSL}
float ditherHash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (ditherHash(gl_FragCoord.xy) >= min(smoothstep(uFade.x, uFade.y, vTreeDist), vSubKeep)) discard;`);
      if (!depth) sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vTint;').replace('#include <normal_fragment_begin>', `
float faceDirection = 1.0;
giLift = vImpLift;
vec3 nObj = texture2D(tImpN, vImpUv).xyz * 2.0 - 1.0;
float cy = cos(vImpYaw), sy = sin(vImpYaw);
vec3 nW = normalize(vec3(cy * nObj.x + sy * nObj.z, nObj.y, -sy * nObj.x + cy * nObj.z));
nW = normalize(mix(nW, normalize(vImpRound), 0.55 * vImpSoft));
vec3 normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
vec3 nonPerturbedNormal = normal;`)
        // the sun on the crown as on the near crowns (leafLight.js): this point of the card taken as the crown's
        // near surface; below the crown it is the trunk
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
    m.customProgramCacheKey = () => 'impostor-' + (depth ? 'd' : 'c') + '-v11';
  };
  patchImp(impMat, false);
  const impDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: imp.albedo, alphaTest: 0.45, side: THREE.DoubleSide });
  patchImp(impDepth, true);
  const mtx = new THREE.Matrix4(), qq = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

  // ---- fallen logs (instanced, three lengths), with streamed colliders: spruce bark, mossy along the top and soiled
  // underneath (bark.js), the sawn or broken ends showing their rings
  const LOG_LEN = [4.2, 6.5, 9.0];
  const logWood = woodOf('log', bark);
  const logMat = woodMaterial(logWood);
  logMat.onBeforeCompile = (sh) => patchBark(sh, logWood);
  logMat.customProgramCacheKey = () => 'log-w' + logWood.key;
  const logMats = [logMat, ...Array(2).fill(new THREE.MeshStandardMaterial({ map: makeEndGrainTexture(), roughness: 0.9, metalness: 0, color: 0xc8c0b8 }))];
  const logGeos = LOG_LEN.map((L) => {
    // along +z, unit radius (the instance scales it by the log's); bark uv: u around, v along in the bark's metres
    const g = new THREE.CylinderGeometry(1, 1.06, L, 16, 1, false).rotateX(Math.PI / 2);
    const uv = g.attributes.uv, N = g.attributes.normal, look = new Float32Array(uv.count * 3);
    for (let j = 0; j < 17 * 2; j++) {   // the side's vertices come first (16 + 1 round, 2 rings)
      uv.setY(j, (uv.getY(j) - 0.5) * L / BARK.spruce[1]);
      const ny = N.getY(j);
      look[j * 3 + 1] = Math.min(1, Math.max(0, 0.15 + ny * 0.85));   // moss along the top
      look[j * 3 + 2] = Math.min(1, Math.max(0, -ny * 1.2 - 0.1));    // soil underneath
    }
    g.setAttribute('aBark', new THREE.BufferAttribute(look, 3));
    return g;
  });
  const logStream = new ColliderStream(RAPIER, world, colliderSurface);
  const qX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

  // ---- the current window: trees (x, y, z, s, yaw, v), their matrices, impostors, chunk index, logs
  const cur = { trees: [], matrices: new Float32Array(0), impMesh: null, chunks: [], logMeshes: [], logItems: [] };
  const activeChunks = new Map(); // chunk index -> [trunk colliders]
  let physChunk = -1, lastX = 1e9, lastZ = 1e9, nearR = 50, impShadow = true, version = 0;

  // build a window's trees and logs (not yet in the scene), in two steps
  const prepare = (w) => {
    const next = {};
    return { next, steps: [() => {
      // the window's trees (x, y, z, s, yaw, v, far share), then the far ring's (x, y, z, s, yaw, v: all far share)
      const T = w.trees, n = T.length / 7, F = w.farTrees || new Float32Array(0), nf = F.length / 6, total = n + nf;
      const trees = new Array(n), matrices = new Float32Array(n * 16), aVar = new Float32Array(Math.max(1, total)), aSub = new Float32Array(Math.max(1, total));
      const geo = impGeo.clone();
      const impMesh = new THREE.InstancedMesh(geo, impMat, Math.max(1, total));
      for (let i = 0; i < n; i++) {
        const t = trees[i] = { x: T[i * 7], y: T[i * 7 + 1], z: T[i * 7 + 2], s: T[i * 7 + 3], yaw: T[i * 7 + 4], v: T[i * 7 + 5] };
        qq.setFromAxisAngle(up, t.yaw); sc.setScalar(t.s); ps.set(t.x, t.y - 0.15, t.z);
        mtx.compose(ps, qq, sc);
        mtx.toArray(matrices, i * 16);
        impMesh.setMatrixAt(i, mtx);
        aVar[i] = t.v; aSub[i] = T[i * 7 + 6];
      }
      for (let i = 0; i < nf; i++) {
        qq.setFromAxisAngle(up, F[i * 6 + 4]); sc.setScalar(F[i * 6 + 3]); ps.set(F[i * 6], F[i * 6 + 1] - 0.15, F[i * 6 + 2]);
        mtx.compose(ps, qq, sc);
        impMesh.setMatrixAt(n + i, mtx);
        aVar[n + i] = F[i * 6 + 5]; aSub[n + i] = 1;
      }
      impMesh.count = total;
      geo.setAttribute('aVar', new THREE.InstancedBufferAttribute(aVar, 1));
      geo.setAttribute('aSub', new THREE.InstancedBufferAttribute(aSub, 1));
      impMesh.frustumCulled = false;
      impMesh.castShadow = impShadow; impMesh.receiveShadow = true;
      impMesh.customDepthMaterial = impDepth;
      // chunk index for near selection
      const chunks = Array.from({ length: CN * CN }, () => []);
      trees.forEach((t, i) => {
        const cx = Math.min(CN - 1, Math.max(0, Math.floor((t.x + HALF) / CHUNK))), cz = Math.min(CN - 1, Math.max(0, Math.floor((t.z + HALF) / CHUNK)));
        chunks[cz * CN + cx].push(i);
      });
      Object.assign(next, { trees, matrices, impMesh, chunks });
    }, () => {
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
        const q = qq.clone().multiply(qX);
        logItems.push({ x, z, make: () => RAPIER.ColliderDesc.cylinder(LOG_LEN[k] / 2, r).setTranslation(x, y, z).setRotation(q).setFriction(0.7) });
      }
      for (const m of logMeshes) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); }
      Object.assign(next, { logMeshes, logItems });
    }] };
  };
  const apply = (next) => {
    if (cur.impMesh) { group.remove(cur.impMesh); cur.impMesh.geometry.dispose(); cur.impMesh.dispose(); }
    for (const m of cur.logMeshes) { group.remove(m); m.dispose(); }
    Object.assign(cur, next);
    group.add(cur.impMesh);
    for (const m of cur.logMeshes) group.add(m);
    // colliders: all of the old window's go, the new ones stream in round the truck
    for (const k of [...activeChunks.keys()]) removeChunk(k);
    logStream.clear();
    for (const it of next.logItems) logStream.add(it.x, it.z, it.make, SURFACES.wood);
    physChunk = -1; lastX = 1e9;
    version++;
  };

  // ---- trunk colliders are streamed in around the truck: Rapier's step cost grows with static colliders too
  // (16k trunks: +1.9 ms per 240 Hz step), so only chunks within ~70 m have them (a few hundred trunks).
  const addChunk = (ci) => {
    const list = [];
    for (const i of cur.chunks[ci]) {
      const t = cur.trees[i], v = variants[t.v];
      const r = Math.max(0.12, v.geo.trunkR * t.s * 0.95);
      const c = world.createCollider(RAPIER.ColliderDesc.cylinder(1.6, r).setTranslation(t.x, t.y + 1.4, t.z).setFriction(0.6));
      colliderSurface.set(c.handle, SURFACES.wood);
      list.push(c);
    }
    activeChunks.set(ci, list);
  };
  function removeChunk(ci) {
    for (const c of activeChunks.get(ci)) { colliderSurface.delete(c.handle); world.removeCollider(c, false); }
    activeChunks.delete(ci);
  }
  { const first = prepare(win); for (const s of first.steps) s(); apply(first.next); }

  // stream trunk colliders around a point (the truck): chunks within 2 chunk rings stay loaded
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

  const counts = new Int32Array(variants.length);
  const api = {
    // per kind, for the traced light's model of the crowns (render/giWorld.js)
    kinds: variants.map(v => ({ kind: v.kind, height: v.geo.height, crownR: v.geo.crownR, crownBase: v.geo.crownBase ?? v.geo.height * 0.3 })),
    group, variants, near, atlas, fade, updatePhysics,
    get trees() { return cur.trees; },
    get impMesh() { return cur.impMesh; },
    get logs() { return cur.logItems; },
    get version() { return version; },
    prepareWindow: prepare, applyWindow: apply,
    get colliderCount() { let n = 0; for (const l of activeChunks.values()) n += l.length; return n; },
    configure(q) {
      const r = q.treeNear || 50; // presets: 40 m low/medium, 50 m otherwise
      fade.value.set(r * 0.86, r);
      nearR = r;
      impShadow = !!q.impostorShadows;
      if (cur.impMesh) cur.impMesh.castShadow = impShadow;
      lastX = 1e9;
      for (const n of near) n.crownMat.alphaToCoverage = q.msaa > 0;
    },
    update(dt, camera) {
      viewPos.value.copy(camera.position);
      const cx = camera.position.x, cz = camera.position.z;
      if (Math.hypot(cx - lastX, cz - lastZ) < 0.75) return;
      lastX = cx; lastZ = cz;
      counts.fill(0);
      const R = nearR + 2, R2 = R * R, { trees, matrices, chunks } = cur;
      const c0x = Math.max(0, Math.floor((cx - R + HALF) / CHUNK)), c1x = Math.min(CN - 1, Math.floor((cx + R + HALF) / CHUNK));
      const c0z = Math.max(0, Math.floor((cz - R + HALF) / CHUNK)), c1z = Math.min(CN - 1, Math.floor((cz + R + HALF) / CHUNK));
      for (let a = c0x; a <= c1x; a++) for (let b = c0z; b <= c1z; b++) {
        for (const i of chunks[b * CN + a]) {
          const t = trees[i];
          const dx = t.x - cx, dz = t.z - cz;
          if (dx * dx + dz * dz > R2) continue;
          const n = near[t.v];
          const k = counts[t.v];
          if (k >= n.MAXN) continue;
          n.trunk.instanceMatrix.array.set(matrices.subarray(i * 16, i * 16 + 16), k * 16);
          counts[t.v] = k + 1;
        }
      }
      near.forEach((n, vi) => {
        n.trunk.count = n.crown.count = n.crownShadow.count = counts[vi];
        const im = n.trunk.instanceMatrix;   // shared by the crown and its twin
        im.clearUpdateRanges();
        im.addUpdateRange(0, counts[vi] * 16);
        im.needsUpdate = true;
      });
    },
  };
  return api;
}
