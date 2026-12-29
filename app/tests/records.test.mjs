// How the state is cut into records, put on the disk and put together again: nothing changes on the way, whatever it holds.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { another, done, item, L, olderPhone, smallStorage, twoGyms } from './app.mjs';

const DAY = 864e5;
const now = Date.now();
const workout = (id, start = now - DAY) => ({
  id,
  name: 'Legs',
  start,
  end: start + 5e5,
  items: [item('back-squat', done(100, 8, 2))],
});
const plan = ex => ({ name: 'Plan', regions: [], items: [{ ex, sets: 3 }] });
const person = { id: 'p', name: 'Petr', workout: { ...workout('wp'), name: 'Two' }, item: 'back-squat', set: 0 };
const together = { order: ['me', 'p'], people: [person], turn: 'p', away: [], ways: {}, same: {}, own: {} };
/** One of everything. */
const all = () => ({
  ...L.fresh(),
  sampleFrom: 7,
  mine: [workout('w1'), workout('w2', now - 2 * DAY)],
  templates: [
    { id: 't1', name: 'A', items: [{ ex: 'dip', sets: 3 }], made: 1 },
    { id: 't2', name: 'B', items: [{ ex: 'dip', sets: 4 }], made: 2 },
  ],
  favourites: ['dip', 'pull-up'],
  notes: { dip: 'slow', 'pull-up': 'wide' },
  own: [{ id: 'own-abcdef', name: 'Sled push', load: 'plates', needs: [], muscles: { quads: 1 } }],
  gyms: [
    ...twoGyms(),
    { id: 'cellar', name: 'Cellar', private: true, answers: { rack: 'here' }, bars: [], empty: { a: 5 }, ratio: { b: 2 } },
  ],
  edits: [
    { id: 'e1', gym: 'hall', field: 'part', key: 'rack', from: null, to: 'here', at: 1 },
    { id: 'e2', gym: 'hall', field: 'part', key: 'rack', from: 'here', to: 'gone', at: 2 },
  ],
  gymId: 'cellar',
  draft: plan('dip'),
  edit: { ...plan('pull-up'), goal: { kind: 'template', id: 't1' } },
  live: { workout: { ...workout('open'), end: undefined }, item: 'back-squat', set: 0, heard: 3, together },
  trash: [
    { at: now - 1000, workout: workout('gone1') },
    { at: now - 2000, workout: workout('gone2') },
  ],
  asides: [
    { id: 'a1', at: 1, kind: 'workout', other: { ...workout('w1'), name: 'Other' } },
    { id: 'a2', at: 2, kind: 'template', other: { id: 't1', name: 'Other', items: [] } },
  ],
  buddies: [
    { id: 'p', name: 'Petr', at: 9, past: [workout('b1')] },
    { id: 'j', name: 'Jana', at: 5, past: [] },
  ],
});
const records = s => L.split(s).map(p => JSON.parse(JSON.stringify({ ...p, v: 1 })));
const plain = v => JSON.parse(JSON.stringify(v));
let n = 0;
async function start(storage = smallStorage()) {
  globalThis.localStorage = storage;
  globalThis.indexedDB = undefined;
  const app = await another(`records${n++}`);
  await app.store.open();
  olderPhone(app);
  return app;
}
/** What is on the disk under each key. */
const onDisk = storage => {
  const out = {};
  for (let k = 0; k < storage.length; k++)
    if (storage.key(k).startsWith('svalo:')) out[storage.key(k).slice(6)] = JSON.parse(storage.getItem(storage.key(k)));
  return out;
};

