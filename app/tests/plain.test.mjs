// Workouts in words, as an AI or a friend writes them. The text comes from strangers, and nothing in it is guessed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { checker, exercisesText } from '../tools/for-ai.mjs';
import { done, item, L } from './app.mjs';
import { scratch } from './scratch.mjs';

const { settle, meant } = L.plain;
const { readDays } = L.days;
/** What is one workout stays one. */
const readPlain = text => {
  const { days } = readDays(text);
  assert.ok(days.length < 2, `${days.map(r => r.name)}`);
  return days[0] ?? null;
};
const { received, store, actions, two } = L;
globalThis.location ??= { origin: 'https://example.org', pathname: '/' };
await store.open();
const { S, update } = store;
const short = r => r.items.map(p => [p.ex, p.sets, p.target?.n, p.target?.kg]);

test('a link that can be read becomes the workout it says', () => {
  const r = readPlain('https://my.svalo.app/t#Push;Bench_press_3x8-10_60kg;Pull-up_3x6,_pause_at_the_top;Plank_3x30s');
  assert.equal(r.name, 'Push');
  assert.deepEqual(short(r), [
    ['bench-press', 3, [8, 10], [60, 60]],
    ['pull-up', 3, [6, 6], undefined],
    ['plank', 3, [30, 30], undefined],
  ]);
  assert.deepEqual(r.said, { 'pull-up': 'pause at the top' });
  assert.deepEqual([r.unclear, r.lost, r.usual], [[], [], []]);
  assert.equal(
    readPlain('https://a.example/t#X;Bench%20press%203x8').items[0].ex,
    'bench-press',
    'a chat app may write spaces its own way',
  );
});
test('the example of the page for AIs, and every name on its list, are understood', () => {
  const page = readFileSync(new URL('../tools/for-ai.txt', import.meta.url), 'utf8');
  const links = page.match(/https:\S+\/t#\S+/g);
  assert.deepEqual(
    links.map(link => [L.checker.checked(link).good, readDays(link).days.length]),
    [
      [true, 1],
      [true, 3],
    ],
  );
  // Every piece shown as an example, with sets of its own: Squat_1x5_100kg;Squat_3x8_80kg
  const pieces = page.match(/(?<![\w/#;~])[A-Z][\w~:,;-]*_\d+x\d[\w~:,;-]*/g);
  assert.ok(pieces.length >= 4, `${pieces}`);
  for (const p of pieces) assert.equal(L.checker.checked(`https://my.svalo.app/t#X;${p}`).good, true, p);
  for (const line of exercisesText(L).split('\n').slice(3).filter(Boolean)) {
    const [name, versions] = line.split(' | ');
    const id = name.split(' ')[0];
    for (const v of ['', ...(versions?.split(', ') ?? [])]) {
      const m = meant(v ? `${id}~${v}` : id);
      assert.ok(m.ex && !m.usual, `${id} ${v}`);
    }
  }
});
test('text, lists and tables are read', () => {
  const same = [
    ['bench-press', 3, [8, 10], [60, 60]],
    ['back-squat', 5, [5, 5], [100, 100]],
  ];
  for (const text of [
    'Monday\nBench press 3x8-10 60 kg\nBack squat 5x5 100 kg',
    '**Monday**\n\n- Bench press: 3 × 8–10 @ 60kg\n- Back squat: 5 sets of 5 reps, 100 kg',
    '## Monday\n1. **Bench press** 3x8-10 (60 kg)\n2. **Back squat** 5x5 (100 kg)',
    '# Monday\n| Exercise | Sets | Reps | Weight |\n|---|---|---|---|\n| Bench press | 3 | 8-10 | 60 kg |\n| Back squat | 5 | 5 | 100 kg |',
  ]) {
    const r = readPlain(text);
    assert.deepEqual(short(r), same, text);
    assert.equal(r.name, 'Monday', text);
  }
});
test('pounds, minutes and turns', () => {
  const listed = readPlain('- A1. Barbell curl: 3x12\n- A2. Dip: 3x12').items;
  assert.ok(listed[0].ss && listed[0].ss === listed[1].ss);
  const r = readPlain('A1 Bench press 3x8 135 lbs\nA2 Pull-up 3x6\nPlank 2x1 min');
  assert.deepEqual(r.items[0].target.kg, [61, 61]);
  assert.ok(r.items[0].ss && r.items[0].ss === r.items[1].ss);
  assert.deepEqual(r.items[2].target.n, [60, 60]);
  assert.equal(r.items[2].ss, undefined);
});
test('a time by the clock is read, and a distance is said to be not read, never taken for seconds', () => {
  const n = s => readPlain(`https://my.svalo.app/t#X;${s}`).items[0].target.n;
  assert.deepEqual(n('Plank_3x1:30'), [90, 90]);
  assert.deepEqual(n('Plank_3x1:00-1:30_min'), [60, 90]);
  assert.deepEqual(n('Plank_3x2min'), [120, 120]);
  for (const far of ['3x40m', '3x2m', '3x40_metres', '3x1km', '3x20-40_m', '3x100_ft']) {
    const r = readPlain(`https://my.svalo.app/t#X;Dip_3x8;Farmers_walk_${far}`);
    assert.equal(r.items.length, 1, far);
    assert.equal(r.lost.length, 1, far);
  }
  const text = readPlain('Farmers walk 3x40m\nDip 3x8');
  assert.deepEqual(
    [text.name, text.lost],
    ['', ['Farmers walk 3x40m']],
    'neither the name of the workout nor gone without a word',
  );
  assert.deepEqual(readPlain('Farmers hold 3x40s, walk 40 m').said, { 'farmers-hold': 'walk 40 m' });
  assert.deepEqual(n('Dip_3x8_medium_pace'), [8, 8]);
  assert.deepEqual(readPlain('Dip 3x8 @ 10 kg, rest 1:30').said, { dip: 'rest 1:30' });
});
test('sets with an open end, the numbers first, sets and reps apart, and a list from a spreadsheet', () => {
  const r = readPlain('Push\nBench press 3x8 60 kg\nPull-up 3 x AMRAP, slow\n- Dip: 2 sets to failure');
  assert.deepEqual(
    r.items.map(i => [i.ex, i.sets, i.target]),
    [
      ['bench-press', 3, { kg: [60, 60], n: [8, 8] }],
      ['pull-up', 3, undefined],
      ['dip', 2, undefined],
    ],
  );
  assert.deepEqual(r.said, { 'pull-up': 'AMRAP, slow', dip: 'failure' });
  for (const text of [
    '3x8-10 bench press 60 kg, slow',
    'Bench press 3 sets, 8-10 reps, 60 kg, slow',
    'Exercise\tSets\tReps\tWeight\tNote\nBench press\t3\t8-10\t60 kg\tslow',
  ]) {
    const { items, said, lost } = readPlain(text);
    assert.deepEqual([items[0].ex, items[0].sets, items[0].target], ['bench-press', 3, { kg: [60, 60], n: [8, 10] }], text);
    assert.deepEqual([said, lost], [{ 'bench-press': 'slow' }, []], text);
  }
});
test('a line that looks like sets and cannot be read is said to be left out, with a bullet or without', () => {
  for (const line of ['Squat 100x5x5', 'Plank 3x99:59', 'Bench press 60kg x 8 x 3', 'Dumbbell press 3x10 2x20kg', 'Dip 8/8/6']) {
    assert.deepEqual(readPlain(`Push\nDip 3x8\n${line}`).lost, [line]);
    const first = readPlain(`${line}\nDip 3x8`);
    assert.deepEqual([first.name, first.lost], ['', [line]]);
  }
  assert.deepEqual(readPlain('Push\nDip 3x8\nHave fun, see you on Monday').lost, []);
});
test('an exercise that stands twice keeps both hints, once each', () => {
  const r = readPlain('Bench press 1x5 100 kg, heavy\nBench press 3x8 80 kg, slow\nBench press 1x12 60 kg, slow');
  assert.deepEqual(r.said, { 'bench-press': 'heavy; slow' });
  const asked = readPlain('Bench press 1x5, heavy\nFlurbish press 3x8, slow');
  assert.deepEqual(settle(asked, 0, 'bench-press').said, { 'bench-press': 'heavy; slow' });
});
test('an unclear name is a question, and the answer goes to its place', () => {
  const r = readPlain('Bench press 3x8\nFlurbish press 4x9 20 kg, slow\nPull-up 3x6\nZorgle 2x5');
  assert.deepEqual(
    short(r).map(i => i[0]),
    ['bench-press', 'pull-up'],
  );
  assert.deepEqual(
    r.unclear.map(u => [u.name, u.at]),
    [
      ['Flurbish press', 1],
      ['Zorgle', 2],
    ],
  );
  assert.ok(r.unclear[0].options.length <= 3);
  const one = settle(r, 0, 'overhead-press');
  assert.deepEqual(short(one)[1], ['overhead-press', 4, [9, 9], [20, 20]]);
  assert.equal(one.said['overhead-press'], 'slow');
  assert.deepEqual(
    one.unclear.map(u => [u.name, u.at]),
    [['Zorgle', 3]],
  );
  const all = settle(one, 0, null);
  assert.deepEqual([all.items.length, all.unclear.length], [3, 0]);
  assert.equal(r.items.length, 2, 'the first reading is left alone');
});
test('what is no workout is none, and nothing hostile gets through or takes long', () => {
  for (const t of ['', 'hello', 'https://a.example/#join=abc', 'svalo:t#join=abc', 'I slept 8 hours', 'x'.repeat(9000)])
    assert.equal(readPlain(t), null, t.slice(0, 30));
  const start = performance.now();
  for (const t of [
    '3x'.repeat(4000),
    '1 '.repeat(4000),
    '('.repeat(8000),
    '| '.repeat(4000),
    'a-'.repeat(4000),
    '- a 3x8\n'.repeat(1000),
    'kg 1'.repeat(2000),
    'x sets of '.repeat(800),
    // Sentences with sets at their end: each word looked for in each exercise took minutes.
    Array.from({ length: 1000 }, (_, k) => `${k % 125 ? '' : '\n'}zq${k}${k % 125 === 124 ? ' 3x8' : ''}`).join(' '),
  ])
    readPlain(t);
  assert.ok(performance.now() - start < 5000);
  const odd = readPlain('Bench press 3x8 99999 kg\n- Bench press 99x8\n- Pull-up 3x8\n- constructor 3x8\n- __proto__ 3x8');
  assert.deepEqual(
    short(odd)
      .map(i => i[0])
      .filter(ex => ex !== 'pull-up').length,
    0,
  );
  assert.equal({}.polluted, undefined);
  const many = readPlain(Array.from({ length: 60 }, () => 'Pull-up 3x8').join('\n'));
  assert.ok(many.items.length <= 30 && many.lost.length > 0);
});
const DAY = 864e5;
const fresh = () =>
  update(s => {
    const start = Date.now() - 3 * DAY;
    const items = [item('bench-press', done(80, 8, 2), done(80, 8, 2))];
    Object.assign(s, {
      live: null,
      draft: null,
      edit: null,
      templates: [],
      mine: [{ id: 'w', name: 'Old', start, end: start + 36e5, items }],
    });
    Object.assign(s.settings, { language: 'en', easier: null });
  });
test('of two weights the one that was chosen begins the workout', () => {
  fresh();
  const p = readPlain('Bench press 3x8 60 kg').items[0];
  assert.equal(p.exact, true, "the plan's counts until the other is tapped");
  const both = two.twoKg(p);
  assert.deepEqual(both.planned, [60, 60]);
  assert.ok(both.own >= 80);
  const begin = exact => {
    fresh();
    actions.start({ name: 'x', regions: [], items: two.asChosen([{ ...p, exact }], true) });
    return S.live.workout.items[0].sets.map(q => q.kg);
  };
  assert.deepEqual(begin(true), [60, 60, 60]);
  assert.ok(begin(false).every(kg => kg >= 80));
  assert.equal(two.twoKg({ ex: 'back-squat', sets: 3, target: { kg: [60, 60] } }), null, 'nothing to compare with');
});
test('"Use it today" keeps the hints and saves no template, a template keeps no choice', () => {
  fresh();
  assert.ok(received.take('Bench press 3x8 60 kg, elbows in'));
  const r = received.received();
  received.useToday(r);
  assert.equal(S.templates.length, 0);
  assert.equal(actions.saidIn(undefined, 'bench-press', S.draft.said), 'elbows in');
  actions.start(S.draft);
  assert.equal(S.live.said['bench-press'], 'elbows in');
  assert.doesNotMatch(JSON.stringify(S.live.workout), /exact|elbows/);
  fresh();
  received.addReceived(r);
  assert.doesNotMatch(JSON.stringify(S.templates), /exact/);
  assert.deepEqual(S.templates[0].items[0].target, { kg: [60, 60], n: [8, 8] });
});
test('text shared by another app is looked at, and never kept by itself', () => {
  fresh();
  assert.ok(received.take(`svalo:text#${encodeURIComponent('Legs\nBack squat 5x5 100 kg')}`));
  assert.equal(received.received().items[0].ex, 'back-squat');
  assert.ok(received.take('svalo:text#hello'));
  assert.equal(received.received(), 'none');
  assert.ok(received.take('svalo:text#%E0%A4%A'));
  assert.equal(S.templates.length, 0);
});
test('the file for AIs says the same as the app', async () => {
  const file = join(scratch(), 'check.mjs');
  writeFileSync(file, await checker());
  const text = 'Push\nBench press 3x8 60 kg\nPull-up 3x6';
  assert.equal(
    execFileSync(process.execPath, [file, text], { encoding: 'utf8' }).trim(),
    L.checker.checked(text).lines.join('\n'),
  );
  assert.throws(() => execFileSync(process.execPath, [file, 'hello'], { stdio: 'pipe' }));
});

test('an exercise that cannot be read is named wherever it stands, and a title stays one', () => {
  for (const bad of ['Plank 3x99:59', 'Bench press 3x8 60000 kg', 'Dip 0x8', 'Bench press 25x5']) {
    const first = readPlain(`${bad}\nBack squat 3x5`);
    assert.deepEqual([first.name, first.lost, first.items.length], ['', [bad], 1]);
    const later = readPlain(`Legs\nBack squat 3x5\n${bad}\nDip 3x8`);
    assert.deepEqual([later.name, later.lost, later.items.length], ['Legs', [bad], 2]);
  }
  for (const title of ['5x5', '5X5', 'Push day', 'Week 3 of 12', 'Legs, 31.12.'])
    assert.deepEqual([readPlain(`${title}\nBack squat 3x5`).name, readPlain(`${title}\nBack squat 3x5`).lost], [title, []]);
});
const WEEK =
  'https://my.svalo.app/t#Push;Bench_press_3x8_60kg;Dip_3x8;;Pull;Barbell_row_3x8;;Legs;Back_squat_5x5_100kg;Plank_3x30s';
const daysOf = text => readDays(text).days.map(r => [r.name, ...r.items.map(p => p.ex)]);
test('a link with ;; holds a workout for each day', () => {
  const week = [
    ['Push', 'bench-press', 'dip'],
    ['Pull', 'barbell-row'],
    ['Legs', 'back-squat', 'plank'],
  ];
  assert.deepEqual(daysOf(WEEK), week);
  assert.deepEqual(daysOf(`${WEEK};;`), week);
  assert.deepEqual(daysOf(WEEK.replaceAll(';', '%3B')), week, 'a chat app may write ; its own way');
  assert.deepEqual(daysOf('https://a.example/t#Push;;Bench_press_3x8;;Dip_3x8'), [week[0]], 'an exercise is no name of a day');
  assert.deepEqual(daysOf(WEEK.replaceAll(';;', ';')), week, 'a day is a day without ;; too');
  assert.deepEqual(daysOf('Mon https://a.example/t#A;Dip_3x8 Wed https://a.example/t#B;Plank_3x30s'), [
    ['A', 'dip'],
    ['B', 'plank'],
  ]);
  assert.equal(L.checker.checked(WEEK).good, true);
  assert.equal(L.checker.checked(WEEK).lines[0], 'Workout 1 of 3');
});
test('a text is parted only where a line can mean nothing but a day', () => {
  const two = (a, b) => `${a}\n- Dip 3x8\n${b}\n- Plank 3x30 s`;
  for (const [a, b] of [
    ['## Day 1: Push', '## Day 2: Pull'],
    ['Monday', '**Wednesday**'],
    ['Mon - Push', 'Thu - Pull'],
    ['Pondělí', 'Středa'],
    ['Workout A', 'Workout B'],
    ['Push', 'Pull'],
    ['Chest day', 'Back day'],
  ])
    assert.deepEqual(
      daysOf(two(a, b)).map(d => d[1]),
      ['dip', 'plank'],
      a,
    );
  for (const [a, b] of [
    ['Chest', 'Core'],
    ['Warm-up', 'Main part'],
    ['Monday', 'Then, on a good day, some core work:'],
    ['My plan', 'Rest as long as you like every day.'],
  ])
    assert.equal(daysOf(two(a, b)).length, 1, b);
  assert.deepEqual(daysOf('My plan\nDay 1\nWarm-up\nDip 3x8\nDay 2: rest\nDay 3\nPlank 3x30 s'), [
    ['Day 1', 'dip'],
    ['Day 3', 'plank'],
  ]);
  assert.deepEqual(
    daysOf(`Week 1\n${two('Day 1', 'Day 2')}\nWeek 2\n${two('Day 1', 'Day 2').replaceAll('3x', '4x')}`).map(d => d[0]),
    ['Week 1, Day 1', 'Week 1, Day 2', 'Week 2, Day 1', 'Week 2, Day 2'],
  );
  assert.deepEqual(
    daysOf(two('Full body', 'Full body')).map(d => d[0]),
    ['Full body 1', 'Full body 2'],
  );
});
test('a week has limits, and what is over them is counted', () => {
  const days = (n, each, name = 'Dip') =>
    Array.from({ length: n }, (_, k) => [`Day ${k + 1}`, ...Array(each).fill(`${name} 1x1`)].join('\n')).join('\n');
  const many = readDays(days(16, 2));
  assert.deepEqual([many.days.length, many.more], [14, 2]);
  const full = readDays(days(6, 28));
  assert.equal(
    full.days.reduce((n, r) => n + r.items.length, 0),
    120,
  );
  assert.equal(full.more, 1);
  assert.ok(full.days.at(-1).lost.length > 0, 'the day that did not fit whole says so');
  const start = performance.now();
  const odd = readDays(days(14, 8, 'Zugi press row'));
  assert.ok(performance.now() - start < 5000);
  assert.equal(odd.days.flatMap(r => r.unclear).filter(u => u.options.length).length <= 30, true);
  assert.deepEqual(readDays('x'.repeat(9000)), { days: [], more: 0, none: [] });
});

const spoken = text => {
  const { days, none } = readDays(text);
  return [...days.map(r => [r.name, ...r.items.map(p => [p.ex, p.sets, p.target?.n, p.target?.kg, r.said?.[p.ex]])]), none];
};
test('a table says by its heads what a number is, also the day and the unit of a weight', () => {
  const table = [
    '| Day | Exercise | Sets | Reps | Weight (kg) | Rest |',
    '|---|---|---|---|---|---|',
    '| **Monday** | Bench Press | 3 | 8 | 60 | 90 s |',
    '| | Dips | 3-4 | 10-12 | - | 1:30 |',
    '| Wednesday | Back Squat | 5 | 5 | 100 | 3 min |',
  ].join('\n');
  const week = [
    ['Monday', ['bench-press', 3, [8, 8], [60, 60], 'rest 90 s'], ['dip', 3, [10, 12], undefined, '3-4 sets, rest 1:30']],
    ['Wednesday', ['back-squat', 5, [5, 5], [100, 100], 'rest 3 min']],
    [],
  ];
  assert.deepEqual(spoken(table), week);
  assert.deepEqual(
    spoken(
      table
        .replaceAll('**', '')
        .replace(/^\| ?| ?\|$/gm, '')
        .replace(/ ?\| ?/g, '\t'),
    ),
    week,
    'from a spreadsheet',
  );
  // Nobody said that it is kilograms.
  const bare = readPlain('| Exercise | Sets | Reps | Weight |\n| Bench press | 3 | 8 | 60 |');
  assert.deepEqual([bare.items[0].target, bare.said['bench-press']], [{ n: [8, 8] }, 'weight 60']);
  const czech = readPlain('| Cvik | Série | Opakování | Váha |\n| Bench press | 3 | 8 | 60 kg |');
  assert.deepEqual(czech.items[0].target, { n: [8, 8], kg: [60, 60] });
});
test('sets on lines of their own belong to the exercise above them', () => {
  const r = readPlain('**Bench Press**\n- Sets: 4\n- Reps: 6–8\n- Rest: 2 min\n\nSquat:\n1x5 100 kg\n3x8 80 kg\nDip 3x8');
  assert.deepEqual(short(r), [
    ['bench-press', 4, [6, 8], undefined],
    ['back-squat', 1, [5, 5], [100, 100]],
    ['back-squat', 3, [8, 8], [80, 80]],
    ['dip', 3, [8, 8], undefined],
  ]);
  assert.deepEqual([r.said, r.lost, r.unclear], [{ 'bench-press': 'rest 2 min' }, [], []]);
});
test('"3-4 sets" and sets that differ are kept as a hint', () => {
  const r = readPlain('Bench press 3–4 sets of 8-10\nDip 3x12, 10, 8 20 kg\nPull-up 3x8, 2 warm-up sets first');
  assert.deepEqual(short(r), [
    ['bench-press', 3, [8, 10], undefined],
    ['dip', 3, [8, 12], [20, 20]],
    ['pull-up', 3, [8, 8], undefined],
  ]);
  assert.deepEqual(r.said, { 'bench-press': '3-4 sets', dip: '12, 10, 8', 'pull-up': '2 warm-up sets first' });
});
test('a day and its exercise on one line, days without sets, and exercises that only sound like a day', () => {
  const [monday, heavy, none] = spoken(
    '🔥 Monday: Bench press 3x8\nDip 3x8\nDay 2 - 5x5\nSquat 5x5\nThursday: 30 min easy run\nSunday: rest',
  );
  assert.deepEqual([monday[0], monday.length], ['Monday', 3]);
  assert.deepEqual(heavy, ['Day 2 - 5x5', ['back-squat', 5, [5, 5], undefined, undefined]]);
  assert.deepEqual(none, ['Thursday: 30 min easy run']);
  const r = readPlain('Push press 3x5\nPull-ups\nLeg press 3x10\nPush-up 3x12\nPull-down 3x10');
  assert.deepEqual(
    short(r)
      .slice(0, 3)
      .map(i => i[0]),
    ['push-press', 'leg-press', 'push-up'],
  );
  assert.deepEqual(r.lost, ['Pull-ups'], 'an exercise without its sets is missed');
  assert.deepEqual(readDays('Day 1\nPull-ups\nDip 3x8\nDay 2\nSquat 3x5').days[0].lost, ['Pull-ups']);
});
test('a title over the parts of one workout is its name, and tips are no exercises', () => {
  const r = readPlain(
    '# Upper body\n\n## Chest\n- Bench press 4x8\n\n## Back\n- Barbell row 4x8\n\n### Tips\n- Add 2.5 kg when it gets easy.',
  );
  assert.deepEqual([r.name, r.items.length, r.lost], ['Upper body', 2, []]);
});
test('the same week twice is one week, and the same link twice one workout', () => {
  const week = 'Day 1\nSquat 5x5\nDay 2\nDip 3x8';
  assert.deepEqual(
    daysOf(`Week 1\n${week}\nWeek 2\n${week}`).map(d => d[0]),
    ['Day 1', 'Day 2'],
  );
  const link = 'https://a.example/t#A;Dip_3x8';
  assert.equal(readPlain(`[${link}](${link})`).said, undefined);
});
test('a link that can be read goes on to the installed app as it came, and a pasted text has none', () => {
  fresh();
  const link = part => `https://gym.example/t#${part}`;
  received.take(`Here you are: ${link('Push;Dip_3x8;;Legs;Squat_5x5')}`);
  assert.match(received.receivedLink(), /\/t#Push;Dip_3x8;;Legs;Squat_5x5$/);
  received.take(`${link('A;Dip_3x8')} ${link('B;Squat_5x5')}`);
  assert.equal(received.receivedLink(), null, 'two of them are not one link');
  received.take('Dip 3x8');
  assert.equal(received.receivedLink(), null);
});
test('of a week the days that stay on become templates in their order, and one Undo takes all of them back', () => {
  fresh();
  assert.ok(received.take('Monday\nBench press 3x8\nWednesday\nFlurbish press 3x8, slow\nDip 3x8\nFriday\nSquat 5x5'));
  const now = () => received.received();
  assert.deepEqual(
    now().days.map(d => d.on),
    [true, true, true],
  );
  received.change(settle(received.workoutAt(1), 0, 'overhead-press'), 1);
  assert.deepEqual([now().days[1].r.items[0].ex, now().days[0].r.items[0].ex], ['overhead-press', 'bench-press']);
  received.keep(0, false);
  received.addReceived(
    ...now()
      .days.filter(d => d.on)
      .map(d => d.r),
  );
  assert.deepEqual(
    [...S.templates].sort((a, b) => a.made - b.made).map(o => [o.name, o.items.length]),
    [
      ['Wednesday', 2],
      ['Friday', 1],
    ],
  );
  assert.equal(new Set(S.templates.map(o => o.id)).size, 2);
  assert.equal(S.templates[0].said['overhead-press'], 'slow');
  // What is there already begins switched off.
  received.take('Wednesday\nDip 3x8\nFriday\nSquat 5x5');
  assert.deepEqual(
    now().days.map(d => d.on),
    [true, false],
  );
  store.toast.undo();
  assert.equal(S.templates.length, 0);
  // One workout is no week, and a day without sets is said to be left out.
  received.take('Monday\nDip 3x8\nTuesday: a long walk');
  assert.deepEqual(now().lost, ['Tuesday: a long walk']);
});
test('ways to write a plan that were read wrong once', () => {
  // "- 60 kg" after the reps is the weight, no range.
  for (const text of [
    'Bench press 3 x 8 - 60 kg',
    'Bench press 3x8 – 60 kg',
    'Bench press 3x8-60kg',
    'https://a.example/t#X;Bench_press_3x8-60kg',
  ])
    assert.deepEqual(readPlain(text).items[0].target, { kg: [60, 60], n: [8, 8] }, text);
  assert.deepEqual(readPlain('Bench press 3x8-12 - 60 kg').items[0].target, { kg: [60, 60], n: [8, 12] });
  assert.deepEqual(daysOf('| Monday | Friday |\n|---|---|\n| Bench press 3x8 | Deadlift 3x5 |\n| | Plank 3x30 s |'), [
    ['Monday', 'bench-press'],
    ['Friday', 'deadlift', 'plank'],
  ]);
  const weeks = readDays('| Exercise | Week 1 | Week 2 |\n|---|---|---|\n| Dip | 3x8 | 3x6 |').days;
  assert.deepEqual(
    weeks.map(r => [r.name, r.items[0].target.n[0]]),
    [
      ['Week 1', 8],
      ['Week 2', 6],
    ],
  );
  const both = '| Week | Day | Exercise | Sets | Reps |\n| 1 | Monday | Dip | 3 | 8 |\n| 2 | Monday | Dip | 4 | 8 |';
  assert.deepEqual(daysOf(both), [
    ['Week 1, Monday', 'dip'],
    ['Week 2, Monday', 'dip'],
  ]);
  assert.deepEqual(daysOf('| Monday | Bench press 3x8, Dip 3x10 |\n| Friday | Push | Bench press 3x8<br>Plank 3x30 s |'), [
    ['Monday', 'bench-press', 'dip'],
    ['Friday – Push', 'bench-press', 'plank'],
  ]);
  const [a] = spoken('Day A: Squat 1x5 100 kg, then 3x8 80 kg, Dip 3x10, slow');
  assert.deepEqual(a.slice(1), [
    ['back-squat', 1, [5, 5], [100, 100], 'then 3x8 80 kg'],
    ['dip', 3, [10, 10], undefined, 'slow'],
  ]);
  const czech = readPlain('- Bench press 3 série po 8 opakováních\n- Shyby 3 série × 6 opakování\n- Dip 3 sérií do selhání');
  assert.deepEqual(
    czech.items.map(p => [p.ex, p.sets, p.target?.n]),
    [
      ['bench-press', 3, [8, 8]],
      ['pull-up', 3, [6, 6]],
      ['dip', 3, undefined],
    ],
  );
  assert.deepEqual(readPlain('Back squat 3x5 @ 80%\nBench press 1x5 at 100 kg, RIR 2').said, {
    'back-squat': '80%',
    'bench-press': 'RIR 2',
  });
  // An overview over the days, and a word about the next one.
  assert.deepEqual(readDays('Monday: Push\nTuesday: Pull\nPush\nDip 3x8\nPull\nBarbell row 3x8\nNext day: a walk').none, []);
  const words = readPlain("Here's a plan with 3 sets of 8\n1\ufe0f\u20e3 Dip 3x8\n- If 3x8 feels easy, add 2.5 kg.");
  assert.deepEqual([words.items.length, words.unclear.length, words.lost.length], [1, 0, 2]);
});
test('a text or a link made to be slow is read in a moment', () => {
  const full = line =>
    Array.from({ length: 800 }, (_, k) => line(k))
      .join('')
      .slice(0, 7900);
  const texts = [
    full(k => `machine cable press seated standing row xx${k} yy 3x8\n`),
    full(k => (k % 2 ? 'push day a day\n' : '&nbsp;Monday Bench press 3x8\n')),
    full(k => `do zq${k} 3x8\n`),
    `https://my.svalo.app/t#${'a;'.repeat(3900)}`,
    `https://my.svalo.app/t#${full(k => `zorg${k}_blip_quax_wem_3x8;`)}`,
  ];
  const from = performance.now();
  for (const t of texts) readDays(t);
  // About 2 seconds here. Before it took 25, one link alone 5.
  const took = performance.now() - from;
  assert.ok(took < 10_000, `${took} ms`);
});
