import { Streamer } from '../streamer.js';
import { RegionTerrain } from './terrain.js';
import { RoadNet } from './roadNet.js';
import { fetchRegion } from './data.js';

export const arna = {
  id: 'arna',
  overlay: true,
  async open({ hooks, base }) {
    const region = await fetchRegion(base), net = new RoadNet(region.roads);
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    let over = null;
    const streamer = new Streamer(7, { prepare: (t, w) => { w.over = over; return hooks.prepare(t, w); }, apply: (t, w, dx, dz) => hooks.apply(t, w, dx, dz), drop: () => hooks.drop?.() }, { worker, Land: RegionTerrain, init: { region } });
    const spawn = await streamer.spawn, win = await streamer.first(spawn.x, spawn.z);
    over = win.over;
    return { terrain: RegionTerrain.fromData(win), win, spawn, streamer, snow: 700, edge: 4096, fallY: -400, region: { net } };
  },
};
