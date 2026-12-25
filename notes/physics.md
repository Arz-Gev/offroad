# Physics: vehicle, tyres, drivetrain, colliders

## Conventions

- **Vehicle frame** (physics and model): `+x` right, `+y` up, **`-z` forward**. `y = 0` is the ground at static ride height on the stock setup (bigger tyres and lift raise the body: `rideRaise`), `z = 0` mid-wheelbase.
- **Wheel spin** `ω > 0` = rolling forward = rotation about `-x`. Tyre torque on the wheel is `-Fx * Re`.
- **Axle roll** `phi > 0` = right side up = rotation about body `+z`. Axle compression `c` is measured at the springs (`springTrack`), not at the wheels.
- **Steer** `+1` = right. Wheel yaw rotation is `-steer` about `y`.
- **N axles**: wheels `2a` (left) and `2a+1` (right) of axle `a`, front to back.
- **Rapier heightfield**: `heights[ix * (N+1) + iz]`, columns = x, rows = z, centred on the collider. Each cell is split along the diagonal **(x1, z0)–(x0, z1)**. `terrainView.js` and every shader that reads the physics heights use the same split; if they differ, wheels float or sink.
- Rapier scene queries see colliders only after a `world.step()`. Wheel rays exclude the vehicle's own body (this also excludes the wheel side cylinders).

## How it is built, and why

