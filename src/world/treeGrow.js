import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { CELLS, BARK, cellUV, tube, trunkTube, mergeWood, mossAt, soilAt, smooth } from './foliage.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2, GOLD = 2.399963, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;

export class Cards {
  constructor(rnd, H, crownR) { this.rnd = rnd; this.H = H; this.R = crownR; this.list = []; }
  wind(x, y, z) { return clamp(0.1 + 0.42 * Math.pow(clamp(y / this.H, 0, 1), 1.4) + 0.34 * Math.hypot(x, z) / this.R, 0, 0.92); }
  add(cell, w, h, p, dir, face, { bend = 0.1, twist = 0.08, tint = null, shade = 1, clump = null } = {}) {
    const d = dir.clone().normalize();
    const x = d.clone().cross(face);
    if (x.lengthSq() < 1e-5) x.set(d.y, -d.x, 0.001);
    x.normalize();
    const z = x.clone().cross(d).normalize();
    this.list.push({ cell, w, h, p: p.clone(), d, x, z, bend, twist: twist * (this.rnd() * 2 - 1), tint: tint || [1, 1, 1], shade, clump });
  }
  settleClumps(puff) {
    const n = new Map(), mid = V3();
    for (const c of this.list) { if (!c.clump) continue; mid.copy(c.p).addScaledVector(c.d, c.h * 0.5); if (!n.has(c.clump)) n.set(c.clump, { sum: V3(), k: 0 }); const a = n.get(c.clump); a.sum.add(mid); a.k++; }
    for (const [at, a] of n) at.copy(a.sum).divideScalar(a.k);
    for (const c of this.list) {
      if (!c.clump) continue;
      mid.copy(c.p).addScaledVector(c.d, c.h * 0.5).sub(c.clump);
      c.shade *= clamp(1 + mid.y / puff * 0.42, 0.5, 1.22);
      c.clump = c.clump.clone(); c.clump.y -= puff * 0.45;
    }
  }
  shadeAll({ cell = 0.62, k = 0.2, floor = 0.42, up = 0.65 } = {}) {
    const G = new Map(), key = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512);
    const at = (c) => [c.p.x + c.d.x * c.h * 0.5, c.p.y + c.d.y * c.h * 0.5, c.p.z + c.d.z * c.h * 0.5];
    for (const c of this.list) {
      const q = at(c).map(v => Math.floor(v / cell)), i = key(...q);
      G.set(i, (G.get(i) || 0) + c.w * c.h / (cell * cell));
    }
    for (const c of this.list) {
      const m = at(c), r = Math.hypot(m[0], m[2]) || 1e-3, ox = m[0] / r, oz = m[2] / r;
      const dirs = [[0, 1, 0, 1.5], [ox * 0.7, 0.7, oz * 0.7, 1.3], [ox, 0.1, oz, 1], [-oz * 0.75 + ox * 0.3, 0.5, ox * 0.75 + oz * 0.3, 0.8], [oz * 0.75 + ox * 0.3, 0.5, -ox * 0.75 + oz * 0.3, 0.8]];
      let open = 0, sum = 0;
      for (const [dx, dy, dz, w] of dirs) {
        let depth = 0;
        for (let s = 1; s <= 4; s++) depth += G.get(key(Math.floor((m[0] + dx * cell * s) / cell), Math.floor((m[1] + dy * cell * s) / cell), Math.floor((m[2] + dz * cell * s) / cell))) || 0;
        open += w * Math.exp(-k * depth); sum += w;
      }
      c.ao = floor + (1 - floor) * Math.pow(open / sum, up);
    }
  }
  geometry(normalAt, faceMix = 0.45) {
    const L = this.list, n = L.length, rnd = this.rnd;
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = L[i]; L[i] = L[j]; L[j] = t; }
    const pos = new Float32Array(n * 12), nor = new Float32Array(n * 12), uv = new Float32Array(n * 8), wind = new Float32Array(n * 4), col = new Float32Array(n * 12), off = new Float32Array(n * 16), idx = new (n * 4 > 65535 ? Uint32Array : Uint16Array)(n * 6);
    const N = V3(), q = V3(), c = V3();
    L.forEach((e, i) => {
      const u = e.cell.du ? e.cell : cellUV(e.cell), hw = e.w / 2, base = this.wind(e.p.x, e.p.y, e.p.z), tip = Math.min(1, base + 0.1 + 0.12 * e.h);
      c.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const top = k < 2, s = k & 1 ? 1 : -1, o = i * 4 + k;
        q.copy(e.p).addScaledVector(e.x, s * hw);
        if (top) { q.addScaledVector(e.d, e.h).addScaledVector(e.z, s * e.twist * e.h); q.y -= e.bend * e.h; }
        pos[o * 3] = q.x; pos[o * 3 + 1] = q.y; pos[o * 3 + 2] = q.z;
        c.x += q.x / 4; c.y += q.y / 4; c.z += q.z / 4;
        uv[o * 2] = u.u0 + (s > 0 ? u.du : 0); uv[o * 2 + 1] = u.v0 + (top ? u.dv : 0);
        wind[o] = top ? tip : base;
      }
      for (let k = 0; k < 4; k++) {
        const o = i * 4 + k, x = pos[o * 3], y = pos[o * 3 + 1], z = pos[o * 3 + 2];
        off[o * 4] = x - c.x; off[o * 4 + 1] = y - c.y; off[o * 4 + 2] = z - c.z; off[o * 4 + 3] = i / n;
        normalAt(x, y, z, N);
        if (e.clump) { q.set(x, y, z).sub(e.clump); if (q.lengthSq() > 1e-6) N.lerp(q.normalize(), 0.66).normalize(); }
        const sgn = Math.sign(N.dot(e.z)) || 1;
        N.addScaledVector(e.z, sgn * faceMix / (1 - faceMix)).normalize();
        nor[o * 3] = N.x; nor[o * 3 + 1] = N.y; nor[o * 3 + 2] = N.z;
        const a = (e.ao ?? 1) * e.shade;
        col[o * 3] = a * e.tint[0]; col[o * 3 + 1] = a * e.tint[1]; col[o * 3 + 2] = a * e.tint[2];
      }
      const o = i * 4;
      idx.set([o, o + 2, o + 1, o + 2, o + 3, o + 1], i * 6);
    });
    const g = new THREE.BufferGeometry(), set = (name, a, k) => g.setAttribute(name, new THREE.BufferAttribute(a, k));
    set('position', pos, 3); set('normal', nor, 3); set('uv', uv, 2); set('aWind', wind, 1); set('color', col, 3); set('aCard', off, 4);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }
}

