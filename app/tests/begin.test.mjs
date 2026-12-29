// What a plan or a template begins with: the last time, or weights and reps typed into it.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { done, item, L } from './app.mjs';

const { store, actions, begin, nav } = L;
await store.open();
const { S, update } = store;
const DAY = 864e5;
const [SQUAT, PRESS] = ['back-squat', 'bench-press'];
const past = (id, days, ...items) => ({
  id,
  name: id,
  start: Date.now() - days * DAY,
  end: Date.now() - days * DAY + 36e5,
  gym: '',
  items,
});
beforeEach(() => {
  store.hush();
  update(s => {
    Object.assign(s, { live: null, draft: null, edit: null, trash: [], templates: [], asides: [], gymId: '' });
    s.mine = [past('w1', 3, item(PRESS, done(70, 8), done(70, 8), done(65, 9)))];
    Object.assign(s.settings, {
      ask: 'never',
      rest: 'never',
      restSeconds: 0,
      easier: null,
      lightWeeks: [],
      language: 'en',
      weight: 'total',
    });
  });
});
const plan = (...items) =>
  update(s => {
    s.draft = { name: 'Push', regions: [], items };
  });
const now = (k = 0) => begin.setsOf(S.draft, S.draft.items[k]).map(s => [s.kg, s.n]);
const before = (k = 0) => ({ sets: begin.setsOf(S.draft, S.draft.items[k]), begin: S.draft.begin });
const type = (set, to, k = 0) => begin.typeSet('draft', S.draft.items[k], before(k), set, to);
const started = () => {
  actions.start(S.draft);
  return S.live.workout.items.map(i => i.sets.map(s => [s.kg, s.n]));
};

