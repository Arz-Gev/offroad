import numpy as np, pickle, json, heapq, sys
from numba import njit
from shape2 import *

CLASS = {
    'main': dict(half=3.95, grade=.085, sig=26, turn=.50, slope=1.3), 'side': dict(half=3.3, grade=.105, sig=18, turn=.80, slope=1.0), 'street': dict(half=3.3, grade=.12, sig=14, turn=.97, slope=1.),
    'lane': dict(half=2.6, grade=.13, sig=12, turn=.97, slope=.8), 'gravel': dict(half=2.5, grade=.135, sig=11, turn=.97, slope=.8), 'track': dict(half=1.3, grade=.19, sig=7, turn=.97, slope=.5),
}
RANK = ['main', 'side', 'street', 'lane', 'gravel', 'track']
NODES = {
    'W': (-3690, 30), 'E': (3690, 335), 'N': (1640, -3690),
    'Lw': (-3400, 30), 'Tu': (-1640, -20), 'T0': (-430, -215), 'T1': (-150, -165), 'T2': (60, -84), 'T3': (252, -42), 'T6': (338, -38), 'T4': (530, -24), 'E1': (1540, 40), 'E2': (2330, 90), 'E3': (3060, 205),
    'N1': (-2, -236), 'N2': (1090, -1915), 'N3': (1560, -2680), 'N4': (1730, -3020), 'T5': (640, -62),
    'U1': (128, -186), 'U2': (285, -134), 'U3': (415, -116), 'R1': (-60, 30), 'R2': (72, 52), 'R3': (230, 66), 'R4': (385, 60), 'K1': (-52, -122),
    'S0': (64, 336), 'S1': (-330, 400), 'S2': (-1240, 560), 'S3': (-2060, 800), 'S4': (-2790, 830), 'S5': (-3440, 520), 'S6': (300, 372), 'S7': (880, 400), 'S8': (1480, 440), 'Sa': (70, 440), 'Sb': (255, 452),
    'D1': (1268, 1492), 'D2': (1144, 1620), 'D3': (1010, 2380), 'D4': (640, 2830), 'S9': (1190, 415),
    'V1': (-1905, -1540), 'V2': (-2010, -2230), 'V3': (-1690, -2830), 'V4': (-3080, -1330), 'V5': (-3290, -1050),
    'P2': (-90, -2010),
    'H1': (-2050, 1520), 'H2': (-1560, 2620), 'H3': (-3010, 2010), 'M1': (-1385, 1520),
    'G0': (2560, 560), 'G1': (2590, 1180), 'G2': (3080, 2010), 'G3': (3200, 2660), 'O1': (2560, -640), 'O2': (2640, -1680),
    'C1': (-330, -690), 'Q1': (1240, -330), 'B1': (-880, -250), 'F1': (1880, 640),
}
EDGES = [
    ('Valley road', 'main', ['W', 'Lw', 'Tu', 'B1', 'T0', 'T1'], 'r'), ('Main street', 'main', ['T1', 'K1', 'T2', 'T3', 'T6', 'T4'], 'l'), ('Valley road', 'main', ['T4', 'E1', 'E2', 'E3', 'E'], 'r'),
    ('Brenn road', 'main', ['T4', 'T5'], 'l'), ('Brenn road', 'main', ['T5', 'N2', 'N3', 'N4', 'N'], 'r'),
    ('Bridge street', 'side', ['T2', 'R2', 'S0'], 'l'), ('Lake road', 'side', ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'Lw'], 'r'), ('Mill road', 'side', ['S0', 'S6', 'S7', 'S9', 'S8', 'E1'], 'r'),
    ('Upper street', 'street', ['T1', 'N1', 'U1', 'U2', 'U3', 'T4'], 'l'), ('River street', 'street', ['K1', 'R1', 'R2', 'R3', 'R4', 'T4'], 'l'), ('Church street', 'street', ['T2', 'N1'], 'l'), ('School street', 'street', ['U1', 'T3', 'R3'], 'l'), ('Garden street', 'street', ['U3', 'T6', 'R4'], 'l'),
    ('South street', 'street', ['S0', 'Sa', 'Sb', 'S6'], 'l'),
    ('Dam road', 'side', ['S9', 'D1'], 'r'), ('Dam crest', 'side', ['D1', 'D2'], 'l'), ('Tur road', 'side', ['Tu', 'V1'], 'r'), ('Orsa pass', 'side', ['V1', 'P2', 'N2'], 'r'),
    ('Tur road', 'gravel', ['V1', 'V2', 'V3'], 'r'), ('Forest road', 'gravel', ['V2', 'V4', 'Lw'], 'r'), ('Sorn road', 'gravel', ['S3', 'H1', 'H2'], 'r'), ('Farm lane', 'lane', ['S8', 'F1', 'G0'], 'r'), ('Gran road', 'gravel', ['G0', 'G1', 'G2', 'G3'], 'r'), ('Orel road', 'gravel', ['E2', 'O1', 'O2'], 'r'),
    ('Quarry road', 'gravel', ['E1', 'Q1'], 'r'), ('Castle lane', 'lane', ['T0', 'C1'], 'r'),
    ('Glacier track', 'track', ['D2', 'D3', 'D4'], 'r'), ('High track', 'track', ['H2', 'H3', 'S4'], 'r'), ('Mast track', 'track', ['S2', 'M1'], 'r'), ('Orel track', 'track', ['O2', 'N4'], 'r'), ('Ridge track', 'track', ['V3', 'P2'], 'r'),
]

