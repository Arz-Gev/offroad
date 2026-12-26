const L = -1, R = 1;
const mx = (s, b) => (s < 0 ? b : [-b[1], -b[0], ...b.slice(2)]);
const side = s => (s < 0 ? 'L' : 'R');

const door = (s, front) => {
  const z0 = front ? -0.83 : 0.2, z1 = front ? 0.305 : 1.26, zh = front ? -0.77 : 0.28, zl = front ? 0.22 : 1.12;
  return {
    name: `${front ? 'Front' : 'Rear'} door ${side(s)}`, kg: front ? 24 : 20, in: [mx(s, [-0.86, -0.49, 0.23, 1.29, z0, z1])],
    cut: [mx(s, front ? [-0.76, -0.615, 0.34, 0.86, -0.7, 0.2] : [-0.76, -0.615, 0.34, 0.86, 0.33, 1.0])],
    box: [s * 0.71, 0.72, (z0 + z1) / 2, 0.05, 0.46, (z1 - z0) / 2 - 0.03], face: [s, 0, 0],
    hinge: { at: [s * 0.74, 0.6, zh], axis: [0, s, 0], to: 1.15, hold: 10 }, latch: [s * 0.74, 0.7, zl], mounts: [[s * 0.74, 0.42, zh], [s * 0.74, 0.74, zh]],
    give: front ? (s < 0 ? 0.85 : 1.05) : s < 0 ? 1.25 : 1.0, tear: 1.5,
  };
};
const mirror = s => ({
  name: `Mirror ${side(s)}`, up: `Front door ${side(s)}`, kg: 1.1, in: [mx(s, [-0.82, -0.655, 0.81, 0.97, -0.78, -0.58])], box: [s * 0.74, 0.89, -0.67, 0.05, 0.06, 0.06],
  mounts: [[s * 0.7, 0.86, -0.66]], tear: 0.9, snap: 700, light: true, brittle: true, stuff: 'plastic',
});
const wing = s => ({
  name: `Wing ${side(s)}`, kg: 5, in: [mx(s, [-0.87, -0.59, 0.23, 0.87, -1.93, -0.74])], box: [s * 0.74, 0.62, -1.33, 0.08, 0.2, 0.54],
  mounts: [[s * 0.7, 0.74, -1.1], [s * 0.7, 0.74, -1.6]], tear: 1.45, snap: 60000, light: true,
});
const skirt = s => ({
  name: `Skirt ${side(s)}`, kg: 3, in: [mx(s, [-0.83, -0.63, 0.13, 0.285, -0.91, 0.93])], box: [s * 0.73, 0.21, 0, 0.05, 0.05, 0.86],
  mounts: [[s * 0.72, 0.24, -0.6], [s * 0.72, 0.24, 0.6]], tear: 1.0, snap: 12000, light: true, brittle: true, stuff: 'plastic',
});