const lattice = (x, y, z, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483629) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise3(x, y, z, s) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = (t) => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k);
  const e = (a, b) => mix(lattice(i, j + a, k + b, s), lattice(i + 1, j + a, k + b, s), u);
  return mix(mix(e(0, 0), e(1, 0), v), mix(e(0, 1), e(1, 1), v), w);
}

function colonise({ rnd, seeds, pts, step, influence, kill, jitter = 0.18, rise = 0.12, max = 90 }) {
  const X = [], par = [];
  for (const s of seeds) { X.push(s.p); par.push(s.parent); }
  const A = pts.map(p => ({ p, d: 1e9, n: -1 }));
  let from = 0;
  const sum = new Map();
  for (let it = 0; it < max && A.length; it++) {
    for (let a = A.length - 1; a >= 0; a--) {
      const t = A[a];
      for (let i = from; i < X.length; i++) { const d = t.p.distanceToSquared(X[i]); if (d < t.d) { t.d = d; t.n = i; } }
      if (t.d < kill * kill) { A[a] = A[A.length - 1]; A.pop(); }
    }
    from = X.length;
    sum.clear();
    let reach = influence * influence, any = false;
    for (const t of A) if (t.d < reach) any = true;
    if (!any) { reach = 1e9; let best = null; for (const t of A) if (!best || t.d < best.d) best = t; if (!best) break; reach = best.d + 1e-6; }
    for (const t of A) {
      if (t.d > reach) continue;
      const v = sum.get(t.n) || V3(0, 0, 0);
      const l = 1 / Math.sqrt(t.d);
      v.x += (t.p.x - X[t.n].x) * l; v.y += (t.p.y - X[t.n].y) * l; v.z += (t.p.z - X[t.n].z) * l;
      sum.set(t.n, v);
    }
    if (!sum.size) break;
    for (const [i, v] of sum) {
      v.normalize();
      if (par[i] >= 0) v.addScaledVector(X[i].clone().sub(X[par[i]]).normalize(), 0.55);
      v.x += (rnd() - 0.5) * 2 * jitter; v.y += (rnd() - 0.5) * 2 * jitter + rise; v.z += (rnd() - 0.5) * 2 * jitter;
      const p = X[i].clone().addScaledVector(v.normalize(), step);
      X.push(p); par.push(i);
    }
    if (X.length > 6000) break;
  }
  return { X, par };
}

function skeleton({ X, par }, { tip = 0.008, power = 2.35, base = null }) {
  const n = X.length, r = new Float32Array(n), kids = Array.from({ length: n }, () => []), depth = new Int16Array(n);
  for (let i = 0; i < n; i++) if (par[i] >= 0) kids[par[i]].push(i);
  for (let i = n - 1; i >= 0; i--) {
    if (!kids[i].length) { r[i] = Math.pow(tip, power); continue; }
    let s = 0, d = 0;
    for (const k of kids[i]) { s += r[k]; d = Math.max(d, depth[k] + 1); }
    r[i] = s; depth[i] = d;
  }
  for (let i = 0; i < n; i++) r[i] = Math.pow(r[i], 1 / power);
  if (base) { const k = Math.log(base / tip) / Math.log(r[0] / tip); for (let i = 0; i < n; i++) r[i] = tip * Math.pow(r[i] / tip, k); }
  return { X, par, kids, r, depth };
}

function chains(S, minR) {
  const out = [], stack = [[0, -1]];
  while (stack.length) {
    const [start, from] = stack.pop();
    const line = from >= 0 ? [from, start] : [start];
    let i = start;
    for (;;) {
      const ks = S.kids[i];
      if (!ks.length) break;
      let main = ks[0];
      for (const k of ks) if (S.r[k] > S.r[main]) main = k;
      for (const k of ks) if (k !== main) stack.push([k, i]);
      line.push(main); i = main;
    }
    if (S.r[line[from >= 0 ? 1 : 0]] >= minR) out.push({ line, side: from >= 0 });
  }
  return out;
}

