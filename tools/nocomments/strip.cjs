'use strict';
let JS_ONLY = false;
const fs = require('fs');
const acorn = require('internal/deps/acorn/acorn/dist/acorn');
const walk = require('internal/deps/acorn/acorn-walk/dist/walk');

function parse(src, comments) {
  const base = { ecmaVersion: 'latest', allowHashBang: true, allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true };
  const mk = () => comments ? (block, text, start, end) => comments.push({ block, start, end }) : undefined;
  try { return acorn.parse(src, { ...base, sourceType: 'module', onComment: mk() }); }
  catch (e) { if (comments) comments.length = 0; return acorn.parse(src, { ...base, sourceType: 'script', onComment: mk() }); }
}

const isWs = c => c === ' ' || c === '\t';

function removeRanges(T, ranges) {
  const sorted = ranges.slice().sort((a, b) => a.start - b.start);
  const R = [];
  for (const r of sorted) {
    const last = R[R.length - 1];
    if (last && r.start < last.end) { if (r.end > last.end) last.end = r.end; } else R.push({ start: r.start, end: r.end });
  }
  if (!R.length) return T;
  let out = '', pos = 0;
  for (const { start: s, end: e } of R) {
    out += T.slice(pos, s);
    let le = T.indexOf('\n', e); if (le < 0) le = T.length;
    const after = T.slice(e, le);
    const head = out.slice(out.lastIndexOf('\n') + 1);
    if (head.trim() === '' && after.trim() === '') {
      out = out.slice(0, out.length - head.length);
      pos = le < T.length ? le + 1 : le;
      const nextLine = () => { let n = T.indexOf('\n', pos); if (n < 0) n = T.length; return [T.slice(pos, n), n]; };
      const prevBlank = out === '' || out.endsWith('\n\n');
      const prevOpen = /[{(\[]\n$/.test(out);
      if (prevBlank || prevOpen) {
        for (;;) { const [l, n] = nextLine(); if (pos < T.length && l.trim() === '' && n < T.length) pos = n + 1; else break; }
      }
      if (out.endsWith('\n\n')) {
        const [l] = nextLine();
        if (/^\s*[})\]]/.test(l) || pos >= T.length) out = out.slice(0, -1);
      }
    } else if (after.trim() === '') {
      out = out.replace(/[ \t]+$/, '');
      pos = le;
    } else if (head.trim() === '') {
      pos = e + (after.length - after.trimStart().length);
    } else {
      const afterTrim = after.trimStart(), skipWs = after.length - afterTrim.length;
      const a = out[out.length - 1], b = T[e];
      if (/^[)\]},;]/.test(afterTrim)) { out = out.replace(/[ \t]+$/, ''); pos = e + skipWs; }
      else if (isWs(a) && isWs(b)) pos = e + skipWs;
      else if (isWs(a) || isWs(b)) pos = e;
      else { if (!/[(\[{,]/.test(a) && !/[)\]},;:.]/.test(b)) out += ' '; pos = e; }
    }
  }
  out += T.slice(pos);
  out = out.replace(/^\n+/, '');
  if (T.endsWith('\n')) out = out.replace(/[ \t\n]+$/, '') + '\n';
  return out;
}

