const TAKES = { body: 4, big: 2, metal: 3, wood: 3, earth: 3, 'crash-in': 2 };
const FILES = ['body-1', 'body-2', 'body-3', 'body-4', 'body-5', 'body-6', 'crash-out', 'crash-in-1', 'crash-in-2', 'metal-1', 'metal-2', 'metal-3', 'wood-1', 'wood-2', 'wood-3', 'crack',
  'earth-1', 'earth-2', 'earth-3', 'scrape-metal', 'scrape-stone', 'crank-petrol', 'crank-diesel', 'crank-heavy'];
const COOL = 0.09;
const sstep = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rand = (a, b) => a + Math.random() * (b - a);

export class HitSounds {
  constructor(ctx, out, echo) {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.cut = ctx.createBiquadFilter(); this.cut.type = 'lowpass'; this.cut.frequency.value = 16000; this.cut.Q.value = 0.5;
    this.send = ctx.createGain(); this.send.gain.value = 0.22;
    this.bus.connect(this.cut).connect(out);
    this.cut.connect(this.send).connect(echo);
    this.buffers = {};
    this.last = {};
    this.took = {};
    this.time = 0;
    this.crank = null;
  }

  async load(base) {
    await Promise.all(FILES.map(async n => {
      try { this.buffers[n] = await this.ctx.decodeAudioData(await (await fetch(`${base}sfx/hits/${n}.mp3`)).arrayBuffer()); } catch (e) { console.warn('hits: no', n, e); }
    }));
    this.rubs = ['scrape-metal', 'scrape-stone'].map(n => {
      const b = this.buffers[n];
      if (!b) return null;
      const src = this.ctx.createBufferSource(), lp = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      src.buffer = b; src.loop = true; src.loopStart = 0.05; src.loopEnd = b.duration - 0.05;
      lp.type = 'lowpass'; lp.frequency.value = 5000; g.gain.value = 0;
      src.connect(lp).connect(g).connect(this.bus); src.start();
      return { src, lp, g };
    });
  }

  take(kind) {
    const n = TAKES[kind];
    let k = 1 + Math.floor(Math.random() * n);
    if (k === this.took[kind]) k = k % n + 1;
    this.took[kind] = k;
    return kind === 'big' ? `body-${4 + k}` : `${kind}-${k}`;
  }

