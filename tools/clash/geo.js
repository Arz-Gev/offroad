export function weld(tl, n, q = 1e4) {
  const map = new Map(), vid = new Int32Array(3 * n);
  let nv = 0;
  for (let i = 0; i < 3 * n; i++) {
    const k = Math.round(tl[3 * i] * q) + ',' + Math.round(tl[3 * i + 1] * q) + ',' + Math.round(tl[3 * i + 2] * q);
    let v = map.get(k);
    if (v === undefined) { v = nv++; map.set(k, v); }
    vid[i] = v;
  }
  return { vid, nv };
}

export function components(vid, n, nv) {
  const par = new Int32Array(nv);
  for (let i = 0; i < nv; i++) par[i] = i;
  const find = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < n; t++) {
    const a = find(vid[3 * t]), b = find(vid[3 * t + 1]), c = find(vid[3 * t + 2]);
    if (a !== b) par[a] = b;
    const b2 = find(b);
    if (find(c) !== b2) par[find(c)] = b2;
  }
  const id = new Map(), comp = new Int32Array(n);
  for (let t = 0; t < n; t++) {
    const r = find(vid[3 * t]);
    let k = id.get(r);
    if (k === undefined) { k = id.size; id.set(r, k); }
    comp[t] = k;
  }
  return { comp, count: id.size };
}

export function boundaryMask(vid, m, nv) {
  const cnt = new Map();
  const key = (a, b) => (a < b ? a * nv + b : b * nv + a);
  for (let t = 0; t < m; t++) for (let e = 0; e < 3; e++) {
    const k = key(vid[3 * t + e], vid[3 * t + (e + 1) % 3]);
    cnt.set(k, (cnt.get(k) || 0) + 1);
  }
  const bv = new Set(), mask = new Uint8Array(m);
  let blen = 0;
  for (let t = 0; t < m; t++) for (let e = 0; e < 3; e++) {
    const a = vid[3 * t + e], b = vid[3 * t + (e + 1) % 3];
    if (cnt.get(key(a, b)) === 1) { mask[t] |= 1 << e; bv.add(a); bv.add(b); blen++; }
  }
  for (let t = 0; t < m; t++) for (let e = 0; e < 3; e++) if (bv.has(vid[3 * t + e])) mask[t] |= 8 << e;
  return { mask, open: blen > 0 };
}

export function holeSize(vid, tl, mask, m) {
  const par = new Map(), pos = new Map();
  const find = x => { while (par.get(x) !== x) { const p = par.get(par.get(x)); par.set(x, p); x = p; } return x; };
  for (let t = 0; t < m; t++) for (let e = 0; e < 3; e++) if (mask[t] & (1 << e)) {
    const a = vid[3 * t + e], b = vid[3 * t + (e + 1) % 3];
    for (const [v, c] of [[a, e], [b, (e + 1) % 3]]) if (!par.has(v)) { par.set(v, v); pos.set(v, [tl[9 * t + 3 * c], tl[9 * t + 3 * c + 1], tl[9 * t + 3 * c + 2]]); }
    const ra = find(a), rb = find(b);
    if (ra !== rb) par.set(ra, rb);
  }
  const box = new Map();
  for (const [v, p] of pos) {
    const r = find(v);
    let b = box.get(r);
    if (!b) box.set(r, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
    for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], p[k]); b[3 + k] = Math.max(b[3 + k], p[k]); }
  }
  let mx = 0;
  for (const b of box.values()) mx = Math.max(mx, b[3] - b[0], b[4] - b[1], b[5] - b[2]);
  return mx;
}

