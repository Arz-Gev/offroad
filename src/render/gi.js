import * as THREE from 'three';
import { MAP_SIZE, LIGHT_N } from '../world/terrain.js';

export const GI = {
  sun: { x: 0, y: 0, z: 0, w: 1 },
  sky: { x: 0, y: 0, z: 0, w: 0 },
  ground: { x: 0.13, y: 0.13, z: 0.07, w: 1 / MAP_SIZE },
  leaf: { x: 0.05, y: 0.085, z: 0.016, w: 2.0 },
  side: { x: 0, y: 0, z: 0, w: 0 }, dir: { x: 0, y: 1, z: 0, w: 0 },
  map: (() => {
    const t = new THREE.DataTexture(new Uint8Array(LIGHT_N * LIGHT_N * 4).fill(255), LIGHT_N, LIGHT_N, THREE.RGBAFormat);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  })(),
};

export const GI_TRACED = {
  tGI: { value: null },
  giPrevVP: { value: new THREE.Matrix4() },
  giAtlas: { value: new THREE.Vector4(0, 0, 1, 1) },
  giRes: { value: new THREE.Vector2(1, 1) },
  giCarMove: { value: new THREE.Matrix4() },
  giCarAt: { value: new THREE.Vector4(0, 0, 0, 0) },
  giCarDir: { value: new THREE.Vector3(0, 0, 1) },
  giPart: { value: 1 / 3 },
  giLod: { value: 0 },
  giTouch: { value: new THREE.Vector4(0, 0, 0.7, 0.35) },
};

export const LIT = [GI_TRACED];

export function giSticky(root, own) {
  root.traverse(o => {
    for (const m of [].concat(o.material || [])) if (m.defines && !('GI_STICKY' in m.defines)) { m.defines.GI_STICKY = ''; m.giOwn = own; m.needsUpdate = true; }
  });
}

export function giUniforms() {
  return { giSun: { value: GI.sun }, giSky: { value: GI.sky }, giGround: { value: GI.ground }, giLeaf: { value: GI.leaf }, giSide: { value: GI.side }, giDir: { value: GI.dir }, giMap: { value: GI.map } };
}

export function setLightMap(renderer, data) {
  GI.map.image.data.set(data);
  GI.map.needsUpdate = true;
  renderer.initTexture(GI.map);
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < data.length; i += 4 * 7) { r += data[i] * data[i]; g += data[i + 1] * data[i + 1]; b += data[i + 2] * data[i + 2]; }
  const k = 7 / (LIGHT_N * LIGHT_N * 255 * 255);
  GI.ground.x = r * k; GI.ground.y = g * k; GI.ground.z = b * k;
  return GI.ground;
}

export function airLight(x, z, cloud, out) {
  const u = Math.min(LIGHT_N - 1, Math.max(0, Math.floor((x / MAP_SIZE + 0.5) * LIGHT_N))), v = Math.min(LIGHT_N - 1, Math.max(0, Math.floor((z / MAP_SIZE + 0.5) * LIGHT_N)));
  const { data } = GI.map.image, k = (v * LIGHT_N + u) * 4, open = data[k + 3] / 255, beam = cloud * (0.15 + 0.85 * open);
  const mix = (i, sun, sky) => { const s = sky * open * open; out[i] = (s + (data[k + i] / 255) ** 2 * (sun * beam + s)) / (2 * Math.PI); };
  mix(0, GI.sun.x, GI.sky.x); mix(1, GI.sun.y, GI.sky.y); mix(2, GI.sun.z, GI.sky.z);
  return out;
}

