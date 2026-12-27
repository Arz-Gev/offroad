import * as THREE from 'three';
import { LIT } from '../render/gi.js';
import { LAMP_KNEE } from '../vehicle/model/lamps.js';
import { stamped } from '../render/leanUniforms.js';

const N = 6, T = Math.tan(0.78);
const data = stamped(new Float32Array(N * 12)), U = { tfBeam: { value: data }, tfBeams: { value: 0 } };

export function installBeams() {
  const C = THREE.ShaderChunk, mark = 'uniform sampler2D tkCookie;';
  if (C.lights_pars_begin.includes('tfBeam')) return true;
  if (!C.lights_pars_begin.includes(mark) || !C.lights_fragment_begin.includes('tkSeen')) return false;
  LIT.push(U);
  C.lights_pars_begin = C.lights_pars_begin.replace(mark, `${mark}\n\tuniform vec4 tfBeam[ ${N * 3} ];\n\tuniform int tfBeams;`);
  const at = C.lights_fragment_begin.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )');
  C.lights_fragment_begin = `${C.lights_fragment_begin.slice(0, at)}#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )
	for ( int i = 0; i < tfBeams; i ++ ) {
		vec4 tfA = tfBeam[ i * 3 ], tfB = tfBeam[ i * 3 + 1 ], tfR = tfBeam[ i * 3 + 2 ];
		vec3 tfL = geometryPosition - ( viewMatrix * vec4( tfA.xyz, 1.0 ) ).xyz;
		float tfD2 = dot( tfL, tfL );
		if ( tfD2 > tfR.w * tfR.w ) continue;
		vec3 tfF = mat3( viewMatrix ) * tfB.xyz, tfX = mat3( viewMatrix ) * tfR.xyz;
		float tfZ = dot( tfL, tfF );
		if ( tfZ < 0.3 ) continue;
		vec2 tfQ = vec2( dot( tfL, tfX ), dot( tfL, cross( tfX, tfF ) ) ) / ( tfZ * ${T.toFixed(5)} ) * 0.5 + 0.5;
		if ( min( tfQ.x, tfQ.y ) < 0.0 || max( tfQ.x, tfQ.y ) > 1.0 ) continue;
		float tfE = 1.0 - tfD2 / ( tfR.w * tfR.w );
		directLight.color = vec3( 1.0, 0.94, 0.85 ) * tfA.w * textureLod( tkCookie, vec2( ( clamp( tfQ.x, 0.001, 0.999 ) + tfB.w ) / 3.0, tfQ.y ), 0.0 ).r / max( tfD2, 1.0 ) * tfE * tfE;
		directLight.direction = - tfL * inversesqrt( tfD2 );
		directLight.visible = true;
		#ifdef TK_LEAF
		directLight.direction = geometryNormal; directLight.color *= 0.5;
		#endif
		float tfK = max( dot( geometryNormal, directLight.direction ), 0.0 ) * directLight.color.r;
		directLight.color *= inversesqrt( 1.0 + tfK * tfK * ${(1 / (LAMP_KNEE * LAMP_KNEE)).toFixed(6)} );
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
#endif
${C.lights_fragment_begin.slice(at)}`;
  return true;
}

export function setBeams(list) {
  const n = Math.min(N, list.length);
  for (let i = 0; i < n; i++) data.set(list[i], i * 12);
  if (n || U.tfBeams.value) data.rev++;
  U.tfBeams.value = n;
}
export const BEAMS = N;
