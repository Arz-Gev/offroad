import * as THREE from 'three';
import { QUALITY, SHADOWS, CLOUDS, FOG, DOF, GI_LEVELS, CAR_REFLECT, screenDpr, densityOf, upscaleFactor, autoQuality, presetToGfx, gfxToQuality } from './render/quality.js';
import { storage } from './settings.js';
import { setSkylinePerPixel } from './render/skyline.js';
import { swayLook } from './world/wind.js';

export const GFX_KEYS = Object.keys(presetToGfx(QUALITY.high));

const AUTO_LADDER = ['low', 'medium', 'high', 'ultra'], AUTO_KEY = 'offroad.autoQuality.v3';
const autoSig = gpu => `${gpu}|${Math.round(screen.width * screen.height * (window.devicePixelRatio || 1) ** 2 / 1e5)}`;
const autoSaved = () => { try { return JSON.parse(storage.get(AUTO_KEY) || '{}'); } catch { return {}; } };
const autoStart = ({ preset, gpu }) => { const was = autoSaved()[autoSig(gpu)]; return AUTO_LADDER.includes(preset) && AUTO_LADDER.includes(was) ? was : preset; };

export function startQuality(renderer, settings) {
  const sel = settings.get('quality');
  return sel === 'custom' ? gfxToQuality(settings.all) : QUALITY[sel === 'auto' ? autoStart(autoQuality(renderer)) : sel] || QUALITY.high;
}

