import json, re, sys
import numpy as np
import scipy.ndimage as ni
from PIL import Image, ImageDraw, ImageFont

TW, TH, K = 2048, 512, 2
FONT = 'C:/Windows/Fonts/bahnschrift.ttf' if sys.platform == 'win32' else '/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf'
src = open('src/vehicle/model/treadData.js', encoding='utf-8').read()
TREADS = json.loads(re.sub(r'^export const TREADS = |;\s*$', '', src.strip()))

TEXT = {
    'claw': [
        ('SWAMPER', 0.40, 0.043, 0.26, 1.22, 2.0, 0), ('OFFROAD', 0.42, 0.036, 0.735, 1.25, 1.7, 0),
        ('40x14.50-17 LT   LOAD RANGE D   TL', 0.24, 0.0145, 0.26, 1.08, 0.9, 0),
        ('MUD  ROCK  SNOW   TREAD 4 PLIES   SIDEWALL 3 PLIES   MAX LOAD 1620 KG AT 340 KPA', 0.24, 0.0072, 0.735, 1.1, 0.6, 0),
    ],
    'mud': [
        ('OFFROAD', 0.515, 0.037, 0.26, 1.2, 1.3, 0), ('MUD TERRAIN', 0.555, 0.0225, 0.735, 1.08, 1.0, 0), ('M/T  RADIAL', 0.44, 0.0115, 0.735, 1.2, 0.8, 0),
        ('33x10.50 R16 LT   114/111Q   M+S', 0.27, 0.0125, 0.26, 1.08, 0.7, 0),
        ('TUBELESS   LOAD RANGE D   TREAD 3 PLIES   SIDEWALL 2 PLIES   MAX LOAD 1180 KG AT 450 KPA', 0.27, 0.0062, 0.735, 1.1, 0.5, 0),
    ],
    'road': [
        ('OFFROAD', 0.56, 0.023, 0.25, 1.22, 0.9, 0), ('ALL TERRAIN A/T', 0.56, 0.0175, 0.745, 1.12, 0.9, 0),
        ('275/50 R20  113V  M+S  XL', 0.27, 0.0095, 0.25, 1.1, 0.6, 0), ('TUBELESS   RADIAL   MAX LOAD 1150 KG AT 340 KPA   ROTATION', 0.27, 0.0052, 0.745, 1.1, 0.45, 0),
    ],
    'gravel': [
        ('GRAVEL', 0.55, 0.030, 0.17, 1.2, 0.6, 1), ('OFFROAD', 0.55, 0.030, 0.67, 1.2, 0.6, 1),
        ('16/65-15   TL   SOFT', 0.50, 0.0085, 0.42, 1.1, 0.6, 0), ('COMPETITION USE', 0.50, 0.0085, 0.915, 1.1, 0.6, 0),
    ],
    'chevron': [
        ('КИ-126', 0.62, 0.040, 0.15, 1.1, 1.4, 0), ('1300x530-533', 0.62, 0.032, 0.42, 1.08, 1.3, 0), ('156F', 0.62, 0.030, 0.66, 1.1, 1.3, 0),
        ('СДЕЛАНО В СССР', 0.62, 0.017, 0.86, 1.15, 1.0, 0), ('БЕСКАМЕРНАЯ   ГОСТ 13298-90   РЕГУЛИРУЕМОЕ ДАВЛЕНИЕ', 0.33, 0.012, 0.3, 1.1, 0.8, 0), ('НОРМА СЛОЙНОСТИ 10   № 480217', 0.33, 0.012, 0.8, 1.1, 0.8, 0),
    ],
}
RIBS = {
    'claw': dict(flange=0.075, ribs=[(0.165, 0.0016, 1.3), (0.31, 0.0013, 0.9), (0.545, 0.0014, 1.0)], band=(0, 0), teeth=(0.555, 0.578, 260)),
    'mud': dict(flange=0.085, ribs=[(0.20, 0.0011, 0.9), (0.345, 0.0010, 0.7)], band=(0.39, 0.65), teeth=(0.355, 0.378, 300)),
    'road': dict(flange=0.10, ribs=[(0.20, 0.0008, 0.7), (0.36, 0.0008, 0.6), (0.72, 0.0010, 0.7)], band=(0.42, 0.69), teeth=(0.727, 0.76, 330)),
    'gravel': dict(flange=0.10, ribs=[(0.20, 0.0008, 0.6), (0.76, 0.0010, 0.7)], band=(0, 0), teeth=(0, 0, 0)),
    'chevron': dict(flange=0.08, ribs=[(0.17, 0.0018, 1.3), (0.23, 0.0014, 0.9), (0.44, 0.0014, 0.9), (0.765, 0.0022, 1.5)], band=(0, 0), teeth=(0, 0, 0)),
}


