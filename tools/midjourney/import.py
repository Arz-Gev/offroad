import json, os, struct, subprocess, sys
from multiprocessing import Pool
import numpy as np
from PIL import Image
from scipy import ndimage as ni

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from surfaces import LUM, lin, srgb, byte, read, resize, surface, flatten, wrap
from cutouts import *

ROOT = os.path.join(HERE, '..', '..')
PUB, SRC = os.path.join(ROOT, 'public'), os.path.join(ROOT, 'assets-src', 'midjourney')
PICKS = os.path.join(SRC, 'picks.json')
SLOTS = sorted((i['slot'] for g in json.load(open(os.path.join(HERE, 'prompts.json'))) for i in g['items']), key=len, reverse=True)

GROUND = {
    'grass': dict(mean=(0.092, 0.098, 0.040), deep=0.55, sat=0.75, slope=0.47), 'dirt': dict(mean=(0.212, 0.180, 0.132), deep=0.55, sat=0.9, slope=0.41),
    'rock': dict(mean=(0.205, 0.202, 0.176), deep=0.6, sat=0.7, slope=0.32), 'mud': dict(mean=(0.078, 0.063, 0.041), deep=0.55, slope=0.62),
    'sand': dict(mean=(0.296, 0.225, 0.150), deep=0.5, slope=0.70), 'forest': dict(mean=(0.092, 0.072, 0.048), deep=0.75, sat=0.85, slope=0.56),
    'soil': dict(mean=(0.188, 0.117, 0.055), deep=0.7, slope=0.70), 'cliff': dict(mean=(0.240, 0.232, 0.214), deep=0.55, sat=0.85, slope=0.40),
    'crag': dict(mean=(0.212, 0.206, 0.196), deep=0.65, sat=0.35, slope=0.66), 'scree': dict(mean=(0.200, 0.192, 0.150), deep=0.6, sat=0.8, slope=0.60),
    'alpine': dict(mean=(0.104, 0.106, 0.050), deep=0.7, sat=0.8, slope=0.55), 'canopy': dict(mean=(0.029, 0.042, 0.020), deep=0.75, sat=0.9, slope=1.2),
    'clods': dict(mean=(0.226, 0.174, 0.124), deep=0.75, sat=0.9, slope=0.7), 'tar': dict(mean=(0.128, 0.127, 0.122), deep=0.75, sat=0.75, slope=0.4),
    'craze': dict(mean=(0.128, 0.122, 0.111), deep=0.8, sat=0.9, slope=0.5),
}
RELIEF = ('clods', 'tar', 'craze')
BARK = {
    'pine': dict(size=(1024, 1024), mean=(0.138, 0.090, 0.053), deep=0.65, slope=0.42), 'spruce': dict(size=(1024, 1024), mean=(0.172, 0.134, 0.096), deep=0.6, slope=0.34),
    'oak': dict(size=(1024, 1024), mean=(0.109, 0.086, 0.049), deep=0.75, slope=0.5), 'wood': dict(size=(512, 512), mean=(0.149, 0.128, 0.099), deep=0.5, slope=0.22),
    'birch': dict(size=(1024, 1024), mean=(0.683, 0.644, 0.599), deep=0.55, slope=0.26), 'birchfoot': dict(size=(512, 512), mean=(0.136, 0.128, 0.123), deep=1.1, slope=0.45),
}
BUILT = {
    'plaster': dict(grey=1, lum=0.507, deep=0.08, slope=0.06, rough=0.91), 'old': dict(mean=(0.375, 0.332, 0.276), lum=0.342, deep=0.4, slope=0.14, rough=0.62), 'brick': dict(mean=(0.340, 0.183, 0.118), flat=0.95, wide=0.045, lum=0.219, deep=0.5, slope=0.36, rough=0.78),
    'stone': dict(mean=(0.327, 0.285, 0.224), lum=0.291, deep=0.65, slope=0.65, rough=0.82), 'slab': dict(mean=(0.224, 0.175, 0.119), lum=0.182, deep=0.75, slope=0.45, rough=0.70), 'concrete': dict(mean=(0.222, 0.211, 0.185), lum=0.212, deep=0.15, slope=0.05, rough=0.73),
    'tile': dict(mean=(0.226, 0.104, 0.060), sat=0.85, lum=0.123, deep=0.45, slope=0.38, rough=0.85), 'worn_tile': dict(mean=(0.200, 0.148, 0.105), lum=0.156, deep=0.6, slope=0.55, rough=0.75),
    'slate': dict(mean=(0.153, 0.153, 0.140), lum=0.153, deep=0.45, slope=0.26, rough=0.50), 'shingle': dict(mean=(0.249, 0.224, 0.178), lum=0.226, deep=0.6, slope=0.28, rough=0.84),
    'sheet': dict(grey=1, lum=0.342, deep=0.15, slope=0.45, rough=0.44), 'iron': dict(mean=(0.190, 0.178, 0.166), lum=0.180, deep=0.4, slope=0.48, rough=0.61),
    'board': dict(mean=(0.146, 0.133, 0.108), lum=0.133, deep=0.9, slope=0.2, rough=0.51), 'siding': dict(mean=(0.110, 0.076, 0.050), sat=0.7, lum=0.082, deep=0.4, slope=0.22, rough=0.65),
    'paint': dict(grey=1, lum=0.342, deep=0.45, slope=0.17, rough=0.84), 'cobble': dict(mean=(0.263, 0.249, 0.215), sat=0.7, lum=0.251, deep=0.55, slope=0.46, rough=0.57),
    'paving': dict(mean=(0.186, 0.166, 0.139), lum=0.169, deep=0.25, slope=0.12, rough=0.86),
}
CELLS = ['spruce', 'pine', 'birch', 'fern', 'bush', 'twigs', 'grassTuft', 'flowers', 'apple', 'oak', 'lavender', 'poppy', 'yarrow', 'juniper', 'seedGrass', 'herb', 'oak2', 'apple2', 'bush2', 'flowers2']
LEAF = {'spruce': (0.056, 0.084, 0.040), 'pine': (0.078, 0.102, 0.053), 'birch': (0.105, 0.145, 0.047), 'fern': (0.082, 0.126, 0.037),
        'bush': (0.078, 0.112, 0.041), 'bush2': (0.105, 0.135, 0.068), 'apple': (0.080, 0.118, 0.040), 'apple2': (0.076, 0.114, 0.041),
        'oak': (0.070, 0.106, 0.036), 'oak2': (0.074, 0.106, 0.037), 'grassTuft': (0.140, 0.156, 0.056), 'herb': (0.078, 0.122, 0.038),
        'juniper': (0.072, 0.096, 0.058), 'seedGrass': (0.150, 0.165, 0.072), 'flowers': (0.105, 0.130, 0.048), 'flowers2': (0.135, 0.145, 0.062),
        'poppy': (0.110, 0.135, 0.054), 'lavender': (0.100, 0.125, 0.055), 'yarrow': (0.110, 0.135, 0.054)}