export function createGraphics(ctx) {
  const { renderer, pipeline, env, scenery, settings, dust, life, weather, game, say } = ctx;
  const gfx = { auto: autoQuality(renderer), preset: null, q: null, dyn: 1 };
  const _db = new THREE.Vector2();
  const outDpr = q => q.dynamicDpr ? Math.min(gfx.dyn, densityOf(q)) : densityOf(q);

  function apply() {
    const sel = settings.get('quality');
    let q;
    if (sel === 'custom') {
      q = gfxToQuality(settings.all);
      gfx.preset = 'custom';
    } else {
      const name = sel === 'auto' ? gfx.auto.preset : sel;
      q = QUALITY[name] || QUALITY.high;
      gfx.preset = name;
      const g = presetToGfx(q);
      for (const k of GFX_KEYS) settings.set(k, g[k], { silent: true, sync: true });
    }
    const warm = game.warm, look = warm?.has.includes(true) && lookOf(q);
    if (look) warm.change(look, () => commit(q));
    else { if (warm?.job?.commit) warm.next(); commit(q); }
  }

  function lookOf(q) {
    const cast = !!SHADOWS[q.shadows], sun = env.sun;
    const parts = [
      sun.castShadow !== cast && { enter() { sun.castShadow = cast; }, leave() { sun.castShadow = !cast; } },
      swayLook(!!q.taa), pipeline.carEnv?.look(CAR_REFLECT[q.carReflect]), ...scenery.parts.map(p => p.look?.(q)),
    ].filter(Boolean);
    return parts.length ? { parts, passes: parts.flatMap(p => p.passes || []) } : null;
  }

  function commit(q) {
    if (q.res && q.dynamicDpr && !gfx.q?.dynamicDpr) gfx.dyn = densityOf(q);
    gfx.q = q;
    pipeline.configure({ msaa: q.msaa, fxaa: q.fxaa, taa: q.taa, ssao: q.gi === 'ssao', dofTaps: DOF[q.dof] ?? 0 });
    pipeline.touch = q.contact;
    Object.assign(pipeline.params, { bloom: q.bloom, softGlow: q.glow, rays: q.rays });
    applyResolution();
    const S = SHADOWS[q.shadows], sh = env.sun.shadow;
    env.sun.castShadow = !!S;
    setSkylinePerPixel(!!S);
    if (S && sh.configure) sh.configure(S);
    else if (S) {
      if (sh.mapSize.x !== S.map) {
        sh.mapSize.set(S.map, S.map);
        if (sh.map) { sh.map.depthTexture?.dispose(); sh.map.dispose(); sh.map = null; }
      }
      sh.camera.far = S.far;
    }
    const gi = pipeline.gi, G = GI_LEVELS[q.gi] || null;
    if (gi) {
      gi.enabled = !!G && gi.supported;
      if (env.traced !== gi.enabled) { env.traced = gi.enabled; env.dirty = true; }
      if (gi.enabled) { gi.screen.configure(G); gi.world.turns = G.turns.slice(); }
    }
    pipeline.reflect.setEnabled(q.water);
    pipeline.carEnv?.configure(CAR_REFLECT[q.carReflect]);
    env.setCloudQuality(CLOUDS[q.clouds] ?? null);
    env.setFogQuality(FOG[q.fog] ?? null);
    scenery.configure(q);
    game.redraw = 3;
  }

  function applyResolution() {
    const q = gfx.q;
    pipeline.configure({ upscale: upscaleFactor(q.upscale, densityOf(q)) });
    renderer.setPixelRatio(outDpr(q));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.getDrawingBufferSize(_db);
    pipeline.setSize(_db.x, _db.y);
    const h = pipeline.height;
    life?.setViewport(h);
    weather?.setViewport(h, pipeline.width);
    game.guns?.setViewport(h);
    game.redraw = 3;
  }

  const dynRes = { t: 0, n: 0, skip: 1, ceil: Infinity, ceilUntil: 0, raised: false };
  const DYN_STEP = 0.125, DYN_MIN = 1;
  function updateDynamicResolution(dt, paused) {
    const q = gfx.q, R = dynRes;
    if (!q?.dynamicDpr || paused || document.hidden || densityOf(q) <= DYN_MIN) { R.t = R.n = 0; return; }
    R.t += dt; R.n++;
    if (R.t < 2.5) return;
    const fps = R.n / R.t, now = performance.now();
    R.t = R.n = 0;
    if (R.skip > 0) { R.skip--; return; }
    const max = densityOf(q);
    gfx.dyn = Math.min(gfx.dyn, max);
    if (now > R.ceilUntil) R.ceil = Infinity;
    let next = gfx.dyn;
    if (fps < 45 || (R.raised && fps < 50)) {
      if (R.raised) { R.ceil = gfx.dyn - DYN_STEP; R.ceilUntil = now + 60000; }
      next = Math.max(DYN_MIN, gfx.dyn - DYN_STEP);
    } else if (fps >= 57 && gfx.dyn + DYN_STEP <= Math.min(max, R.ceil) + 1e-6) next = gfx.dyn + DYN_STEP;
    R.raised = next > gfx.dyn;
    if (next !== gfx.dyn) { gfx.dyn = next; R.skip = 1; applyResolution(); }
  }

  gfx.auto.guess = gfx.auto.preset;
  const tune = { on: false, t: 0, dts: [], ceil: AUTO_LADDER.length - 1, raised: false, measured: false };
  function startAutoTune(fresh) {
    const saved = autoSaved()[autoSig(gfx.auto.gpu)];
    tune.on = AUTO_LADDER.includes(gfx.auto.guess);
    tune.t = 0; tune.dts.length = 0; tune.raised = false; tune.measured = false;
    tune.ceil = AUTO_LADDER.length - 1;
    if (!tune.on) return;
    if (!fresh && AUTO_LADDER.includes(saved)) {
      gfx.auto.preset = saved; tune.measured = true;
      tune.ceil = AUTO_LADDER.indexOf(saved);
    } else gfx.auto.preset = gfx.auto.guess;
  }
  function saveAutoTune() {
    const all = autoSaved();
    all[autoSig(gfx.auto.gpu)] = gfx.auto.preset;
    storage.set(AUTO_KEY, JSON.stringify(all));
    tune.measured = true;
  }
  function updateAutoQuality(dt) {
    if (!tune.on || settings.get('quality') !== 'auto' || game.paused || document.hidden || !ctx.started()) return;
    tune.t += dt;
    if (tune.t < 3) return;
    tune.dts.push(dt);
    if (tune.t < 4) return;
    const s = tune.dts.slice().sort((a, b) => a - b), fps = 1 / s[s.length >> 1];
    if (tune.t < 7 && fps >= 40) return;
    tune.t = 0; tune.dts.length = 0;
    const i = AUTO_LADDER.indexOf(gfx.auto.preset);
    let next = i;
    if (tune.raised && fps < 50) { next = i - 1; tune.ceil = next; }
    else if (fps < 45 && i > 0) { next = i - 1; tune.ceil = next; }
    else if (fps >= 57 && i < tune.ceil) next = i + 1;
    tune.raised = next > i;
    if (next === i) { tune.on = false; saveAutoTune(); return; }
    gfx.auto.preset = AUTO_LADDER[next];
    apply();
    if (next < i) saveAutoTune();
    say('quality', `Graphics: ${QUALITY[gfx.auto.preset].label}${next < i ? ' for a steadier frame rate' : ' (testing)'}`, '', 2.5);
  }
  startAutoTune(false);

  function qualityNote() {
    const sel = settings.get('quality'), auto = QUALITY[gfx.auto.preset].label;
    const top = gfx.q ? densityOf(gfx.q) : 1, pc = d => `${Math.round(d / screenDpr() * 100)}%`;
    const dyn = gfx.q?.dynamicDpr && top > DYN_MIN ? ` The resolution moves between ${pc(DYN_MIN)} and ${pc(top)} to hold 45–60 fps (now ${pc(outDpr(gfx.q))}).` : '';
    const how = gfx.auto.preset === 'mobile' ? 'for this device.' : tune.on ? 'measuring the frame rate while you drive…' : tune.measured ? 'measured on this computer. Pick another preset and Auto again to measure again.' : 'for this graphics chip.';
    return (sel === 'auto' ? `Auto: ${auto}, ${how}` : sel === 'custom' ? `Custom: your own settings below. Auto would pick ${auto}.` : `Auto would pick ${auto} here.`) + dyn;
  }

  function resolutionNote() {
    const { width: w, height: h, outWidth: W } = pipeline, own = [window.innerWidth, window.innerHeight].map(v => Math.round(v * screenDpr()));
    return w >= own[0] - 1 ? `Draws every pixel: ${w} × ${h}` : `Draws ${w} × ${h} of ${own[0]} × ${own[1]}${w < W ? ', upscaled' : ''}`;
  }

  return Object.assign(gfx, { tune, resolutionNote, dynRes, apply, applyResolution, updateDynamicResolution, updateAutoQuality, startAutoTune, qualityNote });
}
