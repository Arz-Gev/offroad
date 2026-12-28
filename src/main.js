import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { installShaderPatches, ATMO } from './render/shaderPatches.js';
import { RenderPipeline } from './render/pipeline.js';

import { MAPS, mapById } from './world/maps/index.js';
import { ORIGIN, setOrigin } from './world/origin.js';
import { buildTerrainView, draftGround } from './world/terrainView.js';
import { bakeGroundLayers } from './world/textures.js';
import { loadGroundPhotos } from './world/textures.js';
import { buildGrass, loadSward } from './world/grass.js';
import { buildTrees, makeTreeModels } from './world/trees.js';
import { loadFoliagePhoto } from './world/foliage.js';
import { loadBarkPhotos, makeBarkMaps } from './world/bark.js';
import { loadTreeScans } from './world/treeScan.js';
import { buildWater } from './world/water.js';
import { buildUndergrowth } from './world/undergrowth.js';
import { buildDebris } from './world/debris.js';
import { buildLife } from './world/life.js';
import { Weather, LEVELS } from './world/weather.js';
import { makeRockMaterial, makeEarthMaterial } from './world/materials.js';
import { buildProps } from './world/props.js';
import { Environment, QUICK_HOURS, QUICK_ORDER, PROBE } from './world/environment.js';
import { applySetup, rideRaise, useCar } from './vehicle/tuning.js';
import { CarPark, boxOf } from './carpark.js';
import { MAP_SIZE } from './world/terrain.js';
import { ColliderView } from './vehicle/colliderView.js';
import { TuningPanel, savedSetup } from './tuningPanel.js';
import { Vehicle, GROUP_GROUND } from './vehicle/Vehicle.js';
import { buildCarModel } from './vehicle/model/index.js';
import { batchByMaterial } from './vehicle/model/batched.js';
import { makeCarParams } from './vehicle/carParams.js';
import { carDef, getCar } from './cars/index.js';
import { VehicleView } from './vehicle/vehicleView.js';
import { missingControls } from './vehicle/controls.js';
import { CameraRig, CAM_NAMES, camModesFor } from './cameraRig.js';
import { Turret } from './vehicle/turret.js';
import { Gunnery, muzzleLights } from './weapons.js';
import { Input, setCarControls, hasControl, capsHTML } from './input.js';
import { DriveMemory } from './driveMemory.js';
import { TouchControls } from './touch.js';
import { HUD, fmtPressure, escapeHTML } from './hud.js';
import { loadLog, setLoading, setProgress, frame, hideLoading, showError } from './loading.js';
import { createGraphics, startQuality, GFX_KEYS } from './graphics.js';
import { SPRAY, SHADOWS } from './render/quality.js';
import { ORDER } from './render/order.js';
import { GI, airLight, giSticky } from './render/gi.js';
import { Movers } from './world/movers.js';
import { Brush } from './world/brush.js';
import { Wipers } from './vehicle/wipers.js';
import { Uploader } from './render/uploader.js';
import { Warmup, BLANK, draft } from './render/warmup.js';
import { LampSet, everyLamp } from './vehicle/model/lampSet.js';
import { SKYLINE, initSkyline } from './render/skyline.js';
import { WorldGI } from './render/giWorld.js';
import { ScreenGI } from './render/giScreen.js';
import { CarEnv } from './render/carEnv.js';
import { Mirrors } from './render/mirrors.js';
import { Muck } from './vehicle/muck.js';
import { MuckMap } from './render/muckMap.js';
import { cloudShadowAt } from './world/clouds.js';
import { createPlacement } from './placement.js';
import { Menu } from './menu.js';
import { ViewCull } from './world/viewCull.js';
import { Settings } from './settings.js';
import { GameAudio } from './audio/audio.js';
import { Soil } from './world/soil.js';
import { HARD } from './vehicle/tire.js';
import { Particles, TINT } from './particles.js';
import { Spray } from './spray.js';
import { Plume } from './plume.js';
import { Spill } from './render/spill.js';
import { Splash } from './splash.js';
import { SoilMap } from './render/soilMap.js';
import { setWheelShade } from './render/wheelShade.js';
import { Bend } from './world/bend.js';
import { leanUniforms } from './render/leanUniforms.js';
import { Wake } from './world/wake.js';
import { Bits } from './bits.js';
import { Wreck } from './wreck.js';
import { Multiplayer, roomFromURL, mapFromURL } from './multiplayer.js';
import { Traffic } from './traffic/index.js';
import './ui.css';

installShaderPatches();

const H = 1 / 240;
const MAX_STEPS = 16;

