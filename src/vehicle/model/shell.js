import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { deinterleaveGeometry } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { shared, dirtOnModel } from './materials.js';

const _m = new THREE.Matrix4();

export async function loadShell({ url, cabin = null, gain = null, coat = null }) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(import.meta.env.BASE_URL + url);
  const shell = gltf.scene;
  shell.name = 'shell';
  const done = new Map();
  shell.traverse(o => {
    if (!o.isMesh) return;
    if (Object.values(o.geometry.attributes).some(a => a.isInterleavedBufferAttribute)) deinterleaveGeometry(o.geometry);
    if (done.has(o.material)) o.material = done.get(o.material);
    o.castShadow = true;
    o.receiveShadow = true;
    const m = o.material;
    if (m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = Math.min(m.opacity, 0.35); }
    if (m.transparent) { o.castShadow = false; m.depthWrite = false; }
    else if (!m.userData.realBlack) {
      const mat = coat?.[m.name] ? coated(m, coat[m.name]) : m;
      if (gain?.[m.name]) mat.color.multiply(new THREE.Color(...gain[m.name]));
      realBlack(mat, cabin);
      done.set(m, mat);
      o.material = mat;
    }
  });
  shell.updateMatrixWorld(true);
  return shell;
}

const BLACK = 0.05;
const BAKED_AO = 0.5;
const REAL_BLACK = `#include <metalnessmap_fragment>
{
  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  metalnessFactor *= smoothstep(0.08, 0.25, lum);
  diffuseColor.rgb = sqrt(diffuseColor.rgb * diffuseColor.rgb + ${(BLACK * BLACK).toFixed(6)});
}`;
const CABIN_BEGIN = `#ifdef GI_PARS
giCabin = uInside * (1.0 - smoothstep(0.9, 1.5, length(vViewPosition)));
#endif
#include <lights_fragment_begin>`;
const CABIN_MAPS = `#include <lights_fragment_maps>
#ifdef GI_PARS
iblIrradiance = mix(iblIrradiance, vec3(dot(iblIrradiance, vec3(0.2126, 0.7152, 0.0722))), 0.7 * giCabin) * (1.0 + 2.2 * giCabin);
radiance *= 1.0 + 0.6 * giCabin;
#endif`;
function coated(m, props) {
  const c = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(c, m);
  c.defines = { STANDARD: '', PHYSICAL: '' };
  c.name = m.name;
  c.setValues({ clearcoat: 1, clearcoatRoughness: 0.04, ...props });
  return c;
}
function realBlack(m, cabin) {
  if (!m.isMeshStandardMaterial) return;
  if (m.aoMap) m.aoMapIntensity = BAKED_AO;
  const plain = sh => {
    sh.uniforms.uInside = shared.uInside;
    sh.fragmentShader = '#define GI_CABIN\n' + sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uInside;')
      .replace('#include <metalnessmap_fragment>', REAL_BLACK)
      .replace('#include <lights_fragment_begin>', CABIN_BEGIN).replace('#include <lights_fragment_maps>', CABIN_MAPS);
  };
  m.onBeforeCompile = sh => { plain(sh); dirtOnModel(sh, { cabin }); };
  m.customProgramCacheKey = () => 'real-black-v6' + (cabin || '');
  m.userData.realBlack = plain;
  m.userData.bodyDirt = true;
}

const flats = new Map();
export function flatDirt(m, flat) {
  const plain = m.userData.realBlack;
  if (!plain) return m;
  const key = m.uuid + flat;
  if (!flats.has(key)) {
    const c = m.clone();
    c.onBeforeCompile = sh => { plain(sh); dirtOnModel(sh, { flat }); };
    c.customProgramCacheKey = () => 'real-black-flat-v1' + flat;
    c.userData = { bodyDirt: true };
    flats.set(key, c);
  }
  return flats.get(key);
}

export function take(node, group, at, flat = null) {
  const meshes = [];
  node.updateMatrixWorld(true);
  _m.makeTranslation(-at.x, -at.y, -at.z);
  node.traverse(o => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    const m = new THREE.Mesh(o.geometry, flat ? flatDirt(o.material, flat) : o.material);
    m.matrixAutoUpdate = false;
    m.matrix.multiplyMatrices(_m, o.matrixWorld);
    m.castShadow = true; m.receiveShadow = true; m.name = o.name;
    group.add(m);
  }
  node.removeFromParent();
  return meshes.length;
}

export function placeShell(shell, P, ride, raise = 0) {
  const nA = P.axles.length, f = ride[0].hubY, r = ride[nA - 1].hubY;
  const hubY = ride.reduce((s, x) => s + x.hubY, 0) / nA;
  shell.position.y = hubY + raise;
  shell.rotation.x = Math.asin((f - r) / (P.axles[nA - 1].z - P.axles[0].z));
  return hubY;
}
