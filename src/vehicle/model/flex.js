import * as THREE from 'three';

export const MAX_PARTS = 24, MAX_PANES = 28;
export const STRIDE = 32;
const EDGE = 0.085;
const half = THREE.DataUtils.toHalfFloat;

const FOLD = `
float fxFold(vec3 p) {
  vec3 q = p * vec3(3.3, 3.9, 3.0) + 0.42 * sin(p.yzx * 6.1 + vec3(0.7, 2.1, 4.4)) + 0.16 * sin(p.zxy * 17.0 + vec3(1.9, 0.2, 3.3));
  vec3 a = abs(fract(q) * 2.0 - 1.0);
  return (a.x + a.y + a.z) * 0.667 - 1.0;
}
float fxDeep(float hurt) { return 0.05 * smoothstep(0.03, 0.75, hurt); }
`;
const VERT = `
attribute float aPart;
uniform highp sampler3D tFx;
uniform vec3 uFxLo, uFxK;
uniform float uFx;
uniform mat4 uPart[${MAX_PARTS}];
#ifndef FX_DEPTH
varying float vHurt;
flat varying float vPane;
#endif
#ifdef FX_REST
varying vec3 vFxRest;
varying vec3 vFxN;
#endif
vec3 fxPos = vec3(0.0), fxNrm = vec3(0.0, 1.0, 0.0);
${FOLD}
vec4 fxAt(vec3 p) {
  vec3 q = p + 0.04 * sin(p.zxy * 11.0 + vec3(0.3, 1.7, 4.1));
  return textureLod(tFx, (q - uFxLo) * uFxK, 0.0);
}
void fxBend(vec3 p, vec3 n) {
  int id = int(aPart + 0.5);
  fxPos = p; fxNrm = n;
  float hurt = 0.0;
  if (uFx > 0.5) {
    vec4 d = fxAt(p);
    hurt = d.a;
    if (dot(d.xyz, d.xyz) + d.a > 1e-7) {
      n = normalize(n);
      float k = fxDeep(d.a), f = fxFold(p) * k;
      #ifndef FX_DEPTH
      vec3 t1 = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), t2 = cross(n, t1);
      const float e = 0.045;
      vec4 d1 = fxAt(p + t1 * e), d2 = fxAt(p + t2 * e);
      vec3 q1 = t1 * e + d1.xyz - d.xyz, q2 = t2 * e + d2.xyz - d.xyz;
      #ifndef FX_PIXEL
      q1 += n * (fxFold(p + t1 * e) * k - f); q2 += n * (fxFold(p + t2 * e) * k - f);
      #endif
      vec3 m = cross(q1, q2);
      fxNrm = dot(m, m) > 1e-12 ? normalize(m) : n;
      #endif
      fxPos = p + d.xyz + n * f;
    }
  }
  int part = id % ${STRIDE};
  if (uFx > -0.5 && part > 0) { mat4 M = uPart[part]; fxPos = (M * vec4(fxPos, 1.0)).xyz; fxNrm = mat3(M) * fxNrm; }
  #ifndef FX_DEPTH
  vPane = float(id / ${STRIDE});
  vHurt = hurt;
  #endif
  #ifdef FX_REST
  vFxRest = p; vFxN = n;
  #endif
}
`;
const PROJECT = `vec4 mvPosition = modelViewMatrix * vec4(fxPos, 1.0);
gl_Position = projectionMatrix * mvPosition;`;
const PROJECT_DEPTH = `{
  vec3 fxN = normal, fxP = transformed;
  #ifdef USE_BATCHING
  mat3 bm = mat3(batchingMatrix);
  fxN = bm * (fxN / vec3(dot(bm[0], bm[0]), dot(bm[1], bm[1]), dot(bm[2], bm[2])));
  fxP = (batchingMatrix * vec4(transformed, 1.0)).xyz;
  #endif
  fxBend(fxP, fxN);
}
${PROJECT}`;
const NORMAL = `vec3 transformedNormal = objectNormal;
{
  vec3 fxP = position;
  #ifdef USE_BATCHING
  mat3 bm = mat3(batchingMatrix);
  transformedNormal /= vec3(dot(bm[0], bm[0]), dot(bm[1], bm[1]), dot(bm[2], bm[2]));
  transformedNormal = bm * transformedNormal;
  fxP = (batchingMatrix * vec4(position, 1.0)).xyz;
  #endif
  fxBend(fxP, transformedNormal);
  transformedNormal = fxNrm;
}
#ifdef USE_TANGENT
vec3 transformedTangent = objectTangent;
#ifdef USE_BATCHING
transformedTangent = mat3(batchingMatrix) * transformedTangent;
#endif
#endif
transformedNormal = normalMatrix * transformedNormal;
#ifdef FLIP_SIDED
transformedNormal = -transformedNormal;
#endif
#ifdef USE_TANGENT
transformedTangent = (modelViewMatrix * vec4(transformedTangent, 0.0)).xyz;
#endif`;
const WORLD = `#include <worldpos_vertex>
#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
worldPosition = modelMatrix * vec4(fxPos, 1.0);
#endif`;

