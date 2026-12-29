// The trapezius follows joints that are mixed beforehand, so that its fibres run on smoothly when the shoulder blade moves. See tools/even.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies, json } from './common.mjs';
import { joints, blend } from '../src/model.js';
import { solve } from '../src/solver.js';
import { pick } from '../src/exercises.js';
import { Solid } from '../src/solid.js';
const D = json('data/exercises.json');
for (const { name, model: m, sk } of bodies) {
  test(`${name}: mixes are sound`, () => {
    assert.ok(m.mixes?.length, 'run node tools/even.mjs');
    assert.ok(m.joints.length + m.mixes.length <= 256, 'the number of a joint has one byte');
    for (const l of m.mixes) {
      assert.ok(l.every(([j, s]) => j < m.joints.length && s > 0));
      assert.ok(Math.abs(l.reduce((a, x) => a + x[1], 0) - 1) < 0.01);
    }
  });
  test(`${name}: neighbouring points of the trapezius move alike with raised arms`, () => {
    const p = m.parts.find(p => p.lod === 'full' && p.layer === 'muscles'),
      v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength),
      cells = new Set(m.structures.filter(s => /^trapezius/.test(s.id)).map(s => s.cell)),
      M = new Map(),
      at = i => [0, 2, 4].map(k => v.getInt16(i * 20 + k, true) * m.scale);
    for (const id of ['dead-hang', 'overhead-press', 'lateral-raise']) {
      const ex = pick(D, id),
        s = solve(sk, ex, id === 'dead-hang' ? 0 : 1),
        J = joints(m, sk.world(s.q, s.root)),
        out = [];
      M.clear();
      const of = i => {
        let x = M.get(i);
        if (!x) M.set(i, (x = blend(J, v, i * 20, new Float64Array(12))));
        return x;
      };
      for (let t = 0; t < p.ibuf.length; t += 3)
        if (cells.has(v.getUint16(p.ibuf[t] * 20 + 6, true)))
          for (const [a, b] of [
            [0, 1],
            [1, 2],
            [2, 0],
          ]) {
            const i = p.ibuf[t + a],
              j = p.ibuf[t + b],
              x = at(i),
              y = at(j),
              d = x.map((c, k) => (c + y[k]) / 2),
              A = of(i),
              B = of(j),
              l = Math.max(0.004, Math.hypot(...x.map((c, k) => c - y[k])));
            let e = 0;
            for (let r = 0; r < 3; r++) {
              let c = A[4 * r + 3] - B[4 * r + 3];
              for (let k = 0; k < 3; k++) c += (A[4 * r + k] - B[4 * r + k]) * d[k];
              e += c * c;
            }
            out.push(Math.sqrt(e) / l);
          }
      out.sort((a, b) => b - a);
      const n = Math.ceil(out.length * 0.05),
        worst = out.slice(0, n).reduce((a, x) => a + x, 0) / n;
      assert.ok(worst < 1, `${id}: ${worst.toFixed(2)}`);
      if (process.env.TELL) console.log(name, id, worst.toFixed(2));
    }
  });
  test(`${name}: the clipping check knows every joint that carries the body`, () => {
    const S = new Solid(m, sk);
    let lost = 0;
    for (const k of S.part) if (k < 0) lost++;
    assert.equal(lost, 0, `${lost} points belong to no part of the body`);
  });
}
