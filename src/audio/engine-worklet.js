class Biquad {
  constructor() { this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0; this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; }
  bandpass(f, q, sr) {
    const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr, a = Math.sin(w) / (2 * q), c = Math.cos(w), n = 1 + a;
    this.b0 = a / n; this.b1 = 0; this.b2 = -a / n; this.a1 = -2 * c / n; this.a2 = (1 - a) / n;
  }
  highpass(f, q, sr) {
    const w = 2 * Math.PI * f / sr, a = Math.sin(w) / (2 * q), c = Math.cos(w), n = 1 + a;
    this.b0 = (1 + c) / 2 / n; this.b1 = -(1 + c) / n; this.b2 = this.b0; this.a1 = -2 * c / n; this.a2 = (1 - a) / n;
  }
  lowpass(f, q, sr) {
    const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr, a = Math.sin(w) / (2 * q), c = Math.cos(w), n = 1 + a;
    this.b0 = (1 - c) / 2 / n; this.b1 = (1 - c) / n; this.b2 = this.b0; this.a1 = -2 * c / n; this.a2 = (1 - a) / n;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

class Line {
  constructor(n) { this.n = Math.max(2, Math.round(n)); this.b = new Float32Array(this.n); this.p = 0; }
  out() { return this.b[this.p]; }
  put(x) { this.b[this.p] = x; this.p = this.p + 1 === this.n ? 0 : this.p + 1; }
}

class HotPipe {
  constructor(n) { this.n = Math.max(8, n); this.b = new Float32Array(1024); this.p = 0; this.y = 0; }
  put(x) { this.b[this.p] = x; this.p = (this.p + 1) & 1023; }
  out(steep) {
    const s = this.y * steep, d = this.n * (1 - (s > 0.35 ? 0.35 : s < -0.12 ? -0.12 : s));
    const i = d | 0, f = d - i, b = this.b, a = b[(this.p - i) & 1023];
    return this.y = a + (b[(this.p - i - 1) & 1023] - a) * f;
  }
}

class Mode {
  constructor(f, q, sr) {
    const w = 2 * Math.PI * Math.min(f, sr * 0.4) / sr, r = Math.exp(-w / (2 * q));
    this.a = 2 * r * Math.cos(w); this.b = -r * r; this.g = Math.sin(w); this.y = 0; this.z = 0;
  }
  run(x) { const y = x * this.g + this.a * this.y + this.b * this.z; this.z = this.y; this.y = y; return y; }
}

const N_TAB = 1024, X_MAX = 9;
const blowTab = (p) => Float32Array.from({ length: N_TAB + 2 }, (_, i) => { const x = i / N_TAB * X_MAX; return Math.pow(x * Math.exp(1 - x), p); });
const SOFT = blowTab(2.4), HARD = blowTab(1.15);
const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const MIX = { pulses: 4.2, valve: 0.2, jet: 0.055, knock: 0.13, rattle: 34, click: 0.13, intake: 2.4, suck: 0.35, fan: 1.4, gear: 2, whistle: 3, whoosh: 1.8 };

class GasSynth {
  constructor(sr, spec) {
    this.sr = sr; this.s = spec;
    this.x = 987654321;
    this.phase = 0; this.rpm = 0; this.load = 0; this.thr = 0; this.k = 0;
    const n = this.n = spec.bank.length, E = spec.exhaust, hot = 540, warm = 460;
    const gap = i => { let g = 1; while (g < n && spec.bank[(i - g + n) % n] !== spec.bank[i]) g++; return g * 720 / n; };
    const even = 720 / spec.bank.filter(b => b === spec.bank[0]).length;
    this.cyl = spec.bank.map((b, i) => ({
      b, off: spec.off ? spec.off[i] : i / n, last: 0, open: false, tk: 0, fired: false, amp: 0, inn: 0,
      gain: (1 + (this.rnd() * 2 - 1) * (spec.uneven ?? 0.07)) * (1 - (spec.crowd ?? 0) * 0.5 * (even / gap(i) - 1)) * (spec.bankGain ? spec.bankGain[b] : 1), delay: Math.round((E.runner[i % E.runner.length]) / hot * sr),
      w: Array.from({ length: 16 }, (_, j) => (0.35 + 0.9 * this.rnd()) * ((i + j) & 1 ? -1 : 1)),
    }));
    this.banks = E.front.map(L => ({ ring: new Float32Array(512), f: new HotPipe(L / hot * sr), b: new Line(L / hot * sr), lp: 0, y: 0, hp: 0 }));
    this.rp = 0;
    const kLp = f => 1 - Math.exp(-2 * Math.PI * f / sr);
    this.sys = Array.from({ length: E.systems }, (_, i) => ({
      seg: E.chain.map(([L, A, cut, g]) => ({ A, f: new Line(L * (i ? 1.07 : 1) / warm * sr), b: new Line(L * (i ? 1.07 : 1) / warm * sr), k: kLp(cut), g, lf: 0, lb: 0, of: 0, ob: 0 })),
      kr: kLp(E.open ?? 1900), lr: 0, u: 0, mean: 0, nz: 0, nz2: 0,
    }));
    this.r = this.sys[0].seg.map((s, i, a) => (i + 1 < a.length ? (s.A - a[i + 1].A) / (s.A + a[i + 1].A) : 0));
    this.kHiss = kLp(E.hissHz ?? 2600); this.kHiss2 = kLp(260);
    const M = spec.engine;
    const K = M.knock, nk = K ? 14 : 0;
    this.knock = Array.from({ length: nk }, (_, j) => {
      const f = K.band[0] * Math.pow(K.band[1] / K.band[0], (j + 0.15 + 0.7 * this.rnd()) / nk), d = Math.log2(f / K.peak);
      return { m: new Mode(f, (K.q ?? 16) * (0.8 + 0.4 * this.rnd()), sr), g: Math.exp(-d * d * (d < 0 ? 0.9 : 0.42)) * 0.55 };
    });
    this.tick = (M.ticks?.modes || [[3100, 9, 0.7], [4700, 11, 0.6], [6900, 12, 0.35]]).map(([f, q, g]) => ({ m: new Mode(f, q, sr), g }));
    this.burst = 0; this.bs = 0; this.bw = this.cyl[0].w; this.bn = 0; this.clicks = 0; this.cn = 0;
    this.burstDec = Math.exp(-1 / ((M.knock?.len ?? 0.0005) * sr)); this.clickDec = Math.exp(-1 / (0.00025 * sr));
    this.nzHp = new Biquad(); this.nzHp.bandpass(M.knock?.rattle ?? 3200, 0.7, sr);
    this.inA = new Biquad(); this.inB = new Biquad(); this.inN = new Biquad();
    const I = M.intake; this.inA.bandpass(I.f[0], I.q[0], sr); this.inB.bandpass(I.f[1], I.q[1], sr); this.inN.bandpass(I.hiss ?? 1500, 0.8, sr);
    this.fanN = new Biquad(); this.fanN.bandpass(700, 0.6, sr); this.fanT = new Biquad();
    this.gearB = new Biquad(); this.gearC = new Biquad(); this.turB = new Biquad(); this.turC = new Biquad(); this.turH = new Biquad(); this.turH.bandpass(4200, 0.6, sr);
    this.bov = 0; this.bovF = new Biquad(); this.bovF.bandpass(2300, 0.9, sr); this.spool = 0; this.lastThr = 0;
    this.bay = new Biquad(); this.bay.lowpass(M.bay ?? 6500, 0.6, sr);
    this.hpE = new Biquad(); this.hpE.highpass(55, 0.7, sr);
    this.hpX = new Biquad(); this.hpX.highpass(E.hp ?? 28, 0.7, sr); this.hpX2 = new Biquad(); this.hpX2.highpass(E.hp ?? 28, 0.7, sr);
    this.lpX = new Biquad(); this.lpX.lowpass(E.top ?? 7000, 0.6, sr);
    this.breath = 0; this.breathT = 0; this.breathA = 1; this.wander = 0; this.wanderT = 0; this.bodyL = 0; this.bodyM = 0;
    this.filters();
  }

  rnd() { let x = this.x; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.x = x; return (x >>> 0) / 4294967296; }

  filters() {
    const M = this.s.engine, r = Math.max(this.rpm, 60) / 60, sr = this.sr;
    this.level = Math.pow((this.s.idle * 1.2 + this.rpm) / (this.s.idle * 1.2 + this.s.red), -0.7);
    if (M.fan) this.fanT.bandpass(Math.max(30, r * M.fan.ratio * M.fan.blades), 5, sr);
    if (M.gear) { this.gearB.bandpass(Math.max(60, r * M.gear.z), 26, sr); this.gearC.bandpass(Math.max(120, r * M.gear.z * 2), 30, sr); }
    if (M.turbo) {
      const f = M.turbo.f[0] + (M.turbo.f[1] - M.turbo.f[0]) * Math.pow(this.spool, 0.7);
      this.turB.bandpass(f, 42, sr); this.turC.bandpass(f * 2.03, 38, sr);
    }
  }

  fire(c, running, rpm) {
    const S = this.s, K = S.engine.knock;
    c.fired = running > 0.999 || (running > 0 && this.rnd() < running);
    if (!c.fired) return;
    if (K) {
      const calm = 1 - 0.45 * clamp01((rpm - 900) / 2400), hard = 0.75 + 0.35 * this.load, lift = this.load < 0.02 && rpm > 1100 ? 0.25 : 1;
      this.burst += K.a * MIX.knock * calm * hard * lift * (0.55 + 0.9 * this.rnd()) * c.gain * (running < 0.999 ? 1.8 : 1);
      this.bw = c.w;
    }
  }

  evo(c, running, rpm) {
    const S = this.s, l = this.load;
    let a;
    if (c.fired) {
      a = S.idleP + (1 - S.idleP) * Math.pow(l, 0.85);
      const j = (S.jitter ?? 0.1) * (1 - 0.65 * clamp01((rpm - 700) / 1800)) + 0.045;
      a *= c.gain * (1 + (this.rnd() * 2 - 1) * j);
      if (l < 0.03 && this.thr < 0.03 && rpm > S.idle + 500) {
        a = S.pump * (0.8 + 0.4 * this.rnd());
        if (S.pop && this.rnd() < S.pop * Math.min(1, (rpm - S.idle - 500) / 1800)) a = 0.3 + 0.9 * this.rnd() * this.rnd();
      }
      if (running < 0.999) a *= 1.9 + 0.7 * this.rnd();
      a *= 1 - 0.22 * clamp01(this.banks[c.b].y);
    } else a = 0.05 * c.gain * Math.min(1, rpm / 150);
    c.amp = a;
  }

  render(ex, en, body, params) {
    const S = this.s, E = S.exhaust, M = S.engine, sr = this.sr, N = ex.length;
    const rpmT = params.rpm[0], loadT = params.load[0], thrT = params.throttle[0], running = params.running[0];
    const cyl = this.cyl, banks = this.banks, sys = this.sys, nB = banks.length, nS = sys.length, r = this.r, last = r.length - 1;
    const T = M.turbo, I = M.intake, perSys = nB / nS;
    for (let i = 0; i < N; i++) {
      this.rpm += (rpmT - this.rpm) * 0.0015;
      this.load += (loadT - this.load) * 0.002;
      this.thr += (thrT - this.thr) * 0.002;
      if ((this.k++ & 127) === 0) {
        if (T) {
          const want = clamp01(Math.pow(clamp01(this.load), 0.8) * Math.min(1.15, this.rpm / T.full)) * running, up = want > this.spool;
          this.spool += (want - this.spool) * (128 / sr) / (up ? T.lag : T.lag * 0.7);
          if (T.bov && this.lastThr - this.thr > 0.012 && this.spool > 0.35 && this.bov < 0.05) this.bov = this.spool * T.bov;
          this.lastThr += (this.thr - this.lastThr) * 0.04;
        }
        this.filters();
      }
      if ((this.k & 4095) === 0) this.breathT = this.rnd() * 2 - 1;
      this.breath += (this.breathT - this.breath) * 0.0004; this.breathA = 1 + this.breath * 0.11;
      if ((this.k & 2047) === 0) this.wanderT = (this.rnd() * 2 - 1) * (S.wander ?? 14) * Math.max(0, 1 - this.load * 3);
      this.wander += (this.wanderT - this.wander) * 0.00006;
      const ripple = (S.ripple ?? 0.012) * Math.min(1.5, 640000 / Math.max(90000, this.rpm * this.rpm));
      const rpm = Math.max(0, (this.rpm + (running > 0.99 ? this.wander : 0)) * (1 + ripple * Math.sin(2 * Math.PI * this.n * this.phase)));
      this.phase += rpm / 120 / sr;
      if (this.phase >= 1) this.phase -= 1;
      const width = E.width + rpm * 0.0042, iw = N_TAB / X_MAX / width, hard = clamp01(0.15 + this.load * 1.1), disp = (0.05 + 0.2 * Math.min(1, rpm / 5000)) * (0.25 + 0.75 * this.load);
      let inn = 0, jet = 0, torque = 0;
      for (let q = 0; q < this.n; q++) {
        const c = cyl[q];
        let a = this.phase - c.off;
        if (a < 0) a += 1;
        a *= 720;
        if (a < c.last - 360) { this.fire(c, running, rpm); c.open = false; }
        c.last = a;
        if (a < 90) torque += c.fired ? (1 - a / 90) * a * 0.044 * (0.2 + 0.8 * this.load) : 0;
        if (a > E.evo) {
          if (!c.open) { this.evo(c, running, rpm); c.open = true; }
          let flow = 0;
          const x = (a - E.evo) * iw;
          if (x < N_TAB) {
            const j = x | 0, f = x - j, sf = SOFT[j] + (SOFT[j + 1] - SOFT[j]) * f, hd = HARD[j] + (HARD[j + 1] - HARD[j]) * f;
            flow = c.amp * (sf + (hd - sf) * hard);
            jet += flow * flow;
          }
          if (a > 190 && a < 380) { const z = Math.sin(Math.PI * (a - 190) / 190); flow += disp * z * z; }
          banks[c.b].ring[(this.rp + c.delay) & 511] += flow;
          if (a > 365 && a < 590) {
            if (a < 372) c.inn = 0.9 + 0.2 * this.rnd();
            const z = Math.sin(Math.PI * (a - 365) / 225);
            inn += z * z * c.inn * c.gain;
          }
          if (a > 383 && c.tk === 0) { c.tk = 1; this.clicks += 0.5 + 0.7 * this.rnd(); }
          if (a > 592 && c.tk === 1) { c.tk = 2; this.clicks += 0.5 + 0.9 * this.rnd(); }
        } else c.tk = 0;
      }
      const n1 = this.rnd() * 2 - 1, n2 = this.rnd() * 2 - 1;
      let out = 0;
      for (let b = 0; b < nB; b++) {
        const B = banks[b], inflow = B.ring[this.rp & 511];
        B.ring[this.rp & 511] = 0;
        B.lp += 0.45 * (B.b.out() - B.lp);
        B.f.put(inflow * (1 + n1 * E.valve * MIX.valve * inflow) + E.back * B.lp);
        B.y = B.f.out(E.steep);
      }
      this.rp++;
      for (let q = 0; q < nS; q++) {
        const Z = sys[q], seg = Z.seg, L0 = seg[0];
        let sum = L0.A * L0.ob, area = L0.A;
        for (let b = 0; b < perSys; b++) { sum += banks[q * perSys + b].y; area += 1; }
        const P = 2 * sum / area;
        for (let b = 0; b < perSys; b++) { const B = banks[q * perSys + b]; B.b.put((P - B.y) * 0.96); }
        let into = P - L0.ob;
        for (let j = 0; j <= last; j++) {
          const s = seg[j];
          s.lf += s.k * (s.f.out() - s.lf); s.of = s.lf * s.g;
          s.f.put(into);
          if (j < last) into = (1 + r[j]) * s.of - r[j] * seg[j + 1].ob;
        }
        const t = seg[last];
        Z.lr += Z.kr * (t.of - Z.lr);
        const refl = -0.88 * Z.lr, u = t.of - refl;
        for (let j = last; j >= 0; j--) {
          const s = seg[j], back = j === last ? refl : r[j] * s.of + (1 - r[j]) * seg[j + 1].ob;
          s.lb += s.k * (s.b.out() - s.lb);
          s.nb = s.lb * s.g;
          s.b.put(back);
        }
        for (let j = 0; j <= last; j++) seg[j].ob = seg[j].nb;
        Z.nz += this.kHiss * ((q ? n2 : n1) - Z.nz); Z.nz2 += this.kHiss2 * (Z.nz - Z.nz2);
        const sp = Math.abs(u) + disp * 1.5;
        out += (u - Z.u) * 9 + (Z.nz - Z.nz2) * sp * sp * E.hiss * MIX.jet;
        Z.u = u;
      }
      out = this.lpX.run(this.hpX2.run(this.hpX.run(out))) * E.gain * MIX.pulses * this.level * this.breathA / nS;
      ex[i] = out / (1 + Math.abs(out) * 0.45);

      let e = 0;
      if (this.knock.length) {
        this.bs += 0.16 * (this.burst - this.bs);
        const x = this.bs * (0.4 + 1.5 * n1);
        for (let j = 0; j < this.knock.length; j++) { const m = this.knock[j]; e += m.m.run(x * this.bw[j]) * m.g; }
        this.bn += (this.burst - this.bn) * 0.012;
        e += this.nzHp.run(n2) * this.bn * M.knock.hiss * MIX.rattle;
        this.burst *= this.burstDec;
      }
      const cl = this.clicks * n2 * M.click * MIX.click * Math.min(1.6, 0.35 + rpm / 2600);
      for (let j = 0; j < this.tick.length; j++) { const m = this.tick[j]; e += m.m.run(cl) * m.g; }
      this.clicks *= this.clickDec;
      const open = M.throttled ? 0.1 + 0.9 * this.thr : 0.55 + 0.25 * this.load, ri = Math.min(1.4, rpm / 3000);
      const suck = inn * open * ri;
      e -= (this.inA.run(suck) + 0.8 * this.inB.run(suck)) * I.a * MIX.intake;
      e += this.inN.run(n1) * suck * I.noise * MIX.suck;
      if (M.fan) { const v = Math.min(1.5, rpm / 3000); e += (this.fanN.run(n2) * 0.5 + this.fanT.run(n1) * 1.6) * M.fan.a * MIX.fan * v * v; }
      if (M.gear) e += (this.gearB.run(n2) * 1.4 + this.gearC.run(n2)) * M.gear.a * MIX.gear * Math.min(1.3, 0.25 + rpm / 2400) * (0.6 + 0.4 * this.load);
      if (T && this.spool > 0.02) {
        const v = this.spool * this.spool;
        e += (this.turB.run(n1) * 2.6 + this.turC.run(n2) * 1.3) * T.a * MIX.whistle * v + this.turH.run(n1) * T.hiss * MIX.whoosh * v;
      }
      if (this.bov > 0.004) { e += this.bovF.run(n2) * this.bov * (1 + 0.35 * Math.sin(this.k * 0.0032)); this.bov *= 0.99993; if (this.thr > 0.3) this.bov *= 0.9995; }
      e = this.bay.run(this.hpE.run(e)) * M.gain;
      en[i] = e / (1 + Math.abs(e) * 0.6);

      this.bodyL += 0.02 * (torque - this.bodyL); this.bodyM += 0.0012 * (this.bodyL - this.bodyM);
      body[i] = (this.bodyL - this.bodyM) * S.body;
    }
  }
}

class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 0, minValue: -2000, maxValue: 9000, automationRate: 'k-rate' },
      { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'running', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }
  constructor(o) {
    super();
    this.gas = new GasSynth(sampleRate, o?.processorOptions?.spec);
    if (this.port) this.port.onmessage = ({ data }) => { if (data?.spec) this.gas = new GasSynth(sampleRate, data.spec); };
  }
  process(inputs, outputs, params) {
    const [ex, en, body] = outputs[0];
    this.gas.render(ex, en, body, params);
    return true;
  }
}

registerProcessor('engine', EngineProcessor);
