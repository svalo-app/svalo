// Files of other apps as people really have them: odd layouts, wrong rows, several at once. Nothing is guessed and nothing breaks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { done, item, L } from './app.mjs';

const { load, match } = L;
await L.store.open();
const at = (...d) => new Date(...d).getTime();
const file = (name, data) => new File([data], name);
const STRONG = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Seconds,RPE';
const row = (date, name, order, weight, reps, rpe = '') => `${date},W,1h,${name},${order},${weight},${reps},0,${rpe}`;
const strong = (...rows) => L.readCsv([STRONG, ...rows].join('\n'));

test('a table: what cuts the cells, quotes, line ends and empty lines', () => {
  const read = t => L.readTable(t).rows;
  assert.deepEqual(read('\uFEFFA, b \r\n1,2\r\n\r\n3\r4,5,6'), [
    { a: '1', b: '2' },
    { a: '3', b: '' },
    { a: '4', b: '5' },
  ]);
  assert.deepEqual(read('a;b\n"x;""y""\nz";1,5'), [{ a: 'x;"y"\nz', b: '1,5' }]);
  assert.deepEqual(read('a\tb\n5" pipe\t2'), [{ a: '5" pipe', b: '2' }]);
  assert.deepEqual(L.readTable('a,b'), { columns: ['a', 'b'], rows: [] });
  assert.deepEqual(L.readTable(''), { columns: [], rows: [] });
});
test('dates: noon without a clock, midnight and noon in words, and no such day', () => {
  assert.equal(L.when('2026-03-02'), at(2026, 2, 2, 12));
  assert.equal(L.when('2026-03-02 07:05'), at(2026, 2, 2, 7, 5));
  assert.equal(L.when('Mar 2, 2026, 12:10 AM'), at(2026, 2, 2, 0, 10));
  assert.equal(L.when('Mar 2, 2026, 12:10 PM'), at(2026, 2, 2, 12, 10));
  for (const bad of ['2026-13-02', '2026-02-30', '30 Foo 2026', 'yesterday', '']) assert.equal(L.when(bad), null, bad);
  assert.deepEqual(['1h 8m', '42m', '90', '30s', '', undefined, 'long'].map(L.lasting), [4080e3, 2520e3, 90e3, 30e3, 0, 0, 0]);
});
test('reps left from the effort, and none from a value that makes no sense', () => {
  const o = strong(
    ...[10, 9.5, 8, 7, 6, 1, 0, 11, ''].map((rpe, k) => row(`2026-03-0${k + 1} 10:00:00`, 'Squat', 1, 100, 5, rpe)),
  );
  assert.deepEqual(
    o.workouts.map(w => w.items[0].sets[0].rir),
    [0, 1, 2, 3, 5, 5, undefined, undefined, undefined],
  );
});
test('rows that cannot be read are counted, notes and rest are not sets', () => {
  const o = strong(
    row('someday', 'Squat', 1, 100, 5),
    row('2026-03-01 10:00:00', 'Squat', 1, 100, 5),
    row('2026-03-01 10:00:00', 'Squat', 'Note', 0, 0),
    row('2026-03-01 10:00:00', 'Squat', 'W', 60, 5),
    row('2026-03-01 10:00:00', '', 2, 100, 5),
    row('2026-03-01 10:00:00', 'Squat', 'F', 100, 4),
    row('2026-03-01 10:00:00', 'Bench', 1, 0, 4),
    row('2026-03-01 10:00:00', 'Squat', 'D', 80, 9),
  );
  assert.deepEqual([o.unread, o.warm, o.workouts.length], [1, 1, 1]);
  assert.deepEqual(
    o.workouts[0].items.map(i => [i.name, i.sets.map(s => [s.weight, s.reps, s.rir, s.drop])]),
    [
      [
        'Squat',
        [
          [100, 5, undefined, undefined],
          [100, 4, 0, undefined],
        ],
      ],
      ['Bench', [[null, 4, undefined, undefined]]],
      ['Squat', [[80, 9, undefined, true]]],
    ],
    'the order of the training stays',
  );
  assert.equal(o.workouts[0].end - o.workouts[0].start, 36e5);
  assert.equal(L.readCsv('a,b\n1,2'), null, 'a table of something else');
});
test('several files at once: one is damaged, one is in pounds, one is nothing', async () => {
  const csv = (day, unit = 'kg') =>
    `${STRONG.replace('Weight', `Weight (${unit})`)}\n${row(`2026-03-0${day} 10:00:00`, 'Squat', 1, 100, 5)}`;
  const o = await load.readFiles([
    file('a.csv', csv(1)),
    file('b.zip', new Uint8Array([0x50, 0x4b, 1, 2, 3])),
    file('c.csv', csv(2)),
    file('d.csv', csv(3, 'lb')),
    file('e.txt', 'Hello'),
    file('f.fit', 'not a file of a watch'),
  ]);
  assert.deepEqual([o.unit, o.workouts.length], ['kg', 3]);
  assert.deepEqual(
    load.plan(o, { Squat: 'back-squat' }, o.unit, 'hall', []).workouts.map(w => w.items[0].sets[0].kg),
    [100, 100, 45.4],
    'pounds become kilograms',
  );
  assert.equal(await load.readFiles([file('e.txt', 'Hello')]), null);
  assert.equal(await load.readFiles([file('a.csv', STRONG)]), null, 'no workout in it');
  assert.equal(await load.readFiles([]), null);
});

