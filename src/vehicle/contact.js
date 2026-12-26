import { SURFACES, HARD } from './tire.js';
import { PRINTS } from '../world/soil.js';
import { chainBump } from './chains.js';
import { STATIONS, COAT } from './coat.js';
import { earthly, newEarth } from '../world/earth.js';
import { smoothstep as ramp } from '../world/noise.js';

export const ROWS = [-0.45, -0.225, 0, 0.225, 0.45];
export const NR = ROWS.length, NS = 72;
export const FAN0 = -80 * Math.PI / 180, DTH = -2 * FAN0 / NS;
const SHARE = [0.1625, 0.225, 0.225, 0.225, 0.1625];
const NF = 13, SUB = NS / (NF - 1), NP = 29, BINS = 96;
const UPRIGHT = 0.3, WEAR = 0.06;
const MARGIN = 0.06, NO_CARS = (0xffff << 16) | 0xffdd, NOT_GROUND = (0xffff << 16) | 0xffdc;
const BLEND = ['z0', 'n', 'deep', 'cut', 'sod', 'top', 'berm', 'bow', 'thick', 'print'];

const PEAK = new Int16Array(NS + 1), EDGE = new Float64Array(NS + 2);
const SIN = new Float64Array(NS), COS = new Float64Array(NS), FAN = [], FS = [], FC = [];
for (let j = 0; j < NS; j++) { SIN[j] = Math.sin(FAN0 + (j + 0.5) * DTH); COS[j] = Math.cos(FAN0 + (j + 0.5) * DTH); }
for (let k = 0; k < NF; k++) { const t = FAN0 + k * SUB * DTH; FAN.push(t); FS.push(Math.sin(t)); FC.push(Math.cos(t)); }

export class Contact {
  constructor(vehicle, mix) {
    this.v = vehicle;
    this.mix = mix;
    const R = vehicle.RAPIER;
    this.HF = R.ShapeType.HeightField;
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.T = new Float64Array(NR * NS); this.L = new Float64Array(NR * NS); this.C = new Int16Array(NR * NS);
    this.raw = new Float64Array(NS); this.env = new Float64Array(NS);
    this.V = new Float64Array(NR * NP);
    this.rt = new Float64Array(3 * NF); this.rn = new Float64Array(3 * NF); this.rc = new Array(3 * NF).fill(null);
    this.surf = new Array(3 * NF).fill(null); this.at = new Int32Array(3 * NF).fill(-1);
    this.bins = new Float32Array(BINS);
    this.half = { x: 0, y: 0, z: 0 };
    this.p = { x: 0, y: 0, z: 0 };
    this.gx = 0; this.gz = 0;
    this.land = null; this.rocks = false; this.dLo = NS; this.dHi = -1;
    this.g = { surf: SURFACES.dirt, mu: 0, crr: 0, soft: null };
    this.soilMix = { z0: 0, n: 1, deep: 0.1, cut: 0, sod: 1, top: 0, berm: 0, bow: 0, thick: 0, print: 0, hard: false, id: 0 };
    this.list = [null, null, null, null]; this.share = [0, 0, 0, 0];
    this.look = c => {
      if (c.parent() === this.v.body || c.isSensor() || this.v.crush.kin(c)) return true;
      if (c.shape.type === this.HF) this.land = this.v.gear.hfData(c); else this.rocks = true;
      return true;
    };
  }

  ground(d, x, z) {
    const cw = d.sx / d.nc, cl = d.sz / d.nr, fx = (x - d.tx + d.sx / 2) / cw, fz = (z - d.tz + d.sz / 2) / cl;
    if (!(fx >= 0 && fx <= d.nc && fz >= 0 && fz <= d.nr)) { this.gx = this.gz = 0; return -1e3; }
    let ix = fx | 0, iz = fz | 0; if (ix === d.nc) ix--; if (iz === d.nr) iz--;
    const u = fx - ix, w = fz - iz, H = d.h, R = d.nr + 1, i = ix * R + iz, sy = d.sy;
    const a = H[i], b = H[i + R], c = H[i + 1], e = H[i + R + 1];
    if (u + w <= 1) { this.gx = (b - a) * sy / cw; this.gz = (c - a) * sy / cl; return (a + (b - a) * u + (c - a) * w) * sy + d.ty; }
    this.gx = (e - c) * sy / cw; this.gz = (e - b) * sy / cl;
    return (e + (c - e) * (1 - u) + (b - e) * (1 - w)) * sy + d.ty;
  }

