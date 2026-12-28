import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, rotate, uniform_filter1d

LUM = np.array([0.2126, 0.7152, 0.0722], np.float32)
lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)
srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)
byte = lambda c: (np.clip(c, 0, 1) * 255 + 0.5).astype(np.uint8)


def wrap(a, s):
    if s < 8: return gaussian_filter(a, s, mode='wrap')
    y, x = np.fft.fftfreq(a.shape[0])[:, None], np.fft.rfftfreq(a.shape[1])[None]
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (np.pi * s) ** 2 * (x ** 2 + y ** 2)), a.shape).astype(np.float32)


def read(path):
    return lin(np.asarray(Image.open(path).convert('RGB')).astype(np.float32) / 255)


def resize(a, w, h, how=Image.LANCZOS, pad=0):
    a = a if a.ndim == 3 else a[..., None]
    box = (pad, pad, pad + a.shape[1], pad + a.shape[0])
    if pad: a = np.pad(a, ((pad, pad), (pad, pad), (0, 0)), mode='wrap')
    return np.squeeze(np.dstack([np.asarray(Image.fromarray(a[..., k].astype(np.float32), 'F').resize((w, h), how, box)) for k in range(a.shape[2])]))


def flatten(a, k, sigma, mode='reflect'):
    l = a @ LUM
    blur = (lambda v: wrap(v, sigma)) if mode == 'wrap' else (lambda v: gaussian_filter(v, sigma, mode=mode))
    b = blur(l)
    a = a * ((b.mean() / np.maximum(b, 1e-4)) ** k)[..., None]
    c = np.dstack([blur(a[..., i]) for i in range(3)])
    c = c / np.maximum(c @ LUM, 1e-4)[..., None]
    return a * (c.mean((0, 1)) / np.maximum(c, 1e-3)) ** (k * 0.7)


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


def join(a, ov, soft):
    h, w, _ = a.shape
    left, right = a[:, :ov], a[:, w - ov:]
    d = np.sqrt(np.clip(right, 0, 4)) - np.sqrt(np.clip(left, 0, 4))
    cost = uniform_filter1d((d ** 2).sum(-1), 3, axis=0) + np.abs(np.linspace(-1, 1, ov))[None, :] ** 6 * 4
    cut = cut_path(cost)
    k = np.clip((np.arange(ov)[None, :] - cut[:, None]) / soft + 0.5, 0, 1)[..., None]
    out = a[:, :w - ov].copy()
    out[:, :ov] = right * (1 - k) + left * k
    return out, float(cost[np.arange(h), cut].mean())


def period(a, ov, least):
    h, w, _ = a.shape
    s = 512 / w
    g = resize(np.sqrt(np.clip(a, 0, 4)) @ LUM, 512, max(8, int(h * s)))
    g = g - gaussian_filter(g, 24)
    o = max(8, int(ov * s))
    left = g[:, :o]
    best, at = -9, 512 - o
    for p in range(int(512 * least), 512 - o + 1):
        r = g[:, p:p + o]
        c = (left * r).sum() / np.sqrt((left ** 2).sum() * (r ** 2).sum() + 1e-9) + 0.12 * p / 512
        if c > best: best, at = c, p
    fine, best = int(at / s), None
    f = np.sqrt(np.clip(a, 0, 4)) @ LUM
    for p in range(max(1, int((at - 1.5) / s)), min(w - ov, int((at + 1.5) / s)) + 1):
        e = np.abs(f[:, :ov] - f[:, p:p + ov]).mean()
        if best is None or e < best: best, fine = e, p
    return fine


def straighten(a):
    g = resize(np.sqrt(np.clip(a, 0, 4)) @ LUM, 700, 700)
    g = g - gaussian_filter(g, 20)
    def sharp(t):
        r = rotate(g, t, reshape=False, order=1, mode='reflect')[70:-70, 70:-70]
        return max(r.mean(0).var(), r.mean(1).var())
    t = max(np.arange(-3, 3.01, 0.25), key=sharp)
    t = max(np.arange(t - 0.2, t + 0.21, 0.05), key=sharp)
    if abs(t) < 0.04: return a
    n = a.shape[0]
    a = np.dstack([rotate(a[..., k], t, reshape=False, order=1, mode='reflect') for k in range(3)])
    m = int(np.ceil(n * np.sin(np.radians(abs(t))))) + 1
    return a[m:n - m, m:n - m]


