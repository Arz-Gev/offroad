from finish import *
from export import ints
DEST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'region')
TYPES = ['row', 'house', 'chalet', 'cottage', 'block', 'barn', 'shed', 'church', 'hall', 'fuel', 'tower', 'chapel', 'mill', 'hut', 'silo', 'hotel', 'school', 'keep', 'mast', 'store']
HAM = {
    'tur': (-1905, -1580, 210, 'chalet'), 'towers': (-1690, -2830, 150, 'tower'), 'brenn': (1560, -2790, 240, 'chalet'), 'south': (-1224, 600, 170, 'farm'), 'lake': (-2790, 830, 170, 'cottage'), 'mill': (1880, 640, 190, 'farm'),
    'gran': (2560, 590, 160, 'farm'), 'sorn': (-1560, 2620, 150, 'cottage'), 'west': (-3400, 60, 150, 'farm'), 'alp': (3180, 2620, 130, 'chalet'), 'orel': (2430, 100, 150, 'farm'), 'brennmid': (900, -1660, 120, 'cottage'),
}
CHIMES = dict(row=(10, 12, 3), house=(10.5, 9, 2), chalet=(11, 10, 2), cottage=(9, 7.5, 1), block=(26, 12, 4), barn=(18, 10, 1), shed=(6, 4.5, 1))

