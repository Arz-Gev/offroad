import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { NOISE_GLSL } from './textures.js';
import { PAT, PAT_GLSL, PAT_PERIOD, mod } from './origin.js';
import { MAP_SIZE } from './terrain.js';
import { REFLECT, SSR_GLSL } from '../render/reflect.js';

const HALF = MAP_SIZE / 2;

// Water: the lake, the stream (with the ford) and muddy pools in the mud holes. Visual only (no water physics): every
// surface lies over a real terrain bed the truck drives on. A camera under a surface sees it from below, and the
// pipeline tints the view (params.underwater).
// - Depth comes from the physics heightfield in the shader (same triangle split), so there is no depth pre-pass:
//   shallow water shows the bed, deep water absorbs it, the waterline is soft.
// - Lit as a smooth dielectric (MeshStandardMaterial underneath); Fresnel decides how much bed shows through
//   (premultiplied blending).
// - Sun glitter: two fine ripple layers jitter the normal; facets that mirror the sun sparkle.
// - Ripples: baked tileable normal map, two layers; the stream's scroll down the flow, faster where steep. Foam along
//   the shore and in fast shallow water.
// - Rain: rings open round the drops (uRain, set by weather.js).
// - Reflections: the shore, the trees, the hills and the clouds as last frame drew them, marched through its copy
//   (render/reflect.js); the light probe where the reflected ray leaves the screen.

const RIPPLE_FRAG = /* glsl */`
${NOISE_GLSL}
varying vec2 vUv;
float H(vec2 uv) {
  vec2 w = vec2(pfbm(uv + 0.13, 3.0, 3), pfbm(uv + 0.71, 3.0, 3));
  return pfbm(uv + (w - 0.5) * 0.12, 5.0, 5);
}
void main() {
  float e = 1.0 / 2048.0;
  float h0 = H(vUv), hx = H(vUv + vec2(e, 0.0)), hy = H(vUv + vec2(0.0, e));
  // slope in "per tile" units, scaled down to gentle ripples (the shader scales it again)
  vec2 sl = vec2(h0 - hx, h0 - hy) / e * 0.012;
  vec3 n = normalize(vec3(sl, 1.0));
  float foam = pfbm(vUv + 0.37, 12.0, 3);
  gl_FragColor = vec4(n.xy * 0.5 + 0.5, foam, h0);
}`;

function bakeRipples(renderer, size = 512) {
  const rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  rt.texture.wrapS = rt.texture.wrapT = THREE.RepeatWrapping;
  rt.texture.anisotropy = 4;
  const mat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: RIPPLE_FRAG, depthTest: false, depthWrite: false });
  const q = new FullScreenQuad(mat), prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt); q.render(renderer); renderer.setRenderTarget(prev);
  mat.dispose(); q.dispose();
  return rt.texture;
}

const WATER_VERT_PARS = /* glsl */`
attribute vec3 aFlow;   // along (m), across (m), flow speed (m/s)
attribute vec2 aDir;    // flow direction in world xz
attribute vec4 aEdge;   // elliptic fade-out of a disc (centre xz, 1/rx, 1/rz); zero radii: no fade
varying vec4 vEdge;
varying vec3 vFlow;
varying vec2 vDir;
varying vec3 vWPos;
`;

