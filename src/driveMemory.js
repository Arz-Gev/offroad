import { storage } from './settings.js';

const KEY = 'offroad.drive.v1';
const read = () => { try { const s = JSON.parse(storage.get(KEY) || '{}'); return s && typeof s === 'object' ? { cars: {}, ...s } : { cars: {} }; } catch { return { cars: {} }; } };

export class DriveMemory {
  constructor() { this.all = read(); this.last = ''; this.wait = 0; this.v = null; }

  state(v) {
    const d = v.drivetrain;
    return { tc: v.tc, abs: v.abs, car: { low: d.range === 'low', rwd: d.rwd, centre: d.centerLock, locks: [...d.locks] } };
  }

  recall(v) {
    const d = v.drivetrain, L = d.layout, { tc, abs, cars } = this.all, s = cars[v.P.car];
    if (typeof tc === 'boolean') v.tc = tc;
    if (typeof abs === 'boolean') v.abs = abs;
    if (!s) return;
    if (L.rwd.length && typeof s.rwd === 'boolean') d.rwd = s.rwd;
    if (s.low && v.P.transfer.low && !d.rwd) d.range = 'low';
    if (s.centre && d.canLockCentre && !d.rwd) d.centerLock = true;
    if (L.lockers && Array.isArray(s.locks)) L.axles.forEach((ax, a) => { if (ax.driven && ax.diff !== 'lsd') d.locks[a] = !!s.locks[a]; });
  }

  watch(dt, v) {
    if (v !== this.v) { this.v = v; this.last = JSON.stringify(this.state(v)); return; }
    if ((this.wait -= dt) > 0) return;
    this.wait = 0.4;
    const s = this.state(v), now = JSON.stringify(s);
    if (now === this.last) return;
    this.last = now;
    this.all = { tc: s.tc, abs: s.abs, cars: { ...this.all.cars, [v.P.car]: s.car } };
    storage.set(KEY, JSON.stringify(this.all));
  }

  forget(v) { v.tc = v.abs = true; }
}
