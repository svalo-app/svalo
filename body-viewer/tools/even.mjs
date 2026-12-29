// Lets the trapezius follow more than four joints: node tools/even.mjs [male female]   (after tools/mend.mjs and tools/bends.mjs, before npm run fibres; seconds)
// A point can follow four joints, but round the shoulder blade more than four pull. Neighbouring points then follow different ones, and what lies between them is stretched and squeezed: hardly to be seen on a smooth muscle, but fibre lines turn into waves.
// So joints are mixed beforehand, at places spread evenly over the muscle ("mixes" in the head of the file, worked out once a picture in joints() of src/model.js): each takes the mean of what the points round it follow (WIDE). Every point then follows the four mixes near it that bring it where that mean goes, tried in poses taken from all movements.
// Points, triangles, the resting body and the work for the graphics card stay as they are.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel, joints, blend } from '../src/model.js';
import { Skeleton, solve } from '../src/solver.js';
import { pick } from '../src/exercises.js';
import { frame, frames } from '../src/timing.js';
import { sub, len } from '../src/math.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  read = f => JSON.parse(readFileSync(join(root, f), 'utf8')),
  D = read('data/exercises.json');
D.timing = read('data/timing.json');
const SHEET = new RegExp(process.env.SHEET || '^trapezius'),
  WIDE = +(process.env.WIDE || 0.012),
  POSES = 32,
  MOST = 256,
  NEAR = 8;