const WATER_FRAG_PARS = /* glsl */`
#define SSR_STEPS 26
${SSR_GLSL}
uniform sampler2D tRipple;
uniform highp sampler2D tHeight;
uniform vec4 uMap;
uniform float uTime, uAbsorb, uRipple, uFoam, uShore, uStream, uGlitter, uRain, uUnder;
uniform vec3 uScatter;
${PAT_GLSL}varying vec4 vEdge;
varying vec3 vFlow;
varying vec2 vDir;
varying vec3 vWPos;
float wDepth, wFoam;
// rain: a ring opening round each drop (cells of ~0.4 m, a drop each at its own phase); the slope of the rings
vec2 rainRings(vec2 xz) {
  vec2 rp = xz * 2.4, ri = floor(rp), sl = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 cell = ri + vec2(float(i), float(j));
    vec3 h = fract(sin(vec3(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3)), dot(cell, vec2(419.2, 371.9)))) * 43758.5453);
    float t = fract(uTime * (0.9 + 0.4 * h.z) + h.z * 7.0);
    vec2 d = rp - (cell + 0.15 + 0.7 * h.xy);
    float r = length(d), x = r - t * 1.4;
    float wave = sin(x * 26.0) * exp(-x * x * 40.0) * (1.0 - t) * (1.0 - t);
    sl += d / max(r, 1e-3) * wave;
  }
  return sl;
}
float wHgt(ivec2 g) { g = clamp(g, ivec2(0), ivec2(int(uMap.z) - 1)); return texelFetch(tHeight, ivec2(g.y, g.x), 0).r; }
float wGround(vec2 xz) {
  vec2 f = (xz + uMap.x) / uMap.y;
  ivec2 i = ivec2(floor(f)); vec2 t = f - vec2(i);
  float h00 = wHgt(i), h10 = wHgt(i + ivec2(1, 0)), h01 = wHgt(i + ivec2(0, 1)), h11 = wHgt(i + ivec2(1, 1));
  return t.x + t.y <= 1.0 ? h00 + (h10 - h00) * t.x + (h01 - h00) * t.y : h11 + (h01 - h11) * (1.0 - t.x) + (h10 - h11) * (1.0 - t.y);
}
`;

// A stream's level at a place beside its point k: its nearest point's, as the bed under it is cut (terrain.js
// cutChannel). At a bend on a steep reach a row's own level hung metres over the bed of the rows below it.
function levelBeside(w, k, x, z) {
  const P = w.pts, L = w.level;
  let best = Infinity, lvl = L[k];
  for (let j = Math.max(0, k - LEVEL_REACH), end = Math.min(P.length - 1, k + LEVEL_REACH); j < end; j++) {
    const ax = P[j].x, az = P[j].z, dx = P[j + 1].x - ax, dz = P[j + 1].z - az;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const ex = x - ax - dx * u, ez = z - az - dz * u, d = ex * ex + ez * ez;
    if (d < best) { best = d; lvl = L[j] + (L[j + 1] - L[j]) * u; }
  }
  return lvl;
}
const LEVEL_REACH = 24;   // points (about a metre apart) each way

export function buildWater(terrain, terrainView, renderer) {
  const group = new THREE.Group();
  group.name = 'water';
  const ripple = bakeRipples(renderer);
  const time = { value: 0 }, rain = { value: 0 }, under = { value: 0 };
  const U = terrainView.uniforms;

  const makeMaterial = (kind, opts) => {
    // (both faces in one pass: three's two passes for a transparent double-sided material draw the back faces with the
    // winding flipped, where gl_FrontFacing is true for the underside)
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: opts.rough ?? 0.06, metalness: 0, transparent: true, premultipliedAlpha: true, side: THREE.DoubleSide, forceSinglePass: true });
    const uniforms = {
      tRipple: { value: ripple }, tHeight: U.tHeight, uMap: U.uMap, uTime: time, uRain: rain,
      uPat: PAT,
      uAbsorb: { value: opts.absorb }, uRipple: { value: opts.ripple }, uFoam: { value: opts.foam }, uShore: { value: opts.shore ?? 0.7 }, uStream: { value: kind === 'stream' ? 1 : 0 }, uScatter: { value: new THREE.Color(...opts.scatter) },
      uGlitter: { value: opts.glitter ?? 1 }, uUnder: under,
      ...REFLECT,
    };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + WATER_VERT_PARS)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlow = aFlow; vDir = aDir;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + WATER_FRAG_PARS)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
wDepth = vWPos.y - wGround(vWPos.xz);
if (wDepth < -0.03 || (!gl_FrontFacing && uUnder < 0.5)) discard;`)
        .replace('#include <normal_fragment_begin>', `
