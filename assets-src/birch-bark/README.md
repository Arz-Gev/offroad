# Birch bark

`birch.jpg` (white bark) and `birch-foot.jpg` (the black, fissured foot of an old birch) are the sources of
`public/bark/birch-*.avif` and `birchfoot-*.avif`. Neither Poly Haven nor ambientCG has a CC0 scan of birch bark, so
both were generated with an AI image model (GPT Image, 1024 x 1536, high quality), from these prompts:

- white: "A straight-on, evenly lit photograph of silver birch bark that fills the whole frame edge to edge, for use as
  a texture map. Chalk-white bark with faint cream, pale grey and pinkish tones, crossed by many fine horizontal dark
  grey-brown lenticels of different lengths, a few thin curling papery strips peeling sideways, scattered small black
  horizontal marks and one dark rough patch. The bark surface is flat to the camera, with no trunk edges, no
  background, no sky and no leaves. Soft overcast light with no cast shadows and no highlights, sharp focus
  everywhere, like a texture scan."
- foot: the same, for "the bark at the foot of an old silver birch tree ... Thick, deeply fissured blackish-grey bark
  broken into rough vertical ridges and plates, with dark furrows between them and a few small patches of grey-white
  bark showing through."

In `birch.jpg` a large branch scar was covered with the bark below it: on a tiling texture it stood in a column up
every trunk. The birch's black marks come from the shader instead (`bark.js` `barkMarks`), at random places.

`tools/bark-textures.py` makes them tileable (each pair of opposite edges overlapped by 96 px and joined along the
seam where they differ least), takes the height from their shading (dark marks and furrows lie deep) and the normals
from the height.
