import { HOLD_MS, carBindings, hasControl, capsHTML, padCapHTML, touchCapHTML } from './input.js';
import { escapeHTML } from './hud.js';
import { CAR_LIST } from './cars/index.js';
import { MAPS } from './world/maps/index.js';
import { ENGINES } from './vehicle/engines.js';
import { storage } from './settings.js';
import { icon } from './icons.js';
import { installTooltips, hideTip } from './tooltip.js';

const LAST_KEY = 'offroad.panel.v1', FOLD_KEY = 'offroad.panel.folds.v1';
const OLD_IDS = { places: 'map', view: 'camera', world: 'weather', general: 'game' };
const NARROW = '(max-width: 1200px), (max-height: 600px)';
const MODEL_CREDITS = CAR_LIST.filter(c => c.look.author).map(c => `${c.label} by ${c.look.author}`).join(', ');
const fmtClock = min => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

const seg = (key, label, options, extra) => ({ type: 'seg', key, label, options, ...extra });
const sw = (key, label, extra) => ({ type: 'switch', key, label, ...extra });
const range = (key, label, extra) => ({ type: 'range', key, label, ...extra });
const group = (title, find = title) => ({ type: 'group', title, find });
const fold = (id, title, rows) => ({ type: 'fold', id, title, rows });
const ic = (name, text) => ({ icon: name, text });
const pct = (min, max, step, extra) => ({ min, max, step, scale: 100, unit: '%', ...extra });

const boxIs = m => api => api.get('boxMode') === m;
const hiDpi = () => (window.devicePixelRatio || 1) > 1.01;
const touchy = api => navigator.maxTouchPoints > 0 || api.device() === 'touch' || api.get('touchControls') !== 'auto' || api.get('touchSteer') !== 'stick';

