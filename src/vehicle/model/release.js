import * as THREE from 'three';

function gather(root, batch, props) {
  const geos = new Set(), mats = new Set(), texs = new Set();
  const add = o => { if (o.geometry) geos.add(o.geometry); for (const m of [].concat(o.material || [], o.customDepthMaterial || [])) mats.add(m); };
  root.traverse(add);
  for (const { parts } of batch?.batches || []) parts.forEach(add);
  const tex = v => { if (v?.isTexture) texs.add(v); else if (Array.isArray(v)) v.forEach(tex); };
  for (const m of mats) { Object.values(m).forEach(tex); for (const u of Object.values(props.get(m).uniforms || m.uniforms || {})) tex(u?.value); }
  return { geos, texs };
}

export function releaseModel(renderer, scene, model) {
  const props = renderer.properties, own = gather(model.root, model.batch, props);
  model.root.removeFromParent();
  const rest = gather(scene, null, props);
  model.batch?.dispose();
  for (const g of own.geos) if (!rest.geos.has(g)) g.dispose();
  for (const t of own.texs) if (!rest.texs.has(t) && !t.isRenderTargetTexture && !(t instanceof THREE.DepthTexture)) t.dispose();
}
