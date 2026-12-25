import { buildSpruce, buildPine, buildBirch, buildDead, buildApple, buildOak } from './treeGrow.js';

export const TREE_KINDS = [
  { kind: 'spruce', crownR: 4.08, trunkR: 0.3375, build: () => buildSpruce(11, 17) },
  { kind: 'spruce', crownR: 3, trunkR: 0.2581, build: () => buildSpruce(23, 12.5, { slim: 0.2, low: 0.05 }) },
  { kind: 'pine', crownR: 4.2, trunkR: 0.235, build: () => buildPine(31, 19) },
  { kind: 'pine', crownR: 4.2, trunkR: 0.1929, build: () => buildPine(47, 15, { from: 0.42, spread: 1.05 }) },
  { kind: 'birch', crownR: 3.2, trunkR: 0.16, build: () => buildBirch(53, 13) },
  { kind: 'dead', crownR: 2, trunkR: 0.23, build: () => buildDead(61, 11) },
  { kind: 'apple', crownR: 3.6, trunkR: 0.236, build: () => buildApple(71, 8) },
  { kind: 'apple', crownR: 3.6, trunkR: 0.2096, build: () => buildApple(83, 6.8, true) },
  { kind: 'oak', crownR: 5.75, trunkR: 0.475, build: () => buildOak(91, 12.5) },
];
export const TREE_DIMS = TREE_KINDS.map(({ kind, crownR, trunkR }) => ({ kind, crownR, trunkR }));