LEAFY = ('fern', 'apple', 'apple2', 'birch', 'oak')
LOW = ('bush', 'bush2', 'juniper', 'grassTuft', 'seedGrass', 'herb')
NEEDLE = {'spruce': (0.050, 0.076, 0.034), 'pine': (0.072, 0.094, 0.046)}
STRIPS = {'a': [0, 1, 2, 3], 'b': [4, 5, 6, 7], 'c': [8, 9, 10, 11], 'd0': [12], 'd1': [13], 'd2': [14], 'd3': [15]}
WANT = {**{f'grass/{k}': len(v) for k, v in STRIPS.items()}, 'leaves/oak': 2, 'leaves/flowers': 2, 'fx/dust': 4, 'fx/muzzle-side': 3, 'fx/muzzle-front': 3,
        'twigs/spruce-top': 4, 'twigs/spruce-side': 4, 'twigs/pine-top': 4, 'twigs/pine-side': 4, 'sky/big': 4, 'sky/small': 4, 'sky/high': 2}


def take(files):
    picks = json.load(open(PICKS)) if os.path.exists(PICKS) else {}
    os.makedirs(SRC, exist_ok=True)
    found = {}
    for f in files:
        k = next(k for k in SLOTS if os.path.basename(f).startswith(k.replace('/', '-')))
        found.setdefault(k, []).append(f)
    for k, v in found.items():
        names = []
        for j, f in enumerate(v):
            names.append(f'{k.replace("/", "-")}{"" if len(v) == 1 else f"-{j + 1}"}.webp')
            im = Image.open(f).convert('RGB')
            if max(im.size) > 1536 and k.split('/')[0] not in ('ground', 'bark', 'built'): im.thumbnail((1536, 1536), Image.LANCZOS)
            im.save(os.path.join(SRC, names[-1]), quality=90, method=6)
        picks[k] = {**picks.get(k, {}), 'files': names}
    json.dump(picks, open(PICKS, 'w'), indent=1, sort_keys=True)
    return list(found)


