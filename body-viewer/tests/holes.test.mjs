// Bodies in the poses that once showed holes: nothing that lies under a muscle may come through it. The whole search over all movements is tools/holes.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Watcher, usual } from '../tools/holes.mjs';

const LARGEST = 24, // dots of 2.5 mm, 1.5 cm2
  POSES = [
    // exercise, version, moments of 60 a second worth looking at
    ['barbell-seated-twist', undefined, [0]],
    ['reverse-plank-with-leg-lift', undefined, 'turn'],
    ['kneeling-rope-crunch', 'heels', 'turn'],
    ['pull-up', 'machine', [0]],
    ['kneeling-overhead-triceps-extension', undefined, [0]],
    ['hanging-oblique-knee-raise', undefined, 'turn'],
  ];
const large = (w, [ex, variant, at]) =>
  w
    .movement([ex, variant], at === 'turn' ? [w.turn([ex, variant])] : at)
    .filter(s => s.kind !== 'bare' && !usual(s) && s.dots > LARGEST)
    .map(s => `${s.ex} on ${s.body}: ${s.kind} ${s.id} ${s.by}, ${s.dots} dots, seen from ${s.yaw}, ${s.pitch}`);

for (const body of ['male', 'female'])
  test(`nothing comes through a muscle that covers it, ${body}`, () => {
    const w = new Watcher(body);
    assert.deepEqual(
      POSES.flatMap(p => large(w, p)),
      [],
    );
  });
test('the search finds holes: the same bodies without drawing deep parts further away', () => {
  const w = new Watcher('male', { flat: true });
  assert.ok(large(w, POSES[1]).length, 'the hole over the shoulder blade in the reverse plank');
});