- Rapier at **240 Hz** (`H` in `main.js`); each step `Vehicle.step()` casts the ray fans once, then runs **4 substeps** (960 Hz) and applies the averaged forces. Tyre relaxation and the damper terms are stable only because of 960 Hz: raise substeps if you add stiffness.
- **Axle DOF** uses absolute velocities (`vz`, `Om`); body-relative rates are `vz - vMountU`, `Om - rollRateBody`. Unsprung gravity along `up` is cancelled on the Rapier body, because the axle DOF carries it.
- **Force split**: the tyre force along body-up goes into the axle DOF, the rest acts on the chassis at the hub (roll centre at axle height, panhard rod). The roll moment from side force at the patch goes into the axle roll; that is what lets the truck corner at 1 g without tipping.
- **Independent corners** (`Vehicle.cornerSubstep`): one DOF per wheel; `rcHeight` sets the side force's share into the corner (`q = rc / (track/2)`), the rest goes to the body at the patch. An independent car's anti-roll bar is N/m at the wheels, a beam axle's is N·m/rad; `suspcheck.mjs` and the tuning panel count an independent bar as `arb · track²`.
- **Tyre model** (`tire.js`):
  - Deflection `ux`, `uy` is clamped by the steady-state slip so a spinning wheel can't wind up; a low-speed damper stops parked trucks oscillating.
  - Radial damping (`tireRadialDamping`) grows when aired down and when creeping. The shocks do ~10× more, so it matters mostly for the heavy BTR.
  - Load sensitivity: the peak slip angle grows as `Fn^0.35` (`latPeak`), so cornering stiffness ~`Fn^0.65`; without it load transfer cost no grip and weight split and bars barely changed the balance. It is relative to `P.tire.fnRef` (the 33" tyre's load): without that the BTR's tyres lost a quarter of their μ and it couldn't stand on 30°.
- **Contact patch** (`Vehicle.castContact` / `integrateTyre`): the tread band is stiff (`TIRE_BELT`): without it a step edge cut into the tyre and gave big acceleration spikes. Costs ~0.55–0.75 ms per physics step for 4 wheels.
- **Tilted tyres and hard landings**: a tyre squashed onto its rim gives back only `RIM_GIVE_BACK` of the strike; the tilted ground normal is `n_wheelplane·√(1−s²) + axle·s` (exact for a plane; the cheaper approximation let side grip hold a rolled truck up on its tyre shoulders); the outer ray rows add the tread overhang × s, else the downhill edge sank unfelt.
- **Physics ground = drawn ground**: terrain rays and `surfaceHeight` must agree to fractions of a mm. A boulder's collider is the convex hull of its vertices and the drawn rock is pushed out onto that hull (`windowBake.js` `rockShape`, classic `maps/classic/bake.js`), so tyres don't float over dents. Hull above mesh: median ~0.1 mm, 90 % ~8 mm, 99 % ~29 mm; much more means the push-out broke.
- **Drivetrain**: open diffs need no special code (the gear row with `-G/4` per wheel already splits equally). Torque reactions: body gets `-(Ie*αe + Tprop_f + Tprop_r)` about `+z`, each axle `+Tprop` (launch roll, axle wrap); sign follows a crank turning clockwise seen from the front.
- **Drive layouts** (`drive.layout`, `driveLayout(P)`; the fields are in `src/cars/README.md`): with several handbrake axles each needs its own row: one row on the mean let the groups counter-rotate through the centre diff and held nothing. In difftest the Lancia with TC off at full throttle on split grip yaws round: expected (its Torsen and coupling spin the dirt wheels too; a driver would lift).
- **Handbrake**: rear brake plus a standstill hold on the transfer output (`brakes.handbrakeHold`, fades out by 2 m/s), so an open centre diff can't let the front pull away. **2WD** (F): `drivetrain.rwd`, high range only, forces the centre lock off; `wheelMean()` follows the driven wheels.
- **Handling balance**: mild understeer (~1.9°/g at the road wheels on dirt; lifting off at the limit tucks the nose in a little and settles) that comes from real parts, not a stability aid: tyre load sensitivity, front weight share, front roll-stiffness share a little above it, steering compliance (`Vehicle.steerCompliance`), rear roll steer (`rollSteer`). Yaw inertia includes the axles. Roll damping matters: at ζ≈0.2 the truck rocked itself onto two wheels.
- **Traction control** (`vehicle.tc`, Y) brakes any wheel faster than the ground under it so open diffs send torque to wheels with grip; full authority below ~30 km/h. Its cap scales with `P.brakes.front` (a fixed cap let eight spinning BTR wheels sit on a 30° ramp forever). Rolling backwards with wheels driven forwards counts as wheelspin, so TC brakes them and the vehicle slides on: gradient tests climb from a run-up, like real ones.
- **Auto upshift** uses `min(wheel speed, ground speed)` (else it upshifts while the wheels spin in the rock garden). Manual-only cars (`P.manualOnly`) get `autoShift`: at full throttle it upshifts only if the next gear still accelerates (else a 30° climb in 1st low shifted at the governor and bogged).
- **Driveline losses** `P.tire.hubDragV` (BTR: hub reductions, eight wheel drives): without it the BTR ran to its governor well past its real top speed.
- **Running gear contacts** (`gear.js`; car data `axles[i].gear`, `frame`): axle parts are balls and capsules in the axle frame (`link`: axle point to chassis point; `steer`: ends turn with the knuckle about the tilted kingpin), not Rapier colliders. Each step they are queried (heightfields sampled in JS from the collider's own heights, everything else with `contactShape`), and a penalty contact (spring-damper, bristle friction with `SURFACES[].steel`) acts on the axle heave and roll in the substeps; the in-plane force and the pitch / yaw moments go to the body, a link's force splits by lever rule between axle and chassis pivot. A collider on the body moved with the axle (like the wheel side cylinders) pushes the whole truck instead of the axle: high-centred, the springs would droop and the body ride on the rock.
- **Frame stop**: axle parts against the body-frame `frame` boxes are an internal contact (axle down, body up), the metal-to-metal limit when `travel` is set beyond the room under the chassis. `frameTravel(P, axle)` gives it (static, no roll); stock travel stops a few mm before it.
- **Tyre stop** (`tyreRoom.js`, car data `room`): per wheel and (axle roll, steer) node, the axle heights where the tyre overlaps the body. Only the arch above the wheel, taken with the wheel straight, pushes it down, with rub drag: side contact (walls, rails, spring plates) starts deep inside an overlap and kicked the axle with the full 80 kN. The steering lock is one fixed angle per setup (where the tyre touches at ride height) and clamps the steering target; a lock that followed the axle yanked the wheels back up to 20° in one step on every bump. So a tyre at full lock may cut into the inner body while the axle is up. Axle-side parts (`seg`, link `fr` < 0.5) only limit steering.

## Traps

- **Wheel side cylinders must never touch the terrain heightfield.** They are teleported to the hub every step, so ground contact is a huge impulse on the whole truck (10–37 g spikes, the "pogo stick" ride). Heightfields are `GROUP_GROUND`; the cylinders filter it out and only hit rocks, logs and trees.
- **Don't fix understeer with rear roll stiffness.** Moving roll stiffness to the rear once made the rear-heavy truck nearly neutral and it spun on lift-off at speed. The real cause was keyboard steering asking for far too much angle (next item).
- **Keyboard steering at speed is limited by lateral acceleration** (`applyInput`, setting `steerAssist`, `STEER_ASSIST` in `Vehicle.js`): a held key asks for the angle that corners at k × the grip under the truck + c × the front tyres' peak slip angle. Input filter only: flooring the gas at the limit can still spin the truck, by design. The gamepad keeps its own speed curve; touch steering counts as analog.
- With no one steering the truck wanders slowly under full power (axle wrap + roll steer). Real, but headless runs need room.
- **Teleport stall**: `reset()` zeroes the wheel speeds, which stalls an engine with the converter locked; so it drops the lock-up and sets `startGrace`.
- After `world.step()` Rapier has cleared the solver contacts (`numSolverContacts()` is 0). Read `numContacts()` with `contactDist(j) < 0.01` and `localContactPoint1/2` (pick by `flipped`) instead (`touchPoints` in `colliderView.js`).
- **Static colliders cost even when far or disabled** (~0.12 µs per collider per 240 Hz step); only removal helps, hence `ColliderStream` (32 m chunks, ±2 around the truck).
- Terrain features narrower than ~2 grid cells (0.5 m) alias into washboard bumps on diagonal trails. Keep features wide.
- Trail junctions: blend the trails' smoothed heights by weight, and compute the end corrections **before** mutating the array (a bug left a 2 m cliff).
- Rapier treats a heightfield as a thin surface in `contactShape`: a part below the ground gets a downward normal and is pushed further in. That's why `gear.js` samples heightfields itself (`hfGap`, the same triangle split as Rapier, matches its rays to µm); `castShape` on a heightfield costs ~15 µs, too slow per part.
- Balanced on one diff the truck rocks slowly in roll for a few seconds (the support is a 20 cm line): that's the setup, not contact jitter.

## Baselines

`npm run simtest` checks the rows marked (simtest) and fails on a regression: run it after every physics change. The others are manual: rerun the one that matches what you changed. A band that a deliberate change moves goes in the same commit, with the new number here.

| Check | Value |
|---|---|
| Static load sum (simtest) | = weight; tyre squash ≈ 3.3 cm at 20 psi, 5–6 cm at 8 psi |
| 0–100 km/h, auto (simtest) | Defender 8.7 s, G-Class 5.2 s (real 5.4), Lancia 5.5 s (real 5.7); static ride error under 1.5 cm (`simtest cars`) |
| 0–100 per engine (`dyno.mjs`, auto / manual, in the Defender) | 4.6 V8 8.67 / 9.12 s, 5.0 V8 5.39 / 6.12, 3.5 V8 19.1 / 18.9, 300Tdi 21.7 / 23.3, Td5 17.6 / 18.0, 2.4 TDCi 17.7 / 15.9, G 500 5.10 / 5.91, Lancia 2.0 9.9 / 11.8. The tuning panel's estimate is within ~5 %; the Lancia engine is further off (~6 % auto, ~12 % manual) |
| 80→0 km/h braking (simtest) | 34 m, ~0.75 g on dirt, stable with ABS (without ABS the rear locks and it spins) |
| 30° slope, P + handbrake (simtest) | holds, ~2 cm settle |
| 30° climb, low range (simtest) | open diffs + TC: climbs; centre locked: faster; TC off + open centre: can't (correct) |
| Steady cornering (`handling.mjs`) | dirt ~0.59 g, grass ~0.50 g, ~8.5° roll, no wheel lift. Concrete: 0.79 g, but a keyboard slalom rolls it over (static stability factor ≈ 0.87) |
| High-speed yaw (`yawtest.mjs dirt 90 3`) | fixed road-wheel angle, then lift off: body slip stays under ~8° and shrinks; no spin at 1–5°, 60–110 km/h on dirt, grass, concrete |
| Trail lap (`traillap.mjs 60 0.45 90`) | 52.8 km/h mean, any wheel off ground 1.6 %, vertical accel rms 2.02 m/s², max roll 8.3°, no rollovers |
| Sharp-edged ramps (`ramptest.mjs`, low, all locked, concrete) | approach 42°, departure 30° (tow hitch), breakover 39°; climbs 25–40° (dirt up to 38°). Bumpers and hitch scrape at the foot of 30°+ ramps, a radius arm and the belly at the crest of 35°+ |
| Running gear (simtest gear) | front diff clearance 19.5 cm, rear 20.9; high-centred on the front diff it carries the front axle (front tyres 0 N); overlap with rocks, logs and ledges under 2.5 cm; metal stop at 0.245 m (front) / 0.262 m (rear) of travel |
| Live retune (`retunetest.mjs`) | big tyre / lift / load / spring changes while parked: peak vertical accel ≤ 1.4 m/s², standing still after |
| BTR-80 (simtest btr) | 0–60 24.4 s, top 80.3 km/h (real 80); 60→0 23 m; 30° from a run-up in 1st low; parked on 30° with the handbrake; 25° side slope holds; turning radius 13.6 m (real 13.2); 0.46 g at 40 km/h. Turret: 90° in 7.8 s, −4°…+60°; KPVT 600 rpm, 771 m/s |
| Proving ground (drive it) | steps up to 35 cm and logs OK; the 45 cm block hangs the stock truck on its radius arms and trailing links (+10 cm lift or 35" tyres scrape over); 35° ramp OK, twister ±11° axle roll; the rock garden needs lockers and a line |
| Trail junctions (`junction.mjs`) | steepest trail-centre slope 19.2° |

Not checked: in manual with the auto-clutch, lifting off on a 30° climb in 1st low opens the clutch and the truck rolls back; the automatic holds.

## Tools (`node tools/<name>`)

`CAR=<id>` picks the car where it says so. Tools that load land take `MAP=classic|endless` (default classic, the baselines are on it; endless: `WX=` / `WZ=` world coordinates, `SEED=`).

- `npm run simtest [settle|accel|brake|slope|climb|turn|manual|cars|btr|layouts|suspension|gear]`: exit 1 on any FAIL. `VERBOSE=1` prints traces; `TUNE='{json}'` runs a tuning setup and prints only (the bands are the stock truck's).
- `traillap.mjs [kmh=60] [cornerG=0.45] [secs=90] [analog|digital]` (CAR): the main trail with a pure-pursuit driver: bounce, wheel lift, roll, rollovers. `digital` is keyboard steering.
- `handling.mjs [surface]` (CAR): full lock at 30–60 km/h, then slaloms: lateral g, yaw rate, roll, lightest wheel, rollovers.
- `yawtest.mjs [surface] [kmh] [deg] ['{tune json}']` (CAR): a fixed road-wheel angle, then lift off. Rear slip > front slip = oversteer; slip growing after the lift = spin.
- `steerassist.mjs [surfaces] [modes] [speeds]` (CAR; e.g. `dirt,grass strong,light 60,90`; `FULL=1` floors the gas): what a held key reaches.
- `tiretest.mjs rock|step [kmh] [psi]`, `tirehop.mjs bump|wash [kmh] [psi]` (CAR): one wheel over an obstacle; wheel hop after a hit.
- `droptest.mjs [slopeDeg=30] [rollDeg=0] [drop=0.5] [secs=4]` or `sweep` (CAR): does a tilted landing throw the truck (energy gained after the drop). `resettest.mjs [count=60] [seed=1]` (CAR, `ROLL=90`): drops at random spots of the map.
- `bumptest.mjs [kmh=40] [height=0.10] [length=1.0] [both|left]`: heave, pitch, roll and wheel loads over a bump.
- `climb.mjs [surface=grass] [high|low] [humps=0|1]` (`NOTC=1`): metres climbed in 12 s per slope and diff setting.
- `ramptest.mjs [old|new|both] [deg,deg,...]` (`SURF=dirt|grass|rock`, `TUNE=`): sharp-edged ramps in low range, all locked: reaches the top or not, which collision boxes touched.
- `hbtest.mjs [deg=0]`: metres moved in 6 s with the handbrake held, per gearbox, centre diff and throttle.
- `difftest.mjs [car ...]` (`TC=0`): torque split, and split grip front / rear and left / right.
- `suspcheck.mjs [car ...]`: no simulation: sag, room to the bump rubber, heave frequency, front roll share.
- `dyno.mjs [v8,td5,...]` (`TUNE=`): 0–100 per engine, auto and manual, next to the panel's estimate. `cardyno.mjs [car,...]`: 0–100 and static ride per car.
- `retunetest.mjs`: tyre size, lift and mass changed while parked and while driving.
- `profile.mjs` (`LIST=1`): visible body against the collision boxes, with approach / departure / breakover angles. Run it after moving bodywork or colliders; it shows lower angles than the colliders because the D-ring shackles are left out on purpose, and it draws the body only (no axles).
- `groundmatch.mjs`: collider against drawn ground (terrain and boulders).
- After terrain changes: `trailprofile.mjs [kmh=65] [trail|all]` (must list no crests that unload the truck), `junction.mjs`, `traillap.mjs`.
- `terraintest.mjs`: a window's generation time, heights, surfaces, roads, water, sites. `mapimage.mjs out.png [pixelsPerMetre=1] [x0 z0 x1 z1]`: shaded relief of a map. `worldmap.mjs out.png [metresPerPixel=8] [x0 z0 x1 z1]`: the endless world over a large area.