def source(picks, k, i=0): return os.path.join(SRC, picks[k]['files'][i % len(picks[k]['files'])])


def told(name, o, span, seam, metres):
    m = '' if metres is None else f'  tile {metres * span[0]:.2f} x {metres * span[1]:.2f} m'
    print(name.ljust(18), f'seam {seam:.4f}  kept {span[0]:.2f} x {span[1]:.2f}{m}', flush=True)


def make_surface(k, picks):
    g, n = k.split('/')
    p = picks[k]
    o = {**{'ground': GROUND, 'bark': BARK, 'built': BUILT}[g][n], **{q: v for q, v in p.items() if q not in ('files', 'metres')}}
    rough = o.pop('rough', None)
    size = o.pop('size', (1024, 1024))
    a, z, nrm, span, seam = surface(source(picks, k), size, **o)
    out = os.path.join(PUB, g, n)
    if g == 'built':
        ao = 1 - np.clip((wrap(z, 10) - z) * 1.6, 0, 0.75)
        a = a * (0.55 + 0.45 * ao)[..., None]
        a *= o['lum'] / (a.mean((0, 1)) @ LUM)
        l = a @ LUM
        r = np.clip(rough - 0.05 * np.clip(l / wrap(l, 30) - 1, -1, 1) + 0.05 * (1 - ao), 0.2, 1)
        Image.fromarray(byte(srgb(a))).save(out + '-a.avif', quality=62, speed=6)
        q = resize(np.dstack([nrm[..., 0] * 0.5 + 0.5, nrm[..., 1] * 0.5 + 0.5, r]), 512, 512)
        Image.fromarray(byte(q)).save(out + '-n.avif', quality=60, speed=6, subsampling='4:4:4')
    else:
        Image.fromarray(np.dstack([byte(srgb(a)), byte(z)]), 'RGBA').save(out + '-a.avif', quality=62 if g == 'ground' else 54, subsampling='4:2:0', speed=6)
        if not (g == 'ground' and n in RELIEF): Image.fromarray(byte(nrm * 0.5 + 0.5)).save(out + '-n.avif', quality=58 if g == 'ground' else 52, subsampling='4:4:4', speed=6)
    told(k, o, span, seam, p.get('metres'))


def make_leaves(keys, picks):
    path, N = os.path.join(PUB, 'leaves', 'atlas.webp'), 512
    A = np.asarray(Image.open(path).convert('RGBA')).copy()
    for k in keys:
        n = k.split('/')[1]
        for j, cell in enumerate([n, n + '2'] if WANT.get(k) == 2 else [n]):
            p = picks[k]['each'][j] if 'each' in picks[k] else picks[k]
            c, a = cutout(source(picks, k, j), n in ('flowers', 'yarrow'), n == 'twigs', n in LOW + ('lavender', 'poppy'), n in LEAFY, n in ('lavender', 'poppy'))
            c, a = turned(c, a, p.get('turn', 0))
            if 'crop' in p:
                x0, y0, x1, y1 = (int(v * a.shape[i % 2 == 0]) for i, v in enumerate(p['crop']))
                c, a = c[y0:y1, x0:x1], a[y0:y1, x0:x1]
            if 'fan' in p: c, a = fan(c, a, p['fan'], p.get('foot'))
            c, a = footed(c, a, N, n in LOW, a.shape[1] / 2 if 'fan' in p else p['foot'] * a.shape[1] if 'foot' in p else None)
            if cell in LEAF: c = graded(c, a, LEAF[cell])
            a[:, [0, 1, -2, -1]] = 0; a[:2] = 0
            i = CELLS.index(cell)
            y, x = i // 4 * N, i % 4 * N
            A[y:y + N, x:x + N] = np.dstack([byte(srgb(spread(c, a))), byte(a)])
            print(('leaves/' + cell).ljust(18), f'cover {(a > 0.42).mean():.2f}', flush=True)
    Image.fromarray(A, 'RGBA').save(path, quality=88, method=6, exact=True, alpha_quality=92)


