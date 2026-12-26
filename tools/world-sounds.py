import subprocess, sys, os
from concurrent.futures import ThreadPoolExecutor
import numpy as np

SR = 44100
src, out = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'public/sfx/world'
only = sys.argv[3].split(',') if len(sys.argv) > 3 else None
CUTS = {
    'crack-1': (55, (183453, 0.0, 0.6, 0.62), (139952, 0.7, 0.5, 0.9, 0.7)), 'crack-2': (55, (183453, 1.0, 0.55, 0.55), (584891, 7.27, 0.3, 0.9, 0.5)), 'crack-3': (55, (183450, 0.05, 0.5, 0.6), (584891, 3.9, 0.3, 0.95, 0.5)), 'crack-4': (55, (183451, 0.94, 0.5, 0.6), (139952, 0.98, 0.45, 0.85, 0.7)), 'crack-5': (55, (354096, 3.9, 0.55, 0.85), (183450, 1.36, 0.5, 0.7, 0.6)),
    'creak-1': (90, (554651, 23.1, 1.25)), 'creak-2': (90, (554651, 24.2, 1.25)), 'creak-3': (120, (441041, 6.42, 0.75, 0.85)), 'creak-4': (120, (441041, 9.68, 0.65, 0.85)),
    'thud-1': (24, (584891, 3.9, 0.7, 0.62), (392008, 12.8, 0.45, 0.5, 0.8)), 'thud-2': (24, (584891, 7.27, 0.7, 0.58), (392008, 17.9, 0.45, 0.48, 0.8)), 'thud-3': (24, (584891, 11.12, 0.8, 0.65), (670300, 5.9, 1.2, 0.9, 0.8)),
    'crown-1': (60, (637911, 4.55, 1.9)), 'crown-2': (60, (139952, 1.15, 1.7)), 'crown-3': (60, (515313, 2.72, 1.6)),
    'bush-1': (90, (59315, 1.05, 0.65)), 'bush-2': (90, (59315, 1.72, 0.75)), 'bush-3': (90, (59315, 2.45, 0.8)), 'bush-4': (120, (190642, 0.52, 0.55)), 'bush-5': (90, (400639, 10.9, 0.75)), 'bush-6': (90, (538889, 9.4, 0.8)),
    'rock-1': (26, (392008, 12.8, 0.45, 0.6), (488660, 1.47, 0.32, 0.5, 0.35)), 'rock-2': (26, (392008, 17.9, 0.45, 0.62), (488660, 4.15, 0.35, 0.52, 0.35)), 'rock-3': (26, (504626, 0.45, 0.2, 0.7), (392008, 12.8, 0.4, 0.7, 0.6), (249924, 13.6, 0.3, 0.6, 0.25)),
    'stone-1': (60, (488660, 1.47, 0.32)), 'stone-2': (60, (488660, 2.62, 0.3)), 'stone-3': (60, (488660, 4.15, 0.35)), 'stone-4': (80, (249924, 13.6, 0.3)),
    'glass-1': (60, (221528, 0.28, 0.8), (848290, 0.02, 1.0, 1, 0.4, 0.05)), 'glass-2': (60, (587928, 0.07, 1.0)), 'glass-3': (60, (861042, 0.02, 0.7), (848290, 0.05, 1.0, 0.92, 0.45, 0.06)),
    'lamp-1': (90, (465946, 0.42, 0.6)), 'lamp-2': (90, (757363, 0.0, 0.7)), 'lamp-3': (90, (320167, 0.3, 0.7)),
    'chip-1': (50, (118515, 0.02, 0.5)), 'chip-2': (50, (118515, 0.02, 0.5, 1.2), (708429, 5.27, 0.3, 0.9, 0.5)),
    'clang-1': (60, (181277, 0.84, 0.9)), 'clang-2': (60, (181277, 5.05, 0.6)), 'clang-3': (60, (181277, 12.4, 0.9)),
    'latch': (60, (86233, 0.7, 0.45)), 'slam': (30, (410134, 3.52, 0.6)),
    'splash-1': (40, (320330, 2.45, 2.4)), 'splash-2': (40, (469608, 0.0, 1.5, 0.85)), 'splash-3': (40, (442773, 0.07, 1.8, 0.9), (469608, 0.0, 1.5, 0.75, 0.5)),
    'slosh-1': (120, (637951, 3.55, 1.5)), 'slosh-2': (120, (803665, 15.6, 1.2)), 'slosh-3': (120, (637951, 19.5, 1.0)), 'slosh-4': (120, (803665, 10.0, 1.1)),
    'clod-1': (110, (504626, 0.05, 0.3, 1.25), (675728, 9.0, 0.25, 0.75, 0.3, 0.01)), 'clod-2': (90, (530209, 0.0, 0.3, 0.62, 0.5), (504626, 0.05, 0.3, 1.0, 0.9)), 'clod-3': (110, (392008, 12.8, 0.28, 1.15), (675728, 6.0, 0.25, 0.8, 0.25, 0.01)),
    'clod-4': (90, (504626, 0.05, 0.26, 1.5), (530209, 0.3, 0.28, 0.7, 0.35)), 'clod-5': (110, (392008, 17.9, 0.26, 1.3), (504626, 0.05, 0.25, 0.85, 0.5)), 'clod-6': (90, (504626, 0.6, 0.3, 1.1), (675728, 11.0, 0.25, 0.7, 0.35)),
    'bolt-1': (22, (2689, 0.0, 14.0)), 'bolt-2': (22, (253953, 0.0, 14.0)), 'bolt-3': (22, (434359, 1.6, 20.0)), 'bolt-4': (18, (446753, 0.4, 22.0)),
    'roll-1': (18, (397952, 0.0, 16.0)), 'roll-2': (18, (267549, 4.5, 20.0)), 'roll-3': (22, (347562, 0.0, 16.0)), 'roll-4': (22, (581124, 0.0, 7.5)), 'roll-5': (18, (446753, 3.0, 26.0, 0.8)),
    'chain-1': (120, (733608, 4.2, 0.5)), 'chain-2': (120, (733608, 13.74, 0.45)), 'chain-3': (120, (663921, 7.07, 0.6)), 'chain-4': (120, (663921, 18.55, 0.6)),
    'wipe-1': (90, (349188, 2.62, 0.8)), 'wipe-2': (90, (349188, 3.5, 0.8)),
    'rip': (70, (183453, 0.0, 0.5, 1.2, 0.8), (487143, 8.05, 0.8, 1, 0.9), (181277, 5.05, 0.6, 0.9, 0.6, 0.12)),
}
LOOPS = {'rush': (90, 5.0, (538889, 9.0), (637912, 1.9, 0.7), (538889, 14.0)), 'leaves': (200, 5.0, (637547, 5.0), (637547, 13.0), (594774, 0.3)), 'twigs': (140, 6.0, (734627, 8.0), (538889, 9.0), (734627, 15.0)),
         'chains': (170, 9.0, (348974, 0.6)),
         'pour': (160, 9.0, (624645, 1.0)), 'drum': (45, 12.0, (344460, 1.0)), 'gale': (90, 13.0, (403051, 7.0), (403051, 53.0, 0.8)),
         'hiss': (400, 3.6, (457443, 0.7)), 'wade': (110, 7.5, (803665, 4.0), (803665, 12.5), (637951, 0.5)),
         'gravel': (110, 8.0, (251661, 2.0), (251662, 5.0, 0.4)), 'crunch': (230, 8.0, (577504, 16.0)), 'sand': (260, 2.6, (467301, 0.25)), 'skid': (90, 2.6, (524276, 3.35, 1, 0.72))}
