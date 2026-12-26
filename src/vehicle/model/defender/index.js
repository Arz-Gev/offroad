import * as THREE from 'three';
import { mergeStatic } from '../geom.js';
import { tagMeshes } from '../flex.js';
import { steelWheel } from '../wheels.js';
import { buildExterior } from './body.js';
import { buildInterior } from './interior.js';
import { defenderAxle } from './axles.js';
import { buildLoad } from './load.js';
import { buildGear } from './gear.js';

export function defenderBody(mats, { parts = [], panes = [] }, skin, look) {
  const body = new THREE.Group();
  const ext = buildExterior(mats, body);
  const cab = buildInterior(mats, body);
  const load = buildLoad(mats, body);
  const gear = buildGear(mats, body);

  const spare = steelWheel(mats, 1, skin, skin.count, look.wheel?.tyre);
  spare.steer.position.set(0, 1.17, 2.33 + 0.245);
  spare.steer.rotation.y = -Math.PI / 2;
  body.add(spare.steer);

  const L = mats, lenses = { head: [L.headLens], side: [L.sideLens], aux: [L.auxLens, L.driveLens], work: [L.workLens], tail: [L.tail], brake: [L.brake],
    reverse: [L.reverse], amber: [L.amber], beacon: [L.beacon] };
  for (const w of ext.wipers) { mergeStatic(w.arm); mergeStatic(w.g, o => o === w.arm); }
  const dynamic = new Set([...cab.dynamic, spare.steer, ...ext.wipers.map(w => w.g), ...gear.riders.map(r => r[0])]);
  for (const o of dynamic) o.userData.rigid = true;
  ext.rack.userData.part = 'Rack';
  tagMeshes(body, parts, panes, new Set(Object.values(lenses).flat()));
  mergeStatic(body, o => dynamic.has(o) || o.userData.keep);
  mergeStatic(spare.steer, o => o.userData.keep);
  for (const [o] of gear.riders) if (!o.isMesh) mergeStatic(o);
  for (const o of [cab.steeringWheel, cab.gearLever, cab.transferLever, cab.tilt.pitch, cab.tilt.roll]) mergeStatic(o);

  return {
    body,
    lamps: ext.anchors,
    eye: cab.driverEye,
    mirrors: [cab.mirror, ...ext.mirrors],
    wipers: ext.wipers.map(w => w.arm), screen: ext.screen,
    cockpit: { steeringWheel: cab.steeringWheel, gearLever: cab.gearLever, transferLever: cab.transferLever, needles: cab.needles, tilt: cab.tilt,
      gaugeMat: cab.gaugeMat, needleMat: cab.needleMat, warnMat: cab.warnMat },
    lenses,
    riders: [...cab.dynamic.map(o => [o]), ...ext.wipers.map(w => [w.g]), [spare.steer, 'Tailgate'], [cab.mirror], [ext.mirrors[0], 'Mirror L'], [ext.mirrors[1], 'Mirror R'], ...gear.riders],
    axle: defenderAxle,
    kits: [{
      update(view, v) {
        const P = v.P, sp = spare.steer, wx = P.tire.width / spare.nativeW, spS = P.tire.radius / spare.nativeR;
        if (sp.scale.y !== spS || sp.scale.x !== wx) { sp.scale.set(wx, spS, spS); sp.position.set(0, 1.17 + Math.max(0, P.tire.radius - 0.42) * 1.05, 2.33 + 0.11 + P.tire.width / 2); }
      },
    }, load.kit, gear.kit],
  };
}
