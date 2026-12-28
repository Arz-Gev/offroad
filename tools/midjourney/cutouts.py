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


def paper(p, B):
    q = ni.gaussian_filter(p, (1, 1, 0))
    n = max(9, int(min(p.shape[:2]) / 36)) | 1
    L = ni.gaussian_filter(np.dstack([ni.grey_closing(q[..., k], size=(n, n)) for k in range(3)]), (4, 4, 0))
    hue = lambda v: v / np.maximum(v.sum(-1, keepdims=True), 1e-3)
    off = np.abs(hue(L) - hue(B)).max(-1)
    k = np.clip((0.022 - off) / 0.012, 0, 1) * np.clip((L.mean(-1) / np.maximum(B.mean(-1), 1e-3) - 0.4) / 0.15, 0, 1)
    k = ni.gaussian_filter(k, 3)[..., None]
    return B * (1 - k) + L * k


def pink(p, green=True):
    k = (np.minimum(p[..., 0], p[..., 2]) - p[..., 1]) / np.maximum(np.maximum(p[..., 0], p[..., 2]), 0.05)
    q = ni.gaussian_filter(k, 0.7)
    sure = (q > 0.7 * np.percentile(q, 80)).astype(np.float32)
    near = ni.gaussian_filter(sure, 14) + 1e-4
    K = ni.gaussian_filter(k * sure, 14) / near
    B = ni.gaussian_filter(p * sure[..., None], (14, 14, 0)) / near[..., None]
    a = np.clip((1 - k / np.maximum(K, 0.05) - 0.34) / 0.5, 0, 1)
    a = np.maximum(a, np.clip((p[..., 2] - p[..., 0]) * 8, 0, 1))
    lab, n = ni.label(ni.binary_dilation(a > 0.3, iterations=3))
    size = ni.sum(a > 0.3, lab, np.arange(n + 1))
    a = np.where(size[lab] < 0.02 * size.max(), 0, a)
    c = np.clip((p - (1 - a[..., None]) * B) / np.maximum(a[..., None], 0.1), 0, 1)
    c[..., 0::2] -= np.maximum(np.minimum(c[..., 0], c[..., 2]) - c[..., 1], 0)[..., None]
    if green:
        gold = np.clip((c[..., 1] - 0.4) / 0.15, 0, 1) * np.clip((c[..., 1] - 2 * c[..., 2]) * 4, 0, 1)
        c[..., 0] = np.minimum(c[..., 0], (1.1 + 0.18 * gold) * c[..., 1] + 0.01)
    return lin(np.clip(c, 0, 1)), a.astype(np.float32)


