import { Terrain } from '../terrain.js';
import { Streamer } from '../streamer.js';

export const endless = {
  id: 'endless',
  seed: 7,
  async open({ hooks }) {
    const streamer = new Streamer(this.seed, { prepare: (t, w) => hooks.prepare(t, w), apply: (t, w, dx, dz) => hooks.apply(t, w, dx, dz), drop: () => hooks.drop?.() });
    const spawn = await streamer.spawn;
    const win = await streamer.first(spawn.x, spawn.z);
    return { terrain: Terrain.fromData(win), win, spawn, streamer, edge: 4096, fallY: -400 };
  },
};