function branchTubes(S, { minR, every, tile, sides, windAt, look }) {
  const out = [];
  for (const { line, side } of chains(S, minR)) {
    const P = [], R = [];
    const r0 = S.r[line[side ? 1 : 0]];
    for (let j = 0; j < line.length; j++) {
      const i = line[j], last = j === line.length - 1;
      const cut = S.r[i] < minR * 0.6 && j > 1;
      if (!(j === 0 || (side && j === 1) || last || cut || j % every === 0)) continue;
      P.push(S.X[i].clone()); R.push(side && j === 0 ? r0 * 1.05 : S.r[i]);
      if (cut) break;
    }
    if (P.length < 2) continue;
    out.push(tube(P, R, sides(r0), tile, (t, p) => windAt(p.x, p.y, p.z), { look }));
  }
  return out;
}

function spray(C, cell, photos, rnd) {
  if (!photos) return (w, h, ...rest) => C.add(cell, w, h, ...rest);
  return (w, h, p, d, face, more) => {
    const { uv, r } = photos[Math.floor(rnd() * photos.length)], long = h * 1.25;
    C.add(uv, long * (r[1] - r[0]) / (r[3] - r[2]), long, p, d, face, more);
  };
}

const hang = (a, y) => V3(Math.cos(a), y, Math.sin(a));

export function buildSpruce(seed, H = 17, { slim = 0.175, low = 0.1, gap = 0.2, scan = null } = {}) {
  const rnd = mulberry32(seed), R = (a, b) => a + (b - a) * rnd();
  const lean = new THREE.Vector2(R(-0.2, 0.2), R(-0.2, 0.2)), pts = [], rr = [];
  const axis = (y) => { const t = y / H; return V3(lean.x * t * t, y, lean.y * t * t); };
  for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(axis(H * t)); rr.push(0.02 + 0.25 * Math.pow(1 - t, 1.1) * (H / 17)); }
  const trunk = trunkTube(pts, rr, 14, BARK.spruce, (t) => 0.1 + 0.42 * Math.pow(t, 1.4),
    { k: 0.95, h: 1.3 * H / 17, lobes: 5, w: 0.3, wob: 0.035, seed: seed * 7 + 1 },
    (i, a, n, p) => [0, mossAt(p.y, n, 0.9, 1.6), soilAt(p.y)]);
  const maxR = H * slim, C = new Cards(rnd, H, maxR), sticks = [], leaf = spray(C, CELLS.spruce, scan && scan.fir, rnd);
  const y0 = H * low, y1 = H - 0.35;
  const stick = (P, r0, sides = 3) => sticks.push(tube(P, P.map((_, i) => mix(r0, 0.006, i / (P.length - 1))), sides, BARK.spruce, (t, p) => C.wind(p.x, p.y, p.z)));
  const lobes = [0, 1, 2].map(k => ({ a: R(0, TAU), y: R(0.1, 0.8), s: R(0.1, gap) }));
  let a = R(0, TAU);
  for (let y = y0; y < y1;) {
    const t = (y - y0) / (y1 - y0);
    a += GOLD + R(-0.3, 0.3);
    let L = maxR * Math.pow(1 - t, 0.82) * mix(0.72, 1, smooth(0, 0.16, t)) * R(0.74, 1.12) + 0.16;
    for (const l of lobes) { const da = Math.cos(a - l.a); if (da > 0.3) L *= 1 - l.s * da * Math.exp(-(((t - l.y) / 0.16) ** 2)); }
    const e0 = mix(-0.16, 0.95, Math.pow(t, 1.35)) + R(-0.12, 0.12), sag = mix(0.16, 0.05, t) * (3 / Math.max(1, L)) ** 0.4, lift = mix(0.3, 0.05, t);
    const o = axis(y), dir = V3(Math.cos(a), 0, Math.sin(a)), side = V3(-dir.z, 0, dir.x), crook = R(-0.12, 0.12);
    const at = (s) => { const u = s / L; return o.clone().addScaledVector(dir, s * Math.cos(e0 * 0.8)).addScaledVector(side, crook * s * u).add(V3(0, Math.sin(e0) * s - sag * s * s * 0.5 + lift * L * 0.32 * u ** 4, 0)); };
    const tan = (s) => at(Math.min(L, s + 0.05)).sub(at(Math.max(0, s - 0.05))).normalize();
    if (L > 0.7) stick(L > 1.6 ? [at(0), at(L * 0.35), at(L * 0.7), at(L * 0.96)] : [at(0), at(L * 0.9)], 0.012 + L * 0.0095);
    const inner = smooth(0.02, 0.3, t) * 0.12;
    const first = Math.max(0.12, L * (0.3 - inner));
    const gapS = mix(0.36, 0.3, t);
    for (let s = first, k = 0; s < L - 0.12; s += gapS * R(0.85, 1.2), k++) {
      const p = at(s), T = tan(s), u = s / L;
      const len = clamp((L - s) * 0.55 + 0.34, 0.42, 1.05) * R(0.85, 1.12);
      for (const sg of [-1, 1]) {
        if (rnd() < 0.08) continue;
        const d = T.clone().multiplyScalar(0.62).addScaledVector(side, sg * R(0.7, 0.95)); d.y -= R(0.12, 0.42);
        const f = V3(R(-0.35, 0.35), 1, R(-0.35, 0.35)).addScaledVector(side, sg * 0.35);
        leaf(len * 0.82, len, p, d, f, { bend: 0.14, shade: mix(0.66, 1, smooth(0.15, 0.8, u)), tint: [1 + 0.06 * u, 1 + 0.05 * u, 1] });
      }
      if (k % 2 === 0) {
        const hl = clamp(len * 0.95, 0.4, 0.95), d = T.clone().multiplyScalar(0.5).add(V3(0, -0.85, 0)).addScaledVector(side, R(-0.3, 0.3));
        leaf(hl * 0.95, hl, p, d, side.clone().multiplyScalar(rnd() < 0.5 ? -1 : 1).addScaledVector(dir, R(-0.5, 0.5)), { bend: 0, shade: mix(0.55, 0.92, u) });
      }
    }
    const tl = clamp(L * 0.45, 0.4, 0.95);
    leaf(tl * 0.8, tl, at(L - tl * 0.45), tan(L * 0.9), V3(R(-0.3, 0.3), 1, R(-0.3, 0.3)), { bend: 0.03, tint: [1.12, 1.1, 0.94] });
    if (L > 0.9) leaf(tl * 0.8, tl, at(L - tl * 0.5), tan(L * 0.9), side.clone().add(V3(0, 0.35, 0)), { bend: 0.05, tint: [1.06, 1.05, 0.97] });
    y += (y1 - y0) / (H * 8.2) * mix(0.8, 1.35, t) * R(0.7, 1.3);
  }
  for (let y = H * 0.035; y < y0 + H * 0.05; y += R(0.12, 0.3)) {
    const b = R(0, TAU), l = R(0.35, 1.3), o = axis(y);
    stick([o, o.clone().add(hang(b, R(-0.35, 0.05)).multiplyScalar(l * 0.55)), o.clone().add(hang(b + R(-0.2, 0.2), R(-0.5, -0.1)).multiplyScalar(l))], R(0.008, 0.016));
  }
  const tipP = axis(H - 0.75);
  for (let k = 0; k < 3; k++) leaf(0.4, 0.85, tipP, V3(R(-0.05, 0.05), 1, R(-0.05, 0.05)), hang(k * 1.05, 0), { bend: 0, twist: 0, tint: [1.1, 1.1, 0.95] });
  C.shadeAll({ cell: 0.6, k: 0.16, floor: 0.4 });
  const crown = C.geometry((x, y, z, N) => { const r = Math.hypot(x, z); return N.set(x, 0.35 * r + 0.12, z).normalize(); }, 0.4);
  return { trunk: mergeWood([trunk, ...sticks]), crown, height: H, crownR: maxR * 1.05, trunkR: rr[0] * 1.25, crownBase: y0 };
}

