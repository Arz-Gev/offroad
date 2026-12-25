import { ppf } from './origin.js';

const LUMP = ppf(0.9);

export const SOIL_FRAG_PARS = `
float soTurn = 0.0, soPress = 0.0;
float lugBar(vec2 p, vec2 h, float s) { vec2 d = abs(p) - h; return 1.0 - smoothstep(-s, s, max(d.x, d.y)); }
float lugRep(float x, float p) { return mod(x, p) - 0.5 * p; }
const vec2 LUG[4] = vec2[4](vec2(0.12, 0.133), vec2(0.04, 0.14), vec2(0.056, 0.12), vec2(0.16, 0.195));
float lugs(int style, vec2 m, float s) {
  float w = LUG[style].y, a = abs(m.x), side = m.x < 0.0 ? 0.0 : 1.0;
  if (style == 0) {
    float y = m.y + side * 0.06, k = a;
    float g = max(lugBar(vec2(k - 0.088, lugRep(y + k * 0.12, 0.12)), vec2(0.0425, 0.037), s), lugBar(vec2(k - 0.129, lugRep(y, 0.12)), vec2(0.012, 0.028), s));
    vec2 c = vec2(k - 0.022, lugRep(y + 0.055, 0.12));
    return max(g, lugBar(vec2(c.x * 0.92 - c.y * 0.39, c.x * 0.39 + c.y * 0.92), vec2(0.024, 0.022), s));
  }
  if (style == 1) {
    float x = a / w, rib = max(lugBar(vec2(x - 0.2, 0.0), vec2(0.15, 1.0), s * 5.0), lugBar(vec2(x - 0.6, 0.0), vec2(0.15, 1.0), s * 5.0));
    float sipe = lugBar(vec2(0.0, lugRep(m.y + a * 0.35, 0.04)), vec2(1.0, 0.0024), s);
    return max(rib * (1.0 - 0.8 * sipe), lugBar(vec2(x - 0.92, lugRep(m.y + side * 0.02, 0.04) / w), vec2(0.09, 0.0145 / w), s * 6.0));
  }
  if (style == 2) {
    float x = m.x / w * 1.5, row = floor(x + 0.5);
    return lugBar(vec2((x - row) * w / 1.5, lugRep(m.y + row * 0.019 + (x - row) * 0.012, 0.056)), vec2(w * 0.27, 0.019), s);
  }
  return lugBar(vec2(a - w * 0.56, lugRep(m.y + a * 0.95 + side * 0.08, 0.16)), vec2(w * 0.46, 0.03), s);
}
vec3 treadAt(vec2 xz, float px, out float seen) {
  vec2 g = xz * 32.0, ci = floor(g + 0.5), dl = (g - ci) / 32.0;
  vec4 t = texelFetch(tSoil, ivec3(ivec2(ci) & 1023, 1), 0);
  seen = fract(t.w + 1e-4);
  if (seen < 0.02) return vec3(0.0);
  int style = int(t.w + 1e-4);
  vec2 d = vec2(cos(t.z), sin(t.z)), r = vec2(-d.y, d.x), m = vec2(t.y + dot(dl, r), t.x * LUG[style].x + dot(dl, d));
  float s = max(0.003, 0.8 * px), e = max(0.004, px), h = lugs(style, m, s);
  vec2 q = vec2(lugs(style, m + vec2(e, 0.0), s) - h, lugs(style, m + vec2(0.0, e), s) - h) / e;
  return vec3(r * q.x + d * q.y, h);
}
`;

export const SOIL_WEIGHTS = `
  float soAny = so.a + abs(so.r);
  if (soAny > 0.002) {
    soTurn = smoothstep(0.46, 0.8, so.a + (nz0.g - 0.5) * 0.12); soPress = min(so.a * 2.3, 1.0);
    wForest *= 1.0 - max(soTurn, soPress * 0.35);
    wSoil += soTurn * max(0.0, 1.0 - wDirt - wMud - wSand - wForest - wSoil);
    nG = normalize(vec3(nG.x - so.y * nG.y, nG.y, nG.z - so.z * nG.y));
  }
`;

