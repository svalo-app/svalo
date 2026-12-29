// Works out which way the muscle fibres run at every point of the full body: node tools/fibres.mjs
// Reads assets/body-<name>.bin, writes assets/fibres-<name>.bin: 4 bytes (int8 x, y, z of the direction, 0) for each point of the muscle part, in its order.
// Long muscles: a value is spread over the surface from one end to the other (0 to 1, like warmth between two ends); fibres follow its slope, so they bend with the muscle.
// Feathered muscles turn that direction by a known angle. Fans run to a tendon, some wide muscles have a known slant.
// The angles are rounded textbook anatomy for drawing, not measured fibre data.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel } from '../src/model.js';
import { add, sub, mul, dot, cross, unit, len, rad } from '../src/math.js';
import { FAN, SLANT, pivots } from '../src/anatomy.js';
// degrees off the long direction. both: feathered to both sides of the middle. to: where the lower end leans, x towards the middle of the body, z forward
const FEATHER = {
  rectus_femoris: { both: 24 },
  vastus_lateralis: { turn: 22, to: [0.7, 0, 1] },
  vastus_medialis: { turn: 38, to: [-0.8, 0, 0.6] },
  vastus_intermedius: { both: 10 },
  gastrocnemius_medial: { turn: 18, to: [-1, 0, 0.2] },
  gastrocnemius_lateral: { turn: 14, to: [1, 0, 0.2] },
  soleus: { both: 24 },
  tibialis_anterior: { both: 12 },
  fibularis_longus: { both: 10 },
  biceps_femoris_long: { turn: 12, to: [-1, 0, 0] },
  semimembranosus: { turn: 15, to: [1, 0, 0] },
  triceps_lateral: { turn: 14, to: [1, 0, -0.3] },
  triceps_long: { turn: 12, to: [-1, 0, -0.3] },
};
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const flatTo = (v, n) => sub(v, mul(n, dot(v, n)));

