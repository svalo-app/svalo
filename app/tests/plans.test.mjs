// Plans by goal: every plan has to be possible, fit its time and train what the goal asks for.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';
import { hall } from './ui/hall.mjs';

const { belowMark, helps, letter, merge, minutesOf, mostDays, nothingFor, planFor, templatesOf, weekSets } = L.plans;
const { clashesOf, FILL, GOALS, KINDS, marksOf, SLOTS } = L.goals;
const kitOf = start => L.inside({ id: 'x', answers: start ? L.STARTS.find(s => s[0] === start)[1]() : {} });
const only = (...parts) => L.inside({ id: 'x', answers: L.only(parts) });
const KITS = { big: kitOf('big'), home: kitOf('home'), nothing: kitOf() };
const REAL = new Set(L.EXERCISES.map(e => e.id));
const legs = d => d.some(i => ['quads', 'hamstrings'].some(m => (L.exercise(i.ex).muscles[m] ?? 0) >= 0.7));

test('goals only name exercises, muscles and slots that exist', () => {
  for (const [id, s] of Object.entries(SLOTS)) for (const ex of s.from) assert.ok(REAL.has(ex), `${id}: ${ex}`);
  for (const k of KINDS) {
    for (const e of GOALS[k].week) assert.ok(SLOTS[e.slot], `${k}: ${e.slot}`);
    for (const m of Object.keys(marksOf([k]))) {
      assert.ok(FILL[m], `nothing fills up ${m}`);
      assert.ok(
        SLOTS[FILL[m]].from.some(ex => (L.exercise(ex).muscles[m] ?? 0) >= 0.5),
        `${FILL[m]} does not train ${m}`,
      );
    }
  }
});
test('every goal and every pair gives workouts that are possible, in time and without repeats', () => {
  const pairs = KINDS.flatMap((a, k) =>
    KINDS.slice(k + 1).flatMap(b => [
      [a, b],
      [b, a],
    ]),
  );
  for (const kinds of [...KINDS.map(k => [k]), ...pairs])
    for (const days of [1, 2, 3, 4])
      for (const minutes of [45, 90])
        for (const [place, kit] of Object.entries(KITS)) {
          const name = `${kinds.join(' + ')}, ${days} days, ${minutes} min, ${place}`;
          const week = planFor(kinds, { days, minutes, kit });
          assert.ok(week.length && week.length <= days, name);
          for (const d of week) {
            assert.ok(d.length > 0 && d.length <= 8, name);
            assert.ok(minutesOf(d) <= minutes, `${name}: ${minutesOf(d)}`);
            assert.equal(new Set(d.map(i => i.ex)).size, d.length, name);
            for (const i of d) {
              assert.deepEqual(L.missing(L.exercise(i.ex), kit), [], `${name}: ${i.ex}`);
              assert.ok(i.sets >= 2 && i.sets <= 4 && i.target.n[0] <= i.target.n[1], `${name}: ${i.ex}`);
            }
          }
          if (kinds.some(k => ['running', 'cycling'].includes(k))) assert.ok(week.filter(legs).length <= 2, name);
        }
});
test('each goal reaches its marks on its own', () => {
  const week = (k, minutes) => planFor([k], { days: mostDays([k]), minutes, kit: KITS.big });
  for (const k of KINDS.filter(o => o !== 'muscle')) assert.deepEqual(belowMark(week(k, 60), [k]), [], k);
  // Four sets of one exercise twice a week leave the calves just short of 10.
  const muscle = week('muscle', 75);
  assert.deepEqual(belowMark(muscle, ['muscle']), ['calves']);
  assert.equal(weekSets(muscle).calves, 9.5);
});
test('a runner who builds muscle gets 10 hard sets for everything with two leg days', () => {
  const kinds = ['running', 'muscle'];
  const want = { days: 4, minutes: 75, kit: KITS.big };
  const week = planFor(kinds, want);
  const sets = weekSets(week);
  for (const m of Object.keys(marksOf(['muscle']))) assert.ok(sets[m] >= 9.95, `${m} ${sets[m]}`);
  assert.equal(week.filter(legs).length, 2);
  // One day heavy as the runner needs it, the other with more reps.
  assert.deepEqual(week.flatMap(d => d.filter(i => i.ex === 'back-squat').map(i => i.target.n)).sort(), [
    [5, 6],
    [6, 10],
  ]);
  assert.deepEqual(helps(kinds, want), []);
  assert.deepEqual(helps(kinds, { ...want, days: 3 }), [{ what: 'day', left: 0 }]);
});
test('goals share a movement instead of doing it twice', () => {
  const both = merge(['running', 'muscle']);
  assert.equal(both.filter(e => e.slot === 'squat').length, 1);
  // Pull-up and pulldown are the same place.
  assert.equal(merge(['climbing', 'muscle']).filter(e => ['pull', 'pullup'].includes(e.slot)).length, 1);
  assert.equal(marksOf(['running', 'muscle']).quads, 10);
  assert.equal(marksOf(['running', 'lifts']).quads, 4);
  assert.deepEqual(
    clashesOf(['running', 'muscle', 'cycling']).map(c => c.text),
    ['legs', 'two'],
  );
});
test('a plan becomes ordinary templates, the same day only once', () => {
  const run = templatesOf(planFor(['running'], { days: 2, minutes: 60, kit: KITS.big }), 'Running', 1000);
  assert.deepEqual(
    run.map(o => [o.name, o.made]),
    [['Running', 1000]],
  );
  assert.equal(templatesOf(planFor(['health'], { days: 2, minutes: 60, kit: KITS.big }), 'Health').length, 1);
  const mixed = templatesOf(planFor(['running', 'muscle'], { days: 4, minutes: 75, kit: KITS.big }), 'Mix', 1000);
  assert.deepEqual(
    mixed.map(o => [o.name, o.made]),
    [0, 1, 2, 3].map(k => [`Mix ${letter(k)}`, 1000 + k]),
  );
  assert.equal(new Set(mixed.map(o => o.id)).size, 4);
  assert.deepEqual(Object.keys(mixed[0].items[0]).sort(), ['ex', 'sets', 'target']);
});
test('the ready templates by goal reach what the goal asks for', () => {
  const low = {};
  for (const k of KINDS) {
    const mine = L.ready.READY.filter(r => r.group === 'goal' && r.id.startsWith(`for_${k}`));
    assert.ok(mine.length, k);
    const week = mine.flatMap(r => Array.from({ length: r.times }, () => r.items));
    for (const d of week) assert.ok(minutesOf(d) <= 65, `${k}: ${minutesOf(d)} min`);
    for (const r of mine) for (const i of r.items) assert.deepEqual(L.missing(L.exercise(i.ex), KITS.big), [], i.ex);
    const sets = weekSets(week);
    low[k] = belowMark(week, [k]).map(m => `${m} ${Math.round(sets[m] * 10) / 10}`);
  }
  // Two simple templates twice a week come close to 10 hard sets, not to all of them.
  assert.deepEqual(low.muscle, ['upper_back 9', 'shoulders_side 8', 'shoulders_rear 6', 'abs 8']);
  delete low.muscle;
  assert.deepEqual(Object.values(low).flat(), []);
});
test('without a last time the reps start in the middle of the target', () => {
  assert.deepEqual(
    L.makeItem('back-squat', undefined, 2, undefined, { target: { n: [3, 5] } }).sets.map(s => s.n),
    [4, 4],
  );
  assert.deepEqual(
    L.makeItem('back-squat', undefined, 1).sets.map(s => s.n),
    [10],
  );
  const before = { id: 'a', ex: 'back-squat', sets: [{ kg: 80, n: 7, done: 1 }] };
  assert.equal(L.makeItem('back-squat', before, 1, undefined, { target: { n: [3, 5] } }).sets[0].n, 7);
});

