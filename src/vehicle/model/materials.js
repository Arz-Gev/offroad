import * as THREE from 'three';
import { LAYER, surfaces, tkVertex, TK_FRAGMENT_PARS } from './surface.js';
import { CABIN_PARS } from './cabin.js';

const DIRT = `
float tkFilm = 0.0, tkMud = 0.0;
vec2 tkMudS = vec2(0.0);
const vec3 tkDust = vec3(0.285, 0.236, 0.176);
void tkLay(vec4 t, float amount, inout float tone) {
  float m = smoothstep(0.0, 0.05, amount - t.a);
  if (m > tkMud) { tone = mix(tone, t.b, m); tkMudS = (t.rg * 2.0 - 1.0) * m; tkMud = m; }
}
void tkDirt(vec3 p, vec3 n, float nv, float k, out vec3 tone) {
  float lvl = min(uDirt, 1.0), cake = max(uDirt - 1.0, 0.0) * 2.0;
  vec4 wide = tkTap(8.0, 0.37), near = tkTap(8.0, 2.3);
  vec2 dz = p.z - vec2(-1.4, 1.4);
  vec2 pl = smoothstep(vec2(0.05), vec2(0.5), dz) * smoothstep(vec2(1.5), vec2(0.6), dz);
  float plume = max(pl.x, pl.y);
  float back = smoothstep(0.5, 0.9, n.z) * step(1.5, p.z), up = smoothstep(0.45, 0.95, n.y);
  float big = wide.g, run = near.r, fine = mix(near.b, 0.2 + 0.6 * near.a, up);
  float line = 0.66 + 0.26 * lvl + 0.3 * cake + 0.2 * plume + 0.16 * back;
  float low = 1.0 - smoothstep(line - 0.34, line + 0.42, p.y + 0.34 * (big - 0.5) + 0.16 * (run - 0.4));
  float inner = smoothstep(0.86, 0.62, abs(p.x)) * smoothstep(1.12, 0.95, p.y) * smoothstep(2.08, 1.9, abs(p.z));
  float tau = 0.05 + 1.05 * low * low + up * (0.18 + 0.26 * big) + back * (0.42 + 0.3 * big) + inner * (0.5 + 0.7 * big);
  tau *= lvl * (1.0 + cake) * k * mix(0.12 + 0.62 * big + 0.5 * run + 0.2 * wide.r, 0.35 + 0.6 * near.g + 0.5 * fine, up) * (0.86 + 0.28 * near.a) * (1.0 - 0.55 * uMudWet);
  tkFilm = (1.0 - exp(-tau / nv)) * 0.96;
  float reach = clamp(low * (0.6 + 0.4 * plume) + 0.3 * back * smoothstep(1.9, 0.9, p.y) + 0.45 * inner, 0.0, 1.0) * lvl * min(k, 1.25);
  float t = 0.5;
  tkLay(tkTap(9.0, 2.9), reach * (0.5 + 0.45 * cake) * (0.55 + 0.9 * big), t);
  if (abs(n.x) > 0.6 && plume > 0.0) {
    vec2 q = p.zy - vec2(p.z > 1.45 ? 1.4 : -1.4, 0.44);
    float r2 = max(dot(q, q), 1e-3), r = sqrt(r2);
    vec2 g = vec2(1.35, 2.3), dx = vec2(dot(tkQx, q) / r, (q.x * tkQx.y - q.y * tkQx.x) / r2) * g, dy = vec2(dot(tkQy, q) / r, (q.x * tkQy.y - q.y * tkQy.x) / r2) * g;
    vec4 s = textureGrad(tTk, vec3(vec2(r, atan(q.y, q.x)) * g + 0.37, 10.0), dx, dy);
    vec2 e = q / r;
    s.rg = (s.r * 2.0 - 1.0) * e + (s.g * 2.0 - 1.0) * vec2(-e.y, e.x);
    s.rg = s.rg * 0.5 + 0.5;
    tkLay(s, min(plume * lvl * min(k, 1.25) * (0.8 + 0.4 * cake), 0.8) * smoothstep(1.55, 0.72, p.y + 0.3 * (big - 0.5)), t);
  }
  if (low * k + cake > 0.55) tkLay(tkTap(11.0, 1.17), (low * low * (0.16 + 0.75 * cake) * k + 0.2 * cake * plume) * lvl, t);
  float wet = uMudWet * tkMud;
  tone = uEarth * mix(tkDust * (0.84 + 0.32 * fine), tkDust * vec3(0.66, 0.6, 0.55) * (0.5 + 0.95 * t) * (1.0 - 0.6 * wet), tkMud);
}
`;

