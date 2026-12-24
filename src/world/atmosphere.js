export const ATM = {
  Re: 6360e3, Ra: 6420e3, Hr: 8000, Hm: 1200,
  betaR: [5.8e-6, 13.5e-6, 33.1e-6],
  betaO: [0.65e-6, 1.881e-6, 0.085e-6], kO: 1.4,
  betaM: 12e-6, mieExt: 1.11, g: 0.76,
  eyeH: 400,
};

const raySphere = (oy, dx, dy, dz, ox, oz, R) => {
  const b = ox * dx + oy * dy + oz * dz;
  const c = ox * ox + oy * oy + oz * oz - R * R;
  const disc = b * b - c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  return [-b - s, -b + s];
};

function lightDepth(px, py, pz, dx, dy, dz, steps = 8) {
  const g = raySphere(py, dx, dy, dz, px, pz, ATM.Re);
  if (g && g[0] > 0) return null;
  const t = raySphere(py, dx, dy, dz, px, pz, ATM.Ra)[1];
  const ds = t / steps;
  let r = 0, m = 0;
  for (let i = 0; i < steps; i++) {
    const s = ds * (i + 0.5);
    const x = px + dx * s, y = py + dy * s, z = pz + dz * s;
    const h = Math.hypot(x, y, z) - ATM.Re;
    r += Math.exp(-h / ATM.Hr) * ds; m += Math.exp(-h / ATM.Hm) * ds;
  }
  return [r, m];
}

export function transmittance(l) {
  const od = lightDepth(0, ATM.Re + ATM.eyeH, 0, l[0], Math.max(l[1], -0.2), l[2], 32);
  if (!od) return [0, 0, 0];
  return ATM.betaR.map((b, c) => Math.exp(-((b + ATM.betaO[c] * ATM.kO) * od[0] + ATM.betaM * ATM.mieExt * od[1])));
}

const MS = { mu: 28, h: 8, top: 40000, lo: -0.25, albedo: 0.16 };
let msTable = null;
function multiScatter() {
  if (msTable) return msTable;
  const out = msTable = new Float32Array(MS.mu * MS.h * 4), dirs = [];
  for (let i = 0; i < 7; i++) for (let k = 0; k < 4; k++) {
    const y = -1 + (2 * i + 1) / 7, r = Math.sqrt(1 - y * y), a = (k + 0.5) / 4 * Math.PI;
    dirs.push([r * Math.cos(a), y, r * Math.sin(a)]);
  }
  const STEPS = 10, tau = [0, 0, 0], seen = (x, y, z, l) => {
    const od = lightDepth(x, y, z, l[0], l[1], 0, 5);
    if (!od) return null;
    for (let c = 0; c < 3; c++) tau[c] = Math.exp(-((ATM.betaR[c] + ATM.betaO[c] * ATM.kO) * od[0] + ATM.betaM * ATM.mieExt * od[1]));
    return tau;
  };
  for (let j = 0; j < MS.h; j++) for (let i = 0; i < MS.mu; i++) {
    const h0 = (j / (MS.h - 1)) ** 2 * MS.top + 1, mu = MS.lo + (1 - MS.lo) * i / (MS.mu - 1);
    const l = [Math.sqrt(Math.max(0, 1 - mu * mu)), mu], oy = ATM.Re + h0, L = [0, 0, 0], F = [0, 0, 0];
    for (const d of dirs) {
      const g = raySphere(oy, d[0], d[1], d[2], 0, 0, ATM.Re), hit = g && g[0] > 0;
      const tmax = hit ? g[0] : raySphere(oy, d[0], d[1], d[2], 0, 0, ATM.Ra)[1], T = [1, 1, 1];
      let prev = 0;
      for (let s = 0; s < STEPS; s++) {
        const f = (s + 1) / STEPS, t1 = tmax * f * f, ds = t1 - prev, t = prev + ds * 0.5;
        prev = t1;
        const x = d[0] * t, y = oy + d[1] * t, z = d[2] * t, h = Math.hypot(x, y, z) - ATM.Re;
        const er = Math.exp(-h / ATM.Hr), em = Math.exp(-h / ATM.Hm), sun = seen(x, y, z, l);
        for (let c = 0; c < 3; c++) {
          const ss = ATM.betaR[c] * er + ATM.betaM * em, st = (ATM.betaR[c] + ATM.betaO[c] * ATM.kO) * er + ATM.betaM * ATM.mieExt * em;
          const seg = Math.exp(-st * ds), w = T[c] * ss * (1 - seg) / Math.max(st, 1e-12);
          if (sun) L[c] += w * sun[c] / (4 * Math.PI);
          F[c] += w;
          T[c] *= seg;
        }
      }
      if (hit) {
        const x = d[0] * tmax, y = oy + d[1] * tmax, z = d[2] * tmax, r = Math.hypot(x, y, z), nl = (x * l[0] + y * l[1]) / r;
        const sun = nl > 0 ? seen(x / r * (ATM.Re + 1), y / r * (ATM.Re + 1), z / r * (ATM.Re + 1), l) : null;
        if (sun) for (let c = 0; c < 3; c++) L[c] += T[c] * sun[c] * nl * MS.albedo / Math.PI;
      }
    }
    for (let c = 0; c < 3; c++) out[(j * MS.mu + i) * 4 + c] = L[c] / dirs.length / (1 - F[c] / dirs.length);
    out[(j * MS.mu + i) * 4 + 3] = 1;
  }
  return out;
}

