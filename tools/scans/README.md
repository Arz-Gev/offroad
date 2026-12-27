# Scanned plants and sky

Rebuilds `public/trees/`, `public/leaves/grass.webp`, `public/sky/cumulus.webp` and the forest seen from above from Poly Haven's CC0 scans. Needs Python with numpy, scipy, Pillow and OpenEXR, and Node with `@sparticuz/chromium` and `puppeteer-core` for the browser that draws the pictures. Everything downloaded goes into the folder named by `SCANS`.

1. `node page.mjs 7100 7101` opens the page that draws, and stays running.
2. Conifers: `fetch.py fir_tree_01 2k` and `fetch.py pine_tree_01 2k`; `fetch.py tree_small_02 1k` for the leaf trees' crown; `twigs.py` (model and the word its twig material holds, like `fir_tree_01 twig` and `tree_small_02 leaves`) finds the seven twigs a tree is copied from and where each copy sits; `bake_twigs.py` draws each from above and from the side; `pack_trees.py` writes the game's files.
3. Grass: `fetch.py` the plants listed at the top of `grass.py`, with their `Diffuse`, `Alpha` and `dry_diff` maps as separate files; `grass.py` draws the sixteen strips (`SETS`), `pack_grass.py` grades and packs them.
4. Clouds: the 4k EXR of `kloofendal_48d_partly_cloudy_puresky` as `sky48.exr`; `clouds.py` fits the clear sky and cuts the clouds out.
5. The forest from above: post `canopy.js` to `/eval` of the page, then `pack_canopy.py`.
