import * as THREE from 'three';

const NOISE = `
float tk_noise(vec3 x) {
  vec3 i = floor(x), f = x - i; f = f * f * (3.0 - 2.0 * f);
  vec3 a = fract(i * 0.3183099 + 0.1) * 17.0, b = fract((i + 1.0) * 0.3183099 + 0.1) * 17.0;
  vec4 u = vec4(a.x, b.x, a.x, b.x), v = vec4(a.y, a.y, b.y, b.y), p = u * v, s = u + v;
  vec4 h = mix(fract(p * a.z * (s + a.z)), fract(p * b.z * (s + b.z)), f.z);
  vec2 q = mix(h.xy, h.zw, f.y);
  return mix(q.x, q.y, f.x);
}
float tk_spots(vec2 p, float size, float amount) {
  vec2 q = p / size, c = floor(q), f = q - c;
  vec3 h = fract(sin(vec3(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(419.2, 371.9)))) * 43758.5453);
  float r = 0.07 + 0.36 * h.z * h.z, aa = 0.04 + min(length(fwidth(q)) * 0.7, 0.4);
  return step(fract(h.x * 17.3 + h.y * 9.1), amount) * (1.0 - smoothstep(r - aa, r + aa, length(f - mix(vec2(r), vec2(1.0 - r), h.xy))));
}
vec3 tk_bump(vec3 N, float h, float face) {
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
  float det = dot(dpx, r1) * face;
  vec3 nn = abs(det) * N - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  float ln = length(nn);
  return abs(det) > 1e-14 && ln > 1e-14 ? nn / ln : N;
}
`;

const DIRT = `
float tkFilm = 0.0, tkMud = 0.0;
vec3 tkDust = vec3(0.29, 0.225, 0.155);
void tk_dirt(vec3 p, vec3 n, float nv, float k, out vec3 tone) {
  float lvl = min(uDirt, 1.0), cake = max(uDirt - 1.0, 0.0) * 2.0, px = length(fwidth(p));
  float big = tk_noise(p * 2.6 + 1.7), mid = tk_noise(p * vec3(9.0, 7.0, 9.0) + 5.1), fine = mix(tk_noise(p * 43.0), 0.5, smoothstep(0.008, 0.02, px));
  float grit = mix(tk_noise(p * 210.0), 0.5, smoothstep(0.0015, 0.004, px));
  float run = tk_noise(vec3((p.x + p.z) * 17.0, p.y * 1.3, 3.0));
  vec2 dz = p.z - vec2(-1.4, 1.4);
  vec2 pl = smoothstep(vec2(0.05), vec2(0.5), dz) * smoothstep(vec2(1.3), vec2(0.6), dz);
  float plume = max(pl.x, pl.y);
  float back = smoothstep(0.5, 0.9, n.z) * step(1.5, p.z), up = smoothstep(0.45, 0.95, n.y);
  float line = 0.66 + 0.26 * lvl + 0.3 * cake + 0.2 * plume + 0.16 * back;
  float low = 1.0 - smoothstep(line - 0.3, line + 0.36, p.y + 0.3 * (big - 0.5) + 0.08 * (run - 0.5) + 0.1 * (mid - 0.5));
  float tau = 0.05 + 1.15 * low * low + up * (0.2 + 0.24 * big) + back * (0.5 + 0.3 * big);
  tau *= lvl * (1.0 + cake) * k * (0.3 + 0.75 * mid + 0.35 * fine) * mix(0.72 + 0.56 * run, 1.0, up) * (1.0 - 0.55 * uMudWet);
  tkFilm = (1.0 - exp(-tau / nv)) * 0.96;
  float reach = clamp(low * (0.55 + 0.45 * plume) + 0.45 * plume * smoothstep(1.6, 0.8, p.y) + 0.3 * back * smoothstep(1.9, 0.9, p.y), 0.0, 1.0) * lvl;
  float th = 0.86 - 0.36 * reach * min(k, 1.2) - 0.16 * cake;
  float blot = smoothstep(th, th + 0.07, mid * 0.5 + big * 0.28 + fine * 0.22) * step(0.05, reach);
  vec2 q = abs(n.x) > 0.6 ? p.zy : abs(n.z) > 0.6 ? p.xy : p.xz;
  float amt = reach * reach * min(k, 1.3) * (0.55 + 0.6 * cake) * step(px, 0.03);
  tkMud = max(blot, max(tk_spots(q, 0.05, amt * 0.34), tk_spots(q + 3.7, 0.021, amt * 0.6)));
  float wet = uMudWet * tkMud;
  tone = mix(tkDust * (0.86 + 0.28 * fine), tkDust * vec3(0.62, 0.58, 0.54) * (0.7 + 0.35 * fine + 0.3 * grit) * (1.0 - 0.6 * wet), tkMud);
}
`;

