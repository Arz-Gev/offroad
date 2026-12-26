import { ppf } from './origin.js';
import { LAYER } from './textures.js';
import { SEEP } from './soil.js';

const LUMP = ppf(0.9);

export const SOIL_POOL = `
float mireAt(vec2 p) { return smoothstep(0.42, 0.74, textureLod(tNoise, p / ${ppf(4.5)} + 0.71, 0.0).b + (0.5 - textureLod(tNoise, p / ${ppf(97)} + 0.3, 0.0).g) * 0.2); }
float poolAt(vec2 p, vec2 slant, float mud, float born) {
  float damp = clamp(uWet * 1.18 + 0.45 * mud, 0.0, 1.0), slope = 1.0 - sqrt(max(1.0 - dot(slant, slant), 0.0));
  return -0.02 - ${SEEP.deep.toFixed(3)} * exp(-max(uSoilC.w - born, 0.0) / ${SEEP.secs.toFixed(1)}) - 0.075 * (1.0 - mireAt(p)) * (1.0 - 0.3 * mud) - 0.26 * (1.0 - damp) - 3.5 * max(slope - 0.01, 0.0);
}
`;

export const SOIL_FRAG_PARS = `
float soMire = 0.0, soDeep = 0.0, soFlood = 0.0, soTurn = 0.0, soPress = 0.0, soWall = 0.0, soCover = 0.0, soClod = 0.0;
vec4 soSkin = vec4(0.0);
vec3 soHue = vec3(1.0), soTone = vec3(1.0);
const vec2 LUG[4] = vec2[4](vec2(0.12, 0.133), vec2(0.045, 0.14), vec2(0.0565, 0.12), vec2(0.163, 0.195));
const vec4 BAR[24] = vec4[24](
  vec4(0.088, 0.12, 0.01056, 0.06), vec4(0.0425, 0.037, 0.0, 0.0), vec4(0.129, 0.0, 0.0, 0.06), vec4(0.012, 0.028, 0.0, 0.0), vec4(0.022, 0.0, 0.055, 0.06), vec4(0.024, 0.022, 0.39, 0.0),
  vec4(0.0, 0.2, 0.0225, 0.0), vec4(0.019, 0.0155, 0.0, 1.0), vec4(0.0505, -0.15, 0.0112, 0.0225), vec4(0.0225, 0.0155, 0.0, 0.0), vec4(0.1065, 0.0, 0.018, 0.0225), vec4(0.0275, 0.0162, 0.0, 0.0),
  vec4(0.0285, 0.08, 0.02825, 0.02825), vec4(0.0225, 0.019, 0.0, 0.0), vec4(0.0845, 0.0, 0.0045, 0.02825), vec4(0.0265, 0.0188, 0.0, 0.0), vec4(0.0), vec4(-1.0, -1.0, 0.0, 0.0),
  vec4(0.1092, -0.95, -0.10374, 0.08), vec4(0.0897, 0.03, 0.0, 0.0), vec4(0.0), vec4(-1.0, -1.0, 0.0, 0.0), vec4(0.0), vec4(-1.0, -1.0, 0.0, 0.0));
vec3 treadAt(vec2 xz, float px, out float seen) {
  vec2 g = xz * 32.0, ci = floor(g + 0.5), dl = (g - ci) / 32.0;
  vec4 t = texelFetch(tSoil, ivec3(ivec2(ci) & 1023, 1), 0);
  seen = fract(t.w + 1e-4);
  if (seen < 0.02) return vec3(0.0);
  int style = int(t.w + 1e-4);
  vec2 d = vec2(cos(t.z), sin(t.z)), r = vec2(-d.y, d.x), m = vec2(t.y + dot(dl, r), t.x * LUG[style].x + dot(dl, d));
  float s = max(0.003, 0.8 * px), e = max(0.004, px), pitch = LUG[style].x;
  vec3 x = m.x + vec3(0.0, e, 0.0), y = m.y + vec3(0.0, 0.0, e), side = step(0.0, x), h = vec3(0.0);
  for (int i = 6 * style; i < 6 * style + 6; i += 2) {
    vec4 a = BAR[i], b = BAR[i + 1];
    vec3 u = mix(abs(x), x, b.w) - a.x, v = mod(y + side * a.w + a.z + u * a.y, pitch) - 0.5 * pitch;
    float c = sqrt(1.0 - b.z * b.z);
    h = max(h, 1.0 - smoothstep(-s, s, max(abs(u * c - v * b.z) - b.x, abs(u * b.z + v * c) - b.y)));
  }
  return vec3((r * (h.y - h.x) + d * (h.z - h.x)) / e, h.x);
}
`;

