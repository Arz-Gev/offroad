import * as THREE from 'three';
import { slices } from '../world/slices.js';

export class Uploader {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.overrideMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });
    this.eye = new THREE.OrthographicCamera();
    this.eye.layers.enableAll();
    this.target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  }

  send(o) {
    const { renderer: r, scene } = this, sm = r.shadowMap, auto = sm.autoUpdate, need = sm.needsUpdate, was = r.getRenderTarget();
    const props = { visible: { value: true }, frustumCulled: { value: false }, children: { value: [] }, matrixWorldAutoUpdate: { value: false } };
    if (o.isInstancedMesh && !(o.count > 0)) props.count = { value: 1, writable: true };
    sm.autoUpdate = sm.needsUpdate = false;
    scene.children.push(Object.create(o, props));
    r.setRenderTarget(this.target);
    try { r.render(scene, this.eye); } finally {
      scene.children.length = 0;
      sm.autoUpdate = auto; sm.needsUpdate = need;
      r.setRenderTarget(was);
    }
  }

  step(list) {
    const self = this;
    return slices(function* () { for (const o of list()) { self.send(o); yield; } }, 1.5);
  }
}
