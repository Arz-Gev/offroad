# Dev notes

For agents: the player reads neither the notes nor the code. Every line here costs context in every session, so keep it to what changes what an agent does.

## Rules

- **No comments in the code**, of any kind (the player's rule). What the code can't say goes in `notes/` as one line: the trap or the decision, why, where it lives. `tools/nocomments/` removes comments (`notes/testing.md`).
- Notes hold lasting facts only: no history, no dates, no "before / after" numbers, no account of how the code works. Name where a value lives instead of copying it.
- Earlier agents wrote the notes: treat every claim as a hint, check it, and fix the note when it is wrong.
- What a note calls the player's (picked, tuned by eye or ear, rejected) is not changed unasked.
- The code carried long comments, and these notes were one long file, up to commit `482c83b`. When a detail's reason is nowhere else: `git show 482c83b:<path>`.

## Read the note for an area before changing it

| Area | Note |
|---|---|
| Vehicle physics, tyres, drivetrain, colliders, terrain heights | `notes/physics.md` |
| Shaders, lighting, the look, the world, maps, time of day, frame time | `notes/rendering.md` |
| Arna Valley, the big map: land, roads, town, signs, how its files are made | `notes/region.md` |
| Cars, car models, cockpit, lamps, tuning panel, BTR-80 | `notes/cars.md` (adding a car: `src/cars/README.md`) |
| Traffic: drivers, vehicles, crashes with them | `notes/traffic.md` |
| HUD, menu, input, touch | `notes/ui.md` |
| Multiplayer | `notes/multiplayer.md` |
| Sound | `notes/sound.md` |
| Running and testing the game in a browser | `notes/testing.md` |

## Always

- `npm run dev` (port 5174), `npm run build`. `npm run simtest` must pass after any physics change.
- Open work, known gaps and the player's decisions: `TASKS.md`. A new third-party asset gets a line in `CREDITS.md`.
