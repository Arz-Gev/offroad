import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { BAKE_VERT, PHOTO_ALBEDO_FRAG, PHOTO_NORMAL_FRAG, NOISE_GLSL } from './textures.js';

// The proving ground's built things (maps/classic/provingGround.js) share one material and are merged into one mesh:
// a texture array of layers picked per vertex (aLayer), uv in tiles of the layer (aUv), a vertex colour that tints
// (paint) and shades (grime, contact shade). Photo layers: CC0 scans from Poly Haven (public/park/, packed by
// tools/park-textures.py: albedo + height, normal), baked as the ground's are (textures.js); drawn layers: rubber,
// paint, hazard stripes, chequers and the signs (a canvas). Two samplers, like the rock material (the lit programs sit
// at the 16-unit limit with the lamps on: DEVNOTES → Traps).

export const PL = { concrete: 0, brushed: 1, planks: 2, bark: 3, container: 4, rubber: 5, paint: 6, hazard: 7, checker: 8, signs: 9 };
export const PL_COUNT = 10;
// metres per tile of each layer (signs: atlas coordinates, no tiling)
export const PL_TILE = [3.0, 2.0, 2.0, 2.0, 1.94, 0.7, 1.2, 0.8, 1.0, 1];
// a glowing vertex (lamps at night): aLayer + GLOW
export const GLOW = 32;
const SIZE = 512;
const PHOTOS = {
  [PL.concrete]: { name: 'concrete', gain: 1.0, sat: 0.55, nrm: 1.0, rough: 0.92 },
  [PL.brushed]: { name: 'brushed', gain: 1.18, sat: 0.3, nrm: 1.3, rough: 0.9 },
  [PL.planks]: { name: 'planks', gain: 1.35, sat: 0.85, nrm: 1.3, rough: 0.86 },
  [PL.bark]: { name: 'bark', gain: 0.95, sat: 0.75, nrm: 1.5, rough: 0.92 },
  [PL.container]: { name: 'container', gain: 0.85, sat: 0.75, nrm: 1.3, rough: 0.6 },
};
// drawn layers (and the photos' stand-ins): kind in PROC_FRAG
const PROC = { [PL.rubber]: 0, [PL.paint]: 1, [PL.hazard]: 2, [PL.checker]: 3, [PL.concrete]: 4, [PL.brushed]: 4, [PL.planks]: 5, [PL.bark]: 6, [PL.container]: 7 };

export function loadParkPhotos(base) {
  const get = async (f) => {
    const r = await fetch(`${base}park/${f}`);
    if (!r.ok) throw new Error(`${f}: ${r.status}`);
    return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  };
  return Promise.all(Object.entries(PHOTOS).map(async ([l, p]) => [l, { a: await get(p.name + '-a.avif'), n: await get(p.name + '-n.avif') }]))
    .then(Object.fromEntries)
    .catch(e => { console.warn('park photos unavailable, using drawn stand-ins', e); return null; });
}