const GI_PARS = `
#define GI_PARS
uniform vec4 giSun;
uniform vec4 giSky;
uniform vec4 giGround;
uniform vec4 giLeaf;
uniform vec4 giSide;
uniform vec4 giDir;
uniform sampler2D tGI;
uniform mat4 giPrevVP;
uniform vec4 giAtlas;
uniform vec2 giRes;
uniform vec4 giTouch;
uniform mat4 giCarMove;
uniform vec4 giCarAt;
uniform vec3 giCarDir;
uniform float giPart;
#ifndef GI_LOCAL
uniform sampler2D giMap;
#endif
float giCloud = 1.0;
float giLift = 0.0;
float giOpen = 1.0;
vec3 giNear = vec3( 0.0 );
#ifdef GI_STICKY
#define GI_SEEN( L ) mix( giNear, L, giOpen )
#else
#define GI_SEEN( L ) ( ( L ) * giOpen )
#endif
#define CAR_BOUNCE 0.25
#define CAB_GAIN 3.0
#define CAB_BOUNCE 0.55
#define CAB_FLOOR 0.075
#ifdef GI_LOCAL
vec4 giLocal = vec4( 0.13, 0.13, 0.07, 1.0 );
#endif
`;

const GI_DIFFUSE = `
			#if defined( STANDARD ) && ! defined( GI_OFF )
			#ifdef GI_CABIN
			cabStart( cameraPosition - ( vec4( vViewPosition, 0.0 ) * viewMatrix ).xyz, ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz );
			float giAll = 0.0; vec4 giW = vec4( 0.0 );
			if ( cabK > 0.0 ) giW = cabOpen( giAll );
			#endif
			if ( giAtlas.x > 0.5 ) {
				vec3 giE = vec3( 0.0 );
				#ifdef GI_CABIN
				if ( cabK < 0.999 ) {
				#endif
				vec3 giP = cameraPosition - ( vec4( vViewPosition, 0.0 ) * viewMatrix ).xyz;
				#ifdef GI_STICKY
				float giMine = giOwn;
				#else
				const float giMine = 0.0;
				#endif
				float giStick = giMine;
				if ( giMine < 0.5 && giCarAt.w > 0.0 ) {
					vec3 giQ = giP - giCarAt.xyz;
					giQ -= giCarDir * clamp( dot( giQ, giCarDir ), - giCarAt.w, giCarAt.w );
					giStick = 1.0 - smoothstep( 1.4, 3.0, length( giQ ) );
				}
				vec3 giPp = giStick > 0.0 ? mix( giP, ( giCarMove * vec4( giP, 1.0 ) ).xyz, giStick ) : giP;
				vec4 giC = giPrevVP * vec4( giPp, 1.0 );
				vec2 giUv = giC.w > 0.0 ? giC.xy / giC.w * 0.5 + 0.5 : giAtlas.x > 1.5 ? vec2( 0.5, 0.3 ) : gl_FragCoord.xy * giAtlas.zw;
				float giZ = giC.w;
				giUv = clamp( giUv, vec2( giAtlas.y, 0.002 ), vec2( 1.0 - giAtlas.y, 0.998 ) );
				vec2 giU3 = vec2( giUv.x * giPart, giUv.y );
				vec4 giA = texture2D( tGI, giU3 ), giY;
				vec3 giX = texture2D( tGI, vec2( giU3.x + 2.0 * giPart, giU3.y ) ).xyz;
				#ifdef GI_FAST
				if ( false ) {
				#else
				if ( abs( giA.a - giZ ) > 0.08 * giZ + 0.06 || abs( giX.z - giMine ) > 0.3 ) {
				#endif
					vec2 giS = giUv * giRes - 0.5, giF = fract( giS );
					ivec2 giI = ivec2( floor( giS ) ), giMax = ivec2( giRes ) - 1, giW = ivec2( int( giRes.x ), 0 );
					vec4 giSA = vec4( 0.0 ), giSY = vec4( 0.0 ); vec3 giSX = vec3( 0.0 ); float giWs = 0.0;
					for ( int giK = 0; giK < 4; giK ++ ) {
						ivec2 giO = ivec2( giK & 1, giK >> 1 ), giQ = clamp( giI + giO, ivec2( 0 ), giMax );
						vec4 giT = texelFetch( tGI, giQ, 0 );
						vec3 giTX = texelFetch( tGI, giQ + 2 * giW, 0 ).xyz;
						float giWk = ( ( giO.x == 1 ? giF.x : 1.0 - giF.x ) * ( giO.y == 1 ? giF.y : 1.0 - giF.y ) + 0.02 ) / ( 0.02 * giZ + 0.01 + abs( giT.a - giZ ) ) * ( abs( giTX.z - giMine ) > 0.5 ? 0.02 : 1.0 );
						giSA += giT * giWk; giSY += texelFetch( tGI, giQ + giW, 0 ) * giWk; giSX += giTX * giWk; giWs += giWk;
					}
					giA = giSA / giWs; giY = giSY / giWs; giX = giSX / giWs;
				} else {
					giY = texture2D( tGI, vec2( giU3.x + giPart, giU3.y ) );
				}
				vec3 giNw = ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz;
				#ifdef GI_LEAF
				giNw = giNw * 0.35 + vec3( 0.0, 0.55, 0.0 );
				#endif
				giE = PI * max( giA.rgb + 0.6666667 * ( giY.rgb * giNw.y + giA.rgb * ( dot( giX.xy, giNw.xz ) / max( dot( giA.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-6 ) ) ), 0.1 * giA.rgb );
				giOpen = min( giY.a * 2.2, 1.0 );
				#ifdef GI_STICKY
				vec3 giBack = ( PI * CAR_BOUNCE ) * texelFetch( tGI, ivec2( 3 * int( giRes.x ), 0 ), 0 ).rgb;
				giE = sqrt( giE * giE + giBack * giBack );
				#endif
				#ifdef GI_CABIN
				}
				if ( cabK > 0.0 ) {
					int giAt = 3 * int( giRes.x );
					vec3 giCA = texelFetch( tGI, ivec2( giAt, 0 ), 0 ).rgb, giCY = texelFetch( tGI, ivec2( giAt + 1, 0 ), 0 ).rgb;
					vec2 giCX = texelFetch( tGI, ivec2( giAt + 2, 0 ), 0 ).xy;
					giW *= CAB_GAIN;
					vec3 giIn = max( giCA * giW.w + giCY * giW.y + giCA * ( dot( giCX, giW.xz ) / max( dot( giCA, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-6 ) ), 0.1 * giCA * giW.w );
					giIn += giCA * ( CAB_BOUNCE * giAll + CAB_FLOOR );
					cabGlow = giCA * ( 0.06 * giAll + 0.008 );
					giE = mix( giE, PI * giIn, cabK );
					giOpen = mix( giOpen, 1.0, cabK );
				}
				#endif
				giNear = giE * RECIPROCAL_PI;
				iblIrradiance += giE;
			} else {
				#ifdef GI_CABIN
				vec3 giNv = cabK > 0.5 ? normalize( ( viewMatrix * vec4( giW.xyz + vec3( 0.0, 1e-4, 0.0 ), 0.0 ) ).xyz ) : geometryNormal;
				#else
				vec3 giNv = geometryNormal;
				#endif
				vec3 giProbe = getIBLIrradiance( giNv );
				vec3 giN = ( vec4( giNv, 0.0 ) * viewMatrix ).xyz;
				float giDn = 0.5 - 0.5 * giN.y;
				#ifdef GI_LOCAL
				vec4 giM = giLocal;
				#else
				vec2 giUv = ( cameraPosition.xz - vec2( dot( vViewPosition, viewMatrix[ 0 ].xyz ), dot( vViewPosition, viewMatrix[ 2 ].xyz ) ) ) * giGround.w;
				vec4 giM = texture2D( giMap, giUv + 0.5 );
				giM.rgb *= giM.rgb;
				giM = mix( giM, vec4( giGround.rgb, 1.0 ), smoothstep( 0.47, 0.5, max( abs( giUv.x ), abs( giUv.y ) ) ) );
				#endif
				giM.a = mix( giM.a, 1.0, giLift );
				giOpen = giM.a;
				float giCover = clamp( ( 1.0 - giM.a ) * 1.64, 0.0, 1.0 );
				vec3 giSkyE = max( giProbe - giGround.rgb * ( giSun.rgb * giSun.w + giSky.rgb ) * giDn, vec3( 0.0 ) );
				float giLit = giCloud * giShade;
				vec3 giE = ( giSun.rgb + giSide.rgb * ( 1.0 - dot( giN.xz, giDir.xz ) ) ) * ( giLit * ( 1.0 - 0.85 * giCover ) ) + giSky.rgb * giM.a;
				vec3 giSum = giSkyE * giM.a + giM.rgb * giE * ( giDn * giLeaf.w ) + giLeaf.rgb * giSun.rgb * ( giLit * giCover * ( 1.0 - 0.5 * giDn ) );
				#ifdef GI_CABIN
				cabGlow = giSum * ( ( 0.06 * giAll + 0.008 ) * 0.3183 );
				giSum *= mix( 1.0, giW.w * CAB_GAIN + CAB_BOUNCE * giAll + CAB_FLOOR, cabK );
				#endif
				giNear = giSum * RECIPROCAL_PI;
				iblIrradiance += giSum;
			}
			#else
			iblIrradiance += getIBLIrradiance( geometryNormal );
			#endif
`;

