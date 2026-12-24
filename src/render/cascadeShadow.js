import * as THREE from 'three';
import { CLOUD_GLSL } from '../world/clouds.js';

export const NO_SHADOW_MAP = new THREE.DepthTexture(1, 1);
NO_SHADOW_MAP.compareFunction = THREE.LessEqualCompare;
NO_SHADOW_MAP.needsUpdate = true;

export const CAR_LAYER = 2;
export const SHADOW_LAYER = 1;
export const NEAR_SHADOW_LAYER = 3;
const WORLD_MASK = 1 | (1 << SHADOW_LAYER), CAR_MASK = 1 << CAR_LAYER, NEAR_MASK = WORLD_MASK | (1 << NEAR_SHADOW_LAYER);
const WORLD_MAX = 2;
const CAR = WORLD_MAX;
export const MAX_CASCADES = WORLD_MAX + 1;

const _lightOrientation = new THREE.Matrix4();
const _viewToLight = new THREE.Matrix4();
const _lightInverse = new THREE.Matrix4();
const _pivotAt = new THREE.Matrix4();
const _lightDir = new THREE.Vector3();
const _up = new THREE.Vector3();
const _center = new THREE.Vector3();
const _v = new THREE.Vector3();
const _near = Array.from({ length: 4 }, () => new THREE.Vector3());
const _far = Array.from({ length: 4 }, () => new THREE.Vector3());
const _corners = Array.from({ length: 8 }, () => new THREE.Vector3());
const _sun = [], _rest = [], _box = new THREE.Vector4();
const _ax = new THREE.Vector3(), _ay = new THREE.Vector3(), _az = new THREE.Vector3(), _p = new THREE.Vector3();

const TENT3_TEXEL = 0.1;
const INSET = 3;
const PERIOD = [2, 6], PHASE = [0, 1];
const MARGIN = 1.08, STEP = Math.log(1.04), SUN_STEP = Math.cos(0.004);

export class CascadedSunShadow extends THREE.LightShadow {
  constructor() {
    super(new THREE.OrthographicCamera(-5, 5, 5, -5, 0.5, 500));
    this.isSunLightShadow = true;
    this.mapSize.set(2048, 2048);
    this.cascades = 2;
    this.splits = [48];
    this.fade = 0.12;
    this.car = { map: 1024, focus: null, center: new THREE.Vector3(), half: 4 };

    this._cameras = [];
    this._matrices = [];
    this._frustums = [];
    this._cascadeData = [];
    this._viewports = [];
    this._pivots = [];
    this._fits = [];
    this._dirty = [];
    this._tick = 0;
    this.live = false;
    for (let i = 0; i < MAX_CASCADES; i++) {
      this._cameras.push(new THREE.OrthographicCamera());
      this._matrices.push(new THREE.Matrix4());
      this._frustums.push(new THREE.Frustum());
      this._cascadeData.push(new THREE.Vector4(1e10, -1e10, 1e10, 1));
      this._viewports.push(new THREE.Vector4(0, 0, 1, 1));
      this._pivots.push({ p: new THREE.Vector3(), t: 0 });
      this._fits.push({ ok: false, c: new THREE.Vector3(), r: 0, dir: new THREE.Vector3(), texel: 0 });
      this._dirty.push(true);
    }
    this._viewportCount = MAX_CASCADES;
    this._rendering = false;
    this._viewCamera = null;
    this.configure({ map: 2048, cascades: 2, splits: [48], car: 1024, far: 170 });
  }

  configure(S) {
    this.cascades = THREE.MathUtils.clamp(S.cascades | 0, 1, WORLD_MAX);
    this.splits = S.splits.slice(0, this.cascades - 1);
    this.car.map = Math.min(S.car || 1024, S.map);
    const ex = this.cascades + this.car.map / S.map;
    if (this.mapSize.x !== S.map || this._frameExtents.x !== ex) {
      this.mapSize.set(S.map, S.map);
      this._frameExtents.set(ex, 1);
      if (this.map) { this.map.depthTexture?.dispose(); this.map.dispose(); this.map = null; }
    }
    this.camera.far = S.far;
    this.invalidate();
  }

  invalidate() { for (const f of this._fits) f.ok = false; }

