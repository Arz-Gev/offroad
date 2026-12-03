import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise.js';

// Foliage: the leaf atlas (pictures of sprays and whole plants on a transparent ground, public/leaves/atlas.webp,
// 4 x 4 cells) and the procedural tree / plant geometry of cards that uses it.
// Geometry attributes: position, normal (card normals bent outwards from the crown, so the crown shades
// like a volume), uv (atlas), aWind (0 at the root .. 1 at the tips: how far the vertex sways).

export const ATLAS = { cols: 4, rows: 4, cell: 512 };
export const CELLS = { spruce: 0, pine: 1, birch: 2, fern: 3, bush: 4, twigs: 5, grassTuft: 6, flowers: 7, apple: 8, oak: 9, lavender: 10, poppy: 11, yarrow: 12, juniper: 13, seedGrass: 14, herb: 15 };

const cellUV = (i) => {
  const c = i % ATLAS.cols, r = Math.floor(i / ATLAS.cols);
  return { u0: c / ATLAS.cols, v0: 1 - (r + 1) / ATLAS.rows, du: 1 / ATLAS.cols, dv: 1 / ATLAS.rows };
};

// ---------------------------------------------------------------- atlas
const ALPHA_REF = 0.42;   // the leaf materials' alpha test

// fetch and decode the atlas; null if it fails
export function loadFoliagePhoto(base) {
  return fetch(`${base}leaves/atlas.webp`)
    .then(r => { if (!r.ok) throw new Error(`atlas.webp: ${r.status}`); return r.blob(); })
    .then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
    .catch(e => { console.warn('leaf atlas unavailable, plain leaves stand in', e); return null; });
}

// without the picture: each cell a clump of plain leaves in about its colour
const STAND_IN = ['#2f4a2c', '#3d5536', '#5f7f35', '#456b2a', '#3b5c28', '#5a4a3c', '#5f7534', '#b9ba78', '#42612b', '#3f602a', '#7c6ba6', '#c33222', '#c9c9a4', '#44584a', '#7b8151', '#43662f'];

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

// The atlas with mip levels of its own, in which:
// - colour is averaged by coverage, in linear light, and the empty texels take the colour round them from the
//   coarser levels: no dark fringes;
// - every cell keeps at every level the share of it that passes the alpha test. Averaged plainly, thin needles and
//   petals fell under the test with distance: far spruces stood as bare poles, flower fields thinned out.
export function makeFoliageAtlas(photo) {
  const { cols, rows, cell } = ATLAS, W = cols * cell, H = rows * cell, src = atlasPixels(photo, W, H);
  const toLin = new Float32Array(256), toByte = new Uint8Array(4096);
  for (let i = 0; i < 256; i++) { const v = i / 255; toLin[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }
  for (let i = 0; i < 4096; i++) { const v = i / 4095; toByte[i] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); }
  // level 0: the canvas has y down, the texture's v goes up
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
  // the coverage: a cell's alpha scaled so that as much of it passes as at full size
  const hist = new Uint32Array(256), cover = [];
  for (let l = 0; (cell >> l) >= 4; l++) {
    const S = cell >> l, { w, a } = lv[l];
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
      const i = r * cols + q, x0 = q * S, y0 = (rows - 1 - r) * S;
      hist.fill(0);
      for (let y = y0; y < y0 + S; y++) for (let x = x0; x < x0 + S; x++) hist[a[y * w + x]]++;
      if (!l) { let n = 0; for (let v = Math.ceil(solid); v < 256; v++) n += hist[v]; cover[i] = n / (S * S); continue; }
      let t = 255, n = hist[255];
      while (t > 1 && n < cover[i] * S * S) n += hist[--t];
      const k = Math.min(4, Math.max(0.8, solid / t));
      for (let y = y0; y < y0 + S; y++) for (let x = x0; x < x0 + S; x++) a[y * w + x] = Math.min(255, a[y * w + x] * k + 0.5);
    }
  }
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

// ---------------------------------------------------------------- geometry helpers
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

// a card (quad) in the atlas cell, base at the origin, extending along +y, facing +z; then transformed
function card(cellIdx, w, h, matrix, windBase, windTip, crownCentre, normalBend = 0.6) {
  const c = cellUV(cellIdx);
  const g = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, c.u0 + uv.getX(i) * c.du, c.v0 + uv.getY(i) * c.dv);
  g.applyMatrix4(matrix);
  const pos = g.attributes.position, nor = g.attributes.normal;
  const wind = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    wind[i] = i < 2 ? windTip : windBase; // PlaneGeometry: vertices 0,1 are the top row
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

