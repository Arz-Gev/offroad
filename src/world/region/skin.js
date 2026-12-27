import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { STREET, STREET_GLSL } from './streetLight.js';
import { SKIN_FILES, SKIN_SIZE } from './mesher.js';

const LAYERS = SKIN_FILES.length + 3;

export async function loadSkins(base) {
  const get = async f => {
    const r = await fetch(`${base}${f}`);
    if (!r.ok) throw new Error(`${f} ${r.status}`);
    return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  };
  return Promise.all([...SKIN_FILES.map(f => Promise.all([get(`built/${f}-a.avif`), get(`built/${f}-n.avif`)])), Promise.all([get('ground/tar-a.avif'), null])]);
}

function packLayers(renderer, photos, pick, size, srgb) {
  const rt = new THREE.WebGLArrayRenderTarget(size, size, LAYERS, { depthBuffer: false, type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const out = rt.texture;
  out.wrapS = out.wrapT = THREE.RepeatWrapping; out.anisotropy = 8;
  if (srgb) out.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `uniform sampler2D tA; varying vec2 vUv; void main() { gl_FragColor = texture2D(tA, vUv); ${srgb ? 'gl_FragColor = sRGBTransferOETF(gl_FragColor);' : ''} }`, uniforms: { tA: { value: null } }, depthTest: false, depthWrite: false });
  const quad = new FullScreenQuad(mat), prev = renderer.getRenderTarget(), flat = new THREE.DataTexture(new Uint8Array([128, 128, 235, 255]), 1, 1);
  flat.needsUpdate = true;
  photos.forEach((p, l) => {
    const img = p[pick], t = img ? new THREE.Texture(img) : flat;
    if (img) { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = true; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; }
    mat.uniforms.tA.value = t;
    renderer.setRenderTarget(rt, l); quad.render(renderer);
    if (img) t.dispose();
  });
  renderer.setRenderTarget(prev);
  mat.dispose(); quad.dispose(); flat.dispose();
  return out;
}