  setCar(root, camera) {
    camera.layers.enable(CAR_LAYER);
    root.traverse(o => { if (o.isMesh || o.isLine || o.isPoints) o.layers.set(CAR_LAYER); });
    root.updateMatrixWorld(true);
    const sphere = new THREE.Box3().setFromObject(root).getBoundingSphere(new THREE.Sphere());
    this.car.focus = root;
    this.car.center.copy(root.worldToLocal(sphere.center.clone()));
    this.car.half = sphere.radius + 0.3;
  }

  getViewportCount() { return MAX_CASCADES; }

  attach(renderer) {
    const sm = renderer.shadowMap, render = sm.render;
    sm.render = (lights, scene, camera) => {
      if (!lights.length) return render.call(sm, lights, scene, camera);
      _sun.length = _rest.length = 0;
      for (const l of lights) (l.shadow === this ? _sun : _rest).push(l);
      const mask = camera.layers.mask, clear = renderer.clear;
      try {
        camera.layers.mask = WORLD_MASK;
        if (_rest.length) render.call(sm, _rest, scene, camera);
        if (_sun.length) {
          if (!this.map) this._makeMap(renderer);
          renderer.clear = () => this._clear(renderer, clear);
          this._rendering = true; this._viewCamera = camera; render.call(sm, _sun, scene, camera);
        }
      } finally {
        renderer.clear = clear;
        this._rendering = false; this._viewCamera = null;
        camera.layers.mask = mask;
      }
    };
  }

  _clear(renderer, clear) {
    const { state } = renderer, n = this.cascades, tiles = [];
    for (let i = 0; i < n; i++) if (this._dirty[i]) tiles.push(i);
    if (tiles.length === n) { clear.call(renderer); return; }
    const mw = this.mapSize.x, mh = this.mapSize.y;
    state.setScissorTest(true);
    for (const i of tiles) { state.scissor(_box.set(i * mw, 0, mw, mh)); clear.call(renderer); }
    state.scissor(_box.set(n * mw, 0, this.car.map, this.car.map)); clear.call(renderer);
    state.setScissorTest(false);
  }

