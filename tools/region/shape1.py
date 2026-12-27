import numpy as np, time
from land import *
N, HALF_IN, C = 1153, 4608.0, 8.0

def base():
    h0 = np.load(f'{OUT}/wide.npy'); X, Z, up, hard = fields(N, HALF_IN); px, pz = jitter(N, HALF_IN, C)
    h = resample(h0, HALF, N, HALF_IN) + 1.3 * noise(N, 2 * HALF_IN, 90, 77, oct=2) * ss(60, 160, resample(h0, HALF, N, HALF_IN))
    s = catmull(RIVERS['arna']['pts'], 4.); s = s[np.abs(s[:, 0]) < HALF_IN + 200]; d, k = cKDTree(s[:, :2]).query(np.stack([px.ravel(), pz.ravel()], 1), workers=-1)
    d = d.reshape(h.shape); lv = s[k, 2].reshape(h.shape); w = s[k, 3].reshape(h.shape)
    fix = d < C * .72; fix[0] = fix[-1] = fix[:, 0] = fix[:, -1] = True; h = np.where(d < C * .72, lv, h).astype(np.float32)
    h, rcv, st, A = run(h, fix, up, hard + 0.35 * noise(N, 2 * HALF_IN, 260, 78, oct=3), np.ones_like(h), px, pz, C, 34, 0.32, 0.0142, ease=10, head=7000., dif=0.015, say='8m')
    return unjitter(h, px, pz, HALF_IN), unjitter(np.log2(A.reshape(h.shape)), px, pz, HALF_IN)

def plot(h, path, half=HALF_IN, extra=None, box=None, scale=1, water=None, step=500):
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt; from matplotlib.colors import LightSource
    C = 2 * half / (h.shape[0] - 1); ext = [-half, half, half, -half]
    fig = plt.figure(figsize=(13, 13)); ax = fig.add_axes([.04, .03, .955, .955]); gx, gz = np.gradient(h, C); l = np.sqrt(gx ** 2 + gz ** 2 + 1); sun = np.array([-.55, .62, -.55]); sun /= np.linalg.norm(sun)
    lit = np.clip((-gx * sun[0] + sun[1] - gz * sun[2]) / l, 0, 1); cm = plt.get_cmap('gist_earth')(np.clip(h / 1500 * .75 + .3, 0, 1))[..., :3]; img = np.clip(cm * (.3 + .95 * lit)[..., None], 0, 1)
    if water is not None: img[water] = (.2, .42, .6)
    ax.imshow(np.transpose(img, (1, 0, 2)), extent=ext, interpolation='bilinear'); u = np.linspace(-half, half, h.shape[0])
    q = 2; ax.contour(u[::q], u[::q], h[::q, ::q].T, levels=np.arange(0, 1800, 50), colors='k', linewidths=.35, alpha=.55); cs = ax.contour(u[::q], u[::q], h[::q, ::q].T, levels=np.arange(0, 1800, 200), colors='k', linewidths=.9, alpha=.6); ax.clabel(cs, fontsize=7)
    b = box or [-3700, 3700, -3700, 3700]; ax.set_xlim(b[0], b[1]); ax.set_ylim(b[3], b[2]); ax.set_xticks(np.arange(np.ceil(b[0] / step) * step, b[1], step)); ax.set_yticks(np.arange(np.ceil(b[2] / step) * step, b[3], step)); ax.grid(alpha=.35, lw=.5, color='w')
    if extra: extra(ax)
    fig.savefig(path, dpi=100); plt.close(fig)

if __name__ == '__main__':
    h, A = base(); np.save(f'{OUT}/in0.npy', h); np.save(f'{OUT}/in0a.npy', A); plot(h, f'{OUT}/in0.png')
    print('max', h.max(), 'slopes', np.percentile(np.degrees(np.arctan(np.hypot(*np.gradient(h, C)))), [10, 25, 50, 75, 90, 98]).round())
