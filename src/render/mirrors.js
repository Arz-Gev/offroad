import * as THREE from 'three';
import { CAR_LAYER } from './cascadeShadow.js';

const _c = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _e = new THREE.Vector3(), _p = new THREE.Vector3();
const _m = new THREE.Matrix4();

export class Mirrors {
  constructor(glasses, own) {
    this.list = glasses.map(mesh => ({ mesh, w: mesh.userData.mirror.w, h: mesh.userData.mirror.h, k: mesh.userData.mirror.wide || 1, turn: mesh.userData.mirror.turn || 1, rt: null, mat: null, plain: mesh.material, wait: 0, drawn: false }));
    this.cam = new THREE.PerspectiveCamera();
    this.cam.matrixAutoUpdate = false;
    this.cam.layers.enable(CAR_LAYER);
    this.on = false;
    for (const g of this.list) {
      g.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true });
      g.mat = new THREE.MeshBasicMaterial({ map: g.rt.texture, color: 0xcfd6d8, toneMapped: false, fog: false });
      g.mat.defines = { GI_STICKY: '' }; g.mat.giOwn = own;
    }
  }

  configure(width) {
    const on = !!width;
    if (on === this.on) return;
    this.on = on;
    for (const g of this.list) {
      if (on) {
        const px = Math.round(width * Math.sqrt(g.w / 0.24)), py = Math.max(16, Math.round(px * g.h / g.w));
        const k = Math.min(1, 640 / Math.max(px, py));
        g.rt.setSize(Math.round(px * k), Math.round(py * k));
      } else { g.rt.dispose(); g.drawn = false; g.mesh.material = g.plain; }
    }
  }

  next(camera) {
    if (!this.on) return null;
    let best = null;
    for (const g of this.list) {
      g.mesh.updateWorldMatrix(true, false);
      _p.setFromMatrixPosition(g.mesh.matrixWorld);
      _n.setFromMatrixColumn(g.mesh.matrixWorld, 2).normalize();
      const seen = _n.dot(_e.subVectors(camera.position, _p)) > 0.02;
      _p.project(camera);
      if (!seen || _p.z > 1 || Math.abs(_p.x) > 1.25 || Math.abs(_p.y) > 1.35) { g.wait = 0; continue; }
      g.wait += g.turn;
      if (!best || g.wait > best.wait) best = g;
    }
    if (best) best.wait = 0;
    return best;
  }

  aim(g, camera) {
    const M = g.mesh.matrixWorld, cam = this.cam;
    _c.setFromMatrixPosition(M);
    _r.setFromMatrixColumn(M, 0).normalize(); _u.setFromMatrixColumn(M, 1).normalize(); _n.setFromMatrixColumn(M, 2).normalize();
    _e.copy(camera.position).sub(_c);
    _e.addScaledVector(_n, -2 * _e.dot(_n)).multiplyScalar(g.k);
    const d = Math.max(-_e.dot(_n), 0.05), sx = _e.dot(_r), sy = -_e.dot(_u), hw = g.w / 2, hh = g.h / 2, far = 2500;
    _r.negate();
    _m.makeBasis(_r, _u, _n.negate()).setPosition(_e.add(_c));
    cam.matrix.copy(_m); cam.matrixWorld.copy(_m); cam.matrixWorldInverse.copy(_m).invert();
    cam.position.copy(_e);
    cam.near = d; cam.far = far; cam.fov = 2 * Math.atan(hh / d) * 180 / Math.PI; cam.aspect = g.w / g.h;
    cam.projectionMatrix.makePerspective(sx - hw, sx + hw, sy + hh, sy - hh, d, far, cam.coordinateSystem);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    return cam;
  }

  spares() { return this.list.slice(0, 1).map(g => Object.create(g.mesh, { material: { value: g.mat } })); }

  hide(on) { for (const g of this.list) g.mesh.visible = !on; }

  done(g) { if (!g.drawn) { g.drawn = true; g.mesh.material = g.mat; } }
}
