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

- Rapier at **240 Hz** (`H` in `main.js`); each step `Vehicle.step()` reads the ground under each tyre once, then runs **4 substeps** (960 Hz) and applies the averaged forces. Tyre relaxation and the damper terms are stable only because of 960 Hz: raise substeps if you add stiffness.
- **Axle DOF** uses absolute velocities (`vz`, `Om`); body-relative rates are `vz - vMountU`, `Om - rollRateBody`. The Rapier body has the whole mass at the whole truck's centre (`wholeMass`; `P.com` is the sprung part only); `ownWeight` takes the axle's share along `up` off it again, `turnU` is the turning of `up` itself. Without both, a tumbling truck gains tens of kJ.
- **Force split**: the tyre force along body-up goes into the axle DOF, the rest acts on the chassis at the hub (roll centre at axle height, panhard rod). The roll moment from side force at the patch goes into the axle roll; that is what lets the truck corner at 1 g without tipping.
- **Independent corners** (`Vehicle.cornerSubstep`): one DOF per wheel; `rcHeight` sets the side force's share into the corner (`q = rc / (track/2)`), the rest goes to the body at the patch. An independent car's anti-roll bar is N/m at the wheels, a beam axle's is N·m/rad; `suspcheck.mjs` and the tuning panel count an independent bar as `arb · track²`.
- **Wheel torque** (`twist`): whatever the brakes or the driveline put on a wheel pushes back on the body. Without it only half the weight moves under braking.
- **Forces are bounded**: a contact never pushes apart faster than `OUT_MAX` (`gear.js`), a tyre gives back only the energy that went in (`tank`), rims and metal yield (`rimMax`), and `hold` / `bound` keep state and forces finite before Rapier sees them (a NaN kills the wasm world for good). `vehicle.saved` counts their emergencies: 0 in every test.
- **Tyre model** (`tire.js`):
  - Deflection `ux`, `uy` is clamped by the steady-state slip so a spinning wheel can't wind up; a low-speed damper stops parked trucks oscillating.
  - Radial damping (`tireRadialDamping`) grows when aired down and when creeping. The shocks do ~10× more, so it matters mostly for the heavy BTR.
  - Load sensitivity: the peak slip angle grows as `Fn^0.35` (`latPeak`), so cornering stiffness ~`Fn^0.65`; without it load transfer cost no grip and weight split and bars barely changed the balance. It is relative to `P.tire.fnRef` (the 33" tyre's load): without that the BTR's tyres lost a quarter of their μ and it couldn't stand on 30°.
- **Contact patch** (`contact.js`): how far the tread is pushed in on 5 rows × 72 stations (`w.ring`, also what the tyre's drawing bends by), read from the heightfield and the ruts themselves; rays only near rocks, logs and buildings or with the wheel on its side. The tread band is stiff (`TIRE_BELT`): without it a step edge cut into the tyre and gave big acceleration spikes. A whole vehicle step costs ~0.27 ms on concrete, ~0.4 on soft ground (Node).
- **Tilted tyres and hard landings**: a tyre squashed onto its rim gives back only `RIM_GIVE_BACK` of the strike; the tilted ground normal is `n_wheelplane·√(1−s²) + axle·s` (exact for a plane; the cheaper approximation let side grip hold a rolled truck up on its tyre shoulders); the outer ray rows add the tread overhang × s, else the downhill edge sank unfelt.
- **Physics ground = drawn ground**: terrain rays and `surfaceHeight` must agree to fractions of a mm. A boulder's collider is the hull of its corners, and the drawn rock lies just inside it (`world/rocks.js`), so tyres don't float over dents. Hull above mesh (`groundmatch.mjs`): median ~9 mm, 90 % ~25 mm, 99 % ~67 mm; much more and a tyre visibly hovers.
- **Drivetrain**: open diffs need no special code (the gear row with `-G/4` per wheel already splits equally). Torque reactions: body gets `-(Ie*αe + Tprop_f + Tprop_r)` about `+z`, each axle `+Tprop` (launch roll, axle wrap); sign follows a crank turning clockwise seen from the front.
- **Drive layouts** (`drive.layout`, `driveLayout(P)`; the fields are in `src/cars/README.md`): with several handbrake axles each needs its own row: one row on the mean let the groups counter-rotate through the centre diff and held nothing. In difftest the Lancia with TC off at full throttle on split grip yaws round: expected (its Torsen and coupling spin the dirt wheels too; a driver would lift).
- **Handbrake**: rear brake plus a standstill hold on the transfer output (`brakes.handbrakeHold`, fades out by 2 m/s), so an open centre diff can't let the front pull away. **2WD** (F): `drivetrain.rwd`, high range only, forces the centre lock off; `wheelMean()` follows the driven wheels.
- **Burn-out** (`drivetrain.burn`): throttle against the brake or the held handbrake at a standstill holds the front wheels and sends all torque to the rear ones, with traction control off.
- **Handling balance**: mild understeer (~1.9°/g at the road wheels on dirt; lifting off at the limit tucks the nose in a little and settles) that comes from real parts, not a stability aid: tyre load sensitivity, front weight share, front roll-stiffness share a little above it, steering compliance (`Vehicle.steerCompliance`), rear roll steer (`rollSteer`). Yaw inertia includes the axles. Roll damping matters: at ζ≈0.2 the truck rocked itself onto two wheels.
- **Traction control** (`vehicle.tc`, Y) brakes any wheel faster than the ground under it so open diffs send torque to wheels with grip; full authority below ~30 km/h. Its cap scales with `P.brakes.front` (a fixed cap let eight spinning BTR wheels sit on a 30° ramp forever). Rolling backwards with wheels driven forwards counts as wheelspin, so TC brakes them and the vehicle slides on: gradient tests climb from a run-up, like real ones.
- **Driving aids** are input filters: the truck is the same with them off. Player's switches in Driving > Assists, each with a HUD light.
  - **Steering assist** `STEER_ASSIST` (`Vehicle.applySteer`; keys, sticks, touch). `k`, `c`: full input is the angle for k × the grip limit + c × the front peak slip angle (`steerSpan`). `up`, `back`, `shape`: a held key as hands on the wheel (`keyHands`; the time held is the dose, eased in). `slip`: the fronts never point past this share of their peak slip angle from where the front is going. `follow`: rear slip (share of its peak) over which the hands take over in a slide; `damp`: how far they turn against the spin; `drift`: rear slip up to which a key held into the corner keeps its say; `hold`: the say of a key held the way the slide goes. `roll`: weight on one side from which the turn and the slip limit are eased. Light: `k`, `c` only. Off: full lock (a stick: a fixed speed curve).
  - Both aids let go past 14–24° of lean on two wheels (`letGo`): they once balanced the truck there like a stunt driver.
  - **Stability control** `STABILITY` (`Vehicle.stability`): `cut`: rear slip over which the power fades (`ctl.cut`, applied after the gearbox saw the pedal); `brake`, `gain`, `cap`: the outer front wheel's brake; `roll`: weight on one side that does both; `from`: m/s below which it does nothing (crawling, climbing, mud).
- **The automatic** (`Drivetrain.autoLogic`): a downshift lets go (`shift.sync`), matches revs (`blip`), then takes up, straight to the gear it needs. Off the throttle or braking it does not shift up (`offTime`); cornering (`ctl.lat`) it shifts up later; braking raises the downshift point. It waits for a pedal that is still moving (`pedalRate`): a key ramps the pedal, and a kickdown shifted twice.
- **Auto upshift** uses `min(wheel speed, ground speed)` (else it upshifts while the wheels spin in the rock garden). Manual-only cars (`P.manualOnly`) get `autoShift`: at full throttle it upshifts only if the next gear still accelerates (else a 30° climb in 1st low shifted at the governor and bogged).
- **Driveline losses** `P.tire.hubDragV` (BTR: hub reductions, eight wheel drives): without it the BTR ran to its governor well past its real top speed.
- **Running gear contacts** (`gear.js`; car data `axles[i].gear`, `frame`): axle parts are balls and capsules in the axle frame (`link`: axle point to chassis point; `steer`: ends turn with the knuckle about the tilted kingpin), not Rapier colliders. Each step they are queried (heightfields sampled in JS from the collider's own heights, everything else with `contactShape`), and a penalty contact (spring-damper, bristle friction with `SURFACES[].steel`) acts on the axle heave and roll in the substeps; the in-plane force and the pitch / yaw moments go to the body, a link's force splits by lever rule between axle and chassis pivot. A collider on the body moved with the axle (like the wheel side cylinders) pushes the whole truck instead of the axle: high-centred, the springs would droop and the body ride on the rock.
- **Frame stop**: axle parts against the body-frame `frame` boxes are an internal contact (axle down, body up), the metal-to-metal limit when `travel` is set beyond the room under the chassis. `frameTravel(P, axle)` gives it (static, no roll); stock travel stops a few mm before it.
- **The body crumples** (`crush.js`, `lattice.js`): ~900 contact points on the car's real outline (`cars/shell/`) push on a 20 cm lattice that bends and stays bent. Each box of the body also has a smaller hard Rapier core inside (frame parts have none): Rapier's own contacts are springy at this step and threw the truck off every tree.
- **Loose parts** (`loose.js`, lists in `cars/parts/`): a part is the pieces of the model that lie inside its `in` boxes. Latch strain opens it (`give`), mount strain or a direct blow tears it off (`tear`, `snap`); then it is a Rapier body in its own group that the truck ignores until it is clear of it.
- **Damage and driving** (`Vehicle.wheelHit`, `burst`): a wheel hit past its yield keeps a toe and a lean; a flat tyre is a soft one resting on its rim. More than two axles: none of it.
- **Water** (`hydro.js`): lift, drag and flow on every wheel and on columns of the body's boxes. The body floods through (`FLOOD`), wet brakes bite less, and the engine drowns when its `intake` stays under. `hull.sealed` floats for good, `hull.jet` swims (the BTR-80).
- **Rain and soft ground** (`tire.js`): `WET` is each surface's share of its dry grip (a wheel in water counts as wet), `SOIL` what a surface does under load ([dry, wet]: how deep at the nominal pressure, how it hardens, how fast slip digs, berms, how steep a wall stands). Mud and sand are meant to stop a careless driver; 8 psi is the way out.
- **Ground** (`world/soil.js`): 3 cm cells in 1 m tiles, kept around the truck. Each cell is firm soil (`firm`: how far it is squeezed, which is its strength) with loose earth on top (`crumb`). A tyre packs the loose, sinks the firm until it carries, slip cuts firm into loose and carries it along the tread; what leaves the patch behind a spinning wheel flies as parcels (`air`) and lands as real earth, steep slopes slide and mud oozes (`slump`). Bodies, axles and bullets dig through the same code (`Vehicle.plough`, `scrape`, `blast`, `pit`). `news` / `fresh` hand the thrown earth to the drawing. Rolling drag on soft ground comes from the rut itself, so `crr` of mud and sand is only the tyre's share. Friends' trucks leave none.
- **Tyre stop** (`tyreRoom.js`, car data `room`): per wheel and (axle roll, steer) node, the axle heights where the tyre overlaps the body. Only the arch above the wheel, taken with the wheel straight, pushes it down, with rub drag: side contact (walls, rails, spring plates) starts deep inside an overlap and kicked the axle with the full 80 kN. The steering lock is one fixed angle per setup (where the tyre touches at ride height) and clamps the steering target; a lock that followed the axle yanked the wheels back up to 20° in one step on every bump. So a tyre at full lock may cut into the inner body while the axle is up. Axle-side parts (`seg`, link `fr` < 0.5) only limit steering.

## Traps

- **Wheel side cylinders must never touch the terrain heightfield.** They are teleported to the hub every step, so ground contact is a huge impulse on the whole truck (10–37 g spikes, the "pogo stick" ride). Heightfields are `GROUP_GROUND`; the cylinders filter it out and only hit rocks, logs and trees.
- **Don't fix understeer with rear roll stiffness.** Moving roll stiffness to the rear once made the rear-heavy truck nearly neutral and it spun on lift-off at speed. The real cause was keyboard steering asking for far too much angle (next item).
- **Keys are all or nothing**, steering and throttle: what a held key means decides whether the truck can be driven on a keyboard.
  - Front tyres past their peak slip angle: the truck slides slowly, and after the release it turns on at full sideways g for a second, then grips and lurches. Keep them under the peak (`slip`; 0.6 cost every car 3-7 % of its cornering).
  - Without the hands steering into a slide and the stability control, 1 s right then 1 s left at 60-80 km/h spins the truck on dirt and rolls it on concrete; so does W held through a corner.
  - A key added on top of the hands' own countersteer flicks the truck the other way (`hold`); a key held into the corner with no say stops the truck turning (`drift`).
  - Easing a turn that tips the truck must ease the slip limit too: the limit sets the angle.
  - Slower hands are not safer: late into every corner, the keyboard lap left the trail more often.
  - A tool passes the key itself (`steer` -1 / 0 / 1, `analogSteer: false`): the vehicle ramps it. A fraction there is a key held part way, shaped like one; for a share of the lock pass `analogSteer: true`.
- With no one steering the truck wanders slowly under full power (axle wrap + roll steer). Real, but headless runs need room.
- **Teleport stall**: `reset()` zeroes the wheel speeds, which stalls an engine with the converter locked; so it drops the lock-up and sets `startGrace`.
- After `world.step()` Rapier has cleared the solver contacts (`numSolverContacts()` is 0). Read `numContacts()` with `contactDist(j) < 0.01` and `localContactPoint1/2` (pick by `flipped`) instead (`touchPoints` in `colliderView.js`).
- Rapier's getters without a target (`effectiveWorldInvInertia()`) share one scratch buffer: copy before the next call. After `createRigidBody` with colliders call `recomputeMassPropertiesFromColliders()` before the first impulse. `linvel()` is the centre of mass; resting bodies report a small steady speed, so judge rest by movement.
- `contact_natural_frequency` does not soften a hit, contact manifold distances are stale while a body moves slowly (ask `contactShape` or `projectPoint`), and `contactImpulse` is 0 after `world.step()`.
- **Static colliders cost even when far or disabled** (~0.12 µs per collider per 240 Hz step); only removal helps, hence `ColliderStream` (32 m chunks, ±2 around the truck).
- Terrain features narrower than ~2 grid cells (0.5 m) alias into washboard bumps on diagonal trails. Keep features wide.
- Trail junctions: blend the trails' smoothed heights by weight, and compute the end corrections **before** mutating the array (a bug left a 2 m cliff).
- Rapier treats a heightfield as a thin surface in `contactShape`: a part below the ground gets a downward normal and is pushed further in. That's why `gear.js` samples heightfields itself (`hfGap`, the same triangle split as Rapier, matches its rays to µm); `castShape` on a heightfield costs ~15 µs, too slow per part.
- Balanced on one diff the truck rocks slowly in roll for a few seconds (the support is a 20 cm line): that's the setup, not contact jitter.

## Baselines

`npm run simtest` checks the rows marked (simtest) and fails on a regression: run it after every physics change. The others are manual: rerun the one that matches what you changed. A band that a deliberate change moves goes in the same commit, with the new number here.

| Check | Value |
|---|---|
| Soft ground, 20 psi, standing / steepest climb | dry mud 5.3 cm / 16°, wet mud 6.5 / 10°, dry sand 4.1 / 28°, wet grass 2.1 / 16°, dry dirt 0.2; at 8 psi mud 3.6 cm / 20°. Wheels spun on the spot 5 s: 12–16 cm in sand and mud, 2 in dry dirt |
| Static load sum (simtest) | = weight; tyre squash ≈ 3.3 cm at 20 psi, 5–6 cm at 8 psi |
| 0–100 km/h, auto (simtest) | Defender 8.7 s, G-Class 5.2 s (real 5.4), Lancia 5.5 s (real 5.7); static ride error under 1.5 cm (`simtest cars`) |
| 0–100 per engine (`dyno.mjs`, auto / manual, in the Defender) | 4.6 V8 8.67 / 9.12 s, 5.0 V8 5.39 / 6.12, 3.5 V8 19.1 / 18.9, 300Tdi 21.7 / 23.3, Td5 17.6 / 18.0, 2.4 TDCi 17.7 / 15.9, G 500 5.10 / 5.91, Lancia 2.0 9.9 / 11.8. The tuning panel's estimate is within ~5 %; the Lancia engine is further off (~6 % auto, ~12 % manual) |
| 80→0 km/h braking (simtest) | 34 m, ~0.75 g on dirt, stable with ABS (without ABS the rear locks and it spins) |
| 30° slope, P + handbrake (simtest) | holds, ~2 cm settle |
| 30° climb, low range (simtest) | open diffs + TC: climbs, rolls back at ~6 km/h off the throttle; centre locked: faster, holds; TC off + open centre: can't (correct) |
| Weight and balance (`statics.mjs`) | braking moves m·a·h/L to the front; the truck tips sideways at ~38° (G-Class the same, Lancia ~48°) |
| Tumbles (`tumble.mjs 0 12`, `energytest.mjs 0 9`) | down a rocky cliff: no wild numbers, `saved` 0; thrown on the flat: at rest within ~5 s, never more than ~6 kJ gained (springs) |
| Two wheels (`twowheels.mjs`) | flat ground, full lock at 60–90: never over 0.9 s; bumps and kerbs: down again or over within ~2 s |
| Steady cornering (`handling.mjs`, a held key) | dirt ~0.62 g, grass ~0.5 g, concrete ~0.71 g (eased), ~8.5° roll, no wheel lift, slalom included. `ASSIST=light ESC=0`: dirt 0.60 g, concrete 0.78 g with the inner wheels up, and the slalom rolls it over (static stability factor ≈ 0.87) |
| Keyboard moves (`steerassist.mjs`, dirt, 60 and 100 km/h) | tap 0.15 s: 0.05 g; held: ~0.6 g at 4-7° of body slip, settled ~1.5 s after the release; flick and slalom: no spin, no wheel up (roll to 13°); W floored in the turn: no spin |
| Keyboard laps (`keylaps.mjs "now: A=1"`) | eight laps: no trail departures, rollovers or spins, 0-2 hits, sideways jerk ~0.9 g/s (`PAD=1`: 0.5). `PACE="65 0.4 90"`: about one departure a km, over this driver's head |
| The automatic (`pedals.mjs`) | W from a steady 60 km/h in D4: D2 and 0.3 g within 0.5 s, dip under 0.05 g. Off the throttle at 80: holds the gear 3 s. S from 80: 35.4 m, down to D1 on the way |
| High-speed yaw (`yawtest.mjs dirt 90 3`) | fixed road-wheel angle, then lift off: body slip stays under ~8° and shrinks; no spin at 1–5°, 60–110 km/h on dirt, grass, concrete |
| Trail lap (`traillap.mjs 60 0.45 90`) | 52.8 km/h mean, any wheel off ground 1.6 %, vertical accel rms 2.02 m/s², max roll 8.3°, no rollovers |
| Sharp-edged ramps (`ramptest.mjs`, low, all locked, concrete) | approach 42°, departure 30° (tow hitch), breakover 39°; climbs 25–40° (dirt up to 38°). Bumpers and hitch scrape at the foot of 30°+ ramps, a radius arm and the belly at the crest of 35°+ |
| Running gear (simtest gear) | front diff clearance 19.5 cm, rear 20.9; high-centred on the front diff it carries the front axle (front tyres 0 N); overlap with rocks, logs and ledges under 2.5 cm; metal stop at 0.245 m (front) / 0.262 m (rear) of travel |
| Live retune (`retunetest.mjs`) | big tyre / lift / load / spring changes while parked: peak vertical accel ≤ 1.4 m/s², standing still after |
| BTR-80 (simtest btr) | 0–60 24.4 s, top 80.3 km/h (real 80); 60→0 23 m; 30° from a run-up in 1st low; parked on 30° with the handbrake; 25° side slope holds; turning radius 13.5 m (real 13.2); 0.35 g at 40 km/h. Turret: 90° in 7.8 s, −4°…+60°; KPVT 600 rpm, 771 m/s |
| Proving ground (drive it) | steps up to 35 cm and logs OK; the 45 cm block hangs the stock truck on its radius arms and trailing links (+10 cm lift or 35" tyres scrape over); 35° ramp OK, twister ±11° axle roll; the rock garden needs lockers and a line |
| Trail junctions (`junction.mjs`) | steepest trail-centre slope 19.2° |

Not checked: in manual with the auto-clutch, lifting off on a 30° climb in 1st low opens the clutch and the truck rolls back; the automatic holds.

## Tools (`node tools/<name>`)

`CAR=<id>` picks the car where it says so. Tools that load land take `MAP=classic|endless` (default classic, the baselines are on it; endless: `WX=` / `WZ=` world coordinates, `SEED=`).

- `npm run simtest [settle|accel|brake|slope|climb|turn|manual|cars|btr|layouts|suspension|gear]`: exit 1 on any FAIL. `VERBOSE=1` prints traces; `TUNE='{json}'` runs a tuning setup and prints only (the bands are the stock truck's).
- `traillap.mjs [kmh=60] [cornerG=0.45] [secs=90] [analog|digital]` (CAR): the main trail with a pure-pursuit driver: bounce, wheel lift, roll, rollovers. `digital` is keyboard steering.
- `handling.mjs [surface]` (CAR, `ASSIST=strong|light|off`, `ESC=0`): full lock at 30–60 km/h, then slaloms: lateral g, yaw rate, roll, lightest wheel, rollovers.
- `yawtest.mjs [surface] [kmh] [deg] ['{tune json}']` (CAR): a fixed road-wheel angle, then lift off, driving aids off. Rear slip > front slip = oversteer; slip growing after the lift = spin.
- `steerassist.mjs [surfaces] [modes] [speeds] [tap,hold,flick,slalom,gas,lift,brake]` (CAR, `ESC=0`, `TRACE=1`; e.g. `dirt,grass strong,light 60,90`): keyboard moves on flat ground.
- `keylap.mjs [kmh] [cornerG] [secs]` (CAR): a keyboard player on the trail: keys on or off, a reaction time; `MODE=`, `ESC=0`, `DELAY=`, `START=`, `PAD=1`, `TRACE=1`; `SA_<key>=` / `ESC_<key>=` set one of `STEER_ASSIST.strong`'s / `STABILITY`'s numbers. `keylaps.mjs "name: ENV=1 ..." ...` runs several such laps side by side and sums them (`PACE=`, `VARS=`). One keyboard lap is one sample of a chaotic thing: four laps could not tell two settings apart, sixteen could. Past the pace the driver can hold, every setting leaves the trail and the numbers say nothing.
- `pedals.mjs [surface] [launch,kick,lift,brake]` (CAR): the automatic under the keys.
- `tiretest.mjs rock|step [kmh] [psi]`, `tirehop.mjs bump|wash [kmh] [psi]` (CAR): one wheel over an obstacle; wheel hop after a hit.
- `droptest.mjs [slopeDeg=30] [rollDeg=0] [drop=0.5] [secs=4]` or `sweep` (CAR): does a tilted landing throw the truck (energy gained after the drop). `resettest.mjs [count=60] [seed=1]` (CAR, `ROLL=90`): drops at random spots of the map.
- `tumble.mjs [from] [count] [secs]` (CAR, `ALL=1`, `TRACE=n`), `energytest.mjs [from] [count] [secs]` (CAR, `KIND=roof`, `GAS=1`, `JUMPS=1`), `twowheels.mjs [surfaces] [speeds] [flat,bumps,trip]` (CAR, `AID=`, `ESC=0`), `statics.mjs [car,...]`: run several ranges side by side.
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
