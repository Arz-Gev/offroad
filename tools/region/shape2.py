import numpy as np, json
from land import *
from shape1 import N, HALF_IN, C, plot
from scipy.ndimage import distance_transform_edt, binary_dilation, label

H8 = HALF_IN
def ij(x, z): return (np.asarray(x) + H8) / C, (np.asarray(z) + H8) / C
def at(g, x, z, order=1):
    a, b = np.broadcast_arrays(*ij(x, z)); v = map_coordinates(g, np.stack([a.ravel(), b.ravel()]), order=order, mode="nearest").reshape(a.shape); return v if v.ndim else float(v)
XX, ZZ = grid(N, H8)
def nz(wave, seed, oct=3): return noise(N, 2 * H8, wave, seed, oct=oct)
def smax(a, b, k): return np.maximum(a, b) + np.maximum(k - np.abs(a - b), 0) ** 2 / (4 * k)
def smin(a, b, k): return np.minimum(a, b) - np.maximum(k - np.abs(a - b), 0) ** 2 / (4 * k)

def meander(name, amp, seed, wave=520., step=4.):
    s = catmull(RIVERS[name]['pts'], step); s = s[np.abs(s[:, 0]) < H8 + 600]; t = np.gradient(s[:, :2], axis=0); t /= np.hypot(*t.T)[:, None]; L = np.arange(len(s)) * step
    r = np.random.default_rng(seed); k = int(L[-1] / wave * 2) + 4; a = r.uniform(.12, 1., k) * np.where(np.arange(k) % 2, 1, -1); u = np.cumsum(r.uniform(.55, 1.5, k)); u = (u - u[0]) / (u[-1] - u[0]) * L[-1]; o = gaussian_filter(np.interp(L, u, a), wave / step * .14)
    o2 = gaussian_filter(r.standard_normal(len(s)), 60 / step); o2 *= 9 / o2.std()
    return np.column_stack([s[:, 0] - t[:, 1] * (o * amp * s[:, 3] + o2), s[:, 1] + t[:, 0] * (o * amp * s[:, 3] + o2), s[:, 2], s[:, 3]]), s

LAKES = {
    'mirna': dict(level=34.0, c=(-2620, 440), r=(660, 250), turn=-0.02, depth=17, n=.32, shore=.045),
    'tavan': dict(level=262.4, c=(1905, -3330), r=(300, 170), turn=-.9, depth=9, n=.45, shore=.03),
    'glacier': dict(level=427.0, c=(872, 2575), r=(150, 78), turn=-.86, depth=12, n=.3, shore=.09),
}
DAM = dict(level=377.5, c=(1206, 1556), dir=(-.72, -.69), seed=(1216, 1740), crest=380.2)
def lake_sdf(l):
    x, z = XX - l['c'][0], ZZ - l['c'][1]; a = l['turn']; u, v = x * np.cos(a) + z * np.sin(a), -x * np.sin(a) + z * np.cos(a)
    e = np.hypot(u / l['r'][0], v / l['r'][1]) + l['n'] * (nz(480, 301, 2) * .3 + nz(150, 302, 2) * .1)
    g = np.hypot(*np.gradient(e, C)); return (e - 1) / np.maximum(g, .3 / max(l['r']))
def reservoir(h):
    m = h < DAM['level']; m &= ((XX - DAM['c'][0]) * DAM['dir'][0] + (ZZ - DAM['c'][1]) * DAM['dir'][1]) < 0; lab, _ = label(m); i, j = [int(round(v)) for v in ij(*DAM['seed'])]; return lab == lab[i, j]

def carve(h, l):
    s = lake_sdf(l); d = np.maximum(-s, 0); L = l['level']; bed = L - l['depth'] * (1 - np.exp(-d / (.32 * min(l['r'])))) - .3 * np.minimum(d / 6, 1); rim = L + .2 + l['shore'] * np.minimum(np.maximum(s, 0), 40)
    keep = np.maximum(h, L + .35 + .01 * np.maximum(s, 0)); near = np.where(s < 40, np.minimum(keep, rim + .02 * np.maximum(s, 0) ** 1.45), keep)
    return np.where(s < 0, np.minimum(h, bed), np.where(s < 200, near, h)), s

