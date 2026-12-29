// Made-up workouts: shown only to somebody without any, never used for a real one, and found where they got mixed in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { done, L } from './app.mjs';

const { store, actions, madeup, ready, periods } = L;
await store.open();
const reset = f =>
  store.update(s => {
    s.mine = [];
    s.trash = [];
    s.live = null;
    s.templates = [];
    s.sampleFrom = null;
    s.settings.real = [];
    f?.(s);
  });
const DAY = Date.UTC(2026, 11, 24, 7);
const own = (id, items, start = DAY) => ({
  id,
  name: id,
  start,
  end: start + 36e5,
  gym: 'hall',
  items: items.map(([ex, ...sets], k) => ({ id: `${id}${k}`, ex, sets })),
});
/** What an earlier build filled a new workout with. */
const latest = ex =>
  L.sampleHistory(DAY)
    .flatMap(w => w.items)
    .find(i => i.ex === ex)
    .sets.map(s => done(s.kg, s.n));

test('ready-made templates add templates and nothing else', () => {
  reset();
  for (const r of ready.READY) {
    const o = ready.templateOf(r);
    store.update(s => {
      s.templates = [...s.templates, o];
    });
    for (const i of o.items) assert.ok(L.EXERCISES.some(e => e.id === i.ex) && i.sets > 0, i.ex);
  }
  assert.equal(new Set(store.S.templates.map(o => o.id)).size, ready.READY.length);
  assert.deepEqual([store.S.mine.length, store.history().length, store.samples()], [0, 0, false]);
});
test('a workout begun while made-up ones are shown takes nothing from them', () => {
  reset(s => {
    s.sampleFrom = Date.now();
  });
  assert.ok(store.samples() && store.history().length > 100);
  assert.ok(Object.keys(periods.week()).length > 0, 'they show on the body');
  assert.deepEqual(
    [periods.realWeek(), store.logged(), store.lastTime('back-squat'), Object.keys(store.best())],
    [{}, [], undefined, []],
  );
  actions.start({ name: 'First', regions: [], items: [{ ex: 'back-squat', sets: 3 }] });
  assert.deepEqual(
    store.S.live.workout.items[0].sets.map(s => s.kg),
    [null, null, null],
  );
});
test('made-up ones are never shown beside real ones, also when these come from another device', () => {
  reset(s => {
    s.sampleFrom = Date.now();
  });
  store.take({ kind: 'workout', id: 'w', body: own('w', [['back-squat', done(60, 5)]]) });
  assert.equal(store.samples(), false);
  assert.deepEqual(
    store.history().map(w => w.id),
    ['w'],
  );
});
test('no record is ever made of them', () => {
  const s = L.fresh();
  s.sampleFrom = Date.now();
  assert.deepEqual(
    L.split(s).filter(p => p.kind === 'workout'),
    [],
  );
});
test('mixed in ones are found: certain, changed, and filled with their weights', () => {
  const [a, b] = structuredClone(L.sampleHistory(DAY));
  b.items[0].sets[0].n += 1;
  const list = [
    a,
    b,
    own('tapped', [['back-squat', ...latest('back-squat')]]),
    own('mostly', [
      ['barbell-row', ...latest('barbell-row')],
      ['bench-press', done(60, 8)],
    ]),
    own('mine', [['back-squat', done(100, 5), done(100, 5), done(100, 5)]]),
    own('one set', [['back-squat', latest('back-squat')[0], done(70, 5), done(70, 5), done(70, 5)]]),
    own('earlier', [['back-squat', ...latest('back-squat')]], Date.UTC(2025, 5, 1)),
    own('later', [['back-squat', ...latest('back-squat')]], Date.UTC(2027, 5, 1)),
  ];
  assert.deepEqual(
    madeup.suspects(list, []).map(o => [o.w.id, o.sure]),
    [
      [a.id, true],
      [b.id, false],
      ['tapped', false],
      ['mostly', false],
    ],
  );
  assert.deepEqual(
    madeup.suspects(list, ['tapped', b.id]).map(o => o.w.id),
    [a.id, 'mostly'],
  );
});
test('removing takes only what was ticked, can be undone, and "mine" ends the question', () => {
  const tapped = own('tapped', [['back-squat', ...latest('back-squat')]]);
  const other = own('other', [['back-squat', ...latest('back-squat')]], DAY - 864e5);
  const mine = own('mine', [['back-squat', done(60, 5)]]);
  reset(s => {
    s.mine = [tapped, other, mine];
  });
  madeup.removeAll(['tapped']);
  const ids = () => store.S.mine.map(w => w.id).sort();
  assert.deepEqual([ids(), store.S.trash.length], [['mine', 'other'], 1]);
  store.toast.undo();
  assert.deepEqual([ids(), store.S.trash.length], [['mine', 'other', 'tapped'], 0]);
  assert.ok(store.S.mine.includes(tapped));
  madeup.keepAll(['tapped', 'other']);
  assert.deepEqual([madeup.suspects(), ids()], [[], ['mine', 'other', 'tapped']]);
});
test('the walk with the server uses what a back squat was really filled with', async () => {
  const { readFileSync } = await import('node:fs');
  const text = /const TRIAL = (\[.*?\]);/s.exec(readFileSync(new URL('./ui/server.mjs', import.meta.url), 'utf8'))[1];
  assert.deepEqual(
    JSON.parse(text.replace(/,(\s*\])/g, '$1')),
    latest('back-squat').map(s => [s.kg, s.n]),
  );
});
