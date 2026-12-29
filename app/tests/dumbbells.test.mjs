// Which dumbbells a gym has decides the next weight.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L, twoGyms } from './app.mjs';

const gym = answers => ({ ...twoGyms()[1], answers: { dumbbells: 'here', ...answers } });
const walk = (g, from, up, n) => {
  const out = [];
  for (let kg = from; out.length < n; ) out.push((kg = L.nextDumbbell(kg, up, g)));
  return out;
};
test('dumbbells go by 1 kg up to 10 and by 2 kg after that, unless the gym says otherwise', () => {
  assert.deepEqual(walk(gym(), 7, true, 6), [8, 9, 10, 12, 14, 16]);
  assert.deepEqual(walk(gym(), 14, false, 5), [12, 10, 9, 8, 7]);
  assert.deepEqual(walk(gym({ [L.RACKS.fine]: 'gone' }), 4, true, 5), [6, 8, 10, 12, 14]);
  assert.deepEqual(walk(gym({ [L.RACKS.second]: 'here' }), 10, true, 6), [12, 12.5, 14, 15, 16, 17.5]);
  assert.equal(L.nextDumbbell(1, false, gym()), 0);
  assert.equal(L.nextDumbbell(8.5, true, gym()), 9);
});
test('the gym of a client marks what is missing, and an unknown one marks nothing', () => {
  const e = L.EXERCISES.find(o => o.id === 'dumbbell-fly');
  const { place, ...sent } = gym({ bench: 'here' });
  assert.deepEqual(L.missing(e, L.kitOf(sent)), []);
  assert.deepEqual(L.missing(e, L.kitOf({ ...sent, answers: { dumbbells: 'here' } })), ['bench']);
  for (const old of [{ name: 'Home' }, null, undefined, 'x', { id: 'a', answers: null }])
    assert.ok(L.EXERCISES.every(o => !L.missing(o, L.kitOf(old)).length));
});
test('a drop set takes a dumbbell that is there', () => {
  const e = L.EXERCISES.find(o => o.id === 'dumbbell-fly');
  const drop = (kg, g) => L.lighter(kg, 'pair', undefined, L.weightsFor(e, g));
  assert.equal(drop(9, gym()), 7);
  assert.equal(drop(16, gym()), 12);
  assert.equal(drop(16, gym({ [L.RACKS.second]: 'here' })), 12.5);
  assert.equal(drop(2, gym()), 1);
});
test('the usual rack is the same as in the rule for suggestions', () => {
  const usual = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20];
  assert.deepEqual(L.dumbbells(gym(), 20), usual);
  assert.equal(L.weightsFor(L.exercise('back-squat'), gym()), undefined);
});
