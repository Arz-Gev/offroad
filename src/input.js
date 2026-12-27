export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

export const BINDINGS = [
  { id: 'throttle', group: 'Driving', label: 'Throttle', keys: ['W', '↑'], pad: 'RT', touch: 'Gas' },
  { id: 'brake', group: 'Driving', label: 'Brake', keys: ['S', '↓'], pad: 'LT', touch: 'Brake' },
  { id: 'steer', group: 'Driving', label: 'Steer', keys: ['A', 'D'], alt: ['←', '→'], pad: 'L stick', touch: 'Steer' },
  { id: 'handbrake', group: 'Driving', label: 'Handbrake', keys: ['Space'], pad: 'A', touch: 'HB' },
  { id: 'clutch', group: 'Driving', label: 'Clutch pedal (manual with auto-clutch off)', keys: ['Shift'], pad: 'LB', touch: 'Clutch' },

  { id: 'shiftUp', group: 'Gearbox & 4×4', label: 'Shift up · automatic: selector P → R → N → D', codes: ['KeyE'], keys: ['E'], pad: 'RB', button: PAD.RB, touch: '▲' },
  { id: 'shiftDown', group: 'Gearbox & 4×4', label: 'Shift down · automatic: selector D → N → R → P', codes: ['KeyQ'], keys: ['Q'], pad: 'X', button: PAD.X, touch: '▼' },
  { id: 'gearbox', group: 'Gearbox & 4×4', label: 'Automatic ⇄ manual gearbox', codes: ['KeyM'], keys: ['M'], pad: 'View', button: PAD.VIEW },
  { id: 'autoClutch', group: 'Gearbox & 4×4', label: 'Manual: auto-clutch on / off · automatic: arcade reverse on / off', codes: ['KeyK'], keys: ['K'] },
  { id: 'range', group: 'Gearbox & 4×4', label: 'Transfer case HIGH / LOW (stop first)', codes: ['KeyT'], keys: ['T'], pad: 'D-pad ↓', button: PAD.DOWN, touch: 'Range' },
  { id: 'centreLock', group: 'Gearbox & 4×4', label: 'Centre diff lock', codes: ['KeyX'], keys: ['X'], pad: 'D-pad ←', button: PAD.LEFT, touch: 'Centre diff' },
  { id: 'lockers', group: 'Gearbox & 4×4', label: 'Axle lockers: rear → front + rear → off', codes: ['KeyZ'], keys: ['Z'], pad: 'D-pad →', button: PAD.RIGHT, touch: 'Lockers' },
  { id: 'traction', group: 'Gearbox & 4×4', label: 'Traction control on / off (brakes a spinning wheel)', codes: ['KeyY'], keys: ['Y'] },
  { id: 'abs', group: 'Gearbox & 4×4', label: 'ABS on / off (off: wheels can lock under braking)', codes: ['KeyB'], keys: ['B'] },
  { id: 'rwd', group: 'Gearbox & 4×4', label: '2WD (rear-wheel drive) ⇄ 4WD · HIGH range only', codes: ['KeyF'], keys: ['F'], touch: 'Drive' },

  { id: 'engineStart', group: 'Vehicle', label: 'Start engine', codes: ['KeyI'], keys: ['I'], pad: 'L stick click', button: PAD.LS, touch: 'Engine' },
  { id: 'engineStop', group: 'Vehicle', label: 'Stop engine', codes: ['KeyO'], keys: ['O'] },
  { id: 'pressureDown', group: 'Vehicle', label: 'Tyre pressure down (air down for grip)', codes: ['BracketLeft'], keys: ['['], touch: 'Tyres −' },
  { id: 'pressureUp', group: 'Vehicle', label: 'Tyre pressure up', codes: ['BracketRight'], keys: [']'], touch: 'Tyres +' },
  { id: 'headlights', group: 'Vehicle', label: 'Headlights off / low / high', codes: ['KeyL'], keys: ['L'], pad: 'D-pad ↑', button: PAD.UP, touch: 'Lights' },
  { id: 'auxLights', group: 'Vehicle', label: 'Extra lamps: a roof light bar, driving lamps or searchlights', codes: ['KeyJ'], keys: ['J'] },
  { id: 'hazards', group: 'Vehicle', label: 'Hazard lights', codes: ['KeyG'], keys: ['G'] },
  { id: 'swap', group: 'Vehicle', label: 'Get into the next parked car (park some in the menu: Car)', codes: ['Digit2'], keys: ['2'] },
  { id: 'recover', group: 'Vehicle', label: 'Recover: put the truck back on its wheels', codes: ['KeyR'], keys: ['R'], pad: 'B', button: PAD.B, touch: 'Recover', hold: 'repair' },
  { id: 'repair', group: 'Vehicle', label: 'Recover and repair (hold)', keys: ['R'], pad: 'B', touch: 'Recover' },

  { id: 'camera', group: 'Camera & world', label: 'Next camera: chase, cockpit, hood, wheel, orbit (and the gunner\'s sight on a turret)', codes: ['KeyC'], keys: ['C'], pad: 'Y', button: PAD.Y, touch: 'Cam' },
  { id: 'look', group: 'Camera & world', label: 'Look around · zoom', keys: ['Drag mouse', 'Wheel'], pad: 'R stick', touch: 'Drag · pinch' },
  { id: 'time', group: 'Camera & world', label: 'Time of day: jump to day, dusk, night', codes: ['KeyN'], keys: ['N'] },
  { id: 'weather', group: 'Camera & world', label: 'Weather: fair, cloudy, drizzle, rain, downpour, storm', codes: ['Digit3'], keys: ['3'] },

  { id: 'gunner', group: 'Turret', label: 'Gunner\'s sight on / off (click in it to aim with the mouse)', keys: ['Right mouse'], touch: 'Sight' },
  { id: 'fire', group: 'Turret', label: 'Fire (hold)', keys: ['Left mouse', 'Enter'], pad: 'R stick click', touch: 'Fire' },
  { id: 'aim', group: 'Turret', label: 'Turn the turret and the gun: arrows (W A S D drive), the numpad, or the mouse in the sight', keys: ['↑ ↓ ← →', 'Mouse'], alt: ['Num 8 2 4 6'], pad: 'R stick (in the sight)', touch: 'Drag' },
  { id: 'weapon', group: 'Turret', label: 'Gun: KPVT 14.5 mm ⇄ coaxial PKT 7.62 mm', codes: ['Digit1'], keys: ['1'], touch: 'Gun' },

  { id: 'menu', group: 'Game', label: 'Menu', codes: ['Escape'], keys: ['Esc'], pad: 'Menu', button: PAD.MENU, touch: 'Menu' },
  { id: 'locations', group: 'Game', label: 'Places: teleport anywhere on the map', codes: ['KeyP'], keys: ['P'] },
  { id: 'controls', group: 'Game', label: 'Controls (this list)', codes: ['KeyH'], keys: ['H'] },
  { id: 'mute', group: 'Game', label: 'Sound on / off', codes: ['KeyV'], keys: ['V'] },
  { id: 'suspension', group: 'Game', label: 'Chassis panel: wheel loads, travel, slip, lean', codes: ['KeyU'], keys: ['U'] },
  { id: 'telemetry', group: 'Game', label: 'Telemetry readout', codes: ['F3', 'Backquote'], keys: ['F3', '`'] },
  { id: 'tuning', group: 'Game', label: 'Tuning: engine, gearing, tyres, suspension, colliders', codes: ['Tab'], keys: ['Tab'], touch: 'Tuning' },
];

