// Versions of an exercise, and what a person does with exercises of their own.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { L } from './app.mjs';

await L.store.open();
const { S, update } = L.store;
const row = { id: 'own-abcdef123', name: 'Meadows row', load: 'plates', needs: [], muscles: { lats: 0.9 } };
beforeEach(() => {
  L.store.hush();
  update(s => {
    s.own = [row, { ...row, id: 'own-abcdef124', name: 'Other' }];
  });
});
/** The first exercise of ours that offers this choice, and its version. */
const withChoice = (group, value, fits = () => true) => {
  const e = L.EXERCISES.find(
    o => fits(o) && L.choices(o).some(g => g.id === group && g.values.includes(value) && g.values[0] !== value),
  );
  assert.ok(e, `${group}: ${value}`);
  return [e, L.exercise(L.versionId(e, { [group]: value }))];
};
const legs = e => ['quads', 'hamstrings', 'glutes'].some(m => (e.muscles[m] ?? 0) >= 0.7);

test('what a choice changes about an exercise', () => {
  const [, one] = withChoice('sides', 'one side', e => e.load === 'pair' && !legs(e) && !e.sides);
  assert.deepEqual([one.sides, one.load], [true, 'single'], 'one arm, one dumbbell');
  const [, held] = withChoice('rep', 'hold still', e => !e.timed && e.negatives);
  assert.deepEqual([held.timed, held.negatives], [true, undefined]);
  const [, slow] = withChoice('rep', 'pause', e => !e.timed);
  assert.equal(slow.timed, undefined);
  const [on, back] = withChoice('load', 'on the back', e => e.load === 'pair');
  assert.equal(back.load, 'barbell');
  assert.deepEqual(back.needs.slice(0, 2), [['barbell'], ['rack']]);
  assert.ok(back.needs.length > on.needs.length && !on.needs.flat().includes('barbell'), 'and ours is not changed');
  const [, front] = withChoice('load', 'held in front of the chest', e => e.load === 'pair');
  assert.equal(front.load, 'single');
  const [, band] = withChoice('help', 'band', e => e.load === 'body');
  assert.deepEqual([band.aided, band.banded, band.negatives], [true, true, undefined]);
  assert.ok(band.needs.some(n => n.includes('band')));
  const [, box] = withChoice('help', 'feet on a box', e => e.load === 'body' && e.id !== 'inverted-row');
  assert.deepEqual([box.aided, box.banded], [true, undefined]);
  const row = L.exercise('inverted-row~help:feet on a box');
  assert.equal(row.aided, undefined, 'feet up make this one harder');
  const [, machine] = withChoice('help', 'machine');
  assert.deepEqual([machine.helped, machine.aided], [true, undefined]);
  assert.ok(machine.needs.some(n => n.includes('assist-machine')) && !machine.needs.flat().includes('pull-up-bar'));
});
test('the usual choice is no version, and a choice an exercise does not have is dropped', () => {
  const e = L.exercise('pull-up');
  const usual = Object.fromEntries(L.choices(e).map(g => [g.id, g.values[0]]));
  assert.equal(L.versionId(e, usual), 'pull-up');
  assert.equal(L.versionId(e, { ...usual, tempo: 'fast' }), 'pull-up');
  assert.ok(L.hasVersions(e));
  assert.equal(L.withHelp(e, 'pull-up~grip:wide', 'band'), 'pull-up~grip:wide~help:band');
  assert.equal(L.withHelp(e, 'pull-up~help:band', ''), 'pull-up');
  assert.equal(L.withHelp(L.exercise('back-squat'), 'back-squat', 'band'), null);
  assert.equal(L.withMachine(e, 'pull-up~grip:wide'), 'pull-up~grip:wide~help:machine');
  assert.equal(L.withMachine(e, 'pull-up~help:band'), null, 'it has help already');
  assert.equal(L.versionText('pull-up~grip:wide~help:band'), 'Wide grip, band help');
  assert.equal(L.versionText('pull-up'), '');
});
test('a hold has records of its own, another tempo does not', () => {
  const e = L.EXERCISES.find(
    o => !o.timed && ['hold still', 'pause'].every(v => L.choices(o).some(g => g.id === 'rep' && g.values.includes(v))),
  );
  const held = L.versionId(e, { rep: 'hold still' });
  assert.equal(L.recordId(e, held), held);
  assert.equal(L.recordId(e, L.versionId(e, { rep: 'pause' })), e.id);
});