def mend(a, y, x, r=14, soft=10):
    h, w, _ = a.shape
    a = np.roll(a, (h // 2 - y, w // 2 - x), (0, 1))
    n = r + soft + 6
    cy, cx = h // 2, w // 2
    d = np.hypot(*np.mgrid[-n:n, -n:n])
    ring = (d > r) & (d < n)
    hole = a[cy - n:cy + n, cx - n:cx + n].copy()
    rng = np.random.default_rng(1)
    best = None
    for v, u in zip(rng.integers(n, h - n, 6000), rng.integers(n, w - n, 6000)):
        if abs(v - cy) < 2 * n and abs(u - cx) < 2 * n: continue
        p = a[v - n:v + n, u - n:u + n]
        e = np.abs(np.sqrt(np.clip(p[ring], 0, 4)) - np.sqrt(np.clip(hole[ring], 0, 4))).mean()
        if best is None or e < best[0]: best = e, p.copy()
    k = np.clip((r + soft - d) / soft, 0, 1)[..., None]
    a[cy - n:cy + n, cx - n:cx + n] = hole * (1 - k) + best[1] * k
    return np.roll(a, (y - h // 2, x - w // 2), (0, 1))


def seamless(a, regular=False, overlap=0.17):
    size = np.array(a.shape[:2], float)
    cost = []
    for _ in range(2):
        w = a.shape[1]
        ov = int(w * (0.07 if regular else overlap))
        if regular: a = a[:, :period(a, ov, 0.55) + ov]
        a, c = join(a, ov, max(3.0, w / 400))
        cost.append(c)
        a = a.transpose(1, 0, 2)
    return a, a.shape[1] / size[1], a.shape[0] / size[0], max(cost)


BANDS = ((0, 0.8, 0.40), (0.8, 2.5, 0.42), (2.5, 6, 0.35), (6, 15, 0.24), (15, 40, 0.16), (40, 100, 0.10))


def bumps(rgb):
    l = np.log(rgb @ LUM + 0.02)
    k = rgb.shape[1] / 1024
    out = 0
    for lo, hi, share in BANDS:
        z = (wrap(l, lo * k) if lo else l) - wrap(l, hi * k)
        out = out + z * share / max(np.sqrt((slopes(z) ** 2).sum(-1).mean()), 1e-5)
    return out


def slopes(z):
    return np.dstack([(np.roll(z, -1, 1) - np.roll(z, 1, 1)) / 2, (np.roll(z, 1, 0) - np.roll(z, -1, 0)) / 2])


def stretch(h, lo=0.5, hi=99.5):
    a, b = np.percentile(h, lo), np.percentile(h, hi)
    return np.clip((h - a) / max(b - a, 1e-6), 0, 1)


def surface(path, size, slope, mean=None, sat=1.0, flat=0.85, wide=0.14, regular=False, crop=None, unlit=0.4, aspect=1.0, lum=None, grey=0.0, tiles=True, deep=None, spots=(), round=False):
    a = read(path)
    h, w, _ = a.shape
    x0, y0, x1, y1 = crop or (0, 0, 1, 1)
    a = a[int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)]
    full = w
    n = min(a.shape[:2])
    a = a[(a.shape[0] - n) // 2:, (a.shape[1] - n) // 2:][:n, :n]
    for x, y, r in spots: a = mend(a, y, x, r)
    if tiles:
        a, span, seam = flatten(mend(a, 0, 0) if round else a, flat, n * wide, 'wrap'), (1.0, 1.0), 0.0
    else:
        if regular: a = straighten(a)
        a = flatten(a, flat, a.shape[0] * wide)
        if aspect != 1:
            cut = int(a.shape[1] * (1 - aspect) / 2)
            a = a[:, cut:a.shape[1] - cut]
        before = a.shape
        a, kx, ky, seam = seamless(a, regular)
        span = (kx * before[1] / full, ky * before[0] / full)
    W, H = size
    a = np.maximum(resize(a, W, H, pad=16), 1e-5)
    if grey:
        l = (a @ LUM)[..., None]
        a = a + (l - a) * grey
    z = bumps(a)
    s = slopes(z)
    s *= slope / max(np.sqrt((s ** 2).sum(-1).mean()), 1e-4)
    z = stretch(z)
    l = a @ LUM
    d = np.log(l) - wrap(np.log(l), W / 90)
    low = np.clip((wrap(z, W / 90) - z) * 6, 0, 1)
    a = a * np.exp(-np.minimum(d, 0) * unlit * (0.4 + 0.6 * low))[..., None]
    if deep:
        m, lo, hi = a.mean((0, 1)), 0.0, 1.0
        for _ in range(12):
            f = (lo + hi) / 2
            if np.log(((a * (1 - f) + m * f) @ LUM)[::3, ::3] + 1e-5).std() > deep: lo = f
            else: hi = f
        a = a * (1 - f) + m * f
    l = (a @ LUM)[..., None]
    a = np.maximum(l + (a - l) * sat, 0)
    top = np.percentile(l, 99.7)
    a *= np.minimum(1, top / np.maximum(l, 1e-5)) ** 0.7
    if mean is not None: a *= np.array(mean, np.float32) / a.mean((0, 1))
    if lum is not None: a *= lum / (a.mean((0, 1)) @ LUM)
    nrm = np.dstack([-s[..., 0], -s[..., 1], np.ones(s.shape[:2])])
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    return a, z, nrm, span, seam