float faceDirection = 1.0;
// ripples in the flow frame (x across, y along), then rotated into world xz
float dist = length(vWPos - cameraPosition);
float spd = vFlow.z;
vec2 fp = vec2(vFlow.y, vFlow.x);
vec4 r1 = texture2D(tRipple, (fp + vec2(0.0, -uTime * spd)) / 7.0 + vec2(uTime * 0.011, uTime * 0.006));
vec4 r2 = texture2D(tRipple, mat2(0.8, -0.6, 0.6, 0.8) * (fp + vec2(0.0, -uTime * spd * 1.6)) / 2.3 - vec2(uTime * 0.017, -uTime * 0.012));
vec2 sl = ((r1.xy * 2.0 - 1.0) * 0.8 + (r2.xy * 2.0 - 1.0) * 0.6) * uRipple * (1.0 + spd * 0.6);
sl *= 1.0 - 0.6 * smoothstep(40.0, 260.0, dist);
vec2 across = vec2(vDir.y, -vDir.x);
vec2 slW = across * sl.x + vDir * sl.y;
if (uRain > 0.01 && dist < 70.0) slW += rainRings(vWPos.xz + uPat) * 0.35 * uRain * (1.0 - smoothstep(25.0, 70.0, dist));
vec3 nW = normalize(vec3(-slW.x, 1.0, -slW.y));
vec3 normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
vec3 nonPerturbedNormal = normal;
// foam: along the waterline, and in fast shallow water
float foamN = r1.b * 0.6 + r2.b * 0.4;
// (the white water comes in patches: all along both banks it read as painted road lines)
float r3Foam = texture2D(tRipple, vec2(fp.x * 0.5, fp.y - uTime * spd * 0.3) / 31.0).b;
wFoam = uFoam * (smoothstep(0.1, 0.0, wDepth) * uShore + smoothstep(0.3, 0.05, wDepth) * smoothstep(0.9, 1.9, spd) * 0.8 * smoothstep(0.4, 0.7, r3Foam));
// (a stream's white water is flecks, the water seen through them: solid it was white paint in strips along both banks)
wFoam = clamp(wFoam * smoothstep(mix(0.42, 0.52, uStream), mix(0.62, 0.74, uStream), foamN) * mix(1.6, 0.85, uStream), 0.0, 1.0) * (1.0 - smoothstep(30.0, 80.0, dist));`)
        .replace('#include <opaque_fragment>', `
{
  float d = max(wDepth, 0.0);
  float T = exp(-d * uAbsorb);
  float NoV = clamp(dot(normal, geometryViewDir), 0.0, 1.0);
  float Fr = 0.02 + 0.98 * pow(1.0 - NoV, 5.0);
  vec3 irr = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
  vec3 spec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
  // what the surface mirrors, from last frame's picture where it shows it (the probe's light where not)
  if (gl_FrontFacing && reflInfo.x > 0.5) {
    vec3 Rw = reflect(normalize(vWPos - cameraPosition), nW);
    Rw.y = abs(Rw.y);   // (a ripple tilted past the view still mirrors what is above the water)
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * reflInfo.y, vec2(0.06711056, 0.00583715))));
    vec4 hit = ssrTrace(vWPos + vec3(0.0, 0.02, 0.0), normalize(Rw), jit, 1.0);
    if (hit.a > 0.0) spec += (hit.rgb - radiance) * EnvironmentBRDF(normal, geometryViewDir, material.specularColorBlended, material.specularF90, material.roughness) * hit.a;
  }
  vec3 col = irr * uScatter * (1.0 - T) * (1.0 - Fr) + spec;
  float a = 1.0 - T * (1.0 - Fr);
  // sun glitter: tiny facets on the ripples that mirror the sun twinkle (the glow turns them into stars)
  #if NUM_SUN_LIGHTS > 0
  {
    vec2 pq = vWPos.xz + uPat;
    vec4 r3 = texture2D(tRipple, pq / 0.7 + vec2(uTime * 0.05, -uTime * 0.04));
    vec4 r4 = texture2D(tRipple, pq.yx / 0.45 - vec2(uTime * 0.03, uTime * 0.06));
    vec3 jit = vec3((r3.x + r4.y - 1.0) * 0.45, 0.0, (r3.y + r4.x - 1.0) * 0.45);
    vec3 nGl = normalize(normal + (viewMatrix * vec4(jit, 0.0)).xyz);
    vec3 Rv = reflect(-geometryViewDir, nGl);
    float glit = pow(max(dot(Rv, sunLights[0].direction), 0.0), 700.0) * smoothstep(0.5, 0.75, r3.b * r4.b * 1.6);
    col += sunLights[0].color * glit * 25.0 * (1.0 - wFoam) * uGlitter;
  }
  #endif
  col = mix(col, irr * 0.8, wFoam); a = mix(a, 1.0, wFoam);
  // from below (the camera under water): the world above shows through Snell's window, the circle within ~49
  // degrees of straight up; outside it the surface mirrors the deep
  if (!gl_FrontFacing) {
    float win = smoothstep(0.6, 0.74, abs(dot(normalize(vWPos - cameraPosition), nW)));
    col = mix(irr * uScatter * 0.45, irr * 0.05, win);
    a = mix(1.0, 0.3, win);
  }
  float edge = smoothstep(-0.03, 0.05, wDepth);
  // the disc's rim: stray hollows near the shore inside it are not part of the lake
  if (vEdge.z > 0.0) edge *= smoothstep(1.0, 0.97, length((vWPos.xz - vEdge.xy) * vEdge.zw));
  gl_FragColor = vec4(col * edge, a * edge);
}`)
        .replace('#include <premultiplied_alpha_fragment>', '')
        .replace('#include <fog_fragment>', `
