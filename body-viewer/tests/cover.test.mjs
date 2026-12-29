// The broad back muscle reaches over the lower corner of the shoulder blade and under the trapezius, so that no rib shows between them when the blade moves. See tools/cover.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies, json } from './common.mjs';
import { joints, blend } from '../src/model.js';
import { solve } from '../src/solver.js';
import { pick } from '../src/exercises.js';
import { cross, sub, dot, unit, len, qrot } from '../src/math.js';
const D = json('data/exercises.json'),
  REACH = 0.06,
  MOST = 3,
  BEHIND = [-0.42, 0, -0.91]; // m round the corner of the blade that is looked at; cm2 of ribs that may show there
for (const { name, model: m, sk } of bodies)
  test(`${name}: hardly any rib shows beside the shoulder blade`, () => {
    const own = new Map([...m.structures.map(s => [s.cell, s.id]), ...m.patches.map(q => [q.cell, q.covering])]),
      corner = m.joints.findIndex(j => j.name === 'blade_angle_r'),
      spine = m.joints.findIndex(j => j.name === 'spine_04'),
      T = [];
    for (const p of m.parts.filter(p => p.lod === 'full')) {
      const v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength),
        at = i => [0, 2, 4].map(k => v.getInt16(i * 20 + k, true) * m.scale);
      for (let t = 0; t < p.ibuf.length; t += 3) {
        const I = [0, 1, 2].map(k => p.ibuf[t + k]),
          id = own.get(v.getUint16(I[0] * 20 + 6, true)) || '';
        if (
          !/^(ribs|intercostals|latissimus|trapezius|rhomboids|infraspinatus|teres|serratus|erector|deep_spinal|subscapularis|scapula)/.test(
            id,
          ) ||
          !/_r$/.test(id)
        )
          continue;
        const X = I.map(at);
        if (len(sub(X[0], m.joints[corner].pos)) < 0.2) T.push({ rib: /^(ribs|intercostals)/.test(id), I, X, v });
      }
    }
    for (const [ex, t] of [
      ['smith-back-shrug', 1],
      ['lateral-raise', 1],
      ['dead-hang', 0],
      ['overhead-press', 1],
      ['barbell-row', 1],
      ['shrug', 1],
    ]) {
      const s = solve(sk, pick(D, ex), t),
        w = sk.world(s.q, s.root),
        J = joints(m, w),
        M = new Float64Array(12),
        to = (v, i, x) => {
          blend(J, v, i * 20, M);
          return [0, 1, 2].map(r => M[4 * r] * x[0] + M[4 * r + 1] * x[1] + M[4 * r + 2] * x[2] + M[4 * r + 3]);
        },
        C = w.P[corner];
      const P = T.map(q => ({ ...q, Y: q.I.map((i, k) => to(q.v, i, q.X[k])) })).filter(q => len(sub(q.Y[0], C)) < REACH + 0.04),
        out = qrot(w.R[spine], BEHIND),
        side = unit(cross(out, [0, 1, 0])),
        up = cross(side, out),
        STEP = 0.002,
        map = new Map(); // seen from behind and a little from the side, dot by dot
      for (const q of P) {
        const Z = q.Y.map(y => {
            const d = sub(y, C);
            return [dot(d, side), dot(d, up), dot(d, out)];
          }),
          [a, b, c] = Z,
          area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
        if (Math.abs(area) < 1e-12) continue;
        const lo = k => Math.ceil(Math.min(a[k], b[k], c[k]) / STEP),
          hi = k => Math.floor(Math.max(a[k], b[k], c[k]) / STEP);
        for (let y = lo(1); y <= hi(1); y++)
          for (let x = lo(0); x <= hi(0); x++) {
            const X = x * STEP,
              Y = y * STEP;
            if (Math.hypot(X, Y) > REACH) continue;
            const e = ((X - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (Y - a[1])) / area,
              f = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / area;
            if (e < 0 || f < 0 || e + f > 1) continue;
            const z = a[2] + e * (b[2] - a[2]) + f * (c[2] - a[2]),
              key = x * 1000 + y,
              old = map.get(key);
            if (!old || old[0] < z) map.set(key, [z, q.rib]);
          }
      }
      const bare = [...map.values()].filter(x => x[1]).length * STEP * STEP * 1e4;
      if (process.env.TELL) console.log(name, ex, bare.toFixed(2));
      assert.ok(bare < MOST, `${ex}: ${bare.toFixed(1)} cm2 of ribs show`);
    }
  });
