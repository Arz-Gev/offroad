import * as THREE from 'three';
import { SURFACES } from '../../../vehicle/tire.js';
import { ColliderStream } from '../../colliderStream.js';
import { mulberry32 } from '../../noise.js';
import { PL, ParkBuilder, makeParkMaterial, bakeParkLayers } from '../../parkMaterial.js';
import { PARK, PARK_SPAWN, courseAt, dirOf, leftOf, COURSE_W, rampInfo, hillFaceAt } from './park.js';

// The proving ground's built things (the ground is park.js'): the paved apron and the start gate, the wading basin,
// the logs, the bridge and the track bridge, the paved ramp up the test hill and its flag, the concrete steps, the
// seesaw, the tower, the office container, tyre stacks, posts and signs. All static parts are one mesh with one
// material (parkMaterial.js); their colliders stream in round the truck (ColliderStream). The seesaw is a kinematic
// body tipped by the loads of the wheels on it (step()).

const D = Math.PI / 180;
// paint colours (linear; the paint layer is an off-white)
const C = {
  white: [1, 1, 1], red: [0.85, 0.07, 0.04], yellow: [1.0, 0.62, 0.06], blue: [0.06, 0.2, 0.62],
  grey: [0.42, 0.43, 0.44], dark: [0.12, 0.12, 0.13], steel: [0.6, 0.62, 0.63], orange: [1.0, 0.32, 0.04],
  cut: [0.62, 0.47, 0.3], hazardYellow: [0.95, 0.66, 0.1],
};

