// Gyms and their history: every change can be taken back, and the equipment decides what is offered.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { L, twoGyms } from './app.mjs';

await L.store.open();
const { S, update } = L.store;
beforeEach(() => {
  update(s => {
    s.gyms = twoGyms();
    s.edits = [];
  });
});
const gym = id => S.gyms.find(g => g.id === id);
const SHARED = 'hall';
const log = () => L.editsOf(SHARED).map(e => [e.field, e.key, e.from, e.to]);

test('every kind of change to a gym, and the way back', () => {
  const g = { ...gym(SHARED), place: 'Here' };
  update(s => {
    s.gyms = [g, ...s.gyms.slice(1)];
  });
  for (const [field, key, to] of [
    ['name', '', 'New name'],
    ['place', '', 'There'],
    ['place', '', null],
    ['part', 'cable', 'gone'],
    ['bar', 'barbell', { part: 'barbell', kg: 15 }],
    ['bar', 'barbell', null],
    ['bar', 'second', { part: 'barbell', kg: 10 }],
    ['empty', 'smith', 12],
    ['ratio', 'cable', 2],
  ]) {
    const was = L.valueOf(gym(SHARED), field, key);
    L.edit(SHARED, field, key, to);
    assert.deepEqual(L.valueOf(gym(SHARED), field, key), to, field);
    assert.equal(gym('home').name, 'Home', 'only this gym');
    const [e] = L.editsOf(SHARED);
    assert.deepEqual([e.field, e.key ?? '', e.from, e.to], [field, key, was, to]);
    assert.ok(L.canUndo(e));
    L.undo(e);
    assert.deepEqual(L.valueOf(gym(SHARED), field, key), was, `${field} is back`);
    const [back, first] = L.editsOf(SHARED);
    assert.deepEqual([back.from, back.to, first.undone], [to, was, true], 'taking it back is in the history too');
    assert.equal(L.canUndo(first), false, 'only once');
  }
  const same = gym(SHARED);
  assert.deepEqual(
    { ...same, bars: [...same.bars].sort((a, b) => a.id.localeCompare(b.id)) },
    { ...g, bars: [...g.bars].sort((a, b) => a.id.localeCompare(b.id)) },
  );
  assert.deepEqual(L.apply(g, 'removed', '', true), g);
  assert.equal(L.valueOf(g, 'removed'), false);
});
test('a change is not taken back when the same thing was changed again', () => {
  L.edit(SHARED, 'part', 'cable', 'gone');
  const [first] = L.editsOf(SHARED);
  update(s => {
    s.edits = s.edits.map(e => ({ ...e, sent: true }));
  });
  L.edit(SHARED, 'part', 'cable', 'here');
  assert.equal(L.canUndo(first), false);
  L.undo(first);
  assert.equal(gym(SHARED).answers.cable, 'here');
  assert.equal(L.canUndo({ ...first, gym: 'gone' }), false);
});
test('typing right after a change was taken back starts from what is there', () => {
  L.edit(SHARED, 'name', '', 'Wrong');
  L.undo(L.editsOf(SHARED)[0]);
  L.edit(SHARED, 'name', '', 'Better');
  assert.deepEqual(log()[0], ['name', undefined, 'Iron Hall', 'Better']);
  L.undo(L.editsOf(SHARED)[0]);
  assert.equal(gym(SHARED).name, 'Iron Hall', 'never the wrong one');
});
test('typing in one field is one change, and none when it ends as it began', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1.8e12 });
  const type = (to, seconds = 0) => {
    t.mock.timers.setTime(Date.now() + seconds * 1000);
    L.edit(SHARED, 'empty', 'smith', to);
  };
  type(1);
  type(12);
  type(125);
  assert.deepEqual(log(), [['empty', 'smith', null, 125]]);
  type(12, 61);
  assert.equal(log().length, 2, 'more than a minute later it is another one');
  type(125, 5);
  assert.deepEqual(log(), [['empty', 'smith', null, 125]]);
  L.edit(SHARED, 'empty', 'hack-squat', 40);
  L.edit(SHARED, 'ratio', 'smith', 2);
  assert.equal(log().length, 3, 'other fields are changes of their own');
  L.edit(SHARED, 'ratio', 'smith', 2);
  L.edit('gone', 'ratio', 'smith', 2);
  assert.equal(log().length, 3, 'nothing changed');
  update(s => {
    s.edits = s.edits.map(e => ({ ...e, sent: true }));
  });
  L.edit(SHARED, 'ratio', 'smith', 3);
  assert.equal(log().length, 4, 'what the server has is not changed any more');
});
test('a gym of one’s own has no history, and a long one is cut at the old end', () => {
  L.edit('home', 'name', '', 'Garage');
  assert.equal(gym('home').name, 'Garage');
  assert.deepEqual(S.edits, []);
  update(s => {
    s.edits = Array.from({ length: 200 }, (_, k) => ({
      id: `e${k}`,
      gym: SHARED,
      field: 'name',
      from: '',
      to: `${k}`,
      at: k,
      sent: true,
    }));
  });
  L.edit(SHARED, 'name', '', 'X');
  assert.equal(S.edits.length, 200);
  assert.deepEqual([S.edits[0].id, S.edits.at(-1).to], ['e1', 'X']);
});
test('what a gym has: the first by its draft, a private one only what was switched on', () => {
  const home = L.inside(gym('home'));
  assert.ok(L.has('dumbbells', home));
  assert.ok(!L.has('cable', home));
  assert.ok(L.has('cable', L.inside(gym(SHARED))));
  assert.ok(!L.has('no-such-part', {}));
  // A new gym like another one has the same.
  const copy = L.STARTS.find(([k]) => k === 'copy')[1](gym('home'));
  assert.deepEqual(Object.keys(copy).sort(), ['band', 'bench', 'dumbbells', 'pull-up-bar']);
  assert.deepEqual(L.STARTS.find(([k]) => k === 'none')[1](), { [L.REST]: 'gone' });
  const parts = new Set([L.REST, ...L.PARTS.map(p => p.id)]);
  for (const [k, f] of L.STARTS)
    assert.ok(
      Object.keys(f(gym('home'))).every(p => parts.has(p)),
      k,
    );
  // What a server says of somebody's gym, also an old one that knows only the name.
  assert.ok(L.has('cable', L.kitOf({ name: 'Old' })) && L.has('cable', L.kitOf(null)));
  assert.ok(!L.has('cable', L.kitOf(gym('home'))));
});
test('bars, plate machines and pulleys of a gym', () => {
  const g = { ...gym(SHARED), answers: L.only(['barbell', 'cable']) };
  assert.deepEqual(
    L.barsIn(g).map(b => b.id),
    ['barbell'],
    'the others are not there',
  );
  const all = { ...g, answers: { barbell: 'here', 'ez-bar': 'here', 'trap-bar': 'here', smith: 'here' } };
  assert.equal(L.barsIn(all).length, 3);
  assert.deepEqual(
    L.barsIn(all, L.exercise('trap-bar-deadlift')).map(b => b.id),
    ['trap-bar'],
  );
  assert.equal(L.barKind(L.exercise('trap-bar-deadlift')), 'trap-bar');
  assert.equal(L.barKind(L.exercise('push-up')), 'barbell');
  assert.ok(L.plateMachines(all).includes('smith') && !L.plateMachines(g).includes('hip-thrust'));
  assert.equal(new Set(L.plateMachines(all)).size, L.plateMachines(all).length);
  assert.ok(L.pulleys(g).includes('cable'));
  assert.deepEqual(L.pulleys(gym('home')), []);
  assert.equal(L.barFor({ ...g, empty: { smith: 9 } }, L.exercise('smith-squat')), 9);
});
test('racks of dumbbells: the usual one, only by 2, and a second one', () => {
  const g = answers => ({ ...gym(SHARED), answers });
  const has = (a, to) => L.dumbbells(g(a), to);
  assert.deepEqual(has({}, 14), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14]);
  assert.deepEqual(has({ [L.RACKS.fine]: 'gone' }, 8), [2, 4, 6, 8]);
  assert.deepEqual(has({ [L.RACKS.fine]: 'gone', [L.RACKS.second]: 'here' }, 8), [2, 2.5, 4, 5, 6, 7.5, 8]);
  assert.equal(L.nextDumbbell(100, true, g({})), 102, 'the rack never ends too early');
  assert.equal(L.nextDumbbell(100, false, g({})), 98);
});
test('in place of what is missing: the same exercise another way first, then the most alike', () => {
  const home = L.inside(gym('home'));
  const bench = L.exercise('bench-press');
  const list = L.substitutes(bench, home);
  assert.ok(list.length > 1);
  assert.ok(list.every(e => !L.missing(e, home).length && e.id !== bench.id));
  const like = list.filter(e => L.baseId(e.id) !== bench.id).map(e => L.nearness(bench, e));
  assert.deepEqual(
    like,
    [...like].sort((a, b) => b - a),
  );
  assert.equal(Math.round(L.likeness(bench, bench) * 1e6), 1e6);
  assert.equal(L.likeness(bench, { muscles: {} }), 0);
  assert.equal(L.possibleAs(bench, L.only(['barbell', 'flat-rack'])), bench);
  assert.equal(L.possibleAs(L.exercise('leg-press'), home), null);
  assert.equal(L.possibleCount(home), L.OFFERED.filter(e => L.possibleAs(e, home)).length);
});