class Town:
    def __init__(s):
        s.h = np.load(f'{OUT}/final.npy'); net = json.load(open(f'{DEST}/roads.json')); s.roads = {}; s.B = []; s.walks = {}; s.r = np.random.default_rng(11); s.lamps = []; s.areas = []; s.fences = []; s.spots = []; s.nodes = {n['id']: n for n in net['nodes']}; s.square = None
        for r in net['roads']:
            q = np.cumsum(np.array(r['d']).reshape(-1, 3), 0) / 100; r['p'] = q[:, [0, 2]]; r['y'] = q[:, 1]; r['s'] = np.linspace(0, r['len'], len(q)); r['half'] = CLASS[r['class']]['half']; s.roads[r['id']] = r
        P = np.vstack([np.column_stack([r['p'], np.full(len(r['p']), r['half']), np.full(len(r['p']), i)]) for i, r in enumerate(s.roads.values())]); s.P = P; s.T = cKDTree(P[:, :2])
        w = json.load(open(f'{DEST}/water.json')); W = [np.cumsum(np.array(l['d']).reshape(-1, 4), 0)[:, [0, 2, 3]] / 100 for l in w['lines']]; s.W = np.vstack(W); s.WT = cKDTree(s.W[:, :2]); cov = zlib_open(f'{DEST}/cover.bin'); s.lake = cov[3]
    def ground(s, x, z): return at(s.h, np.atleast_1d(np.float64(x)), np.atleast_1d(np.float64(z)))
    def at(s, r, u):
        k = np.clip(u / r['len'] * (len(r['p']) - 1), 0, len(r['p']) - 1.001); i = int(k); t = r['p'][min(i + 2, len(r['p']) - 1)] - r['p'][max(i - 1, 0)]; t = t / np.hypot(*t); f = k - i
        return r['p'][i] * (1 - f) + r['p'][i + 1] * f, t, r['y'][i] * (1 - f) + r['y'][i + 1] * f
    def box(s, x, z, yaw, w, d, g=0.):
        c, q = np.cos(yaw), np.sin(yaw); X = np.array([[-1, -1], [1, -1], [1, 1], [-1, 1]]) * [w / 2 + g, d / 2 + g]; return np.column_stack([x + X[:, 0] * c + X[:, 1] * q, z - X[:, 0] * q + X[:, 1] * c])
    def free(s, x, z, yaw, w, d, gap=1.5, road=1.6, drop=3.2, own=-1):
        b = s.box(x, z, yaw, w, d); e = np.vstack([b, (b + np.roll(b, 1, 0)) / 2, [[x, z]]]); D, k = s.T.query(e, k=12)
        if (D - s.P[k, 2] < road).any(): return None
        D, k = s.WT.query(e)
        if (D < s.W[k, 2] + 5).any(): return None
        i = np.clip(np.round((e + 4608) / 16).astype(int), 0, 576)
        if s.lake[i[:, 0], i[:, 1]].any(): return None
        g = s.ground(e[:, 0], e[:, 1])
        if np.ptp(g) > drop: return None
        R = np.hypot(w, d) / 2
        for o in s.B:
            if np.hypot(o['x'] - x, o['z'] - z) > R + o['R'] + gap: continue
            if overlap(s.box(x, z, yaw, w, d, gap / 2), s.box(o['x'], o['z'], o['yaw'], o['w'], o['d'], gap / 2)): return None
        return g
    def add(s, type, x, z, yaw, w, d, n=1, y=None, **k):
        g = s.ground(*s.box(x, z, yaw, w, d).T); o = dict(type=type, x=float(x), z=float(z), y=float(y if y is not None else np.sort(g)[2]), yaw=float(yaw), w=float(w), d=float(d), n=int(n), R=np.hypot(w, d) / 2, **k); s.B.append(o); return o
    def beside(s, r, u, side, type, w, d, back, n, gap=1.5, drop=3.2, turn=0., y=None):
        p, t, ry = s.at(r, u); m = np.array([-t[1], t[0]]) * side; c = p + m * (r['half'] + back + d / 2); yaw = np.arctan2(-m[0], -m[1]) + turn; g = s.free(*c, yaw, w, d, gap, drop=drop)
        if g is None: return None
        front = np.median(g); base = ry + .09 if back < 3 else np.clip(front, ry - .6, ry + 2.) if back < 9 else front
        return s.add(type, *c, yaw, w, d, n, y=max(base + .05, g.min() + .1) if y is None else y)
    def apron(s, r, u, side, b, back, surface, extra=7., wide=None):
        p, t, y = s.at(r, u); m = np.array([-t[1], t[0]]) * side; L = back + .6; c = p + m * (r['half'] - .3 + L / 2); s.areas.append([surface, *c, float(np.arctan2(-m[0], -m[1])), wide or b['w'] + extra, L, y, b['y'] - .06])
    def line(s, rid, side, u0, u1, mix, back, space, gap=1.5, drop=3.2, keep=1.):
        r = s.roads[rid]; u = u0
        while u < u1:
            ty = mix[int(s.r.choice(len(mix), p=np.array([m[1] for m in mix]) / sum(m[1] for m in mix)))][0]; w, d, n = CHIMES[ty]; w *= s.r.uniform(.86, 1.2); d *= s.r.uniform(.9, 1.15); n += int(s.r.random() < .3) if ty in ('row', 'house', 'block') else 0
            sp = s.r.uniform(*space)
            if s.r.random() < keep:
                bk = s.r.uniform(*back); o = s.beside(r, u + w / 2, side, ty, w, d, bk, n, gap, drop)
                if o is None: u += 3.; continue
                if bk > 3.5 and ty != 'shed' and s.r.random() < .75: s.apron(r, u + w / 2 + (w / 2 - 1.6) * s.r.choice([-1, 1]) * side, side, o, bk + min(3., d * .3) * 0, 'gravel', wide=2.9 if ty != 'barn' else 5.)
                elif bk > 3.5: s.apron(r, u + w / 2, side, o, bk, 'gravel', wide=1.5)
            u += w + sp

def zlib_open(f):
    import zlib
    return np.frombuffer(zlib.decompress(open(f, 'rb').read()), np.uint8).reshape(4, 577, 577)

def overlap(a, b):
    for q in (a, b):
        for i in range(4):
            e = q[(i + 1) % 4] - q[i]; n = np.array([-e[1], e[0]]); A, B = a @ n, b @ n
            if A.max() <= B.min() or B.max() <= A.min(): return False
    return True

