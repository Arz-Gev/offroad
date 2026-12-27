import { mat, hex, SKIN } from './mesher.js';
import { body, bays, gable, gableEnds, hipped, steps, look, chimney, pane, wall, DROP } from './houses.js';

const STEEL = mat('sheet', [0.55, 0.56, 0.56], 1, 0.6), WHITE = mat('sheet', [0.95, 0.95, 0.94], 1, 0.5), CONC = mat('concrete', [1.05, 1.05, 1.02]), STONE = mat('stone', [0.95, 0.92, 0.86]), SLAB = mat('slab', [1, 0.98, 0.95]);

function spire(M, x, z, w, y0, y1, roof) {
  const a = w / 2, r = a + 0.35, P = [[-r, r], [r, r], [r, -r], [-r, -r]].map(([p, q]) => [x + p, y0, z + q]), top = [x, y1, z];
  for (let k = 0; k < 4; k++) M.tri(P[k], P[(k + 1) % 4], top, roof);
  M.quad(P[3], P[2], P[1], P[0], { ...roof, ao: 0.4 });
}

function lancet(M, P, u, y, w, h, o) {
  const a = w / 2, seg = 6, m = pane(w, h + a, [0.3, 0.28, 0.25], 0.4);
  M.quad(P(u - a, y), P(u + a, y), P(u + a, y + h), P(u - a, y + h), m, [0, 0, w, h]);
  for (let k = 0; k < seg; k++) { const p = Math.PI * k / seg, q = Math.PI * (k + 1) / seg; M.tri(P(u + Math.cos(p) * a, y + h + Math.sin(p) * a), P(u + Math.cos(q) * a, y + h + Math.sin(q) * a), P(u, y + h), { ...m, skin: SKIN.plain, tint: [0.05, 0.06, 0.07], gloss: 0.9 }); }
}

