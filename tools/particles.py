import sys
import numpy as np
from PIL import Image
from scipy import ndimage as ni

SRC, OUT, W = 'assets-src/fx/', 'public/fx/particles.webp', 256
ROWS = [('dust', 0), ('water', 0), ('mud', 1), ('clods', 1)]


def cells(name, dark):
    im = np.asarray(Image.open(f'{SRC}{name}.webp').convert('RGB')).astype(np.float32) / 255
    lum = im.mean(-1)
    if dark:
        a = np.clip((0.94 - im.max(-1)) / 0.22, 0, 1)
        shade = np.where(a > 0.3, lum, 0)
    elif name == 'dust':
        a = np.clip((lum - 0.035) / 0.8, 0, 1) ** 1.15
        shade = lum
    else:
        a = np.clip((lum - 0.05) / 0.45, 0, 1) ** 0.85
        shade = 0.35 + lum
    n = im.shape[0] // 2
    for k in range(4):
        y, x = (k // 2) * n, (k % 2) * n
        q, s = a[y:y + n, x:x + n], shade[y:y + n, x:x + n]
        body = ni.gaussian_filter(q, 5) > 0.06
        ys, xs = np.where(body.any(1))[0], np.where(body.any(0))[0]
        cy, cx, r = (ys[0] + ys[-1]) / 2, (xs[0] + xs[-1]) / 2, max(ys[-1] - ys[0], xs[-1] - xs[0]) / 2 + 6
        yy, xx = np.mgrid[0:W, 0:W]
        u, v = (xx + 0.5) / W * 2 - 1, (yy + 0.5) / W * 2 - 1
        c = np.stack([cy + v * r * 1.04, cx + u * r * 1.04])
        k_ = r / W
        q2 = ni.map_coordinates(ni.gaussian_filter(q, k_ * 0.9), c, order=1, mode='constant')
        wsum = ni.gaussian_filter(q, k_ * 0.9 + 1)
        s2 = ni.map_coordinates(ni.gaussian_filter(q * s, k_ * 0.9 + 1) / np.maximum(wsum, 1e-3), c, order=1, mode='nearest')
        if name == 'dust':
            wide = ni.gaussian_filter(s2 * q2, 22) / np.maximum(ni.gaussian_filter(q2, 22), 1e-3)
            s2 = s2 / np.maximum(wide, 0.05)
        s2 = s2 / max((s2 * q2).sum() / max(q2.sum(), 1e-3), 1e-3) * 0.5
        edge = np.clip((1 - np.maximum(abs(u), abs(v))) / 0.1, 0, 1)
        yield np.dstack([np.clip(s2, 0, 1)] * 3 + [np.clip(q2 * edge * edge * (3 - 2 * edge), 0, 1)])


out = np.zeros((len(ROWS) * W, 4 * W, 4), np.float32)
for j, (name, dark) in enumerate(ROWS):
    for i, c in enumerate(cells(name, dark)):
        out[j * W:(j + 1) * W, i * W:(i + 1) * W] = c
Image.fromarray((out * 255 + 0.5).astype(np.uint8), 'RGBA').save(OUT, quality=80, alpha_quality=70, method=6, exact=True)

foam = np.asarray(Image.open(SRC + 'foam.webp').convert('L')).astype(np.float32) / 255
foam = foam * (foam.mean() / np.maximum(ni.gaussian_filter(foam, 90, mode='reflect'), 0.05))
ov = 190
for _ in range(2):
    n = foam.shape[1]
    k = np.clip((np.arange(ov) / ov - 0.35) / 0.3, 0, 1)[None, :]
    seam = np.maximum(foam[:, n - ov:] * np.clip(2 - 2 * k, 0, 1), foam[:, :ov] * np.clip(2 * k, 0, 1))
    foam = np.concatenate([seam, foam[:, ov:n - ov]], 1).T
Image.fromarray((np.clip(foam, 0, 1) * 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS).save('public/fx/foam.webp', quality=72, method=6)
if len(sys.argv) > 1:
    tint = np.repeat(np.array([[0.62, 0.52, 0.4], [0.85, 0.9, 0.95], [0.3, 0.22, 0.14], [0.34, 0.26, 0.18]]), W, 0)[:, None]
    rgb = np.clip(out[..., :3] * 2 * tint, 0, 1) * out[..., 3:] + np.array([0.35, 0.42, 0.3]) * (1 - out[..., 3:])
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).save(sys.argv[1], quality=92)