export function buildPine(seed, H = 19, { from = 0.52, spread = 1 } = {}) {
  const rnd = mulberry32(seed), R = (a, b) => a + (b - a) * rnd();
  const pts = [], rr = [], b1 = R(0, TAU), b2 = R(0, TAU);
  const axis = (y) => { const t = y / H; return V3(0.32 * Math.cos(b1) * Math.sin(t * 2.6) + 0.22 * Math.cos(b2) * Math.sin(t * 6) * t, y, 0.32 * Math.sin(b1) * Math.sin(t * 2.6) + 0.22 * Math.sin(b2) * Math.sin(t * 6) * t); };
  for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(axis(H * t)); rr.push(0.028 + 0.207 * Math.pow(1 - t, 0.9) * (H / 19)); }
  const top = (p, a) => smooth(0.26 * H, 0.5 * H, p.y + 0.05 * H * Math.sin(a * 2 + seed));
  const trunk = trunkTube(pts, rr, 12, BARK.pine, (t) => 0.1 + 0.42 * Math.pow(t, 1.4),
    { k: 0.6, h: 0.9, lobes: 4, w: 0.36, wob: 0.045, seed: seed * 7 + 1 },
    (i, a, n, p) => [top(p, a), mossAt(p.y, n, 0.35, 0.8), soilAt(p.y)]);
  const y0 = H * from, y1 = H - 0.5, maxR = Math.min(3.9, H * 0.2) * spread, C = new Cards(rnd, H, maxR), sticks = [];
  const look = { look: () => [1, 0, 0] };
  const stick = (P, r0, r1, sides) => sticks.push(tube(P, P.map((_, i) => mix(r0, r1, i / (P.length - 1))), sides, BARK.pine, (t, p) => C.wind(p.x, p.y, p.z), look));
  const pad = (P, size) => {
    const end = P[P.length - 1], mid = end.clone().add(V3(0, -size * 0.35, 0)), along = end.clone().sub(P[0]).normalize();
    const shoots = Math.round(3 + size * 2.2);
    for (let q = 0; q < shoots; q++) {
      const f = Math.pow((q + 0.5) / shoots, 0.6), i = f * (P.length - 1), j = Math.min(P.length - 2, Math.floor(i)), a = q * GOLD + R(-0.5, 0.5);
      const from = P[j].clone().lerp(P[j + 1], i - j), d = V3(Math.cos(a), R(0.12, 0.62), Math.sin(a)).addScaledVector(along, 0.7 * f).normalize(), l = size * R(0.42, 0.72);
      for (let c = 0; c < 3; c++) {
        const s = R(0.46, 0.7) * (c ? 1 : 0.9), at = from.clone().addScaledVector(d, l * c * 0.5);
        at.y += R(-0.04, 0.05) - 0.12 * l * c * c * 0.25;
        const turn = d.clone().add(V3(R(-0.55, 0.55), R(0, 0.75), R(-0.55, 0.55)));
        C.add(CELLS.pine, s, s, at, turn, V3(R(-1, 1), R(0.1, 1), R(-1, 1)), { bend: 0.06, clump: mid, shade: mix(0.74, 1, c / 2), tint: [mix(0.96, 1.08, rnd()), 1, mix(0.9, 1.05, rnd())] });
      }
    }
  };
  const n = Math.round(15 + (H - y0) * 0.55);
  let a = R(0, TAU);
  for (let k = 0; k < n; k++) {
    const t = (k + R(-0.3, 0.3)) / n, y = mix(y0, y1, clamp(t, 0, 1)), o = axis(y);
    a += GOLD + R(-0.4, 0.4);
    const L = maxR * mix(0.62, 1, smooth(0, 0.25, t)) * Math.pow(1 - clamp(t, 0, 1), 0.45) * R(0.62, 1.12) + 0.5;
    let e = mix(0.02, 1.0, Math.pow(clamp(t, 0, 1), 1.3)) + R(-0.15, 0.25), h = a;
    const P = [o], segs = L > 2 ? 5 : 4;
    for (let s = 1; s <= segs; s++) {
      h += R(-0.32, 0.32); e += R(-0.1, 0.24);
      const p = P[s - 1].clone().add(V3(Math.cos(h) * Math.cos(e), Math.sin(e), Math.sin(h) * Math.cos(e)).multiplyScalar(L / segs));
      P.push(p);
    }
    const r0 = 0.018 + L * 0.017;
    stick(P, r0, 0.012, 5);
    pad(P.slice(-3), R(0.95, 1.35) * mix(0.75, 1, L / maxR));
    const subs = L > 2.4 ? 4 : L > 1.6 ? 3 : 2;
    for (let q = 0; q < subs; q++) {
      const i = mix(1.2, segs - 0.6, (q + R(0.1, 0.9)) / subs), j = Math.min(segs - 1, Math.floor(i)), b = P[j].clone().lerp(P[j + 1], i - j);
      const sa = h + (q % 2 ? 1 : -1) * R(0.6, 1.25), sl = (L * (1 - i / segs) * 0.6 + 0.45) * R(0.8, 1.2), se = R(0.05, 0.6);
      const m = b.clone().add(V3(Math.cos(sa), se * 0.5, Math.sin(sa)).multiplyScalar(sl * 0.55)), f = b.clone().add(V3(Math.cos(sa + R(-0.3, 0.3)), se, Math.sin(sa + R(-0.3, 0.3))).multiplyScalar(sl));
      stick([b, m, f], r0 * 0.5, 0.01, 3);
      pad([b.clone().lerp(m, 0.7), m, f], R(0.75, 1.15));
    }
  }
  pad([axis(H - 1.7), axis(H - 1.1), axis(H - 0.6)], 1.25);
  for (let y = H * 0.18; y < y0; y += R(0.35, 1.3)) {
    const b = R(0, TAU), l = R(0.25, 1.5) * mix(0.5, 1, y / y0), o = axis(y);
    stick([o, o.clone().add(hang(b, R(-0.15, 0.2)).multiplyScalar(l * 0.55)), o.clone().add(hang(b + R(-0.35, 0.35), R(-0.35, 0.15)).multiplyScalar(l))], R(0.012, 0.028), 0.006, 3);
  }
  C.shadeAll({ cell: 0.6, k: 0.2, floor: 0.42 });
  const cy = (y0 + H) / 2;
  const crown = C.geometry((x, y, z, N) => N.set(x, (y - cy) * 0.55 + 0.9, z).normalize(), 0.4);
  return { trunk: mergeWood([trunk, ...sticks]), crown, height: H, crownR: maxR * 1.15, trunkR: rr[0], crownBase: y0 - 0.4 };
}