const dirtBlock = (k, pos = 'vTkPos', nrm = 'vTkNrm') => `
{
  vec3 tone;
  tk_dirt(${pos}, normalize(${nrm} + vec3(0.0, 1e-5, 0.0)), clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.22, 1.0), ${k}, tone);
  float cover = max(tkFilm, tkMud * 0.97);
  diffuseColor.rgb = mix(diffuseColor.rgb, tone, cover);
  roughnessFactor = mix(roughnessFactor, mix(0.95, 0.9 - 0.5 * uMudWet, tkMud), cover);
  metalnessFactor *= 1.0 - cover;
}`;

export const shared = {
  uEnvSpec: { value: 1.0 },
  uDirt: { value: 1.0 },
  uMudWet: { value: 0.0 },
  uCabinAO: { value: 2.2 },
  uInside: { value: 0.0 },
};

export function dirtOnModel(sh, { flat = null, cabin = null }) {
  sh.uniforms.uDirt = shared.uDirt;
  sh.uniforms.uMudWet = shared.uMudWet;
  if (flat) {
    const [all, up] = flat;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vTkUp;')
      .replace('#include <project_vertex>', `#include <project_vertex>
#ifdef USE_BATCHING
vTkUp = normalize(mat3(batchingMatrix) * objectNormal).y;
#else
vTkUp = 0.0;
#endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uDirt, uMudWet;\nvarying float vTkUp;\n${NOISE}`)
      .replace('#include <normal_fragment_begin>', `{
  float n = 0.5;
  #ifdef USE_MAP
  n = tk_noise(vec3(vMapUv * 34.0, 1.0)) * 0.6 + tk_noise(vec3(vMapUv * 150.0, 5.0)) * 0.4;
  #endif
  float film = (1.0 - exp(-uDirt * (${all.toFixed(3)} + ${up.toFixed(3)} * smoothstep(0.35, 0.95, vTkUp)) * (0.45 + 1.1 * n))) * (1.0 - 0.35 * uMudWet);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.29, 0.225, 0.155) * mix(1.0, 0.6, uMudWet), film);
  roughnessFactor = mix(roughnessFactor, 0.94, film);
  metalnessFactor *= 1.0 - film;
}
#include <normal_fragment_begin>`);
    return;
  }
  const f3 = x => x.toFixed(3), inBox = ([x0, x1, y0, y1, z0, z1]) => `min(min(min(vTkPos.x - ${f3(x0)}, ${f3(x1)} - vTkPos.x), min(vTkPos.y - ${f3(y0)}, ${f3(y1)} - vTkPos.y)), min(vTkPos.z - ${f3(z0)}, ${f3(z1)} - vTkPos.z))`;
  const keep = cabin ? `1.0 - smoothstep(0.0, 0.03, ${cabin.map(inBox).reduce((p, q) => `max(${p}, ${q})`)})` : '1.0';
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTkPos;\nvarying vec3 vTkNrm;\nvarying float vTkOn;')
    .replace('#include <project_vertex>', `#include <project_vertex>
#ifdef USE_BATCHING
vTkPos = (batchingMatrix * vec4(transformed, 1.0)).xyz;
vTkNrm = mat3(batchingMatrix) * objectNormal;
vTkOn = 1.0;
#else
vTkPos = transformed; vTkNrm = objectNormal; vTkOn = 0.0;
#endif`);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uDirt, uMudWet;\nvarying vec3 vTkPos;\nvarying vec3 vTkNrm;\nvarying float vTkOn;\n${NOISE}${DIRT}`)
    .replace('#include <normal_fragment_begin>', dirtBlock(`vTkOn * (${keep})`) + (cabin ? `
float tkIn = vTkOn * (1.0 - (${keep})), tkGrain = 0.0;
{
  vec3 p = vTkPos;
  float px = length(fwidth(p)), fine = 1.0 - smoothstep(0.0006, 0.002, px);
  tkGrain = tk_noise(p * 430.0) * 0.6 + tk_noise(p * 980.0) * 0.4;
  float wearK = smoothstep(0.5, 0.95, normalize(vTkNrm + vec3(0.0, 1e-5, 0.0)).y);
  diffuseColor.rgb *= 1.0 + tkIn * (0.16 * (tk_noise(p * 5.0) - 0.5) + 0.06 * (tk_noise(p * 47.0) - 0.5) + 0.4 * fine * (tkGrain - 0.5));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.17, 0.135), tkIn * min(uDirt, 1.0) * wearK * (0.04 + 0.1 * tk_noise(p * 11.0 + 3.0)));
  roughnessFactor = mix(roughnessFactor, clamp(roughnessFactor + 0.25 * (tk_noise(p * 19.0) - 0.5), 0.5, 0.9), tkIn);
  tkGrain *= fine * tkIn;
}` : '') + '\n#include <normal_fragment_begin>')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
${cabin ? 'if (tkGrain > 0.0) normal = tk_bump(normal, tkGrain * 0.0011, faceDirection);' : ''}
if (tkMud > 0.0) normal = tk_bump(normal, tkMud * (0.7 + 0.3 * tk_noise(vTkPos * 160.0)) * 0.0011 * (1.0 - smoothstep(0.002, 0.007, length(fwidth(vTkPos)))), faceDirection);`)
    .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  material.clearcoat *= (1.0 - tkFilm) * (1.0 - tkMud);