export const SOIL_WEIGHTS = `
  float soAny = so.a + abs(so.r);
  if (soAny > 0.002) {
    if (so.r < -0.008) {
      soDeep = max(poolAt(p.xz, nG.xz, sp.g, max(abs(pL.x - uSoilC.x), abs(pL.z - uSoilC.y)) < 14.5 ? soilSkin(p.xz).b : 0.0) - so.r, 0.0) * (1.0 - wSand);
      soFlood = smoothstep(0.0, 0.007, soDeep); so.yz *= 1.0 - soFlood;
    }
    vec2 soD = abs(pL.xz - uSoilC.xy);
    float soK = 1.0 - smoothstep(11.5, 14.5, max(soD.x, soD.y));
    if (soK > 0.0) {
      soSkin = soilSkin(p.xz) * soK;
      if (soSkin.r > 0.004) {
        float t = uTile[${LAYER.clods}], gk = gVar * 7.0;
        float lift = textureGrad(tAlb, vec3(p.xz * t + (uDetail > 0.5 ? sin(vec2(3.0, 7.0) * floor(gk + 0.5)) : vec2(0.0)), ${LAYER.clods}.0), gDx * t, gDy * t).a;
        soCover = smoothstep(0.0, 0.14, lift - 1.0 + min(soSkin.r * 5.5, 1.2));
      }
    }
    soTurn = max(smoothstep(0.46, 0.8, so.a + (nz0.g - 0.5) * 0.12), soCover); soPress = min(so.a * 2.3, 1.0);
    soWall = smoothstep(0.4, 0.85, length(so.yz)) * (1.0 - smoothstep(9.0, 14.0, dist));
    wForest *= 1.0 - max(soTurn, soPress * 0.35);
    wSoil += soTurn * max(0.0, 1.0 - wDirt - wMud - wSand - wForest - wSoil);
    vec3 hue = uAvg[1] * wDirt + uAvg[3] * wMud + uAvg[4] * wSand + uAvg[6] * max(1.0 - wDirt - wMud - wSand, 0.0);
    soHue = mix(vec3(0.9), hue / max(uAvg[${LAYER.clods}], vec3(0.02)), 0.8);
    float bare = 0.5 * soTurn * wDirt;
    wDirt -= bare; wSoil += bare;
    soMire = max(soTurn, smoothstep(0.1, 0.45, so.a) * 0.85) * clamp(uWet * 1.35 + wMud * (0.45 + 0.5 * smoothstep(0.3, 0.6, gd.b)), 0.0, 1.0) * (1.0 - wSand);
    soTone = mix(vec3(1.0), 0.8 * hue / max(uAvg[3], vec3(0.02)), 0.75);
    soClod = soCover * (1.0 - 0.9 * wSand) * (1.0 - 0.35 * wMud) * (1.0 - 0.85 * soMire);
    wDirt *= 1.0 - soMire; wForest *= 1.0 - soMire; wSoil *= 1.0 - soMire; wMud = mix(wMud, 1.0, soMire);
    wDirt *= 1.0 - soClod; wMud *= 1.0 - soClod; wForest *= 1.0 - soClod; wSoil *= 1.0 - soClod;
    nG = normalize(vec3(nG.x - so.y * nG.y, nG.y, nG.z - so.z * nG.y));
  }
`;

