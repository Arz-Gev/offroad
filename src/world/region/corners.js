export const WALK = 1.95;

const unit = (x, z) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };

export function streetCorners(net, walks) {
  const out = [];
  for (const n of net.nodes) {
    const arms = n.arms.map(a => {
      const r = net.road(a.road), s = a.end ? r.len : 0, near = net.at(r, s, {}), far = net.at(r, a.end ? r.len - 9 : 9, {});
      return { r, end: a.end, d: unit(far.x - near.x, far.z - near.z), x: near.x, z: near.z };
    });
    for (const a of arms) a.g = Math.atan2(a.d[0], a.d[1]);
    arms.sort((p, q) => p.g - q.g);
    for (let i = 0; i < arms.length && arms.length > 1; i++) {
      const A = arms[i], B = arms[(i + 1) % arms.length], gap = (B.g - A.g + 2 * Math.PI) % (2 * Math.PI);
      if (!walks[A.r.id] || !walks[B.r.id] || gap < 0.7 || gap > 2.6) continue;
      const nA = [A.d[1], -A.d[0]], nB = [-B.d[1], B.d[0]], ax = A.x + nA[0] * A.r.half, az = A.z + nA[1] * A.r.half, bx = B.x + nB[0] * B.r.half, bz = B.z + nB[1] * B.r.half, det = A.d[0] * B.d[1] - A.d[1] * B.d[0];
      const u = ((bx - ax) * B.d[1] - (bz - az) * B.d[0]) / det, v = ((bx - ax) * A.d[1] - (bz - az) * A.d[0]) / det, R = 3.6, T = R / Math.tan(gap / 2), cutA = u + T, cutB = v + T;
      if (!(cutA > 0 && cutB > 0 && cutA < 24 && cutB < 24)) continue;
      const I = [ax + A.d[0] * u, az + A.d[1] * u], mid = unit(A.d[0] + B.d[0], A.d[1] + B.d[1]), k = R / Math.sin(gap / 2), C = [I[0] + mid[0] * k, I[1] + mid[1] * k];
      const at = (M, cut) => net.at(M.r, M.end ? M.r.len - cut : cut, {}), pA = at(A, cutA), pB = at(B, cutB), side = (p, m) => Math.sign(-p.tz * m[0] + p.tx * m[1]);
      out.push({ x: I[0], z: I[1], C, R, T, dA: A.d, dB: B.d, yA: pA.y, yB: pB.y, a: [I[0] + A.d[0] * T, I[1] + A.d[1] * T], b: [I[0] + B.d[0] * T, I[1] + B.d[1] * T], arms: [{ id: A.r.id, end: A.end, side: side(pA, nA), cut: cutA }, { id: B.r.id, end: B.end, side: side(pB, nB), cut: cutB }] });
    }
  }
  return out;
}

export function cornerAt(q, X, Z) {
  const dx = X - q.x, dz = Z - q.z, det = q.dA[0] * q.dB[1] - q.dA[1] * q.dB[0], u = (dx * q.dB[1] - dz * q.dB[0]) / det, v = (dz * q.dA[0] - dx * q.dA[1]) / det;
  if (u < -0.3 || v < -0.3 || u > q.T + 0.1 || v > q.T + 0.1) return null;
  const d = Math.hypot(X - q.C[0], Z - q.C[1]), t = Math.max(0, Math.min(1, 0.5 + (v - u) / (2 * q.T)));
  return { d, y: q.yA + (q.yB - q.yA) * t };
}