  cast(w) {
    const v = this.v, R = w.R, width = v.P.tire.width * (w.gone ? 0.82 : 1), far = R + MARGIN, { T, L, C, half } = this;
    this.land = null; this.rocks = false;
    half.x = half.y = half.z = far;
    v.world.collidersWithAabbIntersectingAabb(w.hub, half, this.look);
    T.fill(far); C.fill(-2);
    let flat = false, any = false;
    w.ground = false;
    if (this.land && !this.land.rot) {
      if (this.ground(this.land, w.hub.x, w.hub.z) + v.soil.at(w.hub.x, w.hub.z) > w.hub.y) { this.buried(w, R); return; }
      const l = Math.hypot(this.gx, 1, this.gz);
      flat = w.up.y - this.gx * w.up.x - this.gz * w.up.z > UPRIGHT * l;
      this.low = w.spinAxis.y - this.gx * w.spinAxis.x - this.gz * w.spinAxis.z > 0 ? 1 : -1;
    }
    if (flat) any = this.landFan(w, R, far, width);
    if (!flat && this.land || this.rocks) any = this.rayFan(w, far, width, flat) || any;
    if (!any) { w.contact = false; w.pen = -1; w.collider = null; w.F0 = 0; w.ring.fill(-MARGIN); w.land.fill(-MARGIN); return; }
    this.under(w, flat ? this.land.c : null);
    const kt = w.kt, K = kt * Math.sqrt(R / (2 * (1 + w.belt))) * (2 / Math.PI);
    this.shape(w, width);
    if (w.ground && this.dHi >= this.dLo) this.sink(w, K / (width * R) * (w.gone ? 4 : 1), width);
    const r0 = this.integrate(w, K, width);
    if (r0 > 0) {
      w.kEff = Math.max(0.2 * kt, Math.min(4 * kt, this.stiffness(w, K)));
      w.F0 = r0;
      if (w.give) w.P.addScaledVector(w.spinAxis, w.give);
    } else {
      let nx = 0, ny = 0, nz = 0, most = -1e9, jm = 0;
      const up = w.up, fw = w.fwd;
      for (let i = 0; i < NR * NS; i++) {
        if (C[i] === -2) continue;
        const pen = R - T[i], g = (pen + MARGIN) * (pen + MARGIN), j = i % NS, cs = COS[j], sn = SIN[j];
        nx += (up.x * cs - fw.x * sn) * g; ny += (up.y * cs - fw.y * sn) * g; nz += (up.z * cs - fw.z * sn) * g;
        if (pen > most) { most = pen; jm = i; }
      }
      w.n.set(nx, ny, nz).normalize();
      w.pen = most; w.latOff = 0; w.F0 = 0; w.kEff = kt; w.muRatio = 1; w.crrRatio = 1;
      w.P.copy(w.hub).addScaledVector(w.n, -R);
      const k = C[jm];
      w.collider = k >= 0 ? this.rc[k] : this.land?.c ?? null;
      w.surf = k >= 0 ? this.stone(w, k) : this.g.surf;
      w.ring.fill(-MARGIN);
    }
    w.pen0 = w.pen;
    w.contact = w.pen > -MARGIN;
  }

  buried(w, R) {
    const l = Math.hypot(this.gx, 1, this.gz);
    this.under(w, this.land.c);
    w.n.set(-this.gx / l, 1 / l, -this.gz / l);
    w.P.copy(w.hub).addScaledVector(w.n, -0.5 * R);
    w.pen = w.pen0 = 0.6 * R; w.latOff = 0; w.kEff = 0; w.F0 = this.v.rimMax;
    w.muRatio = w.crrRatio = 1; w.sink = 0;
    w.collider = this.land.c; w.surf = this.g.surf; w.contact = w.ground = true;
    w.ring.fill(0.2 * R); w.land.fill(0.2 * R);
  }

