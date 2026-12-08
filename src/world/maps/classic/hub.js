import * as THREE from 'three';
import { HUB } from './terrain.js';

const GATES = [
  { x: 26, z: 22, color: 0xd8442a },
  { x: 0, z: -8, color: 0x8a8f96 },
  { x: -26, z: 22, color: 0x3f8a3a },
  { x: 0, z: 48, color: 0x8a5a2b },
];

export function buildHub(terrain) {
  const group = new THREE.Group();
  group.name = 'hub';
  const postMat = new THREE.MeshStandardMaterial({ color: 0xd8d0c0, roughness: 0.7 });
  const mastY = terrain.heightAt(HUB.x, HUB.z);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 12, 10), postMat);
  mast.position.set(HUB.x, mastY + 6, HUB.z);
  mast.castShadow = true;
  group.add(mast);
  for (const g of GATES) {
    const flagMat = new THREE.MeshStandardMaterial({ color: g.color, roughness: 0.8, side: THREE.DoubleSide });
    const dx = g.x - HUB.x, dz = g.z - HUB.z, l = Math.hypot(dx, dz), sx = -dz / l, sz = dx / l;
    for (const s of [-1, 1]) {
      const x = g.x + sx * 5 * s, z = g.z + sz * 5 * s, y = terrain.heightAt(x, z);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4, 8), postMat);
      p.position.set(x, y + 2, z);
      p.castShadow = true;
      group.add(p);
      const f = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.9), flagMat);
      f.position.set(x + sx * 0.7 * s, y + 3.5, z + sz * 0.7 * s);
      f.rotation.y = Math.atan2(sx, sz) + Math.PI / 2;
      f.castShadow = true;
      group.add(f);
    }
  }
  return group;
}