def town(T):
    R = T.roads; row = [('row', 1)]; homes = [('house', .5), ('chalet', .3), ('row', .1), ('cottage', .1)]; edge = [('house', .4), ('chalet', .35), ('cottage', .25)]
    n1 = T.nodes['N1']; q = np.array([n1['x'], n1['z']]); u = np.array([.0, -1.]); c = q + u * 27; T.add('church', *c, 0., 11, 24, 1, y=T.ground(*c)[0] + .3)
    p, t, y = T.at(R['BS1'], 48); m = np.array([-t[1], t[0]]); side = 1 if m[0] > 0 else -1; m = m * side; c = p + m * (R['BS1']['half'] + 40); yaw = np.arctan2(-m[0], -m[1]); T.square = dict(x=float((p + m * 21)[0]), z=float((p + m * 21)[1]), yaw=float(yaw), w=40., d=30., y=float(y)); T.add('hall', *c, yaw, 20, 13, 2, y=y + .25)
    sq = T.square; T.B.append(dict(type='_', x=sq['x'], z=sq['z'], yaw=yaw, w=42, d=31, R=27, y=y, n=0))
    for rid in ('MS1', 'MS2', 'MS3', 'MS4', 'MS5'):
        for sd in (1, -1): T.line(rid, sd, 5, R[rid]['len'] - 6, row, (2.35, 2.4), (0, .01) if rid != 'MS5' else (0, 9), gap=.0, drop=4.2)
    for sd in (1, -1): T.line('BS1', sd, 8, 130, row, (2.35, 2.4), (0, 2.5), gap=.0, drop=4.2); T.line('CS1', sd, 8, 150, [('row', .5), ('house', .5)], (2.4, 4), (.5, 6), gap=.2, drop=5)
    for rid, u, ty, w, d, bk, n in (('RS2', 80, 'hotel', 24, 13, 7, 4), ('US3', 150, 'school', 34, 13, 14, 2)):
        o = T.beside(R[rid], u, -1, ty, w, d, bk, n, drop=7)
        if o: T.apron(R[rid], u, -1, o, bk, 'asphalt')
    for rid in ('US1', 'US2', 'US3', 'US4', 'RS1', 'RS2', 'RS3', 'RS4', 'SS1', 'SS2', 'GS1', 'GS2', 'BS2', 'SS3'):
        for sd in (1, -1): T.line(rid, sd, 9, R[rid]['len'] - 9, homes, (4.5, 8), (4, 11), drop=5.)
    for rid, a, b, mix in (('VR', 0, 0, edge),):
        for q, r in R.items():
            if r['name'] not in ('Valley road', 'Brenn road', 'Mill road', 'Lake road', 'Castle lane'): continue
            n = len(r['p']); x, z = r['p'].T; m = (x > -420) & (x < 1050) & (z > -330) & (z < 520)
            for a, b in runs(m):
                if b - a < 10: continue
                for sd in (1, -1): T.line(q, sd, r['s'][a] + 8, r['s'][b] - 8, edge + [('shed', .1), ('store', .0)], (6, 13), (9, 30), drop=5.)
    for u in (330, 366): T.beside(R[[q for q, r in R.items() if r['name'] == 'Valley road' and r['from'] == 'T4'][0]], u, 1, 'block', 28, 12, 12, 4, drop=6)

def hamlet(T, nm, x, z, a, kind):
    mix = dict(chalet=[('chalet', .6), ('barn', .2), ('shed', .2)], tower=[('cottage', .5), ('chalet', .2), ('shed', .3)], farm=[('house', .35), ('cottage', .25), ('barn', .25), ('shed', .15)], cottage=[('cottage', .55), ('chalet', .15), ('shed', .3)])[kind]
    for q, r in T.roads.items():
        d = np.hypot(r['p'][:, 0] - x, r['p'][:, 1] - z)
        if d.min() > a: continue
        for i, j in runs(d < a * .95):
            if j - i < 12: continue
            for sd in (1, -1): T.line(q, sd, r['s'][i] + 6, r['s'][j] - 6, mix, (4.5, 12), (6, 26), drop=5.5, keep=.8)
            p, t, y = T.at(r, (r['s'][i] + r['s'][j]) / 2)
            if kind == 'tower':
                for k in range(26):
                    c = p + T.r.uniform(-75, 75, 2)
                    if sum(o['type'] == 'tower' for o in T.B) < 6 and T.free(*c, .3, 5.4, 5.4, 4, drop=4.5) is not None: T.add('tower', *c, T.r.uniform(0, 6), 5.2, 5.2, 5)
            if kind == 'chalet' and not any(o['type'] == 'chapel' and np.hypot(o['x'] - x, o['z'] - z) < 300 for o in T.B):
                for k in range(40):
                    if T.beside(r, T.r.uniform(r['s'][i], r['s'][j]), T.r.choice([1, -1]), 'chapel', 6, 10, 7, 1, drop=4): break
    if kind == 'farm':
        for o in [o for o in T.B if o['type'] == 'barn' and np.hypot(o['x'] - x, o['z'] - z) < a]:
            for k in range(8):
                c = np.array([o['x'], o['z']]) + T.r.uniform(-22, 22, 2)
                if T.free(*c, 0, 4.5, 4.5, 2, drop=3) is not None: T.add('silo', *c, 0, 4.2, 4.2, 1); break