def rng(k):
    return np.random.default_rng(9000 + k)


def soft(a, s, t=None):
    return ni.gaussian_filter1d(ni.gaussian_filter1d(a, s, axis=1, mode='wrap'), s if t is None else t, axis=0, mode='nearest')


def noise(seed, su, sv, shape=(TH, TW)):
    a = soft(rng(seed).standard_normal(shape), su, sv)
    return a / a.std()


def pack(h, du, dv, cav, extra, k):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 / du
    e = np.pad(h, ((1, 1), (0, 0)), mode='edge')
    dy = (e[2:] - e[:-2]) * 0.5 / dv
    dx, dy = dx * k, dy * k
    z = 1 / np.sqrt(1 + dx * dx + dy * dy)
    rgb = np.stack([-dx * z * 0.5 + 0.5, -dy * z * 0.5 + 0.5, np.clip(cav, 0, 1)], -1)
    return np.concatenate([rgb, np.repeat(np.clip(extra, 0, 1)[..., None], 3, -1)], 1)


def sidewall(kind):
    T, R = TREADS[kind], RIBS[kind]
    r0, r1 = T['bead'][0], T['shoulder'][0]
    H = r1 - r0
    W2, H2 = TW * K, TH * K
    letters, paint, hollow = np.zeros((H2, W2)), np.zeros((H2, W2)), np.zeros((H2, W2))
    for text, t, high, at, wide, mm, painted in TEXT[kind]:
        r = r0 + H * t
        f = ImageFont.truetype(FONT, int(high / H * H2 * 1.38))
        if high > 0.009:
            try: f.set_variation_by_name('Bold')
            except (OSError, AttributeError): pass
        b = ImageDraw.Draw(Image.new('L', (8, 8))).textbbox((0, 0), text, font=f)
        g = Image.new('L', (b[2] - b[0] + 8, b[3] - b[1] + 8), 0)
        ImageDraw.Draw(g).text((4 - b[0], 4 - b[1]), text, font=f, fill=255)
        ch, cw = int(high / H * H2), int(g.width / g.height * high * wide / (np.pi * r) * W2)
        a = np.asarray(g.resize((cw, ch), Image.LANCZOS)).astype(np.float64) / 255
        y, x = int(t * H2 - ch / 2), int(at * W2 - cw / 2)
        cols = (np.arange(cw) + x) % W2
        a = a[::-1]
        letters[y:y + ch, cols] = np.maximum(letters[y:y + ch, cols], a * mm)
        if high > 0.028:
            inner = ni.distance_transform_edt(a > 0.5, sampling=(H / H2 * 1000, np.pi * r / W2 * 1000))
            hollow[y:y + ch, cols] = np.maximum(hollow[y:y + ch, cols], np.clip((inner - 1.7) / 0.35, 0, 1))
        if painted:
            paint[y:y + ch, cols] = np.maximum(paint[y:y + ch, cols], a)
    down = lambda a: a.reshape(TH, K, TW, K).mean((1, 3))
    letters, paint, hollow = down(letters), down(paint), down(hollow)
    t = ((np.arange(TH) + 0.5) / TH)[:, None]
    u = ((np.arange(TW) + 0.5) / TW)[None]
    r = r0 + H * t
    mm = lambda c, w: np.exp(-(((t - c) * H) / w) ** 2)
    h = 2.4 * np.exp(-(((t - R['flange']) * H) / 0.0042) ** 2)
    for c, w, a in R['ribs']:
        h = h + a * mm(c, w)
    b0, b1 = R['band']
    if b1:
        teeth = 0.5 + 0.5 * np.cos(u * 2 * np.pi * 380)
        lean = 0.5 + 0.5 * np.cos((u * 380 + t * 40) * 2 * np.pi)
        inside = np.clip((t - b0) / 0.01, 0, 1) * np.clip((b1 - t) / 0.01, 0, 1)
        far = ni.gaussian_filter1d(ni.maximum_filter1d((letters > 0.2).max(0).astype(float), 41, mode='wrap'), 6, mode='wrap')[None]
        h = h + 0.55 * lean * inside * (1 - far) + 0 * teeth
    c0, c1, n = R['teeth']
    if n:
        tick = np.clip(np.cos(u * 2 * np.pi * n) * 2.5 + 0.5, 0, 1)
        h = h + 0.8 * tick * np.clip((t - c0) / 0.006, 0, 1) * np.clip((c1 - t) / 0.006, 0, 1)
    if kind == 'gravel':
        for c in (0.42, 0.915):
            band = np.clip((0.075 - np.abs((u - c + 0.5) % 1 - 0.5)) / 0.004, 0, 1) * np.clip((t - 0.62) / 0.02, 0, 1) * np.clip((0.70 - t) / 0.02, 0, 1)
            paint = np.maximum(paint, band)
    lift = letters * (1 - 0.75 * hollow)
    age = noise(11, 60, 9) * 0.10 + noise(12, 5, 3) * 0.035 + noise(13, 0.9, 0.9) * 0.030
    flow = np.cos(2 * np.pi * (t * 26 + 0.6 * noise(14, 220, 60))) * 0.018
    scuff = np.clip(noise(15, 26, 1.1) - 2.1, 0, 1) * 0.35
    h = soft(h + lift, 0.45) + age + flow - scuff
    cav = 0.40 + 0.46 * np.clip(soft(lift, 0.5), 0, 1) + 0.10 * np.clip(soft(h, 0.6) - soft(h, 7), -1, 1.4) - 0.22 * np.clip(soft(h, 3) - h, 0, 1)
    return pack(h * 1e-3, np.pi * (r0 + r1) / 2 / TW, H / TH, cav, soft(paint * (0.86 + 0.14 * np.clip(noise(16, 2.0, 2.0) + 1.1, 0, 1)) - scuff, 0.4), 1.25)


