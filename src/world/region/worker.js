import { TREE_DIMS } from '../treeKinds.js';
import { openRegion } from './data.js';
import { RegionWorld } from './world.js';
import { buildRegionWindow } from './bake.js';

let world = null;

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'init') {
      world = new RegionWorld(await openRegion(m.region));
      self.postMessage({ type: 'spawn', spawn: world.spawn() });
    } else if (m.type === 'window') {
      const { win, transfer } = buildRegionWindow(world, TREE_DIMS, m.ox, m.oz);
      self.postMessage({ type: 'window', id: m.id, win }, transfer);
    } else if (m.type === 'sites') self.postMessage({ type: 'sites', id: m.id, sites: [] });
  } catch (err) {
    self.postMessage({ type: 'error', id: m.id, message: String(err && err.stack || err) });
  }
};
