import * as THREE from 'three';

const GAP = 0.12, SOFT = 0.35, REF = 0.2;
const FIRST = { body: 0.4, gear: 0.4, frame: 0.3, tyre: 1.1, side: 0.6, stop: 0.55 }, AGAIN = { body: 1.3, gear: 1.3, frame: 0.8, tyre: 2.4, side: 1.4, stop: 1.2 };
const MAT = { Rock: 'hard', Concrete: 'hard', Wood: 'wood' };
const _f = new THREE.Vector3();

export class Hits {
  constructor(v) {
    this.v = v;
    this.zones = new Map();
    this.list = []; this.news = [];
    this.rub = { hard: 0, wood: 0, soft: 0, speed: 0 };
    this.want = new THREE.Vector3();
    this.armed = false;
    this.travel = new Float64Array(v.nW);
    this.time = 0;
  }

  reset() { this.zones.clear(); this.armed = false; this.time = 0; this.rub.hard = this.rub.wood = this.rub.soft = 0; }

  material(col, surf) {
    const m = MAT[surf?.name];
    if (m) return m;
    if (!col || col.shape.type === this.v.crush.HF) return 'soft';
    return col.parent()?.isDynamic() ? 'metal' : 'hard';
  }

  touch(id, kind, closing, mat, P) {
    let z = this.zones.get(id);
    if (!z) this.zones.set(id, z = { t: -9, ref: 0 });
    const fresh = this.time - z.t > GAP;
    z.ref = fresh ? 0 : z.ref * Math.exp((z.t - this.time) / REF);
    z.t = this.time;
    if (this.time < 0.4 || closing < Math.max(fresh ? FIRST[kind] : AGAIN[kind], z.ref * 1.15)) return;
    z.ref = closing;
    if (closing > 1.4 && this.news.length < 8) this.news.push({ kind, s: closing, mat, x: P.x, y: P.y, z: P.z });
    const was = this.list.find(e => e.kind === kind);
    if (!was) this.list.push({ kind, s: closing, mat, x: P.x, y: P.y, z: P.z });
    else if (closing > was.s) { was.s = closing; was.mat = mat; was.x = P.x; was.y = P.y; was.z = P.z; }
  }

  slide(mat, power, speed) {
    this.rub[mat === 'soft' || mat === 'wood' ? mat : 'hard'] += power;
    this.rub.speed = Math.max(this.rub.speed, speed);
  }

  begin(h) {
    const v = this.v;
    this.time += h;
    const k = Math.exp(-h / 0.06), r = this.rub;
    r.hard *= k; r.wood *= k; r.soft *= k; r.speed *= Math.exp(-h / 0.15);
    if (this.armed) {
      const dv = this.want.distanceTo(v.vel);
      if (dv > 0.03 && dv < 40) this.solver(dv, h);
    }
  }

  solver(dv, h) {
    const v = this.v, world = v.world, P = v.pos;
    let mat = null, side = false;
    const look = c => world.contactPairsWith(c, o => {
      if (o.parent()?.handle === v.body.handle) return;
      const m = this.material(o, v.surfaceAt(o, P));
      if (mat !== 'hard' && mat !== 'metal') mat = m;
    });
    for (const c of v.chassisColliders) look(c);
    if (!mat) { for (const w of v.wheels) if (w.sideCollider) look(w.sideCollider); side = !!mat; }
    if (!mat) return;
    this.touch(side ? 'side' : 'frame', side ? 'side' : 'frame', dv * 1.4, mat, P);
    if (!side && dv > 0.02) this.slide(mat, SOFT * v.totalMass * dv / h * Math.min(v.vel.length(), 20) * (1 - k01(h, 0.06)), v.vel.length());
  }

  end(h) {
    const v = this.v, m = v.totalMass, g = v.world.gravity, F = v.body.userForce(), kr = 1 - k01(h, 0.06);
    for (const w of v.wheels) if (w.contact && w.Fn > 0) this.touch('w' + w.i, 'tyre', w.penDot, this.material(w.collider, w.surf), w.P);
    for (const w of v.wheels) {
      const ax = w.axle, p = ax.p, x = ax.ind ? w.c : ax.c + w.side * p.springTrack / 2 * Math.sin(ax.phi);
      const xd = (x - this.travel[w.i]) / h, room = p.travel - x;
      this.travel[w.i] = x;
      if (this.armed && room < 0.035 && xd > 0) this.touch('s' + w.i, 'stop', xd, 'metal', w.hub);
    }
    const C = v.crush;
    for (let i = 0; i < C.n; i++) {
      const c = C.hits[i];
      const z = c.box.zone;
      this.touch(c.box.i, z.wheel ? 'side' : z.frame ? 'frame' : 'body', c.vn, c.mat, c.P);
      if (c.fn > 0) this.slide(c.mat, c.mu * c.fn * c.vt * kr, c.vt);
    }
    const G = v.gear;
    for (let i = 0; i < G.n; i++) {
      const c = G.pool[i];
      if (!c.u) continue;
      const vr = G.relVel(c, v.up), vn = vr.dot(c.n);
      this.touch(c.part, 'gear', -vn, c.mat, c.P);
      if (c.fn > 0) { const vt = _f.copy(vr).addScaledVector(c.n, -vn).length(); this.slide(c.mat, c.mu * c.fn / v.substeps * vt * kr, vt); }
    }
    this.want.copy(v.vel).addScaledVector(_f.set(F.x, F.y, F.z), h / m);
    this.want.x += g.x * h; this.want.y += g.y * h; this.want.z += g.z * h;
    this.armed = true;
  }

  take() { const l = this.list; this.list = []; return l; }
}

function k01(h, tau) { return Math.exp(-h / tau); }
