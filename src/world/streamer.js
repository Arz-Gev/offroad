import { WINDOW_STEP, Terrain } from './terrain.js';
import { ORIGIN } from './origin.js';
import { runAll } from './slices.js';

const TRIGGER = 150;

export class Streamer {
  constructor(seed, hooks, { worker, Land = Terrain, init = {} } = {}) {
    this.hooks = hooks;
    this.Land = Land;
    this.worker = worker || new Worker(new URL('./windowWorker.js', import.meta.url), { type: 'module' });
    this.calls = new Map();
    this.nextId = 1;
    this.worker.onmessage = (e) => {
      const m = e.data, key = m.type === 'spawn' ? 'spawn' : m.id, c = this.calls.get(key);
      if (!c) return;
      this.calls.delete(key);
      if (m.type === 'error') c.reject(new Error(m.message)); else c.resolve(m);
    };
    this.worker.onerror = (e) => { for (const c of this.calls.values()) c.reject(e); this.calls.clear(); };
    this.spawn = this.call({ type: 'init', seed, ...init }, 'spawn').then(m => m.spawn);
    this.inFlight = null;
    this.job = null;
    this.trash = [];
    this.gen = 0;
    this.travelling = false;
    this.windows = 0;
    this.lastTimes = null;
    this.stats = { steps: [], swap: 0 };
  }

  call(msg, key) {
    const id = key ?? this.nextId++;
    return new Promise((resolve, reject) => { this.calls.set(id, { resolve, reject }); this.worker.postMessage({ ...msg, id }); });
  }
  build(ox, oz) { return this.call({ type: 'window', ox, oz }).then(m => m.win); }
  sitesNear(x, z, r) { return this.call({ type: 'sites', x, z, r }).then(m => m.sites); }

  static snap(v) { return Math.round(v / WINDOW_STEP) * WINDOW_STEP; }

  async first(x, z) {
    const win = await this.build(Streamer.snap(x), Streamer.snap(z));
    this.lastTimes = win.times;
    this.windows++;
    return win;
  }

  update(lx, lz) {
    if (this.trash.length) { this.trash.pop()(); return; }
    if (this.travelling) return;
    if (this.job) { this.stepJob(); return; }
    if (this.inFlight) return;
    const tx = Math.abs(lx) > TRIGGER ? Streamer.snap(lx) : 0, tz = Math.abs(lz) > TRIGGER ? Streamer.snap(lz) : 0;
    if (!tx && !tz) return;
    const ox = ORIGIN.x + tx, oz = ORIGIN.z + tz, gen = this.gen;
    this.inFlight = { ox, oz, gen };
    this.build(ox, oz).then(win => {
      this.inFlight = null;
      if (gen !== this.gen) return;
      const terrain = this.Land.fromData(win);
      this.job = { terrain, win, steps: this.hooks.prepare(terrain, win), k: 0, gen, ms: [] };
    }, err => { console.warn('window', err); this.inFlight = null; });
  }

  stepJob() {
    const j = this.job;
    if (j.gen !== this.gen) { this.cancel(); return; }
    if (j.k < j.steps.length) {
      const t0 = performance.now();
      if (j.steps[j.k]() !== false) j.k++;
      j.ms.push(Math.round((performance.now() - t0) * 10) / 10);
      return;
    }
    if (this.holdSwap) return;
    this.job = null;
    const t0 = performance.now();
    this.swap(j.terrain, j.win);
    this.stats = { steps: j.ms, swap: Math.round((performance.now() - t0) * 10) / 10 };
  }

  cancel() {
    if (!this.job) return;
    this.job = null;
    this.hooks.drop?.();
  }

  swap(terrain, win) {
    const dx = win.ox - ORIGIN.x, dz = win.oz - ORIGIN.z;
    this.trash.push(...this.hooks.apply(terrain, win, dx, dz));
    this.lastTimes = win.times;
    this.windows++;
  }

  async goTo(x, z) {
    const gen = ++this.gen;
    this.cancel();
    this.travelling = true;
    try {
      const win = await this.build(Streamer.snap(x), Streamer.snap(z));
      if (gen !== this.gen) return null;
      const terrain = this.Land.fromData(win);
      runAll(this.hooks.prepare(terrain, win));
      this.swap(terrain, win);
    } finally { if (gen === this.gen) this.travelling = false; }
    return { x: x - ORIGIN.x, z: z - ORIGIN.z };
  }

  get busy() { return !!(this.inFlight || this.job); }
}