const dirtBlock = (k) => `
{
  vec3 tone;
  tkDirt(vTkPos, tkN, clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.22, 1.0), ${k}, tone);
  float cover = max(tkFilm, tkMud * 0.97);
  diffuseColor.rgb = mix(diffuseColor.rgb, tone, cover);
  roughnessFactor = mix(roughnessFactor, mix(0.95, 0.9 - 0.5 * uMudWet, tkMud), cover);
  metalnessFactor *= 1.0 - cover;
}`;
const DIRT_NORMAL = '\nif (tkMud > 0.0) normal = tkBend(normal, tkMudS * 0.8);';
const DIRT_COAT = `
#ifdef USE_CLEARCOAT
  material.clearcoat *= (1.0 - tkFilm) * (1.0 - tkMud);
#endif`;

export const shared = {
  uEnvSpec: { value: 1.0 },
  uDirt: { value: 1.0 },
  uMudWet: { value: 0.0 },
  uEarth: { value: new THREE.Vector3(1, 1, 1) },
  uInside: { value: 0.0 },
};

export function dirtOnModel(sh, { flat = null, cabin = null }) {
  sh.uniforms.uDirt = shared.uDirt;
  sh.uniforms.uMudWet = shared.uMudWet;
  sh.uniforms.uEarth = shared.uEarth;
  if (flat) {
    const [all, up] = flat;
    sh.uniforms.tTk = surfaces.tTk;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vTkUp;')
      .replace('#include <project_vertex>', `#include <project_vertex>
#ifdef USE_BATCHING
vTkUp = normalize(mat3(batchingMatrix) * objectNormal).y;
#else
vTkUp = 0.0;
#endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDirt, uMudWet;\nuniform vec3 uEarth;\nuniform highp sampler2DArray tTk;\nvarying float vTkUp;')
      .replace('#include <normal_fragment_begin>', `{
  float n = 0.5;
  #ifdef USE_MAP
  vec4 t = texture(tTk, vec3(vMapUv * 2.0, 8.0));
  n = 0.55 * t.g + 0.5 * t.a;
  #endif
  float film = (1.0 - exp(-uDirt * (${all.toFixed(3)} + ${up.toFixed(3)} * smoothstep(0.35, 0.95, vTkUp)) * (0.45 + 1.1 * n))) * (1.0 - 0.35 * uMudWet);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.29, 0.225, 0.155) * uEarth * mix(1.0, 0.6, uMudWet), film);
  roughnessFactor = mix(roughnessFactor, 0.94, film);
  metalnessFactor *= 1.0 - film;
}
#include <normal_fragment_begin>`);
    return;
  }
  const f3 = x => x.toFixed(3), inBox = ([x0, x1, y0, y1, z0, z1]) => `min(min(min(vTkPos.x - ${f3(x0)}, ${f3(x1)} - vTkPos.x), min(vTkPos.y - ${f3(y0)}, ${f3(y1)} - vTkPos.y)), min(vTkPos.z - ${f3(z0)}, ${f3(z1)} - vTkPos.z))`;
  const keep = cabin ? `1.0 - smoothstep(0.0, 0.03, ${cabin.map(inBox).reduce((p, q) => `max(${p}, ${q})`)})` : '1.0';
  tkVertex(sh, true);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nflat varying float vTkOn;')
    .replace('#include <project_vertex>', `#include <project_vertex>
#ifdef USE_BATCHING
vTkOn = 1.0;
#else
vTkOn = 0.0;
#endif`);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uDirt, uMudWet;\nuniform vec3 uEarth;\nflat varying float vTkOn;\n${TK_FRAGMENT_PARS}${DIRT}`)
    .replace('#include <normal_fragment_begin>', (cabin ? `float tkIn = vTkOn * (1.0 - (${keep}));