// ---------------------------------------------------------------- wood
// The bark pictures (public/bark/, tools/bark-textures.py; bark.js wears them) and the metres one covers across and
// up a trunk. birchfoot: the old birch's black, fissured foot, at the birch's size (the two blend in one uv)
export const BARK = { pine: [2, 2], spruce: [1.2, 1.2], oak: [1, 2], wood: [0.5, 0.5], birch: [0.9, 1.35], birchfoot: [0.9, 1.35] };
const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// A tapered tube along a polyline (trunk, bough, twig). Bark uv: u round it in whole repeats of the picture, v up it,
// both at the picture's own size (tile: metres across, up) at the foot, and shrinking with the radius above it: bark
// is finer on thin wood, and a twig keeps the picture's aspect instead of a long smear. shape(i, a): the radius's
// factor at ring i, angle a (an uneven trunk, the root flare). look(i, a, n, p): the vertex's aBark (bark.js
// BARK_GLSL: the other bark's share, moss, soil). The normals come from the surface itself, so a flare and a taper
// shade as they bend.
function tube(points, radii, sides, tile, windAt, { shape = null, look = null } = {}) {
  const n = points.length, ring = sides + 1, count = n * ring;
  const rep = Math.max(1, Math.round(2 * Math.PI * radii[0] / tile[0]));
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2), wind = new Float32Array(count), bark = new Float32Array(count * 3);
  const rad = new Float32Array(count * 3);   // each vertex's way out from the axis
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
      // the picture's scale here: a repeat's share of the ring over the picture's width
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
  // normals: across the ring (it wraps) x along the tube, turned outwards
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
    // counter-clockwise seen from outside, so the front faces are the outside (the other way round the near
    // trunks drew their far, inner half, its normals turned away: black up close, while the impostor bake is
    // double-sided and looked right)
    idx.push(a, a + 1, b2, a + 1, b2 + 1, b2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aWind', new THREE.BufferAttribute(wind, 1));
  g.setAttribute('aBark', new THREE.BufferAttribute(bark, 3));
  g.setIndex(idx);
  return g;
}

