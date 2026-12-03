import * as THREE from 'three';
import { GI_TRACED } from './gi.js';
import { REFLECT } from './reflect.js';

// The truck's own reflections: a cube of the world round it, drawn a face at a time from the middle of the truck
// and filtered for every roughness (three's PMREM) once all six faces are new. Its paint, glass, chrome and plastics
// mirror the trees beside it, the track behind it, the sky over it, instead of the sky probe, which knows only the sky
// and the land's skyline (paint looked like plastic in a wood, glass reflected open sky under the canopy).
// The face is drawn without the grass, the plants, the stones, the dust, the rain and the life (they cost the most and
// are a blur of colour in a reflection anyway), without the truck (its layer), with the shadow maps and the traced
// light's per-pixel part left as the frame has them (the indirect light is the estimate there). Parked, nothing is
// redrawn: the cube is only renewed while the truck moves, the light changes, or after a jump.
// Its materials take the cube as their envMap and the define ENV_LOCAL (render/gi.js: no dimming of the reflection by
// the open sky's share, the cube has the canopy in it; vehicle/model/materials.js: no boost of the dim sky probe).

export class CarEnv {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.enabled = false;
    this.size = 0;
    this.every = 1;           // frames between two faces while the truck moves
    this.tick = 0;
    this.due = 0;             // faces still to draw since the truck last moved or the light last changed
    this.cube = null; this.cam = null; this.pmrem = null; this.envRT = null;
    this.face = 0;            // the next face to draw
    this.fresh = 0;           // faces drawn since the last filter
    this.ready = false;       // false: all six faces at the next update (the first frame, a jump)
    this.focus = null;        // the truck's root
    this.center = new THREE.Vector3();   // the middle of its box, in the root's frame
    this.hide = [];           // what is left out of the cube (grass, plants, stones, ...)
    this.onFace = null;       // (camera) => void, before a face is drawn (the land selects its patches for that camera)
    this.onDone = null;       // () => void, after the faces (the land selects the view camera's patches again)
    this.sunDisc = null;      // the sky dome's sun disc (world/sky.js uSunDisc): dark in the cube (the sun's own shine
                              // on the paint is the direct light's; in the cube its disc lit every rough part as a lamp)
    this.materials = [];      // the truck's materials that mirror the cube
    this.lastPos = new THREE.Vector3(1e9, 0, 0);
    this.lightKey = '';       // the light the cube was drawn under (the hour, the weather): a change redraws it
    this.pos = new THREE.Vector3();
  }

  // the truck: its root, the middle of its box in the root's frame, and its materials that mirror (not the cabin's)
  setCar(root, center) {
    this.focus = root;
    this.center.copy(center);
    const mats = new Set();
    root.traverse(o => {
      for (const m of [].concat(o.material || [])) if (m && m.isMeshStandardMaterial && !m.userData.cabin) mats.add(m);
    });
    this.materials = [...mats];
    if (this.enabled) this.apply(true);
  }

  // level (render/quality.js REFLECT_LEVELS): { size: texels a face, every: frames between faces } or null (off)
  configure(level) {
    const on = !!level;
    if (on && level.size !== this.size) {
      this.dispose();
      this.size = level.size;
      this.cube = new THREE.WebGLCubeRenderTarget(this.size, { type: THREE.HalfFloatType, generateMipmaps: false, depthBuffer: true });
      this.cam = new THREE.CubeCamera(0.3, 2500, this.cube);
      this.cam.coordinateSystem = this.renderer.coordinateSystem;
      this.cam.updateCoordinateSystem();
      this.renderer.initRenderTarget(this.cube);
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envRT = this.pmrem.fromCubemap(this.cube.texture);   // (allocates the filter's own targets too)
      this.ready = false;
      if (this.enabled) this.apply(true);
    }
    if (on) this.every = Math.max(1, level.every | 0);
    if (on !== this.enabled) { this.enabled = on; this.apply(on); this.ready = false; }
  }

  // the materials take the cube (or go back to the sky probe)
  apply(on) {
    for (const m of this.materials) {
      const was = 'ENV_LOCAL' in m.defines;
      m.envMap = on ? this.envRT.texture : null;
      m.envMapIntensity = 1;
      if (on) m.defines.ENV_LOCAL = ''; else delete m.defines.ENV_LOCAL;
      if (was !== on || on) m.needsUpdate = true;
    }
  }

  // a jump (teleport, another camera): every face at the next update
  cut() { this.ready = false; }

  // before the frame is drawn
  update(lightKey) {
    if (!this.enabled || !this.focus) return;
    const root = this.focus;
    root.updateWorldMatrix(true, false);
    this.pos.copy(this.center).applyMatrix4(root.matrixWorld);
    // standing still under the same light: the cube is up to date once every face has been drawn since
    if (this.pos.distanceToSquared(this.lastPos) > 1e-4 || lightKey !== this.lightKey) {
      this.due = 6; this.lastPos.copy(this.pos); this.lightKey = lightKey;
    }
    if (this.ready && (this.due <= 0 || ++this.tick % this.every !== 0)) return;
    const n = this.ready ? 1 : 6;
    const r = this.renderer, sm = r.shadowMap;
    const prevRT = r.getRenderTarget(), prevFace = r.getActiveCubeFace(), prevMip = r.getActiveMipmapLevel();
    const autoClear = r.autoClear, smAuto = sm.autoUpdate, smNeeds = sm.needsUpdate;
    const giX = GI_TRACED.giAtlas.value.x, reflX = REFLECT.reflInfo.value.x;
    const shown = this.hide.map(o => o.visible);
    for (const o of this.hide) o.visible = false;
    const disc = this.sunDisc && _disc.copy(this.sunDisc.value);
    if (disc) this.sunDisc.value.set(0, 0, 0);
    r.autoClear = true; sm.autoUpdate = false; sm.needsUpdate = false;
    // (the traced light's atlas and the reflections' copy are the main camera's screen: not for this one)
    // (the traced light read where each point was on last frame's screen: the estimate lit a wood half again too bright)
    GI_TRACED.giAtlas.value.x = giX > 0.5 ? 2 : 0; REFLECT.reflInfo.value.x = 0;
    this.cam.position.copy(this.pos);
    this.cam.updateMatrixWorld(true);
    const cams = this.cam.children;
    try {
      for (let i = 0; i < n; i++) {
        r.setRenderTarget(this.cube, this.face);
        this.onFace?.(cams[this.face]);
        r.render(this.scene, cams[this.face]);
        this.face = (this.face + 1) % 6;
        this.fresh++; this.due--;
      }
      // (all six new, or the last ones since the truck stopped)
      if (this.fresh >= 6 || (this.due <= 0 && this.fresh > 0)) {
        this.fresh = 0;
        this.pmrem.fromCubemap(this.cube.texture, this.envRT);
        this.ready = true;
      }
    } finally {
      for (let i = 0; i < this.hide.length; i++) this.hide[i].visible = shown[i];
      if (disc) this.sunDisc.value.copy(disc);
      this.onDone?.();
      GI_TRACED.giAtlas.value.x = giX; REFLECT.reflInfo.value.x = reflX;
      r.autoClear = autoClear; sm.autoUpdate = smAuto; sm.needsUpdate = smNeeds;
      r.setRenderTarget(prevRT, prevFace, prevMip);
    }
  }

  dispose() {
    this.cube?.dispose(); this.envRT?.dispose(); this.pmrem?.dispose();
    this.cube = this.cam = this.pmrem = this.envRT = null;
  }
}
const _disc = new THREE.Vector3();