  landFan(w, R, far, width) {
    const { T, L, C, V, land } = this, soil = this.v.soil, up = w.up, fw = w.fwd, sa = w.spinAxis, hub = w.hub;
    const skip = (R + 0.09) * (R + 0.09), S = R + 0.04, ds = 2 * S / (NP - 1), fo = 1 / (ROWS[1] - ROWS[0]) / width;
    let any = false, v0 = -R, dv = 0;
    const step = this.low, from = step > 0 ? 0 : NR - 1;
    for (let q = 0, r = from; q < NR; q++, r += step) {
      const o = ROWS[r] * width, bx = hub.x + sa.x * o, by = hub.y + sa.y * o, bz = hub.z + sa.z * o;
      if (q) { v0 = V[(r - step) * NP]; dv = 0; }
      for (let i = 0; i < NP; i++) {
        const s = i * ds - S, px = bx + fw.x * s, py = by + fw.y * s, pz = bz + fw.z * s;
        if (q) { const m = V[(r - step) * NP + i]; if (m < 0 && s * s + m * m > skip) { V[r * NP + i] = m; v0 = m; dv = 0; continue; } }
        let y = v0 + dv;
        for (let q = 0; q < 3; q++) {
          const x = px + up.x * y, z = pz + up.z * y, f = py + up.y * y - this.ground(land, x, z) - soil.at(x, z);
          if (f < 1e-5 && f > -1e-5) break;
          y -= f / Math.max(0.25, up.y - this.gx * up.x - this.gz * up.z);
        }
        V[r * NP + i] = y;
        if (i || q) dv = i ? y - v0 : 0;
        v0 = y;
      }
    }
    for (let r = 0; r < NR; r++) {
      const at = r * NP, ra = r ? at - NP : at, rb = r < NR - 1 ? at + NP : at, k = r && r < NR - 1 ? fo / 2 : fo;
      let vA = V[at], pA = Math.atan2(-S, -vA), nA = 0;
      for (let i = 0; i < NP; i++) {
        const vB = V[at + i], sB = i * ds - S, pB = Math.atan2(sB, -vB);
        const m = (V[rb + i] - V[ra + i]) * k, mf = (V[at + Math.min(NP - 1, i + 1)] - V[at + Math.max(0, i - 1)]) / (2 * ds);
        const nB = -m / Math.sqrt(1 + m * m + mf * mf);
        if (i && Math.abs(pB - pA) < Math.PI) {
          const a = (pA - FAN0) / DTH - 0.5, b = (pB - FAN0) / DTH - 0.5, lo = Math.max(0, Math.ceil(Math.min(a, b))), hi = Math.min(NS - 1, Math.floor(Math.max(a, b)));
          const sA = sB - ds, ey = vB - vA;
          for (let j = lo; j <= hi; j++) {
            const den = SIN[j] * ey + COS[j] * ds;
            if (Math.abs(den) < 1e-9) continue;
            const t = (sA * ey - vA * ds) / den, c = r * NS + j;
            if (t >= 0 && t < T[c]) { T[c] = t; C[c] = -1; L[c] = nA + (nB - nA) * (b > a ? (j - a) / (b - a) : 0.5); any = true; }
          }
        }
        vA = vB; pA = pB; nA = nB;
      }
    }
    if (any) w.ground = true;
    return any;
  }

