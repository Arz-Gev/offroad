import * as THREE from 'three';

export const CAM_MODES = ['chase', 'cockpit', 'hood', 'wheel', 'orbit', 'gunner'];
export const CAM_NAMES = { chase: 'Chase camera', cockpit: 'Cockpit (first person)', hood: 'Hood camera', wheel: 'Wheel camera (front left)', orbit: 'Free orbit', gunner: "Gunner's sight" };
// the cameras a vehicle has: the gunner's sight only with a turret
export const camModesFor = model => (model.turret ? CAM_MODES : CAM_MODES.filter(m => m !== 'gunner'));
const DEG = Math.PI / 180;

// How the camera moves with the driving (setting camMotion scales all of it: 0 is the fixed camera, 1 these
// numbers). A camera bolted to the truck shows speed and effort only on the speedometer.
//   fov      degrees the view widens between `from` and `to` m/s (the cockpit and hood cameras take half)
//   pull     the chase camera drops back by this share of its distance over the same range
//   surge    m the truck pulls away from the chase camera per m/s² it gains (and comes closer by under braking),
//            at most surgeMax: the camera is a beat late, as a chase car's driver would be
//   lead     s: the chase camera looks this far along where the truck is going, at most leadMax m, so in a
//            slide the view turns towards where it slides
export const MOTION = { fov: 9, from: 8, to: 36, pull: 0.06, surge: 0.085, surgeMax: 0.75, lead: 0.11, leadMax: 2.6 };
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
    this.motion = 1;       // setting camMotion (MOTION)
    this.speedK = 0;       // 0..1 over MOTION.from .. to, smoothed
    this.surge = 0;        // m the truck is ahead of the chase camera's place (acceleration), smoothed
    this.lead = new THREE.Vector3();   // the chase camera's look-ahead, smoothed
    this.gunnerFov = 23;   // the PP-61AM's 2.6x, 23° field; the wheel zooms out to 50°
  }

  get label() { return CAM_NAMES[this.mode]; }

  // the local frame moved by (dx, dz) (origin.js)
  shift(dx, dz) {
    for (const v of [this.head, this.smoothPos, this.cam.position]) { v.x -= dx; v.z -= dz; }
    this.cam.updateMatrixWorld();
  }

  // the lowest the outside cameras go: above the ground, and above the water where there is any (a truck wading
  // deep is watched from over the surface, not from the lake bed)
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

  update(dt, input, pos, quat, vehicle, model) {
    const cam = this.cam, m = input.mouse;
    const idle = performance.now() - m.lastMove > 1600 && !m.down;
    const fwd = _v.set(0, 0, -1).applyQuaternion(quat);
    const vehYaw = Math.atan2(-fwd.x, -fwd.z);
    let near = 0.1, fov = this.fov;
    // the driving, as the camera feels it (MOTION): how fast, and how hard it gains or loses speed
    const mo = this.motion, sp = Math.abs(vehicle.speed);
    if (this.first) { this.speedK = smooth(MOTION.from, MOTION.to, sp); this.surge = 0; this.lead.set(0, 0, 0); }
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
      const target = _v2.set(0, model.chaseTarget ?? 1.25, 0).applyQuaternion(quat).add(pos);   // look-at height: per car (cars.js)
      const yaw = this.camYaw + this.orbitYaw, pitch = 0.27 + this.orbitPitch;
      const d = this.dist * (1 + MOTION.pull * mo * this.speedK) + this.surge * mo;
      fov += MOTION.fov * mo * this.speedK;
      const desired = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d).add(target);
      const gy = this.floorAt(desired.x, desired.z, 0.7, 0.35);
      if (desired.y < gy) desired.y = gy;
      if (this.first) this.smoothPos.copy(desired);
      // a little vertical lag so bumps read without shaking the view
      const ky = 1 - Math.exp(-dt * 7), kh = 1 - Math.exp(-dt * 18);
      this.smoothPos.x += (desired.x - this.smoothPos.x) * kh;
      this.smoothPos.z += (desired.z - this.smoothPos.z) * kh;
      this.smoothPos.y += (desired.y - this.smoothPos.y) * ky;
      cam.position.copy(this.smoothPos);
      // look a little along the way the truck is going (forwards only: backing up, the view stays on the truck)
      const vx = vehicle.vel.x, vz = vehicle.vel.z, vh = Math.hypot(vx, vz);
      const ahead = vehicle.speed > 3 && vh > 1 ? Math.min(MOTION.leadMax, MOTION.lead * vh) * mo * smooth(3, 10, vehicle.speed) / vh : 0;
      const kl = 1 - Math.exp(-dt * 5);
      this.lead.x += (vx * ahead - this.lead.x) * kl; this.lead.z += (vz * ahead - this.lead.z) * kl;
      cam.lookAt(target.x + this.lead.x, target.y + 0.15, target.z + this.lead.z);
    } else if (this.mode === 'cockpit' || this.mode === 'hood') {
      this.lookYaw = THREE.MathUtils.clamp(this.lookYaw - m.dx * 0.0032, -2.6, 2.6);
      this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - m.dy * 0.0028, -1.1, 1.0);
      if (idle) { this.lookYaw *= Math.exp(-dt * 1.5); this.lookPitch *= Math.exp(-dt * 1.5); }
      let eye;
      if (this.mode === 'cockpit') {
        // head inertia: the head lags behind the body accelerations, sprung by the neck
        const inv = _q.copy(quat).invert();
        const a = _v2.copy(vehicle.accel).applyQuaternion(inv);
        const target = new THREE.Vector3(-a.x * 0.0032, -a.y * 0.0022, -a.z * 0.0036);
        target.clampLength(0, 0.07);
        const kS = 160, kD = 22;
        const acc = target.sub(this.head).multiplyScalar(kS).addScaledVector(this.headVel, -kD);
        this.headVel.addScaledVector(acc, Math.min(dt, 0.033));
        this.head.addScaledVector(this.headVel, Math.min(dt, 0.033));
        eye = model.driverEye.clone().add(this.head);
        near = 0.03; fov += 0.5 * MOTION.fov * mo * this.speedK;
      } else {
        // on the bonnet, just behind the raised centre section
        eye = model.hoodEye ? model.hoodEye.clone() : new THREE.Vector3(0, 1.8, -1.0);
        near = 0.08; fov = this.fov - 2 + 0.5 * MOTION.fov * mo * this.speedK;
      }
      cam.position.copy(eye).applyQuaternion(quat).add(pos);
      _e.set(this.lookPitch - (this.mode === 'hood' ? 0.06 : 0.14), this.lookYaw, 0, 'YXZ');
      cam.quaternion.copy(quat).multiply(_q.setFromEuler(_e));
    } else if (this.mode === 'gunner' && model.turret) {
      // the sight: on the turret roof, looking where the gun points (no stabiliser: it bounces with the hull)
      const T = model.turret;
      this.gunnerFov = THREE.MathUtils.clamp(this.gunnerFov * (1 + m.wheel * 0.12), 12, 50);
      T.sight.getWorldPosition(cam.position);
      T.pitch.getWorldQuaternion(cam.quaternion);
      // boresighted at 600 m: the sight sits 0.3 m left of and above the bore, turn it in that little bit
      const off = _v2.copy(T.sight.position).sub(T.pitch.position);
      cam.quaternion.multiply(_q.setFromEuler(_e.set(-off.y / 600, off.x / 600, 0, "YXZ")));
      near = 0.05; fov = this.gunnerFov;
    } else if (this.mode === 'wheel') {
      this.orbitYaw -= m.dx * 0.004;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + m.dy * 0.003, -0.4, 0.8);
      this.dist = THREE.MathUtils.clamp(this.dist * (1 + m.wheel * 0.08), 3.5, 24);
      // beside the front left wheel: the hub from the car's own track, front axle and tyre; the distance and the
      // gap to the body follow the tyre's size (k = 1 on the Defender's)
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
