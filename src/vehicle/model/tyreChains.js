import * as THREE from 'three';
import { NR, NS, FAN0, DTH } from '../contact.js';
import { NA, NB, WALL, BELT, WARP, SPAN } from './carcass.js';
import { STATIONS, COAT } from '../coat.js';
import { crossCount } from '../chains.js';

const TAU = 2 * Math.PI, MIDS = 7, CAP = 460, STEP = 1 / 200, FINE = 512;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _g = new THREE.Vector3(), _v = new THREE.Vector3();

const ROW = new Float32Array(FINE + 2);
for (let k = 0; k <= FINE + 1; k++) ROW[k] = (Math.asinh(WARP * (k / FINE * TAU - Math.PI)) / SPAN + 1) * NA / 2;

let linkGeo = null;
function link() {
  if (linkGeo) return linkGeo;
  const AROUND = 14, TUBE = 6, wire = 0.13, half = 0.5, wide = 0.215, pos = [], nrm = [], idx = [];
  for (let i = 0; i < AROUND; i++) {
    const right = i < AROUND / 2, a = -Math.PI / 2 + Math.PI * (i % (AROUND / 2)) / (AROUND / 2 - 1) + (right ? 0 : Math.PI), nx = Math.cos(a), ny = Math.sin(a);
    const cx = (right ? half - wide : wide - half) + wide * nx, cy = wide * ny;
    for (let k = 0; k < TUBE; k++) {
      const b = TAU * k / TUBE, c = Math.cos(b), s = Math.sin(b);
      pos.push(cx + wire * c * nx, cy + wire * c * ny, wire * s); nrm.push(c * nx, c * ny, s);
      const i1 = (i + 1) % AROUND, k1 = (k + 1) % TUBE;
      idx.push(i * TUBE + k, i1 * TUBE + k, i1 * TUBE + k1, i * TUBE + k, i1 * TUBE + k1, i * TUBE + k1);
    }
  }
  linkGeo = new THREE.BufferGeometry();
  linkGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  linkGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  linkGeo.setIndex(idx);
  return linkGeo;
}

