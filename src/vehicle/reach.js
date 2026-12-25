export class Reach {
  constructor() { this.h = -1; this.im = 0; this.e = new Float64Array(6); this.n = 0; }

  of(b) {
    if (this.h === b.handle) return this;
    this.h = b.handle; this.n = 0;
    this.im = b.invMass();
    const m = b.effectiveWorldInvInertia().elements;
    for (let i = 0; i < 6; i++) this.e[i] = m[i];
    return this;
  }

  along(x, y, z, n) {
    const e = this.e, a = y * n.z - z * n.y, b = z * n.x - x * n.z, c = x * n.y - y * n.x;
    return this.im + e[0] * a * a + e[3] * b * b + e[5] * c * c + 2 * (e[1] * a * b + e[2] * a * c + e[4] * b * c);
  }

  clear() { this.h = -1; }
}
