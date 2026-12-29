// A finished workout beside the time before, and the kilograms moved.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { done, item, L } from './app.mjs';

const { store, against: A } = L;
await store.open();
const { S, update } = store;
const DAY = 864e5;
const T0 = Date.now() - 40 * DAY;
const at = (id, days, items, more) => ({
  id,
  name: id,
  start: T0 + days * DAY,
  end: T0 + days * DAY + 36e5,
  gym: '',
  bodyKg: 80,
  items,
  ...more,
});
const given = (...list) =>
  update(s => {
    s.mine = list;
  });
const of = id => S.mine.find(w => w.id === id);
const said = id => A.against(of(id)).map(a => a && [a.says, a.percent, a.more]);
beforeEach(() =>
  update(s => {
    s.gymId = '';
    Object.assign(s.settings, { easier: null, lightWeeks: [], bodyKg: 80, bodyAt: 1 });
  }),
);

test('more weight with the same reps is up by the weight, and the first time has nothing before it', () => {
  given(
    at('a', 0, [item('bench-press', done(70, 8), done(70, 8), done(70, 7))]),
    at('b', 7, [item('bench-press', done(72.5, 8), done(72.5, 8), done(72.5, 7)), item('back-squat', done(90, 5))]),
  );
  assert.deepEqual(said('a'), [null]);
  assert.deepEqual(said('b'), [['up', 3.6, 0], null]); // 72.5 / 70 = 1.0357
  assert.equal(A.against(of('b'))[0].at, of('a').start);
  assert.deepEqual(A.better(of('b')), { up: 1, of: 1 });
  assert.deepEqual(A.better(of('a')), { up: 0, of: 0 });
});
test('with the same best set the reps of all sets decide, but only between the same sets', () => {
  const sets = (...n) => n.map(k => done(70, k));
  given(
    at('a', 0, [item('bench-press', ...sets(8, 7, 6))]),
    at('b', 1, [item('bench-press', ...sets(8, 8, 7))]),
    at('c', 2, [item('bench-press', ...sets(8, 8, 7))]),
    at('d', 3, [item('bench-press', ...sets(8, 7, 7))]),
    at('e', 4, [item('bench-press', ...sets(8, 7, 7, 7))]),
  );
  assert.deepEqual(
    ['b', 'c', 'd', 'e'].map(id => said(id)[0]),
    [
      ['up', 0, 2],
      ['same', 0, 0],
      ['down', 0, -1],
      [null, 0, 0],
    ],
  );
  assert.deepEqual(A.better(of('e')), { up: 0, of: 0 }, 'one set more is not stronger and not weaker');
});
test('how it felt changes nothing: the same sets are the same', () => {
  const felt = rir => ({ ...done(70, 8), rir });
  given(at('a', 0, [item('bench-press', felt(3))]), at('b', 1, [item('bench-press', felt(0))]));
  assert.deepEqual(said('b'), [['same', 0, 0]]);
});
test('a kilo less on the scale is no weaker pull-up', () => {
  given(
    at('a', 0, [item('pull-up', done(0, 8))], { bodyKg: 82 }),
    at('b', 1, [item('pull-up', done(0, 8))], { bodyKg: 79 }),
    at('c', 2, [item('pull-up', done(0, 9))], { bodyKg: 79 }),
  );
  assert.deepEqual(said('b'), [['same', 0, 0]]);
  assert.equal(said('c')[0][0], 'up');
});
test('a machine is compared in its own gym, a barbell everywhere', () => {
  const both = kg => [item('lat-pulldown', done(kg, 10)), item('bench-press', done(kg, 10))];
  given(at('a', 0, both(50), { gym: 'one' }), at('b', 1, both(60), { gym: 'two' }), at('c', 2, both(55), { gym: 'one' }));
  assert.deepEqual(said('b'), [null, ['up', 20, 0]]);
  assert.equal(said('c')[0][0], 'up');
  assert.equal(said('c')[1][0], 'down');
  assert.equal(A.against(of('c'))[0].at, of('a').start);
});
test('twice in one workout: the first one stands beside the first one', () => {
  given(
    at('a', 0, [item('bench-press', done(60, 8)), item('bench-press', done(40, 20))]),
    at('b', 1, [item('bench-press', done(60, 8)), item('bench-press', done(40, 15))]),
  );
  const [one, two] = A.against(of('b'));
  assert.equal(one.item.sets[0].kg, 60);
  assert.equal(two, null);
});
test('an easier week gets no verdict and is nothing to compare with', () => {
  given(
    at('a', 0, [item('bench-press', done(70, 8))]),
    at('b', 7, [item('bench-press', done(60, 8))]),
    at('c', 14, [item('bench-press', done(70, 8))]),
  );
  update(s => {
    s.settings.lightWeeks = [{ from: of('b').start - 1, until: of('b').start + DAY }];
  });
  assert.deepEqual(said('b')[0]?.[0] ?? null, null);
  assert.deepEqual(said('c'), [['same', 0, 0]]);
  assert.equal(A.against(of('c'))[0].at, of('a').start);
});
test('sets that were not done count nowhere', () => {
  given(
    at('a', 0, [item('bench-press', done(70, 8))]),
    at('b', 1, [item('bench-press', { kg: 100, n: 8 })]),
    at('c', 2, [item('bench-press', done(70, 8), { kg: 100, n: 8 })]),
  );
  assert.deepEqual(said('b'), [null]);
  assert.deepEqual(said('c'), [['same', 0, 0]]);
  assert.equal(A.moved(of('c')), 560);
});
test('kilograms moved: two dumbbells and both sides count twice, the body, help, bands and holds do not', () => {
  const kg = (ex, ...sets) => A.moved(at('x', 0, [item(ex, ...sets)]));
  assert.equal(kg('bench-press', done(72.5, 8), done(72.5, 8), done(72.5, 7)), 1667.5);
  assert.equal(kg('lateral-raise', done(10, 12), done(10, 12), done(10, 11)), 700);
  assert.equal(kg('dumbbell-row', done(28, 10)), 560);
  assert.equal(kg('pull-up', done(0, 8)), 0);
  assert.equal(kg('pull-up', done(10, 8)), 80);
  assert.equal(kg('farmers-hold', done(30, 40)), 0);
});
test('a long history is worked out quickly', () => {
  const exs = ['bench-press', 'back-squat', 'pull-up', 'lat-pulldown', 'dumbbell-curl', 'lateral-raise'];
  const list = Array.from({ length: 800 }, (_, k) =>
    at(
      `w${k}`,
      k - 800,
      exs.map(ex => item(ex, done(40 + (k % 9), 8), done(40, 8), done(40, 8))),
    ),
  );
  const t = performance.now();
  assert.equal(A.compare(list).size, 800);
  assert.ok(performance.now() - t < 1500);
});
