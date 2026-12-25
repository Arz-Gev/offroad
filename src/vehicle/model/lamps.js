import * as THREE from 'three';

export const LAMP_KNEE = 2.0;
const THIN_BACK = 0.6, THIN_GAIN = 0.55;
const LEAF_MEAN = 0.5;
function installLampShoulder() {
  const C = THREE.ShaderChunk;
  if (C.lights_fragment_begin.includes('tkLampE')) return;
  const spotRE = /(\t\tgetSpotLightInfo\( spotLight, geometryPosition, directLight \);\n)([\s\S]*?)(\t\tRE_Direct\( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight \);\n)/;
  if (!spotRE.test(C.lights_fragment_begin)) { console.warn('lamps: lights_fragment_begin layout changed, lamp shoulder disabled'); return; }
  const k = (1 / (LAMP_KNEE * LAMP_KNEE)).toFixed(6);
  const glsl = `#ifdef TK_THIN
\t\tdirectLight.color *= ${THIN_GAIN.toFixed(2)};\n\t\t{\n\t\t\tfloat tkD = dot( geometryNormal, directLight.direction );\n\t\t\tif ( tkD < 0.0 ) { directLight.direction -= 2.0 * tkD * geometryNormal; directLight.color *= ${THIN_BACK.toFixed(2)}; }\n\t\t}
#endif
#ifdef TK_LEAF
\t\tdirectLight.direction = geometryNormal; directLight.color *= ${LEAF_MEAN.toFixed(2)};
#endif
\t\t{\n\t\t\tfloat tkLampE = max( dot( geometryNormal, directLight.direction ), 0.0 ) * max( directLight.color.r, max( directLight.color.g, directLight.color.b ) );\n\t\t\tdirectLight.color *= inversesqrt( 1.0 + tkLampE * tkLampE * ${k} );\n\t\t}\n${PAIR_GLSL}`;
  C.lights_fragment_begin = C.lights_fragment_begin.replace(spotRE, (m, a, body, re) => `${a}${body}${glsl}${re}`);
  C.lights_pars_begin = C.lights_pars_begin.replace('uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];',
    `uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];\n\tuniform vec4 tkLampPair[ ${3 * LAMP_PAIRS} ];`);
  for (const id in THREE.ShaderLib) {
    const u = THREE.ShaderLib[id].uniforms;
    if (u && 'spotLights' in u) u.tkLampPair = { value: pairData };
  }
  THREE.UniformsLib.lights = { ...THREE.UniformsLib.lights, tkLampPair: { value: pairData } };
}

const LAMP_PAIRS = 3;
const pairData = new Float32Array(LAMP_PAIRS * 12);
const PAIR_GLSL = `#ifndef TK_THIN
\t\tfor ( int tkJ = 0; tkJ < ${LAMP_PAIRS}; tkJ ++ ) {
\t\t\tvec4 tkS = tkLampPair[ 3 * tkJ ];
\t\t\tvec3 tkO = ( viewMatrix * vec4( tkS.xyz, 1.0 ) ).xyz - spotLight.position;
\t\t\tif ( tkS.w > 0.5 && dot( tkO, tkO ) < 2.5e-4 ) {
\t\t\t\tIncidentLight tkL = directLight;
\t\t\t\ttkL.color *= 0.5 * tkLampPair[ 3 * tkJ + 1 ].w;
\t\t\t\ttkL.direction = normalize( ( viewMatrix * vec4( tkLampPair[ 3 * tkJ + 1 ].xyz, 1.0 ) ).xyz - geometryPosition );
\t\t\t\tRE_Direct( tkL, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
\t\t\t\tdirectLight.color *= 0.5 * tkLampPair[ 3 * tkJ + 2 ].w;
\t\t\t\tdirectLight.direction = normalize( ( viewMatrix * vec4( tkLampPair[ 3 * tkJ + 2 ].xyz, 1.0 ) ).xyz - geometryPosition );
\t\t\t}
\t\t}
#endif
`;
installLampShoulder();