export function buildBVH(tl, m, leaf = 4) {
  const cen = new Float32Array(3 * m), idx = new Int32Array(m);
  for (let t = 0; t < m; t++) {
    idx[t] = t;
    for (let k = 0; k < 3; k++) cen[3 * t + k] = (tl[9 * t + k] + tl[9 * t + 3 + k] + tl[9 * t + 6 + k]) / 3;
  }
  const cap = 2 * m + 1;
  const left = new Int32Array(cap), right = new Int32Array(cap), start = new Int32Array(cap), count = new Int32Array(cap);
  let nn = 0;
  const build = (lo, hi) => {
    const id = nn++;
    if (hi - lo <= leaf) { left[id] = -1; start[id] = lo; count[id] = hi - lo; return id; }
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = lo; i < hi; i++) for (let k = 0; k < 3; k++) { const c = cen[3 * idx[i] + k]; if (c < mn[k]) mn[k] = c; if (c > mx[k]) mx[k] = c; }
    let ax = 0;
    for (let k = 1; k < 3; k++) if (mx[k] - mn[k] > mx[ax] - mn[ax]) ax = k;
    if (mx[ax] - mn[ax] <= 0) { left[id] = -1; start[id] = lo; count[id] = hi - lo; return id; }
    const sub = idx.subarray(lo, hi);
    sub.sort((a, b) => cen[3 * a + ax] - cen[3 * b + ax]);
    const mid = (lo + hi) >> 1;
    left[id] = build(lo, mid);
    right[id] = build(mid, hi);
    return id;
  };
  build(0, m);
  return { idx, nn, left: left.slice(0, nn), right: right.slice(0, nn), start: start.slice(0, nn), count: count.slice(0, nn), wb: new Float32Array(6 * nn) };
}

