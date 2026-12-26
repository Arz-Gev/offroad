const L = -1, R = 1;
const mx = (s, b) => (s < 0 ? b : [-b[1], -b[0], ...b.slice(2)]);
const side = s => (s < 0 ? 'L' : 'R');

const door = (s, front) => {
  const z0 = front ? -0.76 : 0.275, z1 = front ? 0.275 : 1.17, zh = front ? -0.73 : 0.3, zl = front ? 0.23 : 1.12;
  return {
    name: `${front ? 'Front' : 'Rear'} door ${side(s)}`, kg: front ? 42 : 36, in: [mx(s, [-0.96, -0.71, 0.5, 1.85, z0, z1])],
    cut: front ? [mx(s, [-0.96, -0.67, 0.57, 1.26, -0.66, 0.2]), mx(s, [-0.96, -0.67, 1.26, 1.79, -0.4, 0.2])] : [mx(s, [-0.96, -0.67, 0.57, 1.79, 0.37, 1.02])],
    box: [s * 0.83, 1.17, (z0 + z1) / 2, 0.04, 0.64, (z1 - z0) / 2 - 0.02], face: [s, 0, 0],
    hinge: { at: [s * 0.87, 1.0, zh], axis: [0, s, 0], to: 1.15, hold: 20 }, latch: [s * 0.87, 1.02, zl], mounts: [[s * 0.87, 0.75, zh], [s * 0.87, 1.1, zh]],
    give: front ? (s < 0 ? 0.9 : 1.1) : s < 0 ? 1.3 : 1.05, tear: 1.6,
  };
};
const mirror = s => ({
  name: `Mirror ${side(s)}`, up: `Front door ${side(s)}`, kg: 2, in: [mx(s, [-1.13, -0.82, 1.15, 1.46, -0.74, -0.42])], box: [s * 0.98, 1.31, -0.58, 0.11, 0.1, 0.09],
  mounts: [[s * 0.86, 1.25, -0.56]], tear: 0.9, snap: 1100, light: true, brittle: true, stuff: 'plastic',
});
const step = s => ({
  name: `Step ${side(s)}`, kg: 7, in: [mx(s, [-1.0, -0.74, 0.35, 0.53, -0.92, 0.99])], box: [s * 0.86, 0.44, 0.02, 0.07, 0.05, 0.88],
  mounts: [[s * 0.84, 0.45, -0.6], [s * 0.84, 0.45, 0.65]], tear: 1.1, snap: 26000, light: true, brittle: true, stuff: 'steel',
});

const headlamp = s => ({
  name: `Headlamp ${side(s)}`, kg: 3.4, in: [mx(s, [-0.755, -0.515, 0.79, 1.035, -2.13, -1.9])], box: [s * 0.635, 0.915, -2.05, 0.1, 0.1, 0.06],
  mounts: [[s * 0.635, 0.915, -1.98]], tear: 1.9, snap: 48000, stuff: 'plastic',
});

