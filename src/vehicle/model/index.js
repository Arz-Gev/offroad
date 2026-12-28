import * as THREE from 'three';
import { carDef } from '../../cars/index.js';
import { paramsFromDef } from '../carParams.js';
import { staticRide } from '../tuning.js';
import { createMaterials } from './materials.js';
import { Cabin } from './cabin.js';
import { MuckLook } from './muckLook.js';
import { Hull } from '../hull.js';
import { loadSurfaces, loadTyre } from './surface.js';
import { TyreSkin } from './tyreMaterial.js';
import { buildLightRig, lampPairs, modelLenses } from './lamps.js';
import { loadShell, placeShell, take } from './shell.js';
import { steelWheel, modelWheels } from './wheels.js';
import { beamAxle } from './beamAxle.js';
import { wishboneCorners } from './wishbones.js';
import { independentCorners } from './independent.js';
import { turretRig } from './turretRig.js';
import { cockpitKit, pivotFromNode } from './cockpit.js';
import { defenderBody } from './defender/index.js';
import { lightBar, searchlight } from './accessories.js';
import { Flex, plate, tagMeshes, tagShell } from './flex.js';
import { ORDER } from '../../render/order.js';
import { twinOf } from './batched.js';
import { TyreChains } from './tyreChains.js';
import { bayFor } from './defender/bay.js';

export async function buildCarModel(id, soft = true, calm = !soft) {
  return buildModel(carDef(id), soft, calm);
}