def night(path, bright=0.2):
    p = np.asarray(Image.open(path).convert('RGB')).astype(np.float32) / 255
    m = p.max(-1)
    dark = np.percentile(m[:m.shape[0] // 8], 90) + 0.03
    a = np.clip((ni.gaussian_filter(m, 0.4) - dark) / bright, 0, 1)
    lab, n = ni.label(ni.binary_dilation(a > 0.4, iterations=2))
    size = ni.sum(a > 0.4, lab, np.arange(n + 1))
    a = np.where(size[lab] < 0.01 * size.max(), 0, a)
    full = ni.gaussian_filter(a, 7)
    a = np.maximum(a, np.clip((full - 0.62) / 0.22, 0, 1))
    good = a * np.clip((m - dark) / bright, 0, 1) > 0.9
    i = ni.distance_transform_edt(~good, return_distances=False, return_indices=True)
    k = np.clip((m - dark) / bright, 0, 1)[..., None]
    c = lin(p) * k + lin(p[i[0], i[1]]) * (1 - k) * np.clip(1.15 - full, 0.45, 1)[..., None]
    return c, a.astype(np.float32)


def cutout(path, pale=False, wood=False, stands=False, leafy=False, petals=False, low=1):
    im = Image.open(path).convert('RGB')
    if low < 1: im = im.crop((0, 0, im.width, int(low * im.height)))
    if max(im.size) > 1536: im.thumbnail((1536, 1536), Image.LANCZOS)
    p = np.asarray(im).astype(np.float32) / 255
    if pale and np.median(p[..., 0] - p[..., 1]) > 0.2: return pink(p)
    B = backdrop(p)
    white = B.mean() > 0.6
    if white: B = paper(p, B)
    up = (p - B) / np.maximum(1 - B, 0.08)
    down = (B - p) / np.maximum(B, 0.08)
    least = np.clip((down if white else np.maximum(up, down)).max(-1), 0, 1)
    if white:
        least = np.clip((least - 0.07) / 0.93, 0, 1)
        q = ni.gaussian_filter(p, (0.8, 0.8, 0))
        hue = lambda v: v / np.maximum(v.sum(-1, keepdims=True), 1e-3)
        off, dim = np.abs(hue(q) - hue(B)).max(-1), q.mean(-1) / np.maximum(B.mean(-1), 1e-3)
        g = p.mean(-1)
        fine = ni.grey_closing(g, size=(9, 9)) - g if stands or wood else np.zeros_like(g)
        shade = np.clip((0.034 - off) / 0.016, 0, 1) * np.clip((dim - 0.42) / 0.14, 0, 1) * np.clip((0.12 - fine) / 0.05, 0, 1)
        if wood: shade = np.clip((dim - 0.36) / 0.1, 0, 1) * np.clip((0.2 - fine) / 0.1, 0, 1)
        if leafy:
            t = q / np.maximum(B, 1e-3)
            green = t[..., 1] / np.maximum(np.maximum(t[..., 0], t[..., 2]), 1e-3)
            shade = np.maximum(shade, np.clip((1.1 - green) / 0.05, 0, 1) * np.clip((dim - 0.42) / 0.14, 0, 1))
        if np.median(B) > 0.97: shade = 0 * shade
        if stands: shade = shade * np.clip((np.arange(p.shape[0]) / p.shape[0] - 0.7) / 0.08, 0, 1)[:, None]
        if petals:
            t = p / np.maximum(B, 1e-3)
            hot = t[..., (0, 2)].max(-1) - t[..., 1]
            hot = np.clip((hot - 0.03) * 4, 0, 1) * np.clip((hot / np.maximum(ni.maximum_filter(hot, 9), 0.06) - 0.4) / 0.35, 0, 1)
            least, shade = np.maximum(least, hot), shade * (1 - hot)
        least = least * (1 - shade)
    core = ni.grey_erosion(least, size=(3, 3))
    body = np.maximum(ni.maximum_filter(ni.gaussian_filter(core, 1.2), 15), 0.22 if pale else 0.35)
    if white: body = np.minimum(body, 0.42)
    a = np.clip((least / body - 0.12) / 0.7, 0, 1)
    near = ni.binary_dilation(least > 0.3, iterations=6)
    a *= near
    lab, n = ni.label(ni.binary_dilation(a > 0.3, iterations=5))
    if n > 1:
        size = ni.sum(a > 0.3, lab, np.arange(n + 1))
        a = np.where(size[lab] < 0.04 * size.max(), 0, a)
    thin = least > 0.55 if wood else None
    if wood: a = np.maximum(a, np.clip(ni.gaussian_filter(a, 1.6) * 2.2, 0, 1))
    c = np.clip((p - (1 - a[..., None]) * B) / np.maximum(a[..., None], 0.05), 0, 1)
    solid = thin if wood else ni.binary_erosion(a > 0.95, iterations=2)
    if wood: c = np.where(solid[..., None], p, 0)
    if solid.any():
        i = ni.distance_transform_edt(~solid, return_distances=False, return_indices=True)
        d = ni.distance_transform_edt(~solid)
        k = np.clip(d / 3, 0, 1)[..., None] * (d < 12)[..., None] * (1 - a[..., None])
        if wood: k = ~solid[..., None]
        c = c * (1 - k) + c[i[0], i[1]] * k
    if petals:
        m = c.mean(-1, keepdims=True)
        c = np.clip(m + (c - m) * (1 + 0.9 * np.clip((c[..., (0, 2)].max(-1) - c[..., 1]) * 6, 0, 1)[..., None]), 0, 1)
        c = c * (1 - 0.18 * np.clip((c[..., 2] - c[..., 1]) * 5, 0, 1)[..., None])
    return lin(c), a.astype(np.float32)


def turned(c, a, deg):
    if not deg: return c, a
    P = np.dstack([c * a[..., None], a])
    P = np.dstack([ni.rotate(P[..., k], deg, reshape=True, order=1) for k in range(4)])
    return np.clip(P[..., :3] / np.maximum(P[..., 3:], 1e-3), 0, 1), np.clip(P[..., 3], 0, 1)


def fan(c, a, parts, at=None):
    x0, y0, x1, y1 = box(a)
    foot = a[int(y1 - (y1 - y0) * 0.03) - 1:y1].sum(0)
    fx, m = (foot * np.arange(a.shape[1])).sum() / foot.sum(), int(np.hypot(x1 - x0, y1 - y0)) + 20
    if at: fx = at * a.shape[1]
    h, w = m + 6, 2 * m
    out = np.zeros((h, w, 4), np.float32)
    src = np.dstack([c * a[..., None], a]).astype(np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    for deg, size, flip in parts:
        t = np.deg2rad(deg)
        u, v = (xx - m) / size, (yy - m) / size
        x, y = (u * np.cos(t) - v * np.sin(t)) * (-1 if flip else 1) + fx, u * np.sin(t) + v * np.cos(t) + y1
        q = np.dstack([ni.map_coordinates(src[..., k], [y, x], order=1) for k in range(4)])
        out = out + q * (1 - out[..., 3:])
    return np.clip(out[..., :3] / np.maximum(out[..., 3:], 1e-3), 0, 1), np.clip(out[..., 3], 0, 1)


def scaled(c, a, w, h):
    P = np.dstack([c * a[..., None], a]).astype(np.float32)
    o = np.dstack([np.asarray(Image.fromarray(P[..., k], 'F').resize((w, h), Image.LANCZOS)) for k in range(4)])
    al = np.clip(o[..., 3], 0, 1)
    return np.clip(o[..., :3] / np.maximum(al, 1e-3)[..., None], 0, 1), al


def box(a, t=0.35):
    ys, xs = np.where(a > t)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def footed(c, a, cell, low=False, fx=None):
    x0, y0, x1, y1 = box(a)
    if low:
        c, a = c[y0:y1, x0:x1], a[y0:y1, x0:x1]
        c, a = scaled(c, a, x1 - x0, int((y1 - y0) * np.clip(0.9 * (x1 - x0) / (y1 - y0), 1, 1.3)))
        c, a = np.pad(c, ((9, 9), (9, 9), (0, 0)), 'edge'), np.pad(a, 9)
        x0, y0, x1, y1 = box(a)
    foot = a[int(y1 - (y1 - y0) * 0.03) - 1:y1].sum(0)
    if low: fx = (x0 + x1) / 2
    elif fx is None: fx = (foot * np.arange(a.shape[1])).sum() / foot.sum()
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


def whole(path):
    p = np.asarray(Image.open(path).convert('RGB')).astype(np.float32) / 255
    c, a = pink(p, False)
    solid = ni.binary_fill_holes(ni.binary_closing(a > 0.5, iterations=2))
    solid = ni.binary_opening(solid, iterations=2)
    core = ni.binary_erosion(solid, iterations=3)
    i = ni.distance_transform_edt(~core, return_distances=False, return_indices=True)
    a = np.clip(ni.gaussian_filter(ni.binary_erosion(solid, iterations=1).astype(np.float32), 0.8), 0, 1)
    return lin(p[i[0], i[1]]), a


def strip(c, a, cw, ch, span=0.8):
    x0, y0, x1, y1 = box(a)
    cut = x0 < 6 or x1 > a.shape[1] - 6
    if cut: x0, x1 = (int((x0 + x1) / 2 + f * span * (x1 - x0) / 2) for f in (-1, 1))
    cover = (a[y0:y1, x0:x1] > 0.5).mean(1)
    base = y0 + np.where(cover > 0.4)[0].max() + 1 if (cover > 0.4).any() else y1
    H = int(max((x1 - x0) * ch / cw, (base - y0) * 1.01))
    W = int(H * cw / ch)
    P = np.zeros((H, W, 4), np.float32)
    xa, ya = (x0 + x1) // 2 - W // 2, base - H
    sx0, sx1, sy0 = max(0, xa), min(a.shape[1], xa + W), max(0, ya)
    P[sy0 - ya:, sx0 - xa:sx1 - xa, :3] = c[sy0:base, sx0:sx1]
    P[sy0 - ya:, sx0 - xa:sx1 - xa, 3] = a[sy0:base, sx0:sx1]
    C, A = scaled(P[..., :3], P[..., 3], cw, ch)
    if cut:
        t = np.clip(np.minimum(np.arange(cw), np.arange(cw)[::-1]) / (0.17 * cw), 0, 1)
        keep = 0.12 + 0.88 * np.sin(t * np.pi / 2) ** 0.8
        yy, xx = np.mgrid[0:ch, 0:cw].astype(np.float32)
        Q = np.dstack([C * A[..., None], A])
        Q = np.dstack([ni.map_coordinates(Q[..., k], [ch - 1 - (ch - 1 - yy) / keep[None], xx], order=1) for k in range(4)])
        C, A = np.clip(Q[..., :3] / np.maximum(Q[..., 3:], 1e-3), 0, 1), np.clip(Q[..., 3], 0, 1)
    A = A * np.clip(np.minimum(np.arange(cw), np.arange(cw)[::-1]) / 8, 0, 1)[None]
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
