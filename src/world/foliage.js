import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise.js';

export const ATLAS = { cols: 4, rows: 5, cell: 512 };
export const CELLS = { spruce: 0, pine: 1, birch: 2, fern: 3, bush: 4, twigs: 5, grassTuft: 6, flowers: 7, apple: 8, oak: 9, lavender: 10, poppy: 11, yarrow: 12, juniper: 13, seedGrass: 14, herb: 15, oak2: 16, apple2: 17, bush2: 18, flowers2: 19 };

export const cellUV = (i) => {
  const c = i % ATLAS.cols, r = Math.floor(i / ATLAS.cols);
  return { u0: c / ATLAS.cols, v0: 1 - (r + 1) / ATLAS.rows, du: 1 / ATLAS.cols, dv: 1 / ATLAS.rows };
};

const ALPHA_REF = 0.42;
const LEAF_GRID = { W: ATLAS.cols * ATLAS.cell, H: ATLAS.rows * ATLAS.cell, rects: Array.from({ length: ATLAS.cols * ATLAS.rows }, (_, i) => [i % ATLAS.cols * ATLAS.cell, Math.floor(i / ATLAS.cols) * ATLAS.cell, ATLAS.cell, ATLAS.cell]) };

export function loadFoliagePhoto(base) {
  return fetch(`${base}leaves/atlas.webp`)
    .then(r => { if (!r.ok) throw new Error(`atlas.webp: ${r.status}`); return r.blob(); })
    .then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
    .catch(e => { console.warn('leaf atlas unavailable, plain leaves stand in', e); return null; });
}

const STAND_IN = ['#2f4a2c', '#3d5536', '#5f7f35', '#456b2a', '#3b5c28', '#5a4a3c', '#5f7534', '#b9ba78', '#42612b', '#3f602a', '#7c6ba6', '#c33222', '#c9c9a4', '#44584a', '#7b8151', '#43662f', '#3f5a2a', '#46602e', '#55663f', '#a9ab86'];

function atlasPixels(photo, W, H) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  if (photo) g.drawImage(photo, 0, 0, W, H);
  else {
    const rnd = mulberry32(31337), S = ATLAS.cell;
    STAND_IN.forEach((col, i) => {
      g.fillStyle = col;
      for (let k = 0; k < 170; k++) {
        const r = Math.sqrt(rnd()) * S * 0.42, a = rnd() * Math.PI * 2;
        g.beginPath();
        g.ellipse((i % ATLAS.cols + 0.5) * S + Math.cos(a) * r, (Math.floor(i / ATLAS.cols) + 0.5) * S + Math.sin(a) * r, 22, 11, rnd() * 3.14, 0, Math.PI * 2);
        g.fill();
      }
    });
  }
  return g.getImageData(0, 0, W, H).data;
}

