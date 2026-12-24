import * as THREE from 'three';
import { installCascadeShadowChunks } from './cascadeShadow.js';
import { cloudUniforms } from '../world/clouds.js';
import { installGI } from './gi.js';
import { installSkyline } from './skyline.js';

export const ATMO = {
  atmoSun: { x: 0, y: 1, z: 0, w: 0.02 },
  atmoAway: { x: 0.5, y: 0.6, z: 0.7, w: 0 },
  atmoSide: { x: 0.5, y: 0.6, z: 0.7, w: 0.0003 },
  atmoToward: { x: 0.6, y: 0.6, z: 0.6, w: 1 },
  atmoGlow: { x: 0, y: 0, z: 0, w: 0.7 },
  atmoMist: { x: 0, y: 0.11, z: -6, w: 0 },
  atmoVista: { x: 0, y: 512, z: 4096, w: 0 },
};

export function atmosphereUniforms() {
  const u = {};
  for (const k in ATMO) u[k] = { value: ATMO[k] };
  return u;
}

export const setVec4 = (o, x, y, z, w) => { o.x = x; o.y = y; o.z = z; if (w !== undefined) o.w = w; };

const FOG_PARS_VERTEX = `
#if defined( USE_FOG ) && ! defined( STANDARD )
	varying float vFogDepth;
	varying vec3 vFogWorldDir;
#endif
`;

const FOG_VERTEX = `
#if defined( USE_FOG ) && ! defined( STANDARD )
	vFogDepth = - mvPosition.z;
	vFogWorldDir = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;
#endif
`;

const FOG_PARS_FRAGMENT = `
#ifdef USE_FOG
	uniform vec3 fogColor;
	#ifdef STANDARD
		#define vFogDepth vViewPosition.z
		#define vFogWorldDir ( - ( vec4( vViewPosition, 0.0 ) * viewMatrix ).xyz )
	#else
		varying float vFogDepth;
		varying vec3 vFogWorldDir;
	#endif
	#ifdef FOG_EXP2
		uniform float fogDensity;
		uniform vec4 atmoSun;
		uniform vec4 atmoAway;
		uniform vec4 atmoSide;
		uniform vec4 atmoToward;
		uniform vec4 atmoGlow;
		uniform vec4 atmoMist;
		uniform vec4 atmoVista;
		float atmoMistShare = 0.0;
		float atmoFogFactor( vec3 d ) {
			float dist = length( d );
			float b = atmoSun.w;
			float dens0 = fogDensity * exp( - b * ( cameraPosition.y - atmoAway.w ) );
			float dy = clamp( d.y * b, - 40.0, 40.0 );
			float hf = abs( dy ) > 1e-3 ? ( 1.0 - exp( - dy ) ) / dy : 1.0 - 0.5 * dy;
			float od = dist * ( min( dens0 * hf, 0.2 ) + atmoSide.w );
			if ( atmoMist.x > 0.0 ) {
				float b2 = atmoMist.y;
				float dy2 = clamp( d.y * b2, - 40.0, 40.0 );
				float hf2 = abs( dy2 ) > 1e-3 ? ( 1.0 - exp( - dy2 ) ) / dy2 : 1.0 - 0.5 * dy2;
				float odm = dist * min( atmoMist.x * exp( - b2 * max( cameraPosition.y - atmoMist.z, 0.0 ) ) * hf2, atmoMist.x );
				od += odm;
				atmoMistShare = odm / max( od, 1e-6 );
			}
			float edgeF = 0.0;
			if ( atmoVista.x > 0.0 ) {
				vec2 ad = abs( d.xz ) + 1e-4;
				vec2 te = ( atmoVista.y - cameraPosition.xz * sign( d.xz ) ) / ad;
				od += atmoVista.x * dist * ( 1.0 - clamp( min( te.x, te.y ), 0.0, 1.0 ) );
				if ( atmoVista.z > 0.0 ) edgeF = smoothstep( atmoVista.z * 0.6, atmoVista.z * 0.78, length( d.xz ) );
			}
			return mix( min( 1.0 - exp( - od ), atmoToward.w ), 1.0, edgeF );
		}
		vec3 atmoShare( float f ) {
			return 1.0 - pow( vec3( max( 1.0 - f, 0.0 ) ), mix( vec3( 0.72, 1.0, 1.5 ), vec3( 1.0 ), atmoMistShare ) );
		}
		vec3 atmoFogColor( vec3 v ) {
			vec2 hz = normalize( v.xz + vec2( 1e-5 ) );
			vec2 sz = normalize( atmoSun.xz + vec2( 1e-5 ) );
			float a = dot( hz, sz );
			float aw = a * a / ( abs( a ) + 0.15 ) * 1.15;
			vec3 col = a > 0.0 ? mix( atmoSide.rgb, atmoToward.rgb, aw ) : mix( atmoSide.rgb, atmoAway.rgb, aw );
			float g = atmoGlow.w;
			float mu = dot( v, atmoSun.xyz );
			float hg = ( 1.0 - g * g ) / pow( max( 1.0 + g * g - 2.0 * g * mu, 1e-4 ), 1.5 );
			col += atmoGlow.rgb * hg * 0.0795775;
			float l = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );
			return mix( col, vec3( l ) * vec3( 1.04, 1.0, 0.96 ) * ( 1.0 + 0.25 * max( a, 0.0 ) ), atmoMistShare * 0.7 );
		}
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif
`;

const FOG_FRAGMENT = `
#ifdef USE_FOG
	#ifdef FOG_EXP2
		{
			vec3 fogD = vFogWorldDir;
			float fogFactor = atmoFogFactor( fogD );
			vec3 fogCol = atmoFogColor( fogD / max( length( fogD ), 1e-4 ) );
			gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, atmoShare( fogFactor ) );
		}
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
		gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
	#endif
#endif
`;

let installed = false;
export function installShaderPatches() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = FOG_PARS_VERTEX;
  C.fog_vertex = FOG_VERTEX;
  C.fog_pars_fragment = FOG_PARS_FRAGMENT;
  C.fog_fragment = FOG_FRAGMENT;
  installCascadeShadowChunks();
  installGI();
  installSkyline();
  for (const k in THREE.ShaderLib) {
    const u = THREE.ShaderLib[k].uniforms;
    if (u && 'fogDensity' in u) Object.assign(u, atmosphereUniforms());
    if (u && 'directionalLights' in u) Object.assign(u, cloudUniforms());
  }
  THREE.UniformsLib.lights = { ...THREE.UniformsLib.lights, ...cloudUniforms() };
  THREE.UniformsLib.fog = { ...THREE.UniformsLib.fog, ...atmosphereUniforms() };

  let lf = C.lights_fragment_begin;
  const pointRE = /(\t\tgetPointLightInfo\( pointLight, geometryPosition, directLight \);\n)([\s\S]*?)(\t\tRE_Direct\( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight \);\n)/;
  const spotRE = /(\t\tgetSpotLightInfo\( spotLight, geometryPosition, directLight \);\n)([\s\S]*?)(\t\tRE_Direct\( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight \);\n)/;
  const wrap = (m, a, body, re) => `${a}\t\tif ( directLight.visible ) {\n${body}${re}\t\t}\n`;
  if (pointRE.test(lf) && spotRE.test(lf)) {
    lf = lf.replace(pointRE, wrap).replace(spotRE, wrap);
    C.lights_fragment_begin = lf;
  } else {
    console.warn('shaderPatches: lights_fragment_begin layout changed, light skipping disabled');
  }
}
