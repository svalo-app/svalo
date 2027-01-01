// Workouts from Strong, Hevy and Garmin, and the table for a spreadsheet.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { done, item, L } from './app.mjs';

const { load, match, store } = L;
const at = (...d) => new Date(...d).getTime();
const file = (name, data) => new File([data], name);
const strong = `Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE
2026-03-02 17:30:00,"Legs, heavy",1h 5m,"Squat (Barbell)",W,60.0,8,0,0.0,"","",
2026-03-02 17:30:00,"Legs, heavy",1h 5m,"Squat (Barbell)",1,100.0,5,0,0.0,"","",8
2026-03-02 17:30:00,"Legs, heavy",1h 5m,"Squat (Barbell)",Rest Timer,0,0,0,120.0,"","",
2026-03-02 17:30:00,"Legs, heavy",1h 5m,"Squat (Barbell)",2,102.5,5,0,0.0,"said ""ouch""
twice","",9.5
2026-03-02 17:30:00,"Legs, heavy",1h 5m,"Squat (Barbell)",D,80.0,10,0,0.0,"","",
2026-03-02 17:30:00,"Legs, heavy",1h 5m,"Plank",1,0,0,0,45.0,"","",
2026-03-02 17:30:00,"Legs, heavy",1h 5m,"Zercher Thing",1,40,8,0,0,"","",
2026-03-02 17:30:00,"Legs, heavy",1h 5m,"Running",1,0,0,3000,900,"","",
2026-03-04 18:00:00,Pull,42m,"Pull Up (Assisted)",1,25,8,0,0,"","",
`;
const hevy = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_lbs","reps","distance_miles","duration_seconds","rpe"
"Push","28 Mar 2025, 17:29","28 Mar 2025, 18:31","","Bench Press (Barbell)",,"",0,"warmup",45,10,,,
"Push","28 Mar 2025, 17:29","28 Mar 2025, 18:31","","Bench Press (Barbell)",0,"",1,"normal",225,5,,,8
"Push","28 Mar 2025, 17:29","28 Mar 2025, 18:31","","Lateral Raise (Dumbbell)",0,"",0,"failure",20,15,,,
"Push","28 Mar 2025, 17:29","28 Mar 2025, 18:31","","Lateral Raise (Dumbbell)",0,"",1,"dropset",15,12,,,
`;

test('Strong: sets, drop sets, holds and reps left; warm-ups and rest rows stay out', async () => {
  const o = await load.readFiles([file('strong.csv', strong)]);
  assert.deepEqual([o.app, o.unit, o.warm, o.workouts.length], ['strong', null, 1, 2]);
  const links = load.link(o);
  assert.deepEqual(links, {
    'Squat (Barbell)': 'back-squat',
    Plank: 'plank',
    'Zercher Thing': '',
    Running: '',
    'Pull Up (Assisted)': 'pull-up~help:machine',
  });
  const p = load.plan(o, links, 'kg', 'hall', []);
  const [legs, pull] = p.workouts;
  assert.deepEqual([legs.name, legs.start, legs.end - legs.start], ['Legs, heavy', at(2026, 2, 2, 17, 30), 65 * 6e4]);
  assert.deepEqual(legs.items[0].sets, [
    { kg: 100, n: 5, done: 1, rir: 2 },
    { kg: 102.5, n: 5, done: 1, rir: 1 },
    { kg: 80, n: 10, done: 1, drop: true },
  ]);
  assert.deepEqual(legs.items[1].sets, [{ kg: 0, n: 45, done: 1 }]);
  assert.equal(pull.items[0].sets[0].kg, 25);
  assert.deepEqual([p.sets, p.out, p.here], [5, 2, 0]);
});
test('Hevy: pounds become kilos, supersets stay together', async () => {
  const o = await load.readFiles([file('workouts.csv', hevy)]);
  assert.deepEqual([o.app, o.unit, o.warm], ['hevy', 'lb', 1]);
  const [w] = load.plan(o, load.link(o), 'lb', 'hall', []).workouts;
  assert.equal(w.end - w.start, 62 * 6e4);
  assert.deepEqual(
    w.items.map(i => [i.ex, i.sets[0].kg, i.sets[0].rir]),
    [
      ['bench-press', 102.1, 2], // 225 x 0.45359237 = 102.06
      ['lateral-raise', 9.1, 0],
    ],
  );
  assert.ok(w.items[0].ss && w.items[0].ss === w.items[1].ss);
});
test('other layouts of Strong: semicolons, units in the header or in each row', async () => {
  const a =
    'Workout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (lb);Reps;RPE;Seconds\n1;"2026-01-02 08:00:00";A;3600;Deadlift (Barbell);1;"220,5";5;;\n';
  const b =
    'Date,Workout Name,Exercise Name,Set Order,Weight,Weight Unit,Reps,Workout Duration\n2026-01-02 08:00:00,A,Deadlift (Barbell),1,100,kg,5,58m\n';
  const [x, y] = [L.readCsv(a), L.readCsv(b)];
  assert.deepEqual([x.unit, x.workouts[0].items[0].sets[0].weight, x.workouts[0].end - x.workouts[0].start], ['lb', 220.5, 36e5]);
  assert.deepEqual([y.unit, y.workouts[0].end - y.workouts[0].start], ['kg', 58 * 6e4]);
  assert.equal(L.readCsv('a,b\n1,2\n'), null);
  assert.equal(await load.readFiles([file('x.csv', ''), file('y.fit', 'nonsense')]), null);
});
test('dates in the ways these apps write them', () => {
  for (const s of ['2025-03-28 17:29:00', '28 Mar 2025, 17:29', 'Mar 28, 2025, 5:29 PM', '28 March 2025 17:29'])
    assert.equal(L.when(s), at(2025, 2, 28, 17, 29), s);
  assert.equal(L.when('Mar 28, 2025, 12:05 AM'), at(2025, 2, 28, 0, 5));
  for (const s of ['', '31 Feb 2025, 10:00', 'yesterday']) assert.equal(L.when(s), null, s);
});
test('numbers with a comma or a point', () => {
  const all = { 82.5: 82.5, '82,5': 82.5, '1,234.5': 1234.5, '1.234,5': 1234.5, '-20': -20, '': null, abc: null };
  for (const [s, n] of Object.entries(all)) assert.equal(L.number(s), n, s);
});

test('every known name leads to one exercise that exists, with a version that exists', () => {
  const known = JSON.parse(readFileSync(new URL('../src/exchange/known.json', import.meta.url), 'utf8'));
  const seen = new Map();
  const real = id => {
    const e = L.EXERCISES.find(o => o.id === L.baseId(id));
    assert.ok(e, id);
    assert.equal(L.versionId(e, L.choiceOf(id)), id);
  };
  for (const [id, names] of Object.entries(known.names)) {
    real(id);
    for (const n of names) {
      const k = match.keyOf(n);
      assert.ok(!seen.has(k) || seen.get(k) === id, `${n}: ${seen.get(k)} or ${id}`);
      seen.set(k, id);
      assert.equal(match.match(n), id, n);
    }
  }
  for (const id of Object.values(known.garmin)) real(id);
});
test('names of our own exercises and versions come back as they went out', () => {
  for (const e of L.EXERCISES) {
    assert.equal(match.match(e.name), e.id);
    for (const g of L.choices(e))
      for (const v of g.values) {
        const id = L.versionId(e, { [g.id]: v });
        assert.equal(match.match(L.exercise(id).name), id);
      }
  }
});
test('an exercise we do not have is asked about, never guessed', () => {
  for (const n of ['Decline Bench Press (Smith Machine)', 'Dumbbell Row', 'Bench Press (Kettlebell)', 'Running', 'Zercher Carry'])
    assert.equal(match.match(n), null, n);
  assert.ok(match.guesses('Dumbbell Row').includes('dumbbell-row'));
  assert.deepEqual(match.guesses('Running'), []);
});

// ---- Garmin
const LITTLE = 0;
/** A small activity file: definitions and records as the watch writes them. */
function fit(records) {
  const out = [];
  for (const { message, fields } of records) {
    out.push(0x40, 0, LITTLE, message & 255, message >> 8, fields.length);
    for (const [id, type, values] of fields) out.push(id, values.length * SIZE[type], type);
    out.push(0);
    for (const [, type, values] of fields)
      for (const v of values) for (let k = 0; k < SIZE[type]; k++) out.push(Math.floor(v / 256 ** k) % 256);
  }
  const size = new Uint8Array(new Uint32Array([out.length]).buffer);
  return new Uint8Array([14, 0x20, 0, 0, ...size, ...Buffer.from('.FIT'), 0, 0, ...out, 0, 0]);
}
const SIZE = { 0: 1, 7: 1, 132: 2, 134: 4 };
const GARMIN = 631065600;
const T = Math.floor(at(2026, 4, 5, 18, 0) / 1000) - GARMIN;
const set = (t, reps, kg, category, type, active = 1) => ({
  message: 225,
  fields: [
    [254, 134, [T + t + 40]],
    [0, 134, [40000]],
    [3, 132, [reps]],
    [4, 132, [kg == null ? 0xffff : kg * 16]],
    [5, 0, [active]],
    [6, 134, [T + t]],
    [7, 132, [category, 0xffff]],
    [8, 132, [type, 0xffff]],
  ],
});
const activity = fit([
  { message: 12, fields: [[3, 7, [...Buffer.from('Strength\0')]]] },
  set(0, 8, 100, 28, 6),
  set(60, 0, null, 65534, 0xffff, 0),
  set(120, 7, null, 28, 6),
  set(300, 10, null, 7, 0xffff),
  {
    message: 18,
    fields: [
      [2, 134, [T]],
      [7, 134, [3600000]],
    ],
  },
]);
/** A zip with one packed and one plain file. */
function zip(files) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, data, pack] of files) {
    const body = pack ? deflateRawSync(data) : Buffer.from(data);
    const n = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(n.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(pack ? 8 : 0, 10);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt16LE(n.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(head, n, body);
    list.push(entry, n);
    at += 30 + n.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}
test('Garmin: sets of the watch, alone or in a zip inside a zip', async () => {
  const w = L.readFit(activity);
  assert.deepEqual([w.name, w.start, w.end - w.start], ['Strength', at(2026, 4, 5, 18, 0), 36e5]);
  assert.deepEqual(w.items, [
    {
      name: '28.6',
      sets: [
        { reps: 8, weight: 100, seconds: 40 },
        { reps: 7, weight: null, seconds: 40 },
      ],
    },
    { name: '7', sets: [{ reps: 10, weight: null, seconds: 40 }] },
  ]);
  const inner = zip([
    ['1_ACTIVITY.fit', activity, true],
    ['notes.txt', 'x', false],
  ]);
  const o = await load.readFiles([file('export.zip', zip([['DI/part1.zip', inner, false]]))]);
  assert.deepEqual([o.app, o.workouts.length, load.link(o)], ['garmin', 1, { 28.6: 'back-squat', 7: '' }]);
  assert.equal(match.title('7'), 'Curl');
  assert.ok(match.guesses('7').length > 0);
});
test('a damaged activity file ends quietly', () => {
  for (const n of [20, 60, 90, 130]) L.readFit(activity.slice(0, n));
});

// ---- saving
test('loading twice changes nothing, more known exercises add to it, undo gives everything back', async () => {
  await store.open();
  const own = {
    id: 'own',
    name: 'Mine',
    start: at(2026, 2, 4, 18, 10),
    end: at(2026, 2, 4, 19),
    items: [item('pull-up', done(0, 5))],
  };
  store.update(s => {
    s.mine = [own];
  });
  const o = await load.readFiles([file('strong.csv', strong)]);
  const links = load.link(o);
  const first = load.plan(o, links, 'kg', 'hall');
  assert.deepEqual([first.workouts.length, first.here], [1, 1]); // the second was logged here at that time
  load.keep(first.workouts);
  assert.deepEqual([load.plan(o, links, 'kg', 'hall').workouts.length, store.S.mine.length], [0, 2]);
  const more = load.plan(o, { ...links, 'Zercher Thing': 'back-squat' }, 'kg', 'hall');
  assert.equal(more.workouts.length, 1);
  const undo = load.keep(more.workouts);
  assert.deepEqual([store.S.mine.length, store.S.mine.find(w => w.id !== 'own').items.length], [2, 3]);
  assert.equal(more.more, 1);
  undo();
  assert.deepEqual([store.S.mine.length, store.S.mine.find(w => w.id !== 'own').items.length], [2, 2]);
  // Corrected here since: loading more exercises keeps the corrections.
  store.update(s => {
    s.mine = s.mine.map(w =>
      w === own ? w : { ...w, name: 'Corrected', items: [{ ...w.items[0], sets: [done(77, 7)] }, ...w.items.slice(1)] },
    );
  });
  load.keep(load.plan(o, { ...links, 'Zercher Thing': 'back-squat' }, 'kg', 'hall').workouts);
  const merged = store.S.mine.find(w => w.id !== 'own');
  assert.deepEqual([merged.name, merged.items.length, merged.items[0].sets[0].kg], ['Corrected', 3, 77]);
  assert.deepEqual(
    merged.items.map(i => i.id),
    more.workouts[0].items.map(i => i.id),
  );
  assert.ok(store.S.mine.includes(own));
});
test('of close guesses the best known comes first', () => {
  assert.equal(match.guesses('Squat')[0], 'back-squat');
  assert.ok(match.guesses('Dumbbell Row')[0].endsWith('dumbbell-row'));
  assert.ok(!match.guesses('Dumbbell Row').includes('kettlebell-row'), 'another tool is no guess');
});
test('what was matched by hand is known for the next file, also what stays out', async () => {
  const o = await load.readFiles([file('strong.csv', strong)]);
  const links = { ...load.link(o), 'Zercher Thing': 'back-squat~load:front of the shoulders', Plank: '' };
  const kept = load.byHand(links);
  assert.deepEqual(kept, { 'Zercher Thing': 'back-squat~load:front of the shoulders', Plank: '' });
  assert.deepEqual(load.link(o, kept), links);
  // An exercise this app does not have is asked about again.
  assert.equal(load.link(o, { 'Zercher Thing': 'gone' })['Zercher Thing'], '');
});
test('an exercise removed from a loaded workout does not come back with the same file', () => {
  const at = [1, 2].map(d => Date.UTC(2026, 3, d, 17));
  const o = {
    app: 'strong',
    unit: 'kg',
    warm: 0,
    unread: 0,
    workouts: at.map(start => ({
      name: 'Push',
      start,
      end: start + 36e5,
      items: ['Bench', 'Odd'].map(name => ({ name, sets: [{ weight: 60, reps: 5 }] })),
    })),
  };
  const once = load.plan(o, { Bench: 'bench-press', Odd: '' }, 'kg', 'hall', []).workouts;
  const mine = [{ ...once[0], items: [] }, once[1]];
  const again = load.plan(o, { Bench: 'bench-press', Odd: 'back-squat' }, 'kg', 'hall', mine);
  assert.deepEqual(
    again.workouts.map(w => w.items.map(i => i.ex)),
    [['back-squat'], ['bench-press', 'back-squat']],
  );
  assert.equal(again.more, 2);
});
test('the table for a spreadsheet can be read back', () => {
  const w = {
    id: 'w',
    name: 'Pull, "hard"',
    start: at(2026, 5, 1, 7, 5),
    end: at(2026, 5, 1, 8),
    items: [
      item('pull-up~grip:wide', done(5, 6, 1), done(0, 9, 5)),
      item('plank', done(0, 60)),
      item('back-squat', { ...done(100, 5), drop: true }, { kg: 100, n: 5 }),
    ],
  };
  const text = L.table([w]);
  assert.equal(text.split('\r\n')[1], '2026-06-01 07:05:00,"Pull, ""hard""",55m,"Pull-up, wide grip",1,5,kg,6,,9,,');
  const skied = { ...w, items: [item('ski-erg', { ...done(0, 240), m: 1000, kcal: 62 })] };
  assert.match(L.table([skied]), /,Ski erg,1,0?,(kg)?,,240,,1000,62$/m);
  const there = L.readCsv(
    L.table([skied, { ...w, id: 'x', start: w.start + 9e7, items: [item('plank', { ...done(0, 60), m: 5 })] }]),
  );
  const [ski, plank] = load.plan(there, load.link(there), 'kg', 'hall', []).workouts;
  assert.deepEqual([ski.items[0].sets[0].m, ski.items[0].sets[0].kcal], [1000, 62]);
  assert.ok(!('m' in plank.items[0].sets[0]), 'a plank has no display');
  const o = L.readCsv(text);
  const [back] = load.plan(o, load.link(o), 'kg', 'hall', []).workouts;
  const bare = i => [i.ex, i.sets.map(({ kg, n, rir, drop }) => [kg, n, rir, drop])];
  assert.deepEqual(
    back.items.map(bare),
    w.items.map(i => bare({ ...i, sets: i.sets.filter(s => s.done) })),
  );
  assert.equal(L.table([{ ...w, name: '=1+1' }]).includes("'=1+1"), true);
});
test('help from a machine makes it lighter', () => {
  const best = (ex, kg) => L.oneRepMaxOf(ex, { kg, n: 5, rir: 0 }, 80);
  assert.ok(best('pull-up~help:machine', 30) < best('pull-up', 0));
  assert.ok(best('pull-up', 30) > best('pull-up', 0));
});
test('sets without a weight count for the body map, but not for strength', () => {
  const day = 864e5;
  const w = (id, start, ...items) => ({ id, name: id, start, end: start, items });
  const list = [
    w('a', day, item('back-squat', done(100, 5, 1))),
    w('b', 2 * day, item('back-squat', { kg: null, n: 8, done: 1 })),
  ];
  const { best, muscles } = L.scoreHistory(list);
  assert.ok(muscles.get('b').quads > 0.5);
  assert.equal(Object.values(best)[0].length, 1);
});
test('two files at once, one in lb and one in kg: both are loaded, in the unit of the first', async () => {
  const kilos =
    'Date;Workout Name;Duration;Exercise Name;Set Order;Weight (kg);Reps\n2026-03-06 18:00:00;Push;40m;Bench Press (Barbell);1;100;5\n';
  const o = await load.readFiles([file('workouts.csv', hevy), file('strong.csv', kilos)]);
  assert.deepEqual([o.unit, o.workouts.length], ['lb', 2]);
  const { workouts } = load.plan(o, load.link(o), 'lb', 'hall', []);
  assert.deepEqual(
    workouts.map(w => w.items[0].sets[0].kg),
    [102.1, 100],
  );
});
test('a file that says no unit, opened with two that do: it is asked, and only its weights follow the answer', async () => {
  const table = (day, unit, kg) =>
    `Date;Workout Name;Duration;Exercise Name;Set Order;Weight${unit};Reps\n2026-03-0${day} 18:00:00;Push;40m;Bench Press (Barbell);1;${kg};5\n`;
  const files = [file('a.csv', table(1, ' (kg)', 100)), file('b.csv', table(2, '', 90)), file('c.csv', table(3, ' (lb)', 220.5))];
  for (const some of [files, files.toReversed(), [files[1], files[0], files[2]]]) {
    const o = await load.readFiles(some);
    assert.deepEqual([o.unit, o.workouts.length], [null, 3]);
    const weights = unit =>
      load
        .plan(o, load.link(o), unit, 'hall', [])
        .workouts.sort((x, y) => x.start - y.start)
        .map(w => w.items[0].sets[0].kg);
    assert.deepEqual(
      [weights('kg'), weights('lb')],
      [
        [100, 90, 100],
        [100, 40.8, 100],
      ],
    );
  }
});
