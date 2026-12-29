// Gives every point of the muscles a place across and along the fibres, so that fibres can be drawn at any size without a picture: node tools/strands.mjs   (1 to 3 minutes on 4 cores; part of npm run fibres)
// A line of constant "across" follows the fibres. It is worked out for each muscle as a whole: "across" must not change along a fibre (weight HOLD) and should grow by 1 m for each metre sideways.
// Where fibres meet in a point, as in the chest, the lines run together like the fibres do. Triangles that never show count little, so that the place where a round muscle closes lies out of sight.
// Adds "strands" to assets/fibres-<body>.bin: two int16 a point, across and along, in steps of 0.02 mm.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { readModel } from '../src/model.js';
const HOLD = 8,
  BEND = 0.02,
  EXACT = 1e-8,
  HIDDEN = 0.004,
  STEP = 0.00002,
  root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  unit = a => {
    const l = Math.hypot(...a) || 1;
    return a.map(x => x / l);
  };
// share: [which, of how many] when several workers divide the muscles between them; the points of other muscles stay 0
function strands(model, part, seen, share) {
  const v = new DataView(part.vbuf.buffer, part.vbuf.byteOffset, part.vbuf.byteLength),
    n = part.vertices,
    I = part.ibuf,
    muscle = new Map(model.structures.map(s => [s.cell, s.id]));
  for (const q of model.patches) muscle.set(q.cell, q.covering);
  const at = new Map(),
    of = new Int32Array(n),
    X = [],
    F = [],
    cellOf = [];
  for (let i = 0; i < n; i++) {
    const o = i * 20,
      p = [0, 2, 4].map(a => v.getInt16(o + a, true)),
      key = p.join() + muscle.get(v.getUint16(o + 6, true));
    let k = at.get(key);
    if (k === undefined) {
      at.set(key, (k = X.length));
      X.push(p.map(a => a * model.scale));
      F.push([0, 0, 0]);
      cellOf.push(muscle.get(v.getUint16(o + 6, true)));
    }
    of[i] = k;
    const f = [0, 1, 2].map(a => model.fibres[i * 4 + a]);
    const s = dot(F[k], f) < 0 ? -1 : 1;
    F[k] = F[k].map((x, a) => x + s * f[a]);
  }
  for (let k = 0; k < F.length; k++) F[k] = unit(F[k]);
  let N = X.length;
  const T = [];
  for (let t = 0; t < I.length / 3; t++) {
    const q = [of[I[3 * t]], of[I[3 * t + 1]], of[I[3 * t + 2]]];
    if (q[0] !== q[1] && q[1] !== q[2] && q[0] !== q[2]) {
      const open = [0, 1, 2].reduce((a, k) => a + v.getUint8(I[3 * t + k] * 20 + 10), 0) / 765;
      T.push([
        ...q,
        HIDDEN +
          (seen(t)
            ? Math.min(1, Math.max(0, /^(vastus_lateralis|gluteus_medius)/.test(cellOf[q[0]]) ? 1 : (open - 0.12) / 0.45)) ** 3
            : 0),
      ]);
    }
  } // open: how much light reaches it at rest; the inner side of a muscle is dark. The outer thigh and the side of the hip are dark all over, because the sheet that covers them is left out
  // Every triangle is cut into four before solving: on the triangles as they are, a line that bends can only follow their edges and comes out as a zigzag.
  const places = N,
    mid = new Map(),
    half = (a, b) => {
      const key = Math.min(a, b) * 1e6 + Math.max(a, b);
      let k = mid.get(key);
      if (k === undefined) {
        mid.set(key, (k = X.length));
        X.push(X[a].map((x, i) => (x + X[b][i]) / 2));
        const s = dot(F[a], F[b]) < 0 ? -1 : 1;
        F.push(unit(F[a].map((x, i) => x + s * F[b][i])));
        cellOf.push(cellOf[a]);
      }
      return k;
    };
  for (const [a, b, c, w] of T.splice(0)) {
    const x = half(b, c),
      y = half(c, a),
      z = half(a, b);
    T.push([a, z, y, w], [z, b, x, w], [y, x, c, w], [x, y, z, w]);
  }
  N = X.length;
  // Neighbouring triangles should agree on the direction the lines take (weight BEND, in metres: bends tighter than that are smoothed out). For the four corners of two triangles that share an edge: how much the slope changes over that edge, whatever the angle between them.
  const edges = new Map(),
    H = [];
  for (const [a, b, c, w] of T)
    for (const [i, j, k] of [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ]) {
      const key = Math.min(i, j) * 1e6 + Math.max(i, j),
        o = edges.get(key);
      if (!o) {
        edges.set(key, [k, w]);
        continue;
      }
      const cot = (p, q, r) => {
          const e = sub(X[q], X[p]),
            f = sub(X[r], X[p]);
          return dot(e, f) / Math.max(1e-10, Math.hypot(...cross(e, f)));
        },
        area = r => Math.hypot(...cross(sub(X[i], X[r]), sub(X[j], X[r]))) / 2,
        l = o[0],
        c1 = cot(i, j, k),
        c2 = cot(i, j, l),
        c3 = cot(j, i, k),
        c4 = cot(j, i, l),
        s = Math.sqrt((3 / Math.max(1e-9, area(k) + area(l))) * Math.min(w, o[1])) * BEND,
        q = [c3 + c4, c1 + c2, -c1 - c3, -c2 - c4].map(x => x * s);
      if (q.every(x => Number.isFinite(x) && Math.abs(x) < 1e4)) H.push([[i, j, k, l], q]);
    }
  const near = Array.from({ length: N }, () => new Set());
  for (const [a, b, c] of T) {
    near[a].add(b).add(c);
    near[b].add(a).add(c);
    near[c].add(a).add(b);
  }
  const done = new Uint8Array(N);
  let flips = 0;
  for (let s = 0; s < N; s++) {
    if (done[s]) continue;
    done[s] = 1;
    const line = [s];
    for (let h = 0; h < line.length; h++)
      for (const j of near[line[h]])
        if (!done[j]) {
          done[j] = 1;
          if (dot(F[line[h]], F[j]) < 0) {
            F[j] = F[j].map(x => -x);
            flips++;
          }
          line.push(j);
        }
  } // all fibres of a muscle point the same way
  const size = new Map();
  for (const c of cellOf) size.set(c, (size.get(c) || 0) + 1);
  const load = Array(share[1]).fill(0),
    mine = new Set();
  for (const [c, m] of [...size].sort((a, b) => b[1] - a[1])) {
    const w = load.indexOf(Math.min(...load));
    load[w] += m ** 1.6;
    if (w === share[0]) mine.add(c);
  } // the biggest first, always to the one with the least to do
  const solve = (hold, across) => {
    // least squares over the triangles, by conjugate gradients
    const E = [],
      b = new Float64Array(N),
      diag = new Float64Array(N).fill(1e-12);
    for (const [i, j, k, w] of T) {
      const e = [sub(X[k], X[j]), sub(X[i], X[k]), sub(X[j], X[i])],
        m = cross(e[2], sub(X[k], X[i])),
        A = Math.hypot(...m) / 2;
      if (A < 1e-9) continue;
      const nn = unit(m),
        g = e.map(x => cross(nn, x).map(y => y / (2 * A)));
      let f = unit([0, 1, 2].map(a => F[i][a] + F[j][a] + F[k][a]));
      f = unit(
        sub(
          f,
          nn.map(x => x * dot(f, nn)),
        ),
      );
      const c = cross(nn, f),
        W = A * w,
        along = g.map(x => dot(x, f)),
        side = g.map(x => dot(x, c)),
        want = across ? side : along,
        still = across ? along : side;
      if (!along.every(Number.isFinite)) continue;
      const q = [i, j, k];
      E.push([q, want, still, W]);
      for (let r = 0; r < 3; r++) {
        b[q[r]] += W * want[r];
        diag[q[r]] += W * (want[r] ** 2 + hold * still[r] ** 2);
      }
    }
    for (const [q, k] of H) for (let r = 0; r < 4; r++) diag[q[r]] += k[r] ** 2;
    const bent = new Map();
    H.forEach(h => {
      const c = cellOf[h[0][0]];
      (bent.get(c) || bent.set(c, []).get(c)).push(h);
    });
    const x = new Float64Array(N),
      own = new Map();
    E.forEach(e => {
      const c = cellOf[e[0][0]];
      (own.get(c) || own.set(c, []).get(c)).push(e);
    });
    let it = 0;
    for (const [cell, list] of own) {
      if (!mine.has(cell)) continue; // each muscle by itself: a long thin one needs many more rounds than a flat one
      const ids = [...new Set(list.flatMap(e => e[0]))],
        M = ids.length,
        no = new Map(ids.map((g, i) => [g, i])),
        K = list.length,
        Q = Int32Array.from(list.flatMap(e => e[0].map(g => no.get(g)))),
        A = Float64Array.from(list.flatMap(e => e[1].map(y => y * Math.sqrt(e[3])))),
        S = Float64Array.from(list.flatMap(e => e[2].map(y => y * Math.sqrt(e[3] * hold)))),
        d = ids.map(g => diag[g]),
        hinge = (bent.get(cell) || []).filter(h => h[0].every(g => no.has(g))),
        hq = Int32Array.from(hinge.flatMap(h => h[0].map(g => no.get(g)))),
        hk = Float64Array.from(hinge.flatMap(h => h[1])),
        X = new Float64Array(M),
        r = Float64Array.from(ids, g => b[g]),
        z = r.map((y, i) => y / d[i]),
        p = z.slice(),
        q = new Float64Array(M);
      let rz = 0;
      for (let i = 0; i < M; i++) rz += r[i] * z[i];
      const goal = rz * EXACT;
      let k = 0;
      for (; k < 20000 && rz > goal; k++) {
        for (let i = 0; i < M; i++) q[i] = 1e-12 * p[i];
        for (let e = 0; e < 3 * K; e += 3) {
          const u = Q[e],
            v = Q[e + 1],
            w = Q[e + 2],
            g = A[e] * p[u] + A[e + 1] * p[v] + A[e + 2] * p[w],
            h = S[e] * p[u] + S[e + 1] * p[v] + S[e + 2] * p[w];
          q[u] += g * A[e] + h * S[e];
          q[v] += g * A[e + 1] + h * S[e + 1];
          q[w] += g * A[e + 2] + h * S[e + 2];
        }
        for (let e = 0; e < hq.length; e += 4) {
          const g = hk[e] * p[hq[e]] + hk[e + 1] * p[hq[e + 1]] + hk[e + 2] * p[hq[e + 2]] + hk[e + 3] * p[hq[e + 3]];
          for (let r = 0; r < 4; r++) q[hq[e + r]] += g * hk[e + r];
        }
        let pq = 0;
        for (let i = 0; i < M; i++) pq += p[i] * q[i];
        const al = rz / pq;
        let next = 0;
        for (let i = 0; i < M; i++) {
          X[i] += al * p[i];
          r[i] -= al * q[i];
          z[i] = r[i] / d[i];
          next += r[i] * z[i];
        }
        const be = next / rz;
        rz = next;
        for (let i = 0; i < M; i++) p[i] = z[i] + be * p[i];
      }
      ids.forEach((g, i) => {
        x[g] = X[i];
      });
      it = Math.max(it, k);
      if (process.env.TELL) console.log(cell, across, M, k);
    }
    const rate = new Map();
    for (const [q, a, , W] of E) {
      const c = cellOf[q[0]],
        m = rate.get(c) || rate.set(c, [0, 0]).get(c);
      m[0] += W * Math.abs(a[0] * x[q[0]] + a[1] * x[q[1]] + a[2] * x[q[2]]);
      m[1] += W;
    } // holding on to the fibres makes "across" grow too slowly: bring its middle speed back to 1
    const by = new Map([...rate].map(([c, m]) => [c, Math.max(0.03, m[0] / m[1])]));
    for (let i = 0; i < N; i++) x[i] = mine.has(cellOf[i]) ? x[i] / (by.get(cellOf[i]) || 1) : 0;
    return { x, it };
  };
  const u = solve(HOLD, true),
    w = solve(0.1, false);
  for (const s of [u.x, w.x]) {
    const lo = new Map(),
      hi = new Map();
    s.forEach((x, i) => {
      const c = cellOf[i];
      lo.set(c, Math.min(lo.get(c) ?? 9, x));
      hi.set(c, Math.max(hi.get(c) ?? -9, x));
    });
    s.forEach((x, i) => {
      s[i] = x - (lo.get(cellOf[i]) + hi.get(cellOf[i])) / 2;
    });
  }
  const out = new Int16Array(n * 2),
    put = x => Math.max(-32767, Math.min(32767, Math.round(x / STEP)));
  let cut = 0;
  for (let i = 0; i < n; i++) {
    out[2 * i] = put(u.x[of[i]]);
    out[2 * i + 1] = put(w.x[of[i]]);
    if (Math.abs(out[2 * i]) > 32766 || Math.abs(out[2 * i + 1]) > 32766) cut++;
  }
  return { out, cut };
}
const HERE = fileURLToPath(import.meta.url),
  take = file => {
    const b = readFileSync(file);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  };