vec3 tkFace = cross(dFdx(vTkPos), dFdy(vTkPos));
float tkFaceL = length(tkFace);
tkInit(vTkPos, tkIn > 0.5 && tkFaceL > 1e-12 ? tkFace / tkFaceL : vTkNrm);
tkN = normalize(vTkNrm + vec3(0.0, 1e-5, 0.0));
` : 'tkInit(vTkPos, vTkNrm);\n') + dirtBlock(`vTkOn * (${keep})`) + (cabin ? `
vec4 tkG = tkTap(0.0, 19.0);
{
  float wearK = smoothstep(0.5, 0.95, tkN.y);
  vec4 d = tkTap(8.0, 1.3);
  diffuseColor.rgb *= 1.0 + tkIn * (0.22 * (d.g - 0.5) + 0.32 * (tkG.b - 0.5));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.17, 0.135), tkIn * min(uDirt, 1.0) * wearK * (0.04 + 0.1 * d.g * d.a + 0.04 * d.a));
  roughnessFactor = mix(roughnessFactor, clamp(roughnessFactor + 0.3 * (d.g - 0.5), 0.5, 0.9), tkIn);
}` : '') + '\n#include <normal_fragment_begin>')
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + (cabin ? '\nif (tkIn > 0.0) normal = tkBend(normal, (tkG.rg * 2.0 - 1.0) * 0.4 * tkIn);' : '') + DIRT_NORMAL)
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>' + DIRT_COAT);
}

const WIPERS = [[-0.56, 0.0], [0.02, 0.0]];
export const REAR_WIPER = { x: 0, y: 1.906, r0: 0.05, r1: 0.392, size: 0.81 };

function patch(mat, opts, room) {
  const { dirt = 0, env = 0, ao = 0, glass = false, tex = null, amp = 0.4, tone = 0.2, rough = 0.2, panel = 0, wear = 0, chip = 0, uv = false } = opts;
  const [layer, size] = tex || [];
  const lens = layer === 'lens';
  const has = { dirt: dirt > 0, env: env > 0 || dirt > 0, ao: ao > 0, glass, tex: !!tex, lens, panel: panel > 0, uv: !!tex && uv };
  const key = 'tk6-' + Object.keys(has).filter(k => has[k]).join('-');
  const own = {
    uTkA: { value: new THREE.Vector4(dirt, env, ao, wear) },
    uTkG: { value: new THREE.Vector4(LAYER[layer] ?? 0, 1 / (size || 1), amp, tone) },
    uTkH: { value: new THREE.Vector3(rough, chip, panel) },
  };
  mat.userData.look = own;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uEnvSpec = shared.uEnvSpec;
    sh.uniforms.uDirt = shared.uDirt;
    sh.uniforms.uMudWet = shared.uMudWet;
    sh.uniforms.uEarth = shared.uEarth;
    sh.uniforms.uInside = shared.uInside;
    Object.assign(sh.uniforms, own, glass ? null : room.uniforms);
    const tk = has.dirt || has.tex || has.panel || glass;
    if (tk) tkVertex(sh);
    if (has.uv) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vTkUv;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTkUv = uv;');
    let frag = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uEnvSpec;
uniform float uDirt;
uniform float uMudWet;
uniform vec3 uEarth;
uniform float uInside;
uniform vec4 uTkA, uTkG;
uniform vec3 uTkH;
${has.uv ? 'varying vec2 vTkUv;' : ''}
${tk ? TK_FRAGMENT_PARS : ''}${has.dirt ? DIRT : ''}${glass ? '' : CABIN_PARS}`);
    if (tk) frag = frag.replace('#include <map_fragment>', `#include <map_fragment>
tkInit(vTkPos, vTkNrm);
${has.uv ? `{
  tkQ = vTkUv; tkQx = dFdx(tkQ); tkQy = dFdy(tkQ);
  vec3 N = normalize(vNormal), a = cross(dFdy(-vViewPosition), N), b = cross(N, dFdx(-vViewPosition));
  tkT = normalize(a * tkQx.x + b * tkQy.x + 1e-9); tkB = normalize(a * tkQx.y + b * tkQy.y + 1e-9);
}` : ''}
${has.tex ? `vec4 tkG = tkTap(uTkG.x, uTkG.y);
diffuseColor.rgb *= 1.0 + uTkG.w * (tkG.b * 2.0 - 1.0);
${has.ao ? `vec4 tkW = tkTap(8.0, 0.83);
diffuseColor.rgb *= 1.0 + uTkA.w * 0.5 * (tkW.g - 0.5);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.25, 0.19), uTkA.w * smoothstep(0.5, 0.95, tkN.y) * (0.03 + 0.12 * tkW.g * tkW.a));` : ''}` : ''}`);
    if (has.tex) {
      frag = frag.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + uTkH.x * (tkG.a * 2.0 - 1.0)${has.ao ? ' + uTkA.w * 0.25 * (tkW.g - 0.5)' : ''}, 0.05, 1.0);`);
      frag = frag.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = tkBend(normal, (tkG.rg * 2.0 - 1.0) * uTkG.z);');
      if (lens) frag = frag.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 0.5 + 1.1 * tkG.b;');
      else if (!has.ao) frag = frag.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
{
  float c = uTkH.y * tkTap(4.0, 1.9).a;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.15, 0.145), c);
  metalnessFactor = mix(metalnessFactor, 0.7, c);
}`);
    }
    if (has.dirt) {
      frag = frag.replace('#include <normal_fragment_begin>', dirtBlock('uTkA.x') + '\n#include <normal_fragment_begin>');
      frag = frag.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + DIRT_NORMAL);
      frag = frag.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>' + DIRT_COAT);
    }
    if (has.panel) {
      frag = frag.replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
float tkScuff;
{
  vec3 p = vTkPos;
  float s1 = sin(dot(p, vec3(5.1, 11.3, 7.7)) + 2.0 * sin(p.z * 2.9 + p.x * 4.1));
  float s2 = sin(dot(p, vec3(9.7, -6.1, 12.9)) + 1.7 * sin(p.y * 5.3 + 1.0));
  float s3 = sin(dot(p, vec3(-7.3, 15.1, 4.3)) + 1.3 * sin(p.z * 4.7));
  vec2 w = vec2(s1 * 0.6 + s3 * 0.4, s2 * 0.6 + s1 * 0.4) * 0.006 + (tkTap(4.0, 4.1).rg * 2.0 - 1.0) * 0.035;
  tkScuff = tkTap(5.0, 2.3).a;
  #ifdef USE_CLEARCOAT
    clearcoatNormal = tkBend(clearcoatNormal, w * uTkH.z);
  #endif
  normal = tkBend(normal, w * 0.5 * uTkH.z);
}`).replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  material.clearcoatRoughness = min(material.clearcoatRoughness + 0.04 * tkScuff, 1.0);
#endif`);
    }
    let post = '';
    if (has.env) post += `#ifndef ENV_LOCAL
float tkEnv = uTkA.y > 0.0 ? uEnvSpec * uTkA.y : 1.0;
radiance *= tkEnv;
#ifdef USE_CLEARCOAT
  clearcoatRadiance *= tkEnv;
#endif
#endif
`;
    if (has.dirt) post += `{
  float under = smoothstep(0.98, 0.5, abs(vTkRoot.x)) * smoothstep(0.86, 0.62, vTkRoot.y) * smoothstep(2.5, 1.9, abs(vTkRoot.z)) * step(giAtlas.x, 0.5);
  radiance *= 1.0 - 0.8 * under; irradiance *= 1.0 - 0.4 * under; iblIrradiance *= 1.0 - 0.4 * under;
}
`;
    if (post) frag = frag.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${post}`);
    if (!glass) frag = '#define GI_CABIN\n' + frag;
    if (glass) {
      frag = frag
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (!gl_FrontFacing) discard;')
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float tkVeil;
{
  vec3 p = vTkPos;
  float lvl = min(uDirt, 1.0), nv = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.3, 1.0), back = smoothstep(2.1, 2.3, p.z);
  vec4 wide = tkTap(8.0, 0.43), near = tkTap(8.0, 1.6), sp = tkTap(9.0, 1.9);
  float big = wide.g, dust = lvl * (0.03 + 0.1 * big * big + 0.4 * back * (0.5 + 0.5 * big)) * (0.3 + 0.6 * near.g + 0.55 * near.a + 0.3 * near.r);
  dust += lvl * 0.3 * smoothstep(1.56, 1.44, p.y) * (0.45 * near.g + 0.5 * near.r);
  dust = max(dust, 0.4 * smoothstep(0.0, 0.05, lvl * (0.16 + 0.24 * back) - sp.a));
  if (p.z < 0.0 && abs(tkN.x) < 0.5) {
    float swept = 0.0, v = (p.y - 1.425) * 1.047;
    ${WIPERS.map(([x, y]) => `{ vec2 d = vec2(p.x - ${x.toFixed(3)}, v - ${y.toFixed(3)}); float r = length(d), a = atan(d.y, d.x);
      swept = max(swept, smoothstep(0.485, 0.473, r) * smoothstep(0.07, 0.09, r) * smoothstep(-0.02, 0.05, a) * smoothstep(2.12, 2.06, a)); }`).join('\n    ')}
    dust *= 1.0 - 0.9 * swept;
  } else if (back > 0.5 && abs(tkN.x) < 0.5) {
    vec2 d = p.xy - vec2(${REAR_WIPER.x.toFixed(3)}, ${REAR_WIPER.y.toFixed(3)});
    float r = length(d), a = atan(-d.y, d.x), edge = 0.004 * (near.g - 0.5);
    dust *= 1.0 - 0.86 * smoothstep(${REAR_WIPER.r1.toFixed(3)}, ${(REAR_WIPER.r1 - 0.008).toFixed(3)}, r + edge) * smoothstep(${REAR_WIPER.r0.toFixed(3)}, ${(REAR_WIPER.r0 + 0.012).toFixed(3)}, r) * smoothstep(0.2, 0.24, a) * smoothstep(2.96, 2.9, a);
  }
  tkVeil = clamp((1.0 - exp(-dust / nv)) * (1.0 - 0.6 * uMudWet) * mix(1.0, 0.55, uInside), 0.0, 0.9);
  diffuseColor.rgb = vec3(0.33, 0.27, 0.2);
}`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (uInside > 0.5) normal = -normal;')
        .replace('#include <opaque_fragment>', `float tkNV = abs(dot(normalize(vViewPosition), normal));
float tkFr = pow(1.0 - tkNV, 5.0) * 0.95 * (1.0 - 0.9 * uInside);
float tkA = 1.0 - (1.0 - diffuseColor.a) * (1.0 - tkVeil) * (1.0 - tkFr);
gl_FragColor = vec4( totalDiffuse * tkVeil + totalSpecular * (1.0 - 0.94 * uInside) * (1.0 - tkVeil) + totalEmissiveRadiance, tkA );`)
        .replace('#include <fog_fragment>', `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor * gl_FragColor.a, fogFactor );
#endif`)
        .replace('#include <premultiplied_alpha_fragment>', '');
    }
    sh.fragmentShader = frag;
  };
  return mat;
}