def landmarks(T):
    R, N = T.roads, T.nodes; by = lambda nm, a=None: [r for r in R.values() if r['name'] == nm and (a is None or r['from'] == a)][0]
    r = by('Valley road', 'B1') if any(q['name'] == 'Valley road' and q['from'] == 'B1' for q in R.values()) else [q for q in R.values() if q['name'] == 'Valley road' and q['to'] == 'T0'][0]
    for u in np.arange(r['len'] - 60, 200, -8):
        o = T.beside(r, u, 1, 'fuel', 22, 16, 5.5, 1, drop=1.7) or T.beside(r, u, -1, 'fuel', 22, 16, 5.5, 1, drop=1.7)
        if o:
            sd = 1 if np.dot(np.array([o['x'], o['z']]) - T.at(r, u)[0], np.array([-T.at(r, u)[1][1], T.at(r, u)[1][0]])) > 0 else -1; T.apron(r, u, sd, o, 5.5 + 15.5, 'asphalt', 12.); break
    def end(nm, type, w, d, n, back=8, turn=0.):
        r = [q for q in R.values() if q['to'] == nm or q['from'] == nm][0]; e = r['to'] == nm; p, t, y = T.at(r, r['len'] if e else 0); t = t if e else -t; c = p + t * (back + d / 2); return T.add(type, *c, np.arctan2(-t[0], -t[1]) + turn, w, d, n, y=max(T.ground(*c)[0], y - .5) + .1)
    end('C1', 'keep', 12, 12, 4, 10); end('M1', 'mast', 6, 6, 1, 14); end('D4', 'hut', 12, 8, 2, 10); end('G3', 'hut', 10, 8, 1, 9); end('H2', 'chapel', 6, 10, 1, 9); end('O2', 'shed', 9, 6, 1, 9)
    r = [q for q in R.values() if q['name'] == 'Orsa pass' and q['to'] == 'P2'][0]
    for u in np.arange(r['len'] - 25, r['len'] - 260, -8):
        if any((o := T.beside(r, u, sd, 'hut', 15, 10, 9, 2, drop=4.5)) and (T.apron(r, u, sd, o, 9, 'gravel', 14.) or True) for sd in (1, -1)): break
    r = by('Mill road', 'S6'); 
    for u in np.arange(90, r['len'] - 60, 10):
        if any((o := T.beside(r, u, sd, 'mill', 34, 15, 14, 1, drop=3.5)) and (T.apron(r, u, sd, o, 14, 'gravel', 10.) or True) for sd in (1, -1)): break
    for u in np.arange(150, r['len'] - 40, 10):
        if any((o := T.beside(r, u, sd, 'store', 30, 18, 12, 1, drop=3.)) and (T.apron(r, u, sd, o, 12, 'asphalt', 8.) or True) for sd in (-1, 1)): break