  rayFan(w, far, width, skip) {
    const { ray, rt, rn, rc, T, L, C } = this, v = this.v, up = w.up, fw = w.fwd, sa = w.spinAxis, soil = v.soil;
    let any = false;
    for (let q = 0; q < 3; q++) {
      const o = ROWS[q * 2] * width;
      ray.origin.x = w.hub.x + sa.x * o; ray.origin.y = w.hub.y + sa.y * o; ray.origin.z = w.hub.z + sa.z * o;
      for (let k = 0; k < NF; k++) {
        const i = q * NF + k, cs = FC[k], sn = FS[k];
        ray.dir.x = -up.x * cs + fw.x * sn; ray.dir.y = -up.y * cs + fw.y * sn; ray.dir.z = -up.z * cs + fw.z * sn;
        const hit = v.world.castRayAndGetNormal(ray, far, true, undefined, skip ? NOT_GROUND : NO_CARS, undefined, v.body);
        if (!hit) { rt[i] = far; rc[i] = null; continue; }
        const n = hit.normal, col = hit.collider;
        rt[i] = hit.timeOfImpact; rc[i] = col;
        if (col.isGround ??= col.shape.type === this.HF) {
          w.ground = true;
          const h = soil.at(ray.origin.x + ray.dir.x * rt[i], ray.origin.z + ray.dir.z * rt[i]);
          if (h) rt[i] = Math.max(0, Math.min(far, rt[i] - h * n.y / Math.max(0.35, -(ray.dir.x * n.x + ray.dir.y * n.y + ray.dir.z * n.z))));
        }
        rn[i] = n.x * sa.x + n.y * sa.y + n.z * sa.z;
        any = true;
      }
    }
    if (!any) return false;
    for (let r = 0; r < NR; r++) for (let k = 0; k < NF - 1; k++) {
      const a = (r >> 1) * NF + k, b = a + (r & 1 ? NF : 0);
      const c0 = rc[a] && rc[b], c1 = rc[a + 1] && rc[b + 1];
      if (!c0 && !c1) continue;
      const t0 = c0 ? (rt[a] + rt[b]) / 2 : far, t1 = c1 ? (rt[a + 1] + rt[b + 1]) / 2 : far;
      const n0 = c0 ? (rn[a] + rn[b]) / 2 : (rn[a + 1] + rn[b + 1]) / 2, n1 = c1 ? (rn[a + 1] + rn[b + 1]) / 2 : n0;
      const hx = t0 * FS[k], hy = -t0 * FC[k], ex = t1 * FS[k + 1] - hx, ey = -t1 * FC[k + 1] - hy;
      for (let m = 0; m < SUB; m++) {
        const j = k * SUB + m, c = r * NS + j, f = (m + 0.5) / SUB, den = SIN[j] * ey + COS[j] * ex;
        const t = Math.abs(den) > 1e-9 ? (hx * ey - hy * ex) / den : t0 + (t1 - t0) * f;
        if (t < T[c]) { T[c] = t; L[c] = n0 + (n1 - n0) * f; const near = c0 && (!c1 || f < 0.5) ? a : a + 1; C[c] = rc[near].isGround ? -1 : near; }
      }
    }
    return true;
  }

  under(w, col) {
    const g = this.g, v = this.v, p = this.p, { list, share } = this;
    p.x = w.hub.x - w.up.x * w.R * 0.9; p.y = w.hub.y - w.R * 0.9; p.z = w.hub.z - w.up.z * w.R * 0.9;
    let n = 1;
    if (this.mix) n = this.mix(p.x, p.z, list, share); else { list[0] = v.surfaceAt(col, p) || SURFACES.dirt; share[0] = 1; }
    const land = this.mix && v.soil?.land;
    this.soft = 0.5;
    if (land) {
      this.soft = land.soft(p.x, p.z);
      if (!w.earth) w.earth = earthly(land.kind(p.x, p.z), newEarth());
      else if ((v.stepNo + w.i * 4) % 16 === 0) earthly(land.kind(p.x, p.z), w.earth);
      n = this.between(n, this.soft, v.wet);
    }
    this.earth = w.earth;
    let best = 0, own = 0;
    g.mu = g.crr = 0;
    for (let i = 0; i < n; i++) { g.mu += list[i].mu * share[i]; g.crr += list[i].crr * share[i]; if (share[i] > share[best]) best = i; if (list[i].soil && !list[i].soil.grain) own += share[i] * (list[i] === SURFACES.grass ? 0.4 : 1); }
    if (land) g.mu *= 1 + own * (w.earth.dry + (w.earth.wet - w.earth.dry) * v.wet - 1);
    g.surf = list[best]; g.n = n;
    if (w.loose > 0.006 && g.surf.soil) g.mu *= 1 - g.surf.soil.slick * Math.min(1, (w.loose - 0.006) * 40);
  }

  between(n, soft, wet) {
    const { list, share } = this, { dirt, mud, grass } = SURFACES;
    for (let i = 0, m = n; i < m; i++) {
      const s = list[i], to = s === mud ? dirt : s === dirt || s === grass ? mud : null;
      if (!to) continue;
      const k = share[i] * (to === dirt ? (1 - ramp(0.38, 0.66, soft)) * (0.85 - 0.45 * wet) : ramp(0.42, 0.8, soft) * (0.15 + 0.75 * wet));
      if (k <= 0.002) continue;
      let q = 0;
      while (q < n && list[q] !== to) q++;
      if (q === n) { list[n] = to; share[n++] = 0; }
      share[i] -= k; share[q] += k;
    }
    return n;
  }