export function makeFoliageAtlas(photo, { W, H, rects } = LEAF_GRID) {
  const src = atlasPixels(photo, W, H);
  const toLin = new Float32Array(256), toByte = new Uint8Array(4096);
  for (let i = 0; i < 256; i++) { const v = i / 255; toLin[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }
  for (let i = 0; i < 4096; i++) { const v = i / 4095; toByte[i] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); }
  const lv = [{ w: W, h: H, c: new Uint16Array(W * H * 3), a: new Uint8Array(W * H) }];
  for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) {
    const j = (H - 1 - y) * W + x;
    for (let k = 0; k < 3; k++) lv[0].c[j * 3 + k] = toLin[src[o + k]] * 65535;
    lv[0].a[j] = src[o + 3];
  }
  while (lv[lv.length - 1].w > 1) {
    const P = lv[lv.length - 1], w = P.w >> 1, h = P.h >> 1, c = new Uint16Array(w * h * 3), a = new Uint8Array(w * h);
    for (let y = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++, j++) {
      const q0 = 2 * y * P.w + 2 * x, q1 = q0 + 1, q2 = q0 + P.w, q3 = q2 + 1;
      const a0 = P.a[q0], a1 = P.a[q1], a2 = P.a[q2], a3 = P.a[q3], sum = a0 + a1 + a2 + a3;
      if (!sum) continue;
      for (let k = 0; k < 3; k++) c[j * 3 + k] = (P.c[q0 * 3 + k] * a0 + P.c[q1 * 3 + k] * a1 + P.c[q2 * 3 + k] * a2 + P.c[q3 * 3 + k] * a3) / sum;
      a[j] = sum / 4 + 0.5;
    }
    lv.push({ w, h, c, a });
  }
  const solid = ALPHA_REF * 255;
  for (let l = lv.length - 2; l >= 0; l--) {
    const { w, h, c, a } = lv[l], P = lv[l + 1];
    for (let y = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++, j++) {
      if (a[j] >= solid) continue;
      const q = ((y >> 1) * P.w + (x >> 1)) * 3, k1 = a[j] / solid;
      for (let k = 0; k < 3; k++) c[j * 3 + k] = c[j * 3 + k] * k1 + P.c[q + k] * (1 - k1);
    }
  }
  const hist = new Uint32Array(256), cover = [];
  rects.forEach(([rx, ry, rw, rh], i) => {
    for (let l = 0; (Math.min(rw, rh) >> l) >= 4; l++) {
      const { w, a } = lv[l], x0 = rx >> l, y0 = (H - ry - rh) >> l, x1 = x0 + (rw >> l), y1 = y0 + (rh >> l), area = (x1 - x0) * (y1 - y0);
      hist.fill(0);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) hist[a[y * w + x]]++;
      if (!l) { let n = 0; for (let v = Math.ceil(solid); v < 256; v++) n += hist[v]; cover[i] = n / area; continue; }
      let t = 255, n = hist[255];
      while (t > 1 && n < cover[i] * area) n += hist[--t];
      const k = Math.min(4, Math.max(0.8, solid / t));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) a[y * w + x] = Math.min(255, a[y * w + x] * k + 0.5);
    }
  });
  const mips = lv.map(({ w, h, c, a }) => {
    const data = new Uint8Array(w * h * 4);
    for (let j = 0; j < w * h; j++) {
      for (let k = 0; k < 3; k++) data[j * 4 + k] = toByte[c[j * 3 + k] >> 4];
      data[j * 4 + 3] = a[j];
    }
    return { data, width: w, height: h };
  });
  const t = new THREE.DataTexture(mips[0].data, W, H, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.mipmaps = mips;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

function card(cellIdx, w, h, matrix, windBase, windTip, crownCentre, normalBend = 0.6) {
  const c = cellUV(cellIdx);
  const g = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, c.u0 + uv.getX(i) * c.du, c.v0 + uv.getY(i) * c.dv);
  g.applyMatrix4(matrix);
  const pos = g.attributes.position, nor = g.attributes.normal;
  const wind = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    wind[i] = i < 2 ? windTip : windBase;
    if (crownCentre) {
      _v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(crownCentre).normalize();
      const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
      const s = Math.sign(nx * _v.x + ny * _v.y + nz * _v.z) || 1;
      _v.lerp(new THREE.Vector3(nx * s, ny * s, nz * s), 1 - normalBend).normalize();
      nor.setXYZ(i, _v.x, _v.y, _v.z);
    }
  }
  g.setAttribute('aWind', new THREE.BufferAttribute(wind, 1));
  return g;
}

