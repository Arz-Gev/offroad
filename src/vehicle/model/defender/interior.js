import * as THREE from 'three';
import { D } from './dims.js';
import { mesh, rbox, span, bar, pipe, extrudeProfile, extrudeFront, extrudeShape, plate, frame, mirrorGlass, rrShape, rrPath, grid, latheX, reshape } from '../geom.js';
import { lettering } from './details.js';

export const EYE = new THREE.Vector3(D.DX, 1.71, 0.03);

const PX = 2048, TAU = Math.PI * 2;
const ICONS = ['lamp', 'spot', 'rear', 'hazard', 'heat', 'fan', 'lock', 'wash'];

function printTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = PX;
  const g = c.getContext('2d'), INK = '#ece9df', DIM = '#a9aaa6', RED = '#e2382a';
  g.fillStyle = '#08090a';
  g.fillRect(0, 0, PX, PX);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const font = (px, w = 600) => { g.font = `${w} ${px}px "Bahnschrift", "DIN Alternate", "Roboto Condensed", "Helvetica Neue", Arial, sans-serif`; };
  const text = (t, x, y, px, w, color = INK) => { font(px, w); g.fillStyle = color; g.fillText(t, x, y); };
  const line = (x0, y0, x1, y1, w, color = INK) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  const at = (cx, cy, fn) => { g.save(); g.translate(cx, cy); fn(); g.restore(); };
  const A0 = Math.PI * 0.75, SW = Math.PI * 1.5;
  const plateBg = r => {
    const grd = g.createRadialGradient(0, -r * 0.2, r * 0.05, 0, 0, r * 1.02);
    grd.addColorStop(0, '#1b1d1f'); grd.addColorStop(0.75, '#101113'); grd.addColorStop(1, '#0a0b0c');
    g.fillStyle = grd; g.beginPath(); g.arc(0, 0, r * 1.02, 0, TAU); g.fill();
    g.globalAlpha = 0.05; g.strokeStyle = '#fff'; g.lineWidth = 1;
    for (let k = 1; k < 26; k++) { g.beginPath(); g.arc(0, 0, r * k / 26, 0, TAU); g.stroke(); }
    g.globalAlpha = 1;
  };
  const tick = (a, r0, r1, w, color) => line(Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r1, Math.sin(a) * r1, w, color);
  const dial = (cx, cy, r, max, major, minor, red, label) => at(cx, cy, () => {
    plateBg(r);
    if (red !== undefined) { g.strokeStyle = RED; g.lineWidth = r * 0.05; g.beginPath(); g.arc(0, 0, r * 0.915, A0 + SW * red / max, A0 + SW); g.stroke(); }
    const n = Math.round(max / major) * minor;
    for (let i = 0; i <= n; i++) {
      const v = i / n * max, a = A0 + SW * i / n, big = i % minor === 0, half = i % minor === minor / 2, hot = red !== undefined && v >= red - 1e-6;
      tick(a, r * 0.94, r * (big ? 0.79 : half ? 0.845 : 0.875), r * (big ? 0.026 : 0.0115), hot ? RED : INK);
      if (big) text(String(v), Math.cos(a) * r * 0.625, Math.sin(a) * r * 0.625, r * (max > 10 ? 0.155 : 0.19), 600);
    }
    text(label, 0, r * (max > 10 ? -0.3 : 0.4), r * 0.085, 500, DIM);
  });
  dial(512, 512, 500, 160, 20, 4, undefined, 'km/h');
  dial(1536, 512, 500, 6, 1, 4, 5, 'r/min x1000');
  at(512, 512, () => {
    const grd = g.createLinearGradient(0, 215, 0, 285);
    grd.addColorStop(0, '#6f786a'); grd.addColorStop(1, '#8a9382');
    g.fillStyle = '#050505'; g.beginPath(); g.roundRect(-138, 205, 276, 90, 12); g.fill();
    g.fillStyle = grd; g.beginPath(); g.roundRect(-128, 214, 256, 72, 6); g.fill();
    g.font = '600 58px "Consolas", "Menlo", monospace'; g.fillStyle = '#12150f'; g.fillText('048 217', 0, 253);
    text('DEFENDER', 0, 345, 34, 600, DIM);
  });
  const small = (cx, cy, r, left, right, icon, hot) => at(cx, cy, () => {
    plateBg(r);
    for (let i = 0; i <= 8; i++) tick(A0 + SW * i / 8, r * 0.93, r * (i % 4 ? 0.8 : 0.7), r * (i % 4 ? 0.025 : 0.05), i === hot ? RED : INK);
    text(left, -r * 0.4, r * 0.42, r * 0.22, 600); text(right, r * 0.4, r * 0.42, r * 0.22, 600);
    g.strokeStyle = DIM; g.fillStyle = DIM; g.lineWidth = r * 0.035; g.lineJoin = 'round';
    if (icon === 'fuel') {
      g.strokeRect(-r * 0.13, r * 0.56, r * 0.18, r * 0.25); g.fillRect(-r * 0.09, r * 0.6, r * 0.1, r * 0.08);
      g.beginPath(); g.moveTo(r * 0.05, r * 0.66); g.lineTo(r * 0.13, r * 0.68); g.lineTo(r * 0.13, r * 0.78); g.stroke();
    } else {
      g.beginPath(); g.moveTo(0, r * 0.52); g.lineTo(0, r * 0.72); g.stroke(); g.beginPath(); g.arc(0, r * 0.76, r * 0.055, 0, TAU); g.fill();
      g.beginPath(); g.moveTo(-r * 0.18, r * 0.85); g.quadraticCurveTo(-r * 0.09, r * 0.79, 0, r * 0.85); g.quadraticCurveTo(r * 0.09, r * 0.91, r * 0.18, r * 0.85); g.stroke();
    }
  });
  small(256, 1280, 240, 'E', 'F', 'fuel', 0);
  small(768, 1280, 240, 'C', 'H', 'temp', 8);
  const tilt = (cx, cy, r, label) => at(cx, cy, () => {
    plateBg(r);
    for (const s of [0, Math.PI]) for (let d = -50; d <= 50; d += 5) {
      const a = s + d * Math.PI / 180, big = d % 10 === 0;
      tick(a, r * 0.94, r * (big ? 0.8 : 0.87), r * (big ? 0.028 : 0.016), Math.abs(d) >= 35 ? RED : INK);
      if (big && d % 20 === 0) text(String(Math.abs(d)), Math.cos(a) * r * 0.67, Math.sin(a) * r * 0.67, r * 0.145, 600);
    }
    text(label, 0, -r * 0.62, r * 0.15, 600, DIM);
  });
  tilt(1280, 1280, 240, 'PITCH');
  tilt(1792, 1280, 240, 'ROLL');

  ICONS.forEach((name, k) => at(k * 128 + 64, 1600, () => {
    g.fillStyle = '#151617'; g.fillRect(-64, -64, 128, 128);
    g.strokeStyle = INK; g.fillStyle = INK; g.lineWidth = 7; g.lineCap = 'round'; g.lineJoin = 'round';
    const rays = (x0, x1, dy, n) => { for (let i = 0; i < n; i++) { const y = -24 + i * 48 / (n - 1); line(x0, y, x1, y + dy, 6); } };
    if (name === 'lamp' || name === 'spot' || name === 'rear') {
      const d = name === 'rear' ? -1 : 1;
      g.beginPath(); g.moveTo(d * 4, -28); g.quadraticCurveTo(d * 46, -26, d * 46, 0); g.quadraticCurveTo(d * 46, 26, d * 4, 28); g.closePath(); g.stroke();
      rays(-d * 10, -d * 44, name === 'spot' ? 0 : 10, 4);
    } else if (name === 'hazard') {
      g.strokeStyle = RED; for (const r of [44, 20]) { g.beginPath(); g.moveTo(0, -r); g.lineTo(r * 0.95, r * 0.72); g.lineTo(-r * 0.95, r * 0.72); g.closePath(); g.stroke(); }
    } else if (name === 'heat') {
      g.strokeRect(-42, -26, 84, 52); for (const x of [-20, 0, 20]) { g.beginPath(); g.moveTo(x, 16); g.bezierCurveTo(x - 12, 4, x + 12, -4, x, -16); g.stroke(); }
    } else if (name === 'fan') {
      for (let i = 0; i < 3; i++) { g.save(); g.rotate(i * TAU / 3); g.beginPath(); g.ellipse(0, -24, 12, 20, 0.35, 0, TAU); g.fill(); g.restore(); }
    } else if (name === 'lock') {
      line(-34, 0, 34, 0, 7); for (const s of [-1, 1]) { line(s * 34, -26, s * 34, 26, 12); } g.beginPath(); g.moveTo(-12, -14); g.lineTo(12, 14); g.moveTo(12, -14); g.lineTo(-12, 14); g.stroke();
    } else { g.beginPath(); g.arc(0, 30, 48, Math.PI * 1.2, Math.PI * 1.8); g.stroke(); line(0, 32, 14, -10, 7); }
  }));
  [['battery', RED], ['oil', RED], ['brake', RED], ['engine', '#f0a020']].forEach(([name, color], k) => at(1024 + k * 128 + 64, 1600, () => {
    g.strokeStyle = g.fillStyle = color; g.lineWidth = 8; g.lineJoin = 'round';
    if (name === 'battery') { g.strokeRect(-40, -20, 80, 48); g.fillRect(-30, -34, 18, 14); g.fillRect(12, -34, 18, 14); line(-26, 4, -8, 4, 7, color); line(8, 4, 26, 4, 7, color); line(17, -5, 17, 13, 7, color); }
    else if (name === 'oil') { g.beginPath(); g.moveTo(-42, -8); g.lineTo(-20, -8); g.lineTo(-6, 0); g.lineTo(22, 0); g.lineTo(46, -16); g.lineTo(24, 26); g.lineTo(-20, 26); g.lineTo(-20, -8); g.stroke(); }
    else if (name === 'brake') { g.beginPath(); g.arc(0, 0, 27, 0, TAU); g.stroke(); for (const s of [0, Math.PI]) { g.beginPath(); g.arc(0, 0, 44, s - 0.8, s + 0.8); g.stroke(); } text('!', 0, 3, 46, 700, color); }
    else { g.strokeRect(-26, -20, 52, 42); line(-40, 0, -26, 0, 8, color); line(26, 0, 42, 0, 8, color); line(-12, -32, 12, -32, 8, color); line(0, -32, 0, -20, 8, color); }
  }));

  at(0, 1792, () => {
    g.fillStyle = '#050607'; g.fillRect(0, 0, 1024, 256);
    const lcd = g.createLinearGradient(0, 0, 0, 256);
    lcd.addColorStop(0, '#0d1a14'); lcd.addColorStop(1, '#13251c');
    g.fillStyle = lcd; g.fillRect(16, 16, 992, 224);
    const glow = '#7fe0a8';
    g.textAlign = 'left'; g.fillStyle = glow;
    g.font = '600 118px "Consolas", "Menlo", monospace'; g.fillText('CH 19', 60, 118);
    g.font = '600 52px "Consolas", "Menlo", monospace'; g.fillText('27.185 MHz  AM', 62, 200);
    for (let k = 0; k < 9; k++) { g.globalAlpha = k < 5 ? 1 : 0.22; g.fillRect(560 + k * 46, 140 - k * 9, 28, 24 + k * 9); }
    g.globalAlpha = 1; g.textAlign = 'center';
  });
  const pattern = (cx, slots, labels) => at(cx, 1920, () => {
    g.fillStyle = '#0d0e0f'; g.fillRect(-128, -128, 256, 256);
    const xs = slots.map((_, i) => (i - (slots.length - 1) / 2) * 54);
    line(xs[0], 0, xs.at(-1), 0, 9);
    slots.forEach((h, i) => line(xs[i], h[0] ? -42 : 0, xs[i], h[1] ? 42 : 0, 9));
    labels.forEach(([t, i, s]) => text(t, xs[i], s * 74, 46, 600));
  });
  pattern(1152, [[1, 0], [1, 1], [1, 1], [1, 0]], [['R', 0, -1], ['1', 1, -1], ['2', 1, 1], ['3', 2, -1], ['4', 2, 1], ['5', 3, -1]]);
  at(1408, 1920, () => {
    g.fillStyle = '#0d0e0f'; g.fillRect(-128, -128, 256, 256);
    line(0, -44, 0, 44, 9); text('H', 0, 78, 50, 600); text('L', 0, -78, 50, 600); text('N', 34, 0, 40, 600);
  });
  at(1664, 1920, () => {
    g.fillStyle = '#101112'; g.fillRect(-128, -128, 256, 256);
    g.strokeStyle = DIM; g.lineWidth = 8; g.beginPath(); g.arc(0, 0, 112, 0, TAU); g.stroke();
    g.fillStyle = INK;
    g.beginPath(); g.moveTo(-74, 44); g.lineTo(-24, -40); g.lineTo(-4, -8); g.lineTo(22, -52); g.lineTo(78, 44); g.closePath(); g.fill();
    text('110', 0, 74, 40, 700);
  });

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function printed(geo, mat, cx, cy, hw, hh = hw) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (cx + (uv.getX(i) * 2 - 1) * hw) / PX, 1 - (cy - (uv.getY(i) * 2 - 1) * hh) / PX);
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  return m;
}
const label = (mat, w, h, cx, cy, hw, hh) => printed(new THREE.PlaneGeometry(w, h), mat, cx, cy, hw, hh);
const facing = (o, x, y, z) => { o.rotation.y = -Math.PI / 2; o.position.set(x, y, z); return o; };

