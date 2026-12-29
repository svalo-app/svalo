// The word "stronger": only when the line clearly rises, and only the same thing against itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

const { lifts, together } = L.strength;
const DAY = 864e5;
const NOW = new Date(2026, 10, 30, 20).getTime();
/** Ups and downs in percent that lead nowhere. */
const WOBBLE = [1, -2, 0, 2, -1, 1, -1, 2, 0, -2, 1, 0, -1];
const set = (kg, n = 8, rir = 2) => ({ kg, n, done: 1, ...(rir == null ? {} : { rir }) });
const workout = (back, items, more) => ({
  id: `w${back}`,
  name: '',
  start: NOW - back * DAY,
  gym: 'hall',
  bodyKg: 80,
  items: Object.entries(items).map(([ex, sets]) => ({ id: ex, ex, sets: [sets].flat() })),
  ...more,
});
/** Once a week, the last one two days ago. kg: from the number of the week, 0 to 12. */
const weekly = (items, weeks = 13) => Array.from({ length: weeks }, (_, k) => workout(2 + 7 * (weeks - 1 - k), items(k)));
const only = list => {
  const all = lifts(list, NOW);
  assert.equal(all.length, 1);
  return all[0];
};

test('a clear rise, ups and downs, and a clear fall', () => {
  const up = only(weekly(k => ({ 'back-squat': set(100 + k + WOBBLE[k] / 2) })));
  assert.equal(up.says, 'up');
  assert.ok(up.percent > 9 && up.percent < 15, String(up.percent));
  assert.equal(only(weekly(k => ({ 'back-squat': set(100 + WOBBLE[k]) }))).says, 'same');
  assert.equal(only(weekly(k => ({ 'back-squat': set(100 - k + WOBBLE[k] / 2) }))).says, 'down');
});
test('seconds of a hold are compared only with the same weight in the hands', () => {
  const held = kg => ({ kg, n: 30, done: 1 });
  const two = weekly(k => ({ 'farmers-hold': { ...held(k < 6 ? 20 : 30), n: k < 6 ? 60 : 40 } }));
  assert.deepEqual(
    lifts(two, NOW)
      .map(l => [l.held, l.unit, l.says])
      .sort((a, b) => a[0] - b[0]),
    [
      [20, 'seconds', 'same'],
      [30, 'seconds', 'same'],
    ],
    'a heavier hold for a shorter time is no loss',
  );
  assert.equal(only(weekly(() => ({ plank: held(0) }))).held, undefined);
});
test('no verdict below 6 times, and a year back for who trains rarely', () => {
  assert.equal(only(weekly(k => ({ 'back-squat': set(100 + 5 * k) }), 5)).says, 'few');
  assert.equal(only(weekly(() => ({ 'back-squat': set(100) }), 1)).says, 'once');
  const monthly = Array.from({ length: 14 }, (_, k) =>
    workout(5 + 30 * (13 - k), { 'back-squat': set(100 + 2 * k + WOBBLE[k % 13]) }),
  );
  const l = only(monthly);
  assert.equal(l.points.length, 8);
  assert.equal(l.says, 'up');
  const t = together(monthly, NOW);
  assert.equal(t.year, true);
  assert.equal(t.long.says, 'up');
  assert.equal(t.month, null);
});
test('starting to rate sets halfway is not getting stronger', () => {
  const list = weekly(k => ({ 'back-squat': set(100 + WOBBLE[k] / 4, 8, k < 6 ? null : 3) }));
  assert.equal(only(list).says, 'same');
  assert.equal(together(list, NOW).long.says, 'same');
});
test('machines of two gyms, bands and grips are never compared', () => {
  const two = weekly(k => ({ 'leg-press': set(k < 6 ? 100 : 160) })).map((w, k) => ({ ...w, gym: k < 6 ? 'a' : 'b' }));
  assert.deepEqual(
    lifts(two, NOW).map(l => [l.gym, l.says]),
    [
      ['b', 'same'],
      ['a', 'same'],
    ],
  );
  assert.equal(together(two, NOW).long.says, 'same');
});
test('negatives, drop sets and sets that were not done do not count', () => {
  const list = weekly(k => ({
    'back-squat': [
      set(100 + WOBBLE[k]),
      { ...set(150 + 9 * k), down: true },
      { ...set(150 + 9 * k), drop: true },
      { ...set(200 + 9 * k), done: undefined },
    ],
  }));
  const l = only(list);
  assert.equal(l.says, 'same');
  assert.ok(l.late.set.kg < 110);
});
test('reps and seconds have their own line and stay out of the common one', () => {
  const list = weekly(k => ({ 'hanging-leg-raise': { n: 8 + k, kg: null, done: 1 } }));
  const l = only(list);
  assert.deepEqual([l.unit, l.says, l.early.set.n, l.late.set.n], ['reps', 'up', 11, 20]);
  assert.equal(together(list, NOW), null);
  // Only the last set is rated and gets shorter, the best one stays.
  const tired = weekly(k => ({
    'hanging-leg-raise': [
      { n: 15, kg: null, done: 1 },
      { n: 14 - k / 2, kg: null, done: 1, rir: 1 },
    ],
  }));
  assert.equal(only(tired).says, 'same');
});
test('all together: other exercises every time, each against itself', () => {
  const pool = ['back-squat', 'bench-press', 'barbell-row', 'overhead-press', 'dumbbell-curl', 'goblet-squat'];
  const heavy = [120, 80, 70, 45, 16, 30];
  const list = (gain, wobble = 1) =>
    Array.from({ length: 36 }, (_, k) =>
      workout(
        88 - k * 2.5,
        Object.fromEntries(
          [0, 1, 2].map(j => {
            const e = (k + j * (1 + (k % 2))) % 6;
            return [pool[e], set(heavy[e] * (1 + (gain * k) / 3500) * (1 + (wobble * WOBBLE[(k * 5 + j) % 13]) / 100))];
          }),
        ),
      ),
    );
  const up = together(list(12), NOW);
  assert.equal(up.year, false);
  assert.equal(up.exercises, 6);
  assert.equal(up.long.says, 'up');
  assert.ok(up.long.percent > 8 && up.long.percent < 16, String(up.long.percent));
  assert.equal(up.month.says, 'up');
  assert.equal(up.points.length, 36);
  assert.equal(together(list(0), NOW).long.says, 'same');
  assert.equal(together(list(0), NOW).month.says, 'same');
  // Only what trains the chest.
  assert.equal(together(list(12), NOW, 'chest').exercises, 1);
});
test('a month with fewer than 3 workouts is not compared', () => {
  const list = weekly(k => ({ 'back-squat': set(100 + k), 'bench-press': set(80 + k) }));
  assert.notEqual(together(list, NOW).month, null);
  assert.equal(together(list, NOW - 15 * DAY).month, null);
  assert.notEqual(together(list, NOW - 15 * DAY, undefined, new Date(2026, 9, 5).getTime()).month, null);
});
test('nothing to say without workouts', () => {
  assert.deepEqual(lifts([], NOW), []);
  assert.equal(together([], NOW), null);
});

