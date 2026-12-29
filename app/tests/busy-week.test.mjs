// A short week, an easier week, the line about safety, and muscles counted in parts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { done, item, L, olderPhone } from './app.mjs';

const { store, actions, busy } = L;
await store.open();
olderPhone(L);
const reset = f =>
  store.update(s => {
    s.mine = [];
    s.templates = [];
    s.live = null;
    s.draft = null;
    s.sampleFrom = null;
    s.settings.easier = null;
    s.settings.lightWeeks = [];
    s.settings.careful = [];
    s.gymId = 'hall';
    f?.(s);
  });
const now = Date.now();
const past = (id, ...items) => ({ id, name: id, start: now - 3 * 864e5, end: now - 3 * 864e5 + 36e5, gym: 'hall', items });
const template = {
  id: 'a',
  name: 'A',
  made: 1,
  items: [
    { ex: 'bench-press', sets: 3 },
    { ex: 'plank', sets: 1 },
  ],
};

test('a short week is one plan for the whole body, from what this gym has', () => {
  for (const { from } of busy.SHORT) for (const id of from.split(' ')) assert.ok(!L.exercise(id).unknown, id);
  reset();
  const p = busy.shortWeek();
  assert.equal(p.length, 6);
  assert.deepEqual(
    p.flatMap(i => L.missing(L.exercise(i.ex), store.here())),
    [],
  );
  const sets = m =>
    p.reduce(
      (n, i) => n + (i.sets * (((L.exercise(i.ex).muscles[m] ?? 0) >= 0.7) + ((L.exercise(i.ex).muscles[m] ?? 0) >= 0.3))) / 2,
      0,
    );
  for (const m of ['quads', 'hamstrings', 'glutes', 'chest', 'lats', 'upper_back']) assert.ok(sets(m) >= 4, `${m} ${sets(m)}`);
  for (const m of ['biceps', 'triceps']) assert.ok(sets(m) >= 3, m);
});
test('a short week uses the exercises this person does', () => {
  reset(s => {
    s.mine = [past('x', item('leg-press', done(100, 10)))];
  });
  assert.equal(busy.shortWeek()[0].ex, 'leg-press');
});
test('an easier week lasts seven days, has fewer sets and changes no template', () => {
  reset(s => {
    s.templates = [template];
  });
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(busy.fewer), [1, 1, 2, 2, 3, 4]);
  assert.equal(busy.easier(), null);
  busy.startEasier();
  const { until } = busy.easier();
  assert.ok(until - now > 6 * 864e5 && until - now < 7.1 * 864e5);
  assert.deepEqual(
    actions.fromTemplate(template).items.map(i => i.sets),
    [2, 1],
  );
  assert.deepEqual(
    store.S.templates[0].items.map(i => i.sets),
    [3, 1],
  );
  const w = {
    ...past('w', item('bench-press', done(60, 8), done(60, 8)), item('plank', done(0, 30))),
    start: busy.easier().from + 1,
  };
  assert.equal(busy.changed(w, template), false, 'fewer sets are what was asked for');
  assert.equal(busy.changed({ ...w, items: w.items.slice(1) }, template), true);
  // Repeating a workout of this week does not cut the sets a second time.
  assert.deepEqual(
    actions.planAgain(w).map(i => i.sets),
    [2, 1],
  );
  assert.deepEqual(
    actions.planAgain(past('old', item('bench-press', done(60, 8), done(60, 8), done(60, 8)))).map(i => i.sets),
    [2],
  );
  busy.endEasier();
  assert.deepEqual(
    actions.fromTemplate(template).items.map(i => i.sets),
    [3, 1],
  );
});
const lifts = {
  id: 'b',
  name: 'B',
  made: 1,
  items: [
    { ex: 'bench-press', sets: 4 },
    { ex: 'lateral-raise', sets: 3 },
    { ex: 'leg-press', sets: 3 },
    { ex: 'pull-up', sets: 3 },
  ],
};
const before = () =>
  past(
    'x',
    item('bench-press', done(100, 8), done(100, 8)),
    item('lateral-raise', done(8, 12)),
    item('leg-press', done(150, 10)),
    item('pull-up', done(10, 5)),
  );
const filled = () => store.S.live.workout.items.map(i => [i.sets.length, i.sets[0].kg]);
const begin = () => {
  store.update(s => {
    s.live = null;
  });
  actions.start(actions.fromTemplate(store.S.templates[0]), false, true);
};
for (const [how, want] of [
  [
    'sets',
    [
      [2, 100],
      [2, 8],
      [2, 150],
      [2, 10],
    ],
  ],
  [
    'kg',
    [
      [4, 90],
      [3, 7],
      [3, 135],
      [2, 10],
    ],
  ],
  [
    'both',
    [
      [3, 95],
      [2, 7],
      [2, 145],
      [2, 10],
    ],
  ],
])
  test(`an easier week with ${how}: sets and weights, and what cannot be lighter has fewer sets`, async () => {
    reset(s => {
      s.templates = [lifts];
      s.mine = [before()];
    });
    busy.startEasier(how);
    begin();
    assert.deepEqual(filled(), want);
    assert.equal(busy.changed(store.S.live.workout, lifts), false, 'nothing to change in the template');
    const w = store.S.live.workout;
    for (const i of w.items) for (const q of i.sets) q.done = Date.now();
    actions.finish();
    // A second workout of the week does not get lighter still, and the first one after it starts from the weights before.
    begin();
    assert.deepEqual(filled(), want);
    // A workout begun in the very millisecond in which the week ends would no longer be part of it.
    await new Promise(f => setTimeout(f, 3));
    busy.endEasier();
    begin();
    assert.deepEqual(
      filled().map(([, kg]) => kg),
      how === 'sets' ? want.map(([, kg]) => kg) : [100, 8, 150, 10],
    );
  });
