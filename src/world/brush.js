import * as THREE from 'three';

const PLANTS = {
  shrub: { wood: 1, r: 0.75, leaf: [[0.065, 0.1, 0.03], [0.09, 0.12, 0.04]], n: 22 },
  willow: { wood: 0.8, r: 0.95, leaf: [[0.1, 0.13, 0.06], [0.14, 0.15, 0.08]], n: 24 },
  juniper: { wood: 1.2, r: 0.7, leaf: [[0.045, 0.075, 0.045], [0.06, 0.08, 0.05]], n: 22, twig: true },
  fern: { soft: 0.5, r: 0.45, leaf: [[0.075, 0.14, 0.028], [0.1, 0.16, 0.04]], n: 5 },
  flowers: { soft: 0.4, r: 0.3, leaf: [[0.72, 0.68, 0.58], [0.72, 0.5, 0.06], [0.12, 0.16, 0.5], [0.09, 0.14, 0.04]], n: 4.5 },
  meadow: { soft: 0.4, r: 0.3, leaf: [[0.32, 0.26, 0.11], [0.62, 0.58, 0.44], [0.1, 0.14, 0.04]], n: 2.6 },
  tuft: { soft: 0.5, r: 0.3, leaf: [[0.12, 0.15, 0.04], [0.3, 0.24, 0.1]], n: 2 },
  yarrow: { soft: 0.4, r: 0.35, leaf: [[0.66, 0.64, 0.56], [0.1, 0.14, 0.05]], n: 5 },
  seedgrass: { soft: 0.5, r: 0.35, leaf: [[0.34, 0.27, 0.12]], n: 4 },
  herb: { soft: 0.5, r: 0.4, leaf: [[0.09, 0.14, 0.04]], n: 4 },
  lavender: { soft: 0.5, r: 0.3, leaf: [[0.2, 0.13, 0.42], [0.25, 0.17, 0.46]], n: 4 },
  poppy: { soft: 0.4, r: 0.3, leaf: [[0.62, 0.035, 0.012], [0.7, 0.06, 0.02]], n: 5 },
};
const CONIFER = /spruce|pine|dead/, REACH = { spruce: 0.82, pine: 0.4, birch: 0.5, apple: 0.9, oak: 0.7, dead: 0.5 };
const rnd = Math.random, _f = new THREE.Vector3(), _at = new THREE.Vector3();

export class Brush {
  constructor({ vehicle, undergrowth, trees, bits, heightAt }) {
    Object.assign(this, { vehicle, undergrowth, trees, bits, heightAt });
    this.kinds = undergrowth.kinds.filter(K => PLANTS[K.name]).map(K => ({ K, D: PLANTS[K.name], met: new Map() }));
    this.wood = this.soft = this.leaves = 0;
    this.clock = 0; this.drag = 0; this.bump = 0; this.events = [];
    this.met = new Map();
  }

  shift() { for (const k of this.kinds) k.met.clear(); this.met.clear(); }

  toss(x, y, z, n, D, vel, power) {
    const B = this.bits;
    for (let i = Math.floor(n) + (rnd() < n % 1 ? 1 : 0); i > 0; i--) {
      const c = D.leaf[(rnd() * D.leaf.length) | 0], twig = D.twig ? rnd() < 0.6 : D.wood && rnd() < 0.18, k = 0.15 + rnd() * 0.6;
      B.add(twig ? 6 : 5, x + (rnd() - 0.5) * D.r, y + rnd() * (D.wood ? 1.1 : 0.55), z + (rnd() - 0.5) * D.r,
        vel.x * k + (rnd() - 0.5) * 3 * power, (0.4 + rnd() * 2.6) * power, vel.z * k + (rnd() - 0.5) * 3 * power, twig ? 0.04 + rnd() * 0.07 : D.wood ? 0.022 + rnd() * 0.026 : 0.014 + rnd() * 0.018, twig ? [0.13, 0.1, 0.06] : c, D.wood ? 20 : 7);
    }
  }

