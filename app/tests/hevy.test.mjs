// Hevy, both ways, against made-up workouts in the shape its users describe. Never tried with the real Hevy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { done, L } from './app.mjs';

const { hevy, load, store } = L;
await store.open();
const AT = Date.UTC(2026, 11, 1, 17);
const iso = at => new Date(at).toISOString();
const set = (weight_kg, reps, more = {}) => ({
  type: 'normal',
  weight_kg,
  reps,
  distance_meters: null,
  duration_seconds: null,
  rpe: null,
  ...more,
});
const there = (id, at, exercises, more = {}) => ({
  id,
  title: 'Push',
  start_time: iso(at),
  end_time: iso(at + 36e5),
  updated_at: iso(at + 36e5),
  exercises: exercises.map(([title, ...sets]) => ({ title, exercise_template_id: `T-${title}`, superset_id: null, sets })),
  ...more,
});
const BENCH = 'Bench Press (Barbell)';
const add = (list, mine = []) => {
  const o = hevy.fromHevy(list);
  return load.plan(o, load.link(o), 'kg', 'hall', mine).workouts;
};
const ours = (id, at, ...items) => ({
  id,
  name: 'Mine',
  start: at,
  end: at + 36e5,
  gym: 'hall',
  items: items.map(([ex, ...sets], k) => ({ id: `${id}${k}`, ex, sets })),
});
const none = new Set();

