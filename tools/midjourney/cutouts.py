import numpy as np
from PIL import Image
from scipy import ndimage as ni
from surfaces import LUM, lin, srgb


def backdrop(p):
    h, w, _ = p.shape
    e = max(4, int(min(h, w) * 0.02))
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    yy, xx = yy / h * 2 - 1, xx / w * 2 - 1
    F = np.stack([np.ones_like(xx), xx, yy, xx * yy, xx ** 2, yy ** 2], -1)
    ring = np.zeros((h, w), bool)
    ring[:e] = ring[-e:] = True
    ring[:, :e] = ring[:, -e:] = True
    med = np.median(p[ring], 0)
    mask = ring & (np.abs(p - med).max(-1) < 0.12)
    s = 4
    for _ in range(3):
        m = mask[::s, ::s]
        co = np.linalg.lstsq(F[::s, ::s][m], p[::s, ::s][m], rcond=None)[0]
        B = np.clip(F @ co, 0, 1)
        mask = np.abs(p - B).max(-1) < 0.045
    return B.astype(np.float32)


def cutout(path, pale=False):
    im = Image.open(path).convert('RGB')
    if max(im.size) > 1536: im.thumbnail((1536, 1536), Image.LANCZOS)
    p = np.asarray(im).astype(np.float32) / 255
    B = backdrop(p)
    up = (p - B) / np.maximum(1 - B, 0.08)
    down = (B - p) / np.maximum(B, 0.08)
    least = np.clip(np.maximum(up, down).max(-1), 0, 1)
    if B.mean() > 0.7:
        c = p.max(-1) - p.min(-1) - np.abs(B.max(-1) - B.min(-1))
        shade = np.clip(1 - np.clip(c - 0.02, 0, 1) / 0.06, 0, 1) * np.clip((0.42 - least) / 0.2, 0, 1)
        least = least * (1 - shade)
    core = ni.grey_erosion(least, size=(3, 3))
    body = np.maximum(ni.maximum_filter(ni.gaussian_filter(core, 1.2), 15), 0.22 if pale else 0.35)
    a = np.clip((least / body - 0.12) / 0.7, 0, 1)
    near = ni.binary_dilation(least > 0.3, iterations=6)
    a *= near
    lab, n = ni.label(a > 0.3)
    if n > 1:
        size = ni.sum(a > 0.3, lab, np.arange(n + 1))
        a = np.where((size[lab] < 40) & (lab > 0), 0, a)
    c = np.clip((p - (1 - a[..., None]) * B) / np.maximum(a[..., None], 0.05), 0, 1)
    solid = ni.binary_erosion(a > 0.95, iterations=2)
    if solid.any():
        i = ni.distance_transform_edt(~solid, return_distances=False, return_indices=True)
        d = ni.distance_transform_edt(~solid)
        k = np.clip(d / 3, 0, 1)[..., None] * (d < 12)[..., None] * (1 - a[..., None])
        c = c * (1 - k) + c[i[0], i[1]] * k
    return lin(c), a.astype(np.float32)


def turned(c, a, deg):
    if not deg: return c, a
    P = np.dstack([c * a[..., None], a])
    P = np.dstack([ni.rotate(P[..., k], deg, reshape=True, order=1) for k in range(4)])
    return np.clip(P[..., :3] / np.maximum(P[..., 3:], 1e-3), 0, 1), np.clip(P[..., 3], 0, 1)


def scaled(c, a, w, h):
    P = np.dstack([c * a[..., None], a]).astype(np.float32)
    o = np.dstack([np.asarray(Image.fromarray(P[..., k], 'F').resize((w, h), Image.LANCZOS)) for k in range(4)])
    al = np.clip(o[..., 3], 0, 1)
    return np.clip(o[..., :3] / np.maximum(al, 1e-3)[..., None], 0, 1), al


def box(a, t=0.35):
    ys, xs = np.where(a > t)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def footed(c, a, cell):
    x0, y0, x1, y1 = box(a)
    foot = a[int(y1 - (y1 - y0) * 0.03) - 1:y1].sum(0)
    fx = (foot * np.arange(a.shape[1])).sum() / foot.sum()
    half = max(fx - x0, x1 - fx) + 4
    n = int(max(2 * half, (y1 - y0) * 1.015 + 6))
    C, A = np.zeros((n, n, 3), np.float32), np.zeros((n, n), np.float32)
    ox, oy = int(n / 2 - fx), n - y1
    ya, yb, xa, xb = max(0, -oy), min(a.shape[0], n - oy), max(0, -ox), min(a.shape[1], n - ox)
    C[ya + oy:yb + oy, xa + ox:xb + ox] = c[ya:yb, xa:xb]
    A[ya + oy:yb + oy, xa + ox:xb + ox] = a[ya:yb, xa:xb]
    return scaled(C, A, cell, cell)


