import * as THREE from 'three';

export const CAM_MODES = ['chase', 'cockpit', 'hood', 'wheel', 'orbit', 'gunner'];
export const CAM_NAMES = { chase: 'Chase camera', cockpit: 'Cockpit (first person)', hood: 'Hood camera', wheel: 'Wheel camera (front left)', orbit: 'Free orbit', gunner: "Gunner's sight" };
export const camModesFor = model => (model.turret ? CAM_MODES : CAM_MODES.filter(m => m !== 'gunner'));
const DEG = Math.PI / 180;

export const MOTION = { fov: 9, from: 8, to: 36, pull: 0.06, surge: 0.085, surgeMax: 0.75, lead: 0.11, leadMax: 2.6, lean: 0.22, leanMax: 0.13, jolt: 0.45, joltFrom: 5, shake: 0.055, twist: 0.016, rumble: 0.0022 };
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

export class CameraRig {
  constructor(camera, terrain) {
    this.cam = camera;
    this.terrain = terrain;
    this.mode = 'chase';
    this.camYaw = 0;
    this.orbitYaw = 0; this.orbitPitch = 0;
    this.lookYaw = 0; this.lookPitch = 0;
    this.dist = 7.6;
    this.freeYaw = 0.6; this.freePitch = 0.35; this.freeDist = 9;
    this.head = new THREE.Vector3();
    this.headVel = new THREE.Vector3();
    this.smoothPos = new THREE.Vector3();
    this.first = true;
    this.fov = 62;
    this.motion = 1;
    this.speedK = 0;
    this.surge = 0;
    this.lead = new THREE.Vector3();
    this.gunnerFov = 23;
    this.acc = new THREE.Vector3(); this.accSlow = new THREE.Vector3(); this.lastVel = new THREE.Vector3();
    this.trauma = 0; this.rough = 0; this.lean = 0; this.heaveV = 0; this.clock = 0;
    this.nod = new THREE.Vector3();
  }

  get label() { return CAM_NAMES[this.mode]; }

  shift(dx, dz) {
    for (const v of [this.head, this.smoothPos, this.cam.position]) { v.x -= dx; v.z -= dz; }
    this.cam.updateMatrixWorld();
  }

  floorAt(x, z, overGround, overWater) {
    return Math.max(this.terrain.heightAt(x, z) + overGround, (this.terrain.waterLevelAt?.(x, z) ?? -Infinity) + overWater);
  }

  cycle() {
    return this.setMode(CAM_MODES[(CAM_MODES.indexOf(this.mode) + 1) % CAM_MODES.length]);
  }

  setMode(mode) {
    if (!CAM_MODES.includes(mode)) return this.mode;
    this.mode = mode;
    this.lookYaw = this.lookPitch = 0;
    this.orbitYaw = this.orbitPitch = 0;
    this.first = true;
    return this.mode;
  }

  feel(dt, vehicle) {
    if (this.first) { this.lastVel.copy(vehicle.vel); this.accSlow.set(0, 0, 0); this.trauma = 0; this.rough = 0; }
    if (dt > 0) this.acc.subVectors(vehicle.vel, this.lastVel).multiplyScalar(1 / Math.max(dt, 1 / 240)).clampLength(0, 150);
    this.lastVel.copy(vehicle.vel);
    this.accSlow.lerp(this.acc, 1 - Math.exp(-dt * 5));
    const jolt = this.acc.distanceTo(this.accSlow);
    this.trauma = Math.min(1, this.trauma * Math.exp(-dt * 3.4) + Math.max(0, jolt - MOTION.joltFrom) * MOTION.jolt * dt);
    let work = 0;
    for (const ax of vehicle.axles) if (!ax.ind && ax.vMountU !== undefined) work += Math.abs(ax.vz - ax.vMountU);
    this.rough += (Math.min(1.5, work) - this.rough) * (1 - Math.exp(-dt * 9));
    this.clock += dt;
  }

  shake(k) {
    const t = this.clock, q = this.trauma * this.trauma * this.motion * k, r = MOTION.rumble * this.rough * this.motion * k;
    if (q < 1e-5 && r < 1e-6) return;
    const a = Math.sin(t * 43) + 0.6 * Math.sin(t * 71 + 1.3), b = Math.sin(t * 51 + 2.1) + 0.6 * Math.sin(t * 83 + 0.4), c = Math.sin(t * 37 + 4.2) + 0.6 * Math.sin(t * 64 + 2.9);
    this.cam.translateX(a * q * MOTION.shake); this.cam.translateY(b * q * MOTION.shake);
    this.cam.quaternion.multiply(_q.setFromEuler(_e.set(b * (q * MOTION.twist + r), c * (q * MOTION.twist + r * 0.6), a * q * MOTION.twist, 'YXZ')));
  }

