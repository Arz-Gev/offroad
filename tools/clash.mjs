import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1] === undefined || args[i + 1].startsWith('--') ? true : args[i + 1]; };
if (opt('help', false)) {
  console.log(`node tools/clash.mjs [--out DIR] [--quick] [--shots N (default: every stock-reachable row and the top 15 others)] [--report summary.json] [--car ID] [--vite-port 5193] [--cdp-port 9347] [--url http://host:port] [--keep]
  Sweeps the car's running gear over steer, heave, articulation, lift, travel and tyre size and reports parts passing through each other.
  --quick: coarse grid for a fast check. --url: use a running dev server instead of starting one. --keep: leave Chrome and Vite running.`);
  process.exit(0);
}
const OUT = path.resolve(opt('out', path.join(os.tmpdir(), 'offroad-clash')));
const QUICK = !!opt('quick', false);
const SHOTS = +opt('shots', 0);
const CAR = opt('car', 'defender');
const VPORT = +opt('vite-port', 5193), CPORT = +opt('cdp-port', 9347);
const KEEP = !!opt('keep', false);
const W = 1280, H = 800;
const started = [];
let summary;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const up = async (url, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const r = await fetch(url); if (r.ok) return true; } catch {} await sleep(250); } return false; };

function killTree(pid) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGTERM');
  } catch {}
}
function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  const c = process.platform === 'win32'
    ? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe')]
    : process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] : ['/usr/bin/google-chrome', '/usr/bin/chromium'];
  return c.find(p => fs.existsSync(p));
}