#ifdef USE_FOG
{
  vec3 fogD = vFogWorldDir;
  float ff = atmoFogFactor(fogD);
  vec3 fc = atmoFogColor(fogD / max(length(fogD), 1e-4));
  gl_FragColor.rgb = gl_FragColor.rgb * (1.0 - ff) + fc * ff * gl_FragColor.a;
}
#endif`);
    };
    m.customProgramCacheKey = () => 'water-v4';
    m.userData.uniforms = uniforms;
    return m;
  };

  // clear, a little turquoise (shallows show the bed, the deep goes teal)
  const lakeMat = makeMaterial('lake', { absorb: 1.2, ripple: 0.55, foam: 0.6, scatter: [0.035, 0.12, 0.125] });
  const streamMat = makeMaterial('stream', { absorb: 2.0, ripple: 0.8, foam: 1.0, shore: 0.12, scatter: [0.05, 0.12, 0.11] });
  const mudMat = makeMaterial('mud', { absorb: 9.0, ripple: 0.25, foam: 0.0, scatter: [0.16, 0.11, 0.065], rough: 0.12, glitter: 0.3 });

  // a window's water meshes. pat: the new window's pattern offset (origin.js), added into the flow frame of the
  // lakes and pools (their ripples are tied to the ground) and the streams' distance along them counts from their
  // springs: the ripples stay put when the window moves
  const build = (terrain, pat) => {
    const meshes = [];
    const geoFrom = (pos, flow, dir, idx, edge) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 3));
      g.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 2));
      const n = pos.length / 3, e = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) e.set(edge, i * 4);
      g.setAttribute('aEdge', new THREE.Float32BufferAttribute(e, 4));
      g.setIndex(idx);
      g.computeBoundingSphere();
      return g;
    };
    // elliptic disc (lake, pools): world coordinates (pattern frame) as the flow frame, no flow
    const disc = (cx, cz, rx, rz, y, rings, segs, edge) => {
      const px = pat[0], pz = pat[1];
      const pos = [cx, y, cz], flow = [cz + pz, cx + px, 0], dir = [0, 1], idx = [];
      for (let r = 1; r <= rings; r++) for (let s = 0; s < segs; s++) {
        const a = s / segs * Math.PI * 2, f = r / rings;
        const x = cx + Math.cos(a) * rx * f, z = cz + Math.sin(a) * rz * f;
        pos.push(x, y, z); flow.push(z + pz, x + px, 0); dir.push(0, 1);
      }
      const ring = (r, s) => r === 0 ? 0 : 1 + (r - 1) * segs + (s % segs);
      for (let s = 0; s < segs; s++) idx.push(0, ring(1, s + 1), ring(1, s));
      for (let r = 1; r < rings; r++) for (let s = 0; s < segs; s++) {
        const a = ring(r, s), b = ring(r, s + 1), c = ring(r + 1, s), d = ring(r + 1, s + 1);
        idx.push(a, b, c, b, d, c);
      }
      return geoFrom(pos, flow, dir, idx, edge);
    };
    const add = (geo, mat) => {
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true; m.castShadow = false;
      m.renderOrder = 1;
      meshes.push(m);
      return m;
    };
    for (const w of terrain.water) {
      if (w.type === 'lake') add(disc(w.x, w.z, w.rx, w.rz, w.level, 10, 72, [w.x, w.z, 1 / w.rx, 1 / w.rz]), lakeMat);
      else if (w.type === 'pool') add(disc(w.x, w.z, w.rx, w.rz, w.level, 4, 40, [0, 0, 0, 0]), mudMat);
      else if (w.type === 'stream') {
        // ribbon along the stream, wider than the water so the waterline comes from the bed, but no wider than the bank
        // that holds it is level (terrain carveStream, both maps): past a built-up bank's crest the surface hung in
        // the air over its outer slope
        const pts = w.pts, n = pts.length, lake = w.lake;
        const pos = [], flow = [], dir = [], idx = [];
        const ACROSS = [-1, -0.5, 0, 0.5, 1];
        let along = w.along0 || 0, rows = 0;
        // at the spring it goes on past the first point as far as it is wide, up to the bank round the head (it
        // ended in a straight line across the pool)
        const head = !w.along0 && n > 1 ? 2 : 0;
        for (let k0 = -head; k0 < n; k0++) {
          const k = Math.max(0, k0);
          const p = pts[k];
          const a = pts[Math.max(0, k - 1)], b = pts[Math.min(n - 1, k + 1)];
          let tx = b.x - a.x, tz = b.z - a.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
          // (the ribbon ends just inside the lake's own water, both its sides too where it comes in at a slant: the
          // disc reaches 1.1 of the lake's radii, fading from 1.067)
          if (lake) {
            const he = w.width[k] + 1.6, inLake = (o) => Math.hypot((p.x + tz * o - lake.x) / lake.rx, (p.z - tx * o - lake.z) / lake.rz);
            if (inLake(0) < 1.05 && inLake(he) < 1.065 && inLake(-he) < 1.065) break;
          }
          if (k > 0) along += Math.hypot(p.x - pts[k - 1].x, p.z - pts[k - 1].z);
          const hw = w.width[k] + 1.6, back = k0 < 0 ? (-k0 / head) * hw : 0;
          const drop = k < n - 1 ? (w.level[k] - w.level[k + 1]) / Math.max(0.5, Math.hypot(pts[k + 1].x - p.x, pts[k + 1].z - p.z)) : 0;
          const spd = Math.min(2.2, 0.35 + drop * 45);
          for (const s of ACROSS) {
            const off = s * hw;
            const vx = p.x + tz * off - tx * back, vz = p.z - tz * back - tx * off;
            let vy = levelBeside(w, k, vx, vz);
            // the edge goes into the land (where two reaches of a bend meet the bank steps down between them), but
            // not at the mouth, over the lake
            if (Math.abs(s) === 1 && Math.abs(vx) < HALF - 2 && Math.abs(vz) < HALF - 2 && !(lake && Math.hypot((vx - lake.x) / lake.rx, (vz - lake.z) / lake.rz) < 1.4)) {
              vy = Math.min(vy, terrain.heightAt(vx, vz) - 0.02);
            }
            pos.push(vx, vy, vz);
            flow.push((along - back) % 4096, off, spd);
            dir.push(tx, tz);
          }
          rows++;
        }
        const C = ACROSS.length;
        for (let r = 0; r < rows - 1; r++) for (let c = 0; c < C - 1; c++) {
          const a = r * C + c, b = a + 1, d = a + C, e = d + 1;
          idx.push(a, d, b, b, d, e);
        }
        if (rows > 1) add(geoFrom(pos, flow, dir, idx, [0, 0, 0, 0]), streamMat);
      }
    }
    return meshes;
  };
  let meshes = build(terrain, [PAT.value.x, PAT.value.y]);
  for (const m of meshes) group.add(m);
  const prepareWindow = (t, w) => {
    const next = {};
    return { next, steps: [() => { next.meshes = build(t, [mod(w.ox, PAT_PERIOD), mod(w.oz, PAT_PERIOD)]); }] };
  };
  const applyWindow = (next) => {
    for (const m of meshes) { group.remove(m); m.geometry.dispose(); }
    meshes = next.meshes;
    for (const m of meshes) group.add(m);
  };

  let enabled = true;
  return {
    group, get meshes() { return meshes; }, ripple, prepareWindow, applyWindow,
    materials: { lake: lakeMat, stream: streamMat, mud: mudMat },
    configure(q) { enabled = true; group.visible = enabled; },
    update(dt) { time.value += dt; },
    setRain(v) { rain.value = v; },   // weather.js: rings from the drops
    setUnder(on) { under.value = on ? 1 : 0; },   // main.js: the camera is under a surface (only then is its underside drawn)
  };
}
