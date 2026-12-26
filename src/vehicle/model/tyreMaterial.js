import * as THREE from 'three';
import { NR, NS, FAN0, DTH } from '../contact.js';
import { STATIONS, COAT } from '../coat.js';
import { surfaces, tyreSkins } from './surface.js';
import { tyreGeometry } from './tyres.js';

const NA = NS / 2 + 1, STEP = 2 * DTH, ROWS = 4;
const RUBBER = [0.0255, 0.0252, 0.025];
const INK = { gravel: [0.62, 0.6, 0.55] };

const SHAPE = `
attribute float aLug;
uniform highp sampler2D tWheel;
uniform int uRow;
uniform vec4 uLean;
uniform vec4 uBead;
uniform vec4 uTread;
uniform float uSpin;
vec3 tyPos, tyNrm;
vec4 tyCoat, tySoil;
float tyFill = 0.0, tyShade = 1.0;
float tyLump(float a, float x) { return 0.5 + 0.27 * sin(a * 9.0 + x * 43.0 + 1.4 * sin(a * 4.0 + x * 9.0)) + 0.23 * sin(a * 23.0 - x * 67.0 + 1.9 * sin(a * 7.0 + x * 31.0)); }
vec2 cordAt(vec2 a, vec2 b, float ph, float u, out float ang) {
  vec2 c = b - a;
  float l = length(c), sp = sin(ph), t = ph * (2.0 * u - 1.0), k = 0.5 * l / sp;
  c /= l;
  ang = atan(c.y, c.x) - t;
  return a + c * k * (sin(t) + sp) + vec2(-c.y, c.x) * k * (cos(t) - cos(ph));
}
vec2 section(vec2 ro, float s, vec4 a, vec4 b, float shift, out float ang) {
  vec2 e = s < 0.0 ? a.yx : a.zw;
  float ph = s < 0.0 ? b.y : b.z, side = s * shift, u = clamp((ro.x - uBead.x) / (uBead.z - uBead.x), 0.0, 1.0), a0, a1;
  vec2 p0 = cordAt(uBead.xy, uBead.zw, uTread.z, u, a0), p1 = cordAt(uBead.xy, vec2(uBead.z - e.y, uBead.w + side), ph, u, a1), o = ro - p0;
  float d = a1 - a0, c = cos(d), n = sin(d);
  vec2 S = p1 + vec2(o.x * c - o.y * n, o.x * n + o.y * c);
  float over = max(S.x - uTread.x + max(e.y, 0.0), 0.0) * step(0.001, e.y);
  S += vec2(-over, 0.45 * over);
  float half5 = uTread.w * 0.45, x = min(ro.y / half5, 2.0);
  float D = x < 1.0 ? mix(b.x, e.x, x) : mix(e.x, e.y, x - 1.0), q = (x < 1.0 ? e.x - b.x : e.y - e.x) / half5;
  vec2 T = vec2(ro.x - D, ro.y + side);
  float w = smoothstep(uBead.z - 0.13 * (uBead.z - uBead.x), uBead.z + 0.35 * uTread.y, ro.x);
  ang = mix(d, atan(q), w);
  return mix(S, T, w);
}
float tyNear(float th) { return exp(-1.25 * th * th) * (1.0 - smoothstep(1.05, 1.39, abs(th))); }
void tyShape(vec3 pos, vec3 nrm) {
  float r = length(pos.yz), a = atan(pos.z, pos.y), f = a * ${(STATIONS / (2 * Math.PI)).toFixed(6)}, k0 = floor(f);
  int i0 = (int(k0) + ${STATIONS * 2}) % ${STATIONS}, i1 = (i0 + 1) % ${STATIONS};
  tyCoat = mix(texelFetch(tWheel, ivec2(i0, uRow + 2), 0), texelFetch(tWheel, ivec2(i1, uRow + 2), 0), f - k0);
  tySoil = mix(texelFetch(tWheel, ivec2(i0, uRow + 3), 0), texelFetch(tWheel, ivec2(i1, uRow + 3), 0), f - k0);
  float lump = tyLump(a, pos.x), H = uBead.z - uBead.x;
  tyFill = tyCoat.x * (0.42 + 0.95 * lump);
  vec3 p = pos;
  if (aLug >= 0.0) { float up = max(min(tyFill, 1.04) - aLug, 0.0) * uTread.y; p.yz *= 1.0 + up / max(r, 1e-3); r += up; }
  else { float cake = tyCoat.x * smoothstep(0.0, 0.4, tyCoat.w * 1.15 + aLug) * lump * lump * 0.0085 * uTread.x / 0.42; p += nrm * cake; r = length(p.yz); }
  float cs = cos(uSpin), sn = sin(uSpin);
  vec3 q = vec3(p.x, cs * p.y + sn * p.z, -sn * p.y + cs * p.z), n = vec3(nrm.x, cs * nrm.y + sn * nrm.z, -sn * nrm.y + cs * nrm.z);
  if (uLean.w > 0.5 && r > uBead.x) {
    float s = q.x < 0.0 ? -1.0 : 1.0, th = atan(-q.z, -q.y), g = (th - ${FAN0.toFixed(6)}) / ${STEP.toFixed(6)};
    vec4 A = vec4(0.0), B = vec4(0.0, uTread.z, uTread.z, 0.0), A1 = vec4(0.0), B1 = vec4(0.0);
    if (g > 0.0 && g < ${(NA - 1).toFixed(1)}) {
      int k = int(g);
      float t = g - float(k), t2 = t * t, t3 = t2 * t;
      vec4 w = vec4(t2 - 0.5 * (t + t3), 1.0 - 2.5 * t2 + 1.5 * t3, 0.5 * t + 2.0 * t2 - 1.5 * t3, 0.5 * (t3 - t2));
      vec4 v = vec4(2.0 * t - 0.5 - 1.5 * t2, -5.0 * t + 4.5 * t2, 0.5 + 4.0 * t - 4.5 * t2, 1.5 * t2 - t) / ${STEP.toFixed(6)};
      A = B = vec4(0.0);
      for (int i = 0; i < 4; i++) {
        int j = clamp(k - 1 + i, 0, ${NA - 1});
        vec4 x = texelFetch(tWheel, ivec2(j, uRow), 0), y = texelFetch(tWheel, ivec2(j, uRow + 1), 0);
        A += x * w[i]; B += y * w[i]; A1 += x * v[i]; B1 += y * v[i];
      }
    }
    float ang, a2, near = tyNear(th), dh = 0.02;
    vec2 ro = vec2(r, abs(q.x)), m = section(ro, s, A, B, uLean.x * near, ang);
    vec2 m2 = section(ro, s, A + A1 * dh, B + B1 * dh, uLean.x * tyNear(th + dh), a2);
    vec2 rh = vec2(-cos(th), -sin(th)), tg = vec2(-rh.y, rh.x);
    float nr = dot(n.yz, rh), nt = dot(n.yz, tg), no = n.x * s, c1 = cos(ang), s1 = sin(ang);
    vec2 nm = vec2(nr * c1 - no * s1, nr * s1 + no * c1);
    nt -= dot((m2 - m) / (dh * m.x), nm);
    float bite = clamp((r - uBead.x) / H, 0.0, 1.0), t2 = th + uLean.y * near * bite * bite * (1.5 - 0.5 * bite);
    rh = vec2(-cos(t2), -sin(t2)); tg = vec2(-rh.y, rh.x);
    q = vec3(s * m.y, m.x * rh);
    n = normalize(vec3(s * nm.y, nm.x * rh + nt * tg));
    float gap = max(q.y + uTread.x - uLean.z, 0.0);
    tyShade = 1.0 - (0.5 - 0.5 * n.y) * 0.92 * exp(-gap / (0.16 * uTread.x)) - 0.22 * exp(-gap / (0.4 * uTread.x));
  }
  tyPos = vec3(q.x, cs * q.y - sn * q.z, sn * q.y + cs * q.z);
  tyNrm = vec3(n.x, cs * n.y - sn * n.z, sn * n.y + cs * n.z);
}
`;