test('instead of a well known exercise a well known one comes first', () => {
  const only = Object.fromEntries(L.PARTS.map(p => [p.id, ['dumbbells', 'bench'].includes(p.id) ? 'here' : 'gone']));
  const three = id => L.substitutes(L.exercise(id), only).slice(0, 3);
  assert.deepEqual(
    three('bench-press').map(e => e.id),
    ['dumbbell-bench-press', 'dumbbell-floor-press', 'incline-dumbbell-press'],
  );
  for (const id of ['bench-press', 'back-squat', 'overhead-press', 'barbell-row', 'barbell-curl', 'skullcrusher'])
    assert.ok(!three(id)[0].rare, `${id}: ${three(id)[0].id}`);
});
test('what is gone from a gym is noticed, what is added is not', () => {
  assert.equal(L.lost({}, { barbell: 'gone' }), false, 'it never was there');
  assert.equal(L.lost({ barbell: 'here' }, {}), true);
  assert.equal(L.lost({ barbell: 'here' }, { barbell: 'here', band: 'here' }), false);
  assert.equal(L.lost({ barbell: 'gone' }, { barbell: 'here' }), false);
  // Equipment somebody named themselves has no line of its own once it is off.
  assert.equal(L.lost({ 'own-part': 'here' }, {}), true);
});
test('where no exercise has the muscle as its main one, one that helps is offered', () => {
  const only = (...ids) => Object.fromEntries(L.PARTS.map(p => [p.id, ids.includes(p.id) ? 'here' : 'gone']));
  const main = e => L.mainMuscle(e);
  const few = L.EXERCISES.filter(e => !e.rare).flatMap(e => {
    const all = L.substitutes(e, only());
    return all.length && all.every(o => (o.muscles[main(e)] ?? 0) < 0.7) ? [[e, all]] : [];
  });
  assert.ok(few.length > 0, 'control: there are such exercises without equipment');
  for (const [e, all] of few) for (const o of all) assert.ok((o.muscles[main(e)] ?? 0) >= 0.3, `${e.id}: ${o.id}`);
});