  _makeMap(renderer) {
    this.invalidate();
    const w = this.mapSize.x * this._frameExtents.x, h = this.mapSize.y * this._frameExtents.y;
    const map = new THREE.WebGLRenderTarget(w, h, { format: THREE.RedFormat });
    map.texture.name = 'sun.shadowMapColour';
    map.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedShortType);
    map.depthTexture.name = 'sun.shadowMap';
    map.depthTexture.format = THREE.DepthFormat;
    map.depthTexture.compareFunction = renderer.state.buffers.depth.getReversed() ? THREE.GreaterEqualCompare : THREE.LessEqualCompare;
    map.depthTexture.minFilter = map.depthTexture.magFilter = THREE.LinearFilter;
    this.map = map;
  }

  getCamera(i = 0) {
    if (this._rendering) this._viewCamera.layers.mask = i === CAR ? (this.car.focus ? CAR_MASK : 0) : !this._dirty[i] ? 0 : i === 0 ? NEAR_MASK : i < this.cascades ? WORLD_MASK : 0;
    return this._cameras[i];
  }
  getMatrix(i = 0) { return this._matrices[i]; }
  getFrustum(i = 0) { return this._frustums[i]; }

  updateMatrices(light, viewCamera) {
    if (viewCamera === undefined) return;
    const n = this.cascades, mw = this.mapSize.x, mh = this.mapSize.y;

    const insetX = INSET / mw, insetY = INSET / mh;
    for (let i = 0; i < WORLD_MAX; i++) this._viewports[i].set(i + insetX, insetY, 1 - 2 * insetX, 1 - 2 * insetY);
    const resX = mw * (1 - 2 * insetX), resY = mh * (1 - 2 * insetY);
    const resolution = Math.min(resX, resY);

    const camera = this.camera;
    const vNear = viewCamera.near;
    const vFar = Math.max(vNear + 1e-6, Math.min(camera.far, viewCamera.far));

    const edges = [vNear];
    for (let i = 1; i < n; i++) edges.push(THREE.MathUtils.clamp(this.splits[i - 1], vNear + 0.5, vFar - 0.5));
    edges.push(vFar);

    _lightDir.setFromMatrixPosition(light.matrixWorld).negate().normalize();
    _up.set(0, 1, 0);
    if (Math.abs(_up.dot(_lightDir)) > 0.99) _up.set(0, 0, 1);
    _lightOrientation.lookAt(_center.set(0, 0, 0), _lightDir, _up);
    _viewToLight.copy(_lightOrientation).transpose().multiply(viewCamera.matrixWorld);

    const pe = viewCamera.projectionMatrix.elements, tanX = 1 / pe[0], tanY = 1 / pe[5];
    let globalMaxZ = -Infinity;
    for (let i = 0; i < 4; i++) {
      const x = i === 0 || i === 1 ? 1 : -1;
      const y = i === 0 || i === 3 ? 1 : -1;
      const nc = _near[i].set(x * tanX * vNear, y * tanY * vNear, -vNear);
      const fc = _far[i].copy(nc).multiplyScalar(vFar / vNear);
      nc.applyMatrix4(_viewToLight);
      fc.applyMatrix4(_viewToLight);
      globalMaxZ = Math.max(globalMaxZ, nc.z, fc.z);
    }
    globalMaxZ += vFar;
    const shadowNear = camera.near, tick = this._tick++;

    for (let i = 0; i < WORLD_MAX; i++) {
      const data = this._cascadeData[i];
      if (i >= n) { data.set(1e10, -1e10, 1e10, 1); continue; }

      const begin = i === 0 ? vNear : this._cascadeData[i - 1].z;
      const end = edges[i + 1];
      const fadeStart = end - this.fade * (end - edges[i]);
      data.set(i === 0 ? -1e10 : begin, end, fadeStart, 1);

      const a0 = (begin - vNear) / (vFar - vNear), a1 = (end - vNear) / (vFar - vNear);
      _center.set(0, 0, 0);
      for (let j = 0; j < 4; j++) {
        _corners[j * 2].lerpVectors(_near[j], _far[j], a0);
        _corners[j * 2 + 1].lerpVectors(_near[j], _far[j], a1);
        _center.add(_corners[j * 2]).add(_corners[j * 2 + 1]);
      }
      _center.multiplyScalar(1 / 8);
      let r2 = 0;
      for (let j = 0; j < 8; j++) r2 = Math.max(r2, _corners[j].distanceToSquared(_center));
      const need = Math.sqrt(r2), fit = this._fits[i];
      _v.copy(_center).applyMatrix4(_lightOrientation);
      const due = (i === 0 && this.live) || tick % PERIOD[i] === PHASE[i];
      const holds = fit.ok && fit.dir.dot(_lightDir) > SUN_STEP && fit.c.distanceTo(_v) + need <= fit.r;
      this._dirty[i] = due || !holds;
      if (!this._dirty[i]) { data.w = fit.texel; continue; }
      const radius = Math.exp(Math.ceil(Math.log(need * MARGIN) / STEP) * STEP);
      fit.ok = true; fit.dir.copy(_lightDir);
      const tx = 2 * radius / resX, ty = 2 * radius / resY;
      this._snap(i, _center, tx, ty, viewCamera.matrixWorld);
      fit.c.copy(_center).applyMatrix4(_lightOrientation);
      fit.r = radius - 2 * Math.max(tx, ty);
      data.w = fit.texel = 2 * radius / resolution;

      const minZ = _center.z - radius, maxZ = Math.max(globalMaxZ, _center.z + radius);
      _center.z = maxZ + shadowNear;
      _center.applyMatrix4(_lightOrientation);
      this._place(i, _center, radius, shadowNear, maxZ - minZ + 2 * shadowNear);
    }
    this._updateCar();
  }

  _updateCar() {
    const car = this.car, data = this._cascadeData[CAR];
    const tile = car.map / this.mapSize.x, inset = INSET / this.mapSize.x;
    const vp = this._viewports[CAR].set(this.cascades + inset, inset, tile - 2 * inset, tile - 2 * inset);
    if (!car.focus) { data.set(0, 0, 0, 1); return; }
    const res = vp.z * this.mapSize.x, texel = 2 * car.half / res;
    car.focus.updateMatrixWorld();
    _center.copy(car.center).applyMatrix4(car.focus.matrixWorld).applyMatrix4(_lightInverse.copy(_lightOrientation).transpose());
    this._snap(CAR, _center, texel, texel, _pivotAt.makeTranslation(_p.copy(car.center).applyMatrix4(car.focus.matrixWorld)));
    _center.z += 60;
    _center.applyMatrix4(_lightOrientation);
    this._place(CAR, _center, car.half, 1, 120);
    const w = this.mapSize.x * this._frameExtents.x, h = this.mapSize.y * this._frameExtents.y;
    data.set((vp.x + vp.z / 2) / this._frameExtents.x * w, (vp.y + vp.w / 2) / this._frameExtents.y * h, res / 2, texel);
  }

  shift(dx, dz) { this.invalidate(); for (const pv of this._pivots) { pv.p.x -= dx; pv.p.z -= dz; } }

  _snap(i, c, tx, ty, at) {
    const pv = this._pivots[i];
    _lightOrientation.extractBasis(_ax, _ay, _az);
    if (pv.t !== tx) { pv.t = tx; pv.p.setFromMatrixPosition(at); }
    const px = pv.p.dot(_ax), py = pv.p.dot(_ay);
    c.x = px + Math.round((c.x - px) / tx) * tx;
    c.y = py + Math.round((c.y - py) / ty) * ty;
    _v.setFromMatrixPosition(at).sub(pv.p);
    pv.p.addScaledVector(_ax, Math.round(_v.dot(_ax) / tx) * tx).addScaledVector(_ay, Math.round(_v.dot(_ay) / ty) * ty).addScaledVector(_az, _v.dot(_az));
  }

  _place(i, pos, half, near, far) {
    const cam = this._cameras[i], camera = this.camera;
    cam.position.copy(pos);
    cam.quaternion.setFromRotationMatrix(_lightOrientation);
    cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
    cam.near = near;
    cam.far = far;
    cam.coordinateSystem = camera.coordinateSystem;
    cam._reversedDepth = camera.reversedDepth;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this._updateMatrix(cam, this._matrices[i], this._frustums[i], this._viewports[i]);
  }
}