MV = [(1, 0), (2, 1), (1, 1), (1, 2), (0, 1), (-1, 2), (-1, 1), (-2, 1), (-1, 0), (-2, -1), (-1, -1), (-1, -2), (0, -1), (1, -2), (1, -1), (2, -1)]
MA = np.array([np.arctan2(b, a) for a, b in MV]); MVA = np.array(MV)

@njit(cache=True)
def astar(h, cost, si, sj, ti, tj, sdir, tdir, i0, j0, i1, j1, C, gmax, wslope, maxturn, MV, MA, kg, kturn, R, ea):
    W, H = i1 - i0, j1 - j0; NS = W * H * 17; g = np.full(NS, np.float32(1e18), np.float32); fr = np.full(NS, -1, np.int32); done = np.zeros(NS, np.uint8)
    s0 = ((si - i0) * H + sj - j0) * 17 + sdir; g[s0] = 0; heap = [(0., s0)]; end = -1
    while heap:
        f, s = heapq.heappop(heap)
        if done[s]: continue
        done[s] = 1; c = s // 17; m0 = s - c * 17; i, j = c // H + i0, c % H + j0
        if (i - ti) ** 2 + (j - tj) ** 2 <= R * R: end = s; break
        for m in range(16):
            t = 0.
            if m0 < 16:
                t = abs(MA[m] - MA[m0]); t = min(t, 2 * np.pi - t)
                if t > maxturn: continue
            a, b = i + MV[m, 0], j + MV[m, 1]
            if a < i0 + 1 or b < j0 + 1 or a >= i1 - 1 or b >= j1 - 1: continue
            k = cost[a, b]
            if k > 1e6: continue
            if a == ti and b == tj and tdir < 16:
                q = abs(MA[m] - MA[tdir]); q = min(q, 2 * np.pi - q)
                if q > maxturn: continue
            v = ((a - i0) * H + b - j0) * 17 + m
            if done[v]: continue
            d = np.sqrt(MV[m, 0] ** 2 + MV[m, 1] ** 2) * C; gr = abs(h[a, b] - h[i, j]) / d
            gx, gz = (h[a + 1, b] - h[a - 1, b]) / (2 * C), (h[a, b + 1] - h[a, b - 1]) / (2 * C); ux, uz = MV[m, 0] * C / d, MV[m, 1] * C / d; cs = abs(gx * -uz + gz * ux)
            w = d * (1 + kg * (gr / gmax) ** 2 + wslope * cs ** 2 + k + (40 * (gr / gmax - 1) + 4 if gr > gmax else 0.)) + kturn * t * t
            if R > 0 and (a - ti) ** 2 + (b - tj) ** 2 <= R * R:
                q = abs(MA[m] - ea) % (2 * np.pi); q = min(q, 2 * np.pi - q); w += 90 * q * q + 3 * np.sqrt((a - ti) ** 2 + (b - tj) ** 2)
            n = g[s] + w
            if n < g[v]:
                g[v] = n; fr[v] = s; heapq.heappush(heap, (np.float64(n + max(0., np.sqrt((a - ti) ** 2 + (b - tj) ** 2) - R) * C), v))
    out = [np.int64(0)]; out.pop()
    while end >= 0: c = end // 17; out.append(np.int64((c // H + i0) * 100000 + c % H + j0)); end = fr[end]
    return out

R0 = 1
OTHER_SIDE = {('Tur road', 'gravel', 'V1'), ('Ridge track', 'track', 'P2')}

def near_dir(v):
    a = np.arctan2(v[1], v[0]); return int(np.argmin(np.abs((MA - a + np.pi) % (2 * np.pi) - np.pi)))