  update(dt, input, pos, quat, vehicle, model) {
    const cam = this.cam, m = input.mouse;
    const idle = performance.now() - m.lastMove > 1600 && !m.down;
    const fwd = _v.set(0, 0, -1).applyQuaternion(quat);
    const vehYaw = Math.atan2(-fwd.x, -fwd.z);
    let near = 0.1, fov = this.fov;
    const mo = this.motion, sp = Math.abs(vehicle.speed);
    if (this.first) { this.speedK = smooth(MOTION.from, MOTION.to, sp); this.surge = 0; this.lead.set(0, 0, 0); }
    this.feel(dt, vehicle);
    this.speedK += (smooth(MOTION.from, MOTION.to, sp) - this.speedK) * (1 - Math.exp(-dt * 2.5));
    const gain = THREE.MathUtils.clamp(vehicle.accel.dot(fwd) * MOTION.surge, -MOTION.surgeMax, MOTION.surgeMax);
    this.surge += (gain - this.surge) * (1 - Math.exp(-dt * 3));

    if (this.mode === 'chase') {
      if (this.first) { this.camYaw = vehYaw; }
      const k = 1 - Math.exp(-dt * (2.2 + Math.min(Math.abs(vehicle.speed), 20) * 0.12));
      this.camYaw += angDiff(vehYaw, this.camYaw) * k;
      this.orbitYaw -= m.dx * 0.005;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + m.dy * 0.004, -0.25, 1.1);
      if (idle) { this.orbitYaw *= Math.exp(-dt * 1.8); this.orbitPitch *= Math.exp(-dt * 1.8); }
      this.dist = THREE.MathUtils.clamp(this.dist * (1 + m.wheel * 0.08), 3.5, 24);
      const target = _v2.set(0, model.chaseTarget ?? 1.25, 0).applyQuaternion(quat).add(pos);
      const yaw = this.camYaw + this.orbitYaw, pitch = 0.27 + this.orbitPitch;
      const d = this.dist * (1 + MOTION.pull * mo * this.speedK) + this.surge * mo;
      fov += MOTION.fov * mo * this.speedK;
      const desired = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d).add(target);
      const gy = this.floorAt(desired.x, desired.z, 0.7, 0.35);
      if (desired.y < gy) desired.y = gy;
      if (this.first) this.smoothPos.copy(desired);
      const kh = 1 - Math.exp(-dt * 18);
      this.smoothPos.x += (desired.x - this.smoothPos.x) * kh;
      this.smoothPos.z += (desired.z - this.smoothPos.z) * kh;
      if (this.first) this.heaveV = vehicle.vel.y;
      for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
        const s = Math.min(left, 1 / 120);
        this.heaveV += ((desired.y - this.smoothPos.y) * 64 + (vehicle.vel.y - this.heaveV) * 13) * s;
        this.smoothPos.y += this.heaveV * s;
      }
      if (this.smoothPos.y < gy) { this.smoothPos.y = gy; this.heaveV = Math.max(this.heaveV, 0); }
      cam.position.copy(this.smoothPos);
      const vx = vehicle.vel.x, vz = vehicle.vel.z, vh = Math.hypot(vx, vz);
      const ahead = vehicle.speed > 3 && vh > 1 ? Math.min(MOTION.leadMax, MOTION.lead * vh) * mo * smooth(3, 10, vehicle.speed) / vh : 0;
      const kl = 1 - Math.exp(-dt * 5);
      this.lead.x += (vx * ahead - this.lead.x) * kl; this.lead.z += (vz * ahead - this.lead.z) * kl;
      cam.lookAt(target.x + this.lead.x, target.y + 0.15, target.z + this.lead.z);
      const side = _v.set(1, 0, 0).applyQuaternion(quat), view = _v2.set(1, 0, 0).applyQuaternion(cam.quaternion);
      const tilt = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(side.y, -1, 1)) * MOTION.lean * side.dot(view), -MOTION.leanMax, MOTION.leanMax) * mo;
      this.lean += (tilt - this.lean) * (this.first ? 1 : 1 - Math.exp(-dt * 6));
      cam.rotateZ(this.lean);
      this.shake(1);
    } else if (this.mode === 'cockpit' || this.mode === 'hood') {
      this.lookYaw = THREE.MathUtils.clamp(this.lookYaw - m.dx * 0.0032, -2.6, 2.6);
      this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - m.dy * 0.0028, -1.1, 1.0);
      if (idle) { this.lookYaw *= Math.exp(-dt * 1.5); this.lookPitch *= Math.exp(-dt * 1.5); }
      let eye;
      if (this.mode === 'cockpit') {
        const inv = _q.copy(quat).invert();
        const a = _v2.copy(vehicle.accel).applyQuaternion(inv);
        a.copy(this.acc).applyQuaternion(inv);
        const target = new THREE.Vector3(-a.x * 0.0044, -a.y * 0.003, -a.z * 0.0046).multiplyScalar(0.4 + 0.6 * mo);
        target.clampLength(0, 0.095);
        const kS = 160, kD = 22;
        const acc = target.sub(this.head).multiplyScalar(kS).addScaledVector(this.headVel, -kD);
        this.headVel.addScaledVector(acc, Math.min(dt, 0.033));
        this.head.addScaledVector(this.headVel, Math.min(dt, 0.033));
        eye = model.driverEye.clone().add(this.head);
        const L = vehicle.crush.lattice, low = L?.bent && model.headliner ? Math.max(-0.42, Math.min(0, model.headliner + L.moved(eye.x, model.headliner, eye.z, _v).y - 0.14 - eye.y)) : 0;
        this.duck = this.first ? low : (this.duck || 0) + (low - (this.duck || 0)) * (1 - Math.exp(-dt * 9));
        eye.y += this.duck;
        near = 0.03; fov += 0.5 * MOTION.fov * mo * this.speedK;
      } else {
        eye = model.hoodEye ? model.hoodEye.clone() : new THREE.Vector3(0, 1.8, -1.0);
        near = 0.08; fov = this.fov - 2 + 0.5 * MOTION.fov * mo * this.speedK;
      }
      cam.position.copy(eye).applyQuaternion(quat).add(pos);
      const inside = this.mode === 'cockpit' ? mo : 0;
      _e.set(this.lookPitch - (this.mode === 'hood' ? 0.06 : 0.14) + this.head.z * 0.35 * inside + this.head.y * 0.5 * inside, this.lookYaw, -this.head.x * 0.55 * inside, 'YXZ');
      cam.quaternion.copy(quat).multiply(_q.setFromEuler(_e));
      this.shake(0.45);
    } else if (this.mode === 'gunner' && model.turret) {
      const T = model.turret;
      this.gunnerFov = THREE.MathUtils.clamp(this.gunnerFov * (1 + m.wheel * 0.12), 12, 50);
      T.sight.getWorldPosition(cam.position);
      T.pitch.getWorldQuaternion(cam.quaternion);
      const off = _v2.copy(T.sight.position).sub(T.pitch.position);
      cam.quaternion.multiply(_q.setFromEuler(_e.set(-off.y / 600, off.x / 600, 0, "YXZ")));
      near = 0.05; fov = this.gunnerFov;
    } else if (this.mode === 'wheel') {
      this.orbitYaw -= m.dx * 0.004;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + m.dy * 0.003, -0.4, 0.8);
      this.dist = THREE.MathUtils.clamp(this.dist * (1 + m.wheel * 0.08), 3.5, 24);
      const P = vehicle.P, R = vehicle.R, k = R / 0.4;
      const hub = new THREE.Vector3(-P.track / 2, R + 0.02, P.axles[0].z);
      const yaw = -0.95 + this.orbitYaw, pitch = 0.1 + this.orbitPitch, d = 1.85 * k;
      const local = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d).add(hub);
      local.x = Math.min(local.x, hub.x - 0.3 * k);
      cam.position.copy(local).applyQuaternion(quat).add(pos);
      const look = hub.clone().add(new THREE.Vector3(0.1, 0.05, 0.25)).applyQuaternion(quat).add(pos);
      cam.up.set(0, 1, 0).applyQuaternion(quat);
      cam.lookAt(look);
      cam.up.set(0, 1, 0);
      fov = this.fov - 2;
    } else {
      this.freeYaw -= m.dx * 0.005;
      this.freePitch = THREE.MathUtils.clamp(this.freePitch + m.dy * 0.004, -0.1, 1.45);
      this.freeDist = THREE.MathUtils.clamp(this.freeDist * (1 + m.wheel * 0.08), 3, 40);
      const target = _v2.set(0, 1.0, 0).applyQuaternion(quat).add(pos);
      const d = this.freeDist;
      const p = new THREE.Vector3(Math.sin(this.freeYaw) * Math.cos(this.freePitch) * d, Math.sin(this.freePitch) * d, Math.cos(this.freeYaw) * Math.cos(this.freePitch) * d).add(target);
      const gy = this.floorAt(p.x, p.z, 0.4, 0.3);
      if (p.y < gy) p.y = gy;
      cam.position.copy(p);
      cam.lookAt(target);
    }
    if (cam.near !== near || cam.fov !== fov) { cam.near = near; cam.fov = fov; cam.updateProjectionMatrix(); }
    this.first = false;
  }
}
