from finish import *
import zlib
DEST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'region')
STEP_IN, STEP_OUT = .1, .25

def pack(q):
    q = q.astype(np.int64); g = np.zeros_like(q); g[1:, 1:] = q[1:, :-1] + q[:-1, 1:] - q[:-1, :-1]; g[1:, 0] = q[:-1, 0]; g[0, 1:] = q[0, :-1]
    d = (q - g).ravel(); z = np.where(d < 0, -2 * d - 1, 2 * d).astype(np.uint16); return (z & 255).astype(np.uint8).tobytes() + (z >> 8).astype(np.uint8).tobytes()

def burn(h, roads, wet):
    P = []
    for r in roads:
        n = len(r['p']); off = np.zeros(n, bool)
        for a, b, _ in r['br']: off[a:b + 1] = True
        P.append(np.column_stack([r['p'], r['y'], np.full(n, r['K']['half'] + (1.2 if r['cls'] in ('main', 'side') else .6))])[~off])
    P = np.vstack(P); T = cKDTree(P[:, :2]); Q = np.stack([XX.ravel(), ZZ.ravel()], 1); d, k = T.query(Q, k=12, distance_upper_bound=34, workers=-1); ok = np.isfinite(d); k = np.where(ok, k, 0); d = np.where(ok, d, 1e6)
    y, hw = P[k, 2], P[k, 3]; e = np.maximum(d - hw, 0); lo = np.where(ok, y - .62 * e - .01 * e * e, -1e6).max(1); hi = np.where(ok, y + .8 * e + .02 * e * e, 1e6).min(1); w = np.where(ok, np.exp(-(d / 5) ** 2), 0); m = (w * y).sum(1) / np.maximum(w.sum(1), 1e-9)
    H = h.ravel(); both = lo > hi; v = np.where(both, (lo + hi) / 2, np.clip(H, lo, hi)); core = (d[:, 0] < hw[:, 0]) & ok[:, 0]; v = np.where(core, m, v)
    return np.where(wet.ravel() & (d[:, 0] > 9), H, v).reshape(h.shape).astype(np.float32)

def ints(cols): q = np.round(np.column_stack(cols) * 100).astype(np.int64); return np.vstack([q[:1], np.diff(q, axis=0)]).ravel().tolist()

def network(D):
    R, use, ynode = D['R'], D['use'], D['ynode']; roads, arms, pos = [], {}, {}; ends = {}
    for r in R['roads']:
        ends.setdefault(r['nodes'][0], 0); ends.setdefault(r['nodes'][-1], 0); ends[r['nodes'][0]] += 1; ends[r['nodes'][-1]] += 1
    cnt = {}
    for r in R['roads']:
        cuts = [(k, nm) for nm, k in sorted(r['at'].items(), key=lambda t: t[1]) if k in (0, len(r['p']) - 1) or len(use[nm]) > 1]
        for (a, na), (b, nb) in zip(cuts[:-1], cuts[1:]):
            p, y = r['p'][a:b + 1].copy(), r['y'][a:b + 1]; tag = ''.join(w[0] for w in r['name'].split()).upper(); cnt[tag] = cnt.get(tag, 0) + 1; rid = f'{tag}{cnt[tag]}'
            for nm, i in ((na, 0), (nb, -1)): pos.setdefault(nm, (float(p[i, 0]), float(ynode.get(nm, y[i])), float(p[i, 1])))
            p[0], p[-1] = (pos[na][0], pos[na][2]), (pos[nb][0], pos[nb][2]); L = float(np.hypot(*np.diff(p, axis=0).T).sum()); o = dict(id=rid, name=r['name'], **{'class': r['cls'], 'from': na, 'to': nb}, len=round(L, 2), d=ints([p[:, 0], y, p[:, 1]]))
            br = [dict(s0=round((max(x, a) - a) * GAP, 1), s1=round((min(z, b) - a) * GAP, 1), kind=k) for x, z, k in r['br'] if z > a + 1 and x < b - 1]
            if br: o['bridges'] = br
            t = np.gradient(p, axis=0); bend = gaussian_filter(np.unwrap(np.arctan2(t[:, 1], t[:, 0])), 2); k = np.abs(np.gradient(bend)) / GAP; zones = []
            inT = (p[:, 0] > -330) & (p[:, 0] < 640) & (p[:, 1] > -300) & (p[:, 1] < 480)
            if r['cls'] in ('main', 'side'):
                for x, z in runs(inT): zones.append([int(x) * 2, int(z) * 2, 50])
                for x, z in runs(binary_dilation(k > 1 / 26., iterations=12) & ~inT): zones.append([int(x) * 2, int(z) * 2, 30 if r['cls'] == 'side' else 40])
                for x, z in runs(binary_dilation((k > 1 / 60.), iterations=14) & ~binary_dilation(k > 1 / 26., iterations=12) & ~inT):
                    if r['cls'] == 'main' and z - x > 10: zones.append([int(x) * 2, int(z) * 2, 60])
            if zones: o['zones'] = zones
            roads.append(o); arms.setdefault(na, []).append((rid, 0, r)); arms.setdefault(nb, []).append((rid, 1, r))
    nodes = []
    for nm, (x, y, z) in pos.items():
        A = arms[nm]; kind = 'edge' if nm in ('W', 'E', 'N') else 'junction' if len(A) > 1 else 'end'; best = min(RANK.index(r['cls']) for _, _, r in A); top = [q for q in A if RANK.index(q[2]['cls']) == best]
        wide = max(r['K']['half'] for _, _, r in A); out = []
        for rid, e, r in A:
            yld = len(A) > 2 and (RANK.index(r['cls']) > best or (len(top) > 2 and sum(q[2] is r for q in A) < 2)); out.append(dict(road=rid, end=e, stop=0 if len(A) < 3 else round(wide + 4.5, 1), **{'yield': bool(yld)}))
        nodes.append(dict(id=nm, x=round(x, 2), y=round(y, 2), z=round(z, 2), kind=kind, arms=out))
    return dict(version=1, nodes=nodes, roads=roads)

