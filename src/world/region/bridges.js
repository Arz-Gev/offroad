import { mat } from './mesher.js';

const stoneTint = [0.66, 0.65, 0.62], ringTint = [0.86, 0.83, 0.76];
export const crownAt = (r, off) => 0.05 * (1 - Math.min(1, Math.abs(off) / r.half * 2.85 / 3) ** 2);

function frames(net, r, s0, s1, step) {
  const n = Math.max(2, Math.ceil((s1 - s0) / step)), out = [];
  for (let k = 0; k <= n; k++) { const s = s0 + (s1 - s0) * k / n, q = net.at(r, s, {}); out.push({ s, x: q.x, y: q.y, z: q.z, tx: q.tx, tz: q.tz, nx: -q.tz, nz: q.tx }); }
  return out;
}

export function bridgeKind(r, b) {
  if (b.kind === 'viaduct' || r.name === 'Bridge street') return 'stone';
  if (r.surface !== 'asphalt') return 'timber';
  return b.kind === 'river' ? 'girder' : 'slab';
}

export function buildBridge(net, r, b, M, solids, groundAt) {
  const kind = bridgeKind(r, b), F = frames(net, r, b.s0 - 0.8, b.s1 + 0.8, 1.6), n = F.length, len = b.s1 - b.s0, mid = F[n >> 1];
  const o = { x: mid.x, y: 0, z: mid.z };
  M.at(0, 0, 0);
  const P = (f, off, y) => [f.x + f.nx * off - o.x, y, f.z + f.nz * off - o.z];
  const strip = (off0, y0, off1, y1, m, uv = null) => { for (let k = 0; k < n - 1; k++) { const a = F[k], c = F[k + 1], w = Math.hypot(off1 - off0, y1 - y0); M.quad(P(a, off0, a.y + y0), P(c, off0, c.y + y0), P(c, off1, c.y + y1), P(a, off1, a.y + y1), m, uv ? uv(a.s, c.s, w) : [a.s, 0, c.s, w]); } };
  const half = r.half + (kind === 'timber' ? 0.35 : 0.45), wallW = kind === 'stone' ? 0.42 : kind === 'timber' ? 0.16 : 0.3, out = half + wallW, deep = kind === 'stone' ? 0.7 : kind === 'timber' ? 0.34 : kind === 'girder' ? 0.38 : 0.5;
  const road = kind === 'timber' ? mat('board', [1.5, 1.4, 1.25]) : r.surface === 'asphalt' ? mat('tar', [1, 1, 1]) : mat('board'), conc = mat('concrete', [1.05, 1.05, 1.03]), rock = mat('stone', stoneTint), wood = mat('board', [1.25, 1.12, 0.95]), steel = mat('sheet', [0.32, 0.34, 0.35], 1, 0.5);
  const xs = [-half, -half * 0.5, 0, half * 0.5, half], top = off => (kind === 'timber' ? 0.02 : crownAt(r, off) + 0.004);
  for (let j = 0; j < 4; j++) for (let k = 0; k < n - 1; k++) {
    const a = F[k], c = F[k + 1], p = xs[j], q = xs[j + 1];
    M.quad(P(a, p, a.y + top(p)), P(a, q, a.y + top(q)), P(c, q, c.y + top(q)), P(c, p, c.y + top(p)), road, [p, a.s, q, c.s]);
  }
  for (let k = 0; k < n - 1; k++) {
    const a = F[k], c = F[k + 1], pts = [];
    for (const [f, e] of [[a, -out], [a, out], [c, out], [c, -out]]) for (const y of [0.025, -deep]) pts.push(f.x + f.nx * e, f.y + y, f.z + f.nz * e);
    solids.push({ x: (a.x + c.x) / 2, z: (a.z + c.z) / 2, pts: Float32Array.from(pts), surface: kind === 'timber' ? 'wood' : r.surface === 'asphalt' ? 'asphalt' : 'gravel' });
    const h = kind === 'timber' ? 1.0 : kind === 'stone' ? 0.95 : 0.8;
    for (const sd of [-1, 1]) {
      const q = [];
      for (const [f, e] of [[a, half], [a, out], [c, out], [c, half]]) for (const y of [0, h]) q.push(f.x + f.nx * e * sd, f.y + y, f.z + f.nz * e * sd);
      solids.push({ x: (a.x + c.x) / 2, z: (a.z + c.z) / 2, pts: Float32Array.from(q), surface: kind === 'timber' ? 'wood' : 'concrete' });
    }
  }
  const low = Math.min(...F.map(f => groundAt(f.x, f.z))) - 1.5;
  for (const sd of [-1, 1]) {
    const face = (e0, y0, e1, y1, m) => (sd > 0 ? strip(e0, y0, e1, y1, m) : strip(-e1, y1, -e0, y0, m));
    if (kind === 'stone') {
      face(half, 0.95, half, 0, rock); face(out + 0.05, 1.06, half - 0.05, 1.06, mat('concrete', [0.95, 0.93, 0.88])); face(out + 0.05, 0.95, out + 0.05, 1.06, conc); face(half - 0.05, 1.06, half - 0.05, 0.95, conc);
    } else if (kind === 'timber') {
      face(out, -deep, out, 0.12, wood); face(out, 0.12, half, 0.12, wood); face(half, 0.12, half, 0, wood);
      for (let k = 0; k < n; k++) { const f = F[k], c = P(f, sd * (half + wallW / 2), f.y - 0.25); M.box(c[0], c[1], c[2], 0.16, 1.3, 0.16, wood, { yaw: Math.atan2(f.tx, f.tz), skip: 'u' }); }
      for (const y of [0.55, 0.98]) for (let k = 0; k < n - 1; k++) { const a = P(F[k], sd * (half + 0.02), F[k].y + y), c = P(F[k + 1], sd * (half + 0.02), F[k + 1].y + y); M.beam(a, c, 0.075, wood, 5); }
    } else {
      face(half, 0.28, half, 0, conc); face(out, 0.28, half, 0.28, conc); face(out, -deep, out, 0.28, conc);
      for (let k = 0; k < n; k++) { const f = F[k], c = P(f, sd * (half + wallW / 2), f.y + 0.28); M.box(c[0], c[1], c[2], 0.09, 0.78, 0.06, steel, { yaw: Math.atan2(f.tx, f.tz), skip: 'u' }); }
      for (const [y, rr] of [[1.06, 0.045], [0.82, 0.025], [0.6, 0.025]]) for (let k = 0; k < n - 1; k++) M.beam(P(F[k], sd * (half + wallW / 2), F[k].y + y), P(F[k + 1], sd * (half + wallW / 2), F[k + 1].y + y), rr, steel, 6);
    }
  }
  const body = kind === 'stone' ? rock : conc, abut = f => { const y = Math.min(f.y - 0.1, groundAt(f.x, f.z)); return Math.min(low, y - 2.5); };
  if (kind === 'stone') {
    const span = len > 60 ? 13 : 12.5, cells = Math.max(1, Math.round(len / span)), pier = len > 60 ? 2.2 : 2.4, w = len / cells, G = frames(net, r, b.s0 - 0.8, b.s1 + 0.8, 0.55), rise = len > 60 ? (w - pier) / 2 : Math.min((w - pier) / 2, 3.1);
    const soffit = (s, y) => {
      const u = s - b.s0, c = Math.floor(u / w), x = u - (c + 0.5) * w, h = (w - pier) / 2;
      if (u <= 0 || u >= len || Math.abs(x) >= h) return -1e9;
      const R = (h * h + rise * rise) / (2 * rise);
      return y - deep - rise + Math.sqrt(Math.max(0, R * R - x * x)) - (R - rise);
    };
    for (let k = 0; k < G.length - 1; k++) {
      const a = G[k], c = G[k + 1], bot = f => Math.max(soffit(f.s, f.y), Math.min(low, groundAt(f.x, f.z) - 1)), ya = bot(a), yc = bot(c), sm = (a.s + c.s) / 2, open = soffit(sm, (a.y + c.y) / 2) > -1e8;
      const y0 = open && ya < -1e8 ? yc : ya, y1 = open && yc < -1e8 ? ya : yc;
      M.quad(P(a, out, y0), P(c, out, y1), P(c, out, c.y + 0.95), P(a, out, a.y + 0.95), rock, [a.s, y0 - a.y, c.s, 0.95, y1 - c.y]);
      M.quad(P(c, -out, y1), P(a, -out, y0), P(a, -out, a.y + 0.95), P(c, -out, c.y + 0.95), rock, [-c.s, y1 - c.y, -a.s, 0.95, y0 - a.y]);
      if (open) {
        M.quad(P(a, -out, y0), P(c, -out, y1), P(c, out, y1), P(a, out, y0), mat('stone', stoneTint, 0.55), [a.s, 0, c.s, out * 2]);
        const t = ringTint.map(v => v * (0.82 + 0.36 * ((k * 7919 % 13) / 13))), m = mat('concrete', t), e = out + 0.07, g = 0.42;
        M.quad(P(a, e, y0), P(c, e, y1), P(c, e, y1 + g), P(a, e, y0 + g), m); M.quad(P(c, -e, y1), P(a, -e, y0), P(a, -e, y0 + g), P(c, -e, y1 + g), m);
        M.quad(P(a, e, y0 + g), P(c, e, y1 + g), P(c, out, y1 + g), P(a, out, y0 + g), m); M.quad(P(c, -e, y1 + g), P(a, -e, y0 + g), P(a, -out, y0 + g), P(c, -out, y1 + g), m);
      }
    }
    for (let c = 0; c <= cells; c++) {
      const s = Math.max(b.s0 - 0.6, Math.min(b.s1 + 0.6, b.s0 + c * w)), f = net.at(r, s, {}), foot = Math.min(low, groundAt(f.x, f.z) - 1.5), hy = f.y - deep - rise + 0.5, yaw = Math.atan2(f.tx, f.tz);
      if (hy <= foot) continue;
      M.box(f.x - o.x, foot, f.z - o.z, out * 2 + 0.02, hy - foot, pier, rock, { yaw, skip: 'tu' });
      if (c > 0 && c < cells) {
        M.box(f.x - o.x, foot, f.z - o.z, out * 2 + 1.6, Math.min(hy - foot, groundAt(f.x, f.z) - foot + 2.6), pier * 0.8, rock, { yaw, skip: 'u' });
        solids.push({ x: f.x, z: f.z, box: [out + 0.6, (hy - foot) / 2, pier / 2], y: (hy + foot) / 2, yaw, surface: 'rock' });
      }
    }
  } else {
    strip(-out, -deep, out, -deep, mat(kind === 'timber' ? 'board' : 'concrete', [0.8, 0.8, 0.78], 0.45));
    const beams = kind === 'girder' ? [-half * 0.7, 0, half * 0.7] : kind === 'timber' ? [-half * 0.75, -half * 0.25, half * 0.25, half * 0.75] : [], gh = kind === 'girder' ? 1.05 : 0.3, gm = kind === 'girder' ? mat('sheet', [0.13, 0.17, 0.15], 0.8, 0.35) : wood;
    for (const e of beams) { strip(e + 0.18, -deep - gh, e + 0.18, -deep, gm); strip(e - 0.18, -deep, e - 0.18, -deep - gh, gm); strip(e - 0.2, -deep - gh, e + 0.2, -deep - gh, gm); }
    for (const [f, dir] of [[F[0], 1], [F[n - 1], -1]]) {
      const y0 = abut(f), yaw = Math.atan2(f.tx, f.tz), h = f.y - 0.02 - y0;
      M.box(f.x - f.tx * dir * 0.1 - o.x, y0, f.z - f.tz * dir * 0.1 - o.z, out * 2 + 0.3, h, 1.5, kind === 'slab' ? body : rock, { yaw, skip: 'ut' });
      for (const sd of [-1, 1]) { const g = P(f, sd * (out + 0.75), 0); M.box(g[0] - f.tx * dir * 1.4, y0, g[2] - f.tz * dir * 1.4, 0.45, h - 0.15, 3.6, kind === 'slab' ? body : rock, { yaw: yaw + sd * dir * 0.55, skip: 'u' }); }
    }
    const piers = Math.max(0, Math.round(len / 15) - 1);
    for (let k = 1; k <= piers; k++) {
      const f = net.at(r, b.s0 + len * k / (piers + 1), {}), yaw = Math.atan2(f.tx, f.tz), g = Math.min(groundAt(f.x, f.z) - 2, low), h = f.y - deep - gh - g;
      M.box(f.x - o.x, g, f.z - o.z, half * 1.7, h, 1.1, conc, { yaw, skip: 'u' }); M.box(f.x - o.x, g + h - 0.7, f.z - o.z, out * 1.95, 0.7, 1.4, conc, { yaw, skip: '' });
      solids.push({ x: f.x, z: f.z, box: [half * 0.85, h / 2, 0.55], y: g + h / 2, yaw, surface: 'rock' });
    }
  }
  return o;
}
