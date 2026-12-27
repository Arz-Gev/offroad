import numpy as np, time, sys, os, heapq
from numba import njit, prange
from scipy.ndimage import zoom, gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

OUT = os.environ.get('REGION_WORK', '/tmp/region')
HALF = 12288.0

RIVERS = {
    'arna': dict(fix=True, wall=.03, w=1, pts=[(12288, 1500, 430, 120), (8600, 1100, 320, 140), (5200, 500, 190, 150), (3700, 420, 138, 170), (2650, 180, 116, 230), (1750, 330, 99, 290), (950, 90, 85, 340), (250, 170, 74, 400),
                           (-450, -30, 63, 430), (-1150, 190, 51, 430), (-1800, 330, 40, 440), (-2150, 420, 34, 430), (-2700, 470, 34, 400), (-3300, 330, 34, 330), (-3900, 120, 27, 260), (-6000, -300, 14, 320), (-9000, -800, 4, 420), (-12288, -400, -8, 500)]),
    'brenn': dict(fix=False, wall=.045, w=.6, pts=[(1760, -2850, 560, 60), (1420, -2420, 470, 95), (1050, -1850, 352, 90), (620, -1350, 246, 60), (180, -900, 156, 60), (-150, -420, 92, 120), (-420, -60, 63.5, 160)]),
    'selva': dict(fix=False, wall=.045, w=.7, pts=[(520, 3230, 660, 90), (700, 2820, 585, 110), (1020, 2420, 452, 70), (1180, 2060, 322, 130), (1160, 1700, 300, 130), (1190, 1390, 278, 40), (1130, 1060, 205, 25), (1260, 660, 128, 60), (1330, 250, 92, 160)]),
    'sorn': dict(fix=False, wall=.045, w=.5, pts=[(-1500, 2750, 560, 50), (-1720, 2150, 390, 60), (-2020, 1560, 218, 60), (-2180, 1010, 78, 90), (-2350, 620, 34, 160)]),
    'tur': dict(fix=False, wall=.045, w=.5, pts=[(-2350, -2500, 520, 60), (-2060, -1950, 388, 110), (-1850, -1350, 268, 110), (-1640, -760, 128, 60), (-1560, -250, 62, 140), (-1500, 200, 46, 200)]),
    'orel': dict(fix=False, wall=.045, w=.4, pts=[(2850, -1950, 520, 40), (2640, -1250, 330, 50), (2430, -560, 168, 60), (2350, 200, 111, 120)]),
    'gran': dict(fix=False, wall=.045, w=.4, pts=[(3150, 2500, 610, 60), (2960, 1800, 420, 60), (2820, 1080, 230, 50), (2700, 330, 118, 120)]),
    'north': dict(fix=True, wall=.03, w=0, pts=[(12288, -7600, 560, 100), (8000, -6400, 420, 100), (5000, -5700, 330, 120), (2700, -5350, 272, 140), (0, -5600, 205, 160), (-4000, -5400, 110, 200), (-8000, -4500, 40, 260), (-12288, -4200, 6, 300)]),
    'south': dict(fix=True, wall=.03, w=0, pts=[(12288, 5600, 760, 80), (8000, 6400, 660, 90), (4000, 6900, 540, 100), (0, 6700, 420, 110), (-4000, 6900, 290, 130), (-8000, 6000, 140, 160), (-12288, 5200, 25, 200)]),
    'nn': dict(fix=True, wall=.03, w=0, pts=[(12288, -11200, 600, 100), (4000, -9900, 360, 100), (-3000, -10100, 190, 120), (-12288, -8800, 20, 200)]),
    'ss': dict(fix=True, wall=.03, w=0, pts=[(12288, 10600, 800, 80), (4000, 11300, 640, 90), (-4000, 11000, 380, 100), (-12288, 9800, 60, 120)]),
    'over': dict(fix=False, wall=.045, w=0, pts=[(2100, -3420, 560, 40), (2420, -4100, 440, 50), (2650, -4800, 330, 60), (2700, -5350, 272, 100)]),
}
PASS = (1940, -3130, 612)

