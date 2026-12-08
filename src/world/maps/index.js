import { classic } from './classic/index.js';
import { endless } from './endless.js';

export const MAPS = [
  { ...classic, label: 'Classic', note: '1 km · hub and zones', info: 'Classic: the hand-made 1 km map with a start hub and four zones (speed loop, rock mountain, forest trail, mud and water), a lake, a ford, a hut, a quarry and a lookout.' },
  { ...endless, label: 'Endless', note: 'Procedural · no edge', info: 'Endless: a world with no edge, made as you drive. Roads, lakes, huts, quarries and lookouts; places you find are added to Places. Takes longer to load.' },
];
export const mapById = id => MAPS.find(m => m.id === id) || MAPS[0];
