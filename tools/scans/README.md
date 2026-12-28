# Scanned tree shapes

Rebuilds `public/trees/` from Poly Haven's CC0 scans. Needs Python with numpy, scipy and Pillow, and Node with `@sparticuz/chromium` and `puppeteer-core` for the browser that draws the pictures. Everything downloaded goes into the folder named by `SCANS`.

1. `node page.mjs 7100 7101` opens the page that draws, and stays running.
2. `fetch.py fir_tree_01 2k` and `fetch.py pine_tree_01 2k`; `fetch.py tree_small_02 1k` for the leaf trees' crown; `twigs.py` (model and the word its twig material holds, like `fir_tree_01 twig` and `tree_small_02 leaves`) finds the seven twigs a tree is copied from and where each copy sits; `bake_twigs.py` draws each from above and from the side; `pack_trees.py` writes the game's files.
3. `tools/midjourney/import.py make twigs/pine-top twigs/pine-side twigs/spruce-top twigs/spruce-side` puts the Midjourney needles onto the twigs.
