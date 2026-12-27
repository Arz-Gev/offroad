import { Ambience } from './ambience.js';
import { HitSounds } from './hitSounds.js';
import { WorldSounds, miry } from './worldSounds.js';
import { soundSpec } from './engineSpecs.js';
import { exhaustIR, bayIR, outdoorIR, engineMix } from './space.js';

const KIND = { Dirt: 'gravel', Grass: 'grass', Mud: 'mud', Sand: 'sand', Rock: 'hard', Wood: 'hard', Concrete: 'hard', Asphalt: 'hard' };
const TREAD = 22;
const OWN = { gravel: 0.5, mud: 0.45, grass: 0.4, sand: 0.4, spray: 0.45, wade: 0.7 };

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.volume = 1;
    this.paused = false;
    this.lastGrind = 0;
    this.preset = 'v8';
    this.under = { gravel: 0, grass: 0, mud: 0, sand: 0, hard: 0, skid: 0, spray: 0, wade: 0 };
  }

  setEngine(preset) {
    if (preset === this.preset) return;
    this.preset = preset;
    this.engine?.port.postMessage({ spec: soundSpec(preset) });
  }

  async start() {
    if (this.ctx) { this.wakeUp(); return; }
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.wakeUp();
    try { await Promise.all([ctx.audioWorklet.addModule(new URL('./engine-worklet.js', import.meta.url)), ctx.audioWorklet.addModule(new URL('./ground-worklet.js', import.meta.url))]); } catch (e) { this.ctx = null; ctx.close(); throw e; }
    const master = ctx.createGain();
    master.gain.value = this.masterLevel();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -4; lim.knee.value = 2; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.09;
    master.connect(comp).connect(lim).connect(ctx.destination);
    this.master = master;

    const room = (list) => {
      const c = ctx.createConvolver(), b = ctx.createBuffer(list.length, list[0].length, ctx.sampleRate);
      list.forEach((h, i) => b.copyToChannel(h, i));
      c.normalize = false; c.buffer = b;
      return c;
    };
    const filter = (type, f, q = 0.7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
    const level = (g = 0) => { const n = ctx.createGain(); n.gain.value = g; return n; };
    this.echo = level(1);
    this.echoOut = level(0.8);
    this.echo.connect(room(outdoorIR(ctx.sampleRate))).connect(this.echoOut).connect(master);

    this.engine = new AudioWorkletNode(ctx, 'engine', { numberOfInputs: 0, outputChannelCount: [3], processorOptions: { spec: soundSpec(this.preset) } });
    const split = ctx.createChannelSplitter(3);
    this.engine.connect(split);
    const bus = this.bus = level(0.95), boom = filter('peaking', 58, 1.1), boom2 = filter('peaking', 124, 1.4);
    this.part = { ex: level(1), en: level(0.5), body: level(0.12), exCut: filter('lowpass', 12000), enCut: filter('lowpass', 6000), boom, boom2, send: level(0.05) };
    const P = this.part, exRoom = room(exhaustIR(ctx.sampleRate)), enRoom = room(bayIR(ctx.sampleRate));
    split.connect(exRoom, 0); exRoom.connect(P.exCut).connect(P.ex).connect(bus);
    split.connect(enRoom, 1); enRoom.connect(P.enCut).connect(P.en).connect(bus);
    split.connect(P.body, 2); P.body.connect(bus);
    bus.connect(boom).connect(boom2).connect(master);
    bus.connect(P.send).connect(this.echo);

    this.ground = new AudioWorkletNode(ctx, 'ground', { numberOfInputs: 0, outputChannelCount: [2] });
    this.groundCut = filter('lowpass', 14000);
    this.groundGain = level(0);
    this.ground.connect(this.groundCut).connect(this.groundGain).connect(master);

    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const noise = ctx.createBufferSource();
    noise.buffer = buf; noise.loop = true; noise.start();

    const chain = (type, f, q, g0 = 0) => {
      const f1 = ctx.createBiquadFilter(); f1.type = type; f1.frequency.value = f; f1.Q.value = q;
      const g = ctx.createGain(); g.gain.value = g0;
      noise.connect(f1).connect(g).connect(master);
      return { f: f1, g };
    };
    this.wind = chain('lowpass', 600, 0.5);
    this.grind = chain('bandpass', 1400, 4);
    this.mesh = [chain('bandpass', 400, 34), chain('bandpass', 800, 40)];
    this.ambience = new Ambience(ctx, master);
    this.ambience.load(import.meta.env.BASE_URL);
    this.hits = new HitSounds(ctx, master, this.echo);
    this.hits.load(import.meta.env.BASE_URL);
    this.world = new WorldSounds(ctx, master, this.echo);
    this.world.load(import.meta.env.BASE_URL);
    this.ready = true;
    this.wakeUp();
  }

  wakeUp() { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); }

  gunshot(kind) {
    if (!this.ready || this.ctx.state !== 'running') return;
    const ctx = this.ctx, t = ctx.currentTime + 0.003;
    const K = { kpvt: { lp: 2600, dec: 0.16, f0: 78, f1: 34, thump: 0.95, crack: 0.7, clank: 0.18 },
      pkt: { lp: 4200, dec: 0.07, f0: 140, f1: 70, thump: 0.45, crack: 0.5, clank: 0.1 },
      far: { lp: 900, dec: 0.25, f0: 60, f1: 30, thump: 0.25, crack: 0.12, clank: 0 } }[kind] || { lp: 2600, dec: 0.12, f0: 80, f1: 40, thump: 0.6, crack: 0.5, clank: 0.1 };
    const out = ctx.createGain(); out.connect(this.master);
    const far = ctx.createGain(); far.gain.value = kind === 'far' ? 1.3 : 0.75; out.connect(far).connect(this.echo);
    setTimeout(() => { out.disconnect(); far.disconnect(); }, 1200);
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuf;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = K.lp * (0.9 + Math.random() * 0.2); lp.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(K.crack, t + 0.002); ng.gain.exponentialRampToValueAtTime(0.001, t + K.dec);
    n.connect(lp).connect(ng).connect(out);
    n.start(t, Math.random() * 1.5); n.stop(t + K.dec + 0.02);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(K.f0, t); o.frequency.exponentialRampToValueAtTime(K.f1, t + K.dec);
    const og = ctx.createGain(); og.gain.setValueAtTime(K.thump, t); og.gain.exponentialRampToValueAtTime(0.001, t + K.dec * 1.3);
    o.connect(og).connect(out); o.start(t); o.stop(t + K.dec * 1.4);
    if (K.clank) {
      const c = ctx.createBufferSource(); c.buffer = this.noiseBuf;
      const bf = ctx.createBiquadFilter(); bf.type = 'bandpass'; bf.frequency.value = 2300; bf.Q.value = 6;
      const cg = ctx.createGain(); cg.gain.setValueAtTime(K.clank, t + 0.025); cg.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      c.connect(bf).connect(cg).connect(out); c.start(t + 0.02, Math.random()); c.stop(t + 0.08);
    }
  }

  impact(kind, p) {
    if (!this.ready || this.ctx.state !== 'running' || !this.listener || this.impactCool > 0) return;
    const L = this.listener, d = Math.hypot(p.x - L.x, p.y - L.y, p.z - L.z);
    const level = (kind === 'hard' ? 0.5 : kind === 'water' ? 0.35 : 0.4) / (1 + d / 25);
    if (level < 0.01) return;
    this.impactCool = 0.03;
    const ctx = this.ctx, t = ctx.currentTime + d / 343;
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = kind === 'hard' ? 'bandpass' : 'lowpass';
    f.frequency.value = kind === 'hard' ? 1800 + Math.random() * 1200 : kind === 'water' ? 1400 : 500; f.Q.value = kind === 'hard' ? 3 : 0.7;
    const g = ctx.createGain(); g.gain.setValueAtTime(level, t); g.gain.exponentialRampToValueAtTime(0.0005, t + (kind === 'hard' ? 0.09 : 0.16));
    n.connect(f).connect(g); g.connect(this.master); g.connect(this.echo); n.start(t, Math.random()); n.stop(t + 0.2);
    n.onended = () => g.disconnect();
  }

  update(dt, v, opts) {
    if (!this.ready) return;
    this.impactCool = Math.max(0, (this.impactCool || 0) - dt);
    const ctx = this.ctx, t = ctx.currentTime, d = v.drivetrain;
    this.setEngine(v.P.engine.preset);
    const p = this.engine.parameters;
    p.get('rpm').setTargetAtTime(d.rpm, t, 0.01);
    p.get('load').setTargetAtTime(Math.max(0, Math.min(1, d.load)), t, 0.03);
    p.get('throttle').setTargetAtTime(d.thr, t, 0.03);
    p.get('running').setValueAtTime(d.running ? d.fire : 0, t);
    const inside = opts.cockpit;
    const L = this.listener, dx = L ? L.x - v.pos.x : 0, dy = L ? L.y - v.pos.y : 0, dz = L ? L.z - v.pos.z : 0, dist = Math.max(0.5, Math.hypot(dx, dy, dz));
    const M = engineMix({ inside, ahead: -(dx * v.back.x + dy * v.back.y + dz * v.back.z) / dist, dist, rear: soundSpec(this.preset).rear }), E = this.part;
    const [crank, crankRate = 1, crankRpm = 200] = soundSpec(this.preset).crank;
    this.hits.starter(d.cranking && (!d.running || d.rpm < 2.2 * crankRpm), crank, crankRate * Math.min(1.1, Math.max(0.88, 0.5 + 0.5 * d.rpm / crankRpm)));
    this.hits.update(dt, v, { inside, far: Math.min(1.1, Math.pow(7 / Math.max(3, dist), 0.7)), muted: this.muted, panOf: e => {
      if (!L || !opts.right) return 0;
      const x = e.x - L.x, y = e.y - L.y, z = e.z - L.z;
      return 0.6 * (x * opts.right.x + y * opts.right.y + z * opts.right.z) / Math.max(1, Math.hypot(x, y, z));
    } });
    const room = 1 - 0.45 * Math.min(1, this.world.punch);
    if (this.world.punch > 0.5) this.ambience.hush(7 + 9 * this.world.punch);
    this.bus.gain.setTargetAtTime(this.muted ? 0 : 0.95 * room, t, 0.05);
    for (const k of ['ex', 'en', 'body']) E[k].gain.setTargetAtTime(M[k], t, 0.08);
    E.exCut.frequency.setTargetAtTime(M.exCut, t, 0.08); E.enCut.frequency.setTargetAtTime(M.enCut, t, 0.08);
    E.boom.gain.setTargetAtTime(inside ? 5 : 0, t, 0.08); E.boom2.gain.setTargetAtTime(inside ? 3.5 : 0, t, 0.08);
    E.send.gain.setTargetAtTime(inside ? 0.012 : 0.05, t, 0.08);

    const speed = Math.abs(v.speed), U = this.under, nW = v.wheels.length;
    for (const k in U) U[k] = 0;
    for (const w of v.wheels) {
      const deep = v.hydro ? v.hydro.depth[w.i] : 0;
      if (deep > 0.03) U.wade += Math.min(1, 0.25 + deep / 0.35) / nW;
      if (!w.contact) continue;
      const s = w.surf, dry = 1 - Math.min(1, deep / 0.15), sv = Math.min(1, (w.slipVel || 0) / 6) * Math.min(1, w.FnAvg / 4000);
      const mud = miry(w), kind = KIND[s.name] || 'gravel';
      U.mud += mud * (1 - 0.4 * (1 - dry)) / nW;
      if (kind !== 'mud') U[kind] += dry * (1 - mud) / nW;
      if (s.soft > 0.3) U.spray += dry * sv * (1 - Math.min(1, 1.3 * mud)) / nW; else U.skid += dry * sv / nW;
    }
    this.world.update(dt, v, { eye: L, right: opts.right, inside, muted: this.muted, scene: opts.scene, under: U, wet: opts.wet || 0, sky: opts.sky });
    const m = this.muted ? 0 : 1;
    const amb = inside ? 0.7 : 1;
    const g = this.ground.parameters, rain = opts.rain || 0;
    const own = this.world.ready ? OWN : {};
    for (const k in U) g.get(k).setTargetAtTime(U[k] * (own[k] ?? 1), t, 0.03);
    g.get('speed').setTargetAtTime(speed, t, 0.04);
    g.get('tread').setTargetAtTime(speed / (2 * Math.PI * v.R) * TREAD, t, 0.03);
    g.get('wet').setTargetAtTime(opts.wet || 0, t, 0.3);
    g.get('rain').setTargetAtTime(rain, t, 0.3);
    g.get('roof').setTargetAtTime(inside ? 1 : 0, t, 0.05);
    this.groundGain.gain.setTargetAtTime(m * room * (inside ? 0.5 : 0.62 * Math.min(1.2, Math.pow(7 / Math.max(3, dist), 0.6))), t, 0.05);
    this.groundCut.frequency.setTargetAtTime(inside ? 1700 + 2600 * rain : 14000, t, 0.05);
    this.wind.g.gain.setTargetAtTime(m * amb * Math.min(0.35, speed * speed * 0.00025), t, 0.1);
    this.wind.f.frequency.setTargetAtTime(300 + speed * 30, t, 0.2);
    if (opts.amb) this.ambience.update(dt, { ...opts.amb, inside });
    const prop = Math.abs(d.wheelMean() * v.P.finalDrive);
    const tq = Math.min(1, d.propTorque.reduce((s, x) => s + Math.abs(x), 0) / 3000);
    const tooth = Math.max(20, prop * 9 / (2 * Math.PI) * 4), whine = m * (d.range === 'low' ? 0.42 : 0.13) * Math.min(1, prop / 40) * (0.3 + tq);
    this.mesh.forEach((c, i) => { c.f.frequency.setTargetAtTime(tooth * (i + 1), t, 0.03); c.g.gain.setTargetAtTime(whine * (i ? 0.45 : 1), t, 0.05); });
    if (d.grind > 0 && this.lastGrind <= 0) this.grind.g.gain.setTargetAtTime(m * 0.16, t, 0.025);
    if (d.grind <= 0 && this.lastGrind > 0) this.grind.g.gain.setTargetAtTime(0, t, 0.06);
    if (d.grind > 0) {
      this.grind.f.frequency.setTargetAtTime(1150 + Math.random() * 550, t, 0.02);
      this.grind.g.gain.setTargetAtTime(m * 0.16 * (0.6 + 0.4 * Math.random()) * Math.min(1, d.grind / 0.15), t, 0.015);
    }
    this.lastGrind = d.grind;
  }

  toggleMute() { this.setMuted(!this.muted); return this.muted; }
  setMuted(m) { this.muted = !!m; this.applyMaster(); }

  masterLevel() { return this.paused || this.muted ? 0 : 0.8 * this.volume; }
  applyMaster() { if (this.master) this.master.gain.setTargetAtTime(this.masterLevel(), this.ctx.currentTime, 0.04); }
  setVolume(v) { this.volume = Math.max(0, Math.min(1, v)); this.applyMaster(); }
  setPaused(p) { this.paused = !!p; this.applyMaster(); }
  get state() { return this.ctx ? this.ctx.state : 'locked'; }
}