const FRAG = `
uniform mat3 normalMatrix;
varying float vHurt;
flat varying float vPane;
float fxBare = 0.0;
${FOLD}`;
const DENT = `
if (vHurt > 0.02) {
  float k = fxDeep(vHurt), e = 0.004, f = fxFold(vTkRoot);
  vec3 g = vec3(fxFold(vTkRoot + vec3(e, 0.0, 0.0)) - f, fxFold(vTkRoot + vec3(0.0, e, 0.0)) - f, fxFold(vTkRoot + vec3(0.0, 0.0, e)) - f) * (k / e);
  g += (vec3(tkTap(4.0, 6.0).rg, 0.5) * 2.0 - 1.0) * min(k * 8.0, 0.25);
  vec3 v = normalMatrix * g;
  if (!gl_FrontFacing) v = -v;
  v -= normal * dot(v, normal);
  v /= 1.0 + 0.35 * length(v);
  normal = normalize(normal - v);
  #ifdef USE_CLEARCOAT
  clearcoatNormal = normalize(clearcoatNormal - v);
  #endif
}`;
const SCUFF = `
if (vHurt > 0.02) {
  float h = smoothstep(0.02, 0.9, vHurt), big = tkTap(8.0, 0.9).g, line = tkTap(5.0, 1.3).a, crease = 1.0 - smoothstep(0.0, 0.16, abs(fxFold(vTkRoot) + 0.55));
  float bare = smoothstep(0.62, 0.95, h * (0.35 + 0.55 * big) + 0.55 * h * line + 0.4 * h * crease);
  float mark = smoothstep(0.25, 0.8, line * (0.4 + big)) * h;
  diffuseColor.rgb = mix(mix(diffuseColor.rgb, diffuseColor.rgb * 0.6 + 0.08, 0.6 * mark), vec3(0.36, 0.36, 0.37), bare);
  roughnessFactor = mix(roughnessFactor, 0.5, max(bare, 0.5 * mark));
  metalnessFactor = mix(metalnessFactor, 0.75, bare);
  fxBare = max(bare, 0.7 * mark);
}`;
const PANE_PARS = `flat varying float vPane;
uniform vec4 uPane[${MAX_PANES}];
float fxCrack = 0.0;
float fxHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fxLine(float d, float w) { float a = fwidth(d) + 1e-5; return 1.0 - smoothstep(w, w + a, abs(d)); }
void fxShatter(vec3 rest, vec3 n) {
  vec4 S = uPane[int(vPane + 0.5)];
  if (S.w > 1.5) discard;
  if (S.w < 0.01) return;
  vec3 q = rest - S.xyz, a = abs(n);
  vec2 c = a.x > max(a.y, a.z) ? q.zy : a.y > a.z ? q.xz : q.xy;
  float r = length(c), th = atan(c.y, c.x), reach = S.w * 1.5, wob = 0.06 * sin(r * 21.0 + S.x * 9.0) + 0.05 * sin(r * 47.0);
  float n1 = 17.0, t = (th + wob) / 6.2831853 * n1, id = floor(t), off = (fxHash(vec2(id, 3.0)) - 0.5) * 0.6, len = reach * (0.35 + 0.8 * fxHash(vec2(id, 7.0)));
  fxCrack = fxLine((fract(t) - 0.5 - off) * 6.2831853 / n1 * r, 0.0011) * step(r, len) * step(0.012, r);
  float ring = r * 13.0 + 0.9 * sin(id * 2.7) + 0.35 * sin(th * 9.0), rid = floor(ring);
  fxCrack = max(fxCrack, fxLine((fract(ring) - 0.5) / 13.0, 0.0009) * step(r, reach * 0.55) * step(0.35, fxHash(vec2(rid, id))));
  fxCrack = max(fxCrack, (1.0 - smoothstep(0.0, 0.05 + 0.05 * S.w, r)) * 0.75);
  fxCrack *= 1.0 - 0.5 * smoothstep(0.3 * reach, reach, r);
}
`;

