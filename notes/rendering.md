# Rendering: shaders, light, the look, the world, maps, time of day, frame time

Files: `world/` (terrain, terrainView, textures, debris, trees, grass, undergrowth, water, props, `colliderStream.js`, `sky.js` + `atmosphere.js`, `clouds.js`, `weather.js`, `environment.js`, `life.js`, `foliage.js` + `leafLight.js`, `wind.js`; the maps: `maps/`, `worldgen.js`, `windowBake.js`, `windowWorker.js`, `streamer.js`, `origin.js`), `render/` (`pipeline.js` HDR post, `quality.js`, `cascadeShadow.js`, `shaderPatches.js`, the indirect light `gi.js` + `giWorld.js` + `giScreen.js`, `skyline.js` the land's far shadow, `volumetricFog.js`); splashes and dust in `effects.js`.

## Conventions

- **Local frame** (`world/origin.js`): everything is in local coordinates, the land window's centre at (0, 0). On the endless map a window swap shifts the scene and the physics by whole 256 m steps (`hooks.apply` in `main.js`), so every system with state in world space has a `shift(dx, dz)`, including the temporal passes' last-frame camera and trucks and the shadow grids' pivots (missed, they flashed for one frame at every swap). A shader pattern tied to the ground (texture tiles, noise, hashed cells) reads the pattern position (local + `uPat`), its period snapped with `pp()` / `ppf()` to divide `PAT_PERIOD`, a hashed cell index taken modulo `PAT_PERIOD / cell`; ground-data lookups read the local position. JS placement near the truck is seeded from absolute positions (`ORIGIN`).
- **Physics heights on the GPU**: an R32F texture in the heightfield's layout (`ix * NN + iz`), so `texelFetch(t, ivec2(iz, ix))`, with Rapier's cell split (`notes/physics.md`). Trees, rocks and the hut sit on `surfaceHeight`.
- **Light units**: the sun at noon is ~4 scene units, the moon ~0.2 (`sunE` / `moonE` in the `environment.js` keys). A beam-lit road should be a bright mid tone, moonlit ground dim and blue; the lamp peaks and `LAMP_KNEE` were checked against this.
- **Shadow layers** (`render/cascadeShadow.js`): three's `WebGLShadowMap` tests object layers against the *view* camera, not the shadow camera, so the shadow pass sets the view camera's layers per tile. World tiles draw layer 0 + `SHADOW_LAYER` (shadow-only proxies: a near crown casts from a lighter twin), the nearest also `NEAR_SHADOW_LAYER` (shrubs and junipers), the player's car has a sharp tile of its own (`CAR_LAYER`). Friends' cars stay on layer 0.
- **Quality presets** (`quality.js`, applied live): every field has a `g`-prefixed setting (`presetToGfx` / `gfxToQuality`); changing one switches `quality` to `custom`.

## Traps: three.js and shaders

- `flat` is a reserved GLSL word, and GLSL ES 3.0 has no `bitCount`. three r186 has no `PCFSoftShadowMap`: use `PCFShadowMap`. Reading a half-float render target back needs a `Uint16Array` (a `Float32Array` is an INVALID_OPERATION and the pixels stay zero).
- **The sun is a `SunLight`** (`sunLights[]`, `NUM_SUN_LIGHTS`), not a DirectionalLight: code written against `directionalLights` / `NUM_DIR_LIGHTS` silently never runs.
- The Sky shader is very bright: by day bloom needs a high threshold (`bloomThr` in the `environment.js` keys), or everything washes out white.
- Screen-space bump mapping in the terrain shader wrecked the normals and hid all ground shadows. For ground detail use a real normal map.
- Canvas `putImageData` premultiplies alpha and destroys colour where alpha is low. Procedural textures go straight into `DataTexture`s. AVIF with alpha is decoded with `premultiplyAlpha: 'none'` (the ground photos' alpha is height).
- **16 texture units** a program, the samplers of both stages counted together. The terrain shader binds 13 (12 without sun shadows) and the lamps add 3 (two cookies and the head spot's shadow): exactly 16; a downloaded car's paint is at 16 too. Every `SpotLight.map` (cookie) and every shadowed point light adds a sampler to *every* lit program, and going over breaks materials on most GPUs ("Trying to use 17 texture units"). That is why searchlights have no cookie, a car has at most one aux cookie and the muzzle flash light casts no shadow, and why the terrain shares textures: the cloud coverage with three's DFG table (`cloudDFGTexture`), the land's far shadow as the second layer of the vista's land texture (`tFarHeight`), the ground data and the land data as one two-layer texture (`tGround`). Don't fit the budget by dropping a lookup in the lamps' shader variant: a terrain variant without cloud shadows lit the whole ground as if the clouds had gone whenever a lamp was on.
- **Lights hash**: changing a light's visibility or shadow flag recompiles every lit program. By day the car's lamps are `visible = false` unless switched on (kept visible they cost 1.5–2 ms a frame on High); at night (`env.night`) they stay visible at intensity 0, so switching them never recompiles. Lights that flash (the muzzle flash) stay in the scene at intensity 0 for the same reason. The day → night switch recompiles once (the parked hitch; a `renderer.compileAsync` prewarm with the lights visible would remove it). The load draws one real frame with all lamps on, high beam, frustum culling off: the GPU builds a material's pipeline state on its first draw into a target, and without that frame a lamp switched on where the first view had not looked stalled 130–220 ms, no new program needed.
- **A render target's texture cannot go through three's uniform templates** (`ShaderLib` / `UniformsLib`): they are cloned per material, and a render target's texture clones to null. What every lit material reads from one (the traced light's atlas) goes in as shared uniform objects when each material compiles (`installGI` in `render/gi.js`, through `Material.prototype.onBeforeCompile`). A `DataTexture` does clone, the copies sharing its source: to rewrite one in place, upload through the original (`renderer.initTexture`).
- **MSAA extrapolates varyings** at the edges of triangles: a value that stays within 0..1 inside one can come out below 0 there, and `pow` of it is NaN (one NaN pixel, spread by bloom, fills the screen). Clamp before `pow`, `sqrt` or `log` (`leafSun` in `world/leafLight.js`).
- The terrain has no vertex normal, so a zero `vSunShadowWorldNormal` must not be normalised (NaN made every ground lookup read as lit).
- **A shadow sampler with no shadow map**: a material with its own `sampler2DShadow` (dust, pollen, the mist) gets a colour texture from three when there is no map (shadows off): every draw is a GL error (1282) and draws nothing. Bind `NO_SHADOW_MAP` (`cascadeShadow.js`), a 1×1 depth texture with compare.
- A geometry without a `normal` attribute compiles as `FLAT_SHADED` (no `vNormal`): the grass carries a dummy one.
- `DoubleSide` flips the normal on back faces: foliage and grass shaded as if facing inward (half the grass black). Foliage uses `NO_FLIP_NORMAL`.
- Program variants include the output colour space: `compileAsync` must run with the HDR target bound (`compileScene()` in `main.js`).
- **Light probe**: three's `fromScene()` does the whole PMREM prefilter in one frame (a 35 ms hitch); `updateProbe` spreads it over ~15 frames using PMREMGenerator internals (three is pinned) and falls back to `fromScene` if they're missing. `env.settle()` finishes it synchronously (tests, screenshots).

## Traps: GPU and frame time

- **Never read the GPU back while playing.** Any read-back mid-frame, even an "async" one (a pixel buffer and a fence, three's `readRenderTargetPixelsAsync`), broke Chrome's frame pacing on the M1 Pro: every tenth frame or so took 70–100 ms while the rest took 8, the fps held and the picture jumped. Keep GPU-made values on the GPU (the light at the truck is three texels in the screen atlas, `writeHere`).
- **Never read a render target (the sun's shadow map) in a vertex shader**: the frame's vertex work then waits for that pass. The dust's points doing so cost ~2 ms a frame with no dust in the air.
- **One long fragment shader is slow in small batches**: the GPU runs many short shaders side by side but each long one start to end. A probe tracing its 16 rays in one shader cost a millisecond a frame however few probes were due; one ray per texel, then a cheap pass that sums them (`giWorld.js`), halved it. A `return` at the top of a long shader does not make the skipped pixels free: draw only the pixels that are due (scissor).
- **A big upload in one frame is a hitch** (21 MB of float textures at a window swap: a 120 ms frame). Allocate the storage once (a `DataTexture` with `source.dataReady = false`, `renderer.initTexture`), fill it over several frames in strips with `renderer.copyTextureToTexture` from a `DataTexture` the renderer has never used (three then copies straight from its array with `texSubImage2D`), then swap the textures (`giWorld.prepareWindow` / `applyWindow`).
- The terrain shader is one compiled program for many paths, register- and branch-sensitive: the rock structures are baked because computed in the shader they cost 2–4 ms, and patches with no rock in reach draw with a `NO_ROCK` build because the rock code, even unused, slowed every terrain pixel by ~40 %.
- **Car batches** (`vehicle/model/batched.js`) are kept for ANGLE on D3D11 (Windows), where a draw costs more.

## The look (the player's brief)

A summer remembered, vivid and alive. Keep the full tonal range: the player rejected lifted shadows, a wide glow and a milky haze as "a cheap filter", but missed the soft dreamy feel once it was gone. So: deep shade, a strong warm sun, an ACES curve (`pipeline.params.tone`) and saturated colour, softened by a diffusion glow (`mist`: a blur of the frame that only lightens, so light spills from bright areas into the dark beside them and what is dark all round stays black), a hint of lavender in the deepest shade (`shadowCol`) and a vignette that closes in towards `vigCol`, never black. The parts are time-of-day keys in `environment.js`.

- The glow is a finish, not the lighting: the picture has to stand with Bloom off (which turns the mist off too). Where the eye has opened up to a dark place the mist is turned down (`mistRef`): both together were a milky veil.
- The Brightness setting is a gamma on the final picture, after the grade (`params.gamma`), so it never touches the grade's balance; its 100 % is the player's pick and the time-of-day keys are tuned under it.
- Judge a lighting change with Bloom off as well as on, in a wood, in a cabin and at a low sun as well as on the meadow, against pictures of the code before it from the same views (`git archive HEAD` served on another port).

Picked or rejected by the player, don't change unasked:

- Ground: how far the photos are stretched past their real size (at their own size the stones went below a pixel a few metres away), how soft the layers' edges are and how far they wander, how much of the rock's joints, cracks and layers shows. The defaults of the sliders under Graphics > Ground textures and Graphics > Rock lines are the player's picks.
- Photo detail alone reads as one flat colour beyond a few metres and adds nothing in motion: the ground's look comes from what varies over 5–100 m (the land data, `bakeLand` in `windowBake.js`) and from real 3D detail (`debris.js`, the relief).
- The rock's lines (rows of blocks, the beds' ledges, the slabs' joints and cracks) belong on near-vertical faces: on rounder rock and from above they wound about like snakes and drew a net of polygons, and the player wanted every line gone. The Rock lines sliders bring back as much as wanted.
- Debris casts no shadows (0.4–3 ms on Ultra; the player turned them off).
- Moss is bright green patches, not darker cushions.
- No trees in pink blossom, no petals (they broke the summer landscape). No painted cumulus towers on the horizon (flat cut-outs).
- The grass's density, height and width curves (`grassCurve` in `quality.js`) are tuned by eye by the player.
- Clouds: scale cues matter more than detail. Clouds of a few hundred metres with flat bellies at one height, grey undersides and lit domes read as far and big; big, soft, evenly lit ones read as pasted onto the sky, and thin low-density ones as smoke. Lit clouds near white clip flat in the tone curve: keep their sun gain (`uSunGain`) where the shade sides stay grey.

## World

- **Clouds** (`world/clouds.js`): one 2D coverage places the clouds and their shadows on the ground (`CLOUD_GLSL`, in every lit material's sun shadow).
- **Ground** (`textures.js`, `terrainView.js`; `tools/ground-textures.py` rebuilds `public/ground/`, needs Pillow 11+):
  - The stones the ground paints beyond the 3D ones follow `stoneDens`, a mirror of `stoneDensity` in `debris.js`: keep the two in step.
  - On rock only the rock grass grows (`uRock`): the meadow tufts and ferns read as stickers there. Stones out to 48 m on Ultra cost ~2 ms for stones too small to see.
  - The relief is parallax occlusion (`pomAt`, High and Ultra): real displacement needs triangles, and WebGL2 has no tessellation.
- **Traced indirect light** (Graphics > Indirect light, `GI_LEVELS` in `quality.js`): probes for the world at large (`render/giWorld.js`), a screen pass for what is close (`render/giScreen.js`, a visibility bitmask after Therrien et al.), read by every lit material from one atlas (`render/gi.js`). Off on Low and Mobile and where float textures cannot be filtered: then the estimate in `gi.js`.
  - With it on there is no fill light (`env.traced`) and no SSAO pass.
  - The probes see only the land, the tree crowns and the sky (what that leaves out: `TASKS.md`, known gaps). The estimate has no occlusion by things at all.
  - `env.soften()` before a refresh of the look that is a small step of something gradual (time passing, the weather, a new window) keeps the eye adaptation running through it; a new place or camera resets it (`afterPlace`, `APPLY.camera`).
- **SSAO** (`pipeline.js`, only without the traced light): flat ground must read exactly 1.0 (check `pipeline.ao[1]` via `readRenderTargetPixels` into a Uint16Array of half floats). That takes depth samples snapped to full-res texel centres, central-difference normals except across depth edges, a distance-scaled occluder threshold, and a 4×4 Bayer rotation with a depth-aware 4×4 blur averaging exactly one period; without these flat ground showed bands and dot grids.
- **Maps** (`world/maps/index.js`): a map is a source of *windows*: 1024 m of land on a 0.5 m grid plus an 8 km render-only vista. Every world system draws and collides with whatever window it is given, so a new map only has to make windows.
  - **Classic** (`maps/classic/`): its trees, logs, boulders and hut are placed by their own random sequences (`bake.js`), so they stand where they always stood: keep the order of the `rnd()` calls, and put any new test of the land in the placement passes through `was` (the reshaped stream valley replays the passes' recorded answers; a plain test took other random numbers and moved every later tree on the map). The stream's route (`STREAM`) was found by a search for a line that runs downhill all the way: the land is full of hollows lower than the lake, and a line drawn by hand left the water up to 20 m in the air.
  - **Endless** (`maps/endless.js`, `worldgen.js`): windows are built in a worker and streamed in round the truck (`streamer.js`). Every random choice is seeded from absolute coordinates, so two windows agree where they overlap.
- **Auto quality** (`updateAutoQuality` in `graphics.js`, called from the rAF loop only, so `game.tick` tests don't trigger it): ladder low → ultra; start = the preset saved for this GPU + screen (`offroad.autoQuality.v1`, which then only steps down) or a guess from the GPU name. < 45 fps → one down; ≥ 57 → try one up, keep it only if it holds 50, else the ceiling stays below. A hidden pane doesn't measure; a throttled but visible one measures low.
- **Mobile preset** (Auto on phones and tablets, `isMobileDevice` incl. iPadOS): no AA, shadows, SSAO or grass; `updateDynamicResolution` (`graphics.js`) moves the pixel density in steps to hold 45–60 fps and only resizes buffers, never recompiles. `game.updateDynamicResolution(dt, false)` takes fake frame times for tests.
- **Foliage atlas** (`public/leaves/atlas.webp`): generated with an image model on key colours, cut out and graded to the albedo the lighting expects. Its mips are made at load, keeping each cell's coverage at the alpha test: plain mips thinned far crowns to nothing.

## Time of day (`world/environment.js`)

- **One number**: the hour, 0..24. `env.setHour(h, { instant })` is the only entry point (`APPLY.time` in `main.js`): `instant` for the slider, buttons and startup, otherwise a sweep *forward* over `ANIM_TIME` (N key).
- **Key frames** (`KEYS`) with a periodic monotone cubic between them (no overshoot, so a key renders exactly its own values). To add a look, add a key; a key's `pin: [elev, azim]` puts the sun exactly there.
- **Continuous, never a mode switch**: direct light = sun + moon, each fading with its own height; fog and sky colours = a sun part + a moon part.
- **Exposure**: the day keys adapt within `minEx`..`maxEx`, dusk and dawn are fixed, blue-hour and pre-dawn keys run fully adaptive, else the frame dips to black between sun and moon.
- **`env.darkness`** (0..1) drives everything that fades; **`env.night`** is the same with hysteresis, only for decisions that change the lights hash (lamp visibility, automatic headlights via `env.onNightChange`).

## Frame-time baselines

| What | Value |
|---|---|
| Whole frame, RTX 3070 at 2560 x 1440 (interleaved minima; meadow / forest / quarry / ford) | Medium 4.5 / 8.3 / 4.4 / 6.6 ms, High 6.1 / 10.2 / 5.0 / 8.2, Ultra 7.7 / 12.2 / 6.7 / 10.3 |
| Whole frame, M1 Pro, visible window 1728x908 @2 (meadow / forest / trail drive) | low 5 / 7 / 5.5 ms, medium 8 / 11 / 9, high 13 / 17.5 / 14, ultra 17 / 22.5 / 19 |
| Traced indirect light (off / on interleaved, headless, M1 Pro at 2880 x 1620, meadow / wood) | its levels low 1.4 / 1.0 ms, medium 2.2 / 0.7, high 4.6 / 2.5 (the presets Medium, High, Ultra). The probes alone ~0.4 ms (all of them at once: 3.4 ms) |
| Other costs on High (M1 Pro at 2880 x 1620) | ground relief 0.7–1.9 ms (the most on rock and scree), rock 0.6–1.3, debris 0.1–0.8 (scree slopes), the indirect light's estimate 0.6–1, the land's far shadow ~0.5, clouds, volumetric fog, mist and depth of field 0.4–0.7 each |
| Load to "Ready" (M1 Pro; stage times in `game.loadLog`) | Classic ~5.5 s (~3.4 s of it making the terrain on the main thread), Endless ~7–10 s, then a 20–30 ms frame at each window swap |

What is left to speed up in WebGL costs the look, so it needs the player: distant trees' impostors in the near shadow cascade (~0.9 ms in the forest; dropping them loses far trees' shadows on near ground at low sun), the car glass drawn in two passes (~0.1 ms CPU; one pass may sort differently). The terrain shader (~3 ms) is the largest single cost.

## Measuring

- **GPU timing** drifts ±30 % with other GPU load (other agents' headless pages, the in-app browser): compare interleaved runs, and end CDP runs on `about:blank`.
- **The cost of one pass**: the frame time of a steady run with the pass done once and done eleven times a frame, or switched off and on, interleaved, the minimum of each. What did not hold up: a `readPixels` of the canvas does not wait for passes the canvas does not depend on, a timer query between frames reads high and unsteady (an idle GPU clocks down), a readback after every pass adds a wait of its own. Measure a terrain shader change by compiling it out (an `if (false)`), not by a uniform toggle. `grass.setTiming(renderer, true)` times the grass on the GPU.
- The player wants numbers from a visible Chrome window (`size=window` / `SIZE=window`), not headless. WebGL timer queries are useless on the M1 Pro (ANGLE on Metal reports 4–7x the frame): `glprofile.mjs` finds costs by switching systems off. On the 120 Hz screen Chrome shows a WebGL game at 60 fps unless the whole frame fits in 8.3 ms; `--disable-gpu-vsync --disable-frame-rate-limit` (plus `--test-type` to hide the warning bar) shows the uncapped rate, `gfxbench raf=<s>` measures it.

Tools (`node tools/<name>`; they need a dev server and a Chrome started with `--remote-debugging-port` and its own `--user-data-dir`; env `CDP_PORT` (9341), `URL` (http://localhost:5181/), `PARAMS` (extra query string)):

- `gfxbench.mjs [preset=high] [views=all|forest,meadow,...] [frames=90] [out=dir] [size=1920x1080@2|window] [dust=0] [raf=5]`: median / p90 frame ms per view with the GPU waited for, draw calls, triangles, a picture per view.
- `gfxshots.mjs out=dir [preset=high] [views=all|meadow,...] [size=1920x1080@2] [car=defender]` (`SET='{"gBloom":false}'` changes settings after the load): the same frame every run, for before / after pictures. `gfxshots.mjs diff=dirA,dirB out=dirDiff` compares two runs.
- `glprofile.mjs [preset=high] [view=forest] [frames=60] [toggles=0] [size=1920x1080@2|window]`: draw calls and page JavaScript per pass, then the frame time with each system switched off in turn. Views: meadow, forest, ford, lookout, forestNight, drive.
- `hitchtest.mjs [preset]` (`SIZE=window`): median and worst frame around lamp switches and the time-of-day sweep, frames over 50 ms.
