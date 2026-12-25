import { MAP_SIZE, CELL } from './terrain.js';

const HALF = MAP_SIZE / 2;
const MOVE = 2, TURN = 0.05, WIDER = 0.02, TURN_DOT = Math.cos(TURN / 2);
const BINS = 256, RINGS = 58, NEAREST = 9, GROW = 1.07, LOG_GROW = Math.log(GROW), BIN = 2 * Math.PI / BINS;
const EYE_UP = 1, SINK = 0.3, BLIND = 26;
const RING = Float32Array.from({ length: RINGS }, (_, i) => NEAREST * GROW ** i);

export class ViewCull {
  constructor(terrain, terrainView) {
    this.terrain = terrain; this.terrainView = terrainView;
    this.epoch = 0;
    this.margin = MOVE;
    this.x = 1e9; this.y = 0; this.z = 0;
    this.q = [0, 0, 0, 0]; this.half = [0, 0];
    this.planes = new Float32Array(16);
    this.horizon = new Float32Array(BINS * (RINGS + 1));
    this.range = [0, 0];
    this.stale = true;
  }

  invalidate() { this.stale = true; }

  update(dt, camera) {
    const p = camera.position, q = camera.quaternion, pe = camera.projectionMatrix.elements, Q = this.q, hx = Math.atan(1 / pe[0]), hy = Math.atan(1 / pe[5]);
    const moved = this.stale || Math.hypot(p.x - this.x, p.y - this.y, p.z - this.z) > MOVE;
    const turned = Math.abs(q.x * Q[0] + q.y * Q[1] + q.z * Q[2] + q.w * Q[3]) < TURN_DOT || Math.abs(hx - this.half[0]) > WIDER || Math.abs(hy - this.half[1]) > WIDER;
    if (!moved && !turned) return;
    this.epoch++; this.stale = false;
    if (moved) { this.x = p.x; this.y = p.y; this.z = p.z; this.look(); }
    Q[0] = q.x; Q[1] = q.y; Q[2] = q.z; Q[3] = q.w; this.half[0] = hx; this.half[1] = hy;
    const e = camera.matrixWorld.elements, P = this.planes;
    for (let i = 0; i < 4; i++) {
      const a = i < 2 ? 0 : 4, s = i & 1 ? 1 : -1, h = this.half[i >> 1] + TURN + WIDER, c = Math.cos(h) * s, b = Math.sin(h);
      const nx = c * e[a] - b * e[8], ny = c * e[a + 1] - b * e[9], nz = c * e[a + 2] - b * e[10];
      P[i * 4] = nx; P[i * 4 + 1] = ny; P[i * 4 + 2] = nz; P[i * 4 + 3] = MOVE - nx * this.x - ny * this.y - nz * this.z;
    }
  }

  look() {
    const { heights: H, NN } = this.terrain, h = this.horizon, eye = this.y + EYE_UP;
    for (let b = 0; b < BINS; b++) {
      const dx = Math.cos((b + 0.5) * BIN) / CELL, dz = Math.sin((b + 0.5) * BIN) / CELL, x0 = (this.x + HALF) / CELL + 0.5, z0 = (this.z + HALF) / CELL + 0.5;
      let top = -1e9, o = b * (RINGS + 1);
      h[o] = top;
      for (let j = 0; j < RINGS; j++) {
        const i = Math.floor(x0 + dx * RING[j]), k = Math.floor(z0 + dz * RING[j]);
        if (i >= 0 && k >= 0 && i < NN && k < NN) { const s = (H[i * NN + k] - SINK - eye) / RING[j]; if (s > top) top = s; }
        h[++o] = top;
      }
    }
  }

  behindHill(x, z, r, top) {
    const dx = x - this.x, dz = z - this.z, d = Math.hypot(dx, dz), near = d - r - MOVE;
    if (near < BLIND) return false;
    const slope = (top - this.y - EYE_UP) / (top > this.y + EYE_UP ? near : d + r);
    const j = Math.min(RINGS, 1 + Math.floor(Math.log(near / NEAREST) / LOG_GROW)), a = Math.atan2(dz, dx), w = Math.asin(Math.min(1, (r + MOVE) / d));
    const b1 = Math.ceil((a + w) / BIN);
    for (let b = Math.floor((a - w) / BIN) - 1; b <= b1; b++) if (this.horizon[((b % BINS) + BINS) % BINS * (RINGS + 1) + j] <= slope) return false;
    return true;
  }

  ball(x, y, z, r) {
    const P = this.planes;
    return P[0] * x + P[1] * y + P[2] * z + P[3] > -r && P[4] * x + P[5] * y + P[6] * z + P[7] > -r
      && P[8] * x + P[9] * y + P[10] * z + P[11] > -r && P[12] * x + P[13] * y + P[14] * z + P[15] > -r;
  }

  sees(x, y, z, r, top) { return this.ball(x, y, z, r) && !this.behindHill(x, z, r, top); }

  box(x0, y0, z0, x1, y1, z1) {
    const P = this.planes;
    for (let i = 0; i < 16; i += 4) if (P[i] * (P[i] > 0 ? x1 : x0) + P[i + 1] * (P[i + 1] > 0 ? y1 : y0) + P[i + 2] * (P[i + 2] > 0 ? z1 : z0) + P[i + 3] < 0) return false;
    return true;
  }

  distance(x0, z0, x1, z1) { return Math.max(0, Math.hypot(Math.max(x0 - this.x, 0, this.x - x1), Math.max(z0 - this.z, 0, this.z - z1)) - MOVE); }

  square(x0, z0, size, tall) {
    const r = this.terrainView.heightRange(x0, z0, x0 + size, z0 + size, this.range);
    return this.box(x0, r[0] - 0.5, z0, x0 + size, r[1] + tall, z0 + size) && !this.behindHill(x0 + size / 2, z0 + size / 2, size * 0.7072, r[1] + tall);
  }
}