/** Puts strands into a fibres file, in place of older ones. */
export async function add(name) {
  const file = join(root, `assets/fibres-${name}.bin`),
    b = readFileSync(file),
    n = b.readUInt32LE(4),
    h = JSON.parse(b.toString('utf8', 8, 8 + n)),
    from = 8 + n,
    data = b.subarray(from, h.strands ? from + h.strands[0] : undefined),
    many = Math.max(1, availableParallelism());
  const parts = await Promise.all(
      Array.from(
        { length: many },
        (_, k) =>
          new Promise((ok, no) => {
            const w = new Worker(HERE, { workerData: { name, share: [k, many] } });
            w.on('message', ok);
            w.on('error', no);
          }),
      ),
    ),
    s = new Int16Array(parts[0].out.length);
  let cut = 0;
  for (const p of parts) {
    cut += p.cut;
    p.out.forEach((x, i) => {
      if (x) s[i] = x;
    });
  }
  console.log(name, `strands: ${s.length / 2} points, ${cut} out of range`);
  h.strands = [data.length, s.byteLength];
  let head = Buffer.from(JSON.stringify(h));
  head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 32)]);
  const pre = Buffer.alloc(8);
  pre.write('GYMF');
  pre.writeUInt32LE(head.length, 4);
  writeFileSync(file, Buffer.concat([pre, head, data, Buffer.from(s.buffer)]));
}
if (!isMainThread && workerData?.share) {
  const { name, share } = workerData,
    m = readModel(take(join(root, `assets/body-${name}.bin`)), take(join(root, `assets/fibres-${name}.bin`))),
    part = m.parts.find(p => p.lod === 'full' && p.layer === 'muscles');
  parentPort.postMessage(strands(m, part, t => (part.seen[t >> 3] >> (t & 7)) & 1, share));
} else if (process.argv[1] === HERE)
  for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['male', 'female']) await add(name);
