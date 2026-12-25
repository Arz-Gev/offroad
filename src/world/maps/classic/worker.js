import { ClassicTerrain } from './terrain.js';
import { bakeSoil, bakeStone } from './bake.js';
import { TREE_DIMS } from '../../treeKinds.js';

const buffers = (o, out = new Set()) => {
  if (ArrayBuffer.isView(o)) out.add(o.buffer);
  else if (o && typeof o === 'object') for (const v of Object.values(o)) buffers(v, out);
  return out;
};

self.onmessage = ({ data: { part, vista, seed } }) => {
  try {
    const terrain = new ClassicTerrain(seed, vista);
    const land = part === 'soil' ? bakeSoil(terrain, TREE_DIMS) : bakeStone(terrain);
    self.postMessage({ land }, [...buffers(land)]);
  } catch (e) { self.postMessage({ error: String(e && e.stack || e) }); }
};
