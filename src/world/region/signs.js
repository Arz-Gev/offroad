import { mat, SKIN } from './mesher.js';

const SIZE = 1024, FACE = 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const PLACES = { T2: 'Aldern', P2: 'Orsa pass', S4: 'Lake Mirna', N4: 'Lake Tavan', D1: 'Selva dam', G3: 'Gran alp', O2: 'Orel', V1: 'Tur', N3: 'Brenn', S3: 'Sellin', H2: 'Sorn', V3: 'Orlet', G0: 'Farnau', W: 'Mirna west', E: 'Karsdal', N: 'Tavan north' };
export const VILLAGES = [['Tur', -1905, -1580, 210], ['Orlet', -1690, -2830, 150], ['Brenn', 1560, -2790, 240], ['Sellin', -1224, 600, 170], ['Mirna', -2790, 830, 170], ['Farnau', 2560, 590, 160], ['Sorn', -1560, 2620, 150], ['Aldern', 155, 60, 520]];

export class SignAtlas {
  constructor() {
    this.sheets = []; this.at = new Map(); this.x = this.y = this.row = 0;
    this.sheet();
    this.sheet();
    this.k = 0;
  }
  sheet() {
    const c = typeof document === 'undefined' ? null : document.createElement('canvas');
    if (c) { c.width = c.height = SIZE; const g = c.getContext('2d'); g.fillStyle = '#8b8d8c'; g.fillRect(0, 0, SIZE, SIZE); this.sheets.push({ c, g }); } else this.sheets.push(null);
  }
  put(key, w, h, draw) {
    if (this.at.has(key)) return this.at.get(key);
    if (this.x + w > SIZE) { this.x = 0; this.y += this.row; this.row = 0; }
    if (this.y + h > SIZE) { if (this.k === 1) return this.at.values().next().value; this.k = 1; this.x = this.y = this.row = 0; }
    const s = this.sheets[this.k], r = { layer: SKIN.signs + this.k, uv: [(this.x + 1) / SIZE, 1 - (this.y + h - 1) / SIZE, (this.x + w - 1) / SIZE, 1 - (this.y + 1) / SIZE] };
    if (s) { s.g.save(); s.g.translate(this.x, this.y); s.g.beginPath(); s.g.rect(0, 0, w, h); s.g.clip(); draw(s.g, w, h); s.g.restore(); }
    this.x += w; this.row = Math.max(this.row, h);
    this.at.set(key, r);
    return r;
  }
}

const text = (g, s, x, y, px, max, align = 'left', weight = 700) => { g.font = `${weight} ${px}px ${FACE}`; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y, max); };
const frame = (g, w, h, bg, fg, r = 10, b = 5) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = fg; g.lineWidth = b; g.beginPath(); g.roundRect(b, b, w - 2 * b, h - 2 * b, r); g.stroke(); g.fillStyle = fg; };
const arrow = (g, x, y, way, s) => {
  g.save(); g.translate(x, y); g.rotate(way === 'left' ? -Math.PI / 2 : way === 'right' ? Math.PI / 2 : 0);
  g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.72, -s * 0.15); g.lineTo(s * 0.24, -s * 0.15); g.lineTo(s * 0.24, s); g.lineTo(-s * 0.24, s); g.lineTo(-s * 0.24, -s * 0.15); g.lineTo(-s * 0.72, -s * 0.15); g.fill(); g.restore();
};

function routes(net) {
  const out = {};
  for (const id of Object.keys(PLACES)) {
    if (!net.node(id)) continue;
    const D = new Map([[id, 0]]), open = [[0, id]];
    while (open.length) {
      open.sort((a, b) => a[0] - b[0]);
      const [d, n] = open.shift();
      if (d > D.get(n)) continue;
      for (const a of net.node(n).arms) { const r = net.road(a.road), o = a.end ? r.from : r.to, slow = r.surface === 'asphalt' ? 1 : r.class === 'track' ? 3 : 1.6, v = d + r.len * slow; if (v < (D.get(o) ?? 1e9)) { D.set(o, v); open.push([v, o]); } }
    }
    out[id] = D;
  }
  return out;
}