test('a workout from Hevy arrives with weights, effort and drop sets, without the warm-ups', () => {
  const h = there('h1', AT, [
    [
      BENCH,
      set(40, 10, { type: 'warmup' }),
      set(80, 8, { rpe: 8 }),
      set(80, 6, { type: 'failure' }),
      set(60, 10, { type: 'dropset' }),
      set(80, 8, { rpe: 6 }),
    ],
  ]);
  const [w] = add([h]);
  assert.equal(w.start, AT);
  assert.equal(w.items[0].ex, 'bench-press');
  assert.deepEqual(
    w.items[0].sets.map(s => [s.kg, s.n, s.rir, !!s.drop]),
    [
      [80, 8, 2, false],
      [80, 6, 0, false],
      [60, 10, undefined, true],
      [80, 8, 5, false],
    ],
  );
  assert.equal(w.hevy.id, 'h1');
});
test('what was added is not new the next time, and a change in Hevy is seen once', () => {
  const h = there('h1', AT, [[BENCH, set(80, 8)]]);
  const mine = add([h]);
  assert.deepEqual(hevy.compare([h], [], mine, none), { fresh: [], changed: [], both: [], pairs: [], gone: [] });
  const later = there('h1', AT, [[BENCH, set(82.5, 8)]]);
  const c = hevy.compare([later], [], mine, none);
  assert.equal(c.changed.length, 1);
  const now = hevy.updated(mine[0], later, load.link(hevy.fromHevy([later])));
  assert.equal(now.id, mine[0].id);
  assert.equal(now.items[0].sets[0].kg, 82.5);
  assert.equal(hevy.compare([later], [], [now], none).changed.length, 0);
});
test('changed in both: it stays as it is here', () => {
  const [w] = add([there('h1', AT, [[BENCH, set(80, 8)]])]);
  const mine = { ...w, items: [{ ...w.items[0], sets: [done(85, 8)] }] };
  const c = hevy.compare([there('h1', AT, [[BENCH, set(82.5, 8)]])], [], [mine], none);
  assert.deepEqual([c.changed.length, c.both.length], [0, 1]);
});
test('logged in both apps by hand, or loaded from a file before: connected, never doubled', () => {
  const h = there('h1', AT, [[BENCH, set(80, 8)]]);
  const byHand = ours('a', AT + 5 * 6e4, ['bench-press', done(80, 8)]);
  const c = hevy.compare([h], [], [byHand], none);
  assert.deepEqual([c.fresh.length, c.pairs.length], [0, 1]);
  const linked = hevy.linkTo(c.pairs[0].mine, c.pairs[0].theirs);
  assert.deepEqual({ ...linked, hevy: undefined }, { ...byHand, hevy: undefined }, 'nothing else changes');
  assert.equal(hevy.toSend([linked]).length, 0, 'and it is not sent either');
  // Hevy's file has no seconds, its interface has.
  const csv = { ...ours(`from-hevy-${AT}`, AT, ['bench-press', done(80, 8)]) };
  assert.equal(hevy.compare([there('h1', AT + 23_000, [[BENCH, set(80, 8)]])], [], [csv], none).pairs.length, 1);
  assert.equal(add([there('h1', AT + 23_000, [[BENCH, set(80, 8)]])], [csv]).length, 0);
});
test('two trainings right after each other are two', () => {
  const [a, b] = [there('h1', AT, [[BENCH, set(80, 8)]]), there('h2', AT + 36e5, [[BENCH, set(60, 8)]])];
  const mine = add([a]);
  assert.equal(hevy.compare([a, b], [], mine, none).fresh.length, 1);
  assert.equal(add([b], mine).length, 1);
});
test('deleted in Hevy stays here, deleted here does not come back', () => {
  const h = there('h1', AT, [[BENCH, set(80, 8)]]);
  const mine = add([h]);
  assert.deepEqual(hevy.compare([], ['h1', 'unknown'], mine, none).gone, mine);
  assert.equal(hevy.compare([h], [], [], new Set(['h1'])).fresh.length, 0);
});
test('what is sent has every set, private, and nothing Hevy has no name for', () => {
  const names = hevy.namesThere([
    { id: 'T1', title: BENCH },
    { id: 'T2', title: 'Plank' },
  ]);
  const w = ours(
    'a',
    AT,
    ['bench-press', done(80, 8, 2), { ...done(60, 10), drop: true }, { kg: 80, n: 8 }],
    ['plank', done(0, 45)],
    ['wall-slide-lift-off', done(0, 10)],
  );
  const b = hevy.toHevy(w, ex => hevy.there(ex, names, {}));
  assert.equal(b.is_private, true);
  assert.equal(hevy.toHevy(w, ex => hevy.there(ex, names, {}), true).is_private, false, 'only when somebody switched it on');
  assert.deepEqual(
    b.exercises.map(e => e.exercise_template_id),
    ['T1', 'T2'],
  );
  assert.deepEqual(
    b.exercises[0].sets.map(s => [s.type, s.weight_kg, s.reps, s.rpe]),
    [
      ['normal', 80, 8, 8],
      ['dropset', 60, 10, null],
    ],
  );
  assert.deepEqual([b.exercises[1].sets[0].duration_seconds, b.exercises[1].sets[0].reps], [45, null]);
  assert.equal(
    hevy.toHevy({ ...w, items: [w.items[2]] }, () => null),
    null,
  );
});
test('a sent workout goes again only after a change here, and one from Hevy never', () => {
  const w = ours('a', AT, ['bench-press', done(80, 8)]);
  assert.equal(hevy.toSend([w]).length, 1);
  const sent = { ...w, hevy: { id: 'h', seen: 'x', mine: hevy.printHere(w), sent: true } };
  assert.equal(hevy.toSend([sent]).length, 0);
  const changed = { ...sent, items: [{ ...w.items[0], sets: [done(85, 8)] }] };
  assert.equal(hevy.toSend([changed]).length, 1);
  assert.equal(hevy.toSend([{ ...changed, hevy: { ...changed.hevy, sent: undefined } }]).length, 0);
  assert.equal(
    hevy.toSend([
      { ...w, sample: true },
      { ...w, end: undefined },
    ]).length,
    0,
  );
});
test('its own workout coming back from Hevy is no change', () => {
  const w = ours('a', AT, ['bench-press', done(80, 8, 1)]);
  const body = hevy.toHevy(w, () => 'T1');
  const sent = { ...w, hevy: { id: 'h', seen: hevy.printThere(body), mine: hevy.printHere(w), sent: true } };
  const back = { ...body, id: 'h', exercises: body.exercises.map(e => ({ ...e, title: BENCH })) };
  assert.deepEqual(hevy.compare([back], [], [sent], none), { fresh: [], changed: [], both: [], pairs: [], gone: [] });
});
test('the id is found in every wrapping seen so far', () => {
  for (const a of [{ id: 'x' }, { workout: { id: 'x' } }, { workout: [{ id: 'x' }] }, [{ id: 'x' }]])
    assert.equal(hevy.idIn(a), 'x');
  for (const a of [null, {}, 'ok', { workout: [] }]) assert.equal(hevy.idIn(a), null);
});
test('who may see the workouts in Hevy is chosen on each phone, and a yes that comes along counts for nothing', () => {
  const body = { hevy: { since: null, send: true, open: true, picked: {}, unsure: {} } };
  const back = L.join([{ kind: 'settings', id: 'me', v: 1, body }]).settings;
  assert.deepEqual([back.hevyOpen, back.hevy.send, 'open' in back.hevy], [false, true, false]);
  const [own, device] = L.split(L.fresh()).map(p => p.body);
  assert.ok(!('hevyOpen' in own) && device.hevyOpen === false);
});
