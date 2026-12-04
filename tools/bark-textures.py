# Rebuilds public/bark/: the trunks' bark photos (CC0), each packed into two AVIFs, <kind>-a.avif (albedo rgb,
# height a) and <kind>-n.avif (OpenGL normal rgb). Sources: Poly Haven and ambientCG scans; the birch, which neither
# has, from assets-src/birch-bark/ (made tileable here, its height and normals taken from its shading).
# Needs Pillow 11+ (AVIF) and numpy:  python tools/bark-textures.py [kind ...]
import io, os, sys, zipfile, urllib.request
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'public', 'bark')
BARKS = {   # game bark -> source, size in the game (px; the metres each covers are in foliage.js BARK)
    'pine': ('polyhaven', 'pine_bark', (1024, 1024)),
    'spruce': ('ambientcg', 'Bark014', (1024, 1024)),
    'oak': ('polyhaven', 'jolcham_oak_bark_01', (768, 1536)),
    'wood': ('polyhaven', 'rough_wood', (512, 512)),
    'birch': ('local', 'birch.jpg', (1024, 1536)),
    'birchfoot': ('local', 'birch-foot.jpg', (512, 768)),
}

def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'offroad-bark-textures'})
    return urllib.request.urlopen(req).read()

def gray(im):
    a = np.asarray(im).astype(np.float32)
    if a.ndim == 3: a = a[..., 0]
    return a / (65535.0 if a.max() > 255 else 255.0)

def stretch(h):   # the height to the full range
    lo, hi = np.percentile(h, 0.5), np.percentile(h, 99.5)
    return np.clip((h - lo) / max(hi - lo, 1e-6), 0, 1)

def polyhaven(pid):
    get = lambda kind, ext: Image.open(io.BytesIO(fetch(f'https://dl.polyhaven.org/file/ph-assets/Textures/{ext}/1k/{pid}/{pid}_{kind}_1k.{ext}')))
    return get('diff', 'jpg').convert('RGB'), gray(get('disp', 'png')), get('nor_gl', 'png').convert('RGB')

def ambientcg(aid):
    z = zipfile.ZipFile(io.BytesIO(fetch(f'https://ambientcg.com/get?file={aid}_1K-JPG.zip')))
    get = lambda part: Image.open(io.BytesIO(z.read(f'{aid}_1K-JPG_{part}.jpg')))
    return get('Color').convert('RGB'), gray(get('Displacement')), get('NormalGL').convert('RGB')

# ---- a picture made tileable: each pair of opposite edges overlapped and cut along the seam where they differ least
# (image quilting), feathered over a few pixels
def seam_cut(a, b):
    # a, b: overlap strips (h, w, c) left / right of the cut; returns per-row cut position
    cost = ((a - b) ** 2).sum(-1)
    h, w = cost.shape
    acc = cost.copy()
    for y in range(1, h):
        prev = acc[y - 1]
        l = np.r_[np.inf, prev[:-1]]; r = np.r_[prev[1:], np.inf]
        acc[y] += np.minimum(np.minimum(l, prev), r)
    cut = np.zeros(h, int)
    cut[-1] = int(np.argmin(acc[-1]))
    for y in range(h - 2, -1, -1):
        x = cut[y + 1]
        lo, hi = max(0, x - 1), min(w, x + 2)
        cut[y] = lo + int(np.argmin(acc[y, lo:hi]))
    return cut

def tile_x(img, ov):
    # the right edge's strip laid over the left edge's, joined along the cheapest seam: width - ov, wraps seamlessly
    h, w, _ = img.shape
    left, right = img[:, :ov], img[:, w - ov:]
    cut = seam_cut(right, left)
    xs = np.arange(ov)[None, :]
    k = np.clip((xs - cut[:, None]) / 6.0 + 0.5, 0, 1)[..., None]   # 0: the right strip, 1: the left
    out = img[:, :w - ov].copy()
    out[:, :ov] = right * (1 - k) + left * k
    return out

def make_tileable(img, ov=96):
    img = tile_x(img, ov)
    return tile_x(img.transpose(1, 0, 2), ov).transpose(1, 0, 2)

def local(name):
    src = Image.open(os.path.join(ROOT, 'assets-src', 'birch-bark', name)).convert('RGB')
    a = make_tileable(np.asarray(src).astype(np.float32) / 255.0)
    rgb = a
    # height from the shading: the bark's dark marks and furrows lie deep. Large blotches of colour are not relief:
    # the luminance minus its blur over ~60 px, plus a little of the blur
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    blur = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(30))).astype(np.float32) / 255.0
    h = stretch(np.clip((lum - blur) * 1.6 + 0.5 + (blur - blur.mean()) * 0.3, 0, 1))
    hs = np.asarray(Image.fromarray((h * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32) / 255.0
    # normals (OpenGL: +y up in the picture) from the height, wrapping at the edges
    k = 5.0
    dx = (np.roll(hs, -1, 1) - np.roll(hs, 1, 1)) * 0.5 * k
    dy = (np.roll(hs, 1, 0) - np.roll(hs, -1, 0)) * 0.5 * k
    n = np.dstack([-dx, -dy, np.ones_like(hs)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    nrm = ((n * 0.5 + 0.5) * 255 + 0.5).astype(np.uint8)
    return Image.fromarray((rgb * 255 + 0.5).astype(np.uint8)), h, Image.fromarray(nrm, 'RGB')

os.makedirs(OUT, exist_ok=True)
only = sys.argv[1:]
for name, (src, sid, size) in BARKS.items():
    if only and name not in only: continue
    diff, h, nrm = polyhaven(sid) if src == 'polyhaven' else ambientcg(sid) if src == 'ambientcg' else local(sid)
    h = Image.fromarray((stretch(h) * 255 + 0.5).astype(np.uint8))
    diff, h, nrm = (im.resize(size, Image.LANCZOS) if im.size != size else im for im in (diff, h, nrm))
    # (the normals renormalised after the resize)
    n = np.asarray(nrm).astype(np.float32) / 127.5 - 1
    n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)
    nrm = Image.fromarray(((n * 0.5 + 0.5) * 255 + 0.5).astype(np.uint8), 'RGB')
    Image.fromarray(np.dstack([np.asarray(diff), np.asarray(h)]), 'RGBA').save(f'{OUT}/{name}-a.avif', quality=52, subsampling='4:2:0', speed=3)
    nrm.save(f'{OUT}/{name}-n.avif', quality=50, subsampling='4:4:4', speed=3)
    print(name, sid, size)