export const SOIL_SURFACE = `
  float track = 0.0, soSheen = 0.4;
  if (inMap && uSoilC.z > 0.5) {
    vec4 wide = max(abs(pL.x - uSoilC.x), abs(pL.z - uSoilC.y)) < 236.0 ? soilFar(p.xz) : vec4(0.0);
    float away = smoothstep(34.0, 54.0, dist);
    track = mix(so.a, min(wide.a * 1.6, 1.0), away);
    c *= 1.0 - 0.2 * away * track;
    if (soAny > 0.002) {
      float dig = so.r - wide.r, near = 1.0 - away;
      c *= 1.0 - near * (0.09 * soPress + 0.17 * soTurn * (1.0 - 0.35 * wSand));
      gPomAO *= mix(1.0, clamp(1.0 + min(dig, 0.0) * 7.0, 0.34, 1.0), near);
      float deepK = smoothstep(0.015, 0.14, -so.r) * soTurn * near;
      c = mix(c, c * mix(vec3(0.74, 0.7, 0.66), vec3(0.72, 0.7, 0.68), wSand), deepK);
      float px = max(length(gDx), length(gDy)), det = (1.0 - smoothstep(0.012, 0.034, px)) * (1.0 - smoothstep(12.0, 15.0, dist)) * step(max(abs(pL.x - uSoilC.x), abs(pL.z - uSoilC.y)), 14.5);
      nW = normalize(mix(nW, nG, 0.45 * soPress * near));
      c *= mix(vec3(1.0), soTone, soMire * near);
      float crumb = soTurn * (1.0 - soClod) * (1.0 - soMire) * smoothstep(-0.02, 0.012, so.r) * near;
      if (crumb > 0.02) {
        vec2 q = p.xz / ${LUMP}, gx = gDx / ${LUMP}, gy = gDy / ${LUMP};
        vec4 l0 = textureGrad(tNoise, q, gx, gy), l1 = textureGrad(tNoise, q * 3.0 + 0.37, gx * 3.0, gy * 3.0);
        nW = normalize(nW + vec3(l0.r - 0.5 + (l1.g - 0.5) * 0.8, 0.0, l0.g - 0.5 + (l1.b - 0.5) * 0.8) * 1.1 * crumb);
        float pit = l0.b * 0.55 + l1.r * 0.45;
        gPomAO *= mix(1.0, 0.5 + 0.9 * pit, crumb); c *= mix(1.0, 0.74 + 0.4 * pit, crumb);
        nn.b = mix(nn.b, 0.95, crumb);
      }
      if (soMire > 0.02 && near > 0.0) {
        vec2 q = p.xz / ${ppf(0.55)}, gx = gDx / ${ppf(0.55)}, gy = gDy / ${ppf(0.55)};
        vec4 l0 = textureGrad(tNoise, q, gx, gy), l1 = textureGrad(tNoise, q * 3.0 + 0.23, gx * 3.0, gy * 3.0);
        float k = soMire * near, fat = l0.b * 0.6 + l1.g * 0.4, rough = smoothstep(0.35, 0.65, l0.a * 0.6 + l1.b * 0.4);
        nW = normalize(mix(nW, nG, 0.35 * k) + vec3(l0.r - 0.5 + (l1.g - 0.5) * 0.45, 0.0, l0.g - 0.5 + (l1.r - 0.5) * 0.45) * mix(0.35, 0.8, soTurn) * k);
        c *= mix(1.0, 0.7 + 0.5 * fat, k); gPomAO *= mix(1.0, 0.62 + 0.6 * fat, k * 0.8);
        soSheen = mix(0.26, 0.42, rough) + 0.2 * soTurn * smoothstep(-0.02, 0.02, so.r) + 0.2 * (1.0 - uWet) * (1.0 - smoothstep(0.3, 0.6, gd.b));
      }
      if (det > 0.0) {
        float seen;
        vec3 t = treadAt(p.xz, px, seen);
        float on = det * seen * (1.0 - 0.6 * wRock), deep = 0.006 + 0.007 * wMud + 0.004 * wSand;
        nW = normalize(nW + vec3(t.x, 0.0, t.y) * deep * on);
        gPomAO *= 1.0 - 0.34 * t.z * on;
        c *= 1.0 - 0.14 * t.z * on;
        #if NUM_SUN_LIGHTS > 0
        vec3 sw = (vec4(sunLights[0].direction, 0.0) * viewMatrix).xyz;
        float flatL = max(length(sw.xz), 1e-3), rise = max(sw.y, 0.02) / flatL, hid = 0.0;
        vec2 sd = sw.xz / flatL;
        for (int i = 1; i <= (dig < -0.03 ? 7 : 4); i++) { float s = 0.012 * float(i * i) + 0.02; hid = max(hid, soilNear(p.xz + sd * s).r - so.r - s * rise); }
        gPomSh *= 1.0 - 0.9 * smoothstep(0.001, 0.014, hid) * det;
        #endif
        if (soSkin.g > 0.01) {
          float lug = mix(0.5, t.z, seen), wetm = smoothstep(0.02, 0.35, soSkin.g * (0.25 + 0.95 * lug) * (0.6 + 0.8 * nz0.b) - 0.06) * det;
          c = mix(c, vec3(0.105, 0.078, 0.052) * (0.8 + 0.4 * nz0.a), 0.9 * wetm);
          nn.b = mix(nn.b, 0.62, wetm);
          nW = normalize(nW + vec3(t.x, 0.0, t.y) * 0.006 * wetm);
        } else if (soSkin.g < -0.01) c *= 1.0 + 0.62 * soSkin.g * det * (0.45 + 0.55 * hgt);
      }
    }
  }
`;

export const SOIL_WATER = `
  gRough = mix(gRough, soSheen, soMire * (1.0 - smoothstep(34.0, 54.0, dist)));
  pud = mix(pud, 0.0, smoothstep(0.003, 0.012, abs(so.r)) * (1.0 - soFlood));
  if (soFlood > 0.0) {
    float thick = 1.0 - exp(-38.0 * soDeep);
    c = mix(c, (0.35 * c + 0.65 * vec3(0.12, 0.092, 0.062)), thick * soFlood);
    pud = max(pud, soFlood * (1.0 - kRock));
    gPomAO = mix(gPomAO, 1.0, soFlood); gPomSh = mix(gPomSh, 1.0, soFlood * thick);
  }
`;