export const parts = [
  { name: 'Bonnet', kg: 24, in: [[-0.9, 0.9, 1.03, 1.33, -2.2, -0.8, 1.5], [-0.64, 0.64, 1.03, 1.33, -2.2, -0.8]], box: [0, 1.18, -1.5, 0.84, 0.05, 0.64], face: [0, 1, 0],
    hinge: { at: [0, 1.28, -0.86], axis: [1, 0, 0], to: 1.35, hold: 5 }, latch: [0, 1.08, -2.08], mounts: [[-0.6, 1.2, -0.9], [0.6, 1.2, -0.9]],
    give: 0.55, tear: 1.7, fold: -1.5 },
  mirror(L), mirror(R),
  door(L, true), door(R, true), door(L, false), door(R, false),
  { name: 'Tailgate', kg: 82, in: [[-0.63, 0.63, 0.64, 1.94, 1.985, 2.64]], cut: [[-0.55, 0.55, 0.78, 1.82, 1.99, 2.3]], box: [0, 1.29, 2.2, 0.54, 0.61, 0.16], face: [0, 0, 1],
    hinge: { at: [-0.57, 1.1, 2.2], axis: [0, -1, 0], to: 1.55, hold: 24 }, latch: [0.54, 1.05, 2.15], mounts: [[-0.55, 0.88, 2.15], [-0.55, 1.22, 2.15]], give: 0.75, tear: 1.6 },
  { name: 'Front bumper', kg: 38, in: [[-1.0, 1.0, 0.36, 0.745, -2.42, -1.79], [-0.88, 0.88, 0.7, 1.08, -2.37, -2.03, 1.5], [-0.5, 0.5, 0.6, 1.0, -2.37, -2.242]], box: [0, 0.66, -2.16, 0.9, 0.2, 0.14], face: [0, 0, -1],
    hang: { l: [-0.6, 0.6, -1.95], r: [0.6, 0.6, -1.95], axis: [0, 0, 1], to: 0.24 }, mounts: [[-0.55, 0.6, -1.95], [0.55, 0.6, -1.95]], tear: 0.5, stuff: 'plastic' },
  { name: 'Rear bumper', kg: 18, in: [[-1.0, 1.0, 0.36, 0.72, 1.83, 2.37]], box: [0, 0.55, 2.13, 0.9, 0.13, 0.13], face: [0, 0, 1],
    hang: { l: [-0.6, 0.55, 2.02], r: [0.6, 0.55, 2.02], axis: [0, 0, 1], to: 0.2 }, mounts: [[-0.6, 0.55, 2.05], [0.6, 0.55, 2.05]], tear: 0.5, stuff: 'plastic' },
  step(L), step(R),
  { name: 'Grille', kg: 5, in: [[-0.5, 0.5, 0.69, 1.085, -2.245, -2.045], [-0.5, 0.5, 0.5, 1.06, -1.95, -1.78]], box: [0, 0.89, -2.15, 0.46, 0.18, 0.06], mounts: [], tear: Infinity, snap: Infinity, stuff: 'plastic' },
  headlamp(L), headlamp(R),
  { name: 'Windscreen', kg: 16, in: [], box: [0, 1.57, -0.63, 0.72, 0.3, 0.014], tilt: 0.62, mounts: [], light: true },
];

const sideGlass = s => [
  { name: `Front window ${side(s)}`, on: `Front door ${side(s)}`, in: [mx(s, [-0.87, -0.72, 1.26, 1.79, -0.62, 0.2])], at: [s * 0.81, 1.52, -0.18] },
  { name: `Rear window ${side(s)}`, on: `Rear door ${side(s)}`, in: [mx(s, [-0.87, -0.71, 1.25, 1.79, 0.34, 1.05])], at: [s * 0.8, 1.52, 0.7] },
  { name: `Side window ${side(s)}`, in: [mx(s, [-0.87, -0.69, 1.23, 1.81, 1.16, 2.02])], at: [s * 0.79, 1.52, 1.6] },
];
const lamp = (name, on, box) => ({ name, on, lamp: true, in: [box], at: [(box[0] + box[1]) / 2, (box[2] + box[3]) / 2, (box[4] + box[5]) / 2] });

export const panes = [
  { name: 'Windscreen', on: 'Windscreen', layered: true, in: [[-0.81, 0.81, 1.29, 1.85, -0.83, -0.43]], at: [0, 1.57, -0.63] },
  ...sideGlass(L), ...sideGlass(R),
  { name: 'Back window', on: 'Tailgate', in: [[-0.53, 0.53, 1.24, 1.81, 2.03, 2.21]], at: [0, 1.52, 2.12] },
  { name: 'Roof window', in: [[-0.46, 0.46, 1.86, 1.99, -0.26, 0.31]], at: [0, 1.94, 0.02] },
  lamp('Headlight L', 'Headlamp L', [-0.77, -0.5, 0.78, 1.04, -2.15, -1.98]), lamp('Headlight R', 'Headlamp R', [0.5, 0.77, 0.78, 1.04, -2.15, -1.98]),
  lamp('Tail lamps L', null, [-0.85, -0.53, 0.7, 0.85, 2.12, 2.26]), lamp('Tail lamps R', null, [0.53, 0.85, 0.7, 0.85, 2.12, 2.26]),
];
