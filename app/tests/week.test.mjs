// What is missing for the goals, and what a plan would add: README, "Goals and what is missing".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

const { added, missing, parts, planned, reached, times, timesOf } = L.week;
const DAY = 864e5;
const NOW = new Date(2026, 11, 30, 18).getTime();
const all = Object.keys(L.focus.BIG);
const runner = { kinds: ['running'], hand: {} };
await L.store.open();

test('only muscles with a mark are listed, the furthest below it first', () => {
  const list = parts({ quads: 4, glutes: 1, chest: 9 }, runner, all);
  assert.deepEqual(new Set(list.map(p => p.muscle)), new Set(['quads', 'hamstrings', 'glutes', 'calves', 'abs']));
  assert.equal(list.at(-1).muscle, 'quads');
  assert.deepEqual(parts({ chest: 1 }, null, all), [], 'without a goal nothing is missing');
});
test('what is reached is not on the body, and the rest says how much is missing', () => {
  const list = parts({ quads: 4, glutes: 1, calves: 3.96 }, runner, all);
  assert.deepEqual(missing(list), { hamstrings: 1, abs: 1, glutes: 0.75 });
  assert.equal(reached({ muscle: 'quads', sets: 9.94, mark: 10 }), false);
});
test('a plan counts a set as one for the main muscles and as half for those that help', () => {
  const got = planned({
    items: [
      { ex: 'push-up', sets: 3 },
      { ex: 'dumbbell-bench-press', sets: 3 },
    ],
  });
  assert.ok(Math.abs(got.chest - 6) < 1e-9);
  assert.ok(Math.abs(got.triceps - 3) < 1e-9);
  assert.equal(got.quads, undefined);
});
test('a planned workout counts as much as the same one done', () => {
  const items = [{ ex: 'back-squat', sets: 4 }];
  const sets = Array.from({ length: 4 }, () => ({ kg: null, n: L.begin.setsOf({ items }, items[0])[0].n, done: 1 }));
  const done = L.musclesOf([{ id: 'a', ex: 'back-squat', sets }], {}, NOW);
  for (const [m, v] of Object.entries(planned({ items }))) assert.ok(Math.abs(v - done[m]) < 1e-9, m);
});
test('how often a week: what was said, or else the last four weeks', () => {
  const w = d => ({ template: 't', start: NOW - d * DAY });
  const of = (days, o = {}) => timesOf({ id: 't', made: NOW - 90 * DAY, ...o }, days.map(w), NOW);
  assert.equal(of([1, 4, 8, 11, 15, 18, 22, 25, 40]), 2, '8 in 4 weeks');
  assert.equal(of([1, 5]), 2, 'new: two in its first week');
  assert.equal(of([20, 60]), 1, 'seldom is still once');
  assert.equal(of([40, 60]), 0, 'left alone for more than four weeks');
  assert.equal(of([]), 0, 'old and never done');
  assert.equal(of([], { made: NOW - DAY }), 1, 'made yesterday');
  assert.equal(of([1, 5], { times: 0 }), 0, 'said by the person');
  assert.equal(of([], { times: 99 }), 7);
  assert.equal(of([1], { times: 'x' }), 1);
});
test('a week adds its workouts up', () => {
  assert.deepEqual(added(times({ chest: 6 }, 2), times({ chest: 1, lats: 4 }, 1), times({ quads: 5 }, 0)), {
    chest: 13,
    lats: 4,
    quads: 0,
  });
});
test('easier goals: four sets at most, in words, and no goal stays no goal', () => {
  const easy = L.focus.markFor({ kinds: ['muscle'], hand: { calves: 'little' }, easy: true }, 10);
  assert.deepEqual([easy('chest'), easy('calves'), easy('shins')], [4, 0, 0]);
  assert.equal(L.focus.markFor({ kinds: ['running'], hand: {}, easy: true }, 10)('quads'), 4);
  assert.equal(L.focus.markFor(null, 10)('chest'), 10);
  assert.deepEqual(
    [0, 1.5, 4].map(n => L.week.inWords(n, 4)),
    ['Not\u00a0yet', 'Partly', 'Enough'],
  );
});
test('one whole-body workout a week reaches most of the easier goals, and hardly any of the full ones', () => {
  const items = L.busy.SHORT.map(({ sets, from }) => ({ ex: from.split(' ')[0], sets }));
  const got = planned({ items });
  const focus = { kinds: ['muscle'], hand: {} };
  const count = f => parts(got, f, all).filter(reached).length;
  assert.deepEqual([count({ ...focus, easy: true }), count(focus), parts(got, focus, all).length], [8, 0, 14]);
});
test('plenty: past 11 sets in one workout or 20 in a week', () => {
  const p = (sets, atOnce) => L.week.plenty({ muscle: 'lats', sets, mark: 10 }, { lats: atOnce });
  assert.deepEqual([p(12, 11), p(12, 12), p(20, 5), p(21, 5)], [false, true, false, true]);
});