export function refit(B, tw) {
  const { nn, left, right, start, count, wb } = B;
  for (let i = nn - 1; i >= 0; i--) {
    const o = 6 * i;
    if (left[i] < 0) {
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (let t = start[i], e = start[i] + count[i]; t < e; t++) for (let v = 0; v < 3; v++) {
        const p = 9 * t + 3 * v, x = tw[p], y = tw[p + 1], z = tw[p + 2];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      wb[o] = x0; wb[o + 1] = y0; wb[o + 2] = z0; wb[o + 3] = x1; wb[o + 4] = y1; wb[o + 5] = z1;
    } else {
      const a = 6 * left[i], b = 6 * right[i];
      for (let k = 0; k < 3; k++) { wb[o + k] = Math.min(wb[a + k], wb[b + k]); wb[o + 3 + k] = Math.max(wb[a + 3 + k], wb[b + 3 + k]); }
    }
  }
}

export function transformTris(tl, tw, e) {
  for (let i = 0; i < tl.length; i += 3) {
    const x = tl[i], y = tl[i + 1], z = tl[i + 2];
    tw[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    tw[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    tw[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
}

const S = new Float64Array(64);

function cut(t, o, d0, d1, d2, out, oo) {
  const s0 = d0 >= 0, s1 = d1 >= 0;
  let a, b, c, da, db, dc;
  if (s0 !== s1 && s0 !== (d2 >= 0)) { a = 0; b = 1; c = 2; da = d0; db = d1; dc = d2; }
  else if (s1 !== s0) { a = 1; b = 0; c = 2; da = d1; db = d0; dc = d2; }
  else { a = 2; b = 0; c = 1; da = d2; db = d0; dc = d1; }
  const pa = o + 3 * a, pb = o + 3 * b, pc = o + 3 * c;
  const u = da / (da - db), w = da / (da - dc);
  for (let k = 0; k < 3; k++) {
    out[oo + k] = t[pa + k] + (t[pb + k] - t[pa + k]) * u;
    out[oo + 3 + k] = t[pa + k] + (t[pc + k] - t[pa + k]) * w;
  }
}

export function triTri(A, oa, B, ob, out) {
  const bx = B[ob], by = B[ob + 1], bz = B[ob + 2];
  const f1x = B[ob + 3] - bx, f1y = B[ob + 4] - by, f1z = B[ob + 5] - bz;
  const f2x = B[ob + 6] - bx, f2y = B[ob + 7] - by, f2z = B[ob + 8] - bz;
  const nbx = f1y * f2z - f1z * f2y, nby = f1z * f2x - f1x * f2z, nbz = f1x * f2y - f1y * f2x;
  const db = -(nbx * bx + nby * by + nbz * bz);
  const a0 = nbx * A[oa] + nby * A[oa + 1] + nbz * A[oa + 2] + db;
  const a1 = nbx * A[oa + 3] + nby * A[oa + 4] + nbz * A[oa + 5] + db;
  const a2 = nbx * A[oa + 6] + nby * A[oa + 7] + nbz * A[oa + 8] + db;
  if ((a0 >= 0) === (a1 >= 0) && (a1 >= 0) === (a2 >= 0)) return false;
  const ax = A[oa], ay = A[oa + 1], az = A[oa + 2];
  const e1x = A[oa + 3] - ax, e1y = A[oa + 4] - ay, e1z = A[oa + 5] - az;
  const e2x = A[oa + 6] - ax, e2y = A[oa + 7] - ay, e2z = A[oa + 8] - az;
  const nax = e1y * e2z - e1z * e2y, nay = e1z * e2x - e1x * e2z, naz = e1x * e2y - e1y * e2x;
  const da = -(nax * ax + nay * ay + naz * az);
  const b0 = nax * bx + nay * by + naz * bz + da;
  const b1 = nax * B[ob + 3] + nay * B[ob + 4] + naz * B[ob + 5] + da;
  const b2 = nax * B[ob + 6] + nay * B[ob + 7] + naz * B[ob + 8] + da;
  if ((b0 >= 0) === (b1 >= 0) && (b1 >= 0) === (b2 >= 0)) return false;
  const la = Math.hypot(nax, nay, naz), lb = Math.hypot(nbx, nby, nbz);
  if (la < 1e-14 || lb < 1e-14) return false;
  const dx = nay * nbz - naz * nby, dy = naz * nbx - nax * nbz, dz = nax * nby - nay * nbx;
  if (Math.hypot(dx, dy, dz) < 1e-9 * la * lb) return false;
  cut(A, oa, a0, a1, a2, S, 0);
  cut(B, ob, b0, b1, b2, S, 6);
  let p0 = S[0] * dx + S[1] * dy + S[2] * dz, p1 = S[3] * dx + S[4] * dy + S[5] * dz;
  let q0 = S[6] * dx + S[7] * dy + S[8] * dz, q1 = S[9] * dx + S[10] * dy + S[11] * dz;
  let i0 = 0, i1 = 3, j0 = 6, j1 = 9;
  if (p0 > p1) { const t = p0; p0 = p1; p1 = t; i0 = 3; i1 = 0; }
  if (q0 > q1) { const t = q0; q0 = q1; q1 = t; j0 = 9; j1 = 6; }
  if (p1 < q0 || q1 < p0) return false;
  const s0 = p0 > q0 ? i0 : j0, s1 = p1 < q1 ? i1 : j1;
  for (let k = 0; k < 3; k++) { out[k] = S[s0 + k]; out[3 + k] = S[s1 + k]; }
  return true;
}

const ST = new Int32Array(8192);

export function pairTest(A, B, res, maxHits = 1e9) {
  const ba = A.bvh, bb = B.bvh, wa = ba.wb, wbb = bb.wb, ta = A.tw, tb = B.tw;
  const seg = res.seg;
  let sp = 0;
  ST[sp++] = 0; ST[sp++] = 0;
  while (sp > 0) {
    const b = ST[--sp], a = ST[--sp];
    const oa = 6 * a, ob = 6 * b;
    if (wa[oa] > wbb[ob + 3] || wa[oa + 3] < wbb[ob] || wa[oa + 1] > wbb[ob + 4] || wa[oa + 4] < wbb[ob + 1] || wa[oa + 2] > wbb[ob + 5] || wa[oa + 5] < wbb[ob + 2]) continue;
    const la = ba.left[a] < 0, lb = bb.left[b] < 0;
    if (la && lb) {
      for (let i = ba.start[a], ie = i + ba.count[a]; i < ie; i++) for (let j = bb.start[b], je = j + bb.count[b]; j < je; j++) {
        if (triTri(ta, 9 * i, tb, 9 * j, seg)) {
          res.n++;
          for (let k = 0; k < 6; k++) {
            const v = seg[k], ax = k % 3;
            if (v < res.lo[ax]) res.lo[ax] = v;
            if (v > res.hi[ax]) res.hi[ax] = v;
          }
          res.sx += seg[0] + seg[3]; res.sy += seg[1] + seg[4]; res.sz += seg[2] + seg[5];
          if (res.n >= maxHits) return res;
        }
      }
    } else if (lb || (!la && (wa[oa + 3] - wa[oa] + wa[oa + 4] - wa[oa + 1] + wa[oa + 5] - wa[oa + 2]) >= (wbb[ob + 3] - wbb[ob] + wbb[ob + 4] - wbb[ob + 1] + wbb[ob + 5] - wbb[ob + 2]))) {
      if (sp + 4 > ST.length) continue;
      ST[sp++] = ba.left[a]; ST[sp++] = b; ST[sp++] = ba.right[a]; ST[sp++] = b;
    } else {
      if (sp + 4 > ST.length) continue;
      ST[sp++] = a; ST[sp++] = bb.left[b]; ST[sp++] = a; ST[sp++] = bb.right[b];
    }
  }
  return res;
}

export function newRes() {
  return { n: 0, lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], sx: 0, sy: 0, sz: 0, seg: new Float64Array(6) };
}

const Q = new Float64Array(3);

function closestOnTri(px, py, pz, t, o) {
  const ax = t[o], ay = t[o + 1], az = t[o + 2], bx = t[o + 3], by = t[o + 4], bz = t[o + 5], cx = t[o + 6], cy = t[o + 7], cz = t[o + 8];
  const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { Q[0] = ax; Q[1] = ay; Q[2] = az; return 3; }
  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { Q[0] = bx; Q[1] = by; Q[2] = bz; return 4; }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); Q[0] = ax + v * abx; Q[1] = ay + v * aby; Q[2] = az + v * abz; return 0; }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { Q[0] = cx; Q[1] = cy; Q[2] = cz; return 5; }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); Q[0] = ax + w * acx; Q[1] = ay + w * acy; Q[2] = az + w * acz; return 2; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); Q[0] = bx + w * (cx - bx); Q[1] = by + w * (cy - by); Q[2] = bz + w * (cz - bz); return 1; }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  Q[0] = ax + abx * v + acx * w; Q[1] = ay + aby * v + acy * w; Q[2] = az + abz * v + acz * w;
  return 6;
}

