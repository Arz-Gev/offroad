import * as THREE from 'three';
import { ORDER } from '../render/order.js';
import { SHADOW_LAYER } from '../render/cascadeShadow.js';
import { stamped } from '../render/leanUniforms.js';
import { KINDS } from './kinds.js';
import { BODY, WRECK } from './sim.js';
import { BIT } from './parts.js';
import { solidLook, glassLook, glowLook, drawPlates, dents, DENT_CARS, DENTS } from './look.js';
import { setBeams, BEAMS } from './beams.js';
import { MOTION, RIDES } from '../render/taa.js';

const REACH = [15, 42, 140], GLASS_FAR = 60, GLOWS = 360;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const _m = new THREE.Matrix4(), _b = new THREE.Matrix4(), _w = new THREE.Matrix4(), _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3(), _c = new THREE.Vector4(), HIDE = new THREE.Matrix4().makeScale(0, 0, 0);

const batch = (most, geos, material) => {
  let v = 0, i = 0;
  for (const g of geos) { v += g.attributes.position.count; i += g.index.count; }
  const b = new THREE.BatchedMesh(most, v, i, material), ids = new Map(geos.map(g => [g, b.addGeometry(g)]));
  b.frustumCulled = false; b.sortObjects = false; b.setColorAt(b.addInstance(0), _c.set(1, 1, 1, 0)); b.deleteInstance(0);
  return { b, ids };
};

