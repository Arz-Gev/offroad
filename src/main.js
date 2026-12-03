import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { installShaderPatches } from './render/shaderPatches.js';
import { RenderPipeline } from './render/pipeline.js';

import { MAPS, mapById } from './world/maps/index.js';
import { ORIGIN, setOrigin } from './world/origin.js';
import { buildTerrainView } from './world/terrainView.js';
import { loadGroundPhotos } from './world/textures.js';
import { buildGrass } from './world/grass.js';
import { buildTrees } from './world/trees.js';
import { loadFoliagePhoto } from './world/foliage.js';
import { buildWater } from './world/water.js';
import { buildUndergrowth } from './world/undergrowth.js';
import { buildDebris } from './world/debris.js';
import { buildLife } from './world/life.js';
import { Weather } from './world/weather.js';
import { makeRockMaterial } from './world/materials.js';
import { buildProps } from './world/props.js';
import { Environment, QUICK_HOURS, QUICK_ORDER } from './world/environment.js';
import { applySetup, rideRaise, useCar } from './vehicle/tuning.js';
import { ColliderView } from './vehicle/colliderView.js';
import { TuningPanel } from './tuningPanel.js';
import { Vehicle, GROUP_GROUND } from './vehicle/Vehicle.js';
import { buildCarModel } from './vehicle/model/index.js';
import { batchByMaterial } from './vehicle/model/batched.js';
import { makeCarParams } from './vehicle/carParams.js';
import { carDef } from './cars/index.js';
import { VehicleView } from './vehicle/vehicleView.js';
import { missingControls } from './vehicle/controls.js';
import { CameraRig, CAM_NAMES, camModesFor } from './cameraRig.js';
import { Turret } from './vehicle/turret.js';
import { Gunnery } from './weapons.js';
import { Input, setCarControls, hasControl, capsHTML } from './input.js';
import { TouchControls } from './touch.js';
import { HUD, fmtPressure, escapeHTML } from './hud.js';
import { loadLog, setLoading, frame, hideLoading, showError } from './loading.js';
import { createGraphics, GFX_KEYS } from './graphics.js';
import { GI, airLight, giSticky } from './render/gi.js';
import { SKYLINE, initSkyline } from './render/skyline.js';
import { WorldGI } from './render/giWorld.js';
import { ScreenGI } from './render/giScreen.js';
import { CarEnv } from './render/carEnv.js';
import { Grime } from './vehicle/grime.js';
import { cloudShadowAt } from './world/clouds.js';
import { createPlacement } from './placement.js';
import { Menu } from './menu.js';
import { Settings } from './settings.js';
import { GameAudio } from './audio/audio.js';
import { Dust, Tracks } from './effects.js';
import { Multiplayer, roomFromURL, mapFromURL } from './multiplayer.js';
import './ui.css';

installShaderPatches();     // before any material compiles

const H = 1 / 240;          // physics step
const MAX_STEPS = 16;

