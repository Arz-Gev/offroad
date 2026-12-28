const SWARD = { height: [[0, 80], [28, 84], [60, 92], [297, 110]], width: [[0, 34], [13, 40], [60, 75], [130, 150], [300, 320]] };
const GRASS_ULTRA = {
  end: 300, smooth: false, ...SWARD,
  density: [[0, 6], [0.5, 30], [1.6, 46], [3.6, 46], [11, 32], [28, 17], [57, 8], [108, 4], [172, 2.5], [299, 1]],
};
const GRASS_LOW = {
  end: 90, smooth: true, ...SWARD, width: [[0, 55], [24, 65], [60, 110], [130, 190], [300, 320]],
  density: [[0, 3], [3.1, 8], [14, 5], [24, 3], [50, 1.6], [99, 0.8], [300, 0.5]],
};
const GRASS_MEDIUM = {
  end: 110, smooth: true, ...SWARD, width: [[0, 42], [13, 48], [60, 90], [130, 170], [300, 320]],
  density: [[0, 3], [0.5, 11], [1.6, 18], [3.6, 18], [11, 13], [28, 7], [53, 3.6], [112, 1.6], [299, 0.5]],
};
const GRASS_HIGH = {
  end: 140, smooth: false, ...SWARD,
  density: [[0, 4], [0.5, 22], [1.6, 34], [3.6, 34], [11, 24], [28, 13], [57, 6.5], [108, 3.2], [172, 1.4], [299, 0.8]],
};
const grass = c => JSON.parse(JSON.stringify(c));

export const QUALITY = {
  mobile: {
    label: 'Mobile', dpr: 1.5, upscale: 'off', dynamicDpr: true, msaa: 0, fxaa: false, taa: false, shadows: 'off', impostorShadows: false, contact: false, gi: 'off',
    water: false, carReflect: 'off', clouds: 'off', fog: 'off', rain: 'low', spray: 'low', dirt: 'low', bloom: true, glow: true, rays: true, dof: 'off',
    terrainDetail: 1, lodScale: 0.7, treeNear: 40, veg: 'off', stones: 'off',
  },
  low: {
    label: 'Low', dpr: 1, upscale: 'off', msaa: 0, fxaa: false, taa: false, shadows: 'low', impostorShadows: false, contact: false, gi: 'off',
    water: false, carReflect: 'off', clouds: 'low', fog: 'off', rain: 'low', spray: 'low', dirt: 'low', bloom: true, glow: true, rays: true, dof: 'off',
    terrainDetail: 0, lodScale: 0.7, treeNear: 40, veg: 'low', stones: 'normal',
    grassCurve: grass(GRASS_LOW), bushes: 0.4, bushHeight: 1, bushDist: 1.2,
  },
  medium: {
    label: 'Medium', dpr: 1.25, upscale: 'off', msaa: 0, fxaa: false, taa: false, shadows: 'medium', impostorShadows: false, contact: false, gi: 'low',
    water: true, carReflect: 'low', clouds: 'medium', fog: 'low', rain: 'high', spray: 'medium', dirt: 'high', bloom: true, glow: true, rays: true, dof: 'low',
    terrainDetail: 1, lodScale: 0.85, treeNear: 40, veg: 'medium', stones: 'normal',
    grassCurve: grass(GRASS_MEDIUM), bushes: 0.6, bushHeight: 1, bushDist: 1.6,
  },
  high: {
    label: 'High', dpr: 1.5, upscale: 'off', msaa: 0, fxaa: false, taa: false, shadows: 'high', impostorShadows: true, contact: false, gi: 'medium',
    water: true, carReflect: 'high', clouds: 'high', fog: 'medium', rain: 'high', spray: 'high', dirt: 'high', bloom: true, glow: true, rays: true, dof: 'medium',
    terrainDetail: 2, lodScale: 0.85, treeNear: 40, veg: 'high', stones: 'normal',
    grassCurve: grass(GRASS_HIGH), bushes: 1, bushHeight: 1, bushDist: 2.2,
  },
  ultra: {
    label: 'Ultra', dpr: 1.5, upscale: 'off', msaa: 0, fxaa: false, taa: false, shadows: 'ultra', impostorShadows: true, contact: false, gi: 'high',
    water: true, carReflect: 'high', clouds: 'ultra', fog: 'high', rain: 'high', spray: 'ultra', dirt: 'high', bloom: true, glow: true, rays: true, dof: 'high',
    terrainDetail: 3, lodScale: 1.3, treeNear: 50, veg: 'ultra', stones: 'dense',
    grassCurve: grass(GRASS_ULTRA), bushes: 1.2, bushHeight: 1, bushDist: 3,
  },
};

export const SHADOWS = {
  off: null,
  low: { map: 1024, far: 90, cascades: 2, splits: [28], car: 512 },
  medium: { map: 2048, far: 170, cascades: 2, splits: [38], car: 1024 },
  high: { map: 2560, far: 260, cascades: 2, splits: [48], car: 1024 },
  ultra: { map: 3072, far: 360, cascades: 2, splits: [52], car: 2048 },
};