  update(dt) {
    const v = this.vehicle, M = v.crush.mid, H = v.crush.half, R = v.right, B = v.back, vel = v.vel, sp = Math.hypot(vel.x, vel.z), fade = Math.exp(-dt * 9);
    this.clock += dt;
    let wood = 0, soft = 0, bump = 0;
    if (sp > 0.6 && this.undergrowth.group.visible) {
      const cx = v.pos.x + R.x * M.x + B.x * M.z, cz = v.pos.z + R.z * M.x + B.z * M.z, reach = Math.hypot(H.x, H.z) + 0.9, power = Math.min(1, sp / 13);
      for (const Q of this.kinds) {
        const { K, D, met } = Q;
        this.undergrowth.each(K, cx, cz, reach, (x, z, u, w) => {
          const dx = x - cx, dz = z - cz, lx = Math.abs(dx * R.x + dz * R.z), lz = Math.abs(dx * B.x + dz * B.z);
          if (lx > H.x + D.r * 0.8 || lz > H.z + D.r * 0.8) return;
          const y = this.heightAt(x, z);
          if (v.pos.y - y > K.tall * 0.8 + 0.5) return;
          const key = u * 70001 + w, last = met.get(key), fresh = last === undefined || this.clock - last > 2.5;
          met.set(key, this.clock);
          if (D.wood) wood += D.wood; else soft += D.soft;
          if (!fresh) { if (D.wood && rnd() < sp * dt * 0.7) this.toss(x, y, z, 1, D, vel, power); return; }
          if (D.wood) { bump += D.wood; this.events.push({ type: 'bush', x, y: y + 0.6, z, power: power * D.wood }); }
          this.toss(x, y, z, D.n * (0.25 + 0.95 * power), D, vel, 0.4 + 0.8 * power);
        });
        if (met.size > 600) for (const [k, t] of met) if (this.clock - t > 4) met.delete(k);
      }
      wood += this.branches(cx, cz, sp, power, dt);
    }
    this.wood = Math.max(wood * Math.min(1, sp / 9), this.wood * fade);
    this.soft = Math.max(Math.min(1.5, soft * 0.045) * Math.min(1, sp / 11), this.soft * fade);
    this.drag = wood * (170 + 22 * sp);
    this.bump = bump;
  }

  branches(cx, cz, sp, power, dt) {
    const v = this.vehicle, H = v.crush.half, R = v.right, B = v.back, T = this.trees.timber;
    let sum = 0;
    this.trees.around(cx, cz, 9, (i, t, kind, geo) => {
      const low = (geo.crownBase ?? geo.height * 0.3) * t.s;
      if (low > 2.4) return;
      const dx = t.x - cx, dz = t.z - cz, lx = Math.max(0, Math.abs(dx * R.x + dz * R.z) - H.x), lz = Math.max(0, Math.abs(dx * B.x + dz * B.z) - H.z), d = Math.hypot(lx, lz), r = geo.crownR * t.s * (REACH[kind] || 0.6);
      if (d > r || v.pos.y - t.y > 3) return;
      const deep = 1 - d / r, last = this.met.get(i);
      sum += deep * 1.3;
      if (last === undefined || this.clock - last > 1.5) {
        this.events.push({ type: 'branch', x: t.x, y: t.y + 1.6, z: t.z, power: power * (0.4 + 0.6 * deep) });
        const S = T.of(i);
        T.shake(S, v.vel.x * S.m * 0.35 * deep, v.vel.z * S.m * 0.35 * deep);
        T.shed(S, 4 + 14 * power * deep, 0.5);
      }
      this.met.set(i, this.clock);
      if (rnd() < sp * dt * 0.9) {
        const k = CONIFER.test(kind), a = rnd() * 6.283;
        this.toss(t.x + (cx - t.x) * 0.5 + Math.cos(a), t.y + 1 + rnd() * 1.2, t.z + (cz - t.z) * 0.5 + Math.sin(a), 1.5, { leaf: [T.of(i).K.leaf], twig: k, wood: 1, r: 1 }, v.vel, power);
      }
    });
    return sum;
  }

  step() {
    if (!(this.drag > 0)) return;
    const v = this.vehicle, sp = v.vel.length();
    if (sp < 0.3) return;
    v.body.addForceAtPoint(_f.copy(v.vel).multiplyScalar(-this.drag / sp), _at.copy(v.com).addScaledVector(v.back, -v.crush.half.z * 0.7), true);
  }
}