test('one of everything comes back as it was, in any order of the records', () => {
  const s = all();
  assert.deepEqual(plain(L.join(records(s))), plain(s));
  const back = L.join(records(s).reverse());
  for (const k of [
    'templates',
    'edits',
    'trash',
    'asides',
    'buddies',
    'draft',
    'edit',
    'live',
    'gymId',
    'sampleFrom',
    'settings',
  ])
    assert.deepEqual(plain(back[k]), plain(s[k]), k);
  const ids = l => l.map(o => o.id).sort();
  for (const k of ['mine', 'gyms', 'own']) assert.deepEqual(ids(back[k]), ids(s[k]), k);
});
test('each record can be taken away alone and put back', () => {
  for (const r of records(all())) {
    const s = all();
    const key = L.keyOf(r);
    if (['settings', 'device', 'live', 'draft'].includes(r.kind)) continue; // there is always one, or none
    L.place(s, { ...r, body: null });
    assert.deepEqual(
      records(s).map(L.keyOf).sort(),
      records(all())
        .map(L.keyOf)
        .filter(k => k !== key)
        .sort(),
      `${key} alone`,
    );
    L.place(s, r);
    assert.deepEqual(plain(L.split(s).find(p => L.keyOf(p) === key)?.body), r.body, key);
  }
});
test('a change is on the disk under its own key and touches no other record', async () => {
  const storage = smallStorage();
  const a = await start(storage);
  a.store.update(s => Object.assign(s, all()));
  await a.store.settle();
  const before = onDisk(storage);
  const changes = {
    'workout/w1': s => (s.mine = s.mine.map(w => (w.id === 'w1' ? { ...w, name: 'New' } : w))),
    'template/t2': s => (s.templates[1].name = 'New'),
    'note/dip': s => (s.notes.dip = 'fast'),
    'gym/cellar': s => (s.gyms.at(-1).answers.cable = 'here'),
    'own/own-abcdef': s => (s.own[0].name = 'Sled'),
    'live/me': s => (s.live.set = 1),
    'draft/me': s => (s.draft.items[0].sets = 5),
    'draft/edit': s => (s.edit.items[0].sets = 5),
    'buddy/p': s => (s.buddies[0].name = 'Peter'),
    'settings/me': s => (s.settings.bodyKg = 71),
    'device/me': s => (s.settings.theme = 'dark'),
  };
  for (const [key, f] of Object.entries(changes)) {
    a.store.update(f);
    await a.store.settle();
    const after = onDisk(storage);
    const other = Object.keys({ ...before, ...after }).filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    assert.deepEqual(other, [key]);
    Object.assign(before, after);
  }
});
test('only what follows the person is marked for the server', async () => {
  const a = await start();
  a.store.update(s => Object.assign(s, all()));
  const kinds = new Set(a.store.book.unsent().changes.map(c => c.kind));
  assert.deepEqual([...kinds].sort(), ['favourite', 'gym', 'note', 'own', 'settings', 'template', 'workout']);
  const told = [];
  a.store.onNews(() => told.push(1));
  a.store.update(s => (s.settings.theme = 'dark'));
  a.store.update(s => (s.draft = null));
  assert.equal(told.length, 0, 'nothing to send');
  a.store.update(s => (s.settings.bodyKg = 71));
  a.store.update(
    s => (s.edits = [...s.edits, { id: 'e3', gym: 'hall', field: 'part', key: 'x', from: null, to: 'here', at: 3 }]),
  );
  assert.equal(told.length, 2);
  a.store.update(s => (s.edits = s.edits.map(e => ({ ...e, sent: true }))));
  assert.equal(told.length, 2, 'the server has that one already');
});
test('what the server took is not sent again, and what was never sent is not deleted there', async () => {
  const storage = smallStorage();
  const a = await start(storage);
  const { book } = a.store;
  a.store.update(s => (s.mine = [workout('w1'), workout('w2')]));
  const { sent } = book.unsent();
  for (const r of sent) if (r.id !== 'w2') book.accepted(r, 5);
  assert.deepEqual(
    book.unsent().changes.map(c => [c.id, c.base]),
    [['w2', 0]],
  );
  assert.equal(book.rev('workout', 'w1'), 5);
  a.store.update(s => (s.mine = []));
  assert.deepEqual(book.unsent().changes, [{ kind: 'workout', id: 'w1', base: 5, body: null }], 'w2 was never there');
  // The server has heard of it: then nothing is left of the record.
  book.accepted(book.unsent().sent[0], 6);
  await a.store.settle();
  assert.deepEqual(
    Object.keys(onDisk(storage)).filter(k => k.startsWith('workout')),
    [],
  );
  assert.deepEqual(book.left, { waiting: 0, refused: 0 });
});
test('a refused record waits, is counted, and goes again after the next edit or the next start', async () => {
  const storage = smallStorage();
  const a = await start(storage);
  const { book } = a.store;
  a.store.update(s => (s.notes = { dip: 'one', row: 'two' }));
  for (const r of book.unsent().sent) r.id === 'dip' ? book.refused(r, 'too long') : book.accepted(r, 1);
  assert.deepEqual([book.unsent().changes.length, book.left], [0, { waiting: 0, refused: 1 }]);
  a.store.update(s => (s.notes = { dip: 'shorter', row: 'two' }));
  assert.equal(book.unsent().changes[0].body.text, 'shorter');
  book.refused(book.unsent().sent[0], 'no');
  await a.store.settle();
  const b = await start(storage);
  assert.deepEqual(
    b.store.book.unsent().changes.map(c => c.id),
    ['dip'],
  );
});
test('an older version from the server never replaces a newer one, and the same one changes nothing', async () => {
  const a = await start();
  const { book } = a.store;
  a.store.take(book.arrived('note', 'dip', 5, { text: 'five' }));
  assert.equal(book.arrived('note', 'dip', 4, { text: 'four' }), null);
  assert.equal(a.store.S.notes.dip, 'five');
  assert.equal(book.arrived('note', 'dip', 6, { text: 6 }), null, 'damaged');
  a.store.take(book.arrived('note', 'dip', 7, null));
  a.store.settled();
  assert.equal(a.store.S.notes.dip, undefined);
  assert.equal(book.unsent().changes.filter(c => c.kind === 'note').length, 0, 'it is not told back');
});
test('after a sign-out nothing deleted before is sent to the next account', async () => {
  const a = await start();
  const { book } = a.store;
  a.store.update(s => (s.notes = { dip: 'one', row: 'two' }));
  for (const r of book.unsent().sent) book.accepted(r, 3);
  a.store.update(s => (s.notes = { row: 'two' }));
  assert.equal(book.unsent().changes[0].body, null);
  book.forgetServer();
  const changes = book.unsent().changes.filter(c => c.kind === 'note');
  assert.deepEqual(changes, [{ kind: 'note', id: 'row', base: 0, body: { text: 'two' } }]);
});
test('a broken entry in the small storage costs that entry, not the start of the app', async () => {
  const storage = smallStorage({ 'svalo:note/x': '{"kind":"no', 'svalo:?': '{}', other: 'of another page' });
  const first = await start(storage);
  first.store.update(s => (s.mine = [workout('w')]));
  await first.store.settle();
  const a = await start(storage);
  assert.equal(a.store.S.mine.length, 1);
  assert.equal(storage.getItem('other'), 'of another page');
});
test('a workout in progress points at an exercise and a set that are there', () => {
  const at = (more, items = [item('dip', done(0, 8), done(0, 7))]) => {
    const s = { ...L.fresh(), live: { workout: { ...workout('o'), items }, item: 'dip', set: 0, ...more } };
    L.mend(s);
    return [s.live.item, s.live.set];
  };
  assert.deepEqual(at({}), ['dip', 0]);
  assert.deepEqual(at({ set: 1 }), ['dip', 1]);
  assert.deepEqual(at({ set: 7 }), ['dip', 1], 'the last one there is');
  assert.deepEqual(at({ item: 'warm' }), ['warm', 0]);
  assert.deepEqual(at({ item: 'removed', set: 1 }), ['warm', 0]);
  assert.deepEqual(at({ set: 3 }, [{ id: 'dip', ex: 'dip', sets: [] }]), ['dip', 0]);
  const s = { ...L.fresh(), live: { workout: workout('o'), item: 'back-squat', set: 0, together: structuredClone(together) } };
  s.live.together.people[0].set = 9;
  L.mend(s);
  assert.equal(s.live.together.people[0].set, 0, 'the same for who trains along');
});
test('a version set aside goes with the workout or template it belongs to', () => {
  const s = all();
  s.mine = s.mine.filter(w => w.id !== 'w1');
  L.mend(s);
  assert.deepEqual(
    s.asides.map(a => a.id),
    ['a2'],
  );
  s.templates = [];
  L.mend(s);
  assert.deepEqual(s.asides, []);
});
test('a gym of an older app or the server gets the lists it lacks', () => {
  const s = L.fresh();
  L.place(s, { kind: 'gym', id: 'g', body: { id: 'g', name: 'G', private: true } });
  const g = s.gyms.find(o => o.id === 'g');
  assert.deepEqual([g.answers, g.empty, g.ratio, g.bars.length], [{}, {}, {}, 3]);
});
test('settings that cannot be right do not come in, the parts that can do', () => {
  const s = L.fresh();
  L.place(s, {
    kind: 'settings',
    id: 'me',
    body: {
      gymId: 'cellar',
      plates: { on: 'yes', kinds: { a: [20, 5], b: [20, 0], c: 'x', d: [Number.NaN] } },
      hevy: { send: true },
      easier: { from: 1, until: null },
      real: ['a', 5],
      careful: ['x', null],
    },
  });
  assert.equal(s.gymId, 'cellar');
  assert.deepEqual(s.settings.plates, { on: false, kinds: { a: [20, 5] } });
  assert.deepEqual(s.settings.hevy, { since: null, send: true, picked: {}, unsure: {} });
  assert.deepEqual([s.settings.easier, s.settings.real, s.settings.careful], [null, ['a'], ['x']]);
  L.place(s, { kind: 'settings', id: 'me', body: { hevy: { send: false, picked: [] }, bodyKg: 70 } });
  assert.deepEqual([s.settings.hevy.send, s.settings.bodyKg, s.gymId], [true, 70, 'cellar']);
});
test('a backup leaves out what belongs to this device, and a changed file loads only what is whole', async () => {
  const a = await start();
  a.store.update(s => Object.assign(s, all()));
  const kinds = l => [...new Set(l.map(r => r.kind))].sort();
  const saved = ['favourite', 'gym', 'note', 'own', 'settings', 'shared_gym', 'template', 'workout'];
  assert.deepEqual(kinds(a.store.book.backup()), saved);
  assert.deepEqual(kinds(a.store.book.backup(true)), ['buddy', ...saved]);
  for (const r of a.store.book.backup(true)) assert.deepEqual(Object.keys(r).sort(), ['body', 'id', 'kind', 'v']);
  const w = { kind: 'workout', id: 'w', v: 1, body: workout('w') };
  const file = (...r) => L.unpack(JSON.stringify({ app: 'svalo', v: 1, at: 1, records: r }));
  assert.equal(file(w).length, 1);
  for (const bad of [
    null,
    5,
    {},
    { ...w, kind: 5 },
    { ...w, id: 5 },
    { ...w, v: '1' },
    { ...w, v: 2 },
    { ...w, kind: 'live' },
    { ...w, kind: 'account' },
    { ...w, body: null },
    { ...w, body: { id: 'w' } },
  ])
    assert.deepEqual(
      file(bad, w)?.map(r => r.id),
      ['w'],
      JSON.stringify(bad),
    );
  for (const text of ['', 'null', '{}', '{"app":"other","records":[]}', '{"app":"svalo","records":{}}'])
    assert.equal(L.unpack(text), null);
});
test('a backup on a phone with something of its own adds what is missing and replaces nothing', async () => {
  const b = await start();
  b.store.update(s => {
    s.notes = { dip: 'mine' };
    s.settings.bodyKg = 60;
    s.templates = [{ id: 't1', name: 'Mine', items: [], made: 1 }];
  });
  assert.equal(b.store.restore(records(all())), 2);
  assert.deepEqual(b.store.S.notes, { dip: 'mine', 'pull-up': 'wide' });
  assert.deepEqual(
    b.store.S.templates.map(t => t.name),
    ['Mine', 'B'],
  );
  assert.equal(b.store.S.settings.bodyKg, 60);
  assert.equal(b.store.S.mine.length, 2);
});
test('a database that needs a moment is tried again, one that stays away is not waited for', async () => {
  const idb = new IDBFactory();
  let calls = 0;
  const shy = times => ({
    open: (...a) => {
      if (calls++ < times) throw new Error('not now');
      return idb.open(...a);
    },
  });
  assert.equal((await L.openDisk(shy(2), smallStorage())).name, 'database');
  assert.equal(calls, 3);
  calls = 0;
  const storage = smallStorage();
  assert.equal((await L.openDisk(shy(99), storage)).name, 'small storage');
  assert.equal(calls, 3);
  assert.equal(storage.length, 0, 'and trying it out leaves nothing');
  const refuses = { ...smallStorage(), setItem: () => assert.fail('full') };
  assert.equal((await L.openDisk(undefined, refuses)).name, 'memory');
});
test('a write the phone breaks off counts as not written, all of it', async () => {
  const idb = new IDBFactory();
  const disk = await L.openDisk(idb, undefined);
  const note = id => ({ kind: 'note', id, v: 1, body: { text: id } });
  await disk.write([note('a')], []);
  const { put } = globalThis.IDBObjectStore.prototype;
  globalThis.IDBObjectStore.prototype.put = function (r, k) {
    if (r.id === 'c') this.transaction.abort();
    return put.call(this, r, k);
  };
  try {
    await assert.rejects(disk.write([note('b'), note('c')], ['note/a']));
  } finally {
    globalThis.IDBObjectStore.prototype.put = put;
  }
  assert.deepEqual(
    (await disk.all()).map(r => r.id),
    ['a'],
  );
  await disk.write([note('b')], ['note/a']);
  assert.deepEqual(
    (await disk.all()).map(r => r.id),
    ['b'],
  );
});
test('what waited in the small storage moves into the database, but never over what is there', async () => {
  const idb = new IDBFactory();
  const rec = (kind, id, body) => ({ kind, id, v: 1, body });
  const storage = smallStorage();
  await L.smallDisk(storage).write(
    [
      rec('live', 'me', { of: 'small' }),
      rec('settings', 'me', { of: 'small' }),
      rec('note', 'dip', { text: 'small' }),
      rec('workout', 'w', workout('w')),
    ],
    [],
  );
  await (await L.openDisk(idb, undefined)).write(
    [rec('live', 'me', { of: 'database' }), rec('settings', 'me', { of: 'database' })],
    [],
  );
  const disk = await L.openDisk(idb, storage);
  const has = Object.fromEntries((await disk.all()).map(r => [L.keyOf(r), r.body]));
  assert.deepEqual(
    [has['live/me'].of, has['settings/me'].of, has['note/dip'].text, has['workout/w'].id],
    ['database', 'database', 'small', 'w'],
  );
  // A workout in progress that has no place now is not thrown away.
  assert.deepEqual(Object.keys(onDisk(storage)), ['live/me']);
});
