# Mud and dust on the cars

Sources of the last four layers of `public/cars/surface.avif` (read by `src/vehicle/model/surface.js`): Midjourney pictures that already tile, written here by `python tools/midjourney/import.py make cars/splat cars/spray cars/cake cars/dust` from `assets-src/midjourney/`. It then runs `tools/car-surfaces.py 62`, which packs them and computes the other layers and the tyre. The prompts are in `tools/midjourney/prompts.json`.