export function buildBirch(seed, H = 13) {
  const rnd = mulberry32(seed), R = (a, b) => a + (b - a) * rnd();
  const b1 = R(0, TAU), axis = (y) => { const t = y / H; return V3(Math.cos(b1) * 0.5 * t * t + 0.1 * Math.sin(t * 7), y, Math.sin(b1) * 0.5 * t * t + 0.1 * Math.cos(t * 6) - 0.1); };
  const pts = [], rr = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(axis(H * t)); rr.push(0.014 + 0.146 * Math.pow(1 - t, 0.95)); }
  const foot = (p, a) => 1 - smooth(0.2, 1.5, p.y - 0.3 * Math.sin(a + seed) - 0.15 * Math.sin(a * 3 + seed * 2));
  const trunk = trunkTube(pts, rr, 12, BARK.birch, (t) => 0.1 + 0.42 * Math.pow(t, 1.4),
    { k: 0.5, h: 0.7, lobes: 4, w: 0.4, wob: 0.035, seed: seed * 7 + 1 },
    (i, a, n, p) => [foot(p, a), mossAt(p.y, n, 0.3, 0.6), soilAt(p.y)]);
  const y0 = H * 0.24, maxR = H * 0.16, C = new Cards(rnd, H, maxR * 1.25), sticks = [];
  const stick = (P, r0, r1, sides, dark) => sticks.push(tube(P, P.map((_, i) => mix(r0, r1, i / (P.length - 1))), sides, BARK.birch, (t, p) => C.wind(p.x, p.y, p.z), { look: (i) => [Math.min(1, dark + i * 0.25), 0, 0] }));
  const curtain = (p, out, len, shade) => {
    let q = p.clone(), d = out.clone().multiplyScalar(0.6).add(V3(0, -0.35, 0));
    const m = Math.max(1, Math.round(len / 0.5)), clump = V3();
    for (let k = 0; k < m; k++) {
      d.y -= 0.55; d.normalize();
      const s = R(0.52, 0.74);
      for (let c = 0; c < 3; c++) C.add(CELLS.birch, s * 0.92, s, q, d.clone().add(V3(R(-0.35, 0.35), R(-0.2, 0.2), R(-0.35, 0.35))), hang(R(0, TAU), R(-0.1, 0.5)), { bend: 0.05, twist: 0.14, shade, clump, tint: [mix(0.64, 0.8, rnd()), 0.76, mix(0.78, 0.94, rnd())] });
      q = q.clone().addScaledVector(d, s * 0.68);
    }
  };
  const n = 30;
  let a = R(0, TAU);
  for (let k = 0; k < n; k++) {
    const t = (k + R(-0.3, 0.3)) / n, tc = clamp(t, 0, 1), y = mix(y0, H - 0.5, Math.pow(tc, 0.92)), o = axis(y);
    a += GOLD + R(-0.4, 0.4);
    const L = maxR * (0.42 + 0.95 * Math.sin(Math.PI * Math.pow(mix(0.16, 0.96, tc), 0.8))) * R(0.75, 1.15) + 0.25;
    let e = R(0.72, 1.05), h = a;
    const P = [o], segs = 5;
    for (let s = 1; s <= segs; s++) {
      h += R(-0.16, 0.16); e -= mix(0.02, 0.3, s / segs) * mix(1.1, 0.7, tc);
      P.push(P[s - 1].clone().add(V3(Math.cos(h) * Math.cos(e), Math.sin(e), Math.sin(h) * Math.cos(e)).multiplyScalar(L * 1.18 / segs)));
    }
    const r0 = 0.01 + L * 0.0115;
    stick(P, r0, 0.006, 4, 0.05 + 0.3 * tc);
    const out = V3(Math.cos(h), 0, Math.sin(h));
    curtain(P[segs], out, R(0.7, 1.5), 1);
    curtain(P[segs].clone().lerp(P[segs - 1], 0.5), out, R(0.5, 1.1), 0.95);
    for (let q = 0; q < 8; q++) {
      const i = mix(0.9, segs - 0.4, (q + R(0.1, 0.9)) / 8), j = Math.min(segs - 1, Math.floor(i)), b = P[j].clone().lerp(P[j + 1], i - j);
      const sa = h + (q % 2 ? 1 : -1) * R(0.5, 1.3), sl = (L * (1 - i / segs) * 0.55 + 0.35) * R(0.8, 1.25), sd = V3(Math.cos(sa), R(0, 0.5), Math.sin(sa)), f = b.clone().addScaledVector(sd, sl);
      if (sl > 0.5) stick([b, f], r0 * 0.42, 0.005, 3, 0.7);
      curtain(f, sd.setY(0).normalize(), R(0.55, 1.25), mix(0.82, 1, i / segs));
      C.add(CELLS.birch, 0.72, 0.78, b, V3(Math.cos(sa), R(0.1, 0.9), Math.sin(sa)), hang(R(0, TAU), 0.6), { bend: 0.12, twist: 0.14, shade: 0.86, tint: [0.68, 0.76, 0.84] });
    }
  }
  for (let k = 0; k < 5; k++) C.add(CELLS.birch, 0.6, 0.8, axis(H - 0.75), V3(R(-0.5, 0.5), 1, R(-0.5, 0.5)), hang(k * 1.3, 0.2), { bend: 0.05, tint: [0.76, 0.82, 0.84] });
  C.settleClumps(0.9);
  C.shadeAll({ cell: 0.65, k: 0.2, floor: 0.34 });
  const cy = H * 0.58;
  const crown = C.geometry((x, y, z, N) => N.set(x, (y - cy) * 0.35 + 0.7, z).normalize(), 0.42);
  return { trunk: mergeWood([trunk, ...sticks]), crown, height: H, crownR: maxR * 1.25, trunkR: 0.16, crownBase: y0 };
}

