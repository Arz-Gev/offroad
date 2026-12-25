import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise.js';
import { SURFACES } from '../vehicle/tire.js';
import { makeBarkTexture } from './textures.js';
import { plainWoodMaterial, endGrainMaterial, woodLength } from './bark.js';
import { BARK } from './foliage.js';
import { ColliderStream } from './colliderStream.js';
import { runAll } from './slices.js';
import { HEAVIEST, vertexParts } from './movers.js';

const strHash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

export function buildProps(RAPIER, world, terrain, colliderSurface, rockMaterial, win, bark = null, movers = null) {
  const group = new THREE.Group();
  const rockMat = rockMaterial || new THREE.MeshStandardMaterial({ color: 0xa8a49c, roughness: 0.88, vertexColors: true });
  const beamMat = bark ? [plainWoodMaterial('beam', bark), endGrainMaterial(), endGrainMaterial()] : new THREE.MeshStandardMaterial({ color: 0x5a4636, roughness: 0.95, map: makeBarkTexture() });
  const stream = new ColliderStream(RAPIER, world, colliderSurface);
  stream.movers = movers;
  let cur = { meshes: [], cells: [] };
  const update = (dt, cam) => {
    const p = cam.position;
    for (const { c, near, far } of cur.cells) {
      const close = Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) - c.r < (near.visible ? 95 : 80);
      near.visible = close; far.visible = !close;
    }
  };

  const prepare = (t, w) => {
    const next = { meshes: [], cells: [], items: [], rockCount: w.rocks.hulls.length };
    return { next, steps: [() => {
      const R = w.rocks;
      const stones = (S, c) => {
        const g = new THREE.BufferGeometry(), cut = (a, n, norm) => new THREE.BufferAttribute(a.subarray(c.v * n, (c.v + c.nv) * n), n, norm);
        g.setAttribute('position', cut(S.pos, 3, false)); g.setAttribute('normal', cut(S.nrm, 4, true)); g.setAttribute('color', cut(S.col, 4, true));
        g.setIndex(new THREE.BufferAttribute(S.idx.subarray(c.i, c.i + c.ni), 1));
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(c.x, c.y, c.z), c.r);
        const rocks = new THREE.Mesh(g, rockMat);
        rocks.castShadow = rocks.receiveShadow = true;
        rocks.name = 'boulders';
        next.meshes.push(rocks);
        return rocks;
      };
      R.near.cells.forEach((c, k) => { next.cells.push({ c, near: stones(R.near, c), far: stones(R.far, R.far.cells[k]) }); });
      let ci = 0, vn = 0, vf = 0;
      for (const h of R.hulls) {
        while (vn >= R.near.cells[ci].v + R.near.cells[ci].nv) ci++;
        const { near, far } = next.cells[ci], m = 2600 * 5.3 * h.half[0] * h.half[1] * h.half[2], shape = () => RAPIER.ColliderDesc.convexHull(h.pts);
        const mover = movers && m < HEAVIEST ? movers.make({ movers, key: h.id ?? `r${Math.round((h.x + (w.ox || 0)) * 8)}_${Math.round((h.z + (w.oz || 0)) * 8)}`, kind: 'rock', shape, x: h.x, y: h.y, z: h.z, m, rho: 2600, mu: 0.9, size: h.size, grip: 64000 * h.sink * h.size * h.size,
          write: vertexParts([{ geo: near.geometry, at: vn - R.near.cells[ci].v, n: h.near }, { geo: far.geometry, at: vf - R.far.cells[ci].v, n: h.far }], h.x, h.y, h.z) }) : null;
        next.items.push({ x: h.x, z: h.z, desc: () => { const d = shape(); return d && d.setTranslation(h.x, h.y, h.z).setFriction(0.9); }, surface: SURFACES.rock, mover });
        vn += h.near; vf += h.far;
      }
      for (const s of t.sites) if (s.type === 'hut') buildHut(next, RAPIER, t, s, rockMat, beamMat, mulberry32(s.seed ?? strHash(s.id)));
    }] };
  };
  const apply = (next) => {
    const old = cur.meshes;
    for (const m of old) group.remove(m);
    cur = next;
    for (const m of cur.meshes) group.add(m);
    stream.clear();
    for (const it of next.items) { if (it.mover) movers.restore(it.mover); stream.add(it.mover ? it.mover.x : it.x, it.mover ? it.mover.z : it.z, it.desc, it.surface, it.mover); }
    group.userData.rockCount = next.rockCount;
    return [() => { for (const m of old) m.geometry.dispose(); }];
  };
  { const first = prepare(terrain, win); runAll(first.steps); apply(first.next); }
  group.userData.stream = stream;
  return { group, stream, update, prepareWindow: prepare, applyWindow: apply,
    firstSeen: (next, x, z) => [...next.cells.map(c => c.far), ...next.cells.filter(({ c }) => Math.hypot(x - c.x, z - c.z) - c.r < 130).map(c => c.near)],
    get rockMeshes() { return cur.cells.map(c => c.near); } };
}