def land():
    raw = np.load(f'{OUT}/in0.npy'); lgA = np.load(f'{OUT}/in0a.npy')
    riv, axis = meander('arna', .42, 5); P = np.stack([XX.ravel(), ZZ.ravel()], 1)
    dA, kA = [q.reshape(raw.shape) for q in cKDTree(axis[:, :2]).query(P, workers=-1)]; dR, kR = [q.reshape(raw.shape) for q in cKDTree(riv[:, :2]).query(P, workers=-1)]
    w, lv = axis[kA, 3], np.minimum(riv[kR, 2], axis[kA, 2] + 2); e = dA / w; soft = gaussian_filter(lv, 7)
    floor = soft + 1.15 + .007 * np.minimum(dR, 500) + 24 * np.maximum(e - .5, 0) ** 2.4 / .5 ** 2.4 * .35 + .45 * nz(160, 21, 3) * ss(15, 60, dR)
    ch = (lgA > 17.6) & (e < 1.) & (e > .84); lab, m = label(binary_dilation(ch, iterations=2)); fans = []
    for q in range(1, m + 1):
        c = np.argwhere((lab == q) & ch)
        if len(c): i, j = c[np.argmax(e[c[:, 0], c[:, 1]])]; fans.append((XX[i, j], ZZ[i, j], raw[i, j], lgA[c[:, 0], c[:, 1]].max()))
    h = np.where(e < 1.6, smax(np.where(e < 1.32, smin(raw, floor + 1.5 + 150 * np.maximum(e - .42, 0) ** 2.3 / .9 ** 2.3, 10), raw), floor, 7), raw)
    for x, z, y, big in fans:
        d = np.hypot(XX - x, ZZ - z); s = np.interp(big, [17.5, 20, 23], [.10, .062, .042]); apex = min(max(y, at(floor, x, z) + 2) + 1.5, at(floor, x, z) + np.interp(big, [17.5, 20, 23], [17, 30, 27]))
        cone = apex - s * d * (1 + .1 * nz(180, 23, 2)) + 6 * (d / 400) ** 2; h = np.where((d < 640) & (e < 1.25), smax(h, np.where(dR > 26, cone, -1e3), 5), h)
    h = np.where(dR < 80, smin(h, lv + 1.0 + .012 * dR + np.maximum(dR - 26, 0) * .35, 1.5), h)
    lakes = {}
    for nm, l in LAKES.items(): h, lakes[nm] = carve(h, l)
    m = reservoir(h); lakes['dam'] = np.where(m, -distance_transform_edt(m) * C, distance_transform_edt(~m) * C)
    return h.astype(np.float32), riv, dR, lv, lakes