  stone(w, i) {
    if (this.at[i] !== this.v.stepNo * 8 + w.i) {
      this.at[i] = this.v.stepNo * 8 + w.i;
      const t = this.rt[i], k = i % NF, o = ROWS[(i / NF | 0) * 2] * this.v.P.tire.width, p = this.p, cs = FC[k], sn = FS[k], { hub, up, fwd, spinAxis: sa } = w;
      p.x = hub.x + sa.x * o + (-up.x * cs + fwd.x * sn) * t; p.y = hub.y + sa.y * o + (-up.y * cs + fwd.y * sn) * t; p.z = hub.z + sa.z * o + (-up.z * cs + fwd.z * sn) * t;
      this.surf[i] = (this.rc[i] && this.v.surfaceAt(this.rc[i], p)) || SURFACES.dirt;
    }
    return this.surf[i];
  }

  stiffness(w, K) {
    const ring = w.ring, nu = w.n.dot(w.up), nf = w.n.dot(w.fwd), e = 0.002, lo = Math.max(0, this.dLo - 2), hi = Math.min(NS - 1, this.dHi + 2);
    let F = 0;
    for (let j = lo; j <= hi; j++) {
      const c = nu * COS[j] - nf * SIN[j];
      if (c <= 0) continue;
      let f = 0;
      for (let r = 0; r < NR; r++) { const d = ring[r * NS + j], g = d + e * c; if (g > 0) f += SHARE[r] * (Math.sqrt(g) - (d > 0 ? Math.sqrt(d) : 0)); }
      F += f * c;
    }
    return F * K * DTH / e;
  }

  shape(w, width) {
    const R = w.R, { T, L, C, raw, env } = this, ring = w.ring, a = R / (2 * w.belt);
    this.dLo = NS; this.dHi = -1;
    for (let r = 0; r < NR; r++) {
      const at = r * NS;
      const over = r === 0 ? -0.05 * width : r === NR - 1 ? 0.05 * width : 0;
      let top = -1e9, lo = NS, hi = -1;
      for (let j = 0; j < NS; j++) {
        const c = at + j;
        let d = C[c] === -2 ? -1 : R - T[c];
        if (over && d > -0.05) d += Math.max(0, -over * L[c]);
        raw[j] = d;
        if (d > 0) { if (j < lo) lo = j; hi = j; if (d > top) top = d; }
      }
      if (hi >= 0 && this.v.chains && !w.gone) {
        chainBump(raw, w.spin, R, this.g.surf?.soft ?? 0.5, FAN0, DTH, NS);
        for (let j = 0; j < NS; j++) if (raw[j] > 0) { if (j < lo) lo = j; if (j > hi) hi = j; if (raw[j] > top) top = raw[j]; }
      }
      for (let j = 0; j < NS; j++) w.land[at + j] = ring[at + j] = raw[j] > -MARGIN ? raw[j] : -MARGIN;
      if (hi < 0) continue;
      const reach = Math.ceil(Math.sqrt(top / a) / DTH), j0 = Math.max(0, lo - reach), j1 = Math.min(NS - 1, hi + reach);
      const A = a * DTH * DTH, from = Math.max(0, j0 - reach - 2), to = Math.min(NS - 1, j1 + reach + 2);
      let k = 0;
      PEAK[0] = from; EDGE[0] = -1e9;
      for (let j = from + 1; j <= to; j++) {
        let p = PEAK[k], s = ((A * j * j - raw[j]) - (A * p * p - raw[p])) / (2 * A * (j - p));
        while (s <= EDGE[k]) { p = PEAK[--k]; s = ((A * j * j - raw[j]) - (A * p * p - raw[p])) / (2 * A * (j - p)); }
        PEAK[++k] = j; EDGE[k] = s;
      }
      EDGE[k + 1] = 1e9;
      for (let j = j0, q = 0; j <= j1; j++) {
        while (EDGE[q + 1] < j) q++;
        const p = PEAK[q], d = j - p;
        env[j] = raw[p] - A * d * d;
      }
      for (let j = j0; j <= j1; j++) ring[at + j] = env[j];
      if (j0 < this.dLo) this.dLo = j0; if (j1 > this.dHi) this.dHi = j1;
    }
  }