function srcLines(file) {
  const f = path.join(ROOT, file);
  srcLines.c ||= new Map();
  if (!srcLines.c.has(f)) srcLines.c.set(f, fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split(/\r?\n/) : []);
  return srcLines.c.get(f);
}
const helperLine = t => /^\s*(const|let)\s+\w+\s*=\s*(\([^)]*\)|\w+)\s*=>/.test(t) || /^\s*(export\s+)?function\s/.test(t) || (/=>/.test(t) && /\.add\(/.test(t)) || /^\s*build\(/.test(t);
const RULES = [
  [/trRod/, 'track rod'], [/trEnds/, 'track rod end'], [/dlRod/, 'drag link'], [/dlEnds/, 'drag link end'], [/sdBody|sdRod|const sd = damper/, 'steering damper'],
  [/dropArm/, 'drop arm'], [/springGeometry/, 'coil spring'], [/C\.armPivot/, 'radius arm'], [/C\.panhard\b/, 'panhard rod'], [/C\.aFrame/, 'A-frame link'],
  [/C\.linkPivot/, 'trailing link'], [/C\.arbLink/, 'anti-roll bar link'], [/hoses/, 'brake hose'], [/propEnd\(M, true\)/, 'prop shaft slip yoke'], [/propEnd/, 'prop shaft UJ'],
  [/prop = \{|tube: tube\(0\.03/, 'prop shaft'], [/drum = inBody/, 'handbrake drum'], [/rotor\(M/, 'brake disc'], [/caliper\(M/, 'brake caliper'], [/const k = solid/, 'swivel housing'],
  [/spin\.add\(tire\)/, 'tyre'], [/rimGroup/, 'wheel rim'], [/damper\(M/, 'damper'], [/spare = steelWheel/, 'spare wheel'],
];
const LEAF = [
  ['axles', /SphereGeometry\(0\.092/, 'swivel ball'], ['axles', /^A\(latheZ\(/, 'diff housing'], ['axles', /\bband\(/, 'diff guard'], ['axles', /bar\(\[DX \+ s \* 0\.12, -0\.1|bar\(\[DX \+ s \* 0\.12, 0\.05/, 'diff guard brace'],
  ['axles', /cylZ\(0\.008, 0\.012|cylZ\(0\.0085, 0\.012|hex\(0\.012, 0\.012\)/, 'diff bolt'], ['axles', /bar\(\[DX \+ s \* 0\.1[1-5]|bar\(\[s \* \(?[FH]X|KX - 0\.075|t2 - 0\.113|s \* \([FH]X - 0\.02/, 'axle tube'],
  ['axles', /\.\.\.J\)/, 'radius arm joint'], ['axles', /\brx\b/, 'radius arm axle end'], ['axles', /s \* 0\.42, 0\.05/, 'axle bracket'], ['axles', /\bpx, /, 'panhard axle bracket'],
  ['axles', /-0\.08, -0\.01, -0\.(07|11)/, 'steering damper axle bracket'], ['axles', /DX, 0\.15|DX, 0\.178|0\.166, bz/, 'A-frame ball joint'], ['axles', /\blx\b/, 'trailing link axle bracket'],
  ['axles', /dx \+ ex|dx, -0\.12/, 'damper axle bracket'], ['axles', /s \* 0\.28/, 'axle bracket'], ['axles', /arbLink\[0\]/, 'anti-roll bar end'], ['axles', /pipe\(\[\[-0\.34/, 'anti-roll bar'],
  ['axles', /C\.bumpX/, 'bump stop plate'], ['axles', /sx, 0\.0[4-7]/, 'spring seat'], ['axles', /-0\.2, 0\.055, 0/, 'breather'],
  ['chassis', /extrudeProfile\(RAIL/, 'chassis rail'], ['chassis', /latheY\(\[\[0\.1, 0\]/, 'spring turret'], ['chassis', /fz - 0\.115/, 'damper top mount'], ['chassis', /sx, 0\.99|sx, 1\.01|0\.788/, 'spring turret top'],
  ['chassis', /[FR]\.springTop/, 'spring mount'], ['chassis', /F\.armPivot/, 'radius arm bracket'], ['chassis', /bumpX - 0\.035|0\.024, 0\.034, 0\.03/, 'bump stop'], ['chassis', /F\.panhard/, 'panhard chassis bracket'],
  ['chassis', /F\.dropArm|-0\.425, 0\.72|-0\.39, 0\.74|-0\.40, 0\.77/, 'steering box'], ['chassis', /dx \+ 0\.035|dx - 0\.04/, 'damper top mount'], ['chassis', /R\.linkPivot|ddx/, 'trailing link bracket'],
  ['chassis', /R\.aFrame|ddz/, 'A-frame bracket'], ['chassis', /R\.arbLink|s \* bx/, 'anti-roll bar link mount'], ['chassis', /-0\.295, 0\.70/, 'brake pipe'],
  ['chassis', /v8|1\.10, 1\.16|0\.69, 0\.705|0\.45, 0\.705|0\.73, -1\.55|latheZ\(\[\[0, -0\.85|0\.67, -0\.34|0\.67, z|0\.575, 0\.12|0\.69, 0\.14|RG\.transfer|-0\.07, 0\.445/, 'engine/gearbox'],
  ['chassis', /mats\.exhaust|const E = |, E, |box\(-0\.2|mats\.rubber, -0\.24/, 'exhaust'], ['chassis', /0\.52, 0\.60, 2\.0|0\.39, 0\.65|0\.643, 0\.651/, 'fuel tank'],
  ['chassis', /-RI, RI, 0\.64|-RO, RO, 0\.58|-0\.33, -0\.27|0\.575, -0\.30/, 'crossmember'], ['chassis', /s \* 0\.86/, 'outrigger'], ['chassis', /ARCH_R \+ 0\.606/, 'rear bracket'],
  ['body', /add\(roofP\)/, 'wheel-arch liner'], ['body', /add\(lip\)/, 'wheel-arch lip'], ['body', /add\(wall\)/, 'inner wheel-arch wall'], ['body', /\.\.\.AFh?, \[FRONT|nose, \[SCREEN|\.\.\.AF, \.\.\.AFh/, 'front wing'],
  ['body', /\.\.\.AR,|add\(p\);/, 'rear body side'], ['body', /D\.FLOOR - 0\.012, z0/, 'floor pan'], ['body', /mats\.carpet/, 'floor'], ['body', /flareGeometry|mesh\(geo, mats\.black\)/, 'wheel-arch flare'],
  ['body', /flareBolts/, 'flare bolt'], ['body', /SILL - 0\.004/, 'sill'], ['body', /0\.79, 0\.799/, 'front underpanel'], ['body', /add\(beam\)|add\(deck\)/, 'front bumper'],
  ['body', /AZ \+ 0\.0[23]/, 'A-bar'], ['body', /0\.545, z0/, 'rock slider'],
  ['body', /add\(extrudeProfile\(\[$/, 'front wing'], ['axles', /tube\(0\.0055/, 'brake hose'], ['interior', /0\.255, 0\.96|-0\.665, 0\.215/, 'cabin side trim'],
  ['interior', /0\.62, 0\.89|0\.89, 1\.15|0\.64, 1\.14|0\.62, 0\.88|0\.64, 0\.92/, 'seat box'], ['interior', /1\.055, 1\.115, 0\.8, 2\.0/, 'rear wheel-box top'], ['interior', /FLOOR, 1\.115, 0\.8, 2\.0/, 'rear wheel-box wall'],
  ['interior', /1\.115, 1\.175, 1\.3, 2\.2/, 'rear bench'], ['interior', /0\.99, REAR - 0\.06/, 'rear side trim'],
];
const CONTEXT = [[/buildChassis/, 'chassis'], [/buildInterior/, 'interior'], [/buildExterior/, 'body'], [/defenderAxle/, 'axle']];
function describe(l) {
  const frames = (l.frames || []).map(f => ({ ...f, text: (srcLines(f.file)[f.line - 1] || '').trim() }));
  const prim = frames.find(f => !helperLine(f.text)) || frames[0];
  let name = null, generic = false;
  for (const [re, n] of RULES) if (frames.some(f => re.test(f.text))) { name = n; break; }
  if (!name && prim) {
    const src = srcLines(prim.file), win = [0, 1, 2, 3].map(k => (src[prim.line - 1 - k] || '').trim());
    for (const [file, re, n] of LEAF) if (prim.file.includes(file) && re.test(win[0])) { name = n; break; }
    if (!name) for (const [file, re, n] of LEAF) if (prim.file.includes(file) && win.slice(1).some(t => re.test(t))) { name = n; break; }
  }
  if (!name) { generic = true; for (const [re, n] of CONTEXT) if (frames.some(f => re.test(f.text) || re.test(f.fn))) { name = `${n} ${l.mat} part`; break; } }
  const where = prim ? `${prim.file.replace(/^\/src\/vehicle\/model\//, '')}:${prim.line}` : '?';
  let code = prim ? prim.text : '';
  if (prim && code.length < 30) code = (srcLines(prim.file)[prim.line - 2] || '').trim() + ' / ' + code;
  return { name: name || l.mat + ' part', generic, where, code: code.slice(0, 130), chain: frames.slice(0, 6).map(f => `${f.file.split('/').pop()}:${f.line}`).join(' < ') };
}
const sideTag = l => (/^(F|R)[LR] /.test(l.group) ? l.group.slice(0, 2) : l.side === 'C' ? '' : l.side);
const groupOf = l => l.group.replace(/^(F|R)[LR] /, (m, a) => (a === 'F' ? 'front ' : 'rear '));
function partName(l) {
  const d = describe(l);
  return { ...d, text: `${d.name} (${[sideTag(l), groupOf(l)].filter(Boolean).join(' ')}) [${d.where}]` };
}
function assembly(l) {
  const d = describe(l), g = groupOf(l);
  const name = d.generic ? `${d.name} [${d.where}]` : d.name;
  return { key: `${g}|${name}`, text: `${name} (${g})` };
}
const mm = x => (x * 1000).toFixed(0) + ' mm';
function needs(r, axle) {
  const d = r.desc, ax = axle === 'rear' ? 1 : 0, a = d.axles[ax], out = [];
  if (a.liftNeeded > 0.0005) out.push(`lift ${a.liftNeeded.toFixed(2)}`);
  if (a.travelNeeded > summary.info.travel0[ax] + 0.0005) out.push(`travel ${a.travelNeeded.toFixed(2)}`);
  if (axle === 'front' && Math.abs(d.steerDeg) > summary.info.lock0Deg + 0.05) out.push(`lock ${Math.abs(d.steerDeg).toFixed(0)} deg`);
  if (d.tyre[0] !== summary.info.tyres[0][0] || d.tyre[1] !== summary.info.tyres[0][1]) out.push(`tyre ${d.tyre[0]}x${d.tyre[1]}`);
  return out.join(', ') || 'stock';
}
function shortPose(r, axle) {
  const d = r.desc, a = d.axles[axle === 'rear' ? 1 : 0];
  return `${axle === 'front' ? `steer ${Math.round(d.steerOfStockLock * 100)}%, ` : ''}c ${a.cWheel[0].toFixed(2)}/${a.cWheel[1].toFixed(2)}`;
}
function poseText(r, axle) {
  const d = r.desc, ax = axle === 'front' ? 0 : axle === 'rear' ? 1 : 0, a = d.axles[ax];
  const parts = [];
  if (axle === 'front') parts.push(`steer ${d.steerDeg} deg (${Math.round(d.steerOfStockLock * 100)} % of stock lock; wheels L ${d.wheelSteerDeg[0]} / R ${d.wheelSteerDeg[1]} deg)`);
  parts.push(`${axle} c at springs L/R ${a.cSpring[0]}/${a.cSpring[1]} m, at wheels L/R ${a.cWheel[0]}/${a.cWheel[1]} m, roll ${a.rollDeg} deg`);
  const need = [];
  if (a.liftNeeded > 0.0005) need.push(`lift ${a.liftNeeded.toFixed(3)} m`);
  if (a.travelNeeded > summary.info.travel0[ax] + 0.0005) need.push(`travel ${a.travelNeeded.toFixed(3)} m`);
  if (axle === 'front' && Math.abs(d.steerDeg) > summary.info.lock0Deg + 0.05) need.push(`lock ${Math.abs(d.steerDeg).toFixed(1)} deg${Math.abs(d.steerDeg) > summary.info.lockMaxDeg + 0.05 ? ' (incl. compliance)' : ''}`);
  if (d.tyre[0] !== summary.info.tyres[0][0] || d.tyre[1] !== summary.info.tyres[0][1]) need.push(`tyre ${d.tyre[0]}x${d.tyre[1]}"`);
  parts.push(need.length ? 'needs ' + need.join(', ') : 'stock settings');
  return parts.join('; ');
}
function buildReport(S) {
  const rowsM = new Map();
  for (const f of S.findings) {
    const [x, y] = [assembly(f.a), assembly(f.b)].sort((p, q) => (p.key < q.key ? -1 : 1));
    const k = x.key + ' || ' + y.key;
    if (!rowsM.has(k)) rowsM.set(k, { title: `${x.text}  vs  ${y.text}`, list: [] });
    rowsM.get(k).list.push(f);
  }
  const rows = [...rowsM.values()].map(r => {
    const withStock = r.list.filter(f => f.stock).sort((x, y) => y.stock.depth - x.stock.depth);
    const bestStock = withStock[0], bestAny = r.list.slice().sort((x, y) => y.worst.depth - x.worst.depth)[0];
    const sides = [...new Set(r.list.map(f => [sideTag(f.a), sideTag(f.b)].filter(Boolean).join('/')))].filter(Boolean);
    const subs = [...new Set(r.list.map(f => [describe(f.a).where, describe(f.b).where].join(' / ')))];
    const designed = r.list.every(f => f.designed);
    return { ...r, bestStock, bestAny, sides, subs, designed, stockDepth: bestStock?.stock.depth ?? 0, depth: bestAny.worst.depth };
  });
  const minor = 0.001;
  const A = rows.filter(r => r.stockDepth >= minor).sort((x, y) => y.stockDepth - x.stockDepth);
  const B = rows.filter(r => r.stockDepth < minor && r.depth >= minor).sort((x, y) => y.depth - x.depth);
  const C = rows.filter(r => r.depth < minor);
  const lines = [], shots = [];
  const I = S.info;
  lines.push(`Clash report: ${S.car}, ${S.date}`);
  lines.push(`Sweep: ${S.plan.jobs} poses (steer to ${I.steerMaxDeg} deg incl. ${I.compDeg} deg compliance, stock lock ${I.lock0Deg} deg, tuning lock ${I.lockMaxDeg} deg; lift 0..${I.lift} m; travel ${I.travel[0]}..${I.travel[1]} m; tyres ${I.tyres.map(t => t.join('x')).join(', ')}), then local refinement of each clash.`);
  lines.push(`c = compression from full droop (at the lift the pose needs); "needs" = the least tuning that reaches the pose. Depth = deepest point of one part inside the other. Positions in model metres (x right, y up, z rearward).`);
  lines.push(`Parts touching at rest (${S.rest.length} pairs over 3 mm) are treated as designed joints and reported only if they sink in 5 mm or more further.`);
  let n = 0;
  const emit = (r, stockSec) => {
    n++;
    const f = stockSec ? r.bestStock : r.bestAny, rec = stockSec ? f.stock : f.worst;
    const pa = partName(f.a), pb = partName(f.b);
    lines.push('');
    lines.push(`${String(n).padStart(2)}. ${r.title}${r.sides.length ? '   [' + r.sides.join(', ') + ']' : ''}`);
    lines.push(`    depth ${mm(rec.depth)} at (${rec.at.join(', ')})${f.designed ? `, a joint touching at rest (${mm(f.base)}) that sinks in further` : ''}`);
    lines.push(`    pose: ${poseText(rec, f.axle)}`);
    if (stockSec) {
      const wf = r.bestAny;
      if (wf.worst.depth > rec.depth + 0.002) lines.push(`    with tuning up to ${mm(wf.worst.depth)}: ${poseText(wf.worst, wf.axle)}`);
      if (f.onsetOfLock != null && f.axle === 'front' && f.onsetOfLock > 0) lines.push(`    starts at ${Math.round(f.onsetOfLock * 100)} % of stock lock in that pose${f.minStockSteerOfLock != null ? `; lowest steer of any clashing stock pose in the sweep: ${Math.round(f.minStockSteerOfLock * 100)} %` : ''}`);
    } else if (f.near && Math.abs(f.near.depth - rec.depth) > 1e-4) lines.push(`    closest to stock: ${mm(f.near.depth)}, ${poseText(f.near, f.axle)}`);
    const bs = {};
    for (const g of r.list) for (const [k, d] of Object.entries(g.bySteer || {})) bs[k] = Math.max(bs[k] ?? 0, d);
    const bk = Object.keys(bs).map(Number).sort((x, y) => x - y).filter(k => k >= 0.5);
    const bv = bk.map(k => bs[k.toFixed(3)]);
    if (f.axle === 'front' && bv.some(d => d >= 0.001) && (Math.max(...bv) - Math.min(...bv) > 0.003 || bk[0] > 0.51)) lines.push(`    depth by steer at stock lift/travel/tyre (up to % of stock lock): ${bk.map(k => `${Math.round(k * 100)}%: ${mm(bs[k.toFixed(3)])}`).join(' | ')}`);
    lines.push(`    deepest pair: ${pa.text}  /  ${pb.text}${r.subs.length > 1 ? `   (+${r.subs.length - 1} other sub-part pairs)` : ''}`);
    lines.push(`      ${pa.where}: ${pa.code}`);
    lines.push(`      ${pb.where}: ${pb.code}`);
    const file = path.join(OUT, 'shots', `${String(n).padStart(2, '0')}-${(pa.name + '-vs-' + pb.name).replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.jpg`);
    shots.push({ key: f.key, which: stockSec ? 'stock' : 'worst', stock: stockSec, rank: stockSec ? 0 : n - A.length - 1, file, lines: [`#${n} ${pa.text}  vs  ${pb.text}`, `depth ${mm(rec.depth)}; ${poseText(rec, f.axle)}`, 'red = first part, blue = second part, yellow = deepest point'] });
  };
  const brief = ['', '== Summary (one line per finding; c = wheel compression L/R in m, steer in % of stock lock) =='];
  let m = 0;
  for (const r of A) {
    const f = r.bestStock, w = r.bestAny;
    brief.push(`${String(++m).padStart(3)}. ${r.title}${r.sides.length ? ' [' + r.sides.join(', ') + ']' : ''}: ${mm(f.stock.depth)} at stock (${shortPose(f.stock, f.axle)})${w.worst.depth > f.stock.depth + 0.002 ? `; up to ${mm(w.worst.depth)} with ${needs(w.worst, w.axle)}` : ''}`);
  }
  for (const r of B) {
    const w = r.bestAny, nr = w.near;
    brief.push(`${String(++m).padStart(3)}. ${r.title}${r.sides.length ? ' [' + r.sides.join(', ') + ']' : ''}: up to ${mm(w.worst.depth)} with ${needs(w.worst, w.axle)}${nr && needs(nr, w.axle) !== needs(w.worst, w.axle) ? `; starts with ${needs(nr, w.axle)} (${mm(nr.depth)})` : ''}`);
  }
  lines.push(...brief);
  lines.push('', `== Reachable at stock settings (${A.length}) ==`);
  for (const r of A) emit(r, true);
  lines.push('', `== Only with tuning: more lift, travel, lock or other tyres (${B.length}) ==`);
  for (const r of B) emit(r, false);
  if (C.length) {
    lines.push('', `== Under 1 mm (${C.length}) ==`);
    for (const r of C) lines.push(`    ${r.title}: ${mm(r.depth)}`);
  }
  lines.push('', `== Contacts at rest over 3 mm, taken as designed (top 25 of ${S.rest.length}) ==`);
  for (const c of S.rest.slice(0, 25)) lines.push(`    ${mm(c.depth)}  ${partName(c.a).text} vs ${partName(c.b).text}`);
  return { text: lines.join('\n') + '\n', shots };
}
function compare(prev, cur) {
  const sk = f => [f.a, f.b].map(l => `${describe(l).name}|${l.group}|${l.side}|${l.mat}`).sort().join(' || ');
  const idx = list => { const m = new Map(); for (const f of list) { const k = sk(f), e = m.get(k); if (!e || f.worst.depth > e.worst.depth) m.set(k, f); } return m; };
  const P = idx(prev.findings), N = idx(cur.findings), out = [];
  for (const [k, f] of N) {
    const p = P.get(k);
    if (!p) { if (f.worst.depth >= 0.001) out.push(`  new      ${mm(f.worst.depth)}  ${partName(f.a).text} vs ${partName(f.b).text}`); continue; }
    if (Math.abs(p.worst.depth - f.worst.depth) > 0.002) out.push(`  changed  ${mm(p.worst.depth)} -> ${mm(f.worst.depth)}  ${partName(f.a).text} vs ${partName(f.b).text}`);
  }
  for (const [k, p] of P) if (!N.has(k) && p.worst.depth >= 0.001) out.push(`  gone     ${mm(p.worst.depth)}  ${partName(p.a).text} vs ${partName(p.b).text}`);
  return out.length ? `== Compared with the previous run (${prev.date}) ==\n${out.join('\n')}\n` : `== Same findings as the previous run (${prev.date}) ==\n`;
}

if (opt('report', null)) {
  const file = path.resolve(opt('report')), dir = path.dirname(file);
  summary = JSON.parse(fs.readFileSync(file, 'utf8'));
  const sd = path.join(dir, 'shots'), shots = fs.existsSync(sd) ? fs.readdirSync(sd).filter(f => f.endsWith('.jpg')).map(f => '  ' + path.join(sd, f)) : [];
  const text = buildReport(summary).text + (shots.length ? '\nScreenshots:\n' + shots.join('\n') + '\n' : '');
  fs.writeFileSync(path.join(dir, 'clash-report.txt'), text);
  console.log(text);
  process.exit(0);
}
let base = opt('url', null);
if (!base) {
  base = `http://localhost:${VPORT}`;
  if (!(await up(base + '/tools/clash/page.html', 500))) {
    const vite = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(VPORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore', detached: process.platform !== 'win32' });
    started.push(['vite', vite.pid]);
    if (!(await up(base + '/tools/clash/page.html'))) throw new Error('vite did not start on ' + VPORT);
  }
}
if (!(await up(`http://127.0.0.1:${CPORT}/json/version`, 500))) {
  const exe = chromePath();
  if (!exe) throw new Error('Chrome not found; set CHROME');
  const prof = path.join(os.tmpdir(), 'offroad-chrome-' + CPORT);
  const ch = spawn(exe, ['--headless=new', `--remote-debugging-port=${CPORT}`, `--user-data-dir=${prof}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore', detached: process.platform !== 'win32' });
  started.push(['chrome', ch.pid]);
  if (!(await up(`http://127.0.0.1:${CPORT}/json/version`))) throw new Error('Chrome did not start on ' + CPORT);
}

let ws = null;
async function cleanup() {
  try { if (ws) { await send('Page.navigate', { url: 'about:blank' }); ws.close(); } } catch {}
  if (KEEP) return;
  for (const [, pid] of started.reverse()) killTree(pid);
}
process.on('SIGINT', async () => { await cleanup(); process.exit(130); });

const tgt = await (await fetch(`http://127.0.0.1:${CPORT}/json/new?about:blank`, { method: 'PUT' })).json();
ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
let id = 0;
const pend = new Map(), logs = [];
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  else if (m.method === 'Runtime.exceptionThrown') logs.push('EXC: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push('ERR: ' + m.params.args.map(a => a.value ?? a.description ?? '').join(' '));
});
function send(method, params = {}) { return new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }); }
async function ev(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  const ex = r.result?.exceptionDetails;
  if (ex) throw new Error(ex.exception?.description || ex.text);
  return r.result?.result?.value;
}

const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(0) + ' s';
try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base}/tools/clash/page.html?car=${CAR}&w=${W}&h=${H}` });
  const tl = Date.now();
  while (!(await ev('window.ready === true').catch(() => false))) {
    if (logs.some(l => l.startsWith('EXC'))) throw new Error(logs.join('\n'));
    if (Date.now() - tl > 90000) throw new Error('page did not load\n' + logs.join('\n'));
    await sleep(300);
  }
  const info = await ev('clash.info()');
  console.log(`${CAR}: ${info.meshes} meshes, ${info.comps} parts (${info.moving} moving, ${info.staticCand} fixed parts near them). Stock lock ${info.lock0Deg} deg, tuning lock ${info.lockMaxDeg} deg (+${info.compDeg} deg compliance), lift 0..${info.lift}, travel ${info.travel[0]}..${info.travel[1]}, tyres ${info.tyres.map(t => t.join('/')).join(', ')}`);
  const rest = await ev('clash.rest()');
  console.log(`rest pose: ${rest.pairs} touching part pairs taken as designed (${rest.ms} ms)`);
  const planOpt = QUICK ? { hn: 7, steerFr: [0.5, 0.75, 1], hnTyre: 5, steerFrTyre: [1], random: 120 } : {};
  const plan = await ev(`clash.plan(${JSON.stringify(planOpt)})`);
  console.log(`plan: ${plan.jobs} poses`);
  let st, last = 0;
  do {
    st = await ev('clash.run(25)');
    if (Date.now() - last > 4000 || st.done === st.total) { last = Date.now(); console.log(`  sweep ${st.done}/${st.total}  ${st.findings} clashing pairs  ${secs()}`); }
  } while (st.done < st.total);
  console.log(`  sweep: ${(st.ms / 1000).toFixed(0)} s in the page (overlap tests ${(st.tPair / 1000).toFixed(0)} s, depth ${(st.tDepth / 1000).toFixed(0)} s)`);
  const nr = await ev(`clash.refine(${JSON.stringify({ limit: QUICK ? 40 : 120 })})`);
  last = 0;
  for (let i = 0; i < nr; i++) {
    await ev(`clash.refineStep(${i})`);
    if (Date.now() - last > 4000 || i === nr - 1) { last = Date.now(); console.log(`  refine ${i + 1}/${nr}  ${secs()}`); }
  }
  const findings = await ev('clash.findings()');
  const restList = await ev('clash.restContacts(0.003)');
  summary = { car: CAR, date: new Date().toISOString(), info, plan, sweep: st, findings, rest: restList };
  fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
  for (const f of fs.readdirSync(path.join(OUT, 'shots'))) if (f.endsWith('.jpg')) fs.rmSync(path.join(OUT, 'shots', f));
  const report = buildReport(summary);
  for (const s of report.shots.filter((x, i) => (SHOTS > 0 ? i < SHOTS : x.stock || x.rank < 15))) {
    const url = await ev(`clash.shot(${JSON.stringify(s.key)}, ${JSON.stringify(s.which)}, ${JSON.stringify(s.lines)})`);
    if (!url) continue;
    fs.writeFileSync(s.file, Buffer.from(url.split(',')[1], 'base64'));
    s.done = true;
  }
  const sumFile = path.join(OUT, 'clash-summary.json');
  let diff = '';
  if (fs.existsSync(sumFile)) {
    fs.copyFileSync(sumFile, path.join(OUT, 'clash-summary.prev.json'));
    diff = compare(JSON.parse(fs.readFileSync(sumFile, 'utf8')), summary);
  }
  fs.writeFileSync(sumFile, JSON.stringify(summary, null, 1));
  const text = report.text + (diff ? '\n' + diff : '') + '\nScreenshots:\n' + report.shots.filter(s => s.done).map(s => '  ' + s.file).join('\n') + '\n';
  fs.writeFileSync(path.join(OUT, 'clash-report.txt'), text);
  console.log('\n' + text);
  console.log(`report: ${path.join(OUT, 'clash-report.txt')}\nsummary: ${sumFile}\ntime: ${secs()}`);
} catch (e) {
  console.error(e.message || e);
  if (logs.length) console.error(logs.join('\n'));
  process.exitCode = 1;
} finally {
  await cleanup();
}
