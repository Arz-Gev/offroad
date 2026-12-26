import io, os, sys, urllib.request
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'ground')
SRC = os.path.join(HERE, '..', 'assets-src', 'ground')
SCANS = {
    'grass': 'forrest_ground_01', 'dirt': 'rocky_trail_02', 'mud': 'brown_mud_02',
    'sand': 'rocky_trail', 'forest': 'forrest_ground_03', 'soil': 'brown_mud_dry',
}
LOCAL = {
    'rock': dict(mean=(0.262, 0.254, 0.236), flat=0.85, fine=26, sat=0.8, cap=0.5),
    'cliff': dict(mean=(0.236, 0.228, 0.214), flat=0.6, fine=34, sat=0.9, cap=0.6),
    'canopy': dict(mean=(0.03, 0.041, 0.019), flat=0.85, fine=40, sat=0.75, cap=0.45),
    'scree': dict(mean=(0.232, 0.222, 0.19), flat=0.5, fine=40, sat=0.9, cap=0.7),
    'alpine': dict(mean=(0.118, 0.122, 0.052), flat=0.7, fine=40, sat=0.8, cap=0.6),
    'crag': dict(mean=(0.222, 0.217, 0.206), flat=0.45, fine=46, sat=0.9, cap=0.7),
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

os.makedirs(OUT, exist_ok=True)
only = sys.argv[1:]
for name, pid in SCANS.items():
    if only and name not in only: continue
    diff = np.asarray(get(pid, 'diff', 'jpg').convert('RGB'))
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
