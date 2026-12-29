// The deep bends of the arm: muscles side by side at the elbow stay together, nothing folds over itself there, and the shoulder does not sink into the back. See tools/bends.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies } from './common.mjs';
import { skin } from '../src/model.js';
import { Neighbours } from '../src/neighbours.js';
import { sub, cross, dot, len, qaxis, qpart, rad, Q0 } from '../src/math.js';
const pose = (sk, turns) => {
  const q = sk.joints.map(j => (turns[j.name] ? qaxis(...turns[j.name]) : Q0));
  sk.joints.forEach((j, i) => {
    if (j.ease) q[i] = qpart(q[j.ease[0]], j.ease[1]);
  });
  return sk.world(q, [0, 0, 0]);
};
for (const { name, model: m, sk } of bodies) {
  const p = m.parts.find(p => p.lod === 'full' && p.layer === 'muscles'),
    v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength),
    E = sk.p('forearm_r'),
    ids = [];
  for (let i = 0; i < p.vertices; i++)
    if (
      len(
        sub(
          [0, 2, 4].map(k => v.getInt16(i * 20 + k, true) * m.scale),
          E,
        ),
      ) < 0.1
    )
      ids.push(i);
  test(`${name}: no muscle folds over itself in a bent elbow`, () => {
    // seen once: the muscles tore apart and bone showed
    const at = new Map(ids.map((i, k) => [i, k])),
      T = [];
    for (let t = 0; t < p.ibuf.length; t += 3) {
      const c = [0, 1, 2].map(k => at.get(p.ibuf[t + k]));
      if (c.every(k => k !== undefined)) T.push(c);
    }
    for (const [bend, most] of [
      [90, 0.006],
      [120, 0.012],
    ]) {
      const P = skin(m, p, null, pose(sk, { forearm_r: [sk.j('forearm_r').dof.flexion, rad(bend)] }), ids);
      let bad = 0,
        all = 0;
      for (const [a, b, c] of T) {
        const n = cross(sub(P[b].p, P[a].p), sub(P[c].p, P[a].p)),
          size = len(n);
        all += size;
        if (dot(n, P[a].n) < 0 && dot(n, P[b].n) < 0 && dot(n, P[c].n) < 0) bad += size;
      }
      assert.ok(bad / all < most, `${((100 * bad) / all).toFixed(2)}% inside out at ${bend} degrees`);
    }
  });
  test(`${name}: the check of the shoulder in the back is quiet at rest and sees an arm pushed through the side`, () => {
    const N = new Neighbours(m, sk),
      side = N.sides.slice(0, 1),
      worst = w => Math.max(0, ...N.each(w, side)[0].map(x => x.d));
    assert.ok(worst(pose(sk, {})) < 0.0005);
    assert.ok(worst(pose(sk, { upper_arm_r: [[0, 0, 1], rad(90)] })) > 0.008);
  });
}