export const BARK = { pine: [1.2, 1.2], spruce: [0.9, 0.9], oak: [1.1, 1.1], wood: [0.5, 0.5], birch: [0.8, 0.8], birchfoot: [0.8, 0.8] };
const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0);
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function tube(points, radii, sides, tile, windAt, { shape = null, look = null } = {}) {
  const n = points.length, ring = sides + 1, count = n * ring;
  const rep = Math.max(1, Math.round(2 * Math.PI * radii[0] / tile[0]));
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2), wind = new Float32Array(count), bark = new Float32Array(count * 3);
  const rad = new Float32Array(count * 3);
  const t = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), r = new THREE.Vector3();
  const lens = [0];
  for (let i = 1; i < n; i++) lens.push(lens[i - 1] + points[i].distanceTo(points[i - 1]));
  const len = lens[n - 1];
  let v = 0;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    if (i < n - 1) d.copy(points[i + 1]).sub(p); else d.copy(p).sub(points[i - 1]);
    d.normalize();
    t.copy(Math.abs(d.y) > 0.95 ? X_AXIS : Y_AXIS).cross(d).normalize();
    b.copy(d).cross(t).normalize();
    if (i > 0) {
      const s = Math.max(0.05, Math.PI * (radii[i] + radii[i - 1]) / rep / tile[0]);
      v += (lens[i] - lens[i - 1]) / (tile[1] * s);
    }
    const w = windAt(len > 0 ? lens[i] / len : 0, p);
    for (let s = 0; s <= sides; s++) {
      const a = (s % sides) / sides * Math.PI * 2, k = i * ring + s;
      r.copy(t).multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a));
      const R = radii[i] * (shape ? shape(i, a) : 1);
      pos[k * 3] = p.x + r.x * R; pos[k * 3 + 1] = p.y + r.y * R; pos[k * 3 + 2] = p.z + r.z * R;
      rad[k * 3] = r.x; rad[k * 3 + 1] = r.y; rad[k * 3 + 2] = r.z;
      uv[k * 2] = s / sides * rep; uv[k * 2 + 1] = v;
      wind[k] = w;
    }
  }
  const P = (i, s) => _v.set(pos[(i * ring + s) * 3], pos[(i * ring + s) * 3 + 1], pos[(i * ring + s) * 3 + 2]);
  const ta = new THREE.Vector3(), tl = new THREE.Vector3(), nn = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < n; i++) for (let s = 0; s < sides; s++) {
    ta.copy(P(i, (s + 1) % sides)).sub(P(i, (s + sides - 1) % sides));
    tl.copy(P(Math.min(n - 1, i + 1), s)).sub(P(Math.max(0, i - 1), s));
    nn.crossVectors(tl, ta);
    const k = i * ring + s;
    r.set(rad[k * 3], rad[k * 3 + 1], rad[k * 3 + 2]);
    if (nn.lengthSq() < 1e-12) nn.copy(r); else if (nn.dot(r) < 0) nn.negate();
    nn.normalize();
    for (const kk of s ? [k] : [k, k + sides]) {
      nor[kk * 3] = nn.x; nor[kk * 3 + 1] = nn.y; nor[kk * 3 + 2] = nn.z;
      if (look) {
        const L = look(i, (kk % ring) / sides * Math.PI * 2, nn, q.set(pos[kk * 3], pos[kk * 3 + 1], pos[kk * 3 + 2]));
        bark[kk * 3] = L[0]; bark[kk * 3 + 1] = L[1]; bark[kk * 3 + 2] = L[2];
      }
    }
  }
  const idx = [];
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < sides; s++) {
    const a = i * ring + s, b2 = a + ring;
    idx.push(a, a + 1, b2, a + 1, b2 + 1, b2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aWind', new THREE.BufferAttribute(wind, 1));
  g.setAttribute('aBark', new THREE.BufferAttribute(bark, 3));
  g.setIndex(idx);
  g.userData.tube = { rings: n, sides, r: radii[0] };
  return g;
}

const TWIG = 0.045;
export function mergeWood(parts) {
  const g = mergeGeometries(parts), shadow = [], thick = [], twigs = [];
  let base = 0;
  for (const p of parts) {
    const { rings, sides, r } = p.userData.tube, ring = sides + 1, k = sides >= 12 ? 2 : 1, own = p.index.array, to = r > TWIG ? thick : twigs;
    for (let i = 0; i < own.length; i++) to.push(own[i] + base);
    if (r > TWIG) for (let i = 0; i < rings - 1; i++) for (let s = 0; s < sides; s += k) {
      const a = base + i * ring + s, b = a + ring;
      shadow.push(a, a + k, b, a + k, b + k, b);
    }
    base += p.attributes.position.count;
  }
  g.setIndex(thick.concat(twigs));
  g.userData = { shadow, thick: thick.length };
  return g;
}

const ROOT = 0.45;
export function trunkTube(points, radii, sides, tile, windAt, flare, look) {
  const rnd = mulberry32(flare.seed);
  const P = [points[0].clone().add(new THREE.Vector3(0, -ROOT, 0)), points[0].clone()], R = [radii[0], radii[0]];
  const steps = [0.06, 0.14, 0.25, 0.4, 0.6, 0.85].map(f => f * flare.h);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    for (const y of steps) if (y > a.y + 0.03 && y < b.y - 0.03) {
      const f = (y - a.y) / (b.y - a.y);
      P.push(a.clone().lerp(b, f)); R.push(radii[i - 1] + (radii[i] - radii[i - 1]) * f);
    }
    P.push(b.clone()); R.push(radii[i]);
  }
  const lobes = [], a0 = rnd() * Math.PI * 2;
  for (let j = 0; j < flare.lobes; j++) lobes.push({ a: a0 + (j + rnd() * 0.5 - 0.25) / flare.lobes * Math.PI * 2, s: 0.6 + 0.4 * rnd(), w: flare.w * (0.7 + 0.6 * rnd()) });
  const ph = [rnd(), rnd(), rnd()].map(x => x * Math.PI * 2);
  const shape = (i, a) => {
    const y = P[i].y;
    const f = y <= 0 ? 1.12 : y >= flare.h ? 0 : (1 - y / flare.h) ** 2.4;
    let lob = 0;
    for (const L of lobes) {
      let da = Math.abs(a - L.a) % (Math.PI * 2);
      if (da > Math.PI) da = Math.PI * 2 - da;
      lob = Math.max(lob, L.s * Math.exp(-da * da / (2 * L.w * L.w)));
    }
    const wob = 1 + flare.wob * (0.6 * Math.sin(2 * a + ph[0] + y * 0.4) + 0.4 * Math.sin(3 * a + ph[1] - y * 0.55) + 0.25 * Math.sin(5 * a + ph[2] + y * 1.3));
    return (1 + flare.k * f * (0.08 + 0.92 * lob ** 1.4)) * wob;
  };
  return tube(P, R, sides, tile, windAt, { shape, look });
}