function fibres(model) {
  const part = model.parts.find(p => p.lod === 'full' && p.layer === 'muscles'),
    v = new DataView(part.vbuf.buffer, part.vbuf.byteOffset, part.vbuf.byteLength),
    I = part.ibuf,
    pivot = pivots(model);
  const owner = new Map(model.structures.map(s => [s.cell, s.id]));
  for (const q of model.patches) owner.set(q.cell, q.covering);
  const pos = i => [0, 2, 4].map(k => v.getInt16(i * 20 + k, true) * model.scale),
    normal = i => {
      let a = v.getInt8(i * 20 + 8) / 127,
        b = v.getInt8(i * 20 + 9) / 127;
      const c = 1 - Math.abs(a) - Math.abs(b);
      if (c < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)];
      return unit([a, b, c]);
    };
  // points of one muscle that share a place are one node
  const muscles = new Map(),
    nodeOf = new Int32Array(part.vertices);
  for (let i = 0; i < part.vertices; i++) {
    const id = owner.get(v.getUint16(i * 20 + 6, true));
    let m = muscles.get(id);
    if (!m) muscles.set(id, (m = { P: [], N: [], at: new Map(), next: [], tri: [], v: [] }));
    const p = pos(i),
      key = p.map(x => Math.round(x * 4000)).join();
    let k = m.at.get(key);
    if (k === undefined) {
      m.at.set(key, (k = m.P.length));
      m.P.push(p);
      m.N.push([0, 0, 0]);
      m.next.push(new Set());
    }
    m.N[k] = add(m.N[k], normal(i));
    nodeOf[i] = k;
    m.v.push(i);
  }
  for (let t = 0; t < I.length; t += 3) {
    const id = owner.get(v.getUint16(I[t] * 20 + 6, true)),
      m = muscles.get(id),
      k = [0, 1, 2].map(a => nodeOf[I[t + a]]);
    if (owner.get(v.getUint16(I[t + 1] * 20 + 6, true)) !== id || owner.get(v.getUint16(I[t + 2] * 20 + 6, true)) !== id)
      continue;
    m.tri.push(k);
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3;
      if (k[a] !== k[b]) {
        m.next[k[a]].add(k[b]);
        m.next[k[b]].add(k[a]);
      }
    }
  }
  const out = new Int8Array(part.vertices * 4);
  for (const [id, m] of muscles) {
    const base = id.replace(/_[rl]$/, ''),
      side = id.endsWith('_l') ? 1 : -1,
      n = m.P.length,
      N = m.N.map(x => (len(x) > 1e-6 ? unit(x) : [0, 0, 1]));
    let D;
    if (FAN[base]) {
      const f = pivot[FAN[base]],
        q = side > 0 ? [-f[0], f[1], f[2]] : f;
      D = m.P.map((p, i) => flatTo(sub(q, p), N[i]));
    } else if (SLANT[base]) {
      const s = unit(SLANT[base]),
        q = side > 0 ? [-s[0], s[1], s[2]] : s;
      D = m.P.map((p, i) => flatTo(q, N[i]));
    } else {
      D = m.P.map(() => [0, 0, 0]);
      const seen = new Uint8Array(n),
        value = new Float64Array(n),
        mids = [];
      for (let s = 0; s < n; s++)
        if (!seen[s]) {
          const part = [s];
          seen[s] = 1;
          for (let k = 0; k < part.length; k++)
            for (const j of m.next[part[k]])
              if (!seen[j]) {
                seen[j] = 1;
                part.push(j);
              }
          const c = mul(
              part.reduce((a, i) => add(a, m.P[i]), [0, 0, 0]),
              1 / part.length,
            ),
            M = [0, 1, 2].map(a => [0, 1, 2].map(b => part.reduce((t, i) => t + (m.P[i][a] - c[a]) * (m.P[i][b] - c[b]), 0)));
          let g = [0.3, 0.9, 0.3];
          for (let k = 0; k < 60; k++) {
            const w = M.map(r => dot(r, g));
            if (len(w) < 1e-12) break;
            g = unit(w);
          }
          if (g[1] > 0) g = mul(g, -1); // from the upper end to the lower one
          const along = part.map(i => dot(m.P[i], g)),
            sorted = [...along].sort((a, b) => a - b),
            lo = sorted[Math.floor(part.length * 0.04)],
            hi = sorted[Math.ceil(part.length * 0.96) - 1],
            fixed = new Set();
          part.forEach((i, k) => {
            value[i] = Math.max(0, Math.min(1, (along[k] - lo) / (hi - lo || 1)));
            if (along[k] <= lo || along[k] >= hi) fixed.add(i);
          });
          const free = part.filter(i => !fixed.has(i) && m.next[i].size);
          for (let r = 0; r < 400; r++)
            for (const i of free) {
              let t = 0;
              for (const j of m.next[i]) t += value[j];
              value[i] += 1.6 * (t / m.next[i].size - value[i]);
            }
          const mid = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
          part.forEach(i => {
            const q = mid[Math.min(23, Math.floor(value[i] * 24))];
            m.P[i].forEach((x, a) => {
              q[a] += x;
            });
            q[3]++;
          });
          part.forEach(i => {
            mids[i] = [mid, g];
          });
          for (const i of part) D[i] = mul(g, 1e-9);
        }
      for (const [a, b, c] of m.tri) {
        const e1 = sub(m.P[b], m.P[a]),
          e2 = sub(m.P[c], m.P[a]),
          w = cross(e1, e2),
          A = dot(w, w);
        if (A < 1e-16) continue;
        const grad = mul(add(mul(cross(e2, w), value[b] - value[a]), mul(cross(w, e1), value[c] - value[a])), Math.sqrt(A) / A);
        for (const i of [a, b, c]) D[i] = add(D[i], grad);
      }
      for (let r = 0; r < 3; r++)
        D = D.map((d, i) => {
          let t = len(d) > 1e-12 ? unit(d) : d;
          for (const j of m.next[i]) if (len(D[j]) > 1e-12) t = add(t, mul(unit(D[j]), 0.6));
          return flatTo(t, N[i]);
        });
      const F = FEATHER[base];
      if (F)
        D = D.map((d, i) => {
          if (len(d) < 1e-9) return d;
          d = unit(d);
          const w = cross(N[i], d);
          let turn;
          if (F.both) {
            const q = mids[i][0][Math.min(23, Math.floor(value[i] * 24))],
              u = dot(sub(m.P[i], mul(q.slice(0, 3), 1 / (q[3] || 1))), w);
            turn = -Math.max(-1, Math.min(1, u / 0.004)) * F.both;
          } // towards the middle on the way down
          else {
            const to = [F.to[0] * -side, F.to[1], F.to[2]];
            turn = Math.max(-1, Math.min(1, dot(to, w) * 1.6)) * F.turn;
          }
          return add(mul(d, Math.cos(rad(turn))), mul(w, Math.sin(rad(turn))));
        });
    }
    for (const i of m.v) {
      const d = D[nodeOf[i]],
        u = len(d) > 1e-9 ? unit(d) : unit(flatTo([0.1, -1, 0.1], N[nodeOf[i]]));
      for (let a = 0; a < 3; a++) out[i * 4 + a] = Math.round(u[a] * 127);
    }
  }
  return out;
}
for (const name of ['male', 'female']) {
  const b = readFileSync(join(root, `assets/body-${name}.bin`)),
    f = fibres(readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
  writeFileSync(join(root, `assets/fibres-${name}.bin`), f);
  console.log(name, f.length, 'bytes');
}