export const SECTIONS = [
  { cap: 'Vehicle' },
  { id: 'car', title: 'Car', icon: 'car', find: 'vehicle truck engine lights lamps', rows: [
    { type: 'pick', key: 'car', label: 'Vehicle', find: 'car truck change pick', items: () => CAR_LIST.map(c => ({ id: c.id, label: c.label, note: ENGINES[c.physics.engine.preset]?.label || '' })),
      now: l => `Driving the ${l}`, restart: l => `Restart with the ${l}`,
      info: `Each car has its own engine, weight, gearbox, tyres and suspension, and its own setups in Tuning. Picking another car restarts the game. Models from Sketchfab (CC BY 4.0): ${MODEL_CREDITS}.` },
    group('More cars', 'more cars park spawn beside'),
    { type: 'buttons', wide: true, key: 'park', label: 'Park next to you', find: 'spawn add another car side by side', buttons: CAR_LIST.map(c => ['park:' + c.id, c.short || c.label]), status: 'parkNote', info: 'Puts one more car beside yours, up to five. They are real cars: push them, crash into them, shoot them with the BTR-80\'s guns. They stay until you remove them or reload the game.' },
    { type: 'buttons', wide: true, key: 'parked', label: 'Parked cars', hot: ['swap'], find: 'switch drive get in repair remove', buttons: [['swap', 'Drive the next'], ['parkRepair', 'Repair'], ['parkClear', 'Remove']], show: api => api.get('parked') > 0 },
    group('This car'),
    sw('engine', 'Engine', { hot: ['engineStart', 'engineStop'], find: 'start stop ignition' }),
    group('Lights'),
    seg('headlights', 'Headlights', [[0, ic('beamOff', 'Off')], [1, ic('lowBeam', 'Low beam')], [2, ic('highBeam', 'High beam')]], { hot: ['headlights'], find: 'lamps low beam high beam', info: 'They switch on by themselves at dusk.' }),
    sw('auxLights', 'Extra lamps', { hot: ['auxLights'], find: 'lights light bar driving lamps searchlights', info: 'This car\'s roof light bar, driving lamps or searchlights.', show: () => hasControl('auxLights') }),
    sw('hazards', 'Hazard lights', { hot: ['hazards'], find: 'lamps blinkers flashers' }),
  ] },
  { id: 'driving', title: 'Driving', icon: 'wheel', find: 'gearbox 4x4 tyres tires assists', rows: [
    group('Gearbox'),
    seg('gearbox', 'Gearbox', [['auto', 'Automatic'], ['manual', 'Manual']], { hot: ['gearbox'], find: 'automatic manual transmission shift', info: 'Manual: shift with E and Q. A car with only a manual box (the BTR-80) shifts it for you in Automatic.' }),
    sw('arcadeAuto', 'Arcade reverse', { hot: ['autoClutch'], show: boxIs('auto'), info: 'On: hold the brake at a stop and the truck backs up, like in an arcade game. Off: select R with Q like a real automatic; W is always the gas, S the brake.' }),
    sw('autoClutch', 'Auto-clutch', { hot: ['autoClutch'], show: boxIs('manual'), info: 'Off: you work the clutch yourself with Shift. Shifting without it grinds, and stopping in gear stalls the engine.' }),
    group('4×4 and tyres', '4x4'),
    seg('range', 'Range', [['high', 'High'], ['low', 'Low']], { hot: ['range'], find: 'low range high transfer case crawl', show: () => hasControl('range'), info: 'Low range gears everything down: slow crawling, steep climbs and strong engine braking. Stop the truck to change it.' }),
    seg('drive', 'Drive', [['4wd', '4WD'], ['2wd', '2WD']], { hot: ['rwd'], find: '4wd 2wd awd rwd four wheel drive', show: () => hasControl('rwd'), info: '2WD drives the rear wheels only: lighter on the road, much less grip off it. High range only, below 30 km/h.' }),
    { type: 'locks', key: 'locks', label: 'Diff locks', hot: ['centreLock', 'lockers'], find: 'differential lockers centre center axle', show: () => hasControl('centreLock') || hasControl('lockers'), info: 'Click a diff in the drawing to lock it. Centre: front and rear turn together, so one slipping axle can\'t take all the power. Front or rear: both wheels of that axle turn together, so a lifted or spinning wheel doesn\'t stop the truck. Locked diffs fight you in turns: unlock them on grippy ground. Half-filled ones lock by themselves.' },
    { type: 'stepper', key: 'pressure', label: 'Tyre pressure', hot: ['pressureDown', 'pressureUp'], find: 'tire tires air down', info: 'Lower pressure makes a bigger footprint: more grip on loose ground and rocks, a softer ride, slower on the road. The two keys change both axles.' },
    sw('chains', 'Tyre chains', { find: 'snow chains tires grip mud ladder', info: 'Steel chains round every wheel. They dig in: far more grip in mud, wet grass and wet dirt. On asphalt and rock they slip, rattle and shake the truck, so take them off there.' }),
    group('Damage'),
    seg('damage', 'Damage', [['full', 'Full'], ['body', 'Looks only'], ['off', 'Off']], { find: 'crash dents broken glass tyres burst flat puncture rim repair', info: 'Full: a crash bends the body and also what it drives on. Hit wheels stand crooked and pull to one side, very hard hits puncture tyres and driving on a flat one tears it off the rim, a hard hit stops the engine (the gas pedal starts it again). Looks only: the body still bends and breaks, the truck drives as before. Hold R (Recover) to repair everything.' }),
    group('Assists'),
    seg('steerAssist', 'Steering assist', [['strong', 'Strong'], ['light', 'Light'], ['off', 'Off']], { find: 'keyboard steering gamepad stick countersteer', info: 'Hands between your keys or stick and the wheels. Strong: at speed the wheels turn as far as the tyres can use and no further, a held key builds the turn up over half a second, and in a slide they steer into it for you. Light: only the lock is limited to the grip; tap to dose it, slides are yours. Off: full lock at any speed.' }),
    sw('stability', 'Stability control', { find: 'esc esp dsc slide spin skid rollover', info: 'When the truck starts to slide or to tip it cuts the power and brakes one front wheel, so a held throttle cannot push it into a spin. Works from about 25 km/h. Off: power slides, and the spins that come with them.' }),
    sw('traction', 'Traction control', { hot: ['traction'], find: 'tc tcs wheel spin', info: 'Brakes a spinning wheel so the power goes to the wheels that grip. Off: open diffs spin the lightest wheel.' }),
    sw('abs', 'ABS', { hot: ['abs'], find: 'anti-lock brakes braking', info: 'Stops the wheels locking under hard braking, so you can still steer. Off: they lock and slide.' }),
  ] },
  { id: 'tuning', title: 'Tuning', icon: 'wrench', hot: 'tuning', find: 'setup engine gearing gear ratios suspension springs brakes mass steering colliders dyno', rows: [{ type: 'tuning' }] },

  { cap: 'World' },
  { id: 'map', title: 'Map', icon: 'pin', hot: 'locations', find: 'places teleport travel world', rows: [
    { type: 'pick', key: 'map', label: 'Map', find: 'world classic endless', items: () => MAPS.map(m => ({ id: m.id, label: m.label, note: m.note })),
      now: l => `On the ${l} map`, restart: l => `Restart on the ${l} map`,
      info: `${MAPS.map(m => m.info).join(' ')} Picking another map restarts the game.` },
    seg('traffic', 'Traffic', [['off', 'Off'], ['light', 'Light'], ['normal', 'Normal'], ['heavy', 'Heavy']], { find: 'cars vehicles drivers roads', show: api => api.get('hasTraffic'), info: 'How many other drivers are on the roads. There are more of them on the main road and by day, fewer in the hills and at night. Friends each have their own traffic.' }),
    group('Places'),
    { type: 'places' },
  ] },
  { id: 'weather', title: 'Time and weather', label: 'Weather', icon: 'world', find: 'day night sky fog rain', rows: [
    range('time', 'Time of day', { hot: ['time'], find: 'hour clock day dusk night sun', min: 0, max: 1435, step: 5, scale: 60, fmt: fmtClock }),
    seg('timeQuick', '', [['day', ic('sun', 'Day')], ['dusk', ic('dusk', 'Dusk')], ['night', ic('moon', 'Night')]], { quick: true, with: 'time' }),
    seg('timeFlow', 'Time passes', [['off', 'Off'], ['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']], { find: 'day length cycle speed', info: 'How fast the day goes by: a whole day in 48, 24 or 8 minutes. Off keeps the hour you set.' }),
    seg('weather', 'Weather', [['fair', ic('sun', 'Fair')], ['cloudy', ic('cloudy', 'Cloudy')], ['drizzle', ic('drizzle', 'Drizzle')], ['rain', ic('rain', 'Rain')], ['downpour', ic('downpour', 'Downpour')], ['storm', ic('storm', 'Thunderstorm')]], { hot: ['weather'], status: 'weatherNow', find: 'rain fair showers storm thunder lightning clouds wind downpour drizzle', info: 'What the weather is right now. Pick another and it starts or stops within a few seconds.' }),
    sw('weatherShifts', 'Weather changes by itself', { find: 'changing showers random forecast', info: 'On: every few minutes the clouds gather, it rains harder or softer, sometimes it storms, and then it clears. Off: it stays as you picked it.' }),
    seg('fog', 'Fog', [['off', 'Off'], ['light', 'Light'], ['normal', 'Normal'], ['thick', 'Thick']], { find: 'mist haze light shafts', enable: api => api.get('gFog') !== 'off', info: 'How much haze hangs in the air to catch the sun: light shafts in the forest, morning mist. Needs Graphics > Fog and light shafts, which is off on Low and Mobile.' }),
  ] },
  { id: 'friends', title: 'Friends', icon: 'people', find: 'multiplayer online invite room', rows: [
    { type: 'buttons', key: 'mpRoom', label: 'Room', find: 'multiplayer invite link join leave', buttons: [['mpInvite', 'Invite'], ['mpGoto', 'Go to friend'], ['mpLeave', 'Leave']], status: 'mpNote', info: 'Invite copies a link. Whoever opens it drives next to you, peer to peer, no server.' },
    { type: 'buttons', key: 'mpName', label: 'Your name', find: 'multiplayer nickname', buttons: [['mpName', 'Change']], status: 'name' },
    sw('solidTrucks', 'Solid trucks', { find: 'multiplayer ghosts collisions', info: 'Off: friends\' trucks are ghosts you drive through. On: they are solid and as heavy as real trucks, so a bump shoves both of you. Each game works out the hit on its own side, so the two views can differ a little.' }),
  ] },

  { cap: 'Settings' },
  { id: 'graphics', title: 'Graphics', icon: 'image', find: 'video quality performance display', rows: [
    seg('quality', 'Quality', [['auto', 'Auto'], ['mobile', 'Mobile'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High'], ['ultra', 'Ultra'], ['custom', 'Custom']], { find: 'preset performance', info: ' ', infoKey: 'qualityNote' }),
    group('Display'),
    sw('fullscreen', 'Fullscreen', { find: 'full screen window' }),
    range('brightness', 'Brightness', pct(60, 200, 5, { find: 'gamma dark', info: 'Lifts or deepens the mid-tones; black stays black and white stays white. Default 100%.' })),
    group('Sharpness and speed', 'sharpness speed performance frame rate fps'),
    range('gRes', 'Resolution', pct(25, 100, 5, { find: 'render scale pixels density retina hidpi dpr', status: 'resolutionNote', info: 'The share of your screen\'s own pixels, across and down. 100% is as sharp as the screen can show; 50% draws a quarter of the pixels and is softer and much faster.' })),
    sw('gDynRes', 'Dynamic resolution', { find: 'adaptive', show: hiDpi, info: 'Lowers the resolution by itself when the frame rate falls below 45, and raises it again when there is room. Resolution is then the most it goes up to.' }),
    seg('gAA', 'Anti-aliasing', [['off', 'Off'], ['fxaa', 'FXAA'], ['msaa2', '2×'], ['msaa4', '4×'], ['taa', 'TAA']], { find: 'aa fxaa msaa taa temporal jagged edges shimmer', info: 'Smooths jagged edges. Off is the sharpest and the fastest. FXAA is cheap and a little soft; MSAA 2× and 4× smooth the edges of things only. TAA blends each frame with the last ones: grass and leaves stop shimmering, but the picture goes soft in motion.' }),
    seg('gUpscale', 'Upscaling', [['off', 'Off'], ['quality', 'Quality'], ['balanced', 'Balanced'], ['performance', 'Fast']], { find: 'temporal super resolution dlss fsr', enable: api => api.get('gAA') === 'taa', info: 'Draws fewer pixels and rebuilds the full resolution from the last frames, so a still view stays as sharp as if every pixel were drawn. Each step is faster and softer in motion. Needs Anti-aliasing on TAA.' }),
    group('Light and shadow', 'light shadow lighting'),
    seg('gShadows', 'Shadows', [['off', 'Off'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High'], ['ultra', 'Ultra']], { find: 'sun moon shade', info: 'The shadows the sun and the moon cast. Each step makes them sharper and lets them reach farther from the camera.' }),
    sw('gTreeShadows', 'Far tree shadows', { find: 'trees distance', enable: api => api.get('gShadows') !== 'off', info: 'Trees beyond the Tree detail distance (below) cast shadows too. Needs Shadows.' }),
    sw('gContact', 'Contact shadows', { find: 'small touch', enable: api => api.get('gShadows') !== 'off' && api.get('gAA') === 'taa' && ['low', 'medium', 'high'].includes(api.get('gGI')), info: 'The fine shadows of small things on the ground: a tuft of grass, a pebble, the edge of a tyre. Needs Shadows, Anti-aliasing on TAA and Indirect light on Low or higher.' }),
    seg('gGI', 'Indirect light', [['off', 'Off'], ['ssao', 'SSAO'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High']], { find: 'gi global illumination traced bounce ao ssao ambient occlusion', info: 'The light that does not come straight from the sun: the sky\'s, and what bounces off the land. Low to High trace it: the shade under trees and in hollows, the dark under and beside things, the colour the ground throws up. SSAO is a cheap stand-in: an even estimate, with soft shade added in corners and where things touch. Off: the even estimate alone.' }),
    group('Reflections'),
    sw('gWater', 'Water and wet ground', { find: 'ssr mirror lake puddles rain', info: 'Water, puddles and wet ground mirror the shore, the trees and the clouds. Off: they mirror only the sky.' }),
    seg('gCarReflect', 'On the truck', [['off', 'Off'], ['low', 'Low'], ['high', 'High']], { find: 'car paint glass mirror', info: 'The paint and the glass of your truck mirror the world round it. High is sharper, follows faster, and the mirrors work. Off: they mirror only the sky.' }),
    group('Sky and air', 'sky air atmosphere'),
    seg('gClouds', 'Clouds', [['off', 'Off'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High'], ['ultra', 'Ultra']], { find: 'sky volumetric cloud shadows', info: 'Clouds with real depth that drift, catch the sun and shade the ground. Each step draws them finer. Off: a flat painted sky, and no cloud shadows on the land.' }),
    seg('gFog', 'Fog and light shafts', [['off', 'Off'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High']], { find: 'volumetric mist haze headlamp headlight beams', info: 'Haze with real depth: shafts of light under the trees, morning mist, the beams of the headlamps at night. Each step draws it finer. How much of it there is: Weather > Fog.' }),
    seg('gRain', 'Raindrops', [['low', 'Fewer'], ['high', 'All']], { find: 'rain splashes', info: 'How many drops and splashes are drawn when it rains. Whether it rains: Weather > Weather.' }),
    seg('gSpray', 'Spray from the wheels', [['low', 'Low'], ['medium', 'Med'], ['high', 'High'], ['ultra', 'Ultra']], { find: 'splash splashes water mud drops earth crumbs particles', enable: api => api.get('dust'), info: 'How many separate drops of water, mud and crumbs of earth fly off the wheels. Fewer means bigger ones.' }),
    seg('gDirt', 'Dirt on the truck', [['low', 'Low'], ['high', 'High']], { find: 'mud dust wash car body', info: 'How finely the mud, dust and water on the body are worked out: where they land, run and wash off. High is twice as fine and twice as smooth.' }),
    group('Lens'),
    sw('gBloom', 'Bloom', { find: 'glow', info: 'A glow around the sun and bright lights.' }),
    sw('gGlow', 'Soft light', { find: 'bloom glow mist diffusion dreamy', info: 'Bright areas spill a little light into the shade beside them, as through a soft lens.' }),
    sw('gRays', 'Sun rays', { find: 'god rays shafts', info: 'Rays that fan out from the sun past trees and hills when you look towards it.' }),
    seg('gDof', 'Depth of field quality', [['off', 'Off'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High']], { find: 'dof blur lens', info: 'How smooth the depth-of-field blur is. Off: no such blur at all. Its style and strength: Camera > Depth of field.' }),
    group('Land', 'land detail world'),
    seg('gVeg', 'Grass and plants', [['off', 'Off'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High'], ['ultra', 'Ultra']], { find: 'bushes vegetation foliage flowers ferns', info: 'Grass, flowers, ferns and bushes: how many there are and how far out they are drawn.' }),
    seg('gStones', 'Stones and twigs', [['off', 'Off'], ['normal', 'Normal'], ['dense', 'Dense']], { find: 'debris rocks pebbles sticks fallen leaves', info: 'Loose stones, twigs and fallen leaves on the ground. Dense: more of them, smaller ones too, and farther out.' }),
    seg('gTerrain', 'Ground detail', [[0, 'Low'], [1, 'Med'], [2, 'High'], [3, 'Ultra']], { find: 'terrain textures relief parallax', info: 'Low: plain ground photos. Med: close-up detail and small stones painted in. High: relief, so stones and ruts stand out of the ground near the camera. Ultra: deeper relief and photographed rock faces.' }),
    range('gViewDist', 'Hill detail distance', pct(60, 150, 5, { find: 'view draw terrain ground lod', info: 'How far out the land keeps its full shape before it gets simpler.' })),
    range('gTreeDist', 'Tree detail distance', { find: 'view draw trees detail lod', min: 30, max: 80, step: 5, scale: 1, unit: ' m', info: 'Trees nearer than this are full models with leaves that move; farther ones are pictures of them.' }),
    sw('dust', 'Dust and splashes', { find: 'particles mud water spray effects', info: 'Dust, mud and water thrown up by the tyres. Not part of the presets. How many drops: Spray from the wheels.' }),
    fold('ground', 'Ground textures', [
      range('groundGrass', 'Grass ground size', pct(100, 800, 10, { info: 'The ground under the grass, times its real size. Default 150%.' })),
      range('groundRoad', 'Road size', pct(100, 800, 10, { info: 'The track and its verges, times their real size. Default 160%.' })),
      range('groundGravel', 'Gravel size', pct(100, 800, 10, { info: 'Gravel and scree, times their real size. Default 150%.' })),
      range('groundSoft', 'Edge softness', pct(0, 100, 5, { info: 'How gently one kind of ground fades into the next. Default 45%.' })),
      range('groundWander', 'Edge wander', pct(0, 100, 5, { info: 'How far the edges between kinds of ground wander, so they do not run in straight lines. Default 100%.' })),
    ]),
    fold('rock', 'Rock lines', [
      range('rockJoints', 'Slab joints', pct(0, 100, 5, { info: 'The wavy joints between big slabs on rock seen from above, with the tilt and tone of each slab. They wind about like snakes. Default 35%.' })),
      range('rockCracks', 'Fine cracks', pct(0, 100, 5, { info: 'Thin straight cracks on rock seen from above. Default 100%.' })),
      range('rockBeds', 'Layers on slopes', pct(0, 100, 5, { info: 'How far the layers and ledges of the rock reach down gentler slopes. At 0% only near-vertical walls have them; more draws them on rounder rock too, where they curve like contour lines. Default 60%.' })),
    ]),
  ] },
  { id: 'camera', title: 'Camera', icon: 'camera', find: 'view fov', rows: [
    seg('camera', 'Camera', [['chase', 'Chase'], ['cockpit', 'Cockpit'], ['hood', 'Hood'], ['wheel', 'Wheel'], ['orbit', 'Orbit']], { hot: ['camera'], find: 'view chase cockpit hood wheel orbit' }),
    range('fov', 'Field of view', { find: 'fov angle', min: 45, max: 110, step: 1, scale: 1, unit: '°', info: 'The camera\'s vertical angle. Wider shows more and feels faster; narrower looks flatter and closer. Default 62°.' }),
    range('camMotion', 'Camera motion', { find: 'speed effect zoom follow surge', min: 0, max: 200, step: 10, scale: 100, unit: '%', info: 'How much the camera moves with the driving: the view widens with speed, the truck pulls away as it accelerates and comes closer under braking, and the chase camera looks where the truck is going in a slide. 0% is a fixed camera. Default 100%.' }),
    seg('lens', 'Splashes on the camera', [['full', 'Full'], ['light', 'Light'], ['off', 'Off']], { find: 'lens water drops mud rain stones dirt splatter screen', info: 'Water, mud and stones that reach the camera land on it: drops run down and are blown off, mud dries and falls off, rain and water wash it, a stone leaves a chip for a while. Light: less of everything. Off: the camera stays clean.' }),
    seg('dof', 'Depth of field', [['off', 'Off'], ['soft', 'Soft'], ['strong', 'Strong'], ['miniature', 'Miniature']], { find: 'dof blur lens miniature tilt shift', info: 'Softens the distance like a camera lens. Miniature focuses on the truck and blurs everything nearer and farther: from high up with a narrow view the world looks like a toy. Needs Graphics > Depth of field quality, which is off on Low and Mobile.', enable: api => api.get('gDof') !== 'off' }),
    seg('miniBlur', 'Miniature blur', [[1, 'Light'], [2, 'Medium'], [3, 'Strong'], [4, 'Extreme']], { find: 'depth of field tilt shift', enable: api => api.get('dof') === 'miniature' && api.get('gDof') !== 'off', info: 'How strongly Miniature blurs everything nearer and farther than the truck. Pick Miniature in Depth of field to use it.' }),
    seg('motionBlur', 'Motion blur', [['off', 'Off'], ['light', 'Light'], ['strong', 'Strong']], { find: 'motion blur shutter speed smear', info: 'Smears what moves fast across the view, as a camera shutter does: the ground rushing past, the scenery when the view turns. The truck you follow stays sharp.' }),
  ] },
  { id: 'sound', title: 'Sound', icon: 'sound', find: 'audio volume mute', rows: [
    sw('sound', 'Sound', { hot: ['mute'], find: 'audio mute' }),
    range('volume', 'Volume', pct(0, 100, 5, { find: 'audio sound loudness' })),
  ] },
  { id: 'hud', title: 'HUD', icon: 'gauge', text: 'HUD', find: 'interface instruments units icons legend', rows: [
    seg('cluster', 'Instruments', [['auto', 'Auto'], ['full', 'Full'], ['compact', 'Compact']], { find: 'cluster gauges dashboard speedometer', info: 'Auto: compact in the cockpit view, on touch screens and in small windows.' }),
    range('hudScale', 'HUD size', pct(70, 150, 5, { find: 'scale interface' })),
    group('Show'),
    sw('hints', 'Key hints', { info: 'The key icons next to the menu button.' }),
    sw('fps', 'Frame rate', { find: 'fps counter' }),
    sw('suspension', 'Chassis panel', { hot: ['suspension'], find: 'suspension wheel loads travel', info: 'Wheel loads, suspension travel, tyre squash and slip, axle twist, and how far the truck leans.' }),
    sw('telemetry', 'Telemetry', { hot: ['telemetry'], find: 'debug numbers', info: 'Raw numbers from the engine, the drivetrain and each wheel, for tuning.' }),
    group('Units'),
    seg('speedUnit', 'Speed', [['kmh', 'km/h'], ['mph', 'mph']], { find: 'kmh km/h mph' }),
    seg('pressureUnit', 'Tyre pressure', [['psi', 'psi'], ['bar', 'bar']], { find: 'psi bar tire' }),
    { type: 'legend' },
  ] },
  { id: 'controls', title: 'Controls', icon: 'keyboard', hot: 'controls', find: 'keys keyboard gamepad controller touch bindings', rows: [
    seg('handbrake', 'Handbrake', [['hold', 'Hold'], ['toggle', 'Toggle'], ['auto', 'Auto']], { hot: ['handbrake'], find: 'key button hold toggle', info: 'How its key or button works. Hold: on while it is down. Toggle: press on, press off. Auto: a tap toggles, a long press holds.' }),
    group('Touch screen'),
    seg('touchControls', 'On-screen controls', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], { show: touchy, find: 'phone tablet buttons', info: 'Auto: shown while you use the touch screen, hidden when you press a key or use a gamepad.' }),
    seg('touchSteer', 'Touch steering', [['stick', 'Thumb'], ['tilt', 'Tilt']], { show: touchy, find: 'phone tablet thumb tilt', info: 'Thumb: touch the lower left and slide sideways. Tilt: turn the phone or tablet like a steering wheel.' }),
    { type: 'bindings' },
  ] },
  { id: 'game', title: 'Game', icon: 'sliders', find: 'pause reset defaults general', rows: [
    sw('menuPause', 'Pause in the menu', { info: 'The game stops while this menu is open and goes on when you close it. Off: the truck keeps driving behind the menu.' }),
    sw('autoPause', 'Pause in the background', { info: 'The game stops when you switch to another window or tab, and goes on when you come back and click or press a key.' }),
    { type: 'buttons', key: '_reset', label: 'All settings', find: 'reset defaults restore', buttons: [['resetSettings', 'Reset']], info: 'Every setting back to its default. Your car, map, name and tuning setups are kept.' },
  ] },
];
const SECS = SECTIONS.filter(s => s.id);
const flat = rows => rows.flatMap(r => r.type === 'fold' ? flat(r.rows) : [r]);
const ROWS = Object.fromEntries(SECS.flatMap(s => flat(s.rows).filter(r => r.key).map(r => [r.key, r])));
const multi = r => r.options.length > 3;

const words = t => String(t).toLowerCase().replace(/×/g, 'x').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const HAY = {};
for (const s of SECS) {
  s.hay = words(`${s.title} ${s.label || ''} ${s.find || ''}`);
  let g = '';
  const walk = (rows, under) => {
    for (const r of rows) {
      if (r.type === 'group') g = r.find;
      else if (r.type === 'fold') walk(r.rows, r.title);
      else if (r.key && r.label) HAY[r.key] = words(`${r.label} ${under || g} ${r.find || ''}`);
    }
  };
  walk(s.rows);
  for (const r of flat(s.rows)) if (r.with) HAY[r.key] = HAY[r.with];
}

function stuckSteps(k) {
  const s = [];
  if (hasControl('range')) s.push(`low range ${k('range')}`);
  if (hasControl('centreLock')) s.push(`centre lock ${k('centreLock')}`);
  if (hasControl('lockers')) s.push(`lockers ${k('lockers')}`);
  s.push(`air down ${k('pressureDown')}`);
  return s.join(' · ');
}

const DL_W = 92, DL_X = 46;
function dlGeometry(nA) {
  const ys = nA === 2 ? [20, 80] : Array.from({ length: nA }, (_, a) => 14 + a * 34);
  const mid = (ys[0] + ys[nA - 1]) / 2, cx = nA === 2 ? DL_X : DL_X + 18;
  return { ys, mid, cx, h: ys[nA - 1] + (nA === 2 ? 20 : 14), wh: nA === 2 ? 26 : 20 };
}
function locksHTML(L) {
  const { ys, mid, cx, h, wh } = dlGeometry(L.nA);
  let svg = '';
  for (const y of ys) svg += `<rect class="w" x="3" y="${y - wh / 2}" width="12" height="${wh}" rx="2.5"/><rect class="w" x="77" y="${y - wh / 2}" width="12" height="${wh}" rx="2.5"/><path class="sh" d="M15 ${y}H77"/>`;
  svg += `<path class="sh" d="M${DL_X} ${ys[0]}V${ys[L.nA - 1]}${cx !== DL_X ? `M${DL_X} ${mid}H${cx}` : ''}"/>`;
  const btn = (k, x, y, big) => { const r = big ? 12 : 9; return `<button type="button" class="dlb${big ? '' : ' sm'}" data-lock="${k}" style="left:${x - r}px;top:${y - r}px">${icon('lock')}</button>`; };
  return `<div class="dl" style="height:${h}px"><svg viewBox="0 0 ${DL_W} ${h}" width="${DL_W}" height="${h}" aria-hidden="true">${svg}</svg>`
    + ys.map((y, a) => btn(a, DL_X, y, L.axles[a].lockable)).join('') + (L.centre !== 'none' ? btn('c', cx, mid, L.centre === 'open') : '') + '</div>';
}
function paintLocks(row, L, st) {
  const name = a => a === 'c' ? 'Centre diff' : L.nA === 2 ? (+a === 0 ? 'Front diff' : 'Rear diff') : `Axle ${+a + 1} diff`;
  for (const b of row.querySelectorAll('[data-lock]')) {
    const k = b.dataset.lock, c = k === 'c', ax = c ? null : L.axles[+k];
    const lockable = c ? L.centre === 'open' : ax.lockable;
    const fixed = c ? L.centre === 'viscous' : ax.lsd;
    const on = c ? st.c : st.a[+k];
    const state = on ? (c && L.centre === 'locked' ? 'part-time 4WD: always locked' : 'locked') : fixed ? (c ? 'viscous: locks by itself' : 'self-locking') : lockable ? 'open' : 'no locker';
    b.className = 'dlb' + (b.classList.contains('sm') ? ' sm' : '') + (on ? ' on' : '') + (fixed ? ' lsd' : '') + (!lockable ? ' fixed' : '') + (!c && !st.driven[+k] ? ' undriven' : '');
    b.setAttribute('aria-pressed', on);
    b.setAttribute('aria-disabled', !lockable);
    b.dataset.tip = `${name(k)} · ${state}${lockable ? (on ? ' · click to unlock' : ' · click to lock') : ''}`;
    b.setAttribute('aria-label', b.dataset.tip);
  }
}

const LEGEND = [
  ['engine', 'Engine', 'red: off or stalled'],
  ['handbrake', 'Handbrake', 'red: on'],
  ['arcade', 'Arcade reverse', 'automatic: brake at a stop reverses'],
  ['clutch', 'Auto-clutch', 'manual: off means the clutch is yours'],
  ['steerAssist', 'Steering assist', 'dots: strong / light · flashes while it limits the lock or catches a slide'],
  ['stability', 'Stability control', 'flashes while it cuts the power or brakes a wheel'],
  ['traction', 'Traction control', 'flashes while it brakes a spinning wheel'],
  ['abs', 'ABS', 'flashes while it stops a wheel locking'],
  ['lowBeam', 'Headlights', 'green: low beam · blue: high beam'],
  ['aux', 'Extra lamps', ''],
  ['hazard', 'Hazard lights', ''],
  ['tyre', 'Tyre pressure', ''],
];

export class Menu {
  constructor(api) {
    this.api = api;
    this.isOpen = false;
    this.pending = {};
    this.sec = storage.get(LAST_KEY) || 'car';
    this.sec = OLD_IDS[this.sec] || this.sec;
    if (!SECS.some(s => s.id === this.sec)) this.sec = 'car';
    this.folds = {};
    try { Object.assign(this.folds, JSON.parse(storage.get(FOLD_KEY) || '{}')); } catch {}
    this.finding = false;
    this.query = '';
    this.refreshT = 0;
    this.build();
  }

  build() {
    const el = document.createElement('aside');
    el.className = 'pn';
    el.id = 'panel';
    el.hidden = true;
    el.setAttribute('aria-label', 'Menu');
    el.innerHTML = `
      <nav class="pn-rail" role="tablist" aria-orientation="vertical">${SECTIONS.map(s => s.cap ? `<span class="pn-cap">${s.cap}</span>`
        : `<button type="button" role="tab" class="pn-tab" data-sec="${s.id}" aria-label="${s.title}">${icon(s.icon)}${s.text ? `<span class="pn-tx">${s.text}</span>` : ''}<span class="pn-tl">${s.label || s.title}</span></button>`).join('')}</nav>
      <div class="pn-main">
        <header class="pn-head">
          <h2><span class="pn-title"></span><span class="kc pn-hot"></span></h2>
          <div class="pn-find">${icon('search')}<input type="text" placeholder="Search" aria-label="Search the menu" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
            <button type="button" class="pn-fx" data-act="find" data-tip="Close the search" aria-label="Close the search">${icon('close')}</button></div>
          <div class="pn-acts">
            <button type="button" class="pn-ib pn-fb" data-act="find" data-tip="Search" aria-label="Search">${icon('search')}</button>
            <button type="button" class="pn-ib" data-act="pause" data-tip="Pause" aria-label="Pause"></button>
            <button type="button" class="pn-ib" data-act="recover" data-tip="Recover: back on the wheels. Hold: repair too" aria-label="Recover, hold to repair too">${icon('recover')}</button>
            <button type="button" class="pn-ib" data-act="close" data-tip="Close" aria-label="Close">${icon('close')}</button>
          </div>
        </header>
        <div class="pn-panes">
          <div class="pn-jump" hidden></div>
          <div class="pn-none" hidden>Nothing by that name</div>
          ${SECS.map(s => `<section class="pn-body${s.id === 'tuning' ? ' pn-tuning' : ''}" role="tabpanel" data-pane="${s.id}" hidden></section>`).join('')}
        </div>
      </div>`;
    document.body.appendChild(el);
    this.el = el;
    this.panes = Object.fromEntries([...el.querySelectorAll('[data-pane]')].map(p => [p.dataset.pane, p]));
    for (const s of SECS) if (s.id !== 'tuning') this.panes[s.id].innerHTML = `<button type="button" class="pn-sc" data-sec="${s.id}">${s.title}${icon('chevron')}</button>` + s.rows.map(r => this.rowHTML(r)).join('');
    this.panesEl = el.querySelector('.pn-panes');
    this.jump = el.querySelector('.pn-jump');
    this.none = el.querySelector('.pn-none');
    this.findIn = el.querySelector('.pn-find input');
    this.locCount = this.api.locations.length;
    this.api.tuning.attach(this.panes.tuning);
    this.applyFolds();
    this.renderDevice();
    const narrow = window.matchMedia(NARROW);
    const railTips = () => { for (const b of el.querySelectorAll('.pn-tab')) { if (narrow.matches) { b.dataset.tip = b.getAttribute('aria-label'); b.dataset.tipPos = 'right'; } else delete b.dataset.tip; } };
    narrow.addEventListener('change', railTips);
    railTips();

    el.addEventListener('pointerdown', e => {
      clearTimeout(this.fix); this.fixed = false;
      if (e.target.closest('[data-act="recover"]')) this.fix = setTimeout(() => { this.fixed = true; this.api.recover(); this.api.repair(); }, HOLD_MS);
    });
    for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, () => clearTimeout(this.fix));
    el.addEventListener('click', e => this.onClick(e));
    this.findIn.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); this.find(false); }
      else if (e.key === 'Enter') { const b = this.hits ? null : this.jump.querySelector('button'); if (b) b.click(); else this.findIn.blur(); }
    });
    el.addEventListener('input', e => {
      const t = e.target;
      if (t === this.findIn) { this.setQuery(t.value); return; }
      if (t.type !== 'range' || !t.closest('[data-key]')) return;
      const r = ROWS[t.closest('[data-key]').dataset.key];
      if (r) this.setValue(r.key, +t.value / r.scale);
    });
    el.addEventListener('pointerdown', () => el.classList.remove('kbnav'));
    el.addEventListener('pointerup', () => setTimeout(() => {
      const a = document.activeElement;
      if (a && el.contains(a) && !a.matches('input[type=text], textarea, select')) a.blur();
    }, 0));
    el.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
    installTooltips();
  }

  rowHTML(r) {
    const info = r.info ? `<button type="button" class="pr-i" data-info aria-label="What is this?">${icon('info')}</button>` : '';
    const caps = [].concat(r.hot || []).map(id => `<span class="kc" data-cap="${id}"></span>`).join('');
    const head = r.label ? `<div class="pr-l"><span class="pr-t">${r.label}</span>${caps}${info}</div>` : '';
    const note = r.info ? `<div class="pr-n">${r.info.trim()}</div>` : '';
    switch (r.type) {
      case 'group': return `<h3 class="pr-g">${r.title}</h3>`;
      case 'fold': return `<div class="pr-fold" data-fold="${r.id}"><button type="button" class="pr-fh" data-fold-t aria-expanded="false">${icon('chevron')}${r.title}</button><div class="pr-fb" hidden>${r.rows.map(x => this.rowHTML(x)).join('')}</div></div>`;
      case 'seg': {
        const opts = r.options.map(([v, o]) => {
          const face = typeof o === 'string' ? o : icon(o.icon);
          const tip = typeof o === 'string' ? '' : ` data-tip="${o.text}" aria-label="${o.text}"`;
          return `<button type="button" role="radio" data-seg="${v}"${tip}>${face}</button>`;
        }).join('');
        const iconSeg = r.options.some(([, o]) => typeof o !== 'string');
        const cls = `pr${multi(r) ? ' wide' : ''}${r.quick ? ' quick' : ''}`;
        return `<div class="${cls}" data-key="${r.key}">${head}<div class="seg${iconSeg ? ' icons' : ''}" role="radiogroup" aria-label="${escapeHTML(r.label || r.key)}">${opts}</div>${r.status ? '<div class="pr-st"></div>' : ''}${note}</div>`;
      }
      case 'switch': return `<div class="pr" data-key="${r.key}">${head}<button type="button" class="switch" role="switch" aria-label="${escapeHTML(r.label)}"><span class="knob"></span></button>${note}</div>`;
      case 'range': return `<div class="pr rng" data-key="${r.key}"><div class="pr-l"><span class="pr-t">${r.label}</span>${caps}${info}<output></output></div><input type="range" min="${r.min}" max="${r.max}" step="${r.step}" aria-label="${escapeHTML(r.label)}">${r.status ? '<div class="pr-st one"></div>' : ''}${note}</div>`;
      case 'stepper': return `<div class="pr" data-key="${r.key}">${head}<div class="stepper"><button type="button" data-action="pressureDown" aria-label="Lower">${icon('minus')}</button><output></output><button type="button" data-action="pressureUp" aria-label="Raise">${icon('plus')}</button></div>${note}</div>`;
      case 'buttons': return `<div class="pr${r.wide ? ' wide' : ''}" data-key="${r.key}">${head}<div class="btns">${r.buttons.map(([a, l]) => `<button type="button" class="btn" data-action="${a}">${l}</button>`).join('')}</div>${r.status ? '<div class="pr-st"></div>' : ''}${note}</div>`;
      case 'pick': return `<div class="pr wide pick" data-key="${r.key}">
        <div class="pick-grid" role="radiogroup" aria-label="${escapeHTML(r.label)}">${r.items().map(c => `<button type="button" role="radio" class="pick-t" data-seg="${c.id}"><b>${escapeHTML(c.label)}</b><small>${escapeHTML(c.note)}</small></button>`).join('')}</div>
        <div class="pick-foot"><button type="button" class="btn pick-apply" data-action="pickApply" disabled></button>${info}</div>${note}</div>`;
      case 'places': return `<div class="pl-list">${this.api.chart?.html(this.api.locations) ?? ''}${this.api.locations.map((l, i) => `
        <div class="pr pl" data-place="${i}"><button type="button" class="pl-go" data-loc="${i}"><span class="pl-n">${i + 1}</span><span class="pl-b"><b>${escapeHTML(l.title)}</b><small>${escapeHTML(l.tag)}</small></span><span class="pl-here" aria-label="You are here">${icon('here')}</span></button>
        <button type="button" class="pr-i" data-info aria-label="About this place">${icon('info')}</button><div class="pr-n">${escapeHTML(l.desc)}</div></div>`).join('')}</div>`;
      case 'legend': return `<h3 class="pr-g">HUD icons</h3><div class="legend">${LEGEND.filter(([n]) => n !== 'aux' || hasControl('auxLights')).map(([n, t, d]) => `<div><span class="lg-i">${icon(n)}</span><b>${t}</b>${d ? `<small>${d}</small>` : ''}</div>`).join('')}</div>`;
      case 'locks': return `<div class="pr locks" data-key="locks">${head}<div class="dl-slot"></div>${note}</div>`;
      case 'bindings': return '<div class="binds"></div>';
      default: return '';
    }
  }

  buildBindings(touch) {
    this.ctlTouch = touch;
    const bindings = carBindings();
    const groups = [...new Set(bindings.map(b => b.group))];
    const third = touch ? touchCapHTML : padCapHTML;
    this.panes.controls.querySelector('.binds').innerHTML = `
      <div class="tip-box">${icon('recover')}<span>Stuck? ${stuckSteps(id => capsHTML(id, touch ? 'touch' : 'kb'))} · ${capsHTML('recover', touch ? 'touch' : 'kb')} puts you back on the wheels, held it also repairs</span></div>
      ${groups.map(g => `<h3 class="pr-g">${g}<span>${touch ? 'Touch' : 'Pad'}</span></h3>
      <div class="bind-t">${bindings.filter(b => b.group === g).map(b => `<div class="bind"><span class="bind-a">${escapeHTML(b.label)}</span><span class="bind-k">${capsHTML(b.id, 'kb', { all: true })}</span><span class="bind-p">${third(b.id)}</span></div>`).join('')}</div>`).join('')}`;
  }

  renderDevice() {
    const dev = this.api.device();
    for (const el of this.el.querySelectorAll('[data-cap]')) el.innerHTML = dev === 'touch' ? '' : capsHTML(el.dataset.cap, dev === 'pad' ? 'pad' : 'kb');
    if ((dev === 'touch') !== this.ctlTouch) this.buildBindings(dev === 'touch');
    this.renderHead();
  }

  renderHead() {
    const s = SECS.find(x => x.id === this.sec), dev = this.api.device();
    this.el.querySelector('.pn-title').textContent = s.title;
    this.el.querySelector('.pn-hot').innerHTML = s.hot && dev !== 'touch' ? capsHTML(s.hot, dev === 'pad' ? 'pad' : 'kb') : '';
    this.renderPause();
  }

  renderPause() {
    const p = !!this.api.paused(), b = this.el.querySelector('[data-act="pause"]');
    if (p === this._paused) return;
    this._paused = p;
    b.innerHTML = icon(p ? 'play' : 'pause');
    b.dataset.tip = p ? 'Resume' : 'Pause';
    b.setAttribute('aria-label', b.dataset.tip);
    b.classList.toggle('on', p);
  }

  carChanged() {
    this.ctlTouch = undefined;
    this.renderDevice();
    for (const el of this.el.querySelectorAll('.pr.locks')) el._built = el._v = undefined;
    for (const p of Object.values(this.panes)) p._tidy = false;
    this.refresh();
  }

  refresh() {
    if (!this.isOpen) return;
    this.renderPause();
    if (this.query) { for (const p of Object.values(this.panes)) if (!p.hidden) this.refreshPane(p); return; }
    const pane = this.panes[this.sec];
    if (this.sec === 'map') {
      const here = this.api.get('here');
      pane.querySelectorAll('.pl').forEach((el, i) => el.classList.toggle('here', i === here));
      this.api.chart?.update(pane);
    }
    this.refreshPane(pane);
  }

  refreshPane(pane) {
    const api = this.api;
    let moved = !pane._tidy;
    for (const rowEl of pane.querySelectorAll('[data-key]')) {
      const key = rowEl.dataset.key, def = ROWS[key];
      if (!def) continue;
      const hide = def.show ? !def.show(api) : false;
      if (rowEl.hidden !== hide) { rowEl.hidden = hide; moved = true; }
      if (hide) continue;
      if (def.enable) {
        const off = !def.enable(api);
        if (rowEl.classList.contains('off') !== off) { rowEl.classList.toggle('off', off); for (const b of rowEl.querySelectorAll('[data-seg], .switch, input')) b.disabled = off; }
      }
      if (def.type === 'seg' || def.type === 'pick') {
        const cur = String(def.type === 'pick' && this.pending[key] !== undefined ? this.pending[key] : api.get(key));
        if (def.type === 'pick') {
          const changed = cur !== String(api.get(key)), b = rowEl.querySelector('.pick-apply'), name = def.items().find(c => c.id === cur)?.label;
          const label = changed ? def.restart(name) : def.now(name);
          if (b.textContent !== label) { b.textContent = label; b.disabled = !changed; b.classList.toggle('primary', changed); }
        }
        if (rowEl._v === cur) continue;
        rowEl._v = cur;
        const bs = [...rowEl.querySelectorAll('[data-seg]')], any = bs.some(b => b.dataset.seg === cur);
        for (const b of bs) {
          const on = b.dataset.seg === cur;
          b.setAttribute('aria-checked', on);
          b.tabIndex = on || (!any && b === bs[0]) ? 0 : -1;
        }
      } else if (def.type === 'switch') {
        const on = String(key === 'fullscreen' ? !!document.fullscreenElement : !!api.get(key));
        if (rowEl._v !== on) { rowEl._v = on; rowEl.querySelector('.switch').setAttribute('aria-checked', on); }
      } else if (def.type === 'range') {
        const v = Math.round(api.get(key) * def.scale), inp = rowEl.querySelector('input');
        if (+inp.value !== v && document.activeElement !== inp) inp.value = v;
        const txt = def.fmt ? def.fmt(v) : v + def.unit;
        if (rowEl._v !== txt) { rowEl._v = txt; rowEl.querySelector('output').textContent = txt; }
        inp.style.setProperty('--f', ((+inp.value - def.min) / (def.max - def.min)).toFixed(3));
      } else if (def.type === 'locks') {
        if (!rowEl._built) { rowEl._built = true; rowEl.querySelector('.dl-slot').innerHTML = locksHTML(api.get('diffLayout')); }
        const st = api.get('lockState'), k = JSON.stringify(st);
        if (rowEl._v !== k) { rowEl._v = k; paintLocks(rowEl, api.get('diffLayout'), st); }
      } else if (def.type === 'stepper') {
        const t = api.get('pressureText');
        if (rowEl._v !== t) { rowEl._v = t; rowEl.querySelector('output').textContent = t; }
      }
      if (def.status) {
        const t = api.get(def.status) || '', n = rowEl.querySelector('.pr-st');
        if (n.textContent !== t) n.textContent = t;
      }
      if (def.infoKey) {
        const t = api.get(def.infoKey) || '', n = rowEl.querySelector('.pr-n');
        if (n.textContent !== t) n.textContent = t;
      }
    }
    if (moved) {
      pane._tidy = true;
      for (const h of pane.querySelectorAll(':scope > .pr-g')) {
        let rows = 0, shown = 0;
        for (let n = h.nextElementSibling; n?.matches('.pr'); n = n.nextElementSibling) { rows++; if (!n.hidden) shown++; }
        h.hidden = rows > 0 && !shown;
      }
    }
  }

  applyFolds() {
    for (const f of this.el.querySelectorAll('[data-fold]')) {
      const open = !!this.folds[f.dataset.fold] || !!this.query;
      f.firstElementChild.setAttribute('aria-expanded', open);
      f.lastElementChild.hidden = !open;
    }
  }

  find(on) {
    if (on === this.finding) return;
    this.finding = on;
    hideTip();
    this.el.querySelector('.pn-head').classList.toggle('finding', on);
    this.findIn.value = '';
    if (on) this.findIn.focus(); else { this.findIn.blur(); this.setQuery(''); }
  }

  setQuery(text) {
    let typed = words(text);
    const q = typed.join(' ') || text.trim();
    if (q === this.query) return;
    this.query = q;
    const hit = hay => !!hay && typed.length > 0 && typed.every(w => hay.some(h => h.startsWith(w)));
    const mark = () => {
      let rows = 0;
      for (const [id, pane] of Object.entries(this.panes)) {
        let n = 0;
        for (const rowEl of pane.querySelectorAll('[data-key]')) {
          const def = ROWS[rowEl.dataset.key];
          const ok = !q || (hit(HAY[rowEl.dataset.key]) && (!def?.show || def.show(this.api)));
          rowEl.classList.toggle('nf', !ok);
          if (ok) n++;
        }
        pane.hidden = q ? !n : id !== this.sec;
        rows += n;
      }
      return rows;
    };
    let rows = mark();
    if (q && !rows && typed.some(w => w.length > 3 && w.endsWith('s'))) { typed = typed.map(w => w.length > 3 ? w.replace(/s$/, '') : w); rows = mark(); }
    const secs = q ? SECS.filter(s => hit(s.hay)) : [];
    this.jump.innerHTML = secs.map(s => `<button type="button" class="btn" data-sec="${s.id}">${icon(s.icon)}${s.title}</button>`).join('');
    this.jump.hidden = !secs.length;
    this.none.hidden = !q || rows > 0 || secs.length > 0;
    this.hits = rows;
    this.el.classList.toggle('found', !!q);
    this.panesEl.scrollTop = 0;
    this.applyFolds();
    this.api.tuning.setOpen(this.isOpen && !q && this.sec === 'tuning');
    this.invalidate();
    this.refresh();
  }

  setValue(key, v) {
    if (key === 'fullscreen') { this.runAction('fullscreen'); return; }
    const def = ROWS[key];
    if (def?.type === 'seg' && typeof def.options[0][0] === 'number') v = +v;
    if (def?.type === 'pick') { this.pending[key] = v; this.refresh(); return; }
    this.api.set(key, v);
    this.refresh();
  }

  runAction(a) {
    if (a === 'fullscreen') {
      const d = document, done = () => { const r = this.el.querySelector('[data-key="fullscreen"]'); if (r) r._v = undefined; this.refresh(); };
      if (d.fullscreenElement) Promise.resolve(d.exitFullscreen?.()).catch(() => {}).then(done);
      else Promise.resolve(d.documentElement.requestFullscreen?.({ navigationUI: 'hide' }))
        .then(() => this.api.device() === 'touch' ? screen.orientation?.lock?.('landscape') : navigator.keyboard?.lock?.(['Escape']))
        .catch(() => {}).then(done);
      return;
    }
    if (a.startsWith('pickApply:')) { const k = a.slice(10); if (this.pending[k] !== undefined) this.api.restartWith(k, this.pending[k]); return; }
    if (a === 'resetSettings') { this.api.set('resetSettings', true); this.invalidate(); }
    else this.api.action(a);
    this.refresh();
  }

  invalidate() { for (const r of this.el.querySelectorAll('[data-key]')) r._v = undefined; }

  onClick(e) {
    const t = e.target.closest('button');
    if (!t || !this.el.contains(t)) return;
    const d = t.dataset;
    if (d.sec) return this.show(d.sec);
    if (d.act === 'close') return this.close();
    if (d.act === 'find') return this.find(!this.finding);
    if (d.foldT !== undefined) {
      const id = t.closest('[data-fold]').dataset.fold;
      this.folds[id] = !this.folds[id];
      storage.set(FOLD_KEY, JSON.stringify(this.folds));
      this.applyFolds();
      return;
    }
    if (d.act === 'pause') { this.api.setPaused(!this.api.paused()); this.renderPause(); return; }
    if (d.act === 'recover') { if (!this.fixed || !e.detail) this.api.recover(); this.fixed = false; return; }
    if (d.info !== undefined) return;
    if (d.chart !== undefined) { this.api.chart.go(e); this.refresh(); return; }
    if (d.loc !== undefined) { if (t.closest('.chart') && this.api.chart.dragged()) return; this.api.teleport(+d.loc); this.refresh(); return; }
    if (d.seg !== undefined) return this.setValue(t.closest('[data-key]').dataset.key, d.seg);
    if (d.lock !== undefined) { if (t.getAttribute('aria-disabled') !== 'true') { this.api.set('lock', d.lock); this.refresh(); } return; }
    if (t.classList.contains('switch')) {
      const row = t.closest('[data-key]');
      if (!row) return;
      const k = row.dataset.key;
      return this.setValue(k, k === 'fullscreen' || !this.api.get(k));
    }
    if (d.action) this.runAction(d.action === 'pickApply' ? 'pickApply:' + t.closest('[data-key]').dataset.key : d.action);
  }

  get section() { return this.sec; }

  open(sec) {
    if (this.api.locations.length !== this.locCount) {
      this.locCount = this.api.locations.length;
      this.panes.map.querySelector('.pl-list').outerHTML = this.rowHTML({ type: 'places' });
    }
    if (sec) this.show(sec, false);
    if (this.isOpen) return;
    this.isOpen = true;
    this.el.hidden = false;
    document.body.classList.add('panel-open');
    this.show(this.sec, false);
    this.api.onOpen?.(true);
  }

  close() {
    if (!this.isOpen) return;
    hideTip();
    this.find(false);
    this.isOpen = false;
    this.el.hidden = true;
    this.pending = {};
    this.el.classList.remove('kbnav');
    document.body.classList.remove('panel-open');
    this.api.tuning.setOpen(false);
    if (document.activeElement && this.el.contains(document.activeElement)) document.activeElement.blur();
    this.api.onOpen?.(false);
  }

  toggle(sec) {
    if (this.isOpen && (!sec || sec === this.sec)) this.close();
    else this.open(sec);
  }

  show(id, focus) {
    if (!SECS.some(s => s.id === id)) return;
    hideTip();
    this.sec = id;
    storage.set(LAST_KEY, id);
    this.find(false);
    for (const b of this.el.querySelectorAll('.pn-tab')) {
      const on = b.dataset.sec === id;
      b.setAttribute('aria-selected', on);
      b.tabIndex = on ? 0 : -1;
    }
    for (const [k, p] of Object.entries(this.panes)) p.hidden = k !== id;
    this.api.tuning.setOpen(this.isOpen && id === 'tuning');
    this.invalidate();
    this.renderHead();
    this.refresh();
    this.panes[id].scrollTop = 0;
    const tab = this.el.querySelector(`.pn-tab[data-sec="${id}"]`);
    tab.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (focus) tab.focus();
  }

  cycle(dir) {
    const i = SECS.findIndex(s => s.id === this.sec);
    this.show(SECS[(i + dir + SECS.length) % SECS.length].id, true);
  }

  update(dt) {
    if (!this.isOpen) return;
    if ((this.refreshT -= dt) > 0) return;
    this.refreshT = 0.2;
    this.refresh();
  }

  focusables() {
    return [...this.el.querySelectorAll('.pn-tab[aria-selected="true"], .pn-acts button, .pn-jump button, [data-pane]:not([hidden]) button, [data-pane]:not([hidden]) input, [data-pane]:not([hidden]) select')]
      .filter(el => el.tabIndex >= 0 && !el.disabled && !el.closest('[hidden]') && el.offsetParent !== null);
  }

  moveFocus(dir) {
    hideTip();
    const list = this.focusables();
    let i = list.indexOf(document.activeElement);
    if (i < 0) { (list.find(el => this.panes[this.sec].contains(el)) || list[0])?.focus(); return; }
    const next = list[Math.max(0, Math.min(list.length - 1, i + dir))];
    if (next) { next.focus(); next.scrollIntoView({ block: 'nearest' }); }
  }

  adjust(dir, el) {
    if (!el || !this.el.contains(el)) return;
    if (el.classList.contains('pn-tab')) { this.cycle(dir); return; }
    if (el.dataset.seg !== undefined) {
      const opts = [...el.parentElement.querySelectorAll('[data-seg]')];
      const n = opts[Math.max(0, Math.min(opts.length - 1, opts.indexOf(el) + dir))];
      this.setValue(el.closest('[data-key]').dataset.key, n.dataset.seg);
      n.focus();
      return;
    }
    if (el.type === 'range') {
      el.value = +el.value + dir * +el.step;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (el.classList.contains('switch')) { const k = el.closest('[data-key]').dataset.key; if (!!this.api.get(k) !== dir > 0) this.setValue(k, dir > 0); return; }
    this.moveFocus(dir);
  }

  typePlace(digit) {
    const n = this.api.locations.length, first = this.placeDigit;
    const go = k => { if (k >= 1 && k <= n) { this.api.teleport(k - 1); this.refresh(); } };
    clearTimeout(this.placeTimer); this.placeDigit = null;
    if (first != null && first * 10 + digit <= n) { go(first * 10 + digit); return; }
    if (digit >= 1 && digit * 10 <= n) {
      this.placeDigit = digit;
      this.placeTimer = setTimeout(() => { this.placeDigit = null; if (this.isOpen && this.sec === 'map') go(digit); }, 600);
    } else go(digit);
  }

  handle(ev) {
    if (!this.isOpen) return false;
    if (ev.type === 'key') {
      const dg = /^(?:Digit|Numpad)([0-9])$/.exec(ev.e.code);
      if (dg && this.sec === 'map' && !this.query) { this.typePlace(+dg[1]); return true; }
      return false;
    }
    const btn = ev.btn, el = document.activeElement;
    this.el.classList.add('kbnav');
    if (btn === 'up') this.moveFocus(-1);
    else if (btn === 'down') this.moveFocus(1);
    else if (btn === 'left' || btn === 'right') this.adjust(btn === 'right' ? 1 : -1, el);
    else if (btn === 'accept') { if (el && this.el.contains(el)) el.click(); else this.moveFocus(1); }
    else if (btn === 'back' || btn === 'menu') this.close();
    else if (btn === 'prevTab') this.cycle(-1);
    else if (btn === 'nextTab') this.cycle(1);
    return true;
  }
}
