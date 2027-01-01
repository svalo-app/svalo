// Prepares the body for fast drawing: node tools/surface.mjs   (5 to 10 minutes; run it after tools/fibres.mjs, after another body, and after new exercises)
// Which triangles can be seen at all? Every exercise is posed and looked at from all sides; what never shows is left out of the Muscles look.
// Rewrites assets/fibres-<body>.bin as "GYMF", uint32 header length, JSON header, then: fibre directions (4 bytes a point), visible triangles (a bit each, for every part). src/model.js reads it. tools/strands.mjs then adds the places along the fibres.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { readModel } from '../src/model.js';
import { Skeleton, solve } from '../src/solver.js';
import { pick, all } from '../src/exercises.js';
import { frame, frames, round } from '../src/timing.js';
import { unit, cross, dot, sub, add, mul } from '../src/math.js';
import { KIND, BONE, sunk, joints, blend } from '../src/model.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  json = f => JSON.parse(readFileSync(join(root, f), 'utf8')),
  bytes = f => {
    const b = readFileSync(join(root, f));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  };
const load = name => readModel(bytes(`assets/body-${name}.bin`), bytes(`assets/fibres-${name}.bin`)),
  D = json('data/exercises.json'),
  BODIES = ['male', 'female'];
D.timing = json('data/timing.json');
const ONLY = process.env.ADD?.split(','); // ADD=id,id: look only at these exercises and add what they show to what is known already. Enough after changed or new movements; after a changed body everything has to be looked at
const jobs = BODIES.flatMap(b => [[b, null], ...all(D).map(e => [b, e])]).filter(([, e]) => !ONLY || (e && ONLY.includes(e[0])));
const DIRS = [];
for (const [pitch, n] of [
  [0, 10],
  [40, 7],
  [-40, 7],
])
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * (k + pitch / 90)) / n,
      p = (pitch * Math.PI) / 180;
    DIRS.push([Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p)]);
  }
DIRS.push([0, 1, 0], [0, -1, 0]);
const ENOUGH = +(process.env.ENOUGH ?? 40); // dots over all pictures below which a triangle counts as hidden
const PX = 1 / 420,
  SIDE = 1100; // metres per dot; the depth picture is SIDE dots wide and high

