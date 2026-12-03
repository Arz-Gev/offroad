'use strict';
const fs = require('fs');
const BS = String.fromCharCode(92);
const { parse, removeRanges, astJSON } = require('./strip.cjs');

function cssRanges(T, from = 0, to = T.length) {
  const R = []; let i = from, q = null;
  while (i < to) {
    const c = T[i];
    if (q) { if (c === BS) i += 2; else { if (c === q) q = null; i++; } continue; }
    if (c === '"' || c === "'") { q = c; i++; continue; }
    if (c === '/' && T[i + 1] === '*') { const e = T.indexOf('*/', i + 2); const end = e < 0 || e + 2 > to ? to : e + 2; R.push({ start: i, end }); i = end; continue; }
    i++;
  }
  return R;
}
const cssNorm = s => { let o = '', i = 0; for (const r of cssRanges(s)) { o += s.slice(i, r.start) + ' '; i = r.end; } o += s.slice(i); return o.replace(/\s+/g, ' ').replace(/\s*([{}:;,>~+()])\s*/g, '$1').trim(); };

function jsRanges(T, from, to) {
  const src = T.slice(from, to), comments = [];
  parse(src, comments);
  return comments.map(c => ({ start: from + c.start, end: from + c.end }));
}

function htmlRanges(T) {
  const R = [], blocks = [];
  const re = /<(script|style)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi; let m;
  while ((m = re.exec(T))) {
    const from = m.index + m[0].indexOf('>') + 1, to = from + m[3].length;
    blocks.push({ tag: m[1].toLowerCase(), attrs: m[2], from, to });
  }
  let i = 0;
  const inBlock = p => blocks.some(b => p >= b.from && p < b.to);
  for (;;) { const s = T.indexOf('<!--', i); if (s < 0) break; const e = T.indexOf('-->', s + 4); if (e < 0) break; if (!inBlock(s)) R.push({ start: s, end: e + 3 }); i = e + 3; }
  for (const b of blocks) {
    if (b.tag === 'style') R.push(...cssRanges(T, b.from, b.to));
    else if (!/type\s*=\s*["']?(importmap|application\/json|application\/ld\+json)/i.test(b.attrs) && T.slice(b.from, b.to).trim()) R.push(...jsRanges(T, b.from, b.to));
  }
  return { R, blocks };
}

const args = process.argv.slice(2), write = args.includes('--write');
for (const f of args.filter(a => !a.startsWith('--'))) {
  const buf = fs.readFileSync(f, 'utf8'), crlf = buf.includes('\r\n'), T = buf.replace(/\r\n/g, '\n');
  let out, n;
  if (f.endsWith('.css')) {
    const R = cssRanges(T); n = R.length; out = removeRanges(T, R);
    if (cssNorm(T) !== cssNorm(out)) throw new Error(f + ': css changed beyond comments');
    if (cssRanges(out).length) throw new Error(f + ': css comments left');
  } else {
    const { R, blocks } = htmlRanges(T); n = R.length; out = removeRanges(T, R);
    const after = htmlRanges(out);
    if (after.R.length) throw new Error(f + ': comments left');
    if (after.blocks.length !== blocks.length) throw new Error(f + ': blocks changed');
    blocks.forEach((b, i) => {
      const a = T.slice(b.from, b.to), c = out.slice(after.blocks[i].from, after.blocks[i].to);
      if (b.tag === 'style') { if (cssNorm(a) !== cssNorm(c)) throw new Error(f + ': style changed'); }
      else if (a.trim() && !/importmap|json/i.test(b.attrs)) { if (astJSON(parse(a)) !== astJSON(parse(c))) throw new Error(f + ': script changed'); }
      else if (a !== c) throw new Error(f + ': data block changed');
    });
    const strip = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ');
    const outside = (s, bl) => { let o = '', i = 0; for (const b of bl) { o += s.slice(i, b.from) + '\u0001'; i = b.to; } return strip(o + s.slice(i)).replace(/\s*\u0001\s*/g, '\u0001').replace(/>\s+</g, '><').trim(); };
    if (outside(T, blocks) !== outside(out, after.blocks)) throw new Error(f + ': markup changed beyond comments');
  }
  console.log(`${f}  ${T.length} -> ${out.length}  comments ${n}`);
  if (write && out !== T) fs.writeFileSync(f, crlf ? out.replace(/\n/g, '\r\n') : out);
}