function buildCrownTree(seed, H, o) {
  const rnd = mulberry32(seed), R = (a, b) => a + (b - a) * rnd();
  const fork = H * o.fork, lean = V3(R(-0.3, 0.3), 0, R(-0.3, 0.3)).multiplyScalar(H / 10);
  const axis = (y) => { const t = y / fork; return V3(lean.x * t * t + 0.05 * Math.sin(t * 5 + seed), y, lean.z * t * t + 0.05 * Math.cos(t * 4 + seed) - 0.05); };
  const seeds = [], tn = Math.max(4, Math.round(fork / o.step));
  for (let i = 0; i <= tn; i++) seeds.push({ p: axis(fork * i / tn), parent: i - 1 });
  const cy = H * o.mid, ry = H - cy, rd = cy - fork * o.under, C0 = V3(lean.x * 1.2, cy, lean.z * 1.2);
  const bumps = Array.from({ length: o.bumps }, (_, k) => { const y = 1 - (k + 0.5) / o.bumps * 1.55, r = Math.sqrt(Math.max(0, 1 - y * y)), a = k * GOLD + R(-0.4, 0.4); return { d: V3(Math.cos(a) * r, y, Math.sin(a) * r), s: R(0.74, 1.02), w: R(0.3, 0.52) }; });
  const pts = [], v = V3();
  if (o.scan) {
    const c = o.scan.crown, low = cy - rd * 0.8, all = c.length / 3;
    for (const [turn, dx, dy, dz, size] of o.boughs) {
      const ca = Math.cos(turn), sa = Math.sin(turn), each = Math.ceil(o.points / o.boughs.length);
      for (let k = 0; k < each; k++) {
        const i = Math.floor((k + rnd()) / each * all) * 3, x = c[i] / 100 * size, y = c[i + 1] / 100 * size, z = c[i + 2] / 100 * size;
        const top = clamp((y + dy - 0.5) / 0.55, 0, 1), dome = o.rx * mix(1, Math.sqrt(1 - top * top), 0.75);
        pts.push(V3(C0.x + (x * ca - z * sa + dx) * dome, low + (y + dy) * (H - low), C0.z + (x * sa + z * ca + dz) * dome));
      }
    }
  }
  for (let tries = 0; pts.length < o.points && tries < o.points * 30; tries++) {
    v.set(R(-1, 1), R(-1, 1), R(-1, 1));
    const l = v.length();
    if (l > 1 || l < 0.05) continue;
    let edge = 0.66;
    for (const b of bumps) { const c = v.dot(b.d) / l; edge = Math.max(edge, b.s * Math.exp(-(1 - c) / (b.w * b.w * 0.5)) ); }
    const s = l / edge;
    if (s > 1 || rnd() > 0.12 + 0.88 * Math.pow(s, 1.6)) continue;
    if (noise3(v.x * o.rx / o.clump, v.y * ry / o.clump * 1.25, v.z * o.rx / o.clump, seed) < o.voids) continue;
    pts.push(V3(C0.x + v.x * o.rx, cy + (v.y > 0 ? v.y * ry : v.y * rd), C0.z + v.z * o.rx));
  }
  const S = skeleton(colonise({ rnd, seeds, pts, step: o.step, influence: o.influence, kill: o.kill, jitter: o.jitter, rise: o.rise }), { tip: 0.007, power: 2.3, base: o.r });
  const C = new Cards(rnd, H, o.rx);
  const look = (i, a, n, p) => [0, Math.max(p.y < 1.6 ? mossAt(p.y, n, 0.8, 1.4) : 0, 0.55 * Math.max(0, n.y - 0.25)), soilAt(p.y)];
  const trunkLine = [];
  let i = 0;
  while (S.X[i].y < fork - 1e-3 && i <= tn) { trunkLine.push(i); i++; }
  trunkLine.push(tn);
  const trunk = trunkTube(trunkLine.map(k => S.X[k].clone()), trunkLine.map(k => S.r[k]), o.sides, o.tile, (t) => 0.1 + 0.2 * t,
    { k: o.flare, h: o.flareH, lobes: o.lobes, w: 0.32, wob: 0.07, seed: seed * 7 + 1 }, look);
  const wood = branchTubes(S, { minR: o.minR, every: 2, tile: o.tile, sides: (r) => r > 0.09 ? 9 : r > 0.04 ? 6 : r > 0.02 ? 4 : 3, windAt: (x, y, z) => C.wind(x, y, z), look: (i, a, n, p) => p.y < fork * 0.96 ? look(i, a, n, p) : [0, 0.5 * Math.max(0, n.y - 0.3), 0] });
  const T = V3(), out = V3(), f = V3(), boughs = new Map();
  for (let k = tn + 1; k < S.X.length; k++) {
    if (S.depth[k] > o.leafDepth) continue;
    const p = S.X[k], tip = !S.kids[k].length;
    T.copy(p).sub(S.X[S.par[k]]).normalize();
    out.copy(p).sub(C0); out.y *= 0.8; out.normalize();
    const m = tip ? o.tipCards : Math.floor(o.twig + rnd());
    let b = k;
    while (S.par[b] > tn && S.depth[b] < o.bough) b = S.par[b];
    if (!boughs.has(b)) boughs.set(b, V3());
    const clump = boughs.get(b);
    for (let c = 0; c < m; c++) {
      const d = T.clone().multiplyScalar(tip && !c ? 1 : 0.45).add(V3(R(-1, 1), R(-0.75, 0.6), R(-1, 1)).multiplyScalar(tip && !c ? 0.25 : 0.8)).addScaledVector(out, 0.25);
      f.copy(out).multiplyScalar(0.8).add(V3(R(-0.8, 0.8), R(0, 1.1), R(-0.8, 0.8)));
      const s = o.leaf * R(0.82, 1.2);
      C.add(rnd() < o.mix ? o.cell2 : o.cell, s, s, p.clone().addScaledVector(d.normalize(), -s * 0.12), d, f, { bend: 0.12, twist: 0.12, tint: [mix(0.76, 0.94, rnd()), 0.8, mix(0.76, 0.9, rnd())], clump });
    }
  }
  C.settleClumps(o.puff);
  C.shadeAll({ cell: o.leaf * 0.8, k: o.dark, floor: o.floor });
  const crown = C.geometry((x, y, z, N) => N.set((x - C0.x) / o.rx, (y - cy) / ry * 0.9 + 0.25, (z - C0.z) / o.rx).normalize(), 0.42);
  return { trunk: mergeWood([trunk, ...wood]), crown, height: H, crownR: o.rx, trunkR: o.r, crownBase: Math.max(fork * 0.85, cy - rd) };
}