const RB = [1, 2, 4, 8, 16, 32, 0];
const CS = new Int32Array(4096), CD = new Float64Array(4096);

function boxDist2(wb, o, px, py, pz) {
  const dx = Math.max(wb[o] - px, 0, px - wb[o + 3]), dy = Math.max(wb[o + 1] - py, 0, py - wb[o + 4]), dz = Math.max(wb[o + 2] - pz, 0, pz - wb[o + 5]);
  return dx * dx + dy * dy + dz * dz;
}

export function signedDist(C, px, py, pz) {
  const B = C.bvh, wb = B.wb, t = C.tw, mask = C.bmask, orient = C.orient;
  let best = Infinity, bestAl = -1, sign = 1, sp = 0;
  CS[sp] = 0; CD[sp] = boxDist2(wb, 0, px, py, pz); sp++;
  while (sp > 0) {
    sp--;
    const n = CS[sp];
    if (CD[sp] > best * (1 + 1e-9) + 1e-14) continue;
    if (B.left[n] < 0) {
      for (let i = B.start[n], e = i + B.count[n]; i < e; i++) {
        const o = 9 * i;
        const e1x = t[o + 3] - t[o], e1y = t[o + 4] - t[o + 1], e1z = t[o + 5] - t[o + 2];
        const e2x = t[o + 6] - t[o], e2y = t[o + 7] - t[o + 1], e2z = t[o + 8] - t[o + 2];
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        const nl = Math.hypot(nx, ny, nz);
        if (!(nl > 1e-14)) continue;
        const reg = closestOnTri(px, py, pz, t, o);
        const qx = px - Q[0], qy = py - Q[1], qz = pz - Q[2];
        const d2 = qx * qx + qy * qy + qz * qz;
        if (!(d2 <= best * (1 + 1e-6) + 1e-14)) continue;
        const ql = Math.sqrt(d2) || 1e-12;
        const dot = (qx * nx + qy * ny + qz * nz) / nl * orient;
        const al = Math.abs(dot) / ql;
        const tie = d2 >= best * (1 - 1e-6) - 1e-14;
        if (!tie || al > bestAl) {
          best = tie ? Math.min(best, d2) : d2;
          bestAl = al;
          const bnd = reg < 6 && (mask[i] & RB[reg]) !== 0;
          sign = bnd ? 2 : dot >= 0 ? 1 : -1;
        }
      }
    } else {
      const l = B.left[n], r = B.right[n];
      const dl = boxDist2(wb, 6 * l, px, py, pz), dr = boxDist2(wb, 6 * r, px, py, pz);
      if (sp + 2 > CS.length) continue;
      if (dl < dr) { CS[sp] = r; CD[sp] = dr; sp++; CS[sp] = l; CD[sp] = dl; sp++; }
      else { CS[sp] = l; CD[sp] = dl; sp++; CS[sp] = r; CD[sp] = dr; sp++; }
    }
  }
  const d = Math.sqrt(best);
  return sign === 2 ? d : sign * d;
}

