import sys
import numpy as np
from PIL import Image
from scipy import ndimage as ni

SRC, OUT, N = 'assets-src/cars/', 'public/cars/surface.avif', 512
LAYERS = ['vinyl', 'leather', 'cloth', 'felt', 'cast', 'scratch', 'tread', 'lens', 'dust', 'splat', 'spray', 'cake']


def rng(k):
    return np.random.default_rng(k)


def blur(a, s):
    return ni.gaussian_filter(a, s, mode='wrap')


def unit(a, lo=0.5, hi=99.5):
    p, q = np.percentile(a, [lo, hi])
    return np.clip((a - p) / max(q - p, 1e-9), 0, 1)


def noise(seed, beta, lo=0.0, hi=1e9, n=N):
    f = np.fft.fftfreq(n) * n
    r = np.hypot(*np.meshgrid(f, f))
    amp = np.where((r > lo) & (r < hi), np.maximum(r, 1) ** (-beta), 0)
    g = rng(seed)
    s = np.fft.ifft2(np.fft.fft2(g.standard_normal((n, n))) * amp).real
    return (s - s.mean()) / s.std()


def normal(h, k):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * k
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * k
    z = 1 / np.sqrt(1 + dx * dx + dy * dy)
    return -dx * z, -dy * z


def cells(seed, count, jitter=0.85):
    g = rng(seed)
    m = int(round(np.sqrt(count)))
    yy, xx = np.mgrid[0:m, 0:m]
    off = (g.random((2, m, m)) - 0.5) * jitter
    px = ((xx + 0.5 + off[0] + (yy % 2) * 0.5) / m % 1).ravel() * N
    py = ((yy + 0.5 + off[1]) / m % 1).ravel() * N
    tx = np.concatenate([px + a * N for a in (-1, 0, 1) for _ in (0,)] * 3)
    ty = np.concatenate([py + b * N for b in (-1, 0, 1) for _ in range(3)])
    from scipy.spatial import cKDTree
    t = cKDTree(np.stack([tx, ty], 1))
    gy, gx = np.mgrid[0:N, 0:N] + 0.5
    d, i = t.query(np.stack([gx.ravel(), gy.ravel()], 1), k=3)
    d = d.reshape(N, N, 3)
    return d, i[:, 0].reshape(N, N) % len(px), g


def pebble(seed, count, crease, dome, bend=0.11):
    d, i, g = cells(seed, count)
    w = N / np.sqrt(count)
    yy, xx = np.mgrid[0:N, 0:N].astype(float)
    k = np.sqrt(count)
    c = [yy + bend * w * noise(seed + 1, 1.0, k * 0.15, k * 1.1), xx + bend * w * noise(seed + 2, 1.0, k * 0.15, k * 1.1)]
    at = lambda a: ni.map_coordinates(a, c, order=1, mode='grid-wrap')
    d0, d1 = at(d[..., 0]), at(d[..., 1])
    edge = np.clip(d1 - d0, 0, None) / w
    h = 1 - np.exp(-(edge / crease) ** 1.7)
    tall = at(g.random(i.max() + 1)[i])
    h = h * (0.66 + 0.34 * tall) + dome * np.clip(1 - (d0 / w) ** 2 * 2.2, 0, 1)
    return blur(h, w * 0.045 + 0.5), edge


def pack(h, k, a, height=None):
    x, y = normal(h, k)
    return np.stack([x * 0.5 + 0.5, y * 0.5 + 0.5, unit(h) if height is None else height, np.clip(a, 0, 1)], -1)


def vinyl():
    h, e = pebble(3, 1000, 0.24, 0.3)
    h2 = h + 0.08 * noise(4, 0.6, 40, 200)
    return pack(h2, 4.6, 0.45 + 0.35 * unit(h) + 0.05 * noise(5, 1.2, 1, 30))


