// Negatives, own bands and the way up from help. 80 kg body.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { L } from './app.mjs';

const { store, words, load, hevy, chart } = L;
const DAY = 864e5;
const done = (n, rir, more = {}) => ({ kg: 0, n, done: 1, ...(rir == null ? {} : { rir }), ...more });
const down = (n, rir) => done(n, rir, { down: true });
const item = (ex, ...sets) => ({ id: ex, ex, sets });
const workout = (id, start, ...items) => ({ id, name: id, start, end: start, items, bodyKg: 80 });
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);
const green = { id: 'g', name: 'Green', kg: 20 };
const with_ = (list, f) => {
  const old = store.S.mine;
  store.S.mine = list;
  try {
    return f();
  } finally {
    store.S.mine = old;
  }
};

test('negatives are offered on 8 exercises, never on a curl, and not where something helps', () => {
  const all = L.EXERCISES.filter(e => e.negatives).map(e => e.id);
  assert.deepEqual(all.sort(), [
    'chin-up',
    'dip',
    'inverted-row',
    'nordic-curl',
    'pistol-squat',
    'pull-up',
    'push-up',
    'ring-row',
  ]);
  for (const v of ['help:machine', 'help:band', 'help:feet on a box', 'rep:hold still', 'rep:explosive'])
    assert.ok(!L.exercise(`pull-up~${v}`).negatives, v);
  assert.ok(L.exercise('pull-up~grip:wide').negatives);
  assert.ok(L.exercise('inverted-row~help:feet on a box').negatives, 'a box makes this one harder');
});
test('5 full reps, then 3 negatives: strength from the 5 alone, and the 3 count on the body map', () => {
  const sets = [done(5, 1), down(3)];
  const [a, b] = L.judge('pull-up', sets, null, 80);
  near(b.score, 3 / 7);
  near(L.judge('pull-up', [down(5)], null, 80)[0].score, 5 / 7);
  assert.deepEqual(a, L.judge('pull-up', [sets[0]], null, 80)[0]);
  const only = L.scoreHistory([workout('a', DAY, item('pull-up', done(5, 1)))]).best;
  const both = L.scoreHistory([workout('a', DAY, item('pull-up', done(5, 1), down(12, 0)))]).best;
  assert.deepEqual(both, only, '12 lowerings are no record');
  assert.equal(words.setsText(item('pull-up', done(5), done(4), down(3), down(3))), '5, 4; negatives: 3, 3');
});
test('the next time begins with the same mark on the same sets', () => {
  const next = L.makeItem('pull-up', item('pull-up', done(5), down(3)));
  assert.deepEqual(next.sets, [
    { kg: 0, n: 5 },
    { kg: 0, n: 3, down: true },
  ]);
  assert.deepEqual(L.makeItem('pull-up~help:band', item('pull-up', down(3))).sets, [{ kg: 0, n: 3 }]);
});
test('the first full rep is offered after 5 lowerings with 1 left, twice', () => {
  const e = L.exercise('pull-up');
  const good = item('pull-up', down(5, 2), down(5, 1));
  assert.deepEqual(L.nextEasier(e, [good, good], []), { kind: 'full' });
  assert.equal(L.nextEasier(e, [good], []), null);
  assert.equal(L.nextEasier(e, [good, item('pull-up', down(5, 0))], []), null);
  assert.equal(L.nextEasier(e, [good, item('pull-up', down(4, 3))], []), null);
  assert.equal(L.nextEasier(e, [item('pull-up', done(1, 0), down(5, 1)), good], []), null, 'full reps work already');
});

