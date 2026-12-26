import { remesh } from './remesh.js';
import { Skin, CAP } from './skin.js';

let skin = null, spare = [];
const F = new Float32Array(1), U = new Uint32Array(F.buffer);
const half = v => {
  F[0] = v;
  const x = U[0], s = x >> 16 & 0x8000, e = (x >> 23 & 0xff) - 112;
  return e <= 0 ? s : e >= 31 ? s | 0x7bff : s | e << 10 | x >> 13 & 0x3ff;
};

onmessage = ({ data: m }) => {
  if (m.type === 'build') {
    const out = m.meshes.map(q => {
      const r = remesh({ attrs: q.attrs, sizes: q.sizes, at: q.at, index: q.index, limit: !m.soft ? null : t => { const a = Math.round(q.attrs.aPart[q.index ? q.index[t * 3] : t * 3]), p = m.panes[a >> 5]; return p === 'laminate' ? 0.07 : p === 'glass' ? 0.12 : m.stuff[a % 32] ? 0.12 : q.limit; } });
      return { attrs: r.attrs, index: r.index, coarse: r.coarse, car: r.car, part: r.attrs.aPart, sheet: q.sheet, clear: q.clear };
    });
    skin = m.soft && out.some(q => q.sheet) ? new Skin(out, m.tents, m.boxes, m.stuff, m.panes) : null;
    const rest = new Float32Array(CAP * 4), move = [rest.buffer];
    if (skin) for (let i = 0; i < skin.N; i++) rest.set([skin.p[i * 3], skin.p[i * 3 + 1], skin.p[i * 3 + 2], 1], i * 4);
    const meshes = out.map(q => { for (const a of Object.values(q.attrs)) move.push(a.buffer); move.push(q.index.buffer); if (q.skin) move.push(q.skin.buffer); if (q.coarse) move.push(q.coarse.buffer); if (q.rim) move.push(q.rim.buffer); return { rim: q.rim, attrs: q.attrs, index: q.index, coarse: q.coarse, skin: q.skin || null }; });
    postMessage({ type: 'built', meshes, rest, n: skin?.N || 0 }, move);
  } else if (!skin) return;
  else if (m.type === 'seat') { skin.reset(); skin.seat(m); }
  else if (m.type === 'reset') { skin.reset(); skin.pix.forEach(p => p.fill(0)); }
  else if (m.type === 'step') {
    const did = skin.step(m.d, m.hits, m.n), pack = spare.pop() || new Uint16Array(CAP * 12);
    if (did) for (let k = 0, o = 0; k < 3; k++) { const P = skin.pix[k], n = skin.N * 4; o = k * CAP * 4; for (let i = 0; i < n; i++) pack[o + i] = half(P[i]); }
    postMessage({ type: 'pix', pack, did, live: skin.live, turn: m.turn, state: skin.state(), cost: [skin.cost, skin.nOn, skin.nBusy] }, [pack.buffer]);
  } else if (m.type === 'broke') skin.shatter(m.k);
  else if (m.type === 'spare') spare.push(m.pack);
};
