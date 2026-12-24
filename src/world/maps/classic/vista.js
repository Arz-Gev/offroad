import { FAR_SIZE, FAR_CELL, FAR_N } from '../../terrain.js';

export const VISTA = { n: FAR_N + 1, cell: FAR_CELL, half: FAR_SIZE / 2, step: 0.2 };

const guess = (q, k, n, i, j) => i && j ? q[k - 1] + q[k - n] - q[k - n - 1] : i ? q[k - n] : j ? q[k - 1] : 0;

export function packVista(h) {
  const { n, step } = VISTA, q = new Int32Array(n * n), out = new Uint8Array(n * n * 2);
  for (let k = 0; k < q.length; k++) q[k] = Math.round(h[k] / step);
  for (let i = 0, k = 0; i < n; i++) for (let j = 0; j < n; j++, k++) {
    const d = q[k] - guess(q, k, n, i, j), z = d < 0 ? -2 * d - 1 : 2 * d;
    out[k] = z & 255; out[n * n + k] = z >> 8;
  }
  return out;
}

export function unpackVista(b) {
  const { n, step } = VISTA, q = new Int32Array(n * n), h = new Float32Array(n * n);
  for (let i = 0, k = 0; i < n; i++) for (let j = 0; j < n; j++, k++) {
    const z = b[k] | b[n * n + k] << 8;
    q[k] = (z & 1 ? -(z + 1) / 2 : z / 2) + guess(q, k, n, i, j);
    h[k] = q[k] * step;
  }
  return h;
}

export async function loadVista(base) {
  try {
    const r = await fetch(`${base}ground/vista.bin`);
    if (!r.ok) throw new Error(r.status);
    const b = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    if (b.length !== VISTA.n * VISTA.n * 2) throw new Error('size ' + b.length);
    return unpackVista(b);
  } catch (e) { console.warn('far mountains unavailable, using the plain ones', e); return null; }
}
