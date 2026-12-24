import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { MAP_SIZE } from '../src/world/terrain.js';
import { buildProps } from '../src/world/props.js';
import { loadWindow } from './worldwindow.mjs';

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
const { terrain, win } = loadWindow();
const tc = terrain.createCollider(RAPIER, world);
const props = buildProps(RAPIER, world, terrain, new Map(), null, win);
const stream = props.stream;
world.step();

let rnd = 12345;
const rand = () => ((rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296);
const ray = (x, y, z) => new RAPIER.Ray({ x, y, z }, { x: 0, y: -1, z: 0 });

let max = 0, sum = 0, n = 0, worst = null;
const half = MAP_SIZE / 2 - 1;
for (let i = 0; i < 20000; i++) {
  const x = (rand() * 2 - 1) * half, z = (rand() * 2 - 1) * half;
  const h = terrain.surfaceHeight(x, z);
  const hit = world.castRay(ray(x, h + 20, z), 60, true, undefined, undefined, undefined, undefined, c => c.handle === tc.handle);
  if (!hit) { console.log('terrain: no hit at', x.toFixed(2), z.toFixed(2)); continue; }
  const d = Math.abs(h + 20 - hit.timeOfImpact - h);
  sum += d; n++;
  if (d > max) { max = d; worst = [x, z]; }
}
console.log(`terrain  ${n} rays: mean |ray - drawn| ${(sum / n * 1000).toFixed(3)} mm, max ${(max * 1000).toFixed(3)} mm at (${worst[0].toFixed(2)}, ${worst[1].toFixed(2)})`);

const hulls = [];
for (const list of stream.items) for (const it of list) {
  if (typeof it.desc === 'function') it.desc = it.desc();
  if (!it.desc?.shape.vertices) continue;
  const c = world.createCollider(it.desc); c.verts = it.desc.shape.vertices; hulls.push(c);
}
world.step();
const rockMeshes = props.rockMeshes;
for (const m of rockMeshes) m.updateMatrixWorld(true);
const rc = new THREE.Raycaster(); rc.firstHitOnly = true;
const gaps = [];
let miss = 0, below = 0;
const pick = hulls.filter((_, i) => i % Math.max(1, Math.floor(hulls.length / 300)) === 0);
for (const c of pick) {
  const t = c.translation();
  const aabb = new THREE.Box3();
  const v = c.verts;
  for (let k = 0; k < v.length; k += 3) aabb.expandByPoint(new THREE.Vector3(v[k] + t.x, v[k + 1] + t.y, v[k + 2] + t.z));
  for (let s = 0; s < 8; s++) {
    const x = THREE.MathUtils.lerp(aabb.min.x, aabb.max.x, 0.2 + 0.6 * rand());
    const z = THREE.MathUtils.lerp(aabb.min.z, aabb.max.z, 0.2 + 0.6 * rand());
    const top = aabb.max.y + 1;
    const hit = world.castRay(ray(x, top, z), 30, true, undefined, undefined, undefined, undefined, cc => cc.handle === c.handle);
    rc.set(new THREE.Vector3(x, top, z), new THREE.Vector3(0, -1, 0));
    const mh = rc.intersectObjects(rockMeshes, false)[0];
    if (!hit || !mh) { miss++; continue; }
    const g = (top - hit.timeOfImpact) - mh.point.y;
    if (g < -1e-3) below++;
    gaps.push(g);
  }
}
gaps.sort((a, b) => a - b);
const q = p => gaps[Math.min(gaps.length - 1, Math.floor(p * gaps.length))] * 1000;
console.log(`boulders ${pick.length} of ${hulls.length} rocks, ${gaps.length} rays (${miss} missed one of the two): hull above mesh median ${q(0.5).toFixed(1)} mm, 90% ${q(0.9).toFixed(1)} mm, 99% ${q(0.99).toFixed(1)} mm, max ${q(1).toFixed(1)} mm; ${below} rays with the hull below the mesh`);