def graded(c, a, target, floor=0.0):
    g = c[..., 1]
    w = np.clip((g - np.maximum(c[..., 0] * 0.93, c[..., 2])) / np.maximum(g, 1e-4) / 0.12, 0, 1)
    k = w * a
    if k.sum() < 50: return c
    m = (c * k[..., None]).sum((0, 1)) / k.sum()
    t = np.array(target) * c / np.maximum(m, 1e-4)
    t[..., 2] = np.minimum(t[..., 2], 0.62 * t[..., 1] + 0.01)
    return np.minimum(c * (1 - w[..., None]) + t * w[..., None], 0.75)


def strip(c, a, cw, ch):
    x0, y0, x1, y1 = box(a)
    cover = (a[y0:y1, x0:x1] > 0.5).mean(1)
    base = y0 + np.where(cover > 0.35)[0].max() + 1 if (cover > 0.35).any() else y1
    h = min(base - y0, int((x1 - x0) * ch / cw * 0.98)) if (x1 - x0) * ch / cw > (base - y0) else base - y0
    w = min(x1 - x0, int((base - y0) * cw / ch * 1.02))
    need = max(w * ch / cw, base - y0)
    H = int(need)
    W = int(H * cw / ch)
    mid = (x0 + x1) // 2
    P = np.zeros((H, W, 4), np.float32)
    xa, ya = mid - W // 2, base - H
    sx0, sx1, sy0 = max(0, xa), min(a.shape[1], xa + W), max(0, ya)
    P[sy0 - ya:, sx0 - xa:sx1 - xa, :3] = c[sy0:base, sx0:sx1]
    P[sy0 - ya:, sx0 - xa:sx1 - xa, 3] = a[sy0:base, sx0:sx1]
    C, A = scaled(P[..., :3], P[..., 3], cw, ch)
    e = np.minimum(np.arange(cw), np.arange(cw)[::-1]) / 10
    A = A * np.clip(e, 0, 1)[None, :]
    A[:3] = 0
    return C, A


def spread(rgb, a, t=0.02):
    i = ni.distance_transform_edt(a < t, return_distances=False, return_indices=True)
    return rgb[i[0], i[1]]


def onto(c, a, w, h, foot, tip, src_foot, src_tip):
    fs, ts, fd, td = (np.array(v, float) for v in (src_foot, src_tip, foot, tip))
    u, v = ts - fs, td - fd
    s = np.hypot(*u) / max(np.hypot(*v), 1e-6)
    t = np.arctan2(u[1], u[0]) - np.arctan2(v[1], v[0])
    R = np.array([[np.cos(t), -np.sin(t)], [np.sin(t), np.cos(t)]]) * s
    yy, xx = np.mgrid[0:h, 0:w] + 0.5
    q = R @ np.stack([xx.ravel() - fd[0], yy.ravel() - fd[1]]) + fs[:, None]
    P = np.dstack([c * a[..., None], a])
    P = np.dstack([ni.gaussian_filter(P[..., k], max(0, s * 0.45 - 0.2)) for k in range(4)])
    o = np.stack([ni.map_coordinates(P[..., k], [q[1] - 0.5, q[0] - 0.5], order=1).reshape(h, w) for k in range(4)], -1)
    return np.clip(o[..., :3] / np.maximum(o[..., 3:], 1e-3), 0, 1), np.clip(o[..., 3], 0, 1)


def axis(a):
    ys, xs = np.where(a > 0.4)
    m = np.array([xs.mean(), ys.mean()])
    q = np.stack([xs, ys], 1) - m
    v = np.linalg.eigh(q.T @ q)[1][:, 1]
    if v[1] > 0: v = -v
    p = q @ v
    lo, hi = q[p < np.percentile(p, 0.6)].mean(0) + m, q[p > np.percentile(p, 99.4)].mean(0) + m
    return lo, hi