// A trunk: a tube with a flared, rooted foot. The foot's rings are packed close (the flare bends fast there), and a
// last ring goes ROOT m into the ground at the flare's full width, so a trunk on a slope shows no daylight under its
// downhill side. flare: k (the extra radius at the ground, x the radius) fading out over h (m), in lobes (the roots,
// each w rad wide, most of the extra on them), wob (the trunk's unevenness all the way up), seed.
const ROOT = 0.45;
function trunkTube(points, radii, sides, tile, windAt, flare, look) {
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

// The look of a trunk's wood by place (aBark): x the other bark's share (set per kind), y moss (low on the trunk and
// on whatever faces up: the roots, a bough's top), z soil splashed up its foot
const mossAt = (y, n, amount, high = 1.4) => amount * Math.min(1, Math.max(0, (1 - y / high) * (0.55 + 0.6 * n.y) + 0.35 * Math.max(0, n.y) * amount));
const soilAt = (y) => 1 - smooth(-0.05, 0.4, y);

const cardMatrix = (pos, dir, roll, tiltUp = 0) => {
  // card plane spanned by its length direction `dir` and a side vector; roll around dir
  const y = dir.clone().normalize();
  let x = new THREE.Vector3(0, 1, 0).cross(y);
  if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
  x.normalize();
  let z = x.clone().cross(y).normalize();
  // roll the card around its length axis (0 = lying flat, facing up-ish)
  const xr = x.clone().multiplyScalar(Math.cos(roll)).addScaledVector(z, Math.sin(roll));
  const zr = xr.clone().cross(y).normalize();
  _m.makeBasis(xr, y, zr).setPosition(pos);
  return _m.clone();
};

// ---------------------------------------------------------------- species
// Each builder returns { trunk, crown, height, crownR, trunkR }. Sizes in metres, base at the origin.

export function buildSpruce(seed, H = 17) {
  const rnd = mulberry32(seed);
  const R = (a, b) => a + (b - a) * rnd();
  const trunkPts = [], trunkR = [];
  const lean = new THREE.Vector2(R(-0.15, 0.15), R(-0.15, 0.15));
  for (let i = 0; i <= 8; i++) { const t = i / 8; trunkPts.push(new THREE.Vector3(lean.x * t * t, H * t, lean.y * t * t)); trunkR.push(0.03 + 0.24 * Math.pow(1 - t, 1.2) * (H / 17)); }
  // (the collider and the placement keep the old foot's width: the radius x 1.25; the flare draws the foot now)
  const footR = trunkR[0] * 1.25;
  // a spruce stands on a broad, shallow plate of roots, mossy in the shade of its skirt
  const trunk = trunkTube(trunkPts, trunkR, 14, BARK.spruce, (t) => t * t,
    { k: 0.95, h: 1.3 * H / 17, lobes: 5, w: 0.3, wob: 0.035, seed: seed * 7 + 1 },
    (i, a, n, p) => [0, mossAt(p.y, n, 0.9, 1.6), soilAt(p.y)]);
  const cards = [];
  const crownBase = H * R(0.12, 0.2), maxR = H * 0.24;
  const centre = new THREE.Vector3(0, H * 0.45, 0);
  const branches = [];
  let whorl = 0;
  for (let h = crownBase; h < H - 0.6; h += R(0.42, 0.62)) {
    const t = (h - crownBase) / (H - crownBase);
    const len = maxR * Math.pow(1 - t, 0.85) * R(0.85, 1.1) + 0.35;
    const n = t > 0.85 ? 4 : R(5, 7) | 0;
    const a0 = R(0, Math.PI * 2);
    for (let k = 0; k < n; k++) {
      const a = a0 + k / n * Math.PI * 2 + R(-0.25, 0.25);
      const droop = -0.25 - 0.35 * (1 - t) + R(-0.1, 0.1);
      const dir = new THREE.Vector3(Math.cos(a), droop, Math.sin(a)).normalize();
      const base = new THREE.Vector3(lean.x * t * t, h, lean.y * t * t);
      branches.push({ base, dir, len, t });
      // two or three sprays along the branch, roughly flat, slightly cupped
      const nC = len > 1.6 ? 3 : 2;
      for (let c = 0; c < nC; c++) {
        const u = c / nC;
        const p = base.clone().addScaledVector(dir, len * u * 0.85);
        const cl = len * (1 - u * 0.55) * 0.75 + 0.35;
        const m = cardMatrix(p, dir, c % 2 === 0 ? R(-0.45, 0.45) : Math.PI / 2 + R(-0.3, 0.3));
        cards.push(card(CELLS.spruce, cl * 0.9, cl, m, 0.2 + t * 0.4 + u * 0.3, 0.45 + t * 0.4 + u * 0.4, centre, 0.5));
      }
    }
    whorl++;
  }
  // top: crossed vertical sprays
  for (let k = 0; k < 3; k++) {
    const a = k / 3 * Math.PI;
    const m = cardMatrix(new THREE.Vector3(lean.x, H - 1.6, lean.y), new THREE.Vector3(0, 1, 0), a);
    cards.push(card(CELLS.spruce, 0.9, 2.0, m, 0.8, 1.0, centre, 0.4));
  }
  // thin branch sticks under the sprays (visible from below)
  const sticks = branches.filter((b, i) => i % 2 === 0 && b.len > 1).map(b => tube([b.base, b.base.clone().addScaledVector(b.dir, b.len * 0.8)], [0.035, 0.012], 4, BARK.spruce, (t) => 0.2 + b.t * 0.4 + t * 0.3));
  const crown = mergeGeometries(cards);
  return { trunk: mergeGeometries([trunk, ...sticks]), crown, height: H, crownR: maxR, trunkR: footR, crownBase };
}

export function buildPine(seed, H = 19) {
  const rnd = mulberry32(seed);
  const R = (a, b) => a + (b - a) * rnd();
  const pts = [], rr = [];
  const bend = new THREE.Vector2(R(-0.6, 0.6), R(-0.6, 0.6));
  for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector3(bend.x * Math.sin(t * 2.2) * 0.5, H * t, bend.y * Math.sin(t * 2.6) * 0.5)); rr.push(0.035 + 0.2 * Math.pow(1 - t, 1.15) * (H / 19)); }
  // thick grey plates below, the thin orange bark of a Scots pine above (aBark x: the upper bark's share, in
  // tongues up the furrows)
  const top = (p, a) => smooth(0.3 * H, 0.52 * H, p.y + 0.05 * H * Math.sin(a * 2 + seed));
  const trunk = trunkTube(pts, rr, 12, BARK.pine, t => t * t,
    { k: 0.6, h: 0.9, lobes: 4, w: 0.36, wob: 0.045, seed: seed * 7 + 1 },
    (i, a, n, p) => [top(p, a), mossAt(p.y, n, 0.35, 0.8), soilAt(p.y)]);
  const cards = [], sticks = [];
  const crownBase = H * R(0.5, 0.6);
  const centre = new THREE.Vector3(0, (crownBase + H) / 2, 0);
  const nb = 11;
  const clump = (p, size, t, up = 0) => {
    // a ragged, flattened plate of brushes pointing out and up (balls of cards read as lollipops)
    const mid = p.clone().add(new THREE.Vector3(0, size * 0.1, 0));
    for (let c = 0; c < 12; c++) {
      const a = c * 2.39996 + R(-0.4, 0.4), out = c ? Math.sqrt(c / 12) * R(0.8, 1.2) : 0;
      const d = new THREE.Vector3(Math.cos(a) * out, R(0.15, 0.65) + up, Math.sin(a) * out).normalize();
      const at = p.clone().add(new THREE.Vector3(Math.cos(a) * out * size * 0.42, size * R(-0.2, 0.08), Math.sin(a) * out * size * 0.42));
      const s = size * R(0.55, 0.78);
      cards.push(card(CELLS.pine, s, s, cardMatrix(at, d, R(0, Math.PI)), 0.55 + t * 0.3, 0.85 + t * 0.15, mid, 0.4));
    }
  };
  for (let k = 0; k < nb; k++) {
    const t = k / nb;
    const h = crownBase + (H - crownBase - 1.2) * t;
    const a = k * 2.4 + R(-0.3, 0.3);
    const len = (1.4 + 2.2 * Math.sin(Math.PI * (0.25 + t * 0.7))) * R(0.8, 1.15);
    const dir = new THREE.Vector3(Math.cos(a), R(0.15, 0.5), Math.sin(a)).normalize();
    const tp = pts[Math.min(10, Math.round(h / H * 10))];
    const base = new THREE.Vector3(tp.x, h, tp.z);
    sticks.push(tube([base, base.clone().addScaledVector(dir, len)], [0.06, 0.02], 5, BARK.pine, (u) => 0.5 + t * 0.3 + u * 0.3, { look: () => [1, 0, 0] }));
    clump(base.clone().addScaledVector(dir, len), R(1.5, 2.0), t);
    if (len > 2.2) clump(base.clone().addScaledVector(dir, len * 0.55), R(1.2, 1.6), t);
  }
  const tip = pts[10];
  clump(new THREE.Vector3(tip.x, H - 0.8, tip.z), 1.9, 1, 0.3);
  return { trunk: mergeGeometries([trunk, ...sticks]), crown: mergeGeometries(cards), height: H, crownR: 4.2, trunkR: rr[0], crownBase };
}

