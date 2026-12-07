import { buildSpruce, buildPine, buildBirch, buildDead, buildApple, buildOak } from './foliage.js';

export const TREE_KINDS = [
  { kind: 'spruce', build: () => buildSpruce(11, 17) },
  { kind: 'spruce', build: () => buildSpruce(23, 12.5) },
  { kind: 'pine', build: () => buildPine(31, 19) },
  { kind: 'pine', build: () => buildPine(47, 15) },
  { kind: 'birch', build: () => buildBirch(53, 13) },
  { kind: 'dead', build: () => buildDead(61, 11) },
  { kind: 'apple', build: () => buildApple(71, 8) },
  { kind: 'apple', build: () => buildApple(83, 6.8) },
  { kind: 'oak', build: () => buildOak(91, 12.5) },
];