export const BINDING = Object.fromEntries(BINDINGS.map(b => [b.id, b]));

const MISSING = new Set();
export function setCarControls(missing) { MISSING.clear(); for (const id of missing) MISSING.add(id); }
export const hasControl = id => !MISSING.has(id);
export const carBindings = () => BINDINGS.filter(b => hasControl(b.id));
const KEY_ACTION = {};
const PAD_ACTION = {};
for (const b of BINDINGS) {
  for (const c of b.codes || []) KEY_ACTION[c] = b.id;
  if (b.button !== undefined) PAD_ACTION[b.button] = b.id;
}
const BROWSER_KEY = /^F\d+$/;
export const HOLD_MS = 600;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const padClass = l => ({ A: ' pad-a', B: ' pad-b', X: ' pad-x', Y: ' pad-y' })[l] || '';

export function capsHTML(id, device = 'kb', { all = false } = {}) {
  const b = BINDING[id];
  if (!b) return '';
  if (device === 'pad' && b.pad) return `<kbd class="cap pad${padClass(b.pad)}">${esc(b.pad)}</kbd>`;
  if (device === 'touch' && b.touch) return touchCapHTML(id);
  const keys = all && b.alt ? [...b.keys, ...b.alt] : b.keys;
  return keys.map(k => `<kbd class="cap">${esc(k)}</kbd>`).join('');
}
export function touchCapHTML(id) {
  const b = BINDING[id];
  return b && b.touch ? `<kbd class="cap touch">${esc(b.touch)}</kbd>` : '<span class="cap-none">–</span>';
}
export function padCapHTML(id) {
  const b = BINDING[id];
  return b && b.pad ? `<kbd class="cap pad${padClass(b.pad)}">${esc(b.pad)}</kbd>` : '<span class="cap-none">–</span>';
}