function weave(sh, u, kind) {
  Object.assign(sh.uniforms, u);
  sh.vertexShader = (kind === 'sheet' ? '#define FX_PIXEL\n' : kind === 'pane' ? '#define FX_REST\n' : '') + sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT)
    .replace('#include <defaultnormal_vertex>', NORMAL).replace('#include <project_vertex>', PROJECT).replace('#include <worldpos_vertex>', WORLD);
  let f = sh.fragmentShader;
  const at = (a, b) => { f = f.replace(a, b); };
  if (kind === 'sheet') {
    at('#include <common>', '#include <common>\n' + FRAG);
    at('#include <normal_fragment_begin>', SCUFF + '\n#include <normal_fragment_begin>');
    at('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (!(dot(normal, normal) > 0.25 && dot(normal, normal) < 4.0)) normal = nonPerturbedNormal;');
    at('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = min(max(gl_FragColor.rgb, 0.0), 900.0);');
    at('#include <lights_physical_fragment>', DENT + `\n#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat *= 1.0 - fxBare;
#endif`);
  } else if (kind === 'glass') {
    at('#include <common>', '#include <common>\n' + PANE_PARS);
    at('#include <roughnessmap_fragment>', 'fxShatter(vTkRoot, tkN);\n#include <roughnessmap_fragment>');
    at('gl_FragColor = vec4( totalDiffuse * tkVeil', `tkVeil = max(tkVeil, fxCrack * 0.85);
totalDiffuse = mix(totalDiffuse, (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * 2.2, fxCrack);
tkA = max(tkA, fxCrack * 0.8);
gl_FragColor = vec4( totalDiffuse * tkVeil`);
  } else if (kind === 'pane') {
    at('#include <common>', '#include <common>\nvarying vec3 vFxRest;\nvarying vec3 vFxN;\n' + PANE_PARS);
    at('#include <roughnessmap_fragment>', 'fxShatter(vFxRest, normalize(vFxN));\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.8, 0.8), fxCrack);\n#include <roughnessmap_fragment>');
    at('#include <opaque_fragment>', 'diffuseColor.a = max(diffuseColor.a, fxCrack * 0.8);\n#include <opaque_fragment>');
  } else if (kind === 'lens') {
    at('#include <common>', `#include <common>\nflat varying float vPane;\nuniform vec4 uPane[${MAX_PANES}];`);
    at('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (uPane[int(vPane + 0.5)].w > 0.5) { totalEmissiveRadiance *= 0.0; diffuseColor.rgb *= 0.25; }');
  }
  sh.fragmentShader = f;
}

const _b = new THREE.Box3(), _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _p = new THREE.Vector3(), _v = new THREE.Vector3();
const holds = (box, b) => b.max.x - b.min.x >= (box[6] || 0) && b.min.x >= box[0] && b.max.x <= box[1] && b.min.y >= box[2] && b.max.y <= box[3] && b.min.z >= box[4] && b.max.z <= box[5];
const tagOf = (parts, panes, b, m, lens) => {
  const pane = panes.findIndex(p => (p.lamp ? lens : m.transparent) && p.in.some(q => holds(q, b))) + 1;
  let part = parts.findIndex(p => p.in.some(q => holds(q, b))) + 1;
  if (!part && pane && panes[pane - 1].on) part = parts.findIndex(p => p.name === panes[pane - 1].on) + 1;
  return part + STRIDE * pane;
};

export function tagMeshes(root, parts, panes, lenses) {
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  root.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    _b.copy(o.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(_inv, o.matrixWorld));
    let tag;
    for (let q = o; q && q !== root; q = q.parent) if (q.userData.part !== undefined) { tag = parts.findIndex(p => p.name === q.userData.part) + 1; break; }
    o.userData.tag = tag ?? tagOf(parts, panes, _b, o.material, lenses.has(o.material));
    const p = parts[o.userData.tag % STRIDE - 1];
    if (p?.fold) o.userData.fold = { z: p.fold.z, step: parts.findIndex(q => q.name === p.fold.name) - parts.indexOf(p) };
  });
}

