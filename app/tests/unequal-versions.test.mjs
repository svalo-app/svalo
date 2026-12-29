// A phone and a server, or two phones, that are not equally new. Nothing may get lost or be put back, whichever is updated first.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { done, item } from './app.mjs';
import { phone, server, sync } from './server.mjs';

const saved = v => JSON.parse(readFileSync(new URL(`old/${v}.json`, import.meta.url), 'utf8'));
const workout = (id, kg = 100) => ({ id, name: 'Legs', start: 1000, end: 2000, items: [item('back-squat', done(kg, 8, 2))] });
const OWN = { id: 'own-abcdef', name: 'Sled push', load: 'plates', needs: [], muscles: { quads: 1 } };
const add = (p, w) =>
  p.store.update(s => {
    s.mine = [...s.mine, w];
  });

test('an update puts back no setting that was changed on another phone meanwhile', async () => {
  for (const v of ['early-1', 'early-2', 'early-3']) {
    globalThis.fetch = server();
    const old = saved(v).find(r => r.kind === 'settings');
    fetch.put('settings', 'me', old.body);
    // The other phone, up to date: a new body weight.
    const other = await phone();
    await sync(other);
    other.store.update(s => {
      s.settings.bodyKg = 85;
    });
    await sync(other);
    // This one was off meanwhile and is opened after its update.
    const { unsent: _, ...known } = old;
    const updated = await phone([{ ...known, rev: 1 }], '1');
    await sync(updated, other, updated);
    assert.equal(updated.store.S.settings.bodyKg, 85, v);
    assert.equal(other.store.S.settings.bodyKg, 85, v);
  }
});
test('a server older than the app refuses what it does not know, and gets it once it is updated', async () => {
  globalThis.fetch = server({ kinds: ['workout', 'template', 'note', 'favourite', 'settings', 'gym'] });
  const a = await phone();
  add(a, workout('w'));
  a.store.update(s => {
    s.own = [OWN];
  });
  await sync(a);
  assert.ok(fetch.records.has('workout/w'), 'the rest goes');
  assert.equal(a.store.S.own.length, 1, 'and it stays here');
  assert.equal(a.store.book.left.refused, 1);
  const before = fetch.log.length;
  await sync(a);
  assert.deepEqual(
    fetch.log.slice(before).flatMap(q => q.changes),
    [],
    'not sent over and over',
  );
  fetch.kinds(['workout', 'template', 'note', 'favourite', 'settings', 'gym', 'own']);
  // Closed and opened again.
  const again = await phone(
    a.store.book.all().filter(r => r.kind !== 'account'),
    a.account.signedIn().cursor,
  );
  await sync(again);
  assert.deepEqual(fetch.records.get('own/own-abcdef').body, OWN);
  assert.equal(again.store.book.left.refused, 0);
});
test('a server newer than the app: what the app does not know is left alone, the rest arrives', async () => {
  globalThis.fetch = server({ more: { later: { a: 1 }, resend: undefined } });
  fetch.put('run', 'run-2026-12-28', { at: 5, kind: 'easy' });
  fetch.put('workout', 'w', { ...workout('w'), later: 'yes' });
  fetch.put('settings', 'me', { bodyKg: 70, later: { x: 1 } });
  fetch.put('note', 'dip', { text: 'Slow', later: [1] });
  fetch.put('note', 'pull-up', { text: 'Wide', later: 2 });
  fetch.put('favourite', 'dip', { later: 3 });
  const a = await phone();
  await sync(a);
  assert.equal(a.store.S.mine.length, 1);
  assert.equal(a.store.S.settings.bodyKg, 70);
  a.store.update(s => {
    s.settings.bodyKg = 71;
    s.mine = s.mine.map(w => ({ ...w, name: 'Leg day' }));
    s.notes = { ...s.notes, dip: 'Slower' };
  });
  await sync(a);
  // A field of a newer app goes back as it came, though this one does not know what it means.
  assert.deepEqual(fetch.records.get('settings/me').body.later, { x: 1 });
  assert.equal(fetch.records.get('workout/w').body.later, 'yes');
  assert.deepEqual(fetch.records.get('note/dip').body, { later: [1], text: 'Slower' });
  assert.deepEqual(fetch.records.get('note/pull-up').body, { text: 'Wide', later: 2 });
  assert.deepEqual(fetch.records.get('favourite/dip').body, { later: 3 });
  assert.deepEqual(fetch.records.get('run/run-2026-12-28').body, { at: 5, kind: 'easy' });
});
test('damaged records from the server are left out and break nothing', async () => {
  globalThis.fetch = server();
  fetch.put('workout', 'x', { id: 'x', name: 'No list', start: 5 });
  fetch.put('template', 't', { id: 't', name: 'T' });
  fetch.put('note', 'dip', { text: 5 });
  fetch.put('own', 'own-abcdef', { ...OWN, muscles: null });
  fetch.put('workout', 'w', workout('w'));
  const a = await phone();
  await sync(a);
  assert.deepEqual([a.store.S.mine.length, a.store.S.templates.length, a.store.S.notes, a.store.S.own], [1, 0, {}, []]);
  assert.equal(a.store.history().length, 1);
});
test('a server that looks at a few changes at a time gets all of them', async () => {
  globalThis.fetch = server({ most: 3 });
  const a = await phone();
  for (let k = 0; k < 10; k++) add(a, workout(`w${k}`));
  await sync(a);
  assert.equal([...fetch.records.values()].filter(r => r.kind === 'workout').length, 10);
  assert.equal(a.store.book.left.waiting, 0);
});
test('a long history comes in several answers, and a cut in between costs nothing', async () => {
  globalThis.fetch = server({ page: 4 });
  for (let k = 0; k < 11; k++) fetch.put('workout', `w${k}`, workout(`w${k}`));
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = Object.assign(async (...a) => (++calls === 2 ? Promise.reject(new TypeError('cut')) : real(...a)), real);
  const a = await phone();
  await sync(a);
  assert.equal(a.store.S.mine.length, 4);
  assert.equal(a.account.signedIn().cursor, '4', 'it goes on from what it has');
  await sync(a);
  assert.equal(a.store.S.mine.length, 11);
});
test('two phones without a connection for a week each keep what they logged', async () => {
  globalThis.fetch = server();
  const [a, b] = [await phone(), await phone()];
  add(a, workout('both'));
  await sync(a, b);
  fetch.down = true;
  for (let k = 0; k < 4; k++) {
    add(a, workout(`a${k}`));
    add(b, workout(`b${k}`));
  }
  a.actions.deleteWorkout('both');
  b.store.favourite('dip');
  b.store.update(s => {
    s.notes = { dip: 'seat 4' };
    s.own = [OWN];
  });
  await sync(a, b);
  fetch.down = false;
  await sync(a, b, a);
  const ids = p => p.store.S.mine.map(w => w.id).sort();
  assert.deepEqual(ids(a), ['a0', 'a1', 'a2', 'a3', 'b0', 'b1', 'b2', 'b3']);
  assert.deepEqual(ids(b), ids(a));
  assert.deepEqual([a.store.S.favourites, a.store.S.notes, a.store.S.own], [['dip'], { dip: 'seat 4' }, [OWN]]);
  assert.ok(
    a.store.S.trash.some(o => o.workout.id === 'both'),
    'what was deleted here can still be brought back',
  );
});
test('a workout corrected on one phone and deleted on the other stays, corrected', async () => {
  globalThis.fetch = server();
  const [a, b] = [await phone(), await phone()];
  add(a, workout('w'));
  await sync(a, b);
  a.store.update(s => {
    s.mine = s.mine.map(w => ({ ...w, name: 'Corrected' }));
  });
  b.actions.deleteWorkout('w');
  // Whoever comes first.
  await sync(b, a, b);
  assert.deepEqual(
    [a, b].map(p => p.store.S.mine.map(w => w.name)),
    [['Corrected'], ['Corrected']],
  );
});
