// Tucks the side of the belly under the broad back muscle: node tools/tuck.mjs [male female]   (after tools/settle.mjs; 20 seconds; the fibres need not be made again, because nothing new comes to light)
// Seen in the kneeling rope crunch: with the back bent deeply the obliques came through the thin lower strip of the latissimus, which looked as if it had a hole.
// Each point of the obliques that comes through the outer face of the latissimus in one of the poses below moves inwards by as much, with its neighbours by less and less. It lies hidden under that muscle, so nothing changes at rest.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel, skin } from '../src/model.js';
import { Skeleton, solve } from '../src/solver.js';
import { pick } from '../src/exercises.js';
import { cross, dot, len, sub, unit } from '../src/math.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  D = JSON.parse(readFileSync(join(root, 'data/exercises.json'), 'utf8')),
  DONE = ' Obliques tucked under the latissimus.',
  POSES = [
    ['kneeling-rope-crunch', 'tall'],
    ['kneeling-rope-crunch', 'heels'],
    ['barbell-jefferson-curl'],
    ['sit-up'],
    ['cat-cow'],
  ].flatMap(([id, v]) => [0.4, 0.6, 0.8, 1].map(t => [id, v, t])),
  UNDER = /^(external|internal)_oblique|^transversus/,
  OVER = /^latissimus/,
  HIGH = 0.02, // what stands further out than this is not under the muscle but beside it, metres
  SPARE = 0.004,
  STEP = 0.005, // at most so far in one round
  ROUNDS = 5,
  WIDE = 0.03; // how far the neighbours go along