def make_grass(keys, picks):
    path, W, H = os.path.join(PUB, 'leaves', 'grass.webp'), 512, 384
    A = np.asarray(Image.open(path).convert('RGBA')).copy()
    green, dry = np.array([0.066, 0.082, 0.029]), np.array([0.185, 0.150, 0.080])
    for k in keys:
        for j, i in enumerate(STRIPS[k.split('/')[1]]):
            p, black = picks[k]['each'][j] if 'each' in picks[k] else picks[k], k in ('grass/b', 'grass/c')
            c, a = night(source(picks, k, j)) if black else cutout(source(picks, k, j), stands=True, low=p.get('low', 1))
            if 'floor' in p: c, a = c[:int(p['floor'] * a.shape[0])], a[:int(p['floor'] * a.shape[0])]
            if p.get('twice'): c, a = np.hstack([c, c[:, ::-1]]), np.hstack([a, a[:, ::-1]])
            c, a = strip(c, a, W, H, p.get('span', 0.8))
            petal = np.clip((c[..., 0] / np.maximum(c[..., 1], 1e-4) - 0.96) / 0.1, 0, 1) * np.clip((c.max(-1) - 0.45) / 0.15, 0, 1) if k[-2] == 'd' else np.zeros_like(a)
            hue = np.clip((c[..., 0] / np.maximum(c[..., 1], 1e-4) - 0.8) / 0.4, 0, 1)
            for t, w in ((green, (1 - hue) * (1 - petal) * a), (dry, hue * (1 - petal) * a)):
                if w.sum() < 400: continue
                m = (c * w[..., None]).sum((0, 1)) / w.sum()
                l = np.maximum(c @ LUM, 1e-4) / (m @ LUM)
                g = c * (t / m) * (np.minimum(l, 6) ** -0.35)[..., None]
                c = c + (g - c) * (w / np.maximum(a, 1e-3))[..., None]
            y, x = i // 4 * H, i % 4 * W
            A[y:y + H, x:x + W] = np.dstack([byte(srgb(spread(c, a))), byte(a)])
            print(f'grass {i}'.ljust(18), f'cover {(a > 0.42).mean():.2f}', flush=True)
    Image.fromarray(A, 'RGBA').save(path, quality=86, method=5, exact=True, alpha_quality=88)


def make_twigs(keys, picks):
    path = os.path.join(PUB, 'trees', 'conifers.webp')
    A = np.asarray(Image.open(path).convert('RGBA')).copy()
    b = open(os.path.join(PUB, 'trees', 'conifers.bin'), 'rb').read()
    head = json.loads(b[4:4 + struct.unpack('<I', b[:4])[0]])
    for k in keys:
        tree, side = k.split('/')[1].split('-')
        cuts = []
        for j in range(len(picks[k]['files'])):
            c, a = cutout(source(picks, k, j))
            cuts.append((graded(c, a, NEEDLE[tree]), a) + axis(a))
        j = 0
        for p in head['protos']:
            if p['m'] != (tree == 'pine'): continue
            x, y, w, h = p[side]['px']
            old = A[y:y + h, x:x + w, 3] / 255.0
            r = p[side]['r']
            foot = np.array([(0 - r[0]) / (r[1] - r[0]) * w, r[3] / (r[3] - r[2]) * h])
            ys, xs = np.where(old > 0.4)
            f = np.argsort(np.hypot(xs - foot[0], ys - foot[1]))[-40:]
            tip = np.array([xs[f].mean(), ys[f].mean()])
            c, a, lo, hi = cuts[j % len(cuts)]
            if j // len(cuts) % 2: c, a, lo, hi = c[:, ::-1], a[:, ::-1], np.array([a.shape[1] - lo[0], lo[1]]), np.array([a.shape[1] - hi[0], hi[1]])
            c, a = onto(c, a, w, h, foot, tip, lo, hi)
            A[y:y + h, x:x + w] = np.dstack([byte(srgb(spread(c, a))), byte(a)])
            print(f'{k} {j}'.ljust(22), f'cover {(old > 0.42).mean():.2f} -> {(a > 0.42).mean():.2f}', flush=True)
            j += 1
    Image.fromarray(A, 'RGBA').save(path, quality=88, alpha_quality=92, method=5, exact=True)