const VARY = `
varying vec3 vTyP;
varying vec3 vTyN;
varying vec4 vTyC;
varying vec4 vTyS;
varying vec2 vTyL;
`;

const FRAG_PARS = `
${VARY}
uniform highp sampler2DArray tTk;
uniform highp sampler2DArray tTyre;
uniform vec4 uBead;
uniform vec4 uTread;
uniform float uPitch;
uniform vec4 uInk;
uniform mat3 normalMatrix;
float tyMud = 0.0, tyDust = 0.0, tyWet = 0.0, tyCave = 1.0, tyRough = 0.7;
vec3 tyBend = vec3(0.0);
`;

const FACE = `
{
  vec3 q = vTyP, qx = dFdx(q), qy = dFdy(q), nn = normalize(vTyN + vec3(1e-5, 0.0, 0.0));
  float r = max(length(q.yz), 1e-4), a = atan(q.z, q.y), k = uTread.x / 0.42;
  vec2 e = q.yz / r, g = vec2(-e.y, e.x);
  vec3 out1 = vec3(0.0, e), round = vec3(0.0, g), axle = vec3(1.0, 0.0, 0.0), an = abs(vec3(nn.x, dot(nn.yz, g), dot(nn.yz, e)));
  vec2 dx = vec2(dot(qx.yz, g), dot(qx.yz, e)), dy = vec2(dot(qy.yz, g), dot(qy.yz, e));
  int face = an.x > max(an.y, an.z) ? 0 : an.y > an.z ? 1 : 2;
  vec2 uv = face == 0 ? q.zy : face == 1 ? vec2(q.x, r) : vec2(a * uTread.x, q.x);
  vec2 ux = face == 0 ? qx.zy : face == 1 ? vec2(qx.x, dx.y) : vec2(dx.x, qx.x), uy = face == 0 ? qy.zy : face == 1 ? vec2(qy.x, dy.y) : vec2(dy.x, qy.x);
  vec3 a1 = face == 0 ? vec3(0.0, 0.0, 1.0) : face == 1 ? axle : round, a2 = face == 0 ? vec3(0.0, 1.0, 0.0) : face == 1 ? out1 : axle;
  uv /= k; ux /= k; uy /= k;
  #define TY_TAP(L, f, o) textureGrad(tTk, vec3(uv * f + o, L), ux * f, uy * f)
  vec4 big = TY_TAP(8.0, 1.7, 0.0), grit = TY_TAP(8.0, 6.3, 0.41), cake = TY_TAP(11.0, 2.6, 0.31), fleck = TY_TAP(9.0, 2.1, 0.13);
  float lug = max(vTyL.x, 0.0), low = max(-vTyL.x, 0.0), s = sign(q.x), wall = step(vTyL.x, -0.0005), crest = smoothstep(0.93, 0.985, lug) * smoothstep(0.5, 0.8, an.z);
  float mud = vTyC.x, wet = vTyC.y, dust = vTyC.z, climb = vTyC.w, paint = 0.0, recess;
  vec3 bend = vec3(0.0), rub = diffuseColor.rgb * (0.82 + 0.36 * big.g);
  tyRough = 0.62;
  if (wall > 0.5) {
    float v = (r - uBead.x) / (uBead.z - uBead.x);
    vec4 t = textureGrad(tTyre, vec3(-s * a * 0.31830989, v, 0.0), vec2(-s * dx.x / r * 0.31830989, dx.y / (uBead.z - uBead.x)), vec2(-s * dy.x / r * 0.31830989, dy.y / (uBead.z - uBead.x)));
    float on = smoothstep(0.5, 0.8, an.x) * (1.0 - smoothstep(0.9, 0.97, v));
    bend = (round * -s * (t.r * 2.0 - 1.0) + out1 * (t.g * 2.0 - 1.0)) * on;
    recess = mix(0.5, 1.0 - smoothstep(0.05, 0.8, t.b), on);
    tyCave = mix(1.0, 0.55 + 0.45 * smoothstep(0.12, 0.42, t.b), on);
    paint = t.a * on * uInk.a;
    rub *= mix(1.0, 0.82 + 0.4 * t.b, on);
    rub = mix(rub, vec3(0.05, 0.042, 0.034) * (0.6 + 0.7 * big.g), 0.28 + 0.2 * big.r);
    tyRough = 0.6 + 0.16 * big.g - 0.08 * recess;
  } else {
    vec4 t = textureGrad(tTyre, vec3(a * uPitch, q.x / uTread.w * 0.5 + 0.5, 1.0), vec2(dx.x / r * uPitch, qx.x / uTread.w * 0.5), vec2(dy.x / r * uPitch, qy.x / uTread.w * 0.5));
    bend = (round * (t.r * 2.0 - 1.0) + axle * (t.g * 2.0 - 1.0)) * crest;
    tyCave = mix(1.0, 0.22 + 0.78 * t.b, crest);
    recess = 1.0 - lug + 0.6 * crest * (1.0 - t.b);
    rub = mix(rub * 0.85, mix(vec3(0.036, 0.0345, 0.0325), vec3(0.052, 0.048, 0.043), t.a), crest);
    tyRough = mix(0.58, 0.8, crest);
  }
  rub = mix(rub, uInk.rgb * (0.7 + 0.4 * big.g), paint);
  float side = smoothstep(uBead.w - 0.012 * k, uBead.w + 0.006 * k, abs(q.x)) * (1.0 - crest) * (1.0 - wall);
  float fill = clamp(vTyL.y, 0.0, 1.0), amt = mud * 1.02 * smoothstep(0.0, 0.55, climb * 1.15 - low + (big.g - 0.5) * 0.5) * (0.72 + 0.5 * big.r);
  if (wall < 0.5) amt = mix(max(smoothstep(-0.16, 0.12, vTyL.y - lug + (big.g - 0.5) * 0.25) * 1.12, crest * smoothstep(0.35, 1.1, mud) * 0.85), amt * 0.9, side);
  float m1 = smoothstep(0.0, 0.16, amt - cake.a * 0.9), m2 = smoothstep(0.0, 0.07, mud * (wall > 0.5 ? 0.34 + 0.3 * climb : 0.22) - fleck.a);
  tyMud = max(m1, m2);
  vec4 clod = m2 > m1 ? fleck : cake;
  float ndv = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.18, 1.0);
  float tau = dust * (wall > 0.5 ? 0.04 + 0.5 * recess + 0.5 * smoothstep(0.45, 1.0, low) + 0.2 * smoothstep(0.3, 0.0, low) : mix(0.2 + 0.8 * recess, 0.32, side)) * (0.12 + 1.25 * big.g * big.g + 0.4 * grit.a);
  tyDust = (1.0 - exp(-tau * (0.5 + 0.5 / ndv))) * (1.0 - 0.8 * wet);
  tyWet = wet;
  vec3 soil = vTyS.rgb, dry = soil * (0.82 + 0.36 * grit.b), slab = mix(soil, vec3(dot(soil, vec3(0.3333))), 0.22) * (0.55 + 0.7 * clod.b) * (0.62 + 0.62 * big.g) * mix(0.86, 0.36, wet);
  float open = wall > 0.5 ? 1.0 : mix(mix(0.3, 1.0, pow(max(lug, fill), 0.75)), 1.0, side * 0.85);
  tyCave = mix(tyCave, 1.0, 0.75 * tyMud) * open;
  diffuseColor.rgb = mix(mix(rub * (1.0 - 0.45 * wet), dry, tyDust), slab, tyMud);
  tyBend = bend * (1.0 - 0.85 * tyMud) * (1.0 - 0.3 * tyDust) + (a1 * (grit.r * 2.0 - 1.0) + a2 * (grit.g * 2.0 - 1.0)) * mix(0.1, 0.3, max(tyDust, tyMud)) * (1.0 - 0.6 * wet)
    + (a1 * (clod.r * 2.0 - 1.0) + a2 * (clod.g * 2.0 - 1.0)) * 0.95 * tyMud;
  float shine = wet * (0.55 + 0.45 * big.g);
  tyRough = mix(mix(mix(tyRough, 0.2, wet * 0.85), 0.94, tyDust), mix(0.95, 0.3, shine), tyMud);
}`;

