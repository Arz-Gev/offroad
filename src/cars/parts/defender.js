const L = -1, R = 1;
const mx = (s, b) => (s < 0 ? b : [-b[1], -b[0], ...b.slice(2)]);
const at = (s, p) => [-s * p[0], p[1], p[2]];
const side = s => (s < 0 ? 'L' : 'R');

const door = (s, front) => {
  const z0 = front ? -0.70 : 0.232, z1 = front ? 0.232 : 0.975, zh = front ? -0.684 : 0.234, zl = front ? 0.21 : 0.95;
  return {
    name: `${front ? 'Front' : 'Rear'} door ${side(s)}`, kg: front ? 31 : 28, in: [mx(s, [-1.0, -0.74, 0.66, 1.945, z0, z1])],
    box: [s * 0.85, 1.31, (z0 + z1) / 2, 0.035, 0.62, (z1 - z0) / 2 - 0.01], face: [s, 0, 0],
    hinge: { at: [s * 0.9, 1.1, zh], axis: [0, s, 0], to: 1.15, hold: 16 }, latch: [s * 0.88, 1.1, zl], mounts: [[s * 0.88, 0.86, zh], [s * 0.88, 1.22, zh]],
    give: front ? (s < 0 ? 0.85 : 1.15) : s < 0 ? 1.35 : 1.0, tear: 1.5,
  };
};
const mirror = s => ({
  name: `Mirror ${side(s)}`, up: `Front door ${side(s)}`, kg: 1.6, in: [mx(s, [-1.32, -0.86, 1.39, 1.74, -0.74, -0.48])], box: [s * 1.09, 1.595, -0.6, 0.085, 0.12, 0.05],
  mounts: [[s * 0.88, 1.40, -0.63]], tear: 0.9, snap: 900, light: true, brittle: true, stuff: 'plastic',
});
const flare = (s, z, end) => ({
  name: `Arch ${end}${side(s)}`, kg: 2.4, in: [mx(s, [-1.06, -0.868, 0.55, 1.2, z - 0.62, z + 0.62])], box: [s * 0.95, 0.92, z, 0.05, 0.2, 0.5],
  mounts: [[s * 0.9, 0.95, z]], tear: 1.15, snap: 5200, light: true, brittle: true, stuff: 'plastic',
});

const lampPanel = s => ({
  name: `Lamp panel ${side(s)}`, kg: 2.6, in: [mx(s, [-0.89, -0.46, 0.9, 1.33, -2.1, -1.97])], box: [s * 0.675, 1.118, -2.02, 0.2, 0.2, 0.03],
  mounts: [[s * 0.55, 1.0, -1.98], [s * 0.82, 1.22, -1.98]], tear: 1.9, snap: 52000, stuff: 'plastic',
});

export const parts = [
  { name: 'Bonnet', kg: 19, in: [[-0.66, 0.66, 1.30, 1.46, -2.05, -0.73]], box: [0, 1.385, -1.39, 0.64, 0.035, 0.64], face: [0, 1, 0],
    hinge: { at: [0, 1.39, -0.748], axis: [1, 0, 0], to: 1.72, hold: 3 }, latch: [0, 1.36, -1.98], mounts: [[-0.5, 1.36, -0.78], [0.5, 1.36, -0.78]],
    give: 0.55, tear: 1.7, fold: -1.40 },
  mirror(L), mirror(R),
  { name: 'Snorkel', kg: 4.5, in: [[0.80, 1.08, 0.98, 2.19, -1.0, -0.42]], box: [0.93, 1.62, -0.7, 0.05, 0.52, 0.09], mounts: [[0.92, 1.15, -0.85], [0.85, 1.7, -0.6]], tear: 0.9, snap: 5200, light: true, brittle: true, stuff: 'plastic' },
  door(L, true), door(R, true), door(L, false), door(R, false),
  { name: 'Tailgate', kg: 78, in: [[-0.53, 0.53, 0.71, 1.95, 2.27, 2.6]], box: [0, 1.32, 2.4, 0.52, 0.61, 0.12], face: [0, 0, 1],
    hinge: { at: [0.522, 1.24, 2.335], axis: [0, 1, 0], to: 1.55, hold: 22 }, latch: [-0.5, 1.12, 2.3], mounts: [[0.5, 0.92, 2.3], [0.5, 1.56, 2.3]], give: 0.75, tear: 1.6 },
  { name: 'Front bumper', kg: 62, in: [[-1.02, 1.02, 0.42, 0.87, -2.36, -1.90], [-1.02, 1.02, 0.42, 1.22, -2.36, -2.07], [-0.6, 0.6, 1.2, 1.42, -2.36, -2.11]], box: [0, 0.72, -2.1, 0.97, 0.15, 0.12], face: [0, 0, -1],
    hang: { l: [-0.34, 0.68, -1.95], r: [0.34, 0.68, -1.95], axis: [0, 0, 1], to: 0.2 }, mounts: [[-0.4, 0.7, -1.9], [0.4, 0.7, -1.9]], tear: 0.5, stuff: 'steel' },
  { name: 'Rear bumper', kg: 34, in: [[-1.0, 1.0, 0.40, 0.735, 2.29, 2.64]], box: [0, 0.63, 2.4, 0.95, 0.095, 0.09], face: [0, 0, 1],
    hang: { l: [-0.4, 0.63, 2.3], r: [0.4, 0.63, 2.3], axis: [0, 0, 1], to: 0.18 }, mounts: [[-0.5, 0.63, 2.3], [0.5, 0.63, 2.3]], tear: 0.5, stuff: 'steel' },
  { name: 'Rack', kg: 48, in: [[-1.02, 1.02, 2.045, 2.8, -0.78, 2.46]], box: [0, 2.2, 0.85, 0.8, 0.1, 1.42], mounts: [[-0.8, 1.95, -0.3], [0.8, 1.95, -0.3], [-0.8, 1.95, 2.1], [0.8, 1.95, 2.1]], tear: 2.4, snap: 40000, shear: true, light: true, stuff: 'steel' },
  { name: 'Ladder', kg: 5, in: [[0.5, 0.82, 0.92, 2.15, 2.05, 2.46]], box: [0.67, 1.53, 2.39, 0.12, 0.58, 0.03], mounts: [[0.67, 1.0, 2.33], [0.67, 1.9, 2.33]], tear: 1.0, snap: 6500, light: true, brittle: true, stuff: 'steel' },
  flare(L, -1.397, 'F'), flare(R, -1.397, 'F'), flare(L, 1.397, 'R'), flare(R, 1.397, 'R'),
  { name: 'Grille', kg: 3.2, in: [[-0.47, 0.47, 0.87, 1.31, -2.06, -1.985], [-0.5, 0.5, 0.8, 1.36, -1.95, -1.73]], box: [0, 1.09, -2.02, 0.45, 0.2, 0.025], mounts: [], tear: Infinity, snap: Infinity, stuff: 'plastic' },
  lampPanel(L), lampPanel(R),
  { name: 'Windscreen', kg: 15, in: [], box: [0, 1.66, -0.6, 0.78, 0.31, 0.014], tilt: 0.55, mounts: [], light: true },
];