rng = np.random.default_rng(20261227)

def noise(n, size, wave, seed, oct=4, gain=0.5, off=(0, 0)):
    out, a, norm = np.zeros((n, n), np.float32), 1.0, 0.0
    for o in range(oct):
        w = wave / 2 ** o
        cells = int(np.ceil(size / w)) + 6
        g = np.random.default_rng(seed * 131 + o).standard_normal((cells, cells)).astype(np.float32)
        u = np.linspace(0, size / w, n) + 2.0
        yy, xx = np.meshgrid(u, u, indexing='ij')
        out += a * map_coordinates(g, [yy, xx], order=3, mode='wrap').astype(np.float32); norm += a * a
        a *= gain
    return out / np.sqrt(norm)

def catmull(pts, step):
    P = np.array(pts, float); P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); out = []
    for i in range(1, len(P) - 2):
        a, b, c, d = P[i - 1], P[i], P[i + 1], P[i + 2]
        m = max(2, int(np.hypot(*(c - b)[:2]) / step))
        for t in np.arange(m) / m:
            q = .5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3)
            l = b + (c - b) * t
            q[2:] = l[2:]; out.append(q)
    out.append(P[-2]); return np.array(out)

def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

NB = np.array([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]])

@njit(cache=True)
def flood(h, fix, eps):
    n, m = h.shape; f = np.full(h.shape, 1e9, np.float64); heap = [(0.0, 0)]; heap.pop()
    for i in range(n):
        for j in range(m):
            if fix[i, j]: f[i, j] = h[i, j]; heapq.heappush(heap, (np.float64(h[i, j]), i * m + j))
    while heap:
        v, k = heapq.heappop(heap); i, j = k // m, k % m
        if v > f[i, j]: continue
        for a in range(-1, 2):
            for b in range(-1, 2):
                x, y = i + a, j + b
                if x < 0 or y < 0 or x >= n or y >= m: continue
                w = max(np.float64(h[x, y]), v + eps)
                if w < f[x, y]: f[x, y] = w; heapq.heappush(heap, (w, x * m + y))
    return f

@njit(cache=True, parallel=True)
def receivers(h, fix, px, pz):
    n, m = h.shape; rcv = np.arange(n * m).astype(np.int32); rd = np.ones(n * m, np.float32)
    for i in prange(n):
        for j in range(m):
            if fix[i, j]: continue
            best, bs, bd = i * m + j, 0., 1.
            for a in range(-1, 2):
                for b in range(-1, 2):
                    x, y = i + a, j + b
                    if (a == 0 and b == 0) or x < 0 or y < 0 or x >= n or y >= m: continue
                    d = np.sqrt((px[x, y] - px[i, j]) ** 2 + (pz[x, y] - pz[i, j]) ** 2)
                    s = (h[i, j] - h[x, y]) / d
                    if s > bs: bs = s; best = x * m + y; bd = d
            rcv[i * m + j] = best; rd[i * m + j] = bd
    return rcv, rd

@njit(cache=True)
def order(rcv):
    n = rcv.size; nd = np.zeros(n + 1, np.int32); don = np.empty(n, np.int32); st = np.empty(n, np.int32); out = np.empty(n, np.int32)
    for k in range(n): nd[rcv[k] + 1] += 1
    for k in range(n): nd[k + 1] += nd[k]
    at = nd[:-1].copy()
    for k in range(n): don[at[rcv[k]]] = k; at[rcv[k]] += 1
    top = 0
    for k in range(n):
        if rcv[k] != k: continue
        sp = 1; st[0] = k
        while sp:
            sp -= 1; u = st[sp]; out[top] = u; top += 1
            for q in range(nd[u], nd[u + 1]):
                if don[q] != u: st[sp] = don[q]; sp += 1
    return out

@njit(cache=True)
def area(rcv, stack, C):
    A = np.full(rcv.size, np.float32(C * C), np.float32)
    for t in range(stack.size - 1, -1, -1):
        u = stack[t]
        if rcv[u] != u: A[rcv[u]] += A[u]
    return A

