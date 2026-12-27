import { GONE } from '../vehicle/loose.js';
import { SWAY, FALL } from '../world/timber.js';

const TAKES = { chain: 4, crack: 5, creak: 4, thud: 3, crown: 3, bush: 6, rock: 3, stone: 4, glass: 3, lamp: 3, chip: 2, clang: 3, latch: 1, slam: 1, splash: 3, slosh: 4, clod: 6, bolt: 4, roll: 5, wipe: 2, ping: 5, tap: 4, burst: 1, rip: 1 };
const LOOPS = ['rush', 'leaves', 'twigs', 'hiss', 'wade', 'gravel', 'crunch', 'sand', 'grass', 'skid', 'churn', 'sling', 'pour', 'drum', 'gale', 'chains'];
const VOICES = 30, G = 9.81;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ALIAS = { squeak: ['creak-3', 'creak-4'] };
export const miry = w => Math.max(w.surf.mud ? 0.55 : 0, w.mire || 0);
const file = (kind, i) => ALIAS[kind]?.[i - 1] ?? (TAKES[kind] > 1 ? `${kind}-${i}` : kind);

export class WorldSounds {
  constructor(ctx, out, echo) {
    this.ctx = ctx;
    this.air = this.bus(out, echo, 0.3);
    this.shell = this.bus(out, echo, 0.12);
    this.buffers = {}; this.took = {}; this.loops = {}; this.cool = {};
    this.eye = { x: 0, y: 0, z: 0 }; this.right = { x: 1, y: 0, z: 0 };
    this.live = 0; this.time = 0; this.inside = false; this.rolled = []; this.punch = 0; this.shake = 0; this.twist = 0; this.fell = 0;
  }

  bus(out, echo, wet) {
    const c = this.ctx, g = c.createGain(), cut = c.createBiquadFilter(), send = c.createGain();
    cut.type = 'lowpass'; cut.frequency.value = 18000; cut.Q.value = 0.5; send.gain.value = wet;
    g.connect(cut).connect(out); cut.connect(send).connect(echo);
    return { g, cut, send, wet };
  }

  async load(base) {
    const names = [...LOOPS, ...Object.keys(TAKES).flatMap(k => Array.from({ length: TAKES[k] }, (_, i) => file(k, i + 1)))];
    await Promise.all(names.map(async n => {
      try { this.buffers[n] = await this.ctx.decodeAudioData(await (await fetch(`${base}sfx/world/${n}.mp3`)).arrayBuffer()); } catch (e) { console.warn('sounds: no', n, e); }
    }));
    this.loops = { rush: this.loop('rush', this.air), brush: this.loop('leaves', this.shell), twigs: this.loop('twigs', this.shell), steam: this.loop('hiss', this.shell), leak: this.loop('hiss', this.shell), wade: this.loop('wade', this.shell), drag: this.loop('crunch', this.air) };
    for (const k of ['pour', 'gale']) this.loops[k] = this.loop(k, this.air);
    this.loops.drum = this.loop('drum', this.shell);
    for (const k of ['gravel', 'crunch', 'sand', 'grass', 'skid', 'churn', 'sling', 'chains']) this.loops[k] = this.loop(k, this.shell);
    this.ready = true;
  }

  loop(name, bus) {
    const b = this.buffers[name], c = this.ctx;
    if (!b) return null;
    const src = c.createBufferSource(), lp = c.createBiquadFilter(), g = c.createGain(), pan = c.createStereoPanner();
    src.buffer = b; src.loop = true; src.loopStart = 0.03; src.loopEnd = b.duration - 0.03;
    lp.type = 'lowpass'; lp.frequency.value = 9000; lp.Q.value = 0.5; g.gain.value = 0;
    src.connect(lp).connect(g).connect(pan).connect(bus.g); src.start(0, rand(0, b.duration * 0.8));
    return { src, lp, g, pan };
  }