def fair(p, rmin, it=60, keep=1):
    wide = 2 if rmin < 20 else 5
    p = resline(p, 4.); q = p.copy(); n = len(q)
    for _ in range(it):
        d = (q[:-2] + q[2:]) / 2 - q[1:-1]; q[1:-1] += .5 * d; q[1:-1] += .06 * (p[1:-1] - q[1:-1]); q[:keep] = p[:keep]; q[n - keep:] = p[n - keep:]
    for _ in range(900):
        a, b = q[1:-1] - q[:-2], q[2:] - q[1:-1]; k = np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]) / 64 * 1.0; bad = k > 1 / rmin
        if not bad.any(): break
        w = gaussian_filter(bad.astype(float), wide)[:, None]; w = np.minimum(1, w * 2.5); q[1:-1] += .5 * w * ((q[:-2] + q[2:]) / 2 - q[1:-1]); q[:keep] = p[:keep]; q[n - keep:] = p[n - keep:]
    return q

def main():
    S = pickle.load(open(f'{OUT}/s2.pkl', 'rb')); h = S['h']; h = np.where(S['wet'], h, np.maximum(h, S['f'] - .35)).astype(np.float32); S['h'] = h
    hr = gaussian_filter(h, .9); dw = distance_transform_edt(~S['wet']) * C; base = np.where(S['wet'], 1e9, 0) + 6 * ss(26, 9, dw) + 7 * (S['dR'] < 18) + 1.2 * ss(46, 20, S['dR'])
    cp = np.vstack([np.column_stack([s['x'], s['z'], s['w']]) for s in S['creeks']]); d, k = cKDTree(cp[:, :2]).query(np.stack([XX.ravel(), ZZ.ravel()], 1), distance_upper_bound=60, workers=-1); d = (np.where(np.isfinite(d), d, 99) - cp[np.where(np.isfinite(d), k, 0), 2]).reshape(h.shape); base = base + 4.5 * ss(15, 9, d) + 1.6 * ss(26, 14, d)
    town = ss(60, 0, np.maximum(np.maximum(-330 - XX, XX - 640), np.maximum(-330 - ZZ, ZZ - 120))) * 3; base += town
    dam = np.hypot(XX - DAM['c'][0], ZZ - DAM['c'][1]) < 95; base[dam] = np.minimum(base[dam], 0); hr = np.where(dam & (hr < DAM['crest']), DAM['crest'], hr)
    base = base.astype(np.float32); hr = hr.astype(np.float32); done, used = [], np.zeros(h.shape, np.float32)
    tang = {}; laid = []
    def shut(cost, own, ends):
        for q in laid + own:
            m = np.ones(len(q), bool)
            for e in ends: m &= np.hypot(*(q - e).T) > 46
            if m.any():
                i, j = [np.round(v).astype(int) for v in ij(q[m][:, 0], q[m][:, 1])]
                for a in range(-R0, R0 + 1):
                    for b in range(-R0, R0 + 1):
                        if a * a + b * b <= R0 * R0 + 1: cost[np.clip(i + a, 0, N - 1), np.clip(j + b, 0, N - 1)] = 1e7
        return cost
    for name, cls, nodes, how in EDGES:
        K = CLASS[cls]
        if how == 'l':
            p = np.array([NODES[n] for n in nodes], float); q = []
            for a, b in zip(p[:-1], p[1:]): m = max(2, int(np.hypot(*(b - a)) / 4)); q += [a + (b - a) * t for t in np.arange(m) / m]
            pts = fair(np.array(q + [p[-1]]), 30, it=40)
        else:
            legs = []; head = 16
            for k, (a, b) in enumerate(zip(nodes[:-1], nodes[1:])):
                A, B = np.array(NODES[a], float), np.array(NODES[b], float); pre, post = [], []; A0, B0 = A, B; sd, td = 16, 16
                for nm, pt, oth, first in ((a, A, B, True), (b, B, A, False)):
                    if (first and k > 0) or (not first and k < len(nodes) - 2) or nm not in tang: continue
                    t = tang[nm][0]
                    if tang[nm][1] == 'through':
                        nrm = np.array([-t[1], t[0]]); nrm *= (np.sign(nrm @ (oth - pt)) or 1) * (-1 if (name, cls, nm) in OTHER_SIDE else 1)
                    else: nrm = -t if tang[nm][1] == 'end' else t
                    st = 20 if cls != 'main' else 28; e = pt + nrm * st
                    if first: A0 = e; pre = [pt + nrm * q for q in np.arange(0, st, 4)]; sd = near_dir(nrm)
                    else: B0 = e; post = [pt + nrm * q for q in np.arange(0, st, 4)][::-1]; td = near_dir(-nrm)
                if k > 0: sd = head; A0 = legs[-1][-1]
                via = k < len(nodes) - 2; ea = 0.
                if via: u, v = B - A, np.array(NODES[nodes[k + 2]], float) - B; u, v = u / np.hypot(*u), v / np.hypot(*v); m_ = u + v if np.hypot(*(u + v)) > .3 else np.array([-u[1], u[0]]); ea = float(np.arctan2(m_[1], m_[0]))
                (si, sj), (ti, tj) = [[int(round(v)) for v in ij(*q)] for q in (A0, B0)]; M = 95 if cls in ('side', 'gravel', 'track', 'main') else 45
                box = max(1, min(si, ti) - M), max(1, min(sj, tj) - M), min(N - 1, max(si, ti) + M), min(N - 1, max(sj, tj) + M); cost = shut(base + used, [resline(np.array(q, float), 4.) for q in legs], [np.array(NODES[a], float), np.array(NODES[b], float), A0, B0]); cost[si, sj] = 0; cost[ti, tj] = 0
                r = astar(hr, cost.astype(np.float32), si, sj, ti, tj, sd, td, *box, C, K['grade'] * .86, K['slope'] * 3, K['turn'], MVA, MA, 1.1, 14., 6. if via else 0., ea)
                if len(r) < 2: print('NO WAY', name, a, b); legs.append(np.array([A0, (A0 + B0) / 2, B0])); continue
                c = np.array(r)[::-1]; q = np.column_stack([c // 100000, c % 100000]) * C - H8; head = near_dir(q[-1] - q[-2]); q = q.astype(float)
                if pre: q = np.vstack([pre, [A0], q[1:]])
                if post: q = np.vstack([q[:-1], [B0], post])
                legs.append(q if not legs else q[1:])
            pts = np.vstack(legs); pts[0], pts[-1] = NODES[nodes[0]], NODES[nodes[-1]]; pts = fair(pts, dict(main=34, side=13, lane=12, gravel=11, track=8.5)[cls], keep=2 if nodes[0] in tang or nodes[-1] in tang else 1)
        for q, nm in enumerate(nodes):
            i = 0 if q == 0 else len(pts) - 1 if q == len(nodes) - 1 else int(np.argmin(np.hypot(pts[:, 0] - NODES[nm][0], pts[:, 1] - NODES[nm][1])))
            if nm not in tang and 0 < i < len(pts) - 1: NODES[nm] = tuple(pts[i])
            a, b = pts[max(0, i - 2)], pts[min(len(pts) - 1, i + 2)]; t = (b - a) / np.hypot(*(b - a))
            if nm not in tang: tang[nm] = (t, 'through' if 0 < i < len(pts) - 1 else 'end' if i == 0 else 'start')
            elif tang[nm][1] != 'through': tang[nm] = (tang[nm][0], 'through')
        d = cKDTree(pts).query(np.stack([XX.ravel(), ZZ.ravel()], 1), distance_upper_bound=60, workers=-1)[0].reshape(h.shape); used = np.maximum(used, 5 * ss(34, 14, d)).astype(np.float32)
        laid.append(resline(np.array(pts, float), 4.)); done.append(dict(name=name, cls=cls, nodes=nodes, pts=pts)); L = np.hypot(*np.diff(pts, axis=0).T).sum(); z = at(hr, pts[:, 0], pts[:, 1]); 0 and print(f'{name:14s} {cls:7s} {L:6.0f} m  {z.min():.0f}..{z.max():.0f}', flush=True)
    pickle.dump(dict(roads=done, nodes={k: tuple(map(float, v)) for k, v in NODES.items()}, S=S), open(f'{OUT}/r1.pkl', 'wb'))
    COL = dict(main='#ff3020', side='#ff9020', street='#ffd040', lane='#ffe890', gravel='#ffffff', track='#e0c0a0')
    def extra(ax):
        for s in S['creeks']: ax.plot(s['x'], s['z'], color='#1560c8', lw=float(s['w'].mean()) * .6)
        ax.plot(S['riv'][:, 0], S['riv'][:, 1], color='#1d9ad6', lw=2.4)
        for r in done: ax.plot(r['pts'][:, 0], r['pts'][:, 1], color=COL[r['cls']], lw=2.2 if r['cls'] == 'main' else 1.5)
        for k, v in NODES.items(): ax.text(v[0], v[1], k, fontsize=6, color='k')
    print('total km', sum(np.hypot(*np.diff(r['pts'], axis=0).T).sum() for r in done) / 1000)
    plot(h, f'{OUT}/r1.png', extra=extra, water=S['wet']); plot(h, f'{OUT}/r1t.png', extra=extra, water=S['wet'], box=[-1100, 1100, -1000, 900], step=100)

if __name__ == '__main__': main()