const PAIR_ROLES = { head: ['head'], rear: ['tail', 'brake', 'reverse'], aux: ['aux'] };
export function lampPairs(root, rig, lenses) {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  const halfW = new THREE.Box3().setFromObject(root).getSize(v).x / 2;
  const sides = (light, roles) => {
    const mats = new Set(roles.flatMap(r => lenses[r] || []).filter(mt => !mt.userData.noPair));
    const box = [new THREE.Box3(), new THREE.Box3()];
    root.traverse(o => {
      if (!o.isMesh || !mats.has(o.material)) return;
      m.multiplyMatrices(toRoot, o.matrixWorld);
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m);
        if (Math.abs(v.z - light.position.z) < 1.5 && Math.abs(v.x) > 0.15) box[v.x < 0 ? 0 : 1].expandByPoint(v);
      }
    });
    const [l, r] = box.map(b => b.isEmpty() ? null : b.getCenter(new THREE.Vector3()));
    if (!l && !r) {
      const x = 0.75 * halfW;
      return { light, l: light.position.clone().setX(-x), r: light.position.clone().setX(x) };
    }
    return { light, l: l || r.clone().setX(-r.x), r: r || l.clone().setX(-l.x) };
  };
  const pairs = [sides(rig.head, PAIR_ROLES.head), sides(rig.rear, PAIR_ROLES.rear)];
  const bodyAux = rig.aux.filter(L => L.parent === root);
  if (bodyAux.length === 1) pairs.push(sides(bodyAux[0], PAIR_ROLES.aux));
  return pairs;
}

