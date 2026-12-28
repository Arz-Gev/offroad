import { buildSpruce, buildPine, buildBirch, buildDead, buildApple, buildOak } from './treeGrow.js';
import { scanSpruce, scanPine } from './treeScan.js';

const FIR = 'fir_tree_01_', PINE = 'pine_tree_01_', orGrown = (scanned, grown) => (scan) => scan ? scanned(scan) : grown();

export const TREE_KINDS = [
  { kind: 'spruce', crownR: 4.08, trunkR: 0.3375, build: orGrown(s => scanSpruce(s, `${FIR}a_LOD0`, 11, 17, 3.6), () => buildSpruce(11, 17)) },
  { kind: 'spruce', crownR: 3, trunkR: 0.2581, build: (scan) => buildSpruce(23, 12.5, { slim: 0.2, low: 0.05, scan }) },
  { kind: 'pine', crownR: 4.2, trunkR: 0.235, build: orGrown(s => scanPine(s, `${PINE}a_LOD0`, 31, 19, 3.9), () => buildPine(31, 19)) },
  { kind: 'pine', crownR: 4.2, trunkR: 0.1929, build: orGrown(s => scanPine(s, `${PINE}c_LOD0`, 47, 15, 3.7), () => buildPine(47, 15, { from: 0.42, spread: 1.05 })) },
  { kind: 'birch', crownR: 3.2, trunkR: 0.16, build: () => buildBirch(53, 13) },
  { kind: 'dead', crownR: 2, trunkR: 0.23, build: () => buildDead(61, 11) },
  { kind: 'apple', crownR: 3.6, trunkR: 0.236, build: (scan) => buildApple(71, 8, false, scan) },
  { kind: 'apple', crownR: 3.6, trunkR: 0.2096, build: (scan) => buildApple(83, 6.8, true, scan) },
  { kind: 'oak', crownR: 5.75, trunkR: 0.475, build: (scan) => buildOak(91, 12.5, scan) },
];
export const TREE_DIMS = TREE_KINDS.map(({ kind, crownR, trunkR }) => ({ kind, crownR, trunkR }));

export const TREE_TWINS = [
  { of: 0, share: 0.55, kind: 'spruce', build: (scan) => buildSpruce(11, 17, { scan }) },
  { of: 1, share: 0.4, kind: 'spruce', build: orGrown(s => scanSpruce(s, `${FIR}b_LOD0`, 23, 12.5, 2.8), () => buildSpruce(37, 12.5, { slim: 0.18 })) },
  { of: 2, share: 0.45, kind: 'pine', build: orGrown(s => scanPine(s, `${PINE}b_LOD0`, 67, 17, 3.8), () => buildPine(67, 17)) },
];

export function twinOf(v, x, z) {
  const k = TREE_TWINS.findIndex(t => t.of === v);
  if (k < 0) return v;
  const h = Math.sin(Math.round(x * 4) * 12.9898 + Math.round(z * 4) * 78.233) * 43758.5453;
  return h - Math.floor(h) < TREE_TWINS[k].share ? TREE_KINDS.length + k : v;
}