export function makeSamples(C, spacing, cap) {
  const t = C.tl, m = C.m;
  let area = 0;
  const ar = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    const o = 9 * i;
    const e1x = t[o + 3] - t[o], e1y = t[o + 4] - t[o + 1], e1z = t[o + 5] - t[o + 2];
    const e2x = t[o + 6] - t[o], e2y = t[o + 7] - t[o + 1], e2z = t[o + 8] - t[o + 2];
    ar[i] = 0.5 * Math.hypot(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x);
    area += ar[i];
  }
  C.area = area;
  let s = spacing;
  if (area / (s * s) > cap) s = Math.sqrt(area / cap);
  const tri = [], uu = [], vv = [];
  const seen = new Set();
  for (let i = 0; i < m; i++) {
    for (let c = 0; c < 3; c++) {
      const v = C.vid[3 * i + c];
      if (seen.has(v)) continue;
      seen.add(v);
      tri.push(i); uu.push(c === 1 ? 1 : 0); vv.push(c === 2 ? 1 : 0);
    }
    const k = ar[i] / (s * s), n = Math.floor(k) + (((i * 0.6180339887) % 1) < k % 1 ? 1 : 0);
    for (let j = 0; j < n; j++) {
      let a = ((j + 0.5) * 0.7548776662 + i * 0.13) % 1, b = ((j + 0.5) * 0.5698402910 + i * 0.29) % 1;
      if (a + b > 1) { a = 1 - a; b = 1 - b; }
      tri.push(i); uu.push(a); vv.push(b);
    }
    if (n === 0 && ar[i] > 0.25 * s * s) { tri.push(i); uu.push(1 / 3); vv.push(1 / 3); }
  }
  C.sTri = Int32Array.from(tri); C.sU = Float32Array.from(uu); C.sV = Float32Array.from(vv);
  C.spacing = s;
}

export function sampleGrid(C) {
  const n = C.sTri.length, t = C.tl, lp = new Float32Array(3 * n);
  for (let k = 0; k < n; k++) {
    const o = 9 * C.sTri[k], u = C.sU[k], v = C.sV[k];
    for (let j = 0; j < 3; j++) lp[3 * k + j] = t[o + j] + u * (t[o + 3 + j] - t[o + j]) + v * (t[o + 6 + j] - t[o + j]);
  }
  const lo = C.lc.map((c, j) => c - C.le[j] - 1e-6), ext = C.le.map(e => 2 * e + 2e-6);
  const cell = Math.max(1e-6, Math.max(...ext) / 40);
  const dim = ext.map(e => Math.max(1, Math.min(64, Math.ceil(e / cell))));
  const inv = ext.map((e, j) => dim[j] / e);
  const nc = dim[0] * dim[1] * dim[2], cnt = new Int32Array(nc + 1), ci = new Int32Array(n);
  for (let k = 0; k < n; k++) {
    let id = 0;
    for (let j = 2; j >= 0; j--) id = id * dim[j] + Math.min(dim[j] - 1, Math.max(0, Math.floor((lp[3 * k + j] - lo[j]) * inv[j])));
    ci[k] = id; cnt[id + 1]++;
  }
  for (let i = 0; i < nc; i++) cnt[i + 1] += cnt[i];
  const order = new Int32Array(n), fill = cnt.slice(0, nc);
  for (let k = 0; k < n; k++) order[fill[ci[k]]++] = k;
  C.sg = { lo, inv, dim, start: cnt, order };
}