test('bands stand by their help, and the next one down is thinner', () => {
  let list = [];
  for (const b of [{ id: 'a', name: 'Thin', kg: 10 }, { id: 'b', name: 'No idea' }, { id: 'c', name: 'Thick', kg: 35 }, green])
    list = L.keepBand(list, b);
  assert.deepEqual(
    list.map(b => b.id),
    ['c', 'b', 'g', 'a'],
  );
  assert.equal(L.thinner(list, 'g').id, 'a');
  assert.equal(L.thinner(list, 'a'), undefined);
  assert.equal(L.thinner(L.keepBand(list, { ...green, old: true }), 'b').id, 'a');
  assert.equal(L.middle(30, 10), 20);
  assert.equal(L.middle(27.5, 10), 19);
});
test('the thinner band is offered after 10 reps with 1 left, twice with the same band', () => {
  const ex = 'pull-up~help:band';
  const list = [green, { id: 'a', name: 'Thin', kg: 10 }];
  const at = (n, rir, band = green) => item(ex, done(n, rir, { band }));
  assert.equal(L.nextEasier(L.exercise(ex), [at(10, 1), at(11, 1)], list).to.id, 'a');
  assert.equal(L.nextEasier(L.exercise(ex), [at(10, 1), at(9, 1)], list), null);
  assert.equal(L.nextEasier(L.exercise(ex), [at(10, 1), at(10, 0)], list), null);
  assert.equal(L.nextEasier(L.exercise(ex), [at(10, 1), at(10, 1, list[1])], list), null);
  assert.equal(L.nextEasier(L.exercise(ex), [item(ex, done(12, 2)), item(ex, done(12, 2))], list), null, 'no band named');
});
test('a tested band gives no record in kg, and sets are compared only with the same band', () => {
  const ex = 'pull-up~help:band';
  const { best } = L.scoreHistory([
    workout('a', DAY, item(ex, done(12, 0, { band: green }))),
    workout('b', 2 * DAY, item(ex, done(6, 0, { band: { id: 'a', name: 'Thin', kg: 10 } }))),
  ]);
  assert.ok(
    Object.values(best)
      .flat()
      .every(b => b.max < 2),
    'no kilograms',
  );
  assert.ok(L.bestFor(best, ex, 3 * DAY, undefined, 'g') > L.bestFor(best, ex, 3 * DAY, undefined, 'a'));
  assert.equal(L.bestFor(best, ex, 3 * DAY), null);
  assert.equal(words.setsText(item(ex, done(8, 1, { band: green }))), 'Green, about 20 kg help: 8');
});
test('testing a band again leaves finished sets as they were', () => {
  const now = { id: 'g', name: 'Green, old', kg: 15 };
  const i = item('pull-up~help:band', done(8, 1, { band: green }), { kg: 0, n: 8, band: green });
  L.refresh(i, [now]);
  assert.deepEqual(
    i.sets.map(s => s.band),
    [green, now],
  );
  L.refresh(i, [{ ...now, old: true }]);
  assert.deepEqual(
    i.sets.map(s => s.band),
    [green, undefined],
  );
});
test('bands added on two phones are both kept, and a removed one stays away', () => {
  const a = { id: 'a', name: 'A' };
  const b = { id: 'b', name: 'B' };
  assert.deepEqual(L.joined([a, green], [b, { ...green, old: true }]), [a, { ...green, old: true }, b]);
  assert.deepEqual(L.joined([{ ...a, old: true }], [a]), [{ ...a, old: true }]);
  for (const junk of [undefined, null, 'x', 5, { a: 1 }, [null, 5, { id: 'c' }]]) assert.deepEqual(L.joined([a], junk), [a]);
});
test('the same band made on two phones without a connection is one afterwards, the same on both', () => {
  const [here, there] = [
    { id: 'm', name: 'Thick' },
    { id: 'f', name: 'thick' },
  ];
  const inUse = list => list.filter(b => !b.old).map(b => b.id);
  assert.deepEqual(inUse(L.joined([here], [there])), ['f']);
  assert.deepEqual(inUse(L.joined([there], [here])), ['f']);
  assert.equal(L.joined([here], [there]).length, 2, 'sets that name the other one still find it');
  assert.deepEqual(inUse(L.joined([here], [{ ...there, dot: 'red' }])), ['m', 'f'], 'two that differ stay two');
  assert.deepEqual(inUse(L.joined([here], [{ ...there, old: true }])), ['m']);
  // What is still to be done goes on with the one that stayed.
  const i = item('pull-up~help:band', done(8, 1, { band: here }), { kg: 0, n: 8, band: here });
  L.refresh(i, L.joined([here], [there]));
  assert.deepEqual(
    i.sets.map(s => s.band.id),
    ['m', 'f'],
  );
});

