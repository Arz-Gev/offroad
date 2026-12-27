import { ORIGIN } from '../origin.js';

const HALF = 3700, MAX = 7;
const pct = v => `${((v + HALF) / (2 * HALF) * 100).toFixed(2)}%`, esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

export function makeChart({ net }, { base, placeWorld, vehicle, heading, say }) {
  const v = { k: 1, x: 0, y: 0, moved: false };
  let box = null;
  const lay = () => {
    const w = box.clientWidth;
    v.x = Math.min(0, Math.max(w * (1 - v.k), v.x)); v.y = Math.min(0, Math.max(w * (1 - v.k), v.y));
    const el = box.firstElementChild;
    el.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`; el.style.setProperty('--k', 1 / v.k);
  };
  const zoom = (f, px, py) => { const k = Math.min(MAX, Math.max(1, v.k * f)), q = k / v.k; v.x = px - (px - v.x) * q; v.y = py - (py - v.y) * q; v.k = k; lay(); };
  const spot = e => { const r = box.getBoundingClientRect(); return [(e.clientX - r.left), (e.clientY - r.top)]; };

  function bind(el) {
    box = el;
    const down = new Map();
    let gap = 0;
    el.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0016), ...spot(e)); }, { passive: false });
    el.addEventListener('pointerdown', e => { down.set(e.pointerId, spot(e)); v.moved = false; gap = 0; });
    el.addEventListener('pointermove', e => {
      const was = down.get(e.pointerId), p = spot(e);
      if (!was) return;
      if (down.size === 2) {
        const [a, b] = [...down.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (gap) zoom(d / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        gap = d; v.moved = true;
      } else if (v.moved || Math.hypot(p[0] - was[0], p[1] - was[1]) > 4) { v.x += p[0] - was[0]; v.y += p[1] - was[1]; v.moved = true; lay(); } else return;
      down.set(e.pointerId, p);
    });
    for (const n of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(n, e => { down.delete(e.pointerId); gap = 0; });
  }

  return {
    html: list => `<div class="chart"><div class="chart-in"><button type="button" class="chart-go" data-chart aria-label="Map: click a road to go there"><img src="${base}region/map.webp" alt="" draggable="false"></button>${list.map((l, i) => `<button type="button" class="chart-at" data-loc="${i}" style="left:${pct(l.ax)};top:${pct(l.az)}" title="${esc(l.title)}">${i + 1}</button>`).join('')}<i class="chart-me"></i></div></div><p class="chart-n">Click any road to go there. Scroll to zoom, drag to move.</p>`,
    update(pane) {
      const el = pane.querySelector('.chart');
      if (!el) return;
      if (el !== box) bind(el);
      const me = el.querySelector('.chart-me').style;
      me.left = pct(vehicle().pos.x + ORIGIN.x); me.top = pct(vehicle().pos.z + ORIGIN.z); me.setProperty('--turn', `${(-heading() * 180 / Math.PI).toFixed(0)}deg`);
    },
    dragged: () => v.moved,
    go(e) {
      if (v.moved || !e.detail) return;
      const [px, py] = spot(e), w = box.clientWidth * v.k, X = (px - v.x) / w * 2 * HALF - HALF, Z = (py - v.y) / w * 2 * HALF - HALF, q = net.near(X, Z, 400)[0];
      if (!q) { say('place', 'No road near there', 'warn'); return; }
      const p = net.laneAt(q.road, 1, 0, Math.min(q.road.len - 4, Math.max(4, q.s)), {});
      placeWorld(p.x, p.z, p.yaw).then(ok => { if (ok) say('place', esc(q.road.name), 'good'); }, () => say('place', 'Could not get there', 'warn'));
    },
  };
}
