import sys
import numpy as np
from PIL import Image
from scipy import ndimage as ni

SRC, OUT, W = 'assets-src/leaves/butterflies.webp', 'public/fx/butterflies.webp', 128

im = np.asarray(Image.open(SRC).convert('RGB')).astype(np.float32) / 255
a = np.clip(1 - (np.minimum(im[..., 0], im[..., 2]) - im[..., 1] - 0.12) / 0.55, 0, 1)
key = np.array([1.0, 0.0, 1.0])
clean = np.clip((im - (1 - a)[..., None] * key) / np.maximum(a[..., None], 0.05), 0, 1)
lab, n = ni.label(a > 0.5)
size = ni.sum(a > 0.5, lab, range(1, n + 1))
boxes = sorted((ni.find_objects((lab == int(i) + 1).astype(int))[0] for i in np.argsort(size)[::-1][:6]), key=lambda s: (s[0].start // 256, s[1].start))
out = np.zeros((2 * W, 3 * W, 4), np.float32)
for k, (sy, sx) in enumerate(boxes):
    y0, y1, x0, x1 = sy.start, sy.stop, sx.start, sx.stop
    low = a[(y0 + y1) // 2:y1, x0:x1]
    col = low.sum(0).cumsum()
    body = x0 + int(np.searchsorted(col, col[-1] / 2))
    top = y0 + int(np.argmax(a[y0:y1, body + 18:x1].sum(1) > 24))
    seg = np.dstack([clean, a])[top:y1, body:x1]
    s = max(seg.shape[:2])
    pad = np.zeros((s, s, 4), np.float32)
    pad[:seg.shape[0], :seg.shape[1]] = seg
    pad[..., :3] *= pad[..., 3:]
    q = np.stack([np.asarray(Image.fromarray(pad[..., c]).resize((W - 4, W - 4), Image.LANCZOS)) for c in range(4)], -1)
    q[..., :3] /= np.maximum(q[..., 3:], 1e-3)
    r, c = (k // 3) * W + 2, (k % 3) * W + 2
    out[r:r + W - 4, c:c + W - 4] = np.clip(q, 0, 1)
near = ni.distance_transform_edt(out[..., 3] < 0.6, return_distances=False, return_indices=True)
out[..., :3] = out[..., :3][near[0], near[1]]
Image.fromarray((out * 255 + 0.5).astype(np.uint8), 'RGBA').save(OUT, quality=88, method=6, exact=True)
if len(sys.argv) > 1:
    rgb = out[..., :3] * out[..., 3:] + np.array([0.35, 0.45, 0.3]) * (1 - out[..., 3:])
    Image.fromarray((rgb * 255).astype(np.uint8)).resize((1152, 768), Image.LANCZOS).save(sys.argv[1], quality=92)