const sideGlass = s => [
  { name: `Front window ${side(s)}`, on: `Front door ${side(s)}`, in: [mx(s, [-0.90, -0.76, 1.42, 1.92, -0.66, 0.17])], at: [s * 0.84, 1.66, -0.2] },
  { name: `Rear window ${side(s)}`, on: `Rear door ${side(s)}`, in: [mx(s, [-0.90, -0.76, 1.42, 1.92, 0.31, 0.92])], at: [s * 0.84, 1.66, 0.61] },
  { name: `Side window ${side(s)}`, in: [mx(s, [-0.90, -0.76, 1.42, 1.92, 1.1, 2.14])], at: [s * 0.84, 1.66, 1.62] },
  { name: `Corner window ${side(s)}`, in: [mx(s, [-0.83, -0.55, 1.4, 1.86, 2.27, 2.36])], at: [s * 0.69, 1.63, 2.32] },
];
const lamp = (name, on, box) => ({ name, on, lamp: true, in: [box], at: [(box[0] + box[1]) / 2, (box[2] + box[3]) / 2, (box[4] + box[5]) / 2] });

export const panes = [
  { name: 'Windscreen', on: 'Windscreen', layered: true, in: [[-0.86, 0.86, 1.38, 1.95, -0.82, -0.40]], at: [0, 1.66, -0.62] },
  ...sideGlass(L), ...sideGlass(R),
  { name: 'Back window', on: 'Tailgate', in: [[-0.47, 0.47, 1.38, 1.91, 2.27, 2.36]], at: [0, 1.65, 2.32] },
  lamp('Headlight L', 'Lamp panel L', [-0.80, -0.50, 1.0, 1.25, -2.14, -1.94]), lamp('Headlight R', 'Lamp panel R', [0.50, 0.80, 1.0, 1.25, -2.14, -1.94]),
  lamp('Side lamps L', 'Lamp panel L', [-0.88, -0.75, 0.98, 1.25, -2.08, -1.96]), lamp('Side lamps R', 'Lamp panel R', [0.75, 0.88, 0.98, 1.25, -2.08, -1.96]),
  lamp('Driving lamp L', 'Front bumper', [-0.34, -0.10, 1.03, 1.2, -2.32, -2.05]), lamp('Driving lamp R', 'Front bumper', [0.10, 0.34, 1.03, 1.2, -2.32, -2.05]),
  lamp('Fog lamp L', 'Front bumper', [-0.70, -0.57, 0.6, 0.73, -2.32, -2.15]), lamp('Fog lamp R', 'Front bumper', [0.57, 0.70, 0.6, 0.73, -2.32, -2.15]),
  lamp('Roof lamp 1', 'Rack', [-0.66, -0.46, 2.08, 2.30, -0.75, -0.55]), lamp('Roof lamp 2', 'Rack', [-0.38, -0.18, 2.08, 2.30, -0.75, -0.55]),
  lamp('Roof lamp 3', 'Rack', [0.18, 0.38, 2.08, 2.30, -0.75, -0.55]), lamp('Roof lamp 4', 'Rack', [0.46, 0.66, 2.08, 2.30, -0.75, -0.55]),
  lamp('Tail lamps L', null, [-0.90, -0.60, 0.76, 1.2, 2.30, 2.38]), lamp('Tail lamps R', null, [0.60, 0.90, 0.76, 1.2, 2.30, 2.38]),
  lamp('Bumper lamps L', 'Rear bumper', [-0.93, -0.64, 0.58, 0.70, 2.45, 2.55]), lamp('Bumper lamps R', 'Rear bumper', [0.64, 0.93, 0.58, 0.70, 2.45, 2.55]),
];