const PARS = `
precision highp sampler2DArray;
uniform sampler2DArray tSkinA, tSkinN;
uniform float uSkin[${LAYERS}];
uniform float uNightK, uWet;
varying vec2 vSkinUv;
varying vec3 vSkinPos;
flat varying vec4 vLook;
varying float vShade;
varying vec4 vTint;
float bHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float bNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(bHash(i), bHash(i + vec2(1.0, 0.0)), f.x), mix(bHash(i + vec2(0.0, 1.0)), bHash(i + vec2(1.0, 1.0)), f.x), f.y); }
vec3 bN; float bRough, bAO; vec3 bGlow;
vec3 bBend(vec3 n, vec2 t, vec2 uv) {
  vec3 dpx = dFdx(vSkinPos), dpy = dFdy(vSkinPos); vec2 dx = dFdx(uv), dy = dFdy(uv);
  float det = dx.x * dy.y - dx.y * dy.x;
  if (abs(det) < 1e-12) return n;
  vec3 T = normalize((dpx * dy.y - dpy * dx.y) / det), B = normalize((dpy * dx.x - dpx * dy.x) / det);
  T = normalize(T - n * dot(n, T)); B = normalize(B - n * dot(n, B));
  return normalize(n * sqrt(max(1.0 - dot(t, t), 0.05)) + T * t.x + B * t.y);
}
void skinAt(inout vec4 col, vec3 n) {
  float id = floor(vLook.x + 0.5), px = max(length(fwidth(vSkinUv)), 1e-5);
  vec3 tint = vTint.rgb * vTint.rgb;
  bAO = vShade; bGlow = vec3(0.0); bN = n;
  if (id < ${LAYERS - 0.5}) {
    int l = int(id);
    vec2 q = vSkinUv * uSkin[l];
    vec4 a = texture(tSkinA, vec3(q, id)), m = texture(tSkinN, vec3(q, id));
    float big = id > 17.5 ? 0.57 : bNoise(vSkinUv * 0.23 + vLook.y) * 0.6 + bNoise(vSkinUv * 0.9 + 7.0 + vLook.y) * 0.4;
    vec3 c = a.rgb * tint * mix(0.84, 1.12, big);
    bRough = clamp(m.b * mix(1.1, 0.55, vTint.a), 0.08, 1.0);
    if (id < 5.5) {
      float foot = smoothstep(1.1, 0.0, vSkinUv.y + (bNoise(vSkinUv * vec2(1.7, 0.6)) - 0.5) * 1.1), run = smoothstep(0.62, 0.9, bNoise(vec2(vSkinUv.x * 2.6, vSkinUv.y * 0.16) + vLook.y)) * 0.22;
      c *= mix(vec3(1.0), vec3(0.62, 0.58, 0.5), clamp(foot * 0.55 + run, 0.0, 0.8));
    }
    if (n.y > 0.35) { float moss = smoothstep(0.55, 0.85, bNoise(vSkinPos.xz * 0.7) * 0.6 + bNoise(vSkinPos.xz * 3.1) * 0.4) * float(id > 5.5 && id < 9.5); c = mix(c, vec3(0.07, 0.085, 0.03), moss * 0.5); }
    bN = bBend(n, (m.xy * 2.0 - 1.0) * 1.1, vSkinUv);
    col.rgb *= c;
  } else if (id < 24.5) {
    vec2 size = vLook.yz / 50.0, p = vSkinUv, e = min(p, size - p);
    float aa = px, rim = 1.0 - smoothstep(0.065 - aa, 0.065 + aa, min(e.x, e.y));
    float panes = max(1.0, floor(size.x / (size.x > 1.7 ? 1.1 : 0.55) + 0.35)), split = p.x / size.x * panes;
    float bars = 1.0 - smoothstep(0.026 - aa, 0.026 + aa, abs(split - floor(split + 0.5)) * size.x / panes);
    if (size.y > 1.15 && size.y < 2.0) bars = max(bars, 1.0 - smoothstep(0.022 - aa, 0.022 + aa, abs(p.y - size.y * 0.68)));
    float wood = max(rim, bars), h = bHash(floor(vLook.yz) + floor(vTint.a * 255.0 + 0.5)), open = bHash(vec2(h, 3.0));
    vec2 f = p / size;
    float side = min(f.x, 1.0 - f.x), drape = smoothstep(0.02, 0.0, side - (0.12 + 0.16 * h + 0.03 * sin(f.y * 5.0 + h * 9.0))), lace = open > 0.45 ? smoothstep(0.98, 1.0, 1.0 - max(0.0, f.y - (0.5 + 0.3 * h))) : 0.0;
    if (size.y > 2.05) { drape = 0.0; lace = 0.0; }
    float fold = 0.75 + 0.25 * sin(p.x * 70.0 + sin(p.x * 23.0) * 2.0);
    float show = float(size.y > 2.05), shelf = smoothstep(0.03, 0.0, abs(fract(f.y * 3.0) - 0.5) - 0.42) * step(0.45, bHash(floor(vec2(p.x * 5.0, f.y * 3.0)) + h * 50.0));
    vec3 room = vec3(0.018, 0.017, 0.016) + vec3(0.03, 0.026, 0.02) * (1.0 - f.y) + show * shelf * 0.12 * vec3(bHash(floor(vec2(p.x * 5.0, f.y * 3.0)) + 3.0), bHash(floor(vec2(p.x * 5.0, f.y * 3.0)) + 5.0), 0.45), cloth = mix(vec3(0.5, 0.48, 0.44), vec3(0.42, 0.3, 0.2), step(0.7, h)) * fold;
    vec3 seen = mix(room, cloth * 0.32, clamp(max(drape, lace * 0.8), 0.0, 1.0));
    float lit = max(show * step(0.3, bHash(vec2(h * 57.3, 4.1))), step(0.62, bHash(vec2(h * 91.7, 1.3))) * mix(0.45, 1.0, bHash(vec2(h * 17.1, 8.2))));
    bGlow = (1.0 - wood) * uNightK * lit * mix(vec3(1.0, 0.62, 0.3), vec3(0.95, 0.8, 0.62), h) * (0.25 + 0.75 * max(drape, lace) * fold + 0.45 * f.y + show * shelf * 0.5 - show * 0.12) * 0.2;
    col.rgb *= mix(seen, tint * 0.86, wood);
    bRough = mix(0.04, 0.55, wood);
    vec2 d = vec2(e.x < e.y ? sign(size.x * 0.5 - p.x) : 0.0, e.x < e.y ? 0.0 : sign(size.y * 0.5 - p.y)) * rim * smoothstep(0.04, 0.065, min(e.x, e.y));
    bN = bBend(n, d * 0.5 + (1.0 - wood) * (vec2(bNoise(p * 1.7 + h * 40.0), bNoise(p * 1.7 + 9.0 + h * 40.0)) - 0.5) * 0.02, vSkinUv);
  } else if (id < 25.5) {
    col.rgb *= tint * mix(0.9, 1.08, bNoise(vSkinUv * 1.3 + vLook.y)); bRough = mix(0.85, 0.25, vTint.a);
  } else if (id < 26.5) {
    col.rgb *= tint * 0.7; bGlow = tint * uNightK * 2.6; bRough = 0.3;
  } else if (id > 27.5) {
    float straw = bNoise(vec2(vSkinUv.x * 7.0, vSkinUv.y * 90.0) + vLook.y) * 0.55 + bNoise(vec2(vSkinUv.x * 23.0, vSkinUv.y * 34.0)) * 0.45, band = bNoise(vec2(vSkinUv.x * 0.9, vSkinUv.y * 5.0));
    col.rgb *= tint * mix(vec3(0.16, 0.115, 0.055), vec3(0.5, 0.4, 0.22), straw * 0.75 + band * 0.25); bRough = 0.95;
    bN = bBend(n, vec2(bNoise(vSkinUv * vec2(8.0, 90.0)) - 0.5, bNoise(vSkinUv * vec2(30.0, 60.0) + 5.0) - 0.5) * 1.2, vSkinUv);
  } else {
    float leaf = bNoise(vSkinUv * 34.0) * 0.5 + bNoise(vSkinUv * 13.0) * 0.5;
    float bloom = vLook.y > 0.5 ? smoothstep(0.52, 0.6, bNoise(vSkinUv * 22.0 + 3.0)) : 1.0;
    col.rgb *= mix(vec3(0.045, 0.09, 0.025), tint, bloom) * mix(0.35, 1.25, leaf); bRough = 0.9;
    bN = bBend(n, vec2(bNoise(vSkinUv * 30.0) - 0.5, bNoise(vSkinUv * 30.0 + 5.0) - 0.5) * 1.3, vSkinUv);
  }
  float wetK = uWet * smoothstep(-0.2, 0.5, n.y);
  col.rgb *= 1.0 - 0.35 * wetK; bRough = mix(bRough, bRough * 0.35, wetK);
}
`;

