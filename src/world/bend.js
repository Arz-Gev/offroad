import * as THREE from 'three';
import { ORIGIN } from './origin.js';

export const BLOCK = 32, BEND_CPM = 4;
const CELL = 1 / BEND_CPM, SPAN = BLOCK * CELL, Q = 5;
const SPRING = 7.2, DAMP = 0.2, FADE = 2.4, FAR = 44, BUMPER = 0.42, BRUSH = 0.32, AIR = 2.6;

export const BEND = { uBend: { value: new THREE.Vector4(0, 0, 0, 0) } };

export const BEND_GLSL = `
uniform vec4 uBend;
vec4 bendAt(vec2 xz, vec2 pat) {
  vec2 d = xz - uBend.xy;
  if (uBend.z <= 0.0 || dot(d, d) > uBend.z) return vec4(0.0);
  return textureLod(tSoil, vec3(((xz + pat) * ${BEND_CPM}.0 + 0.5) / 1024.0, 5.0), 0.0);
}
vec2 bendShake(vec4 b, float t, float ph) { return b.xy + b.z * vec2(sin(t * 23.0 + ph * 6.3), sin(t * 19.0 + ph * 11.0)) * 0.3; }
`;

export class Bend {
  constructor(heightAt) {
    this.heightAt = heightAt;
    this.blocks = new Map();
    this.pool = [];
    this.pushes = [];
    this.v = new THREE.Vector3();
  }

  block(i, j) {
    const key = (i + 1048576) * 2097152 + j + 1048576;
    let b = this.blocks.get(key);
    if (!b) {
      b = this.pool.pop() || { a: new Float32Array(BLOCK * BLOCK * Q) };
      b.i = i; b.j = j; b.key = key; b.touched = true; b.done = false;
      this.blocks.set(key, b);
    }
    return b;
  }

