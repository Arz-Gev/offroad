# Offroad

Three.js + Rapier off-road sandbox: a procedural Defender 110 (built from `reference.webp`), a G-Class, a Lancia Delta and a BTR-80 8x8 armoured personnel carrier with a working turret.

```
npm install
npm run dev        # http://localhost:5174
npm run simtest    # headless physics checks (settle, accel, brake, slope, climb, turn, manual, cars, btr)
```

See **DEVNOTES.md** for conventions, baselines, known traps and testing, **TASKS.md** for the open work list.

## Controls
**Esc** (gamepad **Menu**) opens the side panel and pauses the game (Game > Pause in the menu turns that off). Its sections come in three groups. **Vehicle**: **Car** (pick a car, engine, lights), **Driving** (gearbox, 4×4 and tyre pressure, assists), **Tuning** (Tab). **World**: **Map** (P: pick the map, teleport to its places), **Weather** (time of day, weather, fog), **Friends** (multiplayer: Invite copies a link, and whoever opens it drives next to you, peer to peer, no server). **Settings**: **Graphics**, **Camera**, **Sound**, **HUD** (with the units and what each HUD icon means), **Controls** (H) and **Game** (pause, reset). The magnifier at the top searches every section at once. The ⓘ next to a setting explains it. Its pause button pauses; so does switching to another window. Settings are saved in the browser.

