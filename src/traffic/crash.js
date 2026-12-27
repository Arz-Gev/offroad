import { DRIVE, WRECK, PULLED } from './sim.js';

const DENTS = 4, NEAR = 0.75, SOFT = 7.5e5, DEEP = 0.5;
const KNOCK = 0.5, SERIOUS = 2.6, HARD = 5.5;

export class Crashes {
  constructor(sim, bodies) {
    this.sim = sim; this.bodies = bodies;
    this.events = [];
    this.news = 0;
  }

  feel(v, h) {
    const C = v.crush;
    if (!C.n) return;
    for (let i = 0; i < C.n; i++) {
      const q = C.hits[i];
      if (!q.other || !(q.fn > 0)) continue;
      const c = this.bodies.byHandle.get(q.other.handle);
      if (!c) continue;
      c.mine = 0.4;
      const work = q.fn * Math.max(0, q.vn) * h;
      if (work > 0) this.dent(c, q.P, q.n, work, 1);
    }
  }

  dent(c, P, n, work, sign) {
    const t = c.body.translation(), r = c.body.rotation(), x = P.x - t.x, y = P.y - t.y, z = P.z - t.z, a = turn(r, x, y, z), d = turn(r, n.x * sign, n.y * sign, n.z * sign), K = c.K;
    const list = c.dents ||= [];
    let e = null, least = NEAR;
    for (const k of list) { const s = Math.hypot(k.x - a[0], k.y - a[1], k.z - a[2]); if (s < least) { least = s; e = k; } }
    if (!e) {
      if (list.length < DENTS) list.push(e = { x: a[0], y: a[1], z: a[2], nx: 0, ny: 0, nz: 0, work: 0, deep: 0, wide: 0.4, seed: Math.random() });
      else e = list.reduce((p, q) => (p.work < q.work ? p : q));
    }
    const w = work / (e.work + work);
    e.x += (clampTo(a[0], K.wide / 2) - e.x) * w; e.y += (a[1] - e.y) * w; e.z += (clampTo(a[2], K.len / 2) - e.z) * w;
    e.nx += (-d[0] - e.nx) * w; e.ny += (-d[1] * 0.4 - e.ny) * w; e.nz += (-d[2] - e.nz) * w;
    const l = Math.hypot(e.nx, e.ny, e.nz) || 1; e.nx /= l; e.ny /= l; e.nz /= l;
    e.work += work * 0.5;
    e.deep = Math.min(DEEP, Math.sqrt(2 * e.work / (SOFT * (K.dual ? 2.4 : 1))));
    e.wide = 0.36 + 1.1 * e.deep;
    c.dentRev = (c.dentRev || 0) + 1;
  }

  update(dt) {
    const { sim, bodies } = this;
    for (const { car: c, dv, x, z } of bodies.hits) {
      if (c.removed) continue;
      c.loose = 3;
      if (!(c.mine > 0) && dv > 0.8) this.scrape(c, dv, x, z);
      c.jolt = (c.jolt || 0) + dv; c.joltT = 0.5;
      this.events.push({ type: 'knock', car: c, dv, mine: c.mine > 0, x: c.x, y: c.y, z: c.z });
    }
    bodies.hits.length = 0;
    for (const c of sim.cars) {
      if (c.mine > 0) c.mine -= dt;
      if (c.joltT > 0 && (c.joltT -= dt) <= 0) { this.judge(c, c.jolt); c.jolt = 0; }
      if (c.state === DRIVE && c.lost > 1.4) this.judge(c, 3);
      if (c.state === PULLED) {
        if (c.v < 0.2) c.wait0 = (c.wait0 || 0) + dt;
        if (c.wait0 > c.stay && !(c.near < 14)) { c.state = DRIVE; c.hazard = false; c.wait0 = 0; c.blink = -1; }
      }
      if (c.state === WRECK) { c.wreckT = (c.wreckT || 0) + dt; if (c.wreckT > 1.2) c.hazard = c.hazardWorks; }
    }
  }

  judge(c, dv) {
    const r = this.sim.rnd;
    if (c.state === WRECK) return;
    this.sim.unclaim(c); c.pass = null;
    if (dv < KNOCK) { if (r() < 0.6) this.sim.honk(c, 'cut', 0.5); return; }
    if (dv < SERIOUS && c.off < 3 && !(c.tipped > 0)) {
      c.state = PULLED; c.hazard = true; c.stay = 18 + 25 * r(); c.wait0 = 0;
      c.pullAt = Math.min(c.plan[0].len - c.half - 1, c.s + Math.max(5, c.v * c.v / 3 + 4));
      this.sim.honk(c, 'cut', 0.8);
      return;
    }
    c.state = WRECK; c.wreckT = 0;
    c.hazardWorks = dv < HARD || r() < 0.55;
    c.stuck = dv < HARD ? c.steer * 0.5 : clampTo(c.steer + (r() - 0.5) * 0.7, 0.5);
    c.dead = dv > HARD;
    c.lampOut = dv > 3.4 ? (r() < 0.5 ? 1 : 2) + (dv > HARD && r() < 0.5 ? 1 : 0) : 0;
    c.smoke = dv > 4.2 ? Math.min(1, 0.3 + (dv - 4) * 0.12) : 0;
    c.hornStuck = dv > HARD && r() < 0.12 ? 25 : 0;
  }

  scrape(c, dv, x, z) {
    const l = Math.hypot(x, z) || 1, t = c.body.translation(), nx = x / l, nz = z / l, K = c.K, ax = Math.abs(nx * c.hx + nz * c.hz), reach = Math.min(K.len / 2 / Math.max(0.15, ax), K.wide / 2 / Math.max(0.15, Math.sqrt(1 - ax * ax)));
    this.dent(c, { x: t.x - nx * reach, y: t.y + 0.62, z: t.z - nz * reach }, { x: nx, y: 0, z: nz }, 0.5 * K.mass * dv * dv * 0.35, -1);
  }
}

const clampTo = (v, m) => (v < -m ? -m : v > m ? m : v);
function turn(q, x, y, z) {
  const ix = q.w * x - q.y * z + q.z * y, iy = q.w * y - q.z * x + q.x * z, iz = q.w * z - q.x * y + q.y * x, iw = q.x * x + q.y * y + q.z * z;
  return [ix * q.w + iw * q.x - iy * -q.z + iz * -q.y, iy * q.w + iw * q.y - iz * -q.x + ix * -q.z, iz * q.w + iw * q.z - ix * -q.y + iy * -q.x];
}
export { turn };
