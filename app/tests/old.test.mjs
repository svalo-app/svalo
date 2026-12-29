// An update over what older versions saved. tests/old/ holds what early versions themselves left on the disk after the
// same few days: workouts, a superset, a correction, templates, notes, a deleted workout, a plan and a workout left open.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { another, L, smallStorage } from './app.mjs';

const VERSIONS = ['early-1', 'early-2', 'early-3'];
const saved = v => JSON.parse(readFileSync(new URL(`old/${v}.json`, import.meta.url), 'utf8'));
/** The day after the last workout in the files. What was deleted is kept for 30 days, so the clock has to stand still. */
const THEN = Date.UTC(2026, 11, 24, 12);
let n = 0;
/** Opens this version of the app on a disk with these records. */
async function start(t, records, storage = smallStorage()) {
  t.mock.timers.enable({ apis: ['Date'], now: THEN });
  const idb = new IDBFactory();
  const disk = await L.openDisk(idb, undefined);
  await disk.write(records, []);
  globalThis.localStorage = storage;
  globalThis.indexedDB = idb;
  const app = await another(`old${n++}`);
  await app.store.open();
  await app.store.settle();
  return {
    app,
    S: app.store.S,
    now: async () => new Map((await disk.all()).map(r => [L.keyOf(r), r])),
  };
}
const of = (records, kind) => records.filter(r => r.kind === kind).map(r => r.body);
const sorted = list => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
/** The server has seen all of it. */
const sent = records => records.map(({ unsent: _, ...r }) => (L.isSynced(r.kind) ? { ...r, rev: 5 } : r));

for (const v of VERSIONS) {
  test(`${v}: everything it saved is there after the update`, async t => {
    const old = saved(v);
    const { S } = await start(t, old);
    assert.ok(S.mine.length >= 3);
    assert.deepEqual(sorted(S.mine), sorted(of(old, 'workout')));
    assert.deepEqual(sorted(S.templates), sorted(of(old, 'template')));
    assert.deepEqual(S.notes, { 'back-squat': 'Seat 4, "wide"\nline' });
    assert.deepEqual(S.favourites, ['back-squat']);
    assert.deepEqual(S.trash, of(old, 'trash'));
    assert.deepEqual(S.buddies, of(old, 'buddy'));
    assert.deepEqual(S.live, of(old, 'live')[0]);
    assert.deepEqual(S.draft, of(old, 'draft')[0]);
    assert.deepEqual(sorted(S.gyms), sorted([...of(old, 'gym'), ...of(old, 'shared_gym')]));
    const { bodyKg, restSeconds, ask, theme, careful, bands } = S.settings;
    assert.deepEqual(
      [S.gymId, bodyKg, restSeconds, ask, theme, careful],
      ['hall', 81, 90, 'every', 'dark', ['back-squat', 'bench-press']],
    );
    assert.deepEqual(
      bands.map(b => b.name),
      v === 'early-1' ? [] : ['Red one'],
    );
  });
  test(`${v}: opening it rewrites no workout, template or note`, async t => {
    const old = sent(saved(v));
    const { app, now } = await start(t, old);
    const after = await now();
    assert.equal(after.size, old.length);
    for (const r of old)
      if (!['settings', 'device'].includes(r.kind)) assert.deepEqual(after.get(L.keyOf(r)), r, `${r.kind} ${r.id}`);
    const again = app.store.book.unsent().changes.filter(c => c.kind !== 'settings');
    assert.deepEqual(again, []);
  });
  test(`${v}: the workout that was open goes on, and what was done before fills in the next one`, async t => {
    const { app, S } = await start(t, saved(v));
    const before = S.live.workout.items.flatMap(i => i.sets).filter(q => q.done).length;
    assert.equal(before, 1);
    if (app.store.S.live.ask) app.actions.answer(2);
    if (S.live.together) app.store.update(s => app.turns.giveTurn(s.live, 'me'));
    app.actions.tick();
    const id = app.actions.finish();
    const w = app.store.S.mine.find(o => o.id === id);
    assert.equal(w.items[0].ex, 'back-squat');
    assert.equal(w.items[0].sets.length, 2);
    assert.equal(app.store.lastTime('lat-pulldown').item.sets[0].kg, 55);
    assert.equal(app.store.lastTime('pull-up').item.sets[0].kg, 5);
    assert.equal(app.actions.plannedSets('lat-pulldown'), 3);
    app.actions.bringBack(of(saved(v), 'trash')[0].workout.id);
    assert.equal(app.store.lastTime('biceps-curl').item.sets[0].kg, 12);
  });
  test(`${v}: a backup made by it loads on a phone that is new, and on one with workouts`, async t => {
    const old = saved(v);
    const file = JSON.stringify({ app: 'svalo', v: 1, at: 1, records: old });
    const fresh = await start(t, []);
    assert.equal(fresh.app.store.restore(fresh.app.unpack(file)), of(old, 'workout').length);
    assert.deepEqual(sorted(fresh.app.store.S.mine), sorted(of(old, 'workout')));
    assert.equal(fresh.app.store.S.settings.bodyKg, 81);
    fresh.app.store.restore(fresh.app.unpack(file));
    assert.equal(fresh.app.store.S.mine.length, of(old, 'workout').length, 'twice is the same as once');
  });
}
test('an update does not send settings that nobody changed', async t => {
  for (const v of VERSIONS) {
    const { app } = await start(t, sent(saved(v)));
    assert.deepEqual(app.store.book.unsent().changes, [], v);
    t.mock.timers.reset();
  }
});