// drawn layers: albedo (linear, the target stores sRGB) + height; the normal pass differentiates the height
const PROC_FRAG = /* glsl */`
${NOISE_GLSL}
uniform int uKind, uPass;
uniform vec2 uTexel;
varying vec2 vUv;
vec3 srgb(vec3 c) { return pow(c, vec3(2.2)); }
float proc(vec2 uv, out vec3 col, out float rough) {
  float n = pfbm(uv, 8.0, 4), n2 = pfbm(uv + 0.37, 32.0, 3), n3 = pfbm(uv + 0.71, 64.0, 2);
  float h = 0.5;
  rough = 0.85;
  if (uKind == 0) {          // rubber: near black, a fine grain
    col = vec3(0.034 + 0.014 * n + 0.01 * n3); h = 0.5 + 0.25 * n3; rough = 0.78;
  } else if (uKind == 1) {   // paint: off-white with a faint grain and grime
    col = vec3(0.80, 0.80, 0.78) * (0.92 + 0.1 * n) - vec3(0.05, 0.05, 0.07) * smoothstep(0.55, 0.85, n2);
    h = 0.5 + 0.08 * n3; rough = 0.55 + 0.2 * n2;
  } else if (uKind == 2) {   // hazard stripes: yellow and black at 45°, chipped to the concrete
    float f = fract((uv.x + uv.y) * 2.0);
    float y = smoothstep(0.0, 0.02, f) * (1.0 - smoothstep(0.5, 0.52, f));
    col = mix(vec3(0.03), srgb(vec3(0.86, 0.66, 0.08)), y);
    float chip = smoothstep(0.62, 0.7, n2 * 0.7 + n3 * 0.3);
    col = mix(col, srgb(vec3(0.5, 0.49, 0.46)) * (0.8 + 0.3 * n3), chip);
    h = 0.55 - chip * 0.15; rough = mix(0.5, 0.9, chip);
  } else if (uKind == 3) {   // chequers: 4 x 4 a tile, worn
    vec2 q = floor(uv * 4.0);
    float c = mod(q.x + q.y, 2.0);
    col = mix(vec3(0.025), vec3(0.78), c) * (0.92 + 0.12 * n);
    col = mix(col, srgb(vec3(0.45, 0.44, 0.41)), smoothstep(0.66, 0.74, n2) * 0.7);
    rough = 0.6;
  } else if (uKind == 4) {   // concrete (stand-in)
    col = srgb(vec3(0.56, 0.55, 0.52)) * (0.85 + 0.2 * n + 0.08 * n3); h = 0.5 + 0.2 * n2; rough = 0.92;
  } else if (uKind == 5) {   // planks (stand-in)
    float pl = fract(uv.x * 9.0), id = floor(uv.x * 9.0);
    col = srgb(vec3(0.42, 0.34, 0.25)) * (0.75 + 0.35 * hash12(vec2(id, 3.0)) + 0.15 * pfbm(vec2(uv.x * 2.0, uv.y * 0.2), 4.0, 3));
    h = smoothstep(0.0, 0.04, pl) * (1.0 - smoothstep(0.96, 1.0, pl)); col *= 0.4 + 0.6 * h;
  } else if (uKind == 6) {   // bark (stand-in)
    float fu = abs(sin((uv.x * 14.0 + n * 2.0) * 3.14159));
    col = srgb(vec3(0.32, 0.22, 0.15)) * (0.6 + 0.5 * fu); h = fu;
  } else {                   // container steel (stand-in): green, corrugated
    float c = 0.5 + 0.5 * sin(uv.x * 6.2832 * 7.0);
    col = srgb(vec3(0.24, 0.42, 0.25)) * (0.85 + 0.15 * c); h = c; rough = 0.6;
  }
  return h;
}
void main() {
  vec3 col; float rough;
  float h = proc(vUv, col, rough);
  if (uPass == 0) { gl_FragColor = vec4(col, h); return; }
  vec3 c2; float r2;
  float hx = proc(vUv + vec2(uTexel.x, 0.0), c2, r2) - proc(vUv - vec2(uTexel.x, 0.0), c2, r2);
  float hy = proc(vUv + vec2(0.0, uTexel.y), c2, r2) - proc(vUv - vec2(0.0, uTexel.y), c2, r2);
  vec3 nn = normalize(vec3(-hx, -hy, 0.08));
  gl_FragColor = vec4(nn.xy * 0.5 + 0.5, rough, 1.0);
}`;
const COPY_FRAG = /* glsl */`
uniform sampler2D tA;
varying vec2 vUv;
void main() { gl_FragColor = vec4(texture2D(tA, vec2(vUv.x, 1.0 - vUv.y)).rgb, 1.0); }`;
const FLAT_FRAG = /* glsl */`
uniform float uRough;
void main() { gl_FragColor = vec4(0.5, 0.5, uRough, 1.0); }`;