@njit(cache=True)
def cut(h, fix, rcv, rd, stack, A, K, up, head):
    H = h.ravel(); F = fix.ravel(); U = up.ravel(); KK = K.ravel()
    for t in range(stack.size):
        u = stack[t]; r = rcv[u]
        if F[u]: continue
        v = H[u] + U[u]
        if r != u:
            f = KK[u] * np.sqrt(max(A[u] - head, .03 * A[u])) / rd[u]
            v = (v + f * H[r]) / (1 + f)
        H[u] = v

@njit(cache=True, parallel=True)
def slide(h, fix, px, pz, T, c):
    o = h.copy(); n, m = h.shape
    for i in prange(1, n - 1):
        for j in range(1, m - 1):
            if fix[i, j]: continue
            g = 0.
            for a in range(-1, 2):
                for b in range(-1, 2):
                    if a == 0 and b == 0: continue
                    x, y = i + a, j + b
                    d = np.sqrt((px[x, y] - px[i, j]) ** 2 + (pz[x, y] - pz[i, j]) ** 2); dh = o[i, j] - o[x, y]; lim = .5 * (T[i, j] + T[x, y]) * d
                    if dh > lim: g -= dh - lim
                    elif dh < -lim: g -= dh + lim
            h[i, j] = o[i, j] + c * g

@njit(cache=True, parallel=True)
def diffuse(h, fix, k):
    o = h.copy(); n, m = h.shape
    for i in prange(1, n - 1):
        for j in range(1, m - 1):
            if not fix[i, j]: h[i, j] = o[i, j] + k[i, j] * (o[i - 1, j] + o[i + 1, j] + o[i, j - 1] + o[i, j + 1] - 4 * o[i, j])

def grid(n, half):
    u = np.linspace(-half, half, n); return np.meshgrid(u, u, indexing='ij')

def rivers(X, Z, names=None, step=6.0):
    best = None
    for nm, r in RIVERS.items():
        if names and nm not in names: continue
        s = catmull(r['pts'], step); d, k = cKDTree(s[:, :2]).query(np.stack([X.ravel(), Z.ravel()], 1), workers=-1)
        d = d.reshape(X.shape).astype(np.float32); lv = s[k, 2].reshape(X.shape).astype(np.float32); w = s[k, 3].reshape(X.shape).astype(np.float32)
        if best is None: best = [d, lv, w]
        else:
            m = d < best[0]
            for q, v in zip(best, (d, lv, w)): q[m] = v[m]
    return best

def fields(n, half, warp=1.0):
    X, Z = grid(n, half); size = 2 * HALF; N = int(round(size / (2 * half) * (n - 1))) + 1
    def nz(*a, **k):
        g = noise(1537, size, *a, **k); u = (np.linspace(-half, half, n) + HALF) / size * 1536; a, b = np.meshgrid(u, u, indexing='ij'); return map_coordinates(g, [a, b], order=1).astype(np.float32)
    south, north, east, west = ss(200, 3000, Z), ss(-200, -2600, Z), ss(0, 5000, X), ss(-800, -6500, X)
    up = 0.9 + 0.8 * south + 0.16 * north + 0.3 * east - 0.42 * west
    up *= 1 + 0.2 * nz(2600, 3, oct=3) + 0.12 * nz(900, 4, oct=2)
    d = np.hypot(X - PASS[0], Z - PASS[1]); up *= 1 - 0.55 * np.exp(-(d / 620) ** 2)
    hard = nz(700, 5, oct=4) + 0.5 * nz(2400, 6, oct=2)
    return X, Z, np.clip(up, 0.25, 2).astype(np.float32), hard.astype(np.float32)

def jitter(n, half, C, amt=0.42, seed=1):
    X, Z = grid(n, half); r = np.random.default_rng(seed + n); jx, jz = [(r.random((n, n)) - .5) * 2 * amt * C for _ in range(2)]
    return (X + jx).astype(np.float32), (Z + jz).astype(np.float32)