export const SITES = {
  church(M, b, o) {
    const { w, d } = b, y1 = 7, white = mat('plaster', [0.93, 0.9, 0.83]), tw = 5, th = 17, roof = mat('slate', [0.9, 0.9, 0.95]), z0 = d / 2 - tw;
    o.roof = roof; o.ridge = roof; o.gutter = mat('sheet', [0.3, 0.2, 0.14], 1, 0.4);
    M.at(b.x - Math.sin(b.yaw) * tw / 2, b.y, b.z - Math.cos(b.yaw) * tw / 2, b.yaw);
    const L = d - tw;
    body(M, w, L, -DROP, 0.8, STONE, {}, o); body(M, w, L, 0.8, y1, white, {}, o);
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) lancet(M, (u, y) => [s * (w / 2 + 0.02), y, s > 0 ? -u : u], (k - 1.5) * L / 4.4, 2.2, 1.1, 2.6, o);
    if (o.near) for (const s of [-1, 1]) for (let k = 0; k < 5; k++) M.box(s * (w / 2 + 0.3), -1, (k - 2) * L / 4.4, 0.6, 5.6, 0.7, STONE, { skip: 'u' });
    gableEnds(M, w, L, y1, 6, white, o, 'z'); gable(M, w, L, y1, 6, 0.3, 0.5, o, 'z');
    M.at(b.x + Math.sin(b.yaw) * (d / 2 - tw / 2), b.y, b.z + Math.cos(b.yaw) * (d / 2 - tw / 2), b.yaw);
    body(M, tw, tw, -DROP, 3.4, STONE, { front: [{ kind: 'door', u: tw / 2, w: 1.7, h: 2.9, y: 0.3, tint: [0.16, 0.08, 0.04], deep: 0.4 }] }, { ...o, shut: null });
    body(M, tw, tw, 3.4, th, white, {}, o);
    for (const y of [3.4, 11.8, th]) M.box(0, y - 0.12, 0, tw + 0.35, 0.28, tw + 0.35, mat('concrete', [1.1, 1.06, 0.98]));
    for (let k = 0; k < 4; k++) { const c = Math.cos(k * Math.PI / 2), s = Math.sin(k * Math.PI / 2), P = (u, y) => [u * c + (tw / 2 + 0.03) * s, y, -u * s + (tw / 2 + 0.03) * c]; for (const e of [-0.85, 0.85]) lancet(M, P, e, 12.8, 0.95, 2.1, o); disc(M, P, 0, 10.2, 1.0, mat('plain', [0.85, 0.82, 0.72], 1, 0.2)); hands(M, P, 0, 10.2, 1.0); }
    spire(M, 0, 0, tw, th, th + 11, roof);
    M.beam([0, th + 10.6, 0], [0, th + 13, 0], 0.05, mat('sheet', [0.8, 0.6, 0.2], 1, 0.9), 5); M.beam([-0.5, th + 12.2, 0], [0.5, th + 12.2, 0], 0.05, mat('sheet', [0.8, 0.6, 0.2], 1, 0.9), 5);
    if (o.near) steps(M, 0, tw / 2, 3, 0.35, o);
    return th;
  },
  chapel(M, b, o) {
    const { w, d } = b, white = mat('plaster', [0.93, 0.91, 0.86]), y1 = 3.2;
    o.roof = mat('shingle', [0.75, 0.72, 0.68]); o.ridge = o.roof; o.gutter = null;
    body(M, w, d, -DROP, 0.5, STONE, {}, o); body(M, w, d, 0.5, y1, white, { front: [{ kind: 'door', u: w / 2, w: 1.2, h: 2.2, y: 0.5, tint: [0.2, 0.1, 0.05], deep: 0.25 }] }, { ...o, shut: null });
    for (const s of [-1, 1]) for (const k of [-1, 1]) lancet(M, (u, y) => [s * (w / 2 + 0.02), y, s > 0 ? -u : u], k * d / 4, 1.3, 0.7, 1, o);
    gableEnds(M, w, d, y1, 3.2, white, o, 'z'); gable(M, w, d, y1, 3.2, 0.45, 0.5, o, 'z');
    M.box(0, y1 + 2.7, d / 2 - 1, 1.3, 2, 1.3, white, { skip: 'u' }); spire(M, 0, d / 2 - 1, 1.3, y1 + 4.7, y1 + 7.2, o.roof);
    if (o.near) steps(M, 0, d / 2, 1.6, 0.5, o);
    return y1 + 3;
  },
  hall(M, b, o) {
    const { w, d } = b, m = mat('plaster', [0.86, 0.7, 0.44]), y = [0.6, 4.4, 8.2];
    o.shut = null; o.band = mat('plaster', [0.93, 0.9, 0.82]); o.roof = mat('tile', [0.9, 0.86, 0.82]); o.ridge = o.roof;
    body(M, w, d, -DROP, y[0], STONE, {}, o);
    body(M, w, d, y[0], y[1], m, { front: [{ kind: 'door', glass: true, u: w / 2, w: 2, h: 2.9, y: 0.65, tint: [0.1, 0.05, 0.03], deep: 0.35 }, ...bays(w, 1.2, 1.9, 1.5, o.rnd, 3).filter(h => Math.abs(h.u - w / 2) > 2)], back: bays(w, 1.1, 1.8, 1.5, o.rnd, 3), left: bays(d, 1.1, 1.8, 1.5, o.rnd, 3.2), right: bays(d, 1.1, 1.8, 1.5, o.rnd, 3.2) }, o);
    body(M, w, d, y[1], y[2], m, { front: bays(w, 1.25, 2, 5.4, o.rnd, 3), back: bays(w, 1.1, 1.9, 5.4, o.rnd, 3), left: bays(d, 1.1, 1.9, 5.4, o.rnd, 3.2), right: bays(d, 1.1, 1.9, 5.4, o.rnd, 3.2) }, o);
    M.box(0, y[1] - 0.15, 0, w + 0.2, 0.3, d + 0.2, o.band); M.box(0, y[2] - 0.2, 0, w + 0.5, 0.35, d + 0.5, o.band);
    if (o.near) { for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.box(sx * (w / 2), y[0], sz * (d / 2), 0.5, y[2] - y[0], 0.5, o.band, { skip: 'tu' }); steps(M, 0, d / 2, 4, 0.6, o); }
    hipped(M, w, d, y[2], 4.2, 0.7, o);
    M.box(0, y[2] + 2.4, 0, 3.2, 5.4, 3.2, o.band, { skip: 'u' });
    for (let k = 0; k < 4; k++) { const c = Math.cos(k * Math.PI / 2), s = Math.sin(k * Math.PI / 2), P = (u, v) => [u * c + 1.63 * s, v, -u * s + 1.63 * c]; disc(M, P, 0, y[2] + 6.2, 0.95, mat('plain', [0.9, 0.88, 0.8], 1, 0.2)); hands(M, P, 0, y[2] + 6.2, 0.95); }
    spire(M, 0, 0, 3.2, y[2] + 7.8, y[2] + 11.8, mat('sheet', [0.2, 0.36, 0.3], 1, 0.3));
    return y[2] + 4;
  },
  hotel(M, b, o) {
    const { w, d, n } = b, y1 = 0.4 + n * 3, m = mat('plaster', [0.9, 0.82, 0.66]), wood = mat('board', [0.75, 0.55, 0.38]);
    o.shut = mat('paint', [0.1, 0.2, 0.13]); o.roof = mat('worn', [0.85, 0.8, 0.78]); o.ridge = o.roof;
    body(M, w, d, -DROP, 0.4, STONE, {}, o);
    for (let f = 0; f < n; f++) { const a = 0.4 + f * 3; body(M, w, d, a, a + 3, f === n - 1 ? wood : m, { front: f ? bays(w, 1.15, 1.9, a + 0.25, o.rnd, 2.9) : [{ kind: 'door', glass: true, u: w / 2, w: 2.2, h: 2.4, y: 0.42, tint: [0.12, 0.07, 0.04], deep: 0.3 }, ...bays(w, 1.8, 2.1, 0.8, o.rnd, 3.4).filter(h => Math.abs(h.u - w / 2) > 2.4).map(h => ({ ...h, kind: 'shop' }))], back: bays(w, 1.1, 1.4, a + 0.8, o.rnd, 3), left: bays(d, 1.1, 1.4, a + 0.8, o.rnd, 3.4), right: bays(d, 1.1, 1.4, a + 0.8, o.rnd, 3.4) }, f === n - 1 ? { ...o, sill: wood } : o);
      if (f) { M.box(0, a - 0.08, d / 2 + 0.6, w * 0.96, 0.14, 1.2, wood); M.box(0, a + 0.1, d / 2 + 1.16, w * 0.96, 0.75, 0.05, wood); M.box(0, a + 0.82, d / 2 + 1.27, w * 0.9, 0.2, 0.2, { skin: SKIN.hedge, tint: [0.7, 0.06, 0.08], ao: 1, a: 4 }); } }
    const rise = d * 0.5 * 0.6;
    gableEnds(M, w, d, y1, rise, wood, { ...o, sill: wood }); gable(M, w, d, y1, rise, 1, 1.5, o);
    chimney(M, w * 0.3, 0, y1 + rise * 0.6, y1 + rise + 0.9, o); chimney(M, -w * 0.3, -1, y1 + rise * 0.6, y1 + rise + 0.9, o);
    return y1 + rise;
  },
  school(M, b, o) {
    const { w, d, n } = b, m = mat('plaster', [0.88, 0.78, 0.5]), y1 = 0.5 + n * 3.4;
    o.shut = null; o.band = mat('plaster', [0.93, 0.91, 0.85]); o.trim = [0.9, 0.9, 0.87]; o.roof = mat('tile', [0.85, 0.82, 0.8]); o.ridge = o.roof;
    body(M, w, d, -DROP, 0.5, CONC, {}, o);
    for (let f = 0; f < n; f++) { const a = 0.5 + f * 3.4, q = bays(w, 2, 1.9, a + 0.9, o.rnd, 3.1); body(M, w, d, a, a + 3.4, m, { front: f ? q : [...q.filter(h => Math.abs(h.u - w / 2) > 2.2), { kind: 'door', glass: true, u: w / 2, w: 2.2, h: 2.8, y: 0.52, tint: [0.08, 0.16, 0.14], deep: 0.3 }], back: q, left: bays(d, 1.4, 1.8, a + 0.9, o.rnd, 4), right: bays(d, 1.4, 1.8, a + 0.9, o.rnd, 4) }, o); }
    hipped(M, w, d, y1, 3.6, 0.7, o);
    if (o.near) steps(M, 0, d / 2, 4, 0.5, o);
    return y1 + 3;
  },
  fuel(M, b, o) {
    const { w, d } = b, red = mat('sheet', [0.62, 0.06, 0.05], 1, 0.6), kx = 0, kz = -d / 2 + 2.6;
    M.box(kx, -0.8, kz, w * 0.66, 4.2, 5.2, mat('plaster', [0.92, 0.91, 0.88]), { skip: 'u' });
    wall(M, -w * 0.33, kz + 2.62, w * 0.33, kz + 2.62, 0.02, 3.1, [{ kind: 'shop', u: w * 0.2, w: 4.6, h: 2.3, y: 0.35 }, { kind: 'door', glass: true, u: w * 0.4, w: 1.6, h: 2.4, y: 0.04, tint: [0.4, 0.42, 0.42] }, { kind: 'shop', u: w * 0.55, w: 2.6, h: 2.2, y: 0.4 }], mat('plaster', [0.92, 0.91, 0.88]), { ...o, u: 0, trim: [0.35, 0.37, 0.38] });
    M.box(kx, 3.2, kz + 0.1, w * 0.68, 0.55, 5.6, red); M.box(kx, 3.75, kz + 0.1, w * 0.66, 0.05, 5.4, CONC);
    const cz = d / 2 - 4.6;
    M.box(0, 4.6, cz, w * 0.9, 0.75, 7.6, WHITE); M.box(0, 4.78, cz, w * 0.9 + 0.06, 0.38, 7.66, red, { skip: 'tu' });
    M.quad([-w * 0.44, 4.59, cz - 3.7], [w * 0.44, 4.59, cz - 3.7], [w * 0.44, 4.59, cz + 3.7], [-w * 0.44, 4.59, cz + 3.7], mat('sheet', [0.9, 0.9, 0.9], 0.8));
    for (const x of [-w * 0.24, w * 0.24]) {
      M.box(x, -1, cz, 0.35, 5.7, 0.35, WHITE, { skip: 'tu' }); M.box(x, -0.4, cz, 1.3, 0.56, 4.6, CONC, { skip: 'u' });
      for (const z of [-1.4, 1.4]) { M.box(x, 0.16, cz + z, 0.6, 1.75, 1.05, mat('sheet', [0.85, 0.85, 0.84], 1, 0.6), { skip: 'u' }); M.box(x, 1.35, cz + z, 0.64, 0.42, 0.8, mat('plain', [0.03, 0.035, 0.04], 1, 0.9), { skip: 'u' }); M.box(x, 1.91, cz + z, 0.62, 0.3, 1.07, red); for (const s of [-1, 1]) { M.beam([x + s * 0.36, 1.1, cz + z - 0.3], [x + s * 0.44, 0.5, cz + z - 0.1], 0.025, mat('plain', [0.01, 0.01, 0.01], 1, 0.6), 5); M.beam([x + s * 0.44, 0.5, cz + z - 0.1], [x + s * 0.36, 1.2, cz + z + 0.25], 0.025, mat('plain', [0.01, 0.01, 0.01], 1, 0.6), 5); } }
      for (const s of [-1, 1]) M.box(x + s * 2.6, 4.56, cz, 1.6, 0.04, 0.35, mat('glow', [1, 0.96, 0.88]));
    }
    const px = w / 2 + 1.2, pz = d / 2 + 0.6;
    M.box(px, -1, pz, 0.3, 7.6, 0.3, STEEL, { skip: 'u' }); M.box(px, 4.4, pz, 2.1, 2.3, 0.3, WHITE); M.box(px, 5.9, pz, 2.14, 0.8, 0.34, red); for (const y of [4.6, 5.05, 5.5]) M.box(px + 0.3, y, pz, 1, 0.28, 0.33, mat('glow', [0.9, 0.7, 0.2]));
    return 4;
  },
  tower(M, b, o) {
    const { w, n } = b, H = 5 + n * 2.9, k = 0.055, r = y => w / 2 - y * k * 0.42;
    const P = (s, y, e) => { const a = r(y), c = [[-1, 1], [1, 1], [1, -1], [-1, -1]]; const [p, q] = c[s % 4], [p2, q2] = c[(s + 1) % 4]; return [(p + (p2 - p) * e) * a, y, (q + (q2 - q) * e) * a]; };
    for (let s = 0; s < 4; s++) for (let y = -DROP; y < H; y += 3) { const t = Math.min(H, y + 3), v = Math.max(0, y); M.quad(P(s, y, 0), P(s, y, 1), P(s, t, 1), P(s, t, 0), SLAB, [s * w, v - (y < 0 ? 3 : 0), s * w + w, t]); }
    const a = r(H) + 0.35;
    M.box(0, H, 0, a * 2, 1.5, a * 2, SLAB, { skip: 'u' }); M.quad([-a, H, -a], [a, H, -a], [a, H, a], [-a, H, a], { ...SLAB, ao: 0.4 });
    for (let s = 0; s < 4; s++) { const c = Math.cos(s * Math.PI / 2), q = Math.sin(s * Math.PI / 2), Q = (u, y, out) => [u * c + out * q, y, -u * q + out * c]; for (const y of [6, 10, 14, 17.5]) if (y < H - 1) { const z = r(y) + 0.02, m = mat('plain', [0.008, 0.008, 0.009]); M.quad(Q(-0.16, y, z), Q(0.16, y, z), Q(0.16, y + 0.75, z - 0.02), Q(-0.16, y + 0.75, z - 0.02), m); } if (o.near) for (const u of [-0.9, 0, 0.9]) { M.box(...Q(u, H - 0.55, a - 0.15), 0.3, 0.55, 0.5, SLAB, { yaw: s * Math.PI / 2 }); const z = a + 0.01; M.quad(Q(u - 0.14, H + 0.45, z), Q(u + 0.14, H + 0.45, z), Q(u + 0.14, H + 1.1, z), Q(u - 0.14, H + 1.1, z), mat('plain', [0.008, 0.008, 0.009])); } }
    const e = a + 0.12, A = [[-e, e], [e, e], [e, -e], [-e, -e]].map(([x, z]) => [x, H + 1.5, z]);
    for (let s = 0; s < 4; s++) M.tri(A[s], A[(s + 1) % 4], [0, H + 3.4, 0], mat('slab', [0.85, 0.83, 0.8]));
    M.box(0, 0, w / 2 - 0.05, 1, 1.9, 0.12, mat('board', [0.5, 0.42, 0.35]), { skip: 'ub' });
    return H + 1.5;
  },
  keep(M, b, o) {
    const { w } = b, H = 17, T = 1.5;
    const ragged = (x0, z0, x1, z1, h, dip) => {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.round(L / 0.9), yaw = -Math.atan2(z1 - z0, x1 - x0);
      for (let k = 0; k < n; k++) { const u = (k + 0.5) / n, hh = Math.max(0.8, h - dip(u) * h - o.rnd() * 0.9); M.box(x0 + (x1 - x0) * u, -DROP, z0 + (z1 - z0) * u, L / n + 0.01, hh + DROP, T, STONE, { yaw, skip: 'u' }); }
    };
    const a = w / 2 - T / 2;
    ragged(-a, a, a, a, H, u => 0.55 * Math.max(0, u - 0.45)); ragged(a, a, a, -a, H, u => 0.3 + 0.35 * Math.sin(u * 3)); ragged(a, -a, -a, -a, H, u => 0.12 * u); ragged(-a, -a, -a, a, H, u => (Math.abs(u - 0.5) < 0.1 ? 0.9 : 0.02));
    const R = 24, side = 14;
    for (let k = 0; k < side; k++) { if (k === 3 || k === 9 || k === 10) continue; const p = k / side * Math.PI * 2, q = (k + 1) / side * Math.PI * 2, hh = 2.2 + 3.2 * o.rnd(); ragged(Math.cos(p) * R, Math.sin(p) * R * 0.8, Math.cos(q) * R, Math.sin(q) * R * 0.8, hh, u => 0.4 * Math.abs(u - 0.5)); }
    return H;
  },
  mast(M, b, o) {
    const H = 46, red = mat('sheet', [0.62, 0.08, 0.05], 1, 0.3), white = mat('sheet', [0.92, 0.92, 0.9], 1, 0.3), s = y => 1.6 * (1 - y / H * 0.72), C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 11; k++) { const y0 = H * k / 11, y1 = H * (k + 1) / 11, m = k & 1 ? white : red, a = s(y0), e = s(y1); for (let i = 0; i < 4; i++) { const [p, q] = C[i], [r, t] = C[(i + 1) % 4]; M.beam([p * a, y0 - (k ? 0 : 2), q * a], [p * e, y1, q * e], 0.09, m, 5); M.beam([p * a, y0, q * a], [r * e, y1, t * e], 0.045, m, 4); M.beam([r * a, y0, t * a], [p * e, y1, q * e], 0.045, m, 4); M.beam([p * e, y1, q * e], [r * e, y1, t * e], 0.045, m, 4); } }
    M.beam([0, H, 0], [0, H + 5, 0], 0.06, white, 5); M.box(0, H + 5, 0, 0.3, 0.35, 0.3, mat('glow', [1, 0.06, 0.03]));
    for (const [y, g] of [[30, 0.4], [35, 2.4], [38, 4.4]]) { const a = s(y) + 0.5; M.beam([Math.sin(g) * a, y, Math.cos(g) * a], [Math.sin(g) * (a + 0.55), y, Math.cos(g) * (a + 0.55)], [0.85, 0.95], white, 14); }
    M.at(b.x + 6 * Math.cos(b.yaw), b.y, b.z - 6 * Math.sin(b.yaw), b.yaw); M.box(0, -1.5, 0, 4.5, 4.2, 3.2, mat('concrete', [1, 1, 0.98]), { skip: 'u' }); M.box(0, 2.7, 0, 4.9, 0.18, 3.6, mat('sheet', [0.3, 0.33, 0.32], 1, 0.3)); M.box(0.9, 0, 1.62, 0.95, 2, 0.06, mat('paint', [0.12, 0.2, 0.16]), { skip: 'ub' });
    return 0;
  },
  mill(M, b, o) {
    const { w, d } = b, y1 = 5.6, m = mat('board', [1, 0.86, 0.7]);
    o.roof = mat('iron'); o.ridge = o.roof; o.shut = null; o.band = null; o.sill = m;
    body(M, w, d, -DROP, 1, CONC, {}, o);
    body(M, w, d, 1, y1, m, { front: [{ kind: 'gate', u: w * 0.25, w: 5, h: 4.2, y: 1.02, tint: [0.03, 0.028, 0.025], skin: 'plain', deep: 0.8 }, { kind: 'gate', u: w * 0.55, w: 5, h: 4.2, y: 1.02, tint: [0.03, 0.028, 0.025], skin: 'plain', deep: 0.8 }, { kind: 'win', u: w * 0.8, w: 1.4, h: 1.1, y: 2.4 }], back: bays(w, 1.4, 1, 3, o.rnd, 5) }, o);
    gableEnds(M, w, d, y1, d * 0.28, m, o); gable(M, w, d, y1, d * 0.28, 0.6, 0.9, o);
    const L = mat('board', [1.7, 1.3, 0.85]);
    for (let s = 0; s < 3; s++) for (let r = 0; r < 4; r++) for (let k = 0; k < 7 - r; k++) M.beam([w * (-0.36 + s * 0.3) - 2.7, 0.28 + r * 0.46, d / 2 + 5 + (k + r * 0.5) * 0.54], [w * (-0.36 + s * 0.3) + 2.7, 0.28 + r * 0.46, d / 2 + 5 + (k + r * 0.5) * 0.54], [0.27, 0.23], L, 8);
    return y1 + 3;
  },
  store(M, b, o) {
    const { w, d } = b, y1 = 6, m = mat('sheet', [0.72, 0.74, 0.74], 1, 0.35), g = mat('sheet', [0.07, 0.2, 0.32], 1, 0.4);
    o.shut = null; o.band = null; o.trim = [0.3, 0.32, 0.34];
    body(M, w, d, -DROP, 1, CONC, {}, o); body(M, w, d, 1, y1, m, { front: [{ kind: 'gate', u: w * 0.2, w: 3.6, h: 3.7, y: 1.02, tint: [0.4, 0.42, 0.42], skin: 'sheet', deep: 0.2 }, { kind: 'gate', u: w * 0.4, w: 3.6, h: 3.7, y: 1.02, tint: [0.4, 0.42, 0.42], skin: 'sheet', deep: 0.2 }, { kind: 'shop', u: w * 0.76, w: 5.5, h: 2.2, y: 1.4 }] }, o);
    M.box(0, y1, 0, w + 0.3, 0.8, d + 0.3, g, { skip: 'u' }); M.box(0, y1 + 0.55, 0, w, 0.1, d, CONC, { skip: 'u' });
    return y1;
  },
  hut(M, b, o) {
    const { w, d, n } = b, stone = mat('slab', [1.05, 1.02, 0.98]), y1 = n * 2.6 + 0.3;
    o.shut = mat('paint', [0.45, 0.05, 0.04]); o.roof = mat('sheet', [0.3, 0.09, 0.07], 1, 0.25); o.ridge = o.roof; o.band = null;
    body(M, w, d, -DROP - 1, y1, stone, { front: [{ kind: 'door', u: w * 0.3, w: 1.1, h: 2.05, y: 0.15, tint: [0.35, 0.05, 0.04], deep: 0.3 }, ...Array.from({ length: n }, (_, f) => bays(w, 0.95, 1, f * 2.6 + 1.1, o.rnd, 2.7).filter(h => f || Math.abs(h.u - w * 0.3) > 1.8)).flat()], back: bays(w, 0.8, 0.8, 1.3, o.rnd, 3.5), left: bays(d, 0.8, 0.9, 1.3, o.rnd, 3), right: bays(d, 0.8, 0.9, 1.3, o.rnd, 3) }, o);
    gableEnds(M, w, d, y1, d * 0.38, stone, o); gable(M, w, d, y1, d * 0.38, 0.4, 0.6, o); chimney(M, w * 0.3, 0, y1 + 1.4, y1 + d * 0.38 + 0.8, o);
    if (o.near) { steps(M, -w * 0.2, d / 2, 1.5, 0.15, o); M.beam([w / 2 + 1, -1, d / 2 + 1], [w / 2 + 1, 6.5, d / 2 + 1], 0.05, STEEL, 6); M.quad([w / 2 + 1.05, 5.4, d / 2 + 1], [w / 2 + 2.5, 5.3, d / 2 + 1.3], [w / 2 + 2.5, 6.3, d / 2 + 1.3], [w / 2 + 1.05, 6.4, d / 2 + 1], mat('plain', [0.04, 0.16, 0.36])); M.quad([w / 2 + 2.5, 5.3, d / 2 + 1.29], [w / 2 + 1.05, 5.4, d / 2 + 0.99], [w / 2 + 1.05, 6.4, d / 2 + 0.99], [w / 2 + 2.5, 6.3, d / 2 + 1.29], mat('plain', [0.04, 0.16, 0.36])); }
    return y1 + 2;
  },
  silo(M, b, o) {
    const r = b.w / 2, H = 8.5, m = mat('sheet', [0.75, 0.77, 0.76], 1, 0.5);
    M.beam([0, -2, 0], [0, H, 0], r, m, 18); M.beam([0, H, 0], [0, H + 1.5, 0], [r + 0.08, 0.15], m, 18);
    for (let y = 1; y < H; y += 1.4) M.beam([0, y, 0], [0, y + 0.06, 0], r + 0.03, STEEL, 18);
    return H;
  },
};