export function buildInterior(mats, body) {
  const { W, WG, WAIST, EAVE, SCREEN, FLOOR, DX, REAR } = D;
  const add = (o, p = body) => { p.add(o); return o; };
  const sides = [-1, 1];
  const dynamic = [];
  let inner = null;

  const DT = 1.40;
  add(span(-0.84, 0.84, DT - 0.035, DT, SCREEN - 0.005, -0.52, mats.dash, 0.012));
  for (const x of [-0.25, 0.25]) {
    add(span(x - 0.16, x + 0.16, DT, DT + 0.004, -0.66, -0.58, mats.dashSoft));
    add(bar([x, DT + 0.005, -0.6], [x, DT + 0.03, -0.55], 0.006, mats.cabinMetal, 6));
  }
  add(extrudeProfile([[-0.56, DT - 0.02], [-0.47, DT - 0.035], [-0.445, DT - 0.08], [-0.45, 1.22], [-0.56, 1.20]], 1.66, mats.dashSoft, 0.02));
  add(span(-0.83, 0.83, 1.0, 1.21, -0.62, -0.5, mats.dash, 0.015));
  add(span(0.18, 0.80, 1.155, 1.17, -0.56, -0.44, mats.dash, 0.006));
  add(bar([0.22, 1.27, -0.43], [0.76, 1.27, -0.43], 0.011, mats.seatTrim, 8));
  for (const x of [0.22, 0.76]) add(bar([x, 1.27, -0.43], [x, 1.25, -0.47], 0.011, mats.seatTrim, 8));
  for (const s of sides) {
    const v = add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 20).rotateX(Math.PI / 2), mats.seal, s * 0.74, 1.31, -0.44));
    v.castShadow = false;
    add(mesh(new THREE.TorusGeometry(0.046, 0.006, 6, 20), mats.dash, s * 0.74, 1.31, -0.428));
    for (let k = -1; k <= 1; k++) add(span(s * 0.74 - 0.04, s * 0.74 + 0.04, 1.31 + k * 0.022 - 0.003, 1.31 + k * 0.022 + 0.003, -0.432, -0.424, mats.dash));
  }
  add(span(-0.14, 0.14, 0.82, 1.24, -0.62, -0.42, mats.dash, 0.02));
  for (const s of sides) {
    add(span(s * 0.065 - 0.05, s * 0.065 + 0.05, 1.15, 1.215, -0.425, -0.416, mats.seal));
    for (let k = 0; k < 4; k++) add(span(s * 0.065 - 0.047, s * 0.065 + 0.047, 1.157 + k * 0.016, 1.161 + k * 0.016, -0.418, -0.412, mats.dash));
  }
  const gaugeMat = new THREE.MeshStandardMaterial({ map: printTexture(), roughness: 0.62, metalness: 0, emissive: 0xfff4e6, emissiveIntensity: 0 });
  gaugeMat.emissiveMap = gaugeMat.map;
  const quiet = o => { o.castShadow = false; return add(o); };
  const knob = (x, y, z, r, len, mat = mats.bezel) => quiet(facing(latheX([[r * 0.9, 0], [r, len * 0.12], [r * 0.94, len * 0.8], [r * 0.84, len], [0.0005, len * 1.02]], 24, mat), x, y, z));
  for (const x of [-0.08, 0, 0.08]) {
    knob(x, 0.985, -0.418, 0.019, 0.024);
    quiet(rbox(0.0024, 0.013, 0.004, 0.001, mats.visor, x, 0.992, -0.3935));
  }
  {
    const y = 1.085, z = -0.4215;
    add(rbox(0.186, 0.058, 0.012, 0.004, mats.bezel, 0, y, z + 0.001));
    const lcd = quiet(label(gaugeMat, 0.082, 0.0205, 512, 1920, 512, 128));
    lcd.position.set(-0.012, y + 0.009, z + 0.0074);
    for (const [x, r] of [[-0.073, 0.0105], [0.073, 0.0105]]) knob(x, y + 0.004, z + 0.006, r, 0.016, mats.seal);
    for (let k = 0; k < 6; k++) quiet(rbox(0.0125, 0.0065, 0.004, 0.0012, mats.seatTrim, -0.0465 + k * 0.0145, y - 0.0125, z + 0.0075));
    for (const x of [-0.055, 0.055]) add(rbox(0.012, 0.03, 0.02, 0.003, mats.dash, x * 1.78, y, z - 0.004));
  }
  const rocker = (x, y, z, icon, on) => {
    add(rbox(0.0285, 0.041, 0.012, 0.003, mats.bezel, x, y, z));
    const t = on ? 0.17 : -0.17;
    add(rbox(0.021, 0.032, 0.0115, 0.0025, mats.seatTrim, x, y, z + 0.0065)).rotation.x = t;
    const l = quiet(label(gaugeMat, 0.0135, 0.0135, icon * 128 + 64, 1600, 60, 60));
    l.position.set(x, y + 0.0065, z + 0.0127 - Math.tan(t) * 0.0065);
    l.rotation.x = t;
  };
  for (let k = 0; k < 4; k++) rocker(-0.27 + k * 0.034, 1.17, -0.445, [4, 5, 7, 6][k], k === 1);

  const screw = new THREE.CylinderGeometry(0.0055, 0.0055, 0.003, 10), put = (x, y, z, rx) => { const m = add(mesh(screw, mats.cabinMetal, x, y, z)); m.rotation.x = rx; m.castShadow = false; };
  for (const x of [-0.79, -0.16, 0.18, 0.49, 0.79]) put(x, DT - 0.055, -0.4545, 1.25);
  for (const x of [-0.8, -0.5, 0.5, 0.8]) put(x, DT + 0.001, -0.545, 0);
  for (let k = 0; k < 4; k++) rocker(-0.70 + k * 0.036, 1.185, -0.499, k, k === 0);
  lettering(add, mats.cabinMetal, 'DEFENDER', { x: 0.485, y: 1.292, z: -0.4465, size: 0.62, depth: 0.003 });

  const POD = new THREE.Vector3(DX, 1.405, -0.50);
  const pod = new THREE.Group();
  pod.position.copy(POD);
  pod.rotation.x = -Math.atan2(EYE.y + 0.02 - POD.y, EYE.z - POD.z);
  body.add(pod);
  const DEEP = 0.013;
  add(rbox(0.385, 0.15, 0.15, 0.03, mats.dash, 0, 0.0, -0.087), pod);
  {
    const hood = rrShape(-0.2, -0.076, 0.2, 0.089, 0.03);
    hood.holes.push(rrPath(-0.185, -0.066, 0.185, 0.0735, 0.02));
    const h = add(extrudeShape(hood, 0.15, mats.dash, 'xy', 0.005), pod);
    h.position.z = -0.011;
    reshape(h, v => { if (v.z > 0) v.z += 0.018 * THREE.MathUtils.smoothstep(v.y, -0.05, 0.08) - 0.024 * THREE.MathUtils.smoothstep(v.y, 0.03, -0.07); });
  }
  const needleMat = new THREE.MeshStandardMaterial({ color: 0xe8431c, emissive: 0xff4a12, emissiveIntensity: 0.35, roughness: 0.45 });
  const needles = {}, gaugeMeshes = [];
  const hand = (len, w) => {
    const sh = new THREE.Shape([[-w * 0.55, -len * 0.2], [w * 0.55, -len * 0.2], [w * 0.5, 0], [w * 0.16, len], [-w * 0.16, len], [-w * 0.5, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
    return new THREE.ExtrudeGeometry(sh, { depth: 0.0012, bevelEnabled: false });
  };
  const instrument = (r, cx, cy, pr) => {
    const g = new THREE.Group(), d = printed(new THREE.CircleGeometry(r, 56), gaugeMat, cx, cy, pr);
    g.add(d);
    gaugeMeshes.push(d);
    const ring = facing(latheX([[r - 0.0004, 0], [r + 0.0006, DEEP - 0.002], [r + 0.002, DEEP], [r + 0.0042, DEEP + 0.0012], [r + 0.0066, DEEP], [r + 0.0078, DEEP - 0.003], [r + 0.0078, 0]], 64, mats.bezel, true), 0, 0, 0);
    g.add(ring);
    const lip = facing(latheX([[r + 0.0002, DEEP - 0.0055], [r - 0.0005, DEEP - 0.0045], [r + 0.0004, DEEP - 0.0032]], 64, mats.cabinMetal, true), 0, 0, 0);
    g.add(lip);
    return g;
  };
  const plateShape = rrShape(-0.187, -0.068, 0.187, 0.075, 0.02);
  const dials = [['speed', -0.064, 0.0, 0.0555, 512, 512, 494], ['rpm', 0.064, 0.0, 0.0555, 1536, 512, 494], ['fuel', -0.155, 0.016, 0.0215, 256, 1280, 238], ['temp', 0.155, 0.016, 0.0215, 768, 1280, 238]];
  for (const [k, x, y, r, cx, cy, pr] of dials) {
    const g = instrument(r, cx, cy, pr);
    g.position.set(x, y, 0);
    pod.add(g);
    const hole = new THREE.Path();
    hole.absarc(x, y, r + 0.0066, 0, TAU, true);
    plateShape.holes.push(hole);
    const pivot = new THREE.Group();
    pivot.userData.keep = true;
    pivot.position.set(x, y, 0.004);
    pivot.add(new THREE.Mesh(hand(r * 0.86, r * 0.085), needleMat));
    const hub = facing(latheX([[r * 0.125, -0.002], [r * 0.125, 0.003], [r * 0.1, 0.0045], [0.0002, 0.005]], 24, mats.seal), 0, 0, 0);
    hub.castShadow = false;
    pivot.add(hub);
    pod.add(pivot);
    needles[k] = pivot;
  }
  {
    const face = add(extrudeShape(plateShape, 0.006, mats.bezel, 'xy', 0.0008, 20), pod);
    face.position.z = 0.0068;
  }
  const warnMat = new THREE.MeshStandardMaterial({ color: 0x141516, roughness: 0.4, emissive: 0xffffff, emissiveMap: gaugeMat.map, emissiveIntensity: 0 });
  for (let k = 0; k < 4; k++) {
    const w = printed(new THREE.CircleGeometry(0.0052, 24), warnMat, 1088 + k * 128, 1600, 62);
    w.position.set([-0.0055, 0.0055, -0.0055, 0.0055][k], [-0.0455, -0.0455, 0.0525, 0.0525][k], 0.0106);
    pod.add(w);
  }
  const tiltPod = new THREE.Group(), tilts = {};
  tiltPod.position.set(0.012, 1.342, -0.419);
  tiltPod.rotation.set(-0.3, -0.34, 0, 'YXZ');
  body.add(tiltPod);
  {
    const shell = rrShape(-0.079, -0.0425, 0.079, 0.0425, 0.02);
    const T = new THREE.Shape([[-0.024, -0.006], [-0.023, 0.0005], [-0.0135, 0.002], [-0.0085, 0.0095], [0.0125, 0.0095], [0.0135, 0.0025], [0.0235, 0.0005], [0.0245, -0.006], [0.0195, -0.0065], [0.0175, -0.003], [0.0125, -0.003], [0.0105, -0.0065], [-0.0085, -0.0065], [-0.0105, -0.003], [-0.0155, -0.003], [-0.0175, -0.0065]].map(([x, y]) => new THREE.Vector2(-x, y)));
    const Bk = new THREE.Shape([[-0.0125, -0.006], [-0.0125, 0.001], [-0.0105, 0.0105], [0.0105, 0.0105], [0.0125, 0.001], [0.0125, -0.006]].map(([x, y]) => new THREE.Vector2(x, y)));
    for (const [name, x, cx, sh, wheels] of [['pitch', -0.0375, 1280, T, [[-0.0155, 0.0048], [0.0135, 0.0048]]], ['roll', 0.0375, 1792, Bk, null]]) {
      const g = instrument(0.0295, cx, 1280, 236), hole = new THREE.Path();
      g.position.set(x, 0, 0);
      tiltPod.add(g);
      hole.absarc(x, 0, 0.034, 0, TAU, true);
      shell.holes.push(hole);
      const pivot = new THREE.Group();
      pivot.userData.keep = true;
      pivot.position.set(x, 0, 0.003);
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.0012, bevelEnabled: false });
      pivot.add(new THREE.Mesh(geo, needleMat));
      if (wheels) for (const [wx, r] of wheels) pivot.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.0014, 20).rotateX(Math.PI / 2).translate(-wx, -0.0065, 0.0006), needleMat));
      else for (const q of [-1, 1]) pivot.add(new THREE.Mesh(new THREE.BoxGeometry(0.0048, 0.0095, 0.0014).translate(q * 0.0108, -0.0085, 0.0006), needleMat));
      for (const q of [-1, 1]) pivot.add(new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.0011, 0.0012).translate(q * 0.0262, 0, 0.0006), needleMat));
      tiltPod.add(pivot);
      tilts[name] = pivot;
    }
    const f = add(extrudeShape(shell, 0.05, mats.dash, 'xy', 0.003, 20), tiltPod);
    f.position.z = -0.0145;
    for (const q of [-1, 1]) for (const v of [-1, 1]) { const m = add(mesh(new THREE.CylinderGeometry(0.0026, 0.0026, 0.0012, 10).rotateX(Math.PI / 2), mats.cabinMetal, q * 0.0715, v * 0.035, 0.0107), tiltPod); m.castShadow = false; }
  }

  const tilt = 0.49;
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(DX, 1.36, -0.36);
  steeringWheel.rotation.x = -tilt;
  body.add(steeringWheel);
  const swRot = new THREE.Group();
  steeringWheel.add(swRot);
  {
    const R = 0.19, NU = 144, NV = 20, L = 1.2, M = 0.1;
    const grip = a => { const d = Math.abs(((a - Math.PI / 2) % TAU + TAU + Math.PI) % TAU - Math.PI), q = (d - 1.12) / 0.3; return 0.0028 * Math.exp(-q * q); };
    const rim = grid(NU + 1, NV + 1, (i, j) => {
      const a = i / NU * TAU, b = j / NV * TAU, r = 0.0158 + grip(a), c = R + r * Math.cos(b);
      return [Math.cos(a) * c, Math.sin(a) * c, r * 1.04 * Math.sin(b)];
    }, mats.leather, { uv: (i, j) => [i / NU * L, j / NV * M] });
    swRot.add(rim);
    const seamR = a => R - 0.0158 - grip(a);
    swRot.add(Object.assign(grid(NU + 1, 6, (i, j) => { const a = i / NU * TAU, b = j / 5 * TAU, c = seamR(a) + 0.0006 * Math.cos(b); return [Math.cos(a) * c, Math.sin(a) * c, 0.0016 * Math.sin(b)]; }, mats.seal, { crease: -1 }), { castShadow: false }));
    const st = new THREE.BoxGeometry(0.0072, 0.00125, 0.0011), n = 104;
    for (let k = 0; k < n; k++) for (const s of sides) {
      const a = k / n * TAU, c = seamR(a) - 0.00005, m = new THREE.Mesh(st, mats.visor), T = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0), Z = new THREE.Vector3(0, 0, 1), N = new THREE.Vector3(-Math.cos(a), -Math.sin(a), s * 0.28).normalize();
      const along = T.clone().multiplyScalar(0.55).addScaledVector(Z, s).normalize();
      along.addScaledVector(N, -along.dot(N)).normalize();
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, new THREE.Vector3().crossVectors(N, along), N));
      m.position.set(Math.cos(a) * c, Math.sin(a) * c, 0).addScaledVector(along, 0.0037).addScaledVector(Z, s * 0.0004);
      swRot.add(m);
    }
    const half = r => 0.0155 + 0.0085 * THREE.MathUtils.smoothstep(r, 0.13, 0.182) + 0.012 * THREE.MathUtils.smoothstep(r, 0.075, 0.04), pts = [], NP = 14;
    for (let k = 0; k <= NP; k++) { const r = 0.03 + (0.186 - 0.03) * k / NP; pts.push([r, -half(r)]); }
    for (let k = NP; k >= 0; k--) { const r = 0.03 + (0.186 - 0.03) * k / NP; pts.push([r, half(r)]); }
    for (const a of [Math.PI, 0, -Math.PI / 2]) {
      const holes = [[0.082, 0.0092], [0.108, 0.0082], [0.132, 0.0072]].map(([r, q]) => { const h = new THREE.Path(); h.absarc(r, 0, q, 0, TAU, true); return h; });
      const sp = extrudeFront(pts, 0.0042, mats.bezel, 0.001, holes, 14);
      const lean = new THREE.Group(), turn = new THREE.Group();
      sp.position.x = -0.182;
      lean.position.x = 0.182;
      lean.rotation.y = -0.215;
      turn.rotation.z = a;
      lean.add(sp);
      turn.add(lean);
      swRot.add(turn);
    }
    const on = o => { swRot.add(o); return o; };
    on(facing(latheX([[0.036, -0.09], [0.0385, -0.088], [0.0395, -0.06], [0.0425, -0.046], [0.0485, -0.036], [0.0502, -0.029], [0.0488, -0.0238], [0.0445, -0.023]], 48, mats.dash), 0, 0, 0));
    on(facing(latheX([[0.0448, -0.027], [0.0448, -0.0215], [0.0436, -0.0202], [0.0424, -0.021]], 48, mats.cabinMetal), 0, 0, 0));
    on(facing(latheX([[0.0425, -0.026], [0.0422, -0.0165], [0.039, -0.0128], [0.032, -0.0108], [0.0235, -0.0102], [0.0225, -0.0112], [0.0002, -0.0112]], 48, mats.dashSoft), 0, 0, 0));
    const badge = on(printed(new THREE.CircleGeometry(0.0205, 40), gaugeMat, 1664, 1920, 118));
    badge.position.z = -0.0108;
    const hexes = new THREE.CylinderGeometry(0.0026, 0.0026, 0.0022, 6).rotateX(Math.PI / 2);
    for (let k = 0; k < 6; k++) { const a = (k + 0.5) / 6 * TAU, m = on(mesh(hexes, mats.cabinMetal, Math.cos(a) * 0.0476, Math.sin(a) * 0.0476, -0.0222)); m.castShadow = false; }
  }
  dynamic.push(steeringWheel);
  {
    const axis = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
    const hub = new THREE.Vector3(DX, 1.36, -0.36);
    const a = hub.clone().addScaledVector(axis, -0.092), b = hub.clone().addScaledVector(axis, -0.3);
    add(bar(b.toArray(), a.toArray(), 0.046, mats.dashSoft, 36, 0.042));
    for (const s of sides) {
      const p = hub.clone().addScaledVector(axis, -0.1).add(new THREE.Vector3(s * 0.035, 0.0, 0)), q = hub.clone().addScaledVector(axis, -0.115).add(new THREE.Vector3(s * 0.125, 0.018, 0)), e = q.clone().add(new THREE.Vector3(s * 0.042, 0.006, 0.004));
      add(bar(p.toArray(), q.toArray(), 0.0048, mats.bezel, 12, 0.0058));
      add(bar(q.toArray(), e.toArray(), 0.0075, mats.bezel, 14, 0.0088));
      add(mesh(new THREE.SphereGeometry(0.0087, 14, 8), mats.bezel, e.x, e.y, e.z)).scale.set(0.6, 1, 1);
    }
  }

  add(span(-0.16, 0.16, FLOOR, 0.993, -0.68, 0.14, mats.carpet, 0.05));
  const gearLever = new THREE.Group();
  gearLever.position.set(-0.08, 0.99, -0.2);
  body.add(gearLever);
  const lathe = (pts, mat, seg = 28) => mesh(new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg), mat);
  const gaiter = (R, h) => {
    const pts = [[R * 1.25, 0], [R * 1.22, 0.006]];
    for (let k = 0; k <= 5; k++) { const f = k / 5, r = R * 1.05 + (0.0155 - R * 1.05) * f; pts.push([r, 0.008 + h * f], [Math.max(r * 0.82, 0.0105), 0.008 + h * (f + 0.1)]); }
    return [...pts, [0.0085, 0.008 + h * 1.1]];
  };
  gearLever.add(mesh(new THREE.CylinderGeometry(0.0072, 0.0095, 0.3, 14).translate(0, 0.15, 0), mats.cabinMetal));
  gearLever.add(lathe([[0.0095, 0.268], [0.0125, 0.27], [0.0155, 0.279], [0.0225, 0.292], [0.0262, 0.308], [0.0255, 0.322], [0.0215, 0.332], [0.0165, 0.3355], [0.0002, 0.336]], mats.bezel));
  const top1 = printed(new THREE.CircleGeometry(0.0158, 32), gaugeMat, 1152, 1920, 118);
  top1.rotation.x = -Math.PI / 2; top1.position.y = 0.3364;
  gearLever.add(top1);
  add(lathe(gaiter(0.055, 0.075), mats.seatTrim)).position.set(-0.08, 0.985, -0.2);
  const transferLever = new THREE.Group();
  transferLever.position.set(0.04, 0.99, -0.1);
  body.add(transferLever);
  transferLever.add(mesh(new THREE.CylinderGeometry(0.0062, 0.0082, 0.22, 14).translate(0, 0.11, 0), mats.cabinMetal));
  transferLever.add(lathe([[0.008, 0.19], [0.0105, 0.192], [0.0125, 0.2], [0.0185, 0.211], [0.0215, 0.224], [0.0205, 0.236], [0.0165, 0.2445], [0.0125, 0.247], [0.0002, 0.2472]], mats.cabinPaint));
  const top2 = printed(new THREE.CircleGeometry(0.0118, 28), gaugeMat, 1408, 1920, 112);
  top2.rotation.x = -Math.PI / 2; top2.position.y = 0.2476;
  transferLever.add(top2);
  add(lathe(gaiter(0.042, 0.055), mats.seatTrim)).position.set(0.04, 0.985, -0.1);
  dynamic.push(gearLever, transferLever);
  add(rbox(0.04, 0.05, 0.26, 0.015, mats.seal, 0.0, 1.03, 0.08)).rotation.x = 0.35;
  for (const [x, w] of [[DX - 0.12, 0.06], [DX + 0.01, 0.07], [DX + 0.15, 0.08]]) {
    add(rbox(w, 0.08, 0.015, 0.006, mats.seal, x, 0.92, -0.58)).rotation.x = -0.5;
    add(bar([x, 0.95, -0.6], [x, 1.05, -0.62], 0.008, mats.cabinMetal, 6));
  }
  for (const x of [DX, -DX]) add(span(x - 0.24, x + 0.24, FLOOR, FLOOR + 0.008, -0.68, -0.2, mats.rubber, 0.003));

  add(span(-0.8, 0.8, FLOOR, 0.99, -0.12, 0.42, mats.cabinPaint, 0.01));
  const seat = (x, z, back = 0.21, head = true, w = 0.5) => {
    add(span(x - w / 2, x + w / 2, 0.99, 1.115, z - 0.5, z + 0.04, mats.seatTrim, 0.045));
    for (const s of sides) add(rbox(0.066, 0.075, 0.5, 0.032, mats.seatTrim, x + s * (w / 2 - 0.032), 1.128, z - 0.23, 3));
    const inner = w - 0.13, n = 6;
    for (let k = 0; k < n; k++) add(rbox(inner / n - 0.0015, 0.04, 0.47, 0.012, mats.seat, x + (k + 0.5 - n / 2) * inner / n, 1.118, z - 0.232));
    const bk = new THREE.Group();
    bk.position.set(x, 1.44, z + 0.13);
    bk.rotation.x = back;
    body.add(bk);
    add(rbox(w - 0.02, 0.63, 0.115, 0.045, mats.seatTrim, 0, 0, 0.012, 3), bk);
    for (const s of sides) add(rbox(0.07, 0.59, 0.15, 0.034, mats.seatTrim, s * (w / 2 - 0.035), -0.01, 0.0, 3), bk);
    for (let k = 0; k < n; k++) add(rbox(inner / n - 0.0015, 0.5, 0.04, 0.012, mats.seat, (k + 0.5 - n / 2) * inner / n, -0.03, -0.045), bk);
    add(rbox(inner, 0.045, 0.036, 0.016, mats.seatTrim, 0, 0.252, -0.043), bk);
    add(rbox(w - 0.1, 0.5, 0.03, 0.01, mats.seatTrim, 0, -0.02, 0.085), bk);
    if (head) {
      add(rbox(0.27, 0.17, 0.095, 0.042, mats.seatTrim, x, 1.85, z + 0.26, 3));
      add(rbox(0.2, 0.11, 0.03, 0.013, mats.seat, x, 1.85, z + 0.221));
      for (const s of sides) add(bar([x + s * 0.06, 1.77, z + 0.25], [x + s * 0.06, 1.72, z + 0.24], 0.006, mats.cabinMetal, 6));
    }
  };
  seat(DX, 0.0);
  seat(-DX, 0.0);
  add(rbox(0.3, 0.2, 0.42, 0.04, mats.dashSoft, 0, 1.08, 0.18));
  add(span(-0.56, 0.56, FLOOR, 0.98, 0.62, 0.89, mats.cabinPaint, 0.01));
  add(span(-0.48, 0.48, FLOOR, 0.98, 0.89, 1.15, mats.cabinPaint, 0.01));
  add(span(-0.475, 0.475, 0.98, 1.11, 0.64, 1.14, mats.seat, 0.05));
  for (const s of sides) {
    add(span(s * 0.55, s * 0.8, FLOOR, 0.98, 0.62, 0.88, mats.cabinPaint, 0.01));
    add(span(s * 0.475, s * 0.76, 0.98, 1.11, 0.64, 0.92, mats.seat, 0.05));
  }
  const rb = add(rbox(1.5, 0.6, 0.13, 0.05, mats.seat, 0, 1.41, 1.22));
  rb.rotation.x = 0.17;
  for (const x of [-0.5, 0, 0.5]) add(rbox(0.25, 0.15, 0.08, 0.035, mats.seat, x, 1.79, 1.3));
  for (const s of sides) {
    add(span(s * 0.485, s * 0.86, 1.055, 1.115, 0.8, 2.0, mats.cabinPaint, 0.02));
    add(span(s * 0.485, s * 0.503, FLOOR, 1.115, 0.8, 2.0, mats.cabinPaint, 0.005));
    add(span(s * 0.6, s * 0.84, 1.115, 1.175, 1.3, 2.2, mats.seat, 0.03));
  }

  for (const s of sides) {
    const xi = s * (W - 0.05);
    add(span(xi - 0.012, xi + 0.012, 0.8, WAIST - 0.01, -0.665, 0.215, mats.dashSoft, 0.008));
    add(span(xi, xi - s * 0.03, WAIST - 0.03, WAIST + 0.012, -0.67, 0.22, mats.dash, 0.01));
    const in1 = xi - s * 0.012;
    {
      const arm = extrudeProfile([[-0.36, 1.095], [-0.36, 1.125], [-0.33, 1.145], [0.0, 1.145], [0.02, 1.125], [0.02, 1.095], [-0.02, 1.075], [-0.32, 1.075]], 0.052, mats.dashSoft, 0.012);
      arm.position.x = in1 - s * 0.026;
      add(arm);
      add(pipe([[in1, 1.215, -0.40], [in1 - s * 0.03, 1.21, -0.385], [in1 - s * 0.034, 1.207, -0.30], [in1 - s * 0.03, 1.21, -0.215], [in1, 1.215, -0.20]], 0.0095, mats.bezel, 0.02, 10));
      for (const z of [-0.40, -0.20]) add(rbox(0.007, 0.034, 0.026, 0.004, mats.bezel, in1 - s * 0.002, 1.215, z));
      const w = add(latheX([[0.024, 0], [0.024, 0.006], [0.02, 0.011], [0.0005, 0.012]], 24, mats.bezel));
      w.position.set(in1, 1.27, -0.05); if (s > 0) w.rotation.y = Math.PI;
      add(bar([in1 - s * 0.012, 1.27, -0.05], [in1 - s * 0.022, 1.205, 0.028], 0.0062, mats.cabinMetal, 10, 0.0048));
      add(bar([in1 - s * 0.022, 1.205, 0.028], [in1 - s * 0.05, 1.205, 0.028], 0.0095, mats.bezel, 14, 0.0078));
      add(rbox(0.007, 0.05, 0.105, 0.004, mats.bezel, in1 - s * 0.002, 1.3, -0.5));
      add(rbox(0.012, 0.018, 0.07, 0.005, mats.cabinMetal, in1 - s * 0.009, 1.303, -0.505)).rotation.x = 0.08;
      const pocket = extrudeProfile([[-0.6, 0.82], [-0.6, 0.99], [-0.585, 1.0], [-0.02, 1.0], [0.0, 0.985], [0.0, 0.82]], 0.03, mats.dashSoft, 0.008);
      pocket.position.x = in1 - s * 0.014;
      add(pocket);
      add(span(in1 - s * 0.006, in1 - s * 0.024, 0.998, 1.0025, -0.57, -0.03, mats.seal));
      for (const [y, z] of [[1.33, -0.63], [1.33, 0.18], [1.04, -0.63], [1.04, 0.18], [0.83, -0.63], [0.83, 0.18]]) { const m = add(mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.003, 10).rotateZ(Math.PI / 2), mats.cabinMetal, in1 - s * 0.001, y, z)); m.castShadow = false; }
    }
    add(span(xi - 0.012, xi + 0.012, 0.8, WAIST - 0.01, 0.255, 0.96, mats.dashSoft, 0.008));
    add(span(xi, xi - s * 0.03, WAIST - 0.03, WAIST + 0.012, 0.25, 0.965, mats.dash, 0.01));
    add(span(xi - 0.012, xi + 0.012, 1.1, WAIST - 0.01, 0.99, REAR - 0.06, mats.dashSoft, 0.008));
    const xb = s * (WG * D.tumble(1.6) - 0.045);
    add(span(xb - 0.015, xb + 0.015, WAIST, EAVE - 0.03, 0.17, 0.29, mats.dashSoft, 0.01));
    add(rbox(0.02, 0.05, 0.05, 0.01, mats.seatTrim, xb - s * 0.02, 1.86, 0.25));
    add(span(xb - s * 0.02 - 0.002, xb - s * 0.02 + 0.002, 1.0, 1.85, 0.255, 0.30, mats.seatTrim));
    add(pipe([[xb - s * 0.02, 1.88, -0.32], [xb - s * 0.05, 1.86, -0.3], [xb - s * 0.05, 1.86, -0.1], [xb - s * 0.02, 1.88, -0.08]], 0.009, mats.seatTrim, 0.02, 6));
  }

  {
    const hy = EAVE - 0.01;
    const xw = WG * D.tumble(hy) - 0.04;
    add(span(-xw + 0.06, xw - 0.06, hy - 0.004, hy + 0.012, D.HEADER + 0.03, REAR - 0.06, mats.headliner, 0.006));
    for (const s of sides) add(span(s * (xw - 0.07), s * xw, hy - 0.05, hy + 0.01, D.HEADER + 0.03, REAR - 0.06, mats.headliner, 0.02));
    for (const z of [0.25, 1.05, 1.75]) add(span(-xw + 0.07, xw - 0.07, hy - 0.007, hy - 0.004, z - 0.004, z + 0.004, mats.dashSoft));
    add(rbox(0.16, 0.02, 0.08, 0.008, mats.seatTrim, 0, hy - 0.01, 0.42));
    add(rbox(0.12, 0.012, 0.05, 0.006, mats.sideLens, 0, hy - 0.019, 0.42)).castShadow = false;
    const zH = D.HEADER;
    add(span(-xw, xw, hy - 0.06, hy + 0.005, zH - 0.02, zH + 0.06, mats.dashSoft, 0.015));
    for (const x of [DX, -DX]) {
      const v = add(rbox(0.38, 0.02, 0.16, 0.01, mats.visor, x, hy - 0.072, zH + 0.13));
      v.rotation.x = 0.12;
      const seam = add(frame(-0.178, -0.069, 0.178, 0.069, 0.012, 0.0022, 0.003, mats.seatTrim));
      seam.rotation.x = Math.PI / 2 + 0.12; seam.position.set(x, hy - 0.0822, zH + 0.1288); seam.castShadow = false;
      add(rbox(0.05, 0.004, 0.028, 0.002, mats.bezel, x + (x < 0 ? 0.12 : -0.12), hy - 0.0835, zH + 0.12)).rotation.x = 0.12;
      add(bar([x - 0.2, hy - 0.06, zH + 0.06], [x - 0.2, hy - 0.072, zH + 0.12], 0.006, mats.cabinMetal, 6));
    }
    const mg = new THREE.Group();
    mg.position.set(0, hy - 0.095, zH + 0.05);
    mg.rotation.set(0.1, -0.34, 0);
    body.add(mg);
    add(bar([0, hy - 0.05, zH + 0.03], [0, hy - 0.085, zH + 0.05], 0.008, mats.seatTrim, 6));
    add(rbox(0.258, 0.076, 0.03, 0.022, mats.seatTrim, 0, 0, 0), mg);
    inner = add(mirrorGlass(0.242, 0.062, 0.016, mats.mirror, { turn: 2 }), mg);
    inner.position.z = 0.0155;
  }
  for (const s of sides) {
    const p0 = [s * (WG - 0.045), WAIST + 0.01, D.SCREEN + 0.035], p1 = [s * (WG * D.tumble(EAVE) - 0.045), EAVE - 0.03, D.HEADER + 0.035];
    add(bar(p0, p1, 0.028, mats.dashSoft, 10));
  }

  return {
    needles, tilt: tilts, gaugeMat, needleMat, warnMat, steeringWheel: swRot, steeringBase: steeringWheel, gearLever, transferLever,
    driverEye: EYE.clone(), dynamic, gaugeMeshes, mirror: inner,
  };
}
