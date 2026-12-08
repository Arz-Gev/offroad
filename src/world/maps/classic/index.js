import { ClassicTerrain, SPAWN, SPOTS, POI } from './terrain.js';
import { bakeClassic } from './bake.js';
import { TREE_KINDS } from '../../treeKinds.js';

export const classic = {
  id: 'classic',
  async open() {
    const terrain = new ClassicTerrain(7);
    const dims = TREE_KINDS.map(k => { const g = k.build(); return { kind: k.kind, crownR: g.crownR, trunkR: g.trunkR }; });
    const win = bakeClassic(terrain, dims);
    return { terrain, win, spawn: { ...SPAWN }, streamer: null, farLand: false, fallY: -60 };
  },
  places: (terrain, trailSpot) => [
    { name: 'Start', tag: 'Plains', title: 'The long straight', desc: 'A wide gravel straight across the plains, 400 m end to end. Flat out.', x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw },
    { name: 'Speed loop', tag: 'Plains', title: 'Speed loop', desc: 'A 1.5 km gravel loop round the plains over long rolling swells.', ...trailSpot(-200, -60, 0) },
    { name: 'Whoops', tag: 'Speed loop · south', title: 'Whoops', desc: 'Eight even bumps across the loop. Find the speed where the truck skims them.', ...trailSpot(SPOTS.whoops.x0 + 20, SPOTS.whoops.z0 + 2, 0) },
    { name: 'Crest', tag: 'Speed loop · west', title: 'Blind crest', desc: 'A sharp rise on the west side of the loop. Fast enough and all four wheels leave the ground.', ...trailSpot(SPOTS.crest.x0 + 2, SPOTS.crest.z0 + 40, 0) },
    { name: 'Rock knolls', tag: 'Plains edge · west', title: 'Rock knolls and garden', desc: 'Steep rock humps and a strip of boulders. Low range and lockers.', x: -225, z: -75, yaw: Math.atan2(-(SPOTS.knolls.x + 225), -(SPOTS.knolls.z + 75)) },
    { name: 'Gully', tag: 'Plains edge · south-east', title: 'The gully', desc: 'A dry ravine about 4.5 m deep with steep sides. Cross it, or drive along its bed.', x: 150, z: 205, yaw: -Math.PI * 0.75 },
    { name: 'Dunes', tag: 'Plains edge · south', title: 'Sand dunes', desc: 'A patch of soft sand ridges. Keep momentum.', x: SPOTS.dunes.x + 50, z: SPOTS.dunes.z - 30, yaw: Math.atan2(50, -30) },
    { name: 'Mud wallow', tag: 'Plains edge · north', title: 'Mud wallow', desc: 'A deep muddy pool off the loop.', x: SPOTS.wallow.x, z: SPOTS.wallow.z + 32, yaw: 0 },
    { name: 'Lake shore', tag: 'Outer loop · east', title: 'Lake shore', desc: 'A sandy beach on the lake. Splash through the shallows along the shore.', x: 386, z: 44, yaw: Math.atan2(-(POI.lake.x - 386), -(POI.lake.z - 44)) },
    { name: 'The ford', tag: 'Outer loop · north-east', title: 'The ford', desc: 'The trail crosses the stream: 30 cm of water over gravel. Keep it slow and steady.', ...trailSpot(POI.ford.x, POI.ford.z, 35) },
    { name: 'Ruined hut', tag: 'Outer loop · south', title: 'Ruined hut', desc: 'An old stone hut in the meadows, off the long southern straight.', ...trailSpot(POI.hut.x, POI.hut.z, 40) },
    { name: 'Old quarry', tag: 'South-west', title: 'Old quarry', desc: 'A gravel pit with terraced walls. Loose ground, room to play.', x: POI.quarry.x + 10, z: POI.quarry.z + 6, yaw: Math.PI / 2 },
    { name: 'Lookout', tag: 'Peak · spiral spur', title: 'Lookout summit', desc: 'The top of the spiral track: the whole map and the ranges beyond.', ...trailSpot(POI.lookout.x, POI.lookout.z, 14) },
    { name: 'Pine forest', tag: 'Outer loop · north', title: 'Pine forest', desc: 'The trail through the dense northern forest. Lovely with the headlights at night.', ...trailSpot(POI.forest.x, POI.forest.z, 0) },
  ],
};
