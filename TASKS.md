# Tasks

What the player asked for and is not done. A finished task is deleted, not kept.

## To do

- **More cars**, picked by the player: Lada Niva, Jeep Wrangler (free), Jeep Wrangler 1997 (54 MB, needs slimming), HMMWV M998A1, Toyota GR Yaris Rally, classic G-Class W463 (Lexyc16, very low detail), a Land Cruiser (not the J200; e.g. the beige FJ40 "4x4 toyota Bj"). Recipe: `src/cars/README.md`.
- **Body bounces off** when the roof or a side hits something: Rapier contacts on the body are too stiff / springy (zero restitution, softer contact).
- **Suspension and wheel arches, model + animation**: axles, springs and shocks are drawn, follow the physics and stretch with lift and tyre size; the wheel arches and the links are still the stock model. Ask the player what's still missing before starting.
- **Engine sound per engine**: every engine and car uses the V8 sound; diesels need their own.
- **Endless map, load time and swap hitch**: it loads in ~7-10 s (Classic ~5.5 s) and each window swap costs one 20-30 ms frame about every 10 s at speed. Its fps has only been measured headless. Rock walls on cliffs can change pattern about every 2 km.
- **Waiting for the player**: a tuning setup they like. It goes through Export into the car's file (`src/cars/<id>.js`) and becomes the stock.

## Parked

- Suspension / landing / body impact sounds: removed, nothing tried sounded right (`notes/sound.md`).
- The short hitch on the first switch to night.

## Decided by the player (don't redo unasked)

- The welcome card on first start: removed; only the short line at the bottom shows.
- The night road from the cockpit is bright enough.
- Looks and sounds: in `notes/rendering.md`, `notes/sound.md`, `notes/ui.md`, `notes/cars.md`.

## Known gaps (not asked for)

- Tuning: tyres rubbing the arches are drawn, not simulated as a stop; tyre width doesn't change grip. Cargo and roof gear show on the Defender only, and friends' trucks show none (the masses aren't sent).
- Imported cars: cockpits have no working gauges.
- BTR-80: no 30 mm BTR-82A turret, no damage model, no swimming; the muzzle flash light casts no shadows.
- Multiplayer: friends' trucks have no engine sound and no headlight beams; friends on some mobile or work networks can't connect (needs a relay).
- Driving: the rock garden can wedge the chassis on boulders; with the steering assist on Light or Off and no stability control, corner rollovers at 60–70 km/h are plausible (threshold ≈ 0.7 g vs dirt μ 0.72) and a left-right on the keys spins the truck. Stability control has no key (every letter is taken). The chase camera does not turn round when backing up. No gamepad rumble.
- Lighting: the traced light's probes see the land, the tree crowns and the sky only, so rocks, props, the hut, the truck and the lamps' bounce light and shade only while in view; beyond 1 km the light is the open sky's. Low and Mobile use the estimate.
- Reflections show only what was on screen last frame (else the sky probe); with the headlamps on, puddles show only the probe; the truck's cube has no grass, plants or other trucks.
- River: on the mountain flank it runs across the slope like a canal, with a built-up bank on the low side (the route with the fewest cuts).
- Water: the truck drives on the bed under any depth; the engine and the handling don't notice (the snorkel is decorative).
- World: of the undergrowth only shrubs and junipers cast shadows, no ramp into the quarry, no hut interior, no snow on the near mountains.
