import { NO_SHADOW_MAP } from './cascadeShadow.js';

const OFTEN = { sunShadowMap: 1, envMap: 1, tSkyline: 1, tGI: 1, giMap: 1, dfgLUT: 1, tCloudNoise: 1, tFx: 1, tSkP: 1, tSkD: 1, tSkR: 1, tSkW: 1, tCab: 1, tTk: 1, tSoil: 1, spotShadowMap: 2, spotLightMap: 2 };
const SAMPLERS = new Set([0x8b5e, 0x8b5f, 0x8b60, 0x8b62, 0x8d66, 0x8dc1, 0x8dc4, 0x8dc5, 0x8dca, 0x8dcb, 0x8dcc, 0x8dcf, 0x8dd2, 0x8dd3, 0x8dd4, 0x8dd7]);
const WIDTH = { 0x1406: 1, 0x8b50: 2, 0x8b51: 3, 0x8b52: 4, 0x8b5c: 16 };

const leaves = (seq, out = []) => { for (const u of seq) if (u.seq) leaves(u.seq, out); else out.push(u); return out; };

function steady(u) {
  const k = WIDTH[u.type], sent = new Float32Array(u.size * k), next = new Float32Array(u.size * k), set = u.setValue;
  let first = true, source = null, rev = -1;
  u.setValue = (gl, v) => {
    if (v === source && v.rev === rev) return;
    if (v.rev !== undefined) { source = v; rev = v.rev; }
    let from = v;
    if (typeof v[0] !== 'number') { from = next; for (let i = 0, n = Math.min(u.size, v.length); i < n; i++) v[i].toArray(next, i * k); }
    let same = !first;
    for (let i = 0, n = Math.min(sent.length, from.length); i < n; i++) { const was = sent[i]; sent[i] = from[i]; if (sent[i] !== was) same = false; }
    if (same) return;
    first = false;
    set.call(u, gl, sent);
  };
}

const SHADOW = 0x8b62, filled = v => (Array.isArray(v) ? (v.every(Boolean) ? v : v.map(t => t || NO_SHADOW_MAP)) : v || NO_SHADOW_MAP);
let at = 0, real = null, stand = null;
function pin(u, unit) {
  const set = u.setValue, shadow = u.type === SHADOW;
  u.setValue = (gl, v, textures) => {
    if (textures !== real) { real = textures; stand = Object.create(textures, { allocateTextureUnit: { value: () => at++ } }); }
    at = unit;
    set.call(u, gl, shadow ? filled(v) : v, stand);
  };
}

let pass = 0;
function upload(gl, seq, values, textures) {
  const lit = seq.lit ??= seq.some(u => u.id === 'ambientLightColor');
  for (let i = 0, n = seq.length; i < n; i++) {
    const u = seq[i], v = values[u.id];
    if (lit && u.at === pass && u.from === v || v.needsUpdate === false) continue;
    u.setValue(gl, v.value, textures);
    if (!u.sampler) { u.at = pass; u.from = v; }
  }
}

export const stamped = list => { list.rev = 0; return list; };

export function leanUniforms(renderer) {
  const gl = renderer.getContext(), total = gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS), home = new Map(), load = new Int32Array(total);
  let low = total;
  for (const [name, n] of Object.entries(OFTEN)) { low -= n; home.set(name, low); }
  if (low < 8) return;

  const seat = samplers => {
    const taken = new Uint8Array(total), seats = [], open = (i, n) => { for (let k = i; k < i + n; k++) if (k >= total || taken[k]) return false; return true; };
    const known = samplers.filter(u => home.has(u.id)), fresh = samplers.filter(u => !home.has(u.id));
    for (const u of [...known, ...fresh]) {
      const n = u.size || 1;
      let best = home.get(u.id) ?? -1;
      if (best < 0 || !open(best, n)) {
        best = -1;
        for (let i = 0; i + n <= low; i++) if (open(i, n) && (best < 0 || load[i] < load[best])) best = i;
        for (let i = low; best < 0 && i + n <= total; i++) if (open(i, n)) best = i;
        if (best < 0) return null;
        if (!home.has(u.id)) home.set(u.id, best);
        load[best]++;
      }
      for (let k = best; k < best + n; k++) taken[k] = 1;
      seats.push([u, best]);
    }
    return seats;
  };

  const tune = U => {
    const all = leaves(U.seq), seats = seat(all.filter(u => SAMPLERS.has(u.type)));
    if (seats) for (const [u, unit] of seats) pin(u, unit);
    for (const u of all) if (u.size > 1 && WIDTH[u.type]) steady(u);
    for (const u of U.seq) { u.at = -1; u.from = null; u.sampler = leaves([u]).some(q => SAMPLERS.has(q.type)); }
    U.constructor.upload = upload;
    return U;
  };

  const render = renderer.render;
  renderer.render = function (scene, camera) { pass++; render.call(this, scene, camera); pass++; };

  const list = renderer.info.programs;
  list.push = function (p) {
    const get = p.getUniforms;
    let U = null;
    p.getUniforms = () => U || (U = tune(get.call(p)));
    return Array.prototype.push.call(this, p);
  };
}