export function planSigns(net, places) {
  const atlas = new SignAtlas(), list = [], far = routes(net), town = r => !!places.walks[r.id];
  const clear = (r, x, z) => !net.near(x, z, 9).some(q => q.d < q.road.half + (q.road === r ? 0.1 : 0.9));
  const post = (r, dir, from, face, w, h, y, out = 1.1, two = false) => {
    const o = dir * (r.half + out + w / 2);
    for (let u = from; u > Math.max(0, from - 24); u -= 2) {
      const f = net.laneAt(r, dir, 0, u, {}), c = net.at(r, dir > 0 ? u : r.len - u, {}), x = c.x - c.tz * o, z = c.z + c.tx * o;
      if (!clear(r, x, z)) continue;
      list.push({ x, z, y: c.y, yaw: f.yaw, face, w, h, up: y, two });
      return;
    }
  };
  const limit = v => atlas.put(`v${v}`, 96, 96, (g, w) => { g.fillStyle = '#f4f3ee'; g.fillRect(0, 0, w, w); g.fillStyle = '#c3161c'; g.beginPath(); g.arc(48, 48, 48, 0, 7); g.fill(); g.fillStyle = '#f6f5f1'; g.beginPath(); g.arc(48, 48, 36, 0, 7); g.fill(); g.fillStyle = '#111'; text(g, String(v), 48, 51, 46, 66, 'center'); });
  const give = atlas.put('give', 96, 96, (g, w) => { g.fillStyle = '#f4f3ee'; g.fillRect(0, 0, w, w); g.fillStyle = '#c3161c'; g.beginPath(); g.moveTo(1, 6); g.lineTo(95, 6); g.lineTo(48, 90); g.fill(); g.fillStyle = '#f6f5f1'; g.beginPath(); g.moveTo(19, 17); g.lineTo(77, 17); g.lineTo(48, 69); g.fill(); });
  const chevron = s => atlas.put(`c${s}`, 96, 96, (g, w) => { g.fillStyle = '#c3161c'; g.fillRect(0, 0, w, w); g.fillStyle = '#f6f5f1'; g.beginPath(); const X = x => (s > 0 ? x : 96 - x); for (const [x, y] of [[18, 8], [46, 8], [82, 48], [46, 88], [18, 88], [54, 48]]) g.lineTo(X(x), y); g.fill(); });
  const bend = s => atlas.put(`b${s}`, 96, 96, (g, w) => { g.fillStyle = '#f4f3ee'; g.fillRect(0, 0, w, w); g.fillStyle = '#c3161c'; g.beginPath(); g.moveTo(48, 6); g.lineTo(95, 88); g.lineTo(1, 88); g.fill(); g.fillStyle = '#f6f5f1'; g.beginPath(); g.moveTo(48, 26); g.lineTo(78, 78); g.lineTo(18, 78); g.fill(); g.strokeStyle = '#111'; g.lineWidth = 7; g.beginPath(); g.moveTo(48 - 7 * s, 74); g.quadraticCurveTo(48 - 7 * s, 56, 48 + 9 * s, 46); g.stroke(); });
  const name = s => atlas.put(`n${s}`, 256, 84, (g, w, h) => { frame(g, w, h, '#f2f1ec', '#15161a', 8, 5); text(g, s, w / 2, h / 2 + 2, 42, w - 30, 'center'); });
  const left = s => atlas.put(`x${s}`, 256, 84, (g, w, h) => { frame(g, w, h, '#f2f1ec', '#15161a', 8, 5); text(g, s, w / 2, h / 2 + 2, 42, w - 30, 'center'); g.strokeStyle = '#c3161c'; g.lineWidth = 7; g.beginPath(); g.moveTo(8, h - 8); g.lineTo(w - 8, 8); g.stroke(); });

  for (const n of net.nodes) for (const a of n.arms) {
    if (n.arms.length < 3) continue;
    const r = net.road(a.road), dir = a.end ? 1 : -1;
    if (a.yield && r.class !== 'track') post(r, dir, Math.max(2, r.len - a.stop + 0.5), give, 0.8, 0.8, 1.9, town(r) ? 0.4 : 0.9);
    if (!['main', 'side'].includes(r.class) || r.len < 150 || town(r)) continue;
    const rows = [];
    for (const e of net.exits(r, dir)) {
      if (e.road.class === 'street') continue;
      const next = e.dir > 0 ? e.road.to : e.road.from, best = Object.entries(far).map(([id, D]) => [id, D.get(next) + e.road.len, D.get(n.id)]).filter(([id, v, here]) => id !== n.id && Math.abs(v - here) < e.road.len * 2.1 && v <= here + 1).sort((p, q) => p[1] - q[1]);
      const pick = best.slice(0, 1).concat(best.filter(b => b[0] === 'T2' || b[0] === 'P2').slice(0, 1)).filter((b, i, l) => l.findIndex(q => q[0] === b[0]) === i);
      for (const [id] of pick) rows.push([e.way, PLACES[id], Math.max(1, Math.round(Math.hypot(net.node(id).x - n.x, net.node(id).z - n.z) * 1.25 / 1000))]);
    }
    if (!rows.length) continue;
    rows.length = Math.min(3, rows.length);
    const face = atlas.put(`d${r.id}${dir}`, 256, 24 + rows.length * 46, (g, w, h) => { frame(g, w, h, '#12498c', '#f5f5f2', 9, 4); rows.forEach(([way, s, km], i) => { const y = 35 + i * 46; arrow(g, way === 'right' ? w - 30 : 30, y, way, 15); text(g, s, way === 'right' ? 18 : 58, y + 1, 29, 142, 'left', 600); text(g, String(km), way === 'right' ? w - 58 : w - 20, y + 1, 29, 40, 'right', 600); }); });
    post(r, dir, r.len - Math.min(75, r.len * 0.4), face, 2.3, 2.3 * (24 + rows.length * 46) / 256, 1.35, 1.2, true);
  }
  for (const r of net.roads) {
    if (r.class === 'track' || r.class === 'street') continue;
    for (const [nm, vx, vz, R] of VILLAGES) {
      let was = Math.hypot(r.xs[0] - vx, r.zs[0] - vz) < R;
      for (let k = 1; k < r.n; k++) {
        const now = Math.hypot(r.xs[k] - vx, r.zs[k] - vz) < R;
        if (now === was) continue;
        const dir = now ? 1 : -1, s = k * r.step;
        post(r, dir, dir > 0 ? s : r.len - s, name(nm), 1.7, 0.56, 1.75, 1.0, true); post(r, -dir, dir > 0 ? r.len - s : s, left(nm), 1.7, 0.56, 1.75, 1.0, true);
        if (r.surface === 'asphalt') post(r, dir, (dir > 0 ? s : r.len - s) + 14, limit(50), 0.7, 0.7, 1.9, 1);
        was = now;
      }
    }
    if (r.surface !== 'asphalt' || town(r)) continue;
    const p = {};
    for (let s = 20; s < r.len - 20; s += 4) {
      net.at(r, s, p);
      if (Math.abs(p.bend) < 1 / 48) continue;
      let e = s, tight = 0;
      while (e < r.len - 20) { net.at(r, e, p); if (Math.abs(p.bend) < 1 / 70) break; tight = Math.abs(p.bend) > Math.abs(tight) ? p.bend : tight; e += 4; }
      const sg = Math.sign(tight), n = Math.max(2, Math.min(7, Math.round((e - s) / 9)));
      if (Math.abs(tight) > 1 / 42) for (let i = 0; i < n; i++) for (const dir of [1, -1]) {
        const c = net.at(r, s + (e - s) * (i + 0.5) / n, {}), o = -sg * (r.half + 1.5), face = Math.atan2(-c.tx * dir, -c.tz * dir) - sg * dir * 0.35;
        if (clear(r, c.x - c.tz * o, c.z + c.tx * o)) list.push({ x: c.x - c.tz * o, z: c.z + c.tx * o, y: c.y, yaw: face, face: chevron(sg * dir), w: 0.55, h: 0.55, up: 0.75 });
      }
      if (s > 70) post(r, 1, s - 55, bend(sg), 0.8, 0.8, 1.8); if (e < r.len - 70) post(r, -1, r.len - e - 55, bend(-sg), 0.8, 0.8, 1.8);
      s = e + 30;
    }
  }
  return { atlas, list };
}

export function drawSign(M, q, x, z) {
  const pole = mat('plain', [0.34, 0.35, 0.36], 1, 0.55), s = Math.sin(q.yaw), c = Math.cos(q.yaw), P = (u, y, o = 0) => [x + u * c + o * s, q.y + y, z - u * s + o * c], w = q.w / 2;
  for (const u of q.two ? [-w * 0.75, w * 0.75] : [0]) M.beam(P(u, -0.6), P(u, q.up + q.h * (q.two ? 0.95 : 0.9)), 0.032, pole, 6);
  M.quad(P(-w, q.up, 0.045), P(w, q.up, 0.045), P(w, q.up + q.h, 0.045), P(-w, q.up + q.h, 0.045), { skin: q.face.layer, tint: [1, 1, 1], ao: 1, gloss: 0.4 }, q.face.uv);
  M.quad(P(w, q.up, 0.035), P(-w, q.up, 0.035), P(-w, q.up + q.h, 0.035), P(w, q.up + q.h, 0.035), { ...pole, ao: 0.8 });
}