export const buildApple = (seed, H = 8, crab = false, scan = null) => buildCrownTree(seed, H, {
  scan, boughs: [[crab ? 2.1 : 0, 0, 0, 0, 1]],
  fork: 0.22, mid: 0.58, under: 0.95, rx: H * 0.44, bumps: 26, clump: 1.15, voids: 0.44, points: 2400, step: 0.17, influence: 1.1, kill: 0.23, jitter: 0.26, rise: 0.05, r: 0.021 * H + 0.068,
  sides: 12, tile: BARK.oak.map(x => x * 0.6), flare: 0.55, flareH: 0.55, lobes: 4, minR: 0.0125, leafDepth: 4, tipCards: 4, twig: 1, leaf: 0.6, bough: 7, puff: 0.7, dark: 0.42, floor: 0.2, mix: 0.12, cell: crab ? CELLS.apple2 : CELLS.apple, cell2: crab ? CELLS.apple : CELLS.apple2,
});
export const buildOak = (seed, H = 12, scan = null) => buildCrownTree(seed, H, {
  scan, boughs: [[0.4, -0.12, 0.2, 0.06, 0.84], [2.6, 0.24, 0.02, -0.16, 0.76], [4.4, 0.02, -0.04, 0.28, 0.72]],
  fork: 0.23, mid: 0.56, under: 1.05, rx: H * 0.46, bumps: 34, clump: 1.75, voids: 0.45, points: 4200, step: 0.25, influence: 1.6, kill: 0.33, jitter: 0.34, rise: 0.02, r: 0.1 + H * 0.03,
  sides: 16, tile: BARK.oak, flare: 1.0, flareH: 1.4, lobes: 6, minR: 0.017, leafDepth: 4, tipCards: 4, twig: 1, leaf: 0.74, bough: 8, puff: 1.1, dark: 0.42, floor: 0.2, mix: 0.3, cell: CELLS.oak, cell2: CELLS.oak2,
});