/** The poses that differ most from each other in the bones that carry the back. */
function poses(sk, m) {
  const K = m.joints.flatMap((j, i) => (/^(spine|neck|head|scapula|clavicle|upper_arm)(_\d+)?(_r)?$/.test(j.name) ? [i] : [])),
    all = D.exercises.flatMap(e => {
      const ex = pick(D, e.id),
        F = frames(ex);
      return [0, 0.25, 0.5].map(u => {
        const f = frame(ex, Math.min(F - 1, Math.floor(u * F))),
          p = solve(sk, ex, f.t, f.x);
        return { p, q: K.map(k => p.q[k]) };
      });
    });
  const far = (a, b) =>
      a.q.reduce((s, x, i) => s + Math.acos(Math.min(1, Math.abs(x.reduce((t, y, k) => t + y * b.q[i][k], 0)))), 0),
    out = [all[0]],
    d = all.map(a => far(a, all[0]));
  while (out.length < POSES) {
    const k = d.indexOf(Math.max(...d));
    out.push(all[k]);
    all.forEach((a, i) => {
      d[i] = Math.min(d[i], far(a, all[k]));
    });
  }
  return out.map(a => sk.world(a.p.q, a.p.root));
}
/** Four shares at most, not below 0 and adding up to 1, that bring the point closest to where it should go. A: for each candidate the point's place in every pose, b: the wanted places. */
function fit(A, b) {
  const mul = (a, c) => {
      let s = 0;
      for (let k = 0; k < b.length; k++) s += a[k] * c[k];
      return s;
    },
    H = A.map(a => A.map(c => mul(a, c))),
    g = A.map(a => mul(a, b));
  let on = A.map((_, i) => i);
  const best = set => {
    const w = set.map(() => 1 / set.length),
      slope = i => set.reduce((s, x, k) => s + H[set[i]][x] * w[k], 0) - g[set[i]];
    for (let r = 0; r < 300; r++) {
      let move = 0;
      for (let i = 0; i < set.length; i++)
        for (let j = 0; j < i; j++) {
          const c = H[set[i]][set[i]] + H[set[j]][set[j]] - 2 * H[set[i]][set[j]];
          if (c < 1e-12) continue;
          const t = Math.max(-w[i], Math.min(w[j], (slope(j) - slope(i)) / c));
          w[i] += t;
          w[j] -= t;
          move = Math.max(move, Math.abs(t));
        }
      if (move < 1e-4) break;
    }
    let e = 0;
    set.forEach((x, i) => {
      e -= 2 * g[x] * w[i];
      set.forEach((y, j) => {
        e += H[x][y] * w[i] * w[j];
      });
    });
    return { w, e };
  };
  let now = best(on);
  while (on.length > 4) {
    const keep = on.filter((_, i) => now.w[i] > 1e-3);
    if (keep.length < on.length && keep.length) {
      on = keep;
      now = best(on);
      continue;
    }
    let win = null;
    on.forEach((_, i) => {
      const set = on.filter((_, k) => k !== i),
        r = best(set);
      if (!win || r.e < win.r.e) win = { set, r };
    });
    on = win.set;
    now = win.r;
  }
  return on
    .map((j, i) => [j, now.w[i]])
    .filter(x => x[1] > 0.002)
    .sort((a, b) => b[1] - a[1]);
}
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['male', 'female']) {
  const file = join(root, `assets/body-${name}.bin`),
    b = readFileSync(file),
    m = readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)),
    base = 8 + b.readUInt32LE(4),
    view = new DataView(b.buffer, b.byteOffset, b.length),
    first = m.joints.length;
  if (m.mixes) {
    console.log(name, 'was done already');
    continue;
  }
  const own = new Map(m.structures.map(s => [s.cell, s.id]));
  m.patches.forEach(p => own.set(p.cell, p.covering));
  const P = new Map();
  m.parts.forEach(p => {
    if (p.layer === 'bones') return;
    for (let i = 0; i < p.vertices; i++) {
      const o = base + p.v[0] + i * 20,
        id = own.get(view.getUint16(o + 6, true)) || '';
      if (!SHEET.test(id)) continue;
      const x = [0, 2, 4].map(k => view.getInt16(o + k, true) * m.scale),
        key = x.join();
      let q = P.get(key);
      if (!q) {
        P.set(key, (q = { x, at: [], w: new Map() }));
        for (let k = 0; k < 4; k++) {
          const g = view.getUint8(o + 16 + k),
            j = view.getUint8(o + 12 + k);
          if (g) q.w.set(j, (q.w.get(j) || 0) + g / 255);
        }
      }
      q.at.push(o);
    }
  });
  const L = [...P.values()],
    near = (x, r) =>
      L.flatMap(q => {
        const d = len(sub(x, q.x));
        return d < r && x[0] * q.x[0] > -1e-6 ? [[q, d]] : [];
      });
  // narrow at the spine, where the two halves must not part
  const mean = x => {
    const w = new Map(),
      wide = Math.min(WIDE, Math.max(0.003, Math.abs(x[0]) * 0.7));
    let g = 0;
    for (const [q, d] of near(x, 2.6 * wide)) {
      const k = Math.exp(-((d / wide) ** 2) / 2);
      g += k;
      for (const [j, s] of q.w) w.set(j, (w.get(j) || 0) + s * k);
    }
    const l = [...w]
        .map(([j, s]) => [j, s / g])
        .filter(a => a[1] > 0.004)
        .sort((a, b) => b[1] - a[1]),
      all = l.reduce((a, c) => a + c[1], 0);
    return l.map(([j, s]) => [j, s / all]);
  };
  // places as far from each other as possible, the same ones left and right
  const R = L.filter(q => q.x[0] < 0),
    C = [R[0]],
    d = R.map(q => len(sub(q.x, C[0].x))),
    room = (MOST - first) >> 1;
  while (C.length < room) {
    const k = d.indexOf(Math.max(...d));
    C.push(R[k]);
    R.forEach((q, i) => {
      d[i] = Math.min(d[i], len(sub(q.x, R[k].x)));
    });
  }
  const centres = C.flatMap(q => [q.x, [-q.x[0], q.x[1], q.x[2]]]),
    round = l => {
      const w = l.map(([j, s]) => [j, +s.toFixed(4)]);
      return w;
    },
    mixes = centres.map(x => round(mean(x)));
  m.mixes = mixes;
  const J = poses(new Skeleton(m), m).map(w => joints(m, w)),
    one = new DataView(new ArrayBuffer(20)),
    T = new Float64Array(12),
    flat = { ...m, mixes: null };
  one.setUint8(16, 255);
  const at = (Q, j, x, out, k) => {
      one.setUint8(12, j);
      blend(Q, one, 0, T);
      for (let r = 0; r < 3; r++) out[k + r] = T[4 * r] * x[0] + T[4 * r + 1] * x[1] + T[4 * r + 2] * x[2] + T[4 * r + 3];
    },
    G = new Float32Array(8);
  let worst = 0,
    sum = 0;
  for (const q of L) {
    const W = mean(q.x),
      want = new Float64Array(3 * J.length);
    J.forEach((Q, k) => {
      G.fill(0);
      const f = W[0][0] * 8;
      for (const [j, s] of W) {
        const o = j * 8,
          w = Q[o] * Q[f] + Q[o + 1] * Q[f + 1] + Q[o + 2] * Q[f + 2] + Q[o + 3] * Q[f + 3] < 0 ? -s : s;
        for (let a = 0; a < 8; a++) G[a] += w * Q[o + a];
      }
      at(G, 0, q.x, want, 3 * k);
    });
    const use = centres
        .map((c, i) => [i, len(sub(c, q.x))])
        .filter(([i]) => centres[i][0] * q.x[0] > -1e-6)
        .sort((a, b) => a[1] - b[1])
        .slice(0, NEAR)
        .map(a => a[0]),
      A = use.map(i => {
        const out = new Float64Array(3 * J.length);
        J.forEach((Q, k) => at(Q, first + i, q.x, out, 3 * k));
        return out;
      }),
      w = fit(A, want),
      all = w.reduce((a, x) => a + x[1], 0);
    q.now = w.map(([i, s]) => [first + use[i], Math.round((s / all) * 255)]);
    q.now[0][1] += 255 - q.now.reduce((a, x) => a + x[1], 0);
    let e = 0;
    for (let k = 0; k < want.length; k++) {
      let y = 0;
      for (const [i, s] of w) y += (A[i][k] * s) / all;
      e += (y - want[k]) ** 2;
    }
    e = Math.sqrt(e / J.length);
    worst = Math.max(worst, e);
    sum += e;
  }
  for (const q of L)
    for (const o of q.at)
      for (let k = 0; k < 4; k++) {
        view.setUint8(o + 12 + k, (q.now[k] || q.now[0])[0]);
        view.setUint8(o + 16 + k, q.now[k] ? q.now[k][1] : 0);
      }
  const h = JSON.parse(b.subarray(8, base));
  h.mixes = mixes;
  h.changed = (h.changed || '') + ' The trapezius follows joints mixed beforehand.';
  let text = Buffer.from(JSON.stringify(h));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
  const head = Buffer.alloc(8);
  b.copy(head, 0, 0, 4);
  head.writeUInt32LE(text.length, 4);
  writeFileSync(file, Buffer.concat([head, text, b.subarray(base)]));
  console.log(
    name,
    `${L.length} places follow ${mixes.length} mixes of up to ${Math.max(...mixes.map(l => l.length))} joints, off by ${((sum / L.length) * 1000).toFixed(2)} mm on average, ${(worst * 1000).toFixed(1)} mm at most`,
  );
}