export function makeSkinMaterial(renderer, photos, { wet, night, size = 1024 }) {
  const uniforms = {
    tSkinA: { value: packLayers(renderer, photos, 0, size, true) }, tSkinN: { value: packLayers(renderer, photos, 1, Math.min(512, size), false) },
    uSkin: { value: Array.from({ length: LAYERS }, (_, i) => 1 / SKIN_SIZE[i]) }, uWet: wet, uNightK: night, uStreet: STREET,
  };
  const make = (extra = {}) => {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, ...extra });
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aLook;\nattribute vec4 aTint;\nvarying vec2 vSkinUv;\nvarying vec3 vSkinPos;\nflat varying vec4 vLook;\nvarying float vShade;\nvarying vec4 vTint;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkinUv = uv; vLook = vec4(aLook.xyz, 0.0); vShade = aLook.w / 255.0; vTint = aTint;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSkinPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + PARS + STREET_GLSL)
        .replace('#include <map_fragment>', 'vec3 bBase = inverseTransformDirection(normalize(vNormal), viewMatrix);\nskinAt(diffuseColor, bBase);')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = bRough;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(bN, 0.0)).xyz);')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += bGlow;')
        .replace('#include <aomap_fragment>', 'reflectedLight.directDiffuse += streetLight(vSkinPos, bN) * diffuseColor.rgb; reflectedLight.indirectDiffuse *= bAO; reflectedLight.indirectSpecular *= bAO; reflectedLight.directDiffuse *= mix(0.75, 1.0, bAO);');
    };
    m.customProgramCacheKey = () => 'region-skin';
    return m;
  };
  return { material: make(), decal: make({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), uniforms };
}