const _w = new THREE.Vector3();
export function writeLampPairs(rig, root) {
  if (!rig.pairs || !rig.head.parent) return;
  pairData.fill(0);
  rig.pairs.forEach((p, j) => {
    if (j >= LAMP_PAIRS) return;
    _w.setFromMatrixPosition(p.light.matrixWorld).toArray(pairData, 12 * j);
    pairData[12 * j + 3] = 1;
    _w.copy(p.l).applyMatrix4(root.matrixWorld).toArray(pairData, 12 * j + 4);
    _w.copy(p.r).applyMatrix4(root.matrixWorld).toArray(pairData, 12 * j + 8);
    pairData[12 * j + 7] = p.wl ?? 1; pairData[12 * j + 11] = p.wr ?? 1;
  });
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function makeCookie(fn, angle, N = 512, soft = 0.32) {
  const T = Math.tan(angle);
  const vals = new Float32Array(N * N);
  let max = 0;
  for (let j = 0; j < N; j++) {
    const ty = ((j + 0.5) / N * 2 - 1) * T;
    for (let i = 0; i < N; i++) {
      const tx = ((i + 0.5) / N * 2 - 1) * T;
      const az = Math.atan(tx);
      const el = Math.atan2(ty, Math.sqrt(1 + tx * tx));
      const off = Math.acos(1 / Math.sqrt(1 + tx * tx + ty * ty));
      const v = fn(el, az) * smooth(angle, angle - soft, off);
      vals[j * N + i] = v;
      if (v > max) max = v;
    }
  }
  const data = new Uint16Array(N * N * 4);
  const one = THREE.DataUtils.toHalfFloat(1);
  for (let k = 0; k < N * N; k++) {
    const c = THREE.DataUtils.toHalfFloat(vals[k] / max);
    data[k * 4] = data[k * 4 + 1] = data[k * 4 + 2] = c;
    data[k * 4 + 3] = one;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  t.colorSpace = THREE.NoColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  t.userData.peak = max;
  return t;
}

function lowBeam(el, az) {
  const d = -el;
  const base = 0.009;
  const kick = az > 0.02 ? Math.min((az - 0.02) * 0.27, 0.026) : 0;
  const cut = base - kick;
  const band = 0.04 + 0.11 * Math.min(1, Math.abs(az) / 0.6);
  const below = smooth(cut - 0.5 * band, cut + band, d);
  const dd = Math.max(0, d - base);
  const v = 1 / (1 + Math.pow(dd / 0.032, 2.6));
  const w = 0.24 + 0.45 * Math.min(1, dd / 0.22);
  const h = 0.3 * Math.exp(-((az / 0.09) ** 2)) + 0.7 * Math.exp(-((az / w) ** 2));
  const near = 1 - smooth(0.32, 0.5, d);
  const stray = 0.07 * Math.exp(-((Math.max(0, el) / 0.25) ** 2)) * Math.exp(-((az / 0.5) ** 2));
  return below * v * h * near + (1 - below) * stray;
}

function highBeam(el, az) {
  const hot = 1.5 * Math.exp(-(((el - 0.004) / 0.035) ** 2)) * Math.exp(-((az / 0.14) ** 2));
  const fill = 0.45 * Math.exp(-((el / 0.09) ** 2)) * Math.exp(-((az / 0.34) ** 2));
  return lowBeam(el, az) + hot + fill * smooth(-0.42, -0.2, el);
}

function auxBeam(el, az) {
  const h = 0.5 * Math.exp(-((az / 0.11) ** 2)) + 0.5 * Math.exp(-((az / 0.42) ** 2));
  let v;
  if (el > -0.005) v = Math.exp(-(((el + 0.005) / 0.05) ** 2));
  else v = 1 / (1 + Math.pow((-el - 0.005) / 0.05, 2.8));
  const near = 1 - smooth(0.36, 0.55, -el);
  return h * v * near;
}

export const BEAM = {
  low: 18000,
  highGain: 0.9,
  aux: 30000,
  searchlight: 55000,
};

export function buildLightRig(root, at) {
  const ANG = 0.78;
  const cookies = {
    low: makeCookie(lowBeam, ANG),
    high: makeCookie(highBeam, ANG),
    aux: makeCookie(auxBeam, ANG, 256),
  };
  const rig = { cookies };

  const spot = (color, pos, dir, angle, penumbra, dist, parent = root) => {
    const L = new THREE.SpotLight(color, 0, dist, angle, penumbra, 2);
    L.position.set(...pos);
    L.target.position.set(pos[0] + dir[0] * 10, pos[1] + dir[1] * 10, pos[2] + dir[2] * 10);
    parent.add(L); parent.add(L.target);
    L.visible = false;
    return L;
  };
  rig.head = spot(0xfff0da, at.head, [0, 0, -1], ANG, 0.08, 150);
  rig.head.map = cookies.low;
  rig.head.castShadow = true;
  rig.head.shadow.mapSize.set(1024, 1024);
  rig.head.shadow.bias = -0.0006;
  rig.head.shadow.normalBias = 0.025;
  rig.head.shadow.camera.near = 0.35;
  rig.head.shadow.autoUpdate = false;
  rig.head.userData.peak = { low: BEAM.low, high: BEAM.low * BEAM.highGain * cookies.high.userData.peak / cookies.low.userData.peak };

  rig.aux = (at.aux || []).map(p => {
    const cone = p.userData?.cone;
    const L = p.isObject3D ? spot(0xeef3ff, [0, 0, 0], [0, 0, -1], cone || ANG, cone ? 0.5 : 0.08, 300, p) : spot(0xeef3ff, p, [0, 0, -1], ANG, 0.08, 240);
    if (!cone) L.map = cookies.aux;
    L.userData.peak = cone ? BEAM.searchlight : BEAM.aux;
    return L;
  });

  rig.rear = spot(0xff2a10, at.rear, [0, -0.12, 1], 1.2, 0.6, 11);
  return rig;
}

const LENS_COLOR = { amber: [1, 0.55, 0.1], beacon: [1, 0.55, 0.1], tail: [1, 0.1, 0.05], brake: [1, 0.1, 0.05] };
export function modelLenses(shell, lenses = {}) {
  const roles = {}, byPattern = new Map();
  for (const [role, pattern] of Object.entries(lenses)) {
    if (!byPattern.has(pattern)) {
      const re = new RegExp(pattern), copies = new Map();
      shell.traverse(o => {
        if (!o.isMesh || !(re.test(o.material.name) || re.test(o.name))) return;
        let mat = copies.get(o.material);
        if (!mat) {
          mat = o.material.clone(); mat.emissive = new THREE.Color(...(LENS_COLOR[role] || [1, 1, 1])); mat.emissiveIntensity = 0;
          if (mat.transparent) mat.userData.clearOpacity = mat.opacity;
          copies.set(o.material, mat);
        }
        o.material = mat;
      });
      byPattern.set(pattern, [...copies.values()]);
    }
    if (byPattern.get(pattern).length) roles[role] = byPattern.get(pattern);
  }
  return roles;
}