  voice(out, name, g, rate, cut, delay = 0) {
    const b = this.buffers[name];
    if (!b || g < 0.004) return;
    const ctx = this.ctx, src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), v = ctx.createGain();
    src.buffer = b; src.playbackRate.value = rate * rand(0.95, 1.05);
    lp.type = 'lowpass'; lp.Q.value = 0.5; lp.frequency.value = Math.min(18000, cut);
    v.gain.value = g;
    src.connect(lp).connect(v).connect(out);
    src.start(ctx.currentTime + delay);
    src.onended = () => v.disconnect();
  }

  hit(e, { inside, far, pan, mass }) {
    const was = this.last[e.kind], s = e.s;
    if (was && this.time - was.t < COOL && s < was.s * 1.5) return;
    const body = this.last.body;
    if (e.kind === 'frame' && body && this.time - body.t < 0.07 && s < body.s * 1.4) return;
    this.last[e.kind] = { t: this.time, s };
    const out = this.ctx.createStereoPanner(), k = Math.min(1.1, Math.max(0.72, Math.pow(1900 / mass, 0.14)));
    out.pan.value = pan; out.connect(this.bus);
    setTimeout(() => out.disconnect(), 4000);
    const g = Math.min(1.05, 0.38 * Math.log2(1 + s / 1.2)) * far, hard = e.mat === 'hard' || e.mat === 'metal';
    const V = (...a) => this.voice(out, ...a), panel = this.take(s > 3.5 ? 'big' : 'body');
    if (e.kind === 'body') {
      V(panel, g * (e.mat === 'soft' ? 0.65 : 1), k, 900 + 1500 * s);
      if (hard) V(this.take('metal'), g * 0.45 * sstep(s, 0.5, 2), 0.9 * k, 2500 + 700 * s);
      if (e.mat === 'metal') V(this.take('body'), g * 0.6, 1.16 * k, 3000 + 1000 * s, 0.014);
      if (e.mat === 'wood') { V(this.take('wood'), g * 0.95, 0.84, 6000); V('crack', g * 0.55 * sstep(s, 2.5, 6), 0.8, 9000, 0.01); }
      if (e.mat === 'soft') V(this.take('earth'), g * 0.9, 0.85, 1500 + 900 * s);
      const c = sstep(s, 2.6, 9) * far;
      V(inside ? this.take('crash-in') : 'crash-out', 0.8 * c, k, 16000);
    } else if (e.kind === 'gear' || e.kind === 'frame') {
      const low = e.kind === 'frame' ? 0.55 : 0.32;
      if (hard) V(this.take('metal'), g * 0.8, 0.68 * k, 1800 + 900 * s);
      else V(this.take(e.mat === 'wood' ? 'wood' : 'earth'), g * 0.8, 0.8, 900 + 700 * s);
      V(panel, g * low, 0.86 * k, 380 + 90 * s);
    } else if (e.kind === 'side') {
      V(this.take('earth'), g * 0.5, 0.8, 900);
      V(panel, g * 0.3, 0.85 * k, 320);
    } else if (e.kind === 'tyre') {
      V(this.take('earth'), g * 0.5, 0.7 * k, 300 + 110 * s);
      V(panel, g * 0.22, 0.8 * k, 240);
    } else {
      V(panel, g * 0.5, 0.78 * k, 420 + 60 * s);
      V(this.take('metal'), g * 0.16, 0.55 * k, 1100 + 200 * s);
    }
  }

  starter(on, kind, rate) {
    const c = this.crank, ctx = this.ctx, t = ctx.currentTime;
    if (on && !c && this.buffers[`crank-${kind}`]) {
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = this.buffers[`crank-${kind}`]; src.playbackRate.value = rate;
      g.gain.value = 0.62;
      src.connect(g).connect(this.bus); src.start();
      src.onended = () => g.disconnect();
      this.crank = { src, g };
    } else if (c && on) c.src.playbackRate.setTargetAtTime(rate, t, 0.08);
    else if (c) {
      c.src.playbackRate.setTargetAtTime(rate * 1.12, t, 0.05);
      c.g.gain.setTargetAtTime(0, t, 0.055);
      c.src.stop(t + 0.4);
      this.crank = null;
    }
  }

  update(dt, v, { inside, far, muted, panOf }) {
    this.time += dt;
    const t = this.ctx.currentTime, H = v.hits;
    this.bus.gain.setTargetAtTime(muted ? 0 : 1, t, 0.03);
    this.cut.frequency.setTargetAtTime(inside ? 2600 : 16000, t, 0.03);
    this.send.gain.setTargetAtTime(inside ? 0.05 : 0.22, t, 0.05);
    for (const e of H.take()) this.hit(e, { inside, far, pan: panOf(e), mass: v.totalMass });
    if (!this.rubs) return;
    const r = H.rub, kw = x => Math.sqrt(x / 1000), rate = 0.72 + 0.5 * Math.min(1, r.speed / 14), hard = kw(r.hard), wood = kw(r.wood), soft = kw(r.soft);
    const set = (c, g, f) => { if (c) { c.g.gain.setTargetAtTime(g * far, t, 0.035); c.src.playbackRate.setTargetAtTime(rate, t, 0.05); c.lp.frequency.setTargetAtTime(f, t, 0.05); } };
    set(this.rubs[0], Math.min(0.75, 0.11 * hard + 0.06 * wood), hard > wood ? 2500 + 500 * hard : 1500);
    set(this.rubs[1], Math.min(0.7, 0.06 * hard + 0.09 * wood + 0.1 * soft), hard > soft ? 7000 : 2200);
  }
}