test('one of your own is changed alone, and its name leads to no other', () => {
  L.made.change(row.id, o => ({ ...o, name: 'New' }));
  assert.deepEqual(
    S.own.map(o => o.name),
    ['New', 'Other'],
  );
  assert.equal(L.made.mineOf(row.id).name, 'New');
  assert.equal(L.made.mineOf('own-notmine1'), undefined);
});
test('joining to one of ours is offered back', () => {
  L.made.join(row, L.exercise('t-bar-row'));
  assert.deepEqual(
    S.own.map(o => o.now),
    ['t-bar-row', undefined],
  );
  L.store.toast.undo();
  assert.ok(!('now' in S.own[0]));
});
test('equipment of your own stands in the gyms you say, once', () => {
  L.made.setOther(row.id, 'a', true);
  assert.equal(S.own[0].other, undefined, 'there is none');
  update(s => {
    s.own = [
      { ...row, other: { name: 'Sled', gyms: ['b'] } },
      { ...row, id: 'own-abcdef124', other: { name: 'Gone', gyms: ['a'] }, old: true },
      { ...row, id: 'own-abcdef125', other: { name: 'Joined', gyms: ['a'] }, now: 't-bar-row' },
    ];
  });
  L.made.setOther(row.id, 'a', true);
  L.made.setOther(row.id, 'a', true);
  assert.deepEqual(S.own[0].other, { name: 'Sled', gyms: ['b', 'a'] });
  const list = gym => L.made.otherIn(gym).map(o => [o.name, o.on]);
  assert.deepEqual([list('a'), list('c')], [[['Sled', true]], [['Sled', false]]]);
  L.made.setOther(row.id, 'b', false);
  assert.deepEqual(list('b'), [['Sled', false]]);
});
test('as the rest of the app sees it: seconds, sides, body weight and nothing to count', () => {
  const as = more => L.asExercise({ ...row, ...more });
  assert.deepEqual([as({ timed: true }).timed, as({ sides: true }).sides, as({ old: true }).retired], [true, true, true]);
  assert.equal(as({ lifts: true, load: 'body' }).lifts, true);
  assert.equal(as({ lifts: true }).lifts, undefined, 'only with body weight');
  assert.equal(as({ muscles: {} }).light, true);
  assert.equal(as({}).light, undefined);
  assert.equal(L.soundOwn({ ...row, muscles: { lats: 1 } }), true);
  assert.equal(L.soundOwn({ ...row, muscles: { lats: 0 } }), false);
  assert.equal(L.soundOwn({ ...row, other: { gyms: [] } }), false);
});

const ids = L.OFFERED.map(e => e.id);
const best = typed => [...L.find(typed, ids)].sort((a, b) => b[1] - a[1] || L.fame(a[0]) - L.fame(b[0])).map(([id]) => id);
test('searching: joined words, short names, a slip of the finger, and nothing for nothing', () => {
  assert.equal(best('benchpress')[0], 'bench-press');
  assert.equal(best('db curl')[0], 'dumbbell-curl');
  assert.equal(best('pullups')[0], 'pull-up');
  for (const slip of ['deadlfit', 'deadlit', 'deadliift', 'deaflift']) assert.equal(best(slip)[0], 'deadlift', slip);
  assert.deepEqual(best('zzzzzz'), []);
  assert.deepEqual(best('dxp'), [], 'three letters are too few to guess from');
  assert.equal(best('the bench press')[0], 'bench-press');
  assert.equal(L.find('', ids).size, ids.length, 'nothing typed: everything');
  for (const [a, b] of [
    ['squat', 'squat'],
    ['squat', 'suqat'],
    ['squat', 'squt'],
    ['squat', 'squaat'],
    ['squat', 'sqaat'],
  ])
    assert.ok(L.near(a, b) && L.near(b, a), `${a} ${b}`);
  for (const [a, b] of [
    ['squat', 'sq'],
    ['squat', 'tauqs'],
    ['squat', 'suqta'],
  ])
    assert.ok(!L.near(a, b), `${a} ${b}`);
  assert.equal(L.renown('bench-press'), 1);
  assert.equal(L.renown('nobody-knows-it'), 0);
});
test("a less common exercise stands after the others and after the person's own, its versions right behind it", () => {
  assert.ok(L.fame('meadows-row') > L.fame('own-1'));
  assert.ok(L.fame('own-1') > L.fame('decline-bench-press'));
  assert.equal(L.renown('meadows-row'), 0);
  assert.ok(L.fame('neutral-grip-pull-up') < L.fame('own-1'), 'a well known new one keeps its place');
});
