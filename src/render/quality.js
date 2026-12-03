// Graphics presets. `dpr` caps the device pixel ratio before the player's resolution scale.
// Rough frame times on an M1 Pro (visible Chrome window 1728x908 @2, meadow / forest / trail drive): low 5 / 7 / 5.5 ms,
// medium 8 / 11 / 9, high 13 / 17.5 / 14, ultra 17 / 22.5 / 19. On High the clouds, volumetric fog, mist and depth of
// field cost ~0.4-0.7 ms each, the ground shading ~1.5 ms.

// The grass of the Grass and bushes levels: density (blades per m²), height and width (cm) as curves over the
// distance in m (grass.js evalCurve), each level tuned by eye by the player on a flat test meadow. With the haze and
// the ground's own colour following the land, grass, bushes, near trees and terrain detail end sooner than they
// used to below Ultra (High: grass 196 -> 115 m, bushes 3.2 -> 2.2, near trees 50 -> 40 m, terrain 1.0 -> 0.85):
// side by side no view changed, and it saved ~1-1.5 ms. Ultra keeps the full distances and the heavier ground
// (terrainDetail 3, debris 'ultra'): quality first.
const GRASS_ULTRA = {
  end: 300, smooth: false,
  density: [[0, 0.3], [0.5, 15], [1.6, 43], [3.6, 46], [11, 15], [28, 8.9], [57, 12], [108, 13], [172, 5.4], [299, 1.3]],
  height: [[0, 141], [3.4, 123], [8.4, 150], [28, 135], [297, 124]],
  width: [[0, 8.5], [12, 12], [87, 38], [130, 63], [189, 97], [300, 200]],
};
const GRASS_LOW = {
  end: 124, smooth: true,
  density: [[0, 13], [3.1, 8], [14, 3], [24, 1.9], [50, 1.6], [99, 1.3], [150, 1.2], [300, 0.8]],
  height: [[0, 133], [8.9, 129], [23, 127], [46, 150], [69, 180], [95, 213], [146, 148], [201, 349], [295, 333]],
  width: [[0, 13], [25, 26], [55, 43], [90, 59], [128, 71], [173, 120], [207, 140], [247, 143], [288, 127]],
};
const GRASS_MEDIUM = {
  end: 120, smooth: true,
  density: [[0, 0.6], [0.5, 7.1], [1.6, 21], [3.6, 21], [11, 7.1], [28, 4.2], [53, 2.5], [112, 1.8], [172, 1.2], [299, 0.6]],
  height: [[0, 100], [5, 109], [44, 119], [120, 142]],
  width: [[0, 8.2], [37, 21], [77, 40], [156, 131], [189, 76], [289, 55]],
};
const GRASS_HIGH = {
  end: 115, smooth: false,
  density: [[0, 0.82], [0.5, 9.6], [1.6, 28], [3.6, 29], [11, 9.6], [28, 5.7], [57, 7.7], [108, 5.6], [172, 1.7], [299, 0.82]],
  height: [[0, 144], [3.4, 125], [8.3, 141], [28, 136], [297, 126]],
  width: [[0, 8.2], [13, 14], [60, 25], [130, 63], [189, 97], [300, 200]],
};
const grass = c => JSON.parse(JSON.stringify(c));