/** The poses of an exercise that differ: as played, from 24 moments of a repetition, each at least FAR from the others at some joint. */
const FAR = 0.16;
function poses(sk, e) {
  if (!e) return [solve(sk, json('data/stand.json'), 0)];
  const ex = pick(D, ...e),
    n = frames(ex),
    kept = [];
  for (const k of new Set([0, round(ex).turn, ...Array.from({ length: 24 }, (_, i) => Math.floor((n * i) / 24))])) {
    const { t, x } = frame(ex, k),
      s = solve(sk, ex, t, x),
      P = sk.world(s.q, s.root).P,
      mid = P[0];
    if (kept.every(q => P.some((p, i) => Math.hypot(...p.map((v, a) => v - mid[a] - q.P[i][a] + q.P[0][a])) > FAR)))
      kept.push({ q: s.q, root: s.root, P });
  }
  return kept;
}
if (!isMainThread) {
  const zb = new Float32Array(SIDE * SIDE),
    ib = new Int32Array(SIDE * SIDE);
  let cur, m, sk, T, seen, off;
  const see = ([body, e]) => {
    if (cur !== body) {
      cur = body;
      m = load(body);
      sk = new Skeleton(m);
      T = [];
      off = 0;
      const kind = new Map(m.structures.map(s => [s.cell, KIND[s.id] || 0]));
      m.patches.forEach(q => kind.set(q.cell, KIND[q.covering] || 0));
      const bones = new Set(m.structures.filter(s => s.layer === 'bones').map(s => s.cell));
      for (const p of m.parts) {
        const v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength),
          draw = new Uint8Array(p.ibuf.length / 3);
        for (let t = 0; t < draw.length; t++) {
          const k = kind.get(v.getUint16(p.ibuf[3 * t] * 20 + 6, true));
          draw[t] = p.lod === 'lite' ? k === 5 : k !== 3 && k !== 9;
        }
        const sink = Float32Array.from({ length: p.vertices }, (_, i) =>
          sunk(
            v.getUint8(i * 20 + 10) / 255,
            bones.has(v.getUint16(i * 20 + 6, true)) ? BONE : kind.get(v.getUint16(i * 20 + 6, true)),
          ),
        );
        T.push({ sink, p, v, draw, off, xyz: new Float32Array(p.vertices * 3) });
        off += draw.length;
      }
    }
    seen = new Uint32Array(off);
    for (const pose of poses(sk, e)) {
      const B = new Float64Array(12),
        J = joints(m, sk.world(pose.q, pose.root));
      let mid = pose.root;
      for (const { p, v, xyz } of T)
        for (let i = 0; i < p.vertices; i++) {
          const o = i * 20,
            x = v.getInt16(o, true) * m.scale,
            y = v.getInt16(o + 2, true) * m.scale,
            z = v.getInt16(o + 4, true) * m.scale;
          blend(J, v, o, B);
          xyz[3 * i] = B[0] * x + B[1] * y + B[2] * z + B[3];
          xyz[3 * i + 1] = B[4] * x + B[5] * y + B[6] * z + B[7];
          xyz[3 * i + 2] = B[8] * x + B[9] * y + B[10] * z + B[11];
        }
      mid = [0, 1, 2].map(a => {
        let lo = 9,
          hi = -9;
        for (const { xyz } of T)
          for (let i = a; i < xyz.length; i += 3) {
            if (xyz[i] < lo) lo = xyz[i];
            if (xyz[i] > hi) hi = xyz[i];
          }
        return (lo + hi) / 2;
      });
      for (const d of DIRS) {
        // a small depth buffer: which triangle is nearest at every dot
        const X = unit(cross(Math.abs(d[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0], d)),
          Y = cross(d, X);
        zb.fill(-1e9);
        ib.fill(-1);
        for (const { sink, p, draw, off, xyz } of T) {
          const n = xyz.length / 3,
            s = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) {
            const a = xyz[3 * i] - mid[0],
              b = xyz[3 * i + 1] - mid[1],
              c = xyz[3 * i + 2] - mid[2];
            s[3 * i] = (a * X[0] + b * X[1] + c * X[2]) / PX + SIDE / 2;
            s[3 * i + 1] = (a * Y[0] + b * Y[1] + c * Y[2]) / PX + SIDE / 2;
            s[3 * i + 2] = a * d[0] + b * d[1] + c * d[2] - sink[i]; // as it is drawn
          }
          const I = p.ibuf;
          for (let t = 0; t < draw.length; t++) {
            if (!draw[t]) continue;
            const a = I[3 * t] * 3,
              b = I[3 * t + 1] * 3,
              c = I[3 * t + 2] * 3,
              ax = s[a],
              ay = s[a + 1],
              bx = s[b],
              by = s[b + 1],
              cx = s[c],
              cy = s[c + 1],
              ar = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
            if (Math.abs(ar) < 1e-6) continue;
            const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
              x1 = Math.min(SIDE - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)),
              y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)),
              y1 = Math.min(SIDE - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
            for (let y = y0; y <= y1; y++)
              for (let x = x0; x <= x1; x++) {
                const px = x + 0.5,
                  py = y + 0.5,
                  u = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / ar,
                  w = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / ar,
                  q = 1 - u - w;
                if (u < 0 || w < 0 || q < 0) continue;
                const z = u * s[a + 2] + w * s[b + 2] + q * s[c + 2],
                  k = y * SIDE + x;
                if (z > zb[k]) {
                  zb[k] = z;
                  ib[k] = off + t;
                }
              }
          }
        }
        for (let k = 0; k < ib.length; k++) if (ib[k] >= 0) seen[ib[k]]++;
      }
    }
    return seen;
  };
  parentPort.on('message', j => {
    if (!j) process.exit();
    parentPort.postMessage(see(j));
  });
} else {
  // 1. what can be seen, on any body, on either side
  const M = BODIES.map(load),
    m = M[0],
    same = M.every(x =>
      x.parts.every(
        (p, i) =>
          p.lod !== 'full' || (p.ibuf.length === m.parts[i].ibuf.length && p.ibuf.every((v, k) => v === m.parts[i].ibuf[k])),
      ),
    );
  if (!same) console.log('the bodies are built differently, so each is prepared by itself');
  const total = b => b.parts.reduce((a, p) => a + p.ibuf.length / 3, 0),
    seen = M.map(b => new Uint32Array(total(b)));
  let next = 0,
    done = 0;
  const kept = process.env.KEEP && process.argv[2] === 'again' && readFileSync(process.env.KEEP);
  let from = 0;
  if (kept)
    seen.forEach(s => {
      s.set(new Uint32Array(kept.buffer.slice(kept.byteOffset + from, kept.byteOffset + from + s.byteLength)));
      from += s.byteLength;
    }); // for trying the packing without looking at everything again
  else
    await Promise.all(
      Array.from(
        { length: Math.min(8, availableParallelism()) },
        () =>
          new Promise((res, rej) => {
            const w = new Worker(fileURLToPath(import.meta.url));
            let mine;
            const go = () => {
              if (next >= jobs.length) {
                w.postMessage(null);
                return res();
              }
              mine = jobs[next++];
              w.postMessage(mine);
            };
            w.on('message', s => {
              const t = seen[BODIES.indexOf(mine[0])];
              for (let i = 0; i < s.length; i++) t[i] += s[i];
              if (++done % 10 === 0) console.log(`${done} of ${jobs.length} movements looked at`);
              go();
            });
            w.on('error', rej);
            go();
          }),
      ),
    );
  if (process.env.KEEP) writeFileSync(process.env.KEEP, Buffer.concat(seen.map(x => Buffer.from(x.buffer))));
  const files = M.map((b, n) => {
    let at = 0;
    const vis = b.parts.map((p, i) => {
      const s = new Uint8Array(p.ibuf.length / 3);
      for (let t = 0; t < s.length; t++)
        s[t] = seen[n][at + t] + (same && p.lod === 'full' ? seen[1 - n][at + t] : 0) > ENOUGH ? 1 : 0;
      at += s.length;
      return s;
    });
    return { b, vis };
  });
  for (const { b, vis } of files)
    b.parts.forEach((p, i) => {
      // both sides alike, and one row of neighbours more, for poses in between
      const v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength),
        I = p.ibuf,
        s = vis[i],
        twin = mirror(b, p, v);
      if (process.env.KEEP)
        console.log(
          'before',
          p.layer,
          s.reduce((a, x) => a + x, 0),
        );
      for (let t = 0; t < s.length; t++) if (s[t] && twin.tri[t] >= 0) s[twin.tri[t]] = 1;
      const on = new Uint8Array(p.vertices);
      for (let t = 0; t < s.length; t++) if (s[t]) for (let k = 0; k < 3; k++) on[I[3 * t + k]] = 1;
      for (let t = 0; t < s.length; t++) if (on[I[3 * t]] || on[I[3 * t + 1]] || on[I[3 * t + 2]]) s[t] = 1;
    });
  if (ONLY) {
    for (const [n, { b, vis }] of files.entries()) {
      const f = join(root, `assets/fibres-${BODIES[n]}.bin`),
        out = readFileSync(f),
        h = out.readUInt32LE(4),
        head = JSON.parse(out.toString('utf8', 8, 8 + h));
      let more = 0; // the rest of the file stays as it is
      vis.forEach((s, i) =>
        s.forEach((x, t) => {
          const at = 8 + h + head.visible[i][0] + (t >> 3),
            bit = 1 << (t & 7);
          if (x && !(out[at] & bit)) {
            out[at] |= bit;
            more++;
          }
        }),
      );
      writeFileSync(f, out);
      console.log(BODIES[n], more, 'triangles more can be seen');
    }
    process.exit();
  }
  files.forEach(({ b, vis }, n) => {
    const i = b.parts.findIndex(p => p.lod === 'full' && p.layer === 'muscles');
    const chunks = [],
      head = { fibres: null, visible: [] };
    let off = 0;
    const push = a => {
      const u = Buffer.from(a.buffer, a.byteOffset, a.byteLength),
        r = [off, u.length],
        pad = (4 - (u.length % 4)) % 4;
      chunks.push(u, Buffer.alloc(pad));
      off += u.length + pad;
      return r;
    };
    head.fibres = push(along(b, b.parts[i]));
    vis.forEach(s => {
      const bits = new Uint8Array(Math.ceil(s.length / 8));
      s.forEach((x, t) => {
        if (x) bits[t >> 3] |= 1 << (t & 7);
      });
      head.visible.push(push(bits));
    });
    let h = Buffer.from(JSON.stringify(head));
    h = Buffer.concat([h, Buffer.alloc((4 - (h.length % 4)) % 4, 32)]);
    const pre = Buffer.alloc(8);
    pre.write('GYMF');
    pre.writeUInt32LE(h.length, 4);
    const out = Buffer.concat([pre, h, ...chunks]);
    writeFileSync(join(root, `assets/fibres-${BODIES[n]}.bin`), out);
    console.log(
      BODIES[n],
      (out.length / 1024).toFixed(0),
      'KB',
      b.parts.map((p, k) => `${p.lod}/${p.layer} ${vis[k].reduce((a, x) => a + x, 0)} of ${vis[k].length} seen`).join(', '),
    );
  });
}
/** The matching point and triangle on the other side of the body, -1 without one. */
function mirror(b, p, v) {
  const swap = id => id.replace(/_([rl])$/, (m, s) => (s === 'r' ? '_l' : '_r')),
    byId = new Map(b.structures.map(s => [s.id, s.cell])),
    other = new Map(b.structures.map(s => [s.cell, byId.get(swap(s.id)) ?? s.cell]));
  for (const q of b.patches) {
    const t = b.patches.find(
      x => x.covering === swap(q.covering) && x.deep.map(swap).sort().join() === [...q.deep].sort().join(),
    );
    other.set(q.cell, t ? t.cell : q.cell);
  }
  const key = (x, y, z, c) => `${x},${y},${z},${c}`,
    at = new Map();
  for (let i = 0; i < p.vertices; i++)
    at.set(
      key(v.getInt16(i * 20, true), v.getInt16(i * 20 + 2, true), v.getInt16(i * 20 + 4, true), v.getUint16(i * 20 + 6, true)),
      i,
    );
  const vert = Int32Array.from({ length: p.vertices }, (_, i) => {
    for (const e of [0, 1, -1])
      for (const f of [0, 1, -1])
        for (const g of [0, 1, -1]) {
          const r = at.get(
            key(
              -v.getInt16(i * 20, true) + e,
              v.getInt16(i * 20 + 2, true) + f,
              v.getInt16(i * 20 + 4, true) + g,
              other.get(v.getUint16(i * 20 + 6, true)),
            ),
          );
          if (r !== undefined) return r;
        }
    return -1;
  });
  const I = p.ibuf,
    n = I.length / 3,
    name = (a, b, c) => [a, b, c].sort((x, y) => x - y).join(),
    where = new Map();
  for (let t = 0; t < n; t++) where.set(name(I[3 * t], I[3 * t + 1], I[3 * t + 2]), t);
  return {
    vert,
    tri: Int32Array.from({ length: n }, (_, t) => where.get(name(vert[I[3 * t]], vert[I[3 * t + 1]], vert[I[3 * t + 2]])) ?? -1),
  };
}
/** Fibre directions with the place along the muscle as a fourth number: 0 at both ends, 127 half way. A muscle and the spots where it covers another one count as one. */
function along(b, p) {
  const v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength),
    out = Int8Array.from(b.fibres),
    owner = new Map(b.structures.map(s => [s.cell, s.cell]));
  for (const q of b.patches) owner.set(q.cell, b.structures.find(s => s.id === q.covering).cell);
  const node = new Int32Array(p.vertices),
    name = new Map(),
    P = [],
    F = [],
    of = [];
  for (let i = 0; i < p.vertices; i++) {
    const o = i * 20,
      own = owner.get(v.getUint16(o + 6, true)),
      key = [v.getInt16(o, true), v.getInt16(o + 2, true), v.getInt16(o + 4, true), own].join();
    let k = name.get(key);
    if (k === undefined) {
      name.set(key, (k = P.length));
      P.push([0, 2, 4].map(a => v.getInt16(o + a, true) * b.scale));
      F.push([0, 0, 0]);
      of.push(own);
    }
    F[k] = add(
      F[k],
      [0, 1, 2].map(a => b.fibres[i * 4 + a] / 127),
    );
    node[i] = k;
  }
  const N = P.length,
    next = Array.from({ length: N }, () => new Set()),
    I = p.ibuf;
  for (let t = 0; t < I.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = node[I[t + k]],
        c = node[I[t + ((k + 1) % 3)]];
      if (a !== c) {
        next[a].add(c);
        next[c].add(a);
      }
    }
  for (let i = 0; i < N; i++) F[i] = unit(F[i]);
  const val = Float64Array.from(P, a => -a[1]),
    links = next.map((s, i) => [...s].map(j => [j, dot(sub(P[i], P[j]), mul(add(F[i], F[j]), 0.5))]));
  for (let r = 0; r < 700; r++)
    for (let i = 0; i < N; i++) {
      if (!links[i].length) continue;
      let t = 0;
      for (const [j, d] of links[i]) t += val[j] + d;
      val[i] += 1.7 * (t / links[i].length - val[i]);
    }
  const by = new Map();
  of.forEach((o, i) => {
    if (!by.has(o)) by.set(o, []);
    by.get(o).push(i);
  });
  const w = new Float64Array(N);
  for (const list of by.values()) {
    const s = list.map(i => val[i]).sort((a, c) => a - c),
      lo = s[Math.floor(s.length * 0.02)],
      hi = s[Math.floor(s.length * 0.98)];
    for (const i of list) w[i] = Math.sin(Math.PI * Math.max(0, Math.min(1, (val[i] - lo) / (hi - lo || 1)))) ** 2;
  }
  for (let i = 0; i < p.vertices; i++) out[i * 4 + 3] = Math.round(w[node[i]] * 127);
  return out;
}