def leather():
    h, e = pebble(11, 620, 0.2, 0.4)
    warp = noise(12, 1.6, 2, 24)
    crease = np.exp(-np.abs(noise(13, 1.7, 2, 40) + 0.2 * warp) * 7) * 0.3
    fine = noise(14, 0.4, 60, 230) * 0.05
    h = blur(h * (1 + 0.12 * warp) - crease + fine, 0.7)
    return pack(h, 5.2, 0.4 + 0.4 * unit(h) - 0.2 * crease)


def cloth():
    m = 32
    y, x = np.mgrid[0:N, 0:N] + 0.5
    u, v = x / N * m, y / N * m
    cu, cv = np.floor(u), np.floor(v)
    over = ((cu + 2 * cv) % 4) < 2
    fu, fv = u - cu - 0.5, v - cv - 0.5
    warp = np.sqrt(np.clip(1 - (fu * 2.05) ** 2, 0, 1)) * (0.75 + 0.25 * np.cos(fv * np.pi))
    weft = np.sqrt(np.clip(1 - (fv * 2.05) ** 2, 0, 1)) * (0.75 + 0.25 * np.cos(fu * np.pi))
    h = np.where(over, warp + 0.25, weft)
    ply = np.where(over, np.sin((fu * 3 + fv * 6) * 2 * np.pi), np.sin((fv * 3 + fu * 6) * 2 * np.pi))
    h = h + 0.13 * ply * (h > 0.1) + 0.06 * noise(21, 0.3, 50, 250)
    h = blur(h, 0.8)
    tone = 0.5 + 0.16 * (rng(22).random((m, m))[(cv % m).astype(int), (cu % m).astype(int)] - 0.5) + 0.05 * noise(23, 1.5, 1, 20)
    return pack(h, 2.6, tone)


def felt():
    g = rng(31)
    h = np.zeros((N, N))
    from PIL import ImageDraw
    for k in range(3):
        im = Image.new('L', (N * 3, N * 3), 0)
        d = ImageDraw.Draw(im)
        for _ in range(2600):
            x, y, a, r = g.random() * N, g.random() * N, g.random() * 6.283, 10 + 34 * g.random()
            b = a + (g.random() - 0.5) * 1.6
            p = [(x, y), (x + np.cos(a) * r, y + np.sin(a) * r), (x + np.cos(a) * r + np.cos(b) * r, y + np.sin(a) * r + np.sin(b) * r)]
            v = int(110 + 145 * g.random())
            for ox in (0, N, 2 * N):
                for oy in (0, N, 2 * N):
                    d.line([(q[0] + ox, q[1] + oy) for q in p], fill=v, width=2)
        h = np.maximum(h * 0.8, np.asarray(im)[N:2 * N, N:2 * N] / 255.0)
    h = blur(h, 0.9) + 0.25 * unit(noise(32, 1.4, 2, 40))
    return pack(h, 3.0, 0.5 + 0.12 * noise(33, 1.4, 1, 24))


def cast():
    peel = noise(41, 0.9, 14, 60)
    grit = noise(42, 0.2, 70, 230)
    pits = np.clip(noise(43, 0.7, 18, 90) - 2.0, 0, 2)
    h = blur(0.22 * peel + 0.07 * grit - 0.5 * pits, 0.8)
    chips = np.clip((unit(noise(44, 1.25, 3, 120)) - 0.80) * 9, 0, 1)
    return pack(h, 1.5, chips)


