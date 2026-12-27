import * as THREE from 'three';
import { SURFACES } from '../../vehicle/tire.js';
import { MAP_SIZE } from '../terrain.js';
import { ORIGIN } from '../origin.js';
import { ColliderStream } from '../colliderStream.js';
import { Mesher, mat } from './mesher.js';
import { buildHouse } from './houses.js';
import { SITES, buildSite } from './sites.js';
import { buildBridge } from './bridges.js';
import { buildDam } from './dam.js';
import { dressSquare } from './square.js';
import { lampStream } from './streetLight.js';
import { looseThings } from './loose.js';
import { roadside } from './roadside.js';
import { makeSkinMaterial } from './skin.js';
import { planSigns } from './signs.js';
import { buildHorizon } from './horizon.js';

const CELL = 96, NEAR = 230, HALF = MAP_SIZE / 2, SLICE = 2.2;
const build = (M, b, near) => (SITES[b.type] ? buildSite : buildHouse)(M, b, near);

export function toGeometry(t) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(t.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(t.nrm, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(t.uv, 2));
  g.setAttribute('aLook', new THREE.BufferAttribute(t.look, 4)); g.setAttribute('aTint', new THREE.BufferAttribute(t.col, 4, true)); g.setIndex(new THREE.BufferAttribute(t.idx, 1));
  g.computeBoundingSphere();
  return g;
}

function solidsOf(b, h) {
  const { w, d } = b, B = (x, z, hx, hy, hz, y = hy) => ({ x: b.x + x * b.c + z * b.s, z: b.z - x * b.s + z * b.c, box: [hx, hy, hz], y: b.y + y, yaw: b.yaw, surface: 'concrete' });
  if (b.type === 'fuel') return [B(0, -d / 2 + 2.6, w * 0.33, 2, 2.6), ...[-1, 1].flatMap(s => [B(s * w * 0.24, d / 2 - 4.6, 0.25, 2.4, 0.25), B(s * w * 0.24, d / 2 - 4.6, 0.65, 0.09, 2.3, 0.07), ...[-1.4, 1.4].map(z => B(s * w * 0.24, d / 2 - 4.6 + z, 0.3, 1.1, 0.52))]), B(w / 2 + 1.2, d / 2 + 0.6, 0.2, 3, 0.2)];
  if (b.type === 'church') return [B(0, -2.5, w / 2, 5, d / 2 - 2.5), B(0, d / 2 - 2.5, 2.5, 9, 2.5)];
  if (b.type === 'keep') { const a = w / 2 - 0.75; return [B(0, a, w / 2, 4, 0.75), B(0, -a, w / 2, 7, 0.75), B(a, 0, 0.75, 6, w / 2), B(-a, -w * 0.28, 0.75, 7, w * 0.2), B(-a, w * 0.28, 0.75, 7, w * 0.2)]; }
  if (b.type === 'mast') return [B(0, 0, 1.7, 8, 1.7), B(6, 0, 2.25, 1.6, 1.6)];
  if (b.type === 'mill') return [B(0, 0, w / 2, 4, d / 2), ...[-0.36, -0.06, 0.24].map(k => B(w * k, d / 2 + 6.6, 2.6, 0.9, 1.8))];
  const v = Math.max(1.5, h / 2);
  return [B(0, 0, w / 2, v, d / 2, v - 1)];
}