const GLSL_RE = /\bvoid\s+main\s*\(|\bgl_(FragColor|Position|FragCoord|PointSize|FrontFacing|PointCoord|FragDepth)\b|\buniform\s+\w|\bvarying\s+\w|\battribute\s+\w|#\s*(include|define|ifdef|ifndef|endif|if|else|elif)\b|\b(float|int|bool|vec[234]|ivec[234]|mat[234])\s+\w+\s*[=;(,)]|\b(texture2D|texelFetch|smoothstep)\s*\(/;
const joined = tl => tl.quasis.map(q => q.value.raw).join('\u0001');
const isGLSL = tl => GLSL_RE.test(joined(tl));

function glslRanges(T, tl) {
  const qs = tl.quasis, ranges = [];
  let mode = 0, p = -1;
  for (let qi = 0; qi < qs.length; qi++) {
    const q = qs[qi], end = q.end; let i = q.start;
    while (i < end) {
      if (mode === 0) {
        const a = T.indexOf('//', i), b = T.indexOf('/*', i);
        let n = -1, kind = 0;
        if (a >= 0 && a < end && (b < 0 || b >= end || a < b)) { n = a; kind = 1; }
        else if (b >= 0 && b < end) { n = b; kind = 2; }
        if (n < 0) break;
        if (kind === 1 && n > 0 && T[n - 1] === ':') { i = n + 2; continue; }
        mode = kind; p = n; i = n + 2;
      } else if (mode === 1) {
        const n = T.indexOf('\n', i);
        if (n >= 0 && n < end) { ranges.push({ start: p, end: n, span: p < q.start }); mode = 0; i = n; } else break;
      } else {
        const n = T.indexOf('*/', i);
        if (n >= 0 && n + 2 <= end) { ranges.push({ start: p, end: n + 2, span: p < q.start }); mode = 0; i = n + 2; } else break;
      }
    }
  }
  const lastQ = qs[qs.length - 1];
  if (mode !== 0) ranges.push({ start: p, end: lastQ.end, span: p < lastQ.start, open: true });
  return ranges;
}

const stripIndependent = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const normWs = s => s.split('\n').map(l => l.replace(/\s*([(),;{}\[\]+\-*\/=<>!&|?:.])\s*/g, '$1').replace(/[ \t]+/g, ' ').trim()).filter(l => l !== '').join('\n');

function astJSON(ast, canonTemplates, flags) {
  if (canonTemplates) {
    walk.full(ast, node => {
      if (node.type !== 'TemplateLiteral' || !isGLSL(node)) return;
      const raw = node.quasis.map((q, i) => q.value.raw + (i < node.expressions.length ? `\u0001${i}\u0002` : '')).join('');
      const stripped = stripIndependent(raw);
      const kept = [...stripped.matchAll(/\u0001(\d+)\u0002/g)].map(m => +m[1]);
      if (kept.length !== node.expressions.length && flags) flags.push(raw.slice(0, 80));
      node.canon = normWs(stripped.replace(/\u0001\d+\u0002/g, '\u0001'));
      node.expressions = kept.map(i => node.expressions[i]);
      node.quasis = [];
    });
  }
  return JSON.stringify(ast, (k, v) => {
    if (k === 'start' || k === 'end' || k === 'loc' || k === 'range') return undefined;
    if (typeof v === 'bigint') return v.toString() + 'n';
    if (v instanceof RegExp) return v.toString();
    return v;
  });
}

function stripFile(file, write, show) {
  const buf = fs.readFileSync(file, 'utf8');
  const crlf = buf.includes('\r\n');
  const T = buf.replace(/\r\n/g, '\n');
  const res = { file, before: T.length, js: 0, glsl: 0, spans: [], leftovers: [], nonGlsl: [] };

  const comments = [];
  const ast0 = parse(T, comments);
  const jsRanges = comments.filter(c => !(c.start === 0 && T.startsWith('#!')));
  res.js = jsRanges.length;
  const out1 = removeRanges(T, jsRanges);
  const left1 = []; const ast1 = parse(out1, left1);
  if (left1.filter(c => !(c.start === 0 && out1.startsWith('#!'))).length) throw new Error(file + ': JS comments left after pass 1');
  if (astJSON(ast0) !== astJSON(ast1)) throw new Error(file + ': syntax tree changed in pass 1');

  const gl = [];
  if (!JS_ONLY) walk.full(ast1, node => {
    if (node.type !== 'TemplateLiteral') return;
    for (const q of node.quasis) if (out1.slice(q.start, q.end) !== q.value.raw) throw new Error(file + ': quasi range mismatch');
    const raw = joined(node);
    if (!/\/\/|\/\*/.test(raw)) return;
    if (!isGLSL(node)) { res.nonGlsl.push(raw.replace(/\s+/g, ' ').slice(0, 140)); return; }
    for (const r of glslRanges(out1, node)) { gl.push(r); if (r.span || r.open) res.spans.push(out1.slice(r.start, Math.min(r.end, r.start + 160)).replace(/\n/g, '\\n')); }
  });
  res.glsl = gl.length;
  const out2 = removeRanges(out1, gl);
  const ast2 = parse(out2);
  const fa = [], fb = [];
  const ja = astJSON(parse(out1), true, fa), jb = astJSON(ast2, true, fb);
  if (ja !== jb) {
    let i = 0; while (i < ja.length && ja[i] === jb[i]) i++;
    throw new Error(file + ': shader text changed beyond comments near: ' + JSON.stringify(ja.slice(Math.max(0, i - 120), i + 120)) + ' VS ' + JSON.stringify(jb.slice(Math.max(0, i - 120), i + 120)));
  }
  res.flagged = fa.length;

  walk.full(parse(out2), node => {
    if (node.type === 'Literal' && typeof node.value === 'string' && /\/\/|\/\*/.test(node.value)) res.leftovers.push('str: ' + node.raw.slice(0, 140));
    if (node.type === 'TemplateElement' && /\/\/|\/\*/.test(node.value.raw)) res.leftovers.push('tpl: ' + node.value.raw.replace(/\s+/g, ' ').match(/.{0,50}(\/\/|\/\*).{0,70}/)[0]);
  });
  res.after = out2.length;
  if (show && out2 !== T) res.sample = gl.slice(0, show).map(r => out1.slice(r.start, Math.min(r.end, r.start + 100)).replace(/\n/g, '\\n'));
  if (write && out2 !== T) fs.writeFileSync(file, crlf ? out2.replace(/\n/g, '\r\n') : out2);
  return res;
}

module.exports = { parse, removeRanges, astJSON, walk };
if (require.main !== module) return;
const args = process.argv.slice(2);
const write = args.includes('--write');
JS_ONLY = args.includes('--js-only');
const si = args.indexOf('--show'); const show = si >= 0 ? +args[si + 1] : 0;
const files = args.filter((a, i) => !a.startsWith('--') && !(si >= 0 && i === si + 1));
let tb = 0, ta = 0, tj = 0, tg = 0, failed = 0;
for (const f of files) {
  let r;
  try { r = stripFile(f, write, show); } catch (e) { failed++; console.log('FAIL ' + e.message.slice(0, 900)); continue; }
  tb += r.before; ta += r.after; tj += r.js; tg += r.glsl;
  console.log(`${r.file}  ${r.before} -> ${r.after}  js ${r.js}  glsl ${r.glsl}${r.flagged ? '  SPANNED ' + r.flagged : ''}`);
  for (const s of r.spans) console.log('   span: ' + s);
  for (const s of r.nonGlsl) console.log('   not-glsl template kept: ' + s);
  for (const s of r.leftovers) console.log('   left: ' + s);
  if (r.sample) for (const s of r.sample) console.log('   glsl: ' + s);
}
console.log(`TOTAL ${files.length} files  ${tb} -> ${ta} chars (${Math.round((ta - tb) * 100 / tb)}%)  js comments ${tj}  glsl comments ${tg}  failed ${failed}${write ? '  WRITTEN' : '  (dry run)'}`);
process.exitCode = failed ? 1 : 0;
