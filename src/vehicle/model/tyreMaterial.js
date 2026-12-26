import * as THREE from 'three';
import { NR, NS, FAN0, DTH } from '../contact.js';
import { Carcass, NA, NB, WARP, SPAN } from './carcass.js';
import { STATIONS, COAT } from '../coat.js';
import { surfaces, tyreSkins } from './surface.js';
import { tyreGeometry } from './tyres.js';

const ROWS = 2;
const RUBBER = [0.0255, 0.0252, 0.025];
const INK = { gravel: [0.62, 0.6, 0.55] };

const SHAPE = `
attribute float aLug;
attribute vec3 aSec;
uniform highp sampler2D tWheel;
uniform highp sampler2D tSkin;
uniform int uRow;
uniform int uAt;
uniform float uLow;
uniform float uTorn;
uniform vec4 uBead;
uniform vec4 uTread;
uniform float uSpin;
vec3 tyPos, tyNrm;
vec4 tyCoat, tySoil;
float tyFill = 0.0, tyShade = 1.0;
float tyLump(float a, float x) { return 0.5 + 0.27 * sin(a * 9.0 + x * 43.0 + 1.4 * sin(a * 4.0 + x * 9.0)) + 0.23 * sin(a * 23.0 - x * 67.0 + 1.9 * sin(a * 7.0 + x * 31.0)); }
vec4 tyW(float t) { float t2 = t * t, t3 = t2 * t; return 0.5 * vec4(2.0 * t2 - t - t3, 2.0 - 5.0 * t2 + 3.0 * t3, t + 4.0 * t2 - 3.0 * t3, t3 - t2); }
vec4 tyD(float t) { float t2 = t * t; return 0.5 * vec4(4.0 * t - 1.0 - 3.0 * t2, 9.0 * t2 - 10.0 * t, 1.0 + 8.0 * t - 9.0 * t2, 3.0 * t2 - 2.0 * t); }
void tyShape(vec3 pos, vec3 nrm) {
  float r = length(pos.yz), a = atan(pos.z, pos.y), f = a * ${(STATIONS / (2 * Math.PI)).toFixed(6)}, k0 = floor(f);
  int i0 = (int(k0) + ${STATIONS * 2}) % ${STATIONS}, i1 = (i0 + 1) % ${STATIONS};
  tyCoat = mix(texelFetch(tWheel, ivec2(i0, uRow), 0), texelFetch(tWheel, ivec2(i1, uRow), 0), f - k0);
  tySoil = mix(texelFetch(tWheel, ivec2(i0, uRow + 1), 0), texelFetch(tWheel, ivec2(i1, uRow + 1), 0), f - k0);
  float lump = tyLump(a, pos.x), off = aSec.y;
  tyFill = tyCoat.x * (0.42 + 0.95 * lump);
  if (aLug >= 0.0) off += max(min(tyFill, 1.04) - aLug, 0.0) * uTread.y;
  else off += tyCoat.x * smoothstep(0.0, 0.4, tyCoat.w * 1.15 + aLug) * lump * lump * 0.0085 * uTread.x / 0.42;
  if (uTorn > 0.0) {
    float bite = smoothstep(0.0, 0.22, uTorn * 1.5 - 0.95 * tyLump(a * 2.0 + 1.0, pos.x * 0.7));
    if (aLug >= 0.0) { off -= aLug * uTread.y * bite; tyFill *= 1.0 - bite; }
    off += uTorn * uTorn * (lump - 0.45) * 0.05 * uTread.x / 0.42 * smoothstep(0.0, 0.3, 1.0 + min(aLug, 0.0));
  }
  float cs = cos(uSpin), sn = sin(uSpin), c0 = cos(aSec.z), s0 = sin(aSec.z);
  vec2 h = pos.yz / max(r, 1e-4), g = vec2(cs * h.x + sn * h.y, cs * h.y - sn * h.x);
  float th = atan(-g.y, -g.x), at = (asinh(${WARP.toFixed(4)} * th) * ${(1 / SPAN).toFixed(8)} + 1.0) * ${(NA / 2).toFixed(1)}, i = floor(at), j = min(floor(aSec.x), ${(NB - 2).toFixed(1)});
  vec4 wi = tyW(at - i), di = tyD(at - i), wj = tyW(aSec.x - j), dj = tyD(aSec.x - j);
  int col = int(j), row = int(i) + ${NA - 1};
  if (col == 0) { wj.yz += vec2(2.0, -1.0) * wj.x; dj.yz += vec2(2.0, -1.0) * dj.x; wj.x = dj.x = 0.0; }
  if (col == ${NB - 2}) { wj.yz += vec2(-1.0, 2.0) * wj.w; dj.yz += vec2(-1.0, 2.0) * dj.w; wj.w = dj.w = 0.0; }
  vec3 P = vec3(0.0), Su = vec3(0.0), St = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    int y = uAt + (row + k) % ${NA};
    vec3 A = texelFetch(tSkin, ivec2(max(col - 1, 0), y), 0).xyz, B = texelFetch(tSkin, ivec2(col, y), 0).xyz, C = texelFetch(tSkin, ivec2(col + 1, y), 0).xyz, D = texelFetch(tSkin, ivec2(min(col + 2, ${NB - 1}), y), 0).xyz;
    vec3 v = A * wj.x + B * wj.y + C * wj.z + D * wj.w;
    P += v * wi[k]; St += v * di[k];
    Su += (A * dj.x + B * dj.y + C * dj.z + D * dj.w) * wi[k];
  }
  vec3 N = normalize(cross(St, Su)), T = normalize(Su), E = cross(T, N);
  vec2 nr = vec2(dot(nrm.yz, h), nrm.x);
  vec3 q = P + N * off, n = N * (nr.x * c0 + nr.y * s0) + T * (nr.y * c0 - nr.x * s0) + E * dot(nrm.yz, vec2(-h.y, h.x));
  float gap = max(q.y + uTread.x - uLow, 0.0);
  tyShade = 1.0 - (0.5 - 0.5 * n.y) * 0.92 * exp(-gap / (0.16 * uTread.x)) - 0.22 * exp(-gap / (0.4 * uTread.x));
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
uniform float uTorn;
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
  if (uTorn > 0.3) {
    float v = clamp((r - uBead.x) / (uBead.z - uBead.x), 0.0, 1.0), wave = 0.5 + 0.24 * sin(a * 7.0 + q.x * 17.0 + 1.7 * sin(a * 3.0 + q.x * 7.0)) + 0.17 * sin(a * 17.0 - q.x * 41.0 + 1.3 * sin(a * 5.0)) + 0.3 * (big.g - 0.5) + 0.25 * (grit.r - 0.5);
    float hold = wave + 0.85 * smoothstep(0.42, 0.0, v) * step(vTyL.x, -0.0005) + 0.16 * step(0.0, vTyL.x);
    if (hold < (uTorn - 0.3) * 1.25) discard;
  }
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
  skin.seat(index, S);
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...RUBBER), roughness: 0.7, metalness: 0, side: THREE.DoubleSide });
  const u = {
    tWheel: { value: skin.texture }, uRow: { value: index * ROWS }, uSpin: { value: 0 },
    tSkin: { value: skin.shape }, uAt: { value: index * NA }, uLow: { value: 0 }, uTorn: { value: 0 },
    uBead: { value: new THREE.Vector4(S.rb, S.xb, S.re, S.xe) },
    uTread: { value: new THREE.Vector4(S.R, S.depth, 0, S.half) },
    uPitch: { value: S.n / (4 * Math.PI) },
    uInk: { value: ink ? new THREE.Vector4(...ink, 1) : new THREE.Vector4(0, 0, 0, 0) },
    tTk: surfaces.tTk, tTyre: tyreSkins[kind],
  };
  mat.name = 'tyre';
  mat.userData.uniforms = u;
  mat.userData.shape = S;
  mat.onBeforeCompile = sh => patch(sh, u, false);
  mat.customProgramCacheKey = () => 'tyre-v3';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = sh => patch(sh, u, true);
  depth.customProgramCacheKey = () => 'tyre-depth-v3';
  mat.userData.depth = depth;
  return mat;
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
    this.points = new Float32Array(NB * NA * (count + 1) * 4);
    this.shape = new THREE.DataTexture(this.points, NB, NA * (count + 1), THREE.RGBAFormat, THREE.FloatType);
    this.texture.needsUpdate = this.shape.needsUpdate = true;
    this.state = Array.from({ length: count + 1 }, () => ({ x: 0, xV: 0, t: 0, tV: 0 }));
    this.body = []; this.turn = 0;
    for (let i = 0; i <= count; i++) this.coat(i, null);
  }

  seat(i, S) {
    const C = this.body[i] = new Carcass(S);
    C.solve(NONE, 1, 20, 0, 0, 0.016, false);
    C.write(this.points, i * NA * NB * 4);
    this.shape.needsUpdate = true;
  }

  coat(i, coat, level = 0.6, wet = 0) {
    const { data } = this, at = i * ROWS * STATIONS * 4, up = STATIONS * 4;
    for (let k = 0; k < STATIONS; k++) {
      const o = at + k * 4;
      if (coat) { const c = (i * STATIONS + k) * COAT; for (let q = 0; q < 4; q++) { data[o + q] = coat.a[c + q]; data[o + up + q] = coat.a[c + 4 + q]; } }
      else { data[o] = 0.14 + 0.12 * level; data[o + 1] = wet; data[o + 2] = 0.3 + 0.6 * level; data[o + 3] = 0.35; data[o + up] = 0.255; data[o + up + 1] = 0.19; data[o + up + 2] = 0.128; }
    }
  }

  flatRing(R, pen) {
    const f = this.ring ||= new Float32Array(NR * NS);
    for (let j = 0; j < NS; j++) { const c = Math.cos(FAN0 + (j + 0.5) * DTH), d = Math.max(-0.06, R - (R - pen) / c); for (let r = 0; r < NR; r++) f[r * NS + j] = d; }
    return f;
  }

  bend(i, mat, w, R, scale, spin, dt, psi) {
    const u = mat.userData.uniforms, m = this.state[i], C = this.body[i], on = w.contact && w.pen > -0.05, hold = on && w.pen > 0 ? 1 : 0, limp = psi < 3;
    u.uSpin.value = spin; u.uTorn.value = w.torn || 0;
    u.uLow.value = hold * w.pen * scale;
    const Fy = swing(m, 'x', hold * (w.Fy || 0), dt, limp ? 6 : 11, 0.24), Fx = swing(m, 't', hold * (w.Fx || 0), dt, limp ? 7 : 13, 0.26);
    if (!C.solve(on ? w.land || this.flatRing(R, w.pen) : NONE, scale, psi, Fx, Fy, Math.max(dt, 1e-3), on)) return;
    C.write(this.points, i * NA * NB * 4);
    this.shape.needsUpdate = true;
  }

  flush() { this.texture.needsUpdate = true; }
}
const NONE = new Float32Array(NR * NS).fill(-0.06);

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
