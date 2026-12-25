const NAMES = ['speed', 'gravel', 'grass', 'mud', 'sand', 'hard', 'skid', 'spray', 'wade', 'wet', 'tread', 'rain', 'roof'];
const TAU = Math.PI * 2;

class Ring {
  constructor(f, q, sr) {
    const w = TAU * f / sr, r = Math.exp(-w / (2 * q));
    this.a = 2 * r * Math.cos(w); this.b = -r * r; this.g = Math.sin(w); this.y = 0; this.z = 0; this.x = 0;
  }
  run() { const y = this.x * this.g + this.a * this.y + this.b * this.z; this.x = 0; this.z = this.y; this.y = y; return y; }
}

class Band {
  constructor(f, q, sr) { this.sr = sr; this.l = 0; this.b = 0; this.set(f, q); }
  set(f, q) { this.g = Math.tan(Math.PI * Math.min(f, this.sr * 0.4) / this.sr); this.k = 1 / q; this.n = 1 / (1 + this.g * (this.g + this.k)); }
  run(x) {
    const h = (x - (this.g + this.k) * this.b - this.l) * this.n, b = this.g * h + this.b;
    this.b = this.g * h + b; const l = this.g * b + this.l; this.l = this.g * b + l;
    return b * this.k;
  }
}

class Slow {
  constructor(hz, sr) { this.k = 1 - Math.exp(-TAU * hz / sr); this.a = 0; this.b = 0; this.n = 1 / Math.sqrt(hz / sr * 5); }
  run(x) { this.a += this.k * (x - this.a); this.b += this.k * (this.a - this.b); return this.b * this.n; }
}

class GroundProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() { return NAMES.map(name => ({ name, defaultValue: 0, automationRate: 'k-rate' })); }

  constructor() {
    super();
    const sr = this.sr = sampleRate;
    this.x = 123456789;
    this.p = Object.fromEntries(NAMES.map(n => [n, 0]));
    const set = (list) => [0, 1].map(s => list.map(([f, q, g]) => ({ r: new Ring(f * (s ? 1.07 : 0.96), q, sr), g })));
    this.stones = set([[520, 2.2, 0.8], [840, 2.6, 0.9], [1250, 3, 1], [1800, 3.4, 1], [2550, 3.6, 0.9], [3600, 4, 0.7], [5200, 4, 0.5], [7400, 4, 0.3]]);
    this.tin = set([[310, 7, 0.8], [470, 9, 0.9], [760, 10, 1], [1180, 10, 0.8], [1900, 9, 0.6], [3100, 8, 0.45]]);
    const two = (f, q) => [new Band(f, q, sr), new Band(f * 1.08, q, sr)], slow = hz => [new Slow(hz, sr), new Slow(hz * 1.13, sr)];
    this.road = two(420, 0.6); this.crumb = two(1700, 0.55); this.swish = two(3300, 0.6); this.stalk = two(1100, 0.8); this.hiss = two(5200, 0.6); this.squelch = two(520, 1.1); this.scrub = two(980, 3);
    this.hum = two(90, 7); this.hum2 = two(180, 9); this.water = two(430, 0.55); this.foam = two(3800, 0.6); this.low = two(150, 0.8); this.shower = two(3400, 0.45); this.drum = two(900, 0.5);
    this.am = slow(14); this.gust = slow(3.2); this.suck = slow(7); this.slosh = slow(1.1); this.bite = slow(38);
    this.blips = Array.from({ length: 10 }, () => ({ on: false, ph: 0, f: 0, df: 0, a: 0, d: 0, l: 1, r: 1 }));
  }

  rnd() { let x = this.x; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.x = x; return (x >>> 0) / 4294967296; }

  hit(bank, amp, lo = 0, hi = 8) {
    const n = bank[0].length, i = Math.min(n - 1, lo + Math.floor(this.rnd() * (Math.min(n, hi) - lo))), pan = this.rnd(), s = this.rnd() < 0.5 ? -1 : 1;
    bank[0][i].r.x += amp * s * bank[0][i].g * (0.25 + 0.75 * pan); bank[1][i].r.x += amp * s * bank[1][i].g * (1 - 0.75 * pan);
  }

  blip(f0, f1, secs, amp) {
    const v = this.blips.find(b => !b.on);
    if (!v) return;
    const n = secs * this.sr, pan = this.rnd();
    v.on = true; v.ph = 0; v.f = f0 / this.sr; v.df = (f1 - f0) / this.sr / n; v.a = amp; v.e = 0; v.d = Math.exp(-5 / n); v.l = 0.3 + 0.7 * pan; v.r = 1 - 0.7 * pan;
  }

  process(_, outputs, params) {
    const [L, R] = outputs[0], p = this.p, sr = this.sr, N = L.length;
    for (const n of NAMES) p[n] += (params[n][0] - p[n]) * 0.12;
    const v = p.speed, roll = Math.min(1.6, v / 14), go = Math.pow(roll, 0.8), S = this;
    if (v < 0.02 && p.skid + p.spray + p.wade + p.rain < 0.002) { L.fill(0); R.fill(0); return true; }
    const f = Math.max(24, p.tread);
    for (let s = 0; s < 2; s++) { S.hum[s].set(f * (s ? 1.01 : 1), 7); S.hum2[s].set(f * 2 * (s ? 1.01 : 1), 9); S.scrub[s].set((760 + 25 * v) * (s ? 1.06 : 1), 2.6); }
    const dry = 1 - 0.65 * p.wet, stoneRate = (p.gravel * (6 + 120 * v) * dry + p.spray * 420) / sr, big = p.gravel * v * 0.9 * dry / sr, stoneAmp = 0.34 * (0.35 + 0.65 * go) * (1 - 0.45 * Math.min(1, roll)), top = 8 - Math.round(3 * Math.min(1, roll));
    const mudRate = p.mud * (1.2 + 2.6 * Math.min(6, v)) * (v > 0.05 ? 1 : 0) / sr, bubRate = (p.wade * (7 + 24 * Math.min(4, v)) + p.wet * p.gravel * v * 0.6) / sr, dropIn = p.roof * p.rain * 1700 / sr, dropOut = p.rain * (1 - p.roof) * 260 / sr;
    const gRoad = (p.gravel * 0.52 + p.hard * 0.16 + p.sand * 0.22 + p.grass * 0.16 + p.mud * 0.2) * Math.pow(roll, 1.25), gCrumb = p.gravel * dry * 0.13 * Math.pow(roll, 1.1), gSwish = p.grass * 0.26 * go, gStalk = p.grass * 0.16 * go, gHiss = (p.sand * 0.14 + p.wet * (p.hard + p.gravel) * 0.16) * go + p.spray * p.sand * 0.12;
    const gHum = (p.hard + p.gravel * 0.22 * (1 - p.wet)) * Math.pow(roll, 1.5) * 0.9, gMud = p.mud * (0.2 * go + 0.3 * p.skid), gScrub = p.skid * p.hard * 0.55, gWater = p.wade * (0.1 + 0.75 * go), gRain = p.rain * (1 - p.roof) * 0.1, gDrum = p.rain * p.roof * 0.2, gLow = Math.pow(roll, 1.3) * 0.42 * (p.gravel + p.hard * 0.7 + p.grass * 0.8 + p.sand * 0.7 + p.mud * 0.6);
    for (let i = 0; i < N; i++) {
      if (this.rnd() < stoneRate) { const u = this.rnd(); this.hit(this.stones, stoneAmp * Math.min(1.9, 0.16 / (u + 0.05)), 1, top); }
      if (big > 0 && this.rnd() < big) this.hit(this.stones, 0.75 * stoneAmp * (0.8 + this.rnd()), 0, 3);
      if (mudRate > 0 && this.rnd() < mudRate) { const f0 = 90 + 150 * this.rnd(); this.blip(f0, f0 * (1.5 + 1.6 * this.rnd()), 0.035 + 0.06 * this.rnd(), 0.16 * (0.3 + this.rnd()) * p.mud); }
      if (bubRate > 0 && this.rnd() < bubRate) { const f0 = 170 + 620 * this.rnd() * this.rnd(); this.blip(f0, f0 * (1.2 + 0.9 * this.rnd()), 0.02 + 0.04 * this.rnd(), 0.15 * (0.2 + this.rnd()) * Math.min(1, p.wade + 0.4 * p.wet)); }
      if (dropIn > 0 && this.rnd() < dropIn) { const u = this.rnd(); this.hit(this.tin, 0.07 * Math.min(4, 0.2 / (u + 0.05))); }
      if (dropOut > 0 && this.rnd() < dropOut) { const u = this.rnd(); this.hit(this.stones, 0.035 * Math.min(4, 0.2 / (u + 0.05)), 4); }
      const wl = this.rnd() * 2 - 1, wr = this.rnd() * 2 - 1;
      let l = 0, r = 0;
      for (let s = 0; s < 2; s++) {
        const n = s ? wr : wl, m = s ? wl : wr;
        const am = Math.max(0, 1 + 0.7 * S.am[s].run(m)), gust = Math.max(0, 1 + 0.8 * S.gust[s].run(n)), bite = Math.max(0, 1 + 0.9 * S.bite[s].run(m)), wash = Math.max(0, 1 + 1.7 * S.slosh[s].run(n)), suck = Math.max(0, S.suck[s].run(m));
        let y = S.road[s].run(n) * gRoad * am + S.low[s].run(m) * gLow * (0.6 + 0.4 * am) + S.crumb[s].run(m) * gCrumb * bite;
        y += S.swish[s].run(n) * gSwish * gust * (0.6 + 0.4 * bite) + S.stalk[s].run(m) * gStalk * bite * gust + S.hiss[s].run(n) * gHiss * (0.7 + 0.3 * gust);
        y += (S.hum[s].run(m) + 0.5 * S.hum2[s].run(n)) * gHum;
        y += S.squelch[s].run(n) * gMud * (0.35 + 1.3 * suck) + S.scrub[s].run(m) * gScrub * (0.5 + 0.5 * bite);
        y += (S.water[s].run(n) * (0.5 + 0.6 * bite) + S.foam[s].run(m) * 0.22) * gWater * (0.25 + 0.75 * wash);
        y += S.shower[s].run(n) * gRain + S.drum[s].run(m) * gDrum * (0.6 + 0.4 * bite);
        for (const k of S.stones[s]) y += k.r.run();
        for (const k of S.tin[s]) y += k.r.run();
        if (s) r = y; else l = y;
      }
      for (const b of this.blips) if (b.on) {
        b.ph += b.f; b.f += b.df; b.e += 0.02 * (b.a - b.e); b.a *= b.d;
        const y = Math.sin(TAU * b.ph) * b.e; l += y * b.l; r += y * b.r;
        if (b.a < 0.0006) b.on = false;
      }
      L[i] = l / (1 + Math.abs(l) * 0.5); R[i] = r / (1 + Math.abs(r) * 0.5);
    }
    return true;
  }
}

registerProcessor('ground', GroundProcessor);