  cover(x0, z0, x1, z1) {
    const f = v => Math.floor(v / SPAN), a0 = f(x0 + ORIGIN.x), a1 = f(x1 + ORIGIN.x), b0 = f(z0 + ORIGIN.z), b1 = f(z1 + ORIGIN.z);
    for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) this.block(a, b).touched = true;
  }

  burst(x, z, r, power) {
    this.pushes.push({ x, z, r, power });
    this.cover(x - r, z - r, x + r, z + r);
  }

  truck(v) {
    const { mid, half } = v.crush, S = Math.hypot(v.vel.x, v.vel.z), rl = Math.hypot(v.right.x, v.right.z) || 1, fl = Math.hypot(v.fwd.x, v.fwd.z);
    const T = this.t ||= {};
    T.on = fl > 0.35 && v.up.y > 0.2 && half.x > 0;
    if (!T.on) return T;
    T.fx = v.fwd.x / fl; T.fz = v.fwd.z / fl; T.rx = v.right.x / rl; T.rz = v.right.z / rl;
    T.w = half.x; T.z0 = mid.z - half.z; T.z1 = mid.z + half.z; T.x = v.pos.x; T.z = v.pos.z; T.y = v.pos.y; T.s = S;
    T.uy = v.up.y; T.sx = v.right.y; T.sz = -v.fwd.y;
    const go = S > 0.4 ? 1 / S : 0;
    T.vx = v.vel.x * go; T.vz = v.vel.z * go;
    T.lx = T.vx * T.rx + T.vz * T.rz; T.lz = -(T.vx * T.fx + T.vz * T.fz);
    T.air = Math.min(1, (S / 24) ** 2);
    const m = T.air > 0.02 ? AIR : BRUSH, ex = Math.max(-T.z0, T.z1) + m, e = Math.hypot(ex, T.w + m);
    this.cover(T.x - e, T.z - e, T.x + e, T.z + e);
    return T;
  }

  update(dt, v) {
    dt = Math.min(dt, 0.05);
    const T = this.truck(v), out = [], push = this.pushes, steps = dt > 0.02 ? 2 : 1, h = dt / steps, calm = Math.exp(-FADE * dt), lead = 1 - Math.exp(-28 * dt);
    BEND.uBend.value.set(v.pos.x, v.pos.z, this.blocks.size ? FAR * FAR : 0, 0);
    for (const b of this.blocks.values()) {
      const a = b.a, x0 = b.i * SPAN - ORIGIN.x, z0 = b.j * SPAN - ORIGIN.z;
      if (Math.hypot(x0 + SPAN / 2 - v.pos.x, z0 + SPAN / 2 - v.pos.z) > FAR - 8) { this.end(b, out); continue; }
      let most = 0;
      const near = T.on && Math.hypot(x0 + SPAN / 2 - T.x, z0 + SPAN / 2 - T.z) < SPAN * 0.71 + Math.max(-T.z0, T.z1) + AIR + 1;
      for (let i = 0, o = 0; i < BLOCK; i++) for (let j = 0; j < BLOCK; j++, o += Q) {
        const x = x0 + i * CELL, z = z0 + j * CELL;
        let held = false;
        if (near) {
          const dx = x - T.x, dz = z - T.z, lx = dx * T.rx + dz * T.rz, lz = -(dx * T.fx + dz * T.fz), ox = Math.abs(lx) - T.w, oz = Math.max(T.z0 - lz, lz - T.z1), off = Math.max(ox, oz);
          if (off < BRUSH) {
            const under = T.y + lx * T.sx + lz * T.sz - this.heightAt(x, z), k = 1 - Math.max(0, Math.min(1, (under - 0.25) / 0.6));
            if (k > 0) {
              held = true;
              let tx, tz;
              if (off > 0) { const s = 0.55 * (1 - off / BRUSH) * k, side = ox >= oz ? Math.sign(lx) : 0, end = ox >= oz ? 0 : lz < T.z0 ? 1 : -1; tx = (T.rx * side + T.fx * end) * s; tz = (T.rz * side + T.fz * end) * s; }
              else {
                let run = 9;
                if (T.lx > 1e-3) run = Math.min(run, (T.w - lx) / T.lx); else if (T.lx < -1e-3) run = Math.min(run, (-T.w - lx) / T.lx);
                if (T.lz > 1e-3) run = Math.min(run, (T.z1 - lz) / T.lz); else if (T.lz < -1e-3) run = Math.min(run, (T.z0 - lz) / T.lz);
                const had = Math.sqrt(a[o] * a[o] + a[o + 1] * a[o + 1]);
                if (T.s > 0.4) { const s = Math.max(Math.atan(run / BUMPER), Math.min(had, 1.35)) * k; tx = T.vx * s; tz = T.vz * s; }
                else if (had > 0.5) { tx = a[o]; tz = a[o + 1]; }
                else { const q = Math.sign(lx) * 1.1 * k; tx = T.rx * q; tz = T.rz * q; }
              }
              a[o] += (tx - a[o]) * lead; a[o + 1] += (tz - a[o + 1]) * lead; a[o + 2] = a[o + 3] = 0;
            }
          } else if (T.air > 0.02 && off < AIR) {
            const s = T.air * (1 - off / AIR) * (lz < 0 ? 0.5 : 1);
            a[o + 2] += T.vx * s * 14 * dt; a[o + 3] += T.vz * s * 14 * dt;
            if (s > a[o + 4]) a[o + 4] = s;
          }
        }
        for (const p of push) {
          const dx = x - p.x, dz = z - p.z, d = Math.sqrt(dx * dx + dz * dz);
          if (d < p.r) { const s = p.power * (1 - d / p.r) / Math.max(d, 0.1); a[o + 2] += dx * s; a[o + 3] += dz * s; a[o + 4] = Math.max(a[o + 4], Math.min(1, p.power * 0.12 * (1 - d / p.r))); }
        }
        if (!held && a[o] === 0 && a[o + 1] === 0 && a[o + 2] === 0 && a[o + 3] === 0 && a[o + 4] === 0) continue;
        if (!held) for (let k = 0; k < steps; k++) {
          const wide = 2 * DAMP * SPRING + 0.35 * Math.sqrt(a[o + 2] * a[o + 2] + a[o + 3] * a[o + 3]);
          a[o + 2] += (-SPRING * SPRING * a[o] - wide * a[o + 2]) * h; a[o + 3] += (-SPRING * SPRING * a[o + 1] - wide * a[o + 3]) * h;
          a[o] += a[o + 2] * h; a[o + 1] += a[o + 3] * h;
        }
        a[o + 4] *= calm;
        const m = Math.abs(a[o]) + Math.abs(a[o + 1]) + a[o + 4] + (Math.abs(a[o + 2]) + Math.abs(a[o + 3])) * 0.1;
        if (m < 1e-4 && !held) a[o] = a[o + 1] = a[o + 2] = a[o + 3] = a[o + 4] = 0;
        if (m > most) most = m;
      }
      if (most < 0.006 && !b.touched) this.end(b, out); else out.push(b);
      b.touched = false;
    }
    push.length = 0;
    return out;
  }

  end(b, out) { b.a.fill(0); b.done = true; out.push(b); this.blocks.delete(b.key); this.pool.push(b); }
}