function steel() {
  const m = new THREE.MeshStandardMaterial({ color: 0x8b8e91, roughness: 0.36, metalness: 0.9 });
  m.name = 'chain';
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCoat;\nvarying vec4 vCoat;\nvarying vec3 vLink;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCoat = aCoat; vLink = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vCoat;\nvarying vec3 vLink;\nfloat chMud;')
      .replace('#include <map_fragment>', `
float chIn = smoothstep(0.24, 0.1, abs(vLink.y)) * smoothstep(0.4, 0.2, abs(vLink.x));
chMud = clamp(vCoat.a * 1.3 - 0.12 + 0.35 * chIn, 0.0, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb * (0.72 + 0.28 * smoothstep(0.02, 0.12, abs(vLink.z))), vCoat.rgb * 0.7, chMud);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.85, chMud);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * (1.0 - chMud);');
  };
  m.customProgramCacheKey = () => 'tyre-chain-1';
  return m;
}

class Ladder {
  constructor(S, sx, sr) {
    this.S = S; this.sx = sx; this.sr = sr;
    const R = S.R * sr, N = this.N = crossCount(R), side = this.side = 2 * N, n = this.n = 2 * side + N * MIDS;
    this.p = new Float64Array(n * 3); this.q = new Float64Array(n * 3); this.seg = new Int8Array(n); this.far = new Float64Array(n); this.near = new Float64Array(n); this.out = new Float64Array(n);
    this.size = 0.056 * clamp(R / 0.44, 0.85, 1.25); this.thick = 0.17 * this.size;
    this.pairs = []; this.paths = [];
    this.table = new Float64Array((NA + 1) * NB * 2); this.calm = 0;
    this.fresh = true;
  }

  skin(at) {
    const { table: T, pts, sx, sr, thick } = this;
    for (let i = 0; i < NA; i++) {
      const o = i * NB * 2;
      for (let j = 0; j < NB; j++) { const a = at + (i * NB + j) * 4, y = pts[a + 1], z = pts[a + 2]; T[o + j * 2] = pts[a] * sx; T[o + j * 2 + 1] = Math.sqrt(y * y + z * z) * sr; }
      let px = T[o], pr = T[o + 1];
      for (let j = 0; j < NB; j++) {
        const q = o + j * 2, x = T[q], r = T[q + 1], n = o + Math.min(NB - 1, j + 1) * 2, ex = T[n] - px, er = T[n + 1] - pr, l = (this.lift(j) + thick) / (Math.sqrt(ex * ex + er * er) || 1);
        T[q] = x - er * l; T[q + 1] = r + ex * l; px = x; pr = r;
      }
    }
    T.copyWithin(NA * NB * 2, 0, NB * 2);
  }

  build(at) {
    const { N, side, p, q, seg } = this, line = [];
    this.skin(at);
    for (let j = 0; j < NB; j++) line.push([this.table[j * 2], this.table[j * 2 + 1]]);
    const J = Math.round(WALL * 0.5), run = line.slice(J, NB - J), len = [0];
    for (let i = 1; i < run.length; i++) len.push(len[i - 1] + Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1]));
    const L = len.at(-1), on = f => { let i = 1; while (i < run.length - 1 && len[i] < f * L) i++; const k = (f * L - len[i - 1]) / (len[i] - len[i - 1]); return [run[i - 1][0] + (run[i][0] - run[i - 1][0]) * k, run[i - 1][1] + (run[i][1] - run[i - 1][1]) * k, J + i - 1]; };
    const put = (i, [x, r, j], a) => { p[i * 3] = x; p[i * 3 + 1] = r * Math.cos(a); p[i * 3 + 2] = r * Math.sin(a); seg[i] = clamp(j, 0, NB - 2); this.far[i] = r + (i < 2 * side ? 0.02 : 0.045); this.near[i] = i < 2 * side ? r * 0.86 : r - 0.12; this.out[i] = i < 2 * side ? x * 0.8 : 0; };
    const P = this.pairs, tie = (a, b, l) => P.push(a, b, l), rim = on(0)[1];
    for (let s = 0; s < 2; s++) for (let i = 0; i < side; i++) { put(s * side + i, on(s), TAU * i / side); tie(s * side + i, s * side + (i + 1) % side, 2 * rim * Math.sin(Math.PI / side) * 1.012); }
    const l = L * 1.045 / (MIDS + 1);
    for (let k = 0; k < N; k++) {
      const a = TAU * k / N, o = 2 * side + k * MIDS, path = [2 * k];
      for (let m = 0; m < MIDS; m++) { put(o + m, on((m + 1) / (MIDS + 1)), a); path.push(o + m); }
      path.push(side + 2 * k);
      for (let m = 0; m <= MIDS; m++) tie(path[m], path[m + 1], l);
      this.paths.push({ path, loop: false, links: Math.round(L * 1.045 / (this.size * 0.76)) });
    }
    for (let s = 0; s < 2; s++) this.paths.push({ path: Array.from({ length: side }, (_, i) => s * side + i), loop: true, links: 2 * Math.round(TAU * rim / (this.size * 0.76) / 2) });
    this.links = this.paths.reduce((a, b) => a + b.links, 0);
    q.set(p);
    this.fresh = false;
  }

  lift(j) { const { S, sr } = this; return (j >= WALL && j < WALL + BELT ? S.depth * 0.88 : j >= WALL - 2 && j < WALL + BELT + 2 ? S.depth * 0.55 : 0.004) * sr; }

  step(h, spin, omega, alpha, gc, gs, gx, land, R, width) {
    const { p, q, n, seg, pairs, thick } = this, cS = Math.cos(spin), sS = Math.sin(spin), aC = gc * cS - gs * sS, aS = gc * sS + gs * cS, h2 = h * h, ww = omega * omega;
    const keep = 1 - 2.2 * h, lim = 0.06, tC = Math.cos(2 * omega * h) * keep, tS = Math.sin(2 * omega * h) * keep;
    for (let i = 0; i < n; i++) {
      const o = i * 3, vx = clamp((p[o] - q[o]) * keep, -lim, lim), uc = clamp(p[o + 1] - q[o + 1], -lim, lim), us = clamp(p[o + 2] - q[o + 2], -lim, lim), vc = uc * tC - us * tS, vs = uc * tS + us * tC;
      q[o] = p[o]; q[o + 1] = p[o + 1]; q[o + 2] = p[o + 2];
      const c = p[o + 1], s = p[o + 2];
      p[o] += vx + gx * h2;
      p[o + 1] += vc + (aC + ww * c + alpha * s) * h2;
      p[o + 2] += vs + (aS + ww * s - alpha * c) * h2;
    }
    for (let k = 0; k < 7; k++) {
      const back = k & 1;
      for (let e = 0; e < pairs.length; e += 3) {
        const w = back ? pairs.length - 3 - e : e, a = pairs[w] * 3, b = pairs[w + 1] * 3, L = pairs[w + 2], dx = p[b] - p[a], dc = p[b + 1] - p[a + 1], ds = p[b + 2] - p[a + 2], l = Math.sqrt(dx * dx + dc * dc + ds * ds) || 1e-6;
        const g = l > L ? 0.5 * (1 - L / l) : l < 0.6 * L ? 0.12 * (1 - 0.6 * L / l) : 0;
        if (!g) continue;
        p[a] += dx * g; p[a + 1] += dc * g; p[a + 2] += ds * g; p[b] -= dx * g; p[b + 1] -= dc * g; p[b + 2] -= ds * g;
      }
      if (k === 3 || k === 6) this.touch(h, spin, land, R, width, thick, seg, k === 6);
    }
  }

  touch(h, spin, land, R, width, thick, seg, last) {
    const { p, q, n, table: T, far, near, out } = this;
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      let x = p[o], c = p[o + 1], s = p[o + 2], r = Math.sqrt(c * c + s * s) || 1e-6;
      const uc = c / r, us = s / r, r0 = r, x0 = x;
      let kn = 0, kx = 0;
      if (r > far[i]) r = far[i]; else if (r < near[i]) r = near[i];
      if (out[i] > 0 ? x < out[i] : out[i] < 0 && x > out[i]) x = out[i];
      const held = r !== r0 || x !== x0;
      let th = Math.atan2(s, c) - spin;
      th -= TAU * Math.round(th / TAU);
      let pinned = false;
      if (land) {
        const g = (th - FAN0) / DTH - 0.5, j = Math.round(g);
        if (j >= 0 && j < NS) {
          const row = clamp(Math.round((x / width + 0.5) * (NR - 1)), 0, NR - 1), d = land[row * NS + j];
          if (d > -0.055) { const top = R - d - thick * 0.8; if (r > top) { r = Math.max(top, r - 0.05); pinned = true; kn = 1; } }
        }
      }
      const e0 = (th / TAU + 0.5) * FINE, e1 = clamp(e0 | 0, 0, FINE), f0 = ROW[e1] + (ROW[e1 + 1] - ROW[e1]) * (e0 - e1), st = clamp(f0 | 0, 0, NA - 1), f = f0 - st;
      let best = 1e9, bn = 0, bm = 1, bd = 0, bj = seg[i];
      const lo = Math.max(0, bj - 3), hi = Math.min(NB - 2, bj + 3);
      let a = (st * NB + lo) * 2, b = a + NB * 2, ax = T[a] + (T[b] - T[a]) * f, ar = T[a + 1] + (T[b + 1] - T[a + 1]) * f;
      for (let j = lo; j <= hi; j++) {
        a += 2; b += 2;
        const cx = T[a] + (T[b] - T[a]) * f, cr = T[a + 1] + (T[b + 1] - T[a + 1]) * f, ex = cx - ax, er = cr - ar, l2 = ex * ex + er * er || 1e-9, t = clamp(((x - ax) * ex + (r - ar) * er) / l2, 0, 1), px = x - ax - ex * t, pr = r - ar - er * t, d2 = px * px + pr * pr;
        if (d2 < best) { const l = Math.sqrt(l2); best = d2; bn = -er / l; bm = ex / l; bd = px * bn + pr * bm; bj = j; }
        ax = cx; ar = cr;
      }
      seg[i] = bj;
      const on = bd < 0;
      if (on) { const push = Math.min(0.06, -bd); x += bn * push; r += bm * push; if (!pinned) { kn = -bm; kx = -bn; } }
      if (!on && !pinned && !held) continue;
      c = uc * r; s = us * r;
      p[o] = x; p[o + 1] = c; p[o + 2] = s;
      if (!last) continue;
      const v = ((r0 - Math.sqrt(q[o + 1] * q[o + 1] + q[o + 2] * q[o + 2])) * kn + (x0 - q[o]) * kx) / h;
      if (v > 0.4) this.slap += Math.min(16, v * v);
      const drag = on && pinned ? 1 : 0.16, vx = x - q[o], vc = c - q[o + 1], vs = s - q[o + 2], vr = vc * uc + vs * us, vt = -vc * us + vs * uc, kr = clamp(vr, -0.002, 0.002);
      const tx = vx * (1 - drag), tt = vt * (1 - drag), rr = on && pinned ? 0 : kr;
      q[o] = x - tx; q[o + 1] = c - (rr * uc - tt * us); q[o + 2] = s - (rr * us + tt * uc);
    }
  }
}

export class TyreChains {
  constructor(root, wheels) {
    this.wheels = wheels; this.root = root; this.time = 0; this.slap = 0; this.on = false;
    const cap = CAP * wheels.length, geo = link().clone(), mesh = this.mesh = new THREE.InstancedMesh(geo, steel(), cap);
    this.coat = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.coat.setUsage(THREE.DynamicDrawUsage); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aCoat', this.coat);
    mesh.name = 'chains'; mesh.visible = false; mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.keep = mesh.userData.dynamic = true;
    root.add(mesh);
    this.sets = wheels.map(() => null);
    this.was = wheels.map(() => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), a: new THREE.Vector3(), w: 0, spin: 0, seen: 0, left: 0 }));
  }

  update(v, skin, dt) {
    const { mesh } = this, on = !!v.chains;
    if (on !== this.on) { this.on = mesh.visible = on; this.sets.fill(null); for (const e of this.was) e.seen = 0; }
    this.slap = 0;
    if (!on) return;
    let count = 0;
    this.wheels.forEach((mw, i) => {
      const w = v.wheels[i], S = mw.tyre.material.userData.shape, sx = v.P.tire.width / mw.nativeW, sr = v.R / mw.nativeR;
      if (w.gone) return;
      let C = this.sets[i];
      if (!C || C.S !== S || C.sx !== sx || C.sr !== sr) C = this.sets[i] = new Ladder(S, sx, sr);
      C.pts = skin.points;
      const at = i * NA * NB * 4;
      if (C.fresh) C.build(at);
      this.move(C, this.was[i], mw, v, w, at, dt);
      count = this.draw(C, mw, v, w, i, count);
    });
    mesh.count = count;
    mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, count * 16); mesh.instanceMatrix.needsUpdate = true;
    this.coat.clearUpdateRanges(); this.coat.addUpdateRange(0, count * 4); this.coat.needsUpdate = true;
  }

  move(C, e, mw, v, w, at, dt) {
    C.slap = 0;
    if (!(dt > 0)) return false;
    _v.setFromMatrixPosition(mw.steer.matrixWorld);
    const jump = _v.distanceToSquared(e.p) > 9;
    if (e.seen > 0 && !jump) {
      _g.subVectors(_v, e.p).divideScalar(dt);
      if (e.seen > 1) { const ax = (_g.x - e.v.x) / dt, ay = (_g.y - e.v.y) / dt, az = (_g.z - e.v.z) / dt; e.a.x += (ax - e.a.x) * 0.5; e.a.y += (ay - e.a.y) * 0.5; e.a.z += (az - e.a.z) * 0.5; e.a.clampLength(0, 80); }
      e.v.copy(_g);
    } else { e.a.set(0, 0, 0); e.v.set(0, 0, 0); e.spin = w.spin; e.w = 0; }
    e.p.copy(_v); e.seen = jump ? 1 : e.seen + 1;
    mw.steer.matrixWorld.decompose(_v, _q, _g);
    _g.set(-e.a.x, -9.81 - e.a.y, -e.a.z).applyQuaternion(_q.invert());
    let turn = w.spin - e.spin;
    if (Math.abs(turn) > 3) turn = 0;
    const span = Math.min(dt, 0.04), steps = Math.max(1, Math.round(span / STEP * (this.wheels.length > 4 ? 0.6 : 1))), h = span / steps, omega = clamp(turn / dt, -90, 90), alpha = clamp((omega - e.w) / dt, -400, 400);
    C.calm = Math.abs(turn) < 2e-5 && e.a.lengthSq() < 0.04 && e.v.lengthSq() < 4e-4 ? C.calm + 1 : 0;
    e.spin = w.spin; e.w = omega;
    if (C.calm > 150) return false;
    C.skin(at);
    const land = w.contact && w.land ? w.land : null, fast = clamp(omega, -48, 48);
    for (let k = 1; k <= steps; k++) C.step(h, w.spin - turn * (1 - k / steps), fast, alpha * 0.5, -_g.y, -_g.z, _g.x, land, v.R, v.P.tire.width);
    this.slap += C.slap / (steps * C.n);
    return true;
  }

  draw(C, mw, v, w, wi, count) {
    const { p } = C, M = _m.copy(this.root.matrixWorld).invert().multiply(mw.steer.matrixWorld).elements, out = this.mesh.instanceMatrix.array, coat = this.coat.array, size = C.size, cs = Math.cos(w.spin), sn = Math.sin(w.spin), a = v.coat?.a;
    for (const { path, loop, links } of C.paths) {
      const n = path.length, segs = loop ? n : n - 1, at = i => (loop ? path[(i + n) % n] : path[clamp(i, 0, n - 1)]) * 3;
      for (let k = 0; k < links; k++) {
        if (count >= this.mesh.instanceMatrix.count) return count;
        const u = (k + 0.5) / links * segs, i = Math.min(segs - 1, u | 0), t = u - i, A = at(i - 1), B = at(i), D = at(i + 1), E = at(i + 2), t2 = t * t, t3 = t2 * t;
        const f0 = -0.5 * t3 + t2 - 0.5 * t, f1 = 1.5 * t3 - 2.5 * t2 + 1, f2 = -1.5 * t3 + 2 * t2 + 0.5 * t, f3 = 0.5 * t3 - 0.5 * t2;
        const g0 = -1.5 * t2 + 2 * t - 0.5, g1 = 4.5 * t2 - 5 * t, g2 = -4.5 * t2 + 4 * t + 0.5, g3 = 1.5 * t2 - t;
        const x = f0 * p[A] + f1 * p[B] + f2 * p[D] + f3 * p[E], c = f0 * p[A + 1] + f1 * p[B + 1] + f2 * p[D + 1] + f3 * p[E + 1], s = f0 * p[A + 2] + f1 * p[B + 2] + f2 * p[D + 2] + f3 * p[E + 2];
        let tx = g0 * p[A] + g1 * p[B] + g2 * p[D] + g3 * p[E], tc = g0 * p[A + 1] + g1 * p[B + 1] + g2 * p[D + 1] + g3 * p[E + 1], ts = g0 * p[A + 2] + g1 * p[B + 2] + g2 * p[D + 2] + g3 * p[E + 2];
        const y = -(c * cs + s * sn), z = -(s * cs - c * sn), ty0 = -(tc * cs + ts * sn), tz0 = -(ts * cs - tc * sn), tl = 1 / (Math.sqrt(tx * tx + ty0 * ty0 + tz0 * tz0) || 1);
        tx *= tl; const ty = ty0 * tl, tz = tz0 * tl, rl = 1 / (Math.sqrt(y * y + z * z) || 1), flat = loop ? 1 : clamp((Math.abs(x) / (0.5 * v.P.tire.width) - 0.8) * 3, 0, 1);
        let nx = Math.sign(x) * flat, ny = y * rl * (1 - 0.8 * flat), nz = z * rl * (1 - 0.8 * flat);
        const dt = nx * tx + ny * ty + nz * tz; nx -= dt * tx; ny -= dt * ty; nz -= dt * tz;
        const nl = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1); nx *= nl; ny *= nl; nz *= nl;
        const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx, q = k & 1 ? 0.7071 : -0.7071;
        const ux = 0.7071 * bx + q * nx, uy = 0.7071 * by + q * ny, uz = 0.7071 * bz + q * nz, wx = ty * uz - tz * uy, wy = tz * ux - tx * uz, wz = tx * uy - ty * ux, o = count * 16;
        const col = (o0, X, Y, Z, g) => { out[o0] = (M[0] * X + M[4] * Y + M[8] * Z) * g; out[o0 + 1] = (M[1] * X + M[5] * Y + M[9] * Z) * g; out[o0 + 2] = (M[2] * X + M[6] * Y + M[10] * Z) * g; };
        col(o, tx, ty, tz, size); col(o + 4, ux, uy, uz, size); col(o + 8, wx, wy, wz, size); col(o + 12, x, y, z, 1);
        out[o + 12] += M[12]; out[o + 13] += M[13]; out[o + 14] += M[14]; out[o + 3] = out[o + 7] = out[o + 11] = 0; out[o + 15] = 1;
        const e = count * 4;
        if (a) {
          let st = Math.floor((Math.atan2(s, c) / TAU + 0.5) * STATIONS) % STATIONS; if (st < 0) st += STATIONS;
          const g = (wi * STATIONS + st) * COAT;
          coat[e] = a[g + 4]; coat[e + 1] = a[g + 5]; coat[e + 2] = a[g + 6]; coat[e + 3] = a[g] * (0.75 + 0.5 * ((k * 0.618) % 1));
        } else { coat[e] = 0.2; coat[e + 1] = 0.15; coat[e + 2] = 0.1; coat[e + 3] = 0; }
        count++;
      }
    }
    return count;
  }
}
