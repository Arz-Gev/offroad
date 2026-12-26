import * as THREE from 'three';

const COL = {
  box: new THREE.Color(0.25, 0.85, 1.0),
  hit: new THREE.Color(1.0, 0.22, 0.15),
  sel: new THREE.Color(1.0, 0.72, 0.28),
  wheel: new THREE.Color(0.55, 0.6, 1.0),
  tyre: new THREE.Color(0.85, 0.9, 0.95),
  ok: new THREE.Color(0.43, 0.86, 0.55),
  stop: new THREE.Color(1.0, 0.7, 0.28),
  gear: new THREE.Color(0.95, 0.85, 0.35),
  frame: new THREE.Color(0.75, 0.55, 1.0),
};
const RING = 16;
const _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3(), _ax = new THREE.Vector3(), _pt = new THREE.Vector3();

function gearOutline(pos, col, k, A, B, r, c) {
  const put = (x, y, z) => { pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z; col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; k++; };
  const len = _ax.subVectors(B, A).length();
  if (len < 1e-6) _ax.set(1, 0, 0); else _ax.multiplyScalar(1 / len);
  _e1.set(Math.abs(_ax.y) < 0.9 ? 0 : 1, Math.abs(_ax.y) < 0.9 ? 1 : 0, 0).cross(_ax).normalize();
  _e2.crossVectors(_ax, _e1);
  const arc = (o, u, w, a0, a1, n) => {
    for (let i = 0; i < n; i++) {
      for (const a of [a0 + (a1 - a0) * i / n, a0 + (a1 - a0) * (i + 1) / n]) {
        _pt.copy(o).addScaledVector(u, Math.cos(a) * r).addScaledVector(w, Math.sin(a) * r);
        put(_pt.x, _pt.y, _pt.z);
      }
    }
  };
  if (len < 1e-6) {
    arc(A, _ax, _e1, 0, Math.PI * 2, RING); arc(A, _e1, _e2, 0, Math.PI * 2, RING); arc(A, _ax, _e2, 0, Math.PI * 2, RING);
    return k;
  }
  arc(A, _e1, _e2, 0, Math.PI * 2, RING); arc(B, _e1, _e2, 0, Math.PI * 2, RING);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, dx = (Math.cos(a) * _e1.x + Math.sin(a) * _e2.x) * r, dy = (Math.cos(a) * _e1.y + Math.sin(a) * _e2.y) * r, dz = (Math.cos(a) * _e1.z + Math.sin(a) * _e2.z) * r;
    put(A.x + dx, A.y + dy, A.z + dz); put(B.x + dx, B.y + dy, B.z + dz);
  }
  _ax.negate();
  arc(A, _e1, _ax, 0, Math.PI, RING / 2); arc(A, _e2, _ax, 0, Math.PI, RING / 2);
  _ax.negate();
  arc(B, _e1, _ax, 0, Math.PI, RING / 2); arc(B, _e2, _ax, 0, Math.PI, RING / 2);
  return k;
}
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _p = new THREE.Vector3(), _cq = new THREE.Quaternion();

export function touchPoints(world, c, cb) {
  let n = 0;
  world.contactPairsWith(c, other => {
    world.contactPair(c, other, (m, flipped) => {
      for (let j = 0, k = m.numContacts(); j < k; j++) {
        if (m.contactDist(j) > 0.01) continue;
        n++;
        if (cb) {
          const lp = flipped ? m.localContactPoint2(j) : m.localContactPoint1(j);
          const t = c.translation(), r = c.rotation();
          _cq.set(r.x, r.y, r.z, r.w);
          cb(_p.set(lp.x, lp.y, lp.z).applyQuaternion(_cq).add(_v.set(t.x, t.y, t.z)));
        }
      }
    });
  });
  return n;
}
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

const lineMat = (color, opacity = 1) => new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false });
const fillMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
const onTop = o => { o.renderOrder = 999; o.frustumCulled = false; return o; };

function circle(n = 48) {
  const p = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
    p.push(0, Math.cos(a), Math.sin(a), 0, Math.cos(b), Math.sin(b));
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
}
function cylinderLines(n = 32) {
  const p = [];
  for (const x of [-1, 1]) for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
    p.push(x, Math.cos(a), Math.sin(a), x, Math.cos(b), Math.sin(b));
  }
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; p.push(-1, Math.cos(a), Math.sin(a), 1, Math.cos(a), Math.sin(a)); }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
}

export class ColliderView {
  constructor(scene, model, vehicle) {
    this.scene = scene; this.m = model; this.v = vehicle;
    this.enabled = false;
    this.physics = false;
    this.suspension = false;
    this.selected = -1;
    this.built = false;
    this.touching = new Set();
    this.contacts = 0;
  }

  follow(model, vehicle) {
    if (this.built) { this.body.removeFromParent(); this.world.removeFromParent(); this.built = false; }
    this.m = model; this.v = vehicle; this.selected = -1; this.touching.clear();
    this.setEnabled(this.physics);
  }

