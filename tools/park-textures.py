# Rebuilds public/park/: the proving ground's photo textures (Poly Haven, CC0, from the 1k sources) packed as the
# ground's are (tools/ground-textures.py): <name>-a.avif (albedo rgb, height a) and <name>-n.avif (OpenGL normal rgb),
# at 512 px (the park's texture array, world/parkMaterial.js). Needs Pillow 11+ (AVIF):  python3 tools/park-textures.py
import io, os, urllib.request
import numpy as np
from PIL import Image

LAYERS = {   # name -> Poly Haven id (parkMaterial.js PHOTOS)
    'concrete': 'dirty_concrete', 'brushed': 'brushed_concrete_03', 'planks': 'weathered_planks',
    'bark': 'pine_bark', 'container': 'container_side',
}
SIZE = 512
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'park')

def get(pid, kind, ext):
    url = f'https://dl.polyhaven.org/file/ph-assets/Textures/{ext}/1k/{pid}/{pid}_{kind}_1k.{ext}'
    return Image.open(io.BytesIO(urllib.request.urlopen(url).read()))

def gray(im):
    a = np.asarray(im).astype(np.float32)
    if a.ndim == 3: a = a[..., 0]
    return a / (65535.0 if a.max() > 255 else 255.0)

os.makedirs(OUT, exist_ok=True)
for name, pid in LAYERS.items():
    diff = get(pid, 'diff', 'jpg').convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
    h = gray(get(pid, 'disp', 'png'))
    lo, hi = np.percentile(h, 0.5), np.percentile(h, 99.5)   # stretch the height to the full range
    h = np.clip((h - lo) / max(hi - lo, 1e-6), 0, 1)
    hm = Image.fromarray((h * 255 + 0.5).astype(np.uint8), 'L').resize((SIZE, SIZE), Image.LANCZOS)
    nrm = get(pid, 'nor_gl', 'png').convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
    Image.fromarray(np.dstack([np.asarray(diff), np.asarray(hm)]), 'RGBA').save(f'{OUT}/{name}-a.avif', quality=62, subsampling='4:2:0', speed=3)
    nrm.save(f'{OUT}/{name}-n.avif', quality=60, subsampling='4:4:4', speed=3)
    print(name, pid)
