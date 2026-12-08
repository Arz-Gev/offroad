import { classic } from './classic/index.js';
import { endless } from './endless.js';

export const MAPS = [
  { ...classic, label: 'Classic', note: '1 km · open plains', info: 'Classic: the hand-made 1 km map: open plains with a wide gravel speed loop and a long straight, rock knolls, a gully, dunes, a lake, a ford, a hut, a quarry and a lookout.' },
  { ...endless, label: 'Endless', note: 'Procedural · no edge', info: 'Endless: a world with no edge, made as you drive. Roads, lakes, huts, quarries and lookouts; places you find are added to Places. Takes longer to load.' },
];
export const mapById = id => MAPS.find(m => m.id === id) || MAPS[0];
