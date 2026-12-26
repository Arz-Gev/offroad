import * as THREE from 'three';
import { MAP_SIZE, CELL } from './terrain.js';
import { buildPlant } from './foliage.js';
import { NO_FLIP_NORMAL } from './trees.js';
import { PAT, PAT_GLSL, PAT_PERIOD, mod, pp } from './origin.js';
import { WIND_FIELD_GLSL, SWAY_PARS, SWAY_OUT, windUniforms, swayMaterial } from './wind.js';
import { NEAR_SHADOW_LAYER } from '../render/cascadeShadow.js';
import { LEAF_PARS, LEAF_PATH_GLSL, leafLightsBegin } from './leafLight.js';
import { SOIL, SOIL_GLSL } from '../render/soilMap.js';
import { BEND, BEND_GLSL } from './bend.js';

const HALF = MAP_SIZE / 2;

const CAST_RANGE = 56;
const FIELD_RADIUS = 80;
export const FIELDS = {
  far: { value: new THREE.Vector2(FIELD_RADIUS * 0.62, FIELD_RADIUS * 0.85) },
  lavender: { value: new THREE.Vector4(0.42, pp(260), 0.62, 0.17) },
  poppy: { value: new THREE.Vector4(0.36, pp(190), 0.65, 0.61) },
};

