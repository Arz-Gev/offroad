import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { Cards } from './treeGrow.js';
import { BARK, tube, trunkTube, mergeWood, mossAt, soilAt, smooth } from './foliage.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const mix = (a, b, t) => a + (b - a) * t;

export function loadTreeScans(base) {
  const get = (f) => fetch(`${base}trees/${f}`).then(r => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r; });
  return Promise.all([
    get('conifers.bin').then(r => r.arrayBuffer()),
    get('conifers.webp').then(r => r.blob()).then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })),
  ]).then(([bin, photo]) => readScans(bin, photo)).catch(e => { console.warn('scanned trees unavailable, grown ones stand in', e); return null; });
}

export function readScans(bin, photo) {
  const n = new DataView(bin).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, n))), o = 4 + n;
  const uv = ({ px: [x, y, w, h] }) => ({ u0: x / head.w, v0: 1 - (y + h) / head.h, du: w / head.w, dv: h / head.h });
  const cards = head.protos.map(p => ['top', 'side'].map(k => ({ uv: uv(p[k]), r: p[k].r })));
  const trees = head.trees.map(t => ({
    name: t.name, height: t.height, line: t.line, n: t.n,
    twig: new Int16Array(bin, o + t.twig, t.n * 4), turn: new Int16Array(bin, o + t.turn, t.n * 4), kind: new Uint8Array(bin, o + t.kind, t.n),
    big: new Int16Array(bin, o + t.bigAt, t.big * 20), small: new Int16Array(bin, o + t.smallAt, t.small * 12),
  }));
  return { photo, grid: { W: head.w, H: head.h, rects: head.protos.flatMap(p => p.cells) }, cards, trees, fir: cards.slice(0, 4).map(c => c[0]), crown: new Int8Array(bin, o + head.crown.at, head.crown.n * 3) };
}

export function scanTree(scan, name, seed, H, o) {
  const T = scan.trees.find(t => t.name === name), rnd = mulberry32(seed), sy = H / T.height, R = o.crownR;
  let far = [];
  for (let i = 0; i < T.n; i++) far.push(Math.hypot(T.twig[i * 4], T.twig[i * 4 + 2]) / 1000);
  far.sort((a, b) => a - b);
  const sx = R / far[Math.floor(far.length * 0.97)], C = new Cards(rnd, H, R);
  const L = T.line, lineAt = (y) => { const f = Math.min(L.length - 1.001, Math.max(0, (y / sy - L[0][1]) / (L[L.length - 1][1] - L[0][1]) * (L.length - 1))), i = Math.floor(f), u = f - i; return [mix(L[i][0], L[i + 1][0], u), mix(L[i][2], L[i + 1][2], u)]; };
  const pull = (x, y, z) => { const c = lineAt(y * sy), k = sx * (1 - o.close * smooth(0.68, 1, y / T.height)); return V3(c[0] * o.lean + (x - c[0]) * k, y * sy, c[1] * o.lean + (z - c[1]) * k); };
  const pts = [], rr = [], nT = 14;
  for (let i = 0; i <= nT; i++) { const t = i / nT, y = H * t * o.stem, c = lineAt(y); pts.push(V3(c[0] * o.lean, y, c[1] * o.lean)); rr.push(o.tip + o.trunkR * Math.pow(1 - t, o.taper)); }
  const windT = (t) => 0.1 + 0.42 * Math.pow(t, 1.4);
  const parts = [trunkTube(pts, rr, 14, BARK[o.bark], windT, { ...o.foot, wob: 0.035, seed: seed * 7 + 1 }, o.look)];
  const wind = (t, p) => C.wind(p.x, p.y, p.z), low = o.low * H;
  const stick = (a, k, m, scaleR, sides) => {
    for (let i = 0; i < a.length; i += m * 4) {
      const P = [], r = [], every = m > 3 ? 1 : 2;
      for (let j = 0; j < m; j += every) { P.push(pull(a[i + j * 4] / 1000, a[i + j * 4 + 1] / 1000, a[i + j * 4 + 2] / 1000)); r.push(Math.max(0.004, a[i + j * 4 + 3] / scaleR * k)); }
      if (Math.min(P[0].y, P[P.length - 1].y) < low) continue;
      parts.push(tube(P, r, sides, BARK[o.bark], wind, { look: o.stick }));
    }
  };
  stick(T.big, o.thick, 5, 1000, 4); stick(T.small, o.thick, 3, 10000, 3);
  const q = new THREE.Quaternion(), X = V3(), Y = V3(), Z = V3(), p = V3();
  for (let i = 0; i < T.n; i++) {
    const s = T.twig[i * 4 + 3] / 10000 * o.twig, at = pull(T.twig[i * 4] / 1000, T.twig[i * 4 + 1] / 1000, T.twig[i * 4 + 2] / 1000);
    q.set(T.turn[i * 4], T.turn[i * 4 + 1], T.turn[i * 4 + 2], T.turn[i * 4 + 3]).normalize();
    X.set(1, 0, 0).applyQuaternion(q); Y.set(0, 1, 0).applyQuaternion(q);
    Y.x *= sx; Y.z *= sx; Y.y *= sy; Y.normalize(); X.addScaledVector(Y, -X.dot(Y)).normalize(); Z.crossVectors(X, Y);
    if (at.y < low) continue;
    const out = Math.min(1, Math.hypot(at.x, at.z) / R), tint = [mix(0.94, 1.08, rnd()) * mix(0.94, 1.05, out), mix(0.97, 1.05, out), mix(0.95, 1.04, rnd())];
    const [top, side] = scan.cards[T.kind[i]];
    const add = (c, U, F, off) => {
      const [a, b, lo, hi, d] = c.r;
      p.copy(at).addScaledVector(U, s * (a + b) / 2).addScaledVector(Y, s * lo).addScaledVector(off, s * d);
      C.add(c.uv, s * (b - a), s * (hi - lo), p, Y, F, { bend: 0.05, twist: 0, tint, shade: mix(o.inner, 1, smooth(0.1, 0.8, out)) });
    };
    add(top, X, Z, Z);
    if (o.cross > rnd()) add(side, Z, X.clone().negate(), X);
  }
  C.shadeAll(o.dark);
  const crown = C.geometry(o.normal(H), 0.4);
  let base = H;
  for (const c of C.list) base = Math.min(base, c.p.y);
  return { trunk: mergeWood(parts), crown, height: H, crownR: R * 1.05, trunkR: rr[0] * o.collar, crownBase: Math.max(0.4, base) };
}