def scratch():
    from PIL import ImageDraw
    g = rng(51)
    def lines(n, r0, r1, w, spread):
        im = Image.new('L', (N * 3, N * 3), 0)
        d = ImageDraw.Draw(im)
        for _ in range(n):
            x, y, r = g.random() * N, g.random() * N, r0 + (r1 - r0) * g.random() ** 2
            a = g.normal(0.35, spread)
            c = g.normal(0, 0.12)
            pts = [(x + np.cos(a + c * t) * r * t, y + np.sin(a + c * t) * r * t) for t in np.linspace(0, 1, 7)]
            v = int(60 + 195 * g.random())
            for ox in (0, N, 2 * N):
                for oy in (0, N, 2 * N):
                    d.line([(q[0] + ox, q[1] + oy) for q in pts], fill=v, width=w)
        return np.asarray(im)[N:2 * N, N:2 * N] / 255.0
    fine = lines(900, 10, 90, 1, 1.2)
    deep = lines(60, 20, 190, 2, 0.8)
    h = blur(-(0.35 * fine + deep), 0.55)
    scuff = unit(noise(52, 1.3, 2, 60)) ** 2
    return pack(h, 1.6, np.clip(blur(np.maximum(fine * 0.6, deep), 0.5) + 0.25 * scuff, 0, 1), scuff)


def tread():
    m = 4
    y, x = np.mgrid[0:N, 0:N] + 0.5
    u, v = x / N * m, y / N * m
    h = np.zeros((N, N))
    for oy in range(-1, m + 1):
        for ox in range(-1, m + 1):
            s = 1 if (ox + oy) % 2 == 0 else -1
            du, dv = u - ox - 0.5, v - oy - 0.5
            p, q = (du + s * dv) * 0.7071, (dv - s * du) * 0.7071
            e = (p / 0.47) ** 2 + (q / 0.105) ** 2
            h = np.maximum(h, np.clip(1.25 - e, 0, 1) ** 0.6)
    worn = 0.05 * noise(61, 1.0, 6, 90)
    h2 = blur(h, 1.6)
    return pack(h2 + worn * 0.35, 6.0, 0.45 + 0.4 * (h2 > 0.55) + 0.1 * noise(62, 1.2, 2, 50), np.clip(h2, 0, 1))


def lens():
    m = 8
    y, x = np.mgrid[0:N, 0:N] + 0.5
    fu, fv = (x / N * m) % 1 - 0.5, (y / N * m) % 1 - 0.5
    h = np.minimum(0.5 - np.abs(fu), 0.5 - np.abs(fv)) * 2
    h = blur(h, 1.1)
    rib = np.sqrt(np.clip(1 - (((x / N * 10) % 1 - 0.5) * 2) ** 2, 0, 1))
    return pack(h, 26.0, blur(rib, 1.5), np.clip(h, 0, 1))


def tileable(a, m=112):
    n = a.shape[0]
    t = np.linspace(0, 1, m)
    out = a
    for ax in (0, 1):
        b = np.moveaxis(out, ax, 0)
        k = n - m
        body = b[:k].copy()
        s = (t * t * (3 - 2 * t))[:, None]
        body[:m] = b[:m] * s + b[k:] * (1 - s)
        out = np.moveaxis(body, 0, ax)
    return out


def photo(name, flat=70):
    im = np.asarray(Image.open(SRC + name + '.webp').convert('RGB')).astype(np.float64) / 255
    lum = (im @ [0.3, 0.55, 0.15])
    return lum


def square(a):
    return np.asarray(Image.fromarray(a.astype(np.float32)).resize((N, N), Image.LANCZOS)).astype(np.float64)


def cover(name, soft, turn=0, crop=None, even=True):
    lum = photo(name)
    if turn:
        lum = ni.rotate(lum, turn, reshape=False, order=3, mode='reflect')
    if crop:
        lum = lum[crop[0]:crop[0] + crop[2], crop[1]:crop[1] + crop[2]]
    white = np.percentile(lum, 96)
    if even:
        white = ni.percentile_filter(lum[::8, ::8], 92, 21)
        white = np.asarray(Image.fromarray(white.astype(np.float32)).resize(lum.shape[::-1], Image.BICUBIC))
    dark = np.clip((white - lum) / soft, 0, 1)
    return square(tileable(dark)), square(tileable(lum))


