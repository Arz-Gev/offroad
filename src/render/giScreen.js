import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SKYLINE_GLSL } from './skyline.js';
import { giVolumeGLSL } from './giWorld.js';

const CARS = 7, SLICES = 2;
const _m = new THREE.Matrix4(), _v = new THREE.Vector3();

const SKY = 3e4;
const VERT = `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const PRE_FRAG = `
precision highp float;
precision highp sampler2D;
uniform sampler2D tDepth, tScene;
uniform vec2 uNearFar, uScale;
void main() {
  ivec2 q = min(ivec2(gl_FragCoord.xy * uScale), textureSize(tDepth, 0) - 1);
  float d = texelFetch(tDepth, q, 0).r;
  float z = d >= 0.9999985 ? ${SKY.toFixed(1)} : uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x));
  gl_FragColor = vec4(d >= 0.9999985 ? vec3(0.0) : min(texelFetch(tScene, q, 0).rgb, vec3(4.0)), z);
}`;

const UNDER_FLOOR = `
uniform mat4 uCarM[CARS];
uniform vec4 uCarBox[CARS];
float overCorner(float a, float b, float h) {
  float sa = sqrt(a * a + h * h), sb = sqrt(b * b + h * h);
  return sign(a) * sign(b) * (abs(a) / sa * atan(abs(b) / sa) + abs(b) / sb * atan(abs(a) / sb)) * (0.15915494);
}
float underFloor(vec3 p, mat4 cars[CARS]) {
  float F = 0.0;
  for (int i = 0; i < CARS; i++) {
    vec4 bx = uCarBox[i];
    if (bx.w < 0.5) continue;
    vec3 q = (cars[i] * vec4(p, 1.0)).xyz;
    float hr = bx.z - q.y, h = max(hr, 0.22);
    float k = smoothstep(-0.12, 0.08, hr);
    if (k <= 0.0 || max(abs(q.x) - bx.x, abs(q.z) - bx.y) > 4.0 * h + 0.5) continue;
    float x0 = -bx.x - q.x, x1 = bx.x - q.x, z0 = -bx.y - q.z, z1 = bx.y - q.z;
    F += k * (overCorner(x1, z1, h) - overCorner(x0, z1, h) - overCorner(x1, z0, h) + overCorner(x0, z0, h));
  }
  return clamp(F, 0.0, 1.0) * 0.82;
}`;

const GATHER_FRAG = `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
uniform sampler2D tPre, tScene;
uniform mat3 uCamRot;
uniform vec3 uCam;
uniform vec2 uRes, uFull, uTan, uScale;
uniform float uProjScale, uRadius, uMaxPx, uFrame, uThick;
uniform int uSteps;
${SKYLINE_GLSL}
${giVolumeGLSL()}
const float PI = 3.14159265, HPI = 1.57079633;
uint popc(uint v) { v = v - ((v >> 1) & 0x55555555u); v = (v & 0x33333333u) + ((v >> 2) & 0x33333333u); return (((v + (v >> 4)) & 0x0F0F0F0Fu) * 0x01010101u) >> 24; }
float facos(float x) { float a = abs(x), r = sqrt(1.0 - a) * (1.5707963 + a * (-0.2146018 + a * (0.0865667 - 0.0310296 * a))); return x < 0.0 ? PI - r : r; }
${UNDER_FLOOR}
vec2 uvAt(ivec2 ip) { return (floor((vec2(ip) + 0.5) * uScale) + 0.5) / uFull; }
vec3 posAt(ivec2 ip) {
  ip = clamp(ip, ivec2(0), ivec2(uRes) - 1);
  return vec3((uvAt(ip) * 2.0 - 1.0) * uTan, -1.0) * texelFetch(tPre, ip, 0).a;
}
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec2 uv = uvAt(ip);
  vec3 P = posAt(ip);
  float z = -P.z;
  if (z > 5500.0) { o0 = vec4(uGIFallA, ${SKY.toFixed(1)}); o1 = vec4(uGIFallY, 1.0); o2 = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec2 tx = 1.0 / uRes;
  vec3 pr = posAt(ip + ivec2(1, 0)), pl = posAt(ip - ivec2(1, 0)), pu = posAt(ip + ivec2(0, 1)), pd = posAt(ip - ivec2(0, 1));
  bool ex = abs(pr.z + pl.z - 2.0 * P.z) > 0.02 * z, ey = abs(pu.z + pd.z - 2.0 * P.z) > 0.02 * z;
  vec3 dx = ex ? (abs(pr.z - P.z) < abs(P.z - pl.z) ? pr - P : P - pl) : (pr - pl) * 0.5;
  vec3 dy = ey ? (abs(pu.z - P.z) < abs(P.z - pd.z) ? pu - P : P - pd) : (pu - pd) * 0.5;
  vec3 N = normalize(cross(dx, dy));
  if (dot(N, P) > 0.0) N = -N;
  vec3 V = normalize(-P);
  vec3 Nw = uCamRot * N, Pw = uCam + uCamRot * P + Nw * 0.1;
  vec3 Aw; vec4 Yw; vec2 Xw;
  giVolume(Pw, max(Pw.y - giGround(Pw.xz, 0.0), 0.0), Aw, Yw, Xw);
  vec3 RA = vec3(0.0), RY = vec3(0.0), BA = vec3(0.0), BY = vec3(0.0); vec2 RX = vec2(0.0), BX = vec2(0.0);
  float rpx = min(uRadius * uProjScale / z, uMaxPx);
  if (rpx > 2.5) {
    vec2 fc = gl_FragCoord.xy + 5.588238 * mod(uFrame, 64.0);
    float n1 = fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715)))), n2 = fract(n1 * 7.0 + 0.618034 * mod(uFrame, 16.0));
    for (int s = 0; s < SLICES; s++) {
      float phi = (float(s) + n1) * (PI / float(SLICES));
      vec2 dss = vec2(cos(phi), sin(phi));
      vec3 dv = vec3(dss, 0.0);
      vec3 ortho = dv - dot(dv, V) * V, axis = normalize(cross(dv, V));
      vec3 pn = N - axis * dot(N, axis);
      float gamma = sign(dot(ortho, pn)) * facos(clamp(dot(pn, V) / max(length(pn), 1e-4), -1.0, 1.0));
      uint occ = 0u;
      for (int side = 0; side < 2; side++) {
        float sd = side == 0 ? 1.0 : -1.0;
        float tPrev = gamma + sd * HPI;
        vec3 Sprev = P; float rPrev = 0.0;
        for (int k = 0; k < uSteps; k++) {
          float t = (float(k) + n2) / float(uSteps), r = t * t * rpx + 1.5;
          vec2 suv = uv + sd * dss * r * tx;
          if (suv.x <= 0.0 || suv.y <= 0.0 || suv.x >= 1.0 || suv.y >= 1.0) break;
          int lvl = r > 28.0 ? 1 : 0;
          float sz = texelFetch(tPre, clamp(ivec2(suv * uRes) >> lvl, ivec2(0), (ivec2(uRes) >> lvl) - 1), lvl).a;
          vec3 S = vec3((suv * 2.0 - 1.0) * uTan, -1.0) * sz;
          if (sz > 5500.0) { Sprev = S; rPrev = r; tPrev = 1e9; continue; }
          vec3 dl = S - P;
          float dist = length(dl);
          vec3 df = dl / max(dist, 1e-4);
          float tf = sd * facos(clamp(dot(df, V), -1.0, 1.0));
          float tb = sd * facos(clamp(dot(normalize(dl - V * uThick), V), -1.0, 1.0));
          float lo = min(tf, tb), hi = max(tf, tb);
          bool joined = tPrev < 1e8 && distance(S, Sprev) < 3.0 * (r - rPrev) * (-S.z) / uProjScale + 0.06;
          if (joined) { lo = min(lo, tPrev); hi = max(hi, tPrev); }
          Sprev = S; rPrev = r; tPrev = tf;
          float fade = clamp(2.0 - 2.0 * dist / uRadius, 0.0, 1.0);
          if (fade <= 0.0) continue;
          float u0 = clamp((lo - gamma + HPI) / PI, 0.0, 1.0), u1 = clamp((hi - gamma + HPI) / PI, 0.0, 1.0);
          uint a = uint(u0 * 32.0 + 0.5), b = uint(u1 * 32.0 + 0.5);
          if (b <= a) continue;
          uint m = (b - a >= 32u ? 0xffffffffu : ((1u << (b - a)) - 1u)) << a;
          uint nw = m & ~occ;
          if (nw == 0u) continue;
          occ |= m;
          float thm = gamma - HPI + float(a + b) * (0.5 * PI / 32.0);
          float W = float(popc(nw)) * abs(sin(thm)) * (PI / 32.0) * (PI / float(SLICES)) * fade / (4.0 * PI);
          vec3 w = uCamRot * df;
          vec3 Lw = giRadiance(Aw, Yw.rgb, Xw, w), Ls = textureLod(tPre, suv, clamp(log2(r * WEDGE), 0.0, 6.0)).rgb;
          RA += Lw * W; RY += Lw * (3.0 * W * w.y); RX += giLum(Lw) * 3.0 * W * w.xz;
          BA += Ls * W; BY += Ls * (3.0 * W * w.y); BX += giLum(Ls) * 3.0 * W * w.xz;
        }
      }
    }
  }
  float uf = underFloor(Pw, uCarM);
  if (uf > 0.002) { vec3 Lu = giRadiance(Aw, Yw.rgb, Xw, vec3(0.0, 1.0, 0.0)) * uf; RA += Lu * 0.3333333; RY += Lu; }
  float kr = min(1.0, 0.97 * giLum(Aw) / max(giLum(RA), 1e-6));
  vec3 A = max(Aw - RA * kr, vec3(0.0)) + BA;
  o0 = vec4(A, z);
  o1 = vec4(Yw.rgb - RY * kr + BY, Yw.a * (1.0 - kr * giLum(RA) / max(giLum(Aw), 1e-6)));
  float who = texelFetch(tScene, min(ivec2(gl_FragCoord.xy * uScale), textureSize(tScene, 0) - 1), 0).a;
  o2 = vec4(Xw - RX * kr + BX, who < 0.0 && who > -1.5 ? 1.0 : 0.0, 1.0);
}`;

const BLEND_FRAG = `
precision highp float;
precision highp sampler2D;
uniform sampler2D tRaw0, tRaw1, tRaw2, tHist;
uniform mat4 uProjInv, uPrevVP, uCarMove;
uniform mat3 uCamRot;
uniform vec3 uCam;
uniform vec2 uRes;
uniform float uBlend, uPart, uStep[CARS];
uniform mat4 uCarWas[CARS];
${UNDER_FLOOR}
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  vec2 fc = gl_FragCoord.xy;
  float part = floor(fc.x / uRes.x);
  if (part > 2.5) { gl_FragColor = vec4(0.0); return; }
  fc.x -= part * uRes.x;
  ivec2 ip = ivec2(fc), lim = ivec2(uRes) - 1;
  float z = texelFetch(tRaw0, ip, 0).a, car = texelFetch(tRaw2, ip, 0).b;
  if (z > 2e4) { gl_FragColor = part < 0.5 ? texelFetch(tRaw0, ip, 0) : part < 1.5 ? texelFetch(tRaw1, ip, 0) : texelFetch(tRaw2, ip, 0); return; }
  vec4 sum = vec4(0.0); float ws = 0.0, lmin = 1e9, lmax = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 q = clamp(ip + ivec2(i, j), ivec2(0), lim);
    vec4 a = texelFetch(tRaw0, q, 0);
    vec4 x = texelFetch(tRaw2, q, 0);
    float w = abs(x.b - car) > 0.5 ? 0.0 : max(0.0, 1.0 - abs(a.a - z) / (0.03 * z + 0.03));
    if (w <= 0.0) continue;
    float l = lum(a.rgb);
    lmin = min(lmin, l); lmax = max(lmax, l);
    sum += (part < 0.5 ? a : part < 1.5 ? texelFetch(tRaw1, q, 0) : x) * w; ws += w;
  }
  vec4 cur = sum / ws;
  if (part < 0.5) cur.a = z;
  if (uBlend < 1.0) {
    vec2 uv = fc / uRes;
    vec4 pv = uProjInv * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
    vec3 ray = pv.xyz / pv.w;
    vec3 P = uCam + uCamRot * (ray * (z / -ray.z)), Pp = P;
    float blend = uBlend, lit = 1.0;
    if (car > 0.5) Pp = (uCarMove * vec4(P, 1.0)).xyz;
    else {
      float by = 0.0;
      for (int i = 0; i < CARS; i++) if (uCarBox[i].w > 0.5 && uStep[i] > 0.002) {
        vec3 q = abs((uCarM[i] * vec4(P, 1.0)).xyz) - vec3(uCarBox[i].x, 0.0, uCarBox[i].y) * 1.2;
        by = max(by, smoothstep(2.2, 0.4, length(max(q.xz, 0.0))) * min(uStep[i] * 8.0, 1.0));
      }
      if (by > 0.0) {
        vec3 up = P + vec3(0.0, 0.1, 0.0);
        blend = mix(uBlend, max(uBlend, 0.5), by);
        lit = (1.0 - 0.75 * underFloor(up, uCarM)) / (1.0 - 0.75 * underFloor(up, uCarWas));
      }
    }
    vec4 pc = uPrevVP * vec4(Pp, 1.0);
    vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
    float hx = -1.0, hy = 0.0;
    vec4 hA;
    if (pc.w > 0.0 && puv.x > 0.0 && puv.y > 0.0 && puv.x < 1.0 && puv.y < 1.0) {
      float x = clamp(puv.x, 0.5 / uRes.x, 1.0 - 0.5 / uRes.x) * uPart;
      hA = texture2D(tHist, vec2(x, puv.y));
      if (abs(hA.a - pc.w) < 0.08 * pc.w + 0.05 && abs(texture2D(tHist, vec2(x + 2.0 * uPart, puv.y)).b - car) < 0.3) { hx = x; hy = puv.y; }
    }
    if (hx < 0.0) {
      float x = clamp(uv.x, 0.5 / uRes.x, 1.0 - 0.5 / uRes.x) * uPart;
      hA = texture2D(tHist, vec2(x, uv.y));
      if (abs(hA.a - z) < 0.04 * z + 0.03 && abs(texture2D(tHist, vec2(x + 2.0 * uPart, uv.y)).b - car) < 0.3) { hx = x; hy = uv.y; }
    }
    if (hx >= 0.0) {
      float hl = lum(hA.rgb), k = clamp(hl * lit, 0.7 * lmin, 1.4 * lmax) / max(hl, 1e-6);
      vec4 h = part < 0.5 ? hA : texture2D(tHist, vec2(hx + part * uPart, hy));
      cur = part < 0.5 ? vec4(mix(h.rgb * k, cur.rgb, blend), z) : part < 1.5 ? vec4(mix(h.rgb * k, cur.rgb, blend), mix(h.a, cur.a, blend)) : vec4(mix(h.xy * k, cur.xy, blend), car, 1.0);
    }
  }
  if (part > 1.5) cur.b = car;
  gl_FragColor = cur;
}`;

export class ScreenGI {
  constructor(renderer, world) {
    this.renderer = renderer;
    this.world = world;
    this.width = 1; this.height = 1;
    this.w = 1; this.h = 1;
    this.rows = 540;
    this.radius = 4;
    this.thick = 0.3;
    this.blend = 0.2;
    const hf = { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false };
    this.pre = new THREE.WebGLRenderTarget(1, 1, { ...hf, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
    this.preMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: PRE_FRAG, depthTest: false, depthWrite: false,
      uniforms: { tDepth: { value: null }, tScene: { value: null }, uNearFar: { value: new THREE.Vector2(0.1, 6000) }, uScale: { value: new THREE.Vector2(2, 2) } },
    });
    this.preQuad = new FullScreenQuad(this.preMat);
    this.raw = new THREE.WebGLRenderTarget(1, 1, { ...hf, count: 3, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.atlases = [0, 1].map(() => new THREE.WebGLRenderTarget(3, 1, { ...hf, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
    this.cur = 0;
    this.part = 1 / 3;
    this.ready = false;
    this.cut = true;
    this.frame = 0;
    this.viewProj = new THREE.Matrix4();
    this.cars = [];
    const perCar = (f) => Array.from({ length: CARS }, f);
    this.carNow = perCar(() => new THREE.Matrix4());
    this.carPrev = perCar(() => new THREE.Matrix4());
    this.carThen = perCar(() => new THREE.Matrix4());
    this.carMove = new THREE.Matrix4();
    this.carWas = perCar(() => false);
    this.gatherMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: GATHER_FRAG, depthTest: false, depthWrite: false,
      defines: { SLICES, CARS, WEDGE: (1.2 / SLICES).toFixed(3) },
      uniforms: {
        ...world.uniforms, tPre: { value: this.pre.texture }, uProjInv: { value: new THREE.Matrix4() }, uCamRot: { value: new THREE.Matrix3() },
        uCam: { value: new THREE.Vector3() }, uRes: { value: new THREE.Vector2(1, 1) }, uFull: { value: new THREE.Vector2(1, 1) }, uTan: { value: new THREE.Vector2(1, 1) }, uScale: this.preMat.uniforms.uScale,
        uProjScale: { value: 1 }, uRadius: { value: 4 }, uMaxPx: { value: 100 }, uFrame: { value: 0 }, uSteps: { value: 4 }, uThick: { value: 0.3 },
        uCarM: { value: this.carNow }, uCarBox: { value: Array.from({ length: CARS }, () => new THREE.Vector4()) }, tScene: this.preMat.uniforms.tScene,
      },
    });
    const g = this.gatherMat.uniforms;
    this.blendMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: BLEND_FRAG, depthTest: false, depthWrite: false, defines: { CARS },
      uniforms: {
        uCarM: g.uCarM, uCarBox: g.uCarBox, uCarWas: { value: this.carThen }, uCarMove: { value: this.carMove }, uStep: { value: new Float32Array(CARS) },
        tRaw0: { value: this.raw.textures[0] }, tRaw1: { value: this.raw.textures[1] }, tRaw2: { value: this.raw.textures[2] }, tHist: { value: null },
        uProjInv: g.uProjInv, uCamRot: g.uCamRot, uCam: g.uCam, uRes: g.uRes, uPrevVP: { value: new THREE.Matrix4() }, uBlend: { value: 1 }, uPart: { value: 1 / 3 },
      },
    });
    this.quad = new FullScreenQuad(this.gatherMat);
    this.blendQuad = new FullScreenQuad(this.blendMat);
  }

  get atlas() { return this.atlases[this.cur]; }

  setCars(list) { this.cars = list; }

  trackCars() {
    for (let i = 0; i < CARS; i++) {
      const c = this.cars[i];
      if (!c || !c.root.visible) continue;
      c.root.updateWorldMatrix(true, false);
      this.carNow[i].copy(c.root.matrixWorld).invert().premultiply(_m.makeTranslation(-c.c.x, 0, -c.c.z));
      if (this.carWas[i]) this.carThen[i].copy(this.carPrev[i]).invert(); else this.carThen[i].copy(this.carNow[i]);
    }
    if (this.cars[0]?.root.visible && this.carWas[0]) this.carMove.multiplyMatrices(this.carPrev[0], this.carNow[0]); else this.carMove.identity();
  }

  shift(m) {
    this.viewProj.multiply(m);
    _m.copy(m).invert();
    for (const c of this.carPrev) c.premultiply(_m);
  }

  configure(q) {
    if (q.height !== this.rows) { this.rows = q.height; const w = this.width, h = this.height; this.width = 0; this.setSize(w, h); }
    this.gatherMat.uniforms.uSteps.value = q.steps;
  }

  setSize(w, h) {
    if (w === this.width && h === this.height) return;
    this.width = w; this.height = h;
    this.h = Math.max(1, Math.min(Math.ceil(h / 2), this.rows)); this.w = Math.max(1, Math.round(w * this.h / h));
    this.raw.setSize(this.w, this.h); this.pre.setSize(this.w, this.h);
    for (const a of this.atlases) a.setSize(3 * this.w + 3, this.h);
    this.blendMat.uniforms.uPart.value = this.part = this.w / (3 * this.w + 3);
    this.ready = false; this.cut = true;
  }

  render(camera, scene, depth) {
    const r = this.renderer, u = this.gatherMat.uniforms, b = this.blendMat.uniforms;
    const pu = this.preMat.uniforms;
    pu.tDepth.value = depth; pu.tScene.value = scene; pu.uNearFar.value.set(camera.near, camera.far);
    pu.uScale.value.set(this.width / this.w, this.height / this.h);
    r.setRenderTarget(this.pre);
    this.preQuad.render(r);
    u.uProjInv.value.copy(camera.projectionMatrixInverse);
    u.uTan.value.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5]);
    u.uCamRot.value.setFromMatrix4(camera.matrixWorld);
    u.uCam.value.copy(camera.position);
    u.uRes.value.set(this.w, this.h);
    u.uFull.value.set(this.width, this.height);
    u.uProjScale.value = camera.projectionMatrix.elements[5] * 0.5 * this.h;
    u.uRadius.value = this.radius; u.uThick.value = this.thick; u.uMaxPx.value = this.h * 0.22;
    u.uFrame.value = this.frame++ % 1024;
    this.trackCars();
    for (let i = 0; i < CARS; i++) {
      const c = this.cars[i], bx = u.uCarBox.value[i];
      if (!c || !c.root.visible) { bx.w = 0; continue; }
      bx.set(c.half.x * 0.86, c.half.z * 0.72, c.c.y - c.half.y + c.clear, 1);
    }
    r.setRenderTarget(this.raw);
    this.quad.render(r);
    const hist = this.atlases[this.cur], out = this.atlases[1 - this.cur];
    b.tHist.value = hist.texture;
    b.uPrevVP.value.copy(this.viewProj);
    for (let i = 0; i < CARS; i++) {
      const at = this.cars[i]?.root.visible && this.carWas[i] ? this.cars[i].root.position : null;
      b.uStep.value[i] = at ? _v.copy(at).applyMatrix4(this.carNow[i]).applyMatrix4(this.carPrev[i]).distanceTo(at) : 0;
    }
    b.uBlend.value = this.cut || !this.ready ? 1 : this.blend;
    r.setRenderTarget(out);
    this.blendQuad.render(r);
    this.cur = 1 - this.cur;
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    for (let i = 0; i < CARS; i++) {
      this.carWas[i] = !!this.cars[i]?.root.visible;
      if (this.carWas[i]) this.carPrev[i].copy(this.carNow[i]).invert();
    }
    this.ready = true; this.cut = false;
  }
}