function split(geo, at, max) {
  const names = Object.keys(geo.attributes), src = names.map(k => geo.attributes[k]), size = src.map(a => a.itemSize), W = size.reduce((a, b) => a + b, 0);
  const ip = names.indexOf('position'), off = size.map((s, i) => size.slice(0, i).reduce((a, b) => a + b, 0)), op = off[ip], dirs = names.map((k, i) => (k === 'normal' || k === 'tangent' ? off[i] : -1)).filter(x => x >= 0);
  const idx = geo.index, n = idx ? idx.count : src[ip].count, lim = max * max, e = at.elements, out = [];
  const read = i => { const v = new Float32Array(W + 3); let o = 0; for (const a of src) for (let k = 0; k < a.itemSize; k++) v[o++] = a.getComponent(i, k);
    const x = v[op], y = v[op + 1], z = v[op + 2]; v[W] = e[0] * x + e[4] * y + e[8] * z; v[W + 1] = e[1] * x + e[5] * y + e[9] * z; v[W + 2] = e[2] * x + e[6] * y + e[10] * z; return v; };
  const len = (a, b) => (a[W] - b[W]) ** 2 + (a[W + 1] - b[W + 1]) ** 2 + (a[W + 2] - b[W + 2]) ** 2;
  const mid = (a, b) => {
    const m = new Float32Array(W + 3);
    for (let k = 0; k < W + 3; k++) m[k] = (a[k] + b[k]) / 2;
    for (const o of dirs) { const l = Math.hypot(m[o], m[o + 1], m[o + 2]) || 1; m[o] /= l; m[o + 1] /= l; m[o + 2] /= l; }
    return m;
  };
  const stack = [];
  for (let t = 0; t < n; t += 3) {
    stack.push([0, 1, 2].map(k => read(idx ? idx.getX(t + k) : t + k)));
    while (stack.length) {
      const [a, b, c] = stack.pop(), ab = len(a, b), bc = len(b, c), ca = len(c, a), top = Math.max(ab, bc, ca);
      if (top <= lim) out.push(a, b, c);
      else if (top === ab) { const m = mid(a, b); stack.push([a, m, c], [m, b, c]); }
      else if (top === bc) { const m = mid(b, c); stack.push([a, b, m], [a, m, c]); }
      else { const m = mid(c, a); stack.push([a, b, m], [m, b, c]); }
    }
  }
  const g = new THREE.BufferGeometry();
  names.forEach((k, i) => {
    const s = size[i], o = off[i], data = new Float32Array(out.length * s);
    for (let v = 0, q = 0; v < out.length; v++) for (let j = 0; j < s; j++) data[q++] = out[v][o + j];
    g.setAttribute(k, new THREE.BufferAttribute(data, s));
  });
  return g;
}

function coarse(geo, max) {
  const P = geo.attributes.position, I = geo.index, n = I ? I.count : P.count, lim = max * max, p = P.array;
  if (P.isInterleavedBufferAttribute || !(p instanceof Float32Array)) return true;
  const long = (i, j) => { const a = (I ? I.getX(i) : i) * 3, b = (I ? I.getX(j) : j) * 3; return (p[a] - p[b]) ** 2 + (p[a + 1] - p[b + 1]) ** 2 + (p[a + 2] - p[b + 2]) ** 2 > lim; };
  for (let i = 0; i < n; i += 3) if (long(i, i + 1) || long(i + 1, i + 2) || long(i + 2, i)) return true;
  return false;
}

export function subdivide(root) {
  const done = new Map(), one = new THREE.Matrix4();
  root.traverse(o => {
    if (!o.isMesh || o.userData.mirror || !o.geometry?.attributes?.normal) return;
    if (!done.has(o.geometry)) done.set(o.geometry, coarse(o.geometry, EDGE) ? split(o.geometry, one, EDGE) : o.geometry);
    o.geometry = done.get(o.geometry);
  });
}

