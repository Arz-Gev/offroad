from roads import *
from scipy.linalg import solveh_banded

GAP = 2.0
def wriver(riv):
    L = np.r_[0, np.cumsum(np.hypot(*np.diff(riv[:, :2], axis=0).T))]; r = np.random.default_rng(3); n = gaussian_filter(r.standard_normal(len(riv)), 18); n /= n.std(); return np.clip(10.8 + 1.5 * n, 8.5, 14.5)

def lipschitz(t, g, d):
    U, L = t.copy(), t.copy(); s = g * d
    for i in range(1, len(t)): U[i] = min(U[i], U[i - 1] + s); L[i] = max(L[i], L[i - 1] - s)
    for i in range(len(t) - 2, -1, -1): U[i] = min(U[i], U[i + 1] + s); L[i] = max(L[i], L[i + 1] - s)
    return (U + L) / 2

def spline_fit(t, w, lam):
    n = len(t); ab = np.zeros((3, n)); d = np.zeros((n - 2, 3)); d[:] = (1, -2, 1)
    ab[2] = w; ab[2, :-2] += lam; ab[2, 1:-1] += 4 * lam; ab[2, 2:] += lam; ab[1, 1:-1] += -2 * lam; ab[1, 2:] += -2 * lam; ab[0, 2:] += lam
    return solveh_banded(ab, w * t)

def profile_of(t, lb, ub, pins, g, d, sig):
    lam = (sig / d) ** 4 * .25; w = np.ones(len(t)); y = t.copy(); s = np.arange(len(t)) * d
    for it in range(14):
        for i, v in pins: y = np.clip(y, v - g * np.abs(s - s[i]), v + g * np.abs(s - s[i]))
        y = np.minimum(np.maximum(y, lb), np.maximum(ub, lb)); y = lipschitz(y, g, d); w[:] = 1; w[(y < lb + .02) & (lb > -1e3)] = 30; w[(y > ub - .02) & (ub < 1e4)] = 30
        for i, v in pins: w[max(0, i - 2):i + 3] = 300; y[max(0, i - 2):i + 3] = v
        y = spline_fit(y, w, lam)
    for i, v in pins: y += (v - y[i]) * np.exp(-((s - s[i]) / 18.) ** 2)
    return y

def runs(m):
    e = np.flatnonzero(np.diff(np.r_[0, m.astype(int), 0])); return list(zip(e[::2], e[1::2] - 1))

def main():
    R = pickle.load(open(f'{OUT}/r1.pkl', 'rb')); S = R['S']; h = S['h'].copy(); riv = S['riv']; wr = wriver(riv)
    W = [np.column_stack([riv[:, 0], riv[:, 1], riv[:, 2], wr, np.ones(len(riv))])] + [np.column_stack([s['x'], s['z'], s['y'], s['w'], np.zeros(len(s['x']))]) for s in S['creeks']]; W = np.vstack(W); WT = cKDTree(W[:, :2])
    nodes = R['nodes']; use = {}
    for i, r in enumerate(R['roads']):
        r['i'] = i; r['p'] = resline(np.array(r['pts']), GAP); r['K'] = CLASS[r['cls']]; r['at'] = {}
        for q, nm in enumerate(r['nodes']):
            k = 0 if q == 0 else len(r['p']) - 1 if q == len(r['nodes']) - 1 else int(np.argmin(np.hypot(*(r['p'] - nodes[nm]).T))); r['at'][nm] = k; use.setdefault(nm, []).append((i, k))
    ynode = {}; order_ = sorted(R['roads'], key=lambda r: (RANK.index(r['cls']), r['i'])); segs = []
    for r in order_:
        p, K, n = r['p'], r['K'], len(r['p']); t = at(h, p[:, 0], p[:, 1], 3); d, k = WT.query(p); w, lv, big = W[k, 3], W[k, 2], W[k, 4] > 0; lb, ub = np.full(n, -1e4), np.full(n, 1e5); br = []
        over = d < np.where(big, w + 2.5, w + 1.2)
        for a, b in runs(over):
            c = a + int(np.argmin(d[a:b + 1] - w[a:b + 1])); L = lv[np.clip(np.arange(n), a, b)]
            if (b - a) * GAP > 6 * (w[c] + 3) and not big[c]: print('  along water', r['name'], [int(v) for v in p[c]], (b - a) * GAP, 'm')
            if r['cls'] == 'track' and not big[c]:
                x = np.arange(n); e = np.maximum(np.maximum(a - x, x - b), 0) * GAP; ub = np.where(e < 40, np.minimum(ub, L - .12 + .13 * e + .002 * e * e), ub); r.setdefault('fords', []).append((a * GAP, b * GAP)); continue
            x = np.arange(n); e = np.maximum(np.maximum(a - x, x - b), 0) * GAP; lb = np.where(e < 40, np.maximum(lb, L + (3.3 if big[c] else 1.15 + .25 * w[c]) - .06 * e - .004 * e * e), lb); pad = 3 if big[c] else 1; br.append([max(0, a - pad), min(n - 1, b + pad), 'river' if big[c] else 'creek'])
        if r['name'] == 'Dam crest': t[:] = DAM['crest']; br = [[1, n - 2, 'dam']]
        wet = at(np.where(S['wet'], 1., 0.), p[:, 0], p[:, 1]) > .3
        for a, b in runs(wet):
            if r['name'] != 'Dam crest': print('  in a lake', r['name'], [int(v) for v in p[(a + b) // 2]], (b - a) * GAP)
        pins = [(k, ynode[nm]) for nm, k in r['at'].items() if nm in ynode]
        if r['name'] == 'Dam crest': pins = [(0, DAM['crest']), (n - 1, DAM['crest'])]
        if r['name'] in ('Dam road', 'Glacier track'): pins += [(k, DAM['crest']) for nm, k in r['at'].items() if nm in ('D1', 'D2') and nm not in ynode]
        y = profile_of(t, lb, ub, pins, K['grade'], GAP, K['sig']); g = np.abs(np.gradient(y, GAP))
        for nm, k in r['at'].items():
            if len(use[nm]) > 1 or nm in ('W', 'E', 'N'): ynode.setdefault(nm, float(y[k]))
        if r['cls'] in ('main', 'side'):
            for a, b in runs(y - t > 4.2):
                if (b - a) * GAP > 14 and r['name'] != 'Dam crest':
                    while a > 1 and y[a] - t[a] > 2.2: a -= 1
                    while b < n - 2 and y[b] - t[b] > 2.2: b += 1
                    br.append([a, b, 'viaduct'])
        br.sort(); m = []
        for b in br:
            if m and b[0] <= m[-1][1] + 5: m[-1][1] = max(m[-1][1], b[1]); m[-1][2] = min(m[-1][2], b[2], key=['dam', 'viaduct', 'river', 'creek'].index)
            else: m.append(list(b))
        r['y'], r['br'] = y, m; cut_ = t - y; print(f"{r['name']:14s} {r['cls']:7s} {n * GAP:6.0f} m y {y.min():.0f}..{y.max():.0f} grade95 {np.percentile(g, 95) * 100:.1f} max {g.max() * 100:.1f} cut {cut_.max():.1f} fill {-cut_.min():.1f} bridges {[(int((b[1] - b[0]) * GAP), b[2]) for b in m]}")
    pickle.dump(dict(R=R, ynode=ynode, use=use, wr=wr, W=W), open(f'{OUT}/r2.pkl', 'wb'))

if __name__ == '__main__': main()
