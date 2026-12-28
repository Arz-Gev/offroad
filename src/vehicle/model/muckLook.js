import * as THREE from 'three';

export class MuckLook {
  constructor() {
    this.uniforms = {
      uMuck: { value: new THREE.Vector4(0, 1, 0, 0) }, uMuckZ: { value: new THREE.Vector4(0, 0, 0, 1) }, uMuckM: { value: new THREE.Matrix4() }, uMuckR: { value: new THREE.Matrix3() },
      uDirt: { value: 0.25 }, uMudWet: { value: 0 }, uEarth: { value: new THREE.Vector3(1, 1, 1) },
    };
  }

  seat(hull, layer, low) {
    this.uniforms.uMuck.value.set(layer, 1 / hull.cell, hull.y0, hull.zc);
    this.uniforms.uMuckZ.value.set(hull.front, hull.rear, low, 0.5 * hull.half);
  }

  place(root) { this.uniforms.uMuckR.value.setFromMatrix4(root.matrixWorld); this.uniforms.uMuckM.value.copy(root.matrixWorld).invert(); }
}

export const MUCK = `
#define TK_MUCK
uniform vec4 uMuck, uMuckZ;
uniform mat3 uMuckR;
uniform float uDirt, uMudWet;
uniform vec3 uEarth;
float tkFilm = 0.0, tkMud = 0.0, tkCover = 0.0;
vec2 tkMudS = vec2(0.0);
vec3 mkLean = vec3(0.0), mkTone = vec3(0.27, 0.215, 0.15);
float mkH = 0.0, mkD = 0.0, mkWet = 0.0;
void mkFace(vec2 q, float layer, vec3 U, vec3 V, float k, float lod) {
  q /= 512.0;
  vec4 a = textureLod(tTk, vec3(q, uMuck.x + layer), lod), b = textureLod(tTk, vec3(q, uMuck.x + layer + 4.0), lod);
  vec2 s = (a.gb * 255.0 - 128.0) / 127.0;
  mkH += k * a.r * a.r * 40.0; mkLean += k * (U * s.x + V * s.y); mkWet += k * a.a;
  mkD += k * b.a; mkTone += k * b.rgb * b.rgb;
}
void mkRead(vec3 p, vec3 n) {
  vec3 dx = dFdx(p) * uMuck.y, dy = dFdy(p) * uMuck.y, w = abs(n);
  float lod = clamp(0.5 * log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-6)) - 0.3, uMuckZ.z, 3.0);
  w = max(w / max(w.x, max(w.y, w.z)) - 0.72, 0.0);
  w /= w.x + w.y + w.z;
  float u = (p.z - uMuck.w) * uMuck.y + 256.0, v = min((p.y - uMuck.z) * uMuck.y, 253.0), x = p.x * uMuck.y + 128.0;
  mkTone = vec3(0.0);
  if (w.x > 0.0) mkFace(vec2(u, v + (n.x > 0.0 ? 256.0 : 0.0)), n.x * p.x > 0.0 && abs(p.x) > uMuckZ.w ? 0.0 : 1.0, vec3(0.0, 0.0, 1.0), vec3(0.0, 1.0, 0.0), w.x, lod);
  if (w.y > 0.0) mkFace(vec2(u, x + (n.y > 0.0 ? 0.0 : 256.0)), 2.0, vec3(0.0, 0.0, 1.0), vec3(1.0, 0.0, 0.0), w.y, lod);
  if (w.z > 0.0) mkFace(vec2(x + (n.z > 0.0 ? 256.0 : 0.0), v + ((n.z < 0.0 ? p.z < uMuckZ.x : p.z > uMuckZ.y) ? 0.0 : 256.0)), 3.0, vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), w.z, lod);
}
void tkLay(vec4 t, float amount, inout float tone) {
  float m = smoothstep(0.0, 0.08, amount - 0.08 - 0.72 * t.a);
  if (m > tkMud) { tone = mix(tone, t.b, m); tkMudS = mix(tkMudS, t.rg * 2.0 - 1.0, m); tkMud = m; }
}
float mkCrack(vec2 p, float dry) {
  vec2 i = floor(p), f = fract(p);
  float a = 9.0, b = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), c = i + g, r = g + fract(sin(vec2(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)))) * 43758.5) - f;
    float d = dot(r, r);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return dry * (1.0 - smoothstep(0.03, 0.16, sqrt(b) - sqrt(a)));
}
void tkDirt(vec3 p, vec3 n, float nv, float k, float on, out vec3 tone, out float rough) {
  vec4 wide = tkTap(8.0, 0.37);
  tone = vec3(0.0); rough = 0.95;
  if (uMuck.x > 0.0 && on > 0.5) mkRead(p, n);
  else { mkH = uDirt * uDirt * 1.6 * (0.3 + 1.4 * wide.g); mkD = min(1.0, uDirt * (0.5 + 0.5 * wide.g)); mkWet = uMudWet; mkTone = uEarth * vec3(0.24, 0.185, 0.128); }
  mkH *= k; mkD *= k;
  if (mkH < 0.01 && mkD < 0.004) return;
  vec4 near = tkTap(8.0, 2.3);
  float up = smoothstep(0.45, 0.95, n.y), fine = mix(near.b, 0.2 + 0.6 * near.a, up), film = mkD * (1.0 - 0.45 * mkWet * step(mkH, 0.3));
  tkFilm = (1.0 - exp(-film * (0.9 + 1.7 * film) * (0.55 + 0.9 * fine) / nv)) * 0.95;
  float t = 0.5;
  tkLay(tkTap(9.0, 2.9), 1.0 - exp(-mkH * 1.6), t);
  if (mkH > 1.5) tkLay(tkTap(11.0, 1.17), smoothstep(1.5, 7.0, mkH), t);
  float wet = mkWet * tkMud, thick = smoothstep(1.0, 5.0, mkH), px = max(length(tkQx), length(tkQy)), split = 0.0;
  if (mkH > 1.6 && mkWet < 0.35 && px < 0.012) split = mkCrack(tkQ * 27.0, smoothstep(0.35, 0.08, mkWet) * smoothstep(1.6, 4.0, mkH) * smoothstep(0.012, 0.004, px)) * tkMud;
  tkMudS *= 1.0 - 0.45 * thick * mkWet;
  tone = mix(mkTone * (0.92 + 0.36 * fine), mkTone * (0.62 + 0.72 * t) * (1.0 - 0.6 * wet) * (1.0 - 0.6 * split), tkMud);
  rough = mix(mix(0.96, 0.6, mkWet), mix(0.94, 0.28, smoothstep(0.35, 1.0, wet)), tkMud);
  tkCover = max(tkFilm, tkMud * 0.985);
}
vec3 mkRelief(vec3 normal) {
  if (tkMud <= 0.0) return normal;
  vec3 s = mat3(viewMatrix) * (uMuckR * mkLean);
  s -= normal * dot(s, normal);
  return normalize(tkBend(normal, tkMudS * 0.7 * tkMud) - s * 2.1 * tkMud + 1e-6);
}
`;

export const muckBlock = (k, on) => `
#define TK_MUCK_HERE
{
  vec3 tone;
  float rough;
  tkDirt(vMkPos, normalize(vMkNrm + vec3(0.0, 1e-5, 0.0)), clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.22, 1.0), ${k}, ${on}, tone, rough);
  diffuseColor.rgb = mix(diffuseColor.rgb, tone, tkCover);
  roughnessFactor = mix(roughnessFactor, rough, tkCover);
  metalnessFactor *= 1.0 - tkCover;
}`;
export const MUCK_NORMAL = '\nnormal = mkRelief(normal);';
export const MUCK_GLOW = '\ntotalEmissiveRadiance *= 1.0 - 0.9 * tkCover;';
export const MUCK_COAT = `
#ifdef USE_CLEARCOAT
  material.clearcoat *= 1.0 - tkCover;
#endif`;
export const OUTWARD = 'normalize(vMkNrm + vec3(0.0, 1e-5, 0.0)) * (dot(vMkNrm, vMkPos - vec3(0.0, 1.2, 0.4)) < 0.0 ? -1.0 : 1.0)';