test('from a machine to a belt it is one line, but the records stay apart', () => {
  const list = [
    workout('d', 4 * DAY, item('pull-up', done(5, 1))),
    workout('c', 3 * DAY, item('pull-up~help:machine', { ...done(8, 2), kg: 10 }), item('pull-up', down(9, 0))),
    workout('b', 2 * DAY, item('pull-up~help:machine', { ...done(8, 2), kg: 20 })),
    workout('a', DAY, item('pull-up~help:band', done(8, 2, { band: { id: 'g', name: 'G', kg: 30 } })), item('dip', done(3, 0))),
  ];
  with_(list, () => {
    for (const ex of ['pull-up', 'pull-up~help:machine']) {
      const { points, unit } = chart.progress(ex);
      assert.equal(unit, 'kg');
      assert.deepEqual(
        points.map(p => p.with ?? 'none'),
        ['band', 'machine', 'machine', 'none'],
        ex,
      );
      assert.ok(
        points.every((p, k) => !k || p.v > points[k - 1].v),
        'less help is a higher point',
      );
      near(Math.round(points[1].v * 10) / 10, 75.4);
    }
    assert.deepEqual(chart.mostDown('pull-up'), { n: 9, at: 3 * DAY });
    assert.equal(chart.mostDown('dip'), null);
    const reps = chart.progress('pull-up~help:band');
    assert.deepEqual([reps.unit, reps.band, reps.points.length], ['reps', 'G', 1]);
    assert.equal(chart.progress('pull-up~grip:wide').points.length, 0, 'another grip is another line');
  });
  const { best } = L.scoreHistory(list);
  assert.ok(L.bestFor(best, 'pull-up', 9 * DAY) > L.bestFor(best, 'pull-up~help:machine', 9 * DAY));
});
test('help counts below zero, so the usual rule finds the way up', () => {
  const s = (kg, n, rir, step = 5) =>
    L.suggest(
      { load: 'body', step, least: -79, body: 80 },
      [2, 5].map(daysAgo => ({ daysAgo, sets: [{ kg: -kg, n, rir }] })),
    );
  assert.equal(s(20, 8, 3, 2.5).kg, -17.5);
  assert.deepEqual([s(20, 8, 3).kind, s(20, 8, 3).goal], ['rep', { kg: -15, reps: 10 }]);
  assert.deepEqual([s(20, 12, 2).kind, s(20, 12, 2).kg], ['up', -15]);
  assert.equal(s(5, 8, 3).kg, 0);
  assert.equal(s(20, 6, 0).kind, 'same');
});

const ways = ex => L.ladder(ex).easier.map(w => (w.kind === 'negatives' ? 'negatives' : w.ex));
const harder = ex =>
  L.ladder(ex)
    .harder.filter(w => w.kind !== 'more')
    .map(w => w.ex);