function patch(sh, u, depth) {
  Object.assign(sh.uniforms, u);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + SHAPE + (depth ? '' : VARY));
  if (depth) { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'tyShape(position, normalize(position));\nvec3 transformed = tyPos;'); return; }
  sh.vertexShader = sh.vertexShader
    .replace('#include <beginnormal_vertex>', `tyShape(position, normal);
vec3 objectNormal = tyNrm;
vTyP = position; vTyN = normal; vTyC = tyCoat; vTyS = vec4(tySoil.rgb, tyShade); vTyL = vec2(aLug, tyFill);`)
    .replace('#include <begin_vertex>', 'vec3 transformed = tyPos;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
    .replace('#include <map_fragment>', FACE)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tyRough;')
    .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + normalize(normalMatrix[0]) * tyBend.x + normalize(normalMatrix[1]) * tyBend.y + normalize(normalMatrix[2]) * tyBend.z);')
    .replace('#include <aomap_fragment>', `
reflectedLight.indirectDiffuse *= tyCave * vTyS.a; reflectedLight.indirectSpecular *= tyCave * vTyS.a;
{ float hid = 0.45 + 0.55 * tyCave; reflectedLight.directDiffuse *= hid; reflectedLight.directSpecular *= hid * tyCave; }`);
}

