export function missingControls(vehicle, model) {
  const d = vehicle.drivetrain, out = [];
  if (!d.P.transfer?.low) out.push('range');
  if (!d.canLockCentre) out.push('centreLock');
  if (!d.canLock) out.push('lockers');
  if (!d.layout.rwd.length) out.push('rwd');
  if (!model.lights.aux.length) out.push('auxLights');
  if (!vehicle.turret) out.push('gunner', 'fire', 'aim', 'weapon');
  return out;
}