CLODS = [(504626, 0.05, 0.4), (504626, 0.55, 0.4), (392008, 12.8, 0.4), (392008, 17.9, 0.4), (847272, 0.0, 0.5), (675728, 4.0, 0.35), (675728, 9.0, 0.35), (675728, 14.0, 0.35), (675728, 19.0, 0.35)]
GRAINS = {'churn': (70, 2600, 9.0, 34, (0.5, 0.95), 0.8, (66048, 32.0, 0.62), (66048, 45.2, 0.7)), 'sling': (240, 6500, 6.0, 70, (0.9, 1.7), 0.9, (66048, 45.2, 1.05), (524276, 3.35, 0.8))}
JOINS = {'grass': (180, 0.3, 559082, [(0.05, 1.0), (1.95, 1.1), (3.95, 0.95), (5.6, 0.9), (7.15, 0.95), (8.75, 0.95), (10.3, 0.8), (11.7, 0.85)])}
MODES = {'ping': 5, 'tap': 4}


def load(i, a, n):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(a), '-t', str(n), '-i', f'{src}/{i}.ogg', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def band(x, lo, hi=None):
    N = 2 ** int(np.ceil(np.log2(len(x) * 1.2)))
    X, f = np.fft.rfft(x, N), np.fft.rfftfreq(N, 1 / SR)
    H = 1 / np.sqrt(1 + (lo / np.maximum(f, 1e-3)) ** 6)
    if hi: H = H / np.sqrt(1 + (f / hi) ** 4)
    return np.fft.irfft(X * H, N)[:len(x)]


