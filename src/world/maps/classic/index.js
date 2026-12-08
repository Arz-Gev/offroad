import { ClassicTerrain, SPAWN, HILL, POI, POND } from './terrain.js';
import { bakeClassic } from './bake.js';
import { buildHub } from './hub.js';
import { TREE_KINDS } from '../../treeKinds.js';


export const classic = {
  id: 'classic',
  async open() {
    const terrain = new ClassicTerrain(7);
    const dims = TREE_KINDS.map(k => { const g = k.build(); return { kind: k.kind, crownR: g.crownR, trunkR: g.trunkR }; });
    const win = bakeClassic(terrain, dims);
    return { terrain, win, spawn: { ...SPAWN }, streamer: null, farLand: false, fallY: -60 };
  },
  extras: ({ terrain }) => buildHub(terrain),
  places: (terrain, trailSpot) => [
    { name: 'Hub', tag: 'Start', title: 'The hub', desc: 'The open yard in the middle. Four roads go out: speed loop east, rock mountain north, forest west, mud and water south.', x: SPAWN.x, z: SPAWN.z, yaw: 0 },
    { name: 'Speed loop', tag: 'East', title: 'Speed loop', desc: 'An 800 m wide gravel circuit with banked corners and a long straight. Go fast.', ...trailSpot(50, 60, 0) },
    { name: 'Rock mountain', tag: 'North', title: 'Rock mountain', desc: 'A 48 m rocky mountain: a switchback road, a steep gully and a steeper ridge line to the top.', ...trailSpot(-30, -76, 0) },
    { name: 'Mountain top', tag: 'North · summit', title: 'Mountain top', desc: 'The top of the rock mountain. The whole start area below.', x: HILL.x + 4, z: HILL.z + 4, yaw: 0 },
    { name: 'Forest trail', tag: 'West', title: 'Forest trail', desc: 'A narrow twisty loop through dense trees.', ...trailSpot(-70, 40, 0) },
    { name: 'Mud and water', tag: 'South', title: 'Mud and water', desc: 'A loop with mud holes and water splashes, and a pond with a shallow ford.', ...trailSpot(0, 84, 0) },
    { name: 'Pond ford', tag: 'South · pond', title: 'Pond ford', desc: 'Straight through the pond on the shallow lane.', ...trailSpot(POND.x, POND.z - 34, 0) },
    { name: 'Lake shore', tag: 'Outer loop · east', title: 'Lake shore', desc: 'A sandy beach on the lake. Splash through the shallows along the shore.', x: 386, z: 44, yaw: Math.atan2(-(POI.lake.x - 386), -(POI.lake.z - 44)) },
    { name: 'The ford', tag: 'Outer loop · north-east', title: 'The ford', desc: 'The trail crosses the stream: 30 cm of water over gravel. Keep it slow and steady.', ...trailSpot(POI.ford.x, POI.ford.z, 35) },
    { name: 'Ruined hut', tag: 'Outer loop · south', title: 'Ruined hut', desc: 'An old stone hut in the meadows, off the long southern straight.', ...trailSpot(POI.hut.x, POI.hut.z, 40) },
    { name: 'Old quarry', tag: 'South-west', title: 'Old quarry', desc: 'A gravel pit with terraced walls. Loose ground, room to play.', x: POI.quarry.x + 10, z: POI.quarry.z + 6, yaw: Math.PI / 2 },
    { name: 'Lookout', tag: 'Peak · spiral spur', title: 'Lookout summit', desc: 'The top of the spiral track: the whole map and the ranges beyond.', ...trailSpot(POI.lookout.x, POI.lookout.z, 14) },
    { name: 'Pine forest', tag: 'Outer loop · north', title: 'Pine forest', desc: 'The trail through the dense northern forest. Lovely with the headlights at night.', ...trailSpot(POI.forest.x, POI.forest.z, 0) },
  ],
};