export const QUALITY = {
  // Anti-aliasing: temporal (taa: true) from Medium up; the others have none (changing it makes the preset Custom).
  // mobile (phones and tablets): no shadows, AO, grass or bushes (veg 'off'). dynamicDpr: pixel density moves
  // between 1 and `dpr` to hold 45-60 fps (graphics.js, "dynamic resolution").
  mobile: {
    label: 'Mobile', dpr: 1.5, dynamicDpr: true, msaa: 0, fxaa: false, shadows: 'off', ssao: 'off', gi: 'off', reflect: 'off',
    treeNear: 40, impostorShadows: false,
    terrainDetail: 1, lodScale: 0.7, bloom: true, veg: 'off', clouds: 'off',
    bushes: 0.1, bushHeight: 2.15, bushDist: 1.5,
  },
  low: {
    label: 'Low', dpr: 1.0, msaa: 0, fxaa: false, shadows: 'low', ssao: 'off', gi: 'off', reflect: 'off',
    treeNear: 40, impostorShadows: false,
    terrainDetail: 0, lodScale: 0.7, bloom: true, veg: 'low', clouds: 'low',
    grassCurve: grass(GRASS_LOW), bushes: 0.31, bushHeight: 2.6, bushDist: 3.5,
  },
  medium: {
    label: 'Medium', dpr: 1.25, msaa: 0, fxaa: false, taa: true, shadows: 'medium', ssao: 'off', gi: 'low', reflect: 'low',
    treeNear: 40, impostorShadows: false,
    terrainDetail: 1, lodScale: 0.85, bloom: true, veg: 'medium', clouds: 'medium',
    grassCurve: grass(GRASS_MEDIUM), bushes: 0.45, bushHeight: 1.6, bushDist: 2.0,
  },
  high: {
    label: 'High', dpr: 1.5, msaa: 0, fxaa: false, taa: true, shadows: 'high', ssao: 'low', gi: 'medium', reflect: 'high',
    treeNear: 40, impostorShadows: true,
    terrainDetail: 2, lodScale: 0.85, bloom: true, veg: 'high', clouds: 'high',
    grassCurve: grass(GRASS_HIGH), bushes: 2, bushHeight: 1.5, bushDist: 2.2,
  },
  ultra: {
    label: 'Ultra', dpr: 1.5, msaa: 0, fxaa: false, taa: true, shadows: 'ultra', ssao: 'high', gi: 'high', reflect: 'ultra',
    impostorShadows: true,
    terrainDetail: 3, lodScale: 1.3, bloom: true, veg: 'ultra', clouds: 'ultra',
    grassCurve: grass(GRASS_ULTRA), bushes: 0.92, bushHeight: 1.4, bushDist: 4,
  },
};

// Sun shadow per level (render/cascadeShadow.js). The world: map texels per cascade, far: shadow distance (m),
// splits: where cascades hand over (m from the camera). Texel size is about 2.4 * (cascade end distance) / map;
// the filter is a tent over 5x5 texels, 3x3 past 10 cm texels. car: texels of the car's own sharp tile.
export const SHADOWS = {
  off: null,
  low: { map: 1024, far: 90, cascades: 2, splits: [28], car: 512 },
  medium: { map: 2048, far: 130, cascades: 2, splits: [38], car: 1024 },
  high: { map: 2560, far: 180, cascades: 2, splits: [48], car: 1024 },
  ultra: { map: 3072, far: 260, cascades: 2, splits: [52], car: 2048 },
};

// Volumetric clouds per level (world/clouds.js): resolution of the cloud texture, steps along a ray. off: the
// flat cloud layer of the sky dome instead.
export const CLOUDS = {
  off: null,
  low: { scale: 0.25, steps: 28 },
  medium: { scale: 0.25, steps: 36 },
  high: { scale: 0.33, steps: 48 },
  ultra: { scale: 0.5, steps: 64 },
};

// Volumetric fog per level (render/volumetricFog.js): resolution, steps along a ray; it follows the clouds' level.
// off: the analytic fog only.
export const FOG = {
  off: null,
  low: null,
  medium: { scale: 0.25, steps: 14 },
  high: { scale: 0.25, steps: 20 },
  ultra: { scale: 0.33, steps: 28 },
};

// The traced indirect light per level (render/giWorld.js, giScreen.js): height: the rows of the per-pixel pass (at most
// half the frame's), slices and steps: its tracing on the screen, turns: frames between a probe's updates per level
// of the probe grid.
export const GI_LEVELS = {
  off: null,
  low: { height: 450, slices: 2, steps: 3, turns: [12, 24, 24] },
  medium: { height: 540, slices: 2, steps: 4, turns: [8, 16, 16] },
  high: { height: 720, slices: 2, steps: 5, turns: [6, 12, 12] },
};

