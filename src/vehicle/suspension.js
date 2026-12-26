export function axleShares(P) {
  const A = P.axles, n = A.length;
  if (n === 2) { const L = P.wheelbase, f = (L / 2 - P.com[2]) / L; return [f, 1 - f]; }
  const zm = A.reduce((s, a) => s + a.z, 0) / n;
  const Szz = A.reduce((s, a) => s + (a.z - zm) ** 2, 0);
  return A.map(a => 1 / n + (P.com[2] - zm) * (a.z - zm) / Szz);
}

export function wholeMass(P) {
  let m = P.bodyMass, y = m * P.com[1], z = m * P.com[2];
  for (const a of P.axles) { m += a.mass; y += a.mass * P.tire.radius; z += a.mass * a.z; }
  return [m, m > 0 ? P.com[0] * P.bodyMass / m : 0, y / m, z / m];
}

export const wheelName = (i, nA) => nA === 2 ? ['FL', 'FR', 'RL', 'RR'][i] : `${(i >> 1) + 1}${i % 2 ? 'R' : 'L'}`;
export const cornerName = (a, side, nA) => wheelName(2 * a + (side > 0 ? 1 : 0), nA);

export function steerRefLength(P) {
  const S = P.steer;
  if (S.centreZ === undefined) return P.wheelbase;
  const first = P.axles.find(a => a.steered);
  return S.centreZ - first.z;
}
export function ackermann(P, a, d, L0 = steerRefLength(P)) {
  const ap = P.axles[a];
  if (!ap.steered) return [0, 0];
  const La = P.steer.centreZ === undefined ? P.wheelbase : P.steer.centreZ - ap.z;
  if (Math.abs(d) < 1e-4) { const k = d * (La / L0); return [k, k]; }
  const T = P.steer.kingpinTrack;
  const Rt = L0 / Math.tan(Math.abs(d));
  const inner = Math.atan(La / (Rt - T / 2)), outer = Math.atan(La / (Rt + T / 2));
  const s = Math.sign(d);
  return s > 0 ? [outer * s, inner * s] : [inner * s, outer * s];
}

export function cornerKin(P, ap, R) {
  const q = (ap.rcHeight || 0) / (P.track / 2), g = ap.camberGain || 0, c0 = ap.kinC0 || 0;
  return { q, g, c0, hubOut: q + R * g };
}
