// A gym whose equipment is not all known: nothing is held back, nothing looks missing, and the list grows from training there.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { done, item, L } from './app.mjs';

await L.store.open();
const { S, update } = L.store;
const { used, learn, CARRIED } = L.gymUsed;
const DAY = 864e5;
const gym = (more = {}) => ({
  id: 'gym-0001',
  name: 'Fitness MadeUp',
  private: false,
  answers: {},
  bars: L.usualBars(),
  empty: {},
  ratio: {},
  rev: 1,
  ...more,
});
const put = g =>
  update(s => {
    s.gyms = [g];
    s.gymId = g.id;
    s.edits = [];
    delete s.settings.myBands;
  });
const now = () => S.gyms[0];
const start = k => L.STARTS.find(s => s[0] === k)[1];
const lacks = (ex, g) => L.missing(L.exercise(ex), L.inside(g));
const trained = (...ex) => ({ id: 'w', name: '', start: 1, gym: 'gym-0001', items: ex.map(e => item(e, done(10, 10, 1))) });
beforeEach(() => put(gym()));

test('unknown holds back no exercise, "nothing is there" holds back all that need something', () => {
  for (const answers of [start('open')(), {}, { [L.REST]: 'here', cable: 'here' }]) {
    const g = gym({ answers });
    assert.equal(L.possibleCount(L.inside(g)), L.OFFERED.length);
    assert.equal(L.has('leg-press', L.stated(g)), false, 'nobody said that it is there');
  }
  const none = gym({ answers: start('none')() });
  assert.deepEqual(lacks('leg-press', none), ['leg-press']);
  assert.deepEqual(lacks('push-up', none), []);
  // Said to be missing is missing, also while the rest is not known.
  assert.deepEqual(lacks('leg-press', gym({ answers: { [L.REST]: 'here', 'leg-press': 'gone' } })), ['leg-press']);
  // Lists from before stay what they were.
  assert.deepEqual(lacks('leg-press', gym({ answers: { cable: 'here' } })), ['leg-press']);
});
test('no machine is asked to be weighed that nobody has seen', () => {
  const g = gym({ answers: { [L.REST]: 'here', 'leg-press': 'here' } });
  assert.deepEqual(
    L.plateMachines(g)
      .concat(L.pulleys(g))
      .filter(p => p !== 'leg-press'),
    [],
  );
  assert.deepEqual(L.barsIn(g), []);
  assert.equal(L.barsIn(g, L.exercise('back-squat')).length, 1, 'a squat has its bar all the same');
});
test('a copy knows as much as its model', () => {
  const copy = start('copy');
  assert.equal(L.isOpen({ answers: copy(gym()) }), true);
  assert.deepEqual(copy(gym({ answers: { [L.REST]: 'here', rack: 'here', rope: 'gone' } })), { rack: 'here', [L.REST]: 'here' });
  assert.deepEqual(copy(gym({ answers: { rack: 'here' } })), { rack: 'here' });
  assert.equal(L.isOpen({ answers: copy(gym({ answers: start('none')() })) }), false);
});
test('the first word about an unknown gym does not say that the rest is missing', () => {
  L.edit('gym-0001', 'part', 'cable', 'here');
  assert.deepEqual(now().answers, { [L.REST]: 'here', cable: 'here' });
  assert.deepEqual(lacks('leg-press', now()), []);
  assert.deepEqual(
    S.edits.map(e => [e.key, e.from, e.to, e.later]),
    [
      [L.REST, null, 'here', undefined],
      ['cable', null, 'here', undefined],
    ],
  );
  L.edit('gym-0001', 'part', L.REST, 'gone');
  assert.deepEqual(lacks('leg-press', now()), ['leg-press']);
});
test('what a finished set needed is offered, once, and only where it is sure', () => {
  const w = trained('leg-press', 'back-squat');
  assert.deepEqual(used(now(), [w]).includes('leg-press'), true);
  assert.deepEqual(used(now(), [{ ...w, gym: 'other' }]), []);
  assert.deepEqual(
    used(now(), [
      { ...w, items: [item('leg-press', done(0, 0))].map(i => ({ ...i, sets: i.sets.map(s => ({ ...s, done: false })) })) },
    ]),
    [],
  );
  assert.deepEqual(used(gym({ answers: { rack: 'here' } }), [w]), [], 'a finished list is left alone');
  for (const answer of ['here', 'gone'])
    assert.equal(used(gym({ answers: { [L.REST]: 'here', 'leg-press': answer } }), [w]).includes('leg-press'), false);
  // Every exercise: never a part when another would have done.
  for (const e of L.EXERCISES)
    for (const p of used(now(), [trained(e.id)]))
      assert.ok(
        e.needs.some(n => n.length === 1 && n[0] === p),
        `${e.id}: ${p}`,
      );
  const band = L.EXERCISES.find(e => e.needs.some(n => n.length === 1 && n[0] === 'band')).id;
  assert.deepEqual(used(now(), [trained(band)]).includes('band'), true);
  assert.ok(CARRIED.includes('band'), 'but not chosen');
  update(s => {
    s.settings.myBands = true;
  });
  assert.equal(used(now(), [trained(band)]).includes('band'), false, 'their own bands say nothing about the gym');
});
test('what was learned goes out days later, all at once, and taken back it was never there', () => {
  const at = Date.now();
  const back = learn('gym-0001', ['leg-press', 'cable'], at);
  assert.equal(S.edits.length, 3);
  const [one] = S.edits;
  assert.ok(S.edits.every(e => e.later === one.later && e.later >= at + DAY && e.later <= at + 4 * DAY));
  // The id goes to everybody and begins with a moment: not with that of the training
  assert.ok(S.edits.every(e => Number.parseInt(e.id.slice(0, 8), 36) === Math.floor(e.later)));
  back();
  assert.deepEqual(now().answers, { [L.REST]: 'here' });
  assert.deepEqual(
    S.edits.map(e => e.key),
    [L.REST],
  );
  // Said by hand meanwhile: that goes at once, and does not close the gym for others.
  L.edit('gym-0001', 'part', 'rope', 'here');
  assert.ok(S.edits.every(e => !e.later));
  // Learned, and then found to be wrong.
  learn('gym-0001', ['leg-press'], at);
  L.edit('gym-0001', 'part', 'leg-press', 'gone');
  assert.deepEqual(
    S.edits.filter(e => e.key === 'leg-press').map(e => [e.from, e.to, !!e.later]),
    [[null, 'gone', false]],
  );
  // In a private gym nobody else hears anything.
  put(gym({ private: true }));
  learn('gym-0001', ['leg-press'])();
  assert.deepEqual([now().answers, S.edits], [{ [L.REST]: 'here' }, []]);
});
test('a code for the wall says that there may be more', () => {
  const { wallCode, readWall } = L.gymWall;
  assert.equal(L.isOpen(readWall(wallCode(gym({ answers: { [L.REST]: 'here', cable: 'here' } }))).gym), true);
  assert.deepEqual(
    readWall(wallCode(gym({ answers: { [L.REST]: 'here', cable: 'here' } }))).gym.answers,
    L.only(['cable', L.REST]),
  );
  assert.deepEqual(readWall(wallCode(gym({ answers: { cable: 'here' } }))).gym.answers, L.only(['cable']));
});
test('the list of a gym shows what the gym has, not the bands somebody brings along', () => {
  put(gym({ answers: { rack: 'here' } }));
  update(s => {
    s.settings.myBands = true;
  });
  assert.equal(L.has('band', L.store.here()), true);
  assert.equal(L.has('band', L.stated(now())), false);
});
