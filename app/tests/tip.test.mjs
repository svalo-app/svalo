// What could be tried today, as the workout says it: src/workout/tip.ts. The rule below it has its own tests, suggest.test.mjs.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { item, L } from './app.mjs';

const { store } = L;
await store.open();
beforeEach(() =>
  store.update(s => {
    Object.assign(s, { live: null, mine: [], runs: [] });
    Object.assign(s.settings, { language: 'en' });
    s.settings.running.on = false;
  }),
);
const DAY = 864e5;
const start = Date.now();
const l = { workout: { start } };
const set = (kg, n, rir) => ({ kg, n, done: 1, rir, bar: 20 });
/** The last times of an exercise, 3 and 7 days ago, newest first. */
const times = (ex, ...sets) => sets.map((q, k) => ({ at: start - [3, 7, 11][k] * DAY, item: item(ex, q, q, q) }));
const today = (ex, kg) => item(ex, { kg, n: 8, bar: 20 });
const words = (s, more = {}) => L.tipWords(s, { helped: false, days: 3, reps: 8, show: kg => `${kg} kg`, ...more });

test('without a last time there is nothing to say', () => {
  assert.equal(L.tryToday(l, today('back-squat', 60), [], false), null);
});
test('room twice means the next step, and the words say why', () => {
  const s = L.tryToday(l, today('back-squat', 100), times('back-squat', set(100, 8, 3), set(100, 8, 3)), false);
  assert.deepEqual([s.kind, s.from, s.why], ['up', 100, 'room twice']);
  assert.ok(s.kg > 100);
  assert.deepEqual(words(s), [`You could try ${s.kg} kg.`, 'You had 2 or more reps left twice in a row.']);
});
test('too heavy twice means less, but not for legs that came from a run', () => {
  const past = times('back-squat', set(100, 6, 0), set(100, 6, 0));
  const i = { ...today('back-squat', 100), target: { n: [8, 10] } };
  const s = L.tryToday(l, i, past, false);
  assert.deepEqual([s.kind, s.why], ['down', 'too heavy twice']);
  store.update(o => {
    o.settings.running.on = true;
    o.runs = [{ id: 'r', at: past[0].at - 36e5, kind: 'long' }];
  });
  const tired = L.tryToday(l, i, past, false);
  assert.deepEqual([tired.kind, tired.kg, tired.why], ['same', 100, 'nothing left']);
  assert.deepEqual(words(tired), ['The same again makes sense.', 'You had nothing left last time.']);
  const bench = { ...i, ex: 'bench-press' };
  assert.equal(
    L.tryToday(l, bench, times('bench-press', set(100, 6, 0), set(100, 6, 0)), false).kind,
    'down',
    'arms did not run',
  );
});
test('with a machine that helps, the way up is less help and ends without the machine', () => {
  const ex = 'pull-up~help:machine';
  const s = L.tryToday(l, today(ex, 20), times(ex, set(20, 15, 3), set(20, 15, 3)), false);
  assert.equal(s.kind, 'up');
  assert.ok(s.kg > -20 && s.kg <= 0, `${s.kg}`);
  const last = L.tryToday(l, today(ex, 2.5), times(ex, set(2.5, 15, 3), set(2.5, 15, 3)), false);
  assert.equal(last.kg, 0);
  assert.equal(words(last, { helped: true })[0], 'You could try it without help.');
  assert.equal(L.tryToday(l, today(ex, 0), times(ex, set(0, 8, 3), set(0, 8, 3)), false), null, 'no help is another exercise');
});
test('nobody asks a guest how much they weigh, so nothing is said where that counts', () => {
  const past = times('pull-up', set(0, 8, 3), set(0, 8, 3));
  assert.ok(L.tryToday(l, today('pull-up', 0), past, false));
  assert.equal(L.tryToday(l, today('pull-up', 0), past, true), null);
});
test('after a long break the words say how long', () => {
  const past = times('back-squat', set(100, 8, 2)).map(o => ({ ...o, at: start - 70 * DAY }));
  const s = L.tryToday(l, today('back-squat', 100), past, false);
  assert.equal(s.kind, 'lighter');
  assert.match(words(s, { days: 70 })[1], /^The last time was .*2 months ago\.$/);
});
test('less and more mean the right thing with a machine that helps', () => {
  const s = (kind, why, more = {}) => ({ kind, why, kg: 20, ...more });
  const helped = { helped: true };
  assert.deepEqual(words(s('down', 'too heavy twice')), ['You could go down to 20 kg.', 'You had nothing left twice in a row.']);
  assert.deepEqual(words(s('down', 'step too large')), [
    'You could go down to 20 kg.',
    'The larger weight came too early. Build up reps with this one first.',
  ]);
  assert.deepEqual(words(s('down', 'too heavy twice'), helped), [
    'You could take more help, 20 kg.',
    'You had nothing left twice in a row.',
  ]);
  assert.deepEqual(words(s('down', 'step too large'), helped), [
    'You could take more help, 20 kg.',
    'Less help came too early. Build up reps with this one first.',
  ]);
  assert.equal(words(s('up', 'room twice', { kg: 5 }), helped)[0], 'You could try 5 kg.');
  assert.equal(words(s('up', 'room twice', { kg: 0 }))[0], 'You could try 0 kg.', 'without a machine 0 is a weight');
  const goal = (kg, more) => words(s('rep', '', { reps: 9, goal: { reps: 12, kg } }), more)[1];
  assert.notEqual(goal(0, helped), goal(0), 'the goal without help has words of its own');
  assert.equal(goal(10, helped), goal(10));
});
test('the bar of the next open set counts, not that of a finished or a drop set', () => {
  const past = times('bench-press', set(20, 6, 0), set(20, 6, 0));
  const i = (...sets) => ({ ...item('bench-press', ...sets), target: { n: [8, 10] } });
  const open = bar => ({ kg: 20, n: 8, bar });
  const kg = (...sets) => L.tryToday(l, i(...sets), past, false)?.kg ?? null;
  // Nothing is lighter than an empty bar of 20 kg, but a 10 kg bar goes lower.
  assert.notEqual(kg(open(10)), kg(open(20)), 'control');
  assert.equal(kg({ ...open(20), done: 1 }, open(10)), kg(open(10)));
  assert.equal(kg({ ...open(20), drop: true }, open(10)), kg(open(10)));
});
test('after a break the words are about starting lighter', () => {
  assert.deepEqual(words({ kind: 'lighter', kg: 40, why: 'break' }, { days: 70 }), [
    'You could start lighter, with 40 kg.',
    'The last time was 2 months ago.',
  ]);
});