  integrate(w, K, width) {
    const R = w.R, { T, L, C } = this, ring = w.ring, up = w.up, fw = w.fwd, sa = w.spinAxis;
    let fx = 0, fy = 0, fz = 0, sq = 0, cx = 0, cy = 0, cz = 0, lat = 0, snl = 0, dMax = -1e9, jMax = -1, mu = 0, crr = 0;
    for (let r = 0; r < NR; r++) {
      const o = ROWS[r] * width, at = r * NS, Kr = K * SHARE[r] * DTH;
      for (let j = this.dLo; j <= this.dHi; j++) {
        const d = ring[at + j];
        if (d <= 0) continue;
        const cs = COS[j], sn = SIN[j], qf = Kr * Math.sqrt(d);
        const dx = up.x * cs - fw.x * sn, dy = up.y * cs - fw.y * sn, dz = up.z * cs - fw.z * sn, t = R - d, c = at + j, k = C[c];
        fx += qf * dx; fy += qf * dy; fz += qf * dz;
        sq += qf;
        cx += qf * (sa.x * o - dx * t); cy += qf * (sa.y * o - dy * t); cz += qf * (sa.z * o - dz * t);
        lat += qf * o;
        if (k > -2) snl += qf * L[c];
        if (d > dMax) { dMax = d; jMax = c; }
        if (k >= 0) { const s = this.stone(w, k); mu += qf * s.mu; crr += qf * s.crr; } else { mu += qf * this.g.mu; crr += qf * this.g.crr; }
      }
    }
    if (sq <= 0) return 0;
    const F = Math.hypot(fx, fy, fz), n = w.n.set(fx / F, fy / F, fz / F), sl = Math.max(-0.99, Math.min(0.99, snl / sq));
    n.multiplyScalar(Math.sqrt(1 - sl * sl)).addScaledVector(sa, sl).normalize();
    w.pen = dMax;
    w.latOff = lat / sq;
    w.P.set(w.hub.x + cx / sq, w.hub.y + cy / sq, w.hub.z + cz / sq);
    let k = C[jMax];
    if (k === -2) { k = -1; for (let i = 0; i < NR * NS; i++) if (C[i] > -2) { k = C[i]; break; } }
    w.collider = k >= 0 ? this.rc[k] : this.land?.c ?? null;
    w.surf = k >= 0 ? this.stone(w, k) : this.g.surf;
    w.muRatio = mu / sq / w.surf.mu;
    w.crrRatio = crr / sq / w.surf.crr;
    return F;
  }

  blend() {
    const m = this.soilMix, { list, share } = this, wet = this.v.wet, mire = this.soft;
    let sum = 0, most = 0;
    for (const q of BLEND) m[q] = 0;
    m.hard = false; m.id = HARD; m.mud = m.grain = 0;
    for (let i = 0; i < this.g.n; i++) {
      const s = list[i].soil, k = share[i];
      if (!s) continue;
      sum += k;
      if (k > most) { most = k; m.id = s.id; }
      if (s.mud) m.mud += k; if (s.grain) m.grain += k;
      for (const q of BLEND) m[q] += k * (s[q][0] + (s[q][1] - s[q][0]) * wet);
    }
    if (sum <= 0.02) { m.hard = true; return m; }
    if (this.earth) m.z0 *= 1 + (this.earth.sink - 1) * (1 - m.grain / sum);
    m.n /= sum; m.deep /= sum; m.berm /= sum; m.bow /= sum; m.thick /= sum; m.z0 *= (1 + Math.max(wet, m.mud) * (0.9 * mire - 0.45)) * (m.grain > 0.5 ? 1 : Math.min(1, Math.pow(0.44 / this.v.R, 1.8))); m.deep *= 1 + m.mud * (0.55 * mire - 0.2); m.sod /= sum;
    return m;
  }

  yield(w, width) {
    const S = this.v.soil, { T, C } = this, { hub, up, fwd: fw, spinAxis: sa, ring } = w;
    for (let r = 0; r < NR; r++) {
      const o = ROWS[r] * width, bx = hub.x + sa.x * o, bz = hub.z + sa.z * o;
      for (let j = this.dLo; j <= this.dHi; j++) {
        const c = r * NS + j, d = ring[c];
        if (d <= 0 || C[c] >= 0) continue;
        const t = Math.min(w.R, T[c]), a = -COS[j] * t, b = SIN[j] * t, y = S.gave(bx + up.x * a + fw.x * b, bz + up.z * a + fw.z * b);
        if (y > 0) ring[c] = d > y ? d - y : 0;
      }
    }
  }

