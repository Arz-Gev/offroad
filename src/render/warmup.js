import * as THREE from 'three';
import { NO_SHADOW_MAP } from './cascadeShadow.js';

const wait = ms => new Promise(r => setTimeout(r, ms));
const FLIP = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
const one = o => ({ traverse: f => f(o), traverseVisible() {} });
const NONE = { parts: [], passes: [] };
export const BLANK = { texture: NO_SHADOW_MAP, depthTexture: NO_SHADOW_MAP };

export function draft({ renderer, scene, camera, target, probe }, meshes, lamps) {
  const prev = renderer.getRenderTarget(), stage = new THREE.Scene();
  scene.traverseVisible(o => { if (o.isLight) stage.children.push(o); });
  stage.children.push(...lamps);
  stage.matrixWorldAutoUpdate = false; stage.fog = scene.fog;
  stage.environment = scene.environment || { isTexture: true, mapping: THREE.CubeUVReflectionMapping, image: { height: 4 * probe } };
  renderer.setRenderTarget(target);
  for (const o of meshes) renderer.compile(one(o), camera, stage);
  renderer.setRenderTarget(prev);
  return () => { for (const o of meshes) { o.material.dispose(); o.geometry.dispose(); } };
}

export class Warmup {
  constructor({ renderer, scene, camera, pipeline, lamps, extra = [], spares = () => [] }) {
    Object.assign(this, { renderer, scene, camera, pipeline, lamps, extra, spares });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).deleteAttribute('normal'));
    this.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.eye = new THREE.PerspectiveCamera(60, 1, 0.1, 6000);
    this.eye.layers.enableAll();
    this.job = null;
    this.has = [false, false];
    this.later = null;
    this.guests = [];
  }

  get lit() { return this.lamps[0].visible; }
  get part() { const J = this.job; return J?.commit && !J.quiet ? Math.min(1, (J.all - J.todo.length - J.fresh.length * 0.6) / J.all) : 1; }

  within(J, f) {
    const { renderer: r, lamps } = this, was = lamps.map(l => l.visible), unlit = lamps.filter(l => l.castShadow && !l.shadow.map), prev = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel();
    for (const l of lamps) l.visible = J.lamps;
    for (const l of unlit) l.shadow.map = BLANK;
    for (const p of J.look.parts) p.enter();
    try { return f(); } finally {
      for (const p of J.look.parts) p.leave();
      lamps.forEach((l, i) => { l.visible = was[i]; });
      for (const l of unlit) l.shadow.map = null;
      r.setRenderTarget(prev, face, mip);
    }
  }

  stage(fog) {
    const s = new THREE.Scene();
    this.scene.traverseVisible(o => { if (o.isLight) s.children.push(o); });
    s.matrixWorldAutoUpdate = false;
    if (fog) { s.fog = this.scene.fog; s.environment = this.scene.environment; s.environmentRotation = this.scene.environmentRotation; }
    return s;
  }

  casters() {
    const seen = new Set(), list = [], plain = new THREE.MeshDepthMaterial();
    this.scene.traverse(o => {
      if (!o.castShadow || !o.isMesh) return;
      for (const m of [].concat(o.material)) {
        const cut = m.alphaTest > 0 && !!(m.map || m.alphaMap), d = o.customDepthMaterial || (cut ? new THREE.MeshDepthMaterial() : plain);
        const side = m.shadowSide ?? FLIP[m.side], key = `${o.customDepthMaterial ? d.id : cut}|${side}|${!!m.map}|${!!m.alphaMap}|${m.alphaTest}|${!!o.isBatchedMesh}|${!!o.isInstancedMesh}|${!!o.instanceColor}|${!!o.geometry.attributes.normal}`;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push(() => {
          Object.assign(d, { side, map: m.map, alphaMap: m.alphaMap, alphaTest: m.alphaTest });
          return Object.create(o, { material: { value: d } });
        });
      }
    });
    return list;
  }

  objects() {
    const seen = new Set(), list = [];
    const add = o => {
      for (const m of [].concat(o.material || [])) {
        const key = `${m.id}|${m.side}|${!!o.isBatchedMesh}|${!!o.isInstancedMesh}|${!!o.instanceColor}|${!!o.isSkinnedMesh}`;
        if (!seen.has(key)) { seen.add(key); list.push(Array.isArray(o.material) ? Object.create(o, { material: { value: m } }) : o); }
      }
    };
    this.scene.traverse(o => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) add(o); });
    this.spares().forEach(add);
    return list;
  }

  plan(lamps, look = NONE, commit = null, quiet = false) {
    const old = this.job, guests = commit ? [...(old?.guests || []), ...this.guests.splice(0)] : [];
    if (old?.later) this.later = old.later;
    const J = { lamps, look, commit, quiet, guests, todo: [], prime: [], fresh: old?.fresh || [], known: new Set(this.renderer.info.programs), all: 0, t0: performance.now(), hurry: false };
    this.within(J, () => {
      const bare = this.stage(false), full = this.stage(true), objects = this.objects(), casters = this.casters();
      for (const [mat, last] of look.passes) J.todo.push(() => this.pass(mat, last));
      for (const [get, stage] of [...objects.map(o => [() => o, full]), ...casters.map(c => [c, bare])]) {
        const e = { p: null, draw: () => this.draw(get(), stage) };
        J.prime.push(e);
        J.todo.push(() => { e.p = this.build(get, stage); if (J.lean && J.known.has(e.p)) J.prime.splice(J.prime.indexOf(e), 1); return e.p; });
      }
    });
    J.all = J.todo.length;
    J.todo.reverse(); J.prime.reverse();
    return J;
  }

  pass(material, last) {
    const r = this.renderer;
    r.setRenderTarget(last ? null : this.pipeline.hdr);
    this.quad.material = material;
    return this.keep(material, () => r.compile(this.quad, this.flat));
  }

  build(get, stage) {
    const r = this.renderer, o = get();
    r.setRenderTarget(this.pipeline.hdr);
    return this.keep(o.material, () => r.compile(one(o), this.camera, stage));
  }

  keep(material, compile) {
    const P = this.renderer.properties, had = P.has(material) ? P.get(material).currentProgram : null;
    compile();
    const now = P.get(material), made = now.currentProgram;
    if (had && made !== had && !now.needsLights) { now.currentProgram = had; now.uniformsList = null; }
    return made;
  }

  draw(o, stage) {
    const { renderer: r, eye } = this, sm = r.shadowMap, auto = sm.autoUpdate, need = sm.needsUpdate, clear = r.autoClear;
    const props = { visible: { value: true }, frustumCulled: { value: false }, children: { value: [] }, matrixWorldAutoUpdate: { value: false } };
    if (o.isInstancedMesh && !(o.count > 0)) props.count = { value: 1, writable: true };
    const lights = stage.children.length;
    if (!this.tiny) { this.tiny = this.pipeline.hdr.clone(); this.tiny.setSize(4, 4); }
    if (this.tiny.samples !== this.pipeline.hdr.samples) { this.tiny.dispose(); this.tiny.samples = this.pipeline.hdr.samples; }
    sm.autoUpdate = sm.needsUpdate = false; r.autoClear = false;
    stage.children.push(Object.create(o, props));
    eye.position.copy(this.camera.position); eye.quaternion.copy(this.camera.quaternion); eye.updateMatrixWorld();
    r.setRenderTarget(this.tiny);
    try { this.keep(o.material, () => r.render(stage, eye)); } finally {
      stage.children.length = lights;
      sm.autoUpdate = auto; sm.needsUpdate = need; r.autoClear = clear;
    }
  }

  async load({ now, later }, tell) {
    const J = this.plan(this.lit, { parts: [], passes: [...now, ...this.extra.map(m => [m, false])] }), room = Math.max(4, (navigator.hardwareConcurrency || 8) - 2), busy = new Set(), t0 = performance.now();
    while ((J.todo.length || busy.size) && performance.now() - t0 < 90000) {
      const t1 = performance.now();
      for (const p of busy) if (p.isReady()) busy.delete(p);
      this.within(J, () => {
        while (J.todo.length && busy.size < room) { const p = J.todo.pop()(); if (p) busy.add(p); }
        for (let i = J.prime.length - 1; i >= 0 && performance.now() - t1 < 40; i--) if (J.prime[i].p && !busy.has(J.prime[i].p)) J.prime.splice(i, 1)[0].draw();
      });
      tell?.(J.all - J.todo.length - busy.size, J.all);
      await wait(4);
    }
    this.has[+this.lit] = true;
    this.later = later;
  }

  async other(ms) {
    const t0 = performance.now();
    this.next();
    while (this.job && performance.now() - t0 < ms) { this.step(true); await wait(4); }
  }

  lampGate(want) {
    if (this.has[+want]) return want;
    if (this.job) this.job.hurry = true;
    return !want;
  }

  change(look, commit, quiet = false, lean = false) { this.job = this.plan(this.lit, look, commit, quiet); this.job.lean = lean; }

  drop(commit) { if (this.job?.commit === commit) { this.guests.push(...this.job.guests); this.next(); if (this.guests.length) this.join(); } }

  join(ready) {
    if (ready) this.guests.push(ready);
    if (!this.job?.commit) this.job = this.plan(this.lit, NONE, () => {}, true);
  }

  next() {
    this.job = null;
    const i = this.has.indexOf(false);
    if (i >= 0) this.job = this.plan(!!i);
    else if (this.later?.length) {
      const J = this.plan(this.lit, { parts: [], passes: this.later });
      J.todo = J.todo.slice(-this.later.length); J.prime = []; J.later = this.later;
      this.later = null; this.job = J;
    }
  }

  finish(J) {
    if (!J.commit) { this.has[+J.lamps] = true; this.next(); return; }
    if (J.lamps !== this.lit) { this.job = this.plan(this.lit, J.look, J.commit, J.quiet); return; }
    this.has = [false, false];
    this.has[+J.lamps] = true;
    this.job = null;
    J.commit();
    for (const ready of J.guests) ready();
    if (this.guests.length) this.join();
    if (!this.job) this.next();
  }

  step(rush = false) {
    const J = this.job;
    if (!J) return;
    const r = this.renderer, t0 = performance.now(), hurry = rush || J.hurry, ms = rush ? 24 : hurry ? 5 : 3;
    const inTime = () => performance.now() - t0 < ms;
    if (J.todo.length) {
      if (J.fresh.filter(p => !p.isReady()).length < (rush ? 12 : hurry ? 6 : 4)) {
        this.within(J, () => { do J.todo.pop()(); while (J.todo.length && inTime() && r.info.programs.length === J.known.size); });
        for (const p of r.info.programs) if (!J.known.has(p)) { J.known.add(p); J.fresh.push(p); }
      }
    }
    for (let i = J.fresh.length - 1; i >= 0 && inTime(); i--) if (J.fresh[i].isReady()) { const [p] = J.fresh.splice(i, 1); p.getUniforms(); p.getAttributes(); }
    if (J.todo.length || J.fresh.length) return;
    if (J.prime.length) { this.within(J, () => { do J.prime.pop().draw(); while (J.prime.length && inTime()); }); return; }
    this.finish(J);
  }
}