export class TrafficView {
  constructor({ scene, fleet, origin, most = 56, ground = null }) {
    Object.assign(this, { scene, fleet, origin, most, ground });
    const kinds = Object.keys(KINDS), solid = [], glass = [], dark = [];
    for (const id of kinds) {
      const F = fleet[id];
      solid.push(...Object.entries(F).filter(([k]) => /^(body|front|rear|spin)/.test(k)).map(([, g]) => g)); glass.push(F.glass0, F.glass1);
      dark.push(F.body2, F.front2, ...(F.rear2 ? [F.rear2] : []));
    }
    drawPlates();
    const spots = most * 8;
    this.solid = batch(spots, solid, solidLook()); this.glass = batch(most, glass, glassLook()); this.shade = batch(spots, dark, this.solid.b.material);
    this.solid.b.receiveShadow = true; this.glass.b.renderOrder = ORDER.glass; this.glass.b.sortObjects = true;
    this.shade.b.castShadow = true; this.shade.b.layers.set(SHADOW_LAYER); this.shade.b.perObjectFrustumCulled = false;
    const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(2, 2);
    g.index = quad.index; g.setAttribute('position', quad.attributes.position);
    for (const [k, n] of [['aAt', 4], ['aDir', 4], ['aCol', 3]]) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(GLOWS * n), n).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 1;
    this.glow = new THREE.Mesh(g, glowLook()); this.glow.frustumCulled = false; this.glow.renderOrder = ORDER.glass + 0.05;
    this.group = new THREE.Group(); this.group.add(this.solid.b, this.glass.b, this.shade.b, this.glow);
    this.slots = new Array(DENT_CARS).fill(null);
    this.shown = new Set();
    this.rides = new Array(RIDES).fill(null);
    this.floors = Array.from({ length: RIDES }, () => { const root = new THREE.Object3D(); root.visible = false; return { root, c: new THREE.Vector3(), half: new THREE.Vector3(1, 0, 2), clear: 0.3 }; });
    scene.add(this.group);
  }

  get materials() { return [this.solid.b.material, this.glass.b.material, this.glow.material]; }

  dress(c) {
    const F = this.fleet[c.K.id], n = c.K.axles * 2, S = this.solid, D = this.shade, G = this.glass;
    const L = c.draw = { F, lod: 2, body: S.b.addInstance(S.ids.get(F.body2)), wheels: [], cast: D.b.addInstance(D.ids.get(F.body2)), casts: [], glass: G.b.addInstance(G.ids.get(F.glass1)), clear: true, bits: -1, lean: 0, dip: 0, va: 0, was: c.v, fast: false, slot: 0, rev: -1, tilt: null, far: false, ride: 0, rode: 0, stale: true, pose: new THREE.Matrix4() };
    for (let i = 0; i < n; i++) { const back = i > 1 && F.rear2; L.wheels.push(S.b.addInstance(S.ids.get(back ? F.rear2 : F.front2))); L.casts.push(D.b.addInstance(D.ids.get(back ? F.rear2 : F.front2))); }
    this.shown.add(c);
    return L;
  }

  strip(c) {
    const L = c.draw;
    if (!L) return;
    for (const i of [L.body, ...L.wheels]) this.solid.b.deleteInstance(i);
    for (const i of [L.cast, ...L.casts]) this.shade.b.deleteInstance(i);
    this.glass.b.deleteInstance(L.glass);
    if (L.slot) this.slots[L.slot - 1] = null;
    if (L.ride) { this.rides[L.ride - 1] = null; this.floors[L.ride - 1].root.visible = false; }
    c.draw = null;
    this.shown.delete(c);
  }

  clear() { for (const c of [...this.shown]) this.strip(c); setBeams([]); this.glow.geometry.instanceCount = 0; }

  seats(cars) {
    const near = cars.filter(c => c.draw && c.away < 150).sort((a, b) => a.away - b.away).slice(0, RIDES), S = this.rides;
    for (let i = 0; i < RIDES; i++) if (S[i] && !near.includes(S[i])) { if (S[i].draw) S[i].draw.ride = 0; S[i] = null; this.floors[i].root.visible = false; }
    for (const c of near) if (!c.draw.ride) { const i = S.indexOf(null); S[i] = c; c.draw.ride = i + 1; c.draw.stale = true; }
  }

  follow(c, L) {
    if (L.ride) {
      const M = MOTION.uRide.value[L.ride - 1], f = this.floors[L.ride - 1], K = c.K;
      if (L.stale) M.identity(); else M.copy(_b).invert().premultiply(L.pose);
      f.root.position.copy(_v); f.root.quaternion.copy(_q); f.half.x = K.wide / 2; f.half.z = K.len / 2; f.clear = K.big ? 0.62 : 0.3;
      f.root.visible = !L.stale && c.away < 90;
      L.stale = false;
    }
    L.pose.copy(_b);
  }

  moved() { for (const c of this.shown) c.draw.stale = true; }

  dent(c, L) {
    if (!c.dents?.length || L.rev === c.dentRev) return;
    if (!L.slot) {
      let at = this.slots.indexOf(null);
      if (at < 0) { let far = -1; this.slots.forEach((o, i) => { if (o.away > far) { far = o.away; at = i; } }); if (far < c.away) return; const o = this.slots[at].draw; o.slot = 0; o.bits = -1; }
      this.slots[at] = c; L.slot = at + 1;
    }
    L.rev = c.dentRev;
    const A = dents.value, o = (L.slot - 1) * DENTS * 8;
    for (let j = 0; j < DENTS; j++) { const e = c.dents[j], k = o + j * 8; if (e) { A[k] = e.x; A[k + 1] = e.y; A[k + 2] = e.z; A[k + 3] = e.deep; A[k + 4] = e.nx; A[k + 5] = e.ny; A[k + 6] = e.nz; A[k + 7] = e.wide; } else A.fill(0, k, k + 8); }
    A.rev++;
  }

  update(dt, { cars, camera, mix = 1, dark = 0, time = 0, haze = 0.0006, pixels = 900 }) {
    const O = this.origin, cam = _p.setFromMatrixPosition(camera.matrixWorld), cx = cam.x, cy = cam.y, cz = cam.z, zoom = Math.tan(camera.fov * Math.PI / 360) / 0.6, S = this.solid, G = this.glass, D = this.shade;
    for (const c of this.shown) if (c.removed) this.strip(c);
    this.seats(cars);
    const glow = this.glow.geometry.attributes, night = clamp(dark * 1.6, 0, 1), beams = [];
    let n = 0;
    const lamp = (x, y, z, size, dx, dy, dz, wide, r, g, b) => { if (n >= GLOWS) return; const i = n++; glow.aAt.array.set([x, y, z, size], i * 4); glow.aDir.array.set([dx, dy, dz, wide], i * 4); glow.aCol.array.set([r, g, b], i * 3); };
    this.glow.material.uniforms.uPix.value = 1.7 * zoom * 0.6 * 2 / pixels; this.glow.material.uniforms.uHaze.value = haze; this.glow.material.uniforms.uHalo.value = 0.006 + 0.03 * night;
    for (const c of cars) {
      const K = c.K, L = c.draw || this.dress(c), F = L.F;
      let bx, by, bz, live = c.mode === BODY && c.now;
      if (live) {
        const a = c.old, b = c.now, k = mix;
        _v.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
        _q.set(a.qx, a.qy, a.qz, a.qw).slerp(_r.set(b.qx, b.qy, b.qz, b.qw), k);
        L.tilt = null;
      } else {
        const x = c.x - O.x, z = c.z - O.z, h = K.base / 2;
        let grade = c.grade, y = c.y, roll = 0;
        if (this.ground && !c.deck && c.away < 170) {
          const f = this.ground(x + c.hx * h, z + c.hz * h, c.y + c.grade * h, c), r = this.ground(x - c.hx * h, z - c.hz * h, c.y - c.grade * h, c), t = K.track / 2, lft = this.ground(x + c.hz * t, z - c.hx * t, c.y, c), rgt = this.ground(x - c.hz * t, z + c.hx * t, c.y, c);
          const T = L.tilt ||= { y: (f + r) / 2 - c.y, g: (f - r) / K.base, r: (rgt - lft) / K.track }, s = Math.min(1, dt * 9);
          T.y += ((f + r) / 2 - c.y - T.y) * s; T.g += ((f - r) / K.base - T.g) * s; T.r += ((rgt - lft) / K.track - T.r) * s;
          grade = T.g; roll = T.r; y += T.y;
        } else L.tilt = null;
        _e.set(Math.atan(grade), Math.atan2(-c.hx, -c.hz), roll); _q.setFromEuler(_e); _v.set(x, y, z);
      }
      bx = _v.x; by = _v.y; bz = _v.z;
      const away = c.away = Math.hypot(bx - cx, by + 0.8 - cy, bz - cz), d = away * zoom / (K.big ? 1.5 : 1);
      _b.compose(_v, _q, _one);
      this.follow(c, L);
      const acc = clamp((c.v - L.was) / Math.max(dt, 1e-3), -9, 5); L.was = c.v;
      L.dip += ((live ? 0 : clamp(acc * 0.0042, -0.03, 0.014)) - L.dip) * Math.min(1, dt * 5);
      L.lean += ((live ? 0 : clamp(c.v * c.v * (c.k || 0) * 0.006 * (0.7 + K.cg), -0.05, 0.05)) - L.lean) * Math.min(1, dt * 4);
      _m.copy(_b);
      if (!live) { _e.set(L.dip, 0, -L.lean); const j = live ? 0 : 0.0022 * Math.min(1, c.v / 14) * Math.sin(time * 13 + c.wob); _m.multiply(_w.makeRotationFromEuler(_e)); _m.elements[13] += j; }
      let lod = L.lod;
      while (lod > 0 && d < REACH[lod - 1] * 0.93) lod--;
      while (lod < 3 && d > REACH[lod] * 1.07) lod++;
      const spin = Math.abs(c.v) > (L.fast ? 7.5 : 9) && c.state !== WRECK;
      if (lod !== L.lod || spin !== L.fast || !L.set) {
        S.b.setGeometryIdAt(L.body, S.ids.get(F[`body${lod}`]));
        L.wheels.forEach((w, i) => { const back = i > 1 && F.rear2, k = lod < 2 && spin ? (back ? F.spinR : F.spinF) : F[`${back ? 'rear' : 'front'}${Math.min(2, lod)}`]; S.b.setGeometryIdAt(w, S.ids.get(k)); });
        const see = lod < 2;
        if (see) G.b.setGeometryIdAt(L.glass, G.ids.get(F[`glass${lod}`]));
        G.b.setVisibleAt(L.glass, see);
        L.lod = lod; L.fast = spin; L.set = true;
      }
      S.b.setMatrixAt(L.body, _m); if (lod < 2) G.b.setMatrixAt(L.glass, _m);
      const cast = away < 160;
      if (cast) { D.b.setMatrixAt(L.cast, _m); }
      if (cast !== L.near) { L.near = cast; D.b.setVisibleAt(L.cast, cast); for (const w of L.casts) D.b.setVisibleAt(w, cast); }
      const X = K.track / 2, B = K.base / 2;
      for (let i = 0; i < L.wheels.length; i++) {
        const right = i & 1, a = i >> 1, z = a === 0 ? -B : K.axles === 3 ? B + (a === 1 ? -K.bogie / 2 : K.bogie / 2) : B, hub = live ? c.wheels[i].hub : K.R;
        const e = _w.makeRotationY((a === 0 ? -(c.steer || 0) : 0) + (right ? 0 : Math.PI)).elements; e[12] = right ? X : -X; e[13] = hub; e[14] = z;
        _w.multiply(HIDE.makeRotationX(right ? -c.spin : c.spin)); _w.premultiply(_b);
        S.b.setMatrixAt(L.wheels[i], _w); if (cast) D.b.setMatrixAt(L.casts[i], _w);
      }
      this.dent(c, L);
      const beat = (time * 1.45 + c.look * 7) % 1 < 0.52, on = c.state !== WRECK || !c.dead, tick = beat && (c.hazard || c.blink), lit = c.lampsOn && on, high = lit && (c.high || c.flash > 0) || on && c.flash > 0, modern = !/classic|boxer|van|lorry|timber/.test(K.id);
      const fOut = (c.lampOut & 1) > 0, rOut = (c.lampOut & 2) > 0, stop = on && c.brakeLamp, left = tick && on && (c.hazard || c.blink < 0), right = tick && on && (c.hazard || c.blink > 0);
      const bits = (lit ? BIT.tail | BIT.low : 0) + (stop ? BIT.brake : 0) + (left ? BIT.left : 0) + (right ? BIT.right : 0) + (high ? BIT.high : 0) + (modern && on ? BIT.day : 0) + (fOut ? BIT.frontOut : 0) + (rOut ? BIT.rearOut : 0)  + Math.round(clamp(c.dirt, 0, 1) * 15) * BIT.dirt + (c.plate % 16) * BIT.plate;
      if (bits !== L.bits || L.slot !== L.at || L.ride !== L.rode) {
        L.bits = bits; L.at = L.slot; L.rode = L.ride;
        const P = c.paint, metal = P[0] < 0.6 && !/classic|boxer/.test(K.id) && !K.big ? BIT.metal : 0;
        S.b.setColorAt(L.body, _c.set(P[0], P[1], P[2] + 2 * L.ride, bits + L.slot * BIT.dent + metal)); if (lod < 2 || true) G.b.setColorAt(L.glass, _c);
        for (const w of L.wheels) S.b.setColorAt(w, _c.set(0.5, 0.5, 0.5 + 2 * L.ride, Math.round(clamp(c.dirt * 1.2, 0, 1) * 15) * BIT.dirt + BIT.wheel));
      }
      if (away < 1400) {
        const E = _m.elements, at = (q, s, r) => { const x = q[0] * s, y = q[1], z = q[2]; r[0] = E[0] * x + E[4] * y + E[8] * z + E[12]; r[1] = E[1] * x + E[5] * y + E[9] * z + E[13]; r[2] = E[2] * x + E[6] * y + E[10] * z + E[14]; return r; }, r = this._at ||= [0, 0, 0], fx = -E[8], fy = -E[9], fz = -E[10], Q = F.lamps, day = 0.3 + 0.7 * night;
        for (const s of [-1, 1]) {
          if (lit && !fOut) { at(Q.low, s, r); const p = (high ? 26 : 9) * day; lamp(r[0], r[1], r[2], 0.05, fx, fy - 0.05, fz, high ? 0.75 : 1, p, p * 0.93, p * 0.8); }
          else if (high && !fOut) { at(Q.high || Q.low, s, r); lamp(r[0], r[1], r[2], 0.05, fx, fy, fz, 0.8, 16, 15, 13); }
          if ((lit || stop) && !rOut) { at(Q.tail, s, r); const p = stop ? 3.4 * (0.6 + 0.4 * night) : 0.9 * day; lamp(r[0], r[1], r[2], 0.05, -fx, -fy, -fz, 0.35, p, p * 0.05, p * 0.015); }
          if (s < 0 ? left : right) { if (!fOut) { at(Q.front, s, r); lamp(r[0], r[1], r[2], 0.04, fx, fy, fz, 0.2, 3, 1.1, 0.1); } if (!rOut) { at(Q.rear, s, r); lamp(r[0], r[1], r[2], 0.04, -fx, -fy, -fz, 0.2, 3, 1.1, 0.1); } }
        }
        if (lit && !fOut && dark > 0.02) { const ahead = 18, tx = bx + fx * ahead - cx, tz = bz + fz * ahead - cz, reach = Math.hypot(tx, tz); if (reach < 130) { at([0, Q.low[1], Q.low[2]], 1, r); beams.push([reach, [r[0], r[1], r[2], (high ? 26000 : 15000) * 0.42 * night / 1, fx, fy, fz, high ? 1 : 0, E[0], E[1], E[2], high ? 130 : 85]]); } }
      }
    }
    this.glow.geometry.instanceCount = n;
    for (const k of ['aAt', 'aDir', 'aCol']) { const a = glow[k]; a.clearUpdateRanges(); if (n) { a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } }
    this.glow.visible = true;
    beams.sort((a, b) => a[0] - b[0]);
    setBeams(beams.slice(0, BEAMS).map(b => b[1]));
  }
}