let installed = false;
export function installGI() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;
  const line = 'iblIrradiance += getIBLIrradiance( geometryNormal );', rad = 'radiance += iblRadiance;';
  if (!C.lights_fragment_maps.includes(line) || !C.lights_fragment_maps.includes(rad)) {
    console.warn('gi: lights_fragment_maps layout changed, the indirect light is the plain probe');
    return;
  }
  C.lights_fragment_maps = C.lights_fragment_maps.replace(line, GI_DIFFUSE)
    .replace(rad, '#ifdef ENV_LOCAL\n\tradiance += iblRadiance;\n\t#else\n\tradiance += GI_SEEN( iblRadiance );\n\t#endif')
    .replace('clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );',
      '#ifdef ENV_LOCAL\n\t\tclearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );\n\t\t#else\n\t\tclearcoatRadiance += GI_SEEN( getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) );\n\t\t#endif');
  C.lights_fragment_maps += `
#if defined( GI_CABIN ) && defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
if ( cabK > 0.0 ) {
	radiance = cabSee( radiance, normalize( mix( reflect( - geometryViewDir, geometryNormal ), geometryNormal, pow4( material.roughness ) ) ), material.roughness );
	#ifdef USE_CLEARCOAT
	clearcoatRadiance = cabSee( clearcoatRadiance, reflect( - geometryViewDir, geometryClearcoatNormal ), material.clearcoatRoughness );
	#endif
}
#endif
`;
  C.lights_pars_begin = GI_PARS + C.lights_pars_begin;
  C.opaque_fragment += '\n#ifdef GI_PARS\nif ( giAtlas.x > 1.5 ) gl_FragColor.rgb *= min( 1.0, 4.0 / max( max( gl_FragColor.r, gl_FragColor.g ), max( gl_FragColor.b, 1e-4 ) ) );\n#endif\n#if defined( GI_STICKY ) && defined( OPAQUE )\nif ( giOwn > 0.5 ) gl_FragColor.a = - 1.0;\n#endif\n';
  C.common += '\nuniform float giLod;\n#ifdef GI_STICKY\nuniform float giOwn;\n#endif\n';
  C.map_fragment = C.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, vMapUv, giLod )');
  C.normal_fragment_maps = C.normal_fragment_maps.replaceAll('texture2D( normalMap, vNormalMapUv )', 'texture2D( normalMap, vNormalMapUv, giLod )');
  for (const k in THREE.ShaderLib) {
    const u = THREE.ShaderLib[k].uniforms;
    if (u && 'directionalLights' in u) Object.assign(u, giUniforms());
  }
  THREE.UniformsLib.lights = { ...THREE.UniformsLib.lights, ...giUniforms() };
  const proto = THREE.Material.prototype, base = proto.onBeforeCompile;
  Object.defineProperty(proto, 'onBeforeCompile', {
    configurable: true,
    get() {
      if (!this._giHook) {
        const user = this._giUser || base;
        this._giHook = function (sh, r) { user.call(this, sh, r); if (this.giOwn && sh.uniforms) sh.uniforms.giOwn = this.giOwn; if (sh.uniforms && 'directionalLights' in sh.uniforms) Object.assign(sh.uniforms, ...LIT); };
      }
      return this._giHook;
    },
    set(fn) { this._giUser = fn; this._giHook = null; },
  });
  proto.customProgramCacheKey = function () { return (this._giUser || base).toString(); };
}