  smear(w) {
    const v = this.v, c = v.coat;
    if (c) { const k = Math.floor((w.spin / (2 * Math.PI) + 0.5) * STATIONS) % STATIONS, mud = c.a[(w.i * STATIONS + (k < 0 ? k + STATIONS : k)) * COAT]; if (mud > 0.16) return Math.min(1, mud); }
    return w.slipVel > 1.5 && v.wet < 0.4 ? -Math.min(1, (w.slipVel - 1) / 6) : 0;
  }

  sink(w, press, width) {
    const v = this.v, m = this.blend(), film = m.hard ? this.smear(w) : 0;
    w.mire = m.hard ? 0 : (1 - m.grain) * Math.max(0, Math.min(1, (m.z0 - 0.02) / 0.07));
    if (m.hard ? !film : m.z0 < 5e-4) { w.sink = w.loose = 0; return; }
    const { T, C, bins, land } = this, slow = w.vcx * w.vcx + w.vcy * w.vcy < 1 && w.slipVel < 1;
    if (!land || land.rot || slow && (v.stepNo + w.i) & 1) return;
    const still = Math.abs(w.vcx) < 0.03 && Math.abs(w.vcy) < 0.03 && w.slipVel < 0.05;
    if (still && w.calm > 20 && (v.stepNo + w.i) % 16) { v.soil.stand(w.i + (v.soilId || 0)); return; }
    const mid = 2 * NS, S = w.R + 0.02, k = (BINS - 1) / (2 * S);
    bins.fill(-1);
    let last = -1, s0 = 0;
    for (let j = 0; j < NS; j++) {
      if (C[mid + j] !== -1) { last = -1; continue; }
      const s = T[mid + j] * SIN[j], b = Math.min(BINS - 1, Math.max(0, (s + S) * k));
      if (last >= 0) for (let q = Math.ceil(last); q <= b; q++) bins[q] = j - 1 + (q - last) / Math.max(1e-6, b - last);
      else bins[Math.round(b)] = j;
      last = b;
    }
    let y = -w.R + Math.max(0, w.pen);
    const at = T[mid + (NS >> 1)];
    if (C[mid + (NS >> 1)] === -1) y = -at * COS[NS >> 1];
    const x = w.hub.x + w.up.x * y, z = w.hub.z + w.up.z * y, gy = w.hub.y + w.up.y * y;
    this.ground(land, x, z);
    let lo = NS, hi = -1;
    for (let r = 0; r < NR; r++) for (let j = this.dLo; j <= this.dHi; j++) if (w.ring[r * NS + j] > 0 && C[r * NS + j] === -1) { if (j < lo) lo = j; if (j > hi) hi = j; }
    if (hi < 0) return;
    let wear = 0;
    const high = !m.hard && !still ? v.soil.heightAt : null;
    if (high) {
      if ((v.stepNo + w.i * 3) % 12 === 0 || w.proud === undefined) {
        let s = 0;
        for (let q = 0; q < 8; q++) s += high(x + 1.9 * Math.cos(q * 0.785398), z + 1.9 * Math.sin(q * 0.785398));
        w.proud = Math.max(0, high(x, z) - s / 8 - 0.04);
      }
      if (w.proud > 0.01) {
        m.deep += w.proud * 0.95;
        wear = WEAR * Math.max(0, Math.min(1, (w.proud + v.soil.at(x, z)) / 0.28)) * (1 + 1.6 * v.wet) * Math.min(12, Math.abs(w.vcx)) * (slow ? 2 * v.dt : v.dt);
      }
    }
    const [style, pitch] = PRINTS[v.P.tire.print] || PRINTS.claw;
    const was = w.sink, reach = j => Math.min(w.R, T[mid + j]) * SIN[j];
    w.sink = v.soil.press({
      id: w.i + (v.soilId || 0), x, y: gy, z, hx: w.hub.x, hy: w.hub.y, hz: w.hub.z, gx: this.gx, gz: this.gz, fw: w.fwd, sa: w.spinAxis, half: width / 2,
      s0: reach(lo) - 0.01, s1: reach(hi) + 0.01, map: bins, mapN: k, mapS: S, ring: w.ring, NS, rows: NR, press, soil: m,
      slip: w.slipX || 0, slide: w.vcy, spin: (w.slipX || 0) + w.vcx, roll: w.roll, style, pitch, h: slow ? 2 * v.dt : v.dt, film, wear,
    });
    w.loose = v.soil.loose;
    if (!m.hard) this.yield(w, width);
    w.calm = still && Math.abs(w.sink - was) < 1e-6 ? w.calm + 1 : 0;
  }
}