export function multiScatterData() { return { data: multiScatter(), width: MS.mu, height: MS.h }; }

function msAt(h, mu, out) {
  const T = multiScatter(), u = Math.min(1, Math.max(0, (mu - MS.lo) / (1 - MS.lo))) * (MS.mu - 1), v = Math.sqrt(Math.min(1, Math.max(0, h / MS.top))) * (MS.h - 1);
  const i = Math.min(MS.mu - 2, Math.floor(u)), j = Math.min(MS.h - 2, Math.floor(v)), fu = u - i, fv = v - j;
  for (let c = 0; c < 3; c++) {
    const a = T[(j * MS.mu + i) * 4 + c], b = T[(j * MS.mu + i + 1) * 4 + c], d = T[((j + 1) * MS.mu + i) * 4 + c], e = T[((j + 1) * MS.mu + i + 1) * 4 + c];
    out[c] = (a + (b - a) * fu) * (1 - fv) + (d + (e - d) * fu) * fv;
  }
  return out;
}

const _ms = [0, 0, 0];
export function scatter(v, l, steps = 24, noMie = false) {
  const oy = ATM.Re + ATM.eyeH;
  const top = raySphere(oy, v[0], v[1], v[2], 0, 0, ATM.Ra);
  let tmax = top[1];
  const gr = raySphere(oy, v[0], v[1], v[2], 0, 0, ATM.Re);
  if (gr && gr[0] > 0) tmax = Math.min(tmax, gr[0]);
  const mu = v[0] * l[0] + v[1] * l[1] + v[2] * l[2];
  const pr = 3 / (16 * Math.PI) * (1 + mu * mu);
  const g = ATM.g;
  const pm = noMie ? 0 : 3 / (8 * Math.PI) * ((1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * mu, 1.5));
  let odR = 0, odM = 0;
  const sR = [0, 0, 0], sM = [0, 0, 0], many = [0, 0, 0];
  let tPrev = 0;
  for (let i = 0; i < steps; i++) {
    const f = (i + 1) / steps;
    const t1 = tmax * f * f;
    const ds = t1 - tPrev;
    const s = tPrev + ds * 0.5;
    tPrev = t1;
    const x = v[0] * s, y = oy + v[1] * s, z = v[2] * s, r = Math.hypot(x, y, z);
    const h = r - ATM.Re;
    const hr = Math.exp(-h / ATM.Hr) * ds, hm = Math.exp(-h / ATM.Hm) * ds;
    odR += hr; odM += hm;
    msAt(h, (x * l[0] + y * l[1] + z * l[2]) / r, _ms);
    const ld = lightDepth(x, y, z, l[0], l[1], l[2]);
    for (let c = 0; c < 3; c++) {
      const k = ATM.betaR[c] + ATM.betaO[c] * ATM.kO, m = ATM.betaM * ATM.mieExt;
      many[c] += Math.exp(-(k * (odR - hr * 0.5) + m * (odM - hm * 0.5))) * (ATM.betaR[c] * hr + ATM.betaM * hm) * _ms[c];
      if (!ld) continue;
      const a = Math.exp(-(k * (odR - hr * 0.5 + ld[0]) + m * (odM - hm * 0.5 + ld[1])));
      sR[c] += a * hr; sM[c] += a * hm;
    }
  }
  return toSrgb([0, 1, 2].map(c => sR[c] * ATM.betaR[c] * pr + sM[c] * ATM.betaM * pm + many[c]));
}

const SPREAD = [0.15, 0.13, 0.93];
const toSrgb = (c) => {
  const r = c[0] + SPREAD[0] * c[2], g = c[1] + SPREAD[1] * c[2], b = SPREAD[2] * c[2], x = Math.log(Math.max(r, 1e-20) / Math.max(b, 1e-20));
  return [r, Math.min(g, Math.sqrt(Math.max(r * b, 0)) * 1.03 * (x < 0 ? 1 + 0.06 * x : 1 + 0.01 * x + 0.055 * x * x)), b];
};

