// Exercises done with weights or without: 0 kg is one's own weight.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

await L.store.open();
const { make } = L.actions;
const gym = answers =>
  L.store.update(s => {
    s.gyms = [{ ...s.gyms[0], id: 'g', answers }];
    s.gymId = 'g';
  });
const NOTHING = { dumbbells: 'gone', kettlebells: 'gone' };

test('where nothing can be held they begin with 0 kg, elsewhere the weight is asked for', () => {
  gym(NOTHING);
  for (const ex of [
    'forward-lunge',
    'reverse-lunge',
    'step-up',
    'floor-split-squat',
    'split-squat',
    'sumo-squat',
    'patrick-step-up',
  ])
    assert.ok(
      make(ex).sets.every(s => s.kg === 0),
      ex,
    );
  assert.equal(make('dumbbell-curl').sets[0].kg, null, 'a curl without a weight is none');
  gym({ dumbbells: 'here' });
  assert.equal(make('forward-lunge').sets[0].kg, null);
});
test('a template with a lunge that is no longer offered still begins as the last time', () => {
  const set = { kg: 6, n: 14, done: 1 };
  const was = {
    id: 'w1',
    name: 'Legs',
    start: 1e12,
    end: 1e12 + 36e5,
    items: [{ id: 'i', ex: 'bodyweight-forward-lunge', sets: [set] }],
  };
  L.store.update(s => {
    s.mine = [was];
  });
  const now = make('bodyweight-forward-lunge');
  assert.deepEqual([now.ex, now.sets[0].kg, now.sets[0].n], ['bodyweight-forward-lunge', 6, 14]);
  assert.deepEqual(L.store.logged()[0].items[0].sets, [set], 'and the old workout is as it was');
});
