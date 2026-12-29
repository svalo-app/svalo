// Movements and the body map against saved numbers: shows what a change to the solver, a body or the data moved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies, baseline, json } from './common.mjs';
import { motion, map } from './snapshot.mjs';
import { len, sub } from '../src/math.js';
import { solve } from '../src/solver.js';
import { pick, all } from '../src/exercises.js';
const MM = 2; // a joint may move this far before the test reports it
const old = baseline('motion.json');
for (const b of bodies)
  test(`${b.name}: movements are where they were`, () => {
    const now = motion(b),
      then = old?.[b.name];
    assert.ok(then, 'nothing saved for this body yet; look at it, then run npm run accept');
    const moved = [];
    for (const [ex, frames] of Object.entries(now)) {
      if (!then[ex]) {
        moved.push(`${ex}: new`);
        continue;
      }
      let worst = 0,
        what = '';
      frames.forEach((f, i) => {
        for (const [j, p] of Object.entries(f)) {
          const d = 1000 * len(sub(p, then[ex][i][j]));
          if (d > worst) {
            worst = d;
            what = `${j} at ${['the start', 'a quarter', 'half', 'three quarters'][i] + (i ? ' of the time' : '')}`;
          }
        }
      });
      if (worst > MM) moved.push(`${ex}: ${what} moved ${worst.toFixed(0)} mm`);
    }
    for (const ex of Object.keys(then)) if (!now[ex]) moved.push(`${ex}: gone`);
    assert.equal(moved.length, 0, moved.join('\n') + '\nIf that was meant, look at the pictures, then run npm run accept');
  });
test('body map gives the saved numbers', () => assert.deepEqual(map(), baseline('map.json')));
test('every exercise is complete', () => {
  const D = json('data/exercises.json'),
    R = json('data/references.json'),
    M = json('data/muscles.json').groups;
  for (const e of D.exercises) {
    assert.ok(R.exercises[e.id]?.length, e.id + ' has no reference');
    assert.equal(e.phases.length, 4);
    for (const v of e.variants ? Object.values(e.variants) : [e]) {
      const load = v.load || e.load;
      assert.ok(load, e.id);
      for (const [m, x] of Object.entries(load)) {
        assert.ok(M[m], `${e.id}: unknown muscle ${m}`);
        assert.ok(x > 0 && x <= 1);
      }
    }
  }
});
test('a body that moves to its hands does not snap to another answer at the ends', () => {
  // ring triceps extension, female, dived 30 cm at the very turning point on rig 1.2.0
  const D = json('data/exercises.json'),
    bad = [];
  D.timing = json('data/timing.json');
  for (const { name, sk } of bodies)
    for (const [id, v] of all(D)) {
      const ex = pick(D, id, v);
      if (!ex.arms.fit || v === 'negatives') continue;
      for (const [a, b] of [
        [0, 0.01],
        [0.99, 1],
      ]) {
        const [p, q] = [a, b].map(t => {
            const s = solve(sk, ex, t);
            return sk.world(s.q, s.root).P;
          }),
          d = Math.max(...p.map((c, j) => Math.hypot(...c.map((x, k) => x - q[j][k]))));
        if (d > 0.05) bad.push(`${name} ${id} ${v || ''} ${(d * 1000).toFixed(0)} mm between ${a} and ${b}`);
      }
    }
  assert.deepEqual(bad, []);
});
