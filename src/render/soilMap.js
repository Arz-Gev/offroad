import * as THREE from 'three';
import { SIDE, COARSE } from '../world/soil.js';
import { WAKE_LAYER } from '../world/wake.js';

const N = 1024, B = 32, CC = COARSE * COARSE;
const NONE = 0, SPOTS = 14;
const SKIN = 2, MID = 3, FAR = 4, SWAY = 5;

export const SOIL = { tSoil: { value: null }, uSoilC: { value: new THREE.Vector4(0, 0, 0, 0) } };

export const SOIL_GLSL = `
precision highp sampler2DArray;
uniform highp sampler2DArray tSoil;
uniform vec4 uSoilC;
vec4 soilNear(vec2 p) { return textureLod(tSoil, vec3((p * 32.0 + 0.5) / ${N}.0, 0.0), 0.0); }
vec4 soilSkin(vec2 p) { return textureLod(tSoil, vec3((p * 32.0 + 0.5) / ${N}.0, ${SKIN}.0), 0.0); }
vec4 soilMid(vec2 p) { return textureLod(tSoil, vec3((p * 8.0 + 0.125) / ${N}.0, ${MID}.0), 0.0); }
vec4 soilFar(vec2 p) { return textureLod(tSoil, vec3((p * 2.0 - 0.0625) / ${N}.0, ${FAR}.0), 0.0); }
vec4 soilShape(vec2 xz, vec2 pat) {
  vec2 dw = abs(xz - uSoilC.xy);
  float m = max(dw.x, dw.y);
  if (uSoilC.z < 0.5 || m > 58.0) return vec4(0.0);
  float k = 1.0 - smoothstep(11.5, 14.5, m);
  vec4 c = vec4(0.0);
  if (k < 1.0) c = soilMid(xz + pat) * (1.0 - smoothstep(50.0, 58.0, m));
  if (k > 0.0) c = mix(c, soilNear(xz + pat), k);
  return c;
}
`;

