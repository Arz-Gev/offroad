const nx = c => (c % 3 === 2 ? c - 2 : c + 1), pv = c => (c % 3 === 0 ? c + 2 : c - 1);
const FLAT = 2.5e-4;

class Grow {
  constructor(T, n) { this.a = new T(n); }
  fit(n) { if (n > this.a.length) { const b = new this.a.constructor(Math.max(n, this.a.length * 2)); b.set(this.a); this.a = b; } return this.a; }
}

export function weld(P, n, grid = 4000) {
  const cap = 1 << Math.ceil(Math.log2(n * 2 + 16)), mask = cap - 1, head = new Int32Array(cap).fill(-1), next = new Int32Array(n), id = new Int32Array(n), first = [];
  for (let i = 0, o = 0; i < n; i++, o += 3) {
    const x = Math.round(P[o] * grid), y = Math.round(P[o + 1] * grid), z = Math.round(P[o + 2] * grid);
    const h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
    let j = head[h];
    for (; j >= 0; j = next[j]) { const q = first[j] * 3; if (Math.round(P[q] * grid) === x && Math.round(P[q + 1] * grid) === y && Math.round(P[q + 2] * grid) === z) break; }
    if (j < 0) { j = first.length; first.push(i); next[j] = head[h]; head[h] = j; }
    id[i] = j;
  }
  return { id, first };
}

export function pieces(tv, nT, nV) {
  const up = new Int32Array(nV);
  for (let i = 0; i < nV; i++) up[i] = i;
  const find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let c = 0; c < nT * 3; c += 3) { const a = find(tv[c]); up[find(tv[c + 1])] = a; up[find(tv[c + 2])] = find(a); }
  return find;
}