export class Input {
  constructor(el) {
    this.keys = new Set();
    this.pressed = new Set();
    this.raw = { throttle: 0, brake: 0, steer: 0, clutch: 0, handbrake: 0, analogSteer: false, fire: 0, aimX: 0, aimY: 0 };
    this.mouse = { dx: 0, dy: 0, wheel: 0, down: false, lastMove: 0, fire: false };
    this.touch = { throttle: 0, brake: 0, steer: 0, clutch: 0, handbrake: 0, fire: 0 };
    this.gunner = false;
    this.turret = false;
    this.sightLock = null;
    this.device = 'kb';
    this.onAction = null;
    this.onDevice = null;
    this.uiHandler = null;
    this.padPrev = {};
    this.padRepeat = {};
    this.holding = null;

    window.addEventListener('keydown', e => {
      if (e.target?.matches?.('input[type=text], textarea, select')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) { if (e.key === 'Meta') this.keys.clear(); return; }
      this.setDevice('kb');
      if (this.uiHandler && !e.repeat && this.uiHandler({ type: 'key', e })) { e.preventDefault(); return; }
      const action = KEY_ACTION[e.code];
      if (action || !BROWSER_KEY.test(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (action) this.act(action, 'kb', e.code);
    });
    window.addEventListener('keyup', e => { this.keys.delete(e.code); this.letGo(e.code); if (e.key === 'Meta') this.keys.clear(); });
    window.addEventListener('blur', () => { this.keys.clear(); this.letGo(); });
    el.addEventListener('mousedown', e => {
      e.preventDefault();
      if (e.button === 2) { if (this.onAction) this.onAction('gunner', 'kb'); return; }
      if (this.gunner && e.button === 0) {
        if (document.pointerLockElement) { this.mouse.fire = true; return; }
        this.sightLock?.();
      }
      this.mouse.down = true; this.mouse.lastMove = performance.now();
    });
    window.addEventListener('mouseup', e => { if (e.button === 0) this.mouse.fire = false; if (e.button !== 2) this.mouse.down = false; });
    window.addEventListener('mousemove', e => {
      if (this.mouse.down || document.pointerLockElement) {
        this.mouse.dx += e.movementX; this.mouse.dy += e.movementY;
        this.mouse.lastMove = performance.now();
      }
    });
    el.addEventListener('wheel', e => { this.mouse.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    el.addEventListener('contextmenu', e => e.preventDefault());
  }

  act(id, device, by) {
    this.onAction?.(id, device);
    const more = BINDING[id]?.hold;
    if (!more) return;
    this.letGo();
    this.holding = { by, timer: setTimeout(() => { this.holding = null; this.onAction?.(more, device); }, HOLD_MS) };
  }

  letGo(by) {
    if (!this.holding || by !== undefined && by !== this.holding.by) return;
    clearTimeout(this.holding.timer);
    this.holding = null;
  }

  setDevice(d) {
    if (this.device === d) return;
    this.device = d;
    if (this.onDevice) this.onDevice(d);
  }

  reset() {
    this.letGo();
    this.keys.clear();
    this.pressed.clear();
    this._thr = this._brk = 0;
    this.mouse.down = false; this.mouse.fire = false;
    for (const k in this.touch) this.touch[k] = 0;
  }

  down(...codes) { return codes.some(c => this.keys.has(c)); }
  hit(code) { return this.pressed.has(code); }

  update(dt) {
    const r = this.raw;
    const arrows = !this.turret;
    const up = this.down('KeyW') || (arrows && this.down('ArrowUp')), dn = this.down('KeyS') || (arrows && this.down('ArrowDown'));
    const lt = this.down('KeyA') || (arrows && this.down('ArrowLeft')), rt = this.down('KeyD') || (arrows && this.down('ArrowRight'));
    const ax = (this.down('Numpad6') || (!arrows && this.down('ArrowRight')) ? 1 : 0) - (this.down('Numpad4') || (!arrows && this.down('ArrowLeft')) ? 1 : 0);
    const ay = (this.down('Numpad8') || (!arrows && this.down('ArrowUp')) ? 1 : 0) - (this.down('Numpad2') || (!arrows && this.down('ArrowDown')) ? 1 : 0);
    let aimX = ax, aimY = ay;
    let fire = this.down('Enter', 'NumpadEnter') || (this.mouse.fire && !!document.pointerLockElement) ? 1 : 0;
    const ramp = (cur, on, upRate, downRate) => on ? Math.min(1, cur + upRate * dt) : Math.max(0, cur - downRate * dt);
    let thr = ramp(this._thr || 0, up, 2.2, 5);
    let brk = ramp(this._brk || 0, dn, 3.5, 6);
    this._thr = thr; this._brk = brk;
    let steer = (rt ? 1 : 0) - (lt ? 1 : 0);
    let clutch = this.down('ShiftLeft', 'ShiftRight') ? 1 : 0;
    let hb = this.down('Space') ? 1 : 0;
    r.analogSteer = false;
    if (this.device === 'touch') {
      const t = this.touch;
      thr = Math.max(thr, t.throttle); brk = Math.max(brk, t.brake);
      if (!lt && !rt) { steer = t.steer; r.analogSteer = true; }
      clutch = Math.max(clutch, t.clutch); hb = Math.max(hb, t.handbrake);
      fire = Math.max(fire, t.fire);
    }

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = [...pads].find(p => p && p.connected);
    if (this.holding?.by?.pad !== undefined && !gp?.buttons[this.holding.by.pad]?.pressed) this.letGo();
    if (gp) {
      const ax = gp.axes[0] || 0;
      const rtA = gp.buttons[7]?.value || 0, ltA = gp.buttons[6]?.value || 0;
      const active = Math.abs(ax) > 0.12 || Math.abs(gp.axes[1] || 0) > 0.3 || rtA > 0.05 || ltA > 0.05 || gp.buttons.some(b => b.pressed);
      if (active) this.setDevice('pad');
      const edge = i => { const p = !!gp.buttons[i]?.pressed; const e = p && !this.padPrev[i]; this.padPrev[i] = p; return e; };
      if (this.uiHandler) {
        const now = performance.now();
        const dir = (name, held) => {
          const st = this.padRepeat[name] || (this.padRepeat[name] = { on: false, next: 0 });
          if (!held) { st.on = false; return; }
          if (!st.on) { st.on = true; st.next = now + 380; this.uiHandler?.({ type: 'pad', btn: name }); }
          else if (now >= st.next) { st.next = now + 110; this.uiHandler?.({ type: 'pad', btn: name }); }
        };
        const b = i => !!gp.buttons[i]?.pressed;
        dir('up', b(PAD.UP));
        dir('down', b(PAD.DOWN));
        dir('left', b(PAD.LEFT));
        dir('right', b(PAD.RIGHT));
        for (const i of [PAD.UP, PAD.DOWN, PAD.LEFT, PAD.RIGHT]) this.padPrev[i] = b(i);
        if (edge(PAD.A)) this.uiHandler?.({ type: 'pad', btn: 'accept' });
        if (edge(PAD.B)) this.uiHandler?.({ type: 'pad', btn: 'back' });
        if (edge(PAD.MENU)) this.uiHandler?.({ type: 'pad', btn: 'menu' });
        if (edge(PAD.LB)) this.uiHandler?.({ type: 'pad', btn: 'prevTab' });
        if (edge(PAD.RB)) this.uiHandler?.({ type: 'pad', btn: 'nextTab' });
        for (const i of Object.keys(PAD_ACTION)) this.padPrev[i] = !!gp.buttons[i]?.pressed;
      }
      if (this.device === 'pad') {
        const dz = v => Math.abs(v) < 0.08 ? 0 : (v - Math.sign(v) * 0.08) / 0.92;
        steer = Math.sign(dz(ax)) * Math.pow(Math.abs(dz(ax)), 1.4);
        thr = Math.max(thr, rtA); brk = Math.max(brk, ltA);
        r.analogSteer = true;
        if (!this.uiHandler) {
          if (gp.buttons[PAD.A]?.pressed) hb = 1;
          if (gp.buttons[PAD.LB]?.pressed) clutch = 1;
          for (const i in PAD_ACTION) if (edge(+i)) this.act(PAD_ACTION[i], 'pad', { pad: +i });
        }
        if (this.gunner) {
          const rs = v => Math.abs(v) < 0.12 ? 0 : Math.sign(v) * Math.pow((Math.abs(v) - 0.12) / 0.88, 1.6);
          aimX += rs(gp.axes[2] || 0); aimY -= rs(gp.axes[3] || 0);
        } else {
          this.mouse.dx += (gp.axes[2] || 0) * 14; this.mouse.dy += (gp.axes[3] || 0) * 10;
          if (Math.abs(gp.axes[2] || 0) > 0.2 || Math.abs(gp.axes[3] || 0) > 0.2) this.mouse.lastMove = performance.now();
        }
        if (gp.buttons[PAD.RS]?.pressed) fire = 1;
      } else if (!this.uiHandler) {
        for (const i in PAD_ACTION) this.padPrev[i] = !!gp.buttons[i]?.pressed;
      }
    }
    r.throttle = thr; r.brake = brk; r.steer = steer; r.clutch = clutch; r.handbrake = hb;
    r.fire = fire; r.aimX = Math.max(-1, Math.min(1, aimX)); r.aimY = Math.max(-1, Math.min(1, aimY));
  }

  endFrame() {
    this.pressed.clear();
    this.mouse.dx = 0; this.mouse.dy = 0; this.mouse.wheel = 0;
  }
}