// ---- the numbers, worked out here in another way

/** Reps of push-ups on these days before now. Reps are compared as they are, so the line is easy to work out by hand. */
const reps = (list, ex = 'push-up') =>
  list.map(([back, n], k) => workout(back, { [ex]: { kg: 0, n, done: 1 } }, { id: `r${k}` }));
/** The share of Student's t beyond a value, by adding up its curve. */
function beyond(t, free) {
  const f = x => (1 + (x * x) / free) ** (-(free + 1) / 2);
  // x = tan(u) brings the endless tail to a quarter circle.
  const area = (a, b) => {
    const N = 4000;
    const at = u => f(Math.tan(u)) / Math.cos(u) ** 2;
    let sum = 0;
    for (let k = 0; k < N; k++) sum += at(a + ((k + 0.5) * (b - a)) / N);
    return (sum * (b - a)) / N;
  };
  return area(Math.atan(t), Math.PI / 2) / area(-Math.PI / 2, Math.PI / 2);
}
/** The value that chance passes one time in twenty. */
function limit(free) {
  let [low, high] = [1, 10];
  for (let k = 0; k < 40; k++) {
    const mid = (low + high) / 2;
    if (beyond(mid, free) > 0.05) low = mid;
    else high = mid;
  }
  return low;
}
/** Ups and downs with neither an average nor a direction of their own. */
function aside(n) {
  const x = Array.from({ length: n }, (_, k) => k - (n - 1) / 2);
  const e = x.map((_, k) => Math.sin(k * 2.4 + 1));
  const middle = e.reduce((a, v) => a + v, 0) / n;
  const tilt = x.reduce((a, v, k) => a + v * (e[k] - middle), 0) / x.reduce((a, v) => a + v * v, 0);
  return e.map((v, k) => v - middle - tilt * x[k]);
}
test('"up" and "down" are said exactly where chance would say them one time in twenty', () => {
  for (const n of [6, 7, 8, 10, 15, 20, 25, 31, 32]) {
    const e = aside(n);
    const xx = Array.from({ length: n }, (_, k) => (k - (n - 1) / 2) ** 2).reduce((a, v) => a + v, 0);
    const edge = limit(n - 2) * Math.sqrt(e.reduce((a, v) => a + v * v, 0) / (n - 2) / xx);
    const says = slope => only(reps(e.map((v, k) => [n - k, 50 + v + slope * k]))).says;
    // The table has two decimals.
    assert.deepEqual(
      [says(edge * 0.99), says(edge * 1.01), says(-edge * 0.99), says(-edge * 1.01)],
      ['same', 'up', 'same', 'down'],
      `${n} times`,
    );
  }
});
test('the percent is the line from its start to its end, not from the first to the last workout', () => {
  // 40 to 50 along the line; the ups and downs are not part of it.
  const e = aside(11);
  const l = only(reps(e.map((v, k) => [20 - 2 * k, 40 + k + v])));
  assert.ok(Math.abs(l.percent - 25) < 1e-6, String(l.percent));
  assert.deepEqual(
    l.points.map(p => Math.round((NOW - p.at) / DAY)),
    [20, 18, 16, 14, 12, 10, 8, 6, 4, 2, 0],
  );
});
test('early and late are the best of the first and the last third, the first one when two are equal', () => {
  const l = only(
    reps([
      [27, 12],
      [24, 15],
      [21, 15],
      [18, 30],
      [15, 9],
      [12, 30],
      [9, 20],
      [6, 22],
      [3, 22],
    ]),
  );
  const back = o => [o.set.n, Math.round((NOW - o.at) / DAY)];
  assert.deepEqual(
    [back(l.early), back(l.late)],
    [
      [15, 24],
      [22, 6],
    ],
  );
  const few = only(
    reps([
      [9, 12],
      [6, 20],
      [3, 14],
    ]),
  );
  assert.deepEqual([few.says, few.percent, back(few.early), back(few.late)], ['few', null, [12, 9], [14, 3]]);
});
test('three months when there are eight times in them, otherwise the last eight within a year', () => {
  const spread = days => only(reps(days.map(d => [d, 20]))).points.map(p => Math.round((NOW - p.at) / DAY));
  const eight = [90, 80, 70, 60, 50, 40, 30, 20];
  assert.deepEqual(spread([200, 100, ...eight]), eight);
  assert.deepEqual(spread([200, 100, 91, ...eight.slice(1)]), [91, ...eight.slice(1)], 'on the 91st day it is not one of them');
  assert.deepEqual(spread([200, 100, ...eight.slice(2)]), [200, 100, ...eight.slice(2)]);
  assert.deepEqual(spread([400, 365, 364, 5]), [364, 5]);
  assert.deepEqual(spread([5, 0]), [5, 0], 'a workout that began this very moment counts');
  assert.deepEqual(lifts(reps([[-1, 20]]), NOW), [], 'one from tomorrow does not');
});
test('the best set of a workout counts, whatever stands after it and in whatever order the workouts are saved', () => {
  const many = (...n) => ({ 'push-up': n.map(k => ({ kg: 0, n: k, done: 1 })) });
  const list = [workout(2, many(8, 25, 12)), workout(9, many(20, 11)), workout(5, many(10, 22))];
  const l = only(list);
  assert.deepEqual(
    l.points.map(p => p.v),
    [20, 22, 25],
  );
  const heavy = only([workout(2, { 'back-squat': [set(60, 5, 1), set(100, 5, 1), set(80, 5, 1)] })]);
  assert.equal(heavy.late.set.kg, 100);
  // One in the middle that nobody rated: then no rating counts, and the best is the heaviest.
  const mixed = only([workout(9, { 'back-squat': [set(100, 5, 4)] }), workout(2, { 'back-squat': [set(100, 5, null)] })]);
  assert.equal(mixed.points[0].v, mixed.points[1].v);
  const rated = only([workout(9, { 'back-squat': [set(100, 5, 4)] }), workout(2, { 'back-squat': [set(100, 5, 1)] })]);
  assert.ok(rated.points[0].v > rated.points[1].v, 'with four left it was the easier one');
});
test('what was done most often comes first, then what was done last', () => {
  const list = [
    ...reps([
      [30, 20],
      [20, 20],
    ]),
    workout(10, { dip: set(null, 8), 'back-squat': set(100) }),
    workout(4, { 'back-squat': set(100) }),
    workout(3, { 'bench-press': set(80) }),
  ];
  assert.deepEqual(
    lifts(list, NOW).map(l => l.ex),
    ['back-squat', 'push-up', 'bench-press', 'dip'],
  );
});
test('a machine of a gym without a name is the one of no gym, and only machines name one', () => {
  const pulldown = L.EXERCISES.find(e => L.perGym(e.id)).id;
  const [l] = lifts([workout(3, { [pulldown]: set(50) }, { gym: undefined })], NOW);
  assert.equal(l.gym, 'other');
  assert.ok(!('gym' in only([workout(3, { 'back-squat': set(50) })])));
  assert.ok(!('band' in only([workout(3, { 'back-squat': set(50) })])));
});
test('gentle exercises and sets of nothing are no measure of strength', () => {
  assert.deepEqual(lifts([workout(3, { [L.EXERCISES.find(e => e.light).id]: { kg: 0, n: 30, done: 1 } })], NOW), []);
  assert.deepEqual(lifts([workout(3, { 'push-up': { kg: 0, n: 0, done: 1 } })], NOW), []);
  assert.equal(only([workout(3, { 'push-up': { kg: 0, n: 1, done: 1 } })]).points[0].v, 1);
});
test('all together: the percent is that of a steady rise, and the range is the one from the formula', () => {
  // Two exercises that both rise by a fifth over 84 days, one with ups and downs.
  const days = Array.from({ length: 13 }, (_, k) => 84 - 7 * k);
  const rise = d => 1.2 ** ((84 - d) / 84);
  const steady = together(
    days.map(d => workout(d, { 'back-squat': set(100 * rise(d)), 'bench-press': set(70 * rise(d)) })),
    NOW,
  );
  // 91 days of the same rise.
  const whole = 100 * (1.2 ** (91 / 84) - 1);
  assert.ok(Math.abs(steady.long.percent - whole) < 0.2, `${steady.long.percent} and ${whole}`);
  assert.deepEqual([steady.exercises, steady.year, steady.from, steady.long.says], [2, false, NOW - 91 * DAY, 'up']);
  assert.ok(steady.points.every((p, k) => k === 0 || p.v > steady.points[k - 1].v));

  // The range with one exercise, each day once: 1.25 x t x the root of the sum of (x e)² x n / (n - 2), over the sum of x².
  const e = aside(13).map(v => v / 50);
  const wobbly = together(
    days.map((d, k) => workout(d, { 'back-squat': set(100 * Math.exp(e[k])) })),
    NOW,
  );
  const x = days.map(d => 42 - d);
  const y = wobbly.points.map(p => p.v);
  const [mx, my] = [x, y].map(a => a.reduce((p, q) => p + q, 0) / 13);
  const xx = x.reduce((a, v) => a + (v - mx) ** 2, 0);
  const slope = x.reduce((a, v, k) => a + (v - mx) * (y[k] - my), 0) / xx;
  const spread = x.reduce((a, v, k) => a + ((v - mx) * (y[k] - my - slope * (v - mx))) ** 2, 0);
  const give = (1.25 * limit(11) * Math.sqrt((spread * 13) / 11) * 91) / xx;
  assert.ok(Math.abs(wobbly.long.give - give) < 0.01 * give, `${wobbly.long.give} and ${give}`);
  assert.equal(wobbly.long.says, 'same');
  const falls = together(
    days.map(d => workout(d, { 'back-squat': set(100 / rise(d)) })),
    NOW,
  );
  assert.equal(falls.long.says, 'down');
});
test('all together: who trains rarely is read over the year, from their first workout', () => {
  const rare = [300, 240, 180, 120, 60, 20].map((d, k) => workout(d, { 'back-squat': set(100 + k) }));
  const t = together(rare, NOW);
  assert.deepEqual([t.year, t.from, t.points.length], [true, NOW - 300 * DAY, 6]);
  assert.equal(together(rare.slice(2), NOW), null, 'four days are too few to say anything');
  assert.notEqual(together(rare.slice(1), NOW), null, 'five are enough');
  const once = together([...rare, workout(10, { dip: set(5) })], NOW);
  assert.deepEqual([once.exercises, once.points.length], [1, 6], 'an exercise done one time has nothing to be compared with');
});
test('a month against the one before: only exercises done in both, and the percent between their averages', () => {
  const on = (month, day, items) => ({
    ...workout(0, items),
    id: `m${month}-${day}`,
    start: new Date(2026, month, day, 18).getTime(),
  });
  const days = [2, 9, 16, 23];
  const list = [
    ...days.map(d => on(9, d, { 'back-squat': set(100), 'bench-press': set(80), dip: set(10) })),
    ...days.map(d => on(10, d, { 'back-squat': set(110), 'bench-press': set(88), 'barbell-row': set(70) })),
  ];
  const { month, points } = together(list, NOW);
  assert.ok(Math.abs(month.percent - 10) < 0.01, String(month.percent));
  assert.equal(month.says, 'up');
  assert.deepEqual(
    points.map(p => p.at),
    list.map(w => w.start),
    'oldest first',
  );
  // The last day of October and the first of November, at midnight.
  const edge = new Date(2026, 10, 1).getTime();
  const near = [
    ...list.filter(w => w.start < edge),
    ...[0, 1, 2].map(k => ({ ...workout(0, { 'back-squat': set(110) }), id: `n${k}`, start: edge + k * DAY })),
  ];
  assert.ok(Math.abs(together(near, NOW).month.percent - 10) < 0.01, 'midnight of the first belongs to November');
  // Before October nothing counts for this.
  const old = [...list, on(8, 30, { 'back-squat': set(10) })];
  assert.ok(Math.abs(together(old, NOW).month.percent - 10) < 0.01);
  // Points are measured from the start of the line, so a steady rise begins at nothing.
  const steady = together(
    Array.from({ length: 13 }, (_, k) => workout(91 - 7 * k - 0.5, { 'back-squat': set(100 * 1.01 ** k) })),
    NOW,
  );
  assert.ok(Math.abs(steady.points[0].v) < 0.2, String(steady.points[0].v));
  assert.ok(Math.abs(steady.points.at(-1).v - 100 * Math.log(1.01 ** 12)) < 0.3);
});
