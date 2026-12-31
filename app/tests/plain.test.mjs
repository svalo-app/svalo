// Workouts in words, as an AI or a friend writes them. The text comes from strangers, and nothing in it is guessed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { checker, exercisesText } from '../tools/for-ai.mjs';
import { done, item, L } from './app.mjs';
import { scratch } from './scratch.mjs';

const { readPlain, settle, meant } = L.plain;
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
  const link = /https:\S+\/t#\S+/.exec(page)[0];
  assert.equal(L.checker.checked(link).good, true);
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