export const CLOUDS = {
  off: null,
  low: { scale: 0.25, steps: 28 },
  medium: { scale: 0.38, steps: 36 },
  high: { scale: 0.5, steps: 48 },
  ultra: { scale: 0.65, steps: 64 },
};

export const FOG = {
  off: null,
  low: { scale: 0.25, steps: 14 },
  medium: { scale: 0.25, steps: 20 },
  high: { scale: 0.33, steps: 28 },
};

export const GI_LEVELS = {
  off: null,
  ssao: null,
  low: { height: 450, steps: 3, turns: [12, 24, 24] },
  medium: { height: 540, steps: 4, turns: [8, 16, 16] },
  high: { height: 720, steps: 5, turns: [6, 12, 12] },
};

export const CAR_REFLECT = {
  off: null,
  low: { size: 64, every: 2 },
  high: { size: 256, every: 1, mirrors: 512 },
};

export const RAIN = { low: 0.5, high: 1 };
export const SPRAY = { low: 0.16, medium: 0.3, high: 0.55, ultra: 1 };

export const UPSCALE = { off: [1, 1], quality: [0.87, 0.67], balanced: [0.77, 0.58], performance: [0.7, 0.5] };
export const upscaleFactor = (level, dpr) => (UPSCALE[level] || UPSCALE.off)[dpr > 1.3 ? 1 : 0];

export const DOF = { off: 0, low: 24, medium: 48, high: 80 };

export const screenDpr = () => window.devicePixelRatio || 1;
export const densityOf = q => q.res ? q.res * screenDpr() : Math.min(q.dpr, screenDpr());
export const treeNearOf = lodScale => Math.round(40 + 10 * Math.min(1, Math.max(0, (lodScale - 0.85) / 0.45)));

export function presetToGfx(q) {
  return {
    gRes: densityOf(q) / screenDpr(), gDynRes: !!q.dynamicDpr, gAA: q.taa ? 'taa' : q.msaa ? 'msaa' + q.msaa : q.fxaa ? 'fxaa' : 'off', gUpscale: q.upscale,
    gShadows: q.shadows, gTreeShadows: q.impostorShadows, gContact: q.contact, gGI: q.gi,
    gWater: q.water, gCarReflect: q.carReflect,
    gClouds: q.clouds, gFog: q.fog, gRain: q.rain, gSpray: q.spray, gDirt: q.dirt,
    gBloom: q.bloom, gGlow: q.glow, gRays: q.rays, gDof: q.dof,
    gVeg: q.veg, gStones: q.stones, gTerrain: q.terrainDetail, gViewDist: q.lodScale, gTreeDist: q.treeNear,
  };
}
export function gfxToQuality(g) {
  return {
    label: 'Custom', res: g.gRes, dynamicDpr: g.gDynRes, msaa: g.gAA === 'msaa4' ? 4 : g.gAA === 'msaa2' ? 2 : 0, fxaa: g.gAA === 'fxaa', taa: g.gAA === 'taa', upscale: g.gUpscale,
    shadows: g.gShadows, impostorShadows: g.gTreeShadows, contact: g.gContact, gi: g.gGI,
    water: g.gWater, carReflect: g.gCarReflect,
    clouds: g.gClouds, fog: g.gFog, rain: g.gRain, spray: g.gSpray, dirt: g.gDirt,
    bloom: g.gBloom, glow: g.gGlow, rays: g.gRays, dof: g.gDof,
    veg: g.gVeg, stones: g.gStones, terrainDetail: g.gTerrain, lodScale: g.gViewDist, treeNear: g.gTreeDist, ...vegOf(g.gVeg),
  };
}

function vegOf(level) {
  const q = QUALITY[level] || QUALITY.high;
  return { grassCurve: q.grassCurve, bushes: q.bushes, bushHeight: q.bushHeight, bushDist: q.bushDist };
}

export function autoQuality(renderer) {
  let name = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch {}
  const n = name.toLowerCase();
  const px = window.innerWidth * window.innerHeight * Math.min(window.devicePixelRatio || 1, 2) ** 2;
  let q = 'medium';
  if (/swiftshader|llvmpipe|software|microsoft basic/.test(n)) q = 'low';
  else if (/apple m\d+ (pro|max|ultra)/.test(n)) q = 'high';
  else if (/apple m\d+/.test(n)) q = 'medium';
  else if (/nvidia|geforce|rtx|radeon rx|radeon pro/.test(n)) q = /rtx|rx [67]\d{3}|rx [6-9]\d00/.test(n) ? 'ultra' : 'high';
  else if (/intel|uhd|iris|adreno|mali|powervr/.test(n)) q = 'low';
  if (px > 9e6 && q === 'high' && !/max|ultra/.test(n)) q = 'medium';
  if (isMobileDevice()) q = 'mobile';
  return { preset: q, gpu: name };
}

export function isMobileDevice() {
  return /mobile|android|iphone|ipad/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}
