import { ClassicTerrain, SPAWN, HILL, POI } from './terrain.js';
import { PARK, CLEARING, courseAt, rampInfo } from './park.js';
import { bakeClassic } from './bake.js';
import { buildProvingGround } from './provingGround.js';
import { loadParkPhotos } from '../../parkMaterial.js';
import { TREE_KINDS } from '../../treeKinds.js';

// The classic map: one fixed 1 km map (trail loops, the proving ground, lake, ford, hut, quarry, lookout), walled at
// its edge, built on the main thread at load. See maps/index.js for what a map provides.

// a place on the proving ground's course, s m from its start line, facing along it
const course = (s) => { const p = courseAt(s); return { x: p.x, z: p.z, yaw: p.yaw }; };

export const classic = {
  id: 'classic',
  async open() {
    const terrain = new ClassicTerrain(7);
    const dims = TREE_KINDS.map(k => { const g = k.build(); return { kind: k.kind, crownR: g.crownR, trunkR: g.trunkR }; });
    const win = bakeClassic(terrain, dims);
    return { terrain, win, spawn: { ...SPAWN }, streamer: null, farLand: false, fallY: -60 };
  },
  // the proving ground (park.js, provingGround.js): its photos load while the land is made
  preload: (base) => loadParkPhotos(base),
  extras: (ctx) => buildProvingGround(ctx),
  // the menu's places (x, z local; also used by tools/browser-snippets.js). trailSpot(x, z, back): on the nearest trail
  places: (terrain, trailSpot) => [
    { name: 'Spawn', tag: 'Proving ground', title: 'The start', desc: 'The paved apron of the proving ground, facing the start gate: the course loops round the test hill.', x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw },
    { name: 'Wading basin', tag: 'Proving ground · 1', title: 'Wading basin', desc: 'A concrete trough with half a metre of water. Steady speed, a bow wave in front.', ...course(3) },
    { name: 'Test hill', tag: 'Proving ground', title: 'Test hill', desc: 'A paved 30° ramp to the summit flag. Low range; the 35° rock face round the side is harder.', x: PARK.hill.x, z: rampInfo().end + 8, yaw: 0 },
    { name: 'Side slope', tag: 'Proving ground', title: 'Side slope', desc: 'A line across the hill’s 20° face. Slow, and keep the wheels pointing along it.', x: PARK.traverse.x, z: PARK.traverse.z1 + 5, yaw: 0 },
    { name: 'Bridge', tag: 'Proving ground · 4', title: 'Bridge and track bridge', desc: 'A timber bridge over a ditch, and beside it two steel rails for the tyres alone.', ...course(146) },
    { name: 'Axle twister', tag: 'Proving ground · A', title: 'Axle twister', desc: 'Offset mounds that lift one wheel at a time. Watch the axles articulate (U: chassis panel).', x: PARK.twister.x, z: PARK.twister.z0 + 7, yaw: 0 },
    { name: 'Rock garden', tag: 'Proving ground · B', title: 'Rock garden', desc: 'Boulders. Needs low range, lockers and a careful line.', x: PARK.rocks.x, z: PARK.rocks.z0 + 7, yaw: 0 },
    { name: 'Steps', tag: 'Proving ground · C', title: 'Concrete steps', desc: 'Three 22 cm steps up, a platform and a drop. Low range and a slow approach.', x: PARK.steps.x0 - 7, z: PARK.steps.z, yaw: -Math.PI / 2 },
    { name: 'Seesaw', tag: 'Proving ground · D', title: 'Seesaw', desc: 'Drive up, stop on the balance point and let it tip.', x: PARK.seesaw.x, z: PARK.seesaw.z + PARK.seesaw.len / 2 + 7, yaw: 0 },
    { name: 'Mud hole', tag: 'Proving ground · 5', title: 'Mud hole', desc: 'Forty centimetres of mud on the last straight. Air down and keep momentum.', ...course(190) },
    { name: 'Trail start', tag: 'Trail', title: 'Trail start', desc: 'Start of the trail loop: ruts, a mud hole and a branch towards the hills.', x: CLEARING.x, z: CLEARING.z, yaw: 0 },
    { name: 'The big hill', tag: 'Hill', title: 'The big hill', desc: 'A long climb with views over the whole map.', x: HILL.x - 52, z: HILL.z + 8, yaw: -Math.PI / 2 },
    { name: 'Lake shore', tag: 'Outer loop · east', title: 'Lake shore', desc: 'A sandy beach on the lake. Splash through the shallows along the shore.', x: 386, z: 44, yaw: Math.atan2(-(POI.lake.x - 386), -(POI.lake.z - 44)) },
    { name: 'The ford', tag: 'Outer loop · north-east', title: 'The ford', desc: 'The trail crosses the stream: 30 cm of water over gravel. Keep it slow and steady.', ...trailSpot(POI.ford.x, POI.ford.z, 35) },
    { name: 'Ruined hut', tag: 'Outer loop · south', title: 'Ruined hut', desc: 'An old stone hut in the meadows, off the long southern straight.', ...trailSpot(POI.hut.x, POI.hut.z, 40) },
    { name: 'Old quarry', tag: 'South-west', title: 'Old quarry', desc: 'A gravel pit with terraced walls. Loose ground, room to play.', x: POI.quarry.x + 10, z: POI.quarry.z + 6, yaw: Math.PI / 2 },
    { name: 'Lookout', tag: 'Peak · spiral spur', title: 'Lookout summit', desc: 'The top of the spiral track: the whole map and the ranges beyond.', ...trailSpot(POI.lookout.x, POI.lookout.z, 14) },
    { name: 'Pine forest', tag: 'Outer loop · north', title: 'Pine forest', desc: 'The trail through the dense northern forest. Lovely with the headlights at night.', ...trailSpot(POI.forest.x, POI.forest.z, 0) },
  ],
};