  setEnabled(on) {
    this.physics = on;
    this.sync();
    if (on) this.rebuildBoxes();
  }

  setSuspension(on) {
    this.suspension = on;
    this.sync();
  }

  sync() {
    this.enabled = this.physics || this.suspension;
    if (this.enabled && !this.built) this.build();
    if (!this.built) return;
    this.body.visible = this.enabled;
    this.phys.visible = this.world.visible = this.physics;
    if (!this.physics) this.touching.clear();
  }

  build() {
    this.built = true;
    this.body = onTop(new THREE.Group()); this.body.name = 'collider-view';
    this.m.root.add(this.body);
    this.world = onTop(new THREE.Group()); this.world.name = 'collider-view-world';
    this.scene.add(this.world);
    this.phys = new THREE.Group(); this.susp = new THREE.Group();
    this.body.add(this.phys, this.susp);
    this.boxGroup = new THREE.Group(); this.phys.add(this.boxGroup);
    this.boxes = [];
    this.cyl = cylinderLines(); this.circ = circle();
    this.wheels = this.v.wheels.map(() => {
      const cyl = onTop(new THREE.LineSegments(this.cyl, lineMat(COL.wheel, 0.75)));
      const tyre = onTop(new THREE.LineSegments(this.circ, lineMat(COL.tyre, 0.9)));
      this.phys.add(cyl); this.susp.add(tyre);
      return { cyl, tyre };
    });
    const P = this.v.P, ap = [], top = P.archTop;
    if (top != null) for (const a of P.axles) for (const x of [-1, 1]) ap.push(x * P.track / 2, top, a.z - 0.34, x * P.track / 2, top, a.z + 0.34);
    this.arches = onTop(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(ap, 3)), lineMat(0xffffff, 0.6)));
    this.susp.add(this.arches);
    const unit = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0], 3));
    this.beams = this.v.axles.map(ax => {
      if (ax.ind) return null;
      const l = onTop(new THREE.LineSegments(unit, lineMat(COL.tyre, 0.8)));
      this.susp.add(l);
      return l;
    });
    this.gauges = this.v.wheels.map(w => {
      const g = new THREE.Group();
      const rail = onTop(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)]), lineMat(0xffffff, 0.45)));
      const stop = onTop(new THREE.Mesh(new THREE.PlaneGeometry(0.035, 1).translate(0, 0.5, 0), fillMat(COL.stop, 0.55)));
      const mark = onTop(new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.022), fillMat(COL.ok, 0.95)));
      g.add(rail, stop, mark);
      g.rotation.y = Math.PI / 2;
      this.susp.add(g);
      return { g, rail, stop, mark, side: w.side };
    });
    this.patches = this.v.wheels.map(() => {
      const d = onTop(new THREE.Mesh(new THREE.CircleGeometry(1, 24), fillMat(COL.ok, 0.7)));
      this.world.add(d);
      return d;
    });
    const nG = this.v.gear.parts.length * (RING * 8 + 8);
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(Math.max(1, nG) * 3), 3).setUsage(THREE.DynamicDrawUsage));
    gg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Math.max(1, nG) * 3), 3).setUsage(THREE.DynamicDrawUsage));
    gg.setDrawRange(0, 0);
    const gm = lineMat(0xffffff, 0.95); gm.vertexColors = true;
    this.gearLines = onTop(new THREE.LineSegments(gg, gm));
    this.phys.add(this.gearLines);
    const fp = [];
    for (const [cx, cy, cz, hx, hy, hz] of this.v.P.frame || []) {
      const e = new THREE.EdgesGeometry(new THREE.BoxGeometry(2 * hx, 2 * hy, 2 * hz)).translate(cx, cy, cz).attributes.position.array;
      fp.push(...e);
    }
    this.frameLines = onTop(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)), lineMat(COL.frame, 0.5)));
    this.susp.add(this.frameLines);
    this.dots = onTop(new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 10, 8), fillMat(COL.hit, 0.95), 48));
    this.dots.count = 0;
    this.world.add(this.dots);
  }

  rebuildBoxes() {
    if (!this.built) return;
    for (const b of this.boxes) { this.boxGroup.remove(b.edges, b.fill); b.edges.geometry.dispose(); b.fill.geometry.dispose(); }
    this.boxes = this.v.P.colliders.map(([cx, cy, cz, hx, hy, hz]) => {
      const geo = new THREE.BoxGeometry(2 * hx, 2 * hy, 2 * hz);
      const edges = onTop(new THREE.LineSegments(new THREE.EdgesGeometry(geo), lineMat(COL.box, 0.95)));
      const fill = onTop(new THREE.Mesh(geo, fillMat(COL.box, 0.07)));
      edges.position.set(cx, cy, cz); fill.position.set(cx, cy, cz);
      this.boxGroup.add(edges, fill);
      return { edges, fill };
    });
  }

  update() {
    if (!this.enabled) return;
    const v = this.v, P = v.P, world = v.world, phys = this.physics;
    v.axles.forEach((ax, a) => {
      const l = this.beams[a];
      if (!l) return;
      l.position.set(0, ax.droopY + ax.c, ax.p.z);
      l.quaternion.setFromAxisAngle(Z, ax.phi);
      l.scale.setScalar(P.track / 2);
    });
    if (phys) { this.updateContacts(); this.updateGear(); }
    const R = v.R;
    v.wheels.forEach((w, i) => {
      const ax = w.axle, ap = ax.p, o = this.wheels[i];
      if (ax.ind) {
        _v.set(w.side * (P.track / 2 + w.out), ax.droopY + w.c, ap.z);
        _q2.setFromAxisAngle(Z, -w.side * w.camber).multiply(_q.setFromAxisAngle(Y, -w.steer));
      } else {
        _q.setFromAxisAngle(Z, ax.phi);
        _v.set(w.side * P.track / 2, 0, 0).applyQuaternion(_q);
        _v.y += ax.droopY + ax.c; _v.z += ap.z;
        _q2.copy(_q).multiply(_q.setFromAxisAngle(Y, -w.steer));
      }
      o.tyre.position.copy(_v); o.tyre.quaternion.copy(_q2); o.tyre.scale.setScalar(R);
      const top = _v.y + R;
      const rub = P.archTop != null && top > P.archTop - 0.01;
      o.tyre.material.color.copy(rub ? COL.hit : COL.tyre);
      const g = this.gauges[i], s2 = ap.springTrack / 2;
      const comp = ax.ind ? w.c : ax.c + w.side * s2 * Math.sin(ax.phi);
      g.g.position.set(w.side * (P.track / 2 + P.tire.width / 2 + 0.12), ax.droopY, ap.z);
      g.rail.scale.y = ap.travel;
      g.stop.position.y = ap.travel - 0.05; g.stop.scale.y = 0.05;
      g.mark.position.y = Math.max(-0.02, Math.min(ap.travel + 0.02, comp));
      g.mark.material.color.copy(comp > ap.travel - 0.05 ? (comp >= ap.travel - 0.005 ? COL.hit : COL.stop) : COL.ok);
      if (!phys) return;
      o.cyl.position.copy(_v); o.cyl.quaternion.copy(_q2);
      const cr = R - 0.12 * R / 0.42;
      o.cyl.scale.set(P.tire.width * 0.42, cr, cr);
      const hitW = w.sideCollider ? touchPoints(world, w.sideCollider) > 0 : false;
      o.cyl.material.color.copy(hitW ? COL.hit : COL.wheel);
      const d = this.patches[i];
      d.visible = w.contact && w.FnAvg > 0;
      if (d.visible) {
        d.position.copy(w.P).addScaledVector(w.n, 0.01);
        d.quaternion.setFromUnitVectors(Z, w.n);
        d.scale.setScalar(0.05 + 0.12 * Math.sqrt(w.FnAvg / 5000));
        const s = Math.min(1, w.slipNorm || 0);
        d.material.color.copy(COL.ok).lerp(COL.hit, s);
      }
    });
  }

  updateContacts() {
    const v = this.v, world = v.world;
    this.touching.clear();
    let n = 0;
    const cols = v.chassisColliders;
    for (let i = 0; i < cols.length; i++) {
      const k = touchPoints(world, cols[i], p => { if (n < 48) this.dots.setMatrixAt(n++, _m.makeTranslation(p.x, p.y, p.z)); });
      if (k > 0) this.touching.add(i);
    }
    v.crush.touches((p, box) => { this.touching.add(box.i); if (n < 48) this.dots.setMatrixAt(n++, _m.makeTranslation(p.x, p.y, p.z)); });
    v.gear.touches(p => { if (n < 48) this.dots.setMatrixAt(n++, _m.makeTranslation(p.x, p.y, p.z)); });
    this.contacts = n;
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
    this.boxes.forEach((b, i) => {
      const hit = this.touching.has(i), sel = i === this.selected;
      const c = hit ? COL.hit : sel ? COL.sel : COL.box;
      b.edges.material.color.copy(c);
      b.fill.material.color.copy(c);
      b.fill.material.opacity = hit ? 0.28 : sel ? 0.2 : 0.06;
    });
  }

  updateGear() {
    const g = this.gearLines.geometry, pos = g.attributes.position.array, col = g.attributes.color.array;
    let k = 0;
    for (const p of this.v.gear.parts) k = gearOutline(pos, col, k, p.A, p.b ? p.B : p.A, p.r, p.load > 0 ? COL.hit : COL.gear);
    g.setDrawRange(0, k);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }

  dispose() {
    if (!this.built) return;
    this.m.root.remove(this.body); this.scene.remove(this.world);
  }
}