def onset(x):
    k = int(np.argmax(np.abs(x) > 0.14 * np.abs(x).max()))
    x = x[max(0, k - int(0.002 * SR)):]
    x[:88] *= np.linspace(0, 1, 88)
    return x


def tail(x, k=0.4):
    f = int(k * len(x))
    x[-f:] *= np.cos(np.linspace(0, np.pi / 2, f)) ** 2
    return x


def save(name, x, loud=0.24, peak=0.95):
    x = x - x.mean()
    w = min(len(x), int(0.06 * SR))
    c = np.cumsum(np.concatenate([[0], x ** 2]))
    x = x * min(loud / np.sqrt((c[w:] - c[:-w]).max() / w), 2.2 * peak / np.abs(x).max())
    x = np.where(np.abs(x) > 0.6 * peak, np.sign(x) * peak * (0.6 + 0.4 * np.tanh((np.abs(x) / peak - 0.6) / 0.4)), x)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '96k', f'{out}/{name}.mp3'], input=x.astype(np.float32).tobytes(), check=True)
    print(name, round(len(x) / SR, 2), 'rms', round(20 * np.log10(np.sqrt((x ** 2).mean())), 1), flush=True)


def cut(it):
    name, (lo, *parts) = it
    y = np.zeros(0)
    for i, a, n, *o in parts:
        rate, gain, wait = o + [1, 1, 0][len(o):]
        x = tail(onset(band(load(i, a, n), lo)))
        x = np.interp(np.arange(0, len(x) - 1, rate), np.arange(len(x)), x) * gain / np.abs(x).max()
        x = np.concatenate([np.zeros(int(wait * SR)), x])
        L = max(len(x), len(y))
        y = np.pad(y, (0, L - len(y))) + np.pad(x, (0, L - len(x)))
    save(name, y)


