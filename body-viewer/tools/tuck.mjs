// Keeps the side of the belly under the broad back muscle: node tools/tuck.mjs [male female]   (last, after tools/settle.mjs; 10 seconds; npm run fibres afterwards, it says which points can be seen)
// Seen in the kneeling rope crunch. With the back bent deeply the obliques, and the inner face of the latissimus itself, came through the thin lower strip of the latissimus, which looked as if it had holes.
// The layers followed the joints of the spine at different rates. Now everything that lies under that strip follows what the outer face right above it follows, so all layers bend as one and keep their order. No point moves at rest, and the outer face stays as it is in every pose.
// The lowest ribs stood out of the obliques by up to 6 mm along the edge of the latissimus, as white flecks. They are bent inwards there by as much, hardly to be seen in Skeleton.
// A first repair pushed the points inwards instead. That left small holes, and threw a corner of a woman's oblique out of the body.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel, skin } from '../src/model.js';
import { Skeleton, solve } from '../src/solver.js';
import { pick } from '../src/exercises.js';
import { clamp, cross, dot, len, sub } from '../src/math.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  DONE = ' Side of the belly bends with the latissimus.',
  UNDER = /^(external_oblique|internal_oblique|transversus_abdominis)_/,
  OVER = /^latissimus_dorsi_/,
  HIGH = [0.08, 0.13], // up to here above the lower end of the latissimus, and gone here, metres: further up it follows the arm, which the belly must not
  BESIDE = 0.04, // as far beside its edge the obliques still follow a little
  DEEP = [0.025, 0.045], // the same for what lies far under it
  SPARE = 0.007, // the ribs lie at least so far under the belly
  WIDE = 0.03, // how far their neighbours go along
  HIP = [0.4, 0.9]; // the belly stays on the hip bone where it is fixed to it: from this share of the pelvis on less, and not at all
