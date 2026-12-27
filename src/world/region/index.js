import { Streamer } from '../streamer.js';
import { RegionTerrain } from './terrain.js';
import { RoadNet } from './roadNet.js';
import { fetchRegion, readLand, INNER } from './data.js';
import { Places } from './places.js';
import { loadSkins } from './skin.js';
import { buildScenery } from './scenery.js';
import { makeChart } from './chart.js';
import { spotsOf } from './spots.js';
import { ORIGIN } from '../origin.js';

let spots = [];

export const arna = {
  id: 'arna',
  overlay: true,
  async open({ hooks, base }) {
    const photos = loadSkins(base), region = await fetchRegion(base), net = new RoadNet(region.roads);
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    let over = null;
    const streamer = new Streamer(7, { prepare: (t, w) => { w.over = over; return hooks.prepare(t, w); }, apply: (t, w, dx, dz) => hooks.apply(t, w, dx, dz), drop: () => hooks.drop?.() }, { worker, Land: RegionTerrain, init: { region } });
    const places = new Places(region.places);
    spots = spotsOf(net, places.climbs);
    const both = readLand(region.land), spawn = await streamer.spawn, win = await streamer.first(spawn.x, spawn.z);
    over = win.over;
    const { inner: h, outer } = await both, n = INNER.n, heightAt = (X, Z) => {
      const a = Math.max(0, Math.min(n - 1.001, (X + INNER.half) / INNER.cell)), b = Math.max(0, Math.min(n - 1.001, (Z + INNER.half) / INNER.cell)), i = a | 0, j = b | 0, u = a - i, v = b - j, o = i * n + j;
      return (h[o] * (1 - u) + h[o + n] * u) * (1 - v) + (h[o + 1] * (1 - u) + h[o + n + 1] * u) * v;
    };
    return { terrain: RegionTerrain.fromData(win), win, spawn, streamer, snow: 700, edge: 0, haze: 2600, fallY: -400, region: { net, places, photos: await photos, heightAt, outer } };
  },
  places: () => spots.map(p => ({ ...p, x: p.x - ORIGIN.x, z: p.z - ORIGIN.z })),
  extras: args => buildScenery(args),
  chart: ({ region, ...args }) => makeChart(region, { base: import.meta.env.BASE_URL, ...args }),
};
