import * as THREE from 'three';

export const LEAF_SKY = 1.5;
export const LEAF_PARS = `
float leafSelf = 1.0;
float leafK = 1.0;
float woodShade = 1.0;
float leafThrough = 1.0;
void leafSun( IncidentLight directLight, vec3 N, vec3 V, vec3 albedo, inout ReflectedLight reflectedLight ) {
	vec3 L = directLight.direction;
	float ndl = dot( N, L );
	float wrap = 0.45 * leafK;
	float macro = clamp( ( ndl + wrap ) / ( 1.0 + wrap ), 0.0, 1.0 );
	float ft = ( 0.5 + 0.5 * dot( V, - L ) ) * leafK;
	vec3 through = vec3( 0.86, 1.06, 0.46 ) * ( 0.9 * leafThrough * ft * ft );
	float self0 = max( leafSelf, 0.0 );
	float self = 0.8 * self0 + 0.2 * pow( self0, 0.3 );
	reflectedLight.directDiffuse += directLight.color * ( mix( woodShade, self, leafK ) * RECIPROCAL_PI ) * albedo * ( macro * ( 1.0 - 0.5 * ft ) + through );
	float sheen = max( dot( N, normalize( L + V ) ), 0.0 );
	sheen *= sheen; sheen *= sheen; sheen *= sheen;
	reflectedLight.directSpecular += directLight.color * ( leafK * self * 0.009 * sheen * sheen * ( 0.4 + 0.6 * macro ) );
}
`;

let begin = null;
export function leafLightsBegin() {
  if (begin) return begin;
  const c = THREE.ShaderChunk.lights_fragment_begin;
  const a = c.indexOf('getSunLightInfo( sunLight, directLight );');
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const b = a < 0 ? -1 : c.indexOf(call, a);
  if (b < 0) { console.warn('leafLight: lights_fragment_begin layout changed, leaves are lit as matte surfaces'); return begin = c; }
  return begin = c.slice(0, b) + 'leafSun( directLight, geometryNormal, geometryViewDir, material.diffuseColor, reflectedLight );' + c.slice(b + call.length);
}

export const LEAF_PATH_GLSL = `
float leafPath( vec3 p, vec3 Ld, vec3 c, vec3 r ) {
	vec3 q = ( p - c ) / r, d = Ld / r;
	float a = dot( d, d ), b = dot( q, d ), cc = dot( q, q ) - 1.0;
	float disc = b * b - a * cc;
	return disc > 0.0 ? max( ( - b + sqrt( disc ) ) / a, 0.0 ) : 0.0;
}
`;

const DENSITY = { spruce: 0.22, pine: 0.16, birch: 0.15, apple: 0.24, oak: 0.22, dead: 0.04 };
const THROUGH = { spruce: 0.4, pine: 0.4, birch: 0.6, apple: 0.55, oak: 0.55, dead: 0 };
export function crownOf(kind, g) {
  const base = g.crownBase ?? g.height * 0.3, top = g.height;
  return { cy: (base + top) / 2, rx: Math.max(0.8, g.crownR), ry: Math.max(0.8, (top - base) / 2 * 1.05), sigma: DENSITY[kind] ?? 0.2, through: THROUGH[kind] ?? 0.8 };
}