const GET_SUN_SHADOW = `
		${CLOUD_GLSL}
		float sunPCF( sampler2DShadow shadowMap, vec2 mapSize, vec4 coord, float bias, bool wide ) {
			coord.xyz /= coord.w;
			coord.z += bias;
			if ( coord.x < 0.0 || coord.x > 1.0 || coord.y < 0.0 || coord.y > 1.0 || coord.z > 1.0 ) return 1.0;
			vec2 uv = coord.xy * mapSize, base = floor( uv + 0.5 ), f = uv + 0.5 - base;
			base -= 0.5;
			vec2 inv = 1.0 / mapSize;
			float z = coord.z, sum = 0.0;
			if ( wide ) {
				vec3 uw = vec3( 4.0 - 3.0 * f.x, 7.0, 1.0 + 3.0 * f.x ), vw = vec3( 4.0 - 3.0 * f.y, 7.0, 1.0 + 3.0 * f.y );
				vec3 u = ( vec3( 3.0 - 2.0 * f.x, 3.0 + f.x, f.x ) / uw + vec3( - 2.0, 0.0, 2.0 ) + base.x ) * inv.x;
				vec3 v = ( vec3( 3.0 - 2.0 * f.y, 3.0 + f.y, f.y ) / vw + vec3( - 2.0, 0.0, 2.0 ) + base.y ) * inv.y;
				sum += uw.x * ( vw.x * texture( shadowMap, vec3( u.x, v.x, z ) ) + vw.y * texture( shadowMap, vec3( u.x, v.y, z ) ) + vw.z * texture( shadowMap, vec3( u.x, v.z, z ) ) );
				sum += uw.y * ( vw.x * texture( shadowMap, vec3( u.y, v.x, z ) ) + vw.y * texture( shadowMap, vec3( u.y, v.y, z ) ) + vw.z * texture( shadowMap, vec3( u.y, v.z, z ) ) );
				sum += uw.z * ( vw.x * texture( shadowMap, vec3( u.z, v.x, z ) ) + vw.y * texture( shadowMap, vec3( u.z, v.y, z ) ) + vw.z * texture( shadowMap, vec3( u.z, v.z, z ) ) );
				return sum * ( 1.0 / 144.0 );
			}
			vec2 uw = vec2( 3.0 - 2.0 * f.x, 1.0 + 2.0 * f.x ), vw = vec2( 3.0 - 2.0 * f.y, 1.0 + 2.0 * f.y );
			vec2 u = ( vec2( 2.0 - f.x, f.x ) / uw + vec2( - 1.0, 1.0 ) + base.x ) * inv.x;
			vec2 v = ( vec2( 2.0 - f.y, f.y ) / vw + vec2( - 1.0, 1.0 ) + base.y ) * inv.y;
			sum += uw.x * ( vw.x * texture( shadowMap, vec3( u.x, v.x, z ) ) + vw.y * texture( shadowMap, vec3( u.x, v.y, z ) ) );
			sum += uw.y * ( vw.x * texture( shadowMap, vec3( u.y, v.x, z ) ) + vw.y * texture( shadowMap, vec3( u.y, v.y, z ) ) );
			return sum * ( 1.0 / 16.0 );
		}

		#if defined( GI_PARS ) && defined( SUN_TOUCH ) && defined( SHADOWMAP_TYPE_PCF )
		float touchShadow( vec3 p, vec3 toSun, float z ) {
			float near = giTouch.x * ( 1.0 - smoothstep( 24.0, 44.0, z ) );
			if ( near <= 0.0 || giAtlas.x < 0.5 || giAtlas.x > 1.5 ) return 1.0;
			float jit = fract( 52.9829189 * fract( dot( gl_FragCoord.xy + 5.588238 * giTouch.y, vec2( 0.06711056, 0.00583715 ) ) ) );
			vec4 a = giPrevVP * vec4( p, 1.0 ), d = giPrevVP * vec4( toSun * giTouch.z, 0.0 );
			ivec2 lim = ivec2( giRes ) - 1;
			for ( int i = 0; i < 8; i ++ ) {
				float t = ( float( i ) + 0.15 + 0.85 * jit ) * 0.125;
				vec4 c = a + d * ( t * t * 0.7 + t * 0.3 );
				vec2 uv = c.xy / c.w * 0.5 + 0.5;
				if ( uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 ) break;
				float gap = c.w - texelFetch( tGI, min( ivec2( uv * giRes ), lim ), 0 ).a;
				if ( gap > 0.015 + 0.005 * z && gap < giTouch.w + 0.01 * z ) return 1.0 - near * ( 1.0 - 0.6 * t );
			}
			return 1.0;
		}
		#endif

		float getSunShadow(
			#if defined( SHADOWMAP_TYPE_PCF )
				sampler2DShadow shadowMap,
			#else
				sampler2D shadowMap,
			#endif
			SunLightShadow sunLightShadow,
			int shadowIndex
		) {

			#ifdef STANDARD
				vec3 worldPos = cameraPosition - ( vec4( vViewPosition, 0.0 ) * viewMatrix ).xyz;
				float viewDepth = vViewPosition.z;
				#ifdef FLAT_SHADED
					vec3 worldNormal = ( vec4( sunFaceNormal, 0.0 ) * viewMatrix ).xyz;
				#else
					vec3 worldNormal = ( vec4( vNormal, 0.0 ) * viewMatrix ).xyz;
				#endif
				#ifdef SUN_PUSH
					worldPos += uCloudSun.xyz * vSunPush;
				#endif
			#else
				vec3 worldPos = vSunShadowWorldPosition.xyz, worldNormal = vSunShadowWorldNormal;
				float viewDepth = vSunShadowWorldPosition.w;
			#endif
			float nLen = dot( worldNormal, worldNormal );
			worldNormal = nLen > 1e-8 ? worldNormal * inversesqrt( max( nLen, 1e-8 ) ) : vec3( 0.0, 1.0, 0.0 );
			int cascadeOffset = shadowIndex * SUN_LIGHT_CASCADES;
			vec2 mapSize = sunLightShadow.shadowMapSize;

			float shadow = 1.0;
			vec3 toSun = vec3( 0.0 );

			for ( int i = ${WORLD_MAX - 1}; i >= 0; i -- ) {

				vec4 cascade = sunShadowCascade[ cascadeOffset + i ];

				if ( viewDepth >= cascade.x && viewDepth < cascade.y ) {

					mat4 m = sunShadowMatrix[ cascadeOffset + i ];
					float texel = cascade.w;
					vec3 zRow = vec3( m[ 0 ][ 2 ], m[ 1 ][ 2 ], m[ 2 ][ 2 ] );
					float zLen = max( length( zRow ), 1e-8 );
					toSun = - zRow / zLen;
					float ndl = dot( worldNormal, zRow / zLen );
					float sinT = sqrt( max( 1.0 - ndl * ndl, 0.0 ) );

					vec3 p = worldPos + worldNormal * ( sunLightShadow.shadowNormalBias * texel * ( 0.3 + 0.7 * sinT ) );
					float bias = - sunLightShadow.shadowBias * texel * zLen;

					#if defined( SHADOWMAP_TYPE_PCF )
						float cascadeShadow = sunPCF( shadowMap, mapSize, m * vec4( p, 1.0 ), bias, texel < ${TENT3_TEXEL.toFixed(3)} );
					#else
						float cascadeShadow = getShadow( shadowMap, mapSize, 1.0, bias, 1.0, m * vec4( p, 1.0 ) );
					#endif

					shadow = mix( cascadeShadow, shadow, smoothstep( cascade.z, cascade.y, viewDepth ) );

				}

			}

			#if defined( SHADOWMAP_TYPE_PCF )
			{
				vec4 car = sunShadowCascade[ cascadeOffset + ${CAR} ];
				mat4 m = sunShadowMatrix[ cascadeOffset + ${CAR} ];
				vec4 c = m * vec4( worldPos, 1.0 );
				vec2 d = c.xy * mapSize - car.xy;
				if ( dot( d, d ) < car.z * car.z ) {
					float texel = car.w;
					vec3 zRow = vec3( m[ 0 ][ 2 ], m[ 1 ][ 2 ], m[ 2 ][ 2 ] );
					float zLen = max( length( zRow ), 1e-8 );
					float ndl = dot( worldNormal, zRow / zLen );
					float sinT = sqrt( max( 1.0 - ndl * ndl, 0.0 ) );
					vec3 p = worldPos + worldNormal * ( sunLightShadow.shadowNormalBias * texel * ( 0.3 + 0.7 * sinT ) );
					shadow *= sunPCF( shadowMap, mapSize, m * vec4( p, 1.0 ), - sunLightShadow.shadowBias * texel * zLen, true );
				}
			}
			#endif

			#if defined( GI_PARS ) && defined( SUN_TOUCH ) && defined( SHADOWMAP_TYPE_PCF )
			if ( shadow > 0.02 && viewDepth < 44.0 ) shadow *= touchShadow( worldPos, toSun, viewDepth );
			#endif

			float cloud = cloudShadow( worldPos );
			#ifdef GI_PARS
			giCloud = cloud;
			#endif
			return mix( 1.0, shadow, sunLightShadow.shadowIntensity ) * cloud;

		}`;