export const scanSpruce = (scan, name, seed, H, crownR, more = {}) => scanTree(scan, name, seed, H, {
  crownR, tip: 0.02, trunkR: 0.25 * H / 17, collar: 1.25, taper: 1.1, bark: 'spruce', lean: 0.5, close: 0.55, stem: 0.99, low: 0.04, thick: 1.3, twig: 1.05, cross: 0.5, inner: 0.7,
  foot: { k: 0.95, h: 1.3 * H / 17, lobes: 5, w: 0.3 }, look: (i, a, n, p) => [0, mossAt(p.y, n, 0.9, 1.6), soilAt(p.y)], stick: null,
  dark: { cell: 0.6, k: 0.16, floor: 0.4 }, normal: () => (x, y, z, N) => { const r = Math.hypot(x, z); return N.set(x, 0.35 * r + 0.12, z).normalize(); }, ...more,
});

export const scanPine = (scan, name, seed, H, crownR, more = {}) => scanTree(scan, name, seed, H, {
  crownR, tip: 0.028, trunkR: 0.207 * H / 19, collar: 1, taper: 0.9, bark: 'pine', lean: 1, close: 0.72, stem: 0.95, low: 0.3, thick: 1, twig: 1.1, cross: 0.6, inner: 0.72,
  foot: { k: 0.6, h: 0.9, lobes: 4, w: 0.36 }, look: (i, a, n, p) => [smooth(0.26 * H, 0.5 * H, p.y + 0.05 * H * Math.sin(a * 2 + seed)), mossAt(p.y, n, 0.35, 0.8), soilAt(p.y)], stick: () => [1, 0, 0],
  dark: { cell: 0.6, k: 0.2, floor: 0.42 }, normal: (h) => (x, y, z, N) => N.set(x, (y - h * 0.68) * 0.55 + 0.9, z).normalize(), ...more,
});