export function buildDead(seed, H = 11) {
  const rnd = mulberry32(seed), R = (a, b) => a + (b - a) * rnd();
  const b1 = R(0, TAU), axis = (y) => { const t = y / H; return V3(Math.cos(b1) * 0.35 * Math.sin(t * 2.4), y, Math.sin(b1) * 0.35 * Math.sin(t * 2.4)); };
  const pts = [], rr = [], top = H * 0.93;
  for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(axis(top * t)); rr.push(0.05 + 0.18 * Math.pow(1 - t, 1.05)); }
  const bare = (p, a) => smooth(0.15, 1.6, p.y - 0.45 * Math.sin(a * 2 + seed) - 0.25 * Math.sin(a * 5 + seed * 3));
  const parts = [trunkTube(pts, rr, 12, BARK.pine, (t) => 0.1 + 0.3 * t, { k: 0.55, h: 0.75, lobes: 4, w: 0.38, wob: 0.06, seed: seed * 7 + 1 }, (i, a, n, p) => [bare(p, a), mossAt(p.y, n, 0.6, 1.0), soilAt(p.y)])];
  const C = new Cards(rnd, H, 2.4), look = { look: () => [1, 0, 0] };
  const spike = axis(top);
  for (let k = 0; k < 4; k++) parts.push(tube([spike.clone().add(V3(R(-0.03, 0.03), -0.3, R(-0.03, 0.03))), spike.clone().add(V3(R(-0.06, 0.06), R(0.2, 0.75), R(-0.06, 0.06)))], [0.03, 0.004], 3, BARK.pine, () => 0.4, look));
  let a = R(0, TAU);
  for (let k = 0; k < 26; k++) {
    const y = H * mix(0.22, 0.9, (k + rnd()) / 26), o = axis(y), L = R(0.35, 2.5) * (1.1 - y / H * 0.6);
    a += GOLD + R(-0.4, 0.4);
    let e = R(-0.25, 0.35), h = a;
    const P = [o];
    for (let s = 1; s <= 4; s++) { h += R(-0.3, 0.3); e += R(-0.28, 0.16); P.push(P[s - 1].clone().add(V3(Math.cos(h) * Math.cos(e), Math.sin(e), Math.sin(h) * Math.cos(e)).multiplyScalar(L / 4))); }
    parts.push(tube(P, [0.034, 0.026, 0.019, 0.013, 0.005].map(r => r * (0.7 + L * 0.35)), 4, BARK.pine, (t, p) => C.wind(p.x, p.y, p.z), look));
    if (L > 0.9) for (let q = 1; q < 4; q++) {
      const b = P[q].clone().lerp(P[q + 1], rnd()), sa = h + (q % 2 ? 1 : -1) * R(0.5, 1.2), sl = L * R(0.18, 0.4);
      parts.push(tube([b, b.clone().add(V3(Math.cos(sa), R(-0.4, 0.3), Math.sin(sa)).multiplyScalar(sl))], [0.011, 0.004], 3, BARK.pine, (t, p) => C.wind(p.x, p.y, p.z), look));
    }
    if (L > 1.1) C.add(CELLS.twigs, L * 0.6, L * 0.7, P[2], P[4].clone().sub(P[2]), V3(R(-0.4, 0.4), 1, R(-0.4, 0.4)), { bend: 0.1, shade: 0.9 });
  }
  const crown = C.geometry((x, y, z, N) => N.set(x, 0.6, z).normalize(), 0.5);
  return { trunk: mergeWood(parts), crown, height: H, crownR: 2.2, trunkR: rr[0], crownBase: H * 0.3 };
}