export function buildBirch(seed, H = 13) {
  const rnd = mulberry32(seed);
  const R = (a, b) => a + (b - a) * rnd();
  const pts = [], rr = [];
  const bend = new THREE.Vector2(R(-0.5, 0.5), R(-0.5, 0.5));
  for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(new THREE.Vector3(bend.x * t * t, H * t, bend.y * t * t)); rr.push(0.03 + 0.13 * Math.pow(1 - t, 1.1)); }
  // white bark, black and fissured at the foot of an old birch (aBark x: the foot's share, higher on one side)
  const foot = (p, a) => 1 - smooth(0.2, 1.5, p.y - 0.3 * Math.sin(a + seed) - 0.15 * Math.sin(a * 3 + seed * 2));
  const trunk = trunkTube(pts, rr, 12, BARK.birch, t => t * t,
    { k: 0.5, h: 0.7, lobes: 4, w: 0.4, wob: 0.035, seed: seed * 7 + 1 },
    (i, a, n, p) => [foot(p, a), mossAt(p.y, n, 0.3, 0.6), soilAt(p.y)]);
  const cards = [], sticks = [];
  const crownBase = H * R(0.3, 0.42);
  const centre = new THREE.Vector3(bend.x * 0.5, crownBase + (H - crownBase) * 0.5, bend.y * 0.5);
  for (let k = 0; k < 16; k++) {
    const t = k / 16;
    const h = crownBase + (H - crownBase - 0.5) * t;
    const a = k * 2.4 + R(-0.4, 0.4);
    const len = (1.2 + 2.0 * Math.sin(Math.PI * (0.2 + t * 0.8))) * R(0.8, 1.2);
    const dir = new THREE.Vector3(Math.cos(a), R(0.5, 1.1), Math.sin(a)).normalize();
    const tp = pts[Math.min(8, Math.round(h / H * 8))];
    const base = new THREE.Vector3(tp.x, h, tp.z);
    // (white at the trunk, the dark bark of the twigs towards the tip)
    sticks.push(tube([base, base.clone().addScaledVector(dir, len * 0.5), base.clone().addScaledVector(dir, len)], [0.04, 0.026, 0.012], 4, BARK.birch, u => 0.5 + t * 0.3 + u * 0.3,
      { look: (i) => [i ? 0.35 + i * 0.32 : 0, 0, 0] }));
    for (let c = 0; c < 3; c++) {
      const p = base.clone().addScaledVector(dir, len * (0.45 + c * 0.25));
      const d2 = new THREE.Vector3(R(-1, 1), R(-0.6, 0.2), R(-1, 1)).normalize();
      const m = cardMatrix(p.clone().addScaledVector(d2, -0.6), d2, R(0, Math.PI));
      cards.push(card(CELLS.birch, 1.5, 1.5, m, 0.6 + t * 0.2, 0.95, centre, 0.4));
    }
  }
  return { trunk: mergeGeometries([trunk, ...sticks]), crown: mergeGeometries(cards), height: H, crownR: 3.2, trunkR: rr[0], crownBase };
}

