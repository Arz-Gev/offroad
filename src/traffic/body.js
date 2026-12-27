import { RAIL, BODY, DRIVE, WRECK, PULLED } from './sim.js';

const G = 9.81, GROUND = 0x0001, GROUP = (0x0008 << 16) | 0xffff, ROLLING = (0x0008 << 16) | (0xffff & ~GROUND);
const HOT = 40, COLD = 68, MOST = 9, SAG = 0.115, STIFF = G / SAG, ZETA = 0.36, BUMP = 0.075;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

export const boxesOf = K => {
  const L = K.len / 2, W = K.wide / 2, H = K.high, low = K.big && K.dual ? 0.42 : K.R * 0.62;
  if (K.id === 'coach' || K.id === 'van') return [[0, (H + low) / 2, 0, W, (H - low) / 2, L, 0.1]];
  if (K.id === 'lorry' || K.id === 'timber') return [[0, 0.95, 0, W, 0.4, L, 0.06], [0, (H + 1) / 2, -L + 1.05, W, (H - 1) / 2, 1.05, 0.1], [0, (H + 1.1) / 2, 1.1, W, (H - 1.1) / 2, L - 1.2, 0.04]];
  const waist = H * 0.64, cab = K.id === 'pickup' ? [-0.3, L * 0.42] : K.id === 'estate' || K.id === 'suv' || K.id === 'boxer' || K.id === 'hatch' ? [L * 0.28, L * 0.62] : [L * 0.08, L * 0.52];
  return [[0, (waist + low) / 2, 0, W, (waist - low) / 2, L, 0.12], [0, (H + waist) / 2 - 0.02, cab[0], W * 0.8, (H - waist) / 2 + 0.02, cab[1], 0.12]];
};

const wheelsOf = K => {
  const x = K.track / 2, b = K.base / 2, z = K.axles === 3 ? [-b, b - K.bogie / 2, b + K.bogie / 2] : [-b, b];
  return z.flatMap((q, a) => [[-x, q, a], [x, q, a]]);
};

export class Bodies {
  constructor({ RAPIER, world, origin, ground, grip, blocked }) {
    Object.assign(this, { RAPIER, world, origin, ground, grip, blocked });
    this.live = [];
    this.hits = [];
    this.byHandle = new Map();
  }

