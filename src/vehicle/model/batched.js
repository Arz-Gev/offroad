import * as THREE from 'three';

const sigOf = geo => Object.keys(geo.attributes).sort().map(k => {
  const a = geo.attributes[k];
  return k + a.itemSize + (a.normalized ? 'n' : '') + a.array.constructor.name;
}).join(',') + (geo.index ? '|i' : '');

const _i = new THREE.Matrix4(), _w = new THREE.Matrix4(), ONE = new THREE.Matrix4().elements;
function fixed(o, root) {
  _w.multiplyMatrices(_i.copy(root.matrixWorld).invert(), o.matrixWorld);
  return !o.userData.moves && _w.elements.every((x, i) => Math.abs(x - ONE[i]) < 1e-6);
}

export function twinOf(m, own = {}) {
  const t = Object.create(m, { _listeners: { value: undefined, writable: true } });
  for (const k in own) Object.defineProperty(t, k, { value: own[k], writable: true, enumerable: true });
  m.addEventListener('dispose', () => t.dispatchEvent({ type: 'dispose' }));
  return t;
}

export function batchByMaterial(root) {
  root.updateMatrixWorld(true);
  const groups = new Map();
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isBatchedMesh || o.isSkinnedMesh || o.userData.dynamic) return;
    const m = o.material, geo = o.geometry;
    if (Array.isArray(m) || m.transparent || (o.customDepthMaterial && !o.userData.flex) || o.customDistanceMaterial) return;
    if (Object.keys(geo.morphAttributes).length || geo.drawRange.start !== 0 || geo.drawRange.count !== Infinity) return;
    if (Object.values(geo.attributes).some(a => a.isInterleavedBufferAttribute)) return;
    const key = `${m.uuid}|${o.castShadow}${o.receiveShadow}|${o.layers.mask}|${sigOf(geo)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  });

  const batches = [];
  for (const parts of groups.values()) {
    if (parts.length < 2 && !parts[0].material.userData.bodyDirt && !(parts[0].userData.flex && !fixed(parts[0], root))) continue;
    const geos = [...new Set(parts.map(o => o.geometry))];
    let vertices = 0, indices = 0;
    for (const g of geos) { vertices += g.attributes.position.count; indices += g.index ? g.index.count : 0; }
    const b = new THREE.BatchedMesh(parts.length, vertices, indices, parts[0].material);
    const ids = new Map(geos.map(g => [g, b.addGeometry(g)]));
    const inst = parts.map(o => b.addInstance(ids.get(o.geometry)));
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

  const m = new THREE.Matrix4();
  const visible = o => { for (let c = o; c && c !== root; c = c.parent) if (!c.visible) return false; return true; };
  return {
    batches,
    sync() {
      root.updateMatrixWorld(true);
      for (const { b, parts, inst, last, shown } of batches) for (let i = 0; i < parts.length; i++) {
        const o = parts[i], v = visible(o) ? 1 : 0;
        if (shown[i] !== v) { shown[i] = v; b.setVisibleAt(inst[i], v === 1); }
        if (!v) continue;
        if (o.matrixAutoUpdate && cut.has(o)) o.updateMatrix();
        m.copy(o.matrix);
        for (let c = o.parent; c && c !== root; c = c.parent) m.premultiply(c.matrix);
        const e = m.elements, k0 = i * 16;
        let moved = false;
        for (let k = 0; k < 16; k++) if (!(Math.abs(last[k0 + k] - e[k]) < 2e-5)) { moved = true; break; }
        if (moved) { last.set(e, k0); b.setMatrixAt(inst[i], m); }
      }
    },
    dispose() { for (const { b } of batches) { b.removeFromParent(); b.dispose(); } },
  };
}
