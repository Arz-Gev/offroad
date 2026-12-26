# Dust and foam pictures

Sources of `public/fx/particles.webp` (the dust drawn by `src/particles.js`) and `foam.webp`, generated with an AI image model
(GPT Image, high quality). `python tools/particles.py` cuts the dust into four cells and stores shade in the colour and density in alpha.

- `dust.webp`: "Studio photograph on a pure black background: four separate soft puffs of fine dry dust hanging in the air, arranged in a two by two grid with wide black gaps between them, so that no puff touches another one or the edge of the picture. Each puff is a roughly round billowing cloud, thick and bright in the middle with cauliflower-like lobes, thinning into faint wisps at its edge, and each has a different shape. The dust is neutral white. Flat even light from the front, no coloured light, no floor, no objects, no text."
- `foam.webp` (source of `public/fx/foam.webp`, the foam on the water behind the car, made to tile by the same script): "Straight top-down photograph of thin white foam floating on completely black, still water: a lace of broken foam lines, small open cells and scattered bubbles covering the whole picture evenly from edge to edge, with black water showing through everywhere. Neutral white foam, flat even light, no reflections, no waves, no shore, no objects, no text. The pattern has the same density everywhere, like a seamless texture."
