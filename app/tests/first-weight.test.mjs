// The first time with a planned weight the app fills in the lower one, and says that it is only recommended.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { another, item, smallStorage } from './app.mjs';

let n = 0;
const target = (a, b) => ({ kg: [a, b], n: [6, 8] });
const planned = { ex: 'bench-press', sets: 3, target: target(60, 70) };
async function app(past = []) {
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const a = await another(`first${n++}`);
  await a.store.open();
  a.store.update(s => {
    Object.assign(s.settings, { language: 'en', lock: 'full' });
    s.mine = past.map((o, k) => ({
      id: `w${k}`,
      name: 'Past',
      start: Date.now() - (k + 2) * 864e5,
      end: Date.now() - (k + 2) * 864e5 + 36e5,
      items: [o],
    }));
  });
  const live = () => a.store.S.live;
  return {
    ...a,
    live,
    begin: (items, later) => a.actions.start({ name: 'Push', regions: [], items }, later, true),
    now: () => live().workout.items.at(-1),
    kg: () =>
      live()
        .workout.items.at(-1)
        .sets.map(q => q.kg),
    marked: () => a.firstWeight.proposed(live(), live().workout.items.at(-1)).length,
  };
}
const did = (ex, kg) => item(ex, { kg, n: 8, bar: 20, done: 1 });

test('the first time every set begins at the lower planned weight, and all are marked', async () => {
  const a = await app();
  a.begin([planned]);
  assert.deepEqual(a.kg(), [60, 60, 60]);
  assert.equal(a.marked(), 3);
});
test('the mark goes with the first set done, or with another weight', async () => {
  const a = await app();
  a.begin([planned]);
  a.actions.tick();
  assert.equal(a.marked(), 0);
  assert.deepEqual(a.kg(), [60, 60, 60]);
  const b = await app();
  b.begin([planned]);
  b.store.update(() => {
    b.now().sets[0].kg = 62.5;
  });
  assert.equal(b.marked(), 2);
});
test('whoever did it before gets their own weight, without a mark, even where it is the same as the planned one', async () => {
  for (const kg of [50, 60]) {
    const a = await app([did('bench-press', kg)]);
    a.begin([planned]);
    assert.deepEqual(a.kg(), [kg, kg, kg]);
    assert.equal(a.marked(), 0);
  }
});
test('without a planned weight it stays open', async () => {
  const a = await app();
  a.begin([{ ex: 'bench-press', sets: 2, target: { n: [6, 8] } }]);
  assert.deepEqual(a.kg(), [null, null]);
  assert.equal(a.marked(), 0);
});
test('a workout that is only written down never gets a weight nobody typed', async () => {
  const a = await app();
  a.begin([planned], true);
  assert.deepEqual(a.kg(), [null, null, null]);
  a.actions.addToWorkout([{ ex: 'back-squat', sets: 1, target: target(80, 90) }]);
  assert.deepEqual(a.kg(), [null]);
  a.store.update(() => a.firstWeight.retarget(a.live(), a.now(), target(70, 80)));
  assert.deepEqual(a.kg(), [null]);
  assert.equal(a.marked(), 0);
});
test('added in the middle and swapped, it is filled in too', async () => {
  const a = await app();
  a.begin([{ ex: 'plank', sets: 1 }]);
  a.actions.addToWorkout([planned]);
  assert.deepEqual([a.kg(), a.marked()], [[60, 60, 60], 3]);
  a.actions.swap(a.now().id, 'bench-press~grip:close');
  assert.deepEqual([a.kg(), a.marked()], [[60, 60, 60], 3]);
});
test('another target takes the recommended weight along, never one that somebody chose', async () => {
  const a = await app();
  a.begin([planned]);
  const to = g => a.store.update(() => a.firstWeight.retarget(a.live(), a.now(), g));
  to(target(50, 55));
  assert.deepEqual(a.kg(), [50, 50, 50]);
  to(undefined);
  assert.deepEqual(a.kg(), [null, null, null]);
  to(target(50, 55));
  a.store.update(() => {
    a.now().sets[0].kg = 45;
  });
  to(target(60, 70));
  assert.deepEqual(a.kg(), [45, 60, 60]);
  a.actions.tick();
  to(target(80, 90));
  assert.deepEqual(a.kg(), [45, 60, 60]);
});
test('never less than the bar, and the most help from a machine', async () => {
  const a = await app();
  a.begin([{ ...planned, target: target(5, 10) }]);
  assert.deepEqual(a.kg(), [20, 20, 20]);
  const b = await app();
  b.begin([{ ex: 'pull-up~help:machine', sets: 1, target: target(20, 30) }]);
  assert.deepEqual([b.kg(), b.marked()], [[30], 1]);
});
test('extra weight at a pull-up is filled in too, and a chosen zero stays', async () => {
  const a = await app();
  a.begin([{ ex: 'pull-up', sets: 2, target: target(10, 15) }]);
  assert.deepEqual([a.kg(), a.marked()], [[10, 10], 2]);
  const to = g => a.store.update(() => a.firstWeight.retarget(a.live(), a.now(), g));
  a.store.update(() => {
    a.now().sets[0].kg = 0;
  });
  to({ kg: [10, 15], n: [3, 5] });
  assert.deepEqual(a.kg(), [0, 10]);
  to({ n: [3, 5] });
  assert.deepEqual(a.kg(), [0, 0]);
});
test('who trains along gets neither the weight nor the mark', async () => {
  const a = await app();
  a.begin([planned]);
  a.actions.invite([{ id: 'p', name: 'Petr' }]);
  const their = a.live().together.people[0];
  assert.deepEqual(
    their.workout.items[0].sets.map(q => q.kg),
    [null, null, null],
  );
  assert.equal(a.firstWeight.proposed(their, their.workout.items[0]).length, 0);
  assert.equal(a.marked(), 3);
});
test('the lock screen says it for the first set only', async () => {
  const a = await app();
  a.begin([planned]);
  assert.deepEqual(
    a.lock.lockPlan(a.store.S).steps.map(s => s.sub),
    ['Set 1 of 3 · recommended: 60 kg with the bar', 'Set 2 of 3', 'Set 3 of 3'],
  );
});