| Keyboard | Gamepad | Touch | Action |
|---|---|---|---|
| W / ↑ · S / ↓ | RT · LT | Gas · Brake pedals | Throttle · brake (automatic: hold brake at a stop to reverse) |
| A D / ← → | Left stick | Left thumb slides (or tilt) | Steer |
| Space | A | HB | Handbrake |
| Shift | LB | Clutch (shown when needed) | Clutch (manual with auto-clutch off) |
| E · Q | RB · X | ▲ · ▼ | Shift up · down (automatic: selector P R N D) |
| M | View |  | Automatic ⇄ manual |
| K |  |  | Auto-clutch on / off |
| T | D-pad ↓ | Vehicle → Range | Transfer case high / low (stop first) |
| X | D-pad ← | Vehicle → Centre diff | Centre diff lock |
| Z | D-pad → | Vehicle → Lockers | Axle lockers: rear → front + rear → off |
| [ · ] |  | Vehicle → Tyres − · + | Tyre pressure down · up |
| I | Left stick click | Vehicle → Engine | Start engine |
| O |  |  | Stop engine |
| L | D-pad ↑ | Vehicle → Lights | Headlights off / low / high |
| J |  |  | Extra lamps (light bar, driving lamps, searchlights), on a car that has them |
| G |  |  | Hazard lights |
| R | B | Recover | Recover (back on the wheels) |
| C | Y | Cam | Camera: chase, cockpit, hood, wheel, orbit |
| Mouse drag · wheel | Right stick | Drag the view · pinch | Look around · zoom |
| N |  |  | Time of day: day, dusk, night |
| P |  |  | Places (teleport; type a place's number to go there) |
| H |  |  | Controls list |
| V |  |  | Sound on / off |
| U |  |  | Chassis panel: wheel loads, travel, slip, lean |
| F3 or ` |  |  | Telemetry |

**BTR-80 turret** (Turret group in the Controls list): **right mouse** (touch **Sight**) toggles the gunner's sight; click in it and the mouse turns the turret and the gun at the hand-wheel speeds; mouse wheel zooms. The **arrows** (or numpad 8 2 4 6) turn the turret and the gun in any camera, so on the BTR you drive with **W A S D**; gamepad: right stick in the sight. **Left mouse** or **Enter** (gamepad right stick click, touch **Fire**) fires, **1** switches between the 14.5 mm KPVT and the coaxial 7.62 mm PKT. Every round is a tracer. Belts and reloads are shown in the gun panel.

Browser shortcuts (Cmd/Ctrl/Alt combinations, F5, F11, F12) are never captured.

**Phones and tablets**: on-screen controls appear as soon as you touch the screen (Menu → Controls → Touch screen: auto / on / off, thumb or tilt steering). Left thumb steers, right thumb works the pedals (analog: higher up the pedal is more), ▲ ▼ shift, the **Vehicle** button next to the menu holds range, diff locks, 2WD / 4WD, engine, lights, tyres and tuning. Drag the view to look around, pinch to zoom. Phones and tablets get the **Mobile** graphics preset: no anti-aliasing, shadows, ambient occlusion or grass, medium ground shading, and a pixel density that sets itself between 100 and 150 % to hold 45–60 fps. Best in landscape. The fullscreen button next to Menu (it pulses until you first use it) goes full screen on Android, tablets and desktop; on iPhone it explains Share → Add to Home Screen, which then starts full screen.

## What is simulated
- **Chassis**: Rapier rigid body. **Solid beam axles** (front + rear) with heave + roll DOF, own mass and inertia, coil springs, digressive dampers, bump stops, droop limits, anti-roll bars → real articulation and wheel hop.
- **Tyres**: 39-ray fan per wheel (3 rows across the tread) gives contact point/normal/deflection, so tyres climb steps and rocks. Radial spring/damper depends on pressure (6–38 psi); transient slip (relaxation length) + Pacejka-style combined slip; load sensitivity; surface types (dirt, grass, rock, mud, sand, wood, concrete). Tyre mesh squashes against the contact plane in the vertex shader (flat patch + sidewall bulge). Side-impact cylinders stop rocks passing through sidewalls.
- **Drivetrain**: 4.6 V8 torque curve, idle governor, stall + starter, rev limiter, engine-braking/pumping losses. Manual 5-speed with clutch (or auto-clutch) and rev-match/grind logic; 6-speed automatic with torque converter, lock-up and shift schedule. LT230-style transfer case (high/low), lockable centre diff, front/rear lockers, transmission handbrake on the rear prop, ABS. Solved as velocity constraints (PGS). Engine torque rock and axle wrap feed back into the chassis.
- **Audio**: procedural cross-plane V8 (AudioWorklet), gravel/skid/mud/wind, transfer whine, gear grind. No suspension or impact sounds yet.

## Maps
Menu > Map picks one (the game restarts on it). **Endless**: a world with no edge, made as you drive, with roads, lakes, huts, quarries and lookouts; places you find are added to Places. **Classic** (the default):
1 km procedural terrain inside mountain ranges that run on to the horizon. You start in the proving ground: a loop course from a start gate (a wading basin, whoops, logs, a rocky corner, washboard, a timber bridge and a two-rail track bridge over a ditch, gravel corners with tyre walls, a mud hole) round a test hill (a paved 30° ramp between concrete walls, a 35° rock face, a 20° side slope, a flag on top) and a yard of stations: A axle twister, B rock garden, C concrete steps, D seesaw. Next to it the original core: trail loop + branch with ruts and a mud hole, and a big hill. Around it: a 2.5 km outer trail loop past a lake, a stream with a ford, meadows with a ruined hut, an old quarry, a pine forest, and a spiral track up a lookout peak. P opens the places. Graphics quality (Auto/Low/Medium/High/Ultra) and resolution scale are in the Graphics section.

## Credits
- Multiplayer: [Trystero](https://github.com/dmotz/trystero) (MIT).
- Mercedes-Benz G-Class 2021 model: [ItsDiyor on Sketchfab](https://sketchfab.com/3d-models/1768618c049b49fcb0d09a86d6f67c8d), CC BY 4.0. Wheels split off, compressed and re-framed for the game (`public/models/gclass2021.glb`).
- Lancia Delta HF Integrale Evo 2 model: [TARANTULA on Sketchfab](https://sketchfab.com/3d-models/85614131e0dc4613a948472aaa935fc7), CC BY 4.0. Same treatment (`public/models/lancia-delta.glb`).
- BTR-80 model: ["BTR 80" by Goga.Danelia on Sketchfab](https://sketchfab.com/3d-models/2980ab7cbc4d41b7893e3233e9dcc1ce), CC BY 4.0. Scaled, wheels, tyres and the suspension parts split off, compressed (`public/models/btr80.glb`; steps in `assets-src/btr80/`).
- Muzzle flashes: real photos, keyed in `assets-src/muzzleflash/`: "Muzzle flash VFX" 1–5 by ZunterPHOTO on Wikimedia Commons (CC0) and "Light 'Em Up" by the US Marines (public domain).
- Ground textures (`public/ground/`): photo scans from [Poly Haven](https://polyhaven.com/textures), CC0: [Forest Ground 01](https://polyhaven.com/a/forrest_ground_01) (recoloured for the meadows), [Rocky Trail 02](https://polyhaven.com/a/rocky_trail_02), [Rock Face 03](https://polyhaven.com/a/rock_face_03), [Brown Mud 02](https://polyhaven.com/a/brown_mud_02), [Rocky Trail](https://polyhaven.com/a/rocky_trail), [Forest Ground 03](https://polyhaven.com/a/forrest_ground_03), [Brown Mud Dry](https://polyhaven.com/a/brown_mud_dry) and [Aerial Rocks 02](https://polyhaven.com/a/aerial_rocks_02), packed by `tools/ground-textures.py`.
- Leaf and plant textures (`public/leaves/atlas.webp`): generated with an AI image model (GPT Image), cut out and packed into one atlas for the game.
- Proving ground textures (`public/park/`): photo scans from [Poly Haven](https://polyhaven.com/textures), CC0: [Dirty Concrete](https://polyhaven.com/a/dirty_concrete), [Brushed Concrete 03](https://polyhaven.com/a/brushed_concrete_03), [Weathered Planks](https://polyhaven.com/a/weathered_planks), [Pine Bark](https://polyhaven.com/a/pine_bark) and [Container Side](https://polyhaven.com/a/container_side), packed by `tools/park-textures.py`.
- Birds, crickets and the owl (`public/sfx/`): recordings from Freesound, all CC0, trimmed, levelled and looped for the game: blackbird phrases by [tinga](https://freesound.org/people/tinga/sounds/189526/), [chaffinch](https://freesound.org/people/urupin/sounds/122618/) by urupin, [robin](https://freesound.org/people/Andrew.soundscape/sounds/671058/) by Andrew.soundscape, [skylark](https://freesound.org/people/squashy555/sounds/244357/) by squashy555, [dove](https://freesound.org/people/D4XX/sounds/607224/) by D4XX, [cuckoo](https://freesound.org/people/_o_utofbounds/sounds/841810/) by _o_utofbounds, tawny owls by [faxfaxfax](https://freesound.org/people/faxfaxfax/sounds/655380/) and [Breviceps](https://freesound.org/people/Breviceps/sounds/465697/), nightingales by [ollytc](https://freesound.org/people/ollytc/sounds/632259/) and [qubodup](https://freesound.org/people/qubodup/sounds/854987/), crickets by [C-V](https://freesound.org/people/C-V/sounds/521129/) and [SamuelGremaud](https://freesound.org/people/SamuelGremaud/sounds/436999/).

## License
The code is [MIT](LICENSE): use it, fork it, change it, ship it. The third-party models, images, textures and sounds above keep their own licenses.