// the roll for cardMatrix that turns a card lying along `dir` to face `normal`
function rollFacing(dir, normal) {
  const y = dir.clone().normalize();
  const x = new THREE.Vector3(0, 1, 0).cross(y);
  if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
  x.normalize();
  const z = x.clone().cross(y).normalize();
  const w = normal.clone().cross(y).normalize();   // the card's width axis: across both
  return Math.atan2(w.dot(z), w.dot(x));
}

// a broadleaf tree with a round, spreading crown: short trunk, branches fanning out and up, many cards
// (apple: a smaller round tree; oak: a big round crown of leaves)
function buildBroadleaf(seed, H, cellIdx, crownR, branches, cardSize) {
  const rnd = mulberry32(seed), crook = mulberry32(seed + 5003);   // (crook: the boughs' bends, apart from the crown's numbers)
  const R = (a, b) => a + (b - a) * rnd(), C = (a, b) => a + (b - a) * crook();
  const pts = [], rr = [];
  const lean = new THREE.Vector2(R(-0.4, 0.4), R(-0.4, 0.4));
  const trunkTop = H * R(0.32, 0.4);
  for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push(new THREE.Vector3(lean.x * t + C(-0.06, 0.06) * (i > 0), trunkTop * 1.25 * t, lean.y * t + C(-0.06, 0.06) * (i > 0))); rr.push(0.06 + H * 0.022 * Math.pow(1 - t * 0.85, 1.2)); }
  // an old orchard tree: the oak's grey bark at a finer grain, gnarled, lichen and moss on its foot and boughs
  const tile = BARK.oak.map(x => x * 0.6);
  const trunk = trunkTube(pts, rr, 12, tile, t => t * t * 0.4,
    { k: 0.55, h: 0.55, lobes: 4, w: 0.42, wob: 0.07, seed: seed * 7 + 1 },
    (i, a, n, p) => [0, mossAt(p.y, n, 0.8, 1.2), soilAt(p.y)]);
  const cards = [], sticks = [];
  const centre = new THREE.Vector3(lean.x, trunkTop + (H - trunkTop) * 0.5, lean.y);
  for (let k = 0; k < branches; k++) {
    const t = k / branches;
    const h = trunkTop * (0.8 + 0.45 * t);
    const a = k * 2.39996 + R(-0.3, 0.3);
    const up = R(0.3, 0.85) * (0.6 + t * 0.7);
    const dir = new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize();
    const len = crownR * R(0.75, 1.05) * (1.0 - t * 0.35);
    const base = new THREE.Vector3(lean.x * h / trunkTop * 0.8, h, lean.y * h / trunkTop * 0.8);
    const tip = base.clone().addScaledVector(dir, len);
    // a bough bends on its way out: up from the trunk, then out, its tip a little down
    const m1 = base.clone().addScaledVector(dir, len * 0.3).add(new THREE.Vector3(C(-0.1, 0.1), 0.12 * len * C(0.3, 1), C(-0.1, 0.1)));
    const m2 = base.clone().addScaledVector(dir, len * 0.62).add(new THREE.Vector3(C(-0.12, 0.12), 0.06 * len * C(0, 1), C(-0.12, 0.12)));
    const r0 = 0.03 + H * 0.007 * (1 - t * 0.5);
    sticks.push(tube([base, m1, m2, tip], [r0, r0 * 0.78, 0.024, 0.01], 6, tile, u => 0.35 + u * 0.4,
      { look: (i, a2, n) => [0, 0.5 * Math.max(0, n.y) * (1 - i / 3), 0] }));
    for (let c = 0; c < 4; c++) {
      const p = base.clone().addScaledVector(dir, len * (0.4 + c * 0.2));
      // the card faces out of the crown (normal ~ radial), lying across it: no edge-on spikes on the outline
      const n = p.clone().sub(centre).normalize().add(new THREE.Vector3(R(-0.35, 0.35), R(-0.2, 0.35), R(-0.35, 0.35))).normalize();
      const tg = new THREE.Vector3(R(-1, 1), R(-1, 1), R(-1, 1)).cross(n).normalize();
      const sz = cardSize * R(0.85, 1.15);
      const m = cardMatrix(p.clone().addScaledVector(tg, -sz * 0.5), tg, rollFacing(tg, n));
      cards.push(card(cellIdx, sz, sz, m, 0.55 + t * 0.2, 0.95, centre, 0.35));
    }
  }
  return { trunk: mergeGeometries([trunk, ...sticks]), crown: mergeGeometries(cards), height: H, crownR, trunkR: rr[0], crownBase: trunkTop * 0.85 };
}
export const buildApple = (seed, H = 8) => buildBroadleaf(seed, H, CELLS.apple, 3.6, 26, 1.7);
// an oak: a short trunk forking into limbs, and a broad dome of leaf clumps. Each clump is a ball of cards whose
// normals point out of the clump, so the crown shades as a cluster of lit domes with darker hollows between
// (one ball of cards read flat, lit evenly; from afar the impostor bakes the same clumps). A vertex colour holds
// the crown's own shade: dark deep inside and under each clump, full on the sunny outer domes.
export function buildOak(seed, H = 12) {
  const rnd = mulberry32(seed);
  const R = (a, b) => a + (b - a) * rnd();
  const trunkTop = H * R(0.28, 0.32);
  const lean = new THREE.Vector2(R(-0.25, 0.25), R(-0.25, 0.25));
  const crook = mulberry32(seed + 5003), C = (a, b) => a + (b - a) * crook();   // the limbs' bends (apart from the crown's numbers)
  const pts = [], rr = [];
  for (let i = 0; i <= 5; i++) { const t = i / 5; pts.push(new THREE.Vector3(lean.x * t + C(-0.08, 0.08) * (i > 0), trunkTop * t, lean.y * t + C(-0.08, 0.08) * (i > 0))); rr.push(0.1 + H * 0.03 * Math.pow(1 - t * 0.6, 1.2)); }
  // deep-furrowed grey bark on great buttress roots, moss on the roots and along the tops of the limbs
  const trunk = trunkTube(pts, rr, 16, BARK.oak, t => t * t * 0.3,
    { k: 1.0, h: 1.4, lobes: 6, w: 0.3, wob: 0.06, seed: seed * 7 + 1 },
    (i, a, n, p) => [0, mossAt(p.y, n, 0.8, 1.5), soilAt(p.y)]);
  const limbLook = (i, a, n) => [0, 0.55 * Math.max(0, n.y - 0.2), 0];
  const top = pts[pts.length - 1];
  const cy = trunkTop + (H - trunkTop) * 0.47, ry = (H - trunkTop) * 0.5, rx = H * 0.46;
  const centre = new THREE.Vector3(lean.x, cy, lean.y);
  // clumps on a dome: a ring low and wide, a ring higher, a crown on top; a few inside to close the gaps
  const clumps = [];
  const ring = (n, el, rad, size) => {
    const a0 = R(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * Math.PI * 2 + R(-0.25, 0.25), e = el + R(-0.12, 0.12);
      const c = new THREE.Vector3(Math.cos(a) * Math.cos(e) * rx * rad, Math.sin(e) * ry * rad, Math.sin(a) * Math.cos(e) * rx * rad).add(centre);
      clumps.push({ c, r: size * R(0.85, 1.15) });
    }
  };
  ring(7, -0.15, 0.78, H * 0.17);
  ring(6, 0.45, 0.72, H * 0.16);
  ring(3, 1.0, 0.62, H * 0.15);
  ring(4, 0.1, 0.35, H * 0.15);
  const cards = [], sticks = [], shade = [];
  // limbs: the trunk forks into three or four, each clump hangs off the nearest limb
  const limbs = [];
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * Math.PI * 2 + R(-0.4, 0.4);
    const end = new THREE.Vector3(Math.cos(a) * rx * 0.45, cy + R(-0.5, 1.2), Math.sin(a) * rx * 0.45).add(new THREE.Vector3(lean.x, 0, lean.y));
    // a limb leaves the trunk steeply and bends out: two crooks on the way, thick at the fork
    const start = top.clone().add(new THREE.Vector3(0, -0.45, 0));
    const m1 = start.clone().lerp(end, 0.3).add(new THREE.Vector3(C(-0.25, 0.25), 0.55, C(-0.25, 0.25)));
    const m2 = start.clone().lerp(end, 0.65).add(new THREE.Vector3(C(-0.3, 0.3), 0.35, C(-0.3, 0.3)));
    const rt = rr[rr.length - 1];
    sticks.push(tube([start, m1, m2, end], [rt * 0.82, rt * 0.62, rt * 0.42, 0.06], 10, BARK.oak, u => u * 0.4, { look: limbLook }));
    limbs.push(end);
  }
  const _n = new THREE.Vector3(), _q = new THREE.Vector3();
  for (const { c, r } of clumps) {
    let best = limbs[0];
    for (const l of limbs) if (l.distanceToSquared(c) < best.distanceToSquared(c)) best = l;
    sticks.push(tube([best, best.clone().lerp(c, 0.6).add(new THREE.Vector3(0, 0.2, 0)), c], [0.07, 0.045, 0.02], 5, BARK.oak, u => 0.4 + u * 0.3, { look: limbLook }));
    // how exposed the clump is: outer and upper clumps take the sky, inner and low ones sit in the crown's shade
    _q.copy(c).sub(centre); _q.x /= rx; _q.y /= ry; _q.z /= rx;
    const out = Math.min(1, _q.length()), up = _q.y;
    const clumpLight = 0.5 + 0.35 * out + 0.15 * Math.max(-1, Math.min(1, up));
    const n = 11;
    for (let k = 0; k < n; k++) {
      // spread over the ball, upper half fuller (leaves face the light)
      const z = R(-0.75, 1), a = R(0, Math.PI * 2), sr = Math.sqrt(1 - z * z);
      _n.set(Math.cos(a) * sr, z, Math.sin(a) * sr);
      const p = c.clone().addScaledVector(_n, r * R(0.35, 0.8));
      const nn = _n.clone().add(new THREE.Vector3(R(-0.3, 0.3), R(-0.1, 0.3), R(-0.3, 0.3))).normalize();
      const tg = new THREE.Vector3(R(-1, 1), R(-1, 1), R(-1, 1)).cross(nn).normalize();
      const sz = r * R(1.0, 1.3);
      const m = cardMatrix(p.clone().addScaledVector(tg, -sz * 0.5), tg, rollFacing(tg, nn));
      const g = card(CELLS.oak, sz, sz, m, 0.5 + 0.2 * out, 0.9, c, 0.3);
      // per vertex: the clump's underside darker than its dome
      const P = g.attributes.position, col = new Float32Array(P.count * 3);
      for (let i = 0; i < P.count; i++) {
        const d = (P.getY(i) - c.y) / r;
        const v = clumpLight * (0.62 + 0.38 * Math.min(1, Math.max(0, d * 0.7 + 0.55)));
        col[i * 3] = v * 0.97; col[i * 3 + 1] = v; col[i * 3 + 2] = v * 0.94;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      cards.push(g);
    }
  }
  return { trunk: mergeGeometries([trunk, ...sticks]), crown: mergeGeometries(cards), height: H, crownR: rx, trunkR: rr[0], crownBase: trunkTop * 0.9 };
}