export const parts = [
  { name: 'Bonnet', kg: 13, in: [[-0.7, 0.7, 0.69, 0.92, -1.95, -0.87]], box: [0, 0.8, -1.41, 0.65, 0.04, 0.49], face: [0, 1, 0],
    hinge: { at: [0, 0.87, -0.93], axis: [1, 0, 0], to: 1.5, hold: 2 }, latch: [0, 0.73, -1.86], mounts: [[-0.5, 0.83, -0.96], [0.5, 0.83, -0.96]],
    give: 0.5, tear: 1.6, fold: -1.42 },
  mirror(L), mirror(R),
  { name: 'Lamp pod', kg: 6, in: [[-0.38, 0.38, 0.52, 0.79, -2.08, -1.87]], box: [0, 0.67, -1.98, 0.33, 0.09, 0.06], mounts: [[-0.2, 0.62, -1.88], [0.2, 0.62, -1.88]], tear: 0.8, snap: 9000, light: true, brittle: true, stuff: 'plastic' },
  { name: 'Aerial', kg: 0.2, in: [[-0.03, 0.03, 1.3, 1.75, 0.4, 0.66]], box: [0, 1.52, 0.53, 0.015, 0.19, 0.1], mounts: [[0, 1.28, 0.44]], tear: 0.6, snap: 160, light: true, brittle: true, stuff: 'steel' },
  door(L, true), door(R, true), door(L, false), door(R, false),
  { name: 'Tailgate', kg: 26, in: [[-0.7, 0.7, 0.54, 1.41, 1.07, 1.87]], box: [0, 0.94, 1.55, 0.6, 0.3, 0.2], face: [0, 0.3, 0.95],
    hinge: { at: [0, 1.27, 1.14], axis: [-1, 0, 0], to: 1.35, hold: 9 }, latch: [0, 0.6, 1.8], mounts: [[-0.45, 1.24, 1.16], [0.45, 1.24, 1.16]], give: 0.75, tear: 1.7 },
  { name: 'Front bumper', kg: 14, in: [[-0.87, 0.87, 0.17, 0.57, -2.03, -1.45]], box: [0, 0.38, -1.86, 0.74, 0.16, 0.12], face: [0, 0, -1],
    hang: { l: [-0.55, 0.4, -1.8], r: [0.55, 0.4, -1.8], axis: [0, 0, 1], to: 0.2 }, mounts: [[-0.5, 0.4, -1.8], [0.5, 0.4, -1.8]], tear: 0.5, stuff: 'plastic' },
  { name: 'Rear bumper', kg: 11, in: [[-0.89, 0.89, 0.19, 0.575, 1.41, 1.91]], box: [0, 0.4, 1.76, 0.75, 0.15, 0.1], face: [0, 0, 1],
    hang: { l: [-0.55, 0.42, 1.7], r: [0.55, 0.42, 1.7], axis: [0, 0, 1], to: 0.18 }, mounts: [[-0.5, 0.42, 1.72], [0.5, 0.42, 1.72]], tear: 0.5, stuff: 'plastic' },
  wing(L), wing(R), skirt(L), skirt(R),
  { name: 'Windscreen', kg: 12, in: [], box: [0, 1.06, -0.6, 0.62, 0.38, 0.014], tilt: 0.95, mounts: [], light: true },
];

const sideGlass = s => [
  { name: `Front window ${side(s)}`, on: `Front door ${side(s)}`, in: [mx(s, [-0.74, -0.49, 0.8, 1.29, -0.77, 0.3])], at: [s * 0.62, 1.04, -0.15] },
  { name: `Rear window ${side(s)}`, on: `Rear door ${side(s)}`, in: [mx(s, [-0.74, -0.49, 0.83, 1.3, 0.26, 1.24])], at: [s * 0.62, 1.06, 0.7] },
];
const lamp = (name, on, box) => ({ name, on, lamp: true, in: [box], at: [(box[0] + box[1]) / 2, (box[2] + box[3]) / 2, (box[4] + box[5]) / 2] });

export const panes = [
  { name: 'Windscreen', on: 'Windscreen', layered: true, in: [[-0.69, 0.69, 0.83, 1.29, -0.93, -0.28]], at: [0, 1.06, -0.6] },
  ...sideGlass(L), ...sideGlass(R),
  { name: 'Back window', on: 'Tailgate', in: [[-0.59, 0.59, 0.94, 1.29, 1.13, 1.67]], at: [0, 1.12, 1.4] },
  lamp('Headlight L', null, [-0.68, -0.36, 0.55, 0.72, -1.93, -1.83]), lamp('Headlight R', null, [0.36, 0.68, 0.55, 0.72, -1.93, -1.83]),
  lamp('Fog lamp L', 'Front bumper', [-0.58, -0.42, 0.25, 0.38, -1.99, -1.89]), lamp('Fog lamp R', 'Front bumper', [0.42, 0.58, 0.25, 0.38, -1.99, -1.89]),
  lamp('Driving lamp L', 'Lamp pod', [-0.36, 0.0, 0.59, 0.76, -2.08, -2.0]), lamp('Driving lamp R', 'Lamp pod', [0.0, 0.36, 0.59, 0.76, -2.08, -2.0]),
  lamp('Side lamps L', 'Front bumper', [-0.71, -0.58, 0.4, 0.51, -1.99, -1.88]), lamp('Side lamps R', 'Front bumper', [0.58, 0.71, 0.4, 0.51, -1.99, -1.88]),
  lamp('Tail lamps L', null, [-0.76, -0.54, 0.54, 0.86, 1.72, 1.84]), lamp('Tail lamps R', null, [0.54, 0.76, 0.54, 0.86, 1.72, 1.84]),
];