export async function buildModel(car, soft = true, calm = !soft) {
  const look = car.look, rest = () => (calm ? new Promise(r => setTimeout(r)) : null);
  const P = paramsFromDef(car);
  const ride = staticRide(P);
  const nA = P.axles.length;
  const base = import.meta.env.BASE_URL, skin = new TyreSkin(nA * 2);
  await Promise.all([loadSurfaces(base), loadTyre(base, look.wheel?.tyre || 'mud')]);
  const cabin = new Cabin(car), muck = new MuckLook(), mats = createMaterials(cabin, muck);
  const root = new THREE.Group();
  root.name = 'vehicle';
  const model = { id: car.id, root, wheels: [], kits: [], mats, cabin, skin, muck };

  let shell = null, hubY = 0, src = null;
  if (look.body === 'defender') {
    src = defenderBody(mats, car, skin, look);
    root.add(src.body);
    model.body = src.body;
    model.kits.push(...src.kits);
  } else {
    shell = await loadShell(look, cabin, muck);
    model.shell = shell;
  }
  await rest();

  const wheels = shell ? modelWheels(shell, P, look, skin, mats) : P.axles.flatMap((a, ai) => [-1, 1].map((s, k) => ({ ...steelWheel(mats, s, skin, ai * 2 + k, look.wheel?.tyre), axle: ai })));
  model.wheels = wheels;
  if (shell) {
    hubY = placeShell(shell, P, ride, P.raise || 0);
    root.add(shell);
    shell.updateMatrixWorld(true);
  }

  for (let ai = 0; ai < nA; ai++) {
    const ap = P.axles[ai], ws = wheels.filter(w => w.axle === ai);
    if (ap.type === 'independent') {
      for (const w of ws) { w.steer.position.set(w.side * P.track / 2, ride[ai].hubY, ap.z); root.add(w.steer); }
    } else model.kits.push((src?.axle || beamAxle)(root, mats, P, ai, ws, look.runningGear));
  }
  const own = look.suspension?.parts === 'wishbones' && shell ? wishboneCorners(root, shell, P, wheels, look.suspension, take, hubY) : null;
  if (own) model.kits.push(own);
  const drawn = independentCorners(root, mats, P, wheels, ride, new Set((own?.corners || []).map(c => wheels[c.wheel])));
  if (drawn.corners.length) model.kits.push(drawn);

  if (look.turret && shell) {
    const t = turretRig(root, shell, look.turret, take, hubY);
    model.turret = t.turret;
    model.kits.push(t);
  }

  const lamps = { ...(look.lamps || src.lamps) };
  const aux = !lamps.aux ? [] : typeof lamps.aux[0] === 'number' ? [lamps.aux] : [...lamps.aux];
  model.lenses = src ? src.lenses : modelLenses(shell, look.lamps?.lenses);
  const addLenses = ls => { for (const [role, m] of Object.entries(ls)) model.lenses[role] = [...new Set([...(model.lenses[role] || []), ...m])]; };
  if (look.lightBar) {
    const lb = lightBar(mats, look.lightBar);
    root.add(lb.group);
    aux.push(lb.beam);
    addLenses(lb.lenses);
  }
  await rest();
  root.updateMatrixWorld(true);
  for (const s of look.searchlights || []) {
    const sl = searchlight(mats, s), parent = s.turret ? model.turret.pitch : root;
    parent.add(sl.group);
    sl.group.position.copy(parent.worldToLocal(new THREE.Vector3(s.at[0], s.at[1] + hubY, s.at[2])));
    aux.push(sl.beam);
    addLenses(sl.lenses);
  }
  lamps.aux = aux;
  model.lights = buildLightRig(root, lamps);
  model.lights.pairs = lampPairs(root, model.lights, model.lenses);

  model.driverEye = new THREE.Vector3(...(look.eye || src.eye.toArray()));
  model.headliner = look.cabin ? Math.max(...look.cabin.map(b => b[3])) : 0;
  model.hoodEye = look.hoodEye ? new THREE.Vector3(...look.hoodEye) : null;
  if (look.chase) { model.chaseDist = look.chase.dist; model.chaseTarget = look.chase.target; }
  let cockpit = src?.cockpit;
  if (!cockpit && look.cockpit && shell) {
    cockpit = {};
    for (const part of ['steeringWheel', 'gearLever', 'transferLever']) {
      const node = look.cockpit[part] && shell.getObjectByName(look.cockpit[part]);
      if (node) cockpit[part] = pivotFromNode(node, root, model.driverEye, { base: part !== 'steeringWheel' });
    }
  }
  if (cockpit) model.cockpit = cockpitKit(cockpit);

  model.mirrors = src?.mirrors || [];
  model.wipers = src?.wipers || [];
  model.screen = src?.screen || look.screen || null;
  root.traverse(o => { if (o.isMesh) o.frustumCulled = true; });
  if (!look.rigid) {
    const { parts = [], panes = [] } = car;
    if (shell) {
      const lens = new Set(Object.values(model.lenses).flat());
      tagShell(shell, root, parts, panes, lens);
      if (look.bay) {
        const inv = shell.matrixWorld.clone().invert().multiply(root.matrixWorld);
        for (const o of bayFor(mats, look.bay, g => tagMeshes(g, parts, panes, lens))) { inv.decompose(o.position, o.quaternion, o.scale); shell.add(o); }
      }
    }
    const names = new Map(Object.entries(mats).map(([k, m]) => [m, k]));
    await rest();
    model.flex = new Flex(model, parts, panes, look.sheet, look.cabin);
    await model.flex.mesh(names, soft);
    await rest();
    if (src) for (const [o, part] of src.riders) model.flex.ride(o, part);
    else if (model.cockpit) for (const k of ['steeringWheel', 'gearLever', 'transferLever']) if (model.cockpit[k]) model.flex.ride(model.cockpit[k].parent);
    model.flex.dress(names);
    await rest();
    root.traverse(o => { if (o.isMesh && o.userData.flex) o.frustumCulled = false; });
    cabin.build(root, model.driverEye);
  } else model.marks = plate(root, wheels);
  bareGear(root, model.body);
  if (soft) {
    const solid = [], from = model.body || shell;
    from.traverse(o => { if (o.isMesh && !o.userData.cabin) solid.push(o); });
    for (const o of root.children) if (o.isMesh && o.userData.bend) solid.push(o);
    model.hull = await Hull.of(solid, root, P.axles.map(a => a.z), calm ? rest : null);
  }
  model.chains = new TyreChains(root, wheels);
  await rest();
  model.glazing = [];
  root.traverse(o => { if (o.isMesh && [].concat(o.material).some(m => m.transparent)) { o.renderOrder = ORDER.glass; model.glazing.push(o); } });
  for (const o of [...model.glazing]) {
    const m = o.material;
    if (Array.isArray(m) || m.side !== THREE.DoubleSide || m.forceSinglePass) continue;
    const front = new THREE.Mesh(o.geometry, twinOf(m, { side: THREE.FrontSide }));
    o.material = twinOf(m, { side: THREE.BackSide });
    Object.assign(front, { renderOrder: o.renderOrder, frustumCulled: o.frustumCulled, receiveShadow: o.receiveShadow });
    Object.assign(front.userData, o.userData, { dynamic: true });
    front.layers.mask = o.layers.mask;
    o.add(front);
    model.glazing.push(front);
  }
  return model;
}

function bareGear(root, body) {
  const twins = new Map(), own = new Set();
  if (!body) return;
  body.traverse(o => own.add(o));
  root.traverse(o => {
    const m = o.material, look = m?.userData?.look;
    if (!o.isMesh || own.has(o) || !look) return;
    if (!twins.has(m)) {
      const uTkH = { value: new THREE.Vector4(look.uTkH.value.x, look.uTkH.value.y, look.uTkH.value.z, 0) }, before = m.onBeforeCompile, key = m.customProgramCacheKey;
      const t = twinOf(m, { userData: { ...m.userData, look: { ...look, uTkH } }, id: new THREE.Material().id, onBeforeCompile(sh, r) { before.call(this, sh, r); sh.uniforms.uTkH = uTkH; }, customProgramCacheKey: () => key.call(m) });
      twins.set(m, t);
    }
    o.material = twins.get(m);
  });
}
