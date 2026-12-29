// Which plates go on each side.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L, olderPhone } from './app.mjs';

const usual = [25, 20, 15, 10, 5, 2.5, 1.25];
const say = (kg, sizes = usual) => {
  const { plates, missing } = L.onEachSide(kg, sizes);
  return `${plates.join('+')}${missing ? ` -${missing}` : ''}`;
};
test('the fewest plates, the biggest first', () => {
  assert.equal(say(40), '25+15');
  assert.equal(say(60), '25+25+10');
  assert.equal(say(41.25), '25+15+1.25');
  assert.equal(say(0), '');
  // The biggest one first would need 20 + 5 + 5 here.
  assert.equal(say(30, [20, 15, 5]), '15+15');
});
test('what cannot be loaded says how much is missing, and never goes over', () => {
  assert.equal(say(41), '25+15 -1');
  assert.equal(say(12, [10, 5]), '10 -2');
  assert.equal(say(3, []), ' -3');
  for (let kg = 0; kg < 200; kg += 0.5) {
    const { plates, missing } = L.onEachSide(kg, usual);
    assert.ok(Math.abs(plates.reduce((a, b) => a + b, 0) + missing - kg) < 1e-6, `${kg}`);
    assert.ok(missing >= 0 && missing < 1.25);
  }
});
test('for the set on the screen: off at first, by the bar, by the gym', async () => {
  await L.store.open();
  olderPhone(L);
  assert.equal(L.platesFor('back-squat', 100, 20), null);
  L.store.update(s => {
    s.settings.plates = { on: true, kinds: {} };
    s.gymId = 'home';
  });
  assert.deepEqual(L.platesFor('back-squat', 100, 20).plates, [25, 15]);
  assert.deepEqual(L.platesFor('back-squat', 100, 10).plates, [25, 20]);
  assert.equal(L.platesFor('back-squat', 20, 20), null, 'the empty bar');
  assert.deepEqual(L.platesFor('machine-chest-press', 50).plates, [25]);
  assert.equal(L.platesFor('dumbbell-bench-press', 30), null);
  L.switchPlate(25);
  assert.deepEqual(L.platesFor('back-squat', 100, 20).plates, [20, 20]);
  L.store.update(s => {
    s.gymId = 'hall';
  });
  assert.deepEqual(L.platesFor('back-squat', 100, 20).plates, [25, 15], 'another gym has its own');
});
