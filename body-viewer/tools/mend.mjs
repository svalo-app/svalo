// Closes holes in muscles, the same ones left and right: node tools/mend.mjs   (after tools/pack-model.mjs, before npm run fibres; doing it twice changes nothing)
// Abs: in the source model the rib cartilage passes through the muscle beside the breastbone. The viewer leaves the cartilage out of Muscles, so one could see right through the body.
// Rhomboids: a small tunnel near the lower edge, and a notch in that edge. Both could be seen through the trapezius as soon as the blade moved.
// Triangles inside each hole, which nobody can see afterwards, are moved to its mouths; the notch is filled by moving its points outwards. The number of points and triangles stays the same.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel } from '../src/model.js';
const ABS = [
    [
      [432, 414, 447],
      [517, 447, 432],
    ],
    [
      [480, 447, 414],
      [517, 580, 447],
    ],
    [
      [414, 432, 517],
      [580, 550, 447],
    ],
  ],
  TUNNEL = [
    [
      [13617, 13599, 13614],
      [13614, 13617, 13632],
    ],
    [
      [13599, 13617, 13623],
      [13623, 13599, 13629],
    ],
  ],
  NOTCH = { from: 13828, to: 13833, points: { 13796: 0.42, 13805: 0.42, 13806: 0.8, 13813: 0.8 } }, // on the left side: its two corners, and how far along the line between them each point goes
  DONE = ' Holes in the rhomboids closed.',
  root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  same = (a, b) => a.every(x => b.includes(x));
for (const name of ['male', 'female']) {
  const file = join(root, `assets/body-${name}.bin`),
    b = readFileSync(file),
    whole = b.buffer.slice(b.byteOffset, b.byteOffset + b.length),
    m = readModel(whole),
    k = m.parts.findIndex(p => p.lod === 'full' && p.layer === 'muscles'),
    p = m.parts[k],
    v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength),
    at = i => [0, 2, 4].map(a => v.getInt16(i * 20 + a, true)),
    id = i => m.structures.find(s => s.cell === v.getUint16(i * 20 + 6, true))?.id;
  if (!ABS.flat(2).every(i => id(i) === 'rectus_abdominis_r') || !TUNNEL.flat(2).every(i => id(i) === 'rhomboids_r')) {
    console.log(name, 'is another model, nothing done');
    continue;
  }
  /** The point on the other side of the body. */
  const twin = i => {
    const [x, y, z] = at(i),
      other = id(i).replace(/_[lr]$/, e => (e === '_l' ? '_r' : '_l'));
    let best = -1,
      far = 9;
    for (let j = 0; j < p.vertices; j++) {
      const q = at(j),
        d = Math.hypot(q[0] + x, q[1] - y, q[2] - z);
      if (d < far && id(j) === other) {
        far = d;
        best = j;
      }
    }
    if (best < 0) throw new Error(`no point opposite ${i}`);
    return best;
  };
  const points = 8 + b.readUInt32LE(4) + p.v[0],
    start = 8 + b.readUInt32LE(4) + p.i[0],
    pairs = [...ABS, ...TUNNEL];
  let done = 0,
    moved = 0;
  for (const [from, to] of [...pairs, ...pairs.map(([f, t]) => [f.map(twin), t.map(twin).reverse()])])
    for (let t = 0; t < p.ibuf.length; t += 3)
      if (same(from, [...p.ibuf.slice(t, t + 3)])) {
        to.forEach((i, c) =>
          p.vertices > 65535 ? b.writeUInt32LE(i, start + 4 * (t + c)) : b.writeUInt16LE(i, start + 2 * (t + c)),
        );
        done++;
      }
  if (!m.changed?.includes(DONE)) {
    const sides = [i => i, twin],
      places = sides.map(f => {
        const [A, B] = [NOTCH.from, NOTCH.to].map(f),
          a = at(A),
          z = at(B);
        return Object.entries(NOTCH.points).map(([i, t]) => {
          const n = f(+i),
            face = f(t < 0.5 ? 13796 : 13806), // of the two faces the one that lies on the ribs; the other keeps its distance from it
            out = [(t < 0.5 ? 0.002 : 0.006) * Math.sign(a[0]), 0, -0.003],
            w = new Map();
          for (const [o, share] of [
            [A, 1 - t],
            [B, t],
          ])
            for (let k = 0; k < 4; k++) {
              const j = v.getUint8(o * 20 + 12 + k);
              w.set(j, (w.get(j) || 0) + v.getUint8(o * 20 + 16 + k) * share);
            }
          const l = [...w].sort((x, y) => y[1] - x[1]).slice(0, 4),
            sum = l.reduce((x, y) => x + y[1], 0),
            r = l.map(x => Math.round((x[1] / sum) * 255));
          r[0] += 255 - r.reduce((x, y) => x + y, 0);
          return [n, a.map((c, k) => c + (z[k] - c) * t + out[k] / m.scale + at(n)[k] - at(face)[k]), l, r];
        });
      });
    for (const [i, q, l, r] of places.flat()) {
      const o = points + i * 20;
      q.forEach((c, k) => b.writeInt16LE(Math.round(c), o + 2 * k));
      for (let k = 0; k < 4; k++) {
        b[o + 12 + k] = (l[k] || l[0])[0];
        b[o + 16 + k] = r[k] || 0;
      }
      moved++;
    }
  }
  const base = 8 + b.readUInt32LE(4),
    h = JSON.parse(b.subarray(8, base));
  if (moved) h.changed = (h.changed || '') + DONE;
  let text = Buffer.from(JSON.stringify(h));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
  const head = Buffer.alloc(8);
  b.copy(head, 0, 0, 4);
  head.writeUInt32LE(text.length, 4);
  writeFileSync(file, Buffer.concat([head, text, b.subarray(base)]));
  console.log(name, `${done} triangles and ${moved} points moved`);
}