export function createMaterials(room = { uniforms: {} }) {
  const std = (o, p = {}) => patch(new THREE.MeshStandardMaterial(o), p, room), phys = (o, p = {}) => patch(new THREE.MeshPhysicalMaterial(o), p, room);
  const CAST = { tex: ['cast', 0.24], amp: 0.3, tone: 0.06, rough: 0 }, IRON = { tex: ['cast', 0.16], amp: 0.6, tone: 0.1, rough: 0 };
  const m = {
    paint: phys({ color: 0x861a14, roughness: 0.52, metalness: 0.0, specularIntensity: 0.4, clearcoat: 1, clearcoatRoughness: 0.03 }, { dirt: 1, env: 0.7, panel: 1 }),
    black: std({ color: 0x1d1e1f, roughness: 0.62, metalness: 0.0 }, { dirt: 0.6, env: 1.0, tex: ['vinyl', 0.045], amp: 0.22, tone: 0.1, rough: 0.05 }),
    blackMetal: std({ color: 0x1b1c1d, roughness: 0.46, metalness: 0.0 }, { dirt: 0.5, env: 1.0, ...CAST, chip: 0.55 }),
    chassis: std({ color: 0x2a2b2d, roughness: 0.8, metalness: 0.0 }, { dirt: 1.3, ...IRON, chip: 0.2 }),
    steel: std({ color: 0x282929, roughness: 0.42, metalness: 0.0 }, { dirt: 0.55, env: 1.2, ...CAST, chip: 0.4 }),
    zinc: std({ color: 0xa4a7ab, roughness: 0.34, metalness: 0.95 }, { dirt: 0.25, env: 1.6, tex: ['scratch', 0.2], amp: 0.3, tone: 0.1, rough: 0.2 }),
    chequer: std({ color: 0xa6aaae, roughness: 0.42, metalness: 0.85 }, { dirt: 0.7, env: 1.2, tex: ['tread', 0.112], amp: 0.8, tone: 0.0, rough: 0.15 }),
    chrome: std({ color: 0xd8dadc, roughness: 0.08, metalness: 1.0 }, { env: 1.8 }),
    yellow: std({ color: 0xd9a31a, roughness: 0.45, metalness: 0.1 }, { dirt: 0.6, env: 1.0, ...CAST }),
    rubber: std({ color: 0x151515, roughness: 0.88, metalness: 0.0 }, { dirt: 1.1, env: 1.0, tex: ['vinyl', 0.03], amp: 0.2, tone: 0.1 }),
    galv: std({ color: 0x74787b, roughness: 0.68, metalness: 0.4 }, { dirt: 1.25, env: 0.9, ...IRON }),
    axle: std({ color: 0x27292c, roughness: 0.55, metalness: 0.0 }, { dirt: 0.9, env: 1.0, ...IRON, chip: 0.3 }),
    alloy: std({ color: 0x8c8f92, roughness: 0.62, metalness: 0.9 }, { dirt: 0.8, env: 1.0, ...IRON }),
    spring: std({ color: 0xe0ab18, roughness: 0.38, metalness: 0.1 }, { dirt: 0.3, env: 1.0, ...CAST }),
    caliper: std({ color: 0xb3150c, roughness: 0.35, metalness: 0.15 }, { dirt: 0.2, env: 1.0, ...IRON }),
    disc: std({ color: 0x7c7f82, roughness: 0.32, metalness: 0.9 }, { dirt: 0.2, env: 1.2, tex: ['scratch', 0.12], amp: 0.4, tone: 0.1, rough: 0.2 }),
    exhaust: std({ color: 0x6e655d, roughness: 0.5, metalness: 0.75 }, { dirt: 0.6, env: 1.0, ...IRON }),
    seal: std({ color: 0x0c0c0d, roughness: 0.6, metalness: 0.0 }, { env: 1.0 }),
    glass: std({ color: 0x0c1418, roughness: 0.02, metalness: 0.0, transparent: true, opacity: 0.17, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true }, { env: 1.6, glass: true }),
    glassClear: std({ color: 0x0c1418, roughness: 0.02, metalness: 0.0, transparent: true, opacity: 0.17, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true }, { env: 1.6, glass: true }),
    glassDark: std({ color: 0x06080a, roughness: 0.05, metalness: 0.0 }, { env: 1.6 }),
    mirror: std({ color: 0x646a70, roughness: 0.02, metalness: 1.0 }, { env: 2.0 }),
    dash: std({ color: 0x2b2b2c, roughness: 0.68, metalness: 0.0 }, { ao: 0.5, wear: 1, tex: ['vinyl', 0.055], amp: 0.5, tone: 0.18, rough: 0.12 }),
    dashSoft: std({ color: 0x343434, roughness: 0.8, metalness: 0.0 }, { ao: 0.5, wear: 1, tex: ['leather', 0.075], amp: 0.5, tone: 0.18, rough: 0.1 }),
    seat: std({ color: 0x393937, roughness: 0.95, metalness: 0.0 }, { ao: 0.5, wear: 0.8, tex: ['cloth', 0.085], amp: 0.8, tone: 0.55, rough: 0 }),
    seatTrim: std({ color: 0x262627, roughness: 0.68, metalness: 0.0 }, { ao: 0.55, wear: 0.7, tex: ['leather', 0.06], amp: 0.5, tone: 0.2, rough: 0.12 }),
    leather: std({ color: 0x232324, roughness: 0.52, metalness: 0.0 }, { ao: 0.55, wear: 0.6, tex: ['leather', 0.05], amp: 0.55, tone: 0.25, rough: 0.14, uv: true }),
    bezel: std({ color: 0x101011, roughness: 0.36, metalness: 0.0 }, { ao: 0.6 }),
    visor: std({ color: 0x55534f, roughness: 0.78, metalness: 0.0 }, { ao: 0.55, wear: 0.6, tex: ['leather', 0.06], amp: 0.45, tone: 0.2, rough: 0.1 }),
    headliner: std({ color: 0x86837b, roughness: 0.97, metalness: 0.0 }, { ao: 0.55, wear: 0.3, tex: ['felt', 0.09], amp: 0.6, tone: 0.16, rough: 0 }),
    carpet: std({ color: 0x1d1c1b, roughness: 1.0, metalness: 0.0 }, { ao: 0.45, wear: 1, tex: ['felt', 0.06], amp: 1.0, tone: 0.5, rough: 0 }),
    cabinPaint: phys({ color: 0x7c1813, roughness: 0.4, metalness: 0.0, clearcoat: 0.3, clearcoatRoughness: 0.2 }, { ao: 0.55 }),
    cabinMetal: std({ color: 0x8e9196, roughness: 0.35, metalness: 0.9 }, { ao: 0.6 }),
    headLens: std({ color: 0x7a8288, roughness: 0.06, metalness: 0.5, emissive: 0xfff1de, emissiveIntensity: 0 }, { env: 1.2 }),
    auxLens: std({ color: 0xb8bec4, roughness: 0.08, metalness: 0.4, emissive: 0xf2f6ff, emissiveIntensity: 0 }, { env: 1.0, tex: ['lens', 0.12], amp: 0.5, tone: 0.3, rough: 0 }),
    driveLens: std({ color: 0x8a9096, roughness: 0.1, metalness: 0.55, emissive: 0xf2f6ff, emissiveIntensity: 0 }, { env: 1.2, tex: ['lens', 0.09], amp: 0.5, tone: 0.35, rough: 0 }),
    workLens: std({ color: 0xb8bec4, roughness: 0.1, metalness: 0.2, emissive: 0xffffff, emissiveIntensity: 0 }, { env: 1.0, tex: ['lens', 0.09], amp: 0.5, tone: 0.3, rough: 0 }),
    sideLens: std({ color: 0xd6d9dc, roughness: 0.1, metalness: 0.1, emissive: 0xfff4e0, emissiveIntensity: 0 }, { env: 1.0, tex: ['lens', 0.05], amp: 0.5, tone: 0.4, rough: 0 }),
    roofLens: std({ color: 0x9a9d99, roughness: 0.36, metalness: 0.0 }, { ao: 0.6 }),
    tail: std({ color: 0x4a0604, roughness: 0.16, emissive: 0xff1a08, emissiveIntensity: 0 }, { env: 1.0, tex: ['lens', 0.05], amp: 0.55, tone: 0.6, rough: 0 }),
    brake: std({ color: 0x4a0604, roughness: 0.16, emissive: 0xff1a08, emissiveIntensity: 0 }, { env: 1.0, tex: ['lens', 0.05], amp: 0.55, tone: 0.6, rough: 0 }),
    amber: std({ color: 0x8a4600, roughness: 0.16, emissive: 0xff8a10, emissiveIntensity: 0 }, { env: 1.0, tex: ['lens', 0.05], amp: 0.55, tone: 0.6, rough: 0 }),
    reverse: std({ color: 0xb4b8bc, roughness: 0.16, emissive: 0xffffff, emissiveIntensity: 0 }, { env: 1.0, tex: ['lens', 0.05], amp: 0.55, tone: 0.4, rough: 0 }),
    beacon: std({ color: 0x8a4600, roughness: 0.15, emissive: 0xff8a10, emissiveIntensity: 0, transparent: false }, { env: 1.0, tex: ['lens', 0.06], amp: 0.4, tone: 0.5, rough: 0 }),
    reflector: std({ color: 0x6a0c06, roughness: 0.25 }, { env: 1.0, tex: ['lens', 0.03], amp: 0.6, tone: 0.7, rough: 0 }),
    olive: std({ color: 0x4a5130, roughness: 0.55, metalness: 0.15 }, { dirt: 0.35, env: 0.8, ...CAST, chip: 0.4 }),
    oliveCab: std({ color: 0x4a5130, roughness: 0.6, metalness: 0.1 }, { ao: 0.5, tex: ['cast', 0.24], amp: 0.3, tone: 0.06, rough: 0 }),
    orange: std({ color: 0xd9531e, roughness: 0.62, metalness: 0.0 }, { dirt: 0.8, env: 0.8, tex: ['vinyl', 0.045], amp: 0.2, tone: 0.08 }),
    plate: std({ color: 0xffffff, roughness: 0.45, metalness: 0.0 }, { dirt: 0.5, env: 0.8 }),
    handle: std({ color: 0x8a6843, roughness: 0.68, metalness: 0.0 }, { dirt: 0.8, env: 0.8, tex: ['felt', 0.12], amp: 0.3, tone: 0.35 }),
    tool: std({ color: 0x5b5c5c, roughness: 0.55, metalness: 0.7 }, { dirt: 1.2, env: 1.0, tex: ['scratch', 0.25], amp: 0.5, tone: 0.2, rough: 0.2 }),
  };
  m.driveLens.userData.noPair = true;
  return m;
}