const PARS = `
uniform highp sampler2D tHeight;
uniform vec4 uMap;
uniform float uSpacing;
uniform vec4 uShape;
uniform float uLeafTall;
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
uniform vec4 uRad;
uniform vec4 uWind;
uniform vec2 uViewXZ;
${WIND_FIELD_GLSL}
attribute float aWind;
attribute vec2 aCell;
${SOIL_GLSL}${BEND_GLSL}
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
  meadow: { bulge: 0.7, sigma: 0.4, through: 1.0, foot: 0.55 },
  willow: { bulge: 1.8, sigma: 0.8, through: 0.7, foot: 0.6 },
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
  vPlTint = mix(vec3(0.92, 0.99, 1.05), vec3(1.08, 1.01, 0.9), hT.x) * (0.78 + 0.38 * hT.y);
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

const PLACE = `vec2 cellH = mod(aCell + uCellPat.xy, uCellPat.z);
vec2 hA = uHash22(cellH + uShape.w), hB = uHash22(cellH + uShape.w + 17.17);
vec2 pxz = (aCell + hA) * uSpacing, pq = (cellH + hA) * uSpacing;
float shrink = 1.0 - smoothstep(uRad.x, uRad.y, distance(pxz, uViewXZ));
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
  vec4 so = soilShape(pxz, uPat);
  float gy = uGround(pxz) + so.r, press = smoothstep(0.08, 0.34, so.a), torn = smoothstep(0.5, 0.78, so.a);
  vec2 pushed = bendShake(bendAt(pxz + lp.xz * 0.7, uPat), uWind.w, hA.y);
  float th = hB.y * 40.0;
  pushed += vec2(cos(th), sin(th)) * press * 1.2;
  float pl = length(pushed);
  if (pl > 0.004) {
    float la = min(pl, 1.42);
    lp = vec3(lp.xz * (1.0 - 0.25 * press) + pushed / pl * (max(lp.y, 0.0) * sin(la)), lp.y > 0.0 ? lp.y * (0.06 + 0.94 * cos(la)) : lp.y).xzy;
  }
  lp *= 1.0 - (sc * uLeafTall > 0.9 ? 0.45 : 0.85) * torn;
  uPos = vec3(pxz.x, gy - 0.03, pxz.y) + lp;
}`;

const F = Math.fround, F1 = F(0.1031), F2 = F(0.1030), F3 = F(0.0973), F4 = F(33.33), F5 = F(17.17);
const fr = v => v - Math.floor(v), clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const ss = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
function hash22(x, y, out) {
  let a = F(fr(F(x * F1))), b = F(fr(F(y * F2))), c = F(fr(F(x * F3)));
  const d = F(F(F(a * F(b + F4)) + F(b * F(c + F4))) + F(c * F(a + F4)));
  a = F(a + d); b = F(b + d); c = F(c + d);
  out[0] = fr(F(F(a + b) * c)); out[1] = fr(F(F(a + c) * b));
}
function texel(data, n, x, y, wrap, out, base = 0) {
  let i = Math.floor(x), j = Math.floor(y), i1 = i + 1, j1 = j + 1;
  const tx = x - i, ty = y - j, m = n - 1;
  if (wrap) { i &= m; j &= m; i1 &= m; j1 &= m; }
  else { i = Math.min(m, Math.max(0, i)); j = Math.min(m, Math.max(0, j)); i1 = Math.min(m, Math.max(0, i1)); j1 = Math.min(m, Math.max(0, j1)); }
  const a = base + (j * n + i) * 4, b = base + (j * n + i1) * 4, c = base + (j1 * n + i) * 4, d = base + (j1 * n + i1) * 4;
  const wa = (1 - tx) * (1 - ty) / 255, wb = tx * (1 - ty) / 255, wc = (1 - tx) * ty / 255, wd = tx * ty / 255;
  for (let k = 0; k < 4; k++) out[k] = data[a + k] * wa + data[b + k] * wb + data[c + k] * wc + data[d + k] * wd;
}

export function buildUndergrowth(terrain, terrainView, cull, atlas, windUniform) {
  const U = terrainView.uniforms;
  const group = new THREE.Group();
  group.name = 'undergrowth';
  const viewXZ = { value: new THREE.Vector2() };
  const shared = { uViewXZ: viewXZ, tHeight: U.tHeight, uMap: U.uMap, uWind: windUniform, ...windUniforms() };

  const makeKind = (name, geoBase, spacing, radius, shape, kind, field = [0, 200, 0.6, 0], rock = 0, opts = {}) => {
    const uniforms = {
      ...shared,
      uSpacing: { value: spacing },
      uCellPat: { value: new THREE.Vector3(0, 0, 1) }, uPat: PAT,
      uRad: { value: new THREE.Vector4(radius * 0.7, radius, 0, 0) },
      uShape: { value: new THREE.Vector4(...shape) }, uLeafTall: { value: 1 }, ...SOIL, ...BEND,
    };
    geoBase.computeBoundingBox();
    const bb = geoBase.boundingBox, pl = PLANT_LIGHT[name];
    uniforms.uLeafTall.value = bb.max.y;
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
    mat.customProgramCacheKey = () => 'undergrowth-bend';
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
      depth.customProgramCacheKey = () => 'undergrowth-depth-bend';
    }
    const meshes = [false, ...(depth ? [true] : [])].map((caster) => {
      const g = new THREE.InstancedBufferGeometry(), m = new THREE.Mesh(g, mat);
      for (const a of ['position', 'normal', 'uv', 'aWind']) g.setAttribute(a, geoBase.getAttribute(a));
      g.instanceCount = 0;
      m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = 0.3;
      m.castShadow = caster; m.receiveShadow = !caster;
      if (caster) { m.layers.set(NEAR_SHADOW_LAYER); m.customDepthMaterial = depth; }
      m.visible = false;
      group.add(m);
      return { mesh: m, caster, n: 0, data: null, attr: null };
    });
    const share = Math.min(1, shape[2] * Math.max(kind[0] + kind[2] * 0.6, kind[1] + kind[2] * 0.25 + kind[3]) + shape[2] * (field[0] + rock));
    return { name, mat, uniforms, meshes, geoBase, share, kind, field, rock, plants: null, on: null, spare: null, n: 0, tall: bb.max.y * shape[1], baseTall: bb.max.y * shape[1], baseSpacing: spacing, spacing, radius, baseRadius: radius, maxRadius: opts.maxRadius ?? Infinity, maxGrow: opts.maxGrow ?? Infinity, baseScale: [shape[0], shape[1]], W: 0, wx: 0, wz: 0, cx: NaN, cz: NaN };
  };

  const kinds = [
    makeKind('fern', buildPlant('fern', 11), 1.6, 44, [0.75, 1.35, 0.8, 3.1], [1, 0, 0, 0]),
    makeKind('shrub', buildPlant('bush', 12), 3.6, 72, [0.45, 1.13, 0.55, 7.7], [0, 0, 1, 0], undefined, 0, { casts: true }),
    makeKind('willow', buildPlant('willow', 22), 5.8, 72, [0.7, 1.5, 0.4, 67.9], [0, 0, 1, 0.1], undefined, 0, { casts: true, maxGrow: 1.6 }),
    makeKind('flowers', buildPlant('flowers', 13), 1.25, 36, [0.7, 1.15, 0.42, 11.3], [0, 1, 0, 0]),
    makeKind('meadow', buildPlant('meadow', 23), 1.05, 38, [0.7, 1.2, 0.5, 71.3], [0, 1, 0, 0.35]),
    makeKind('tuft', buildPlant('tuft', 14), 1.0, 32, [0.7, 1.4, 0.45, 19.9], [0.25, 0, 0, 1]),
    makeKind('rockgrass', buildPlant('tuft', 21), 0.4, 14, [0.14, 0.56, 1.0, 37.1], [0, 0, 0, 0], undefined, 1, { maxRadius: 45, color: [0.72, 0.73, 0.62] }),
    makeKind('yarrow', buildPlant('yarrow', 17), 1.9, 38, [0.7, 1.2, 0.45, 41.9], [0, 0.6, 0, 0.8], undefined, 0, { maxGrow: 1.6 }),
    makeKind('seedgrass', buildPlant('seedgrass', 18), 1.6, 40, [0.7, 1.3, 0.42, 47.3], [0.1, 0.5, 0, 0.9], undefined, 0, { maxGrow: 1.6 }),
    makeKind('juniper', buildPlant('juniper', 19), 5.2, 72, [0.45, 1.05, 0.45, 53.1], [0, 0, 1, 0.15], undefined, 0, { casts: true, maxGrow: 1.6 }),
    makeKind('herb', buildPlant('herb', 20), 2.3, 34, [0.55, 1.0, 0.4, 59.7], [0.45, 0, 0, 0.6], undefined, 0, { maxGrow: 1.6 }),
    makeKind('lavender', buildPlant('lavender', 15), 0.85, 46, [0.75, 1.15, 1.0, 23.7], [0, 0, 0, 0], FIELDS.lavender.value.toArray()),
    makeKind('poppy', buildPlant('poppy', 16), 0.7, 40, [0.7, 1.1, 1.0, 29.3], [0, 0.12, 0, 0], FIELDS.poppy.value.toArray()),
  ];

  const noise = U.tNoise.value.image, hA = [0, 0], hB = [0, 0], gd = [0, 0, 0, 0], sp = [0, 0, 0, 0], nz = [0, 0, 0, 0], ld = [0, 0, 0, 0];
  const noiseAt = (x, z, period, off, out) => { const k = noise.width; texel(noise.data, k, (x / period + off) * k - 0.5, (z / period + off) * k - 0.5, true, out); };
  const SLICE = 3;
  let enabled = true, seen = -1, begun = false;

  const grows = (K, i, j, s, px, py, pc) => {
    const { z: thin, w: seed } = K.uniforms.uShape.value, { kind, field } = K;
    const cx = mod(i + px, pc), cz = mod(j + py, pc);
    hash22(F(F(cx + F(seed)) + F5), F(F(cz + F(seed)) + F5), hB);
    if (hB[0] >= K.share) return false;
    hash22(F(cx + F(seed)), F(cz + F(seed)), hA);
    const x = (i + hA[0]) * s, z = (j + hA[1]) * s, qx = (cx + hA[0]) * s, qz = (cz + hA[1]) * s, gn = terrainView.groundN, nn = terrain.NN;
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 2) return false;
    texel(terrainView.groundData, gn, x + HALF, z + HALF, false, gd);
    texel(terrainView.splat.image.data, nn, (x + HALF) / CELL, (z + HALF) / CELL, false, sp);
    const bare = clamp01(1 - (sp[0] + sp[1] + sp[2] + sp[3]) * 2.5) * (1 - ss(0.3, 0.6, gd[2]));
    const forest = ss(0.25, 0.75, gd[1]), meadow = gd[3] * (1 - forest);
    let dens = 0;
    if (bare > 0) {
      noiseAt(qx, qz, pp(53), 0, nz);
      dens = kind[0] * forest * ss(0.3, 0.55, nz[0] + 0.15) + kind[1] * meadow * ss(0.5, 0.7, nz[2])
        + kind[2] * (forest * 0.6 + meadow * 0.25) * ss(0.35, 0.6, nz[1]) + kind[3] * meadow * ss(0.45, 0.6, nz[3]);
      if (field[0] > 0) { noiseAt(qx, qz, field[1], field[3], nz); dens += field[0] * ss(0.15, 0.5, gd[3]) * (1 - forest) * ss(field[2], field[2] + 0.1, nz[0] * 0.7 + nz[1] * 0.3); }
      dens *= bare;
    }
    if (K.rock > 0) {
      const y = terrain.surfaceHeight(x, z), gx = (terrain.surfaceHeight(x - CELL, z) - terrain.surfaceHeight(x + CELL, z)) / (2 * CELL), gz = (terrain.surfaceHeight(x, z - CELL) - terrain.surfaceHeight(x, z + CELL)) / (2 * CELL);
      const ny = 1 / Math.sqrt(1 + gx * gx + gz * gz), rocky = Math.max(sp[2], ss(0.22, 0.34, 1 - ny)) * ss(0.45, 0.65, ny);
      if (rocky > 0) {
        texel(terrainView.landData, gn, x + HALF, z + HALF, false, ld);
        const north = clamp01((gx * -0.41 + gz * 0.91) / (Math.hypot(gx, gz) + 1e-4)) * ss(0.92, 0.6, ny);
        noiseAt(qx + y * 0.07 * pp(5.3), qz + y * 0.07 * pp(5.3), pp(5.3), 0, nz); const mn = nz[0];
        noiseAt(qx + y * 0.7, qz + y * 0.7, pp(19), 0, nz); const blot = nz[3];
        noiseAt(qx, qz, pp(1.4), 5.3, nz);
        const drive = ld[0] * 0.55 + north * 0.35 + ss(0.55, 0.85, ny) * 0.45 + ss(0.75, 1, ld[3]) * 0.25 - 0.47 + (mn - 0.5) * 0.5 + (blot - 0.5) * 0.3;
        dens += K.rock * rocky * ss(0.08, 0.3, drive) * ss(0.57, 0.8, nz[1] * 0.75 + nz[0] * 0.25);
      }
    }
    return hB[0] < dens * thin;
  };

  const TILE = 8;
  const tilings = new Map();
  const tiling = (W, s) => {
    const c = Math.max(1, Math.round(TILE / s)), key = W * 4096 + c;
    if (tilings.has(key)) return tilings.get(key);
    const n = Math.ceil(W / c), rank = new Uint16Array(n * n), far = k => Math.hypot((k % n + 0.5) * c - W / 2, (Math.floor(k / n) + 0.5) * c - W / 2);
    const order = Uint16Array.from({ length: n * n }, (_, k) => k).sort((a, b) => far(a) - far(b));
    order.forEach((k, r) => { rank[k] = r; });
    const T = { c, n, order, rank };
    tilings.set(key, T);
    return T;
  };
  const pattern = (s, out) => { const pc = Math.round(PAT_PERIOD / s); out[0] = Math.round(PAT.value.x / s) % pc; out[1] = Math.round(PAT.value.y / s) % pc; out[2] = pc; return out; };
  const sow = (K) => {
    const L = K.want || K, s = L.spacing, reach = Math.max(8, L.radius * 0.08), W = 2 * Math.ceil((L.radius + reach) / s) + 2, same = !!K.on && K.W === W && K.spacing === s, tl = tiling(W, s), n = tl.n * tl.n;
    const most = Math.ceil(W * W * Math.min(1, K.share * 1.1)) + 64;
    K.job = {
      L, s, W, reach, same, tl, most, on: same ? K.spare : new Uint8Array(W * W), plants: same ? K.back : new Float32Array(most * 5), cx: cull.x, cz: cull.z,
      wx: Math.floor(cull.x / s) - W / 2, wz: Math.floor(cull.z / s) - W / 2, j: 0, n: 0, starts: new Uint32Array(n + 1), at: null, put: 0, lo: new Float32Array(n), hi: new Float32Array(n),
    };
  };
  const pat = [0, 0, 1], pat2 = [0, 0, 1], hC = [0, 0];
  const work = (K, until) => {
    const J = K.job, { W, s, on, wx, wz, starts, most, lo, hi, plants: P } = J, { c, n: tn, rank } = J.tl, old = K.on, ox = K.wx, oz = K.wz;
    const [px, py, pc] = pattern(s, pat);
    for (; J.j < W; J.j++) {
      if (performance.now() > until) return false;
      const j = J.j, b = j + wz - oz, row = J.same && b >= 0 && b < W, tj = Math.floor(j / c) * tn;
      for (let i = 0, o = j * W; i < W; i++, o++) {
        const a = i + wx - ox;
        if (!(on[o] = row && a >= 0 && a < W ? old[b * W + a] : grows(K, wx + i, wz + j, s, px, py, pc) ? 1 : 0)) continue;
        J.n++; starts[rank[tj + Math.floor(i / c)] + 1]++;
      }
    }
    if (!J.at) {
      if (!J.summed) { J.summed = true; for (let k = 1; k < starts.length; k++) starts[k] += starts[k - 1]; }
      J.at = starts.slice(); J.put = 0; lo.fill(1e9); hi.fill(-1e9);
    }
    const at = J.at, seed = K.uniforms.uShape.value.w;
    for (; J.put < W; J.put++) {
      if (performance.now() > until) return false;
      const j = J.put, tj = Math.floor(j / c) * tn, v = wz + j;
      for (let i = 0, o = j * W; i < W; i++, o++) {
        if (!on[o]) continue;
        const t = rank[tj + Math.floor(i / c)], k = at[t]++;
        if (k >= most) continue;
        const u = wx + i;
        hash22(F(mod(u + px, pc) + F(seed)), F(mod(v + py, pc) + F(seed)), hA);
        const x = (u + hA[0]) * s, z = (v + hA[1]) * s, y = terrain.surfaceHeight(x, z), q = k * 5;
        P[q] = x; P[q + 1] = y; P[q + 2] = z; P[q + 3] = u; P[q + 4] = v;
        if (y < lo[t]) lo[t] = y;
        if (y > hi[t]) hi[t] = y;
      }
    }
    if (!J.same) adopt(K, J);
    K.back = J.same ? K.plants : new Float32Array(most * 5); K.plants = P; K.tiles = { tl: J.tl, starts, lo, hi };
    K.n = Math.min(J.n, most); K.spare = J.same ? old : new Uint8Array(W * W); K.on = on; K.wx = wx; K.wz = wz; K.cx = J.cx; K.cz = J.cz; K.fresh = true;
    K.job = null;
    return true;
  };

  const adopt = (K, J) => {
    const { L, W, s, most } = J, U = K.uniforms;
    K.radius = L.radius; K.spacing = U.uSpacing.value = s; K.reach = J.reach; K.W = W;
    if (K.want === L) K.want = null;
    U.uRad.value.set(L.radius * 0.7, L.radius, 0, 0);
    for (const M of K.meshes) {
      const g = new THREE.InstancedBufferGeometry(), cap = M.caster ? Math.min(most, Math.ceil((2 * CAST_RANGE / s + 2) ** 2)) : most;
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

  const fill = (K) => {
    const P = K.plants, { tl, starts, lo, hi } = K.tiles, s = K.spacing, R = K.radius + cull.margin, half = s * 0.75, r = half + K.tall, cast = CAST_RANGE + cull.margin, wide = tl.c * s * 0.7072;
    for (const M of K.meshes) {
      const D = M.data, lim = (M.caster ? Math.min(R, cast) : R) + half, lim2 = lim * lim, by = M.caster ? 6 : 0;
      let n = 0;
      for (let t = 0; t < lo.length && n < M.cap; t++) {
        const from = starts[t], to = Math.min(starts[t + 1], K.n);
        if (from >= to) continue;
        const k = tl.order[t], x = (K.wx + (k % tl.n + 0.5) * tl.c) * s, z = (K.wz + (Math.floor(k / tl.n) + 0.5) * tl.c) * s, y = (lo[t] + hi[t]) / 2, d = Math.hypot(x - cull.x, z - cull.z);
        const ball = Math.hypot(wide, (hi[t] - lo[t]) / 2) + r + by;
        if (d - wide > lim || !cull.ball(x, y, z, ball) || !M.caster && cull.behindHill(x, z, wide + r, hi[t] + K.tall + half)) continue;
        if (d + wide < lim && cull.ball(x, y, z, -ball)) {
          for (let o = from * 5, end = Math.min(to, from + M.cap - n) * 5; o < end; o += 5) { D[n * 2] = P[o + 3]; D[n * 2 + 1] = P[o + 4]; n++; }
          continue;
        }
        for (let o = from * 5; o < to * 5 && n < M.cap; o += 5) {
          const px = P[o], pz = P[o + 2], dx = px - cull.x, dz = pz - cull.z;
          if (dx * dx + dz * dz > lim2 || !cull.ball(px, P[o + 1], pz, r + by)) continue;
          D[n * 2] = P[o + 3]; D[n * 2 + 1] = P[o + 4]; n++;
        }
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
    each(K, x, z, r, cb) {
      if (!K.on || !enabled) return;
      const { spacing: s, W, on, wx, wz } = K, [px, py, pc] = pattern(s, pat2), seed = K.uniforms.uShape.value.w;
      const u0 = Math.max(wx, Math.floor((x - r) / s)), u1 = Math.min(wx + W - 1, Math.floor((x + r) / s)), v0 = Math.max(wz, Math.floor((z - r) / s)), v1 = Math.min(wz + W - 1, Math.floor((z + r) / s));
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
        if (!on[(v - wz) * W + u - wx]) continue;
        hash22(F(mod(u + px, pc) + F(seed)), F(mod(v + py, pc) + F(seed)), hC);
        cb((u + hC[0]) * s, (v + hC[1]) * s, u, v);
      }
    },
    shift(dx, dz) {
      for (const K of kinds) {
        const i = Math.round(dx / K.spacing), j = Math.round(dz / K.spacing);
        const P = K.plants;
        for (let o = 0, end = K.n * 5; o < end; o += 5) { P[o] -= dx; P[o + 2] -= dz; P[o + 3] -= i; P[o + 4] -= j; }
        K.cx -= dx; K.cz -= dz; K.wx -= i; K.wz -= j;
        if (K.job) { const J = K.job; J.cx -= dx; J.cz -= dz; J.wx -= Math.round(dx / J.s); J.wz -= Math.round(dz / J.s); J.at = null; }
      }
    },
    configure(q) {
      const dens = q.bushes ?? 1, dist = q.bushDist ?? 1, hs = q.bushHeight ?? 1;
      enabled = q.veg !== 'off' && dens > 0 && dist > 0;
      group.visible = enabled;
      if (!enabled) return;
      for (const K of kinds) {
        const r = Math.min(K.baseRadius * dist, K.field[0] > 0 ? FIELD_RADIUS : Infinity, K.maxRadius);
        const spacing = 256 / Math.max(1, Math.round(256 * Math.sqrt(dens) / K.baseSpacing));
        const now = K.want || K;
        if (!(now.radius === r && now.spacing === spacing)) { K.want = { radius: r, spacing }; K.job = null; }
        K.uniforms.uShape.value.x = K.baseScale[0] * Math.min(hs, K.maxGrow);
        K.uniforms.uShape.value.y = K.baseScale[1] * Math.min(hs, K.maxGrow);
        K.tall = K.baseTall * Math.min(hs, K.maxGrow);
        K.fresh = true;
      }
    },
    update(dt, camera) {
      const first = !begun;
      begun = true;
      if (!enabled) return;
      viewXZ.value.set(camera.position.x, camera.position.z);
      const moved = cull.epoch !== seen;
      seen = cull.epoch;
      const t0 = performance.now(), far = K => !K.on || K.want ? 9 : Math.hypot(cull.x - K.cx, cull.z - K.cz) / K.reach;
      if (first) for (const K of kinds) { sow(K); work(K, Infinity); }
      let late = null, most = 0.4, gap = 0;
      for (const K of kinds) {
        const d = far(K), due = K.job ? 100 : d;
        if (d > gap) gap = d;
        if (due > most) { late = K; most = due; }
      }
      const until = t0 + (gap > 1.5 ? 2 * SLICE : SLICE);
      while (late) {
        if (!late.job) sow(late);
        if (!work(late, until) || performance.now() > until) break;
        late = kinds.find(K => far(K) > 1) || null;
      }
      for (const K of kinds) {
        K.uniforms.uCellPat.value.fromArray(pattern(K.spacing, pat));
        if (K.on && (moved || K.fresh)) fill(K);
      }
    },
  };
}
