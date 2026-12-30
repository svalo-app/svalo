// The made-up set for somebody new: who is offered it, that it is counted as a real one, and that it leaves nothing behind.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { done, item, L } from './app.mjs';

const { store } = L;
const { FIRST, TRY, countsWords, offered, seen, whatItDid } = L.try;
await store.open();
const set = (more = {}) =>
  store.update(s => {
    Object.assign(s, L.fresh(), more);
  });
beforeEach(() => set());
const real = (kg, n, rir, times) =>
  L.musclesOf([item(TRY, ...Array.from({ length: times }, () => done(kg, n, rir)))], {}, Date.now());

test('offered until somebody tried it, put it away or trained', () => {
  assert.ok(offered());
  seen();
  assert.ok(!offered());
  const w = { id: 'a', name: 'a', start: 1, end: 2, items: [item(TRY, done(60, 8, 2))] };
  set({ mine: [w] });
  assert.ok(!offered());
  // Only on this phone: on the next one the workouts say that nobody is new.
  const [own, device] = L.split(L.fresh()).map(p => p.body);
  assert.ok(!('trySeen' in own) && 'trySeen' in device);
  assert.ok(!L.fresh().settings.trySeen);
});
test('the set is counted as a real one, for every answer', () => {
  for (const n of [1, 5, 10, 30])
    for (const rir of [0, 1, 2, 3, 5])
      for (const times of [1, 3, 6]) {
        const { sets, colours } = whatItDid({ ...FIRST, n, rir }, times);
        assert.deepEqual(sets, real(FIRST.kg, n, rir, times), `${n} reps, ${rir} left, ${times} sets`);
        assert.ok(Object.values(colours).every(v => v >= 0 && v <= 1));
      }
});
test('more sets like it colour more, and an easy one counts less', () => {
  const chest = (rir, times) => whatItDid({ ...FIRST, rir }, times);
  assert.ok(chest(2, 3).colours.chest > chest(2, 1).colours.chest);
  assert.ok(chest(5, 1).sets.chest < chest(2, 1).sets.chest);
  assert.equal(chest(0, 1).sets.chest, chest(2, 1).sets.chest);
  assert.notEqual(countsWords({ ...FIRST, rir: 2 }), countsWords({ ...FIRST, rir: 5 }));
});
test('the next time follows the answer', () => {
  const next = rir => whatItDid({ ...FIRST, rir }, 1).next[0];
  assert.match(next(2), /11/);
  assert.notEqual(next(0), next(2));
  // From one set nobody is sent to a heavier weight.
  assert.ok(![0, 1, 2, 3, 5].some(r => /42/.test(next(r))));
});
test('nothing of it is kept', () => {
  const before = JSON.stringify(store.S);
  whatItDid({ ...FIRST, rir: 2 }, 6);
  assert.equal(JSON.stringify(store.S), before);
});