def even(x):
    w = SR // 3
    c = np.cumsum(np.concatenate([np.zeros(w // 2 + 1), x ** 2, np.zeros(w - w // 2)]))
    return x / (np.sqrt((c[w:] - c[:-w])[:len(x)] / w) + 1e-4)


def loop(it):
    name, (lo, n, *parts) = it
    y = 0
    for i, a, *g in parts:
        gain, rate = g + [1, 1][len(g):]
        x = even(band(load(i, a, n * rate), lo))
        y = y + np.interp(np.arange(int((n - 0.06) * SR)) * rate, np.arange(len(x)), x) * gain
    seam(name, y)


def join(it):
    name, (lo, fade, i, cuts) = it
    f, y = int(fade * SR), None
    q = np.linspace(0, np.pi / 2, f)
    for a, n in cuts:
        x = band(load(i, a, n), lo)
        x = x / np.sqrt((x ** 2).mean())
        if y is not None: y[-f:] = y[-f:] * np.cos(q) + x[:f] * np.sin(q)
        y = x if y is None else np.concatenate([y, x[f:]])
    seam(name, y)


def grains(it):
    name, (lo, hi, n, rate, (r0, r1), share, *beds) = it
    r, L, y = np.random.default_rng(len(name)), int(n * SR), 0
    for i, a, k in beds:
        x = even(band(load(i, a, 2.9 * k + 0.1), lo, hi))
        x = np.interp(np.arange(int(2.7 * SR)) * k, np.arange(len(x)), x)
        f = int(0.7 * SR); q = np.sin(np.linspace(0, np.pi / 2, f)); x[:f] *= q; x[-f:] *= q[::-1]
        z, hop = np.zeros(L), L // max(1, round(L / (len(x) - f)))
        for k in range(round(L / hop)): z[(np.arange(len(x)) + k * hop + int(i)) % L] += x
        y = y + z / np.sqrt((z ** 2).mean())
    P = [tail(onset(band(load(*c), lo, hi)), 0.6) for c in CLODS]
    P, z = [p / np.sqrt((p ** 2).max()) for p in P], np.zeros(L)
    for _ in range(int(n * rate)):
        p, k = P[r.integers(len(P))], r.uniform(r0, r1)
        x = np.interp(np.arange(0, len(p) - 1, k), np.arange(len(p)), p) * min(1, 0.12 / (r.random() + 0.04)) * r.choice([-1, 1])
        z[(np.arange(len(x)) + r.integers(L)) % L] += x
    y = y / np.sqrt((y ** 2).mean()) + share * z / np.sqrt((z ** 2).mean())
    save(name, np.tanh(0.42 * y / np.sqrt((y ** 2).mean())), 0.3)


def seam(name, y):
    f, x = int(min(0.6, len(y) / SR * 0.2) * SR), np.tanh(even(y) * 0.39) * 0.9
    q = np.linspace(0, np.pi / 2, f)
    x[:f] = x[:f] * np.sin(q) + x[-f:] * np.cos(q)
    save(name, x[:-f], 0.3)


def modes(it):
    kind, k = it
    ping = kind == 'ping'
    r, L = np.random.default_rng(71 * k + len(kind)), int((0.3 if ping else 0.1) * SR)
    t, x = np.arange(L) / SR, np.zeros(L)
    for m in range(8):
        f = (r.uniform(380, 1100) if m < 3 else r.uniform(1100, 5600)) if ping else (r.uniform(260, 700) if m < 4 else r.uniform(700, 2600))
        x += np.sin(2 * np.pi * f * t + r.uniform(0, 6)) * np.exp(-t / (r.uniform(0.02, 0.06) if ping else r.uniform(0.004, 0.014))) * r.uniform(0.3, 1) * (700 / f) ** 0.3
    save(f'{kind}-{k + 1}', tail(x * np.minimum(1, t / 0.0006) + band(r.standard_normal(L), 900, 6000) * np.exp(-t / 0.002) * (1.2 if ping else 0.5)))


def burst(_):
    x = onset(band(load(707032, 2.46, 2.4), 60))
    x = np.interp(np.arange(0, len(x) - 1, 0.62), np.arange(len(x)), x)
    t, r = np.arange(len(x)) / SR, np.random.default_rng(5)
    x = x / np.abs(x).max() + 1.6 * np.sin(2 * np.pi * (34 * t + 46 * 0.07 * (1 - np.exp(-t / 0.07)))) * np.exp(-t / 0.13) + 1.9 * band(r.standard_normal(len(x)), 40, 1300) * np.exp(-t / 0.05)
    save('burst', tail(np.tanh(1.2 * x), 0.5), 0.45)


want = lambda n: only is None or n in only or n.split('-')[0] in only
os.makedirs(out, exist_ok=True)
jobs = [(cut, i) for i in CUTS.items() if want(i[0])] + [(loop, i) for i in LOOPS.items() if want(i[0])] + [(join, i) for i in JOINS.items() if want(i[0])] + [(grains, i) for i in GRAINS.items() if want(i[0])] + [(modes, (k, i)) for k, n in MODES.items() if want(k) for i in range(n)] + ([(burst, 0)] if want('burst') else [])
with ThreadPoolExecutor(6) as ex:
    list(ex.map(lambda j: j[0](j[1]), jobs))