// ---------------------------------------------------------------- the signs (a 512 px canvas: the signs layer)
// banner (0, 0)-(512, 100); boards: 4 x 3 cells of 128 px from y = 112
const SIGN_CELLS = ['1', '2', '3', '4', '5', '58', '70', '36', 'twist', 'rocks', 'steps', 'seesaw'];
function drawSigns() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const g = cv.getContext('2d');
  g.fillStyle = '#d8d6d0'; g.fillRect(0, 0, 512, 512);
  // banner: deep green board, white letters, a yellow rule
  g.fillStyle = '#1d3b2a'; g.fillRect(0, 0, 512, 100);
  g.fillStyle = '#e0a21a'; g.fillRect(0, 80, 512, 7);
  g.fillStyle = '#f2f0ea'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 54px Arial, Helvetica, sans-serif';
  g.fillText('PROVING GROUND', 256, 42, 488);
  const LABEL = { '1': 'WADING 0.5 m', '2': 'WHOOPS', '3': 'LOGS', '4': 'BRIDGE', '5': 'MUD', '58': '30°', '70': '35°', '36': '20° · SIDE', twist: 'TWISTER', rocks: 'ROCKS', steps: 'STEPS', seesaw: 'SEESAW' };
  SIGN_CELLS.forEach((k, i) => {
    const x = (i % 4) * 128, y = 112 + Math.floor(i / 4) * 128;
    g.fillStyle = '#f4f2ec'; g.fillRect(x + 4, y + 4, 120, 120);
    g.lineWidth = 6; g.strokeStyle = '#141414'; g.strokeRect(x + 7, y + 7, 114, 114);
    if (['58', '70', '36'].includes(k)) {
      // a gradient: yellow triangle, the grade in black, the angle under it
      g.fillStyle = '#e8b21c';
      g.beginPath(); g.moveTo(x + 64, y + 14); g.lineTo(x + 116, y + 96); g.lineTo(x + 12, y + 96); g.closePath(); g.fill();
      g.fillStyle = '#141414'; g.font = 'bold 32px Arial, Helvetica, sans-serif';
      g.fillText(k + '%', x + 64, y + 72);
      g.font = 'bold 17px Arial, Helvetica, sans-serif';
      g.fillText(LABEL[k], x + 64, y + 110, 110);
    } else if (/^\d$/.test(k)) {
      // a section of the course: red disc, white number, the name under it
      g.fillStyle = '#c8271c'; g.beginPath(); g.arc(x + 64, y + 54, 36, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff'; g.font = 'bold 50px Arial, Helvetica, sans-serif'; g.fillText(k, x + 64, y + 56);
      g.fillStyle = '#141414'; g.font = 'bold 16px Arial, Helvetica, sans-serif'; g.fillText(LABEL[k], x + 64, y + 108, 110);
    } else {
      // a station of the yard: blue disc, a letter, the name
      g.fillStyle = '#1f4f9a'; g.beginPath(); g.arc(x + 64, y + 54, 36, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff'; g.font = 'bold 46px Arial, Helvetica, sans-serif'; g.fillText({ twist: 'A', rocks: 'B', steps: 'C', seesaw: 'D' }[k], x + 64, y + 56);
      g.fillStyle = '#141414'; g.font = 'bold 17px Arial, Helvetica, sans-serif'; g.fillText(LABEL[k], x + 64, y + 108, 110);
    }
  });
  return cv;
}
// atlas rectangle (u0, v0, u1, v1) of a sign (the array layer holds the canvas upside down)
function signUV(key) {
  if (key === 'banner') return [0, 1 - 90 / 512, 1, 1];
  const i = SIGN_CELLS.indexOf(key), x = (i % 4) * 128, y = 112 + Math.floor(i / 4) * 128;
  return [(x + 4) / 512, 1 - (y + 124) / 512, (x + 124) / 512, 1 - (y + 4) / 512];
}

export function buildProvingGround({ RAPIER, world, terrain, colliderSurface, renderer, photos, env }) {
  const group = new THREE.Group();
  group.name = 'proving ground';
  const B = new ParkBuilder();
  const stream = new ColliderStream(RAPIER, world, colliderSurface);
  const rnd = mulberry32(8080);
  const padH = terrain.padH;
  const gy = (x, z) => terrain.heightAt(x, z);
  const _q = new THREE.Quaternion(), _e = new THREE.Euler();
  const quat = (rot) => _q.setFromEuler(_e.set(rot[1] || 0, rot[0] || 0, rot[2] || 0, 'YXZ'));
  // colliders: a box (centre, size, rotation as ParkBuilder.box), a cylinder from a to b
  const colBox = (c, size, rot = [0, 0, 0], surface = SURFACES.concrete, friction = 0.95) => {
    const q = quat(rot);
    const d = RAPIER.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2).setTranslation(c[0], c[1], c[2]).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setFriction(friction);
    stream.add(c[0], c[2], d, surface);
  };
  const colCyl = (a, b, r, surface = SURFACES.wood, friction = 0.75) => {
    const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), mid = A.clone().add(Bv).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), Bv.clone().sub(A).normalize());
    const d = RAPIER.ColliderDesc.cylinder(A.distanceTo(Bv) / 2, r).setTranslation(mid.x, mid.y, mid.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setFriction(friction);
    stream.add(mid.x, mid.z, d, surface);
  };
  const solid = (c, size, rot, opts, surface, friction) => { B.box(c, size, rot, opts); colBox(c, size, rot, surface, friction); };
  // the course's frame at s: at(u, t) is u further along and t to the left
  const frame = (s) => {
    const p = courseAt(s), [dx, dz] = dirOf(p.yaw), [lx, lz] = leftOf(p.yaw);
    return { ...p, at: (u, t) => [p.x + dx * u + lx * t, p.z + dz * u + lz * t] };
  };
  // a sign board on its post(s): key (signUV), at (x, z), its face turned to yaw's direction
  const sign = (key, x, z, yaw, opts = {}) => {
    const w = opts.w ?? 0.9, h = opts.h ?? w, y0 = gy(x, z), top = y0 + (opts.top ?? 1.9);
    const [dx, dz] = dirOf(yaw), [lx, lz] = leftOf(yaw);
    const posts = opts.posts ?? 1;
    for (let k = 0; k < posts; k++) {
      const o = posts === 1 ? 0 : (k ? 1 : -1) * w * 0.35;
      const px = x + lx * o - dx * 0.05, pz = z + lz * o - dz * 0.05;
      B.cyl([px, y0 - 0.3, pz], [px, top - 0.05, pz], 0.045, 0.045, 8, { layer: PL.paint, color: C.grey, colorB: C.steel });
      colCyl([px, y0 - 0.3, pz], [px, top, pz], 0.06, SURFACES.concrete, 0.6);
    }
    B.box([x, top - h / 2, z], [w + 0.06, h + 0.06, 0.04], [yaw, 0, 0], { layer: PL.paint, color: C.grey, shade: 0 });
    const [u0, v0, u1, v1] = signUV(key);
    // the face, 2.5 cm in front of the board; seen from the front its right is the yaw's left
    const fx = x + dx * 0.025, fz = z + dz * 0.025, hw = w / 2;
    const corner = (a, b) => [fx + lx * a, top - h + b, fz + lz * a];
    B.quad([corner(-hw, 0), corner(hw, 0), corner(hw, h), corner(-hw, h)], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], PL.signs, C.white);
  };
  // a red-and-white marker post
  const markerPost = (x, z, h = 1.1) => {
    const y0 = gy(x, z);
    B.cyl([x, y0 - 0.25, z], [x, y0 + h * 0.72, z], 0.055, 0.055, 7, { layer: PL.paint, color: C.white, open: true });
    B.cyl([x, y0 + h * 0.72, z], [x, y0 + h, z], 0.055, 0.055, 7, { layer: PL.paint, color: C.red });
  };
  // a stack of n tyres, its collider a cylinder
  const tyreStack = (x, z, n = 3, top = null) => {
    const y0 = gy(x, z) - 0.03, r = 0.38, w = 0.25;
    for (let k = 0; k < n; k++) {
      const y = y0 + k * w, jx = (rnd() - 0.5) * 0.05, jz = (rnd() - 0.5) * 0.05;
      const c = top && k === n - 1 ? top : [1, 1, 1];
      B.cyl([x + jx, y, z + jz], [x + jx, y + w * 0.98, z + jz], r, r, 14, { layer: top && k === n - 1 ? PL.paint : PL.rubber, color: c, capLayer: PL.rubber, capColor: [1, 1, 1] });
    }
    colCyl([x, y0, z], [x, y0 + n * w, z], r, SURFACES.wood, 0.9);
  };

  // ---------------------------------------------------------------- the apron and the start gate
  {
    const a = PARK.apron, T = 0.3;
    // panels with joints (the ground shows in them), each its own shade; one collider for the slab
    const nx = 6, nz = 4, px = (a.x1 - a.x0) / nx, pz = (a.z1 - a.z0) / nz;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const cx = a.x0 + (i + 0.5) * px, cz = a.z0 + (j + 0.5) * pz, k = 0.88 + rnd() * 0.18;
      B.box([cx, padH - T / 2, cz], [px - 0.03, T, pz - 0.03], [0, 0, 0], { layer: PL.concrete, color: [k, k, k * 0.98], shade: 0, uvOff: [rnd() * 3, rnd() * 3], skip: ['-y'] });
    }
    colBox([(a.x0 + a.x1) / 2, padH - T / 2, (a.z0 + a.z1) / 2], [a.x1 - a.x0, T, a.z1 - a.z0], [0, 0, 0], SURFACES.concrete);
    // paint: the start line (chequers across the track) and a yellow box round the start
    const st = frame(0);
    const line = (cx, cz, along, across, yaw, layer, color) => B.box([cx, padH + 0.006, cz], [across, 0.012, along], [yaw, 0, 0], { layer, color, shade: 0, skip: ['-y'] });
    line(st.x, st.z, 0.75, COURSE_W - 0.3, st.yaw, PL.checker, C.white);
    const sp = PARK_SPAWN;
    for (const [ox, oz, w, l] of [[-1.6, 0, 0.12, 6.2], [1.6, 0, 0.12, 6.2], [0, 3.05, 3.32, 0.12]]) line(sp.x + ox, sp.z + oz, l, w, 0, PL.paint, C.yellow);
  }
  {
    // the gate: two steel towers on footings, a beam, the banner (both faces), chequered flags on top
    const g = frame(PARK.gate.s), half = 4.6, H = 5.4;
    for (const side of [-1, 1]) {
      const [x, z] = g.at(0, side * half);
      solid([x, padH + 0.15, z], [1.0, 0.5, 1.0], [g.yaw, 0, 0], { layer: PL.concrete, shade: 0.15 }, SURFACES.concrete);
      B.box([x, padH + 0.4 + H / 2, z], [0.42, H, 0.42], [g.yaw, 0, 0], { layer: PL.paint, color: C.dark, shade: 0.1 });
      for (let k = 0; k < 3; k++) B.box([x, padH + 1.0 + k * 1.3, z], [0.44, 0.35, 0.44], [g.yaw, 0, 0], { layer: PL.paint, color: C.white, shade: 0 });
      colBox([x, padH + 0.4 + H / 2, z], [0.42, H, 0.42], [g.yaw, 0, 0], SURFACES.concrete);
      // a chequered flag on a short staff
      const fy = padH + 0.4 + H;
      B.cyl([x, fy, z], [x, fy + 1.4, z], 0.03, 0.025, 6, { layer: PL.paint, color: C.steel });
      const [fx, fz] = g.at(0, side * (half + 0.45));
      B.box([fx, fy + 1.12, fz], [0.82, 0.55, 0.02], [g.yaw + Math.PI / 2, 0, 0], { layer: PL.checker, shade: 0 });
    }
    const [bx, bz] = g.at(0, 0), by = padH + 0.4 + H - 0.25;
    B.box([bx, by, bz], [2 * half + 0.42, 0.5, 0.5], [g.yaw, 0, 0], { layer: PL.paint, color: C.dark, shade: 0 });
    // the banner board and its faces (towards the start and away)
    const bw = 7.4, bh = bw * 90 / 512, byb = by - 0.25 - bh / 2 - 0.05;
    B.box([bx, byb, bz], [bw + 0.12, bh + 0.12, 0.1], [g.yaw, 0, 0], { layer: PL.paint, color: C.dark, shade: 0 });
    const [u0, v0, u1, v1] = signUV('banner'), [dx, dz] = dirOf(g.yaw), [lx, lz] = leftOf(g.yaw);
    for (const f of [1, -1]) {
      const ox = bx - dx * 0.056 * f, oz = bz - dz * 0.056 * f;
      const c = (a, b) => [ox + lx * a * f, byb - bh / 2 + b, oz + lz * a * f];
      B.quad([c(bw / 2, 0), c(-bw / 2, 0), c(-bw / 2, bh), c(bw / 2, bh)], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], PL.signs, C.white);
    }
  }

  // ---------------------------------------------------------------- the wading basin
  {
    const Bs = PARK.basin, len = Bs.s1 - Bs.s0, f = frame(Bs.s0), yaw = f.yaw, W = Bs.w;
    const deep = padH - Bs.depth, slab = 0.3;
    // floor
    { const [x, z] = f.at(len / 2, 0); solid([x, deep - slab / 2, z], [W, slab, len - 2 * Bs.ramp + 0.02], [yaw, 0, 0], { layer: PL.brushed, color: [0.78, 0.83, 0.76], shade: 0, skip: ['-y'] }, SURFACES.concrete); }
    // ramps from the rim down to the floor at both ends
    const ang = Math.atan2(Bs.depth, Bs.ramp), rl = Math.hypot(Bs.depth, Bs.ramp);
    for (const end of [0, 1]) {
      const [x, z] = f.at(end ? len - Bs.ramp / 2 : Bs.ramp / 2, 0);
      const cy = padH - Bs.depth / 2 - (slab / 2) / Math.cos(ang);
      solid([x, cy, z], [W, slab, rl + 0.04], [yaw, end ? ang : -ang, 0], { layer: PL.brushed, color: [0.9, 0.92, 0.88], shade: 0, skip: ['-y'] }, SURFACES.concrete);
    }
    // walls with a kerb above the ground, darker and greener below the waterline, yellow on top
    const wallT = 0.32, top = padH + 0.2, bottom = deep - 0.25, wl = Bs.level ?? padH - Bs.water;
    for (const side of [-1, 1]) {
      const [x, z] = f.at(len / 2, side * (W / 2 + wallT / 2));
      B.box([x, (bottom + wl) / 2, z], [wallT, wl - bottom, len + 0.6], [yaw, 0, 0], { layer: PL.concrete, color: [0.5, 0.56, 0.46], shade: 0.4, skip: ['-y'] });
      B.box([x, (wl + top) / 2, z], [wallT, top - wl, len + 0.6], [yaw, 0, 0], { layer: PL.concrete, color: [0.95, 0.95, 0.93], shade: 0.2, skip: ['-y', '+y'] });
      B.box([x, top - 0.005, z], [wallT, 0.01, len + 0.6], [yaw, 0, 0], { layer: PL.hazard, shade: 0, skip: ['-y'] });
      colBox([x, (bottom + top) / 2, z], [wallT, top - bottom, len + 0.6], [yaw, 0, 0], SURFACES.concrete);
    }
    // a depth gauge: red and white bands every 10 cm on the left wall's inside, mid-way
    { const [x, z] = f.at(len / 2, W / 2 - 0.02);
      for (let k = 0; k < 8; k++) B.box([x, deep + 0.05 + k * 0.1, z], [0.03, 0.1, 0.24], [yaw, 0, 0], { layer: PL.paint, color: k % 2 ? C.white : C.red, shade: 0 }); }
    { const [x, z] = f.at(-1.5, -(W / 2 + 1.5)); sign('1', x, z, yaw + Math.PI); }
  }

  // ---------------------------------------------------------------- whoops, logs, mud: signs; logs
  const courseSign = (key, s) => { const f = frame(s), [x, z] = f.at(0, -(COURSE_W / 2 + 1.4)); sign(key, x, z, f.yaw + Math.PI); };
  courseSign('2', PARK.whoops.s0 - 1.5);
  courseSign('3', PARK.logs.s[0] - 3.5);
  courseSign('5', PARK.mud.s0 - 3);
  {
    const L = PARK.logs;
    L.s.forEach((s, k) => {
      const f = frame(s), r = L.r[k], yl = f.yaw + Math.PI / 2 + L.yaw[k], half = COURSE_W / 2 + 0.6;
      const [dx, dz] = dirOf(yl);
      const a = [f.x - dx * half, 0, f.z - dz * half], b = [f.x + dx * half, 0, f.z + dz * half];
      let ground = 1e9;
      for (let i = 0; i <= 8; i++) ground = Math.min(ground, gy(a[0] + (b[0] - a[0]) * i / 8, a[2] + (b[2] - a[2]) * i / 8));
      a[1] = b[1] = ground + r * 0.8;
      B.cyl(a, b, r, r * 0.93, 16, { layer: PL.bark, color: [0.95, 0.93, 0.9], capLayer: PL.paint, capColor: C.cut });
      colCyl(a, b, r, SURFACES.wood, 0.7);
    });
  }

  // ---------------------------------------------------------------- the bridge and the track bridge
  {
    const Cd = PARK.ditch, Br = PARK.bridge, Tb = PARK.trackBridge;
    const deckTop = padH + Br.rise, z0 = Cd.z - Br.len / 2, z1 = Cd.z + Br.len / 2, x = Br.x, W = Br.w;
    // sills (concrete) on both banks, stringers (timber) between them
    for (const zz of [z0 + 0.6, z1 - 0.6]) solid([x, deckTop - 0.12 - 0.6, zz], [W + 0.8, 1.2, 1.0], [0, 0, 0], { layer: PL.concrete, shade: 0.35 }, SURFACES.concrete);
    for (const ox of [-1.4, 0, 1.4]) B.box([x + ox, deckTop - 0.12 - 0.2, Cd.z], [0.3, 0.4, Br.len - 0.4], [0, 0, 0], { layer: PL.planks, color: [0.75, 0.7, 0.65], shade: 0.15 });
    // the deck: planks across the bridge (the box turned a quarter: its grain runs along x), its collider
    B.box([x, deckTop - 0.06, Cd.z], [Br.len, 0.12, W], [Math.PI / 2, 0, 0], { layer: PL.planks, color: [1, 0.97, 0.93], shade: 0 });
    colBox([x, deckTop - 0.06, Cd.z], [W, 0.12, Br.len], [0, 0, 0], SURFACES.wood, 0.75);
    // wedges up onto the deck at both ends
    for (const end of [-1, 1]) {
      const wl = 1.3, ang = Math.atan2(Br.rise, wl), zz = Cd.z + end * (Br.len / 2 + wl / 2);
      solid([x, padH + Br.rise / 2 - 0.06, zz], [W, 0.12, Math.hypot(wl, Br.rise) + 0.02], [0, end > 0 ? ang : -ang, 0], { layer: PL.planks, color: [0.95, 0.9, 0.85], shade: 0 }, SURFACES.wood, 0.75);
    }
    // kerbs and the handrail: posts, a top rail and a mid rail
    for (const side of [-1, 1]) {
      solid([x + side * (W / 2 - 0.1), deckTop + 0.1, Cd.z], [0.2, 0.2, Br.len], [0, 0, 0], { layer: PL.planks, color: [0.85, 0.8, 0.74], shade: 0.1 }, SURFACES.wood);
      const rx = x + side * (W / 2 + 0.07), n = 5;
      for (let k = 0; k < n; k++) {
        const zz = z0 + 0.25 + k * (Br.len - 0.5) / (n - 1);
        solid([rx, deckTop + 0.5, zz], [0.14, 1.2, 0.14], [0, 0, 0], { layer: PL.planks, color: [0.8, 0.75, 0.68], shade: 0.2 }, SURFACES.wood);
      }
      for (const hy of [1.05, 0.55]) solid([rx, deckTop + hy, Cd.z], [0.1, 0.12, Br.len], [0, 0, 0], { layer: PL.paint, color: hy > 1 ? C.red : C.white, shade: 0 }, SURFACES.wood);
    }
    sign('4', x + W / 2 + 1.6, z0 - 3.2, 0);
    // the track bridge: two steel channels on piers, wedges up at each end, hazard paint on their sides
    const tTop = padH + 0.26, tz0 = Cd.z - Tb.len / 2, tz1 = Cd.z + Tb.len / 2;
    for (const side of [-1, 1]) {
      const rx = Tb.x + side * Tb.gauge / 2;
      solid([rx, tTop - 0.13, Cd.z], [Tb.w, 0.26, Tb.len], [0, 0, 0], { layer: { top: PL.paint, side: PL.hazard, end: PL.paint, bottom: PL.paint }, color: C.steel, shade: 0 }, SURFACES.concrete, 0.85);
      for (const end of [-1, 1]) {
        const wl = 1.1, ang = Math.atan2(0.26, wl), zz = Cd.z + end * (Tb.len / 2 + wl / 2);
        solid([rx, padH + 0.13 - 0.07, zz], [Tb.w, 0.14, Math.hypot(wl, 0.26) + 0.02], [0, end > 0 ? ang : -ang, 0], { layer: PL.paint, color: C.steel, shade: 0 }, SURFACES.concrete, 0.85);
      }
    }
    // cross beams on the banks and two piers in the ditch
    for (const zz of [tz0 + 0.5, tz1 - 0.5]) B.box([Tb.x, tTop - 0.4, zz], [Tb.gauge + Tb.w + 0.2, 0.28, 0.35], [0, 0, 0], { layer: PL.paint, color: C.dark, shade: 0.1 });
    for (const zz of [Cd.z - 1.8, Cd.z + 1.8]) {
      const yb = gy(Tb.x, zz) - 0.3, yt = tTop - 0.26;
      for (const side of [-1, 1]) solid([Tb.x + side * Tb.gauge / 2, (yb + yt) / 2, zz], [0.45, yt - yb, 0.45], [0, 0, 0], { layer: PL.concrete, shade: 0.3 }, SURFACES.concrete);
    }
  }

  // ---------------------------------------------------------------- tyre walls round the gravel corners, posts
  for (const [s0, s1] of [[PARK.gravelNE.s0, PARK.gravelNE.s1], [PARK.gravelSW.s0, PARK.gravelSW.s1]]) {
    let k = 0;
    for (let s = s0 + 1; s <= s1 - 1; s += 1.55, k++) {
      const f = frame(s), [x, z] = f.at(0, -(COURSE_W / 2 + 1.7));
      tyreStack(x, z, 2, k % 2 ? C.red : C.white);
    }
  }
  for (let s = PARK.rockyNW.s0; s <= PARK.rockyNW.s1; s += 3.5) { const f = frame(s), [x, z] = f.at(0, -(COURSE_W / 2 + 1.0)); markerPost(x, z); }
  for (let s = PARK.whoops.s0; s <= PARK.whoops.s0 + PARK.whoops.n * PARK.whoops.wave; s += PARK.whoops.wave) {
    const f = frame(s);
    for (const t of [-1, 1]) { const [x, z] = f.at(0, t * (COURSE_W / 2 + 0.9)); markerPost(x, z, 0.9); }
  }

  // ---------------------------------------------------------------- the test hill: the paved ramp in its cut, the flag
  {
    const Hh = PARK.hill, R = rampInfo(), ang = R.ang, len = Hh.h / Math.sin(ang), run = R.foot - R.crest;
    const zc = R.crest + run / 2, yc = padH + Hh.h / 2, slab = 0.32;
    // the slab's top on the slope (+2 cm), up towards -z; its centre half a thickness below, along the normal
    const ny = Math.cos(ang), nz = Math.sin(ang);
    solid([R.x, yc + 0.02 - ny * slab / 2, zc - nz * slab / 2], [2 * R.half, slab, len + 0.06], [0, ang, 0], { layer: PL.brushed, color: [1.05, 1.05, 1.02], shade: 0, uvOff: [0.3, 0.7] }, SURFACES.concrete);
    // the level slab at the cut's mouth
    const mz = (R.foot + R.end + 0.6) / 2, ml = R.end + 0.6 - R.foot;
    solid([R.x, padH + 0.02 - slab / 2, mz], [2 * R.half, slab, ml], [0, 0, 0], { layer: PL.concrete, color: [1, 1, 0.98], shade: 0, uvOff: [1.1, 0.4], skip: ['-y'] }, SURFACES.concrete);
    // retaining walls: from below the slab up to the face beside the cut (a little proud of it), in segments that
    // follow the ground; yellow and black along the top
    const yRamp = (z) => padH + Math.max(0, Math.min(Hh.h, Hh.h - (z - R.crest) * Math.tan(ang)));
    const zs = [];
    for (let z = R.crest; z < R.foot - 0.01; z += (R.foot - R.crest) / 4) zs.push(z);
    for (let z = R.foot; z <= R.end + 0.61; z += (R.end + 0.6 - R.foot) / 2) zs.push(z);
    for (const side of [-1, 1]) {
      const xi = R.x + side * R.half, xo = R.x + side * (R.half + R.wall);
      const top = (z) => Math.max(yRamp(z) + 0.15, padH + hillFaceAt(xo + side * 0.3, z) + 0.06);
      for (let k = 0; k < zs.length - 1; k++) {
        const za = zs[k], zb = zs[k + 1], ba = yRamp(za) - 0.45, bb = yRamp(zb) - 0.45, ta = top(za), tb = top(zb);
        // corners anticlockwise from above (x right, z down the page): for the west wall start at the inner front
        const q = side < 0 ? [[xi, za], [xo, za], [xo, zb], [xi, zb]] : [[xo, za], [xi, za], [xi, zb], [xo, zb]];
        const c = [...q.map(([x, z]) => [x, z === za ? ba : bb, z]), ...q.map(([x, z]) => [x, z === za ? ta : tb, z])];
        B.hexa(c, { layer: PL.concrete, color: [0.97, 0.97, 0.95], shade: 0.25 });
        const capY = (z) => (z === za ? ta : tb) + 0.004;
        B.hexa([...q.map(([x, z]) => [x, capY(z) - 0.012, z]), ...q.map(([x, z]) => [x, capY(z), z])], { layer: PL.hazard, skip: ['bottom', 's0', 's1', 's2', 's3'] });
        const pts = new Float32Array(c.flat());
        stream.add((xi + xo) / 2, (za + zb) / 2, () => RAPIER.ColliderDesc.convexHull(pts)?.setFriction(0.9), SURFACES.concrete);
      }
    }
    sign('58', R.x + R.half + R.wall + 1.4, R.end + 1.2, Math.PI, { w: 0.95 });
    sign('70', Hh.x + Hh.half + Hh.h / Math.tan(Hh.e * D) + 1.6, Hh.z + Hh.half + 3.6, -Math.PI / 2, { w: 0.95 });
    sign('36', PARK.traverse.x - 1.5, PARK.traverse.z1 + 3.2, Math.PI, { w: 0.95 });
    // the flag mast on the summit (its north-west corner: off the ramp's, the rock face's and the descent's lines)
    const fx = Hh.x - Hh.half + 1.0, fz = Hh.z - Hh.half + 1.0, fy = gy(fx, fz);
    solid([fx, fy + 0.1, fz], [0.7, 0.4, 0.7], [0, 0, 0], { layer: PL.concrete, shade: 0.1 }, SURFACES.concrete);
    B.cyl([fx, fy + 0.25, fz], [fx, fy + 7.5, fz], 0.07, 0.045, 10, { layer: PL.paint, color: C.white });
    colCyl([fx, fy, fz], [fx, fy + 3, fz], 0.1, SURFACES.concrete);
    B.cyl([fx, fy + 7.5, fz], [fx, fy + 7.62, fz], 0.08, 0.08, 10, { layer: PL.paint, color: C.yellow });
    // the flag: a little wave in it (three panels)
    for (let k = 0; k < 3; k++) {
      const w = 0.6, x0 = fx + 0.06 + k * w, a = (k % 2 ? 1 : -1) * 0.14;
      B.box([x0 + w / 2, fy + 6.8, fz], [w, 1.15, 0.025], [a, 0, 0], { layer: PL.paint, color: C.red, shade: 0 });
    }
    // marker posts on the downhill side of the side-slope traverse
    const tr = PARK.traverse;
    for (let z = tr.z0; z <= tr.z1; z += 3.2) markerPost(tr.x - 2.9, z, 0.9);
  }

  // ---------------------------------------------------------------- the yard: twister, rocks, steps
  { const T = PARK.twister; sign('twist', T.x - 3.4, T.z0 + 1.2, Math.PI, { w: 0.85 }); for (const s of [-1, 1]) markerPost(T.x + s * 2.7, T.z0 + 0.5, 0.9); }
  { const R = PARK.rocks; sign('rocks', R.x + R.w / 2 + 1.2, R.z0 + 1.2, Math.PI, { w: 0.85 }); }
  {
    // concrete steps along +x: up three risers of 22 cm, a platform, down two of 33 cm
    const S = PARK.steps, z = S.z, W = S.w, base = gy((S.x0 + S.x1) / 2, z) - 0.3;
    const g0 = gy(S.x0 + 2, z), h1 = S.h[0], h2 = S.h[1], h3 = S.h[2];
    const blocks = [[-53, -51.2, h1], [-51.2, -49.4, h2], [-49.4, -44.6, h3], [-44.6, -42.8, h3 / 2]];
    for (const [xa, xb, h] of blocks) {
      const top = g0 + h;
      solid([(xa + xb) / 2, (base + top) / 2, z], [xb - xa, top - base, W], [0, 0, 0], { layer: { top: PL.brushed, side: PL.concrete, end: PL.concrete, bottom: PL.concrete }, shade: 0.3, uvOff: [rnd() * 2, rnd() * 2] }, SURFACES.concrete);
      // hazard paint on the risers' top edges (both ends)
      for (const ex of [xa - 0.012, xb + 0.012]) B.box([ex, top - 0.06, z], [0.02, 0.12, W - 0.02], [0, 0, 0], { layer: PL.hazard, shade: 0 });
    }
    sign('steps', S.x0 + 0.5, z + W / 2 + 1.2, Math.PI / 2, { w: 0.85 });
  }
  { const Ss = PARK.seesaw; sign('seesaw', Ss.x + Ss.w / 2 + 1.0, Ss.z + Ss.len / 2 + 1.6, Math.PI, { w: 0.85 }); }

  // ---------------------------------------------------------------- the paddock: office container, tower, flags, tyres
  {
    // the office: a 20 ft container on sleepers, a door and two windows on the apron's side
    const cx = -15.2, cz = 39.0, L = 6.06, Wc = 2.44, Hc = 2.59, y0 = padH + 0.1;
    for (const oz of [-2.4, 2.4]) B.box([cx, padH + 0.05, cz + oz], [Wc + 0.3, 0.1, 0.3], [0, 0, 0], { layer: PL.planks, color: [0.6, 0.55, 0.5] });
    solid([cx, y0 + Hc / 2, cz], [Wc, Hc, L], [0, 0, 0], { layer: { side: PL.container, end: PL.container, top: PL.paint, bottom: PL.paint }, color: [1, 1, 1], shade: 0.12 }, SURFACES.concrete);
    B.box([cx - Wc / 2 - 0.015, y0 + 1.0, cz - 1.4], [0.02, 2.0, 0.9], [0, 0, 0], { layer: PL.paint, color: C.dark, shade: 0 });
    for (const oz of [0.6, 2.0]) B.box([cx - Wc / 2 - 0.015, y0 + 1.5, cz + oz], [0.02, 0.8, 1.0], [0, 0, 0], { layer: PL.paint, color: [0.05, 0.07, 0.09], shade: 0 });
    B.box([cx - Wc / 2 - 0.02, y0 + 2.22, cz + 0.6], [0.02, 0.3, 3.2], [0, 0, 0], { layer: PL.paint, color: C.white, shade: 0 });
    // the tower by the basin: four timber legs, two platforms, railings, a pitched roof, stairs
    const t = PARK.tower, ty = gy(t.x, t.z), Lg = 3.0, Ht = 6.2;
    for (const [ox, oz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) solid([t.x + ox * Lg / 2, ty + Ht / 2, t.z + oz * Lg / 2], [0.22, Ht, 0.22], [0, 0, 0], { layer: PL.planks, color: [0.75, 0.68, 0.6], shade: 0.15 }, SURFACES.wood);
    for (const py of [3.0, Ht]) B.box([t.x, ty + py, t.z], [Lg + 0.5, 0.16, Lg + 0.5], [0, 0, 0], { layer: PL.planks, color: [0.9, 0.85, 0.8], shade: 0 });
    for (const [ox, oz, w, d] of [[0, -1, Lg + 0.5, 0.08], [0, 1, Lg + 0.5, 0.08], [-1, 0, 0.08, Lg + 0.5], [1, 0, 0.08, Lg + 0.5]]) {
      for (const hy of [1.0, 0.5]) B.box([t.x + ox * (Lg + 0.5) / 2, ty + Ht + hy, t.z + oz * (Lg + 0.5) / 2], [w, 0.09, d], [0, 0, 0], { layer: PL.paint, color: C.white, shade: 0 });
    }
    for (const [ox, oz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.box([t.x + ox * Lg / 2, ty + Ht + 1.3, t.z + oz * Lg / 2], [0.12, 2.6, 0.12], [0, 0, 0], { layer: PL.planks, color: [0.75, 0.68, 0.6], shade: 0 });
    for (const sgn of [-1, 1]) B.box([t.x + sgn * 1.0, ty + Ht + 2.75, t.z], [2.35, 0.08, Lg + 1.0], [0, 0, sgn * -0.42], { layer: PL.container, color: [1.15, 0.5, 0.42], shade: 0 });
    // stairs down along +z on the tower's east side
    for (let k = 0; k < 13; k++) {
      const sz = t.z + Lg / 2 + 0.35 + k * 0.27, sy = ty + 3.0 - (k + 1) * 0.23;
      if (sy < ty + 0.05) break;
      B.box([t.x + Lg / 2 - 0.55, sy, sz], [0.9, 0.05, 0.3], [0, 0, 0], { layer: PL.planks, color: [0.9, 0.85, 0.8], shade: 0 });
    }
    for (const ox of [-0.08, -1.02]) B.box([t.x + Lg / 2 + ox, ty + 1.5, t.z + Lg / 2 + 1.9], [0.06, 0.25, 3.9], [0, 0.69, 0], { layer: PL.planks, color: [0.7, 0.64, 0.58], shade: 0 });
    // three flag poles by the gate
    for (const [k, col] of [[0, C.red], [1, C.blue], [2, C.yellow]]) {
      const fx = -24.8 - k * 1.6, fz = 50.6, fy = padH;
      B.cyl([fx, fy, fz], [fx, fy + 7.2, fz], 0.05, 0.035, 8, { layer: PL.paint, color: C.white });
      B.box([fx + 0.62, fy + 6.6, fz], [1.2, 0.8, 0.02], [0, 0, 0], { layer: PL.paint, color: col, shade: 0 });
      colCyl([fx, fy, fz], [fx, fy + 2.5, fz], 0.08, SURFACES.concrete);
    }
    // tyre stacks by the gate and the office, in the yard's corner
    for (const [x, z, n] of [[-13.9, 33.6, 3], [-14.0, 34.6, 2], [-14.9, 34.1, 3], [-36.4, 34.8, 3], [-35.6, 35.6, 2], [-37.2, 35.7, 2]]) tyreStack(x, z, n, null);
    // concrete blocks along the apron's east edge
    for (let k = 0; k < 3; k++) solid([-13.5, padH + 0.4, 45.6 - k * 1.65], [0.8, 0.8, 1.6], [0, 0, 0], { layer: PL.concrete, shade: 0.35, uvOff: [rnd() * 3, rnd() * 3] }, SURFACES.concrete);
    // cones at the back of the start box
    for (const [x, z] of [[PARK_SPAWN.x - 1.6, PARK_SPAWN.z + 3.4], [PARK_SPAWN.x + 1.6, PARK_SPAWN.z + 3.4]]) {
      B.cyl([x, padH, z], [x, padH + 0.05, z], 0.2, 0.2, 10, { layer: PL.paint, color: C.dark });
      B.cyl([x, padH + 0.05, z], [x, padH + 0.5, z], 0.12, 0.025, 10, { layer: PL.paint, color: C.orange });
    }
  }

  // ---------------------------------------------------------------- the seesaw (kinematic)
  const seesaw = buildSeesaw({ RAPIER, world, colliderSurface, solid, gy });

  // ---------------------------------------------------------------- the meshes
  const layers = bakeParkLayers(renderer, photos, drawSigns());
  const mat = makeParkMaterial(layers);
  const mesh = new THREE.Mesh(B.geometry(), mat);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'proving ground';
  group.add(mesh);
  seesaw.mesh = new THREE.Mesh(seesaw.B.geometry(), mat);
  seesaw.mesh.castShadow = seesaw.mesh.receiveShadow = true;
  seesaw.mesh.matrixAutoUpdate = false;
  seesaw.mesh.name = 'seesaw';
  group.add(seesaw.mesh);
  seesaw.place();

  return {
    group, stream, mesh, seesaw,
    // per physics step: after the truck's step (its wheel loads), before the world's
    step(h, vehicle) { seesaw.step(h, vehicle); },
    update() { mat.userData.uniforms.uParkGlow.value = env ? env.darkness * 2.5 : 0; seesaw.place(); },
  };
}

// A seesaw: a deck on a pivot across its middle, tipped by the truck's wheels, damped like the real ones (hydraulic),
// stopping on its ends. The deck is a kinematic body: angle th about +x (> 0: the -z end up, the +z end down)
function buildSeesaw({ RAPIER, world, colliderSurface, solid, gy }) {
  const B = new ParkBuilder();
  const S = PARK.seesaw, y0 = gy(S.x, S.z), py = y0 + S.pivot, half = S.len / 2;
  const stop = Math.asin((S.pivot - 0.12) / half);   // an end rests on its bumper
  // the base (static): a concrete block under the pivot, yellow posts holding the axle, bumpers at both ends
  solid([S.x, y0 + 0.15, S.z], [S.w + 0.9, 0.5, 1.2], [0, 0, 0], { layer: PL.concrete, shade: 0.3 }, SURFACES.concrete);
  for (const side of [-1, 1]) solid([S.x + side * (S.w / 2 + 0.25), (y0 + 0.4 + py + 0.1) / 2, S.z], [0.22, py + 0.1 - y0 - 0.4, 0.5], [0, 0, 0], { layer: PL.paint, color: C.hazardYellow, shade: 0.15 }, SURFACES.concrete);
  for (const end of [-1, 1]) solid([S.x, y0 + 0.05, S.z + end * (half - 0.45)], [S.w - 0.3, 0.12, 0.5], [0, 0, 0], { layer: PL.rubber, shade: 0 }, SURFACES.concrete);
  // the deck in its own frame (pivot at the origin): a steel frame under planks laid across, kerbs, hazard ends
  const W = S.w, D2 = new ParkBuilder();
  D2.box([0, -0.2, 0], [W, 0.2, S.len], [0, 0, 0], { layer: PL.paint, color: C.hazardYellow, shade: 0.1 });
  D2.box([0, -0.05, 0], [S.len - 0.06, 0.1, W - 0.06], [Math.PI / 2, 0, 0], { layer: PL.planks, color: [1, 0.96, 0.9], shade: 0 });
  for (const side of [-1, 1]) D2.box([side * (W / 2 - 0.08), 0.08, 0], [0.16, 0.16, S.len], [0, 0, 0], { layer: PL.paint, color: C.hazardYellow, shade: 0 });
  for (const end of [-1, 1]) D2.box([0, 0.002, end * (half - 0.12)], [W - 0.34, 0.004, 0.2], [0, 0, 0], { layer: PL.hazard, shade: 0 });
  // the kinematic body: the deck's top at the pivot's height, kerbs as low walls
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(S.x, py, S.z));
  const deck = world.createCollider(RAPIER.ColliderDesc.cuboid(W / 2, 0.15, half).setTranslation(0, -0.15, 0).setFriction(0.85), body);
  colliderSurface.set(deck.handle, SURFACES.wood);
  for (const side of [-1, 1]) colliderSurface.set(world.createCollider(RAPIER.ColliderDesc.cuboid(0.08, 0.08, half).setTranslation(side * (W / 2 - 0.08), 0.08, 0).setFriction(0.6), body).handle, SURFACES.wood);
  const I = 900 * S.len * S.len / 12 + 300, damp = 42000;   // the deck's inertia (kg m²), the damper (N m s)
  const st = { th: stop, om: 0 };   // at rest with the +z end (the yard's side) down on its bumper
  const _p = new THREE.Vector3(), _f = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _ax = new THREE.Vector3(1, 0, 0), _one = new THREE.Vector3(1, 1, 1);
  const out = {
    B: D2, body, mesh: null, state: st,
    step(h, vehicle) {
      // torque about the pivot from the wheels standing on the deck: their loads (the tyre pushes the deck along -n)
      // at their contact points
      let tq = 0;
      if (vehicle) for (const w of vehicle.wheels) {
        if (!w.contact || !w.collider) continue;
        const pb = w.collider.parent();
        if (!pb || pb.handle !== body.handle) continue;
        _f.copy(w.n).multiplyScalar(-(w.FnAvg || 0));
        _p.set(w.P.x - S.x, w.P.y - py, w.P.z - S.z);
        tq += _p.y * _f.z - _p.z * _f.y;   // (r x F).x
      }
      tq -= damp * st.om + Math.sign(st.om) * Math.min(600, Math.abs(st.om) * 1e5);
      st.om += tq / I * h;
      st.th += st.om * h;
      if (st.th > stop) { st.th = stop; if (st.om > 0) st.om *= -0.08; }
      if (st.th < -stop) { st.th = -stop; if (st.om < 0) st.om *= -0.08; }
      _q.setFromAxisAngle(_ax, st.th);
      body.setNextKinematicRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
    },
    place() {
      if (!out.mesh) return;
      _q.setFromAxisAngle(_ax, st.th);
      out.mesh.matrix.copy(_m.compose(_p.set(S.x, py, S.z), _q, _one));
      out.mesh.matrixWorldNeedsUpdate = true;
    },
  };
  _q.setFromAxisAngle(_ax, st.th);
  body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
  return out;
}
