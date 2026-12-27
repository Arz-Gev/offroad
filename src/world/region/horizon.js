import * as THREE from 'three';
import { makeSimplex2D, fbm, smoothstep } from '../noise.js';
import { LAYER } from '../textures.js';
import { FAR_SIZE } from '../terrain.js';
import { ORIGIN } from '../origin.js';
import { OUTER } from './data.js';

const STEP = 2, HALF = 10240, big = makeSimplex2D(8303);

export function buildHorizon(land, layers, snow) {
  const C = OUTER.cell * STEP, n = 2 * HALF / C + 1, o0 = (OUTER.half - HALF) / OUTER.cell, at = (i, j) => land[(o0 + i * STEP) * OUTER.n + o0 + j * STEP];
  const pos = new Float32Array(n * n * 3), nrm = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), idx = [];
  const avg = l => (layers.avg[l].toArray ? layers.avg[l].toArray() : layers.avg[l]), grass = avg(LAYER.alpine), wood = avg(LAYER.canopy), rock = avg(LAYER.crag);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const k = i * n + j, x = i * C - HALF, z = j * C - HALF, h = at(i, j), a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), c = Math.max(0, j - 1), d = Math.min(n - 1, j + 1);
    const gx = (at(b, j) - at(a, j)) / ((b - a) * C), gz = (at(i, d) - at(i, c)) / ((d - c) * C), l = Math.hypot(gx, 1, gz), s = Math.hypot(gx, gz);
    pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z; nrm[k * 3] = -gx / l; nrm[k * 3 + 1] = 1 / l; nrm[k * 3 + 2] = -gz / l;
    const m = fbm(big, x * 0.0011, z * 0.0011, 3), f = Math.min(1, Math.max(0, 0.95 + 0.4 * m)) * smoothstep(650, 540, h - 60 * m) * smoothstep(1.05, 0.8, s) * smoothstep(0.08, 0.22, s + 0.1 * m), r = smoothstep(0.62, 0.92, s + 0.12 * m) * (1 - f * 0.6), w = smoothstep(snow, snow + 140, h + 90 * m) * smoothstep(1.1, 0.7, s);
    for (let q = 0; q < 3; q++) { let v = grass[q] * 0.9; v += (wood[q] - v) * f; v += (rock[q] * 0.8 - v) * r; v += ([0.56, 0.59, 0.63][q] - v) * w; col[k * 3 + q] = v; }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j; idx.push(a, a + 1, a + n, a + n, a + 1, a + n + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(Uint32Array.from(idx), 1));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), hole = { value: new THREE.Vector3(0, 0, FAR_SIZE / 2 - 24) };
  mat.onBeforeCompile = sh => {
    sh.uniforms.uHole = hole;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFarAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFarAt = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform vec3 uHole;
varying vec3 vFarAt;
float farHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float farNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(farHash(i), farHash(i + vec2(1.0, 0.0)), f.x), mix(farHash(i + vec2(0.0, 1.0)), farHash(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (max(abs(vFarAt.x - uHole.x), abs(vFarAt.z - uHole.y)) < uHole.z) discard;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n{ vec2 q = vFarAt.xz + vFarAt.y * vec2(0.6, 0.4); diffuseColor.rgb *= 0.55 + 0.5 * farNoise(q / 90.0) + 0.4 * farNoise(q / 27.0); }');
  };
  mat.customProgramCacheKey = () => 'region-horizon';
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'horizon'; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = false;
  mesh.userData.moved = () => hole.value.set(ORIGIN.x, ORIGIN.z, hole.value.z);
  return mesh;
}
