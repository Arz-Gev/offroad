# Cars: the cars, their models, cockpit, lamps, tuning, the BTR-80

How to add a car: `src/cars/README.md`. Every car is a file in `src/cars/`, listed in `index.js`; `vehicle/carParams.js` `makeCarParams(id)` builds any of them. Shared code never checks which car it is.

## Cars

- **Each car must feel like itself** (player): copying the Defender's chassis onto the G-Class and Lancia fixed their ride and was rejected. Ride comfort comes from trail-friendly travel and pressures; character from weight, inertia, engine, steering ratio, bars and tyre grip.
- **Tyre sizes are absolute** (`tyreRadius` / `tyreWidth` in `tire.js`, calibrated on the Defender's 33"), 0.5" steps.
- **Setups** are stored per car (`offroad.tuning.v1.<car>`, the Defender keeps the bare key); `tuning.useCar(id)` runs first in `main.js`. Migrations live in `fill` in `tuning.js` (setup `v`, a car's `suspensionV` drops an older suspension section).
- **Tuning panel with more than two axles**: front / rear readouts are the first and last axle. The panel's BTR top speed and 0–60 are a little slower than the physics on purpose (the estimate includes `hubDragV`).
- **Imported models** (`model/shell.js`): the shell's wheels go into our wheel groups; own tyres don't squash; transmission glass becomes plain alpha (transmission costs a second scene render); `realBlack` fixes the dark cabins. `physics.archTop` is measured with rigview `measureArches()`.
- **Lights per car**: J is "aux" (extra lamps) everywhere in code; only `look.lightBar` keeps its name. A light bar beam exists only where the car has a bar (`look.lightBar`); other extra lamps come from `look.lamps.aux` and `look.searchlights`.
- **G-Class** (front double wishbones, rear beam) and **Lancia** (struts all round): springs at the wheel track give much more roll stiffness than inboard beam springs, so the independent axles carry little or no bar (the G-Class's rear beam bar is stiffer instead). Lancia: lower roll centres rolled the outer wheels onto the bump rubbers in every trail corner; more travel or stiffer springs brought back floor strikes and a rollover at 85 km/h; with the Defender's `stallK` its 2.0 stalled in D. Its inner rear wheel lifting in a hard slalom is intended (rally Delta).
- **Static ride**: the Defender's and G-Class's front springs sit at ~40 % of travel; the Lancia and BTR at about half. Stiffer springs to reach 40 % were tried and rejected on the Lancia (its low floor hits crests at 70+; `raise` is clearance, not travel) and the BTR (less droop, worse wheel loads on diagonal blocks). `node tools/suspcheck.mjs` prints the numbers.
- The BTR-82A the player asked for has no downloadable model; that's why the game has the BTR-80.
- **Rejected model, don't download again**: Toyota Land Cruiser J200 (David_Holiday): SketchUp-style export, no textures, most surfaces doubled with a dark see-through copy, tyres in hundreds of pieces.

## BTR-80

- **Model** (`public/models/btr80.glb`; prep config and commands in `assets-src/btr80/`): `tools/prepcar.mjs` handles N wheels (corners `<axle><L|R>`), holder node at each measured hub, tyre material split out (`tire_<k>`), suspension parts split out of the hull by bounding boxes. The physics hub path follows design curves, so the arms stretch a few cm over the travel.
- Steers its first two axles about one centre (`steer.centreZ`, Ackermann); centre-diff groups 1+3 / 2+4 like the real transfer case.
- **Turret and guns** (`turret.js`, `weapons.js`): rounds are point masses with quadratic drag (`k` from the published retained velocity), ray cast per step, ricochet at glancing angles, recoil impulse at the trunnion. Every round is a tracer (a game choice).
- **Muzzle flash**: real photographed flames (`public/fx/muzzle-*.png`, from `assets-src/muzzleflash/`); the strip along the bore must be `DoubleSide`. **Flash light**: a spot and a point glow that stay in the scene at intensity 0 (no recompile), dim by day (`FLASH_DAY`), no shadows (texture units: `notes/rendering.md`).

## Model, cockpit, lamps

- **Files**: `src/vehicle/model/index.js` builds a car's model from its look; the Defender's procedural body is in `model/defender/` (`dims.js` measured off `reference.webp`: 2.794 m wheelbase = 459 px in the side view).
- **Defender arches** (`model/defender/arches.js`): over the tread the crown stays within 4 mm of `ARCH_TOP` (`measureArches()` 1.008). Cabin parts stay inboard of the rear tub walls (|x| < 0.555 from z 0.88).
- **Defender lamps**: the projector is the head lens; the bumper's spot and fog lamps use `driveLens` (`userData.noPair`: they glow with the aux lamps but `lampPairs` skips them).
- **Defender running gear** (`chassis.js`, `axles.js`, shared ends in `RG`; the body source's `axle` replaces `beamAxle.js` for this car only): drawn where the real truck has them, not at the physics' `springTrack` / `damperTrack`. The front wheel, hub, disc and caliper steer with the swivel about one axis through the ball and the contact patch, so the tyre stays on the physics' contact; props, handbrake drum and discs turn with the wheels through `finalDrive`. Colliders `Chassis rails`, `Rear frame`, `Fuel tank` follow the frame.
- **Greenhouse tumblehome**: everything above the waist is built straight, then `warpGroup(gh, tumblehome(WAIST, k))` scales x by height. Build greenhouse parts at their straight positions. Extrude helpers keep outlines exact (`bevelOffset = -bevel`): draw profiles at final size.
- **Materials** (`materials.js` patches stock materials, `customProgramCacheKey` per option set): `dirt` needs merged geometry in body space (`mergeStatic`); glass and chrome get extra env reflection (`uEnvSpec`), paint stays below 1 (the sky washes red out at grazing angles); glass back faces reflect almost nothing (the env horizon showed as a line inside the cabin); from the driver's seat the glass all but stops reflecting (`shared.uInside`: it mirrored the sky as a grey veil over the view); `grain` is a bump height in metres (~0.1–1 mm), and its normalize must be guarded (a NaN pixel is spread over the screen by bloom); `tread` is the chequer plate's diamonds (object x/z: level plates only).
- **Cabin trim** is lit much the same whichever way it faces (`giCabin`), and black trim is a dark grey of 2–3 %: darker, or lit by the probe alone, the dash and wheel were a black cut-out in daylight.
- **Cockpit eye lines** (from the Defender's cockpit eye): windscreen −24° … +10°; steering-rim top at the screen base, 21–25° below the eye line; dials 26–34°, between rim and wheel boss (35°). The binnacle sits on the fascia's front edge (inside the dash shelf its top cut the dials). Keep the housing face behind the dial discs (z-fighting). Recheck these eye lines if you move anything.
- **Car batches** (`model/batched.js`): the car's parts that share a material are one `BatchedMesh` each, and the meshes stay as stand-ins on no layer. Move, hide or scale the stand-ins, never the batches. Not batched: transparent materials and meshes with their own depth material (the deforming tyres); a new per-mesh shader uniform needs the same.
- **Lamps** (`lamps.js`): ground irradiance from a lamp at height h is `I·h/r³`, so a plain cone blows out the near ground; every beam is a spot with a half-float cookie (`SpotLight.map`) that encodes I(elevation, azimuth).
  - The cookie projects through the spot's shadow camera; outside it the light is *not* masked, so keep `shadow.focus = 1` and far = distance.
  - One head spot (ahead of the bumper, so no truck geometry is in its frustum) is the only shadow caster, updated only while the head lamps are on. No point lights: every light is evaluated per pixel on all terrain even at zero intensity.
  - Lamp output is scaled against the scene's ambient level, by day only (`VehicleView.ambientLevel`, `1 - darkness`): daytime headlights paint no pool, and the night lamps are as tuned.
  - Vertical surfaces 10–20 m ahead get ~100× the ground irradiance: `lamps.js` patches the spot loop of `lights_fragment_begin` with a soft shoulder (`LAMP_KNEE`). It coexists with the world's `if (directLight.visible)` wrap of the same loop. Retune the knee if night exposure changes a lot.
  - **Lamp pairs**: a beam is one spot for two lamps, but wet ground and paint mirror the source, so one spot put the glint between the lamps; the spot loop lights each pixel half from each lamp (`lampPairs`, `tkLampPair`). The rear spot is aimed nearly level and wide: aimed at the ground, its own hot spot made the glint ~3 m behind the car.
  - **Testing beams**: hide the terrain and props, add a flat 400 m plane with posts at the truck's pose, shoot top-down and cockpit views.

## Tuning panel

- **Files**: `vehicle/tuning.js` (schema, `STOCK` built from the car's file, `applySetup`, `analyze`, `RANGES`), `tuningPanel.js`, `colliderView.js` (Show physics, Show suspension), `dyno.js` + `dyno.worker.js`. A new stock setup goes into the car's file (`src/cars/<id>.js`).
- `applySetup(P, setup)` writes into the existing params, so Vehicle, Drivetrain and the view see changes on the next step. Tyre radius and lift are eased (`morphGeometry`), spring rates and mass blend over ~0.5 s: step changes launched the body at 1 g. Mass, COM and inertia are rebuilt in place (`setAdditionalMassProperties`), chassis boxes and wheel cylinders recreated on the same body. Physics geometry lives on the vehicle (`vehicle.R`, `axle.droopY`); the view and overlay read those, not `P`.
- **Lift** lowers `droopY`, so body, colliders and COM rise together and arch room grows.
- **Defender colliders** are fitted to the visible body; an invisible low nose box was why it couldn't climb steep ramps. Left out on purpose: D-ring shackles (they swing on their pins) and the rubber mud flaps. Its axle parts (`gear`) and `frame` stops are fitted to `model/defender/axles.js` and `chassis.js`: refit them when those move (`Show physics` draws both). The spare-wheel box doesn't scale with tyre size.
- **Measure 0–100**: a worker builds its own Rapier world (flat dirt strip) and a `Vehicle` from a copy of the live params; no steering (a lane-keeping correction scrubbed the tyres and doubled the time).
- Closed panel and both overlay switches off cost nothing per frame; Show suspension alone skips the contact queries.

## Tools

- `tools/prepcar.mjs in.glb out.glb '{"scale":1,"flip":true,"hubY":0.3955,"R":0.4015,"wheels":[[x0,x1,zc],...]}'`: bakes the vehicle frame into a downloaded GLB and splits the wheels off (`wheel_<corner>`, `hub_<corner>`); prints the body outline per 10 cm and the wheel numbers for the car's file. `scale` turns source units into metres, `flip` if the source faces +z, a wheel is its tyre's x range and z centre. Corners: FL FR RL RR, or by axle `1L 1R 2L ...`.
- `tools/cutparts.mjs in.glb out.glb '{"parts":[{"name":"steering_wheel","box":[[x0,x1],[y0,y1],[z0,z1]]}]}'`: moves the pieces inside a box into a node of their own (steering wheel, gear lever, lamp glass; `material` takes only that material's pieces). `LIST='[cx,cy,cz,r]' node cutparts.mjs in.glb` lists the pieces near a point.
- Both need, in a scratch folder outside the repo: `npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer gl-matrix`.
- `tools/rigview.html?car=<id>`: a car model on its own, posed by a fake physics state (`pose`, `isolate`, `hide`, `turret`, `rays`, `measureArches()`). `tools/modelview.html`: a GLB from fixed views.
- Physics checks for a car (`suspcheck`, `cardyno`, `difftest`, `simtest cars`): `notes/physics.md`.