export function tagShell(shell, root, parts, panes, lenses) {
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  const list = [];
  shell.traverse(o => { if (o.isMesh) list.push(o); });
  for (const o of list) {
    const M = new THREE.Matrix4().multiplyMatrices(_inv, o.matrixWorld), g = split(o.geometry, M, EDGE), P = g.attributes.position, n = P.count;
    const up = new Int32Array(n), find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, seen = new Map(), at = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      up[i] = i;
      _p.fromBufferAttribute(P, i).applyMatrix4(M).toArray(at, i * 3);
      const key = `${Math.round(at[i * 3] * 4000)},${Math.round(at[i * 3 + 1] * 4000)},${Math.round(at[i * 3 + 2] * 4000)}`, j = seen.get(key);
      if (j === undefined) seen.set(key, i); else up[find(i)] = find(j);
    }
    for (let i = 0; i < n; i += 3) { up[find(i + 1)] = find(i); up[find(i + 2)] = find(i); }
    const boxes = new Map();
    for (let i = 0; i < n; i++) { const r = find(i); let b = boxes.get(r); if (!b) boxes.set(r, b = new THREE.Box3()); b.expandByPoint(_p.fromArray(at, i * 3)); }
    const tags = new Map(), tag = new Float32Array(n), lens = lenses.has(o.material);
    for (const [r, b] of boxes) tags.set(r, tagOf(parts, panes, b, o.material, lens));
    const cuts = parts.map((p, i) => [p, i + 1]).filter(([p]) => p.cut);
    for (let i = 0; i < n; i += 3) {
      let t = tags.get(find(i));
      if (!(t % STRIDE) && cuts.length) {
        const x = (at[i * 3] + at[i * 3 + 3] + at[i * 3 + 6]) / 3, y = (at[i * 3 + 1] + at[i * 3 + 4] + at[i * 3 + 7]) / 3, z = (at[i * 3 + 2] + at[i * 3 + 5] + at[i * 3 + 8]) / 3;
        const c = cuts.find(([p]) => p.cut.some(q => x >= q[0] && x <= q[1] && y >= q[2] && y <= q[3] && z >= q[4] && z <= q[5]));
        if (c) t += c[1];
      }
      tag[i] = tag[i + 1] = tag[i + 2] = t;
      const f = parts[t % STRIDE - 1]?.fold;
      if (f) for (let k = i; k < i + 3; k++) if (at[k * 3 + 2] < f.z) tag[k] += parts.findIndex(q => q.name === f.name) - (t % STRIDE - 1);
    }
    g.setAttribute('aPart', new THREE.BufferAttribute(tag, 1));
    if (o.material.transparent) { g.applyMatrix4(M); o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.setScalar(1); o.updateMatrix(); root.add(o); o.userData.bend = true; }
    g.computeBoundingSphere();
    o.geometry = g;
  }
}

const SHEET = new Set(['paint', 'black', 'galv', 'chequer', 'chassis', 'olive', 'oliveCab', 'blackMetal', 'orange']);
const depthOf = u => {
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  d.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = '#define FX_DEPTH\n' + sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT).replace('#include <project_vertex>', PROJECT_DEPTH);
  };
  d.customProgramCacheKey = () => 'fx-depth-v2';
  return d;
};

export class Flex {
  constructor(model, parts = [], panes = []) {
    this.model = model;
    this.parts = parts;
    this.panes = panes;
    const blank = new THREE.Data3DTexture(new Uint16Array(4), 1, 1, 1);
    blank.format = THREE.RGBAFormat; blank.type = THREE.HalfFloatType; blank.needsUpdate = true;
    this.u = { uFx: { value: 0 }, tFx: { value: blank }, uFxLo: { value: new THREE.Vector3() }, uFxK: { value: new THREE.Vector3(1, 1, 1) },
      uPart: { value: Array.from({ length: MAX_PARTS }, () => new THREE.Matrix4()) }, uPane: { value: Array.from({ length: MAX_PANES }, () => new THREE.Vector4(0, 0, 0, 0)) } };
    this.still = { ...this.u, uFx: { value: -1 }, uPane: { value: Array.from({ length: MAX_PANES }, () => new THREE.Vector4(0, 0, 0, 0)) } };
    this.lattice = null; this.shown = -1; this.stamp = 0; this.held = -1;
    this.depth = depthOf(this.u);
    this.depth.userData.twin = depthOf(this.u);
    this.riders = [];
  }