export function createTyreMaterial(kind, skin, index) {
  const S = tyreGeometry(kind).userData.shape, ink = INK[kind];
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...RUBBER), roughness: 0.7, metalness: 0 });
  const u = {
    tWheel: { value: skin.texture }, uRow: { value: index * ROWS }, uSpin: { value: 0 },
    uLean: { value: new THREE.Vector4(0, 0, 0, 0) },
    uBead: { value: new THREE.Vector4(S.rb, S.xb, S.re, S.xe) },
    uTread: { value: new THREE.Vector4(S.R, S.depth, S.bend, S.half) },
    uPitch: { value: S.n / (4 * Math.PI) },
    uInk: { value: ink ? new THREE.Vector4(...ink, 1) : new THREE.Vector4(0, 0, 0, 0) },
    tTk: surfaces.tTk, tTyre: tyreSkins[kind],
  };
  mat.name = 'tyre';
  mat.userData.uniforms = u;
  mat.userData.shape = S;
  mat.onBeforeCompile = sh => patch(sh, u, false);
  mat.customProgramCacheKey = () => 'tyre-v1';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = sh => patch(sh, u, true);
  depth.customProgramCacheKey = () => 'tyre-depth-v1';
  mat.userData.depth = depth;
  return mat;
}

const SPREAD = [5, 3, 1], row = Array.from({ length: NR }, () => new Float32Array(NA));