async function main() {
  setLoading('Starting physics…', 0.08); await frame();
  const settings = new Settings();
  let car = settings.get('car');
  useCar(car);
  const building = buildCarModel(car);
  building.catch(() => {});
  const map = mapById(MAPS.some(m => m.id === mapFromURL()) ? mapFromURL() : settings.get('map'));
  const hooks = {};
  const land = map.open({ hooks, base: new URL(import.meta.env.BASE_URL, location.href).href });
  land.catch(() => {});
  const groundPhotos = loadGroundPhotos(import.meta.env.BASE_URL);
  const leafPhoto = loadFoliagePhoto(import.meta.env.BASE_URL);
  const barkPhotos = loadBarkPhotos(import.meta.env.BASE_URL), treeScans = loadTreeScans(import.meta.env.BASE_URL), sward = loadSward(import.meta.env.BASE_URL);
  await RAPIER.init();

  const canvas = document.getElementById('c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  renderer.capabilities.maxTextures = renderer.getContext().getParameter(renderer.getContext().MAX_COMBINED_TEXTURE_IMAGE_UNITS);
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.extensions.has('WEBGL_multi_draw');
  leanUniforms(renderer);
  initSkyline(renderer);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 9000);
  const pipeline = new RenderPipeline(renderer, scene, camera);

  const env = new Environment(renderer, scene, pipeline);
  const firstLook = startQuality(renderer, settings), muzzles = muzzleLights(), lampSet = new LampSet(scene);
  scene.add(...muzzles, muzzles[0].target);
  env.sun.castShadow = !!SHADOWS[firstLook.shadows];
  const dropDrafts = draft({ renderer, scene, camera, target: pipeline.hdr, probe: PROBE }, draftGround(firstLook, map.overlay), env.nightAt(settings.get('time')) ? everyLamp() : []);
  setLoading('Growing the forest…', 0.2); await frame();
  const bark = makeBarkMaps(await barkPhotos);
  const treeModels = makeTreeModels(renderer, await leafPhoto, bark, await treeScans);
  const layers = bakeGroundLayers(renderer, 1024, 8, await groundPhotos);

  setLoading('Generating terrain…', 0.35); await frame();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = H;
  const { terrain, win: win0, spawn: spawnW, streamer, snow, edge, fallY, haze, region } = await land;
  ATMO.atmoVista.z = edge; ATMO.atmoVista.y = haze || ATMO.atmoVista.y;
  if (win0.times) console.info('first window', win0.times);
  setOrigin(win0.ox, win0.oz);
  terrain.createCollider(RAPIER, world, GROUP_GROUND);
  const SPAWN = { x: spawnW.x - ORIGIN.x, z: spawnW.z - ORIGIN.z, yaw: spawnW.yaw };
  const scenery = { parts: [], configure(q) { for (const p of this.parts) p.configure?.(q); }, update(dt, cam, focus) { for (const p of this.parts) p.update?.(dt, cam, focus); } };
  setLoading('Painting the ground…', 0.5); await frame();
  const terrainView = buildTerrainView(terrain, renderer, win0, { noise: env.sky.noise, layers, snow });
  scene.add(terrainView.mesh);
  const cull = new ViewCull(terrain, terrainView);
  scenery.parts.push(terrainView, cull);
  const grass = buildGrass(terrainView, cull, await sward);
  scene.add(grass.group);
  scenery.parts.push(grass);
  const water = buildWater(terrain, terrainView, renderer);
  scene.add(water.group);
  scenery.parts.push(water);

  setLoading('Placing rocks and trees…', 0.58); await frame();
  const colliderSurface = new Map();
  const movers = new Movers({ RAPIER, world, surfaces: colliderSurface });
  const props = buildProps(RAPIER, world, terrain, colliderSurface, makeRockMaterial(terrainView.layers, { noise: terrainView.uniforms.tNoise, wet: terrainView.uniforms.uWet }), win0, bark, movers);
  scene.add(props.group);
  scenery.parts.push(props);
  const extras = map.extras?.({ RAPIER, world, terrain, movers, colliderSurface, bark, renderer, region, wet: terrainView.uniforms.uWet, env, layers, snow });
  if (extras) scene.add(extras.group || extras);
  if (extras?.update) scenery.parts.push(extras);
  const solid = (x, z) => { props.stream.update(x, z); extras?.stream?.update(x, z); };
  const trees = buildTrees(RAPIER, world, colliderSurface, cull, grass.shared.uWind, win0, treeModels, makeEarthMaterial(terrainView.layers, terrainView.uniforms.uWet), movers);
  const giWorld = new WorldGI(renderer);
  giWorld.setWindow(terrain, win0.trees, trees.kinds);
  env.fog.setGI(giWorld.uniforms);
  pipeline.gi = { world: giWorld, screen: new ScreenGI(renderer, giWorld), env, focus: null, supported: SKYLINE.canFilter, enabled: false };
  scene.add(trees.group);
  scenery.parts.push(trees);
  const undergrowth = buildUndergrowth(terrain, terrainView, cull, trees.atlas, grass.shared.uWind);
  scene.add(undergrowth.group);
  scenery.parts.push(undergrowth);
  const debris = buildDebris(terrain, terrainView, cull);
  scene.add(debris.group);
  scenery.parts.push(debris);
  const life = buildLife(terrainView, env, import.meta.env.BASE_URL);
  scene.add(life.group);
  scenery.parts.push(life);
  const weather = new Weather({ env, terrainView, water });
  scene.add(weather.group);
  scenery.parts.push(weather);
  trees.updatePhysics(SPAWN.x, SPAWN.z);
  solid(SPAWN.x, SPAWN.z);

  const tuningApi = {};
  const tuning = new TuningPanel(tuningApi);
  const P = applySetup(makeCarParams(), tuning.setup);
  const surfaceAt = (col, p) => (col && colliderSurface.get(col.handle)) || terrain.surfaceAt(p.x, p.z);
  const spawnY = terrain.heightAt(SPAWN.x, SPAWN.z) + 0.12 + rideRaise(P);
  const soil = new Soil({ cap: 2560 }), soilMap = new SoilMap(renderer, soil);
  soil.ox = ORIGIN.x; soil.oz = ORIGIN.z;
  soil.heightAt = (x, z) => terrain.heightAt(x, z);
  soil.kindAt = (x, z) => terrain.surfaceAt(x, z)?.soil?.id ?? HARD;
  soil.land = { soft: (x, z) => terrain.wetland.soft(x, z), kind: (x, z) => terrain.wetland.kind(x, z), pool: (x, z, wet) => terrain.wetland.pool(x, z, wet) };
  const waterAt = (x, z) => Math.max(terrain.waterLevelAt(x, z), soil.floodAt(x, z));
  terrainView.setSoil(soil);
  const bend = new Bend((x, z) => terrain.surfaceHeight(x, z));
  const ground = { soil, surfaceMix: (x, z, list, share) => terrain.surfaceMix(x, z, list, share), surfaceAt, water: { level: waterAt, flow: (x, z, out) => terrain.waterFlowAt(x, z, out) } };
  let vehicle = new Vehicle(RAPIER, world, P, { ...ground, position: { x: SPAWN.x, y: spawnY, z: SPAWN.z }, yaw: SPAWN.yaw });
  vehicle.pressures = [tuning.setup.tyres.pressF, tuning.setup.tyres.pressR];
  const memory = new DriveMemory();
  memory.recall(vehicle);
  vehicle.stops.refresh()?.fill();
  world.step();
  setLoading('Building the truck…', 0.68); await frame();
  let model = await building;
  scene.add(model.root);
  let carBox = boxOf(model.root);
  const giCar = (m, b, v) => ({ root: m.root, c: b.c, half: b.half, clear: 1.3 * v.P.tire.radius });
  pipeline.gi.screen.setCars([giCar(model, carBox, vehicle)]);
  pipeline.taa.setCar(model.root);
  env.sun.shadow.setCar?.(model.root, camera, carBox);
  giSticky(model.root, model.own = { value: 1 });
  model.batch = batchByMaterial(model.root);
  model.flex?.ease(model.batch.fused);
  if (P.turret && model.turret) vehicle.turret = new Turret(P.turret);
  let view = new VehicleView(model, vehicle);
  const carEnv = pipeline.carEnv = new CarEnv(renderer, scene);
  carEnv.setCar(model.root, carBox.c); carEnv.also(model.root);
  if (model.mirrors?.length) carEnv.setMirrors(new Mirrors(model.mirrors, model.own));
  carEnv.sunDisc = env.sky.uniforms.uSunDisc; carEnv.deep = env.sky.uniforms.uDeep; carEnv.sun = env.sun;
  env.fog.setLamp(model.lights.head);
  const colliderView = new ColliderView(scene, model, vehicle);
  let d = vehicle.drivetrain;


  setCarControls(missingControls(vehicle, model));

  const rig = new CameraRig(camera, terrain);
  if (model.chaseDist) rig.dist = model.chaseDist;
  const input = new Input(canvas);
  const hud = new HUD();
  const say = (key, html, kind = '', t) => hud.toast(html, { kind, t, key: key || html });
  const touch = new TouchControls({ input, canvas, hud, action: (id, by) => input.act(id, 'touch', by) });
  hud.setDevice(input.device);
  const audio = new GameAudio();
  const dust = new Particles(scene, { base: import.meta.env.BASE_URL, heightAt: (x, z) => terrain.heightAt(x, z), waterAt });
  dust.wind = grass.shared.uWind.value;
  const muckMap = new MuckMap(renderer);
  let muck = new Muck(vehicle, model, muckMap);
  scenery.parts.push({ configure: q => muckMap.setFine(q.dirt === 'low' ? 2 : 1) });
  const bits = new Bits(scene, { heightAt: (x, z) => terrain.heightAt(x, z) + soil.at(x, z), waterAt });
  bits.wind = grass.shared.uWind.value;
  dust.bits = bits;
  const spill = new Spill({ renderer, camera, scene, light: dust.mat.uniforms, giOn: () => !!pipeline.gi.enabled });
  const spray = new Spray(scene, { look: spill, light: dust.mat.uniforms, wind: grass.shared.uWind.value, ground: (x, z) => terrain.heightAt(x, z) + soil.at(x, z), waterAt });
  const plume = new Plume(scene, { light: dust.mat.uniforms, wind: grass.shared.uWind.value, renderer, ground: terrainView.uniforms, waterAt, gi: giWorld, look: spill, soilMap });
  spill.use(plume); pipeline.useSpill(spill);
  const splash = new Splash({ spray, plume, dust, bits, soil, movers, waterAt });
  scenery.parts.push({ configure: q => { const k = SPRAY[q.spray] ?? 1; spray.setAmount(k); plume.setAmount(k); spill.setLevel(k); } });
  Object.assign(trees.timber, { soil, bits, bend, heightAt: (x, z) => terrain.heightAt(x, z) });
  Object.assign(movers, { soil, heightAt: (x, z) => terrain.heightAt(x, z) });
  vehicle.crush.onStill = (c, fx, fy, fz, P) => movers.strike(c.handle, fx, fy, fz, P) || trees.timber.strike(c, fx, fy, fz, P);
  let wipers = new Wipers(model);
  const brush = new Brush({ vehicle, undergrowth, trees, bits, heightAt: (x, z) => terrain.surfaceHeight(x, z) });
  let wreck = new Wreck({ vehicle, dust, splash, bits, paint: carDef(car).look.flake || model.mats.paint.color.toArray(), say: (key, html, kind) => say(key, html, kind) });
  carEnv.hide = [grass.group, undergrowth.group, debris.group, life.group, weather.group, dust.mesh, spray.mesh, plume.mesh, spill.mesh, bits.mesh, bits.sparks];
  carEnv.onFace = (cam, lod) => { trees.asPictures(true); terrainView.captureLod(lod); terrainView.update(0, cam); };
  carEnv.onDone = () => { trees.asPictures(false); terrainView.captureLod(1); terrainView.update(0, camera); };
  weather.dust = dust;
  weather.scene = { renderer, light: dust.mat.uniforms, eye: spray.eye, waterAt, root: () => model.root, vehicle: () => vehicle, crowns: () => giWorld.canopyTex };
  pipeline.over = weather.lightning.over;
  weather.leaves = grass.shared.uWind.value; grass.gale = dt => dt * (0.8 + 0.2 * weather.wind);
  weather.lightning.ground = (x, z) => Math.max(terrain.heightAt(x, z), 0);
  let guns = null;
  const needGuns = (vehicle, model) => { if (guns) return; guns = game.guns = new Gunnery({ RAPIER, world, scene, vehicle, model, terrain, soil, surfaceAt, audio, dust, spray, plume, cars: () => park.targets(), lights: muzzles }); guns.setViewport(pipeline.height || 720); };
  let camModes = camModesFor(model);
  const freeMouse = () => { if (document.pointerLockElement) document.exitPointerLock?.(); };
  input.sightLock = () => { try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch {} };
  const wake = splash.wake = new Wake(renderer, import.meta.env.BASE_URL);
  wake.land = soilMap; plume.wake = wake;


  const prevPos = new THREE.Vector3().copy(vehicle.pos), curPos = new THREE.Vector3().copy(vehicle.pos);
  const prevQ = new THREE.Quaternion().copy(vehicle.quat), curQ = new THREE.Quaternion().copy(vehicle.quat);
  const rPos = new THREE.Vector3(), rQ = new THREE.Quaternion();

  const afterPlace = () => {
    prevPos.copy(vehicle.pos); curPos.copy(vehicle.pos); prevQ.copy(vehicle.quat); curQ.copy(vehicle.quat);
    rig.first = true;
    pipeline.resetExposure = true;
    pipeline.gi.screen.cut = true;
    carEnv.cut();
    game.traffic?.placed();
    game.redraw = 3;
  };
  const { teleports, nearestLocation, placeVehicle, placeWorld, teleportTo, visit, discover, recover: recoverVehicle, standAt, blocked, drive: placeCar } = createPlacement({
    RAPIER, world, terrain, vehicle, trees, props: { stream: { update: solid } }, streamer, map, spawn: spawnW, onPlaced: afterPlace, cars: () => game.park?.all || [], say: (key, html, kind, t) => hud.toast(html, { kind, t, key }) });
  const recover = () => { recoverVehicle(); pipeline.lens.clear(); say('place', vehicle.hurt ? `Recovered · hold ${k('recover')} to repair` : 'Recovered', 'good'); };
  const repair = () => { vehicle.repair(); muck.clean(); game.redraw = 3; if (vehicle.crush.lattice) say('place', 'Repaired', 'good'); };

  const game = { wipers, brush, movers, map, region, hooks, carEnv, muck, muckMap, scenery, grass, trees, water, undergrowth, life, weather, props, terrainView, streamer, ORIGIN, placeWorld, visit, debris, pipeline, bloom: pipeline.params, soil, soilMap, bend, dust, spray, plume, spill, splash, bits, wreck, RAPIER, world, terrain, vehicle, model, view, rig, env, input, hud, audio, settings, renderer, scene, camera, placeVehicle, teleports, tuning, colliderView, touch, paused: false, redraw: 0, stepsPerFrame: 0, autopilot: null, loadLog, THREE, gi: GI, skyline: SKYLINE };
  window.game = game;
  if (vehicle.turret) needGuns(vehicle, model);

  const mp = new Multiplayer({
    map: map.id,
    RAPIER, world, scene, renderer, vehicle, view, settings,
    say: (key, html, kind) => hud.toast(html, { kind, key }),
    prepare: ready => warm.join(ready),
    placeNear: (x, z, yaw) => placeWorld(x, z, yaw),
    arm: needGuns,
    friendShots: (p, n) => guns?.friendShots(p, n),
    changed: () => { if (menu.isOpen) menu.refresh(); },
  });
  game.mp = mp;

  const park = game.park = new CarPark({
    RAPIER, world, scene, renderer, settings, carEnv, dust, splash, bits, standAt, blocked, opts: ground, say,
    key: id => k(id),
    waterAt: ground.water.level,
    onStill: vehicle.crush.onStill,
    recall: v => memory.recall(v),
    inside: p => Math.max(Math.abs(p.x), Math.abs(p.z)) < MAP_SIZE / 2 - 12 && p.y > fallY,
    params: id => {
      const now = getCar();
      if (id !== now) useCar(id);
      try { const setup = savedSetup(); return { P: applySetup(makeCarParams(id), setup), pressures: [setup.tyres.pressF, setup.tyres.pressR], setup: JSON.stringify(setup) }; } finally { if (id !== now) useCar(now); }
    },
    prepare: ready => warm.join(ready),
    muddy: (v, model) => new Muck(v, model, muckMap),
    unmuddy: model => muckMap.remove(model),
    sky: () => ({ waterAt: dust.waterAt, rain: weather.rain, wet: weather.wet, own: false }),
    guns: needGuns,
    changed: () => { game.redraw = 3; if (menu.isOpen) menu.refresh(); },
    sit(u, old) {
      const seat = pipeline.seated;
      old.wipers ||= wipers; old.mirrors ||= carEnv.mirrors;
      if (seat) { for (const o of old.model.glazing) o.renderOrder = ORDER.glass; old.model.batch.seat(false); }
      pipeline.seated = undefined;
      ({ v: vehicle, model, view, wreck, box: carBox } = u);
      d = vehicle.drivetrain; car = u.id;
      wipers = u.wipers ||= new Wipers(model);
      old.muck ||= muck; muck = u.muck;
      wreck.say = say; old.wreck.say = () => {};
      settings.set('car', car, { silent: true, live: true });
      useCar(car);
      old.setup = JSON.stringify(tuning.setup);
      tuningApi.vehicle = vehicle;
      tuning.follow();
      if (u.setup !== JSON.stringify(tuning.setup)) tuning.apply();
      pipeline.gi.screen.setCars([giCar(model, carBox, vehicle), ...(game.traffic?.floors || [])]);
      pipeline.taa.setCar(model.root);
      env.sun.shadow.setCar(model.root, camera, carBox);
      carEnv.setCar(model.root, carBox.c); carEnv.setMirrors(u.mirrors || null);
      env.fog.setLamp(model.lights.head);
      warm.lamps = lampSet.follow(model);
      old.view.lampGate = null; view.lampGate = want => warm.lampGate(!!want);
      if (vehicle.turret) guns.mount(vehicle, model);
      colliderView.follow(model, vehicle);
      placeCar(vehicle); brush.vehicle = vehicle;
      mp.changeCar(vehicle, view);
      setCarControls(missingControls(vehicle, model));
      touch.follow();
      for (const key of ['gearbox', 'autoClutch', 'arcadeAuto', 'handbrake', 'steerAssist', 'damage', 'stability', 'chains']) APPLY[key](settings.get(key), { silent: true }, key);
      camModes = camModesFor(model);
      rig.dist = model.chaseDist || 7.6;
      if (!camModes.includes(rig.mode)) settings.set('camera', 'chase', { silent: true });
      Object.assign(game, { vehicle, model, view, wipers, wreck, muck });
      ears.wipers = wipers; ears.wreck = heard[heard.length - 1] = wreck;
      hud.follow();
      menu.carChanged();
      afterPlace();
      input.reset();
      if (!d.running) d.startEngine();
      d.message = null;
      say('swap', `${escapeHTML(carDef(car).label)}${vehicle.turret ? ` · hold ${k('fire')} to fire, ${k('gunner')} for the sight` : ''}`, 'good', 4);
    },
  });

  const _shiftM = new THREE.Matrix4();
  const uploader = new Uploader(renderer);
  if (streamer) for (const o of [trees.group.children.find(m => m.isInstancedMesh), props.rockMeshes[0]]) if (o) uploader.send(o);
  const dropJob = hooks.drop = () => {
    const j = hooks.job;
    if (!j) return;
    hooks.job = null;
    if (j.collider) world.removeCollider(j.collider, false);
    const { hTex, nTex, splat, groundTex } = j.tv.next, { impMesh, impSeen, logMeshes = [] } = j.tr.next;
    for (const t of [hTex, nTex, splat, groundTex]) if (t) (t.userData.rt || t).dispose();
    for (const m of [impMesh, impSeen]) if (m) { m.geometry.dispose(); m.dispose(); }
    for (const m of logMeshes) m.dispose();
    for (const m of [...(j.pr.next.meshes || []), ...(j.wa.next.meshes || [])]) m.geometry.dispose();
  };
  hooks.prepare = (t, w) => {
    dropJob();
    const dx = w.ox - ORIGIN.x, dz = w.oz - ORIGIN.z;
    const job = hooks.job = { tv: terrainView.prepareWindow(t, w), tr: trees.prepareWindow(w), pr: props.prepareWindow(t, w), wa: water.prepareWindow(t, w), gr: grass.prepareWindow(w), gi: giWorld.prepareWindow(t, w.trees, trees.kinds), collider: null };
    return [...job.tv.steps, ...job.tr.steps, ...job.pr.steps, ...job.wa.steps, ...job.gr.steps, ...job.gi.steps, uploader.step(() => [job.tr.next.impMesh, job.tr.next.impSeen, ...props.firstSeen(job.pr.next, vehicle.pos.x - dx, vehicle.pos.z - dz), ...job.wa.next.meshes]), () => { job.collider = t.createCollider(RAPIER, world, GROUP_GROUND, dx, dz); }];
  };
  hooks.apply = (t, w, dx, dz) => {
    const job = hooks.job, T = [], t0 = performance.now(), lap = () => T.push(Math.round((performance.now() - t0) * 10) / 10);
    hooks.job = null;
    world.removeCollider(terrain.collider, false);
    job.collider.setTranslation({ x: 0, y: 0, z: 0 });
    lap();
    movers.settleAll();
    vehicle.shift(dx, dz); park.shift(dx, dz); traffic?.shift(dx, dz);
    for (const v of [prevPos, curPos, rPos]) { v.x -= dx; v.z -= dz; }
    rig.shift(dx, dz); pipeline.lens.shift(dx, dz); dust.shift(dx, dz); spray.shift(dx, dz); plume.shift(dx, dz); bits.shift(dx, dz); soil.shift(dx, dz); weather.shift(dx, dz); trees.timber.shift(dx, dz); brush.shift(); wake.shift(dx, dz); guns?.shift(dx, dz); mp.shift(dx, dz); debris.shift(dx, dz); undergrowth.shift(dx, dz); cull.invalidate();
    _shiftM.makeTranslation(dx, 0, dz);
    for (const p of [pipeline.clouds, pipeline.fog]) p?.prevViewProj?.multiply(_shiftM);
    pipeline.gi.screen.shift(_shiftM);
    pipeline.reflect.shift(_shiftM);
    pipeline.taa.shift(_shiftM);
    env.sun.shadow.shift?.(dx, dz);
    setOrigin(w.ox, w.oz);
    Object.assign(terrain, t); extras?.moved?.();
    terrain.collider = job.collider;
    lap();
    env.soften(); env.dirty = true;
    const trash = terrainView.applyWindow(job.tv.next); lap(); trash.push(...trees.applyWindow(job.tr.next)); lap(); trash.push(...props.applyWindow(job.pr.next)); lap(); trash.push(...water.applyWindow(job.wa.next));
    grass.applyWindow(job.gr.next); lap();
    giWorld.applyWindow(job.gi.next); lap();
    trees.updatePhysics(vehicle.pos.x, vehicle.pos.z);
    solid(vehicle.pos.x, vehicle.pos.z);
    lap();
    world.timestep = 1e-6; world.step(); world.timestep = H;
    vehicle.readBody();
    lap();
    hooks.lastApply = T;
    game.redraw = 3;
    return trash;
  };

  let started = false;
  const gfx = createGraphics({ renderer, pipeline, env, scenery, settings, dust, life, weather, game, say, started: () => started });
  const applyGraphics = gfx.apply;
  game.gfx = gfx;
  game.applyGraphics = applyGraphics;
  game.autoTune = gfx.tune;
  game.dynRes = gfx.dynRes; game.updateDynamicResolution = gfx.updateDynamicResolution;

  const k = id => capsHTML(id, input.device);
  const setHeadlights = (h, silent) => {
    view.lights.head = h;
    if (!silent) say('head', ['Headlights off', 'Low beam', 'High beam'][h]);
  };
  env.onNightChange = night => {
    if (night && view.lights.head === 0) setHeadlights(1, true);
    else if (!night && view.lights.head > 0) setHeadlights(0, true);
  };
  const WEATHER_NAMES = { fair: 'Fair weather', cloudy: 'Cloudy', drizzle: 'Drizzle', rain: 'Rain', downpour: 'Downpour', storm: 'Thunderstorm' };
  const TIME_NAMES = { day: 'Day', dusk: 'Dusk', night: 'Night' };
  const quickTime = h => QUICK_ORDER.find(q => Math.abs(QUICK_HOURS[q] - h) < 0.01);
  const MINI_LEVELS = { 1: [2, 4], 2: [3, 6], 3: [4.5, 9], 4: [6, 14] };
  const DOF_AMOUNT = { off: 0, soft: 0.26, strong: 0.9, miniature: 2.0 };
  const MOTION_BLUR = { off: 0, light: 0.4, strong: 0.8 };
  const applyMotionBlur = () => { pipeline.params.motionBlur = rig.mode === 'gunner' ? 0 : MOTION_BLUR[settings.get('motionBlur')] ?? 0; };
  const applyDof = () => { pipeline.params.dof = rig.mode === 'gunner' ? 0 : DOF_AMOUNT[settings.get('dof')] ?? 1; pipeline.params.dofMini = settings.get('dof') === 'miniature';
    if (pipeline.params.dofMini) { const L = MINI_LEVELS[settings.get('miniBlur')] ?? MINI_LEVELS[2]; pipeline.params.dof = rig.mode === 'gunner' ? 0 : L[0]; pipeline.params.dofMiniSlope = L[1]; } game.redraw = 3; };
  const APPLY = {
    car(v, o) { if (!o.silent && !o.live) location.reload(); },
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
      if (!o.silent) say('steerAssist', { strong: 'Steering assist: strong (it catches slides)', light: 'Steering assist: light (it only limits the lock)', off: 'Steering assist off: full lock at any speed' }[v]);
    },
    damage(v, o) {
      vehicle.setDamage(v); park.setDamage(v);
      if (!o.silent) say('damage', { full: 'Damage: full', body: 'Damage: looks only', off: 'Damage off' }[v]);
    },
    stability(v, o) {
      vehicle.esc = v;
      if (!o.silent) say('esc', v ? 'Stability control on' : 'Stability control off: slides are yours to catch');
    },
    chains(v, o) {
      vehicle.chains = v; mp.hello?.send(mp.helloData()); game.redraw = 3;
      if (!o.silent) say('chains', v ? 'Tyre chains on: more bite in mud, wet grass and dirt' : 'Tyre chains off');
    },
    fov(v) { rig.fov = v; game.redraw = 3; },
    camMotion(v) { rig.motion = v; },
    lens(v, o) { pipeline.lens.setAmount({ full: 1, light: 0.4, off: 0 }[v]); if (!o.silent) say('lens', { full: 'Splashes on the camera: full', light: 'Splashes on the camera: light', off: 'The camera stays clean' }[v]); },
    camera(v, o) {
      if (!camModes.includes(v)) v = 'chase';
      rig.setMode(v);
      pipeline.lens.clear();
      pipeline.resetExposure = true;
      if (pipeline.gi) pipeline.gi.screen.cut = true;
      applyDof(); applyMotionBlur();
      if (v !== 'gunner') freeMouse();
      if (!o.silent) say('camera', v === 'gunner' && input.device !== 'touch' && input.device !== 'pad' ? `${CAM_NAMES[v]} · click in it to aim with the mouse` : CAM_NAMES[v]);
    },
    time(v, o) {
      if (o.flow) return;
      env.setHour(v, { instant: !o.animate });
      if (o.startup) env.flush();
      if (!o.silent) say('time', TIME_NAMES[quickTime(v)] || env.hourText);
    },
    brightness(v) { pipeline.params.gamma = v * 0.75; game.redraw = 3; },
    miniBlur(v, o) { applyDof(); if (!o.silent) say('miniBlur', 'Miniature blur: ' + ['', 'light', 'medium', 'strong', 'extreme'][v]); },
    motionBlur(v, o) { applyMotionBlur(); if (!o.silent) say('motionBlur', { off: 'Motion blur off', light: 'Motion blur: light', strong: 'Motion blur: strong' }[v]); },
    dof(v, o) { applyDof(); if (!o.silent) say('dof', { off: 'Depth of field off', soft: 'Depth of field: soft', strong: 'Depth of field: strong', miniature: 'Depth of field: miniature (focus on the truck)' }[v]); },
    fog(v, o) { env.setFogAmount(v); game.redraw = 3; if (!o.silent) say('fog', { off: 'No fog', light: 'Light fog', normal: 'Fog: normal', thick: 'Thick fog' }[v]); },
    weather(v, o) { weather.pick(v, { now: !!o.startup }); if (!o.silent) say('weather', WEATHER_NAMES[v]); },
    weatherShifts(v) { weather.shifts = v; },
    muted(v, o) { audio.setMuted(v); refreshSound(); if (!o.silent) say('sound', v ? `Sound off · ${k('mute')} turns it on` : 'Sound on'); },
    volume(v) { audio.setVolume(v); },
    quality(v, o) {
      if (v === 'auto' && !o.startup && !o.reset) gfx.startAutoTune(true);
      applyGraphics();
    },
    ...Object.fromEntries(GFX_KEYS.map(key => [key, (v, o) => {
      if (o.sync || o.startup || o.reset) return;
      if (settings.get('quality') !== 'custom') settings.set('quality', 'custom', { silent: true }); else applyGraphics();
    }])),
    ...Object.fromEntries(['groundGrass', 'groundRoad', 'groundGravel', 'groundSoft', 'groundWander'].map(key => [key, () => terrainView.setGround({
      grass: settings.get('groundGrass'), road: settings.get('groundRoad'), gravel: settings.get('groundGravel'),
      soft: settings.get('groundSoft'), wander: settings.get('groundWander'),
    })])),
    ...Object.fromEntries(['rockJoints', 'rockCracks', 'rockBeds'].map(key => [key, () => terrainView.setRockLines({
      joints: settings.get('rockJoints'), cracks: settings.get('rockCracks'), beds: settings.get('rockBeds'),
    })])),
    traffic: v => traffic?.setAmount(v),
    solidTrucks: () => mp.setSolid(),
    dust: v => { dust.setEnabled(v); spray.setEnabled(v); plume.setEnabled(v); },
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
    repair,
    swap: () => park.next(),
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
    weather: () => settings.set('weather', next(Object.keys(LEVELS), weather.now), { force: true }),
    menu: () => menu.toggle(),
    locations: () => menu.toggle('map'),
    controls: () => menu.toggle('controls'),
    mute: () => toggle('muted'),
    suspension: () => toggle('suspension'),
    telemetry: () => toggle('telemetry'),
    tuning: () => menu.toggle('tuning'),
  };
  input.onAction = id => { if (ACTIONS[id] && hasControl(id)) ACTIONS[id](); };
  game.action = id => input.onAction(id);

  let menuHold = false;
  function setPaused(p) {
    menuHold = false;
    if (game.paused === p) return;
    game.paused = p;
    if (p) freeMouse();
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
    chart: map.chart?.({ region, placeWorld, vehicle: () => vehicle, heading: () => { const q = vehicle.body.rotation(); return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); }, say }),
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
        case 'map': return map.id;
        case 'weather': return weather.now;
        case 'weatherNow': return WEATHER_NAMES[weather.now];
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
        case 'parked': return park.units.length;
        case 'hasTraffic': return !!game.traffic;
        case 'parkNote': return park.coming ? 'On its way…' : park.names.join(' · ');
        case 'qualityNote': return gfx.qualityNote();
        case 'resolutionNote': return gfx.resolutionNote();
        default: return settings.get(key);
      }
    },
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
      else if (key === 'weather') { settings.set('weather', v, { ...silent, force: true }); }
      else if (key === 'timeQuick') settings.set('time', QUICK_HOURS[v], silent);
      else if (key === 'resetSettings') { settings.reset(); memory.forget(vehicle); applyGraphics(); }
    else if (key === 'menuPause') {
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
      else if (id.startsWith('park:')) park.add(id.slice(5));
      else if (id === 'swap') { if (park.units.length) menu.close(); park.next(); }
      else if (id === 'parkRepair') { park.repair(); game.redraw = 3; }
      else if (id === 'parkClear') park.clear();
      game.redraw = 3;
    },
    teleport,
    recover,
    repair,
    restartWith(key, v) {
      settings.set(key, v, { silent: true });
      const q = new URLSearchParams(location.search);
      if (key === 'map' && q.has('map')) { q.set('map', v); history.replaceState(null, '', `?${q}`); }
      location.reload();
    },
    onOpen(open) {
      input.uiHandler = open ? ev => menu.handle(ev) : null;
      if (open) freeMouse();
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
  let press = null;
  canvas.addEventListener('pointerdown', e => { press = game.paused ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null; });
  canvas.addEventListener('pointermove', e => { if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) press = null; });
  canvas.addEventListener('pointerup', e => { if (press?.id === e.pointerId && game.paused) setPaused(false); press = null; });

  const autoPause = () => { if (started && settings.get('autoPause')) setPaused(true); };
  window.addEventListener('blur', autoPause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });

  input.onDevice = dev => { hud.setDevice(dev); touch.setDevice(dev); menu.renderDevice(); };
  window.addEventListener('gamepadconnected', e => {
    say('pad', `Controller connected · ${capsHTML('menu', 'pad')} menu`, 'good', 3.5);
    console.info('gamepad', e.gamepad.id, e.gamepad.mapping || '(non-standard mapping)');
  });
  window.addEventListener('gamepaddisconnected', () => { say('pad', 'Controller disconnected', 'warn', 3.5); input.setDevice('kb'); });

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

  let acc = 0;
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

  let lookUntil = 0, settle = 0;
  const ears = { timber: trees.timber, movers, brush, dust, splash, lens: pipeline.lens, wipers, wreck, chains: () => game.model.chains?.slap ?? 0 }, heard = [trees.timber, movers, brush, pipeline.lens, wreck];
  const sky = { waterAt: dust.waterAt, splash, own: true };
  const dustSun = [1, 1, 1], dustAmb = [0, 0, 0], camRight = new THREE.Vector3();
  function tick(dt, render = true) {
    const T = game.timings || (game.timings = {});
    let tm = performance.now();
    const mark = key => { const n = performance.now(); T[key] = (T[key] || 0) * 0.9 + (n - tm) * 0.1; tm = n; };
    for (const s of heard) s.events.length = 0;
    dust.pings.length = splash.plunges.length = splash.plops.length = 0;
    touch.update(dt, vehicle, view);
    input.update(dt);
    const gunnerView = rig.mode === 'gunner' && !!vehicle.turret;
    input.gunner = gunnerView;
    input.turret = !!vehicle.turret;
    const raw = game.autopilot ? game.autopilot(vehicle, dt) : input.raw;
    if (game.paused && (raw.throttle > 0.15 || raw.brake > 0.15 || Math.abs(raw.steer) > 0.15)) setPaused(false);
    const paused = game.paused;
    memory.watch(paused ? 1 : dt, vehicle);
    const now = performance.now() / 1000;
    if (gunnerView && !paused) {
      const k = (rig.gunnerFov * Math.PI / 180) / Math.max(1, window.innerHeight);
      vehicle.turret.aim(input.mouse.dx * k, -input.mouse.dy * k, 0, 0, 0);
    }

    if (!paused) {
      flowTime(dt);
      acc += dt;
      let steps = 0;
      while (acc >= H && steps < MAX_STEPS) {
        prevPos.copy(curPos); prevQ.copy(curQ);
        mp.stepBodies(now - (acc - H), H);
        if (vehicle.turret) {
          vehicle.turret.aim(0, 0, raw.aimX || 0, raw.aimY || 0, H);
          guns.step(H, !!raw.fire);
        }
        guns?.fly(H);
        vehicle.step(H, raw);
        park.step(H);
        traffic?.step(H, park.all);
        brush.step();
        trees.timber.step(H);
        movers.step(H);
        world.step();
        vehicle.loose.track(); park.track(); traffic?.track();
        const t = vehicle.body.translation(), q = vehicle.body.rotation();
        curPos.set(t.x, t.y, t.z); curQ.set(q.x, q.y, q.z, q.w);
        trees.updatePhysics(t.x, t.z);
        solid(t.x, t.z);
        acc -= H;
        steps++;
      }
      if (steps === MAX_STEPS) acc = 0;
      game.stepsPerFrame = steps;
      if (curPos.y < fallY && !streamer?.travelling) { teleport(0); say('place', 'Fell out of the world: back at the start', 'warn'); }
      streamer?.update(vehicle.pos.x, vehicle.pos.z);
      discover(dt);
      traffic?.update(dt, { vehicle, box: carBox, park: park.units, peers: mp.peers.values(), camera, hour: env.hour, dark: env.darkness, wet: weather.wet, rain: weather.rain, earth: model.muck.uniforms.uEarth.value });
    }
    mark('physics');
    mp.update(paused ? 0 : dt, now - acc, { night: env.night, darkness: env.darkness, shadows: true });
    const m = input.mouse;
    if (m.down || m.dx || m.dy || m.wheel) lookUntil = performance.now() + 5000;
    if (game.redraw > 0) { game.redraw--; settle = pipeline.taa.enabled ? 40 : 8; }
    const draw = !paused || settle > 0 || env.active || performance.now() < lookUntil;
    if (settle > 0) settle--;
    env.sun.shadow.live = mp.count > 0 || park.awake || trees.timber.busy || movers.busy || !!traffic?.busy;
    if (draw) {
      const alpha = acc / H;
      rPos.lerpVectors(prevPos, curPos, alpha);
      rQ.slerpQuaternions(prevQ, curQ, alpha);
      view.update(rPos, rQ, paused ? 0 : dt, { night: env.night, darkness: env.darkness, shadows: true, inside: rig.mode === 'cockpit', alpha });
      lampSet.sync();
      setWheelShade(model, vehicle);
      colliderView.update();
      rig.update(dt, input, rPos, rQ, vehicle, model);
      camera.updateMatrixWorld();
      park.draw(paused ? 0 : dt, alpha, env, camera);
      traffic?.draw(paused ? 0 : dt, alpha, camera, pipeline.height || 720);
      trees.seeThrough(camera, rPos, rig.mode === 'chase' || rig.mode === 'orbit');
      pipeline.params.dofFocus = camera.position.distanceTo(rPos);
      const wl = terrain.waterLevelAt(camera.position.x, camera.position.z);
      pipeline.params.underwater = wl > -1e8 ? Math.min(1, Math.max(0, (wl - camera.position.y) / 0.1)) : 0;
      water.setUnder(pipeline.params.underwater > 0);
      mp.updateTags(camera);
      env.update(dt, rPos, camera);
      pipeline.gi.focus = rPos;
      soil.cx = rPos.x; soil.cz = rPos.z;
      soilMap.update(camera.position);
      if (!paused) soilMap.sway(bend.update(dt, vehicle));
      movers.update();
      scenery.update(dt, camera, rPos);
    }
    mark('view');
    vehicle.wet = trees.timber.wet = movers.wet = weather.wet;
    for (const c of weather.lightning.claps) if (!c.sheet) rig.trauma = Math.min(1, rig.trauma + 0.4 * Math.max(0, 1 - c.d / 900));
    vehicle.wind = weather.wind > 1.4 ? weather.air : null;
    if (!paused) {
      wake.update(dt, vehicle);
      spray.update(dt, camera, pipeline.height / 2); plume.update(dt, spray.eye, pipeline.height / 2);
      if (dust.enabled) dust.spawnFromVehicle(vehicle, dt);
      splash.rain = weather.rain;
      splash.update(vehicle, dt, dust.enabled);
      sky.rain = weather.rain; sky.wet = weather.wet; sky.wind = vehicle.wind; sky.wipers = wipers;
      muck.update(dt, sky);
      const clear = cloudShadowAt(rPos.x, rPos.y, rPos.z), beam = env.sun.intensity * clear * env.sunVis * 0.2, sc = env.sun.color;
      airLight(rPos.x, rPos.z, clear, dustAmb);
      dustSun[0] = sc.r * beam; dustSun[1] = sc.g * beam; dustSun[2] = sc.b * beam;
      dust.setLight(dustSun, dustAmb, env.lightDir, env.sun, model.root, carBox.c, carBox.half, pipeline.gi.enabled ? giWorld.hereRT.texture : null, 1.3 * vehicle.R, model.lights);
      wreck.update(dt); wreck.events.push(...park.events);
      brush.update(dt);
      for (const e of trees.timber.events) if (e.type === 'thud') {
        dust.fall(e.bx, e.bz, e.dx, e.dz, e.len, e.power, TINT.grass); splash.felled(e);
        rig.trauma = Math.min(1, rig.trauma + 0.95 * Math.sqrt(e.power) * Math.max(0, 1 - camera.position.distanceTo(e) / 40));
      }
      if (brush.bump) rig.trauma = Math.min(1, rig.trauma + 0.06 * brush.bump * Math.min(1, Math.abs(vehicle.speed) / 10));
      if (dust.enabled) dust.update(dt, camera);
      bits.update(dt);
      wipers.update(dt, weather.rain, d.running);
      const seat = rig.mode === 'cockpit', shield = seat && model.screen && !vehicle.loose.out('Windscreen') ? model.screen : null;
      pipeline.lens.behind(shield, model.root);
      if (pipeline.seated !== seat) { pipeline.seated = seat; for (const o of model.glazing) o.renderOrder = seat ? ORDER.pane : ORDER.glass; model.batch.seat(seat); }
      for (let i = 1; i < splash.plunges.length; i += 2) wipers.splash(0.4 + splash.plunges[i]);
      if (pipeline.lens.wet) wipers.splash(pipeline.lens.wet);
      pipeline.lens.update(dt, { camera, vehicle, wipers, spray, splash, dust, bits, outside: !shield && rig.mode !== 'gunner', under: pipeline.params.underwater, rain: weather.rain, sun: dustSun, amb: dustAmb, sunDir: env.lightDir });
      if (pipeline.lens.hit) rig.trauma = Math.min(1, rig.trauma + 0.2 + 0.45 * pipeline.lens.hit);
      spray.flush(); plume.flush(); spill.want(dust.enabled && (plume.busy || spray.high > 0));
    }
    if (guns && draw) guns.update(paused ? 0 : dt, camera, env.darkness);
    audio.listener = camera.position;
    mark('dust');
    audio.update(dt, vehicle, { cockpit: rig.mode === 'cockpit', right: camRight.setFromMatrixColumn(camera.matrixWorld, 0), rain: weather.rain, wet: weather.wet, sky: weather, scene: ears, amb: { dark: env.darkness, hour: env.hour, rain: weather.rain } });
    traffic?.hear(dt, audio, { eye: camera.position, right: camRight, inside: rig.mode === 'cockpit' });
    mark('audio');
    hud.update(dt, vehicle, view, {
      cam: rig.mode, paused, raw,
      gun: vehicle.turret ? { gunnery: guns, sight: gunnerView, fov: rig.gunnerFov, locked: !!document.pointerLockElement } : null,
      mp: mp.room ? { n: mp.count, solid: !!settings.get('solidTrucks') } : null,
      telemetry: () => `steps/frame ${game.stepsPerFrame}  cam ${rig.mode}  time ${env.hourText}\npos ${(vehicle.pos.x + ORIGIN.x).toFixed(1)} ${vehicle.pos.y.toFixed(1)} ${(vehicle.pos.z + ORIGIN.z).toFixed(1)}${streamer ? `  windows ${streamer.windows}${streamer.busy ? ' …' : ''}` : ''}`,
    });
    tuning.update(dt, vehicle, raw);
    menu.update(dt);
    mark('hud');
    if (draw && render) {
      carEnv.update(`${Math.round(env.hour * 50)}|${weather.s.toFixed(2)}|${view.lights.head}|${view.lights.aux}`, rig.mode === 'cockpit' ? camera : null);
      pipeline.render(paused ? 1 / 60 : dt);
    }
    mark('render');
    gfx.updateDynamicResolution(dt, paused);
    input.endFrame();
  }
  game.tick = tick;
  game.holdLoop = false;
  game.frame = (dt = 1 / 60) => {
    const info = renderer.info, ar = info.autoReset;
    info.autoReset = false; info.reset();
    tick(dt);
    info.autoReset = ar;
  };

  const traffic = game.traffic = await Traffic.open({ base: import.meta.env.BASE_URL, net: region?.net, scene, RAPIER, world, terrain, origin: ORIGIN, dust, vehicle });
  if (traffic) { carEnv.hide.push(traffic.group); pipeline.gi.screen.setCars([giCar(model, carBox, vehicle), ...traffic.floors]); }
  settings.applyAll({ startup: true });
  refreshSound();

  const warm = game.warm = new Warmup({ renderer, scene, camera, pipeline, extra: [wake.mat, ...plume.materials, ...spill.materials, weather.lightning.mesh.material], spares: () => [carEnv.mirrors, ...park.units.map(u => u.mirrors)].flatMap(m => m?.spares() ?? []), lamps: lampSet.follow(model) });
  setLoading('Compiling shaders…', 0.74); await frame();
  try {
    tick(1 / 60, false);
    const lit = warm.lit;
    const { now, later } = pipeline.passes();
    await warm.load({ now: [...now, ...carEnv.passes()], later }, (n, all) => setProgress(`Compiling shaders… ${n} of ${all}`, 0.74 + 0.25 * n / all));
    for (const c of Object.values(model.lights.cookies)) renderer.initTexture(c);
    const culled = [];
    scene.traverse(o => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
    const pp = pipeline.params, ae = pp.autoExposure, au = pp.auto, sm = renderer.shadowMap;
    pp.autoExposure = true; pp.auto = 0.5;
    sm.autoUpdate = sm.needsUpdate = false;
    const bare = [env.sun, model.lights.head].filter(l => l.castShadow && !l.shadow.map);
    for (const l of bare) l.shadow.map = BLANK;
    pipeline.render(1 / 60);
    for (const l of bare) l.shadow.map = null;
    sm.autoUpdate = true;
    model.lights.head.shadow.needsUpdate = lit;
    pipeline.render(1 / 60);
    pp.autoExposure = ae; pp.auto = au;
    for (const o of culled) o.frustumCulled = true;
    pipeline.resetExposure = true;
    view.lampGate = want => warm.lampGate(!!want);
  } catch (e) { console.warn('shader warm-up', e); }
  tick(1 / 60);
  await warm.other(1500);
  dropDrafts();

  setLoading('Ready', 1); await frame();
  hideLoading();
  started = true;

  const inviteRoom = roomFromURL();
  if (inviteRoom) mp.join(inviteRoom, { follow: true }).then(() => say('mp', 'Joining your friends…', 'good', 4), e => { console.warn(e); say('mp', 'Could not join the room', 'warn'); });

  say('welcome', `${escapeHTML(carDef(car).label)} · ${d.gearboxSetting === 'auto' ? (vehicle.P.manualOnly ? 'auto-shift' : 'automatic') : 'manual'} · ${input.device === 'touch' ? 'Menu at the top left' : `${k('menu')} menu · ${k('controls')} controls`}`, '', 5);

  park.hero({ id: car, v: vehicle, model, view, wreck, wipers, muck, box: carBox, mirrors: carEnv.mirrors });

  let last = performance.now(), told = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) dt = 0.1;
    if (dt <= 0 || game.holdLoop) return;
    park.pump();
    if (warm.job) {
      warm.step(game.paused);
      if (warm.part < 1 && now - warm.job.t0 > 400 && now - told > 250) { told = now; say('quality', `Preparing graphics… ${Math.round(warm.part * 100)}%`, '', 1.2); }
    } else gfx.updateAutoQuality(dt);
    tick(dt);
  }
  requestAnimationFrame(loop);
}

main().catch(showError);
