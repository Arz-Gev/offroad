import sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / 'assets-src/leaves', ROOT / 'public/leaves/atlas.webp'
CELL, COLS, ROWS = 512, 4, 5
OLD = ['spruce', 'pine', 'birch', 'fern', 'bush', 'twigs', 'grassTuft', 'flowers', 'apple', 'oak', 'lavender', 'poppy', 'yarrow', 'juniper', 'seedGrass', 'herb']
CELLS = OLD + ['oak2', 'apple2', 'bush2', 'flowers2']
NEW = {'bush': 'blackthorn', 'flowers': 'meadow', 'apple': 'maple-twig', 'oak': 'oak-twig', 'lavender': 'sage', 'poppy': 'poppy',
       'oak2': 'oak-twig-2', 'apple2': 'crab-apple-twig', 'bush2': 'willow', 'flowers2': 'meadow-2'}
LEAF = {'spruce': (0.056, 0.084, 0.040), 'pine': (0.078, 0.102, 0.053), 'birch': (0.105, 0.145, 0.047), 'fern': (0.082, 0.126, 0.037),
        'bush': (0.078, 0.112, 0.041), 'bush2': (0.105, 0.135, 0.068), 'apple': (0.080, 0.118, 0.040), 'apple2': (0.076, 0.114, 0.041),
        'oak': (0.070, 0.106, 0.036), 'oak2': (0.074, 0.106, 0.037), 'grassTuft': (0.140, 0.156, 0.056), 'herb': (0.078, 0.122, 0.038),
        'juniper': (0.072, 0.096, 0.058), 'seedGrass': (0.150, 0.165, 0.072), 'flowers': (0.105, 0.130, 0.048), 'flowers2': (0.135, 0.145, 0.062),
        'poppy': (0.110, 0.135, 0.054), 'lavender': (0.100, 0.125, 0.055), 'yarrow': (0.110, 0.135, 0.054)}

lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)


def key(path):
    p = np.asarray(Image.open(path).convert('RGB'), float) / 255
    bg = np.array([0.992, 0.008, 0.988])
    m = np.minimum(p[..., 0], p[..., 2]) - p[..., 1]
    a = 1 - np.clip((m - 0.10) / 0.80, 0, 1)
    a[m < 0.10] = 1
    c = np.clip((p - (1 - a[..., None]) * bg) / np.maximum(a[..., None], 0.05), 0, 1)
    solid = np.asarray(Image.fromarray((a * 255).astype('uint8')).resize((a.shape[1] // 4, a.shape[0] // 4), Image.BOX).resize((a.shape[1], a.shape[0]), Image.BILINEAR), float) / 255
    spill = np.clip(np.minimum(c[..., 0], c[..., 2]) - c[..., 1], 0, 1) * np.clip((1.0 - solid * a) * 3 + (a < 0.97), 0, 1)
    c[..., 0] -= spill; c[..., 2] -= spill
    pink = np.clip((np.minimum(c[..., 0] * 0.93, c[..., 2]) - c[..., 1] * 0.9) / 0.06, 0, 1) * np.clip((1.22 - c[..., 2] / np.maximum(c[..., 0], 0.02)) / 0.1, 0, 1)
    straw = c.mean(2, keepdims=True) * np.array([1.12, 1.04, 0.76])
    c += (straw - c) * pink[..., None]
    a = np.clip((a - 0.12) / 0.82, 0, 1)
    ys, xs = np.where(a > 0.35)
    y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
    foot = a[int(y1 - (y1 - y0) * 0.03):y1 + 1]
    fx = (foot.sum(0) * np.arange(a.shape[1])).sum() / foot.sum()
    half = max(fx - x0, x1 - fx) + 4
    size = int(max(2 * half, (y1 - y0) * 1.015 + 6))
    out = np.zeros((size, size, 4))
    ox, oy = int(size / 2 - fx), size - 1 - y1
    for yy0, yy1 in [(max(0, -oy), min(a.shape[0], size - oy))]:
        xx0, xx1 = max(0, -ox), min(a.shape[1], size - ox)
        out[yy0 + oy:yy1 + oy, xx0 + ox:xx1 + ox, :3] = c[yy0:yy1, xx0:xx1]
        out[yy0 + oy:yy1 + oy, xx0 + ox:xx1 + ox, 3] = a[yy0:yy1, xx0:xx1]
    pre = np.dstack([lin(out[..., :3]) * out[..., 3:], out[..., 3]])
    ch = [np.asarray(Image.fromarray(pre[..., k].astype('float32')).resize((CELL, CELL), Image.LANCZOS)) for k in range(4)]
    al = np.clip(ch[3], 0, 1)
    return np.dstack([np.clip(ch[k] / np.maximum(al, 1e-3), 0, 1) for k in range(3)] + [al])


def leaf_colour(cell, target):
    c, a = cell[..., :3].copy(), cell[..., 3]
    g = c[..., 1]
    w = np.clip((g - np.maximum(c[..., 0] * 0.93, c[..., 2])) / np.maximum(g, 1e-4) / 0.12, 0, 1)
    k = w * a
    if k.sum() < 50: return cell
    mean = (c * k[..., None]).sum((0, 1)) / k.sum()
    t = np.array(target) * c / np.maximum(mean, 1e-4)
    t[..., 2] = np.minimum(t[..., 2], 0.62 * t[..., 1] + 0.01)
    t = np.minimum(t, 0.6)
    return np.dstack([c * (1 - w[..., None]) + t * w[..., None], a])


atlas = np.zeros((ROWS * CELL, COLS * CELL, 4))
cur = np.asarray(Image.open(sys.argv[1] if len(sys.argv) > 1 else OUT).convert('RGBA'), float) / 255
for i, name in enumerate(CELLS):
    y, x = divmod(i, COLS)
    if name in NEW:
        cell = key(next(SRC.glob(NEW[name] + '.*')))
    else:
        cell = cur[y * CELL:(y + 1) * CELL, x * CELL:(x + 1) * CELL].copy()
        cell[..., :3] = lin(cell[..., :3])
    if name in LEAF: cell = leaf_colour(cell, LEAF[name])
    cell[:, [0, 1, -2, -1], 3] = 0; cell[:2, :, 3] = 0
    m = (cell[..., :3] * cell[..., 3:]).sum((0, 1)) / cell[..., 3].sum()
    print(name.ljust(10), 'mean', np.round(m, 3), 'cover %.2f' % (cell[..., 3] > 0.42).mean())
    cell[..., :3] = srgb(cell[..., :3])
    atlas[y * CELL:(y + 1) * CELL, x * CELL:(x + 1) * CELL] = cell
Image.fromarray((np.clip(atlas, 0, 1) * 255 + 0.5).astype('uint8'), 'RGBA').save(OUT, quality=88, method=6, exact=False, alpha_quality=92)
print(OUT, OUT.stat().st_size // 1024, 'KB')