export const ATMOSPHERE_GLSL = `
const float A_Re = ${ATM.Re.toFixed(1)};
const float A_Ra = ${ATM.Ra.toFixed(1)};
const float A_Hr = ${ATM.Hr.toFixed(1)};
const float A_Hm = ${ATM.Hm.toFixed(1)};
const vec3 A_betaR = vec3(${ATM.betaR.map(b => b.toExponential(3)).join(', ')});
const vec3 A_betaO = vec3(${ATM.betaO.map(b => (b * ATM.kO).toExponential(3)).join(', ')});
const float A_betaM = ${ATM.betaM.toExponential(3)};
const float A_mieExt = ${ATM.mieExt.toFixed(3)};
const float A_g = ${ATM.g.toFixed(3)};
const float A_eyeH = ${ATM.eyeH.toFixed(1)};
uniform sampler2D tMulti;
vec3 aMulti(float h, float mu) {
  vec2 u = vec2(clamp((mu - ${MS.lo.toFixed(3)}) / ${(1 - MS.lo).toFixed(3)}, 0.0, 1.0), sqrt(clamp(h / ${MS.top.toFixed(1)}, 0.0, 1.0)));
  return textureLod(tMulti, (u * vec2(${(MS.mu - 1).toFixed(1)}, ${(MS.h - 1).toFixed(1)}) + 0.5) / vec2(${MS.mu.toFixed(1)}, ${MS.h.toFixed(1)}), 0.0).rgb;
}
vec2 aRaySphere(vec3 o, vec3 d, float R) {
  float b = dot(o, d);
  float c = dot(o, o) - R * R;
  float disc = b * b - c;
  if (disc < 0.0) return vec2(-1.0, -1.0);
  float s = sqrt(disc);
  return vec2(-b - s, -b + s);
}
bool aLightDepth(vec3 p, vec3 l, out vec2 od) {
  od = vec2(0.0);
  vec2 g = aRaySphere(p, l, A_Re);
  if (g.x > 0.0) return false;
  float t = aRaySphere(p, l, A_Ra).y;
  float ds = t / 8.0;
  for (int i = 0; i < 8; i++) {
    vec3 q = p + l * (ds * (float(i) + 0.5));
    float h = length(q) - A_Re;
    od += vec2(exp(-h / A_Hr), exp(-h / A_Hm)) * ds;
  }
  return true;
}
vec3 aScatter(vec3 v, vec3 l, float mieScale) {
  vec3 o = vec3(0.0, A_Re + A_eyeH, 0.0);
  float tmax = aRaySphere(o, v, A_Ra).y;
  vec2 gr = aRaySphere(o, v, A_Re);
  if (gr.x > 0.0) tmax = min(tmax, gr.x);
  float mu = dot(v, l);
  float pr = 3.0 / (16.0 * 3.14159265) * (1.0 + mu * mu);
  float g = A_g;
  float pm = 3.0 / (8.0 * 3.14159265) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  vec2 od = vec2(0.0);
  vec3 sR = vec3(0.0), sM = vec3(0.0), many = vec3(0.0);
  float tPrev = 0.0;
  const int STEPS = 32;
  for (int i = 0; i < STEPS; i++) {
    float f = float(i + 1) / float(STEPS);
    float t1 = tmax * f * f;
    float ds = t1 - tPrev;
    float s = tPrev + ds * 0.5;
    tPrev = t1;
    vec3 p = o + v * s;
    float r = length(p), h = r - A_Re;
    float hr = exp(-h / A_Hr) * ds, hm = exp(-h / A_Hm) * ds;
    od += vec2(hr, hm) * 0.5;
    vec3 Tv = exp(-((A_betaR + A_betaO) * od.x + A_betaM * A_mieExt * od.y));
    many += Tv * (A_betaR * hr + A_betaM * hm) * aMulti(h, dot(p, l) / r);
    vec2 ld;
    if (aLightDepth(p, l, ld)) {
      vec3 a = Tv * exp(-((A_betaR + A_betaO) * ld.x + A_betaM * A_mieExt * ld.y));
      sR += a * hr; sM += a * hm;
    }
    od += vec2(hr, hm) * 0.5;
  }
  vec3 c = sR * A_betaR * pr + sM * A_betaM * pm * mieScale + many;
  c = vec3(c.r + ${SPREAD[0]} * c.b, c.g + ${SPREAD[1]} * c.b, ${SPREAD[2]} * c.b);
  float x = log(max(c.r, 1e-20) / max(c.b, 1e-20));
  c.g = min(c.g, sqrt(max(c.r * c.b, 0.0)) * 1.03 * (x < 0.0 ? 1.0 + 0.06 * x : 1.0 + 0.01 * x + 0.055 * x * x));
  return c;
}
`;
