import * as THREE from 'three';

export function turretRig(root, shell, spec, take, hubY) {
  const hubFrame = p => new THREE.Vector3(p[0], p[1] + hubY, p[2]);
  const yaw = new THREE.Group(), pitch = new THREE.Group(), recoil = new THREE.Group();
  const ringAt = hubFrame(spec.ring), trunAt = hubFrame(spec.trunnion);
  yaw.position.copy(ringAt);
  pitch.position.copy(trunAt).sub(ringAt);
  root.add(yaw); yaw.add(pitch); pitch.add(recoil);
  const node = name => shell.getObjectByName(name);
  const dust = [0.1, 0.3];
  take(node(spec.recoil), recoil, trunAt, dust);
  for (const n of [].concat(spec.pitch)) take(node(n), pitch, trunAt, dust);
  take(node(spec.yaw), yaw, ringAt, dust);
  const out = { yaw, pitch, recoil };
  Object.entries(spec.muzzles).forEach(([name, p], i) => {
    const o = new THREE.Object3D(); o.position.copy(hubFrame(p)).sub(trunAt);
    (i === 0 ? recoil : pitch).add(o);
    out[name] = o;
  });
  out.sight = new THREE.Object3D(); out.sight.position.set(...spec.sight); yaw.add(out.sight);
  return {
    turret: out,
    update(view, v) {
      const T = v.turret;
      if (!T) return;
      yaw.rotation.y = -T.yaw;
      pitch.rotation.x = T.pitch;
      recoil.position.z = T.recoil || 0;
    },
  };
}
