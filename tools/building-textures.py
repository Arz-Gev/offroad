import os, sys, numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'built')
LAYERS = [
    ('plaster', 'plastered_wall', dict(grey=1, lum=.74)), ('old', 'concrete_wall_003', dict(grey=.45, lum=.62)), ('brick', 'brick_wall_006', dict(grey=.12)), ('stone', 'stone_wall', dict(grey=.35)),
    ('slab', 'rustic_stone_wall_02', dict(grey=.2)), ('concrete', 'concrete_wall_008', dict(grey=.6, lum=.5)), ('tile', 'clay_roof_tiles_03', dict(grey=.25)), ('worn_tile', 'roof_09', dict(grey=.2)),
    ('slate', 'roof_slates_03', dict(grey=.2)), ('shingle', 'roof_slates_02', dict(grey=.2)), ('sheet', 'box_profile_metal_sheet', dict(grey=1, lum=.62)), ('iron', 'worn_corrugated_iron', dict(grey=.2)),
    ('board', 'brown_planks_03', dict(grey=.2)), ('siding', 'weathered_brown_planks', dict(grey=.2)), ('paint', 'wood_planks_grey', dict(grey=1, lum=.62)), ('cobble', 'cobblestone_floor_08', dict(grey=.25)), ('paving', 'concrete_pavement', dict(grey=.4)),
]
os.makedirs(OUT, exist_ok=True)
to_lin = lambda v: np.where(v <= .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4)
to_srgb = lambda v: np.where(v <= .0031308, v * 12.92, 1.055 * np.maximum(v, 1e-9) ** (1 / 2.4) - .055)
for name, src, o in LAYERS:
    read = lambda k: np.asarray(Image.open(f'{SRC}/{src}_{k}.jpg').convert('RGB').resize((1024, 1024), Image.LANCZOS), np.float32) / 255
    a, n, m = to_lin(read('diff')), read('nor_gl'), read('arm')
    l = (a * [.2126, .7152, .0722]).sum(-1, keepdims=True); a = a + (l - a) * o.get('grey', 0)
    if 'lum' in o: a *= to_lin(np.float32(o['lum'])) / a.mean((0, 1)).dot([.2126, .7152, .0722])
    a *= .55 + .45 * m[..., :1]
    Image.fromarray((np.clip(to_srgb(a), 0, 1) * 255 + .5).astype(np.uint8)).save(f'{OUT}/{name}-a.avif', quality=62, speed=4)
    q = np.dstack([n[..., 0], n[..., 1], m[..., 1]]); Image.fromarray((q * 255 + .5).astype(np.uint8)).resize((512, 512), Image.LANCZOS).save(f'{OUT}/{name}-n.avif', quality=60, speed=4, subsampling='4:4:4')
    print(name, a.mean((0, 1)).round(3), m[..., 1].mean().round(2), os.path.getsize(f'{OUT}/{name}-a.avif') // 1024, os.path.getsize(f'{OUT}/{name}-n.avif') // 1024)