function bendOf(q) {
  if (q > 0.9976) return 0.12;
  const x = 6 * (1 - Math.max(0.05, q));
  let p = Math.sqrt(x) * (1 + 0.03 * x);
  for (let i = 0; i < 3; i++) p -= (Math.sin(p) - q * p) / Math.min(-0.02, Math.cos(p) - q);
  return p;
}

function swing(o, k, target, dt, hz, damp) {
  if (!(dt > 0)) return o[k];
  const w = hz * 2 * Math.PI, wd = w * Math.sqrt(1 - damp * damp), x = o[k] - target, v = o[k + 'V'], e = Math.exp(-damp * w * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt), b = (v + damp * w * x) / wd;
  o[k] = target + e * (x * c + b * s);
  o[k + 'V'] = e * ((b * wd - damp * w * x) * c - (x * wd + damp * w * b) * s);
  return o[k];
}

export class TyreSkin {
  constructor(count) {
    this.count = count;
    this.data = new Float32Array(STATIONS * ROWS * (count + 1) * 4);
    this.texture = new THREE.DataTexture(this.data, STATIONS, ROWS * (count + 1), THREE.RGBAFormat, THREE.FloatType);
    this.texture.needsUpdate = true;
    this.state = Array.from({ length: count }, () => ({ x: 0, xV: 0, t: 0, tV: 0 }));
    for (let i = 0; i <= count; i++) this.coat(i, null);
  }

  coat(i, coat, level = 0.6, wet = 0) {
    const { data } = this, at = (i * ROWS + 2) * STATIONS * 4, up = STATIONS * 4;
    for (let k = 0; k < STATIONS; k++) {
      const o = at + k * 4;
      if (coat) { const c = (i * STATIONS + k) * COAT; for (let q = 0; q < 4; q++) { data[o + q] = coat.a[c + q]; data[o + up + q] = coat.a[c + 4 + q]; } }
      else { data[o] = 0.14 + 0.12 * level; data[o + 1] = wet; data[o + 2] = 0.3 + 0.6 * level; data[o + 3] = 0.35; data[o + up] = 0.255; data[o + up + 1] = 0.19; data[o + up + 2] = 0.128; }
    }
  }