test('easier ways: one fixed order whatever is done now, and nothing for a curl or a squat with a bar', () => {
  const pullUp = [
    'negatives',
    'pull-up~help:band',
    'pull-up~help:machine',
    'pull-up~help:feet on a box',
    'inverted-row',
    'lat-pulldown',
  ];
  assert.deepEqual(ways('pull-up'), pullUp);
  assert.deepEqual(ways('pull-up~help:machine'), pullUp, 'the way of now stands in it too');
  assert.ok(ways('pull-up~grip:wide').includes('pull-up~grip:wide~help:machine'));
  assert.ok(ways('push-up').includes('push-up~raised:hands'));
  assert.deepEqual(ways('bodyweight-triceps-extension'), ['bodyweight-triceps-extension~body:hands on a bar', 'rope-pushdown']);
  assert.ok(!ways('inverted-row').some(w => w.includes('box')));
  for (const ex of ['biceps-curl', 'back-squat', 'leg-press', 'plank', 'crunch', 'box-jump']) assert.deepEqual(ways(ex), [], ex);
  for (const e of L.EXERCISES) for (const w of L.ladder(e.id).easier) assert.ok(!L.exercise(w.ex).unknown, `${e.id}: ${w.ex}`);
});
test('harder ways: what an exercise leads to, the hardest on top, five at most, and more weight where the body is lifted', () => {
  for (const [ex, free] of [
    ['pull-up~help:band', 'pull-up'],
    ['pull-up~grip:wide~help:machine', 'pull-up~grip:wide'],
    ['push-up~raised:hands', 'push-up'],
    ['bodyweight-triceps-extension~body:hands on a bar', 'bodyweight-triceps-extension'],
  ])
    assert.equal(L.ladder(ex).usual.ex, free);
  assert.deepEqual(harder('goblet-squat'), ['overhead-squat']);
  assert.ok(harder('lat-pulldown').includes('pull-up'));
  assert.equal(harder('push-up').length, 5);
  for (const ex of ['bench-press', 'leg-press', 'dragon-flag', 'seated-cable-row', 'dumbbell-romanian-deadlift'])
    assert.deepEqual(harder(ex), [], ex);
  assert.equal(L.ladder('pull-up').harder.at(-1).kind, 'more');
  assert.ok(!L.ladder('bench-press').harder.length);
});
test('no two exercises are each easier than the other, and nothing leads to itself', () => {
  const next = ex =>
    L.ladder(ex)
      .easier.filter(w => w.kind === 'other')
      .map(w => L.baseId(w.ex));
  for (const e of L.EXERCISES) {
    const seen = new Set();
    const wait = next(e.id);
    while (wait.length) {
      const o = wait.pop();
      assert.notEqual(o, e.id, `${e.id} is easier than itself`);
      if (seen.has(o)) continue;
      seen.add(o);
      wait.push(...next(o));
    }
  }
});
test('the calf raise names the single-leg one as the better way, and it stands among the harder ones', () => {
  const best = L.advised('calf-raise');
  assert.equal(best.ex, 'single-leg-calf-raise');
  assert.ok(L.ladder('calf-raise').harder.some(r => r.ex === best.ex));
  assert.ok(L.ladder(best.ex).easier.some(r => r.ex === 'calf-raise'));
  assert.equal(L.advised(best.ex), undefined);
});
test('44 exercises take practice, their versions too, but not with help', () => {
  const marked = L.EXERCISES.filter(e => e.practice);
  const meant = 'if you meant to mark one more or one less, change this number too';
  assert.equal(marked.length, 44, meant);
  for (const [why, n] of Object.entries({ fast: 20, balance: 12, bar: 12 }))
    assert.equal(marked.filter(e => e.practice === why).length, n, `${why}: ${meant}`);
  for (const ex of ['bench-press', 'pull-up', 'leg-press', 'plank']) assert.equal(L.exercise(ex).practice, undefined, ex);
  for (const e of marked)
    for (const g of L.choices(e))
      for (const v of g.values.filter(Boolean))
        assert.equal(
          L.exercise(L.versionId(e, { [g.id]: v })).practice,
          g.id === 'help' ? undefined : e.practice,
          `${e.id} ${v}`,
        );
});
test('the word about the first negatives goes once some were finished', () => {
  assert.equal(L.loweredBefore([]), false);
  assert.equal(L.loweredBefore([workout('a', DAY, item('pull-up', done(5), { kg: 0, n: 3, down: true }))]), false);
  assert.equal(L.loweredBefore([workout('a', DAY, item('dip', done(5), down(3)))]), true);
});
test('the machine that helps needs no stand and no bar beside it', () => {
  for (const ex of ['dip', 'pull-up', 'chin-up']) assert.deepEqual(L.exercise(`${ex}~help:machine`).needs, [['assist-machine']]);
  assert.deepEqual(L.exercise('dip~help:band').needs, [['dip-stand'], ['band']]);
});

test('a table says negatives by name, and loading it again understands them', () => {
  const start = Date.UTC(2026, 2, 2, 10);
  const text = L.table([workout('w', start, item('pull-up', done(5), down(3, 1)))]);
  assert.match(text, /"?Pull-up, negatives"?/);
  const o = L.readCsv(text);
  const links = load.link(o);
  assert.equal(links['Pull-up, negatives'], 'pull-up');
  assert.deepEqual(load.byHand(links), {});
  const p = load.plan(o, links, 'kg', 'hall', []);
  assert.deepEqual(
    p.workouts[0].items.flatMap(i => i.sets.map(s => [i.ex, s.n, !!s.down])),
    [
      ['pull-up', 5, false],
      ['pull-up', 3, true],
    ],
  );
});
test('Hevy never gets a negative as a full rep, and old workouts look unchanged to it', () => {
  const w = workout('w', DAY, item('pull-up', done(5), down(3)));
  assert.equal(hevy.toHevy(w, () => 'P').exercises[0].sets.length, 1);
  const old = workout('w', DAY, item('pull-up', done(5)));
  assert.notEqual(hevy.printHere(w), hevy.printHere(old));
});

