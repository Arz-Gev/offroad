import { ClassicTerrain, SPAWN, PEAKS, RIDGES, POI } from './terrain.js';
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
    { name: 'Spawn', tag: 'Valley road', title: 'The valley road', desc: 'A wide dirt road looping through the valleys between the mountains. Room to go fast.', x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw },
    { name: 'The Crown', tag: 'Summit track', title: 'The Crown', desc: 'The big rocky mountain in the north. A steep track zig-zags to the top.', ...trailSpot(PEAKS[0].x, PEAKS[0].z, 30) },
    { name: 'Green dome', tag: 'Dome track', title: 'Green dome', desc: 'A round grassy mountain in the south. An easy track runs over its top.', ...trailSpot(PEAKS[2].x, PEAKS[2].z, 20) },
    { name: 'Saw ridge', tag: 'West', title: 'Saw ridge', desc: 'A long steep rocky ridge to the west. No track: pick your own line.', x: RIDGES[0].a[0] + 40, z: RIDGES[0].a[1] - 10, yaw: -0.5 },
    { name: 'Lake shore', tag: 'Outer loop · east', title: 'Lake shore', desc: 'A sandy beach on the lake. Splash through the shallows along the shore.', x: 386, z: 44, yaw: Math.atan2(-(POI.lake.x - 386), -(POI.lake.z - 44)) },
    { name: 'The ford', tag: 'Outer loop · north-east', title: 'The ford', desc: 'The trail crosses the stream: 30 cm of water over gravel. Keep it slow and steady.', ...trailSpot(POI.ford.x, POI.ford.z, 35) },
    { name: 'Ruined hut', tag: 'Outer loop · south', title: 'Ruined hut', desc: 'An old stone hut in the meadows, off the long southern straight.', ...trailSpot(POI.hut.x, POI.hut.z, 40) },
    { name: 'Old quarry', tag: 'South-west', title: 'Old quarry', desc: 'A gravel pit with terraced walls. Loose ground, room to play.', x: POI.quarry.x + 10, z: POI.quarry.z + 6, yaw: Math.PI / 2 },
    { name: 'Lookout', tag: 'Peak · spiral spur', title: 'Lookout summit', desc: 'The top of the spiral track: the whole map and the ranges beyond.', ...trailSpot(POI.lookout.x, POI.lookout.z, 14) },
    { name: 'Pine forest', tag: 'Outer loop · north', title: 'Pine forest', desc: 'The trail through the dense northern forest. Lovely with the headlights at night.', ...trailSpot(POI.forest.x, POI.forest.z, 0) },
  ],
};
