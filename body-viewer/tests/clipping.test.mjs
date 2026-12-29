// The clipping check itself: does it find faults that people saw? Each one is a pose from an older version, or a piece of equipment put in the wrong place. The whole library is checked by tools/clip.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { json } from './common.mjs';
import { pick } from '../src/exercises.js';
import { load, measure, allowed } from '../tools/clip.mjs';
const D = json('data/exercises.json'),
  B = load('male');
D.timing = json('data/timing.json');
const found = (id, v, change) => {
  const ex = structuredClone(pick(D, id, v));
  change?.(ex);
  return Object.entries(measure(B, ex))
    .filter(([what, { d }]) => d * 1000 > allowed(what, id, v)[0])
    .map(([what]) => what);
};
const FAULTS = [
  [
    'dumbbell-fly',
    'flat',
    'the dumbbells meet above the chest',
    ex => {
      ex.arms.abduction = [2, 86];
    },
    /dumbbells in the other dumbbells/,
  ],
  [
    'ghd-hip-extension',
    undefined,
    'the pad is too high',
    ex => {
      ex.props[0].y = 0.07;
    },
    /(trunk|thigh) in ghd pad/,
  ],
  [
    'ghd-hip-extension',
    undefined,
    'the body floats over the pad',
    ex => {
      ex.props[0].y = 0.2;
    },
    /ghd pad/,
  ],
  [
    'smith-squat',
    undefined,
    'the frame of the machine moves with the bar',
    ex => {
      delete ex.arms.rail;
    },
    /smith stand moves/,
  ],
  [
    'concentration-curl',
    undefined,
    'the dumbbell goes through the shin',
    ex => {
      ex.arms.thumb = { x: -1 };
    },
    /shin in dumbbells/,
  ],
];
for (const [id, v, name, change, want] of FAULTS)
  test(`${id}: ${name}`, () => {
    assert.deepEqual(found(id, v), [], 'clean as delivered');
    const got = found(id, v, change);
    assert.ok(
      got.some(w => want.test(w)),
      `not found, only: ${got}`,
    );
  });
test('every allowed contact has a depth and a reason, and none is a blank cheque', () => {
  for (const r of json('data/contact.json').meant) {
    assert.ok(r.why?.length > 10, r.what);
    assert.ok(r.mm > 0 && (r.mm <= 50 || r.in), r.what);
  }
});