export class SoilMap {
  constructor(renderer, soil) {
    this.renderer = renderer; this.soil = soil;
    this.target = new THREE.WebGLArrayRenderTarget(N, N, 7, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    this.target.texture.colorSpace = THREE.NoColorSpace;
    renderer.initRenderTarget(this.target);
    SOIL.tSoil.value = this.target.texture;
    this.have = [0, 1, 2].map(() => new Float64Array(B * B));
    this.at = [0, 1, 2].map(() => ({ x: NaN, z: NaN, v: -1 }));
    this.buf = new Float32Array(72 * 72 * 4);
    this.fat = new Float32Array(66 * 66 * 12);
    this.zero = new Float32Array(B * B * 12);
    this.m = new Uint32Array(72 * 72); this.b = new Uint16Array(72 * 72);
    this.g = new Float32Array(74 * 74 * 2);
    this.mids = []; this.fars = [];
    this.late = new Set(); this.later = new Set();
    this.tick = 0;
    this.sent = 0;
  }

  begin() {
    const r = this.renderer, gl = r.getContext(), s = r.state;
    s.activeTexture(gl.TEXTURE0);
    s.bindTexture(gl.TEXTURE_2D_ARRAY, r.properties.get(this.target.texture).__webglTexture);
    s.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    s.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    s.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    s.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); s.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); s.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    s.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, 0); s.pixelStorei(gl.UNPACK_SKIP_IMAGES, 0);
    this.gl = gl;
  }

  send(layer, x, y, w, h, data, deep = 1) {
    const gl = this.gl;
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, y, layer, w, h, deep, gl.RGBA, gl.FLOAT, data, 0);
    this.sent++;
  }

  split(a0, b0, na, nb, fn) {
    for (let a = 0; a < na;) {
      const x = (a0 + a) & N - 1, w = Math.min(na - a, N - x, 64);
      for (let b = 0; b < nb;) {
        const y = (b0 + b) & N - 1, h = Math.min(nb - b, N - y, 64);
        fn(a0 + a, b0 + b, w, h, x, y);
        b += h;
      }
      a += w;
    }
  }

  fine(i0, j0, ni, nj) {
    this.split(i0, j0, ni, nj, (i, j, w, h, x, y) => {
      const S = this.soil, { fat, m, b: born } = this, W = w + 2, H = h + 2, G = S.B, R = S.W, Q = S.Q, F = S.F, one = w * h * 4;
      S.load(i - 1, j - 1, W, H);
      S.marks(i, j, w, h, m); S.births(i, j, w, h, born);
      for (let b = 0, o = 0; b < h; b++) for (let a = 0, c = H + b + 1; a < w; a++, o += 4, c += H) {
        const v = m[a * h + b], p = o + one, q = p + one;
        fat[o] = G[c]; fat[o + 1] = (G[c + H] - G[c - H]) * 16; fat[o + 2] = (G[c + 1] - G[c - 1]) * 16; fat[o + 3] = R[c] / 255;
        fat[p] = (v & 255) / 256; fat[p + 1] = ((v >>> 8 & 255) - 128) / 400; fat[p + 2] = (v >>> 16 & 255) / 256 * 2 * Math.PI; fat[p + 3] = (v >>> 30) + (v >>> 24 & 63) / 64;
        fat[q] = Q[c] * 25; fat[q + 1] = F[c] / 127; fat[q + 2] = born[a * h + b]; fat[q + 3] = 0;
      }
      this.send(0, x, y, w, h, fat, 3);
    });
  }

  mid(a0, b0, na, nb) {
    this.split(a0, b0, na, nb, (a1, b1, w, h, x, y) => {
      const S = this.soil, { buf, g } = this, W = w + 2, H = h + 2;
      let tx = NaN, tz = NaN, t = null, at = 0;
      for (let a = 0; a < W; a++) for (let b = 0; b < H; b++) {
        const p = a1 - 1 + a, q = b1 - 1 + b;
        if (p >> 3 !== tx || q >> 3 !== tz) { tx = p >> 3; tz = q >> 3; t = S.midOf(tx, tz); at = S.midAt; }
        const c = at + (p & 7) * COARSE + (q & 7), o = (a * H + b) * 2;
        g[o] = t ? t[c] * 1e-4 : 0; g[o + 1] = t ? t[c + CC] / 255 : 0;
      }
      for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) {
        const c = ((a + 1) * H + b + 1) * 2, o = (b * w + a) * 4;
        buf[o] = g[c]; buf[o + 1] = (g[c + 2 * H] - g[c - 2 * H]) * 4; buf[o + 2] = (g[c + 2] - g[c - 2]) * 4; buf[o + 3] = g[c + 1];
      }
      this.send(MID, x, y, w, h, buf);
    });
  }

  far(a0, b0, na, nb) {
    this.split(a0, b0, na, nb, (a1, b1, w, h, x, y) => {
      const S = this.soil, buf = this.buf;
      for (let a = 0; a < w; a++) for (let b = 0; b < h; b++) {
        const p = a1 + a, q = b1 + b, t = S.midOf(p >> 1, q >> 1), at = S.midAt + (p & 1) * 4 * COARSE + (q & 1) * 4, o = (b * w + a) * 4;
        let z = 0, v = 0;
        if (t) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const c = at + i * COARSE + j; z += t[c]; v += t[c + CC]; }
        buf[o] = z / 16 * 1e-4; buf[o + 1] = 0; buf[o + 2] = 0; buf[o + 3] = v / 16 / 255;
      }
      this.send(FAR, x, y, w, h, buf);
    });
  }

  settle(k, cx, cz, version, holds, fill) {
    const at = this.at[k], have = this.have[k], S = this.soil;
    if (at.x === cx && at.z === cz && at.v === version()) return;
    at.x = cx; at.z = cz;
    for (let a = cx - B / 2; a < cx + B / 2; a++) for (let b = cz - B / 2; b < cz + B / 2; b++) {
      const q = (a & B - 1) * B + (b & B - 1), key = holds(a, b) ? S.key(a, b) : NONE;
      if (have[q] === key) continue;
      const was = have[q];
      have[q] = key;
      if (key !== NONE) fill(a, b);
      else if (was !== NONE) this.send(k === 0 ? 0 : k + 2, (a & B - 1) * B, (b & B - 1) * B, B, B, this.zero, k === 0 ? 3 : 1);
    }
    at.v = version();
  }

  wake(from, n) {
    this.renderer.setRenderTarget(from);
    this.begin();
    this.gl.copyTexSubImage3D(this.gl.TEXTURE_2D_ARRAY, 0, 0, 0, WAKE_LAYER, 0, 0, n, n);
  }

  wetness(from, n) {
    this.renderer.setRenderTarget(from);
    this.begin();
    this.gl.copyTexSubImage3D(this.gl.TEXTURE_2D_ARRAY, 0, 256, 256, WAKE_LAYER, 0, 0, n, n);
  }

  sway(blocks) {
    if (!blocks.length) return;
    const { buf } = this;
    this.begin();
    for (const { i, j, a } of blocks) {
      for (let p = 0, s = 0; p < B; p++) for (let q = 0; q < B; q++, s += 5) { const o = (q * B + p) * 4; buf[o] = a[s]; buf[o + 1] = a[s + 1]; buf[o + 2] = a[s + 4]; buf[o + 3] = 0; }
      this.send(SWAY, (i & B - 1) * B, (j & B - 1) * B, B, B, buf);
    }
  }

  dabs(S) {
    const n = Math.min(SPOTS, S.spots.length), P = S.spot;
    for (let q = 0; q < n; q++) {
      const s = S.spots[q], o = s * 4, i = S.tx[s] * SIDE, j = S.tz[s] * SIDE, d = [i + P[o] - 1, j + P[o + 1] - 1, i + P[o + 2] + 1, j + P[o + 3] + 1];
      S.isSpot[s] = 0;
      S.refresh(s);
      this.rect(0, d, 1, (a, b, w, h) => this.fine(a, b, w, h));
      this.late.add(s); this.later.add(s);
    }
    S.spots.splice(0, n);
  }

  has(k, a, b) { return this.have[k][(a & B - 1) * B + (b & B - 1)] === this.soil.key(a, b); }

  rect(k, d, scale, fill) {
    const a0 = Math.floor(d[0] / scale), b0 = Math.floor(d[1] / scale), a1 = Math.floor(d[2] / scale), b1 = Math.floor(d[3] / scale);
    let all = true;
    for (let a = a0 >> 5; a <= a1 >> 5 && all; a++) for (let b = b0 >> 5; b <= b1 >> 5; b++) if (!this.has(k, a, b) && Math.max(Math.abs(a - this.at[k].x + 0.5), Math.abs(b - this.at[k].z + 0.5)) > B / 2) { all = false; break; }
    if (all) { fill(a0, b0, a1 - a0 + 1, b1 - b0 + 1); return; }
    for (let a = a0 >> 5; a <= a1 >> 5; a++) for (let b = b0 >> 5; b <= b1 >> 5; b++) {
      if (!this.has(k, a, b)) continue;
      const x0 = Math.max(a0, a * B), y0 = Math.max(b0, b * B), x1 = Math.min(a1, a * B + B - 1), y1 = Math.min(b1, b * B + B - 1);
      fill(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    }
  }

  update(eye) {
    const S = this.soil, D = S.dirty;
    this.tick++;
    const cx = Math.floor(eye.x + S.ox), cz = Math.floor(eye.z + S.oz);
    SOIL.uSoilC.value.set(cx - S.ox, cz - S.oz, S.n > 0 ? 1 : 0, S.time);
    if (!S.n) { for (const a of this.at) a.x = NaN; return; }
    const live = [];
    for (let i = 0; i < D.length; i++) {
      const d = D[i];
      if (!d || d[2] < d[0]) continue;
      live.push([d[0], d[1], d[2], d[3]]);
      for (let a = d[0] >> 5; a <= d[2] >> 5; a++) for (let b = d[1] >> 5; b <= d[3] >> 5; b++) { const s = S.slot(a, b); if (s >= 0) S.refresh(s); }
      for (const L of [this.mids, this.fars]) { const m = L[i] ||= [1, 1, 0, 0]; if (m[2] < m[0]) { m[0] = d[0]; m[1] = d[1]; m[2] = d[2]; m[3] = d[3]; } else { m[0] = Math.min(m[0], d[0]); m[1] = Math.min(m[1], d[1]); m[2] = Math.max(m[2], d[2]); m[3] = Math.max(m[3], d[3]); } }
      d[2] = d[0] - 1;
    }
    this.begin();
    this.settle(0, cx, cz, () => S.version, (a, b) => S.slot(a, b) >= 0 || (S.old.has(S.key(a, b)) && S.make(a, b) >= 0), (a, b) => this.fine(a * B, b * B, B, B));
    this.settle(1, cx >> 2, cz >> 2, () => S.wide, (a, b) => S.quads.has(S.key(a, b)), (a, b) => this.mid(a * B, b * B, B, B));
    this.settle(2, cx >> 4, cz >> 4, () => S.wide, (a, b) => S.patches.has(S.key(a, b)), (a, b) => this.far(a * B, b * B, B, B));
    for (const d of live) this.rect(0, d, 1, (a, b, w, h) => this.fine(a, b, w, h));
    if (S.spots.length) this.dabs(S);
    const flush = (L, k, scale, fill, pad) => { for (const m of L) if (m && m[2] >= m[0]) { this.rect(k, [m[0] - pad, m[1] - pad, m[2] + pad, m[3] + pad], scale, fill); m[2] = m[0] - 1; } };
    const tiles = (L, k, scale, fill, pad) => { for (const s of L) { const i = S.tx[s] * SIDE, j = S.tz[s] * SIDE; this.rect(k, [i - pad, j - pad, i + SIDE - 1 + pad, j + SIDE - 1 + pad], scale, fill); } L.clear(); };
    if (this.tick % 5 === 0) tiles(this.late, 1, SIDE / COARSE, (a, b, w, h) => this.mid(a, b, w, h), 4);
    if (this.tick % 30 === 0) tiles(this.later, 2, SIDE / 2, (a, b, w, h) => this.far(a, b, w, h), 0);
    if (this.tick % 2 === 0) flush(this.mids, 1, SIDE / COARSE, (a, b, w, h) => this.mid(a, b, w, h), 4);
    if (this.tick % 12 === 0) flush(this.fars, 2, SIDE / 2, (a, b, w, h) => this.far(a, b, w, h), 0);
  }
}