// photos: loadParkPhotos' result (or null); signs: a canvas (SIZE square) drawn by the caller
export function bakeParkLayers(renderer, photos, signs) {
  const opts = { depthBuffer: false, type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping };
  const albedo = new THREE.WebGLArrayRenderTarget(SIZE, SIZE, PL_COUNT, opts);
  const normal = new THREE.WebGLArrayRenderTarget(SIZE, SIZE, PL_COUNT, opts);
  for (const t of [albedo.texture, normal.texture]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
  }
  albedo.texture.colorSpace = THREE.SRGBColorSpace;
  const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: BAKE_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
  const paMat = mk(PHOTO_ALBEDO_FRAG, { tA: { value: null }, uGain: { value: 1 }, uSat: { value: 1 }, uRecolor: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) } });
  const pnMat = mk(PHOTO_NORMAL_FRAG, { tA: { value: null }, tN: { value: null }, uStrength: { value: 1 }, uRough: { value: 0.85 }, uTexel: { value: new THREE.Vector2() } });
  const prMat = mk(PROC_FRAG, { uKind: { value: 0 }, uPass: { value: 0 }, uTexel: { value: new THREE.Vector2(1 / SIZE, 1 / SIZE) } });
  const cpMat = mk(COPY_FRAG, { tA: { value: null } });
  const flMat = mk(FLAT_FRAG, { uRough: { value: 0.6 } });
  const quad = new FullScreenQuad(prMat);
  const prev = renderer.getRenderTarget();
  const tex = [];
  const bitmapTex = (img, srgb) => {
    const t = new THREE.Texture(img);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.flipY = false; t.generateMipmaps = srgb; t.minFilter = srgb ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.needsUpdate = true; tex.push(t);
    return t;
  };
  const draw = (rt, l, m) => { quad.material = m; renderer.setRenderTarget(rt, l); quad.render(renderer); };
  for (let l = 0; l < PL_COUNT; l++) {
    const ph = photos?.[l], p = PHOTOS[l];
    if (l === PL.signs && signs) {
      const t = new THREE.CanvasTexture(signs);
      t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
      t.needsUpdate = true; tex.push(t);
      cpMat.uniforms.tA.value = t;
      draw(albedo, l, cpMat);
      flMat.uniforms.uRough.value = 0.5;
      draw(normal, l, flMat);
    } else if (ph && p) {
      const ta = bitmapTex(ph.a, true), tn = bitmapTex(ph.n, false);
      Object.assign(paMat.uniforms, { tA: { value: ta }, uGain: { value: p.gain }, uSat: { value: p.sat } });
      draw(albedo, l, paMat);
      Object.assign(pnMat.uniforms, { tA: { value: ta }, tN: { value: tn }, uStrength: { value: p.nrm }, uRough: { value: p.rough } });
      pnMat.uniforms.uTexel.value.set(1 / ph.a.width, 1 / ph.a.height);
      draw(normal, l, pnMat);
    } else {
      prMat.uniforms.uKind.value = PROC[l] ?? 1;
      prMat.uniforms.uPass.value = 0; draw(albedo, l, prMat);
      prMat.uniforms.uPass.value = 1; draw(normal, l, prMat);
    }
  }
  renderer.setRenderTarget(prev);
  for (const m of [paMat, pnMat, prMat, cpMat, flMat]) m.dispose();
  quad.dispose();
  for (const t of tex) t.dispose();
  if (photos) for (const ph of Object.values(photos)) { ph.a.close(); ph.n.close(); }
  return { albedo: albedo.texture, normal: normal.texture, targets: [albedo, normal] };
}