const ease = x => {
  x = clamp(x, 0, 1);
  return x * x * (3 - 2 * x);
};
/** Nearest point of a triangle, as shares of its corners. */
function nearest(x, [a, b, c]) {
  const ab = sub(b, a),
    ac = sub(c, a),
    ax = sub(x, a),
    d1 = dot(ab, ax),
    d2 = dot(ac, ax);
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bx = sub(x, b),
    d3 = dot(ab, bx),
    d4 = dot(ac, bx);
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return [1 - d1 / (d1 - d3), d1 / (d1 - d3), 0];
  const cx = sub(x, c),
    d5 = dot(ab, cx),
    d6 = dot(ac, cx);
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return [1 - d2 / (d2 - d6), 0, d2 / (d2 - d6)];
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return [0, 1 - w, w];
  }
  const s = va + vb + vc;
  return [va / s, vb / s, vc / s];
}
const reader = m => {
  const own = new Map([...m.structures.map(s => [s.cell, s.id]), ...m.patches.map(p => [p.cell, p.covering])]);
  return part => {
    const v = new DataView(part.vbuf.buffer, part.vbuf.byteOffset, part.vbuf.byteLength);
    return {
      v,
      id: i => own.get(v.getUint16(i * 20 + 6, true)) || '',
      at: i => [0, 2, 4].map(k => v.getInt16(i * 20 + k, true) * m.scale),
      shares: i => [0, 1, 2, 3].map(k => [v.getUint8(i * 20 + 12 + k), v.getUint8(i * 20 + 16 + k) / 255]).filter(s => s[1]),
      facing(i) {
        let [a, b] = [v.getInt8(i * 20 + 8) / 127, v.getInt8(i * 20 + 9) / 127];
        const c = 1 - Math.abs(a) - Math.abs(b);
        if (c < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)];
        return [a, b, c];
      },
    };
  };
};
/** The outer face of a muscle at rest, one list for each side: { x: its corners, i: their numbers, n: which way it faces }. */
function outer(m, part, of = OVER) {
  const g = reader(m)(part),
    spine = m.joints.find(j => j.name === 'spine_02').pos,
    out = { r: [], l: [] };
  for (let k = 0; k < part.ibuf.length; k += 3) {
    const i = [...part.ibuf.subarray(k, k + 3)];
    if (!of.test(g.id(i[0]))) continue;
    const x = i.map(g.at),
      n = cross(sub(x[1], x[0]), sub(x[2], x[0])),
      l = len(n),
      way = i.reduce((s, j) => s + dot(g.facing(j), n), 0) < 0 ? -1 : 1;
    if (l < 1e-10) continue;
    const f = n.map(c => (c * way) / l);
    if (f[0] * (x[0][0] - spine[0]) + f[2] * (x[0][2] - spine[2]) > 0) out[g.id(i[0]).slice(-1)].push({ x, i, n: f });
  }
  return out;
}
/** Where a point lies to the outer face: on which triangle, how far under it and how far beside it. */
function place(x, faces) {
  let best = { d: 9 };
  for (const f of faces) {
    const s = nearest(x, f.x),
      p = [0, 1, 2].map(k => s[0] * f.x[0][k] + s[1] * f.x[1][k] + s[2] * f.x[2][k]),
      e = sub(p, x),
      d = len(e);
    if (d < best.d) {
      const deep = dot(e, f.n);
      best = { d, f, s, deep, beside: Math.sqrt(Math.max(0, d * d - deep * deep)) };
    }
  }
  return best;
}
const known = new WeakMap();
/** Every point under the lower strip: n part, i number in it, id, k how much it follows the outer face, p its place. */
function covered(m) {
  if (known.has(m)) return known.get(m);
  const read = reader(m),
    full = m.parts.find(p => p.lod === 'full' && p.layer === 'muscles'),
    faces = outer(m, full),
    hip = m.joints.findIndex(j => j.name === 'pelvis'),
    foot = Math.min(...faces.r.flatMap(f => f.x.map(x => x[1]))),
    out = [];
  m.parts.forEach((part, n) => {
    const g = read(part),
      mine = part === full ? new Set([...faces.r, ...faces.l].flatMap(f => f.i)) : new Set();
    for (let i = 0; i < part.vertices; i++) {
      const id = g.id(i),
        x = g.at(i),
        over = OVER.test(id);
      if ((!over && !UNDER.test(id)) || mine.has(i) || x[1] > foot + HIGH[1] + 0.02) continue;
      const p = place(x, faces[id.slice(-1)]),
        k =
          (1 - ease((x[1] - foot - HIGH[0]) / (HIGH[1] - HIGH[0]))) *
          (over
            ? 1
            : (1 - ease(((g.shares(i).find(s => s[0] === hip)?.[1] || 0) - HIP[0]) / (HIP[1] - HIP[0]))) *
              (1 - ease(p.beside / BESIDE)) *
              (1 - ease((Math.abs(p.deep) - DEEP[0]) / (DEEP[1] - DEEP[0]))));
      if (k > 0.004) out.push({ n, i, id, k, p });
    }
  });
  known.set(m, { full, out });
  return { full, out };
}
/** How far points of the lower ribs stand out of the obliques beside the latissimus at rest: n part, i number, x, out in metres, way outwards. */
export function ribs(m) {
  const read = reader(m),
    full = m.parts.find(p => p.lod === 'full' && p.layer === 'muscles'),
    lat = outer(m, full),
    belly = outer(m, full, /^external_oblique_/),
    foot = Math.min(...lat.r.flatMap(f => f.x.map(x => x[1])));
  return m.parts.flatMap((part, n) => {
    const g = read(part),
      out = [];
    for (let i = 0; i < part.vertices; i++) {
      const id = g.id(i);
      if (!/^ribs_/.test(id)) continue;
      const x = g.at(i);
      if (x[1] > foot + 0.2) continue;
      const p = place(x, belly[id.slice(-1)]);
      out.push({
        n,
        i,
        x,
        side: id.slice(-1),
        out: p.beside < 0.004 && p.d < 0.02 && place(x, lat[id.slice(-1)]).beside < BESIDE ? -p.deep : -1,
        way: p.f.n,
      });
    }
    return out;
  });
}
/** How far points that lie under the strip at rest stand out of it in a pose, metres: the list of those over 1 mm. */
export function through(m, sk, D, [id, v, t]) {
  const { full, out } = covered(m),
    pose = solve(sk, pick(D, id, v), t),
    W = sk.world(pose.q, pose.root),
    P = m.parts.map(p => (out.some(o => m.parts[o.n] === p) ? skin(m, p, pose, W) : null)),
    top = P[m.parts.indexOf(full)];
  return out
    .filter(o => o.k > 0.9 && o.p.deep > 0.0005 && o.p.beside < 0.001)
    .map(o => {
      const [a, b, c] = o.p.f.i.map(i => top[i].p),
        n = cross(sub(b, a), sub(c, a)),
        r = cross(sub(o.p.f.x[1], o.p.f.x[0]), sub(o.p.f.x[2], o.p.f.x[0])),
        h = (dot(sub(P[o.n][o.i].p, a), n) / (len(n) || 1)) * (dot(r, o.p.f.n) < 0 ? -1 : 1);
      return { id: o.id, i: o.i, h };
    })
    .filter(o => o.h > 0.001);
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['male', 'female']) {
    const file = join(root, `assets/body-${name}.bin`),
      b = readFileSync(file),
      m = readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)),
      base = 8 + b.readUInt32LE(4);
    if (m.changed?.includes(DONE)) {
      console.log(name, 'was done already');
      continue;
    }
    const { full, out } = covered(m),
      read = reader(m),
      top = read(full);
    for (const { n, i, k, p } of out) {
      const w = new Map(),
        add = (j, s) => s > 1e-4 && w.set(j, (w.get(j) || 0) + s);
      for (const [j, s] of read(m.parts[n]).shares(i)) add(j, s * (1 - k));
      p.f.i.forEach((c, q) => {
        for (const [j, s] of top.shares(c)) add(j, s * k * p.s[q]);
      });
      const l = [...w].sort((x, y) => y[1] - x[1]).slice(0, 4),
        sum = l.reduce((s, x) => s + x[1], 0),
        o = base + m.parts[n].v[0] + i * 20,
        bytes = l.map(x => Math.round((x[1] / sum) * 255));
      bytes[0] += 255 - bytes.reduce((s, x) => s + x, 0);
      for (let q = 0; q < 4; q++) {
        b.writeUInt8((l[q] || l[0])[0], o + 12 + q);
        b.writeUInt8(bytes[q] || 0, o + 16 + q);
      }
    }
    let flecks;
    for (let round = 0; round < 4; round++) {
      const all = ribs(readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))),
        push = all.filter(r => r.out > -SPARE);
      flecks ??= all.filter(r => r.out > 0).length;
      for (const r of all) {
        let most = 0,
          way;
        for (const p of push) {
          const s = p.side === r.side ? (p.out + SPARE) * ease(1 - len(sub(r.x, p.x)) / WIDE) : 0;
          if (s > most) [most, way] = [s, p.way];
        }
        const o = base + m.parts[r.n].v[0] + r.i * 20;
        if (most > 1e-4) r.x.forEach((c, k) => b.writeInt16LE(Math.round((c - way[k] * most) / m.scale), o + 2 * k));
      }
    }
    const h = JSON.parse(b.subarray(8, base));
    h.changed = (h.changed || '') + DONE;
    let text = Buffer.from(JSON.stringify(h));
    text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
    const head = Buffer.alloc(8);
    b.copy(head, 0, 0, 4);
    head.writeUInt32LE(text.length, 4);
    writeFileSync(file, Buffer.concat([head, text, b.subarray(base)]));
    console.log(
      name,
      `${out.length} points bend with the outer face of the latissimus, ${flecks} points of the ribs stood out of the belly`,
    );
  }
