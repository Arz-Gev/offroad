import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { deinterleaveGeometry } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { dirtOnModel } from './materials.js';
import { CABIN_PARS } from './cabin.js';
import { MUCK, MUCK_NORMAL, OUTWARD } from './muckLook.js';
import { TK_FRAGMENT_PARS, tkVertex } from './surface.js';

const _m = new THREE.Matrix4();

export async function loadShell({ url, cabin = null, gain = null, coat = null }, room, muck) {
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
    if (m.transparent) { o.castShadow = false; m.depthWrite = false; if (m.isMeshStandardMaterial && !m.userData.muddy) muddyPane(m, muck); }
    else if (!m.userData.realBlack) {
      const mat = coat?.[m.name] ? coated(m, coat[m.name]) : m;
      if (gain?.[m.name]) mat.color.multiply(new THREE.Color(...gain[m.name]));
      realBlack(mat, cabin, room, muck);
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
function coated(m, props) {
  const c = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(c, m);
  c.defines = { STANDARD: '', PHYSICAL: '' };
  c.name = m.name;
  c.setValues({ clearcoat: 1, clearcoatRoughness: 0.04, ...props });
  return c;
}
const same = (a, b) => !!a && !!b && a.source === b.source && a.channel === b.channel && a.offset.equals(b.offset) && a.repeat.equals(b.repeat) && a.rotation === b.rotation;
function packed(m) {
  const metal = same(m.metalnessMap, m.roughnessMap), ao = same(m.aoMap, m.roughnessMap);
  return { key: (metal ? 'm' : '') + (ao ? 'a' : ''), patch(sh) {
    if (metal) sh.fragmentShader = sh.fragmentShader.replace('#include <metalnessmap_fragment>', THREE.ShaderChunk.metalnessmap_fragment.replace('texture2D( metalnessMap, vMetalnessMapUv )', 'texelRoughness'));
    if (ao) sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', THREE.ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv )', 'texelRoughness'));
  } };
}
function realBlack(m, cabin, room, muck) {
  if (!m.isMeshStandardMaterial) return;
  if (m.aoMap) m.aoMapIntensity = BAKED_AO;
  const orm = packed(m);
  const plain = sh => {
    Object.assign(sh.uniforms, room.uniforms);
    sh.fragmentShader = '#define GI_CABIN\n' + sh.fragmentShader.replace('#include <common>', '#include <common>\n' + CABIN_PARS).replace('#include <metalnessmap_fragment>', REAL_BLACK);
    orm.patch(sh);
  };
  m.onBeforeCompile = sh => { plain(sh); dirtOnModel(sh, muck, { cabin }); };
  m.customProgramCacheKey = () => 'real-black-v9' + orm.key + (cabin || '');
  m.userData.realBlack = plain; m.userData.muck = muck; m.userData.orm = orm.key;
  m.userData.bodyDirt = true;
}

function muddyPane(m, muck) {
  m.userData.muddy = true;
  m.onBeforeCompile = sh => {
    tkVertex(sh, muck);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${TK_FRAGMENT_PARS}${MUCK}`)
      .replace('#include <normal_fragment_begin>', `{
  vec3 tone;
  float rough;
  tkInit(vTkPos, vTkNrm);
  tkDirt(vMkPos, ${OUTWARD}, clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.3, 1.0), 1.0, 1.0, tone, rough);
  tkCover = max(tkFilm * 0.8, tkMud * 0.97);
  diffuseColor = mix(diffuseColor, vec4(tone, 1.0), tkCover);
  roughnessFactor = mix(roughnessFactor, rough, tkCover);
  metalnessFactor *= 1.0 - tkCover;
}
#include <normal_fragment_begin>`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + MUCK_NORMAL);
  };
  m.customProgramCacheKey = () => 'muddy-pane-v1';
}

const flats = new Map();
export function flatDirt(m, flat) {
  const { realBlack: plain, muck } = m.userData;
  if (!plain) return m;
  const key = m.uuid + flat;
  if (!flats.has(key)) {
    const c = m.clone();
    c.onBeforeCompile = sh => { plain(sh); dirtOnModel(sh, muck, { flat }); };
    c.customProgramCacheKey = () => 'real-black-flat-v4' + m.userData.orm + flat;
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
