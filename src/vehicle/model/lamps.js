import * as THREE from 'three';
import { LIT as SHARED } from '../../render/gi.js';

export const LAMP_KNEE = 2.0;
const THIN_BACK = 0.6, THIN_GAIN = 0.55;
const LEAF_MEAN = 0.5;
const LAMP_PAIRS = 3, PAIRED = 3;
const pairData = new Float32Array(LAMP_PAIRS * 8);
const TILE = 512, COOKIE = { tkCookie: { value: null }, tkHigh: { value: 0 } };
SHARED.push(COOKIE);
const LIT = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const SPOTS = `#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )

	float tkSeen[ NUM_SPOT_LIGHTS ];
	vec3 tkAt;
	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLightShadow;
	#endif

	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {

		tkSeen[ i ] = 1.0;
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#define SPOT_LIGHT_MAP_INDEX UNROLLED_LOOP_INDEX
		#elif ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		#define SPOT_LIGHT_MAP_INDEX NUM_SPOT_LIGHT_MAPS
		#else
		#define SPOT_LIGHT_MAP_INDEX ( UNROLLED_LOOP_INDEX - NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#endif
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_COORDS )
		tkAt = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;
		if ( spotLights[ i ].color.r > 0.0 && vSpotLightCoord[ i ].w > 0.0 && all( lessThan( abs( tkAt * 2.0 - 1.0 ), vec3( 1.0 ) ) ) ) {
			#if ( SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS )
			tkSeen[ i ] = textureLod( tkCookie, vec2( ( clamp( tkAt.x, ${(0.5 / TILE).toFixed(6)}, ${(1 - 0.5 / TILE).toFixed(6)} ) + ( SPOT_LIGHT_MAP_INDEX == 0 ? tkHigh : 2.0 ) ) / 3.0, tkAt.y ), 0.0 ).r;
			#endif
			#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
			spotLightShadow = spotLightShadows[ i ];
			if ( receiveShadow ) tkSeen[ i ] *= getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] );
			#endif
		}
		#endif
		#undef SPOT_LIGHT_MAP_INDEX

	}
	#pragma unroll_loop_end

	for ( int i = 0; i < NUM_SPOT_LIGHTS + int( min( 0.0, tkLampPair[ 0 ].w ) ); i ++ ) {

		getSpotLightInfo( spotLights[ i ], geometryPosition, directLight );
		if ( directLight.visible ) {
			directLight.color *= tkSeen[ i ];
			#ifdef TK_THIN
			float tkD = dot( geometryNormal, directLight.direction );
			directLight.color *= tkD < 0.0 ? ${(THIN_GAIN * THIN_BACK).toFixed(3)} : ${THIN_GAIN.toFixed(3)};
			directLight.direction -= 2.0 * min( tkD, 0.0 ) * geometryNormal;
			#endif
			#ifdef TK_LEAF
			directLight.direction = geometryNormal; directLight.color *= ${LEAF_MEAN.toFixed(2)};
			#endif
			float tkE = max( dot( geometryNormal, directLight.direction ), 0.0 ) * max( directLight.color.r, max( directLight.color.g, directLight.color.b ) );
			directLight.color *= inversesqrt( 1.0 + tkE * tkE * ${(1 / (LAMP_KNEE * LAMP_KNEE)).toFixed(6)} );
			#ifdef TK_THIN
			${LIT}
			#else
			int tkP = 2 * ( int( spotLights[ i ].decay + 0.5 ) - ${PAIRED} );
			vec3 tkC = directLight.color;
			for ( int j = 0; j < ( tkP < 0 ? 1 : 2 ); j ++ ) {
				if ( tkP >= 0 ) {
					vec4 tkO = tkLampPair[ tkP + j ];
					directLight.color = tkC * tkO.w;
					directLight.direction = normalize( ( viewMatrix * vec4( tkO.xyz, 1.0 ) ).xyz - geometryPosition );
				}
				${LIT}
			}
			#endif
		}

	}

#endif`;
function installLamps() {
  const C = THREE.ShaderChunk, from = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', to = /#pragma unroll_loop_end\s+#endif/g;
  if (C.lights_fragment_begin.includes('tkSeen')) return;
  const a = to.lastIndex = C.lights_fragment_begin.indexOf(from), end = a < 0 ? null : to.exec(C.lights_fragment_begin), falloff = 'spotLight.distance, spotLight.decay )', list = 'uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];';
  if (!end || !C.lights_pars_begin.includes(falloff) || !C.lights_pars_begin.includes(list)) { console.warn('lamps: the light chunks changed, lamps are plain spot lights'); return; }
  C.lights_fragment_begin = C.lights_fragment_begin.slice(0, a) + SPOTS + C.lights_fragment_begin.slice(end.index + end[0].length);
  C.lights_pars_begin = C.lights_pars_begin.replace(falloff, 'spotLight.distance, 2.0 )').replace(list, `${list}\n\tuniform vec4 tkLampPair[ ${2 * LAMP_PAIRS} ];\n\tuniform sampler2D tkCookie;\n\tuniform float tkHigh;`);
  for (const id in THREE.ShaderLib) {
    const u = THREE.ShaderLib[id].uniforms;
    if (u && 'spotLights' in u) u.tkLampPair = { value: pairData };
  }
  THREE.UniformsLib.lights = { ...THREE.UniformsLib.lights, tkLampPair: { value: pairData } };
}
installLamps();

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
    p.light.decay = PAIRED + j;
    _w.copy(p.l).applyMatrix4(root.matrixWorld).toArray(pairData, 8 * j);
    _w.copy(p.r).applyMatrix4(root.matrixWorld).toArray(pairData, 8 * j + 4);
    pairData[8 * j + 3] = 0.5 * (p.wl ?? 1); pairData[8 * j + 7] = 0.5 * (p.wr ?? 1);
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

const ANG = 0.78;
let beams = null;
function beamCookies() {
  if (beams) return beams;
  beams = { low: makeCookie(lowBeam, ANG, TILE), high: makeCookie(highBeam, ANG, TILE), aux: makeCookie(auxBeam, ANG, TILE) };
  const data = new Uint16Array(3 * TILE * TILE);
  Object.values(beams).forEach((t, k) => { const from = t.image.data; for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) data[(j * 3 + k) * TILE + i] = from[(j * TILE + i) * 4]; });
  const all = COOKIE.tkCookie.value = new THREE.DataTexture(data, 3 * TILE, TILE, THREE.RedFormat, THREE.HalfFloatType);
  all.magFilter = all.minFilter = THREE.LinearFilter;
  all.needsUpdate = true;
  return beams;
}

export function setHighBeam(on) { COOKIE.tkHigh.value = on ? 1 : 0; }

export function buildLightRig(root, at) {
  const cookies = beamCookies();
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

export function lampStandIns({ look }) {
  const own = look.body === 'defender' ? [0] : look.lamps?.aux || [], cookie = new THREE.Texture();
  const beams = (typeof own[0] === 'number' ? 1 : own.length) + (look.lightBar ? 1 : 0), lamp = (map = null, castShadow = false) => Object.assign(new THREE.SpotLight(), { map, castShadow });
  return [lamp(cookie, true), ...Array.from({ length: beams }, () => lamp(cookie)), ...(look.searchlights || []).map(() => lamp()), lamp()];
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