function disc(M, P, u, y, r, m) {
  for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, b = (k + 1) / 16 * Math.PI * 2; M.tri(P(u, y), P(u + Math.cos(a) * r, y + Math.sin(a) * r), P(u + Math.cos(b) * r, y + Math.sin(b) * r), m); }
}
function hands(M, P, u, y, r) {
  const m = mat('plain', [0.03, 0.03, 0.03]), Q = (a, b) => { const p = P(a, b), c = P(0, 0), n = P(0, 0); const l = Math.hypot(n[0], n[2]) || 1; return [p[0] + n[0] / l * 0.03, p[1], p[2] + n[2] / l * 0.03]; };
  for (const [a, L, w] of [[1.1, 0.8, 0.05], [2.5, 0.55, 0.07]]) { const c = Math.cos(a), s = Math.sin(a); M.quad(Q(u + s * w, y - c * w), Q(u + c * r * L + s * w, y + s * r * L - c * w), Q(u + c * r * L - s * w, y + s * r * L + c * w), Q(u - s * w, y + c * w), m); }
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), w = 0.035, a0 = r * 0.82, a1 = r * 0.95; M.quad(Q(u + c * a0 + s * w, y + s * a0 - c * w), Q(u + c * a1 + s * w, y + s * a1 - c * w), Q(u + c * a1 - s * w, y + s * a1 + c * w), Q(u + c * a0 - s * w, y + s * a0 + c * w), m); }
}

export function buildSite(M, b, near) {
  const o = look(b, near);
  M.at(b.x, b.y, b.z, b.yaw);
  return SITES[b.type](M, b, o);
}