test('a plan shows exactly what the workout then begins with', () => {
  plan({ ex: PRESS, sets: 3 }, { ex: SQUAT, sets: 2 });
  const shown = [now(0), now(1)];
  assert.deepEqual(shown[0], [
    [70, 8],
    [70, 8],
    [65, 9],
  ]);
  assert.deepEqual(started(), shown);
});
test('a typed weight and reps go into the workout, and later sets with the same number follow', () => {
  plan({ ex: PRESS, sets: 3 });
  type(0, { kg: 72.5 });
  assert.deepEqual(now(), [
    [72.5, 8],
    [72.5, 8],
    [65, 9],
  ]);
  type(1, { n: 6 });
  const typed = [
    [72.5, 8],
    [72.5, 6],
    [65, 9],
  ];
  assert.deepEqual(now(), typed);
  assert.deepEqual(started(), [typed]);
});
test('every key counts, but the sets that follow are those from before the first one', () => {
  plan({ ex: PRESS, sets: 3 });
  const was = before();
  for (const kg of [6, 65, 65.5]) begin.typeSet('draft', S.draft.items[0], was, 0, { kg });
  assert.deepEqual(
    now().map(([kg]) => kg),
    [65.5, 65.5, 65],
    'the third was 65 all along, and stays when 65 passes by in the first',
  );
  begin.typeSet('draft', S.draft.items[0], was, 0, null);
  assert.equal(S.draft.begin, undefined, 'an emptied field leaves nothing behind');
});
test('sets are added and taken out one by one', () => {
  plan({ ex: PRESS, sets: 3 });
  begin.dropSet('draft', S.draft.items[0], 0);
  assert.deepEqual(now(), [
    [70, 8],
    [65, 9],
  ]);
  begin.addSet('draft', S.draft.items[0]);
  assert.deepEqual(now().at(-1), [65, 9]);
  assert.equal(S.draft.items[0].sets, 3);
  for (let k = 0; k < 3; k++) begin.dropSet('draft', S.draft.items[0], 0);
  assert.deepEqual(S.draft.items, [], 'without a set the exercise goes');
  assert.ok(store.toast?.undo);
});
test('a template keeps typed numbers until the exercise was done again, then goes on from that', () => {
  actions.editTemplate();
  update(s => {
    Object.assign(s.edit, { name: 'Push', items: [{ ex: PRESS, sets: 2 }] });
  });
  begin.typeSet('edit', S.edit.items[0], { sets: begin.setsOf(S.edit, S.edit.items[0]) }, 0, { kg: 60 });
  assert.ok(actions.unsaved());
  const id = actions.saveTemplate(S.edit);
  const [t0] = S.templates;
  assert.deepEqual(t0.begin[PRESS].sets, [
    { kg: 60, n: 8 },
    { kg: 60, n: 8 },
  ]);
  assert.ok(!('begin' in t0.items[0]), 'apart from the exercises, which a coach and an AI see');
  const kg = () => begin.setsOf(actions.fromTemplate(t0), t0.items[0]).map(s => s.kg);
  assert.deepEqual(kg(), [60, 60]);
  update(s => {
    s.mine = [{ ...past('w2', -0.001, item(PRESS, done(62.5, 8), done(62.5, 8))), template: id }, ...s.mine];
  });
  assert.deepEqual(kg(), [62.5, 62.5]);
});
test('a saved template forgets numbers of exercises that are gone, and only a real change is one', () => {
  actions.editTemplate({
    id: 't',
    name: 'A',
    items: [{ ex: PRESS, sets: 2 }],
    begin: { [PRESS]: { at: 1, sets: [{ kg: 50, n: 5 }] } },
  });
  assert.ok(!actions.unsaved());
  update(s => {
    s.edit.items = [{ ex: SQUAT, sets: 2 }];
  });
  actions.saveTemplate(S.edit);
  assert.equal(S.templates[0].begin, undefined);
});
test('the same exercise twice in a plan has its own numbers each time', () => {
  plan({ ex: PRESS, sets: 1 }, { ex: PRESS, sets: 1 });
  type(0, { kg: 50 }, 1);
  assert.deepEqual([now(0)[0][0], now(1)[0][0]], [70, 50]);
});
test('an easier week with less weight makes numbers lighter that were typed before it', () => {
  const now = Date.now();
  const week = { from: now - DAY, until: now + 6 * DAY, how: 'kg' };
  update(s => {
    s.settings.easier = week;
    s.settings.lightWeeks = [week];
    s.draft = {
      name: 'A',
      regions: [],
      items: [{ ex: PRESS, sets: 1 }],
      begin: { [PRESS]: { at: now - 2 * DAY, sets: [{ kg: 100, n: 5 }] } },
    };
  });
  assert.equal(begin.setsOf(S.draft, S.draft.items[0])[0].kg, 90);
  update(s => {
    s.draft.begin[PRESS].at = now;
  });
  assert.equal(begin.setsOf(S.draft, S.draft.items[0])[0].kg, 100);
});
test('the line of an exercise is short, and says each and each side where it matters', () => {
  const line = (ex, ...sets) => begin.setsLine(sets.map(([kg, n]) => ({ ex, kg, n })));
  assert.equal(line(PRESS, [70, 8], [70, 8]), '2 × 8 · 70 kg');
  assert.equal(line('dumbbell-curl', [12, 10], [12, 8]), '10, 8 · 12 kg each');
  assert.equal(line(PRESS, [70, 8], [65, 9]), '70 kg × 8, 65 kg × 9');
  assert.equal(line('pull-up', [0, 8], [0, 8]), '2 × 8');
  assert.equal(line(PRESS, [null, 8]), '1 × 8');
});
test('an empty workout begins with what was picked, in place of the picker', () => {
  nav.go({ at: 'pick', for: 'new' });
  assert.equal(S.live, null, 'looking at the list starts nothing');
  actions.startEmpty([PRESS, SQUAT]);
  assert.deepEqual(
    S.live.workout.items.map(i => i.ex),
    [PRESS, SQUAT],
  );
  assert.equal(S.live.workout.items[0].sets.length, 3, 'as last time');
  assert.equal(nav.top().at, 'workout');
  assert.ok(!nav.routes.some(r => r.at === 'pick'));
});
test('damaged numbers count as nothing typed, and the workout still starts', () => {
  for (const b of [
    5,
    { at: 1 },
    { at: 1, sets: [] },
    { at: 1, sets: [null] },
    { at: 1, sets: [{ kg: 'x', n: 'y' }] },
    { at: 1, sets: [{ kg: 1e9, n: 5 }] },
  ]) {
    update(s => {
      s.live = null;
      s.draft = { name: 'Push', regions: [], items: [{ ex: PRESS, sets: 1 }], begin: { [PRESS]: b } };
    });
    assert.deepEqual(started(), [[[70, 8]]], JSON.stringify(b));
  }
  // Without a weight, as with the own body, the reps still count
  update(s => {
    Object.assign(s, {
      live: null,
      draft: { name: 'A', regions: [], items: [{ ex: 'pull-up', sets: 1 }], begin: { 'pull-up': { at: 1, sets: [{ n: 7 }] } } },
    });
  });
  assert.equal(started()[0][0][1], 7);
});
test('a target that was set after typing wins, an older one does not', () => {
  const target = { n: [8, 10] };
  plan({ ex: PRESS, sets: 1, target });
  type(0, { n: 5 });
  assert.equal(now()[0][1], 5);
  update(s => {
    s.draft.items[0].target = { n: [12, 15] };
  });
  assert.notEqual(now()[0][1], 5, 'the coach changed it later');
  const shown = now();
  assert.deepEqual(started()[0], shown);
});