async function main() {
  setLoading('Starting physics…', 0.08); await frame();
  const groundPhotos = loadGroundPhotos(import.meta.env.BASE_URL);   // downloads while the world is generated
  const leafPhoto = loadFoliagePhoto(import.meta.env.BASE_URL);
  await RAPIER.init();

  const canvas = document.getElementById('c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;     // done in the pipeline's composite pass
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  initSkyline(renderer);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 6000);
  const pipeline = new RenderPipeline(renderer, scene, camera);

  setLoading('Generating terrain…', 0.2); await frame();
  const settings = new Settings();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = H;
  // the map (world/maps/): its first window of land; an endless one streams more in as the truck drives (the hooks
  // are filled in once every system exists)
  // (an invite link names its map: played for this session, the saved choice stays)
  const map = mapById(MAPS.some(m => m.id === mapFromURL()) ? mapFromURL() : settings.get('map'));
  const hooks = {};
  const { terrain, win: win0, spawn: spawnW, streamer, farLand, fallY } = await map.open({ hooks });
  if (win0.times) console.info('first window', win0.times);
  setOrigin(win0.ox, win0.oz);
  terrain.createCollider(RAPIER, world, GROUP_GROUND);
  const SPAWN = { x: spawnW.x - ORIGIN.x, z: spawnW.z - ORIGIN.z, yaw: spawnW.yaw };   // local, in the first window
  const scenery = { parts: [], configure(q) { for (const p of this.parts) p.configure?.(q); }, update(dt, cam, focus) { for (const p of this.parts) p.update?.(dt, cam, focus); } };
  const env = new Environment(renderer, scene, pipeline);
  setLoading('Painting the ground…', 0.4); await frame();
  const terrainView = buildTerrainView(terrain, renderer, win0, { noise: env.sky.noise, photos: await groundPhotos, farLand });
  scene.add(terrainView.mesh);
  scenery.parts.push(terrainView);
  const grass = buildGrass(terrainView);
  scene.add(grass.group);
  scenery.parts.push(grass);
  const water = buildWater(terrain, terrainView, renderer);
  scene.add(water.group);
  scenery.parts.push(water);

  setLoading('Placing rocks and trees…', 0.5); await frame();
  const colliderSurface = new Map();
  const props = buildProps(RAPIER, world, terrain, colliderSurface, makeRockMaterial(terrainView.layers, { vertexColors: true }), win0);
  scene.add(props.group);
  const extras = map.extras?.({ RAPIER, world, terrain, colliderSurface });
  if (extras) scene.add(extras);
  setLoading('Growing the forest…', 0.58); await frame();
  const trees = buildTrees(RAPIER, world, colliderSurface, renderer, grass.shared.uWind, win0, await leafPhoto);
  // the traced indirect light: probes through a model of the land and the trees, then per pixel (render/giWorld.js)
  const giWorld = new WorldGI(renderer);
  giWorld.setWindow(terrain, win0.trees, trees.kinds);
  env.fog.setGI(giWorld.uniforms);
  pipeline.gi = { world: giWorld, screen: new ScreenGI(renderer, giWorld), env, focus: null, supported: SKYLINE.canFilter, enabled: false };   // (enabled by the quality level, graphics.js)
  scene.add(trees.group);
  scenery.parts.push(trees);
  const undergrowth = buildUndergrowth(terrainView, trees.atlas, grass.shared.uWind);
  scene.add(undergrowth.group);
  scenery.parts.push(undergrowth);
  const debris = buildDebris(terrain, terrainView);   // stones, leaves, cones and twigs on the ground
  scene.add(debris.group);
  scenery.parts.push(debris);
  const life = buildLife(terrainView, env);   // pollen, butterflies, fireflies, birds, falling leaves
  scene.add(life.group);
  scenery.parts.push(life);
  const weather = new Weather({ env, terrainView, water });   // showers, wet ground, rainbows
  scene.add(weather.group);
  scenery.parts.push(weather);
  trees.updatePhysics(SPAWN.x, SPAWN.z);
  props.stream.update(SPAWN.x, SPAWN.z);

  setLoading('Building the truck…', 0.68); await frame();
  const car = settings.get('car');
  useCar(car);   // before the panel is built: stock, ranges and saved setups are per car
  const tuningApi = {};
  const tuning = new TuningPanel(tuningApi);
  const P = applySetup(makeCarParams(), tuning.setup);
  const surfaceAt = (col, p) => (col && colliderSurface.get(col.handle)) || terrain.surfaceAt(p.x, p.z);
  const spawnY = terrain.heightAt(SPAWN.x, SPAWN.z) + 0.12 + rideRaise(P);
  const vehicle = new Vehicle(RAPIER, world, P, { position: { x: SPAWN.x, y: spawnY, z: SPAWN.z }, yaw: SPAWN.yaw, surfaceAt });
  vehicle.pressures = [tuning.setup.tyres.pressF, tuning.setup.tyres.pressR];
  world.step();
  const model = await buildCarModel(car);
  scene.add(model.root);
  // the car's box in its own frame (the root has not been moved yet): the dust's shadow of the truck
  const carBox = (b => ({ c: b.getCenter(new THREE.Vector3()), half: b.getSize(new THREE.Vector3()).multiplyScalar(0.5) }))(new THREE.Box3().setFromObject(model.root));
  // (its floor shades the ground under it in the traced light: about a wheel's radius and a third above the tyres' bottoms)
  pipeline.gi.screen.setCars([{ root: model.root, c: carBox.c, half: carBox.half, clear: 1.3 * vehicle.P.tire.radius }]);
  pipeline.taa.setCars([{ root: model.root, c: carBox.c, half: carBox.half }]);   // (its pixels move with it)
  env.sun.shadow.setCar?.(model.root, camera);   // the car gets its own sharp sun shadow, the world a soft one
  giSticky(model.root);
  model.batch = batchByMaterial(model.root);   // one draw per material (after setCar: the batches take its layer)
  if (P.turret && model.turret) vehicle.turret = new Turret(P.turret);
  const view = new VehicleView(model, vehicle);
  // the truck's reflections: a cube of the world round it (render/carEnv.js; the Reflections level turns it on)
  const carEnv = pipeline.carEnv = new CarEnv(renderer, scene);
  carEnv.setCar(model.root, carBox.c);
  carEnv.sunDisc = env.sky.uniforms.uSunDisc;
  env.fog.setLamp(model.lights.head);   // its beam in the mist at night (render/volumetricFog.js)
  const colliderView = new ColliderView(scene, model, vehicle);
  const d = vehicle.drivetrain;


  setCarControls(missingControls(vehicle, model));   // before the HUD, touch and menu list controls

  const rig = new CameraRig(camera, terrain);
  if (model.chaseDist) rig.dist = model.chaseDist;
  const input = new Input(canvas);
  const hud = new HUD();
  // Toasts with the same key replace each other (key null: no grouping).
  const say = (key, html, kind = '', t) => hud.toast(html, { kind, t, key: key || html });
  const touch = new TouchControls({ input, canvas, hud, action: id => input.onAction(id) });
  hud.setDevice(input.device);
  const audio = new GameAudio();
  const dust = new Dust(scene);
  const grime = new Grime();   // the mud on the truck: builds up in mud, washes off in water and rain
  // (left out of the truck's reflection cube: the costliest to draw, a blur of colour in a reflection)
  carEnv.hide = [grass.group, undergrowth.group, debris.group, life.group, weather.group, dust.points, dust.mesh].filter(Boolean);
  // (the land's patches are picked per camera, by its view and its distance: each face picks its own, coarser)
  carEnv.onFace = cam => { terrainView.captureLod(0.3); terrainView.update(0, cam); };
  carEnv.onDone = () => { terrainView.captureLod(1); terrainView.update(0, camera); };
  weather.dust = dust;   // wet ground raises no dust
  dust.waterAt = (x, z) => terrain.waterLevelAt(x, z);
  const gunnery = vehicle.turret ? new Gunnery({ RAPIER, world, scene, vehicle, model, terrain, surfaceAt, audio }) : null;
  const camModes = camModesFor(model);
  input.sightLock = () => { try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* not allowed: drag to aim, Enter fires */ } };
  const tracks = new Tracks(terrainView.material);


  const prevPos = new THREE.Vector3().copy(vehicle.pos), curPos = new THREE.Vector3().copy(vehicle.pos);
  const prevQ = new THREE.Quaternion().copy(vehicle.quat), curQ = new THREE.Quaternion().copy(vehicle.quat);
  const rPos = new THREE.Vector3(), rQ = new THREE.Quaternion();

  const afterPlace = () => {
    prevPos.copy(vehicle.pos); curPos.copy(vehicle.pos); prevQ.copy(vehicle.quat); curQ.copy(vehicle.quat);
    rig.first = true;
    pipeline.resetExposure = true;   // a cut to another place: the eye is adapted to it at once (also while paused)
    pipeline.gi.screen.cut = true;
    carEnv.cut();
    game.redraw = 3;
  };
  const { teleports, nearestLocation, placeVehicle, placeWorld, teleportTo, visit, discover, recover: recoverVehicle } = createPlacement({
    RAPIER, world, terrain, vehicle, trees, props, streamer, map, spawn: spawnW, onPlaced: afterPlace, say: (key, html, kind, t) => hud.toast(html, { kind, t, key }) });
  const recover = () => { recoverVehicle(); say('place', 'Recovered', 'good'); };

  const game = { map, hooks, gunnery, carEnv, grime, scenery, grass, trees, water, undergrowth, life, weather, props, terrainView, streamer, ORIGIN, placeWorld, visit, debris, pipeline, bloom: pipeline.params, tracks, dust, RAPIER, world, terrain, vehicle, model, view, rig, env, input, hud, audio, settings, renderer, scene, camera, placeVehicle, teleports, tuning, colliderView, touch, paused: false, redraw: 0, stepsPerFrame: 0, autopilot: null, loadLog, THREE, gi: GI, skyline: SKYLINE };
  window.game = game;

  const mp = new Multiplayer({
    map: map.id,
    RAPIER, world, scene, vehicle, view, settings,
    say: (key, html, kind) => hud.toast(html, { kind, key }),
    placeNear: (x, z, yaw) => placeWorld(x, z, yaw),   // world coordinates
    friendShots: (p, n) => gunnery?.friendShots(p.model, p.proxy, n),
    changed: () => { if (menu.isOpen) menu.refresh(); },
  });
  game.mp = mp;

  // ---------------------------------------------------------------- the next window of the world (streamer.js)
  // prepare: the new window's textures, trees, rocks, huts, water and its ground collider, a step a frame; the
  // collider is made ahead where it will lie once the frame has shifted (it matches the old ground where they meet)
  const _shiftM = new THREE.Matrix4();
  const dropJob = () => { if (hooks.job?.collider) world.removeCollider(hooks.job.collider, false); hooks.job = null; };
  hooks.prepare = (t, w) => {
    dropJob();
    const dx = w.ox - ORIGIN.x, dz = w.oz - ORIGIN.z;
    const job = hooks.job = { tv: terrainView.prepareWindow(t, w), tr: trees.prepareWindow(w), pr: props.prepareWindow(t, w), wa: water.prepareWindow(t, w), gr: grass.prepareWindow(w), gi: giWorld.prepareWindow(t, w.trees, trees.kinds), collider: null };
    return [...job.tv.steps, ...job.tr.steps, ...job.pr.steps, ...job.wa.steps, ...job.gr.steps, ...job.gi.steps, () => { job.collider = t.createCollider(RAPIER, world, GROUP_GROUND, dx, dz); }];
  };
  // apply: swap it in and shift everything by (dx, dz) so the truck is near the centre again (origin.js)
  hooks.apply = (t, w, dx, dz) => {
    const job = hooks.job, T = [], t0 = performance.now(), lap = () => T.push(Math.round((performance.now() - t0) * 10) / 10);
    hooks.job = null;
    world.removeCollider(terrain.collider, false);
    job.collider.setTranslation({ x: 0, y: 0, z: 0 });
    lap();
    vehicle.shift(dx, dz);
    for (const v of [prevPos, curPos, rPos]) { v.x -= dx; v.z -= dz; }
    rig.shift(dx, dz); dust.shift(dx, dz); tracks.shift(dx, dz); gunnery?.shift(dx, dz); mp.shift(dx, dz); debris.shift(dx, dz);
    // the temporal passes reproject last frame's view: it moved with the world
    _shiftM.makeTranslation(dx, 0, dz);
    for (const p of [pipeline.clouds, pipeline.fog]) p?.prevViewProj?.multiply(_shiftM);
    pipeline.gi.screen.shift(_shiftM);
    pipeline.reflect.shift(_shiftM);
    pipeline.taa.shift(_shiftM);
    env.sun.shadow.shift?.(dx, dz);
    setOrigin(w.ox, w.oz);
    Object.assign(terrain, t);   // every system holds this one object: it now reads the new window
    terrain.collider = job.collider;
    lap();
    env.soften(); env.dirty = true;   // the land's average colour is the light probe's ground (render/gi.js)
    terrainView.applyWindow(job.tv.next); lap(); trees.applyWindow(job.tr.next); lap(); props.applyWindow(job.pr.next); lap(); water.applyWindow(job.wa.next);
    grass.applyWindow(job.gr.next); lap();
    giWorld.applyWindow(job.gi.next); lap();
    // the colliders round the truck, and a step so the scene queries see them (an almost zero one: nothing moves)
    trees.updatePhysics(vehicle.pos.x, vehicle.pos.z);
    props.stream.update(vehicle.pos.x, vehicle.pos.z);
    lap();
    world.timestep = 1e-6; world.step(); world.timestep = H;
    vehicle.readBody();
    lap();
    hooks.lastApply = T;
    game.redraw = 3;
  };

  // ---------------------------------------------------------------- graphics quality
  let started = false;
  const gfx = createGraphics({ renderer, pipeline, env, scenery, settings, dust, life, weather, gunnery, game, say, started: () => started });
  const applyGraphics = gfx.apply;
  game.gfx = gfx;
  game.applyGraphics = applyGraphics;
  game.autoTune = gfx.tune;
  game.dynRes = gfx.dynRes; game.updateDynamicResolution = gfx.updateDynamicResolution;

  // ---------------------------------------------------------------- settings -> game
  // Every persisted setting is applied here (key, menu or startup). opts.silent: no toast.
  const k = id => capsHTML(id, input.device);
  const setHeadlights = (h, silent) => {
    view.lights.head = h;
    if (!silent) say('head', ['Headlights off', 'Low beam', 'High beam'][h]);
  };
  // automatic headlights (env.night has hysteresis: fires once per crossing): on at dusk, off at dawn, whoever
  // switched them on (lamps by day cost a shadow pass for no light); the switch works in between
  env.onNightChange = night => {
    if (night && view.lights.head === 0) setHeadlights(1, true);
    else if (!night && view.lights.head > 0) setHeadlights(0, true);
  };
  const TIME_NAMES = { day: 'Day', dusk: 'Dusk', night: 'Night' };
  const quickTime = h => QUICK_ORDER.find(q => Math.abs(QUICK_HOURS[q] - h) < 0.01);
  // depth of field: off in the gunner's sight (the targets are far away)
  // miniature strength levels: [largest blur, how fast it grows away from the truck]
  const MINI_LEVELS = { 1: [2, 4], 2: [3, 6], 3: [4.5, 9], 4: [6, 14] };
  const DOF_AMOUNT = { off: 0, soft: 0.6, strong: 1.2, miniature: 2.0 };
  // motion blur: the shutter's share of each frame's motion (off in the gunner's sight)
  const MOTION_BLUR = { off: 0, light: 0.4, strong: 0.8 };
  const applyMotionBlur = () => { pipeline.params.motionBlur = rig.mode === 'gunner' ? 0 : MOTION_BLUR[settings.get('motionBlur')] ?? 0; };
  const applyDof = () => { pipeline.params.dof = rig.mode === 'gunner' ? 0 : DOF_AMOUNT[settings.get('dof')] ?? 1; pipeline.params.dofMini = settings.get('dof') === 'miniature';
    if (pipeline.params.dofMini) { const L = MINI_LEVELS[settings.get('miniBlur')] ?? MINI_LEVELS[2]; pipeline.params.dof = rig.mode === 'gunner' ? 0 : L[0]; pipeline.params.dofMiniSlope = L[1]; } game.redraw = 3; };
  const APPLY = {
    car(v, o) { if (!o.silent) location.reload(); },
    gearbox(v, o) { if (d.gearboxSetting !== v) { d.setGearbox(v); if (o.silent) d.message = null; } },
    autoClutch(v, o) { if (d.clutchAssist !== v) { d.toggleClutchAssist(); if (o.silent) d.message = null; } },
    arcadeAuto(v, o) {
      vehicle.arcadeAuto = v; vehicle.revTimer = 0;
      if (!o.silent) say('arcade', v ? 'Arcade automatic: hold brake at a stop to reverse' : 'Realistic automatic: select R to reverse');
    },
    handbrake(v, o) {
      vehicle.hbMode = v; vehicle.hbLatched = false;
      if (!o.silent) say('hb', { hold: 'Handbrake: hold the key', toggle: 'Handbrake: press on, press off', auto: 'Handbrake: tap toggles, long press holds' }[v]);
    },
    steerAssist(v, o) {
      vehicle.steerAssist = v;
      if (!o.silent) say('steerAssist', { strong: 'Keyboard steering: strong assist', light: 'Keyboard steering: light assist', off: 'Keyboard steering: no assist, full lock at any speed' }[v]);
    },
    fov(v) { rig.fov = v; game.redraw = 3; },
    camera(v, o) {
      if (!camModes.includes(v)) v = 'chase';   // gunner's sight on a car without a turret
      rig.setMode(v);
      pipeline.resetExposure = true;   // a cut, as a new place is (afterPlace)
      if (pipeline.gi) pipeline.gi.screen.cut = true;
      applyDof(); applyMotionBlur();
      if (v !== 'gunner' && document.pointerLockElement) document.exitPointerLock?.();
      if (!o.silent) say('camera', v === 'gunner' && input.device !== 'touch' && input.device !== 'pad' ? `${CAM_NAMES[v]} · click in it to aim with the mouse` : CAM_NAMES[v]);
    },
    // the hour follows at once; the N key asks for the 2.5 s sweep
    time(v, o) {
      if (o.flow) return;   // env.flow() already shows it
      env.setHour(v, { instant: !o.animate });
      if (o.startup) env.flush();
      if (!o.silent) say('time', TIME_NAMES[quickTime(v)] || env.hourText);
    },
    // 100% is a gamma of 0.75 on the graded picture: the player found the grade a little light and picked that
    brightness(v) { pipeline.params.gamma = v * 0.75; game.redraw = 3; },
    miniBlur(v, o) { applyDof(); if (!o.silent) say('miniBlur', 'Miniature blur: ' + ['', 'light', 'medium', 'strong', 'extreme'][v]); },
    motionBlur(v, o) { applyMotionBlur(); if (!o.silent) say('motionBlur', { off: 'Motion blur off', light: 'Motion blur: light', strong: 'Motion blur: strong' }[v]); },
    dof(v, o) { applyDof(); if (!o.silent) say('dof', { off: 'Depth of field off', soft: 'Depth of field: soft', strong: 'Depth of field: strong', miniature: 'Depth of field: miniature (focus on the truck)' }[v]); },
    fog(v, o) { env.setFogAmount(v); game.redraw = 3; if (!o.silent) say('fog', { off: 'No fog', light: 'Light fog', normal: 'Fog: normal', thick: 'Thick fog' }[v]); },
    weather(v, o) { weather.setMode(v); if (!o.silent) say('weather', { fair: 'Fair weather', changing: 'Changing weather: a summer shower now and then', rain: 'Rain' }[v]); },
    muted(v, o) { audio.setMuted(v); refreshSound(); if (!o.silent) say('sound', v ? `Sound off · ${k('mute')} turns it on` : 'Sound on'); },
    volume(v) { audio.setVolume(v); },
    quality(v, o) {
      if (v === 'auto' && !o.startup && !o.reset) gfx.startAutoTune(true);   // picked in the menu: re-measure
      applyGraphics();
    },
    ...Object.fromEntries(GFX_KEYS.map(key => [key, (v, o) => {
      if (o.sync || o.startup || o.reset) return;
      if (settings.get('quality') !== 'custom') settings.set('quality', 'custom', { silent: true }); else applyGraphics();
    }])),
    renderScale: () => applyGraphics(),
    ...Object.fromEntries(['groundGrass', 'groundRoad', 'groundGravel', 'groundSoft', 'groundWander'].map(key => [key, () => terrainView.setGround({
      grass: settings.get('groundGrass'), road: settings.get('groundRoad'), gravel: settings.get('groundGravel'),
      soft: settings.get('groundSoft'), wander: settings.get('groundWander'),
    })])),
    ...Object.fromEntries(['rockJoints', 'rockCracks', 'rockBeds'].map(key => [key, () => terrainView.setRockLines({
      joints: settings.get('rockJoints'), cracks: settings.get('rockCracks'), beds: settings.get('rockBeds'),
    })])),
    solidTrucks: () => mp.setSolid(),
    dust: v => dust.setEnabled(v),
    touchControls: v => touch.configure({ mode: v }),
    touchSteer: v => touch.configure({ steer: v }),
    speedUnit: hudOpt, pressureUnit: hudOpt, cluster: hudOpt, hudScale: hudOpt, hints: hudOpt, suspension: hudOpt, telemetry: hudOpt, fps: hudOpt,
  };
  function hudOpt(v, o, key) { hud.configure({ [key]: v }); }
  settings.onChange((key, v, o) => {
    if (APPLY[key]) APPLY[key](v, o, key);
    tuning.dirty = true;
    game.redraw = 3;
  });

  // ---------------------------------------------------------------- actions (keys, pad, menu)
  const changePressure = delta => {
    const before = vehicle.pressure;
    vehicle.setPressure(before + delta);
    const p = vehicle.pressure, u = settings.get('pressureUnit');
    if (p === before) { say('pressure', `Tyres at the ${delta < 0 ? 'minimum' : 'maximum'}: ${fmtPressure(p, u)}`, 'warn'); return; }
    const note = p <= 14 ? ' · aired down: big footprint, more grip off-road' : p >= 32 ? ' · road pressure: firm, less grip on loose ground' : '';
    say('pressure', `Tyres ${fmtPressure(p, u)}${note}`);
  };
  const teleport = i => {
    const t = teleports[i];
    if (!t) return;
    teleportTo(t).then(ok => { if (ok) say('place', escapeHTML(t.title), 'good'); }, e => { console.warn(e); say('place', 'Could not get there', 'warn'); });
  };
  const next = (list, cur) => list[(list.indexOf(cur) + 1) % list.length];
  const toggle = key => settings.set(key, !settings.get(key));

  const ACTIONS = {
    shiftUp: () => d.requestShift(1),
    shiftDown: () => d.requestShift(-1),
    gearbox: () => settings.set('gearbox', d.gearboxSetting === 'auto' ? 'manual' : 'auto'),
    autoClutch: () => (d.mode === 'auto' ? toggle('arcadeAuto') : settings.set('autoClutch', !d.clutchAssist)),
    range: () => d.toggleRange(vehicle.speed),
    centreLock: () => d.toggleCenterLock(),
    lockers: () => d.cycleAxleLockers(),
    traction: () => { vehicle.tc = !vehicle.tc; say('tc', vehicle.tc ? 'Traction control on' : 'Traction control off: open diffs spin the lightest wheel'); },
    abs: () => { vehicle.abs = !vehicle.abs; say('abs', vehicle.abs ? 'ABS on' : 'ABS off: hard braking locks the wheels'); },
    rwd: () => d.toggleRwd(vehicle.speed),
    engineStart: () => d.startEngine(),
    engineStop: () => {
      if (!d.running && !d.cranking) { say('engine', `Engine is already off · ${k('engineStart')} starts it`); return; }
      d.stopEngine(); say('engine', 'Engine off');
    },
    pressureDown: () => changePressure(-2),
    pressureUp: () => changePressure(2),
    headlights: () => setHeadlights((view.lights.head + 1) % 3),
    auxLights: () => { view.lights.aux = !view.lights.aux; say('aux', view.lights.aux ? 'Extra lamps on' : 'Extra lamps off'); },
    hazards: () => { view.lights.hazard = !view.lights.hazard; say('haz', view.lights.hazard ? 'Hazard lights on' : 'Hazard lights off'); },
    recover,
    camera: () => settings.set('camera', next(camModes, rig.mode)),
    gunner: () => {
      if (!vehicle.turret) return;
      if (rig.mode === 'gunner') settings.set('camera', rig.lastMode && rig.lastMode !== 'gunner' ? rig.lastMode : 'chase');
      else { rig.lastMode = rig.mode; settings.set('camera', 'gunner'); }
    },
    weapon: () => {
      const T = vehicle.turret;
      if (!T) return;
      T.select((T.weapon + 1) % T.spec.weapons.length);
      say('weapon', T.w.name, 'good');
    },
    time: () => {
      const h = settings.get('time');
      const q = QUICK_ORDER.find(n => QUICK_HOURS[n] > h + 0.01) || QUICK_ORDER[0];
      settings.set('time', QUICK_HOURS[q], { animate: true });
    },
    menu: () => menu.toggle(),
    locations: () => menu.toggle('places'),
    controls: () => menu.toggle('controls'),
    mute: () => toggle('muted'),
    suspension: () => toggle('suspension'),
    telemetry: () => toggle('telemetry'),
    tuning: () => menu.toggle('tuning'),
  };
  input.onAction = id => { if (ACTIONS[id] && hasControl(id)) ACTIONS[id](); };
  game.action = id => input.onAction(id);

  // ---------------------------------------------------------------- pause and the side panel
  // Pausing is its own state: opening the panel (setting menuPause; closing it resumes), the pause button
  // (HUD and panel), or the window losing focus (setting autoPause). Driving input or a click (not a drag) on the view
  // resumes. With menuPause off the game runs behind the panel.
  let menuHold = false;           // the pause came from opening the panel: closing it resumes
  function setPaused(p) {
    menuHold = false;
    if (game.paused === p) return;
    game.paused = p;
    document.body.classList.toggle('paused', p);
    audio.setPaused(p);
    input.reset();
    touch.release();
    hud.setPaused(p);
    game.redraw = 3;
  }
  Object.assign(tuningApi, { vehicle, settings, colliderView, action: id => input.onAction(id), toast: (html, kind, key) => say(key, html, kind), redraw: () => { game.redraw = 3; } });
  const menu = new Menu({
    locations: teleports,
    tuning,
    device: () => input.device,
    paused: () => game.paused,
    setPaused,
    get(key) {
      switch (key) {
        case 'gearbox': return d.gearboxSetting;
        case 'boxMode': return d.mode === 'auto' ? 'auto' : d.autoShift ? 'autoshift' : 'manual';
        case 'autoClutch': return d.clutchAssist;
        case 'arcadeAuto': return !!settings.get('arcadeAuto');
        case 'camera': return rig.mode;
        case 'map': return map.id;   // (an invite link's map may differ from the saved one)
        case 'timeQuick': return quickTime(settings.get('time')) || '';
        case 'sound': return !settings.get('muted');
        case 'pressureText': return fmtPressure(vehicle.pressure, settings.get('pressureUnit'));
        case 'headlights': return view.lights.head;
        case 'auxLights': return view.lights.aux;
        case 'hazards': return view.lights.hazard;
        case 'engine': return d.running || d.cranking;
        case 'range': return d.range;
        case 'drive': return d.rwd ? '2wd' : '4wd';
        case 'diffLayout': return { nA: d.nA, centre: d.layout.centre, axles: d.layout.axles.map(ax => ({ driven: ax.driven, lsd: ax.diff === 'lsd', lockable: !!d.layout.lockers && ax.driven && ax.diff !== 'lsd' })) };
        case 'lockState': return { c: d.centreLocked, a: [...d.locks], driven: d.layout.axles.map((ax, a) => d.isDriven(a)) };
        case 'traction': return vehicle.tc;
        case 'abs': return vehicle.abs;
        case 'here': return nearestLocation();
        case 'mpNote': return mp.note;
        case 'name': return mp.name;
        case 'qualityNote': return gfx.qualityNote();
        default: return settings.get(key);
      }
    },
    // the live switches go through the same calls as their keys, so a refused change (range on the move)
    // says why in a toast
    set(key, v) {
      const silent = { silent: true };
      if (key === 'sound') settings.set('muted', !v, silent);
      else if (key === 'headlights') setHeadlights(v, true);
      else if (key === 'auxLights') view.lights.aux = !!v && model.lights.aux.length > 0;
      else if (key === 'hazards') view.lights.hazard = !!v;
      else if (key === 'engine') { if (v && !d.running && !d.cranking) d.startEngine(); else if (!v && (d.running || d.cranking)) d.stopEngine(); }
      else if (key === 'range') { if (v !== d.range) d.toggleRange(vehicle.speed); }
      else if (key === 'drive') { if ((v === '2wd') !== d.rwd) d.toggleRwd(vehicle.speed); }
      else if (key === 'lock') { if (v === 'c') d.toggleCenterLock(); else d.locks[+v] = !d.locks[+v]; }
      else if (key === 'traction') vehicle.tc = !!v;
      else if (key === 'abs') vehicle.abs = !!v;
      else if (key === 'timeQuick') settings.set('time', QUICK_HOURS[v], silent);
      else if (key === 'resetSettings') { settings.reset(); applyGraphics(); }
    else if (key === 'menuPause') {   // takes effect at once: the panel is open
      settings.set(key, v, silent);
      if (!v && menuHold) setPaused(false);
      else if (v && !game.paused) { setPaused(true); menuHold = true; }
    }
      else settings.set(key, v, silent);
      game.redraw = 3;
    },
    action(id) {
      if (id === 'pressureDown' || id === 'pressureUp') vehicle.setPressure(vehicle.pressure + (id === 'pressureDown' ? -2 : 2));
      else if (id === 'mpInvite') mp.invite().then(() => menu.isOpen && menu.refresh());
      else if (id === 'mpGoto') { if (mp.count) menu.close(); mp.gotoFriend(); }
      else if (id === 'mpLeave') mp.leave();
      else if (id === 'mpName') mp.rename();
      game.redraw = 3;
    },
    teleport,
    recover,
    // a car or map picked in the menu: saved, then the game starts again with it
    restartWith(key, v) {
      settings.set(key, v, { silent: true });
      // a map named by an invite link (multiplayer.js) gives way to the one picked
      const q = new URLSearchParams(location.search);
      if (key === 'map' && q.has('map')) { q.set('map', v); history.replaceState(null, '', `?${q}`); }
      location.reload();
    },
    onOpen(open) {
      input.uiHandler = open ? ev => menu.handle(ev) : null;
      if (open && started && settings.get('menuPause') && !game.paused) { setPaused(true); menuHold = true; }
      else if (!open && menuHold) setPaused(false);
      game.redraw = 3;
    },
  });
  game.menu = menu;
  colliderView.setEnabled(!!tuning.state.ui.overlay);
  colliderView.setSuspension(!!tuning.state.ui.suspView);
  game.setPaused = setPaused;
  hud.onMenu = () => menu.toggle();
  hud.onFullscreen = () => menu.runAction('fullscreen');
  hud.onResume = () => setPaused(false);
  hud.onPause = () => setPaused(true);
  // a click on the view resumes; a drag only looks around (the paused view keeps drawing while the camera moves)
  let press = null;
  canvas.addEventListener('pointerdown', e => { press = game.paused ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null; });
  canvas.addEventListener('pointermove', e => { if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) press = null; });
  canvas.addEventListener('pointerup', e => { if (press?.id === e.pointerId && game.paused) setPaused(false); press = null; });

  const autoPause = () => { if (started && settings.get('autoPause')) setPaused(true); };
  window.addEventListener('blur', autoPause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });

  // ---------------------------------------------------------------- input devices
  input.onDevice = dev => { hud.setDevice(dev); touch.setDevice(dev); menu.renderDevice(); };
  window.addEventListener('gamepadconnected', e => {
    say('pad', `Controller connected · ${capsHTML('menu', 'pad')} menu`, 'good', 3.5);
    console.info('gamepad', e.gamepad.id, e.gamepad.mapping || '(non-standard mapping)');
  });
  window.addEventListener('gamepaddisconnected', () => { say('pad', 'Controller disconnected', 'warn', 3.5); input.setDevice('kb'); });

  // ---------------------------------------------------------------- sound (needs a user gesture)
  let audioFailed = false, audioPending = null;
  function refreshSound() {
    hud.setSound(audioFailed ? 'error' : settings.get('muted') ? 'muted' : audio.ready && audio.state === 'running' ? 'on' : 'locked');
  }
  function unlockAudio() {
    if (audioFailed || audioPending || (audio.ready && audio.state === 'running')) return;
    audioPending = audio.start()
      .then(() => {
        if (!audio.hooked && audio.ctx) { audio.hooked = true; audio.ctx.addEventListener('statechange', refreshSound); }
      })
      .catch(e => { console.warn('audio', e); audioFailed = true; })
      .finally(() => { audioPending = null; refreshSound(); });
  }
  for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, unlockAudio, true);
  if (navigator.getAutoplayPolicy?.('audiocontext') === 'allowed' || navigator.userActivation?.hasBeenActive) unlockAudio();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    applyGraphics();
  });

  // ---------------------------------------------------------------- frame
  let acc = 0;
  // the day goes by (setting timeFlow): the sun moves every frame (env.flow), the saved hour follows every 2 s
  const DAY_MINUTES = { slow: 48, normal: 24, fast: 8 };
  let flowSave = 0;
  function flowTime(dt) {
    const minutes = DAY_MINUTES[settings.get('timeFlow')];
    if (!minutes || env.anim) return;
    env.flow(dt * 24 / (minutes * 60));
    if ((flowSave += dt) < 2) return;
    flowSave = 0;
    settings.set('time', Math.round(env.hour * 1e4) / 1e4, { silent: true, flow: true });
  }

  let lookUntil = 0;
  const dustSun = [1, 1, 1], dustAmb = [0, 0, 0];
  function tick(dt, render = true) {
    const T = game.timings || (game.timings = {});
    let tm = performance.now();
    const mark = key => { const n = performance.now(); T[key] = (T[key] || 0) * 0.9 + (n - tm) * 0.1; tm = n; };
    touch.update(dt, vehicle, view);
    input.update(dt);
    const gunnerView = rig.mode === 'gunner' && !!vehicle.turret;
    input.gunner = gunnerView;
    input.turret = !!vehicle.turret;
    const raw = game.autopilot ? game.autopilot(vehicle, dt) : input.raw;
    if (game.paused && (raw.throttle > 0.15 || raw.brake > 0.15 || Math.abs(raw.steer) > 0.15)) setPaused(false);   // driving resumes
    const paused = game.paused;
    const now = performance.now() / 1000;
    // in the sight the mouse turns the turret (px -> rad by the field of view)
    if (gunnerView && !paused) {
      const k = (rig.gunnerFov * Math.PI / 180) / window.innerHeight;
      vehicle.turret.aim(input.mouse.dx * k, -input.mouse.dy * k, 0, 0, 0);
    }

    if (!paused) {
      flowTime(dt);
      acc += dt;
      let steps = 0;
      while (acc >= H && steps < MAX_STEPS) {
        prevPos.copy(curPos); prevQ.copy(curQ);
        mp.stepBodies(now - (acc - H), H);
        if (gunnery) {
          vehicle.turret.aim(0, 0, raw.aimX || 0, raw.aimY || 0, H);
          gunnery.step(H, !!raw.fire);
        }
        vehicle.step(H, raw);
        world.step();
        const t = vehicle.body.translation(), q = vehicle.body.rotation();
        curPos.set(t.x, t.y, t.z); curQ.set(q.x, q.y, q.z, q.w);
        trees.updatePhysics(t.x, t.z);
        props.stream.update(t.x, t.z);
        tracks.stamp(vehicle, H);
        acc -= H;
        steps++;
      }
      if (steps === MAX_STEPS) acc = 0;
      game.stepsPerFrame = steps;
      if (curPos.y < fallY) { teleport(0); say('place', 'Fell out of the world: back at the start', 'warn'); }
      streamer?.update(vehicle.pos.x, vehicle.pos.z);
      discover(dt);
    }
    mark('physics');
    mp.update(paused ? 0 : dt, now - acc, { night: env.night, darkness: env.darkness, shadows: true });
    // paused: render only on change, or while the camera moves and settles back (cameraRig: idle after 1.6 s)
    const m = input.mouse;
    if (m.down || m.dx || m.dy || m.wheel) lookUntil = performance.now() + 5000;
    const draw = !paused || game.redraw > 0 || env.active || performance.now() < lookUntil;
    if (game.redraw > 0) game.redraw--;
    if (draw) {
      const alpha = acc / H;
      rPos.lerpVectors(prevPos, curPos, alpha);
      rQ.slerpQuaternions(prevQ, curQ, alpha);
      view.update(rPos, rQ, paused ? 0 : dt, { night: env.night, darkness: env.darkness, shadows: true, inside: rig.mode === 'cockpit' });
      colliderView.update();
      rig.update(dt, input, rPos, rQ, vehicle, model);
      pipeline.params.dofFocus = camera.position.distanceTo(rPos);   // the miniature depth of field focuses on the truck
      // under a lake's or stream's surface (the cockpit and wheel cameras, when the truck wades deep)
      const wl = terrain.waterLevelAt(camera.position.x, camera.position.z);
      pipeline.params.underwater = wl > -1e8 ? Math.min(1, Math.max(0, (wl - camera.position.y) / 0.1)) : 0;
      water.setUnder(pipeline.params.underwater > 0);
      mp.updateTags(camera);
      env.update(dt, rPos, camera);
      pipeline.gi.focus = rPos;
      const pushers = vehicle.wheels.map(w => ({ x: w.P.x, y: w.P.y, z: w.P.z, r: w.contact ? 0.85 : 0 }));
      pushers.push({ x: rPos.x, y: rPos.y, z: rPos.z, r: 1.7 });
      grass.setPushers(pushers);
      scenery.update(dt, camera, rPos);
    }
    mark('view');
    if (!paused) grime.update(dt, vehicle, dust.waterAt, weather.rain, weather.wet);
    if (!paused && dust.enabled) {
      dust.spawnFromVehicle(vehicle, dt);
      // the light on the dust: the place's sky light and, where the sun reaches a puff, the sun (a cloud of dust
      // takes the sun whatever its height: the beam, not the light on level ground); at night never under what the
      // lamps would show of it
      // (the traced light at the truck, read on the GPU, or the estimate)
      airLight(rPos.x, rPos.z, 0, dustAmb);
      const beam = env.sun.intensity * cloudShadowAt(rPos.x, rPos.y, rPos.z) * env.sunVis * 0.2, floor = 0.04 * env.darkness, sc = env.sun.color;
      dustSun[0] = sc.r * beam; dustSun[1] = sc.g * beam; dustSun[2] = sc.b * beam;
      for (let i = 0; i < 3; i++) dustAmb[i] = Math.max(dustAmb[i], floor);
      dust.setLight(dustSun, dustAmb, env.lightDir, env.sun, model.root, carBox.c, carBox.half, pipeline.gi.enabled ? giWorld.hereRT.texture : null, floor);
      dust.update(dt);
    }
    if (gunnery && draw) gunnery.update(paused ? 0 : dt, camera, 1 - 0.85 * env.darkness, env.darkness);
    audio.listener = camera.position;
    mark('dust');
    audio.update(dt, vehicle, { cockpit: rig.mode === 'cockpit', rain: weather.rain, amb: { dark: env.darkness, hour: env.hour, rain: weather.rain } });
    mark('audio');
    hud.update(dt, vehicle, view, {
      cam: rig.mode, paused, raw,
      gun: gunnery ? { gunnery, sight: gunnerView, fov: rig.gunnerFov, locked: !!document.pointerLockElement } : null,
      mp: mp.room ? { n: mp.count, solid: !!settings.get('solidTrucks') } : null,
      telemetry: () => `steps/frame ${game.stepsPerFrame}  cam ${rig.mode}  time ${env.hourText}\npos ${(vehicle.pos.x + ORIGIN.x).toFixed(1)} ${vehicle.pos.y.toFixed(1)} ${(vehicle.pos.z + ORIGIN.z).toFixed(1)}${streamer ? `  windows ${streamer.windows}${streamer.busy ? ' …' : ''}` : ''}`,
    });
    tuning.update(dt, vehicle, raw);
    menu.update(dt);
    mark('hud');
    if (draw && render) {
      carEnv.update(`${Math.round(env.hour * 50)}|${weather.s.toFixed(2)}|${view.lights.head}|${view.lights.aux}`);   // (the light, in steps of 1.2 game minutes)
      pipeline.render(paused ? 1 / 60 : dt);
    }
    mark('render');
    gfx.updateDynamicResolution(dt, paused);
    input.endFrame();
  }
  game.tick = tick;
  // tools (gfxbench, gfxprofile) drive the frames themselves: holdLoop stops the rAF loop, and frame() is one
  // whole frame with the renderer's counters (draw calls, triangles) summed over all its passes
  game.holdLoop = false;
  game.frame = (dt = 1 / 60) => {
    const info = renderer.info, ar = info.autoReset;
    info.autoReset = false; info.reset();
    tick(dt);
    info.autoReset = ar;
  };

  settings.applyAll({ startup: true });
  refreshSound();

  // compile for the HDR target: the program variant depends on the output colour space
  const compileScene = () => {
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(pipeline.hdr);
    const p = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(prev);
    return p;
  };
  setLoading('Compiling shaders…', 0.86); await frame();
  // Warm-up behind the loading screen. Lamps change the lights hash (shadow-casting head spot), so
  // first a frame with every lamp on (compile + a real draw that builds the pipeline states and lamp
  // shadow map; without it switching lamps on at night stalled ~200 ms), then the real state. The tick
  // without drawing comes first so the compile sees the lights as they are.
  try {
    const ls = view.lights, head = ls.head, aux = ls.aux;
    ls.head = 1; ls.aux = model.lights.aux.length > 0;
    tick(1 / 60, false);
    view.update(rPos, rQ, 0, { night: true, shadows: true });
    // what only shows at some hours or in some weather (rain, fireflies, ...) compiles now too, not when it first
    // appears (compile skips hidden objects); their update() sets the visibility again on the next tick
    const shown = [];
    for (const g of [weather.group, life.group]) g.traverse(o => { shown.push([o, o.visible]); o.visible = true; });
    await Promise.race([compileScene(), new Promise(r => setTimeout(r, 6000))]);
    for (const [o, v] of shown) o.visible = v;
    // a real draw of everything with the lamps on, at the high beam's reach, frustum culling off: the GPU builds
    // its pipeline state for a material the first time it draws it into a target, so a lamp switched on where the
    // first view had not looked (another wood, the quarry) stalled 130-220 ms (M1 Pro). The beam cookies upload
    // now too. The eye-adaptation pass only runs at dusk and night: it compiles in the same frame
    ls.head = 2;
    tick(1 / 60, false);
    view.update(rPos, rQ, 0, { night: true, shadows: true });
    for (const c of Object.values(model.lights.cookies)) renderer.initTexture(c);
    const culled = [];
    scene.traverse(o => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
    const pp = pipeline.params, ae = pp.autoExposure, au = pp.auto;
    pp.autoExposure = true; pp.auto = 0.5;
    pipeline.render(1 / 60);
    pp.autoExposure = ae; pp.auto = au;
    for (const o of culled) o.frustumCulled = true;
    pipeline.resetExposure = true;
    ls.head = head; ls.aux = aux;
    tick(1 / 60, false);
    await Promise.race([compileScene(), new Promise(r => setTimeout(r, 6000))]);
  } catch (e) { console.warn('shader warm-up', e); }
  tick(1 / 60);

  setLoading('Ready', 1); await frame();
  hideLoading();
  started = true;

  // invite link: join the room and drive next to the first friend heard
  const inviteRoom = roomFromURL();
  if (inviteRoom) mp.join(inviteRoom, { follow: true }).then(() => say('mp', 'Joining your friends…', 'good', 4), e => { console.warn(e); say('mp', 'Could not join the room', 'warn'); });

  say('welcome', `${escapeHTML(carDef(car).label)} · ${d.gearboxSetting === 'auto' ? (vehicle.P.manualOnly ? 'auto-shift' : 'automatic') : 'manual'} · ${input.device === 'touch' ? 'Menu at the top left' : `${k('menu')} menu · ${k('controls')} controls`}`, '', 5);

  let last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) dt = 0.1;
    if (dt <= 0 || game.holdLoop) return;
    gfx.updateAutoQuality(dt);
    tick(dt);
  }
  requestAnimationFrame(loop);
}

main().catch(showError);
