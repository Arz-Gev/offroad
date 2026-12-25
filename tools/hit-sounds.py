import subprocess, sys, os
import numpy as np

SR = 44100
src, out = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'public/sfx/hits'
CUTS = {
    'body-1': (798843, 0.0, 0.8), 'body-2': (798843, 1.44, 0.8), 'body-3': (798843, 4.92, 0.8), 'body-4': (798843, 7.92, 0.8), 'body-5': (798843, 15.45, 0.95), 'body-6': (798843, 17.66, 0.95),
    'crash-out': (346299, 3.6, 2.0), 'crash-in-1': (346300, 3.58, 1.6), 'crash-in-2': (449062, 0.6, 0.62),
    'metal-1': (545544, 6.7, 0.5), 'metal-2': (545544, 13.27, 0.5), 'metal-3': (545544, 18.68, 0.6),
    'wood-1': (584891, 3.88, 0.6), 'wood-2': (584891, 7.26, 0.6), 'wood-3': (584891, 8.53, 0.6), 'crack': (164472, 0.0, 0.6),
    'earth-1': (392008, 12.8, 0.45), 'earth-2': (392008, 17.9, 0.45), 'earth-3': (504626, 0.38, 0.45),
}
LOOPS = {'scrape-metal': (385939, 0.35, 3.3, 0.35), 'scrape-stone': (545544, 2.6, 2.5, 0.3)}
CRANKS = {'crank-petrol': (521857, 0.12, 3.62, 0, 0), 'crank-diesel': (478133, 0.575, 0.97, 0.38, 0.55), 'crank-heavy': (435656, 0.125, 1.62, 0.5, 1.05)}


def load(i, a, n):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(a), '-t', str(n), '-i', f'{src}/{i}.ogg', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def onset(x):
    e = np.abs(x)
    k = int(np.argmax(e > 0.18 * e.max()))
    return x[max(0, k - int(0.002 * SR)):]


def save(name, x, peak):
    x = x - x.mean()
    x *= peak / np.abs(x).max()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '112k', f'{out}/{name}.mp3'], input=x.astype(np.float32).tobytes(), check=True)
    print(name, round(len(x) / SR, 2), 's', 'rms', round(20 * np.log10(np.sqrt((x ** 2).mean())), 1), 'dB')


os.makedirs(out, exist_ok=True)
for name, (i, a, n) in CUTS.items():
    x = onset(load(i, a, n))
    f = int(0.35 * len(x))
    x[-f:] *= np.cos(np.linspace(0, np.pi / 2, f)) ** 2
    save(name, x, 0.9)
for name, (i, a, n, fade) in LOOPS.items():
    x = load(i, a, n)
    f = int(fade * SR)
    e = np.sqrt(np.convolve(x ** 2, np.ones(SR // 5) / (SR // 5), 'same')) + 1e-4
    x = x / e * e.mean()
    w = np.linspace(0, np.pi / 2, f)
    x[:f] = x[:f] * np.sin(w) + x[-f:] * np.cos(w)
    save(name, x[:-f], 0.8)
for name, (i, a, n, at, beat) in CRANKS.items():
    x = load(i, a, n)
    f, L = int(0.03 * SR), int(3.7 * SR)
    w = np.linspace(0, np.pi / 2, f)
    while beat and len(x) < L:
        seg = load(i, a + at, beat + 0.03)
        x[-f:] = x[-f:] * np.cos(w) + seg[:f] * np.sin(w)
        x = np.concatenate([x, seg[f:]])
    save(name, x, 0.8)
