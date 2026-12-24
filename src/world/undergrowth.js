import * as THREE from 'three';
import { MAP_SIZE } from './terrain.js';
import { buildPlant } from './foliage.js';
import { NO_FLIP_NORMAL } from './trees.js';
import { PAT, PAT_GLSL, PAT_PERIOD, pp, ppf } from './origin.js';
import { WIND_FIELD_GLSL, SWAY_PARS, SWAY_OUT, windUniforms, swayMaterial } from './wind.js';
import { NEAR_SHADOW_LAYER } from '../render/cascadeShadow.js';
import { LEAF_PARS, LEAF_PATH_GLSL, leafLightsBegin } from './leafLight.js';

const HALF = MAP_SIZE / 2;

const CAST_RANGE = 56;
const FIELD_RADIUS = 80;
export const FIELDS = {
  far: { value: new THREE.Vector2(FIELD_RADIUS * 0.62, FIELD_RADIUS * 0.85) },
  lavender: { value: new THREE.Vector4(0.95, pp(260), 0.6, 0.17) },
  poppy: { value: new THREE.Vector4(0.9, pp(190), 0.62, 0.61) },
};

const FIELD_PARS = `
uniform highp sampler2D tHeight;
uniform sampler2D tSplat, tNoise, tNrm;
uniform highp sampler2DArray tGround;
uniform float uRock;
uniform vec4 uMap;
uniform float uSpacing;
uniform vec4 uShape;
uniform vec4 uKind;
uniform vec4 uField;
uniform vec3 uCellPat;
${PAT_GLSL}
vec2 uHash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float uHgt(ivec2 g) { g = clamp(g, ivec2(0), ivec2(int(uMap.z) - 1)); return texelFetch(tHeight, ivec2(g.y, g.x), 0).r; }
float uGround(vec2 xz) {
  vec2 f = (xz + uMap.x) / uMap.y;
  ivec2 i = ivec2(floor(f)); vec2 t = f - vec2(i);
  float h00 = uHgt(i), h10 = uHgt(i + ivec2(1, 0)), h01 = uHgt(i + ivec2(0, 1)), h11 = uHgt(i + ivec2(1, 1));
  return t.x + t.y <= 1.0 ? h00 + (h10 - h00) * t.x + (h01 - h00) * t.y : h11 + (h01 - h11) * (1.0 - t.x) + (h10 - h11) * (1.0 - t.y);
}
`;
const PARS = `${FIELD_PARS}uniform vec4 uRad;
uniform vec4 uWind;
uniform vec2 uViewXZ;
${WIND_FIELD_GLSL}
attribute float aWind;
attribute vec2 aCell;
vec3 plantBlow(vec3 lp, vec2 pq, vec3 k, float t) {
  float gust = windGust(pq, t), sway = sin(t * k.x + k.y);
  lp.xz += uWind.xy * uWind.z * aWind * aWind * k.z * (0.13 * gust + 0.06 * sway * (0.5 + 0.6 * gust));
  return lp + vec3(sin(t * 4.3 + dot(lp, vec3(3.1, 2.3, 1.7))), 0.0, cos(t * 3.7 + dot(lp, vec3(1.9, 2.9, 2.3)))) * 0.025 * aWind * uWind.z;
}
`;

