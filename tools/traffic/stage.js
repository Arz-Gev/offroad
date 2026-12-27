import * as THREE from 'three';
import { installShaderPatches } from '../../src/render/shaderPatches.js';
import '../../src/vehicle/model/lamps.js';
import { installBeams } from '../../src/traffic/beams.js';
import { TrafficView } from '../../src/traffic/view.js';
import { loadFleet } from '../../src/traffic/fleet.js';
import { loadSurfaces } from '../../src/vehicle/model/surface.js';
import { KINDS, paintsOf } from '../../src/traffic/kinds.js';
import { buildLightRig } from '../../src/vehicle/model/lamps.js';
installShaderPatches(); installBeams();
const Q = new URLSearchParams(location.search), night = +(Q.get('dark') || 0);
const r = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, preserveDrawingBuffer: true });
r.setSize(+(Q.get('w') || 960), +(Q.get('h') || 540)); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = night ? 1.6 : 0.62; r.debug.checkShaderErrors = true;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(+(Q.get('fov') || 32), r.domElement.width / r.domElement.height, 0.1, 3000);
const sky = new THREE.Scene(), dome = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { k: { value: night ? 0.02 : 1 } }, vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: `varying vec3 d; uniform float k;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.98, 78.2))) * 43758.5); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
void main(){ vec3 v = normalize(d); float az = atan(v.x, v.z); float ridge = 0.05 + 0.06 * n(vec2(az * 6.0, 1.0)) + 0.03 * n(vec2(az * 40.0, 2.0)); vec3 c = mix(vec3(0.9, 0.95, 1.05), vec3(0.16, 0.32, 0.75), pow(max(v.y, 0.0), 0.5)); float cl = smoothstep(0.45, 0.75, n(v.xz / (v.y + 0.12) * 1.6) * 0.65 + n(v.xz / (v.y + 0.12) * 5.0) * 0.35); c = mix(c, vec3(1.1), cl * smoothstep(0.02, 0.2, v.y)); vec3 s = normalize(vec3(0.55, 0.6, -0.55)); c += vec3(40.0, 36.0, 30.0) * smoothstep(0.9985, 0.9995, dot(v, s)); if (v.y < ridge) c = mix(vec3(0.05, 0.075, 0.035), vec3(0.1, 0.12, 0.06), n(vec2(az * 90.0, v.y * 200.0))); if (v.y < 0.0) c = vec3(0.13, 0.125, 0.115); gl_FragColor = vec4(c * k, 1.0); }` }));
sky.add(dome);
const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(sky, 0, 0.1, 100).texture; scene.background = scene.environment; scene.backgroundBlurriness = 0.03;
const sun = new THREE.DirectionalLight(0xfff0dc, night ? 0.05 : 3.4); sun.position.set(55, 60, -55); scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x4a4947, roughness: 0.92 })); scene.add(ground);
if (night) { const root = new THREE.Group(); scene.add(root); const rig = buildLightRig(root, { head: [0, 0.9, 200], rear: [0, 0.9, 203] }); rig.head.visible = true; rig.head.castShadow = false; rig.head.intensity = 1; }
const fleet = await loadFleet('/'); await loadSurfaces('/');
const origin = { x: 0, z: 0 }, view = new TrafficView({ scene, fleet, origin }), ids = (Q.get('kinds') || Object.keys(KINDS).join(',')).split(','), cars = [];
ids.forEach((id, i) => { const K = KINDS[id], P = paintsOf(id), yaw = +(Q.get('yaw') || 0) * Math.PI / 180, row = i - (ids.length - 1) / 2; cars.push({ K, half: K.len / 2, paint: P[(+(Q.get('paint') || 0) + i) % P.length], plate: 7 + i * 5, look: 0.13 * i, x: row * +(Q.get('gap') || 3.2), y: 0, z: +(Q.get('z') || 0) + i * +(Q.get('dz') || 0), hx: -Math.sin(yaw), hz: -Math.cos(yaw), grade: 0, v: 0, a: 0, spin: 0.4 + i, steer: +(Q.get('steer') || 0), dirt: +(Q.get('dirt') || 0.3), wob: i, blink: +(Q.get('blink') || 0), hazard: false, brakeLamp: !!Q.get('brake'), lampsOn: night > 0 || !!Q.get('lamps'), high: !!Q.get('high'), flash: 0, state: Q.get('wreck') ? 1 : 0, dents: Q.get('wreck') ? [{ x: 0.35, y: 0.6, z: -K.len / 2, nx: 0, ny: 0, nz: 1, deep: 0.34, wide: 0.7 }, { x: -K.wide / 2, y: 0.7, z: 0.4, nx: 1, ny: 0, nz: 0, deep: 0.2, wide: 0.6 }] : null, dentRev: 1 }); });
const eye = (Q.get('eye') || '5,1.6,-7').split(',').map(Number), look = (Q.get('look') || '0,0.7,0').split(',').map(Number);
cam.position.set(...eye); cam.lookAt(...look); cam.updateMatrixWorld();
const t0 = performance.now();
for (let i = 0; i < 3; i++) { view.update(0.016, { cars, camera: cam, dark: night, time: 0.1, pixels: r.domElement.height }); r.render(scene, cam); }
r.getContext().finish();
window.info = { ms: performance.now() - t0, tris: r.info.render.triangles, calls: r.info.render.calls, programs: r.info.programs.length };
window.ready = true;