  hum(name, level, { rate = 1, cut = 9000, pan = 0, tau = 0.06 } = {}) {
    const l = this.loops[name], t = this.ctx.currentTime;
    if (!l) return;
    l.g.gain.setTargetAtTime(level, t, tau); l.src.playbackRate.setTargetAtTime(rate, t, 0.08); l.lp.frequency.setTargetAtTime(cut, t, 0.08); l.pan.pan.setTargetAtTime(pan, t, 0.05);
  }

  spot(e, near = 7) {
    const E = this.eye, R = this.right, x = e.x - E.x, y = e.y - E.y, z = e.z - E.z, d = Math.hypot(x, y, z);
    return { d, far: Math.min(1.15, Math.pow(near / Math.max(2.5, d), 0.85)), pan: clamp(0.7 * (x * R.x + y * R.y + z * R.z) / Math.max(1.5, d), -0.8, 0.8), delay: Math.min(0.6, d / 343), dull: 18000 / (1 + d / 45) };
  }

  play(kind, level, { at = null, rate = 1, cut = 18000, delay = 0, bus = this.air, pan = 0, gap = 0, len = 0 } = {}) {
    if (!this.ready || level < 0.006) return;
    if (gap) { if (this.time < (this.cool[kind] || 0)) return; this.cool[kind] = this.time + gap; }
    if (at) { level *= at.far; pan = at.pan; delay += at.delay; cut = Math.min(cut, at.dull); }
    if (level < 0.006 || this.live >= VOICES && level < 0.25 || this.live > VOICES * 1.6) return;
    const n = TAKES[kind] ?? ALIAS[kind].length;
    let k = 1 + Math.floor(Math.random() * n);
    if (n > 1 && k === this.took[kind]) k = k % n + 1;
    this.took[kind] = k;
    const b = this.buffers[file(kind, k)];
    if (!b) return;
    const c = this.ctx, src = c.createBufferSource(), lp = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(), t = c.currentTime + delay;
    src.buffer = b; src.playbackRate.value = rate * rand(0.94, 1.06);
    lp.type = 'lowpass'; lp.Q.value = 0.5; lp.frequency.value = clamp(cut, 120, 18000);
    g.gain.value = Math.min(1.3, level); p.pan.value = pan;
    src.connect(lp).connect(g).connect(p).connect(bus.g);
    src.start(t);
    if (len) { g.gain.setTargetAtTime(0, t + len * 0.6, len * 0.2); src.stop(t + len * 1.6); }
    this.live++;
    src.onended = () => { this.live--; p.disconnect(); };
  }