const other = (...workouts) => ({ app: 'strong', unit: 'kg', warm: 0, unread: 0, workouts });
const T = at(2026, 2, 2, 10);
const one = (name, sets, start = T, more = {}) => ({ name: 'W', start, end: start + 36e5, items: [{ name, sets }], ...more });
const set = (weight, reps, more = {}) => ({ weight, reps, seconds: null, ...more });
const planned = (o, links, unit = 'kg', mine = []) => load.plan(o, links, unit, 'hall', mine);
const kinds = p => p.workouts[0]?.items.map(i => [i.ex, i.sets.map(s => [s.kg, s.n])]);
test('weights and reps nobody can do are left out and counted', () => {
  const o = other(
    one('X', [set(100, 5), set(5000, 5), set(100, 20_000), set(100, null), set(null, 5), set(100, 5, { rir: 1, drop: true })]),
  );
  const p = planned(o, { X: 'back-squat' });
  assert.deepEqual([p.sets, p.out], [3, 3]);
  assert.deepEqual(p.workouts[0].items[0].sets, [
    { kg: 100, n: 5, done: 1 },
    { kg: null, n: 5, done: 1 },
    { kg: 100, n: 5, done: 1, rir: 1, drop: true },
  ]);
  assert.deepEqual([p.workouts[0].gym, p.workouts[0].id], ['hall', `from-strong-${T}`]);
  assert.deepEqual(kinds(planned(o, { X: 'back-squat' }, 'lb')), [
    [
      'back-squat',
      [
        [45.4, 5],
        [null, 5],
        [45.4, 5],
      ],
    ],
  ]);
  const none = planned(o, {});
  assert.deepEqual([none.workouts.length, none.out], [0, 6]);
  const hold = other(
    one('P', [
      { weight: 0, reps: null, seconds: 45 },
      { weight: null, reps: 5, seconds: null },
    ]),
  );
  assert.deepEqual(kinds(planned(hold, { P: 'plank' })), [['plank', [[0, 45]]]], 'a hold needs its seconds');
});
test('a minus is help: the assisted version where there is one, else no weight', () => {
  const o = other(one('X', [set(-20, 8), set(-15, 8), set(null, 3), set(-20, 8)]));
  assert.deepEqual(kinds(planned(o, { X: 'pull-up' })), [
    [
      'pull-up~help:machine',
      [
        [20, 8],
        [15, 8],
      ],
    ],
    ['pull-up', [[0, 3]]],
    ['pull-up~help:machine', [[20, 8]]],
  ]);
  assert.equal(load.minus(o, 'X', 'pull-up'), true);
  assert.equal(load.minus(o, 'Y', 'pull-up'), false);
  assert.equal(load.minus(o, 'X', 'pull-up~help:machine'), false);
  assert.deepEqual(kinds(planned(o, { X: 'back-squat' })), [
    [
      'back-squat',
      [
        [null, 8],
        [null, 8],
        [null, 3],
        [null, 8],
      ],
    ],
  ]);
  assert.equal(load.helpOf('back-squat'), null);
  const p = planned(o, { X: 'pull-up' });
  assert.equal(new Set(p.workouts[0].items.map(i => i.id)).size, 3, 'each part has an id of its own');
});
test('what was logged here at that time is not loaded again', () => {
  const o = other(one('X', [set(100, 5)]));
  const mine = (from, to, id = 'mine') => [{ id, name: '', start: T + from * 6e4, end: T + to * 6e4, items: [] }];
  const loaded = m => planned(o, { X: 'back-squat' }, 'kg', m).workouts.length;
  assert.equal(loaded(mine(-90, -30)), 1);
  assert.equal(loaded(mine(-90, 5)), 0);
  assert.equal(loaded(mine(20, 40)), 0);
  assert.equal(loaded(mine(60, 90)), 0, 'the clocks of two apps differ by a moment');
  assert.equal(loaded(mine(62, 90)), 1);
  assert.equal(loaded([{ id: 'open', start: T + 6e5, items: [] }]), 0, 'also one without an end');
  assert.equal(loaded(mine(60, 90, 'from-strong-5')), 1, 'two trainings right after each other in one file are two');
  const twice = other(one('X', [set(100, 5)]), one('X', [set(100, 5)]));
  assert.deepEqual([planned(twice, { X: 'back-squat' }).workouts.length, planned(twice, { X: 'back-squat' }).here], [1, 1]);
});
test('supersets of a file stay together and never meet those of another workout', () => {
  const pair = start => ({
    ...one('A', [set(50, 8)], start),
    items: ['A', 'B'].map(name => ({ name, ss: '0', sets: [set(50, 8)] })),
  });
  const p = planned(other(pair(T), pair(T + 864e5)), { A: 'bench-press', B: 'barbell-row' });
  const ss = p.workouts.map(w => new Set(w.items.map(i => i.ss)));
  assert.ok(ss.every(s => s.size === 1));
  assert.notEqual([...ss[0]][0], [...ss[1]][0]);
});
test('loaded workouts stand in the history by date, and taking them back brings the examples back', () => {
  const { S, update } = L.store;
  const w = (id, start) => ({ id, name: '', start, end: start + 1, items: [item('dip', done(0, 5))] });
  update(s => {
    s.mine = [];
    s.sampleFrom = 5;
  });
  const undo = load.keep([w('b', 200), w('a', 100), w('c', 300)]);
  assert.deepEqual([S.mine.map(o => o.id).join(''), S.sampleFrom], ['cba', null]);
  undo();
  assert.deepEqual([S.mine, S.sampleFrom], [[], 5]);
  update(s => {
    s.sampleFrom = null;
  });
});
test('names of other apps: order, brackets and plurals do not matter, but nothing is stretched', () => {
  assert.equal(match.match('Barbell Squats'), match.match('Squat (Barbell)'));
  assert.equal(match.keyOf('The Push-Ups'), match.keyOf('push up'));
  assert.equal(match.keyOf('Farmer’s Press'), match.keyOf('press farmer'));
  assert.equal(match.match('constructor'), null);
  assert.equal(match.match(''), null);
  assert.equal(match.match('Pull-up, wide grip, slowly backwards'), null, 'one unknown word is a question');
  assert.ok(match.match('Pull-up, wide grip').startsWith('pull-up~'));
  assert.ok(match.title('') && match.title('99999') === match.title(''));
  assert.ok(match.guesses('Barbell Bench Pres').length <= 3);
  assert.deepEqual(match.guesses('Qwertz'), []);
  const list = [
    { title: 'Lying Leg Curl' },
    { title: 'Bench Press' },
    { title: 'Leg Curl' },
    { title: 'Seated Leg Curl' },
    { title: 'Leg Curl Lying (Machine)' },
  ];
  const near = match.likely('lying-leg-curl', list).map(o => o.title);
  assert.equal(near.length, 3);
  assert.ok(near[0].includes('Lying') && !near.includes('Bench Press'));
});
test('the table for other apps: numbered sets, drop sets by letter, empty where there is nothing to say', () => {
  const start = at(2026, 2, 5, 7, 3, 9);
  const sets = [done(60, 5, 5), { ...done(50, 9, 0), drop: true }, done(60, 4), { kg: 70, n: 1 }];
  const text = L.table([
    { id: 'b', name: 'B', start, items: [item('plank', done(0, 40))] },
    { id: 'a', name: 'A', start: start - 864e5, end: start - 864e5 + 45 * 6e4, items: [item('back-squat', ...sets)] },
  ]);
  const lines = text.trim().split('\r\n').slice(1);
  const name = L.exercise('back-squat').name;
  assert.deepEqual(lines, [
    `2026-03-04 07:03:09,A,45m,${name},1,60,kg,5,,6,,`,
    `2026-03-04 07:03:09,A,45m,${name},D,50,kg,9,,10,,`,
    `2026-03-04 07:03:09,A,45m,${name},2,60,kg,4,,,,`,
    `2026-03-05 07:03:09,B,1m,${L.exercise('plank').name},1,0,kg,,40,,,`,
  ]);
});
