import * as THREE from 'three';
import { stamped } from '../../render/leanUniforms.js';

const MOST = 16, ROW = 5;
const PLAIN = ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap', 'lightMap', 'displacementMap'];
const chunk = (name, a, b) => THREE.ShaderChunk[name].replace(a, b);

export function twinOf(m, own = {}) {
  const t = Object.create(m, { _listeners: { value: undefined, writable: true } });
  for (const k in own) Object.defineProperty(t, k, { value: own[k], writable: true, enumerable: true });
  m.addEventListener('dispose', () => t.dispatchEvent({ type: 'dispose' }));
  return t;
}

export function lookKey(m) {
  if (!m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || !m.userData.look || m.transparent || m.alphaTest > 0 || PLAIN.some(k => m[k])) return null;
  const key = m.customProgramCacheKey();
  if (!key.startsWith('tk')) return null;
  return [key, m.side, m.shadowSide, m.vertexColors, m.flatShading, m.envMapIntensity, m.depthWrite, m.depthTest, m.colorWrite, m.polygonOffset, m.opacity, m.fog, m.toneMapped].join('|');
}

const NEEDS = new Set(['position', 'normal']), BENT = new Set(['aPart', 'aSkin', 'aRim']);
export function needs(m, flex) {
  if (!lookKey(m)) return () => true;
  const uv = m.customProgramCacheKey().includes('-uv');
  return k => NEEDS.has(k) || flex && BENT.has(k) || k === 'uv' && uv || k === 'color' && m.vertexColors;
}

function weave(sh, value) {
  sh.uniforms.uLook = { value };
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLook;\nflat varying float vLook;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLook = aLook;');
  sh.fragmentShader = sh.fragmentShader
    .replace('uniform vec4 uTkA, uTkG;', 'vec4 uTkA, uTkG;').replace('uniform vec3 uTkH;', 'vec3 uTkH;')
    .replace('#include <common>', `#include <common>\nflat varying float vLook;\nuniform vec4 uLook[${MOST * ROW}];`)
    .replace('void main() {', `void main() {
  int lk = int(vLook + 0.5) * ${ROW};
  uTkA = uLook[lk + 2]; uTkG = uLook[lk + 3]; uTkH = uLook[lk + 4].xyz;`)
    .replace('vec4( diffuse, opacity )', 'vec4( uLook[lk].rgb, opacity )')
    .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = uLook[lk + 1].rgb;')
    .replace('#include <roughnessmap_fragment>', chunk('roughnessmap_fragment', 'float roughnessFactor = roughness;', 'float roughnessFactor = uLook[lk].w;'))
    .replace('#include <metalnessmap_fragment>', chunk('metalnessmap_fragment', 'float metalnessFactor = metalness;', 'float metalnessFactor = uLook[lk + 1].w;'));
}

export class Looks {
  constructor(mats) {
    this.mats = mats;
    this.value = stamped(Array.from({ length: MOST * ROW }, () => new THREE.Vector4()));
    this.now = new Float64Array(mats.length * ROW * 4); this.was = new Float64Array(this.now.length).fill(NaN);
    const first = mats[0], value = this.value;
    this.material = twinOf(first, {
      id: new THREE.Material().id,
      onBeforeCompile(sh, r) { first.onBeforeCompile.call(this, sh, r); weave(sh, value); },
      customProgramCacheKey: () => `${first.customProgramCacheKey()}|look1`,
    });
    this.sync();
  }

  sync() {
    const { mats, now, was, value } = this;
    for (let i = 0, o = 0; i < mats.length; i++) {
      const m = mats[i], { color: c, emissive: e, emissiveIntensity: k } = m, { uTkA: { value: A }, uTkG: { value: G }, uTkH: { value: H } } = m.userData.look;
      now[o++] = c.r; now[o++] = c.g; now[o++] = c.b; now[o++] = m.roughness;
      now[o++] = e.r * k; now[o++] = e.g * k; now[o++] = e.b * k; now[o++] = m.metalness;
      now[o++] = A.x; now[o++] = A.y; now[o++] = A.z; now[o++] = A.w;
      now[o++] = G.x; now[o++] = G.y; now[o++] = G.z; now[o++] = G.w;
      now[o++] = H.x; now[o++] = H.y; now[o++] = H.z; now[o++] = 0;
    }
    let same = true;
    for (let i = 0; i < now.length; i++) if (now[i] !== was[i]) { same = false; was[i] = now[i]; }
    if (same) return;
    for (let i = 0; i < now.length / 4; i++) value[i].fromArray(now, i * 4);
    value.rev++;
  }
}

export function marked(geo, look, need) {
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(geo.attributes)) if (need(k)) g.setAttribute(k, a);
  g.setAttribute('aLook', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(look), 1));
  g.setIndex(geo.index || new THREE.BufferAttribute(Uint32Array.from({ length: geo.attributes.position.count }, (_, i) => i), 1));
  return g;
}

export function split(parts) {
  const out = [];
  for (const o of parts) {
    let q = out.find(s => s.mats.has(o.material) || s.mats.size < MOST);
    if (!q) out.push(q = { mats: new Set(), parts: [] });
    q.mats.add(o.material); q.parts.push(o);
  }
  return out;
}

export function fuse(geos, looks, need) {
  const g = new THREE.BufferGeometry(), total = geos.reduce((s, q) => s + q.attributes.position.count, 0);
  for (const [k, a] of Object.entries(geos[0].attributes)) {
    if (!need(k)) continue;
    const s = a.itemSize, all = new a.array.constructor(total * s);
    let at = 0;
    for (const q of geos) { const n = q.attributes.position.count * s; all.set(q.attributes[k].array.subarray(0, n), at); at += n; }
    g.setAttribute(k, new THREE.BufferAttribute(all, s, a.normalized));
  }
  const join = list => {
    const all = new Uint32Array(list.reduce((s, q) => s + q.length, 0));
    let at = 0, base = 0;
    list.forEach((q, i) => { for (let k = 0; k < q.length; k++) all[at++] = q[k] + base; base += geos[i].attributes.position.count; });
    return all;
  };
  g.setIndex(new THREE.BufferAttribute(join(geos.map(q => q.index.array)), 1));
  if (geos.some(q => q.userData.coarse)) g.userData.coarse = join(geos.map(q => q.userData.coarse || q.index.array));
  if (looks) {
    const tag = new Float32Array(total);
    let at = 0;
    geos.forEach((q, i) => { const n = q.attributes.position.count; tag.fill(looks[i], at, at + n); at += n; });
    g.setAttribute('aLook', new THREE.BufferAttribute(tag, 1));
  }
  g.computeBoundingSphere();
  return g;
}