const PLANT_LIGHT = {
  fern: { bulge: 0.9, sigma: 0.7, through: 0.8, foot: 0.65 },
  shrub: { bulge: 2.0, sigma: 1.1, through: 0.7, foot: 0.6 },
  flowers: { bulge: 0.7, sigma: 0.5, through: 0.9, foot: 0.55 },
  tuft: { bulge: 0.7, sigma: 0.7, through: 0.9, foot: 0.45 },
  rockgrass: { bulge: 0.7, sigma: 0.7, through: 0.9, foot: 0.5 },
  lavender: { bulge: 0.8, sigma: 0.7, through: 0.6, foot: 0.55 },
  poppy: { bulge: 0.7, sigma: 0.4, through: 1.0, foot: 0.55 },
  yarrow: { bulge: 0.7, sigma: 0.5, through: 0.8, foot: 0.55 },
  juniper: { bulge: 1.6, sigma: 1.0, through: 0.4, foot: 0.6 },
  seedgrass: { bulge: 0.6, sigma: 0.4, through: 1.0, foot: 0.5 },
  herb: { bulge: 1.0, sigma: 0.7, through: 0.9, foot: 0.6 },
};
const LIGHT_PARS = `
uniform vec4 uCloudSun;
uniform vec4 uLeafC;
uniform vec4 uLeafK;
varying vec2 vPlant;
varying vec3 vPlTint;
${LEAF_PATH_GLSL}`;
const LIGHT = `
vPlant = vec2(1.0); vPlTint = vec3(1.0);
float plPush = 0.0;
if (plSc > 0.0) {
  vec2 hT = uHash22(cellH + uShape.w + 5.3);
  vPlTint = mix(vec3(0.89, 0.99, 1.07), vec3(1.1, 1.01, 0.84), hT.x) * (0.78 + 0.38 * hT.y);
  vec3 pc = vec3(0.0, uLeafC.x, 0.0), pr = uLeafC.yzy;
  vec3 pe = (position - pc) / pr;
  pe /= max(length(pe), 1.0);
  objectNormal = normalize(pe * uLeafK.x + vec3(0.0, 1.0, 0.0));
  objectNormal.xz = plR * objectNormal.xz;
  vec3 pl = uCloudSun.xyz;
  pl.xz = transpose(plR) * pl.xz;
  float path = leafPath(position, normalize(pl), pc, pr) * plSc;
  float up = clamp((position.y - (pc.y - pr.y)) / (2.0 * pr.y), 0.0, 1.0);
  float foot = mix(uLeafK.z, 1.0, smoothstep(0.0, 0.6, up));
  vPlant = vec2(exp(-uLeafC.w * path) * foot, foot);
  plPush = path + uLeafK.w * plSc;
}
`;

const CELL_AT = `vec2 cellH = mod(cellIdx + uCellPat.xy, uCellPat.z);
vec2 hA = uHash22(cellH + uShape.w), hB = uHash22(cellH + uShape.w + 17.17);
vec2 pxz = (cellIdx + hA) * uSpacing, pq = (cellH + hA) * uSpacing;
`;
const GROWS = `precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
uniform vec2 uWindow;
out vec4 grows;
${FIELD_PARS}
void main() {
vec2 cellIdx = uWindow + floor(gl_FragCoord.xy);
${CELL_AT}vec4 gd = textureLod(tGround, vec3((pxz + uMap.x + 0.5) / (uMap.w + 1.0), 0.0), 0.0);
vec4 sp = textureLod(tSplat, ((pxz + uMap.x) / uMap.y + 0.5) / uMap.z, 0.0);
vec4 nz = textureLod(tNoise, pq / ${ppf(53)}, 0.0);
float bare = clamp(1.0 - (sp.r + sp.g + sp.b + sp.a) * 2.5, 0.0, 1.0) * (1.0 - smoothstep(0.3, 0.6, gd.b));
float forest = smoothstep(0.25, 0.75, gd.g);
float meadow = gd.a * (1.0 - forest);
float dens = uKind.x * forest * smoothstep(0.3, 0.55, nz.r + 0.15)
           + uKind.y * meadow * smoothstep(0.5, 0.7, nz.b)
           + uKind.z * (forest * 0.6 + meadow * 0.25) * smoothstep(0.35, 0.6, nz.g)
           + uKind.w * meadow * smoothstep(0.45, 0.6, nz.a);
if (uField.x > 0.0) {
  vec4 fn = textureLod(tNoise, pq / uField.y + uField.w, 0.0);
  float patchK = smoothstep(uField.z, uField.z + 0.1, fn.r * 0.7 + fn.g * 0.3);
  dens += uField.x * smoothstep(0.15, 0.5, gd.a) * (1.0 - forest) * patchK;
}
dens *= bare;
if (uRock > 0.0) {
  vec4 nr = textureLod(tNrm, ((pxz + uMap.x) / uMap.y + 0.5) / uMap.z, 0.0);
  vec2 nxz = nr.rg * 2.0 - 1.0;
  float ny = sqrt(max(0.0, 1.0 - dot(nxz, nxz)));
  float rocky = max(sp.b, smoothstep(0.22, 0.34, 1.0 - ny)) * smoothstep(0.45, 0.65, ny);
  vec4 ld = textureLod(tGround, vec3((pxz + uMap.x + 0.5) / (uMap.w + 1.0), 1.0), 0.0);
  vec3 rp = vec3(pxz.x, uGround(pxz), pxz.y);
  float north = clamp(-dot(normalize(nxz + vec2(1e-4, 0.0)), vec2(0.41, -0.91)), 0.0, 1.0) * smoothstep(0.92, 0.6, ny);
  vec4 mn = textureLod(tNoise, rp.xz / 5.3 + rp.y * 0.07, 0.0);
  float blot = textureLod(tNoise, (rp.xz + rp.y * 0.7) / 19.0, 0.0).a;
  float drive = ld.r * 0.55 + north * 0.35 + smoothstep(0.55, 0.85, ny) * 0.45 + smoothstep(0.75, 1.0, ld.a) * 0.25 - 0.47
    + (mn.r - 0.5) * 0.5 + (blot - 0.5) * 0.3;
  vec4 cl = textureLod(tNoise, pxz / 1.4 + 5.3, 0.0);
  float clump = smoothstep(0.55, 0.68, cl.g * 0.75 + cl.r * 0.25);
  dens += uRock * rocky * smoothstep(0.08, 0.3, drive) * clump;
}
dens *= uShape.z;
float inMap = step(max(abs(pxz.x), abs(pxz.y)), uMap.x - 2.0);
grows = vec4(hB.x < dens ? inMap : 0.0);
}`;
const PLACE = `vec2 cellIdx = aCell;
${CELL_AT}float shrink = 1.0 - smoothstep(uRad.x, uRad.y, distance(pxz, uViewXZ));
vec3 objectNormal = vec3(0.0, 1.0, 0.0);
vec3 uPos = vec3(0.0, -1e4, 0.0);
mat2 plR = mat2(1.0); float plSc = 0.0; vec3 plDrift = vec3(0.0);
if (shrink > 0.0) {
  float sc = mix(uShape.x, uShape.y, hB.y) * (0.15 + 0.85 * shrink) * smoothstep(0.0, 0.2, shrink);
  float yaw = hA.x * 6.2831853 + hB.y * 3.1;
  float c = cos(yaw), s = sin(yaw);
  mat2 R = mat2(c, -s, s, c);
  vec3 lp = position * sc;
  lp.xz = R * lp.xz;
  plR = R; plSc = sc;
  vec3 still = lp;
  lp = plantBlow(still, pq, vec3(1.7 + hA.y, pxz.x * 0.3 + pxz.y * 0.2, sc), uWind.w);
#ifdef SWAY
  if (uSway.x > 0.0) plDrift = lp - plantBlow(still, pq, vec3(1.7 + hA.y, pxz.x * 0.3 + pxz.y * 0.2, sc), uWind.w - uSway.x);
#endif
  float gy = uGround(pxz);
  uPos = vec3(pxz.x, gy - 0.03, pxz.y) + lp;
}`;