test('what the app needs from newer browsers is filled in where it is missing', () => {
  const real = [
    [Array.prototype, ['at', 'findLast', 'findLastIndex', 'with', 'toReversed', 'toSorted']],
    [String.prototype, ['at', 'replaceAll']],
    [Object, ['hasOwn']],
    [globalThis, ['structuredClone']],
    [crypto, ['randomUUID']],
    [AbortSignal, ['timeout']],
  ].flatMap(([o, names]) => names.map(n => [o, n, Object.getOwnPropertyDescriptor(o, n)]));
  let got;
  try {
    for (const [o, n] of real) {
      delete o[n];
      if (n in o) Object.defineProperty(o, n, { value: undefined, configurable: true });
      delete o[n];
    }
    L.fillIn();
    const record = { a: [1, { b: undefined }], c: 'x' };
    const copy = structuredClone(record);
    got = [
      [1, 2, 3].at(-1),
      [1, 2, 3].findLast(v => v < 3),
      [1, 2, 3].findLastIndex(v => v > 5),
      [1, 2, 3].with(1, 9),
      [1, 2, 3].toReversed(),
      [10, 9, 2].toSorted((a, b) => a - b),
      'a-b-c'.replaceAll('-', '+'),
      Object.hasOwn({ a: 1 }, 'a') && !Object.hasOwn({}, 'toString'),
      copy,
      copy.a !== record.a && copy.a[1] !== record.a[1],
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(crypto.randomUUID()),
      AbortSignal.timeout(5).aborted,
    ];
  } finally {
    for (const [o, n, d] of real)
      if (d) Object.defineProperty(o, n, d);
      else delete o[n];
  }
  assert.deepEqual(got, [
    3,
    2,
    -1,
    [1, 9, 3],
    [3, 2, 1],
    [2, 9, 10],
    'a+b+c',
    true,
    { a: [1, { b: undefined }], c: 'x' },
    true,
    true,
    false,
  ]);
});
test('nothing is used that an old phone lacks and older.ts does not fill in', () => {
  const NEWER =
    /\.(?:toSpliced|isWellFormed|toWellFormed|isDisjointFrom|isSubsetOf|symmetricDifference|getOrInsert)\(|(?:Object|Map)\.groupBy|Promise\.(?:withResolvers|try)|Array\.fromAsync|URL\.(?:canParse|parse)\(|AbortSignal\.any|RegExp\.escape|scheduler\./;
  for (const dir of ['../src', '../../body-viewer/src'])
    for (const f of readdirSync(new URL(dir, import.meta.url), { recursive: true }))
      if (/\.(?:tsx?|m?js)$/.test(f))
        assert.doesNotMatch(readFileSync(new URL(`${dir}/${f}`, import.meta.url), 'utf8'), NEWER, f);
});
test('every exercise that can be done as negatives has its picture and its steps', () => {
  const able = L.EXERCISES.filter(e => e.negatives);
  assert.equal(able.length, 8, 'if you meant to add one, change this number too');
  for (const e of able) {
    assert.equal(L.negativesOf(e)?.[1], 'negatives', e.id);
    assert.ok(L.howDown(e.id).steps.length >= 3, e.id);
  }
  assert.equal(L.negativesOf(L.exercise('biceps-curl')), undefined);
  assert.equal(L.howDown('biceps-curl'), undefined);
});
test("a colour of one's own: sliders to a colour and back, and nothing else gets into a style", () => {
  for (const hue of [0, 45, 175, 330, 359])
    for (const light of [20, 50, 80]) {
      const back = L.slidersOf(L.hexOf({ hue, light }));
      assert.ok(Math.abs(back.light - light) <= 1 && Math.abs(back.hue - hue) <= 2, `${hue} ${light}: ${JSON.stringify(back)}`);
    }
  assert.equal(L.hexOf({ hue: 10, light: 0 }), '#000000');
  assert.equal(L.hexOf({ hue: 10, light: 100 }), '#ffffff');
  for (const bad of ['red', '#fff', '#12345g', 'url(x)', '#123456;x', undefined, 7]) assert.equal(L.isHex(bad), false);
});