def sky_cut(path, crop=(0, 0, 1, 1), thin=False):
    a = read(path)
    a = a[int(crop[1] * a.shape[0]):int(crop[3] * a.shape[0]), int(crop[0] * a.shape[1]):int(crop[2] * a.shape[1])]
    a = resize(a, 1024, int(1024 * a.shape[0] / a.shape[1]))
    h, w, _ = a.shape
    rho = a[..., 0] / np.maximum(a[..., 2], 1e-4)
    y = np.arange(h) / h
    low = np.percentile(ni.gaussian_filter(rho, 2), 4 if thin else 8, axis=1)
    f = np.polyfit(y, low, 1)
    for _ in range(6):
        m = low <= np.polyval(f, y) + 0.01
        if m.sum() > h // 6: f = np.polyfit(y[m], low[m], 1)
    clear = np.maximum(np.polyval(f, y), 0.02)[:, None]
    full = max(np.percentile(rho, 98 if thin else 90), clear.mean() + 0.1)
    cover = np.clip((rho - clear) / (full - clear), 0, 1)
    cover = np.clip((ni.gaussian_filter(cover, 0.6) - 0.05) / (0.9 if thin else 0.6), 0, 1)
    l = a @ LUM
    l = l / max(np.percentile(l[cover > 0.6], 88) if (cover > 0.6).any() else 1, 1e-3)
    sure = cover > 0.85
    i = ni.distance_transform_edt(~sure, return_distances=False, return_indices=True)
    k = np.clip((cover - 0.4) / 0.45, 0, 1)
    l = np.maximum(ni.gaussian_filter(l[i[0], i[1]], 2), 0.72) * (1 - k) + l * k
    return cover, np.maximum(l * 1.3, 0.35)


def make_sky(keys, picks):
    W, H = 4096, 1024
    A, L = np.zeros((H, W)), np.zeros((H, W))
    plan = {
        'sky/high': [(0.13, 0.80, 118, 36), (0.60, 0.74, 126, 40)],
        'sky/big': [(0.05, 0.20, 72, 32), (0.31, 0.27, 82, 38), (0.55, 0.19, 66, 30), (0.80, 0.30, 86, 40)],
        'sky/small': [(0.18, 0.10, 54, 16), (0.43, 0.09, 50, 15), (0.68, 0.10, 54, 16), (0.93, 0.09, 50, 15), (0.09, 0.46, 60, 20), (0.44, 0.52, 66, 22), (0.70, 0.55, 58, 20)],
    }
    for k in ('sky/high', 'sky/big', 'sky/small'):
        if k not in picks: continue
        for j, (u, v, wide, tall) in enumerate(plan[k]):
            c, l = sky_cut(source(picks, k, j), picks[k]['each'][j]['crop'] if 'each' in picks[k] else (0, 0, 1, 1), k == 'sky/high')
            w, h = int(wide / 360 * W), int(tall / 90 * H)
            n = int(c.shape[1] * h / w * W / 360 / (H / 90))
            top = max(0, min(c.shape[0] - n, int(picks[k].get('top', 0.3) * c.shape[0])))
            c, l = c[top:top + n], l[top:top + n]
            if j >= len(picks[k]['files']): c, l = c[:, ::-1], l[:, ::-1]
            yy, xx = np.mgrid[0:c.shape[0], 0:c.shape[1]] / np.array(c.shape)[:, None, None]
            edge = np.minimum(np.clip(np.minimum(xx, 1 - xx) / 0.2, 0, 1), np.clip(np.minimum(yy, 1 - yy) / 0.2, 0, 1))
            if k != 'sky/high':
                r = np.random.default_rng(j).standard_normal(c.shape)
                r = sum(ni.gaussian_filter(r, g) * g for g in (6, 14, 32))
                edge = np.clip(edge * 1.7 + 0.22 * r / r.std() * (edge < 1) - 0.35, 0, 1)
            c = np.clip(c * 1.3 - 1.3 * (1 - edge) ** 1.5, 0, 1)
            c, l = np.clip(resize(c, w, h), 0, 1), np.clip(resize(l, w, h), 0, 4)
            y0 = int((1 - v) * H - h / 2)
            ys = np.arange(max(0, y0), min(H, y0 + h))
            xs = (int(u * W - w / 2) + np.arange(w)) % W
            q = np.ix_(ys, xs)
            c, l = c[ys - y0], l[ys - y0]
            t = c + A[q] * (1 - c)
            L[q] = (l * c + L[q] * A[q] * (1 - c)) / np.maximum(t, 1e-3)
            A[q] = t
    el = (1 - (np.arange(H) + 0.5) / H) * 90
    A = A * np.clip((el - 0.5) / 3.5, 0, 1)[:, None]
    v = np.sqrt(np.clip(L, 0, 4) / 4)
    v = spread(v, A)
    Image.fromarray(np.dstack([byte(v)] * 3 + [byte(A)]), 'RGBA').save(os.path.join(PUB, 'sky', 'cumulus.webp'), quality=88, alpha_quality=92, method=5, exact=True)
    print('sky'.ljust(18), f'cover {(A > 0.4).mean():.2f}')