def cover(h, S, D):
    M = 577; X, Z = grid(M, H8); H = h[::2, ::2]; g = gaussian_filter(h, 1.2); gx, gz = [v[::2, ::2] for v in np.gradient(g, C)]; sl = np.hypot(gx, gz); sun = (gz * .9 + gx * -.3)
    def nn(w, seed, o=3): return noise(M, 2 * H8, w, seed, oct=o)
    big, mid, fine = nn(900, 201), nn(260, 202), nn(90, 203, 2); water = np.vstack([S['riv'][:, :2]] + [np.column_stack([s['x'], s['z']]) for s in S['creeks']]); Q = np.stack([X.ravel(), Z.ravel()], 1); dw = cKDTree(water).query(Q, workers=-1)[0].reshape(X.shape); dr = S['dR'][::2, ::2]
    axis = catmull(RIVERS['arna']['pts'], 8.); d, k = cKDTree(axis[:, :2]).query(Q, workers=-1); e = (d / axis[k, 3]).reshape(X.shape); lines_ = 610 + 45 * big + 30 * mid
    f = .95 + .22 * big + .26 * mid + .12 * fine - .22 * ss(.1, .5, sun) * ss(420, 120, H); f = f * ss(lines_ + 40, lines_ - 70, H) * ss(.98, .78, sl + .05 * mid)
    chute = ss(12.8, 14.6, np.log2(S['A'][::2, ::2])) * ss(.55, .8, sl) * ss(240, 420, H); f *= 1 - .85 * gaussian_filter(chute, .7)
    flat = ss(.24, .1, sl); f *= 1 - .8 * flat * ss(-.6, .5, big + .5 * mid)
    floor = ss(1.02, .72, e); wood = ss(.7, 1.2, mid + .6 * big + .5 * fine); f = f * (1 - floor) + floor * (.85 * wood)
    f = np.maximum(f, .8 * ss(26, 12, np.where(dr < 60, np.abs(dr - 20), dw)) * ss(-.9, .3, fine + .3 * mid) * ss(560, 420, H))
    P = [(150, -40, 560, 380), (180, 400, 330, 130)]
    for x, z, a, b in P: q = np.hypot((X - x) / a, (Z - z) / b); f *= ss(.8, 1.15, q + .16 * mid + .06 * fine)
    for x, z, a in HAMLETS: f *= ss(.75, 1.25, np.hypot(X - x, Z - z) / a + .28 * mid + .16 * fine)
    kind = np.clip(.62 - H / 330 + .22 * mid + .3 * ss(26, 12, dw) + .12 * ss(0, .6, sun), 0, 1)
    use = np.zeros(X.shape, np.uint8); r = np.random.default_rng(4); sx = r.uniform(-H8, H8, (9000, 2)); own = cKDTree(sx * [1, 1.6]).query(Q * [1, 1.6], workers=-1)[1].reshape(X.shape); farm = (floor > .4) & (sl < .16) & (f < .3); use[farm] = 1 + (own[farm] * 7919 % 5); use[(use == 0) & (sl < .34) & (f < .3) & (H < 520)] = 1
    lake = np.zeros(X.shape, np.uint8)
    for i, (nm, s) in enumerate(S['lakes'].items()): lake[(s[::2, ::2] < 22)] = i + 1
    down = ((X - DAM['c'][0]) * DAM['dir'][0] + (Z - DAM['c'][1]) * DAM['dir'][1]) > 6; lake[(lake == len(S['lakes'])) & down] = 0
    return np.clip(f, 0, 1), kind, use, lake

