const VOICES = 6, SPEED = 343;
const BOX = (L, A, cut = 1900, g = 0.86) => [L, A, cut, g], TUBE = (L, cut = 6500, g = 0.97) => [L, 1, cut, g];
const DIESEL = (row, o, knock) => ({
  diesel: true, idleP: 0.3, pump: 0.12, jitter: 0.08, uneven: 0.06, ripple: 0.028, wander: 7, body: 0.9, crank: ['diesel'], bank: new Array(row).fill(0), ...o,
  exhaust: { hp: 46, runner: Array.from({ length: row }, (_, i) => 0.24 + 0.05 * ((i * 3) % 4)), front: [1.5], systems: 1, chain: [BOX(0.5, 5, 1700), TUBE(1.1), BOX(0.5, 5, 1800), TUBE(0.6)], evo: 138, width: 25, steep: 0.14, back: 0.5, valve: 0.25, hiss: 0.5, gain: 1, top: 4600 },
  engine: { knock, click: 0.7, intake: { f: [130, 340], q: [1.5, 2], a: 0.25, noise: 0.35 }, fan: { blades: 9, ratio: 1, a: 0.12 }, gear: { z: 31, a: 0.03 }, turbo: { f: [1100, 2400], a: 0.06, hiss: 0.05, lag: 0.5, full: 2100 }, gain: 0.72, bay: 5600 },
});
const SPEC = {
  petrol: {
    diesel: false, idleP: 0.15, pump: 0.07, jitter: 0.15, uneven: 0.06, ripple: 0.012, wander: 14, body: 0.5, crank: ['petrol'], idle: 800, red: 6200, bank: [0, 0, 0, 0],
    exhaust: { hp: 48, runner: [0.34, 0.3, 0.3, 0.34], front: [1.5], systems: 1, chain: [BOX(0.45, 5), TUBE(1.2), BOX(0.5, 5), TUBE(0.6)], evo: 130, width: 24, steep: 0.16, back: 0.5, valve: 0.3, hiss: 0.45, gain: 0.9, top: 5200 },
    engine: { throttled: true, click: 0.45, intake: { f: [125, 320], q: [1.6, 2.2], a: 0.5, noise: 0.5, hiss: 1400 }, fan: { blades: 6, ratio: 0.9, a: 0.05 }, gain: 0.9 },
  },
  diesel: DIESEL(4, { idle: 800, red: 4400 }, { a: 0.75, len: 0.0005, band: [560, 6600], peak: 1950, q: 15, hiss: 0.45, rattle: 3300 }),
  truck: DIESEL(6, { idle: 560, red: 2300, body: 1.2 }, { a: 1.1, len: 0.0007, band: [380, 4800], peak: 1300, q: 15, hiss: 0.5, rattle: 2500 }),
};
const REVS = { petrol: [1500, 3200], diesel: [1300, 2500], truck: [850, 1550] };
const BOXES = {
  petrol: { r: [420, 236, 160, 118, 92], up: 2350, eager: 1500, down: 1300, idle: 800 }, diesel: { r: [400, 215, 138, 98, 74], up: 1950, eager: 1100, down: 1150, idle: 800 },
  truck: { r: [620, 420, 285, 200, 142, 104, 78], up: 1500, eager: 450, down: 950, idle: 570 },
};
const HORNS = { car: [[405, 510], 0.2], old: [[436], 0.2], small: [[470, 588], 0.18], truck: [[233, 294, 370], 0.34] };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class TrafficSound {
  constructor() { this.voices = []; this.state = null; this.horns = new Map(); }

  async make(audio) {
    this.state = 'making';
    const { ctx } = audio, sr = ctx.sampleRate, bufs = {};
    try {
      for (const [kind, spec] of Object.entries(SPEC)) bufs[kind] = await Promise.all(REVS[kind].map((rpm, i) => this.reel(sr, spec, rpm, 0.32 + 0.12 * i)));
    } catch (e) { console.warn('traffic engines are silent', e); }
    const n = sr * 3, road = ctx.createBuffer(1, n, sr), d = road.getChannelData(0);
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; a = 0.997 * a + 0.03 * w; b = 0.963 * b + 0.12 * w; c = 0.7 * c + 0.28 * w; d[i] = (a * 1.5 + b + c * 0.75) * 0.42; }
    const m = Math.round(0.1 * sr); for (let i = 0; i < m; i++) { const k = i / m; d[i] = d[i] * Math.sqrt(k) + d[n - m + i] * Math.sqrt(1 - k); }
    this.bufs = bufs; this.road = road; this.end = (n - m) / sr;
    this.out = ctx.createGain(); this.out.gain.value = 1; this.out.connect(audio.master);
    this.send = ctx.createGain(); this.send.gain.value = 0.25; this.send.connect(audio.echo);
    for (let i = 0; i < VOICES; i++) this.voices.push(this.voice(ctx));
    this.ctx = ctx; this.state = 'ready';
  }

  async reel(sr, spec, rpm, load) {
    const secs = 2.6, o = new OfflineAudioContext(1, Math.round(sr * (secs + 0.8)), sr);
    await o.audioWorklet.addModule(new URL('../audio/engine-worklet.js', import.meta.url));
    const node = new AudioWorkletNode(o, 'engine', { numberOfInputs: 0, outputChannelCount: [3], processorOptions: { spec } }), split = o.createChannelSplitter(3), P = node.parameters;
    P.get('rpm').value = rpm; P.get('load').value = load; P.get('throttle').value = load; P.get('running').value = 1;
    node.connect(split);
    for (const [ch, g] of [[0, 1], [1, 0.55]]) { const k = o.createGain(); k.gain.value = g; split.connect(k, ch); k.connect(o.destination); }
    const raw = (await o.startRendering()).getChannelData(0), from = Math.round(0.6 * sr), m = Math.round(0.2 * sr), len = Math.round(secs * sr) - m, out = new AudioBuffer({ length: len, sampleRate: sr }), d = out.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < len; i++) { d[i] = raw[from + i]; if (i < m) { const k = i / m; d[i] = raw[from + i] * Math.sqrt(k) + raw[from + len + i] * Math.sqrt(1 - k); } sum += d[i] * d[i]; }
    const g = 0.13 / Math.max(1e-4, Math.sqrt(sum / len));
    for (let i = 0; i < len; i++) d[i] = clamp(d[i] * g, -1, 1);
    return out;
  }

  voice(ctx) {
    const node = (type, f, q = 0.6) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; }, gain = (g = 0) => { const n = ctx.createGain(); n.gain.value = g; return n; };
    const V = { car: null, pan: ctx.createStereoPanner(), air: node('lowpass', 9000), all: gain(0), tyre: gain(0), tone: node('bandpass', 850, 0.45), hiss: gain(0), high: node('highpass', 2600, 0.5), eng: [gain(0), gain(0)], src: [], level: 0, rate: 1, gear: 0, rpm: 900 };
    const s = V.noise = ctx.createBufferSource(); s.buffer = this.road; s.loop = true; s.loopStart = 0; s.loopEnd = this.end; s.start(0, Math.random() * 2);
    s.connect(V.tone).connect(V.tyre).connect(V.air); s.connect(V.high).connect(V.hiss).connect(V.air);
    for (const g of V.eng) g.connect(V.air);
    V.air.connect(V.all).connect(V.pan).connect(this.out); V.pan.connect(this.send);
    return V;
  }

  give(V, c) {
    for (const s of V.src) { try { s.stop(); } catch {} s.disconnect(); }
    V.src = []; V.car = c; V.level = 0; V.gear = 0; V.fresh = true;
    if (!c) { V.all.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); return; }
    const B = this.bufs[c.K.voice];
    if (B) V.src = B.map((b, i) => { const s = this.ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(V.eng[i]); s.start(0, Math.random() * b.duration); return s; });
  }

  drop(c) { for (const V of this.voices) if (V.car === c) this.give(V, null); const h = this.horns.get(c); if (h) h.stop(); }
  clear() { for (const V of this.voices) if (V.car) this.give(V, null); for (const h of [...this.horns.values()]) h.stop(); }

  spot(c, E) {
    const x = c.x - E.ox - E.x, y = c.y + 0.7 - E.y, z = c.z - E.oz - E.z, d = Math.max(1.2, Math.hypot(x, y, z)), vr = ((c.hx * c.v - E.vx) * x + (c.hz * c.v - E.vz) * z) / d;
    return { d, pan: clamp(0.8 * (x * E.right.x + y * E.right.y + z * E.right.z) / d, -0.85, 0.85), far: Math.min(1.1, (4.5 / Math.max(3.4, d)) ** 1.12), cut: 16000 / (1 + d / 38), rate: clamp(SPEED / (SPEED + vr), 0.8, 1.3) };
  }

  horn(c, secs, E) {
    const now = this.horns.get(c), t = this.ctx.currentTime;
    if (now) { if (secs > 5) now.until(t + secs); return; }
    const { ctx } = this, [tones, level] = HORNS[c.K.dual ? 'truck' : c.K.id === 'classic' || c.K.id === 'boxer' ? 'old' : c.K.id === 'hatch' ? 'small' : 'car'], out = ctx.createGain(), air = ctx.createBiquadFilter(), pan = ctx.createStereoPanner(), detune = 0.96 + 0.08 * c.look, osc = [];
    air.type = 'lowpass'; air.frequency.value = 5000; out.gain.value = 0;
    for (const f of tones) {
      const o = ctx.createOscillator(), p1 = ctx.createBiquadFilter(), p2 = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = f * detune; p1.type = 'peaking'; p1.frequency.value = f * 4.4; p1.Q.value = 1.4; p1.gain.value = 11; p2.type = 'highpass'; p2.frequency.value = f * 0.9; g.gain.value = 0.34 / tones.length;
      o.connect(p1).connect(p2).connect(g).connect(out); o.start(t); osc.push([o, f * detune]);
    }
    out.connect(air).connect(pan).connect(this.out); const echo = ctx.createGain(); echo.gain.value = 1.4; pan.connect(echo).connect(this.send);
    let end = t + secs, dead = false;
    const H = {
      until: x => { end = x; },
      stop: () => { if (dead) return; dead = true; this.horns.delete(c); const q = ctx.currentTime; out.gain.cancelScheduledValues(q); out.gain.setTargetAtTime(0, q, 0.012); for (const [o] of osc) o.stop(q + 0.12); setTimeout(() => { pan.disconnect(); echo.disconnect(); }, 400); },
      place: (e, inside) => { const q = ctx.currentTime; if (q > end || c.removed) { H.stop(); return; } const s = this.spot(c, e); out.gain.setTargetAtTime(level * 1.5 * (s.far ** 0.8) * (inside ? 0.6 : 1), q, 0.015); air.frequency.setTargetAtTime(Math.min(inside ? 2400 : 7000, s.cut), q, 0.05); pan.pan.setTargetAtTime(s.pan, q, 0.04); for (const [o, f] of osc) o.frequency.setTargetAtTime(f * s.rate, q, 0.03); },
    };
    this.horns.set(c, H); H.place(E, this.inside);
  }

  update(dt, audio, { cars, events, eye, vel, right, origin, inside = false, wet = 0 }) {
    if (!audio.ready || audio.muted) { events.length = 0; return; }
    if (!this.state) this.make(audio);
    if (this.state !== 'ready') { events.length = 0; return; }
    const E = { x: eye.x, y: eye.y, z: eye.z, ox: origin.x, oz: origin.z, vx: vel.x, vz: vel.z, right }, t = this.ctx.currentTime;
    this.inside = inside;
    for (const c of cars) c.loud = ((0.12 + Math.abs(c.v) / 20) * (c.K.big ? 1.7 : 1) * (c.dead ? 0 : 1)) / (6 + (c.away ?? 1e4)) * (this.voices.some(V => V.car === c) ? 1.35 : 1);
    const best = cars.filter(c => c.away < 260 && c.loud > 0).sort((a, b) => b.loud - a.loud).slice(0, VOICES), free = this.voices.filter(V => !best.includes(V.car));
    for (const c of best) if (!this.voices.some(V => V.car === c)) this.give(free.pop(), c);
    for (const V of free) if (V.car) this.give(V, null);
    for (const V of this.voices) {
      const c = V.car;
      if (!c) continue;
      const s = this.spot(c, E), v = Math.abs(c.v), G = BOXES[c.K.voice], pull = clamp((c.a + 0.02 * v + 9.8 * (c.grade || 0)) / c.K.acc, 0, 1), tau = V.fresh ? 0.12 : 0.05, engine = c.dead ? 0 : 1;
      const up = G.up + G.eager * pull;
      if (v * G.r[V.gear] > up && V.gear < G.r.length - 1) V.gear++; else if (V.gear > 0 && v * G.r[V.gear] < G.down) V.gear--;
      V.rpm += (Math.max(G.idle, v * G.r[V.gear]) - V.rpm) * Math.min(1, dt * 7);
      const [r0, r1] = REVS[c.K.voice], k = clamp((V.rpm - r0 * 0.9) / (r1 - r0 * 0.9), 0, 1), e = engine * (0.35 + 0.75 * pull) * (0.55 + 0.6 * V.rpm / r1) * (c.K.dual ? 1.5 : c.K.voice === 'diesel' ? 0.95 : 0.7);
      V.src.forEach((q, i) => { q.playbackRate.setTargetAtTime(clamp(V.rpm / [r0, r1][i] * s.rate, 0.35, 2.6), t, 0.05); V.eng[i].gain.setTargetAtTime(e * Math.sqrt(i ? k : 1 - k), t, 0.08); });
      const roll = (v / 22) ** 1.65 * (c.K.big ? 1.6 : 1), loose = c.plan[0].edge?.paved === false ? 1 : 0;
      V.noise.playbackRate.setTargetAtTime(clamp(s.rate * (0.8 + 0.25 * v / 22), 0.5, 1.6), t, 0.05);
      V.tone.frequency.setTargetAtTime(c.K.big ? 620 : 860, t, 0.1);
      V.tyre.gain.setTargetAtTime(1.15 * roll * (1 + 0.6 * loose), t, 0.08); V.hiss.gain.setTargetAtTime(roll * (0.16 + 0.95 * wet * (1 - loose) + 0.5 * loose), t, 0.1);
      V.air.frequency.setTargetAtTime(Math.min(inside ? 1500 : 15000, s.cut), t, 0.06);
      V.all.gain.setTargetAtTime(s.far * (inside ? 0.45 : 0.85), t, tau); V.pan.pan.setTargetAtTime(s.pan, t, 0.05);
      V.fresh = false;
    }
    for (const e of events) {
      if (e.type === 'horn' && !e.car.removed) this.horn(e.car, e.long, E);
      else if (e.type === 'knock' && !e.mine && e.dv > 0.6 && audio.world?.ready) { const s = this.spot(e.car, E); audio.world.play(e.dv > 3 ? 'clang' : 'thud', clamp(e.dv * 0.16, 0.1, 1) * s.far, { pan: s.pan, cut: s.cut, gap: 0.08 }); }
    }
    events.length = 0;
    for (const c of cars) if (c.hornStuck > 0 && c.state) { if (!this.horns.has(c)) this.horn(c, c.hornStuck, E); c.hornStuck = Math.max(0, c.hornStuck - dt); }
    for (const H of [...this.horns.values()]) H.place(E, inside);
  }
}