def face(kind):
    T = TREADS[kind]
    R, P, half = T['R'], 2 * np.pi * T['R'] / T['n'], T['half']
    y = (np.arange(TW) + 0.5)[None] / TW * 2 * P
    x = ((np.arange(TH) + 0.5) / TH * 2 - 1)[:, None] * half
    du, dv = 2 * P / TW, 2 * half / TH
    h, cav = np.zeros((TH, TW)), np.ones((TH, TW))
    rub = np.zeros((TH, TW))
    for s in T['sipes']:
        for side in ((1,) if s.get('solo') else (1, -1)):
            for k in range(-1, 4):
                cy = (k + s['at'][1] + (0.5 if side < 0 else 0)) * P
                for line in s['lines']:
                    pts = np.array([[side * (s['at'][0] + p), cy + side * q] for p, q in line])
                    d = np.full((TH, TW), 1e9)
                    for a, b in zip(pts[:-1], pts[1:]):
                        e = b - a
                        m = np.clip(((x - a[0]) * e[0] + (y - a[1]) * e[1]) / (e @ e), 0, 1)
                        d = np.minimum(d, np.hypot(x - a[0] - m * e[0], y - a[1] - m * e[1]))
                    w = 0.00062 if kind != 'chevron' else 0.001
                    cut = np.clip((d - w * 0.35) / (w * 0.9), 0, 1)
                    h = np.minimum(h, -(1 - cut) * 1.6)
                    cav = np.minimum(cav, 0.12 + 0.88 * cut)
                    rub = np.maximum(rub, np.exp(-((d - w * 1.6) / 0.0011) ** 2))
    g = rng(21)
    marks = np.zeros((TH, TW))
    im = Image.new('L', (TW, TH), 0)
    d = ImageDraw.Draw(im)
    for _ in range(420):
        cx, cy, L, a = g.integers(TW), g.integers(TH), g.uniform(0.002, 0.016), g.normal(0, 0.45)
        w = max(1, int(g.uniform(0.0002, 0.0008) / du))
        for o in (-TW, 0, TW):
            d.line([(cx + o - np.cos(a) * L / du / 2, cy - np.sin(a) * L / dv / 2), (cx + o + np.cos(a) * L / du / 2, cy + np.sin(a) * L / dv / 2)], fill=int(g.uniform(60, 255)), width=w)
    marks = soft(np.asarray(im).astype(np.float64) / 255, 0.0004 / du, 0.5)
    chips = np.clip(noise(22, 0.0016 / du, 0.0016 / dv) - 2.35, 0, 1)
    grain = noise(23, 0.0005 / du, 0.0005 / dv) * 0.06 + noise(24, 0.004 / du, 0.003 / dv) * 0.13 + noise(25, 0.012 / du, 0.0012 / dv) * 0.05
    h = h + grain - marks * 0.35 - chips * 1.1 + rub * 0.12
    cav = np.clip(cav * (0.80 + 0.08 * np.clip(noise(26, 0.006 / du, 0.004 / dv), -2, 2)) - marks * 0.18 - chips * 0.5, 0, 1)
    return pack(soft(h, 0.7) * 1e-3, du, dv, cav, np.clip(0.5 + 0.17 * noise(27, 0.010 / du, 0.0035 / dv) + 0.3 * marks, 0, 1), 1.1)


if __name__ == '__main__':
    for kind in sys.argv[1:] or TREADS:
        a = np.concatenate([sidewall(kind), face(kind)])
        im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
        im.save(f'public/cars/tyre-{kind}.avif', quality=72, subsampling='4:4:4', speed=4)
        print(kind, im.size)