  dress(names = new Map()) {
    const { model } = this, src = model.body || model.shell, flexible = new Set(), live = new Set(), rigid = new Map(), lens = new Set(Object.values(model.lenses).flat());
    const take = o => {
      if (!o.isMesh || o.userData.mirror || o.customDepthMaterial) return;
      for (let q = o; q && q !== model.root; q = q.parent) if (q.userData.rigid) return;
      flexible.add(o);
    };
    src.traverse(take);
    model.root.children.forEach(o => { if (o.userData.bend) take(o); });
    const kindOf = m => (lens.has(m) ? 'lens' : /^glass(Clear)?$/.test(names.get(m) || '') ? 'glass' : m.transparent ? 'pane' : m.userData.bodyDirt || SHEET.has(names.get(m)) ? 'sheet' : 'solid');
    const weaveIn = (m, u, kind) => {
      const own = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
      m.onBeforeCompile = function (sh, r) { own?.call(this, sh, r); weave(sh, u, kind); };
      m.customProgramCacheKey = () => `${key}|fx3-${kind}`;
      return m;
    };
    for (const o of flexible) {
      live.add(o.material);
      if (o.castShadow && !o.material.transparent) o.customDepthMaterial = this.depth;
      o.userData.flex = true;
      const g = o.geometry;
      if (!g.attributes.aPart) o.geometry = g.clone().setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(o.userData.tag || 0), 1));
    }
    model.root.traverse(o => {
      if (!o.isMesh || flexible.has(o) || !live.has(o.material)) return;
      const m = o.material;
      if (!rigid.has(m)) {
        const c = m.clone(), kind = kindOf(m);
        c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey;
        c.userData = { ...m.userData };
        for (const list of Object.values(model.lenses)) if (list.includes(m)) list.push(c);
        rigid.set(m, weaveIn(c, this.still, kind));
      }
      o.material = rigid.get(m);
    });
    for (const m of live) weaveIn(m, this.u, kindOf(m));
    return this;
  }

  ride(o, part = null) {
    const { root } = this.model;
    root.updateMatrixWorld(true);
    const at = root.worldToLocal(o.getWorldPosition(new THREE.Vector3())), holder = new THREE.Group(), up = o.parent;
    up.add(holder); holder.add(o);
    holder.matrixAutoUpdate = false;
    const P = new THREE.Matrix4().multiplyMatrices(_m.copy(root.matrixWorld).invert(), up.matrixWorld);
    this.riders.push({ holder, at, P, I: P.clone().invert(), part: part ? this.parts.findIndex(p => p.name === part) + 1 : 0 });
  }

  attach(lattice) {
    this.lattice = lattice; this.shown = -1; this.stamp++;
    if (!lattice) { this.u.uFx.value = 0; return; }
    const { X, Y, Z, N, lo, s } = lattice;
    this.data = new Uint16Array(N * 4);
    this.tex?.dispose();
    const t = this.tex = new THREE.Data3DTexture(this.data, X, Y, Z);
    t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
    t.unpackAlignment = 1; t.needsUpdate = true;
    this.u.tFx.value = this.still.tFx.value = t;
    this.u.uFxLo.value.set(lo[0] - s[0] / 2, lo[1] - s[1] / 2, lo[2] - s[2] / 2);
    this.u.uFxK.value.set(1 / (s[0] * X), 1 / (s[1] * Y), 1 / (s[2] * Z));
    this.near = { i: new Int32Array(8), w: new Float32Array(8) };
  }

  update(lattice, loose = null, pos, quat, k) {
    if (lattice !== this.lattice) this.attach(lattice);
    const L = this.lattice;
    if (L && this.shown !== L.version) { this.shown = L.version; this.stamp++; this.fill(L); }
    if (loose && (loose.wild || loose.stamp !== this.held)) { this.held = loose.stamp; this.stamp++; loose.write(this.u.uPart.value, this.u.uPane.value, pos, quat, k); }
    if (this.stamp === this.sent) return;
    this.sent = this.stamp;
    for (const r of this.riders) {
      this.moved(r.at, _v);
      _m.makeTranslation(_v.x, _v.y, _v.z);
      if (r.part) _m.premultiply(this.u.uPart.value[r.part]);
      r.holder.matrix.multiplyMatrices(_m, r.P).premultiply(r.I);
      r.holder.matrixWorldNeedsUpdate = true;
    }
  }

  fill(L) {
    this.u.uFx.value = L.bent ? 1 : 0;
    if (!L.bent) return;
    const { d, hurt, N, on, skirt } = L, out = this.data;
    for (let i = 0; i < N; i++) {
      if (!on[i]) continue;
      const a = i * 4, b = i * 3;
      out[a] = half(d[b]); out[a + 1] = half(d[b + 1]); out[a + 2] = half(d[b + 2]); out[a + 3] = half(Math.min(4, hurt[i]));
    }
    for (const [i, near] of skirt) {
      let x = 0, y = 0, z = 0, h = 0;
      for (const j of near) { x += d[j * 3]; y += d[j * 3 + 1]; z += d[j * 3 + 2]; h += hurt[j]; }
      const k = 1 / near.length, a = i * 4;
      out[a] = half(x * k); out[a + 1] = half(y * k); out[a + 2] = half(z * k); out[a + 3] = half(Math.min(4, h * k));
    }
    this.tex.needsUpdate = true;
  }

  moved(p, out) { return this.lattice?.bent ? this.lattice.moved(p.x, p.y, p.z, out) : out.set(0, 0, 0); }
}
