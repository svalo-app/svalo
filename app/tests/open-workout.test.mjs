// What the buttons do to the workout that is open, and to the plan before it.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

await L.store.open();
const { S, update } = L.store;
const { actions } = L;
const HOUR = 36e5;
const begin = (on, ...sets) => {
  update(s => {
    s.live = null;
    s.trash = [];
    s.settings.ask = 'never';
  });
  actions.start({ name: 'W', regions: [], items: [{ ex: 'bench-press', sets: sets.length }], ...(on ? { on } : {}) });
  update(s => {
    const [i] = s.live.workout.items;
    i.sets = sets;
    s.live.item = i.id;
    s.live.set = 0;
  });
};
const sets = () => S.live.workout.items[0].sets;

test('a set added after a drop set has the weight of the normal sets', () => {
  begin(0, { kg: 100, n: 5 }, { kg: 100, n: 5 }, { kg: 50, n: 12, drop: true });
  actions.addSet();
  assert.equal(sets().length, 4);
  assert.deepEqual(sets()[3], { kg: 100, n: 5 });
  // One more drop set still goes on from the one on screen.
  update(s => {
    s.live.set = 2;
  });
  actions.addSet(true);
  assert.ok(sets()[3].drop && sets()[3].kg < 50);
});
test('a workout filled in for another day keeps its length when it is thrown away and brought back', () => {
  const on = Date.now() - 72 * HOUR;
  begin(on, { kg: 60, n: 8, done: on + 6e4 });
  update(s => {
    s.live.later.minutes = 45;
  });
  actions.discard();
  const [{ workout }] = S.trash;
  assert.equal(workout.end - workout.start, 45 * 6e4);
  actions.bringBack(workout.id);
  assert.equal(S.mine.find(w => w.id === workout.id).end, on + 45 * 6e4);
});
test('one that was forgotten for a day did not last a day', () => {
  begin(0, { kg: 60, n: 8, done: 1 });
  const start = Date.now() - 24 * HOUR;
  update(s => {
    s.live.workout.start = start;
    sets()[0].done = start + HOUR / 2;
  });
  actions.discard();
  assert.equal(S.trash[0].workout.end, start + HOUR / 2);
});
test('more rest counts from now once the rest is over', () => {
  begin(0, { kg: 60, n: 8 });
  const now = Date.now();
  // A slow computer may take a moment in between, and there is a zero below zero.
  const near = want => assert.ok(Math.abs((S.live.rest.until - Date.now()) / 1000 - want) < 2, `${want}`);
  const resting = until =>
    update(s => {
      s.live.rest = { from: now - 180e3, until, rung: until <= now };
    });
  resting(now - 60e3);
  actions.shiftRest(S.live, 15);
  near(15);
  assert.ok(!S.live.rest.rung, 'it rings again');
  resting(now + 30e3);
  actions.shiftRest(S.live, 15);
  near(45);
  resting(now + 5e3);
  actions.shiftRest(S.live, -15);
  near(0);
});
test('another exercise in a plan does not take over a weight that counts differently, nor words about the old one', () => {
  const d = {
    items: [
      { ex: 'pull-up', sets: 3, ss: 'a' },
      { ex: 'bench-press', sets: 4, ss: 'a', coach: 'Bar to the chest', target: { kg: 100, n: [5, 8] } },
    ],
  };
  L.putInstead(d, 1, 'dumbbell-bench-press');
  assert.deepEqual(d.items[1], { ex: 'dumbbell-bench-press', sets: 4, ss: 'a', target: { n: [5, 8] } });
  assert.equal(d.items[0].ex, 'pull-up');
  const instead = (was, ex, target) => {
    const p = { items: [{ ex: was, sets: 3, target }] };
    L.putInstead(p, 0, ex);
    return p.items[0].target;
  };
  assert.deepEqual(instead('bench-press', 'barbell-curl', { kg: 100, n: [5, 8] }), { n: [5, 8] }, 'nobody curls 100 kg');
  assert.deepEqual(instead('bench-press', 'bench-press~grip:close', { kg: 100, n: [5, 8] }), { kg: 100, n: [5, 8] });
  assert.equal(instead('bench-press', 'plank', { kg: 100, n: [5, 8] }), undefined, '8 reps are not 8 seconds');
});
