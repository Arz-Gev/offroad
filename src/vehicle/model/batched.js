import * as THREE from 'three';
import { Looks, fuse, lookKey, marked, needs, split, twinOf } from './looks.js';

const sigOf = (geo, need) => Object.keys(geo.attributes).filter(need).sort().map(k => {
  const a = geo.attributes[k];
  return k + a.itemSize + (a.normalized ? 'n' : '') + a.array.constructor.name;
}).join(',');

const _i = new THREE.Matrix4(), _w = new THREE.Matrix4(), ONE = new THREE.Matrix4().elements;
function fixed(o, root) {
  _w.multiplyMatrices(_i.copy(root.matrixWorld).invert(), o.matrixWorld);
  return !o.userData.moves && _w.elements.every((x, i) => Math.abs(x - ONE[i]) < 1e-6);
}

export { twinOf };

const steadyIn = (o, root) => { for (let q = o; q && q !== root; q = q.parent) if (!q.visible || q.userData.keep) return false; return true; };

const depthIn = m => {
  const key = m.customProgramCacheKey();
  return /-ao|cab/.test(key) ? 3 : m.isMeshPhysicalMaterial ? 0 : /fx13-(sheet|metal)/.test(key) ? 1 : 2;
};

export function batchByMaterial(root) {
  root.updateMatrixWorld(true);
  const groups = new Map(), solid = new Map(), looks = [], fused = [], keys = new Map();
  const wants = [new Map(), new Map()], needOf = o => { const m = o.material, W = wants[+!!o.userData.flex]; if (!W.has(m)) W.set(m, needs(m, !!o.userData.flex)); return W.get(m); };
  const kindOf = m => { if (!keys.has(m)) keys.set(m, lookKey(m) || m.uuid); return keys.get(m); };
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isBatchedMesh || o.isSkinnedMesh || o.userData.dynamic) return;
    const m = o.material, geo = o.geometry;
    if (Array.isArray(m) || m.transparent || (o.customDepthMaterial && !o.userData.flex) || o.customDistanceMaterial) return;
    if (Object.keys(geo.morphAttributes).length || geo.drawRange.start !== 0 || geo.drawRange.count !== Infinity) return;
    if (Object.values(geo.attributes).some(a => a.isInterleavedBufferAttribute)) return;
    const flex = !!o.userData.flex, still = flex && geo.index && !o.children.length && !o.renderOrder && fixed(o, root) && steadyIn(o, root);
    const key = `${kindOf(m)}|${flex}${o.castShadow}${o.receiveShadow}${!!o.customDepthMaterial}|${o.layers.mask}|${sigOf(geo, needOf(o))}${lookKey(m) || !geo.index ? '' : '|i'}`, into = still ? solid : groups;
    if (!into.has(key)) into.set(key, []);
    into.get(key).push(o);
  });

  const dress = parts => {
    const mats = [...new Set(parts.map(o => o.material))];
    if (!lookKey(mats[0])) return { material: mats[0], at: null };
    const L = new Looks(mats);
    looks.push(L);
    return { material: L.material, at: parts.map(o => mats.indexOf(o.material)) };
  };

  for (const [key, all] of solid) {
    if (all.length < 2 && !lookKey(all[0].material)) { groups.set('solid' + key, all); continue; }
    for (const { parts } of split(all)) {
      const { material, at } = dress(parts), one = parts[0], o = new THREE.Mesh(fuse(parts.map(p => p.geometry), at, needOf(one)), material);
      Object.assign(o, { castShadow: one.castShadow, receiveShadow: one.receiveShadow, frustumCulled: one.frustumCulled, matrixAutoUpdate: false });
      if (one.customDepthMaterial) o.customDepthMaterial = one.customDepthMaterial;
      o.layers.mask = one.layers.mask;
      Object.assign(o.userData, { flex: true, dynamic: true });
      root.add(o); fused.push(o);
      for (const p of parts) { p.layers.mask = 0; p.parent.children.splice(p.parent.children.indexOf(p), 1); }
    }
  }

  const batches = [];
  for (const { parts } of [...groups.values()].flatMap(split)) {
    if (parts.length < 2 && !parts[0].material.userData.bodyDirt && !(parts[0].userData.flex && !fixed(parts[0], root))) continue;
    const { material, at } = dress(parts), copies = new Map(), shape = at ? parts.map((o, i) => {
      const id = `${o.geometry.uuid}|${at[i]}`;
      if (!copies.has(id)) copies.set(id, marked(o.geometry, at[i], needOf(o)));
      return copies.get(id);
    }) : parts.map(o => o.geometry);
    const geos = [...new Set(shape)];
    let vertices = 0, indices = 0;
    for (const g of geos) { vertices += g.attributes.position.count; indices += g.index ? g.index.count : 0; }
    const b = new THREE.BatchedMesh(parts.length, vertices, indices, material);
    const ids = new Map(geos.map(g => [g, b.addGeometry(g)]));
    const inst = shape.map(g => b.addInstance(ids.get(g)));
    b.castShadow = parts[0].castShadow; b.receiveShadow = parts[0].receiveShadow;
    if (parts[0].customDepthMaterial) b.customDepthMaterial = parts[0].customDepthMaterial.userData.twin;
    b.layers.mask = parts[0].layers.mask;
    b.frustumCulled = false; b.perObjectFrustumCulled = false; b.sortObjects = false;
    root.add(b);
    for (const o of parts) o.layers.mask = 0;
    batches.push({ b, parts, inst, last: new Float64Array(parts.length * 16).fill(NaN), shown: new Int8Array(parts.length).fill(-1) });
  }

  const single = new Set(), twins = new Map();
  root.traverse(o => { if (o.isMesh && !o.isBatchedMesh && o.layers.mask) single.add(o.material); });
  for (const { b } of batches) if (single.has(b.material)) {
    if (!twins.has(b.material)) twins.set(b.material, twinOf(b.material));
    b.material = twins.get(b.material);
  }

  const cut = new Set();
  for (const { parts } of batches) for (const o of parts) if (!o.children.length) { cut.add(o); o.parent.children.splice(o.parent.children.indexOf(o), 1); }

  const m = new THREE.Matrix4(), stems = [], stemOf = new Map([[root, null]]);
  const stem = o => {
    if (stemOf.has(o)) return stemOf.get(o);
    const up = stem(o.parent), s = { o, up, seen: true, at: new THREE.Matrix4() };
    stemOf.set(o, s); stems.push(s);
    return s;
  };
  for (const B of batches) B.up = B.parts.map(o => stem(o.parent));
  return {
    batches, fused,
    seat(inside) {
      root.traverse(o => { if (o.isMesh && !o.isInstancedMesh && !Array.isArray(o.material) && !o.material.transparent && o.renderOrder <= 0) o.renderOrder = inside ? -0.1 - 0.1 * depthIn(o.material) : 0; });
    },
    sync() {
      for (const L of looks) L.sync();
      root.updateMatrixWorld(true);
      for (const s of stems) {
        const { o, up } = s;
        s.seen = o.visible && (!up || up.seen);
        if (s.seen) { if (up) s.at.multiplyMatrices(up.at, o.matrix); else s.at.copy(o.matrix); }
      }
      for (const { b, parts, inst, last, shown, up } of batches) for (let i = 0; i < parts.length; i++) {
        const o = parts[i], s = up[i], v = o.visible && (!s || s.seen) ? 1 : 0;
        if (shown[i] !== v) { shown[i] = v; b.setVisibleAt(inst[i], v === 1); }
        if (!v) continue;
        if (o.matrixAutoUpdate && cut.has(o)) o.updateMatrix();
        if (s) m.multiplyMatrices(s.at, o.matrix); else m.copy(o.matrix);
        const e = m.elements, k0 = i * 16;
        let moved = false;
        for (let k = 0; k < 16; k++) if (!(Math.abs(last[k0 + k] - e[k]) < 2e-5)) { moved = true; break; }
        if (moved) { last.set(e, k0); b.setMatrixAt(inst[i], m); }
      }
    },
    dispose() { for (const o of fused) { o.removeFromParent(); o.geometry.dispose(); } for (const { b } of batches) { b.removeFromParent(); b.dispose(); } },
  };
}
