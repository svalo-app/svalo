// The body weight: when it is asked for, which workouts a new one changes, and what is said while nobody typed one.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { done, item, L } from './app.mjs';

const DAY = 864e5;
const { store } = L;
const { update } = store;
const { asksWeight, weigh, weighBack, skipWeight, stopAsking } = L.weigh;
const now = Date.now();
await store.open();
const pull = (id, start, more) => ({ id, name: id, start, end: start + 1000, items: [item('pull-up', done(0, 8, 2))], ...more });
const squat = (id, start, more) => ({ ...pull(id, start, more), items: [item('back-squat', done(100, 8, 2))] });
const set = (settings, more = {}) =>
  update(s => {
    Object.assign(s, L.fresh(), more);
    s.settings = { ...L.fresh().settings, ...settings };
  });
const known = { bodyKg: 82, bodyAt: now - 5 * DAY };
/** Two hours go by. */
const later = () =>
  update(s => {
    s.settings.bodyAt -= 72e5;
  });
beforeEach(() => set({}));

test('asked only where an exercise lifts the body and the weight is missing or older than four weeks', () => {
  assert.ok(asksWeight(pull('a', now)), 'never typed');
  assert.ok(!asksWeight(squat('b', now)), 'nothing needs it');
  assert.ok(!asksWeight({ ...pull('c', now), items: [item('push-up', done(0, 8, 2))] }), 'push-ups count reps');
  set(known);
  assert.ok(!asksWeight(pull('a', now)));
  set({ ...known, bodyAt: now - 27.9 * DAY });
  assert.ok(!asksWeight(pull('a', now)));
  set({ ...known, bodyAt: now - 28.1 * DAY });
  assert.ok(asksWeight(pull('a', now)));
  assert.ok(asksWeight({ ...pull('a', now), items: [item('dip', done(0, 8))] }));
  // From before the day was saved: known, but of unknown age.
  set({ bodyKg: 82 });
  assert.ok(asksWeight(pull('a', now)));
  set({ weighAsk: false });
  assert.ok(!asksWeight(pull('a', now)));
});
test('in a gym with a scale at every workout: from the start, or only once it is over', () => {
  set({ ...known, weighAt: { hall: 'start', cellar: 'end' } });
  const at = (gym, after) => asksWeight(squat('a', now, { gym }), after);
  assert.deepEqual([at('hall'), at('hall', true)], [true, true]);
  assert.deepEqual([at('cellar'), at('cellar', true)], [false, true]);
  assert.deepEqual([at('other'), at('other', true)], [false, false]);
  // Pull-ups do not bring the question forward.
  set({ weighAt: { cellar: 'end' } });
  assert.ok(!asksWeight(pull('a', now, { gym: 'cellar' })));
});
test('not twice, not after "not in this workout", and not about another day', () => {
  set({ ...known, weighAt: { hall: 'start' } });
  const w = squat('a', now, { gym: 'hall' });
  skipWeight('a');
  assert.ok(!asksWeight(w) && !asksWeight(w, true));
  assert.ok(asksWeight({ ...w, id: 'b' }));
  weigh(83);
  assert.ok(!asksWeight({ ...w, id: 'b' }));
  set({ ...known, weighAt: { hall: 'end' } });
  const past = squat('p', now - 2 * DAY, { gym: 'hall' });
  assert.ok(!asksWeight(past, true), 'written down two days later');
});
test('"do not ask" switches off only what asked', () => {
  set({ ...known, weighAt: { hall: 'start', cellar: 'end' } });
  stopAsking(squat('a', now, { gym: 'hall' }));
  assert.deepEqual([store.S.settings.weighAt, store.S.settings.weighAsk], [{ cellar: 'end' }, true]);
  stopAsking(squat('a', now, { gym: 'hall' }));
  assert.deepEqual([store.S.settings.weighAt, store.S.settings.weighAsk], [{ cellar: 'end' }, false]);
});
test('a new weight counts for the running workout and never for older ones', () => {
  const old = pull('old', now - DAY, { bodyKg: 85 });
  const live = { workout: { ...pull('live', now), end: undefined }, item: 'pull-up', set: 0 };
  set(known, { mine: [old], live });
  weigh(81);
  assert.equal(store.S.live.workout.bodyKg, 81);
  assert.equal(store.S.mine[0], old);
  assert.equal(store.S.settings.bodyKg, 81);
  // A workout that is being corrected, or written down for another day, keeps its own.
  for (const more of [{ was: old }, { later: { minutes: 60 } }]) {
    set(known, { mine: [old], live: { workout: { ...old }, item: 'pull-up', set: 0, ...more } });
    weigh(81);
    assert.equal(store.S.live.workout.bodyKg, 85);
  }
});
test('typed after the workout it goes into that one, and undo takes everything back', () => {
  const w = pull('w', now - 1000, { bodyKg: 82 });
  const other = pull('o', now - DAY, { bodyKg: 82 });
  set(known, { mine: [w, other] });
  const undo = weighBack(80.5, 'w');
  assert.deepEqual(
    store.S.mine.map(o => o.bodyKg),
    [80.5, 82],
  );
  undo();
  assert.deepEqual(
    store.S.mine.map(o => o.bodyKg),
    [82, 82],
  );
  assert.deepEqual([store.S.settings.bodyKg, store.S.settings.bodyAt], [82, known.bodyAt]);
  // Also from nothing back to nothing.
  const bare = pull('w', now - 1000);
  set({}, { mine: [bare] });
  weighBack(70, 'w')();
  assert.ok(!('bodyKg' in store.S.mine[0]));
  assert.ok(!L.knows(store.S.settings));
});
test('workouts without a weight keep the one they were judged with', () => {
  const loaded = pull('l', now - 40 * DAY);
  set(known, { mine: [loaded] });
  assert.equal(L.bodyIn(loaded), 82);
  weigh(76);
  assert.equal(L.bodyIn(loaded), 82);
  weigh(74);
  assert.equal(L.bodyIn(loaded), 82);
  assert.ok(!('bodyKg' in store.S.mine[0]), 'the workout itself is not rewritten');
});
test('80 kg that nobody typed: the first weight takes its place, also in workouts that had it', () => {
  const guess = pull('g', now - 9 * DAY, { bodyKg: 80 });
  const real = pull('r', now - 8 * DAY, { bodyKg: 78 });
  set({}, { mine: [guess, real] });
  assert.ok(!L.knows(store.S.settings));
  assert.equal(L.strength.lifts(store.S.mine, now)[0].unit, 'reps', 'nothing is said in kg');
  assert.equal(L.chart.progress('pull-up').unit, 'reps');
  weigh(60);
  assert.deepEqual([L.bodyIn(guess), L.bodyIn(real)], [60, 78]);
  assert.equal(L.strength.lifts(store.S.mine, now)[0].unit, 'kg');
  later();
  weigh(62);
  assert.equal(L.bodyIn(guess), 60);
  // From now on 80 is as good as any other weight.
  weigh(80);
  assert.equal(L.bodyIn(pull('n', Date.now() + 1, { bodyKg: 80 })), 80);
  assert.ok(L.knows(store.S.settings));
});
test('a slip put right within the hour was never a real weight', () => {
  const guess = pull('g', now - 9 * DAY, { bodyKg: 80 });
  set({}, { mine: [guess] });
  weigh(650);
  weigh(65);
  weigh(64.5);
  assert.equal(L.bodyIn(guess), 64.5);
  later();
  weigh(70);
  weigh(71);
  assert.equal(L.bodyIn(guess), 64.5);
  // A weight that was true for months stays with the workouts that had it.
  const loaded = pull('l', now - 40 * DAY);
  set(known, { mine: [loaded] });
  weigh(76);
  weigh(67);
  assert.equal(L.bodyIn(loaded), 82);
});
test('a finished workout gets the weight only when somebody typed one', () => {
  const live = () => ({ workout: { ...pull('x', now), end: undefined }, item: 'pull-up', set: 0 });
  set({}, { live: live() });
  const a = L.actions.finish();
  assert.ok(!('bodyKg' in store.S.mine.find(w => w.id === a)));
  set(known, { live: live() });
  const b = L.actions.finish();
  assert.equal(store.S.mine.find(w => w.id === b).bodyKg, 82);
});
test('settings of an older app and damaged ones', () => {
  const back = L.join([{ kind: 'settings', id: 'me', v: 1, body: { bodyKg: 71, weighAt: { a: 'start', b: 7, c: 'end' } } }]);
  assert.deepEqual([back.settings.bodyKg, back.settings.bodyAt, back.settings.weighAsk], [71, 0, true]);
  assert.deepEqual(back.settings.weighAt, { a: 'start', c: 'end' });
  assert.ok(L.knows(back.settings));
  // What was put away and what was skipped stays on this phone.
  const [own, device] = L.split(L.fresh()).map(p => p.body);
  assert.ok('weighAt' in own && 'bodyAt' in own && !('weighSkip' in own) && 'weighSkip' in device && 'weighSeen' in device);
});
test('a report neither draws the sheet nor names it', () => {
  assert.equal(L.trail.nameOfRoute({ at: 'weigh' }), 'private');
  assert.ok(!L.trail.isOpen({ at: 'weigh' }));
});
