// The numbers behind the body map and the records: which sets count, how much, for which muscle, and compared with what.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { done, item, L } from './app.mjs';

const { store, effort, periods } = L;
const { P, LEG_PRESS } = effort;
const DAY = 864e5;
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-9, `${why ?? ''} ${a} is not ${b}`);
const workout = (id, start, ...items) => ({ id, name: id, start, end: start + 36e5, items });
await store.open();
beforeEach(() => {
  L.setBody({ bodyKg: 80, bodyAt: 1, restKg: 0, guessedKg: 0 });
  store.update(s => {
    s.mine = [];
    s.sampleFrom = null;
  });
});

test('what a set is worth: closeness to the limit, very short sets, very light weights', () => {
  const { setScore } = effort;
  for (const [reps, rir, is] of [
    [10, 0, 1],
    [10, P.freeRir, 1],
    [10, P.freeRir + 1, (1 - P.lossPerRir) ** 2],
    [10, 5, (1 - 3 * P.lossPerRir) ** 2],
    [P.fullReps, 0, 1],
    [1, 0, 1 / P.fullReps],
    [P.lightFull, 0, 1],
    [P.lightLow, 0, P.lightLowValue],
    [(P.lightFull + P.lightLow) / 2, 0, (1 + P.lightLowValue) / 2],
    [P.lightZero, 0, 0],
    [200, 0, 0],
    [0, 0, 0],
    [Number.NaN, 0, 0],
    [10, 40, 0],
    [10, -3, 1],
  ])
    near(setScore(reps, rir), is, `${reps} reps with ${rir} left:`);
  near(setScore(10, undefined), setScore(10, P.defaultRir));
  for (let r = 0; r < 20; r++) assert.ok(setScore(10, r + 1) <= setScore(10, r), 'more left is never worth more');
});
test('strength from a set and reps from strength are the same table read both ways', () => {
  const { oneRepMax, possibleReps } = effort;
  for (const table of [P, LEG_PRESS])
    for (const [share, reps] of table.repsAt) {
      near(oneRepMax(share * 100, reps, table), 100, `${reps} reps:`);
      near(possibleReps(share * 100, 100, table), reps);
    }
  near(oneRepMax(80, 9.8), 100);
  near(possibleReps(77.5, 100), (9.8 + 12.4) / 2, 'halfway between two points');
  assert.equal(possibleReps(120, 100), 1);
  assert.equal(possibleReps(1, 100), P.repsAt.at(-1)[1]);
  for (let n = 1; n < 125; n++) assert.ok(oneRepMax(50, n + 1) > oneRepMax(50, n), `${n + 1} reps say more than ${n}`);
});
test('reps left: what was said counts, then what another set of the day tells, then history', () => {
  const { fillRir, possibleReps, oneRepMax } = effort;
  const set = (weight, reps, rir) => ({ weight, reps, ...(rir == null ? {} : { rir }) });
  assert.deepEqual(fillRir([set(100, 8, 1), set(100, 8, 0)]), [1, 0]);
  // Nothing known: the best set of the heaviest weight had 2 left.
  const [a, b, warm] = fillRir([set(100, 8), set(100, 6), set(50, 8)]);
  near(a, 2);
  near(b, 4);
  assert.ok(warm > 10, 'a warm-up is far from the limit');
  // From the nearest one that was rated.
  near(fillRir([set(100, 8), set(100, 8, 0)])[0], 0);
  near(fillRir([set(100, 9, 3), set(100, 8), set(100, 8), set(100, 8, 0)])[2], 0);
  near(fillRir([set(100, 9, 3), set(100, 8), set(100, 8), set(100, 8, 0)])[1], 4);
  // History, also for the fresh sets before the rated one, never for those after it.
  near(fillRir([set(100, 8)], 125)[0], possibleReps(100, 125) - 8);
  const best = oneRepMax(100, 12);
  near(fillRir([set(100, 8), set(100, 8, 0), set(100, 7)], best)[0], 4);
  near(fillRir([set(100, 8), set(100, 8, 0), set(100, 7)], best)[2], 1);
  // "4 or more" is only the least it can have been.
  near(fillRir([set(100, 5, P.easyTap)], oneRepMax(100, 14))[0], 9);
  near(fillRir([set(100, 5, P.easyTap)], oneRepMax(100, 6))[0], P.easyTap);
  near(fillRir([set(100, 5, P.easyTap - 1)], oneRepMax(100, 14))[0], P.easyTap - 1);
  assert.equal(fillRir([set(100, 20)], oneRepMax(100, 10))[0], 0, 'never less than none');
});
test('colours: the first sets change them most, and a month is the average of its weeks', () => {
  const { colour, workoutColour, periodColour } = effort;
  assert.deepEqual([colour(0, 10), colour(-1, 10), colour(10, 10), colour(40, 10), colour(2.5, 10)], [0, 0, 1, 1, 0.5]);
  assert.equal(workoutColour(P.sessionFull / 4), 0.5);
  assert.equal(periodColour([P.weekFull, 0]), 0.5);
  assert.equal(periodColour([P.weekFull * 3, P.weekFull / 4]), 0.75, 'a hard week does not make up for an easy one');
  assert.ok(P.sessionFull < P.weekFull);
});
test('which sets say something about strength', () => {
  const s = done(50, 8, 0);
  assert.equal(L.tells('back-squat', s), true);
  assert.equal(L.tells('back-squat', { ...s, kg: null }), false, 'nobody wrote down the weight');
  assert.equal(L.tells('pull-up', { ...s, kg: null }), true, 'the body is the weight');
  assert.equal(L.tells('pull-up', { ...s, down: true }), false, 'a negative');
});
test('the weight that is moved: the body with what hangs on it, without what helps', () => {
  const max = (ex, kg, body) => L.oneRepMaxOf(ex, done(kg, 1, 0), body);
  assert.equal(max('back-squat', 100), 100);
  assert.equal(max('pull-up', 10), 90);
  assert.equal(max('pull-up', null), 80);
  assert.equal(max('pull-up', 10, 70), 80, 'the body weight of that day');
  assert.equal(max('pull-up~help:machine', 30), 50);
  assert.equal(max('pull-up~help:machine', 200), 1, 'never less than something');
  assert.equal(max('pull-up~help:band', 30), 1, 'nobody knows how much a band takes off');
  assert.equal(max('back-squat', null), 1);
  // Four seconds of a hold are one rep.
  near(L.judge('plank', [done(0, 8, 0)], null)[0].score, 2 / P.fullReps);
  // Reps left count as if they had been done.
  assert.equal(L.oneRepMaxOf('back-squat', done(100, 5, 3)), L.oneRepMaxOf('back-squat', done(100, 8, 0)));
  assert.equal(L.oneRepMaxOf('back-squat', done(100, 5)), L.oneRepMaxOf('back-squat', done(100, 5, 0)));
  assert.ok(L.oneRepMaxOf('leg-press', done(100, 10, 0)) < L.oneRepMaxOf('back-squat', done(100, 10, 0)), 'its own table');
  assert.equal(L.numbers('leg-press'), LEG_PRESS);
});
test('a rough point for a band of roughly known help, and none otherwise', () => {
  const band = kg => ({ ...done(0, 1, 0), band: { id: 'r', name: 'Red', ...(kg == null ? {} : { kg }) } });
  const ex = 'pull-up~help:band';
  assert.equal(L.roughMaxOf(ex, band(30)), 50);
  assert.equal(L.roughMaxOf(ex, band(30), 70), 40);
  assert.equal(L.roughMaxOf(ex, band(500)), 1);
  assert.equal(L.roughMaxOf(ex, band()), null);
  assert.equal(L.roughMaxOf('pull-up', band(30)), null);
  assert.ok(L.roughMaxOf(ex, { ...band(30), n: 5, rir: 2 }) > L.roughMaxOf(ex, { ...band(30), n: 5 }));
});
test('the best so far: before that day, not older than 90 days', () => {
  const now = 1000 * DAY;
  const best = {
    'back-squat': [100, 91, 90, 89, 10, 0].map((d, k) => ({ at: now - d * DAY, max: [300, 200, 190, 120, 110, 500][k] })),
  };
  assert.equal(L.bestFor(best, 'back-squat', now), 120);
  assert.equal(L.bestFor(best, 'back-squat', now + 1), 500);
  assert.equal(L.bestFor(best, 'back-squat', now - 5 * DAY), 200);
  assert.equal(L.bestFor(best, 'deadlift', now), null);
  assert.equal(L.bestFor({ 'back-squat': [{ at: now - 200 * DAY, max: 100 }] }, 'back-squat', now), null);
});
test('sets without a weight and negatives are judged alone, a drop set as done to the limit', () => {
  const judge = (ex, ...sets) => L.judge(ex, sets, null).map(q => Math.round(q.rir * 1000) / 1000);
  assert.deepEqual(judge('back-squat', { ...done(null, 8) }), [P.defaultRir]);
  assert.deepEqual(judge('back-squat', { ...done(null, 8), rir: 4 }), [4]);
  assert.deepEqual(judge('back-squat', { ...done(null, 8), drop: true }), [0]);
  assert.deepEqual(judge('back-squat', done(100, 8, 3), { ...done(80, 8), drop: true }), [3, 0]);
  // The negatives behind it change nothing for the full ones.
  const full = [done(0, 5, 1), done(0, 4)];
  const alone = judge('pull-up', ...full);
  assert.deepEqual(judge('pull-up', ...full, { ...done(0, 8, 5), down: true }).slice(0, 2), alone);
  // With another band the reps say nothing about each other.
  const ex = 'pull-up~help:band';
  const on = (id, n, rir) => ({ ...done(0, n, rir), band: { id, name: id } });
  assert.deepEqual(judge(ex, on('a', 8, 0), on('b', 8)), [0, 2]);
  assert.deepEqual(judge(ex, on('a', 8, 0), on('a', 8)), [0, 0]);
  const known = L.judge(ex, [on('a', 8), on('b', 8)], band => (band === 'a' ? effort.oneRepMax(1, 8) : null)).map(q => q.rir);
  assert.deepEqual(known.map(Math.round), [0, 2]);
});
test('main muscles get the whole set, helpers half, gentle exercises nothing', () => {
  const { muscles } = L.exercise('back-squat');
  const { work, muscles: got } = L.scoreHistory([
    workout('w', 5, item('back-squat', done(100, 8, 0), done(100, 8, 0), { kg: 100, n: 8 })),
  ]);
  const [one] = work.get('w');
  assert.deepEqual([one.ex, one.hard], ['back-squat', 2], 'the set that was not done does not count');
  for (const [m, v] of Object.entries(muscles)) assert.equal(got.get('w')[m], v >= 0.7 ? 2 : v >= 0.3 ? 1 : undefined, m);
  assert.deepEqual([effort.role(0.7), effort.role(0.69), effort.role(0.3), effort.role(0.29)], [1, 0.5, 0.5, 0]);
  const light = L.EXERCISES.find(e => e.light);
  assert.deepEqual(L.musclesOf([item(light.id, done(0, 20, 0))], {}, 5), {});
  const two = L.musclesOf([item('back-squat', done(100, 8, 0)), item('leg-extension', done(40, 10, 0))], {}, 5);
  assert.equal(two.quads, 2);
});
test('an earlier workout helps to judge a later one, whatever order they are saved in', () => {
  const first = workout('a', 10 * DAY, item('back-squat', done(100, 8, 0)));
  const later = workout('b', 12 * DAY, item('back-squat', done(100, 4)));
  const hard = list => L.scoreHistory(list).work.get('b')[0].hard;
  const alone = hard([later]);
  assert.ok(hard([first, later]) < alone, '4 of 8 possible reps');
  assert.equal(hard([later, first]), hard([first, later]));
  const { best } = L.scoreHistory([later, first]);
  assert.deepEqual(
    best['back-squat'].map(b => b.at),
    [10 * DAY],
    'only rated sets make a record',
  );
  const more = L.scoreHistory([workout('c', 1, item('back-squat', done(100, 8, 0), done(110, 5, 0), done(60, 3, 0)))]).best[
    'back-squat'
  ];
  assert.equal(more.length, 1);
  near(more[0].max, Math.max(effort.oneRepMax(100, 8), effort.oneRepMax(110, 5)));
});
test('machines of two gyms and two bands keep their own best', () => {
  const { best } = L.scoreHistory([
    { ...workout('a', 1, item('lat-pulldown', done(50, 8, 0))), gym: 'home' },
    { ...workout('b', 2, item('lat-pulldown', done(80, 8, 0))), gym: 'hall' },
    { ...workout('c', 3, item('lat-pulldown', done(30, 8, 0))) },
  ]);
  assert.ok(L.bestFor(best, 'lat-pulldown', 9, 'home') < L.bestFor(best, 'lat-pulldown', 9, 'hall'));
  // The first versions wrote no gym down: that is a gym nobody named.
  assert.ok(L.bestFor(best, 'lat-pulldown', 9) < L.bestFor(best, 'lat-pulldown', 9, 'home'));
  assert.equal(L.bestFor(best, 'lat-pulldown', 9), L.bestFor(best, 'lat-pulldown', 9, 'other'));
  assert.equal(L.bestFor(best, 'lat-pulldown', 9, 'elsewhere'), null);
});
test('the week, the month and the year hold exactly the workouts of those days', t => {
  const now = new Date(2026, 11, 24, 15).getTime();
  t.mock.timers.enable({ apis: ['Date'], now });
  const squat = done(100, 8, 0);
  const on = days => workout(`d${days}`, now - days * DAY, item('back-squat', squat));
  store.update(s => {
    s.mine = [0, 3, 6, 7, 20, 200, 363, 365].map(on);
  });
  const ids = p => periods.period(p).workouts.map(w => w.id);
  assert.deepEqual(ids('workout'), ['d0']);
  assert.deepEqual(ids('week'), ['d0', 'd3', 'd6']);
  assert.deepEqual(ids('year'), ['d0', 'd3', 'd6', 'd7', 'd20', 'd200', 'd363']);
  near(periods.week().quads, periods.period('week').sets.quads);
  assert.ok(periods.week().quads > 2 && periods.week().quads <= 3);
  near(periods.period('year').sets.quads, periods.period('year').workouts.reduce((a, w) => a + store.musclesIn(w).quads, 0) / 52);
  const month = periods.month(periods.monthStart(now));
  assert.deepEqual(
    month.workouts.map(w => w.id),
    ['d0', 'd3', 'd6', 'd7', 'd20'],
  );
  // d0 and d3 in one week, d6 and d7 in the one before, d20 alone.
  const of = days => store.musclesIn(on(days)).quads;
  near(month.colours.quads, effort.periodColour([of(0) + of(3), of(6) + of(7), of(20)]));
  assert.deepEqual(periods.period('week').workouts.length, 3);
  assert.deepEqual(
    periods.sources(month.workouts, 'quads').map(([ex]) => ex),
    ['back-squat'],
  );
  assert.deepEqual(periods.sources(month.workouts, 'biceps'), []);
  const both = [
    workout('x', now, item('leg-extension', done(40, 10, 0)), item('back-squat', squat, squat)),
    workout('y', now, item('back-squat', squat)),
  ];
  store.update(s => {
    s.mine = both;
  });
  assert.deepEqual(
    periods.sources(both, 'quads').map(([ex, sets]) => [ex, Math.round(sets)]),
    [
      ['back-squat', 3],
      ['leg-extension', 1],
    ],
  );
});
test('the strip shows weeks to who trains often, and months to who comes rarely', t => {
  const now = new Date(2026, 11, 24, 15).getTime();
  t.mock.timers.enable({ apis: ['Date'], now });
  const have = days =>
    store.update(s => {
      s.mine = days.map(d => workout(`d${d}`, now - d * DAY, item('back-squat', done(100, 8, 0))));
    });
  have([1, 3, 5, 8, 10, 12, 15, 200]);
  const rare = periods.strip(now);
  assert.equal(rare.of, 'month');
  assert.equal(rare.slots.length, 12);
  assert.equal(rare.slots.at(-1).from, periods.monthStart(now));
  assert.equal(
    rare.slots.reduce((a, s) => a + s.workouts.length, 0),
    8,
  );
  have([1, 3, 5, 8, 10, 12, 15, 17, 200]);
  const often = periods.strip(now);
  assert.equal(often.of, 'week');
  assert.deepEqual([...new Set(often.slots.map(s => new Date(s.month).getMonth()))], [9, 10, 11]);
  assert.equal(
    often.slots.reduce((a, s) => a + s.workouts.length, 0),
    8,
  );
  assert.ok(often.slots.every(s => new Date(s.from).getDay() === 1));
  have([1, 3]);
  assert.equal(periods.strip(now).of, 'week', 'nothing older to show');
});
test('muscles rest two days after two hard sets', t => {
  const now = new Date(2026, 11, 24, 15).getTime();
  t.mock.timers.enable({ apis: ['Date'], now });
  const at = (hours, ...sets) => ({
    ...workout(`h${hours}`, now - hours * 36e5, item('back-squat', ...sets)),
    end: now - hours * 36e5,
  });
  const hard = done(100, 8, 0);
  const tired = (...w) => {
    store.update(s => {
      s.mine = w;
    });
    return periods.tired().has('quads');
  };
  assert.equal(tired(at(20, hard, hard)), true);
  assert.equal(tired(at(20, hard)), false);
  assert.equal(tired(at(L.RECOVERY_HOURS + 1, hard, hard)), false);
  assert.equal(tired(at(20, hard), at(L.RECOVERY_HOURS - 1, hard, hard)), true);
});
test('a week ends at midnight and begins seven days before, also on its first and last moment', t => {
  const now = new Date(2026, 11, 24, 15).getTime();
  t.mock.timers.enable({ apis: ['Date'], now });
  const end = new Date(2026, 11, 25).getTime();
  const at = (id, start) => workout(id, start, item('back-squat', done(100, 8, 0)));
  store.update(s => {
    s.mine = [at('last', end - 1), at('first', end - 7 * DAY + 1), at('before', end - 7 * DAY - 1)];
  });
  assert.deepEqual(
    periods.period('week').workouts.map(w => w.id),
    ['last', 'first'],
  );
  assert.ok(periods.week().quads > 1.5 && periods.week().quads < 2.1, 'two sets, not three');
  near(periods.realWeek().quads, periods.week().quads);
  store.update(s => {
    s.mine = [at('one', end - 2 * DAY)];
  });
  const { colours, sets } = periods.period('week');
  near(colours.quads, effort.periodColour([sets.quads]));
  near(periods.period('year').colours.quads, effort.periodColour([sets.quads, ...Array(51).fill(0)]));
  assert.notEqual(periods.unitOf('year'), periods.unitOf('week'));
  assert.equal(periods.unitOf('month'), periods.unitOf('year'));
});
test('a month begins and ends at midnight of its first days, and a week belongs to the month of its Thursday', t => {
  const now = new Date(2026, 11, 24, 15).getTime();
  t.mock.timers.enable({ apis: ['Date'], now });
  const first = new Date(2026, 11, 1).getTime();
  const next = new Date(2027, 0, 1).getTime();
  const at = (id, start) => workout(id, start, item('back-squat', done(100, 8, 0)));
  store.update(s => {
    s.mine = [at('new year', next), at('eve', next - 1), at('first', first), at('november', first - 1)];
  });
  const month = periods.month(first);
  assert.deepEqual(
    month.workouts.map(w => w.id),
    ['eve', 'first'],
  );
  near(month.hard, 2 * (month.hard / month.workouts.length));
  near(month.sets.quads, month.hard);
  // 1 October 2026 is a Thursday: the week from Monday 28 September is October's. 31 December too: the week goes to December.
  const { of, slots } = periods.strip(now);
  assert.equal(of, 'week');
  assert.deepEqual(
    [slots[0], slots.at(-1)].map(s => [new Date(s.from).toDateString(), new Date(s.month).getMonth()]),
    [
      ['Mon Sep 28 2026', 9],
      ['Mon Dec 28 2026', 11],
    ],
  );
  assert.equal(slots.length, 14);
  // 1 May 2026 is a Friday: that week is April's, and not on the strip of May to July.
  const summer = periods.strip(new Date(2026, 6, 10).getTime());
  assert.equal(new Date(summer.slots[0].from).toDateString(), 'Mon May 04 2026');
});
test('eight workouts in the three months are enough for weeks, also when one lies on the edge', t => {
  const now = new Date(2026, 11, 24, 15).getTime();
  t.mock.timers.enable({ apis: ['Date'], now });
  const edge = new Date(2026, 9, 1).getTime();
  const have = starts =>
    store.update(s => {
      s.mine = starts.map((d, k) => workout(`e${k}`, d, item('back-squat', done(100, 8, 0)))).reverse();
    });
  const seven = Array.from({ length: 7 }, (_, k) => edge + (k + 1) * DAY);
  have([edge - 1, edge, ...seven]);
  assert.equal(periods.strip(now).of, 'week');
  have([edge - 1, ...seven]);
  assert.equal(periods.strip(now).of, 'month');
});
test('a muscle hardly touched is not named as trained, and helpers are', () => {
  const list = [workout('s', 1e12, item('back-squat', done(100, 8, 0)))];
  const all = store.musclesIn(list[0]);
  for (const m of Object.keys(all)) assert.equal(periods.sources(list, m).length, all[m] >= 0.05 ? 1 : 0, m);
  assert.deepEqual(periods.sources(list, 'nothing of the kind'), []);
});
test('of muscles with equal sets the one the exercises work harder is named first, so pull-ups name the biceps', () => {
  const { muscles, work } = L.scoreHistory([workout('p', 1e12, item('pull-up', done(0, 8, 0), done(0, 7, 1)))]);
  const order = L.mostFirst(work.get('p'));
  const all = Object.entries(muscles.get('p')).sort(order);
  assert.deepEqual(
    all.slice(0, 3).map(([m]) => m),
    ['lats', 'upper_back', 'biceps'],
  );
  assert.equal(all[2][1], Object.fromEntries(all).rotator_cuff, 'equal by their sets');
  const more = [
    ['biceps', 1],
    ['rotator_cuff', 2],
  ];
  assert.equal(more.sort(order)[0][0], 'rotator_cuff', 'more sets come first whatever the share');
});