#endif`);
}

const WIPERS = [[-0.56, 0.0], [0.02, 0.0]];

function patch(mat, opts) {
  const { dirt = 0, env = 0, ao = false, glass = false, grain = 0, tread = 0, panel = 0, wear = 0, weave = 0 } = opts;
  const has = { dirt: dirt > 0, env: env > 0 || dirt > 0, ao: !!ao, glass, grain: grain > 0 || (!!ao && wear > 0), tread: tread > 0, panel: panel > 0, wear: wear > 0 || (!!ao && grain > 0), weave: weave > 0 };
  const key = 'tk3-' + Object.keys(has).filter(k => has[k]).join('-');
  const own = { uTkA: { value: new THREE.Vector4(dirt, env, +ao, grain) }, uTkB: { value: new THREE.Vector4(tread, panel, wear, weave) } };
  mat.customProgramCacheKey = () => key;
  mat.userData.cabin = !!ao;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uEnvSpec = shared.uEnvSpec;
    sh.uniforms.uDirt = shared.uDirt;
    sh.uniforms.uMudWet = shared.uMudWet;
    sh.uniforms.uCabinAO = shared.uCabinAO;
    sh.uniforms.uInside = shared.uInside;
    Object.assign(sh.uniforms, own);
    const needPos = has.dirt || has.grain || has.tread || has.panel || has.wear || has.weave || glass;
    if (needPos) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTkPos;\nvarying vec3 vTkNrm;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTkPos = transformed;\nvTkNrm = objectNormal;');
    }
    let frag = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uEnvSpec;