  boom(level, at, f = 46, secs = 0.32) {
    level = Math.min(1, level * (at?.far ?? 1));
    this.punch = Math.max(this.punch, level);
    if (level < 0.05 || this.time < (this.cool.boom || 0)) return;
    this.cool.boom = this.time + 0.09;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + (at?.delay ?? 0);
    o.frequency.setValueAtTime(f * 1.7, t); o.frequency.exponentialRampToValueAtTime(f * 0.72, t + secs);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.006); g.gain.setTargetAtTime(0, t + 0.02, secs * 0.36);
    o.connect(g).connect(this.shell.g); o.start(t); o.stop(t + secs * 2.4);
    o.onended = () => g.disconnect();
  }

  storm(W, inside, muted) {
    const hard = W.rain * (0.12 + 0.3 * W.rain + 0.75 * W.pour), blow = Math.max(0, W.wind - 1.2) / 2.2, g = clamp(W.gust, 0, 1.3);
    this.hum('pour', 0.32 * hard, { rate: 1.05 - 0.12 * W.pour, cut: 4500 + 7000 * W.pour, tau: 0.5 });
    this.hum('drum', inside ? 0.45 * hard : 0.1 * hard, { rate: 1 + 0.08 * W.pour, cut: inside ? 5200 : 2500, pan: 0.05, tau: 0.3 });
    this.hum('gale', blow * (0.13 + 0.5 * g * g), { rate: 0.82 + 0.26 * g, cut: 1100 + 3600 * g, pan: 0.35 * Math.sin(this.time * 0.19), tau: 0.5 });
    if (muted) return;
    for (const c of W.lightning.claps) {
      const near = clamp(1 - c.d / 2200, 0, 1), x = c.x - this.eye.x, z = c.z - this.eye.z, pan = clamp(0.6 * (x * this.right.x + z * this.right.z) / Math.max(1, Math.hypot(x, z)), -0.6, 0.6);
      if (!c.sheet && near > 0) { this.play('bolt', 0.5 + 0.8 * near, { pan, cut: 1200 + 16000 * near * near, rate: rand(0.86, 1.02) }); this.boom(0.95 * near, null, 34, 0.9); }
      if (c.sheet || near < 0.55) this.play('roll', clamp(1.05 - c.d / 9000, 0.25, 1) * (c.sheet ? 0.6 : 1), { pan, cut: clamp(3800 - c.d * 0.5, 420, 3800), rate: rand(0.78, 0.98), delay: near * 0.4 });
    }
  }

  wreck(e) {
    const at = this.spot(e), bus = this.shell;
    if (e.type === 'glass') {
      const big = e.name === 'Windscreen' || /Rear/.test(e.name);
      this.play('glass', big ? 0.95 : 0.75, { at, bus, rate: big ? 0.88 : 1.04 });
      this.play('lamp', 0.4, { at, bus, delay: rand(0.12, 0.3), rate: 1.1 });
    } else if (e.type === 'crack') { this.play('chip', 0.8, { at, bus, rate: 0.8 }); this.play('lamp', 0.35, { at, bus, rate: 1.25, len: 0.16 }); }
    else if (e.type === 'shot') this.struck(e, at);
    else if (e.type === 'lamp') this.play('lamp', 0.7, { at, bus });
    else if (e.type === 'latch') this.play('latch', 0.6, { at, bus });
    else if (e.type === 'slam') this.play('slam', clamp(0.25 + e.power, 0.2, 1), { at, bus, rate: e.kg > 20 ? 0.9 : 1.1, gap: 0.12 });
    else if (e.type === 'tear') { this.play('rip', clamp(0.35 + e.kg / 40, 0.35, 0.95), { at, bus, rate: clamp(1.25 - e.kg / 90, 0.8, 1.25) }); this.play('lamp', 0.3, { at, bus, rate: 0.7, delay: 0.03 }); }
    else if (e.type === 'burst') { this.play('burst', 1.15, { at, bus }); this.boom(0.8, at, 44, 0.3); }
    else if (e.type === 'bead') { this.play('burst', 0.8, { at, bus, rate: 0.8, cut: 5200 }); this.boom(0.45, at, 40, 0.3); }
    else if (e.type === 'shred') { this.play('rip', 0.8, { at, bus, rate: 0.75, cut: 3800 }); this.play('thud', 0.5, { at, bus, rate: 1.1, delay: 0.08 }); this.play('clang', 0.4, { at, bus, rate: 0.9, delay: 0.14 }); }
  }

  struck(e, at) {
    const k = 0.45 + 0.55 * Math.sqrt(e.big), hard = [1, 4, 5, 7].includes(e.kind);
    if (!e.first && !e.out && Math.random() < 0.5) return;
    if (hard) {
      const heavy = e.kind !== 1;
      this.play('clang', (heavy ? 1 : 0.7) * k, { at, rate: heavy ? 1.25 : 1.6, len: heavy ? 0.5 : 0.22, cut: heavy ? 12000 : 8000, gap: 0.02 });
      this.play('chip', 0.8 * k, { at, rate: 0.7, gap: 0.02 });
      if (e.first) this.boom(0.5 * k, at, heavy ? 90 : 120, 0.09);
    } else if (e.kind === 6) this.play('thud', 0.8 * k, { at, rate: 1.4, cut: 3000 });
    else if (e.kind === 2) this.play('thud', 0.4 * k, { at, rate: 1.8, cut: 2600, gap: 0.05 });
    else this.play('chip', 0.8 * k, { at, rate: 1.2 });
  }

  trees(T) {
    for (const e of T.events) {
      const at = this.spot(e, 9), s = clamp(e.size / 0.22, 0.3, 2.2), low = Math.pow(1 / s, 0.35);
      if (e.type === 'crack') {
        this.play('crack', 0.85 * Math.sqrt(s) + 0.25, { at, rate: 0.95 * low });
        this.play('crack', 0.8 * Math.sqrt(s), { at, rate: 0.7 * low, delay: rand(0.09, 0.2) });
        this.play('crack', 0.7 * Math.sqrt(s), { at, rate: 0.85 * low, delay: rand(0.3, 0.5) });
        this.boom(0.35 * s, at, 60, 0.2);
      } else {
        const p = e.power;
        this.play('thud', 0.25 + 0.95 * Math.sqrt(p), { at, rate: clamp(low * rand(0.88, 1), 0.7, 1.3) });
        this.play('crown', 0.4 + 0.85 * Math.sqrt(p), { at, rate: 0.75 + 0.25 * low, delay: 0.02 });
        this.boom(1.1 * Math.sqrt(p), at, 40 * low, 0.4);
        if (p > 0.2) this.play('crack', 0.5 * p, { at, rate: rand(0.9, 1.3), delay: rand(0.05, 0.4) });
      }
    }
    let rush = 0, pan = 0, dull = 9000;
    for (const S of T.live) {
      if (!S.body || S.state !== SWAY && S.state !== FALL) continue;
      const w = S.body.angvel(), sp = Math.hypot(w.x, w.z);
      if (sp < 0.02) continue;
      const at = this.spot({ x: S.t.x, y: S.t.y + S.H * 0.4, z: S.t.z }, 10), k = at.far * Math.min(1, Math.pow(sp * S.H / 13, 1.4));
      if (k > rush) { rush = k; pan = at.pan; dull = at.dull; }
      S.moan = (S.moan ?? 0) - sp * (S.state === FALL ? 1.6 : 9) / 60;
      if (S.moan <= 0 && S.age < 3) { S.moan = rand(0.25, 0.7); this.play(Math.random() < 0.55 ? 'creak' : 'crack', clamp(0.35 + sp * 1.1, 0.3, 0.85), { at, rate: clamp(0.95 * Math.pow(0.2 / S.r, 0.3), 0.6, 1.25), gap: 0.16 }); }
    }
    this.hum('rush', 1.1 * rush, { rate: 0.8 + 0.35 * rush, cut: dull, pan, tau: 0.09 });
  }

  stones(M) {
    let drag = 0, pan = 0, rate = 1;
    for (const it of M.live) {
      const v = it.body.linvel(), w = it.body.angvel(), at = this.spot(it.body.translation()), k = at.far * Math.min(1, (Math.hypot(v.x, v.z) + 0.3 * it.size * Math.hypot(w.x, w.y, w.z)) / 3.5) * Math.pow(clamp(it.m, 30, 5000) / 700, 0.25);
      if (k > drag) { drag = k; pan = at.pan; rate = clamp(Math.pow(500 / it.m, 0.15), 0.6, 1.2); }
    }
    this.hum('drag', 0.8 * Math.min(1.2, drag), { rate: 0.6 * rate, cut: 1500 + 2500 * Math.min(1, drag), pan });
    for (const e of M.events) {
      const at = this.spot(e), big = Math.pow(clamp(e.m, 20, 6000) / 400, 0.3), rate = clamp(1 / big, 0.45, 1.7);
      if (e.kind === 'sign') { this.play('clang', e.type === 'loose' ? 0.5 : clamp(0.14 * e.dv, 0.05, 0.6), { at, rate: 1.3 * rate, len: 0.5 }); continue; }
      if (e.kind === 'log') { this.play('thud', e.type === 'loose' ? 0.3 : clamp(0.16 * e.dv * big, 0.05, 0.9), { at, rate: 1.15 * rate, len: 0.4 }); continue; }
      if (e.type === 'loose') { this.play('rock', 1.1, { at, rate: 0.8 * rate }); this.play('stone', 0.8, { at, rate: 0.5 * rate }); this.boom(0.35, at, 50, 0.2); }
      else { const k = 0.42 * e.dv * big; if (e.m > 250) this.boom(0.3 * e.dv * big, at, 52, 0.2); this.play('rock', clamp(k, 0.05, 1.1), { at, rate }); this.play('stone', clamp(0.7 * k, 0.03, 0.8), { at, rate: 0.62 * rate, cut: 2500 + 2600 * e.dv }); }
    }
  }

  parts(L, dt) {
    for (const p of L.parts) {
      if (p.state !== GONE || !p.body) { p.heard = null; continue; }
      const v = p.body.linvel(), h = p.heard || (p.heard = { x: v.x, y: v.y, z: v.z, t: 0.1 }), dv = Math.hypot(v.x - h.x, v.y - h.y + G * dt, v.z - h.z);
      h.x = v.x; h.y = v.y; h.z = v.z; h.t -= dt;
      if (dv < 0.7 || h.t > 0) continue;
      h.t = 0.09;
      this.play('clang', clamp(0.1 * dv * Math.pow(p.d.kg / 8, 0.3), 0.04, 0.9), { at: this.spot(p.body.translation()), rate: clamp(Math.pow(14 / Math.max(2, p.d.kg), 0.22), 0.7, 1.5), cut: 3000 + 2500 * dv });
    }
  }

  plants(B, speed) {
    for (const e of B.events) {
      const at = this.spot(e), k = e.power;
      this.play('bush', (e.type === 'bush' ? 0.5 : 0.35) + 0.7 * k, { at, bus: this.shell, rate: e.type === 'bush' ? rand(0.85, 1.1) : rand(0.75, 0.95), gap: 0.05 });
      if (k > 0.45 && Math.random() < 0.6) this.play('crack', 0.12 + 0.2 * k, { at, bus: this.shell, rate: rand(1.4, 2), len: 0.2, gap: 0.09 });
    }
    const go = Math.min(1, speed / 12);
    this.hum('brush', 0.6 * Math.min(1, B.soft), { rate: 0.75 + 0.4 * go, cut: 2200 + 5500 * go });
    this.hum('twigs', 0.85 * Math.min(1.1, B.wood * 0.5), { rate: 0.7 + 0.45 * go, cut: 3000 + 6000 * go });
  }

  ground(v, D, { plunges, plops }, dt) {
    const inside = this.inside, bus = this.shell;
    for (let i = 0; i < D.pings.length; i += 2) {
      const w = v.wheels[D.pings[i + 1]], k = D.pings[i];
      if (w) this.play('ping', (inside ? 0.34 : 0.2) * k, { at: this.spot(w.P), bus, rate: rand(0.55, 1.25) * (inside ? 0.8 : 1), cut: inside ? 3800 : 9000, gap: 0.035 });
    }
    for (let i = 0; i < plunges.length; i += 2) {
      const w = v.wheels[plunges[i]], k = plunges[i + 1], at = this.spot(w.P);
      const deep = v.hydro ? v.hydro.depth[w.i] : 0, thick = miry(w);
      this.play('splash', 0.26 + 0.7 * k, { at, bus, rate: rand(0.78, 0.95) - 0.14 * thick, cut: 16000 - 11500 * thick, gap: 0.12 });
      if (deep > 0.3) this.play('slosh', 0.3 + 0.4 * k, { at, bus, rate: rand(0.8, 1), delay: rand(0.05, 0.25), gap: 0.3 });
    }
    for (const p of plops) {
      const at = this.spot(p);
      this.play('splash', 0.2 + 1.1 * p.k, { at, rate: rand(0.9, 1.05) * (1.35 - 0.4 * Math.min(1.5, p.r)), gap: 0.07 });
      if (p.k > 0.25) { this.play('slosh', 0.3 + 0.6 * p.k, { at, rate: rand(0.7, 0.9), delay: rand(0.12, 0.4), gap: 0.2 }); this.boom(0.35 * p.k * p.r, at, 60, 0.22); }
    }
    const H = v.hydro;
    let wet = 0, churn = 0, sling = 0, fast = 0, air = 0, airAt = null;
    for (const w of v.wheels) {
      const deep = H ? H.depth[w.i] : 0, roll = Math.abs(v.drivetrain.w[2 + w.i] * v.R), go = Math.min(1, roll / 5);
      if (deep > 0.03) wet += Math.min(1, 0.3 + deep * 2);
      const r = this.rolled[w.i] = (this.rolled[w.i] || 0) + roll * dt;
      const thick = w.contact ? miry(w) * Math.min(1.4, w.FnAvg / 5200) : 0;
      if (thick > 0.03) {
        const slip = Math.min(1, (w.slipVel || 0) / 7), flung = thick * (Math.max(0, roll - 2) * 0.32 + 7 * slip * go);
        churn += thick * (0.22 * Math.min(1, roll / 0.6) + 0.78 * Math.min(1, roll / 13) + 0.35 * slip); sling += thick * slip * go; fast += thick * roll;
        if (Math.random() < flung * dt) {
          const big = Math.pow(Math.random(), 3);
          this.play('clod', (0.07 + 0.5 * big) * (0.45 + 0.55 * go) * (inside ? 1.2 : 1), { at: this.spot(w.P), bus, rate: rand(0.95, 1.35) - 0.35 * big, cut: (inside ? 700 : 1500) + (inside ? 1300 : 2600) * Math.random(), delay: rand(0, 0.05) });
        }
      }
      if (w.contact && w.gone && r > 0.5) {
        this.rolled[w.i] = rand(-0.35, 0.1) * (0.6 + go);
        if (!w.surf.soft) this.play('clang', 0.07 + 0.2 * go, { at: this.spot(w.P), bus, rate: rand(1.05, 1.7), cut: 2600 + 3500 * go, len: 0.12, gap: 0.05 });
        else this.play('tap', 0.12 + 0.2 * go, { at: this.spot(w.P), bus, rate: rand(0.4, 0.6), cut: 1500, gap: 0.05 });
      } else if (w.contact && w.flat && !w.gone && r > 1.15) {
        this.rolled[w.i] = r - 2 * Math.PI * v.R * 0.5;
        this.play('rock', 0.16 + 0.4 * go, { at: this.spot(w.P), bus, rate: rand(0.85, 1), cut: 420 + 60 * roll + 500 * w.torn, len: 0.12 });
        if (w.torn > 0.25) this.play('wipe', (0.12 + 0.3 * go) * w.torn, { at: this.spot(w.P), bus, rate: rand(1.5, 2), cut: 2400, len: 0.1 });
      }
      if (w.hole && w.psi > 0.3) {
        const at = this.spot(w.hub), k = at.far * Math.min(1, Math.sqrt(w.psi / 18)) * Math.min(0.85, 0.2 + 1.6 * Math.sqrt(w.hole));
        if (k > air) { air = k; airAt = at; }
      }
    }
    this.hum('leak', air, { rate: 1.35 + 0.3 * air, cut: 5000 + 6000 * air, pan: airAt?.pan ?? 0, tau: 0.04 });
    const n = v.wheels.length, tread = churn > 0 ? Math.min(1.5, fast / Math.max(churn, 0.3) / 12) : 0, whip = Math.min(1, sling / n * 1.6), near = this.spot(v.pos), room = (inside ? 0.7 : near.far) * 1.05;
    this.hum('churn', room * Math.pow(churn / n, 0.8), { rate: 0.66 + 0.36 * tread + 0.1 * whip, cut: (inside ? 420 : 620) + (inside ? 900 : 2300) * Math.min(1, tread) + 900 * whip, pan: 0.4 * near.pan, tau: 0.07 });
    this.hum('sling', room * 0.85 * whip, { rate: 0.72 + 0.4 * tread, cut: (inside ? 900 : 1500) + (inside ? 1300 : 3400) * whip, pan: 0.4 * near.pan, tau: 0.05 });
    const sp = Math.hypot(v.vel.x, v.vel.z);
    this.hum('wade', 0.75 * Math.min(1, wet / v.wheels.length) * Math.min(1, 0.12 + sp / 7), { rate: 0.78 + 0.3 * Math.min(1.2, sp / 11), cut: 1600 + 900 * sp });
  }

  cabin(v, dt) {
    const inside = this.inside, up = v.vel.y, jolt = Math.min(40, Math.abs(up - this.fell) / Math.max(dt, 1e-3));
    this.fell = up;
    this.shake += (jolt - this.shake) * (1 - Math.exp(-dt / 0.1));
    const k = clamp((this.shake - 1) / 10, 0, 1), bent = v.crush.lattice?.bent, bus = this.shell;
    if (inside && Math.random() < dt * (k > 0 ? 3 + 40 * k : 0)) this.play(Math.random() < 0.72 ? 'tap' : 'ping', (0.06 + 0.24 * k) * rand(0.3, 1), { bus, rate: rand(0.36, 0.85), cut: rand(900, 3400), pan: rand(-0.6, 0.6) });
    if (bent && Math.random() < dt * 9 * k) this.play('clang', 0.05 + 0.16 * k * Math.random(), { at: this.spot(v.pos), bus, rate: rand(0.8, 1.5), cut: rand(1500, 5000), len: 0.18 });
    let twist = 0;
    for (const ax of v.axles) twist += Math.abs(ax.Om || 0);
    this.twist += (twist - this.twist) * (1 - Math.exp(-dt / 0.12));
    if (Math.abs(v.speed) < 7 && this.twist > 0.15 && Math.random() < dt * Math.min(2.4, this.twist * 3)) this.play('squeak', clamp(0.06 + 0.22 * this.twist, 0.06, 0.3) * (inside ? 1.1 : 0.8), { at: inside ? null : this.spot(v.pos), bus, rate: rand(0.55, 1), cut: 2600, len: rand(0.2, 0.5), gap: 0.4 });
  }

  roll(U, v, wet) {
    const sp = Math.abs(v.speed), go = Math.min(1.5, sp / 14), at = this.spot(v.pos), far = this.inside ? 0.62 : at.far, tau = 0.05, dry = 1 - 0.5 * wet, pan = 0.4 * at.pan;
    const slow = Math.exp(-sp / 5) * Math.min(1, sp / 0.7), loose = U.gravel + 0.5 * U.sand;
    this.hum('gravel', 0.85 * far * U.gravel * dry * Math.pow(go, 0.8), { rate: 0.72 + 0.3 * go, cut: (2600 + 6500 * go) * (0.6 + 0.4 * dry), pan, tau });
    this.hum('crunch', far * 1.1 * U.gravel * slow, { rate: 0.62 + 0.5 * Math.min(1, sp / 6), cut: 1800 + 5200 * dry * Math.min(1, sp / 5), pan, tau });
    this.hum('sand', 0.62 * far * U.sand * Math.pow(go, 0.7), { rate: 0.55 + 0.35 * go, cut: 1500 + 3600 * go, pan, tau });
    this.hum('grass', 0.55 * far * U.grass * Math.pow(go, 0.8), { rate: 0.62 + 0.4 * go, cut: 2000 + 5200 * go, pan, tau });
    this.hum('skid', 1.1 * far * Math.min(1, U.spray * 1.2 + 0.25 * loose * U.skid), { rate: 0.72 + 0.35 * go, cut: 3500 + 5000 * dry, pan, tau });
  }

  chained(v, slap, dt) {
    const on = v.chains ? 1 : 0, sp = Math.abs(v.speed), roll = Math.max(sp, ...v.wheels.map(w => Math.abs(v.drivetrain.w[2 + w.i] * v.R))), at = this.spot(v.pos), far = this.inside ? 0.42 : at.far, k = this.lash = (this.lash || 0) + ((on ? Math.min(1, 0.7 * Math.min(1, roll / 9) + 0.9 * Math.sqrt(slap)) * Math.min(1, roll / 0.4 + 3 * slap) : 0) - (this.lash || 0)) * (1 - Math.exp(-dt / 0.05));
    let hard = 0;
    for (const w of v.wheels) if (w.contact) hard += (1 - w.surf.soft) / v.wheels.length;
    const go = Math.min(1, sp / 12);
    this.hum('chains', far * k * (0.36 + 0.58 * hard), { rate: 0.82 + 0.3 * go, cut: (this.inside ? 1300 : 3200) + (this.inside ? 1400 : 4800) * hard * (0.4 + 0.6 * go), pan: 0.4 * at.pan, tau: 0.05 });
    if (k > 0.03 && Math.random() < dt * (2 + 10 * go)) {
      const w = v.wheels[Math.floor(Math.random() * v.wheels.length)];
      this.play('chain', (0.05 + 0.3 * k * Math.random()) * (this.inside ? 0.7 : 1) * (0.45 + 0.55 * hard), { at: this.spot(w.hub), bus: this.shell, rate: rand(0.75, 1.15), cut: this.inside ? 2200 : 7000, gap: 0.05, len: 0.25 });
    }
  }

  glass(lens, wipers) {
    const inside = this.inside, pane = inside && lens.glass, bus = pane ? this.shell : this.air;
    for (const e of lens.events) {
      const pan = clamp((e.x || rand(-0.5, 0.5)) * 0.6, -0.5, 0.5);
      if (e.type === 'drop') this.play('tap', (pane ? 0.3 : 0.2) * (0.3 + 0.7 * e.power), { bus, pan, rate: rand(0.6, 1.1), cut: pane ? 4500 : 2600, gap: 0.028 });
      else if (e.type === 'mud') this.play('clod', 0.12 + 0.34 * e.power, { bus, pan, rate: rand(1.15, 1.6), cut: 3600, gap: 0.05 });
      else if (e.type === 'wash') this.play('slosh', 0.25 + 0.55 * e.power, { bus, rate: rand(0.8, 1), gap: 0.5 });
      else { this.play('chip', 0.5 + 0.6 * e.power, { bus, pan, rate: rand(0.9, 1.1) }); this.play('stone', 0.4 * e.power, { bus, pan, rate: 1.3 }); }
    }
    for (const t of wipers.turns) if (t) this.play('wipe', inside ? 0.26 : 0.035, { bus: this.shell, rate: 0.72 / wipers.half, cut: 6000 });
  }

  update(dt, v, { eye, right, inside, muted, scene: S, under: U, wet = 0, sky = null }) {
    this.time += dt; this.punch *= Math.exp(-dt / 0.45);
    if (!this.ready || !eye) return;
    this.eye = eye; if (right) this.right = right;
    const t = this.ctx.currentTime, set = (p, x) => p.setTargetAtTime(x, t, 0.04);
    this.inside = inside;
    set(this.air.g.gain, muted ? 0 : inside ? 0.75 : 1); set(this.air.cut.frequency, inside ? 1900 : 18000); set(this.air.send.gain, inside ? 0.05 : this.air.wet);
    set(this.shell.g.gain, muted ? 0 : 1); set(this.shell.cut.frequency, inside ? 5200 : 18000); set(this.shell.send.gain, inside ? 0.02 : this.shell.wet);
    if (sky) this.storm(sky, inside, muted);
    if (muted || !S) return;
    for (const e of S.wreck.events) this.wreck(e);
    this.trees(S.timber);
    this.stones(S.movers);
    this.parts(v.loose, dt);
    this.plants(S.brush, Math.hypot(v.vel.x, v.vel.z));
    this.ground(v, S.dust, S.splash, dt);
    if (U) this.roll(U, v, wet);
    this.cabin(v, dt);
    this.chained(v, S.chains?.() ?? 0, dt);
    this.glass(S.lens, S.wipers);
    const go = S.wreck.leak && S.wreck.coolant > 0 ? S.wreck.leak * Math.sqrt(S.wreck.coolant) : 0, n = this.spot(v.pos);
    this.hum('steam', 0.3 * go * n.far * (inside ? 0.7 : 1), { rate: 0.8 + 0.25 * go, cut: 3000 + 5000 * go, pan: n.pan, tau: 0.3 });
  }
}