const VARYINGS = /varying vec4 vSunShadowWorldPosition;\s*varying vec3 vSunShadowWorldNormal;/;
const ASSIGNS = /vSunShadowWorldPosition = [^;]*;\s*vSunShadowWorldNormal = [^;]*;/;
const FACE = 'vec3 normal = normalize( cross( fdx, fdy ) );';
function thinVaryings(C) {
  const only = (s) => `#ifndef STANDARD\n${s}\n#endif`, push = '\n#ifdef SUN_PUSH\nvarying float vSunPush;\n#endif';
  if (!VARYINGS.test(C.shadowmap_pars_vertex) || !ASSIGNS.test(C.shadowmap_vertex) || !VARYINGS.test(C.shadowmap_pars_fragment) || !C.normal_fragment_begin.includes(FACE)) throw new Error('cascadeShadow: shadow varyings layout changed');
  C.shadowmap_pars_vertex = C.shadowmap_pars_vertex.replace(VARYINGS, only) + push;
  C.shadowmap_vertex = C.shadowmap_vertex.replace(ASSIGNS, only);
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(VARYINGS, (m) => only(m) + push + '\n#ifdef FLAT_SHADED\nvec3 sunFaceNormal = vec3( 0.0 );\n#endif');
  C.normal_fragment_begin = C.normal_fragment_begin.replace(FACE, `${FACE}
	#if defined( STANDARD ) && defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0
	sunFaceNormal = normal;
	#endif`);
}

let installed = false;
export function installCascadeShadowChunks() {
  if (installed) return true;
  installed = true;
  const C = THREE.ShaderChunk;
  let s = C.shadowmap_pars_fragment;
  const a = s.indexOf('float getSunShadow(');
  const r = a < 0 ? -1 : s.indexOf('return shadow;', a);
  const b = r < 0 ? -1 : s.indexOf('}', r) + 1;
  if (a < 0 || b <= 0 || !/#define SUN_LIGHT_CASCADES 2\b/.test(s)) {
    console.warn('cascadeShadow: shadowmap_pars_fragment layout changed, keeping three\'s two cascades');
    installed = false;
    return false;
  }
  s = s.slice(0, a) + GET_SUN_SHADOW + s.slice(b);
  C.shadowmap_pars_fragment = s.replace(/#define SUN_LIGHT_CASCADES 2\b/, `#define SUN_LIGHT_CASCADES ${MAX_CASCADES}`);
  thinVaryings(C);
  return true;
}