THR = 18.7
def creeks(h, riv, dR, lv, lakes):
    wet = np.zeros(h.shape, bool)
    for s in lakes.values(): wet |= s < 0
    fix = np.zeros(h.shape, bool); fix[0] = fix[-1] = fix[:, 0] = fix[:, -1] = True; fix |= dR < 9; g = np.where(dR < 9, lv, h).astype(np.float32)
    L = {**{k: v['level'] for k, v in LAKES.items()}, 'dam': DAM['level']}
    for k, s in lakes.items(): g = np.where(s < 0, L[k] - .02, g).astype(np.float32)
    x0, z0 = grid(N, H8); wob = (.9 * nz(90, 61, 2) * ss(.12, .03, np.hypot(*np.gradient(gaussian_filter(h, 2), C)))).astype(np.float32); g = np.where(wet | fix, g, g + wob).astype(np.float32)
    f = flood(g, fix, .003).astype(np.float32); rcv, rd = receivers(f, fix, x0.astype(np.float32), z0.astype(np.float32)); st = order(rcv); A = area(rcv, st, C); lA = np.log2(A); W = wet.ravel(); F = fix.ravel(); big = lA > THR
    don = {}
    for k in np.flatnonzero(big):
        r = rcv[k]
        if r != k and not F[k]: don.setdefault(r, []).append(k)
    out, heads = [], []
    ends = [k for k in np.flatnonzero(big) if rcv[k] != k and (F[rcv[k]] or not big[rcv[k]]) and not F[k]]
    queue = [(k, rcv[k], None) for k in ends]
    while queue:
        k, stop, par = queue.pop(0); path = [stop, k]
        while True:
            up = sorted(don.get(path[-1], []), key=lambda q: -A[q])
            if not up: break
            for q in up[1:]: queue.append((q, path[-1], len(out)))
            path.append(up[0])
        path = path[::-1]; out.append(dict(path=np.array(path), parent=par, a=A[path[:-1]].tolist() + [A[path[-2]]] if len(path) > 1 else []))
    return out, A.reshape(h.shape), f, wet

def smooth_line(p, it, k=.5):
    p = p.copy()
    for _ in range(it): p[1:-1] += k * ((p[:-2] + p[2:]) / 2 - p[1:-1])
    return p
def resline(p, step):
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(p[:, :2], axis=0).T))]; n = max(1, int(round(d[-1] / step))); u = np.linspace(0, d[-1], n + 1); return np.column_stack([np.interp(u, d, p[:, c]) for c in range(p.shape[1])])

def lines(cr, h, wet, riv, lv, dR, lakes):
    L = {**{k: v['level'] for k, v in LAKES.items()}, 'dam': DAM['level']}; res = []; W = wet.ravel(); names = list(lakes); own = np.full(h.size, -1)
    for i, k in enumerate(names): own[(lakes[k] < 0).ravel()] = i
    r = np.random.default_rng(77)
    for c in cr:
        p = c['path']; a = np.array(c['a']); runs, cur = [], []
        for q, k in enumerate(p):
            if W[k]:
                if cur: cur.append(q); runs.append(cur)
                cur = []
            else:
                if not cur and q and W[p[q - 1]]: cur = [q - 1]
                cur.append(q)
        if cur: runs.append(cur)
        for run in runs:
            if len(run) < 7: continue
            k = p[run]; xy = np.column_stack([XX.ravel()[k], ZZ.ravel()[k], np.log2(a[run])]); xy[1:-1, :2] += r.normal(0, 1.8, (len(k) - 2, 2)); xy = resline(smooth_line(resline(smooth_line(xy, 5), 4.), 14), 2.)
            w = np.clip(1.0 * (2 ** xy[:, 2] / 1e6) ** .42 * 1.25, .7, 4.5); t = np.gradient(xy[:, :2], axis=0); t /= np.hypot(*t.T)[:, None] + 1e-9
            g = np.min([at(h, xy[:, 0] - t[:, 1] * o * (w + 3), xy[:, 1] + t[:, 0] * o * (w + 3), order=3) for o in np.linspace(-1, 1, 7)], axis=0); g = gaussian_filter(g, 4, mode='nearest')
            y = np.minimum.accumulate(g - .5) - .001 * np.arange(len(g)); a0, a1 = own[k[0]], own[k[-1]]; end = L[names[a1]] if a1 >= 0 else None
            if end is None and dR.ravel()[k[-1]] < 12: end = float(riv[np.argmin(np.hypot(riv[:, 0] - xy[-1, 0], riv[:, 1] - xy[-1, 1])), 2])
            res.append(dict(x=xy[:, 0], z=xy[:, 1], y=y, w=w, end=end, start=L[names[a0]] if a0 >= 0 else None, key=k, parent=c['parent'], into=names[a1] if a1 >= 0 else None, out=names[a0] if a0 >= 0 else None))
    for s in res:
        if s['end'] is None:
            best = None
            for o in res:
                if o is s: continue
                d = np.hypot(o['x'] - s['x'][-1], o['z'] - s['z'][-1]); i = int(np.argmin(d))
                if d[i] < 14 and 0 < i < len(d) - 1 and (best is None or d[i] < best[0]): best = (d[i], o, i)
            if best: s['join'] = best[1:]
    for _ in range(3):
        for s in res:
            e = s['end']
            if 'join' in s: o, i = s['join']; e = float(o['y'][i]); s['x'][-1], s['z'][-1] = o['x'][i], o['z'][i]
            y = s['y']
            if s['start'] is not None: y = np.minimum(y, s['start'] - .001 * np.arange(len(y))); n = min(20, len(y)); y[:n] = np.minimum(s['start'] - .001 * np.arange(n), np.maximum(y[:n], s['start'] - .02 * np.arange(n)))
            if e is not None: y = np.maximum(y, e + .0015 * np.arange(len(y))[::-1]); n = min(24, len(y)); u = np.linspace(0, 1, n); y[-n:] = np.minimum(y[-n:], e + (y[-n] - e) * (1 - u ** 1.5) + .001); y[-1] = e
            s['y'] = np.minimum.accumulate(y)
    return res

