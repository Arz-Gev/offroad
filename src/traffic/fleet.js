import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { PART as M } from './parts.js';

export async function loadFleet(base) {
  const [r] = await Promise.all([fetch(`${base}traffic/fleet.bin`), MeshoptDecoder.ready]);
  if (!r.ok) throw new Error(`traffic: ${r.status}`);
  const buf = new Uint8Array(await r.arrayBuffer()), size = new DataView(buf.buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + size))), from = 4 + size, out = {};
  let t = performance.now();
  for (const [id, list] of Object.entries(head)) {
    out[id] = {};
    for (const [name, verts, count, at, vb, ib] of list) {
      const raw = new Uint8Array(verts * 12), index = new Uint8Array(count * 4), s = new Int16Array(raw.buffer);
      MeshoptDecoder.decodeVertexBuffer(raw, verts, 12, buf.subarray(from + at, from + at + vb));
      MeshoptDecoder.decodeIndexBuffer(index, count, 4, buf.subarray(from + at + vb, from + at + vb + ib));
      const p = new Float32Array(verts * 3), n = new Int8Array(verts * 4), a = new Uint8Array(verts * 4);
      for (let i = 0; i < verts; i++) {
        for (let c = 0; c < 3; c++) { p[i * 3 + c] = s[i * 6 + c] / 4096; n[i * 4 + c] = (raw[i * 12 + 8 + c] << 24) >> 24; }
        a[i * 4] = s[i * 6 + 3]; a[i * 4 + 1] = raw[i * 12 + 11];
      }
      const g = out[id][name] = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 4, true)); g.setAttribute('aTf', new THREE.BufferAttribute(a, 4));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(index.buffer), 1));
    }
    if (performance.now() - t > 6) { await new Promise(ok => setTimeout(ok)); t = performance.now(); }
  }
  for (const id in out) out[id].lamps = lampsOf(out[id].body1);
  return out;
}

function lampsOf(g) {
  const P = g.attributes.position.array, A = g.attributes.aTf.array, mean = (test) => { let x = 0, y = 0, z = 0, n = 0, r = 0; for (let i = 0; i < A.length / 4; i++) { const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2]; if (px > 0 && test(A[i * 4], pz)) { x += px; y += py; z += pz; n++; } } return n ? [x / n, y / n, z / n] : null; };
  const far = g => g && g;
  return { low: far(mean(m => m === M.low)), high: far(mean(m => m === M.high)), tail: far(mean((m, z) => m === M.red && z > 0)), front: far(mean((m, z) => m === M.amber && z < 0)) || far(mean(m => m === M.low)), rear: far(mean((m, z) => m === M.amber && z > 0)) || far(mean((m, z) => m === M.red && z > 0)) };
}