export function buildScenery({ RAPIER, world, terrain, movers, colliderSurface, renderer, region, wet, env, layers, snow }) {
  const { net, places, photos } = region, group = new THREE.Group(), night = { value: 0 }, signs = planSigns(net, places), skin = makeSkinMaterial(renderer, [...photos, ...signs.atlas.sheets.map(s => [s.c, null])], { wet, night, size: renderer.capabilities.maxTextureSize > 8192 ? 1024 : 512 });
  group.name = 'region';
  const solids = [], cells = new Map(), stream = new ColliderStream(RAPIER, world, colliderSurface), V = new THREE.Vector3();
  const put = (M, x, z, { cast = true, material = skin.material, y = 0 } = {}) => {
    const m = new THREE.Mesh(toGeometry(M.take()), material);
    m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix();
    group.add(m);
    return m;
  };
  for (const b of places.list) {
    const i = Math.floor(b.x / CELL), j = Math.floor(b.z / CELL), k = `${i},${j}`;
    if (!cells.has(k)) cells.set(k, { x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, list: [], far: null, near: null, work: null });
    cells.get(k).list.push(b);
  }
  const local = (c, b) => ({ ...b, x: b.x - c.x, z: b.z - c.z });
  for (const c of cells.values()) {
    const M = new Mesher(6000);
    for (const b of c.list) solids.push(...solidsOf(b, build(M, local(c, b), false) || 3));
    c.far = put(M, c.x, c.z);
  }
  const ground = (X, Z) => region.heightAt(X, Z), land = (X, Z) => { const x = X - ORIGIN.x, z = Z - ORIGIN.z; return Math.max(Math.abs(x), Math.abs(z)) < HALF - 2 ? terrain.heightAt(x, z) : ground(X, Z); };
  for (const r of net.roads) for (const b of r.bridges) {
    const M = new Mesher(3000), o = (b.kind === 'dam' ? buildDam(net, r, M, solids, ground) : buildBridge(net, r, b, M, solids, ground));
    put(M, o.x, o.z);
  }
  for (const a of places.areas) if (a.surface === 'cobble') {
    const M = new Mesher(64), m = mat('cobble', [0.7, 0.67, 0.63]), w = a.w / 2, d = a.d / 2, y0 = a.y0 + 0.05 - a.y1, h = 0.05;
    M.at(0, 0, 0, a.yaw); M.quad([-w, y0, d], [w, y0, d], [w, h, -d], [-w, h, -d], m); M.quad([-w, y0 - 0.4, d], [w, y0 - 0.4, d], [w, y0, d], [-w, y0, d], m); M.quad([w, y0 - 0.4, d], [w, h - 0.4, -d], [w, h, -d], [w, y0, d], m); M.quad([-w, h - 0.4, -d], [-w, y0 - 0.4, d], [-w, y0, d], [-w, h, -d], m);
    put(M, a.x, a.z, { y: a.y1, cast: false });
    const S = new Mesher(4000);
    dressSquare(S, a, solids);
    put(S, a.x, a.z, { y: a.y1 });
  }
  const horizon = buildHorizon(region.outer, layers, snow);
  region.outer = region.photos = null;
  group.add(horizon);
  const side = roadside({ net, places, put, solids, skin, ground, Mesher });
  stream.movers = movers;
  side.add(looseThings({ RAPIER, movers, stream, net, places, signs: signs.list, land, cellAt: side.cellAt, put, Mesher }));

  const desc = s => {
    if (s.box) return RAPIER.ColliderDesc.cuboid(...s.box).setTranslation(s.x - ORIGIN.x, s.y, s.z - ORIGIN.z).setRotation({ x: 0, y: Math.sin(s.yaw / 2), z: 0, w: Math.cos(s.yaw / 2) }).setFriction(0.9);
    const p = new Float32Array(s.pts.length), y = s.pts[1];
    for (let k = 0; k < p.length; k += 3) { p[k] = s.pts[k] - s.x; p[k + 1] = s.pts[k + 1] - y; p[k + 2] = s.pts[k + 2] - s.z; }
    return RAPIER.ColliderDesc.convexHull(p)?.setTranslation(s.x - ORIGIN.x, y, s.z - ORIGIN.z).setFriction(0.9);
  };
  const moved = () => {
    horizon.userData.moved();
    group.position.set(-ORIGIN.x, 0, -ORIGIN.z); group.updateMatrixWorld(true);
    stream.clear();
    for (const s of solids) if (Math.abs(s.x - ORIGIN.x) < HALF && Math.abs(s.z - ORIGIN.z) < HALF) stream.add(s.x - ORIGIN.x, s.z - ORIGIN.z, () => desc(s), SURFACES[s.surface]);
    side.moved();
  };
  moved();

  let turn = 0;
  const street = lampStream(places.lamps);
  const update = (dt, camera) => {
    const t0 = performance.now(), x = camera.position.x + ORIGIN.x, z = camera.position.z + ORIGIN.z;
    night.value = Math.max(0, Math.min(1, (env.darkness - 0.3) / 0.4));
    street(x, z, night.value);
    let best = null, bd = 1e9;
    for (const c of cells.values()) {
      const d = Math.hypot(Math.max(0, Math.abs(c.x - x) - CELL / 2), Math.max(0, Math.abs(c.z - z) - CELL / 2));
      if (c.near && d > NEAR + 70) { group.remove(c.near); c.near.geometry.dispose(); c.near = null; c.far.visible = true; }
      else if (!c.near && d < NEAR && d < bd) { bd = d; best = c; }
    }
    if (best) {
      const w = best.work ||= { M: new Mesher(20000), k: 0 };
      do { build(w.M, local(best, best.list[w.k]), true); w.k++; } while (w.k < best.list.length && performance.now() - t0 < SLICE);
      if (w.k === best.list.length) { best.near = put(w.M, best.x, best.z); best.near.updateMatrixWorld(true); best.far.visible = false; best.work = null; }
    } else if (++turn % 2) side.update(x, z, t0 + SLICE);
  };

  return region.scenery = { group, stream, solids, update, moved, night, skin, configure() {} };
}
