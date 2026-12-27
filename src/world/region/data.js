export const INNER = { n: 1153, cell: 8, half: 4608, step: 0.1 }, OUTER = { n: 769, cell: 32, half: 12288, step: 0.25 }, COVER = { n: 577, cell: 16, half: 4608 };

const inflate = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());

function unpack(b, at, { n, step }) {
  const q = new Int32Array(n * n), h = new Float32Array(n * n), m = n * n;
  for (let i = 0, k = 0; i < n; i++) for (let j = 0; j < n; j++, k++) {
    const z = b[at + k] | b[at + m + k] << 8, near = i && j ? q[k - 1] + q[k - n] - q[k - n - 1] : i ? q[k - n] : j ? q[k - 1] : 0;
    q[k] = (z & 1 ? -(z + 1) / 2 : z / 2) + near;
    h[k] = q[k] * step;
  }
  return h;
}

export async function fetchRegion(base) {
  const get = async (f, as) => {
    const r = await fetch(`${base}region/${f}`);
    if (!r.ok) throw new Error(`region/${f} ${r.status}`);
    return r[as]();
  };
  const [land, cover, roads, water, places] = await Promise.all([get('land.bin', 'arrayBuffer'), get('cover.bin', 'arrayBuffer'), get('roads.json', 'json'), get('water.json', 'json'), get('places.json', 'json')]);
  return { land, cover, roads, water, places };
}

export async function readLand(land) {
  const b = await inflate(land);
  return { inner: unpack(b, 0, INNER), outer: unpack(b, INNER.n * INNER.n * 2, OUTER) };
}

export async function openRegion({ land, cover, roads, water, places }) {
  const [h, c] = await Promise.all([readLand(land), inflate(cover)]), k = COVER.n * COVER.n;
  return {
    ...h,
    forest: c.subarray(0, k), kind: c.subarray(k, 2 * k), use: c.subarray(2 * k, 3 * k), lake: c.subarray(3 * k, 4 * k),
    roads, water, places,
  };
}