def lamps(T):
    for q, r in T.roads.items():
        mid = r['p'][len(r['p']) // 2]; street = r['class'] == 'street' or r['name'] in ('Main street', 'Bridge street')
        if not street: continue
        T.walks[q] = [[0, round(r['len'], 1)]]; n = max(1, int(r['len'] // 27)); 
        for k in range(n):
            u = (k + .5) * r['len'] / n; p, t, y = T.at(r, u); sd = 1 if k % 2 else -1; m = np.array([-t[1], t[0]]) * sd; c = p + m * (r['half'] + .55); D, i = T.T.query(c, k=8)
            if (D - T.P[i, 2] < .3).any(): continue
            if any(b['kind'] == 'river' and b['s0'] - 1 < u < b['s1'] + 1 for b in r.get('bridges', [])): continue
            T.lamps.append([*c, y, float(np.arctan2(-m[0], -m[1]))])

def rails(T):
    out = {}
    for q, r in T.roads.items():
        if r['class'] not in ('main', 'side', 'lane', 'gravel'): continue
        p = r['p']; t = np.gradient(p, axis=0); t /= np.hypot(*t.T)[:, None]; n = np.column_stack([-t[:, 1], t[:, 0]]); off = np.zeros(len(p), bool); s = r['s']
        for b in r.get('bridges', []): off |= (s > b['s0'] - 2) & (s < b['s1'] + 2)
        inT = (p[:, 0] > -330) & (p[:, 0] < 640) & (p[:, 1] > -300) & (p[:, 1] < 480)
        for sd in (1, -1):
            g = np.min([r['y'] - T.ground(*(p + n * sd * (r['half'] + e)).T) for e in (7., 11.)], 0); D, k = T.T.query(p + n * sd * (r['half'] + 1.), k=10); hit = (D - T.P[k, 2] < .5).any(1); need = r['class'] in ('main', 'side') and 2.4 or 4.2
            m = binary_dilation(g > need, iterations=5) & ~off & ~hit & ~inT
            for a, b in runs(m):
                if s[b] - s[a] > 14: out.setdefault(q, []).append([round(float(s[a]), 1), round(float(s[b]), 1), sd])
    return out

def climbs(T, want=7):
    pts = []
    for q, r in T.roads.items():
        if r['class'] == 'street' or r['name'] in ('Main street', 'Bridge street', 'Dam crest'): continue
        k = np.arange(8, len(r['p']) - 8, 10); pts.append(np.column_stack([r['p'][k], r['y'][k], np.full(len(k), list(T.roads).index(q)), r['s'][k]]))
    P = np.vstack(pts); K = cKDTree(P[:, :2]); found = []; rn = np.random.default_rng(5)
    for i, j in K.query_pairs(430., output_type='ndarray'):
        a, b = (P[i], P[j]) if P[i, 2] < P[j, 2] else (P[j], P[i]); L = np.hypot(*(b[:2] - a[:2])); g = (b[2] - a[2]) / L
        if L < 150 or not .26 < g < .47: continue
        n = int(L / 6); u = np.linspace(0, 1, n + 1)[:, None]; c = a[:2] * (1 - u) + b[:2] * u; h = T.ground(*c.T); m = np.array([-(b - a)[1], (b - a)[0]]) / L; side = np.abs(T.ground(*(c + m * 6).T) - T.ground(*(c - m * 6).T)) / 12; dh = np.diff(h) / (L / n)
        if dh[2:-2].min() < .04 or dh[2:-2].max() > .74 or side[2:-2].max() > .36: continue
        D, k = T.T.query(c[4:-4], k=1)
        if len(D) and (D < 9).any(): continue
        D, k = T.WT.query(c)
        if (D < T.W[k, 2] + 5).any() or any(np.hypot(*(np.array([o['x'], o['z']]) - c).T).min() < o['R'] + 5 for o in T.B if np.hypot(o['x'] - c[0, 0], o['z'] - c[0, 1]) < 500): continue
        found.append((1.2 * side[2:-2].mean() + .5 * dh.std() - .0011 * L - .5 * g, a, b, L, g, dh.max()))
    found.sort(key=lambda t: t[0]); out = []
    for sc, a, b, L, g, mx in found:
        if any(np.hypot(*(a[:2] - o[0])) < 650 for o in out): continue
        n = int(L / 2); u = np.linspace(0, 1, n + 1); m = np.array([-(b - a)[1], (b - a)[0]]) / L; w = np.sin(np.pi * u) * (3.2 * np.sin(u * L / 34. + rn.uniform(0, 6)) + 2.2 * np.sin(u * L / 19. + 1.)); c = a[:2] * (1 - u)[:, None] + b[:2] * u[:, None] + m * w[:, None]
        y = gaussian_filter(T.ground(*c.T), 2.2, mode='nearest'); e = np.minimum(1, np.minimum(u, 1 - u) * L / 16); y = np.where(u < .5, a[2] + (y - a[2]) * ss(0, 1, e), b[2] + (y - b[2]) * ss(0, 1, e)); out.append((a[:2], c, y, L, g, mx, list(T.roads.values())[int(a[3])]['name'], list(T.roads.values())[int(b[3])]['name']))
        if len(out) == want: break
    for o in out: print('  climb', [int(v) for v in o[0]], 'len', int(o[3]), 'mean', round(o[4], 2), 'max', round(o[5], 2), o[6], '->', o[7])
    return [dict(id=f'CB{i + 1}', len=round(float(np.hypot(*np.diff(o[1], axis=0).T).sum()), 2), d=ints([o[1][:, 0], o[2], o[1][:, 1]])) for i, o in enumerate(out)]

def gardens(T):
    out = []
    for q, u, L, w, n in (('GT1', 1080, 110, 19, 330), ('OT1', 1500, 90, 17, 260), ('MT1', 5200, 80, 17, 210)):
        p, t, y = T.at(T.roads[q], u); out.append([*(round(float(v), 1) for v in p), round(float(np.arctan2(t[0], t[1])), 3), L, w, n])
    return out

def fields(T):
    use = zlib_open(f'{DEST}/cover.bin')[2]; rn = np.random.default_rng(21); fences = {}; bales = []
    kind = lambda c: use[tuple(np.clip(np.round((np.asarray(c) + 4608) / 16).astype(int), 0, 576).T)]
    def clear(c, m, w=2.5):
        D, k = T.T.query(c, k=6); W, j = T.WT.query(c); return (D - T.P[k, 2]).min() > m and W > T.W[j, 2] + w and not any(np.hypot(o['x'] - c[0], o['z'] - c[1]) < o['R'] + 1.5 for o in T.B)
    for q, r in T.roads.items():
        if q in T.walks or r['class'] == 'track': continue
        for sd in (-1, 1):
            ok = []; S = np.arange(6, r['len'] - 6, 3.)
            for u in S:
                p, t, y = T.at(r, u); m = np.array([-t[1], t[0]]) * sd; a = p + m * (r['half'] + 3.1); b = p + m * (r['half'] + 16); g = float(T.ground(*a)[0]); K = kind(b); ok.append(K in (1, 4, 5) and abs(g - y) < 1.6 and abs(float(T.ground(*b)[0]) - g) < 3.4 and clear(a, 2.6, 4) and not any(s0 - 4 < u < s1 + 4 for s0, s1 in [(v['s0'], v['s1']) for v in r.get('bridges', [])]))
            k = 0
            while k < len(ok):
                e = k
                while e < len(ok) and ok[e] and e - k < 60: e += 1
                if e - k >= 8 and rn.random() < .72: fences.setdefault(q, []).append([float(S[k]), float(S[e - 1]), sd, int(rn.random() < .45)])
                k = max(e, k + 1)
    C = np.argwhere(use == 5); rn.shuffle(C); fields = 0
    for i, j in C:
        c = np.array([i, j]) * 16. - 4608
        if fields >= 46 or np.abs(c).max() > 3500: continue
        if any(np.hypot(b[0] - c[0], b[1] - c[1]) < 150 for b in bales): continue
        a = rn.uniform(0, np.pi); t = np.array([np.sin(a), np.cos(a)]); m = np.array([t[1], -t[0]]); n0 = len(bales)
        for u in range(-3, 4):
            for v in range(-3, 4):
                p = c + t * (u * 17 + rn.uniform(-5, 5)) + m * (v * 13 + rn.uniform(-1.5, 1.5))
                if rn.random() < .4 or kind(p) != 5 or not clear(p, 5): continue
                g = T.ground(p[0] + np.array([-2, 2, 0, 0]), p[1] + np.array([0, 0, -2, 2]))
                if np.ptp(g) < .55: bales.append([round(float(p[0]), 1), round(float(p[1]), 1), round(float(a + rn.uniform(-.25, .25)), 2)])
        fields += len(bales) > n0
    print('  fences', sum(b - a for l in fences.values() for a, b, _, _ in l), 'm, bales', len(bales)); return fences, bales

def poles(T):
    out = []
    for nm, side in (('Lake road', 1), ('Mill road', -1), ('Tur road', 1), ('Farm lane', 1), ('Orel road', -1)):
        for q, r in T.roads.items():
            if r['name'] != nm: continue
            row = []
            for u in np.arange(18, r['len'] - 12, 42.):
                p, t, y = T.at(r, u); m = np.array([-t[1], t[0]]) * side; c = p + m * (r['half'] + 3.6); D, k = T.T.query(c, k=8)
                if (D - T.P[k, 2] < 1.5).any() or any(overlap(T.box(*c, 0, 1., 1.), T.box(o['x'], o['z'], o['yaw'], o['w'] + 1.5, o['d'] + 1.5)) for o in T.B if np.hypot(o['x'] - c[0], o['z'] - c[1]) < 25):
                    c = p + m * (r['half'] + 1.6); D, k = T.T.query(c, k=8)
                    if (D - T.P[k, 2] < .8).any(): continue
                row.append([round(float(c[0]), 1), round(float(T.ground(*c)[0]), 1), round(float(c[1]), 1)])
            if len(row) > 1: out.append(row)
    return out

def main():
    T = Town(); landmarks(T); town(T)
    for nm, (x, z, a, k) in HAM.items(): hamlet(T, nm, x, z, a, k)
    lamps(T); B = [o for o in T.B if o['type'] != '_']; cnt = {}
    for o in B: cnt[o['type']] = cnt.get(o['type'], 0) + 1
    fences, bales = fields(T)
    out = dict(types=TYPES, buildings=[[TYPES.index(o['type']), *(round(o[k], 2) for k in ('x', 'y', 'z')), round(o['yaw'] % (2 * np.pi), 3), round(o['w'], 2), round(o['d'], 2), o['n'], int(T.r.integers(1, 1 << 30))] for o in B], walks=T.walks, lamps=[[round(float(v), 2) for v in l] for l in T.lamps], square=T.square, areas=[[a[0], *(round(float(v), 2) for v in a[1:])] for a in T.areas], rails=rails(T), poles=poles(T), fences=fences, bales=bales, climbs=climbs(T), gardens=gardens(T))
    json.dump(out, open(f'{DEST}/places.json', 'w'), separators=(',', ':')); print(len(B), cnt, 'areas', len(T.areas), 'rails', sum(b - a for l in out['rails'].values() for a, b, _ in l), 'poles', sum(map(len, out['poles'])), 'lamps', len(T.lamps), os.path.getsize(f'{DEST}/places.json') // 1024, 'KB')
    from PIL import Image, ImageDraw
    x0, z0, S = -520, -420, 1.0
    im = Image.new('RGB', (1700, 1000), (70, 90, 60)); d = ImageDraw.Draw(im); f = lambda p: [((x - x0) / S, (z - z0) / S) for x, z in p]
    for r in T.roads.values(): d.line(f(r['p']), fill=(150, 150, 150), width=int(2 * r['half'] / S))
    d.point(f(T.W[:, :2]), fill=(80, 140, 200)); col = dict(row='orange', house='wheat', chalet='sienna', cottage='tan', barn='brown', church='white', hall='gold', hotel='pink', school='violet', fuel='red', block='grey')
    for o in B: d.polygon(f(T.box(o['x'], o['z'], o['yaw'], o['w'], o['d'])), fill=col.get(o['type'], 'cyan'), outline='black')
    im.save(f'{OUT}/town.png')

if __name__ == '__main__': main()