export function buildDead(seed, H = 11) {
  const rnd = mulberry32(seed);
  const R = (a, b) => a + (b - a) * rnd();
  const pts = [], rr = [];
  for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push(new THREE.Vector3(R(-0.1, 0.1) * t, H * t, R(-0.1, 0.1) * t)); rr.push(0.03 + 0.2 * Math.pow(1 - t, 1.2)); }
  // a snag: the bark fallen off but for ragged patches round its foot, the wood under it weathered silver-grey
  // (aBark x: the bare wood's share)
  const bare = (p, a) => smooth(0.15, 1.6, p.y - 0.45 * Math.sin(a * 2 + seed) - 0.25 * Math.sin(a * 5 + seed * 3));
  const parts = [trunkTube(pts, rr, 12, BARK.pine, t => t * t * 0.5,
    { k: 0.55, h: 0.75, lobes: 4, w: 0.38, wob: 0.06, seed: seed * 7 + 1 },
    (i, a, n, p) => [bare(p, a), mossAt(p.y, n, 0.6, 1.0), soilAt(p.y)])];
  const cards = [];
  for (let k = 0; k < 9; k++) {
    const h = H * R(0.3, 0.92), a = R(0, Math.PI * 2), len = R(0.8, 2.6) * (1 - h / H * 0.6);
    const dir = new THREE.Vector3(Math.cos(a), R(-0.3, 0.4), Math.sin(a)).normalize();
    const base = new THREE.Vector3(0, h, 0);
    parts.push(tube([base, base.clone().addScaledVector(dir, len)], [0.05, 0.012], 4, BARK.pine, u => 0.3 + u * 0.3, { look: () => [1, 0, 0] }));
    const m = cardMatrix(base.clone().addScaledVector(dir, len * 0.4), dir, R(0, Math.PI));
    cards.push(card(CELLS.twigs, 1.4, len * 0.9 + 0.4, m, 0.3, 0.6, null));
  }
  return { trunk: mergeGeometries(parts), crown: mergeGeometries(cards), height: H, crownR: 2, trunkR: rr[0], crownBase: H * 0.3 };
}