def arrive(c, seed, edge):
    solid = c > 0.5
    big = np.tile(solid, (3, 3))
    lab, n = ni.label(big)
    size = ni.sum(big, lab, np.arange(n + 1))
    idx = lab[N:2 * N, N:2 * N]
    d = ni.distance_transform_edt(big)[N:2 * N, N:2 * N]
    com = np.array(ni.center_of_mass(big, lab, np.arange(1, n + 1)) if n else np.zeros((0, 2)))
    key = np.zeros(n + 1)
    r = rng(seed)
    table = {}
    for k in range(1, n + 1):
        q = (int(com[k - 1][0]) % N, int(com[k - 1][1]) % N, int(size[k]))
        table.setdefault(q, r.random())
        key[k] = table[q]
    rank = key[idx]
    inner = np.clip(d / edge, 0, 1)
    v = np.where(solid, 0.08 + 0.72 * rank + 0.1 * (1 - inner), 1.0)
    return v, solid, d


def splat(name='splat', seed=71, k=2.4, **o):
    c, lum = cover(name, 0.30, **o)
    v, solid, d = arrive(c, seed, 5.0)
    rim = np.exp(-((d - 1.6) / 1.4) ** 2) * solid
    h = blur(np.sqrt(np.clip(d / 9, 0, 1)) * solid + 0.18 * rim + 0.10 * unit(lum - blur(lum, 6)) * solid, 0.7)
    x, y = normal(h, k)
    tone = np.clip(0.5 + (lum - blur(lum * solid, 14) / np.maximum(blur(solid * 1.0, 14), 0.02)) * 2.2, 0, 1)
    tone = np.where(solid, tone, 0.5)
    return np.stack([x * 0.5 + 0.5, y * 0.5 + 0.5, blur(tone, 0.6), v], -1)


def dust():
    lum = np.flipud(square(tileable(photo('dust'))))
    lum = lum - blur(lum, 90) + lum.mean()
    big = unit(noise(81, 1.7, 1, 14))
    fine = unit(lum - blur(lum, 5), 1, 99)
    runs = unit(blur(lum, 1.0), 1, 99)
    speck = unit(noise(82, 0.7, 24, 120))
    return np.stack([runs, big, fine, speck], -1)


def cake():
    c, lum = cover('cake', 0.30, even=False)
    soft = blur(c, 2.0) + 0.35 * unit(noise(91, 1.5, 2, 30)) + 0.25 * c
    v = 1 - unit(soft, 0.2, 99.8)
    h = blur(unit(lum - blur(lum, 16)) * 0.8 + c * 0.6, 0.8)
    x, y = normal(h, 3.0)
    return np.stack([x * 0.5 + 0.5, y * 0.5 + 0.5, unit(lum - blur(lum, 24)), v], -1)


MAKE = {'vinyl': vinyl, 'leather': leather, 'cloth': cloth, 'felt': felt, 'cast': cast, 'scratch': scratch, 'tread': tread,
        'lens': lens, 'dust': dust, 'splat': splat, 'spray': lambda: splat('spray', 72, 2.2, turn=-15, crop=(330, 150, 780)), 'cake': cake}

if __name__ == '__main__':
    sheet = np.zeros((N * len(LAYERS), N * 2, 3), np.float64)
    for k, name in enumerate(LAYERS):
        t = np.clip(MAKE[name](), 0, 1)
        sheet[k * N:(k + 1) * N, :N] = t[..., :3]
        sheet[k * N:(k + 1) * N, N:] = t[..., 3:4]
        print(name, [round(float(t[..., c].mean()), 3) for c in range(4)], flush=True)
    im = Image.fromarray((sheet * 255 + 0.5).astype(np.uint8))
    im.save(OUT, quality=int(sys.argv[1]) if len(sys.argv) > 1 else 82, subsampling='4:4:4', speed=4)
    if len(sys.argv) > 2:
        im.save(sys.argv[2])
