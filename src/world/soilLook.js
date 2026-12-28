import { ppf } from './origin.js';
import { LAYER } from './textures.js';
import { SEEP, POOL_SPAN, POOL_LOW, DRY_DROP } from './mire.js';
import { WAKE_LAND } from './wake.js';

const LUMP = ppf(0.9);

export const SOIL_POOL = `
vec4 mireTap(vec2 xz) { return textureLod(tGround, vec3((xz + uMap.x + 0.5) / (uMap.w + 1.0), 2.0), 0.0); }
float poolOf(vec4 t) { float l = t.r * ${POOL_SPAN.toFixed(3)} - ${POOL_LOW.toFixed(3)}; return l <= -0.3 ? -1.0 : l - ${DRY_DROP.toFixed(3)} * (1.0 - min(1.0, uWet * 1.18 + 0.6 * t.g * t.g)); }
float tableOf(vec4 t, vec2 slant, float mud, float born) {
  float damp = clamp(uWet * 1.18 + 0.45 * mud, 0.0, 1.0), slope = 1.0 - sqrt(max(1.0 - dot(slant, slant), 0.0));
  return -0.02 - ${SEEP.deep.toFixed(3)} * exp(-max(uSoilC.w - born, 0.0) / ${SEEP.secs.toFixed(1)}) - 0.075 * (1.0 - t.g) * (1.0 - 0.3 * mud) - 0.26 * (1.0 - damp) - 3.5 * max(slope - 0.01, 0.0);
}
`;

export const RAIN_RINGS = `
vec3 rainRings(vec2 xz, float time, float px, float amount) {
  const float C = 0.23;
  float l = max(0.017, 2.6 * px), seen = 1.0 - smoothstep(0.045, 0.1, l), lost = 0.022 * amount;
  if (seen <= 0.0) return vec3(0.0, 0.0, lost);
  vec2 rp = xz / C, ri = floor(rp), sl = vec2(0.0);
  for (int k = 0; k < 9; k++) {
    vec2 cell = ri + vec2(float(k % 3), float(k / 3)) - 1.0, m = mod(cell, 512.0);
    vec3 q = fract(vec3(m.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33);
    float beat = time * (1.05 + 0.5 * fract((q.x + q.y) * q.z)) + 7.0 * fract((q.x + q.z) * q.y), n = floor(beat), t = beat - n;
    vec4 h = fract(vec4(q.xyz, q.x) + mod(n, 97.0) * vec4(0.7549, 0.5698, 0.3247, 0.6180)); h += dot(h, h.wzxy + 33.33); h = fract((h.xxyz + h.yzzw) * h.zywx);
    if (h.z > 0.2 + 0.8 * amount) continue;
    vec2 d = (rp - cell - 0.1 - 0.8 * h.xy) * C;
    float r = length(d), x = (r - 0.26 * t * (0.75 + 0.5 * h.w)) / l, f = 1.0 - t;
    sl += d / max(r, 0.004) * (sin(4.4 * x) * exp(-x * x * 0.55) * f * f * (0.35 + 0.65 * h.w) * smoothstep(0.0, 0.02, r));
  }
  return vec3(sl * (0.34 * seen * 0.017 / l), lost * (1.0 - seen * 0.017 / l));
}
`;

const SPLAT_LAND = `
float splatN(vec2 g) {
  vec2 i = floor(g), f = fract(g); f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7)), dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7)), dot(i + 1.0, vec2(127.1, 311.7)))) * 43758.5);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
float splatAt(vec2 xz, float dist) {
  xz = mod(xz, 64.0);
  if (dist > 60.0) return 0.0;
  float m = textureLod(tSoil, vec3((clamp(fract(xz / 64.0) * 512.0, 0.5, 511.5) + 256.0) / 1024.0, 6.0), 0.0).r;
  if (m < 0.01) return 0.0;
  float n = 0.64 * splatN(mat2(0.8, -0.6, 0.6, 0.8) * xz * 19.0) + 0.36 * splatN(mat2(0.28, -0.96, 0.96, 0.28) * xz * 53.0 + 7.0), k = 1.0 - exp(-1.6 * m);
  return mix(smoothstep(-0.07, 0.07, k - 0.14 - 0.72 * n), k, smoothstep(8.0, 22.0, dist)) * smoothstep(0.01, 0.06, m);
}
`;

export const SOIL_FRAG_PARS = `
${WAKE_LAND}${SPLAT_LAND}${RAIN_RINGS}uniform vec2 uRainT;
vec2 soWave = vec2(0.0);
float soRain = 0.0, soScum = 0.0, soMire = 0.0, soDeep = 0.0, soFlood = 0.0, soTurn = 0.0, soPress = 0.0, soWall = 0.0, soCover = 0.0, soClod = 0.0, soBog = 0.0;
vec4 soSkin = vec4(0.0);
vec3 soHue = vec3(1.0), soTone = vec3(1.0);
const vec2 LUG[4] = vec2[4](vec2(0.1775, 0.186), vec2(0.045, 0.14), vec2(0.0565, 0.12), vec2(0.163, 0.195));
const vec4 BAR[24] = vec4[24](
  vec4(0.036, 0.0, 0.0, 0.08875), vec4(0.036, 0.0345, 0.25, 0.0), vec4(0.131, 0.05, 0.0444, 0.08875), vec4(0.052, 0.029, 0.0, 0.0), vec4(0.144, 0.0, 0.1331, 0.08875), vec4(0.041, 0.0265, 0.0, 0.0),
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
  vec4 soMud = inMap ? mireTap(pL.xz) : vec4(0.0, 0.3, 0.0, 0.5);
  float soLevel = poolOf(soMud);
  float soAny = so.a + abs(so.r);
  if (soAny > 0.002) {
    if (so.r < -0.008 && wSand < 0.9) soLevel = max(soLevel, tableOf(soMud, nG.xz, sp.g, max(abs(pL.x - uSoilC.x), abs(pL.z - uSoilC.y)) < 14.5 ? soilSkin(p.xz).b : 0.0));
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
  soBog = smoothstep(0.44, 0.7, soMud.g + (nz0.g - 0.5) * 0.24) * clamp(wMud * (0.8 + 0.2 * uWet) + 0.85 * uWet * (wDirt + wSoil), 0.0, 1.0) * (1.0 - wSand);
  if (soBog > soMire) {
    float k = (soBog - soMire) / max(1.0 - soMire, 1e-3);
    wDirt *= 1.0 - k; wSoil *= 1.0 - k; wForest *= 1.0 - k; wMud = mix(wMud, 1.0, k); soMire = soBog;
  }
`;