HAMLETS = [(-1905, -1580, 210), (-1690, -2830, 130), (1560, -2790, 240), (-1240, 600, 150), (-2790, 850, 150), (1880, 640, 190), (2560, 600, 160), (-1560, 2620, 150), (640, 2830, 90), (-3400, 90, 150), (3180, 2620, 130), (1240, -330, 90), (-330, -690, 60), (-1385, 1520, 50), (900, -1640, 110)]

def main():
    D = pickle.load(open(f'{OUT}/r2.pkl', 'rb')); S = D['R']['S']; h = burn(S['h'], D['R']['roads'], S['wet']); os.makedirs(DEST, exist_ok=True); np.save(f'{OUT}/final.npy', h)
    wide = np.load(f'{OUT}/wide.npy')[::2, ::2]; n2 = wide.shape[0]; X2, Z2 = grid(n2, HALF); inside = np.maximum(np.abs(X2), np.abs(Z2)); w = ss(4200, 4600, inside); q = at(gaussian_filter(h, 1.5), np.clip(X2, -H8, H8), np.clip(Z2, -H8, H8)); wide = q * (1 - w) + wide * w
    land = zlib.compress(pack(np.round(h / STEP_IN)) + pack(np.round(wide / STEP_OUT)), 9); open(f'{DEST}/land.bin', 'wb').write(land)
    f, kind, use, lake = cover(h, S, D); cov = b''.join(np.round(v).astype(np.uint8).tobytes() for v in (f * 63, kind * 31, use, lake)); open(f'{DEST}/cover.bin', 'wb').write(zlib.compress(cov, 9))
    net = network(D); json.dump(net, open(f'{DEST}/roads.json', 'w'), separators=(',', ':'), default=float)
    lk = [dict(id=nm, level=LAKES[nm]['level'] if nm in LAKES else DAM['level'], box=[float(v) for v in (XX[s < 22].min(), ZZ[s < 22].min(), XX[s < 22].max(), ZZ[s < 22].max())]) for nm, s in S['lakes'].items()]
    riv = resline(np.column_stack([S['riv'][:, :3], D['wr']]), 2.); inl = at(np.where(S['lakes']['mirna'] < 0, 1., 0.), riv[:, 0], riv[:, 1]) > .5; i = np.flatnonzero(inl); a, b = i[0], i[-1]
    water = [dict(id='arna1', kind='river', d=ints(list(riv[:a + 14].T[[0, 2, 1, 3]])), into='mirna'), dict(id='arna2', kind='river', d=ints(list(riv[b - 13:].T[[0, 2, 1, 3]])), out='mirna')]
    for k, s in enumerate(S['creeks']): water.append(dict(id=f'c{k}', kind='creek', d=ints([s['x'], s['y'], s['z'], s['w']]), **{q: s[q] for q in ('into', 'out') if s.get(q)}))
    json.dump(dict(lakes=lk, lines=water, dam=dict(DAM)), open(f'{DEST}/water.json', 'w'), separators=(',', ':'), default=float)
    print({n: os.path.getsize(f'{DEST}/{n}') // 1024 for n in os.listdir(DEST)}, 'roads', len(net['roads']), 'nodes', len(net['nodes']), 'km', round(sum(r['len'] for r in net['roads']) / 1000, 1), 'h', h.min(), h.max(), 'forest share', f.mean())
    from PIL import Image
    im = np.stack([90 + 60 * (use % 2) - 60 * f, 130 + 20 * (use > 1) - 60 * f, 60 + 40 * kind], -1); im[lake > 0] = (60, 110, 160); gx, gz = np.gradient(h[::2, ::2], 16.); lit = np.clip((gx * .5 + .62 + gz * .5) / np.sqrt(gx ** 2 + gz ** 2 + 1), 0, 1); im = im * (.35 + .9 * lit)[..., None]
    Image.fromarray(np.clip(np.transpose(im, (1, 0, 2)), 0, 255).astype(np.uint8)).resize((1154, 1154)).save(f'{OUT}/cover.png')

if __name__ == '__main__': main()