  bend(i, mat, w, R, scale, spin, dt, stiff) {
    const u = mat.userData.uniforms, S = mat.userData.shape, lean = u.uLean.value, m = this.state[i];
    u.uSpin.value = spin;
    const on = w.contact && w.pen > 0, lim = 0.4 * (S.re - S.rb), soft = on ? 1 / (0.8 * stiff) : 0;
    lean.x = swing(m, 'x', Math.max(-lim, Math.min(lim, (w.Fy || 0) * soft * scale)), dt, 13, 0.2);
    lean.y = swing(m, 't', Math.max(-0.13, Math.min(0.13, (w.Fx || 0) * soft * 0.55 / R)), dt, 15, 0.22);
    lean.z = on ? w.pen * scale : 0;
    lean.w = on || Math.abs(lean.x) + Math.abs(lean.y) > 2e-4 ? 1 : 0;
    if (!lean.w) return;
    for (let r = 0; r < NR; r++) for (let k = 0; k < NA; k++) {
      let d = 0;
      if (on) {
        if (w.ring) { const j = r * NS + 2 * k; d = k === 0 ? w.ring[j] : k === NA - 1 ? w.ring[j - 1] : (w.ring[j - 1] + w.ring[j]) / 2; }
        else { const c = Math.cos(FAN0 + k * STEP); d = c > 0.05 ? R - (R - w.pen) / c : 0; }
      }
      row[r][k] = d > 0 ? Math.min(d * scale, 0.9 * (S.re - S.rb)) : 0;
    }
    const out = this.data, at = i * ROWS * STATIONS * 4, up = STATIONS * 4;
    for (let k = 0; k < NA; k++) {
      const o = at + k * 4, th = FAN0 + k * STEP, near = Math.exp(-1.25 * th * th) * (1 - THREE.MathUtils.smoothstep(Math.abs(th), 1.05, 1.39));
      let l = 0, r = 0, n = 0;
      for (let q = -2; q <= 2; q++) { const j = k + q, g = SPREAD[q < 0 ? -q : q]; if (j >= 0 && j < NA) { l += g * row[0][j]; r += g * row[4][j]; } n += g; }
      l /= n; r /= n;
      out[o] = l; out[o + 1] = row[1][k]; out[o + 2] = row[3][k]; out[o + 3] = r;
      out[o + up] = row[2][k];
      out[o + up + 1] = bendOf(Math.hypot(S.re - l - S.rb, S.xe - lean.x * near - S.xb) / S.cord);
      out[o + up + 2] = bendOf(Math.hypot(S.re - r - S.rb, S.xe + lean.x * near - S.xb) / S.cord);
    }
  }

  flush() { this.texture.needsUpdate = true; }
}

const SMALL = 90, _at = new THREE.Vector3(), _eye = new THREE.Vector3();
export function tyreMesh(kind, skin, index) {
  const mat = createTyreMaterial(kind, skin, index), o = new THREE.Mesh(tyreGeometry(kind), mat);
  o.customDepthMaterial = mat.userData.depth;
  o.castShadow = o.receiveShadow = true;
  o.name = 'tyre';
  o.userData.keep = true;
  const show = (geo, k) => geo.setDrawRange(...geo.userData.levels[k]);
  o.onBeforeRender = (r, scene, cam, geo) => {
    const d = _at.setFromMatrixPosition(o.matrixWorld).distanceTo(_eye.setFromMatrixPosition(cam.matrixWorld)), h = r.getRenderTarget()?.height || r.domElement.height;
    if (cam.projectionMatrix.elements[5] * h * geo.userData.shape.R < SMALL * d) show(geo, 1);
  };
  o.onAfterRender = (r, scene, cam, geo) => show(geo, 0);
  o.onBeforeShadow = (r, q, cam, sun, geo) => show(geo, 1);
  o.onAfterShadow = (r, q, cam, sun, geo) => show(geo, 0);
  return o;
}