export const SOIL_SURFACE = `
  float track = 0.0;
  if (inMap && uSoilC.z > 0.5) {
    vec4 wide = max(abs(pL.x - uSoilC.x), abs(pL.z - uSoilC.y)) < 236.0 ? textureLod(tSoil, vec3((p.xz * 2.0 - 0.0625) / 1024.0, 3.0), 0.0) : vec4(0.0);
    float away = smoothstep(34.0, 54.0, dist);
    track = mix(so.a, min(wide.a * 1.6, 1.0), away);
    c *= 1.0 - 0.2 * away * track;
    if (soAny > 0.002) {
      float dig = so.r - wide.r, near = 1.0 - away;
      c *= 1.0 - near * (0.09 * soPress + 0.17 * soTurn * (1.0 - 0.35 * wSand));
      gPomAO *= mix(1.0, clamp(1.0 + min(dig, 0.0) * 8.0, 0.42, 1.0), near);
      float px = max(length(gDx), length(gDy)), det = (1.0 - smoothstep(0.012, 0.034, px)) * (1.0 - smoothstep(12.0, 15.0, dist)) * step(max(abs(pL.x - uSoilC.x), abs(pL.z - uSoilC.y)), 14.5);
      nW = normalize(mix(nW, nG, 0.45 * soPress * near));
      float crumb = soTurn * smoothstep(-0.02, 0.012, so.r) * near;
      if (crumb > 0.02) {
        vec2 q = p.xz / ${LUMP}, gx = gDx / ${LUMP}, gy = gDy / ${LUMP};
        vec4 l0 = textureGrad(tNoise, q, gx, gy), l1 = textureGrad(tNoise, q * 3.0 + 0.37, gx * 3.0, gy * 3.0);
        nW = normalize(nW + vec3(l0.r - 0.5 + (l1.g - 0.5) * 0.8, 0.0, l0.g - 0.5 + (l1.b - 0.5) * 0.8) * 1.1 * crumb);
        float pit = l0.b * 0.55 + l1.r * 0.45;
        gPomAO *= mix(1.0, 0.5 + 0.9 * pit, crumb); c *= mix(1.0, 0.74 + 0.4 * pit, crumb);
        nn.b = mix(nn.b, 0.95, crumb);
      }
      if (det > 0.0) {
        float seen;
        vec3 t = treadAt(p.xz, px, seen);
        float on = det * seen * (1.0 - 0.6 * wRock), deep = 0.006 + 0.006 * wMud + 0.004 * wSand;
        nW = normalize(nW + vec3(t.x, 0.0, t.y) * deep * on);
        gPomAO *= 1.0 - 0.34 * t.z * on;
        c *= 1.0 - 0.14 * t.z * on;
        #if NUM_SUN_LIGHTS > 0
        vec3 sw = (vec4(sunLights[0].direction, 0.0) * viewMatrix).xyz;
        float flatL = max(length(sw.xz), 1e-3), rise = max(sw.y, 0.02) / flatL, hid = 0.0;
        vec2 sd = sw.xz / flatL;
        for (int i = 1; i <= 4; i++) { float s = 0.012 * float(i * i) + 0.02; hid = max(hid, soilNear(p.xz + sd * s).r - so.r - s * rise); }
        gPomSh *= 1.0 - 0.9 * smoothstep(0.001, 0.014, hid) * det;
        #endif
      }
    }
  }
`;

export const SOIL_WATER = `
  if (so.r < -0.012) {
    float fill = smoothstep(0.014, 0.05, -so.r - 0.018 * nz0.b) * smoothstep(0.4, 0.85, uWet * 0.95 + wMud * smoothstep(0.35, 0.8, gd.b));
    pud = max(pud, fill * (1.0 - wSand) * (1.0 - kRock) * smoothstep(0.12, 0.04, slope));
  }
`;
