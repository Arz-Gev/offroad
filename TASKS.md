# Tasks

What the player asked for and is not done. A finished task is deleted, not kept.

## To do

- **Better G-Class and Lancia models**: the player would rather swap the models than have new cabins built into these (no dials, vents or working mirrors in either; the G-Class cabin is a bare grey shell).
- **More cars**, picked by the player: Lada Niva, Jeep Wrangler (free), Jeep Wrangler 1997 (54 MB, needs slimming), HMMWV M998A1, Toyota GR Yaris Rally, classic G-Class W463 (Lexyc16, very low detail), a Land Cruiser (not the J200; e.g. the beige FJ40 "4x4 toyota Bj"). Recipe: `src/cars/README.md`.
- **Suspension and wheel arches, model + animation**: axles, springs and shocks are drawn, follow the physics and stretch with lift and tyre size; the wheel arches and the links are still the stock model. Ask the player what's still missing before starting.
- **Endless map**: rock walls on cliffs can change pattern about every 2 km.
- **Physics engine crash, seen once**: Rapier threw "recursive use of an object" every frame after a fast drive on Endless with window swaps (an earlier panic inside it). Not found again in 12 minutes of rough driving.
- **Frame rate of the realistic look**: about a third more GPU time than before it on the RTX 3070 (Ultra and High), the page itself a quarter less; not measured on the M1 Pro.
- **Arna Valley**: pavement corners at junctions are cut square; street lamps don't light cars and trees; frame rate and loading time not measured on a real graphics card.
- **Waiting for the player**: a tuning setup they like. It goes through Export into the car's file (`src/cars/<id>.js`) and becomes the stock.

## Decided by the player (don't redo unasked)

- The welcome card on first start: removed; only the short line at the bottom shows.
- The night road from the cockpit is bright enough.
- Looks and sounds: in `notes/rendering.md`, `notes/sound.md`, `notes/ui.md`, `notes/cars.md`.

## Known gaps (not asked for)

- Tuning: only the Defender has a tyre stop at the arches (`room`); tyre width doesn't change grip. Cargo and roof gear show on the Defender only, and friends' trucks show none (the masses aren't sent).
- BTR-80: no 30 mm BTR-82A turret, no dents; the muzzle flash light casts no shadows.
- Multiplayer: friends' trucks show no damage, leave no ruts, have no engine sound and no headlight beams; one joining gives a single pause of 0.3–0.5 s; friends on some mobile or work networks can't connect (needs a relay).
- Driving: the rock garden can wedge the chassis on boulders; with the steering assist on Light or Off and no stability control, corner rollovers at 60–70 km/h are plausible (threshold ≈ 0.7 g vs dirt μ 0.72) and a left-right on the keys spins the truck. Stability control has no key (every letter is taken). The chase camera does not turn round when backing up. No gamepad rumble.
- Traffic: friends don't see each other's; its headlights cast no shadows; the BTR's gun does it no harm.
- Damage: only the Defender has wipers; with its front door off the G-Class shows the ground through the cabin floor; lost parts cast no shadow far away.
- Lighting: the traced light's probes see the land, the tree crowns and the sky only, so rocks, props, the hut, the truck and the lamps' bounce light and shade only while in view; beyond 1 km the light is the open sky's. Low and Mobile use the estimate.
- Reflections, the Defender's mirrors aside, show only what was on screen last frame (else the sky probe); with the headlamps on, puddles show only the probe; the truck's cube has no grass, plants or other trucks.
- River: on the mountain flank it runs across the slope like a canal, with a built-up bank on the low side (the route with the fewest cuts).
- World: of the undergrowth only shrubs and junipers cast shadows, no ramp into the quarry, no hut interior, no snow on the near mountains.