/** How far points stand out of the outer face of the muscle above them: for each point the greatest height over a triangle that it lies under. */
export function poke(m, sk, list = POSES, hidden) {
  const own = new Map([...m.structures.map(s => [s.cell, s.id]), ...m.patches.map(p => [p.cell, p.covering])]),
    out = m.parts.map(() => new Map());
  for (const [id, v, t] of list) {
    const still = id === 'rest',
      p = still ? { q: sk.joints.map(() => [0, 0, 0, 1]), root: sk.joints[0].pos } : solve(sk, pick(D, id, v), t),
      W = sk.world(p.q, p.root),
      mid = W.P[sk.index.get('spine_02')];
    m.parts.forEach((part, n) => {
      const pts = skin(m, part, p, W),
        I = new Uint32Array(part.triangles * 3),
        raw = new DataView(part.ibuf.buffer, part.ibuf.byteOffset, part.ibuf.byteLength),
        wide = part.ibuf.byteLength / I.length;
      for (let k = 0; k < I.length; k++) I[k] = wide === 4 ? raw.getUint32(k * 4, true) : raw.getUint16(k * 2, true);
      const T = [],
        G = 0.03,
        grid = new Map(),
        key = x => x.map(c => Math.floor(c / G)).join();
      for (let k = 0; k < I.length; k += 3) {
        const a = pts[I[k]],
          b = pts[I[k + 1]],
          c = pts[I[k + 2]];
        if (!OVER.test(own.get(a.cell) || '')) continue;
        const f = cross(sub(b.p, a.p), sub(c.p, a.p)),
          s = unit(f),
          out = dot(s, a.n) < 0 ? s.map(c => -c) : s;
        if (len(f) < 1e-9 || dot(out, sub(a.p, mid)) < 0) continue; // the inner face
        const q = { a: a.p, b: b.p, c: c.p, n: out, k: [I[k], I[k + 1], I[k + 2]] },
          lo = [0, 1, 2].map(i => Math.floor((Math.min(a.p[i], b.p[i], c.p[i]) - HIGH) / G)),
          hi = [0, 1, 2].map(i => Math.floor((Math.max(a.p[i], b.p[i], c.p[i]) + HIGH) / G));
        for (let x = lo[0]; x <= hi[0]; x++)
          for (let y = lo[1]; y <= hi[1]; y++)
            for (let z = lo[2]; z <= hi[2]; z++)
              (grid.get([x, y, z].join()) || grid.set([x, y, z].join(), []).get([x, y, z].join())).push(q);
      }
      pts.forEach((x, i) => {
        if (!UNDER.test(own.get(x.cell) || '') || (hidden && !hidden[n].has(i))) return;
        for (const q of grid.get(key(x.p)) || []) {
          const h = dot(sub(x.p, q.a), q.n) * (still ? -1 : 1);
          if (h < 0 || h > HIGH || h <= (out[n].get(i)?.h || 0)) continue;
          const e = [
            [q.a, q.b],
            [q.b, q.c],
            [q.c, q.a],
          ].map(([a, b]) => dot(cross(sub(b, a), sub(x.p, a)), q.n));
          if (e.every(k => k >= 0) || e.every(k => k <= 0))
            out[n].set(i, { h, at: `${id} ${t}`, id: own.get(x.cell), over: q.k });
        }
      });
    });
  }
  return out;
}
const load = name => {
  const file = join(root, `assets/body-${name}.bin`),
    b = readFileSync(file),
    m = readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  return { file, b, m, sk: new Skeleton(m) };
};
/** Where a point rests. */
const rest = (b, o, scale) => [0, 2, 4].map(k => b.readInt16LE(o + k) * scale);
if (process.argv[1] === fileURLToPath(import.meta.url))
  for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['male', 'female']) {
    const { file, b } = load(name),
      base = 8 + b.readUInt32LE(4);
    let { m, sk } = load(name);
    if (m.changed?.includes(DONE)) {
      console.log(name, 'was done already');
      continue;
    }
    const own = new Map(m.structures.map(s => [s.cell, s.id])),
      many = r => r.reduce((n, l) => n + [...l.values()].filter(v => v.h > 0.002).length, 0);
    const hidden = poke(m, sk, [['rest']]); // only what lies under the muscle at rest
    let first,
      done = new Set();
    for (let round = 0; round < ROUNDS; round++) {
      const r = poke(m, sk, POSES, hidden);
      first ??= many(r);
      r.forEach((l, n) => {
        const part = m.parts[n],
          start = base + part.v[0],
          push = [...l].map(([i, v]) => {
            const [A, B, C] = v.over.map(k => rest(b, start + k * 20, m.scale)),
              x = rest(b, start + i * 20, m.scale),
              f = unit(cross(sub(B, A), sub(C, A))),
              inwards = dot(f, [x[0], 0, x[2]]) > 0 ? f.map(c => -c) : f;
            return { x, inwards, by: Math.min(STEP, v.h + SPARE) };
          });
        if (!push.length) return;
        for (let i = 0; i < part.vertices; i++) {
          const o = start + i * 20;
          if (!hidden[n].has(i)) continue;
          const x = rest(b, o, m.scale);
          let most = 0,
            to;
          for (const p of push) {
            const u = 1 - len(sub(x, p.x)) / WIDE,
              s = u > 0 ? p.by * u * u * (3 - 2 * u) : 0;
            if (s > most) [most, to] = [s, p.inwards];
          }
          if (most < 1e-4) continue;
          x.forEach((c, k) => b.writeInt16LE(Math.round((c + to[k] * most) / m.scale), o + 2 * k));
          done.add(n + ' ' + i);
        }
      });
      m = readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    }
    const last = many(poke(m, sk, POSES, hidden)),
      h = JSON.parse(b.subarray(8, base));
    h.changed = (h.changed || '') + DONE;
    let text = Buffer.from(JSON.stringify(h));
    text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
    const head = Buffer.alloc(8);
    b.copy(head, 0, 0, 4);
    head.writeUInt32LE(text.length, 4);
    writeFileSync(file, Buffer.concat([head, text, b.subarray(base)]));
    console.log(name, `${done.size} points moved, through the latissimus by more than 2 mm ${first} before, ${last} after`);
  }