function buildHut(out, RAPIER, terrain, site, stoneMat, beamMat, rnd) {
  const { x: hx, z: hz, yaw } = site;
  const base = terrain.heightAt(hx, hz);
  const parts = [];
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const toWorld = (lx, lz) => [hx + lx * cos + lz * sin, hz - lx * sin + lz * cos];
  const stone = (lx, lz, w, h, d, y0 = 0, collide = true, tilt = 0) => {
    if (h < 0.08) return;
    const g = new THREE.BoxGeometry(w, h, d);
    g.deleteAttribute('uv');
    if (tilt) g.rotateZ(tilt);
    const [wx, wz] = toWorld(lx, lz);
    const gy = Math.min(terrain.heightAt(wx, wz), base) - 0.15;
    g.rotateY(yaw);
    g.translate(wx, gy + y0 + h / 2, wz);
    const k = 0.8 + rnd() * 0.15;
    const c = new Float32Array(g.attributes.position.count * 4);
    for (let i = 0; i < c.length; i += 4) { c[i] = k * 0.256; c[i + 1] = k * 0.239; c[i + 2] = k * 0.202; c[i + 3] = 0.6; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 4));
    parts.push(g);
    if (collide) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, tilt));
      out.items.push({ x: wx, z: wz, desc: RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(wx, gy + y0 + h / 2, wz).setRotation(q).setFriction(0.9), surface: SURFACES.rock });
    }
  };
  const W = 6.4, D = 4.6, T = 0.5, SEG = 0.55;
  const wall = (x0, z0, x1, z1, hFn) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / SEG)), along = x1 !== x0;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, lx = x0 + (x1 - x0) * t, lz = z0 + (z1 - z0) * t;
      const [h0, h1] = hFn(t, lx, lz);
      const sw = len / n + 0.02;
      if (h1 > h0) stone(lx, lz, along ? sw : T, h1 - h0, along ? T : sw, h0);
    }
  };
  const rough = () => (rnd() - 0.5) * 0.35;
  wall(-W / 2, D / 2, W / 2, D / 2, (t, lx) => Math.abs(lx + 0.6) < 0.55 ? [0, 0] : [0, Math.max(0.3, 2.1 - Math.max(0, t - 0.55) * 3.2 + rough())]);
  wall(-W / 2, -D / 2, W / 2, -D / 2, (t, lx) => Math.abs(lx - 0.8) < 0.5 ? [0, 0.95] : [0, 2.0 + rough() * 0.8]);
  wall(-W / 2, -D / 2 + T / 2, -W / 2, D / 2 - T / 2, (t) => [0, Math.min(2.1 + (1 - Math.abs(t - 0.5) * 2) * 1.4, t > 0.75 ? 2.0 : 9) + rough() * 0.5]);
  wall(W / 2, -D / 2 + T / 2, W / 2, D / 2 - T / 2, (t) => [0, 0.5 + t * 0.7 + rough()]);
  stone(-W / 2 - 0.15, -0.9, 0.9, 4.1, 0.9);
  for (let k = 0; k < 26; k++) {
    const a = rnd() * Math.PI * 2, r = 2.5 + rnd() * 2.8;
    const lx = Math.cos(a) * r * 1.3 + 1.2, lz = Math.sin(a) * r;
    if (Math.abs(lx) < W / 2 - 0.4 && Math.abs(lz) < D / 2 - 0.4) continue;
    const s = 0.2 + rnd() * 0.25;
    stone(lx, lz, s * 1.4, s, s, -0.05, false, (rnd() - 0.5) * 0.6);
  }
  const geo = mergeGeometries(parts);
  const mesh = new THREE.Mesh(geo, stoneMat);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'hut';
  out.meshes.push(mesh);
  const beam = (lx0, ly0, lz0, lx1, ly1, lz1, r, moss, soil) => {
    const [ax, az] = toWorld(lx0, lz0), [bx, bz] = toWorld(lx1, lz1);
    const a = new THREE.Vector3(ax, base + ly0, az), b = new THREE.Vector3(bx, base + ly1, bz);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q.clone().invert());
    const m = new THREE.Mesh(woodLength(new THREE.CylinderGeometry(r, r * 1.1, a.distanceTo(b), 10), BARK.wood, up, moss, soil), beamMat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.copy(q);
    m.castShadow = m.receiveShadow = true;
    out.meshes.push(m);
  };
  beam(-W / 2 + 0.2, 3.25, 0, W / 2 - 1.8, 2.15, 0.2, 0.11, 0.3, 0);
  beam(-1.2, 0.15, -1.6, 1.9, 1.05, 1.5, 0.1, 0.75, 0.8);
}
