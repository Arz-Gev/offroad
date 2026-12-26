import * as THREE from 'three';
import { GI_TRACED } from './gi.js';
import { REFLECT } from './reflect.js';

export const LOCAL_ENV = { tLocal: { value: null }, uLocal: { value: new THREE.Vector4() } };

export class CarEnv {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.enabled = false;
    this.size = 0;
    this.every = 1;
    this.tick = 0;
    this.due = 0;
    this.cube = null; this.cam = null; this.pmrem = null; this.envRT = null;
    this.spare = null;
    this.face = 0;
    this.fresh = 0;
    this.ready = false;
    this.focus = null;
    this.center = new THREE.Vector3();
    this.hide = [];
    this.onFace = null;
    this.onDone = null;
    this.sunDisc = null;
    this.deep = null;
    this.materials = [];
    this.lastPos = new THREE.Vector3(1e9, 0, 0);
    this.lightKey = '';
    this.pos = new THREE.Vector3();
    this.mirrors = null;
    this.turn = 0;
  }

  setCar(root, center) {
    this.focus = root;
    this.center.copy(center);
  }

  also(root, on = true) {
    const mats = new Set();
    root.traverse(o => {
      for (const m of [].concat(o.material || [])) if (m && m.isMeshStandardMaterial) mats.add(m);
    });
    this.materials = this.materials.filter(m => !mats.has(m));
    if (!on) return;
    this.materials.push(...mats);
    if (this.enabled) this.apply(true, [...mats]);
  }

  setMirrors(m) { this.mirrors?.configure(0); this.mirrors = m; m?.configure(this.mirrorPx || 0); }

  look(level) {
    const on = !!level;
    if (on === this.enabled && (!on || level.size === this.size)) return null;
    const kit = !on ? null : level.size === this.size ? this : this.makeKit(level.size), map = on ? kit.envRT.texture : null, P = kit?.pmrem;
    const old = this.materials.map(m => [m.envMap, m.defines]), next = this.materials.map(m => {
      const d = { ...m.defines };
      if (on) d.ENV_LOCAL = ''; else delete d.ENV_LOCAL;
      return [map, d];
    });
    const turn = list => this.materials.forEach((m, i) => { [m.envMap, m.defines] = list[i]; });
    return { enter: () => turn(next), leave: () => turn(old), passes: this.passes(P) };
  }

  passes(P = this.pmrem) { return P ? [P._cubemapMaterial, P._ggxMaterial, P._blurMaterial].filter(Boolean).map(m => [m, false]) : []; }

  makeKit(size) {
    if (this.spare?.size === size) return this.spare;
    this.spare?.drop();
    const cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false, depthBuffer: true }), cam = new THREE.CubeCamera(0.3, 2500, cube), pmrem = new THREE.PMREMGenerator(this.renderer);
    cam.coordinateSystem = this.renderer.coordinateSystem;
    cam.updateCoordinateSystem();
    this.renderer.initRenderTarget(cube);
    pmrem.compileCubemapShader();
    pmrem._setSize(size);
    const envRT = pmrem._allocateTargets();
    this.renderer.initRenderTarget(envRT);
    return this.spare = { size, cube, cam, pmrem, envRT, drop() { cube.dispose(); envRT.dispose(); pmrem.dispose(); } };
  }

  configure(level) {
    const on = !!level;
    this.mirrorPx = on ? level.mirrors || 0 : 0;
    this.mirrors?.configure(this.mirrorPx);
    if (on && level.size !== this.size) {
      const kit = this.makeKit(level.size), { size, cube, cam, pmrem, envRT } = this;
      this.spare = cube && { size, cube, cam, pmrem, envRT, drop() { cube.dispose(); envRT.dispose(); pmrem.dispose(); } };
      LOCAL_ENV.tLocal.value = null; LOCAL_ENV.uLocal.value.w = 0;
      Object.assign(this, { size: kit.size, cube: kit.cube, cam: kit.cam, pmrem: kit.pmrem, envRT: kit.envRT });
      this.ready = false;
      if (this.enabled) this.apply(true);
    }
    if (on) this.every = Math.max(1, level.every | 0);
    if (on !== this.enabled) { this.enabled = on; this.apply(on); this.ready = false; }
  }

  apply(on, list = this.materials) {
    for (const m of list) {
      const was = 'ENV_LOCAL' in m.defines;
      m.envMap = on ? this.envRT.texture : null;
      m.envMapIntensity = 1;
      if (on) m.defines.ENV_LOCAL = ''; else delete m.defines.ENV_LOCAL;
      if (was !== on || on) m.needsUpdate = true;
    }
  }

  cut() { this.ready = false; LOCAL_ENV.uLocal.value.w = 0; }

  update(lightKey, view = null) {
    LOCAL_ENV.uLocal.value.w = 0;
    if (!this.enabled || !this.focus || (this.sun?.castShadow && !this.sun.shadow.map)) return;
    const root = this.focus;
    root.updateWorldMatrix(true, false);
    this.pos.copy(this.center).applyMatrix4(root.matrixWorld);
    LOCAL_ENV.uLocal.value.set(this.pos.x, this.pos.y, this.pos.z, this.ready ? 1 : 0);
    LOCAL_ENV.tLocal.value = this.cube.texture;
    if (this.pos.distanceToSquared(this.lastPos) > 1e-4 || lightKey !== this.lightKey) {
      this.due = 6; this.lastPos.copy(this.pos); this.lightKey = lightKey;
    }
    if (view && this.ready && (++this.turn & 1)) {
      const g = this.mirrors?.next(view);
      if (g) return this.capture(() => {
        const cam = this.mirrors.aim(g, view);
        this.mirrors.hide(true);
        this.renderer.setRenderTarget(g.rt);
        this.onFace?.(cam, 0.55);
        this.renderer.render(this.scene, cam);
        this.mirrors.done(g);
      }, () => this.mirrors.hide(false));
    }
    if (this.ready && (this.due <= 0 || ++this.tick % this.every !== 0)) return;
    const n = this.ready ? 1 : 6;
    this.capture(() => {
      const r = this.renderer, cams = this.cam.children;
      this.cam.position.copy(this.pos);
      this.cam.updateMatrixWorld(true);
      for (let i = 0; i < n; i++) {
        r.setRenderTarget(this.cube, this.face);
        this.onFace?.(cams[this.face], 0.3);
        r.render(this.scene, cams[this.face]);
        this.face = (this.face + 1) % 6;
        this.fresh++; this.due--;
      }
      if (this.fresh >= 6 || (this.due <= 0 && this.fresh > 0)) {
        this.fresh = 0;
        this.pmrem.fromCubemap(this.cube.texture, this.envRT);
        this.ready = true;
      }
    });
  }

  capture(draw, after) {
    const r = this.renderer, sm = r.shadowMap;
    const prevRT = r.getRenderTarget(), prevFace = r.getActiveCubeFace(), prevMip = r.getActiveMipmapLevel();
    const autoClear = r.autoClear, smAuto = sm.autoUpdate, smNeeds = sm.needsUpdate;
    const giX = GI_TRACED.giAtlas.value.x, reflX = REFLECT.reflInfo.value.x;
    const shown = this.hide.map(o => o.visible);
    for (const o of this.hide) o.visible = false;
    const disc = this.sunDisc && _disc.copy(this.sunDisc.value);
    if (disc) this.sunDisc.value.set(0, 0, 0);
    if (this.deep) this.deep.value = 1;
    r.autoClear = true; sm.autoUpdate = false; sm.needsUpdate = false;
    GI_TRACED.giAtlas.value.x = giX > 0.5 ? 2 : 0; REFLECT.reflInfo.value.x = 0;
    const near = LOCAL_ENV.uLocal.value.w;
    LOCAL_ENV.tLocal.value = null; LOCAL_ENV.uLocal.value.w = 0;
    try { draw(); } finally {
      after?.();
      for (let i = 0; i < this.hide.length; i++) this.hide[i].visible = shown[i];
      if (disc) this.sunDisc.value.copy(disc);
      if (this.deep) this.deep.value = 0;
      this.onDone?.();
      GI_TRACED.giAtlas.value.x = giX; REFLECT.reflInfo.value.x = reflX;
      LOCAL_ENV.tLocal.value = this.cube.texture; LOCAL_ENV.uLocal.value.w = near;
      r.autoClear = autoClear; sm.autoUpdate = smAuto; sm.needsUpdate = smNeeds;
      r.setRenderTarget(prevRT, prevFace, prevMip);
    }
  }

  dispose() {
    LOCAL_ENV.tLocal.value = null; LOCAL_ENV.uLocal.value.w = 0;
    this.cube?.dispose(); this.envRT?.dispose(); this.pmrem?.dispose(); this.spare?.drop();
    this.spare = this.cube = this.cam = this.pmrem = this.envRT = null;
  }
}
const _disc = new THREE.Vector3();
