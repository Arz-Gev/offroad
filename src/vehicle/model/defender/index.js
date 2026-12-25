import * as THREE from 'three';
import { mergeStatic } from '../geom.js';
import { steelWheel } from '../wheels.js';
import { buildExterior } from './body.js';
import { buildInterior } from './interior.js';
import { defenderAxle } from './axles.js';
import { buildLoad } from './load.js';

export function defenderBody(mats) {
  const body = new THREE.Group();
  const ext = buildExterior(mats, body);
  const cab = buildInterior(mats, body);
  const load = buildLoad(mats, body);

  const spare = steelWheel(mats, 1, false);
  spare.steer.position.set(0, 1.17, 2.33 + 0.245);
  spare.steer.rotation.y = -Math.PI / 2;
  body.add(spare.steer);

  const dynamic = new Set([...cab.dynamic, spare.steer]);
  mergeStatic(body, o => dynamic.has(o) || o.userData.keep);
  mergeStatic(spare.steer);
  for (const o of [cab.steeringWheel, cab.gearLever, cab.transferLever, cab.tilt.pitch, cab.tilt.roll]) mergeStatic(o);

  const L = mats;
  return {
    body,
    lamps: ext.anchors,
    eye: cab.driverEye,
    mirrors: [cab.mirror, ...ext.mirrors],
    cockpit: { steeringWheel: cab.steeringWheel, gearLever: cab.gearLever, transferLever: cab.transferLever, needles: cab.needles, tilt: cab.tilt,
      gaugeMat: cab.gaugeMat, needleMat: cab.needleMat, warnMat: cab.warnMat },
    lenses: { head: [L.headLens], side: [L.sideLens], aux: [L.auxLens, L.driveLens], work: [L.workLens], tail: [L.tail], brake: [L.brake],
      reverse: [L.reverse], amber: [L.amber], beacon: [L.beacon] },
    axle: defenderAxle,
    kits: [{
      update(view, v) {
        const P = v.P, sp = spare.steer, wx = P.tire.width / 0.27, spS = P.tire.radius / 0.42;
        if (sp.scale.y !== spS || sp.scale.x !== wx) { sp.scale.set(wx, spS, spS); sp.position.z = 2.33 + 0.11 + 0.135 * wx; }
      },
    }, load.kit],
  };
}