const GYMS = {
  ...KITS,
  hall: L.inside(hall()),
  dumbbells: only('dumbbells'),
  bands: only('band'),
  bar: only('pull-up-bar'),
};
const possible = (ex, kit) => L.missing(L.exercise(ex), kit).length === 0;
const alike = (a, b) => L.likeness(L.exercise(a), L.exercise(b));

test('a plan says which usual exercise it replaced, and names what the gym has nothing for', () => {
  const wish = { days: 4, minutes: 75 };
  const real = planFor(['running', 'muscle'], { ...wish, kit: GYMS.hall }).flat();
  assert.equal(real.find(i => i.ex === 'barbell-row').instead, 'seated-cable-row');
  assert.equal(real.find(i => i.ex === 'bench-press').instead, undefined, 'the usual one is there');
  assert.deepEqual(nothingFor(['running', 'muscle'], GYMS.hall), []);
  assert.deepEqual(nothingFor(['running', 'muscle'], GYMS.big), []);
  const none = nothingFor(['running', 'muscle'], GYMS.nothing);
  for (const ex of ['lat-pulldown', 'lateral-raise', 'dumbbell-curl']) assert.ok(none.includes(ex), `${ex} is left out unsaid`);
  for (const o of templatesOf([real], 'x')) for (const i of o.items) assert.ok(!('instead' in i), 'only the plan needs to know');
});
test('nothing in a plan is what its gym cannot do, and nothing is said to be swapped that was possible', () => {
  for (const [place, kit] of Object.entries(GYMS))
    for (const k of KINDS)
      for (const i of planFor([k], { days: 3, minutes: 75, kit }).flat()) {
        assert.ok(possible(i.ex, kit), `${k}, ${place}: ${i.ex}`);
        if (i.instead) assert.ok(!possible(i.instead, kit), `${k}, ${place}: ${i.instead} was possible`);
      }
});
test('a ready template is fitted to a gym: same job, nothing twice, nothing lost', () => {
  for (const [place, kit] of Object.entries(GYMS))
    for (const r of L.ready.READY) {
      const name = `${r.id}, ${place}`;
      const { items, swapped } = L.fit.fitted(r.items, kit);
      assert.equal(items.length, r.items.length, name);
      assert.equal(new Set(items.map(i => i.ex)).size, items.length, `${name}: twice the same`);
      assert.equal(items.filter((i, k) => i.ex !== r.items[k].ex).length, swapped, name);
      items.forEach((i, k) => {
        const was = r.items[k];
        assert.equal(i.sets, was.sets, name);
        if (possible(was.ex, kit)) assert.equal(i, was, `${name}: ${was.ex} was possible`);
        else if (i.ex !== was.ex) {
          assert.ok(possible(i.ex, kit), `${name}: ${i.ex}`);
          assert.ok(alike(was.ex, i.ex) >= 0.5, `${name}: ${i.ex} is no ${was.ex}`);
        }
      });
    }
  const big = L.ready.READY.map(r => L.fit.fitted(r.items, GYMS.big).swapped);
  assert.ok(
    big.every(n => n === 0),
    'a big gym needs no swaps',
  );
});
test('heavy barbell reps are not asked of a push-up, and a hold keeps no reps', () => {
  const squat = L.ready.READY.find(r => r.id === 'for_lifts_bench');
  const at = squat.items.findIndex(i => i.ex === 'bench-press');
  assert.ok(squat.items[at].target.n[1] <= 6);
  const { items } = L.fit.fitted(squat.items, GYMS.nothing);
  assert.equal(items[at].ex, 'push-up');
  assert.deepEqual(items[at].target.n, [8, 15]);
  for (const kit of Object.values(GYMS))
    for (const r of L.ready.READY)
      L.fit.fitted(r.items, kit).items.forEach((i, k) => {
        if (!!L.exercise(i.ex).timed !== !!L.exercise(r.items[k].ex).timed) assert.equal(i.target, undefined, `${r.id}: ${i.ex}`);
      });
});
