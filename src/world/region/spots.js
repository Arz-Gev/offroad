const SPOTS = [
  ['VR3', 1, 1040, 'Start', 'Valley road', 'The edge of Aldern', 'The valley road coming into town past the fuel station, the church tower ahead.'],
  ['MS3', 1, 30, 'Town square', 'Aldern', 'Aldern, the square', 'Main street and the square: the town hall, shops, the church up the hill.'],
  ['BS2', 1, 120, 'Arna bridge', 'Aldern', 'The stone bridge', 'Three stone arches over the Arna, the old way out of town to the south bank.'],
  ['DC1', 1, 20, 'Selva dam', 'Reservoir · 380 m', 'Selva dam', 'The road over the crest of the dam: the reservoir on one side, the whole drop on the other.'],
  ['OP1', 1, 6240, 'Orsa pass', 'Pass · 333 m', 'Orsa pass', 'The top of the pass between the Tur and the Brenn: hairpins on both sides and a hut for a break.'],
  ['TR3', 1, 700, 'Tower hamlet', 'Upper Tur', 'The tower hamlet', 'Old stone defence towers above the river, at the end of the gravel road.'],
  ['CL1', 1, 1230, 'Castle ruin', 'Castle lane · 205 m', 'The castle ruin', 'A narrow lane up to the broken keep over Aldern. Best view of the town.'],
  ['LR3', 1, 420, 'Lake Mirna', 'West valley', 'Lake Mirna', 'The south shore of the big lake, the road right along the water.'],
  ['BR4', 1, 60, 'Lake Tavan', 'Brenn · north', 'Lake Tavan', 'A quiet lake on the plain where the Brenn starts.'],
  ['MT1', 1, 6170, 'Radio mast', 'Summit · 605 m', 'The mast summit', 'Six kilometres of track to the highest point you can drive to. The whole map from the top.'],
  ['GT1', 1, 1500, 'Glacier lake', 'End of the track · 439 m', 'Glacier lake', 'Above the reservoir, where the track ends at a mountain hut and a cold lake.'],
  ['GR1', 1, 2900, 'Gran alp', 'East · 467 m', 'Gran alp', 'High pasture at the head of the Gran valley, a stone hut and nothing else.'],
  ['OR1', 1, 3700, 'Orel mine', 'North-east · 365 m', 'The old mine', 'Where the gravel road ends and the Orel track begins.'],
  ['CB1', 1, 2, 'Orsa climb', 'Hill climb · 45 %', 'The Orsa climb', 'Straight up the mountainside from the pass road, 250 metres at close to 45 percent.'],
  ['CB4', 1, 2, 'Orel climb', 'Hill climb · 40 %', 'The Orel climb', 'The long one: 426 metres up the fall line from the Orel road to the track above.'],
  ['GT1', 1, 1000, 'Rock garden', 'Above the reservoir', 'The rock garden', 'A hundred metres of boulders across the glacier track. Low range, lockers in, pick your line.'],
  ['QR1', 1, 860, 'Quarry', 'Above the town · 175 m', 'The quarry', 'A shelf cut into the hillside at the end of a steep gravel road.'],
  ['FR1', 1, 4600, 'Forest road', 'Between Tur and Mirna', 'The forest road', 'Nine kilometres of gravel through nothing but trees.'],
  ['HT1', 1, 3000, 'High track', 'South-west', 'The high track', 'A narrow dirt track along the mountainside. Low range, no hurry.'],
];

export function spotsOf(net, climbs = []) {
  const road = id => net.road(id) || climbs.find(c => c.id === id);
  return SPOTS.filter(([id]) => road(id)).map(([id, dir, s, name, tag, title, desc]) => {
    const p = road(id).climb ? net.laneAt({ ...road(id), single: true }, dir, 0, s, {}) : net.laneAt(net.road(id), dir, 0, Math.min(s, net.road(id).len - 5), {});
    return { name, tag, title, desc, x: p.x, z: p.z, yaw: p.yaw };
  });
}
