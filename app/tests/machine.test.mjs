// Machines an AI read from a photo: only what is wanted and known reaches the gym, and one undo takes all of it back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

const { chosen, FITS, knownChange, make, partsOf } = L.machine;
await L.store.open();
const row = (field, key, to, more = {}) => ({
  c: { field, key, from: null, to },
  on: true,
  n: field === 'part' ? undefined : to,
  ...more,
});

test('a kind of machine or a number this app does not know is not offered', () => {
  for (const c of [
    { field: 'part', key: 'leg-press', to: 'here' },
    { field: 'empty', key: 'leg-press', to: 47 },
    { field: 'empty', key: 'leg-press', to: 0 },
    { field: 'ratio', key: 'cable', to: 2 },
  ])
    assert.equal(knownChange(c), true, JSON.stringify(c));
  for (const c of [
    { field: 'part', key: 'moon-press', to: 'here' },
    { field: 'part', key: 'leg-press', to: 'gone' },
    { field: 'empty', key: 'leg-press', to: 501 },
    { field: 'empty', key: 'leg-press', to: -1 },
    { field: 'empty', key: 'leg-press', to: 'heavy' },
    { field: 'ratio', key: 'cable', to: 0 },
    { field: 'name', key: 'leg-press', to: 'Mine' },
    { field: 'toString', key: 'leg-press', to: 1 },
  ])
    assert.equal(knownChange(c), false, JSON.stringify(c));
  assert.equal(FITS.ratio(20), true);
});
test('a machine that is left out takes its weight with it, and a corrected number counts', () => {
  const machine = row('part', 'leg-press', 'here');
  const weight = row('empty', 'leg-press', 47, { n: 45 });
  const pulley = row('ratio', 'cable', 2);
  assert.deepEqual(chosen([machine, weight, pulley]), [
    { field: 'part', key: 'leg-press', to: 'here' },
    { field: 'empty', key: 'leg-press', to: 45 },
    { field: 'ratio', key: 'cable', to: 2 },
  ]);
  assert.deepEqual(chosen([{ ...machine, on: false }, weight, pulley]), [{ field: 'ratio', key: 'cable', to: 2 }]);
  assert.deepEqual(chosen([machine, { ...weight, on: false }]), [{ field: 'part', key: 'leg-press', to: 'here' }]);
  assert.equal(partsOf({ changes: [machine.c, weight.c, pulley.c] }).length, 2, 'each part once');
});
test('one undo takes every change back, also what was there before', () => {
  L.store.update(s => {
    s.gyms = [{ ...s.gyms[0], id: 'g', answers: { 'leg-press': 'gone' }, empty: { 'leg-press': 30 }, ratio: {} }];
  });
  const gym = () => L.store.S.gyms.find(g => g.id === 'g');
  const before = structuredClone(gym());
  const undo = make(gym(), [
    { field: 'part', key: 'leg-press', to: 'here' },
    { field: 'empty', key: 'leg-press', to: 47 },
    { field: 'ratio', key: 'cable', to: 2 },
  ]);
  assert.equal(gym().answers['leg-press'], 'here');
  assert.equal(gym().empty['leg-press'], 47);
  assert.equal(gym().ratio.cable, 2);
  undo();
  assert.deepEqual(gym(), before);
});