test('lighter means a weight that can be loaded, and a small one stays when a step would be too big', () => {
  assert.equal(L.lighterBy(62.5, 0.1, 'barbell', 20), 57.5);
  assert.equal(L.lighterBy(20, 0.1, 'barbell', 20), 20, 'the empty bar');
  assert.equal(L.lighterBy(50, 0.05, 'stack'), 45, 'one plate, although it is more than asked');
  assert.equal(L.lighterBy(15, 0.1, 'stack'), 15, 'a third less is too much');
  assert.equal(L.lighterBy(10, 0.05, 'pair', undefined, [8, 9, 10]), 9);
  assert.equal(L.lighterBy(2, 0.1, 'pair', undefined, [1, 2]), 2);
});
test('an exercise done only in a lighter week starts from there, and is not made lighter twice', () => {
  reset(s => {
    s.templates = [{ ...lifts, items: [{ ex: 'bench-press', sets: 3 }] }];
  });
  busy.startEasier('kg');
  store.update(s => {
    s.mine = [{ ...past('y', item('bench-press', done(90, 8))), start: Date.now() }];
  });
  begin();
  assert.deepEqual(filled(), [[3, 90]]);
});
test('a lighter week does not look like getting weaker', () => {
  const week = 7 * 864e5;
  const list = Array.from({ length: 9 }, (_, k) => ({
    ...past(`w${k}`, item('bench-press', done(k === 8 ? 60 : 100 + k, 8))),
    start: now - (9 - k) * week,
  }));
  L.setLight([]);
  const plain = L.strength.lifts(list, now)[0];
  L.setLight([{ from: list[8].start - 1, until: list[8].start + 1, how: 'kg' }]);
  const kept = L.strength.lifts(list, now)[0];
  L.setLight([]);
  assert.equal(plain.points.length, 9);
  assert.deepEqual([kept.points.length, kept.says], [8, 'up']);
});
test('the first time, the lower planned weight is offered, or the most help', () => {
  const plan = (ex, kg) => ({ ...item(ex, { kg: null, n: 8 }), target: { kg } });
  assert.equal(L.plannedKg(plan('bench-press', [60, 70]), 20), 60);
  assert.equal(L.plannedKg(plan('bench-press', [10, 15]), 20), 20, 'never less than the bar');
  assert.equal(L.plannedKg(plan('pull-up~help:machine', [20, 30])), 30);
  assert.equal(L.plannedKg(plan('band-pull-apart', [1, 2])), null);
  assert.equal(L.plannedKg(item('bench-press', { kg: null, n: 8 })), null);
});
test('an easier week ends by itself', () => {
  reset(s => {
    s.settings.easier = { from: now - 8 * 864e5, until: now - 864e5 };
  });
  assert.equal(busy.easier(), null);
  assert.deepEqual(busy.eased(template.items), template.items);
});
test('the line about safety is over after the first set of a barbell lift', () => {
  reset();
  actions.start({
    name: 'x',
    regions: [],
    items: [
      { ex: 'bench-press', sets: 2 },
      { ex: 'plank', sets: 1 },
    ],
  });
  assert.deepEqual(store.S.settings.careful, []);
  store.update(s => {
    s.live.workout.items[0].sets[0].kg = 60;
  });
  actions.tick();
  assert.deepEqual(store.S.settings.careful, ['bench-press']);
  reset();
});
test('a tick for an exercise that another phone has just taken away does nothing', () => {
  reset();
  actions.start({ name: 'A', regions: [], items: [{ ex: 'bench-press', sets: 2 }] });
  store.update(s => {
    s.live.workout.items = [];
  });
  actions.tick();
  assert.deepEqual(store.S.live.workout.items, []);
  reset();
});
test('a part of a muscle is counted beside it and never added to it', () => {
  const score = (...ex) =>
    L.musclesOf(
      ex.map(e => item(e, done(50, 10, 0), done(50, 10, 0), done(50, 10, 0))),
      {},
      now,
    );
  const both = score('leg-press', 'leg-extension');
  const extension = score('leg-extension');
  assert.ok(Math.abs(both.quads_hip - extension.quads) < 1e-9, 'only leg extensions work the part across the hip');
  assert.ok(Math.abs(both.quads - score('leg-press').quads - extension.quads) < 1e-9, 'each set counts once for the front thigh');
  assert.equal(score('back-squat').quads_hip, 0);
  assert.equal(score('seated-calf-raise').calves_upper, 0);
  assert.ok(score('seated-calf-raise').calves_deep > 0);
  const standing = score('calf-raise');
  assert.equal(standing.calves_deep, standing.calves);
  assert.equal(standing.calves_upper, standing.calves);
  assert.equal('quads_hip' in score('bench-press'), false);
});
test('every part belongs to a muscle that is drawn, and has a Czech name', () => {
  const cs = JSON.parse(readFileSync(new URL('../src/i18n/things/cs.json', import.meta.url))).muscles;
  for (const h of L.HALVES) {
    assert.ok(cs[h.of] && cs[h.id], h.id);
    assert.notEqual(L.names.muscleName(h.id), h.id);
  }
});
test('the app never counts streaks or blames for a day without training', () => {
  for (const f of ['en', 'cs', 'sk']) {
    const texts = JSON.stringify(JSON.parse(readFileSync(new URL(`../src/i18n/${f}.json`, import.meta.url))));
    assert.doesNotMatch(
      texts,
      /streak|in a row!|missed (a |your )?(day|workout)|skipped (a )?day|vynechan\S* (den|deň|trénin[kg])|séri[ea] dní|dní v (řadě|rade)/i,
    );
  }
});
