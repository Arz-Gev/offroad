import { classic } from './classic/index.js';
import { endless } from './endless.js';
import { arna } from '../region/index.js';

export const MAPS = [
  { ...classic, label: 'Classic', note: '1 km · proving ground', info: 'Classic: the hand-made 1 km map with trail loops, the proving ground, a lake, a ford, a hut, a quarry and a lookout.' },
  { ...endless, label: 'Endless', note: 'Procedural · no edge', info: 'Endless: a world with no edge, made as you drive. Roads, lakes, huts, quarries and lookouts; places you find are added to Places. Takes longer to load.' },
  { ...arna, label: 'Arna Valley', note: '50 km² · town, rivers, passes', info: 'Arna Valley: a mountain region of 50 km² laid out by hand. A town, farms and hamlets, 90 km of roads from a valley highway to summit tracks, rivers, lakes and forest.' },
];
export const mapById = id => MAPS.find(m => m.id === id) || MAPS[0];
