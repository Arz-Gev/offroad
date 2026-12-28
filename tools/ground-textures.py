import io, os, sys, urllib.request
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'ground')
SRC = os.path.join(HERE, '..', 'assets-src', 'ground')
SCANS = {
    'grass': dict(pid='sparse_grass', mean=(0.092, 0.098, 0.040), sat=0.75),
    'dirt': dict(pid='rocks_ground_03', mean=(0.212, 0.180, 0.132), sat=0.9),
    'mud': dict(pid='brown_mud_02'),
    'sand': dict(pid='rocky_trail'),
    'forest': dict(pid='mud_forest', mean=(0.092, 0.072, 0.048), sat=0.85),
    'soil': dict(pid='brown_mud_dry'),
    'rock': dict(pid='mossy_rock', mean=(0.205, 0.202, 0.176), sat=0.7),
    'cliff': dict(pid='marble_cliff_05', mean=(0.240, 0.232, 0.214), sat=0.85),
    'crag': dict(pid='marble_cliff_06', mean=(0.212, 0.206, 0.196), sat=0.35),
    'scree': dict(pid='aerial_rocks_01', mean=(0.200, 0.192, 0.150), sat=0.8),
    'alpine': dict(pid='aerial_rocks_04', mean=(0.104, 0.106, 0.050), sat=0.8),
}
LOCAL = {
    'clods': dict(mean=(0.226, 0.174, 0.124), flat=0.9, fine=44, sat=0.9, cap=0.5),
    'tar': dict(mean=(0.128, 0.127, 0.122), flat=0.95, fine=30, sat=0.75, cap=0.4),
    'craze': dict(mean=(0.128, 0.122, 0.111), flat=0.8, fine=44, sat=0.9, cap=0.6),
}
SIZE = 1024
LUM = np.array([0.2126, 0.7152, 0.0722], np.float32)

def get(pid, kind, ext):
    url = f'https://dl.polyhaven.org/file/ph-assets/Textures/{ext}/1k/{pid}/{pid}_{kind}_1k.{ext}'
    return Image.open(io.BytesIO(urllib.request.urlopen(url).read()))

def gray(im):
    a = np.asarray(im).astype(np.float32)
    if a.ndim == 3: a = a[..., 0]
    return a / (65535.0 if a.max() > 255 else 255.0)

def stretch(h, lo=0.5, hi=99.5):
    a, b = np.percentile(h, lo), np.percentile(h, hi)
    return np.clip((h - a) / max(b - a, 1e-6), 0, 1)

def cut_path(cost):
    h, w = cost.shape
    acc = cost.copy()
    for y in range(1, h):
        p = acc[y - 1]
        acc[y] += np.minimum(np.minimum(np.r_[np.inf, p[:-1]], p), np.r_[p[1:], np.inf])
    cut = np.zeros(h, int)
    cut[-1] = int(np.argmin(acc[-1]))
    for y in range(h - 2, -1, -1):
        lo, hi = max(0, cut[y + 1] - 1), min(w, cut[y + 1] + 2)
        cut[y] = lo + int(np.argmin(acc[y, lo:hi]))
    return cut

def tile_x(img, ov, soft=5.0):
    h, w, _ = img.shape
    left, right = img[:, :ov], img[:, w - ov:]
    edge = np.abs(np.linspace(-1, 1, ov))[None, :] ** 6 * 4
    cut = cut_path(((right - left) ** 2).sum(-1) + edge)
    k = np.clip((np.arange(ov)[None, :] - cut[:, None]) / soft + 0.5, 0, 1)[..., None]
    out = img[:, :w - ov].copy()
    out[:, :ov] = right * (1 - k) + left * k
    return out

def flatten(a, k, sigma):
    l = a @ LUM
    b = gaussian_filter(l, sigma, mode='reflect')
    return a * ((b.mean() / np.maximum(b, 1e-4)) ** k)[..., None]

def local(name, mean, flat, fine, sat, cap):
    im = Image.open(os.path.join(SRC, name + '.webp')).convert('RGB')
    a = (np.asarray(im).astype(np.float32) / 255.0) ** 2.2
    a = flatten(a, flat, im.size[0] * 0.11)
    ov = int(im.size[0] * 0.17)
    a = np.sqrt(np.clip(a, 0, 4))
    a = tile_x(a, ov)
    a = tile_x(a.transpose(1, 0, 2), ov).transpose(1, 0, 2) ** 2
    l = a @ LUM
    hue = a / np.maximum(l, 1e-4)[..., None]
    avg = a.reshape(-1, 3).mean(0); avg = avg / (avg @ LUM)
    off = hue - avg
    r = np.linalg.norm(off, axis=2, keepdims=True)
    off *= np.minimum(1.0, cap / np.maximum(r, 1e-4))
    a = (avg + off * sat) * l[..., None]
    a = np.maximum(a, 0)
    a *= np.array(mean, np.float32) / a.reshape(-1, 3).mean(0)
    top = np.percentile(a @ LUM, 99.6)
    a *= np.minimum(1.0, top / np.maximum(a @ LUM, 1e-5))[..., None] ** 0.7
    small = Image.fromarray((np.clip(a, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)).resize((SIZE, SIZE), Image.LANCZOS)
    s = np.asarray(small).astype(np.float32) / 255.0
    l = s @ LUM
    wrap = lambda x, g: gaussian_filter(x, g, mode='wrap')
    h = (wrap(l, 0.8) - wrap(l, fine)) + 0.45 * (wrap(l, 6) - wrap(l, fine * 3))
    h = stretch(h, 0.4, 99.6)
    m = np.median(h)
    h = np.where(h < m, h / m * 0.58, 0.58 + (h - m) / (1 - m) * 0.42)
    return np.asarray(small), h

def graded(img, mean, sat):
    if mean is None: return img
    a = (img.astype(np.float32) / 255.0) ** 2.2
    l = (a @ LUM)[..., None]
    a = l + (a - l) * sat
    a *= np.array(mean, np.float32) / a.reshape(-1, 3).mean(0)
    return (np.clip(a, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)

os.makedirs(OUT, exist_ok=True)
only = sys.argv[1:]
for name, o in SCANS.items():
    if only and name not in only: continue
    pid = o['pid']
    diff = graded(np.asarray(get(pid, 'diff', 'jpg').convert('RGB')), o.get('mean'), o.get('sat', 1))
    h = stretch(gray(get(pid, 'disp', 'png')))
    nrm = np.asarray(get(pid, 'nor_gl', 'png').convert('RGB'))
    Image.fromarray(np.dstack([diff, (h * 255 + 0.5).astype(np.uint8)]), 'RGBA').save(f'{OUT}/{name}-a.avif', quality=60, subsampling='4:2:0', speed=3)
    Image.fromarray(nrm, 'RGB').save(f'{OUT}/{name}-n.avif', quality=58, subsampling='4:4:4', speed=3)
    print(name, pid)
for name, o in LOCAL.items():
    if only and name not in only: continue
    diff, h = local(name, **o)
    p = f'{OUT}/{name}-a.avif'
    Image.fromarray(np.dstack([diff, (h * 255 + 0.5).astype(np.uint8)]), 'RGBA').save(p, quality=62, subsampling='4:2:0', speed=3)
    n = f'{OUT}/{name}-n.avif'
    if os.path.exists(n): os.remove(n)
    print(name, 'local', os.path.getsize(p) // 1024, 'KB')
