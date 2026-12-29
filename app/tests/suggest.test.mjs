// The edges of the weight suggestions: what happens exactly at each limit and just past it.
// The cases of suggest-cases.json say what is sensible, these say where it begins and ends.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

const { suggest, dumbbells } = L.rule;
/** Newest first: [weight, reps, reps left, days ago, sets]. */
const past = (...all) =>
  all.map(([kg, n, rir, daysAgo = 3, sets = 3]) => ({ daysAgo, sets: Array.from({ length: sets }, () => ({ kg, n, rir })) }));
const bar = { load: 'barbell', step: 2.5, least: 20 };
const short = r => (r ? `${r.kind} ${r.kg}` : 'nothing');
const next = (thing, history, target) => short(suggest(thing, history, target));

test('the usual dumbbells: 1 kg steps to 10 kg, then 2 kg, a second rack between them', () => {
  assert.deepEqual(dumbbells(), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40]);
  assert.deepEqual(dumbbells(true, 12), [1, 2, 2.5, 3, 4, 5, 6, 7, 7.5, 8, 9, 10, 12]);
});
test('a small step needs 2 reps left twice, and up to 5% is small', () => {
  assert.equal(next(bar, past([50, 10, 2], [50, 10, 2, 7])), 'up 52.5', '2.5 of 50 is exactly 5%');
  assert.equal(next(bar, past([50, 10, 1], [50, 10, 2, 7])), 'rep 50');
  assert.equal(next(bar, past([50, 10, 2], [50, 10, 1, 7])), 'rep 50');
  assert.equal(next(bar, past([47.5, 10, 2], [47.5, 10, 2, 7])), 'up 50', 'just over 5%, but earned with reps');
  assert.equal(next(bar, past([47.5, 6, 2], [47.5, 6, 2, 7])), 'rep 47.5', 'not earned');
  assert.equal(next(bar, past([50, 8, 2], [50, 8, 2, 7])), 'rep 50', 'only 7 reps to expect at 52.5');
  assert.equal(next(bar, past([100, 6, 2], [100, 6, 2, 7])), 'up 102.5', 'as many reps as last time are enough');
  assert.equal(suggest(bar, past([50, 10, 2], [50, 10, 2, 7])).why, 'room twice');
  assert.equal(suggest(bar, past([47.5, 10, 2], [47.5, 10, 2, 7])).why, 'enough reps for the step');
});
test('more weight only on no less work, and only when no worse', () => {
  assert.equal(next(bar, past([50, 10, 2, 3, 2], [50, 10, 2, 7, 3])), 'rep 50', 'a set fewer');
  assert.equal(next(bar, past([50, 10, 2], [50, 11, 2, 7])), 'up 52.5', 'one rep fewer is no worse');
  assert.equal(next(bar, past([50, 10, 2], [50, 12, 2, 7])), 'rep 50', 'two are');
});
test('the plan is filled first, and its heaviest weight is never passed', () => {
  const h = past([50, 10, 2], [50, 10, 2, 7]);
  assert.equal(next(bar, h, { n: [8, 10] }), 'up 52.5');
  assert.equal(next(bar, h, { n: [8, 11] }), 'rep 50');
  assert.equal(next(bar, h, { kg: [40, 52.5] }), 'up 52.5');
  assert.equal(next(bar, h, { kg: [40, 51] }), 'rep 50');
  assert.equal(next(bar, past([50, 20, 2], [50, 20, 2, 7]), { kg: [40, 50] }), 'same 50', 'above 20 reps nothing is asked for');
});
test('a break: 21 and 56 days still count, a day later they do not', () => {
  const after = days => next(bar, past([100, 8, 2, days], [100, 8, 2, days + 4]));
  assert.deepEqual([21, 22, 56, 57, 182, 183].map(after), [
    'up 102.5',
    'lighter 90',
    'lighter 90',
    'lighter 80',
    'lighter 80',
    'nothing',
  ]);
  // Never below what the equipment has, and never more than one tenth too little when it is all there is.
  assert.equal(next(bar, past([22.5, 8, 2, 30])), 'lighter 20');
  assert.equal(next(bar, past([20, 8, 2, 30])), 'same 20');
  assert.equal(next({ load: 'pair', weights: [10, 12, 14, 16] }, past([16, 8, 2, 30])), 'lighter 14');
  assert.equal(next({ load: 'pair', weights: [12, 16] }, past([16, 8, 2, 60])), 'lighter 12');
  assert.equal(next({ load: 'pair', weights: [12, 16] }, past([12, 8, 2, 60])), 'same 12');
});
test('a workout before a break says nothing about today', () => {
  assert.equal(next(bar, past([50, 10, 2, 3], [50, 10, 2, 24])), 'up 52.5', '21 days between them');
  assert.equal(next(bar, past([50, 10, 2, 3], [50, 10, 2, 25])), 'rep 50', '22 days between them');
});
test('a much lighter workout was meant to be light', () => {
  assert.equal(next(bar, past([90, 8, 2], [100, 5, 2, 7])), 'rep 90', 'exactly a tenth lighter still counts');
  assert.equal(next(bar, past([87.5, 8, 2], [100, 5, 2, 7])), 'nothing');
});
test('back after a step that was too large, and only straight after it', () => {
  const rack = { load: 'pair', weights: [10, 12, 14, 16] };
  assert.equal(next(rack, past([12, 4, 0], [10, 12, 1, 7])), 'down 10', '20% more, 4 reps possible');
  assert.equal(next(rack, past([12, 5, 0], [10, 10, 1, 7])), 'same 12', '5 are enough to stay');
  assert.equal(next(bar, past([27.5, 4, 0], [25, 6, 0, 7])), 'same 27.5', 'exactly 10% is a usual step');
  assert.equal(suggest(rack, past([12, 4, 0], [10, 12, 1, 7])).why, 'step too large');
});
test('strength does not change by more than 15% between two workouts, so one of them is wrong', () => {
  assert.equal(next(bar, past([100, 15, 2], [100, 5, 0, 7])), 'nothing');
  assert.equal(next(bar, past([100, 8, 2], [100, 6, 2, 7])), 'up 102.5');
});
test('three possible reps fewer are a bad day, two are not', () => {
  assert.equal(suggest(bar, past([50, 7, 1], [50, 10, 1, 7])).why, 'bad day');
  assert.equal(suggest(bar, past([50, 8, 1], [50, 10, 1, 7])).why, 'room for a rep');
  assert.equal(suggest(bar, past([50, 7, 0], [50, 10, 0, 7]), { n: [8, 12] }).why, 'nothing left', 'both to the end: no bad day');
});
test('less weight only when it was too heavy twice', () => {
  const faded = (daysAgo, ...reps) => ({
    daysAgo,
    sets: reps.map((n, k) => ({ kg: 100, n, ...(k === reps.length - 1 && { rir: 0 }) })),
  });
  assert.equal(next(bar, [faded(3, 8, 6, 4), faded(7, 8, 6, 4)]), 'down 97.5', '4 reps lost');
  assert.equal(next(bar, [faded(3, 8, 6, 5), faded(7, 8, 6, 4)]), 'same 100', '3 lost');
  assert.equal(next(bar, [faded(3, 8, 6, 4), faded(7, 8, 6, 5)]), 'same 100');
  assert.equal(next(bar, [faded(3, 8, 6, 4)]), 'same 100', 'only once');
  assert.equal(next(bar, [faded(3, 5, 5, 5), faded(7, 5, 5, 5)], { n: [6, 8] }), 'down 97.5', 'under the plan');
  assert.equal(next(bar, [faded(3, 6, 6, 6), faded(7, 6, 6, 6)], { n: [6, 8] }), 'same 100');
});
test('entries that cannot be trusted say nothing', () => {
  const sets = (...all) => [{ daysAgo: 3, sets: all }];
  assert.equal(next(bar, sets({ kg: 100, n: 8 }, { kg: 90, n: 8, rir: 1 })), 'rep 90', 'a tenth lighter at the end');
  assert.equal(next(bar, sets({ kg: 100, n: 8 }, { kg: 87.5, n: 8, rir: 1 })), 'nothing', 'the answer is about a light set');
  assert.equal(next(bar, sets({ kg: 60, n: 8 }, { kg: 90, n: 8, rir: 1 })), 'rep 90', 'half more');
  assert.equal(next(bar, sets({ kg: 60, n: 8 }, { kg: 92.5, n: 8, rir: 1 })), 'nothing', 'more than half: a typing mistake');
  assert.equal(next(bar, sets({ kg: 100, n: 0, rir: 1 })), 'nothing');
  assert.equal(next({ load: 'none', step: 2.5, least: 0 }, sets({ kg: 0, n: 8, rir: 1 })), 'nothing', 'no weight at all');
  assert.equal(
    next(bar, sets({ kg: 100, n: 8, rir: 1 }, { kg: 60, n: 12, rir: 0, drop: true })),
    'rep 100',
    'a drop set is no main set',
  );
});
test('the way to the next dumbbell is shown when it can be earned', () => {
  const rack = weights => ({ load: 'pair', weights });
  const goal = (weights, target) => suggest(rack(weights), past([10, 8, 1]), target)?.goal ?? null;
  const far = goal([10, 12]);
  assert.equal(far.kg, 12);
  // The reps it names are the fewest that are enough, with 1 more left.
  assert.equal(next(rack([10, 12]), past([10, far.reps, 1], [10, far.reps, 1, 7])), 'up 12');
  assert.notEqual(next(rack([10, 12]), past([10, far.reps - 1, 1], [10, far.reps - 1, 1, 7])), 'up 12');
  assert.equal(goal([10, 13.5])?.kg, 13.5, 'exactly 35% is the largest step');
  assert.equal(goal([10, 14]), null);
  assert.equal(goal([10, 10.5]), null, 'a small step needs no way');
  assert.equal(goal([10, 12], { kg: [8, 11] }), null, 'the plan ends below it');
  assert.equal(goal([10]), null);
});
test('beside a step the next larger one is offered, never past 35% or the plan', () => {
  const two = past([10, 16, 1], [10, 16, 1, 7]);
  const bigger = (weights, target) => suggest({ load: 'pair', weights }, two, target)?.bigger ?? null;
  assert.equal(bigger([10, 11, 12]).kg, 12);
  assert.equal(bigger([10, 11, 12]).jump, 0.2);
  assert.ok(bigger([10, 11, 12]).reps <= 16 && bigger([10, 11, 12]).reps > 0);
  assert.equal(bigger([10, 11, 13.5]).kg, 13.5);
  assert.equal(bigger([10, 11, 14]), null);
  assert.equal(bigger([10, 11]), null);
  assert.equal(bigger([10, 11, 12], { kg: [8, 11] }), null);
  assert.equal(suggest({ load: 'pair', step: 1, least: 1 }, two).bigger, undefined, 'only where the weights are known');
});
test('nothing for holds and bands, and nothing after pain', () => {
  const h = past([50, 8, 2], [50, 8, 2, 7]);
  assert.equal(next({ ...bar, timed: true }, h), 'nothing');
  assert.equal(next({ ...bar, load: 'band' }, h), 'nothing');
  assert.equal(next(bar, [{ ...h[0], pain: true }, h[1]]), 'nothing');
  assert.equal(next(bar, [h[0], { ...h[1], pain: true }]), 'rep 50');
  assert.equal(next(bar, []), 'nothing');
});