def unjitter(h, px, pz, half):
    n = h.shape[0]; C = 2 * half / (n - 1); X, Z = grid(n, half); jx, jz = px - X, pz - Z; I, J = np.meshgrid(np.arange(n), np.arange(n), indexing='ij'); a, b = I.astype(np.float32), J.astype(np.float32)
    for _ in range(4):
        dx = map_coordinates(jx, [a, b], order=1, mode='nearest'); dz = map_coordinates(jz, [a, b], order=1, mode='nearest'); a = I - dx / C; b = J - dz / C
    return map_coordinates(h, [a, b], order=1, mode='nearest').astype(np.float32)

def run(h, fix, up, hard, weak, px, pz, C, steps, UP, K, ease=0, dif=0.02, head=17000., say=''):
    t = time.time()
    for it in range(steps):
        last = 0.35 if it > steps - ease else 1.0
        if it % 6 == 0: h = np.maximum(h, np.where(fix, h, flood(h, fix, 0.002 * C / 16)).astype(np.float32))
        rcv, rd = receivers(h, fix, px, pz); st = order(rcv); A = area(rcv, st, C)
        tough = ss(-0.6, 1.3, hard + 0.9 * ss(420, 900, h) - 0.25).astype(np.float32)
        cut(h, fix, rcv, rd, st, A, (K * last * (1.18 - 0.4 * tough) * weak).astype(np.float32), (up * UP * last).astype(np.float32), head)
        T = (0.47 + 0.45 * tough ** 2).astype(np.float32)
        for _ in range(2): slide(h, fix, px, pz, T, np.float32(0.11))
        diffuse(h, fix, (dif * (1 - 0.8 * tough)).astype(np.float32))
    print(say, 'n', h.shape[0], 'steps', steps, 'max', round(float(h.max())), 's', round(time.time() - t, 1), flush=True)
    return h, rcv, st, A

def profile(h, half, name, step=8.0, drop=0.004):
    s = catmull(RIVERS[name]['pts'], step); m = h.shape[0]; u = (s[:, :2] + half) / (2 * half) * (m - 1)
    g = map_coordinates(gaussian_filter(h, 0.7), u.T, order=1, mode='nearest'); lo = np.array([g[max(0, k - 4):k + 5].min() for k in range(len(g))])
    lo = np.minimum.accumulate(lo); lo = gaussian_filter(lo, 14, mode='nearest'); lo = np.minimum.accumulate(lo - 0.0 * lo) - drop * np.arange(len(lo)) * step * 0.02
    return s, lo

def trough(h, half, px, pz, names):
    out = h.copy(); P = np.stack([px.ravel(), pz.ravel()], 1)
    for nm in names:
        r = RIVERS[nm]; s, lv = profile(h, half, nm)
        if r['fix']: lv = s[:, 2]
        d, k = cKDTree(s[:, :2]).query(P, distance_upper_bound=2200, workers=-1); ok = np.isfinite(d); k = np.where(ok, k, 0); d = np.where(ok, d, 1e6)
        L, w = lv[k], s[k, 3]; e = np.maximum(d - w, 0); u = (L + 0.012 * np.minimum(d, w) + r['wall'] * e ** 1.5).reshape(h.shape); f = np.where(d < w, L + 0.012 * d, -1e9).reshape(h.shape)
        k2 = 14.; a = np.minimum(out, u) - np.maximum(k2 - np.abs(out - u), 0) ** 2 / (4 * k2); out = np.maximum(a, f)
    return out.astype(np.float32)

def resample(h, half0, n, half):
    m = h.shape[0]; u = (np.linspace(-half, half, n) + half0) / (2 * half0) * (m - 1); a, b = np.meshgrid(u, u, indexing='ij')
    return map_coordinates(h, [a, b], order=3, mode='nearest').astype(np.float32)