uniform float uDirt;
uniform float uMudWet;
uniform float uCabinAO;
uniform float uInside;
uniform vec4 uTkA, uTkB;
${needPos ? 'varying vec3 vTkPos;\nvarying vec3 vTkNrm;' : ''}
${has.panel ? 'uniform mat3 normalMatrix;' : ''}
${NOISE}${has.dirt ? DIRT : ''}`);
    if (has.dirt) {
      frag = frag.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>' + dirtBlock('uTkA.x'));
      frag = frag.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (tkMud > 0.0) normal = tk_bump(normal, tkMud * (0.7 + 0.3 * tk_noise(vTkPos * 160.0)) * 0.0011 * (1.0 - smoothstep(0.002, 0.007, length(fwidth(vTkPos)))), faceDirection);`);
      frag = frag.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  material.clearcoat *= (1.0 - tkFilm) * (1.0 - tkMud);
#endif`);
    }
    if (has.wear) {
      frag = frag.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{
  vec3 p = vTkPos;
  float a = tk_noise(p * 6.0 + 2.0), b = tk_noise(p * 31.0), up = smoothstep(0.5, 0.95, vTkNrm.y);
  diffuseColor.rgb *= 1.0 + uTkB.z * ((a - 0.5) * 0.5 + (b - 0.5) * 0.35);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.25, 0.19), uTkB.z * up * (0.05 + 0.1 * a * b));
  roughnessFactor = clamp(roughnessFactor + uTkB.z * ((a - 0.5) * 0.22 + (b - 0.5) * 0.1), 0.05, 1.0);
}`);
    }
    if (has.panel) {
      frag = frag.replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
{
  vec3 p = vTkPos;
  float s1 = sin(dot(p, vec3(5.1, 11.3, 7.7)) + 2.0 * sin(p.z * 2.9 + p.x * 4.1));
  float s2 = sin(dot(p, vec3(9.7, -6.1, 12.9)) + 1.7 * sin(p.y * 5.3 + 1.0));
  float s3 = sin(dot(p, vec3(-7.3, 15.1, 4.3)) + 1.3 * sin(p.z * 4.7));
  vec3 w = vec3(s1 * 0.6 + s3 * 0.4, s2 * 0.6 + s1 * 0.4, s3 * 0.5 + s2 * 0.5) * 0.006 * uTkB.y;
  float peel = 1.0 - smoothstep(0.0012, 0.003, length(fwidth(p)));
  if (peel > 0.0) w += (vec3(tk_noise(p * 170.0), tk_noise(p * 170.0 + 31.0), tk_noise(p * 170.0 + 67.0)) - 0.5) * 0.011 * uTkB.y * peel;
  w = normalMatrix * w;
  #ifdef USE_CLEARCOAT
    clearcoatNormal = normalize(clearcoatNormal + w);
  #endif
  normal = normalize(normal + w * 0.5);
}`);
    }
    if (has.weave) {
      frag = frag.replace('#include <map_fragment>', `#include <map_fragment>
float tkWeave = 0.0;
{
  vec3 an = abs(vTkNrm);
  vec2 q = (an.y > 0.6 ? vTkPos.xz : an.x > 0.6 ? vTkPos.zy : vTkPos.xy) * (6283.1853 / uTkB.w);
  tkWeave = sin(q.x) * sin(q.y) * (1.0 - smoothstep(0.9, 2.4, length(fwidth(q))));
  diffuseColor.rgb *= 1.0 + 0.2 * tkWeave + 0.22 * (tk_noise(vTkPos * 7.0) - 0.5) + 0.1 * (tk_noise(vTkPos * 41.0) - 0.5);
}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (tkWeave != 0.0) normal = tk_bump(normal, tkWeave * 0.00009 * uTkB.w, faceDirection);`);
    }
    if (has.grain) {
      frag = frag.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 gp = vTkPos * 420.0;
  float amp = 0.002 * uTkA.w * (1.0 - smoothstep(0.15, 0.5, length(fwidth(gp))));
  if (amp > 0.0) normal = tk_bump(normal, (tk_noise(gp) * 0.6 + tk_noise(gp * 2.3) * 0.4) * amp, faceDirection);
}`);
    }
    if (has.tread) {
      frag = frag.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec2 q = vTkPos.xz * ${(1 / 0.026).toFixed(3)};
  vec2 cq = floor(q), f = fract(q) - 0.5;
  float fl = mod(cq.x + cq.y, 2.0) < 1.0 ? 1.0 : -1.0;
  vec2 rq = vec2(f.x + fl * f.y, f.y - fl * f.x) * 0.70710678;
  float h = 1.0 - smoothstep(0.13, 0.2, length(vec2(rq.x * 0.5, rq.y * 2.1)));
  float amp = 0.0011 * uTkB.x * (1.0 - smoothstep(0.22, 0.55, length(fwidth(q))));
  if (amp > 0.0) normal = tk_bump(normal, h * amp, faceDirection);
}`);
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
    if (ao) post += `irradiance *= uCabinAO * uTkA.z; iblIrradiance = mix(iblIrradiance, vec3(dot(iblIrradiance, vec3(0.2126, 0.7152, 0.0722))), 0.7) * (uCabinAO * uTkA.z); radiance *= uCabinAO * uTkA.z;\n`;
    if (post) frag = frag.replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${post}`);
    if (ao) frag = '#define GI_CABIN\n' + frag.replace('#include <lights_fragment_begin>', '#ifdef GI_PARS\ngiCabin = 1.0;\n#endif\n#include <lights_fragment_begin>');
    if (glass) {
      frag = frag
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (!gl_FrontFacing) discard;')
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float tkVeil;
{
  vec3 p = vTkPos;
  float lvl = min(uDirt, 1.0), px = length(fwidth(p));
  float big = tk_noise(p * 3.1 + 4.0), mid = tk_noise(p * vec3(13.0, 9.0, 13.0)), fine = mix(tk_noise(p * 90.0), 0.5, smoothstep(0.004, 0.01, px));
  float nv = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.3, 1.0);
  float back = smoothstep(2.1, 2.3, p.z);
  float dust = lvl * (0.035 + 0.09 * big * big + 0.34 * back * (0.5 + 0.5 * big)) * (0.55 + 0.6 * mid + 0.3 * fine) + lvl * 0.3 * smoothstep(1.56, 1.44, p.y) * mid;
  vec2 q = abs(vTkNrm.x) > 0.6 ? p.zy : p.xy;
  dust = max(dust, 0.32 * max(tk_spots(q, 0.034, 0.05 * lvl), tk_spots(q + 1.9, 0.014, 0.12 * lvl)));
  if (p.z < 0.0 && abs(vTkNrm.x) < 0.5) {
    float swept = 0.0, v = (p.y - 1.425) * 1.047;
    ${WIPERS.map(([x, y]) => `{ vec2 d = vec2(p.x - ${x.toFixed(3)}, v - ${y.toFixed(3)}); float r = length(d), a = atan(d.y, d.x);
      swept = max(swept, smoothstep(0.485, 0.473, r) * smoothstep(0.07, 0.09, r) * smoothstep(-0.02, 0.05, a) * smoothstep(2.12, 2.06, a)); }`).join('\n    ')}
    dust *= 1.0 - 0.9 * swept;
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

const std = (o, p = {}) => patch(new THREE.MeshStandardMaterial(o), p);
const phys = (o, p = {}) => patch(new THREE.MeshPhysicalMaterial(o), p);

export function createMaterials() {
  const m = {
    paint: phys({ color: 0x861a14, roughness: 0.52, metalness: 0.0, specularIntensity: 0.4, clearcoat: 1, clearcoatRoughness: 0.035 }, { dirt: 1, env: 0.7, panel: 1 }),
    black: std({ color: 0x1d1e1f, roughness: 0.62, metalness: 0.0 }, { dirt: 0.8, env: 1.0, grain: 0.5 }),
    blackMetal: std({ color: 0x1b1c1d, roughness: 0.46, metalness: 0.0 }, { dirt: 0.75, env: 1.0 }),
    chassis: std({ color: 0x1c1d1f, roughness: 0.8, metalness: 0.0 }, { dirt: 1.3 }),
    steel: std({ color: 0x1a1b1c, roughness: 0.42, metalness: 0.0 }, { dirt: 0.55, env: 1.2 }),
    zinc: std({ color: 0xa4a7ab, roughness: 0.3, metalness: 0.95 }, { env: 1.8 }),
    chequer: std({ color: 0xb4b8bc, roughness: 0.4, metalness: 0.85 }, { dirt: 0.7, env: 1.3, tread: 1 }),
    chrome: std({ color: 0xd8dadc, roughness: 0.08, metalness: 1.0 }, { env: 1.8 }),
    yellow: std({ color: 0xd9a31a, roughness: 0.45, metalness: 0.1 }, { dirt: 0.6 }),
    rubber: std({ color: 0x151515, roughness: 0.88, metalness: 0.0 }, { dirt: 1.1 }),
    galv: std({ color: 0x9a9fa3, roughness: 0.5, metalness: 0.85 }, { dirt: 0.8, env: 1.2 }),
    axle: std({ color: 0x27292c, roughness: 0.55, metalness: 0.0 }, { dirt: 0.9, env: 1.0 }),
    alloy: std({ color: 0x8c8f92, roughness: 0.62, metalness: 0.9 }, { dirt: 0.8, env: 1.0 }),
    spring: std({ color: 0xe0ab18, roughness: 0.38, metalness: 0.1 }, { dirt: 0.3, env: 1.0 }),
    caliper: std({ color: 0xb3150c, roughness: 0.35, metalness: 0.15 }, { dirt: 0.2, env: 1.0 }),
    disc: std({ color: 0x7c7f82, roughness: 0.32, metalness: 0.9 }, { dirt: 0.2, env: 1.2 }),
    exhaust: std({ color: 0x6e655d, roughness: 0.5, metalness: 0.75 }, { dirt: 0.6, env: 1.0 }),
    seal: std({ color: 0x0c0c0d, roughness: 0.6, metalness: 0.0 }, { env: 1.0 }),
    glass: std({ color: 0x0c1418, roughness: 0.02, metalness: 0.0, transparent: true, opacity: 0.17, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true }, { env: 1.6, glass: true }),
    glassClear: std({ color: 0x0c1418, roughness: 0.02, metalness: 0.0, transparent: true, opacity: 0.17, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true }, { env: 1.6, glass: true }),
    glassDark: std({ color: 0x06080a, roughness: 0.05, metalness: 0.0 }, { env: 1.6 }),
    mirror: std({ color: 0x646a70, roughness: 0.02, metalness: 1.0 }, { env: 2.0 }),
    dash: std({ color: 0x2b2b2c, roughness: 0.7, metalness: 0.0 }, { ao: 0.5, grain: 0.4, wear: 1 }),
    dashSoft: std({ color: 0x343434, roughness: 0.84, metalness: 0.0 }, { ao: 0.5, grain: 0.3, wear: 1 }),
    seat: std({ color: 0x393937, roughness: 0.95, metalness: 0.0 }, { ao: 0.5, weave: 4.2 }),
    seatTrim: std({ color: 0x262627, roughness: 0.7, metalness: 0.0 }, { ao: 0.55, wear: 0.7 }),
    leather: std({ color: 0x232324, roughness: 0.5, metalness: 0.0 }, { ao: 0.55, grain: 0.7, wear: 1 }),
    bezel: std({ color: 0x101011, roughness: 0.36, metalness: 0.0 }, { ao: 0.6 }),
    visor: std({ color: 0x55534f, roughness: 0.78, metalness: 0.0 }, { ao: 0.55, grain: 0.5, wear: 0.6 }),
    headliner: std({ color: 0x86837b, roughness: 0.97, metalness: 0.0 }, { ao: 0.55, weave: 3.2 }),
    carpet: std({ color: 0x1d1c1b, roughness: 1.0, metalness: 0.0 }, { ao: 0.45, weave: 5 }),
    cabinPaint: phys({ color: 0x7c1813, roughness: 0.4, metalness: 0.0, clearcoat: 0.3, clearcoatRoughness: 0.2 }, { ao: 0.55 }),
    cabinMetal: std({ color: 0x8e9196, roughness: 0.35, metalness: 0.9 }, { ao: 0.6 }),
    headLens: std({ color: 0x7a8288, roughness: 0.06, metalness: 0.5, emissive: 0xfff1de, emissiveIntensity: 0 }, { env: 1.2 }),
    auxLens: std({ color: 0xb8bec4, roughness: 0.08, metalness: 0.2, emissive: 0xf2f6ff, emissiveIntensity: 0 }, { env: 1.0 }),
    driveLens: std({ color: 0x8a9096, roughness: 0.1, metalness: 0.55, emissive: 0xf2f6ff, emissiveIntensity: 0 }, { env: 1.2 }),
    workLens: std({ color: 0xb8bec4, roughness: 0.1, metalness: 0.2, emissive: 0xffffff, emissiveIntensity: 0 }, { env: 1.0 }),
    sideLens: std({ color: 0xd6d9dc, roughness: 0.1, metalness: 0.1, emissive: 0xfff4e0, emissiveIntensity: 0 }, { env: 1.0 }),
    tail: std({ color: 0x4a0604, roughness: 0.22, emissive: 0xff1a08, emissiveIntensity: 0 }, { env: 1.0 }),
    brake: std({ color: 0x4a0604, roughness: 0.22, emissive: 0xff1a08, emissiveIntensity: 0 }, { env: 1.0 }),
    amber: std({ color: 0x8a4600, roughness: 0.22, emissive: 0xff8a10, emissiveIntensity: 0 }, { env: 1.0 }),
    reverse: std({ color: 0xb4b8bc, roughness: 0.18, emissive: 0xffffff, emissiveIntensity: 0 }, { env: 1.0 }),
    beacon: std({ color: 0x8a4600, roughness: 0.15, emissive: 0xff8a10, emissiveIntensity: 0, transparent: false }, { env: 1.0 }),
    reflector: std({ color: 0x6a0c06, roughness: 0.3 }, { env: 1.0 }),
    olive: std({ color: 0x4a5130, roughness: 0.55, metalness: 0.15 }, { dirt: 0.35, env: 0.8 }),
    oliveCab: std({ color: 0x4a5130, roughness: 0.6, metalness: 0.1 }, { ao: 0.5 }),
    orange: std({ color: 0xd9531e, roughness: 0.62, metalness: 0.0 }, { dirt: 0.8, env: 0.8 }),
    plate: std({ color: 0xffffff, roughness: 0.45, metalness: 0.0 }, { dirt: 0.7, env: 0.8 }),
    handle: std({ color: 0x8a6843, roughness: 0.68, metalness: 0.0 }, { dirt: 0.8, env: 0.8, wear: 1.6 }),
    tool: std({ color: 0x5b5c5c, roughness: 0.55, metalness: 0.7 }, { dirt: 1.2, env: 1.0, wear: 1 }),
  };
  m.driveLens.userData.noPair = true;
  return m;
}

export const dirtyRubber = map => std({ color: 0xffffff, map, roughness: 0.86 }, { dirt: 0.42, env: 1.0 });

export function makeRubberTexture() {
  const S = 128;
  const data = new Uint8Array(S * S * 4);
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const grid = 16, g = new Float32Array(grid * grid);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  const vn = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), tx = x - xi, ty = y - yi;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = g[(yi % grid) * grid + (xi % grid)], b = g[(yi % grid) * grid + ((xi + 1) % grid)];
    const c = g[((yi + 1) % grid) * grid + (xi % grid)], d = g[((yi + 1) % grid) * grid + ((xi + 1) % grid)];
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * grid, v = y / S * grid;
    const n = vn(u, v) * 0.6 + vn((u * 2) % grid, (v * 2) % grid) * 0.4;
    const c = 40 + n * 26 + (rnd() - 0.5) * 6;
    const i = (y * S + x) * 4;
    data[i] = c; data[i + 1] = c; data[i + 2] = c + 1; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