const PARS = /* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray tParkA, tParkN;
uniform float uParkGlow;
varying vec2 vPUv;
varying float vPLayer;
vec4 pkA, pkN;
float pkGlow;
`;

// layers: bakeParkLayers' result. One material for every built thing of the park
export function makeParkMaterial(layers) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, vertexColors: true });
  const uniforms = { tParkA: { value: layers.albedo }, tParkN: { value: layers.normal }, uParkGlow: { value: 0 } };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aUv;\nattribute float aLayer;\nvarying vec2 vPUv;\nvarying float vPLayer;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPUv = aUv; vPLayer = aLayer;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARS)
      .replace('#include <map_fragment>', `
{
  float l = floor(vPLayer + 0.5);
  pkGlow = step(${GLOW - 0.5}, l);
  l -= pkGlow * ${GLOW}.0;
  pkA = texture(tParkA, vec3(vPUv, l));
  pkN = texture(tParkN, vec3(vPUv, l));
  diffuseColor.rgb *= pkA.rgb;
}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = pkN.b;')
      // the layer's normal on the surface's frame from the screen derivatives of the position and the uv (no tangents)
      .replace('#include <normal_fragment_maps>', `
{
  vec3 mapN = vec3(pkN.xy * 2.0 - 1.0, 0.0);
  mapN.z = sqrt(max(1.0 - dot(mapN.xy, mapN.xy), 0.0));
  vec3 p = -vViewPosition;
  vec3 dp1 = dFdx(p), dp2 = dFdy(p);
  vec2 duv1 = dFdx(vPUv), duv2 = dFdy(vPUv);
  vec3 dp2perp = cross(dp2, normal), dp1perp = cross(normal, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x, B = dp2perp * duv1.y + dp1perp * duv2.y;
  float im = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
  vec3 nn = normalize(mat3(T * im, B * im, normal) * mapN);
  normal = all(equal(nn, nn)) ? nn : normal;
}`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= pkN.a; reflectedLight.indirectSpecular *= pkN.a;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * pkGlow * uParkGlow;');
  };
  mat.customProgramCacheKey = () => 'park-v1';
  return mat;
}

// ---------------------------------------------------------------- geometry
// Builds one merged geometry for the park material: boxes, cylinders and quads in world space with their uv in
// tiles of their layer (from metres), a colour per vertex and the layer per vertex
const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _n = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3();
export class ParkBuilder {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.col = []; this.lay = []; }
  get count() { return this.pos.length / 3; }
  // one triangle (world positions, normal per vertex), uv in metres
  tri(p, n, uvm, layer, cols, glow = false) {
    const tile = PL_TILE[layer], L = layer + (glow ? GLOW : 0);
    for (let k = 0; k < 3; k++) {
      this.pos.push(p[k][0], p[k][1], p[k][2]);
      this.nrm.push(n[k][0], n[k][1], n[k][2]);
      this.uv.push(layer === PL.signs ? uvm[k][0] : uvm[k][0] / tile, layer === PL.signs ? uvm[k][1] : uvm[k][1] / tile);
      const c = cols[k]; this.col.push(c[0], c[1], c[2]);
      this.lay.push(L);
    }
  }
  // a quad p0 p1 p2 p3 (anticlockwise seen from its front), uv per corner (metres; signs: atlas)
  quad(p, uvm, layer, col, opts = {}) {
    const a = new THREE.Vector3(...p[0]), b = new THREE.Vector3(...p[1]), c = new THREE.Vector3(...p[3]);
    const n = b.sub(a).cross(c.sub(a)).normalize().toArray();
    const cl = (k) => typeof col[0] === 'number' ? col : col[k];
    this.tri([p[0], p[1], p[2]], [n, n, n], [uvm[0], uvm[1], uvm[2]], layer, [cl(0), cl(1), cl(2)], opts.glow);
    this.tri([p[0], p[2], p[3]], [n, n, n], [uvm[0], uvm[2], uvm[3]], layer, [cl(0), cl(2), cl(3)], opts.glow);
  }
  // a box: centre, size (x along, y up, z across), rotation (yaw, pitch about x, roll about z); opts: layer (or
  // { top, side, end } per face), color, shade (darker towards the bottom: contact and grime), uvOff, faces to skip
  box(c, size, rot = [0, 0, 0], opts = {}) {
    _q.setFromEuler(_e.set(rot[1] || 0, rot[0] || 0, rot[2] || 0, 'YXZ'));
    _m.compose(_s.set(c[0], c[1], c[2]), _q, new THREE.Vector3(1, 1, 1));
    const hx = size[0] / 2, hy = size[1] / 2, hz = size[2] / 2;
    const col = opts.color || [1, 1, 1], shade = opts.shade ?? 0.25, o = opts.uvOff || [0, 0];
    const lay = (f) => typeof opts.layer === 'object' ? (opts.layer[f] ?? opts.layer.side) : (opts.layer ?? PL.concrete);
    // faces: normal axis, sign; the two in-plane axes (u, v) for the uv
    const F = [['+x', [1, 0, 0], [0, 0, -1], [0, 1, 0], 'end'], ['-x', [-1, 0, 0], [0, 0, 1], [0, 1, 0], 'end'],
      ['+y', [0, 1, 0], [1, 0, 0], [0, 0, -1], 'top'], ['-y', [0, -1, 0], [1, 0, 0], [0, 0, 1], 'bottom'],
      ['+z', [0, 0, 1], [1, 0, 0], [0, 1, 0], 'side'], ['-z', [0, 0, -1], [-1, 0, 0], [0, 1, 0], 'side']];
    const half = [hx, hy, hz];
    for (const [name, nAx, uAx, vAx, kind] of F) {
      if (opts.skip?.includes(name)) continue;
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => {
        const lp = [0, 1, 2].map(k => nAx[k] * half[k] + uAx[k] * su * half[k] + vAx[k] * sv * half[k]);
        // uv in metres along the face's own axes
        const uu = (uAx[0] * lp[0] + uAx[1] * lp[1] + uAx[2] * lp[2]) + o[0], vv = (vAx[0] * lp[0] + vAx[1] * lp[1] + vAx[2] * lp[2]) + o[1];
        _v.set(lp[0], lp[1], lp[2]).applyMatrix4(_m);
        const k = 1 - shade * (1 - (lp[1] + hy) / (2 * hy || 1));
        return { p: _v.toArray(), uv: [uu, vv], c: [col[0] * k, col[1] * k, col[2] * k] };
      });
      _n.set(...nAx).applyQuaternion(_q);
      const n = _n.toArray(), L = lay(kind);
      this.tri([corners[0].p, corners[1].p, corners[2].p], [n, n, n], [corners[0].uv, corners[1].uv, corners[2].uv], L, [corners[0].c, corners[1].c, corners[2].c], opts.glow);
      this.tri([corners[0].p, corners[2].p, corners[3].p], [n, n, n], [corners[0].uv, corners[2].uv, corners[3].uv], L, [corners[0].c, corners[2].c, corners[3].c], opts.glow);
    }
  }
  // a cylinder from a to b (radii ra, rb), seg sides; uv: u round it, v along (metres); caps unless opts.open
  cyl(a, b, ra, rb, seg, opts = {}) {
    const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), ax = Bv.clone().sub(A), len = ax.length();
    ax.normalize();
    const t1 = Math.abs(ax.y) < 0.9 ? new THREE.Vector3(0, 1, 0).cross(ax).normalize() : new THREE.Vector3(1, 0, 0).cross(ax).normalize();
    const t2 = ax.clone().cross(t1).normalize();
    const col = opts.color || [1, 1, 1], L = opts.layer ?? PL.paint, colB = opts.colorB || col;
    const ring = (k, r, P) => { const t = k / seg * Math.PI * 2; const d = t1.clone().multiplyScalar(Math.cos(t)).add(t2.clone().multiplyScalar(Math.sin(t))); return { p: P.clone().add(d.clone().multiplyScalar(r)), d }; };
    const circ = Math.PI * (ra + rb), slope = (ra - rb) / len;
    for (let k = 0; k < seg; k++) {
      const a0 = ring(k, ra, A), a1 = ring(k + 1, ra, A), b0 = ring(k, rb, Bv), b1 = ring(k + 1, rb, Bv);
      const n0 = a0.d.clone().add(ax.clone().multiplyScalar(slope)).normalize().toArray(), n1 = a1.d.clone().add(ax.clone().multiplyScalar(slope)).normalize().toArray();
      const u0 = k / seg * circ, u1 = (k + 1) / seg * circ;
      this.tri([a0.p.toArray(), a1.p.toArray(), b1.p.toArray()], [n0, n1, n1], [[u0, 0], [u1, 0], [u1, len]], L, [col, col, colB], opts.glow);
      this.tri([a0.p.toArray(), b1.p.toArray(), b0.p.toArray()], [n0, n1, n0], [[u0, 0], [u1, len], [u0, len]], L, [col, colB, colB], opts.glow);
    }
    if (!opts.open) {
      const capL = opts.capLayer ?? L;
      for (const [P, r, sgn, cc] of [[A, ra, -1, opts.capColor || col], [Bv, rb, 1, opts.capColor || colB]]) {
        const n = ax.clone().multiplyScalar(sgn).toArray();
        for (let k = 0; k < seg; k++) {
          const p0 = ring(k, r, P), p1 = ring(k + 1, r, P);
          const t0 = k / seg * Math.PI * 2, tt = (k + 1) / seg * Math.PI * 2;
          const tri = [P.toArray(), p0.p.toArray(), p1.p.toArray()];
          const uv = [[0, 0], [Math.cos(t0) * r, Math.sin(t0) * r], [Math.cos(tt) * r, Math.sin(tt) * r]];
          if (sgn < 0) { tri.reverse(); uv.reverse(); }
          this.tri(tri, [n, n, n], uv, capL, [cc, cc, cc], opts.glow);
        }
      }
    }
  }
  // a block from 8 corners: bottom b0..b3 then top t0..t3, anticlockwise seen from above; opts.layer per face (top,
  // bottom, side) and skip ('top', 'bottom', 's0'..'s3': the side from corner k to k+1); uv: the face's plane in
  // metres (projected on the axis plane it faces most)
  hexa(c, opts = {}) {
    const col = opts.color || [1, 1, 1], shade = opts.shade ?? 0;
    const ys = c.map(p => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const lay = (f) => typeof opts.layer === 'object' ? (opts.layer[f] ?? opts.layer.side) : (opts.layer ?? PL.concrete);
    const face = (idx, name, kind) => {
      if (opts.skip?.includes(name)) return;
      const p = idx.map(i => c[i]);
      const a = new THREE.Vector3(...p[0]), b = new THREE.Vector3(...p[1]), d = new THREE.Vector3(...p[3]);
      const n = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      const uv = p.map(q => ay >= ax && ay >= az ? [q[0], q[2]] : ax >= az ? [q[2], q[1]] : [q[0], q[1]]);
      const cl = p.map(q => { const k = 1 - shade * (1 - (q[1] - y0) / (y1 - y0 || 1)); return [col[0] * k, col[1] * k, col[2] * k]; });
      const nn = n.toArray(), L = lay(kind);
      this.tri([p[0], p[1], p[2]], [nn, nn, nn], [uv[0], uv[1], uv[2]], L, [cl[0], cl[1], cl[2]], opts.glow);
      this.tri([p[0], p[2], p[3]], [nn, nn, nn], [uv[0], uv[2], uv[3]], L, [cl[0], cl[2], cl[3]], opts.glow);
    };
    face([4, 5, 6, 7], 'top', 'top');
    face([0, 3, 2, 1], 'bottom', 'bottom');
    for (let k = 0; k < 4; k++) face([k, (k + 1) % 4, (k + 1) % 4 + 4, k + 4], 's' + k, 'side');
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aUv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aLayer', new THREE.Float32BufferAttribute(this.lay, 1));
    g.computeBoundingSphere();
    return g;
  }
}
