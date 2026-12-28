# Dust, foam and butterflies

Sources of `public/fx/particles.webp` (the dust drawn by `src/particles.js`), `foam.webp` and `butterflies.webp`: Midjourney pictures, written here by `python tools/midjourney/import.py make fx/dust fx/foam fx/butterflies` from `assets-src/midjourney/`. `tools/particles.py` cuts the dust into four cells and stores shade in the colour and density in alpha; `tools/butterflies.py` cuts one wing of each butterfly. The prompts are in `tools/midjourney/prompts.json`.
