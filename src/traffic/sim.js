import { KINDS, paintsOf } from './kinds.js';

export const RAIL = 0, BODY = 1;
export const DRIVE = 0, WRECK = 1, PULLED = 2, HOME = 3;
const DENSITY = [0, 0.5, 1.6, 3.4, 2.1, 4.1];
const HOURS = [0.13, 0.08, 0.06, 0.06, 0.1, 0.24, 0.52, 0.86, 1, 0.9, 0.82, 0.82, 0.85, 0.84, 0.84, 0.9, 1, 1.06, 0.98, 0.76, 0.56, 0.42, 0.3, 0.2];
const LOOK = 170, SHOULDER = 0.55, VERGE = 1.05, MARGIN = 0.55, ROOM = 3.4;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const p = {}, q = {};

export const hourShare = h => { const i = Math.floor(h) % 24, f = h - Math.floor(h); return HOURS[i] + (HOURS[(i + 1) % 24] - HOURS[i]) * f; };

function mulberry(a) { return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export class TrafficSim {
  constructor(graph, { seed = 1, reach = 1100, most = 48, amount = 1, hour = 12 } = {}) {
    Object.assign(this, { graph, reach, most, amount, hour });
    this.rnd = mulberry(seed);
    this.cars = []; this.events = []; this.others = [];
    this.wet = 0; this.dark = 0;
    this.eye = { x: 0, y: 0, z: 0 };
    this.seen = null;
    this.time = 0; this.beat = 0; this.nextId = 1; this.fillIn = 0;
    this.lanes = null; this.lanesAt = { x: 1e9, z: 1e9, v: -1 };
    this.stats = { made: 0, gone: 0, stuck: 0, passes: 0, horns: 0 };
  }

  pick(list, weight) {
    let sum = 0;
    for (const x of list) sum += Math.max(0, weight(x));
    if (!(sum > 0)) return null;
    let r = this.rnd() * sum;
    for (const x of list) { r -= Math.max(0, weight(x)); if (r <= 0) return x; }
    return list[list.length - 1];
  }

  make(lane, s, kind = null) {
    const r = this.rnd, K = kind ? KINDS[kind] : this.pick(Object.values(KINDS), k => (lane.edge.single && k.wide > 1.95 ? 0 : k.wide > lane.laneW - 0.3 ? 0 : k.share[lane.rank] || 0));
    if (!K) return null;
    const paint = this.pick(paintsOf(K.id), c => c[3]), calm = (r() + r() + r()) / 1.5 - 1;
    const c = {
      id: this.nextId++, K, half: K.len / 2, wide: K.wide, paint, plate: Math.floor(r() * 1e6), look: r(), mode: RAIL, state: DRIVE,
      pace: clamp(1.0 + 0.11 * calm + (K.dual ? -0.06 : 0), 0.78, 1.22), lat: K.lat * (1 + 0.22 * calm), T: clamp(1.45 - 0.45 * calm, 0.9, 2.2), gap0: 1.9 + r() * 1.3, temper: r(),
      bias: (r() - 0.5) * 0.28, plan: [lane], s, d: 0, dv: 0, dT: 0, v: 0, a: 0, want: 0, k: 0,
      claim: null, halted: false, wait: 0, still: 0, pass: null, tail: 0, blocked: 0, hornIn: 1 + r() * 2, evade: 0, lead: null, leadGap: 1e9, why: '',
      blink: 0, hazard: false, brakeLamp: false, high: false, flash: 0, beam: 0, age: 0, phase: Math.floor(r() * 4), wob: r() * 100,
      x: 0, y: 0, z: 0, hx: 0, hz: 1, grade: 0, spin: r() * 6, steer: 0, dirt: 0.15 + 0.6 * r() * r(), away: 0, dents: null, body: null,
    };
    this.extend(c);
    c.v = Math.min(this.freeSpeed(c), K.top, lane.to.busy ? Math.sqrt(2.4 * Math.max(1, lane.len - s - c.half - 6)) : 99) * 0.95;
    c.d = c.dT = c.bias;
    this.place(c);
    this.cars.push(c); this.enter(c, lane);
    this.stats.made++;
    return c;
  }

  remove(c) {
    const i = this.cars.indexOf(c);
    if (i < 0) return;
    this.cars.splice(i, 1);
    this.leave(c, c.plan[0]); this.unclaim(c);
    c.removed = true;
    for (const o of this.cars) { if (o.lead === c) o.lead = null; if (o.pass?.ob === c) o.pass = null; }
    this.stats.gone++;
    this.onRemove?.(c);
  }

  clear() { for (const c of [...this.cars]) this.remove(c); }

  enter(c, path) { const L = path.cars; let i = L.length; while (i > 0 && L[i - 1].s > c.s) i--; L.splice(i, 0, c); }
  leave(c, path) { const i = path.cars.indexOf(c); if (i >= 0) path.cars.splice(i, 1); }
  unclaim(c) { if (!c.claim) return; const N = c.claim.node.claims, i = N.indexOf(c); if (i >= 0) N.splice(i, 1); c.claim = null; }

  choose(c, lane) {
    const from = c.plan.length > 1 ? c.plan[c.plan.length - 2] : null, wide = c.K.wide;
    return this.pick(lane.next, l => {
      const b = l.b, end = b.to;
      let w = b.rank >= lane.rank ? (b.rank > lane.rank ? 2.2 : 5) : 0.5 + 0.28 * b.rank;
      if (b.rank === lane.rank && l.turn) w *= 0.35;
      w *= c.K.dual && !c.K.share[b.rank] ? 0.004 : 0.15 + (c.K.share[b.rank] || 0);
      if (wide > b.laneW - 0.25 || b.edge.single && wide > 1.95) w *= 0.001;
      if (end.edges.length === 1 && !end.exit) w *= b.len < 60 ? 0.02 : 0.25;
      if (from && b.edge === from.edge) w *= 0.05;
      if (l.tight < c.K.base * (c.K.dual ? 1.35 : 1.55)) w *= 0.01;
      return w + 1e-6;
    });
  }

  extend(c) {
    const P = c.plan;
    let left = P[0].len - c.s;
    for (let i = 1; i < P.length; i++) left += P[i].len;
    while (left < LOOK + 60 && P.length < 14) {
      const last = P[P.length - 1];
      if (last.link) { P.push(last.b); left += last.b.len; continue; }
      if (!last.next?.length) break;
      const l = this.choose(c, last);
      if (!l) break;
      P.push(l); left += l.len;
    }
  }

  freeSpeed(c) {
    const P = c.plan, wet = 1 - 0.09 * this.wet, lat = c.lat * (1 - 0.3 * this.wet), b = c.K.brake * 0.75, pace = c.pace * wet * (1 - 0.05 * this.dark);
    let best = c.K.top, i = 0, s = c.s, x = 0;
    const far = Math.min(LOOK, 12 + c.v * c.v / (2 * b) * 1.15 + c.v), hop = Math.max(2, far / 26);
    while (x < far) {
      while (i < P.length && s > P[i].len) {
        s -= P[i].len; i++;
        if (P[i]?.link && P[i].tight < 60) { const v = Math.sqrt(lat * P[i].tight + 2 * b * Math.max(0, x - s)); if (v < best) best = v; }
      }
      if (i >= P.length) break;
      const path = P[i], k = path.curveAt(s), lim = path.limitAt(s) * pace * (path.paved ? 1 : 0.92), v = k > 1e-4 ? Math.min(lim, Math.sqrt(lat / k)) : lim;
      const now = Math.sqrt(v * v + 2 * b * x);
      if (now < best) best = now;
      s += hop; x += hop;
    }
    return Math.max(0.3, best);
  }

  ahead(c) {
    const P = c.plan, L = P[0].cars;
    let best = null, gap = 1e9, i = L.indexOf(c);
    const look = Math.min(LOOK, 30 + c.v * 5);
    const test = (o, along) => {
      if (o === c) return false;
      const room = along - c.half - o.half;
      if (room > look || room > gap) return false;
      if (Math.abs(o.d - c.d) > (o.wide + c.wide) / 2 + 0.25 && Math.abs(o.d - c.dT) > (o.wide + c.wide) / 2 + 0.25) return false;
      if (c.pass?.ob === o && c.pass.beside) return false;
      best = o; gap = room;
      return true;
    };
    for (let j = i + 1; j < L.length; j++) if (test(L[j], L[j].s - c.s)) break;
    if (!best) {
      let at = P[0].len - c.s;
      for (let j = 1; j < P.length && at < look; j++) {
        const cars = P[j].cars;
        let hit = false;
        for (const o of cars) if (test(o, at + o.s)) { hit = true; break; }
        if (P[j].link && P[j].a.next.length > 1) for (const l of P[j].a.next) if (l !== P[j]) for (const o of l.cars) if (o.s - o.half < 4 && o !== c) test(o, at + Math.min(o.s, P[j].len));
        if (P[j].link && P[j].b.into.length > 1) for (const l of P[j].b.into) if (l !== P[j]) for (const o of l.cars) if (l.len - o.s - o.half < 3 && o !== c && P[j].len - (l.len - o.s) > 0) test(o, at + P[j].len - (l.len - o.s));
        if (hit) break;
        at += P[j].len;
      }
    }
    if (P[0].link && P[0].a.next.length > 1) for (const l of P[0].a.next) if (l !== P[0]) for (const o of l.cars) if (o.s > c.s && o.s - o.half < 5) test(o, o.s - c.s);
    c.lead = best; c.leadGap = gap;
    return best;
  }

  idm(c, gap, vl, v0, T = c.T) {
    const v = c.v, a = c.K.acc, b = c.K.brake, need = c.gap0 + Math.max(0, v * T + v * (v - vl) / (2 * Math.sqrt(a * b))), free = 1 - (v / Math.max(0.5, v0)) ** 4, g = Math.max(0.15, gap);
    const acc = a * (free - (need / g) ** 2);
    if (vl < v && gap > 0) { const hard = (v - vl) ** 2 / (2 * Math.max(0.4, gap - 0.8)); if (hard > b * 1.5) return Math.min(acc, -hard * 1.05); }
    return acc;
  }

  halt(c, dist) {
    const v = c.v;
    if (dist < 0.25) return v > 0.05 ? -Math.min(c.K.stop, Math.max(2, v * v / 0.5)) : -0.5;
    const need = v * v / (2 * dist);
    return need > c.K.brake * 0.55 ? -Math.min(c.K.stop, need * 1.04) : this.idm(c, dist + c.gap0 - 0.2, 0, Math.max(2, c.want), 0.4);
  }

  timeTo(c, dist, most = 8) {
    const top = Math.max(2.5, most), v = clamp(c.v, 0, top), a = c.K.acc * 0.8;
    if (dist <= 0) return 0;
    const t1 = (top - v) / a, d1 = (v + top) / 2 * t1;
    return d1 >= dist ? (Math.sqrt(v * v + 2 * a * dist) - v) / a : t1 + (dist - d1) / top;
  }

  roomAfter(c, l) {
    const b = l.b;
    for (const o of b.cars) { const back = o.s - o.half; if (back < c.K.len + 3) return o.v > 2.5 && o.state === DRIVE && back > -1; break; }
    return true;
  }

  open(c, l, dist) {
    const node = l.node, clearT = this.timeTo(c, dist + l.len + c.half * 1.6, Math.min(Math.max(c.v, 9), Math.sqrt(c.lat * l.tight))), mean = c.wait > 14 + 8 * c.temper;
    for (const o of node.claims) if (o !== c && o.claim && o.claim !== l && (l.crosses.includes(o.claim) || (c.K.big || o.K.big) && l.grazes.includes(o.claim))) return false;
    if (!this.roomAfter(c, l)) return false;
    if ((c.K.big || l.tight < 9) && c.wait < (c.K.big ? 22 : 8) + 10 * c.temper) for (const a of l.sweeps) {
      const own = a.edge === l.b.edge, near = own && Math.abs(l.bend) > 0.5 ? 12 : 5;
      if (own && Math.abs(l.bend) < 0.5) continue;
      for (let i = a.cars.length - 1; i >= 0; i--) { const o = a.cars[i], to = a.len - o.s - o.half; if (to > near + o.v * o.v / 5) break; if ((c.K.big || o.K.big) && (o.claim || to < near)) return false; }
    }
    const care = Math.max(0.6, 1.7 - c.wait * 0.05 + (c.K.dual ? 0.8 : 0));
    if (!mean) for (const o of l.yields) {
      const cars = o.a.cars;
      for (let i = cars.length - 1; i >= 0; i--) {
        const k = cars[i], to = o.a.len - k.s - k.half, at = k.plan[1];
        if (to > 160) break;
        if (at && at !== o || k.state !== DRIVE || to < -k.half) continue;
        if (k.v < 0.6 && (o.a.halt || k.wait > 1.5) && k.claim !== o) continue;
        if (to / Math.max(k.v, 4) < clearT + care) return false;
      }
    }
    for (const w of this.others) {
      if (w.still && c.wait > 3) continue;
      const dx = w.x - node.x, dz = w.z - node.z, r = Math.hypot(dx, dz);
      if (r > 130 || w.lane === l.a) continue;
      const v = Math.hypot(w.vx, w.vz), closing = -(dx * w.vx + dz * w.vz) / (r || 1);
      if (r < 13 && (v > 0.7 || c.wait < 2.5)) return false;
      if (w.lane && w.lane.to === node && closing > 1 && l.crosses.some(x => x.a === w.lane && (l.yields.includes(x) || r / closing < 1.8)) && (r - 8) / closing < clearT + care + 0.4) return false;
    }
    return true;
  }

  junction(c) {
    const P = c.plan;
    let at = P[0].len - c.s, l = null;
    for (let j = 0; j < P.length; j++) {
      if (j) at += P[j].len;
      if (at > LOOK) return 1e9;
      const n = P[j + 1];
      if (n?.link && n.node.busy) { l = n; break; }
    }
    if (!l || c.claim === l) return 1e9;
    let back = l.a.hold;
    const give = o => {
      if (back > 6 || !o.K.big || o === c) return;
      const q = o.claim || o.plan[1];
      if (q?.sweeps?.includes(l.a)) back = Math.max(back, Math.min(q.b.edge === l.a.edge && Math.abs(q.bend) > 0.5 ? 10 : 5.6, at - c.half - 0.3));
    };
    for (const o of l.node.claims) give(o);
    if (back < 6) for (const a of l.node.ins) if (a !== l.a && a.cars.length) { const o = a.cars[a.cars.length - 1]; if (a.len - o.s < 40) give(o); }
    const dist = at - c.half - back, v = c.v, reach = v * v / (2 * c.K.brake) + 14;
    if (dist > reach + 30) return 1e9;
    if (dist < -2.5 - back) { if (!c.claim) this.claim(c, l); return 1e9; }
    if (l.a.halt && !c.halted) {
      if (v < 0.25 && dist < 3.2) { c.dwell = (c.dwell ?? 0.5 + 1.2 * this.rnd()) - this.dt; if (c.dwell < 0) { c.halted = true; c.dwell = undefined; } }
      return dist;
    }
    if (dist > reach) return 1e9;
    if (c.lead && c.lead.plan[0] === l.a && c.leadGap < dist) return dist;
    if (this.open(c, l, Math.max(0, dist))) {
      if (c.claim) { if (c.s - c.half > 0 || c.claim !== P[0]) this.unclaim(c); else return dist; }
      this.claim(c, l);
      return 1e9;
    }
    if (v < 0.4 && dist < 4) c.wait += this.dt;
    return l.a.minor || l.a.equal || dist < v * v / (2 * c.K.stop) + 3 || dist < reach ? Math.max(0, dist) : 1e9;
  }

  claim(c, l) { c.claim = l; l.node.claims.push(c); c.wait = 0; }

  sight(c, far) {
    const P = c.plan;
    let i = 0, s = c.s, x = 0;
    P[0].at(s, p);
    const hx = p.hx, hz = p.hz, g0 = p.g;
    while (x < far) {
      s += 8; x += 8;
      while (i < P.length && s > P[i].len) { s -= P[i].len; i++; }
      if (i >= P.length || P[i].link && P[i].node.busy) return x - 8;
      const path = P[i], j = clamp(Math.round(s / path.step), 0, path.n - 1);
      if (path.hx[j] * hx + path.hz[j] * hz < 0.93 || path.g[j] < g0 - 0.045) return x - 8;
    }
    return far;
  }

  hairpin(c) {
    const p = c.plan[0], y = c.gives;
    if (p.link || !p.turns?.length) { c.gives = null; return 1e9; }
    for (const z of p.turns) {
      const left = z.s0 - 5 - c.s - c.half, b = p.back;
      if (left < -3) continue;
      if (left > 60) break;
      const a0 = b.len * (1 - z.s1 / p.len), a1 = b.len * (1 - z.s0 / p.len);
      for (const o of b.cars) {
        if (!c.K.dual && !o.K.dual || o.state !== DRIVE || o.gives === c || o.s - o.half > a1 + 3) continue;
        const other = a0 - 5 - o.s - o.half;
        if (other > 60 || other > 0 && o !== y && (other > left || other === left && o.id > c.id)) continue;
        c.gives = o;
        return Math.max(0.1, left);
      }
      break;
    }
    c.gives = null;
    return 1e9;
  }

  oncoming(c, far) {
    const P = c.plan;
    let at = -c.s, least = 1e9;
    for (let j = 0; j < P.length && at < far; j++) {
      const back = P[j].back;
      if (back) for (const o of back.cars) {
        const along = at + P[j].len - o.s;
        if (along > -2 && along < least && Math.abs(o.d) < 1.6) { least = along; this.meet = o; }
      }
      at += P[j].len;
    }
    for (const w of this.others) if (w.lane && !w.still) {
      const along = (w.x - c.x) * c.hx + (w.z - c.z) * c.hz;
      if (along > 0 && along < least && w.vx * c.hx + w.vz * c.hz < -1) least = along;
    }
    return least;
  }

  tryPass(c, ob, gap, lat, vob, wideOb, stopped) {
    const path = c.plan[0];
    if (path.link || path.dead && path.len - c.s < 70 || path.len - c.s < 12 + c.half && c.plan[1]?.node.busy) return false;
    const need = (c.wide + wideOb) / 2 + MARGIN, right = path.right + SHOULDER * (stopped ? 1 : 0) - c.wide / 2;
    if (stopped && lat + need < right) { c.pass = { ob, d: lat + need, stopped, t: 0 }; return true; }
    if (path.edge.oneway) return false;
    const d = lat - need, left = -(path.left + (stopped ? SHOULDER : 0.1) - c.wide / 2);
    if (d < left) return false;
    const vp = stopped ? 6.5 : Math.min(c.want * 1.12, c.K.top, vob + 9), dv = Math.max(2.5, vp - vob), len = gap + (ob.half ?? ob.long / 2 ?? 2.3) * 2 + c.K.len + (stopped ? 5 : 16), t = len / dv + (stopped ? 1 : 0.8), run = vp * t;
    const crosses = d - c.wide / 2 < -path.off + 0.3;
    if (crosses) {
      const see = this.sight(c, 320), on = this.oncoming(c, 420), patient = c.blocked > 9 + 10 * c.temper;
      const want = stopped ? run + (patient ? 9 : 14) * t * 0.55 + 6 : run + 23 * t + 25;
      if (on < want) return false;
      if (see < want && !(stopped && (patient || see > run))) return false;
      if (!stopped && path.len - c.s < run + 15 && c.plan[1]?.node.busy) return false;
    }
    c.pass = { ob, d, stopped, t: 0, crosses };
    this.stats.passes++;
    return true;
  }

  watch(c) {
    let acc = 1e9;
    c.evade = 0;
    for (const w of this.others) {
      const dx = w.x - c.x, dz = w.z - c.z;
      if (dx * dx + dz * dz > 130 * 130) continue;
      const near = this.along(c, w);
      if (!near) continue;
      const { along, lat, va, vs, halfL, halfW } = near, gap = along - c.half - halfL, clear = (c.wide / 2 + halfW) + 0.3;
      if (along < c.half + halfL && along > -(c.half + halfL + 1.5) && lat < c.d && lat > c.d - clear - 1.4) { c.evade = Math.max(0.05, Math.min(c.d, c.plan[0].right + VERGE - c.wide / 2)); if (along < 0) continue; }
      if (gap < -(c.half * 2 + 2 * halfL) + 1 || along < -1) continue;
      const closing = Math.max(0.1, c.v - va), ttc = Math.max(0, gap) / closing, soon = Math.min(2.2, ttc), later = lat + vs * soon;
      const now = Math.abs(lat - c.d) < clear, then = Math.abs(later - c.d) < clear || (lat - c.d) * (later - c.d) < 0;
      if (!now && !then) continue;
      if (va < -1.5) {
        if (ttc > 5) continue;
        const room = c.plan[0].right + VERGE - c.wide / 2, dodge = lat - clear - 0.4, right = lat + clear + 0.4;
        c.evade = Math.max(0.05, Math.min(right, room));
        if (right > room + 0.3 && dodge > -(c.plan[0].left - c.wide / 2) && lat > 1.2) c.evade = dodge;
        c.shift = c.evade - c.d > 0.25 && ttc > 0.7;
        acc = Math.min(acc, c.shift ? Math.max(-c.K.stop, (4.5 - c.v) * 2.4) : ttc < 1.6 ? -c.K.stop : -3.5);
        this.honk(c, 'cut', 1.6);
        c.flash = 1;
        continue;
      }
      if (c.pass?.ob === w && c.pass.beside) continue;
      const a = this.idm(c, now ? gap - (w.still && !c.pass ? ROOM : 0) : gap + 1.5, Math.max(0, va), c.want);
      if (a < acc) { acc = a; if (a < 0) c.why = 'you'; }
      if (now && c.v < 1.2 && gap < 14 && Math.abs(va) < 0.8) { c.blocked += this.dt; c.blockedBy = w; }
      if (a < -4.2) this.honk(c, 'cut', 1);
      if (c.blocked > 1.6 + 3 * (1 - c.temper) && gap < 16) this.honk(c, 'wait', 0.35);
      if (!c.pass && c.blocked > 2 + 2 * (1 - c.temper) && Math.abs(va) < 1 && gap < 18) this.tryPass(c, w, Math.max(0, gap), lat, Math.max(0, va), halfW * 2, true);
      else if (!c.pass && c.tail > 3 && va > 1.5 && va < c.want * 0.72 && gap < 28 && c.plan[0].rank > 3) this.tryPass(c, w, gap, lat, va, halfW * 2, false);
      if (now && va > 1.5 && va < c.want * 0.75 && gap < 30) c.tail += this.dt;
    }
    return acc;
  }

  along(c, w) {
    const P = c.plan;
    let at = -c.s, best = null, least = 1e9;
    for (let j = 0; j < P.length && at < 130; j++) {
      const path = P[j], i0 = j ? 0 : clamp(Math.floor((c.s - 8) / path.step), 0, path.n - 1), i1 = clamp(Math.ceil((130 - at) / path.step), 0, path.n - 1);
      if (i1 > i0) {
        const n = path.nearest(w.x, w.z, i0, i1);
        if (n.d < least - 0.01) { least = n.d; const i = clamp(Math.round(n.s / path.step), 0, path.n - 1); best = { along: at + n.s, lat: n.side, hx: path.hx[i], hz: path.hz[i] }; }
      }
      at += path.len;
    }
    if (!best || least > 14) return null;
    const { hx, hz } = best, c0 = Math.abs(w.hx * hx + w.hz * hz), s0 = Math.sqrt(Math.max(0, 1 - c0 * c0));
    best.va = w.vx * hx + w.vz * hz; best.vs = -w.vx * hz + w.vz * hx;
    best.halfL = (w.long * c0 + w.wide * s0) / 2; best.halfW = (w.long * s0 + w.wide * c0) / 2;
    return best;
  }

  strays(c) {
    let acc = 1e9;
    for (const o of this.stray) {
      if (o === c || o === c.lead) continue;
      const dx = o.x - c.x, dz = o.z - c.z, r2 = dx * dx + dz * dz;
      if (r2 > 110 * 110) continue;
      const w = this._w ||= {}; w.x = o.x; w.z = o.z; w.hx = o.hx; w.hz = o.hz; w.vx = o.hx * o.v; w.vz = o.hz * o.v; w.long = o.K.len; w.wide = o.wide;
      const n = this.along(c, w);
      if (!n) continue;
      const gap = n.along - c.half - n.halfL, clear = c.wide / 2 + n.halfW + 0.2;
      if (gap < -1.5 || Math.abs(n.lat - c.d) > clear) continue;
      if (c.pass?.ob === o && c.pass.beside) continue;
      const ob = o.pass?.stopped && o.hx * c.hx + o.hz * c.hz < 0 ? o.pass.ob : null;
      if (ob) {
        const { va, lat, halfW, along: ahead } = n, long = o.K.len + 7;
        w.x = ob.x; w.z = ob.z; w.hx = ob.hx; w.hz = ob.hz; w.vx = w.vz = 0; w.long = ob.K?.len ?? ob.long; w.wide = ob.wide;
        const m = this.along(c, w), room = m ? m.along - m.halfL - long - c.half : -1;
        if (room > -3) { acc = Math.min(acc, this.idm(c, Math.max(0.1, room), 0, c.want)); if (gap > 4) continue; }
        n.va = va; n.lat = lat; n.halfW = halfW; n.along = ahead;
      }
      if (n.va < -0.5) {
        const ttc = gap / Math.max(0.5, c.v - n.va);
        if (ttc > 6) continue;
        c.evade = Math.min(c.plan[0].right + SHOULDER - c.wide / 2, Math.max(c.bias, n.lat + clear + 0.2));
        acc = Math.min(acc, ttc < 2.2 ? -c.K.stop * 0.8 : -2.2);
        if (ttc < 3) c.flash = 1;
      } else {
        acc = Math.min(acc, this.idm(c, gap, Math.max(0, n.va), c.want));
        if (o.state !== DRIVE && c.v < 1.5 && gap < 16) { c.blocked += this.dt; if (!c.pass && c.blocked > 0.8) this.tryPass(c, o, Math.max(0, gap), n.lat, 0, n.halfW * 2, true); }
      }
    }
    return acc;
  }

  honk(c, kind, force) {
    if (c.hornIn > 0 && !(kind === 'cut' && c.hornIn < 3 && c.lastHorn !== 'cut')) return;
    if (c.temper < 0.12 && kind === 'wait') return;
    c.hornIn = kind === 'cut' ? 5 + 6 * this.rnd() : 4 + 9 * this.rnd();
    c.lastHorn = kind;
    this.stats.horns++;
    this.events.push({ type: 'horn', car: c, x: c.x, y: c.y, z: c.z, long: kind === 'cut' ? 0.7 + force * this.rnd() : 0.15 + force * this.rnd(), kind });
  }

  decide(c) {
    c.why = ''; c.shift = false;
    if (c.state === WRECK) { c.a = c.v > 0.05 ? -5 : 0; c.want = 0; return; }
    this.extend(c);
    c.want = this.freeSpeed(c);
    let acc = c.K.acc * (1 - (c.v / Math.max(0.5, c.want)) ** 4);
    if (c.v > c.want + 0.3) acc = Math.max(-c.K.brake * 1.4, -(c.v - c.want) * 1.4);
    const top = c.K.power / Math.max(3, c.v) - 9.81 * c.grade - 0.12 - 0.00036 * c.v * c.v * (c.K.dual ? 1.3 : 1);
    if (acc > top) acc = top;
    const P = c.plan, last = P[P.length - 1];
    if (c.state === PULLED) acc = Math.min(acc, this.halt(c, Math.max(0.3, c.pullAt - c.s)));
    if (!last.link && last.dead) {
      let left = P[0].len - c.s;
      for (let i = 1; i < P.length; i++) left += P[i].len;
      if (!last.to.exit || left < 90 && Math.hypot(c.x - this.eye.x, c.z - this.eye.z) < 220) { const h = this.halt(c, left - c.half - 1); if (h < acc) { acc = h; c.why = 'end'; } if (left < c.half + 3 && c.v < 0.2) { c.state = HOME; c.hazard = false; } }
    }
    const lead = this.ahead(c);
    if (lead) {
      const a = this.idm(c, c.leadGap - (lead.state !== DRIVE && !c.pass ? ROOM : 0), lead.v, c.want, c.pass ? c.T * 0.5 : c.T);
      if (a < acc) { acc = a; c.why = 'car'; }
      const slow = lead.v < c.want * 0.74 && c.leadGap < 12 + c.v * 2.2;
      if (slow) c.tail += this.dt; else c.tail = Math.max(0, c.tail - 2 * this.dt);
      const dead = lead.state !== DRIVE && lead.v < 0.3;
      if (dead && P[0].dead && c.state === DRIVE && P[0].len - c.s < 70 && c.v < 0.2 && c.leadGap < 12) { c.state = HOME; c.hazard = false; }
      if (dead && c.leadGap < 18 && c.v < 3) c.blocked += this.dt;
      if (!c.pass) {
        if (dead && c.leadGap < 20 && c.blocked > 0.6) this.tryPass(c, lead, c.leadGap, lead.d, 0, lead.wide, true);
        else if (!lead.pass && c.tail > 2.5 + 7 * (1 - c.temper) && P[0].rank > 3 && !c.K.dual && c.v > 6 && lead.v > 3 && lead.state === DRIVE && lead.blink >= 0) this.tryPass(c, lead, c.leadGap, lead.d, lead.v, lead.wide, false);
      }
    } else c.tail = 0;
    const j = this.junction(c);
    const wait = this.hairpin(c);
    if (wait < 1e8) { const a = this.halt(c, wait); if (a < acc) { acc = a; c.why = 'hairpin'; } }
    if (j < 1e8) { const a = this.halt(c, j); if (a < acc) { acc = a; c.why = 'junction'; } }
    if (this.stray.length) { const a = this.strays(c); if (a < acc) { acc = a; c.why = 'stray'; } }
    if (this.others.length) { const a = this.watch(c); if (a < acc) { acc = a; c.why ||= 'you'; } }
    if (c.pass) this.passing(c);
    if (c.evade && !(c.pass?.beside && c.pass.stopped)) c.dT = c.evade;
    else if (c.pass) c.dT = c.pass.d;
    else if (c.state === PULLED) c.dT = P[0].right + SHOULDER * 1.3 - c.wide / 2;
    else {
      const k = P[0].k[clamp(Math.round((c.s + 6) / P[0].step), 0, P[0].n - 1)], cut = clamp(k * 22, -0.28, 0.28), room = Math.max(0, P[0].laneW / 2 - c.wide / 2 - 0.12);
      c.dT = P[0].link ? 0 : clamp((c.K.dual ? Math.max(0.1, room * 0.8) : c.bias) + cut + (P[0].hold > 1 && P[0].len - c.s < 34 || P[0].back?.hold > 1 && c.s < 16 ? 0.4 : 0), -room * 0.6, Math.max(0.05, Math.min(room + 0.2, P[0].right - c.wide / 2 - 0.05)));
    }
    if (c.pass && !c.pass.beside && c.pass.stopped) acc = Math.min(acc, (6 - c.v) * 0.8);
    if (c.v < 0.5) c.still += this.dt; else { c.still = 0; if (c.v > 2) c.blocked = Math.max(0, c.blocked - this.dt); }
    c.a = clamp(acc, -c.K.stop * (1 - 0.25 * this.wet), c.K.acc);
    c.brakeLamp = c.a < -0.55 || c.v < 0.15 && c.state !== HOME;
    const l = P[0].link ? P[0] : P[1];
    let turn = 0;
    if (l?.link && l.node.busy && !l.node.corner && l.turn && (P[0].link || P[0].len - c.s < 14 + c.v * 3.2)) turn = l.turn;
    if (c.pass && !c.pass.stopped) turn = c.pass.t < 2.2 ? -1 : c.pass.done ? 1 : 0;
    c.blink = turn;
    c.high = false;
    if (this.dark > 0.5 && !P[0].town && c.v > 9) c.high = this.oncoming(c, 260) > 250 && !(lead && c.leadGap < 90) && !this.others.some(w => (w.x - c.x) ** 2 + (w.z - c.z) ** 2 < 230 * 230 && (w.x - c.x) * c.hx + (w.z - c.z) * c.hz > 0);
    if (c.flash > 0) c.flash -= this.dt;
  }

  beside(c, not) {
    for (const list of [this.others, c.plan[0].cars]) for (const w of list) {
      if (w === c || w === not) continue;
      const dx = w.x - c.x, dz = w.z - c.z, along = dx * c.hx + dz * c.hz, side = -dx * c.hz + dz * c.hx, half = w.half ?? w.long / 2;
      if (side > 0.8 && side < 5 && w.hx * c.hx + w.hz * c.hz > 0.5 && along > -(c.half + half + 3) && along < c.half + half + 2) return w;
    }
    return null;
  }

  passing(c) {
    const P = c.pass, o = P.ob;
    P.t += this.dt;
    let along = 0, halfL = 2.4, va = 0, lat = 0;
    if (o.plan) {
      if (o.removed) { c.pass = null; return; }
      const w = this._w ||= {}; w.x = o.x; w.z = o.z; w.hx = o.hx; w.hz = o.hz; w.vx = o.hx * o.v; w.vz = o.hz * o.v; w.long = o.K.len; w.wide = o.wide;
      const n = this.along(c, w);
      if (!n) { if (Math.hypot(o.x - c.x, o.z - c.z) > c.half + (o.half ?? o.long / 2) + 3) c.pass = null; return; }
      ({ along, halfL, va, lat } = n);
    } else {
      const n = this.along(c, o);
      if (!n) { if (Math.hypot(o.x - c.x, o.z - c.z) > c.half + (o.half ?? o.long / 2) + 3) c.pass = null; return; }
      ({ along, halfL, va, lat } = n);
    }
    P.beside = Math.abs(c.d - lat) > (c.wide + (o.wide ?? 1.9)) / 2 + 0.12;
    if (along < -(c.half + halfL + (P.stopped ? 1.2 : 5 + 0.3 * c.v))) {
      const next = this.beside(c, o);
      if (next) { P.ob = next; P.t = 0; P.beside = true; return; }
      c.pass = null; c.tail = 0; c.blocked = 0; return;
    }
    P.done = along < 0;
    if (P.stopped && va > 2.5 && !P.beside) { c.pass = null; return; }
    if (P.crosses && along > 0) {
      const on = this.oncoming(c, 260), t = (along + c.half + halfL + 6) / Math.max(1.5, c.v - va);
      if (!P.stopped && on < c.v * t + 22 * t * 0.6 && along > c.half + halfL + 0.8) { c.pass = null; c.tail = -4; return; }
      if (P.stopped && !P.beside && on < 28) c.pass = null;
    }
    if (P.t > 40 && Math.abs(along) > c.half + halfL + 0.5) c.pass = null;
  }

  place(c) {
    const path = c.plan[0], b = c.K.base / 2;
    this.spot(c, b, p); this.spot(c, -b, q);
    const dx = p.x - q.x, dz = p.z - q.z, l = Math.hypot(dx, dz) || 1;
    c.hx = dx / l; c.hz = dz / l;
    c.x = (p.x + q.x) / 2; c.z = (p.z + q.z) / 2; c.y = (p.y + q.y) / 2;
    c.grade = (p.y - q.y) / l;
    c.k = path.k[clamp(Math.round(c.s / path.step), 0, path.n - 1)];
    c.deck = path.onDeck(c.s);
  }

  spot(c, off, out) {
    const P = c.plan;
    let s = c.s + off, path = P[0];
    if (s < 0 && c.was) { s += c.was.len; path = c.was; }
    else for (let i = 0; s > P[i].len && i + 1 < P.length; ) { s -= P[i].len; path = P[++i]; }
    path.at(s, out);
    const d = c.d + (off && c.v > 0.5 ? clamp(c.dv / Math.max(c.v, 2.2), -0.25, 0.25) * off : 0);
    out.x -= out.hz * d; out.z += out.hx * d;
    return out;
  }

  move(c, dt) {
    c.age += dt; c.hornIn -= dt;
    if (c.mode === RAIL) {
      const was = c.v;
      c.v = Math.max(0, c.v + c.a * dt);
      if (c.state === WRECK) c.v = Math.max(0, was - 6 * dt);
      const most = Math.min(c.evade ? 2.8 : 1.9, 0.08 + (c.evade || c.pass?.stopped ? 0.42 : 0.22) * c.v), acc = c.evade || c.pass?.stopped ? clamp((c.dT - c.d) * 6 - c.dv * 4, -5, 5) : clamp((c.dT - c.d) * 2.2 - c.dv * 2.6, -2.2, 2.2);
      c.dv = clamp(c.dv + acc * dt, -most, most);
      c.d += c.dv * dt;
      c.s += c.v * dt;
      c.spin += c.v * dt / c.K.R;
    }
    this.advance(c);
    if (c.mode === RAIL && !c.removed) {
      this.place(c);
      const want = clamp(Math.atan(c.K.base * c.k) + clamp(c.dv / Math.max(3, c.v), -0.2, 0.2), -0.6, 0.6);
      c.steer += (want - c.steer) * Math.min(1, dt * 7);
    }
    if (c.claim && !(c.claim === c.plan[0] || c.plan.includes(c.claim)) && c.s - c.half > 0.5) this.unclaim(c);
  }

  advance(c) {
    const P = c.plan;
    while (c.s > P[0].len) {
      if (P.length < 2) {
        if (P[0].to.exit || !P[0].next?.length) { if (P[0].to.exit) this.remove(c); else c.s = P[0].len; return; }
        this.extend(c);
        if (P.length < 2) { this.remove(c); return; }
      }
      const old = P.shift();
      this.leave(c, old);
      c.was = old;
      c.s -= old.len;
      if (old.link || P[0].link) c.halted = false;
      this.enter(c, P[0]);
      if (P[0].link && c.claim !== P[0] && P[0].node.busy) { this.unclaim(c); this.claim(c, P[0]); }
    }
    const L = P[0].cars;
    let i = L.indexOf(c);
    while (i > 0 && L[i - 1].s > c.s) { L[i] = L[i - 1]; L[--i] = c; }
    while (i < L.length - 1 && L[i + 1].s < c.s) { L[i] = L[i + 1]; L[++i] = c; }
  }

  refit() {
    for (const c of [...this.cars]) {
      const P = c.plan;
      if (!P.some(x => x.gone)) continue;
      this.unclaim(c);
      const lane = P[0].link ? null : P[0].gone ? P[0].became : P[0];
      if (lane && !lane.gone) { const n = lane.nearest(c.x, c.z); if (lane !== P[0]) { this.leave(c, P[0]); c.s = n.s; } c.plan = [lane]; c.was = null; if (!lane.cars.includes(c)) this.enter(c, lane); this.extend(c); continue; }
      const at = this.graph.locate(c.x, c.z, c.hx, c.hz, 14);
      if (!at || at.along < 0.3) { this.remove(c); continue; }
      this.leave(c, P[0]);
      c.plan = [at.lane]; c.s = at.s; c.was = null; c.d = at.side; this.enter(c, at.lane); this.extend(c);
    }
    this.graph.gone.length = 0;
  }

  nearby() {
    const E = this.eye, at = this.lanesAt;
    if (this.lanes && Math.hypot(E.x - at.x, E.z - at.z) < 90 && at.v === this.graph.version && at.r === this.reach) return this.lanes;
    this.lanes = [];
    const R = this.reach;
    for (const l of this.graph.near(E.x, E.z, R)) {
      const D = DENSITY[l.rank] / 1000;
      if (!D) continue;
      for (let s = 0; s < l.len; s += 48) {
        const i = clamp(Math.round((s + 24) / l.step), 0, l.n - 1), r = Math.hypot(l.xs[i] - E.x, l.zs[i] - E.z);
        if (r < R) this.lanes.push({ l, s, len: Math.min(48, l.len - s), r, x: l.xs[i], y: l.ys[i], z: l.zs[i], w: D * Math.min(48, l.len - s) * (l.i ? 0.3 : 1) });
      }
    }
    this.lanes.sort((a, b) => a.r - b.r);
    Object.assign(at, { x: E.x, z: E.z, v: this.graph.version, r: R });
    return this.lanes;
  }

  target() {
    const share = this.amount * hourShare(this.hour), list = this.nearby();
    let sum = 0, r = this.reach;
    for (const b of list) { sum += b.w * share; if (sum > this.most) { r = Math.max(260, b.r); sum = this.most; break; } }
    return { n: sum, r, share };
  }

  free(lane, s, half, start) {
    for (const o of lane.cars) if (Math.abs(o.s - s) < half + o.half + (start ? 9 : 14) + (o.s < s ? o.v * 1.1 : 0)) return false;
    return s > half + 6 && s < lane.len - half - (lane.to.busy ? 24 : 4);
  }

  fill(dt, start = false) {
    const { n, r } = this.now = this.target(), list = this.lanes, E = this.eye;
    this.goal = n; this.goalR = r;
    if (!start) {
      this.fillIn -= dt;
      if (this.fillIn > 0) return;
      this.fillIn = 0.2;
      for (const c of [...this.cars]) {
        const d = Math.hypot(c.x - E.x, c.z - E.z), out = d > Math.max(r, 300) * 1.12 + 40;
        c.idle = out || (c.state === HOME || c.state === WRECK) && d > 170 ? (c.idle || 0) + 0.2 : 0;
        if (d > this.reach * 1.25 || c.idle > (out ? 0.8 : 25) && !this.seen?.(c.x, c.y + 1, c.z, d)) this.remove(c);
      }
    }
    const pool = list.filter(b => b.r <= r && (start ? b.r > 45 : b.r > 130)), { share } = this.now;
    if (!start) {
      if (this.cars.length >= Math.floor(n)) return;
      const due = new Map();
      for (const b of pool) due.set(b.l, (due.get(b.l) || 0) + b.w * share);
      for (const [l, x] of due) due.set(l, Math.max(0.02, (x + 0.15 - l.cars.length) / x));
      for (const b of pool) b.due = due.get(b.l);
    }
    for (let k = 0, tries = start ? 900 : 5; k < tries && this.cars.length < Math.floor(n); k++) {
      const b = this.pick(pool, x => (start ? x.w : x.w * x.due * (x.r > 0.6 * r ? 2 : 1)));
      if (!b) return;
      const s = b.s + this.rnd() * b.len;
      if (!start && this.seen?.(b.x, b.y + 1, b.z, b.r)) continue;
      const lane = b.l;
      if (!this.free(lane, s, 3, start)) continue;
      const c = this.make(lane, s);
      if (c && !this.free2(c)) this.remove(c);
    }
  }

  free2(c) {
    for (const o of this.cars) if (o !== c && (o.x - c.x) ** 2 + (o.z - c.z) ** 2 < (o.half + c.half + 3) ** 2 && Math.abs((o.x - c.x) * -c.hz + (o.z - c.z) * c.hx) < 2.2) return false;
    for (const w of this.others) if ((w.x - c.x) ** 2 + (w.z - c.z) ** 2 < 30 * 30) return false;
    return true;
  }

  reset() { this.clear(); this.lanes = null; this.fill(0, true); }

  step(dt) {
    this.time += dt; this.beat++;
    if (this.graph.gone.length) this.refit();
    for (const w of this.others) {
      const at = this.graph.locate(w.x, w.z, w.vx || w.hx, w.vz || w.hz, 5);
      w.still = Math.hypot(w.vx, w.vz) < 0.4;
      w.lane = at && (w.still || at.along > 0) ? at.lane : null;
    }
    const every = 4;
    this.dt = dt * every;
    this.stray = this.cars.filter(c => c.state !== DRIVE || c.pass || Math.abs(c.d) > 1 || c.mode === BODY && c.loose);
    for (const c of [...this.cars]) {
      if (c.removed) continue;
      if ((this.beat + c.phase) % every === 0 || c.urgent) { c.urgent = false; this.decide(c); }
      this.move(c, dt);
    }
    this.fill(dt);
  }
}