export const mossAt = (y, n, amount, high = 1.4) => amount * Math.min(1, Math.max(0, (1 - y / high) * (0.55 + 0.6 * n.y) + 0.35 * Math.max(0, n.y) * amount));
export const soilAt = (y) => 1 - smooth(-0.05, 0.4, y);

const cardMatrix = (pos, dir, roll, tiltUp = 0) => {
  const y = dir.clone().normalize();
  let x = new THREE.Vector3(0, 1, 0).cross(y);
  if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
  x.normalize();
  let z = x.clone().cross(y).normalize();
  const xr = x.clone().multiplyScalar(Math.cos(roll)).addScaledVector(z, Math.sin(roll));
  const zr = xr.clone().cross(y).normalize();
  _m.makeBasis(xr, y, zr).setPosition(pos);
  return _m.clone();
};

function rollFacing(dir, normal) {
  const y = dir.clone().normalize();
  const x = new THREE.Vector3(0, 1, 0).cross(y);
  if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
  x.normalize();
  const z = x.clone().cross(y).normalize();
  const w = normal.clone().cross(y).normalize();
  return Math.atan2(w.dot(z), w.dot(x));
}

const PLANT_CARDS = {
  flowers: [CELLS.flowers, 0.5, 0.75, 0.2], meadow: [CELLS.flowers2, 0.55, 0.85, 0.2], tuft: [CELLS.grassTuft, 0.65, 0.9, 0.22], lavender: [CELLS.lavender, 0.5, 0.75, 0.18],
  poppy: [CELLS.poppy, 0.5, 0.75, 0.2], yarrow: [CELLS.yarrow, 0.42, 0.6, 0.14],
  herb: [CELLS.herb, 0.6, 0.8, 0.45],
};
export function buildPlant(kind, seed) {
  const rnd = mulberry32(seed);
  const R = (a, b) => a + (b - a) * rnd();
  const cards = [];
  if (kind === 'fern') {
    const n = 7, centre = new THREE.Vector3(0, -0.3, 0);
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2 + R(-0.3, 0.3);
      const dir = new THREE.Vector3(Math.cos(a), R(0.5, 0.9), Math.sin(a)).normalize();
      const len = R(0.8, 1.1);
      cards.push(card(CELLS.fern, 0.82 * len, len, cardMatrix(new THREE.Vector3(0, 0, 0), dir, Math.PI / 2 + R(-0.4, 0.4)), 0.0, 0.8, centre, 0.4));
    }
  } else if (kind === 'bush' || kind === 'willow') {
    const centre = new THREE.Vector3(0, 0.45, 0), cell = kind === 'bush' ? CELLS.bush : CELLS.bush2;
    for (let k = 0; k < 10; k++) {
      const a = k * 2.39996 + R(-0.3, 0.3), out = k < 3 ? R(0.02, 0.12) : R(0.25, 0.75), size = R(0.85, 1.3) * (k < 3 ? 1.1 : 0.92);
      const d = new THREE.Vector3(Math.cos(a) * out, 1, Math.sin(a) * out).normalize(), at = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(k < 3 ? 0.05 : R(0.08, 0.34));
      cards.push(card(cell, size * R(0.9, 1.1), size, cardMatrix(at, d, rollFacing(d, new THREE.Vector3(Math.cos(a + R(-0.9, 0.9)), 0.15, Math.sin(a + R(-0.9, 0.9))))), 0.05, 0.6, centre, 0.5));
    }
  } else if (kind === 'juniper') {
    const centre = new THREE.Vector3(0, 0.3, 0);
    for (let k = 0; k < 7; k++) {
      const a = k / 7 * Math.PI * 2 + R(-0.3, 0.3), out = k < 5 ? R(0.45, 0.9) : R(0, 0.2);
      const d = new THREE.Vector3(Math.cos(a) * out, 1, Math.sin(a) * out).normalize(), len = R(0.75, 1.15);
      cards.push(card(CELLS.juniper, len, len, cardMatrix(new THREE.Vector3(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08), d, R(0, Math.PI)), 0.05, 0.45, centre, 0.45));
    }
  } else {
    const [cellIdx, w0, w1, lean] = PLANT_CARDS[kind];
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * Math.PI * 2 + R(0, 0.5), out = lean * R(0.7, 1.3), size = R(w0, w1);
      const d = new THREE.Vector3(Math.cos(a) * out, 1, Math.sin(a) * out).normalize();
      const m = cardMatrix(new THREE.Vector3(-Math.cos(a) * out * 0.12, 0, -Math.sin(a) * out * 0.12), d, rollFacing(d, new THREE.Vector3(Math.cos(a), 0, Math.sin(a))));
      cards.push(card(cellIdx, size, size, m, 0.0, 0.8, null));
    }
  }
  return mergeGeometries(cards);
}