export function remesh({ attrs, sizes, at, index, limit }) {
  const names = Object.keys(attrs), W = names.reduce((s, k) => s + sizes[k], 0), nC = index ? index.length : attrs.position.length / 3;
  const off = {}; names.reduce((s, k) => { off[k] = s; return s + sizes[k]; }, 0);
  const raw = new Float32Array(nC * W), car = new Float64Array(nC * 3), e = at;
  for (let c = 0; c < nC; c++) {
    const i = index ? index[c] : c;
    for (const k of names) { const s = sizes[k], A = attrs[k], o = c * W + off[k]; for (let q = 0; q < s; q++) raw[o + q] = A[i * s + q]; }
    const x = attrs.position[i * 3], y = attrs.position[i * 3 + 1], z = attrs.position[i * 3 + 2];
    if (e) { car[c * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; car[c * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; car[c * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; }
    else { car[c * 3] = x; car[c * 3 + 1] = y; car[c * 3 + 2] = z; }
  }
  const { id, first } = weld(car, nC);
  let nV = first.length, nT = 0, nW = 0;
  const gv = new Grow(Float64Array, nV * 6), gt = new Grow(Int32Array, nC * 2), gw = new Grow(Int32Array, nC * 2), ga = new Grow(Float32Array, nC * W), gl = new Grow(Float32Array, nC), gn = new Grow(Int32Array, nC * 2);
  let V = gv.a, tv = gt.a, tw = gw.a, A = ga.a, lim = gl.a, twin = gn.a;
  first.forEach((c, i) => { V[i * 3] = car[c * 3]; V[i * 3 + 1] = car[c * 3 + 1]; V[i * 3 + 2] = car[c * 3 + 2]; });

  const wHead = new Int32Array(nV).fill(-1), wNext = [];
  for (let t = 0; t < nC; t += 3) {
    if (id[t] === id[t + 1] || id[t + 1] === id[t + 2] || id[t + 2] === id[t]) continue;
    for (let c = t; c < t + 3; c++) {
      const v = id[c], o = c * W;
      let w = wHead[v];
      for (; w >= 0; w = wNext[w]) { let k = 3; for (; k < W; k++) if (Math.abs(A[w * W + k] - raw[o + k]) > 0.002) break; if (k === W) break; }
      if (w < 0) { w = nW++; A = ga.fit(nW * W); for (let k = 0; k < W; k++) A[w * W + k] = raw[o + k]; wNext[w] = wHead[v]; wHead[v] = w; }
      const q = nT * 3 + c - t;
      tv[q] = v; tw[q] = w;
    }
    lim[nT++] = limit ? limit(t / 3) : 0;
  }

  const before = tw.slice(0, nT * 3);
  const link = () => {
    const n = nT * 3, cap = 1 << Math.ceil(Math.log2(n * 2 + 16)), mask = cap - 1, tab = new Int32Array(cap).fill(-1);
    const hash = (a, b) => (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) & mask;
    for (let c = 0; c < n; c++) { twin[c] = -1; let h = hash(tv[c], tv[nx(c)]); while (tab[h] >= 0) h = (h + 1) & mask; tab[h] = c; }
    for (let c = 0; c < n; c++) {
      if (twin[c] >= 0) continue;
      const a = tv[c], b = tv[nx(c)];
      for (let h = hash(b, a); tab[h] >= 0; h = (h + 1) & mask) {
        const d = tab[h];
        if (tv[d] === b && tv[nx(d)] === a && twin[d] < 0 && (d / 3 | 0) !== (c / 3 | 0) && lim[d / 3 | 0] === lim[c / 3 | 0]) { twin[c] = d; twin[d] = c; break; }
      }
    }
  };
  link();

  const room = () => { V = gv.fit((nV + 2) * 3); tv = gt.fit((nT + 2) * 3); tw = gw.fit((nT + 2) * 3); A = ga.fit((nW + 2) * W); lim = gl.fit(nT + 2); twin = gn.fit((nT + 2) * 3); };
  const len2 = c => { const a = tv[c] * 3, b = tv[nx(c)] * 3; return (V[a] - V[b]) ** 2 + (V[a + 1] - V[b + 1]) ** 2 + (V[a + 2] - V[b + 2]) ** 2; };
  const dirs = names.filter(k => k === 'normal' || k === 'tangent').map(k => off[k]), hands = names.filter(k => k === 'tangent').map(k => off[k] + 3), flat = names.filter(k => k === 'aPart').map(k => off[k]);
  const lerp = (p, q) => {
    const w = nW++, o = w * W, a = p * W, b = q * W;
    for (let k = 0; k < W; k++) A[o + k] = (A[a + k] + A[b + k]) / 2;
    for (const d of dirs) { const l = Math.hypot(A[o + d], A[o + d + 1], A[o + d + 2]); for (let k = d; k < d + 3; k++) A[o + k] = l > 1e-3 ? A[o + k] / l : A[a + k]; }
    for (const d of hands) A[o + d] = A[a + d];
    for (const d of flat) A[o + d] = A[a + d];
    return w;
  };
  const stack = [];
  const cut = (c, m, w) => {
    const n = nx(c), p = pv(c), t2 = nT++, c2 = t2 * 3, n2 = c2 + 1, p2 = c2 + 2, far = twin[n];
    lim[t2] = lim[c / 3 | 0];
    tv[c2] = m; tw[c2] = w; tv[n2] = tv[n]; tw[n2] = tw[n]; tv[p2] = tv[p]; tw[p2] = tw[p];
    tv[n] = m; tw[n] = w;
    twin[n2] = far; if (far >= 0) twin[far] = n2;
    twin[n] = p2; twin[p2] = n;
    stack.push(p, n2, n);
    return c2;
  };
  const split = c => {
    room();
    const a = tv[c], b = tv[nx(c)], d = twin[c], m = nV++;
    for (let k = 0; k < 3; k++) V[m * 3 + k] = (V[a * 3 + k] + V[b * 3 + k]) / 2;
    const wa = tw[c], wb = tw[nx(c)], w = lerp(wa, wb);
    let w2 = w;
    if (d >= 0 && (tw[d] !== wb || tw[nx(d)] !== wa)) w2 = lerp(tw[d], tw[nx(d)]);
    const c2 = cut(c, m, w);
    if (d >= 0) { const d2 = cut(d, m, w2); twin[c] = d2; twin[d2] = c; twin[c2] = d; twin[d] = c2; } else twin[c2] = -1;
  };
  const flip = c => {
    const d = twin[c];
    if (d < 0 || d === undefined) return;
    const n = nx(c), p = pv(c), dn = nx(d), dp = pv(d), wa = tw[c], wb = tw[n];
    if (tw[d] !== wb || tw[dn] !== wa) return;
    const a = tv[c] * 3, b = tv[n] * 3, o = tv[p] * 3, q = tv[dp] * 3;
    if (o === q) return;
    const oax = V[a] - V[o], oay = V[a + 1] - V[o + 1], oaz = V[a + 2] - V[o + 2], obx = V[b] - V[o], oby = V[b + 1] - V[o + 1], obz = V[b + 2] - V[o + 2];
    const qax = V[a] - V[q], qay = V[a + 1] - V[q + 1], qaz = V[a + 2] - V[q + 2], qbx = V[b] - V[q], qby = V[b + 1] - V[q + 1], qbz = V[b + 2] - V[q + 2];
    const n1x = oay * obz - oaz * oby, n1y = oaz * obx - oax * obz, n1z = oax * oby - oay * obx, s1 = Math.sqrt(n1x * n1x + n1y * n1y + n1z * n1z);
    const n2x = qby * qaz - qbz * qay, n2y = qbz * qax - qbx * qaz, n2z = qbx * qay - qby * qax, s2 = Math.sqrt(n2x * n2x + n2y * n2y + n2z * n2z);
    const c1 = oax * obx + oay * oby + oaz * obz, cc2 = qax * qbx + qay * qby + qaz * qbz;
    if (c1 * s2 + cc2 * s1 > -1e-9 - 1e-4 * s1 * s2) return;
    const big = s1 > s2, s = big ? s1 : s2;
    if (!(s > 1e-12)) return;
    const Nx = (big ? n1x : n2x) / s, Ny = (big ? n1y : n2y) / s, Nz = (big ? n1z : n2z) / s;
    if (Math.abs((V[o] - V[q]) * Nx + (V[o + 1] - V[q + 1]) * Ny + (V[o + 2] - V[q + 2]) * Nz) > FLAT) return;
    const qox = V[o] - V[q], qoy = V[o + 1] - V[q + 1], qoz = V[o + 2] - V[q + 2];
    const side = (x, y, z) => (qoy * z - qoz * y) * Nx + (qoz * x - qox * z) * Ny + (qox * y - qoy * x) * Nz;
    if (!(side(qax, qay, qaz) > 1e-9) || !(side(qbx, qby, qbz) < -1e-9)) return;
    const eaq = twin[dn], eqb = twin[dp], ebo = twin[n], eoa = twin[p], va = tv[c], vb = tv[n], vo = tv[p], vq = tv[dp], wo = tw[p], wq = tw[dp];
    tv[c] = va; tw[c] = wa; tv[n] = vq; tw[n] = wq; tv[p] = vo; tw[p] = wo;
    tv[d] = vq; tw[d] = wq; tv[dn] = vb; tw[dn] = wb; tv[dp] = vo; tw[dp] = wo;
    twin[c] = eaq; if (eaq >= 0) twin[eaq] = c;
    twin[n] = dp; twin[dp] = n;
    twin[p] = eoa; if (eoa >= 0) twin[eoa] = p;
    twin[d] = eqb; if (eqb >= 0) twin[eqb] = d;
    twin[dn] = ebo; if (ebo >= 0) twin[ebo] = dn;
    stack.push(c, p, d, dn);
  };
  const settle = () => { let k = 0; while (stack.length && k++ < 4e6) flip(stack.pop()); stack.length = 0; };

  let most = 0;
  for (let c = 0; c < nT * 3; c++) { stack.push(c); if (lim[c / 3 | 0] > 0) most = Math.max(most, len2(c) / lim[c / 3 | 0] ** 2); }
  settle();
  for (let f = most / 2; ; f = Math.max(1, f / 2)) {
    let did = 0;
    for (let c = 0; c < nT * 3; c++) { const l = lim[c / 3 | 0]; if (l > 0 && len2(c) > f * l * l) { split(c); did++; settle(); } }
    if (f <= 1 && !did) break;
  }

  const seen = new Uint8Array(nT), order = [], use = new Int32Array(nW).fill(-1), idx = new Uint32Array(nT * 3);
  for (let t = 0; t < nT; t++) {
    if (seen[t]) continue;
    seen[t] = 1; let k = order.length; order.push(t);
    while (k < order.length) { const u = order[k++] * 3; for (let c = u; c < u + 3; c++) { const d = twin[c]; if (d >= 0) { const s = d / 3 | 0; if (!seen[s]) { seen[s] = 1; order.push(s); } } } }
  }
  let nO = 0, q = 0;
  for (const t of order) for (let c = t * 3; c < t * 3 + 3; c++) { const w = tw[c]; if (use[w] < 0) use[w] = nO++; idx[q++] = use[w]; }
  const out = {}, pos = new Float32Array(nO * 3), vert = new Int32Array(nO);
  for (const k of names) { const s = sizes[k], o = off[k], B = out[k] = new Float32Array(nO * s); for (let w = 0; w < nW; w++) if (use[w] >= 0) for (let i = 0; i < s; i++) B[use[w] * s + i] = A[w * W + o + i]; }
  for (let c = 0; c < nT * 3; c++) { const u = use[tw[c]], v = tv[c]; vert[u] = v; pos[u * 3] = V[v * 3]; pos[u * 3 + 1] = V[v * 3 + 1]; pos[u * 3 + 2] = V[v * 3 + 2]; }
  return { index: idx, attrs: out, car: pos, vert, coarse: before.length < 0.75 * idx.length ? Uint32Array.from(before, w => use[w]) : null };
}
