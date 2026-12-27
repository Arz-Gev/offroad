import json
import sys
import zlib

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter, map_coordinates

from land import OUT
from export import DEST

R, S, UP = 3700, 5, 2
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
TOWNS = [(230, -170, 'Aldern', 40), (-1860, -1440, 'Tur', 24), (-1640, -2910, 'Orlet', 24), (1610, -2770, 'Brenn', 24), (-1180, 500, 'Sellin', 24), (-2800, 930, 'Mirna', 24), (2560, 520, 'Farnau', 24), (-1500, 2660, 'Sorn', 24)]
WATERS = [(-2560, 440, 'Lake Mirna'), (1950, -3330, 'Lake Tavan'), (870, 2580, 'Glacier lake'), (1300, 1790, 'Selva')]
ROADS = {'main': (7, '#8a5a14', '#f4c04e'), 'side': (5, '#7a7a72', '#fdf6d8'), 'street': (3, '#8a8a84', '#ffffff'), 'lane': (3, '#8a8a84', '#ffffff'), 'gravel': (3, '#8b7a5c', '#f2e4c4'), 'track': (2, None, '#7c5030')}
FIELDS = {2: (205, 180, 130), 3: (222, 205, 130), 4: (168, 196, 116), 5: (186, 204, 130)}


def main():
    h = np.load(f'{OUT}/final.npy'); c = np.frombuffer(zlib.decompress(open(f'{DEST}/cover.bin', 'rb').read()), np.uint8).reshape(-1, 577, 577)
    n = 2 * R // S; ax = np.arange(n) * S - R; X, Z = np.meshgrid(ax, ax, indexing='ij'); cell = 9216 / (h.shape[0] - 1)
    H = map_coordinates(h, [(X + 4608) / cell, (Z + 4608) / cell], order=1); Q = [(X + 4608) / 16, (Z + 4608) / 16]
    F = map_coordinates(c[0] / 63., Q, order=1); U = c[2][tuple(np.round(q).astype(int) for q in Q)]; L = map_coordinates((c[3] > 0) * 1., Q, order=1) > .5
    gx, gz = np.gradient(gaussian_filter(H, .8), S); sl = np.hypot(gx, gz); lit = np.clip((.75 + gx * .8 + gz * .8) / np.sqrt(gx ** 2 + gz ** 2 + 1), .25, 1.35)[..., None]
    mix = lambda a, b, k: a * (1 - k[..., None]) + np.array(b) * k[..., None]
    col = mix(np.zeros((n, n, 3)) + [196, 200, 150], [214, 204, 176], np.clip((H - 260) / 320, 0, 1)); col = mix(col, [176, 170, 160], np.clip((sl - .75) / .3, 0, 1)); col = mix(col, [96, 128, 82], np.clip(F * 1.25, 0, 1))
    for u, q in FIELDS.items():
        m = (U == u) & (F < .3) & (sl < .2); col[m] = col[m] * .35 + np.array(q) * .65
    G = gaussian_filter(H, 1.5); lines = np.abs((G / 50 + .5) % 1 - .5) * 50 / np.maximum(.05, np.hypot(*np.gradient(G, S))) / S; col *= 1 - .22 * np.clip(1.1 - lines, 0, 1)[..., None]
    col = col * (.45 + .6 * lit); col[L] = [112, 160, 190]
    im = Image.fromarray(np.clip(col, 0, 255).astype(np.uint8).transpose(1, 0, 2)).resize((n * UP, n * UP), Image.LANCZOS); d = ImageDraw.Draw(im); k = UP / S
    P = lambda x, z: ((x + R) * k, (z + R) * k); line = lambda q, w: np.cumsum(np.array(q).reshape(-1, w), 0) / 100
    for w in json.load(open(f'{DEST}/water.json'))['lines']:
        a = line(w['d'], 4); d.line([P(x, z) for x, z in a[:, [0, 2]]], fill=(96, 150, 186), width=5 if w['kind'] == 'river' else 2)
    net = json.load(open(f'{DEST}/roads.json'))
    for top in (0, 1):
        for r in sorted(net['roads'], key=lambda r: -list(ROADS).index(r['class'])):
            q = [P(x, z) for x, z in line(r['d'], 3)[:, [0, 2]]]; w, edge, face = ROADS[r['class']]
            if top: d.line(q, fill=face, width=w, joint='curve')
            elif edge: d.line(q, fill=edge, width=w + 2, joint='curve')
    pl = json.load(open(f'{DEST}/places.json'))
    for _, x, _, z, yaw, w, l, *_ in pl['buildings']:
        c0, s0 = np.cos(yaw), np.sin(yaw); d.polygon([P(x + u * c0 + v * s0, z - u * s0 + v * c0) for u, v in ((-w / 2, -l / 2), (w / 2, -l / 2), (w / 2, l / 2), (-w / 2, l / 2))], fill='#6b3f34')
    for q in pl['climbs']: d.line([P(x, z) for x, z in line(q['d'], 3)[:, [0, 2]]], fill='#c02020', width=3)
    text = lambda x, z, s, size, fill: d.text(P(x, z), s, font=ImageFont.truetype(FONT, size), fill=fill, anchor='mm', stroke_width=3, stroke_fill='#fbf8ee')
    for t in TOWNS: text(*t, '#1c1c1c')
    for x, z, s in WATERS: text(x, z, s, 20, '#1d4f78')
    out = sys.argv[1] if len(sys.argv) > 1 else f'{DEST}/map.webp'
    im.save(out, quality=80, method=6); print(im.size, out)


if __name__ == '__main__': main()
