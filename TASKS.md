# Tasks

The player's open work list. Status: 🔄 in progress · ⏳ waiting for an answer · 📋 to do · ⏸ parked.
A finished task is deleted, not kept: the PR says what was done. Technical notes live in `DEVNOTES.md`.

## Waiting for an answer

| Task | Notes |
|---|---|
| ⏳ Tuning: the player's favourite setup | A setup the player likes in the Tab panel goes through Export into the car's file (`src/cars/<id>.js`) and becomes the stock. |

## To do

| Task | Size | Notes |
|---|---|---|
| 📋 Bug: switching the lamps on by day changes the whole scene's lighting | Small | Reported by the player (PR #42): in daylight, turning the headlights on visibly changes the lighting of the entire scene, not just the area the beams reach. Suspects: the lamps becoming visible changes the lights hash and recompiles programs, `hemi.userData.level` / exposure reacting to the lamps, or the lamp warm-up state (DEVNOTES "Lights hash"). |
| 📋 More cars (picked by the player) | Small–medium each | Lada Niva, Jeep Wrangler (free), Jeep Wrangler 1997 (54 MB, needs slimming), HMMWV M998A1, Toyota GR Yaris Rally, classic G-Class W463 (Lexyc16, very low detail), a Land Cruiser (not the J200; e.g. the beige FJ40 "4x4 toyota Bj"). Recipe: `src/cars/README.md`. |
| 📋 Body bounces off when the roof or a side hits something | Medium | Rapier contacts on the body are too stiff / springy: zero restitution, softer contact. |
| 📋 Suspension and wheel arches: model + animation | Large | Axles, springs and shocks are drawn and follow the physics, and they stretch with the lift and tyre size from the tuning panel; the wheel arches and the links are still the stock model. Ask the player what's still missing before starting. |
| 📋 Engine sound per engine | Medium | Every engine and every car uses the V8 sound; diesels need their own. |
| 📋 Endless map: load time and swap hitch | Medium | World > Map > Endless (`DEVNOTES` → Maps). It loads in ~7-10 s (Classic ~5.5 s) and each window swap costs one 20-30 ms frame about every 10 s at speed. Its fps has only been measured headless, not in a visible window. Rock walls on cliffs can change pattern about every 2 km. |

## Known gaps (not asked for yet)

- Tuning: tyres rubbing the arches are drawn, not simulated as a stop; tyre width doesn't change grip.
- Imported cars: cockpits have no working gauges.
- BTR-80: no 30 mm BTR-82A turret, no damage model, no swimming; the muzzle flash light casts no shadows.
- Multiplayer: friends' trucks have no engine sound and no headlight beams; friends on some mobile or work networks can't connect (needs a relay).
- Driving: the rock garden can wedge the chassis on boulders (fair, but watch for frustration); corner rollovers at 60–70 km/h are plausible (threshold ≈ 0.7 g vs dirt μ 0.72) but may feel harsh.
- Lighting: the traced indirect light's probes see the land, the tree crowns and the sky only (`DEVNOTES` → Traced indirect light): rocks, props, the hut, the truck and the lamps' bounce are the screen pass's, so they light and shade only while in view; beyond 1 km the light is the open sky's. On Low and Mobile the light is the old estimate.
- Reflections (`DEVNOTES` → Reflections): water, puddles and wet ground mirror only what was on screen last frame (beyond it, the sky probe; what is behind the camera never shows in a lake); with the headlamps on the ground has no texture unit left, so puddles mirror only the probe at night; the truck's cube sees no grass, plants or other trucks.
- River: on the mountain flank it runs across the slope like a canal, with a built-up bank on the low side (the route with the fewest cuts; `DEVNOTES` → Maps → Classic).
- Water: the truck drives on the bed under any depth (the view goes under water, the engine and the handling don't notice).
- World: of the undergrowth only shrubs and junipers cast shadows, no ramp into the quarry, no hut interior, no snow on the near mountains.
- Ideas: fording (drag, a wading depth: the snorkel is decorative), winch, recovery points, finer tyre tracks and deformable mud, hill descent control, damage model, force feedback.
- WebGL speed (after the WebGL perf PR): the 120 Hz screen shows WebGL at 60 fps unless a frame fits in 8.3 ms (High meadow is at 8.8). What's left costs the look, so it needs the player: distant trees' impostors in the near shadow cascade (~0.9 ms in the forest; dropping them loses far trees' shadows on near ground at low sun), the car glass drawn in two passes (~0.1 ms CPU; one pass may sort differently). The terrain shader (~3 ms) is the largest single cost. Not measured on Windows (the car batching was kept for ANGLE on D3D11, where a draw costs more).

## Parked

| Task | Notes |
|---|---|
| ⏸ Suspension / landing / body impact sounds | Removed: nothing tried sounded right. See `DEVNOTES.md` → Sound. |
| ⏸ Short hitch on the first switch to night | Not a priority. |

## Decided by the player (don't redo unasked)

- Cloud shadows: tried, removed.
- The welcome card on first start: removed; only the short line at the bottom shows.
- The night road from the cockpit is bright enough.
- Impact sounds: see Parked.