def square(path, n):
    im = Image.open(path).convert('RGB')
    s = min(im.size)
    x, y = (im.width - s) // 2, (im.height - s) // 2
    return im.crop((x, y, x + s, y + s)).resize((n, n), Image.LANCZOS)


def make_fx(k, picks):
    n = k.split('/')[1]
    if n == 'dust':
        S = Image.new('RGB', (1120, 1120))
        for j in range(4): S.paste(square(source(picks, k, j), 560), (j % 2 * 560, j // 2 * 560))
        S.save(os.path.join(ROOT, 'assets-src', 'fx', 'dust.webp'), quality=92); run('tools/particles.py')
    elif n == 'foam': square(source(picks, k), 1120).save(os.path.join(ROOT, 'assets-src', 'fx', 'foam.webp'), quality=92); run('tools/particles.py')
    elif n == 'butterflies':
        c, a = whole(source(picks, k))
        p = c * a[..., None] + lin(np.array([1.0, 0.0, 1.0])) * (1 - a[..., None])
        Image.fromarray(byte(srgb(p))).resize((1024, 1024), Image.LANCZOS).save(os.path.join(ROOT, 'assets-src', 'leaves', 'butterflies.webp'), quality=95); run('tools/butterflies.py')
    else:
        side = n == 'muzzle-side'
        S = np.zeros((1024, 512, 3) if side else (512, 512, 3))
        for j in range(3):
            a = np.maximum(read(source(picks, k, j)) - 0.008, 0)
            l = a @ LUM
            H, W = l.shape
            if side:
                x, y, w = np.array(picks[k]['each'][j]['muzzle']) * (W, H, W)
                pad = np.pad(a, ((W, W), (0, W), (0, 0)))
                c = resize(pad[int(W + y - w / 4):int(W + y + w / 4), int(x):int(x + w)], 512, 256)
                u, v = np.arange(512) / 511, abs(np.arange(256) / 127.5 - 1)
                c = c * np.clip((0.3 + 7 * u[None] - v[:, None]) / 0.25, 0, 1)[..., None]
                c = c * (np.clip((1 - u) / 0.45, 0, 1) ** 1.5 * np.clip(u / 0.015, 0, 1))[None, :, None] * np.clip((1 - v) / 0.2, 0, 1)[:, None, None]
                S[j * 256:j * 256 + 256] = c
            else:
                m = ni.gaussian_filter(l, 3) > 0.03 * l.max()
                ys, xs = np.where(m)
                cy, cx = (int(np.average(q, weights=l[m])) for q in (ys, xs))
                r = int(np.percentile(np.hypot(ys - cy, xs - cx), 99) * 1.08)
                pad = np.pad(a, ((r, r), (r, r), (0, 0)))
                c = resize(pad[cy:cy + 2 * r, cx:cx + 2 * r], 256, 256)
                yy, xx = np.mgrid[0:256, 0:256] / 127.5 - 1
                S[j // 2 * 256:j // 2 * 256 + 256, j % 2 * 256:j % 2 * 256 + 256] = c * np.clip((1 - np.hypot(xx, yy)) / 0.12, 0, 1)[..., None]
        S = 1 - np.exp(-3.2 * np.clip(S, 0, None))
        Image.fromarray(byte(srgb(S))).save(os.path.join(PUB, 'fx', n + '.png'), optimize=True)
    print(k)


def run(*a):
    subprocess.run([sys.executable, *a], check=True, cwd=ROOT)


def make(only):
    picks = json.load(open(PICKS))
    keys = [k for k in (only or picks) if k in picks]
    of = lambda *g: [k for k in keys if k.split('/')[0] in g]
    with Pool(4) as pool: pool.starmap(make_surface, [(k, picks) for k in of('ground', 'bark', 'built')], 1)
    if of('leaves'): make_leaves(of('leaves'), picks)
    if of('grass'): make_grass(of('grass'), picks)
    if of('twigs'): make_twigs(of('twigs'), picks)
    if of('sky'): make_sky(of('sky'), picks)
    for k in of('fx'): make_fx(k, picks)
    if of('cars'):
        for k in of('cars'): square(source(picks, k), 1254).save(os.path.join(ROOT, 'assets-src', 'cars', k.split('/')[1] + '.webp'), quality=92)
        run('tools/car-surfaces.py', '62')


if __name__ == '__main__':
    what, rest = sys.argv[1], sys.argv[2:]
    if what == 'take': make(take(rest))
    elif what == 'make': make(rest)