export const SOIL_SURFACE = `
  float track = 0.0, soSheen = 0.4;
  if (inMap && uSoilC.z > 0.5) {
    vec4 wide = max(abs(pL.x - uSoilC.x), abs(pL.z - uSoilC.y)) < 236.0 ? soilFar(p.xz) : vec4(0.0);
    float away = smoothstep(34.0, 54.0, dist);
    track = mix(so.a, min(wide.a * 1.6, 1.0), away);
    c *= 1.0 - 0.2 * away * track;
    if (soMire > 0.02 && away < 1.0) {
      vec2 q = p.xz / ${ppf(0.55)}, gx = gDx / ${ppf(0.55)}, gy = gDy / ${ppf(0.55)};
      vec4 l0 = textureGrad(tNoise, q, gx, gy), l1 = textureGrad(tNoise, q * 3.0 + 0.23, gx * 3.0, gy * 3.0);
      float k = soMire * (1.0 - away), fat = l0.b * 0.6 + l1.g * 0.4, rough = smoothstep(0.35, 0.65, l0.a * 0.6 + l1.b * 0.4);
      nW = normalize(mix(nW, nG, 0.35 * k) + vec3(l0.r - 0.5 + (l1.g - 0.5) * 0.45, 0.0, l0.g - 0.5 + (l1.r - 0.5) * 0.45) * mix(0.35 - 0.13 * soBog, 0.8, soTurn) * k);
      c *= mix(1.0, 0.7 + 0.5 * fat, k); gPomAO *= mix(1.0, 0.62 + 0.6 * fat, k * 0.8);
      soSheen = mix(0.26, 0.42, rough) + 0.17 * soBog * (1.0 - soTurn) * (1.0 - 0.6 * uWet) + 0.2 * soTurn * smoothstep(-0.02, 0.02, so.r) + 0.2 * (1.0 - uWet) * (1.0 - max(soBog, smoothstep(0.3, 0.6, gd.b)));
    }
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
  float soRim = smoothstep(-0.13, -0.015, soLevel - so.r) * (1.0 - kRock);
  c *= 1.0 - 0.3 * soRim * (1.0 - gWet); gRough = mix(gRough, 0.3 + 0.25 * hgt, soRim * 0.8);
  if (soLevel - so.r > -0.03) {
    vec3 wk = wakeLand(pL.xz);
    float shoal = 1.0 - smoothstep(26.0, 70.0, dist);
    soDeep = soLevel - so.r + wk.z - shoal * ((hgt - 0.5) * 0.034 * (1.0 - 0.6 * soMire) + (nzP.a - 0.5) * 0.02);
    soFlood = smoothstep(0.0, 0.009 + 0.02 * smoothstep(40.0, 200.0, dist), soDeep);
    float murk = 1.0 - exp(-24.0 * max(soDeep, 0.0));
    vec3 brew = vec3(0.122, 0.095, 0.064) * mix(vec3(1.0), earthHue(soMud.a), 0.85);
    c = mix(c, mix(c * 0.62, brew, murk), soFlood);
    pud = max(pud, soFlood);
    gPomAO = mix(gPomAO, 1.0, soFlood * murk); gPomSh = mix(gPomSh, 1.0, soFlood * murk);
    soWave = wk.xy;
    if (uRainT.y > 0.01) { vec3 rr = rainRings(p.xz, uRainT.x, max(length(gDx), length(gDy)), uRainT.y); soWave += rr.xy; soRain = rr.z; }
    vec4 b0 = textureGrad(tNoise, p.xz / ${ppf(2.3)} + uRainT.x * vec2(0.021, 0.013), gDx / ${ppf(2.3)}, gDy / ${ppf(2.3)}), b1 = textureGrad(tNoise, p.zx / ${ppf(0.9)} - uRainT.x * vec2(0.03, 0.017), gDy / ${ppf(0.9)}, gDx / ${ppf(0.9)});
    soWave += ((b0.rg - 0.5) * 0.05 + (b1.gb - 0.5) * 0.035) * smoothstep(0.01, 0.08, soDeep);
    float scum = wakeFoam(pL.xz) * soFlood;
    if (scum > 0.01) { float lace = b1.a * 0.6 + b0.b * 0.4; scum = smoothstep(0.95 - 0.8 * scum, 1.2 - 0.8 * scum, lace) * 0.8; c = mix(c, vec3(0.36, 0.3, 0.23), scum); soScum = scum; }
  }
`;