  add(c, vs = c.v) {
    if (c.body) return;
    const { RAPIER, world, origin: O } = this, K = c.K, m = K.mass, W = K.wide, L = K.len, H = K.high;
    const yaw = Math.atan2(-c.hx, -c.hz), x = c.x - O.x, z = c.z - O.z, wheels = wheelsOf(K).map(([wx, wz, a]) => ({ x: wx, z: wz, a, y: 0, c: 0, hub: K.R, load: 0, on: true }));
    let g = 0, fr = 0, bk = 0, lf = 0, rt = 0;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), n = wheels.length;
    for (const w of wheels) { w.y = this.ground(x + cy * w.x + sy * w.z, z - sy * w.x + cy * w.z, c.y, c); g += w.y / n; if (w.z < 0) fr += w.y / 2; else bk += w.y / (n - 2); if (w.x < 0) lf += w.y / (n / 2); else rt += w.y / (n / 2); }
    const pitch = Math.atan2(fr - bk, K.base), roll = Math.atan2(rt - lf, K.track), q = quat(yaw, pitch, roll);
    const mid = (fr + bk) / 2;
    const I = [m * (L * L + H * H) / 12 * 0.95, m * (L * L + W * W) / 12, m * (W * W + H * H) / 12 * 0.95];
    const b = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, mid, z).setRotation(q).setCanSleep(false).setCcdEnabled(true).setAngularDamping(0.15).setLinearDamping(0.01)
      .setAdditionalMassProperties(m, { x: 0, y: K.cg, z: K.id === 'timber' || K.id === 'lorry' ? 0.3 : -0.12 }, { x: I[0], y: I[1], z: I[2] }, { x: 0, y: 0, z: 0, w: 1 }));
    c.cols = boxesOf(K).map(([bx, by, bz, hx, hy, hz, r]) => world.createCollider(RAPIER.ColliderDesc.roundCuboid(hx - r, hy - r, hz - r, r).setTranslation(bx, by, bz).setDensity(0).setFriction(0.42).setRestitution(0.05)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min).setCollisionGroups(ROLLING), b));
    const up = Math.sin(pitch) * vs;
    b.setLinvel({ x: c.hx * vs * Math.cos(pitch) - c.hz * c.dv, y: up, z: c.hz * vs * Math.cos(pitch) + c.hx * c.dv }, true);
    b.setAngvel({ x: 0, y: -vs * (c.k || 0), z: 0 }, true);
    Object.assign(c, { body: b, mode: BODY, wheels, I, ref: c.d, refV: c.dv, loose: 0, blow: 0, blowT: 0, want0: null, drop: 0, px: 0, py: 0, pz: 0, tipped: 0, rolls: true, steerNow: c.steer });
    c.now = { x, y: mid, z, qx: q.x, qy: q.y, qz: q.z, qw: q.w }; c.old = { ...c.now };
    this.byHandle.set(b.handle, c);
    this.live.push(c);
  }

  remove(c, back = false) {
    if (!c.body) return;
    this.byHandle.delete(c.body.handle);
    this.world.removeRigidBody(c.body);
    c.body = null; c.cols = null; c.mode = RAIL;
    this.live.splice(this.live.indexOf(c), 1);
    if (back) { c.d = c.ref = c.dNow ?? c.d; c.dv = 0; }
  }

  clear() { for (const c of [...this.live]) this.remove(c); }

  shift(dx, dz) { for (const c of this.live) { const t = c.body.translation(); c.body.setTranslation({ x: t.x - dx, y: t.y, z: t.z - dz }, false); for (const p of [c.now, c.old]) { p.x -= dx; p.z -= dz; } } }

  choose(cars, who, inside) {
    const near = [];
    for (const c of cars) {
      let r = 1e9;
      for (const w of who) {
        const dx = c.x - w.x, dz = c.z - w.z, d = Math.hypot(dx, dz) || 1, closing = -((c.hx * c.v - w.vx) * dx + (c.hz * c.v - w.vz) * dz) / d;
        r = Math.min(r, d - c.half - Math.max(0, closing) * 1.3);
      }
      c.reach = r;
      if (c.body) { if ((r > COLD && !c.loose && c.state === DRIVE && c.tipped < 0.1) || r > 190 || !inside(c.x - this.origin.x, c.z - this.origin.z)) this.remove(c, true); }
      else if (r < HOT && inside(c.x - this.origin.x, c.z - this.origin.z)) near.push(c);
    }
    near.sort((a, b) => a.reach - b.reach);
    for (const c of near) {
      if (this.live.length >= MOST) {
        const far = this.live.reduce((a, b) => (b.reach > a.reach && !b.loose ? b : a));
        if (far.reach < c.reach + 8 || far.loose) break;
        this.remove(far, true);
      }
      this.add(c);
    }
  }

  step(h) {
    for (const c of this.live) this.drive(c, h);
  }

  drive(c, h) {
    const b = c.body, K = c.K, m = K.mass, t = b.translation(), q = b.rotation(), v = b.linvel(), w = b.angvel(), com = b.worldCom(), O = this.origin;
    const o = c.old, n0 = c.now;
    o.x = n0.x; o.y = n0.y; o.z = n0.z; o.qx = n0.qx; o.qy = n0.qy; o.qz = n0.qz; o.qw = n0.qw;
    const xx = q.x * q.x, yy = q.y * q.y, zz = q.z * q.z, xy = q.x * q.y, xz = q.x * q.z, yz = q.y * q.z, wx = q.w * q.x, wy = q.w * q.y, wz = q.w * q.z;
    const R0 = 1 - 2 * (yy + zz), R1 = 2 * (xy + wz), R2 = 2 * (xz - wy), U0 = 2 * (xy - wz), U1 = 1 - 2 * (xx + zz), U2 = 2 * (yz + wx), B0 = 2 * (xz + wy), B1 = 2 * (yz - wx), B2 = 1 - 2 * (xx + yy);
    if (c.want0) {
      const p = c.want0, dx = v.x - p[0], dy = v.y - p[1], dz = v.z - p[2], d = Math.hypot(dx, dy, dz);
      if (d > 0.018 && U1 > 0.3) { c.blow += d; c.blowT = 0.2; c.bx = (c.bx || 0) + dx; c.bz = (c.bz || 0) + dz; }
    }
    if (c.blowT > 0 && (c.blowT -= h) <= 0) { if (c.blow > 0.35) this.hits.push({ car: c, dv: c.blow, x: c.bx, z: c.bz }); c.blow = 0; c.bx = c.bz = 0; }
    const upright = U1 > 0.5, N = c.wheels.length, share = m / N;
    let Fx = 0, Fy = 0, Fz = 0, Tx = 0, Ty = 0, Tz = 0, on = 0;
    const speed = -(v.x * B0 + v.y * B1 + v.z * B2), dead = c.state === WRECK, steer = dead ? c.stuck ?? c.steer : this.steer(c, h, t, -B0, -B2, speed), cs = Math.cos(steer), sn = Math.sin(steer);
    const mu0 = this.grip(t.x, t.z, c);
    for (const p of c.wheels) {
      const hx = t.x + R0 * p.x + U0 * K.R + B0 * p.z, hy = t.y + R1 * p.x + U1 * K.R + B1 * p.z, hz = t.z + R2 * p.x + U2 * K.R + B2 * p.z;
      if (!upright) { p.on = false; p.hub = K.R - 0.05; continue; }
      const g = this.ground(hx, hz, hy - K.R, c), gap = (hy - g) * U1 - K.R, press = clamp(SAG - gap, 0, SAG + 0.22);
      p.hub = K.R - clamp(gap, -BUMP - 0.03, 0.11);
      p.y = g;
      if (press <= 0) { p.on = false; p.load = 0; continue; }
      p.on = true; on++;
      const cx = hx - com.x, cyy = g - com.y, cz = hz - com.z;
      const vx = v.x + w.y * cz - w.z * cyy, vy = v.y + w.z * cx - w.x * cz, vz = v.z + w.x * cyy - w.y * cx;
      const over = Math.max(0, press - SAG - BUMP);
      const load = clamp(share * (STIFF * press + STIFF * 9 * over - 2 * ZETA * Math.sqrt(STIFF) * vy * (over > 0 ? 2 : 1)), 0, share * G * 5);
      p.load = load;
      const front = p.a === 0, a = front ? cs : 1, s = front ? sn : 0;
      const fx = -B0 * a + R0 * s, fz = -B2 * a + R2 * s, fl = Math.hypot(fx, fz) || 1, ux = fx / fl, uz = fz / fl, sx = -uz, sz = ux;
      const long = vx * ux + vz * uz, side = vx * sx + vz * sz, arm = cx * cx + cz * cz, eff = 1 / (N * (1 / m + arm / c.I[1] * 0.7)), hold = eff / h * 0.22;
      let ff, fs = -side * hold;
      const want = dead ? -6 : c.a;
      if (want < 0 && Math.abs(long) < 0.35) ff = -long * hold; else ff = share * want * (want < 0 ? Math.sign(long) || 1 : 1);
      if (c.locked) ff = -long * hold;
      const lim = mu0 * load, f = Math.hypot(ff, fs);
      p.slide = f > lim;
      if (f > lim) { const k = lim / f; ff *= k; fs *= k; }
      const X = ux * ff + sx * fs, Z = uz * ff + sz * fs, Y = load;
      Fx += X; Fy += Y; Fz += Z;
      const high = cyy + (K.cg - 0.1) * 0.35;
      Tx += high * Z - cz * Y; Ty += cz * X - cx * Z; Tz += cx * Y - high * X;
    }
    c.onWheels = on;
    const ih = h / m;
    c.want0 ||= [0, 0, 0];
    c.want0[0] = v.x + Fx * ih; c.want0[1] = v.y + (Fy - m * G) * ih; c.want0[2] = v.z + Fz * ih;
    b.applyImpulse({ x: Fx * h, y: Fy * h, z: Fz * h }, true);
    b.applyTorqueImpulse({ x: Tx * h, y: Ty * h, z: Tz * h }, true);
    c.tipped = U1 < 0.75 ? c.tipped + h : 0;
    const rolls = U1 > 0.8;
    if (rolls !== c.rolls) { c.rolls = rolls; for (const q of c.cols) q.setCollisionGroups(rolls ? ROLLING : GROUP); }
    c.spin += speed * h / K.R * (c.locked || dead ? 0.1 : 1);
  }

  steer(c, h, t, fx, fz, speed) {
    const O = this.origin, l = Math.hypot(fx, fz) || 1, hx = fx / l, hz = fz / l, K = c.K, look = clamp(2 + 0.55 * Math.max(0, speed), 3, 17), P = c.plan;
    let s = c.s + K.base / 2 + look - K.base * 0.5, i = 0;
    while (s > P[i].len && i + 1 < P.length) { s -= P[i].len; i++; }
    const p = P[i].at(s, this._p ||= {}), off = c.ref + clamp(c.refV * look / Math.max(3, speed), -0.5, 0.5) + clamp(p.k * K.base * K.base * 0.17, -0.75, 0.75), x = p.x - p.hz * off - O.x, z = p.z + p.hx * off - O.z;
    const rx = t.x - hx * K.base / 2, rz = t.z - hz * K.base / 2, dx = x - rx, dz = z - rz, d = Math.hypot(dx, dz) || 1;
    const sin = clamp((hx * dz - hz * dx) / d, -1, 1), want = clamp(Math.atan(2 * K.base * sin / d), -0.62, 0.62), rate = (speed < 4 ? 2.1 : speed < 6 ? 1.5 : 0.8) * h;
    c.steerNow += clamp(want - c.steerNow, -rate, rate);
    c.steer = c.steerNow;
    return c.steerNow;
  }

  track(dt) {
    for (const c of this.live) {
      const t = c.body.translation(), q = c.body.rotation(), n = c.now;
      n.x = t.x; n.y = t.y; n.z = t.z; n.qx = q.x; n.qy = q.y; n.qz = q.z; n.qw = q.w;
    }
  }

  settle(c, dt) {
    const b = c.body, t = b.translation(), q = b.rotation(), v = b.linvel(), O = this.origin;
    const bx = 2 * (q.x * q.z + q.w * q.y), bz = 1 - 2 * (q.x * q.x + q.y * q.y), l = Math.hypot(bx, bz) || 1;
    c.hx = -bx / l; c.hz = -bz / l; c.x = t.x + O.x; c.z = t.z + O.z; c.y = t.y;
    c.v = v.x * c.hx + v.z * c.hz; c.go = Math.hypot(v.x, v.z);
    if (c.v < 0 && c.v > -0.3) c.v = 0;
    const P = c.plan[0], i = Math.round(c.s / P.step), n = P.nearest(c.x, c.z, clamp(i - 8, 0, P.n - 1), clamp(i + 14, 0, P.n - 1));
    let s = n.s;
    if (n.s >= P.len - 1e-6 && c.plan[1]) { const o = c.plan[1].nearest(c.x, c.z, 0, Math.min(12, c.plan[1].n - 1)); if (o.d < n.d + 0.4) { s = P.len + Math.max(1e-3, o.s); n.side = o.side; } }
    c.s = s; c.d = c.dNow = n.side; c.deck = P.onDeck(s);
    const j = clamp(Math.round(n.s / P.step), 0, P.n - 1), turn = Math.abs(wrap(Math.atan2(c.hz, c.hx) - Math.atan2(P.hz[j], P.hx[j])));
    c.off = Math.abs(n.side) + 4 * Math.max(0, turn - 0.5);
    const most = Math.min(c.evade ? 2.8 : 1.9, 0.08 + (c.evade || c.pass?.stopped ? 0.42 : 0.22) * Math.max(0, c.v)), acc = c.evade || c.pass?.stopped ? clamp((c.dT - c.ref) * 6 - c.refV * 4, -5, 5) : clamp((c.dT - c.ref) * 2.2 - c.refV * 2.6, -2.2, 2.2);
    c.refV = clamp(c.refV + acc * dt, -most, most);
    c.ref += c.refV * dt;
    if (Math.abs(c.ref - c.d) > 1.4) c.ref += (c.d - c.ref) * Math.min(1, dt * 2);
    c.dv = c.refV;
    if (c.state === DRIVE && (c.off > 3.4 || c.tipped > 1)) c.lost = (c.lost || 0) + dt; else c.lost = 0;
    if (c.loose > 0) c.loose = Math.max(0, c.loose - dt);
  }
}

export function quat(yaw, pitch, roll) {
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2), cr = Math.cos(roll / 2), sr = Math.sin(roll / 2);
  return { w: cy * cp * cr + sy * sp * sr, x: cy * sp * cr + sy * cp * sr, y: sy * cp * cr - cy * sp * sr, z: cy * cp * sr - sy * sp * cr };
}