def shade(h, C, path, sea=None, sun=(-0.55, 0.62, -0.55), water=None, crop=None):
    from PIL import Image
    gx, gz = np.gradient(h, C); l = np.sqrt(gx * gx + gz * gz + 1); s = np.array(sun) / np.linalg.norm(sun)
    lit = np.clip((-gx * s[0] + s[1] - gz * s[2]) / l, 0, 1); slope = 1 - 1 / l
    col = np.zeros(h.shape + (3,), np.float32); grass, forest, rock, snow = [np.array(c, np.float32) for c in ([118, 140, 82], [62, 86, 52], [140, 134, 126], [236, 240, 246])]
    f = (ss(0.02, 0.08, slope) * ss(760, 620, h))[..., None]; col[:] = grass; col = col * (1 - f) + forest * f
    r = ss(0.2, 0.3, slope + 0.05 * ss(600, 900, h))[..., None]; col = col * (1 - r) + rock * r
    w = (ss(800, 920, h) * ss(0.38, 0.22, slope))[..., None]; col = col * (1 - w) + snow * w
    if water is not None: col[water] = (52, 96, 128)
    img = np.clip(col * (0.28 + 0.95 * lit)[..., None], 0, 255).astype(np.uint8)
    Image.fromarray(np.transpose(img, (1, 0, 2))).save(path)

FIXED = [k for k, r in RIVERS.items() if r['fix']]
GUIDE = [k for k, r in RIVERS.items() if not r['fix']]
def main():
    os.makedirs(OUT, exist_ok=True); h = None
    for n, C, steps, UP, K in ((385, 64., 260, 2.3, 0.105), (769, 32., 100, 1.15, 0.0525), (1537, 16., 60, 0.6, 0.0273)):
        X, Z, up, hard = fields(n, HALF); px, pz = jitter(n, HALF, C); d, lv, w = rivers(px, pz, FIXED, step=C / 2); wx, wz = [130 * noise(n, 2 * HALF, 700, 40 + q, oct=2) for q in (0, 1)]; g, gl, gw = rivers(px + wx, pz + wz, GUIDE, step=C / 2)
        lead = max(0, (C - 16) / 48); weak = (1 + 2.0 * lead * np.exp(-(g / 110) ** 2)).astype(np.float32); up = up * (1 - 0.35 * lead * np.exp(-(g / 220) ** 2))
        if h is None: base = lv + 0.12 * d * up + 40 * noise(n, 2 * HALF, 1500, 9); base = np.minimum(base, gl + 0.25 * g + 60 * (1 - np.exp(-(g / 300) ** 2)) * 5)
        else: base = resample(h, HALF, n, HALF) + C * 0.1 * noise(n, 2 * HALF, C * 9, n, oct=2)
        if C == 16.: base = trough(base, HALF, px, pz, ['arna', 'north', 'south'])
        fix = d < C * 0.72; fix[0] = fix[-1] = fix[:, 0] = fix[:, -1] = True; h = np.where(fix, lv, np.maximum(base, lv + 1) if C > 60 else base).astype(np.float32)
        h, rcv, st, A = run(h, fix, up.astype(np.float32), hard, weak, px, pz, C, steps, UP, K, ease=12, say=f'{C:.0f}m'); h = unjitter(h, px, pz, HALF)
    np.save(f'{OUT}/wide.npy', h); np.save(f'{OUT}/area.npy', unjitter(np.log2(A.reshape(h.shape)), px, pz, HALF))
    k = int((HALF - 4096) / 16); shade(h[::2, ::2], 32., f'{OUT}/wide.png'); shade(zoom(h[k:-k, k:-k], 2, order=1), 8., f'{OUT}/mid.png')
    sl = np.degrees(np.arctan(np.hypot(*np.gradient(h[k:-k, k:-k], 16.)))); print('slope deg 10/25/50/75/90/98', np.percentile(sl, [10, 25, 50, 75, 90, 98]).round())
    for nm in GUIDE: s, lo = profile(h, HALF, nm); print(nm, [int(v) for v in lo[::max(1, len(lo) // 8)]])

if __name__ == '__main__': main()