// undergrowth: crossed cards. Per standing plant: its cell, its cards' size (m, square like the cells), their lean
const PLANT_CARDS = {
  flowers: [CELLS.flowers, 0.6, 0.8, 0.16], tuft: [CELLS.grassTuft, 0.65, 0.9, 0.22], lavender: [CELLS.lavender, 0.62, 0.8, 0.14],
  poppy: [CELLS.poppy, 0.6, 0.8, 0.18], yarrow: [CELLS.yarrow, 0.55, 0.75, 0.14], seedgrass: [CELLS.seedGrass, 0.8, 1.05, 0.12],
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
  } else if (kind === 'bush') {
    const centre = new THREE.Vector3(0, 0.5, 0);
    for (let k = 0; k < 9; k++) {
      const d = new THREE.Vector3(R(-1, 1), R(0.2, 1), R(-1, 1)).normalize();
      const p = d.clone().multiplyScalar(0.35).add(new THREE.Vector3(0, R(0.1, 0.4), 0));
      cards.push(card(CELLS.bush, R(0.9, 1.3), R(0.9, 1.3), cardMatrix(p.addScaledVector(d, -0.5), d, R(0, Math.PI)), 0.1, 0.7, centre, 0.45));
    }
  } else if (kind === 'juniper') {
    // sprigs out of the middle, up and outwards
    const centre = new THREE.Vector3(0, 0.3, 0);
    for (let k = 0; k < 7; k++) {
      const a = k / 7 * Math.PI * 2 + R(-0.3, 0.3), out = k < 5 ? R(0.45, 0.9) : R(0, 0.2);
      const d = new THREE.Vector3(Math.cos(a) * out, 1, Math.sin(a) * out).normalize(), len = R(0.75, 1.15);
      cards.push(card(CELLS.juniper, len, len, cardMatrix(new THREE.Vector3(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08), d, R(0, Math.PI)), 0.05, 0.45, centre, 0.45));
    }
  } else {
    // standing plants: crossed cards, leaning out a little (seen from above they were three lines)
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
