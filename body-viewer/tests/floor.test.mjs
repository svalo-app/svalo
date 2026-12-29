// Weights that start on the floor must reach it. Four deadlifts once hung up to 18 cm above it, and no other check saw that.
import test from 'node:test';
import assert from 'node:assert/strict';
import { json, bodies } from './common.mjs';
import { solve } from '../src/solver.js';
import { props } from '../src/props.js';
import { pick } from '../src/exercises.js';
import { frame, frames } from '../src/timing.js';
import { sub, len } from '../src/math.js';
const D = json('data/exercises.json');
D.timing = json('data/timing.json');
/** The lowest point of any plate or bell in one repetition, in metres above the floor. */
function lowest(sk, ex) {
  let low = Infinity;
  const n = frames(ex);
  for (let k = 0; k < n; k += 3) {
    const { t, x } = frame(ex, k);
    for (const e of props(sk, ex, solve(sk, ex, t, x)))
      if (e.kind === 'tube' && (e.m === 'plate' || e.m === 'weight' || e.m === 'bell')) {
        const d = sub(e.b, e.a),
          up = d[1] / len(d);
        low = Math.min(low, Math.min(e.a[1], e.b[1]) - e.r * Math.sqrt(1 - up * up));
      }
  }
  return low;
}
// the height is one for both bodies, so the smaller one may end a little higher
const FROM_FLOOR = [
  'pendlay-row',
  'deadlift:conventional',
  'deadlift:sumo',
  'deadlift:trap-bar',
  'snatch-grip-deadlift',
  'deficit-deadlift',
  'suitcase-deadlift',
  'gorilla-row',
  'smith-deadlift',
  'barbell-sumo-deadlift-high-pull',
  'kettlebell-sumo-high-pull',
  ['kettlebell-deadlift', 25],
];
for (const row of FROM_FLOOR) {
  const [name, most] = [row, 20].flat();
  test(`${name} starts from the floor`, () => {
    for (const { name: body, sk } of bodies) {
      const mm = lowest(sk, pick(D, ...name.split(':'))) * 1000;
      assert.ok(mm < most && mm > -10, `${body}: ${mm.toFixed(0)} mm`);
    }
  });
}