export function buildUndergrowth(renderer, terrain, terrainView, cull, atlas, windUniform) {
  const U = terrainView.uniforms;
  const group = new THREE.Group();
  group.name = 'undergrowth';
  const viewXZ = { value: new THREE.Vector2() };
  const shared = { uViewXZ: viewXZ, tHeight: U.tHeight, tSplat: U.tSplat, tGround: U.tGround, tNoise: U.tNoise, tNrm: U.tNrm, uMap: U.uMap, uWind: windUniform, ...windUniforms() };

  const makeKind = (name, geoBase, spacing, radius, shape, kind, field = [0, 200, 0.6, 0], rock = 0, opts = {}) => {
    const uniforms = {
      ...shared,
      uSpacing: { value: spacing }, uWindow: { value: new THREE.Vector2() },
      uCellPat: { value: new THREE.Vector3(0, 0, 1) }, uPat: PAT,
      uRad: { value: new THREE.Vector4(radius * 0.7, radius, 0, 0) },
      uShape: { value: new THREE.Vector4(...shape) },
      uKind: { value: new THREE.Vector4(...kind) },
      uField: { value: new THREE.Vector4(...field) },
      uRock: { value: rock },
    };
    geoBase.computeBoundingBox();
    const bb = geoBase.boundingBox, pl = PLANT_LIGHT[name];
    const rx = 0.9 * Math.max(-bb.min.x, bb.max.x, -bb.min.z, bb.max.z), ry = 0.5 * (bb.max.y - bb.min.y);
    const lit = {
      uLeafC: { value: new THREE.Vector4(bb.min.y + ry, rx, ry, pl.sigma) },
      uLeafK: { value: new THREE.Vector4(pl.bulge, pl.through, pl.foot, opts.casts ? 0.4 * rx : 0) },
    };
    const mat = new THREE.MeshStandardMaterial({ map: atlas, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
    if (opts.color) mat.color.setRGB(...opts.color);
    mat.defines = { TK_THIN: '', TK_LEAF: '', GI_FAST: '', ...(opts.casts ? { SUN_PUSH: '' } : {}) };
    swayMaterial(mat);
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms, lit);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + PARS + LIGHT_PARS)
        .replace('#include <beginnormal_vertex>', '\n' + PLACE + LIGHT)
        .replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
#if defined( SUN_PUSH ) && defined( USE_SHADOWMAP )
vSunPush = plPush;
#endif`)
        .replace('#include <begin_vertex>', 'vec3 transformed = uPos;')
        .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(transformed, 1.0);\ngl_Position = projectionMatrix * mvPosition;\n\n#ifdef SWAY\nsetSway(plDrift, mvPosition.xyz);\n#endif')
        .replace('#include <worldpos_vertex>', '#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0\nvec4 worldPosition = vec4(transformed, 1.0);\n#endif');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec4 uLeafK;\nvarying vec2 vPlant;\nvarying vec3 vPlTint;\n' + SWAY_PARS + LEAF_PARS)
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>' + SWAY_OUT)
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vPlTint;')
        .replace('#include <normal_fragment_begin>', NO_FLIP_NORMAL)
        .replace('#include <lights_fragment_begin>', 'leafSelf = vPlant.x; leafThrough = uLeafK.y;\n' + leafLightsBegin())
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= max(vPlant.y, 0.0); reflectedLight.indirectSpecular *= 0.3 * max(vPlant.y, 0.0);');
    };
    mat.customProgramCacheKey = () => 'undergrowth-v11';
    let depth = null;
    if (opts.casts) {
      depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: atlas, alphaTest: 0.42, side: THREE.DoubleSide });
      depth.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uniforms);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\n' + PARS)
          .replace('#include <begin_vertex>', PLACE + '\nvec3 transformed = uPos;')
          .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(transformed, 1.0);\ngl_Position = projectionMatrix * mvPosition;')
          .replace('#include <worldpos_vertex>', '');
      };
      depth.customProgramCacheKey = () => 'undergrowth-depth-v2';
    }
    const meshes = [false, ...(depth ? [true] : [])].map((caster) => {
      const m = new THREE.Mesh(new THREE.InstancedBufferGeometry(), mat);
      m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = 0.3;
      m.castShadow = caster; m.receiveShadow = !caster;
      if (caster) { m.layers.set(NEAR_SHADOW_LAYER); m.customDepthMaterial = depth; }
      m.visible = false;
      group.add(m);
      return { mesh: m, caster, n: 0, data: null, attr: null };
    });
    const share = Math.min(1, shape[2] * Math.max(kind[0] + kind[2] * 0.6, kind[1] + kind[2] * 0.25 + kind[3]) + shape[2] * (field[0] + rock));
    return { name, mat, uniforms, meshes, geoBase, share, plants: null, n: 0, tall: bb.max.y * shape[1], baseTall: bb.max.y * shape[1], baseSpacing: spacing, spacing, radius, baseRadius: radius, maxRadius: opts.maxRadius ?? Infinity, maxGrow: opts.maxGrow ?? Infinity, baseScale: [shape[0], shape[1]], W: 0, cx: NaN, cz: NaN, job: 0, rt: null };
  };

  const kinds = [
    makeKind('fern', buildPlant('fern', 11), 1.6, 44, [0.75, 1.35, 0.8, 3.1], [1, 0, 0, 0]),
    makeKind('shrub', buildPlant('bush', 12), 3.6, 72, [0.45, 1.13, 0.55, 7.7], [0, 0, 1, 0], undefined, 0, { casts: true }),
    makeKind('flowers', buildPlant('flowers', 13), 1.25, 36, [0.7, 1.15, 0.6, 11.3], [0, 1, 0, 0]),
    makeKind('tuft', buildPlant('tuft', 14), 1.0, 32, [0.7, 1.4, 0.45, 19.9], [0.25, 0, 0, 1]),
    makeKind('rockgrass', buildPlant('tuft', 21), 0.4, 14, [0.25, 0.55, 1.0, 37.1], [0, 0, 0, 0], undefined, 1, { maxRadius: 45, color: [0.9, 1.0, 0.58] }),
    makeKind('yarrow', buildPlant('yarrow', 17), 1.9, 38, [0.7, 1.2, 0.45, 41.9], [0, 0.6, 0, 0.8], undefined, 0, { maxGrow: 1.6 }),
    makeKind('seedgrass', buildPlant('seedgrass', 18), 1.6, 40, [0.7, 1.3, 0.42, 47.3], [0.1, 0.5, 0, 0.9], undefined, 0, { maxGrow: 1.6 }),
    makeKind('juniper', buildPlant('juniper', 19), 5.2, 72, [0.45, 1.05, 0.45, 53.1], [0, 0, 1, 0.15], undefined, 0, { casts: true, maxGrow: 1.6 }),
    makeKind('herb', buildPlant('herb', 20), 2.3, 34, [0.55, 1.0, 0.4, 59.7], [0.45, 0, 0, 0.6], undefined, 0, { maxGrow: 1.6 }),
    makeKind('lavender', buildPlant('lavender', 15), 0.85, 46, [0.75, 1.15, 1.0, 23.7], [0, 0, 0, 0], FIELDS.lavender.value.toArray()),
    makeKind('poppy', buildPlant('poppy', 16), 0.7, 40, [0.7, 1.1, 1.0, 29.3], [0, 0.12, 0, 0], FIELDS.poppy.value.toArray()),
  ];

  const GROW_UNIFORMS = ['tHeight', 'tSplat', 'tNoise', 'tNrm', 'tGround', 'uRock', 'uMap', 'uSpacing', 'uShape', 'uKind', 'uField', 'uCellPat', 'uPat', 'uWindow'];
  const quad = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.RawShaderMaterial({
    uniforms: Object.fromEntries(GROW_UNIFORMS.map(k => [k, { value: null }])),
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position, 1.0); }', fragmentShader: GROWS,
  }));
  quad.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  quad.frustumCulled = false;
  const flat = new THREE.Camera();
  let enabled = true, seen = -1;

  const resize = (K) => {
    K.reach = Math.max(8, K.radius * 0.08);
    K.W = 2 * Math.ceil((K.radius + K.reach) / K.spacing) + 2;
    K.rt?.dispose();
    K.rt = new THREE.WebGLRenderTarget(K.W, K.W, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    K.job++; K.n = 0; K.cx = NaN; K.pending = false;
    const most = Math.ceil(K.W * K.W * Math.min(1, K.share * 1.1)) + 64;
    K.plants = new Float32Array(most * 5);
    for (const M of K.meshes) {
      const g = new THREE.InstancedBufferGeometry(), cap = M.caster ? Math.min(most, Math.ceil((2 * CAST_RANGE / K.spacing + 2) ** 2)) : most;
      for (const a of ['position', 'normal', 'uv', 'aWind']) g.setAttribute(a, K.geoBase.getAttribute(a));
      g.setIndex(K.geoBase.getIndex());
      M.data = new Float32Array(cap * 2);
      M.attr = new THREE.InstancedBufferAttribute(M.data, 2).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aCell', M.attr);
      g.instanceCount = 0;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
      M.mesh.geometry.dispose(); M.mesh.geometry = g; M.mesh.visible = false; M.cap = cap;
    }
  };

  const collect = (K, px, wx, wz, cx, cz) => {
    const { W, spacing: s, plants: P } = K, found = [];
    for (let i = 0, n = W * W; i < n; i++) if (px[i * 4] > 127) { const x = i % W, z = (i - x) / W; found.push([(wx + x + 0.5) * s - cx, (wz + z + 0.5) * s - cz, wx + x, wz + z]); }
    found.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1]);
    const n = K.n = Math.min(found.length, P.length / 5);
    for (let i = 0; i < n; i++) {
      const f = found[i], x = f[0] + cx, z = f[1] + cz, o = i * 5;
      P[o] = x; P[o + 1] = terrain.surfaceHeight(x, z); P[o + 2] = z; P[o + 3] = f[2]; P[o + 4] = f[3];
    }
    K.cx = cx; K.cz = cz; K.fresh = true; K.old = false;
  };

  const grow = (K, now) => {
    const s = K.spacing, cx = cull.x, cz = cull.z, wx = Math.floor(cx / s) - K.W / 2, wz = Math.floor(cz / s) - K.W / 2, job = ++K.job, px = K.px?.length === K.W * K.W * 4 ? K.px : (K.px = new Uint8Array(K.W * K.W * 4));
    const u = K.uniforms, prev = renderer.getRenderTarget(), auto = renderer.autoClear;
    u.uWindow.value.set(wx, wz);
    for (const k of GROW_UNIFORMS) quad.material.uniforms[k].value = u[k].value;
    quad.material.uniformsNeedUpdate = true;
    renderer.autoClear = false;
    renderer.setRenderTarget(K.rt); renderer.render(quad, flat);
    renderer.setRenderTarget(prev); renderer.autoClear = auto;
    if (now) { renderer.readRenderTargetPixels(K.rt, 0, 0, K.W, K.W, px); K.pending = false; collect(K, px, wx, wz, cx, cz); return; }
    K.pending = true;
    renderer.readRenderTargetPixelsAsync(K.rt, 0, 0, K.W, K.W, px).then(() => { if (job !== K.job) return; K.pending = false; collect(K, px, wx, wz, cx, cz); }, () => { if (job === K.job) { K.pending = false; K.cx = NaN; } });
  };

  const fill = (K) => {
    const P = K.plants, R = K.radius + cull.margin, half = K.spacing * 0.75, r = half + K.tall, cast = CAST_RANGE + cull.margin;
    for (const M of K.meshes) {
      const D = M.data, lim = M.caster ? Math.min(R, cast) : R;
      let n = 0;
      for (let i = 0, o = 0; i < K.n && n < M.cap; i++, o += 5) {
        const x = P[o], z = P[o + 2], dx = x - cull.x, dz = z - cull.z;
        if (dx * dx + dz * dz > (lim + half) ** 2) continue;
        if (!(M.caster ? cull.ball(x, P[o + 1], z, r + 6) : cull.sees(x, P[o + 1], z, r, P[o + 1] + K.tall + half))) continue;
        D[n * 2] = P[o + 3]; D[n * 2 + 1] = P[o + 4]; n++;
      }
      M.mesh.geometry.instanceCount = n;
      M.mesh.visible = n > 0;
      M.attr.clearUpdateRanges(); M.attr.addUpdateRange(0, n * 2); M.attr.needsUpdate = true;
    }
    K.fresh = false;
  };

  return {
    group, kinds,
    get count() { return kinds.reduce((n, K) => n + K.meshes[0].mesh.geometry.instanceCount, 0); },
    shift(dx, dz) {
      for (const K of kinds) {
        for (let o = 0; o < K.n * 5; o += 5) { K.plants[o] -= dx; K.plants[o + 2] -= dz; K.plants[o + 3] -= Math.round(dx / K.spacing); K.plants[o + 4] -= Math.round(dz / K.spacing); }
        K.cx -= dx; K.cz -= dz; K.job++; K.pending = false; K.old = true;
      }
    },
    configure(q) {
      const dens = q.bushes ?? 1, dist = q.bushDist ?? 1, hs = q.bushHeight ?? 1;
      enabled = q.veg !== 'off' && dens > 0 && dist > 0;
      group.visible = enabled;
      if (!enabled) return;
      for (const K of kinds) {
        const r = Math.min(K.baseRadius * dist, K.uniforms.uField.value.x > 0 ? FIELD_RADIUS : Infinity, K.maxRadius);
        const spacing = 256 / Math.max(1, Math.round(256 * Math.sqrt(dens) / K.baseSpacing));
        const same = K.rt && K.radius === r && K.spacing === spacing;
        K.radius = r;
        K.spacing = K.uniforms.uSpacing.value = spacing;
        K.uniforms.uRad.value.set(r * 0.7, r, 0, 0);
        K.uniforms.uShape.value.x = K.baseScale[0] * Math.min(hs, K.maxGrow);
        K.uniforms.uShape.value.y = K.baseScale[1] * Math.min(hs, K.maxGrow);
        K.tall = K.baseTall * Math.min(hs, K.maxGrow);
        if (!same) resize(K);
        K.fresh = true;
      }
    },
    update(dt, camera) {
      if (!enabled) return;
      viewXZ.value.set(camera.position.x, camera.position.z);
      const moved = cull.epoch !== seen;
      seen = cull.epoch;
      let asked = false;
      for (const K of kinds) {
        const pc = Math.round(PAT_PERIOD / K.spacing);
        K.uniforms.uCellPat.value.set(Math.round(PAT.value.x / K.spacing) % pc, Math.round(PAT.value.y / K.spacing) % pc, pc);
        const off = Math.hypot(cull.x - K.cx, cull.z - K.cz);
        if (!(off < K.reach)) grow(K, true);
        else if ((K.old || off > K.reach * 0.4) && !K.pending && !asked) { asked = true; grow(K, false); }
        if (moved || K.fresh) fill(K);
      }
    },
  };
}
