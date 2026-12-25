import * as THREE from 'three';

const wait = ms => new Promise(r => setTimeout(r, ms));
const FLIP = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
const one = o => ({ traverse: f => f(o), traverseVisible() {} });

export class Warmup {
  constructor({ renderer, scene, camera, pipeline, lamps, extra = [], spares = () => [] }) {
    Object.assign(this, { renderer, scene, camera, pipeline, lamps, extra, spares });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).deleteAttribute('normal'));
    this.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.job = null;
    this.has = [true, true];
  }

  get left() { let n = 0; for (const p of this.renderer.info.programs) if (!p.isReady()) n++; return n; }

  begin() {
    const r = this.renderer, prev = r.getRenderTarget(), [last, ...rest] = this.pipeline.passes();
    r.setRenderTarget(this.pipeline.hdr);
    r.compile(this.scene, this.camera);
    const stage = this.stage();
    for (const caster of this.casters()) r.compile(one(caster()), this.camera, stage);
    for (const o of this.spares()) r.compile(one(o), this.camera, this.scene);
    for (const m of [...rest, ...this.extra]) { this.quad.material = m; r.compile(this.quad, this.flat); }
    r.setRenderTarget(null);
    this.quad.material = last; r.compile(this.quad, this.flat);
    r.setRenderTarget(prev);
    return this.left;
  }

  stage() {
    const s = new THREE.Scene();
    this.scene.traverseVisible(o => { if (o.isLight) s.children.push(o); });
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

  async settle(step, ms = 90000) {
    const t0 = performance.now(), all = this.left;
    for (let n = all; n > 0 && performance.now() - t0 < ms; n = this.left) { step?.(all - n, all); await wait(30); }
  }

  lampGate(want) {
    if (this.has[+want]) return want;
    if (this.job) this.job.hurry = true;
    return !want;
  }

  redo(on) {
    this.has = [true, true];
    this.has[+on] = false;
    const { renderer: r, scene, lamps } = this, seen = new Set();
    const was = lamps.map(l => l.visible);
    for (const l of lamps) l.visible = on;
    const bare = this.stage(), stage = this.stage();
    lamps.forEach((l, i) => { l.visible = was[i]; });
    const todo = this.casters().map(caster => [caster, bare]);
    stage.fog = scene.fog; stage.environment = scene.environment; stage.environmentRotation = scene.environmentRotation;
    scene.traverse(o => {
      if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
      for (const m of [].concat(o.material || [])) {
        const key = `${m.id}|${!!o.isBatchedMesh}|${!!o.isInstancedMesh}|${!!o.instanceColor}`;
        if (!seen.has(key)) { seen.add(key); todo.push([() => o, stage]); }
      }
    });
    for (const o of this.spares()) todo.push([() => o, stage]);
    this.job = { on, todo: todo.reverse(), known: new Set(r.info.programs), fresh: [], hurry: false };
  }

  step() {
    const J = this.job;
    if (!J) return;
    const { renderer: r, lamps, pipeline } = this, t0 = performance.now();
    const busy = J.fresh.filter(p => !p.isReady()).length;
    if (J.todo.length && (J.hurry || busy < 3)) {
      const was = lamps.map(l => l.visible), prev = r.getRenderTarget();
      for (const l of lamps) l.visible = J.on;
      r.setRenderTarget(pipeline.hdr);
      do {
        const [get, stage] = J.todo.pop();
        r.compile(one(get()), this.camera, stage);
      } while (J.todo.length && performance.now() - t0 < (J.hurry ? 30 : 2));
      r.setRenderTarget(prev);
      lamps.forEach((l, i) => { l.visible = was[i]; });
      for (const p of r.info.programs) if (!J.known.has(p)) { J.known.add(p); J.fresh.push(p); }
      return;
    }
    const i = J.fresh.findIndex(p => p.isReady());
    if (i >= 0) { const [p] = J.fresh.splice(i, 1); p.getUniforms(); p.getAttributes(); }
    else if (!J.todo.length && !J.fresh.length) { this.has[+J.on] = true; this.job = null; }
  }
}
