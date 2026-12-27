# Arna Valley, the big map

Files: `src/world/region/` (`index.js` the map entry, `data.js` the shipped files, `world.js` land and cover at any point, `terrain.js` + `bake.js` one window, `roadNet.js` roads as traffic sees them, `places.js`, `houses.js`, `sites.js`, `bridges.js`, `dam.js`, `roadside.js`, `signs.js`, `loose.js`, `square.js`, `streetLight.js`, `chart.js`, `skin.js`, `mesher.js`, `scenery.js`, `horizon.js`, `overlay.js`, `spots.js`), `public/region/`, `public/built/`, `tools/region/`.

- **A designed place that streams like Endless.** 7.2 × 7.2 km to drive (52 km², Classic is 1), windows of 1024 m, swaps in 256 m steps, `Streamer` with its own worker and `RegionTerrain`. The coarse land is shipped (8 m cells, `land.bin`), not computed, so that every machine has the same land; the window adds the fine shape.
- **The land is made offline**: `tools/region/*.py`, in this order: `land shape1 shape2 roads finish export places picture`, with `REGION_WORK` set to a scratch folder. `places` alone is enough for houses, lamps, rails, climbs and rock gardens (6 s). A road moved means `roads` onward.
- **Roads never cross without a node**: `shut` in `roads.py` closes the land under roads already laid to the next one; a real crossing (Garden street over Main street) needs its own node in `NODES`. Moving one node moves the houses, signs, climbs and `spots.js` distances along it.
- **Roads carry their own heights** (`roads.json`, 2 m steps) and the land is fitted to them, not the other way round. Grades hold by class: main 9 %, side 11 %, gravel 14 %, tracks 20 %. Right-hand traffic; lane middles, stop lines, limits and turn paths come from `RoadNet`, for traffic too.
- `trailDist` is scaled so that 2.85 is the edge of any road, whatever its width: shaders and the grip lookup know one road width.
- **`pave` alpha is "town street"**: no painted edge line, less dirt along the kerb, tar running under the pavement. 0 on the other maps.
- **Everything built shares one material** (`skin.js`, program `region-skin`, two texture arrays): a second program would compile in play. The look sits in the vertices (`aLook`, `aTint`); windows, curtains and shop fronts are drawn by the shader. Paint on the road is the same program with a polygon offset.
- **Houses are built in play, a few per frame** (`scenery.js`): plain bodies for the whole map at load, the detailed ones within 230 m. Colliders come from the plain body and go through their own `ColliderStream`.
- A `Mesher`'s vertices are relative to the mesh's own position (`put(M, x, z)`): `at(...)` takes offsets from it, not world coordinates. Bridges once stood at twice their coordinates, unseen by every test.
- Reservoir water ends at the dam line (`belowDam` in `world.js`): lake cells are 16 m and stuck out through the dam.
- Signs are drawn on two canvases at load (`SignAtlas`), so names and distances come from the road network.
- **Signs, fence panels and bales are `Movers`** (`loose.js`): drawn with the rest of their 128 m cell, and given a mesh of their own only once hit (their vertices in the cell are folded away). Their height comes from the loaded land, so `extras.moved()` runs after the new land is in place (`main.js`).
- **Street lamps** are 8 light points nearest to the camera, added by hand in the ground's and the houses' shaders (`streetLight.js`, `OVERLAY` only): a real light for each would be a new program for every material. Cars, trees and grass don't get this light.
- Hill climbs (`climbs`, up to 46 % on average) keep the land's own bumps and are not in `RoadNet`: no traffic, no signs.
- Lake shores are bent by noise in `macro` (`world.js`), streams end where the lake gets 0.7 m deep; the shore must stay within the 22 m margin of the lake mask in `cover.bin`.
- Checks without a browser: build a window in Node with `buildRegionWindow` (3.5–5 s each); most mistakes show in a top-down picture of it.