const IDX = [];
export function depthInto(A, B, lo, hi, maxN, out, invE) {
  const t = A.tw, n = A.sTri.length;
  let best = 0, bx = 0, by = 0, bz = 0, cnt = 0, tested = 0;
  const bl = B.bvh.wb;
  const x0 = Math.max(lo[0], bl[0]), y0 = Math.max(lo[1], bl[1]), z0 = Math.max(lo[2], bl[2]);
  const x1 = Math.min(hi[0], bl[3]), y1 = Math.min(hi[1], bl[4]), z1 = Math.min(hi[2], bl[5]);
  out.depth = 0; out.inside = 0; out.tested = 0;
  if (x0 > x1 || y0 > y1 || z0 > z1) return 0;
  const idx = IDX;
  idx.length = 0;
  const visit = k => {
    const o = 9 * A.sTri[k], u = A.sU[k], v = A.sV[k];
    const px = t[o] + u * (t[o + 3] - t[o]) + v * (t[o + 6] - t[o]);
    if (px < x0 || px > x1) return;
    const py = t[o + 1] + u * (t[o + 4] - t[o + 1]) + v * (t[o + 7] - t[o + 1]);
    if (py < y0 || py > y1) return;
    const pz = t[o + 2] + u * (t[o + 5] - t[o + 2]) + v * (t[o + 8] - t[o + 2]);
    if (pz < z0 || pz > z1) return;
    idx.push(px, py, pz);
  };
  if (A.sg && invE) {
    const e = invE, g = A.sg;
    let l0 = Infinity, l1 = Infinity, l2 = Infinity, h0 = -Infinity, h1 = -Infinity, h2 = -Infinity;
    for (let c = 0; c < 8; c++) {
      const x = c & 1 ? x1 : x0, y = c & 2 ? y1 : y0, z = c & 4 ? z1 : z0;
      const lx = e[0] * x + e[4] * y + e[8] * z + e[12], ly = e[1] * x + e[5] * y + e[9] * z + e[13], lz = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (lx < l0) l0 = lx; if (lx > h0) h0 = lx; if (ly < l1) l1 = ly; if (ly > h1) h1 = ly; if (lz < l2) l2 = lz; if (lz > h2) h2 = lz;
    }
    const cl = (v, j) => Math.min(g.dim[j] - 1, Math.max(0, Math.floor((v - g.lo[j]) * g.inv[j])));
    const a0 = cl(l0, 0), b0 = cl(h0, 0), a1 = cl(l1, 1), b1 = cl(h1, 1), a2 = cl(l2, 2), b2 = cl(h2, 2);
    for (let k2 = a2; k2 <= b2; k2++) for (let k1 = a1; k1 <= b1; k1++) {
      const row = (k2 * g.dim[1] + k1) * g.dim[0];
      for (let i = g.start[row + a0], e2 = g.start[row + b0 + 1]; i < e2; i++) visit(g.order[i]);
    }
  } else for (let k = 0; k < n; k++) visit(k);
  const m = idx.length / 3, step = maxN && m > maxN ? m / maxN : 1;
  for (let f = 0; f < m; f += step) {
    const k = 3 * Math.floor(f);
    const d = signedDist(B, idx[k], idx[k + 1], idx[k + 2]);
    tested++;
    if (d < 0) {
      cnt++;
      if (-d > best) { best = -d; bx = idx[k]; by = idx[k + 1]; bz = idx[k + 2]; }
    }
  }
  out.depth = best; out.x = bx; out.y = by; out.z = bz; out.inside = cnt; out.tested = tested;
  return best;
}

export function signedVolume(tl, m) {
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < 9 * m; i += 3) { cx += tl[i]; cy += tl[i + 1]; cz += tl[i + 2]; }
  cx /= 3 * m; cy /= 3 * m; cz /= 3 * m;
  let v = 0;
  for (let o = 0; o < 9 * m; o += 9) {
    const ax = tl[o] - cx, ay = tl[o + 1] - cy, az = tl[o + 2] - cz;
    const bx = tl[o + 3] - cx, by = tl[o + 4] - cy, bz = tl[o + 5] - cz;
    const qx = tl[o + 6] - cx, qy = tl[o + 7] - cy, qz = tl[o + 8] - cz;
    v += ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx);
  }
  return v / 6;
}