def widen(h, st, wet):
    q = np.vstack([np.column_stack([s['x'], s['z'], s['y'], s['w']]) for s in st if s['w'].max() > 1.1]); d, k = cKDTree(q[:, :2]).query(np.stack([XX.ravel(), ZZ.ravel()], 1), distance_upper_bound=260, workers=-1); ok = np.isfinite(d); k = np.where(ok, k, 0); d = np.where(ok, d, 1e4).reshape(h.shape)
    L, w = q[k, 2].reshape(h.shape), gaussian_filter(q[k, 3].reshape(h.shape), 3); wf = np.clip((9 + 7.2 * w) * (1 + .28 * nz(210, 91, 2)) * ss(.95, 1.5, w), 3, 46); e = np.maximum(d - wf, 0)
    top = gaussian_filter(L, 1.5) + .9 + .03 * d + .5 * e + .012 * np.minimum(e, 60) ** 2 + .9 * np.maximum(e - 25, 0)
    return np.where(wet | (d > 250), h, smin(h, top, 3)).astype(np.float32)

if __name__ == '__main__':
    h, riv, dR, lv, lakes = land(); cr, A, f, wet = creeks(h, riv, dR, lv, lakes); st = lines(cr, h, wet, riv, lv, dR, lakes); h = widen(h, st, wet); f = np.maximum(f, h) if False else flood(np.where(dR < 9, lv, h).astype(np.float32), (dR < 9) | wet | (np.abs(XX) > H8 - 1) | (np.abs(ZZ) > H8 - 1), .003)
    import pickle; pickle.dump(dict(h=h, riv=riv, dR=dR, lv=lv, lakes=lakes, creeks=[{k: v for k, v in s.items() if k not in ('join', 'key')} for s in st], A=A, f=f, wet=wet), open(f'{OUT}/s2.pkl', 'wb'))
    print('creeks', len(st), 'km', sum(len(s['x']) for s in st) * 2 / 1000, 'pits', ((f - h) > 1.5).mean(), 'reservoir m2', (lakes['dam'] < 0).sum() * 64)
    def extra(ax):
        for s in st: ax.plot(s['x'], s['z'], color='#1560c8', lw=float(s['w'].mean()) * .7)
        ax.plot(riv[:, 0], riv[:, 1], color='#1d9ad6', lw=2.4); i, j = np.nonzero(((f - h) > 1.5) & ~wet); ax.scatter(XX[i, j], ZZ[i, j], s=2, c='m', lw=0)
    plot(h, f'{OUT}/s2.png', extra=extra, water=wet); plot(h, f'{OUT}/s2t.png', extra=extra, water=wet, box=[-1100, 1100, -1000, 900], step=100)
