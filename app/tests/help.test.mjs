// Easier versions: what a machine takes off is known, what a band or a box takes off is not. 80 kg body.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

const { load, hevy, words } = L;
const done = (kg, n, rir) => ({ kg, n, done: 1, ...(rir == null ? {} : { rir }) });
const item = (ex, ...sets) => ({ id: ex, ex, sets });
const workout = (id, start, ...items) => ({ id, name: id, start, end: start, items });
const AIDED = ['pull-up~help:band', 'pull-up~help:feet on a box', 'chin-up~help:band', 'dip~help:feet on a box'];
const DAY = 864e5;

test('a band or a box never gives a record in kg, whatever was typed', () => {
  for (const ex of AIDED) {
    assert.equal(L.oneRepMaxOf(ex, done(20, 8, 2), 80), L.oneRepMaxOf(ex, done(0, 8, 2), 80), ex);
    assert.ok(L.oneRepMaxOf(ex, done(20, 8, 2), 80) < 2, `${ex} counts no kilograms`);
    assert.equal(words.also(ex, 20), '');
  }
  assert.ok(Math.abs(L.oneRepMaxOf('pull-up~help:machine', done(20, 8, 2), 80) - 75.4) < 0.1);
  assert.ok(Math.abs(L.oneRepMaxOf('pull-up', done(0, 8, 2), 80) - 100.5) < 0.1);
});
test('the body map still counts sets with a band by their reps', () => {
  const list = [workout('a', DAY, item(AIDED[0], done(0, 8, 2))), workout('b', 2 * DAY, item('pull-up', done(0, 8, 2)))];
  const { muscles } = L.scoreHistory(list);
  assert.ok(muscles.get('a').lats > 0);
  assert.equal(muscles.get('a').lats, muscles.get('b').lats);
});
test('feet on a box make a row under a bar harder, so that is no help', () => {
  assert.equal(L.exercise('inverted-row~help:feet on a box').aided, undefined);
});
test('a new workout does not take over a weight typed at a band, the saved one keeps it', () => {
  const last = item(AIDED[0], done(20, 8, 2));
  assert.deepEqual(L.makeItem(AIDED[0], last).sets, [{ kg: 0, n: 8 }]);
  assert.equal(words.setsText(last), '20 kg, not counted: 8');
  assert.deepEqual(L.makeItem('pull-up', item('pull-up', done(10, 8))).sets, [{ kg: 10, n: 8 }]);
});
test('a target of 10 kg extra does not become 10 kg of help', () => {
  const target = { kg: [10, 10], n: [5, 8] };
  assert.deepEqual(L.targetFor('pull-up~help:machine', 'pull-up', target), { target: { n: [5, 8] } });
  assert.deepEqual(L.targetFor('pull-up~grip:wide', 'pull-up', target), { target });
  assert.deepEqual(L.targetFor('pull-up~help:band', 'pull-up', { kg: [10, 10] }), {});
});

const strong = rows =>
  L.readCsv(
    `Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps,Distance,Seconds,Notes,Workout Notes,RPE\n${rows
      .map(([name, kg, n], k) => `2026-03-02 17:30:00,Pull,1h,${name},${k + 1},${kg},${n},0,0,,,`)
      .join('\n')}\n`,
  );
const bare = w => w.items.map(i => [i.ex, i.sets.map(s => [s.kg, s.n])]);
test('a minus in a file is help from a machine, and everything else stays as it was', () => {
  const o = strong([
    ['Pull Up', -20, 8],
    ['Pull Up', -15, 7],
    ['Pull Up', 0, 5],
    ['Pull Up', 10, 3],
    ['Push Up', -10, 12],
    ['Pull Up (Assisted)', 25, 9],
  ]);
  const links = load.link(o);
  const p = load.plan(o, links, 'kg', 'hall', []);
  assert.deepEqual(bare(p.workouts[0]), [
    [
      'pull-up~help:machine',
      [
        [20, 8],
        [15, 7],
      ],
    ],
    [
      'pull-up',
      [
        [0, 5],
        [10, 3],
      ],
    ],
    ['push-up', [[0, 12]]],
    ['pull-up~help:machine', [[25, 9]]],
  ]);
  assert.deepEqual([p.sets, p.out], [6, 0]);
  assert.ok(load.minus(o, 'Pull Up', 'pull-up') && load.minus(o, 'Push Up', 'push-up'));
  assert.ok(!load.minus(o, 'Pull Up (Assisted)', 'pull-up~help:machine'));
  // Every item has an id of its own, and loading again adds nothing.
  assert.equal(new Set(p.workouts[0].items.map(i => i.id)).size, 4);
  assert.equal(load.plan(o, links, 'kg', 'hall', p.workouts).workouts.length, 0);
  // One part removed by hand stays away.
  const less = [{ ...p.workouts[0], items: p.workouts[0].items.slice(1) }];
  assert.equal(load.plan(o, links, 'kg', 'hall', less).workouts.length, 0);
});
test('a workout loaded before the repair is not changed by loading the file again', () => {
  const o = strong([
    ['Pull Up', -20, 8],
    ['Pull Up', 0, 5],
  ]);
  const start = o.workouts[0].start;
  const old = {
    ...workout(`from-strong-${start}`, start, { ...item('pull-up', done(20, 8), done(0, 5)), id: `from-strong-${start}-0` }),
  };
  assert.equal(load.plan(o, load.link(o), 'kg', 'hall', [old]).workouts.length, 0);
});
test('numbers nobody can lift or do are left out and counted', () => {
  const o = strong([
    ['Pull Up', '1e308', 8],
    ['Pull Up', '-1e308', 8],
    ['Pull Up', 2001, 8],
    ['Pull Up', 10, '1e12'],
    ['Pull Up', 2000, 8],
  ]);
  const p = load.plan(o, load.link(o), 'kg', 'hall', []);
  assert.deepEqual(bare(p.workouts[0]), [['pull-up', [[2000, 8]]]]);
  assert.deepEqual([p.sets, p.out], [1, 4]);
});
test('a grip stays when a minus makes it help', () => {
  assert.equal(load.helpOf('pull-up~grip:wide'), L.versionId(L.exercise('pull-up'), { grip: 'wide', help: 'machine' }));
  assert.equal(load.helpOf('push-up'), null);
  assert.equal(load.helpOf('biceps-curl'), null);
});
test('Hevy never gets help as extra weight', () => {
  const only = hevy.namesThere([{ id: 'P', title: 'Pull Up' }]);
  assert.equal(hevy.there('pull-up~grip:wide', only, {}), 'P');
  assert.equal(hevy.there('pull-up~help:machine', only, {}), null);
  assert.equal(hevy.there(AIDED[0], only, {}), null);
  assert.equal(hevy.there(AIDED[0], only, { [AIDED[0]]: 'P' }), 'P');
  const w = workout('w', DAY, item(AIDED[0], done(20, 8, 2)));
  assert.equal(hevy.toHevy(w, () => 'P').exercises[0].sets[0].weight_kg, null);
});