// Reflections per level (render/reflect.js, render/carEnv.js): the water, puddles and wet ground mirror last frame's
// picture (ssr: ~0.7 ms with a lake or wet ground filling the view, nothing dry and away from water), the truck a cube
// of the world round it, `car` texels a face, one of its six faces drawn every `every` frames while it moves (~0.4 ms;
// nothing parked). RTX 3070 / Ryzen 5600X at 1440p.
export const REFLECT_LEVELS = {
  off: null,
  low: { ssr: true, car: 64, every: 2 },
  high: { ssr: true, car: 128, every: 1 },
  ultra: { ssr: true, car: 128, every: 1 },
};

// Depth of field per level (render/pipeline.js): most taps of the half-res gather; it follows the clouds' level.
export const DOF = { off: 0, low: 0, medium: 24, high: 48, ultra: 80 };

// Every Graphics option is its own setting (prefix g). A preset writes its values into them; changing
// one switches to 'custom', which reads them back.
export function presetToGfx(q) {
  return {
    gDpr: q.dpr, gAA: q.taa ? 'taa' : q.msaa ? 'msaa' + q.msaa : q.fxaa ? 'fxaa' : 'off', gShadows: q.shadows, gSSAO: q.ssao, gGI: q.gi || 'off', gReflect: q.reflect || 'off', gBloom: q.bloom !== false,
    gViewDist: q.lodScale, gTerrain: q.terrainDetail, gTreeShadows: !!q.impostorShadows,
    gVeg: q.veg,
  };
}
export function gfxToQuality(g) {
  return {
    label: 'Custom', dpr: g.gDpr, msaa: g.gAA === 'msaa4' ? 4 : g.gAA === 'msaa2' ? 2 : 0, fxaa: g.gAA === 'fxaa', taa: g.gAA === 'taa',
    shadows: g.gShadows, ssao: g.gSSAO, gi: g.gGI, reflect: g.gReflect, bloom: g.gBloom,
    impostorShadows: g.gTreeShadows, terrainDetail: g.gTerrain, lodScale: g.gViewDist,
    clouds: g.gShadows in CLOUDS ? g.gShadows : 'medium',   // the clouds follow the shadow level
    veg: g.gVeg, ...vegOf(g.gVeg),
  };
}

// Grass and bushes have their own preset (gVeg: 'off' | a quality level), like the shadows
function vegOf(level) {
  const q = QUALITY[level] || QUALITY.high;
  return { grassCurve: q.grassCurve, bushes: q.bushes, bushHeight: q.bushHeight, bushDist: q.bushDist };
}

// 'auto': from the GPU name and the window's pixel count
export function autoQuality(renderer) {
  let name = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch { /* ignore */ }
  const n = name.toLowerCase();
  const px = window.innerWidth * window.innerHeight * Math.min(window.devicePixelRatio || 1, 2) ** 2;
  let q = 'medium';
  if (/swiftshader|llvmpipe|software|microsoft basic/.test(n)) q = 'low';
  else if (/apple m\d+ (pro|max|ultra)/.test(n)) q = 'high';
  else if (/apple m\d+/.test(n)) q = 'medium';
  else if (/nvidia|geforce|rtx|radeon rx|radeon pro/.test(n)) q = /rtx|rx [67]\d{3}|rx [6-9]\d00/.test(n) ? 'ultra' : 'high';
  else if (/intel|uhd|iris|adreno|mali|powervr/.test(n)) q = 'low';
  // very large windows on a mid GPU: one step down
  if (px > 9e6 && q === 'high' && !/max|ultra/.test(n)) q = 'medium';
  // phones and tablets (iPadOS reports a Mac: tell it by the touch screen)
  if (isMobileDevice()) q = 'mobile';
  return { preset: q, gpu: name };
}

export function isMobileDevice() {
  return /mobile|android|iphone|ipad/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}
