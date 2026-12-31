// npm test   Rules that must not break: what a gym allows, weights, suggestions, supersets, scoring.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { done, item, L, twoGyms } from './app.mjs';

test('every exercise names real parts and has a substitute when a big gym lacks something', () => {
  const big = L.inside(twoGyms()[0]);
  for (const e of L.EXERCISES) {
    const m = L.missing(e, big);
    if (m.length) assert.ok(L.substitutes(e, big).length, e.id);
  }
  assert.equal(new Set(L.EXERCISES.map(e => e.id)).size, L.EXERCISES.length);
});
test('answers about equipment change what is allowed', () => {
  const e = L.exercise('t-bar-row');
  const all = L.anything();
  assert.deepEqual(L.missing(e, all), []);
  assert.deepEqual(L.missing(e, { ...all, 't-bar': 'gone' }), ['t-bar']);
  const { 't-bar': _, ...silent } = all;
  assert.deepEqual(L.missing(e, silent), ['t-bar'], 'a part without an answer is not there');
  assert.deepEqual(L.missing(L.exercise('back-squat'), { ...all, rack: 'gone' }), ['rack']);
});
test('substitutes are allowed and train the same main muscle', () => {
  const big = L.inside(twoGyms()[0]);
  for (const s of L.substitutes(L.exercise('leg-extension'), big)) {
    assert.deepEqual(L.missing(s, big), []);
    assert.ok(s.muscles.quads >= 0.7);
  }
});
test('weight can be typed two ways and comes back the same', () => {
  assert.equal(L.toShown(80, 'barbell', 'side'), 30);
  assert.equal(L.toShown(20, 'pair', 'side'), 20, 'a dumbbell is always one');
  assert.equal(L.toShown(60, 'plates', 'side'), 30);
  for (const l of ['barbell', 'pair', 'single', 'plates', 'stack', 'body'])
    for (const m of ['read', 'side'])
      for (const kg of [20, 22.5, 61.25, 100])
        for (const bar of [undefined, 15, 32.5]) assert.equal(L.fromShown(L.toShown(kg, l, m, bar), l, m, bar), kg);
});
test('last time fills in weight, reps and drop sets', () => {
  const last = item('back-squat', done(100, 8), done(100, 6, 0), { ...done(80, 9), drop: true });
  assert.deepEqual(L.makeItem('back-squat', last).sets, [
    { kg: 100, n: 8 },
    { kg: 100, n: 6 },
    { kg: 80, n: 9, drop: true },
  ]);
  assert.deepEqual(L.makeItem('back-squat', last, 3).sets.at(-1), { kg: 100, n: 6 });
  assert.equal(L.makeItem('leg-press', undefined).sets[0].kg, null);
});
test('a superset takes turns and rests after the round', () => {
  const a = { ...item('push-up', done(0, 10), { kg: 0, n: 10 }), ss: 'x' },
    b = { ...item('inverted-row', { kg: 0, n: 10 }, { kg: 0, n: 10 }), ss: 'x' },
    w = { items: [a, b] };
  assert.deepEqual(L.after(w, a), { to: b, rest: false });
  b.sets[0].done = 1;
  assert.deepEqual(L.after(w, b), { to: a, rest: true });
});
test('a drop set and the warm-up get weights that can really be loaded', () => {
  assert.equal(L.lighter(100, 'barbell', 20), 80);
  assert.equal(L.lighter(77.5, 'barbell', 20), 62.5); // 21.25 a side; 62 cannot be loaded
  assert.equal(L.lighter(62, 'barbell', 12), 49.5); // 12 + 2 x 18.75
  assert.equal(L.lighter(21, 'barbell', 20), 20);
  assert.equal(L.lighter(10, 'pair'), 8);
  assert.equal(L.lighter(10, 'stack'), 5);
  assert.equal(L.lighter(5, 'stack'), 4);
  assert.equal(L.lighter(2, 'pair'), 1.5);
  for (const load of ['barbell', 'pair', 'single', 'plates', 'stack'])
    for (let kg = 21; kg < 200; kg++) assert.ok(L.lighter(kg, load, load === 'barbell' ? 20 : undefined) < kg, `${load} ${kg}`);
});
test('no rest before a drop set', () => {
  const a = item('back-squat', done(100, 8), { kg: 80, n: 8, drop: true });
  assert.deepEqual(L.after({ items: [a] }, a), { to: a, rest: false });
});
test('weight carries on to later equal sets only', () => {
  const a = item('back-squat', done(100, 8), { kg: 100, n: 8 }, { kg: 100, n: 8 }, { kg: 90, n: 8 });
  L.setWeight(a, 1, 105);
  assert.deepEqual(
    a.sets.map(s => s.kg),
    [100, 105, 105, 90],
  );
});
test('scores: a set to the limit is 1, helpers get half, a 40 second hold counts as 10 reps', () => {
  const m = L.musclesOf([item('back-squat', done(100, 8, 0))], {}, 2);
  assert.equal(m.quads, 1);
  assert.equal(m.lower_back, 0.5);
  assert.equal(m.hamstrings, undefined);
  assert.equal(L.judge('bear-hold', [done(0, 40, 0)], null)[0].score, 1);
});
test('the made-up history is complete', () => {
  const h = L.sampleHistory(Date.now());
  assert.ok(h.length > 100);
  for (const w of h) for (const i of w.items) for (const s of i.sets) assert.ok(s.n > 0 && s.done && s.kg != null, w.id + i.ex);
});
test('body weight counts where the body is lifted', () => {
  L.setBody({ bodyKg: 80, bodyAt: 1, restKg: 0, guessedKg: 0 });
  const s = [done(10, 8, 0)],
    max = L.oneRepMaxOf('pull-up', s[0]);
  assert.ok(max > 90, String(max));
});
test('a target and the coach instruction travel from template to workout and back', () => {
  const a = { target: { kg: [20, 25] }, coach: 'Slow' },
    i = L.makeItem('forward-lunge', undefined, 3, undefined, a);
  assert.deepEqual([i.target, i.coach], [a.target, a.coach]);
  assert.deepEqual(L.planOf({ items: [i] })[0], { ex: 'forward-lunge', sets: 3, ...a });
});
test('what is missing: an upper body workout is completed in the upper body first', () => {
  const a = L.areas(
    [
      { ex: 'pull-up', sets: 4 },
      { ex: 'dumbbell-bench-press', sets: 3 },
    ],
    {},
  );
  assert.equal(a[0].sets, 0);
  assert.ok(a.slice(0, 6).every(o => !['quads', 'hamstrings', 'glutes', 'calves'].includes(o.region)));
  assert.equal(a.find(o => o.region === 'triceps').sets, 1.5);
  assert.equal(a.find(o => o.region === 'back').sets, 3);
});
test('of equally missing areas the one trained least this week comes first', () => {
  const a = L.areas([{ ex: 'back-squat', sets: 3 }], { calves: 9, hamstrings: 2, abs: 5 });
  assert.equal(a[0].region, 'hamstrings');
});
test('recommendations: one exercise per area, never the same twice', () => {
  const r = L.recommend(L.areas([{ ex: 'pull-up', sets: 4 }], {}), a => L.EXERCISES.filter(e => L.trains(e, a.region)));
  assert.equal(r.length, 3);
  assert.equal(new Set(r.map(o => o.ex.id)).size, 3);
});
test('a shoulder exercise for the front does not hide that the side gets nothing', () => {
  const a = L.areas([{ ex: 'dumbbell-bench-press', sets: 3 }], {}).find(o => o.region === 'shoulders');
  assert.equal(a.sets, 0.5);
  assert.equal(a.weak.sets, 0);
  assert.notEqual(a.weak.muscle, 'shoulders_front');
});
test('a full upper body workout still gets recommendations', () => {
  const r = L.recommend(
    L.areas(
      ['dumbbell-bench-press', 'barbell-row', 'overhead-press', 'pull-up', 'dip'].map(ex => ({ ex, sets: 3 })),
      {},
    ),
    a => L.EXERCISES.filter(e => L.trains(e, a.region)),
  );
  assert.ok(r.length > 0);
});
test('a private gym has only what was switched on', () => {
  const g = { ...twoGyms()[1], id: 'a', answers: { [L.REST]: 'gone' } };
  assert.deepEqual(L.missing(L.exercise('pull-up'), L.inside(g)), ['pull-up-bar']);
  assert.deepEqual(L.missing(L.exercise('push-up'), L.inside(g)), []);
  const [hall] = twoGyms(),
    copy = { ...g, answers: L.STARTS.find(s => s[0] === 'copy')[1](hall) };
  for (const e of L.EXERCISES) assert.deepEqual(L.missing(e, L.inside(copy)), L.missing(e, L.inside(hall)), e.id);
});
test('machines are compared within one gym, free weights everywhere', () => {
  const w = (id, start, gym, ex) => ({ id, name: '', start, gym, items: [item(ex, done(50, 10, 0))] }),
    { best } = L.scoreHistory([w('1', 1, 'hall', 'leg-press'), w('2', 1, 'hall', 'back-squat')]);
  assert.ok(L.bestFor(best, 'leg-press', 2, 'hall'));
  assert.equal(L.bestFor(best, 'leg-press', 2, 'home'), null);
  assert.ok(L.bestFor(best, 'back-squat', 2, 'home'));
});
test('versions: usual choices give the plain exercise, others change name, load, sides and equipment', () => {
  const e = L.exercise('split-squat'),
    v = c => L.exercise(L.versionId(e, c));
  assert.equal(L.versionId(e, { load: 'at the sides' }), 'split-squat');
  const o = v({ load: 'opposite the working side', raised: 'front foot' });
  assert.equal(o.name, 'Bulgarian split squat, opposite the working side, front foot raised');
  assert.equal(o.load, 'single');
  assert.equal(v({ load: 'on the back' }).load, 'barbell');
  assert.ok(v({ rep: 'hold still' }).timed);
  assert.deepEqual(L.missing(L.exercise(L.versionId(L.exercise('pull-up'), { help: 'machine' })), { 'assist-machine': 'gone' }), [
    'assist-machine',
  ]);
});
test('every offered choice of every exercise can be built and asks only for known parts', () => {
  let n = 0;
  for (const e of L.EXERCISES)
    for (const g of L.choices(e))
      for (const v of g.values) {
        L.missing(L.exercise(L.versionId(e, { [g.id]: v })), {});
        n++;
      }
  assert.ok(n > 150, String(n));
  const known = new Set(L.PARTS.map(p => p.id));
  for (const e of L.EXERCISES) for (const id of e.needs.flat()) assert.ok(known.has(id), `${e.id}: ${id}`);
});
test('a version has its own record, slow or paused reps do not', () => {
  assert.notEqual(L.record('pull-up~grip:wide'), L.record('pull-up'));
  assert.equal(L.record('pull-up~grip:wide~rep:slow lowering'), L.record('pull-up~grip:wide'));
  assert.notEqual(L.record('pull-up~rep:hold still'), L.record('pull-up'));
  assert.notEqual(L.record('spanish-squat~rep:pause'), L.record('spanish-squat'));
});
test('the sum names the bar and the plates', () => {
  assert.equal(L.words.sum(100, 'barbell'), '20 bar + 2 × 40 = 100');
  assert.equal(L.words.sum(95, 'barbell', 15), '15 bar + 2 × 40 = 95');
  assert.equal(L.words.sum(60, 'plates', 25), '25 machine + 2 × 30 = 85');
  assert.equal(L.toShown(95, 'barbell', 'side', 15), 40);
});
test('another bar is taken for the sets still to do, plates stay, done sets keep theirs', () => {
  const a = item(
    'back-squat',
    { ...done(100, 8), bar: 20 },
    { kg: 100, n: 8, bar: 20 },
    { kg: 100, n: 8, bar: 20 },
    { kg: 80, n: 8, bar: 20, drop: true },
  );
  L.setWeight(a, 1, 110, 30);
  assert.deepEqual(
    a.sets.map(s => [s.kg, s.bar]),
    [
      [100, 20],
      [110, 30],
      [110, 30],
      [90, 30],
    ],
  );
});
test('a new set gets the bar of last time if the gym has it, else one that fits the exercise', () => {
  const g = twoGyms()[0];
  g.bars.push({ id: 'x', part: 'barbell', kg: 32 });
  assert.equal(L.barFor(g, L.exercise('back-squat'), 32), 32);
  assert.equal(L.barFor(g, L.exercise('back-squat'), 15), 20);
  assert.equal(L.barFor(g, L.exercise('back-squat')), 20);
  g.answers['trap-bar'] = 'here';
  assert.equal(L.barFor(g, L.exercise('trap-bar-deadlift')), 25);
  assert.equal(L.barFor(g, L.exercise('leg-press')), undefined);
});
for (const c of JSON.parse(readFileSync(new URL('suggest-cases.json', import.meta.url))).cases)
  test(`suggestion: ${c.id}`, () => {
    const s = L.suggest(
      { ...c, legPress: c.table === 'legPress' },
      c.history.filter(h => h.sameMachine !== false),
      c.target,
    );
    assert.ok(c.allow.includes(s?.kind ?? 'none'), s?.kind ?? 'none');
    if (s && (c.exact || ['up', 'down'].includes(s.kind)) && c.kg != null) assert.equal(s.kg, c.kg);
    if (c.bigger !== undefined) assert.equal(s?.bigger?.kg ?? null, c.bigger);
  });
test('an exercise is possible when one of its versions is: dips with only the assisted machine', () => {
  const only = ids => ({ ...L.inside({ ...twoGyms()[1], answers: L.only(ids) }) });
  const dip = L.exercise('dip');
  assert.equal(L.possibleAs(dip, only(['assist-machine'])).id, 'dip~help:machine');
  assert.equal(L.possibleAs(dip, only(['dip-stand', 'assist-machine'])).id, 'dip');
  assert.equal(L.possibleAs(dip, only(['band'])), null);
  assert.equal(L.possibleAs(L.exercise('pull-up~grip:wide'), only(['assist-machine'])).id, 'pull-up~grip:wide~help:machine');
  assert.equal(L.substitutes(dip, only(['assist-machine']))[0].id, 'dip~help:machine');
});
test('two pictures of one day have two names, each with its side and the day where the person is', () => {
  const at = new Date(2026, 11, 24, 0, 5, 9).getTime();
  assert.equal(L.pictureName('trained', at), 'svalo-trained-2026-12-24-000509.jpg');
  const names = [L.pictureName('trained', at), L.pictureName('trained', at + 1000), L.pictureName('stronger', at)];
  assert.equal(new Set(names).size, 3);
});
