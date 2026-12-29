// What the person logged must never get lost: saving, restarting, backups.
import { stored } from './stored.mjs';
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { another, done, item, L, smallStorage } from './app.mjs';

const rec = (id, body = { n: 1 }, more = {}) => ({ kind: 'note', id, v: 1, body, ...more });
const workout = (id, start = 1000) => ({
  id,
  name: 'Legs',
  start,
  end: start + 5e5,
  items: [item('back-squat', done(100, 8, 2))],
});
/** All that waits in the journals, whichever tab wrote it. */
const journal = storage => {
  let all = '';
  for (let k = 0; k < storage.length; k++) if (storage.key(k).startsWith('svalo-journal')) all += storage.getItem(storage.key(k));
  return all;
};
const opened = idb =>
  new Promise(ok => {
    const q = idb.open('svalo');
    q.onsuccess = () => ok(q.result);
  });
/** Starts the app as after a restart, on what the given storage holds. */
let n = 0;
async function start(storage, idb, rescue) {
  globalThis.localStorage = storage;
  globalThis.indexedDB = idb;
  const app = await another(`data${n++}`);
  await app.store.open(rescue);
  return app;
}
const before = {
  settings: {
    bodyKg: 77,
    weight: 'side',
    ask: 'every',
    rest: 'hand',
    restSeconds: 90,
    sound: false,
    theme: 'dark',
    scale: 'ember',
    style: '6',
    legend: false,
  },
  mine: [workout('w1'), workout('w2', 2000)],
  templates: [{ id: 't', name: 'Mine', items: [{ ex: 'pull-up', sets: 4 }] }],
  favourites: ['pull-up'],
  notes: { 'pull-up': 'slow' },
  gyms: [
    {
      id: 'hall',
      name: 'Iron Hall',
      private: false,
      answers: { rack: 'here', cable: 'gone' },
      bars: [{ id: 'barbell', part: 'barbell', kg: 20 }],
      empty: { 'hack-squat': 40 },
    },
  ],
  gymId: 'hall',
  draft: null,
  live: null,
};

test('everything logged is there after a restart', async () => {
  const storage = smallStorage(stored(before));
  const idb = new IDBFactory();
  const a = await start(storage, idb);
  const check = S => {
    assert.deepEqual(S.mine.map(w => w.id).sort(), ['w1', 'w2']);
    assert.deepEqual(S.mine.find(w => w.id === 'w1').items[0].sets[0], done(100, 8, 2));
    assert.equal(S.templates[0].name, 'Mine');
    assert.deepEqual(S.favourites, ['pull-up']);
    assert.equal(S.notes['pull-up'], 'slow');
    assert.deepEqual(S.gyms[0].answers, { rack: 'here', cable: 'gone' });
    assert.equal(S.gyms[0].empty['hack-squat'], 40);
    assert.deepEqual(
      [S.settings.bodyKg, S.settings.weight, S.settings.ask, S.settings.rest, S.settings.restSeconds],
      [77, 'side', 'every', 'hand', 90],
    );
    assert.deepEqual(
      [S.settings.theme, S.settings.scale, S.settings.more, S.settings.style, S.settings.legend, S.settings.sound],
      ['dark', 'heat', 'brighter', '6', false, false],
    );
  };
  check(a.store.S);
  await a.store.settle();
  check((await start(storage, idb)).store.S);
});
test('a workout in progress survives being closed at any moment', async () => {
  const storage = smallStorage();
  const idb = new IDBFactory();
  const a = await start(storage, idb);
  a.actions.startEmpty();
  a.actions.addExercises(['back-squat']);
  a.store.update(s => {
    for (const q of s.live.workout.items[0].sets) q.kg = 60;
  });
  await a.store.settle();
  a.actions.tick();
  // No settle here: the app is killed right after the tap.
  const copy = smallStorage({ 'svalo-journal': journal(storage) });
  const b = await start(copy, idb);
  assert.equal(b.store.S.live.workout.items[0].sets.filter(q => q.done).length, 1);
});
test('the journal is worked in, also when it deletes something', async () => {
  const disk = L.memoryDisk([rec('a'), rec('b')]);
  const storage = smallStorage({
    'svalo-journal': JSON.stringify([
      ['note/a', rec('a', { n: 2 })],
      ['note/b', null],
      ['note/c', rec('c')],
    ]),
  });
  const { records } = await L.Keeper.open(disk, storage);
  assert.deepEqual(
    records.map(r => [r.id, r.body.n]),
    [
      ['a', 2],
      ['c', 1],
    ],
  );
  assert.deepEqual((await disk.all()).map(r => r.id).sort(), ['a', 'c']);
  assert.equal(storage.getItem('svalo-journal'), null);
});
test('when the database refuses, the change stays in the journal and the person is told', async () => {
  const disk = { ...L.memoryDisk(), name: 'database', write: () => Promise.reject(new Error('full')) };
  const storage = smallStorage();
  let told = 0;
  const { keeper } = await L.Keeper.open(disk, storage, () => told++);
  keeper.save([rec('a')]);
  await keeper.settle();
  assert.equal(told, 1);
  assert.equal(keeper.works, false);
  assert.match(journal(storage), /note\/a/);
});
test('once there is room again it saves by itself and says so', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const disk = L.memoryDisk();
  let full = true;
  const write = (...a) => (full ? Promise.reject(new Error('full')) : disk.write(...a));
  const storage = smallStorage();
  let told = 0;
  const { keeper } = await L.Keeper.open({ ...disk, name: 'database', write }, storage, () => told++);
  keeper.save([rec('a')]);
  await keeper.settle();
  assert.deepEqual([keeper.works, told], [false, 1]);
  full = false;
  t.mock.timers.tick(3000);
  await keeper.settle();
  assert.deepEqual([keeper.works, told], [true, 2]);
  assert.equal((await disk.all()).length, 1);
  assert.equal(journal(storage), '');
});
test('a cut connection to the database is made again', async () => {
  const idb = new IDBFactory();
  const disk = await L.openDisk(idb, undefined);
  await disk.write([rec('a')], []);
  // What a phone does in the background: every open connection is closed.
  await new Promise(ok => {
    const q = idb.open('svalo', 2);
    q.onsuccess = () => {
      q.result.close();
      ok();
    };
  });
  await assert.rejects(disk.write([rec('b')], [])); // this one asks for the version before, as an old page would
  const again = new IDBFactory();
  const other = await L.openDisk(again, undefined);
  const { transaction } = Object.getPrototypeOf(await opened(again));
  let cut = true;
  Object.getPrototypeOf(await opened(again)).transaction = function (...a) {
    if (cut) {
      cut = false;
      throw new DOMException('closing', 'InvalidStateError');
    }
    return transaction.apply(this, a);
  };
  try {
    await other.write([rec('c')], []);
    assert.equal((await other.all()).length, 1);
  } finally {
    Object.getPrototypeOf(await opened(again)).transaction = transaction;
  }
});
test("two tabs never clear or repeat each other's journal", async () => {
  const storage = smallStorage();
  const held = [];
  const locks = {
    query: async () => ({ held: held.map(name => ({ name })) }),
    request: async name => {
      held.push(name);
    },
  };
  const stuck = { ...L.memoryDisk(), write: () => Promise.reject(new Error('full')) };
  const one = await L.Keeper.open(stuck, storage, undefined, locks);
  one.keeper.save([rec('a')]);
  await one.keeper.settle();
  const disk = L.memoryDisk();
  const two = await L.Keeper.open(disk, storage, undefined, locks);
  assert.equal(two.records.length, 0, 'the first tab is open and writes its own');
  two.keeper.save([rec('b')]);
  await two.keeper.settle();
  assert.match(journal(storage), /note\/a/);
  held.length = 0; // both are closed
  const three = await L.Keeper.open(disk, storage, undefined, locks);
  assert.deepEqual(three.records.map(r => r.id).sort(), ['a', 'b']);
  assert.equal(journal(storage), '');
});
test('what was logged while the database was refused comes back to it', async () => {
  const idb = new IDBFactory();
  const storage = smallStorage();
  const a = await start(storage, idb);
  a.store.update(s => {
    s.mine = [workout('w1')];
    s.settings.bodyKg = 71;
  });
  a.actions.startEmpty();
  await a.store.settle();
  const b = await start(storage, undefined); // this time the browser refuses
  b.store.update(s => {
    s.mine = [workout('w2', 9000)];
  });
  b.actions.startEmpty();
  const running = b.store.S.live.workout.id;
  await b.store.settle();
  const c = await start(storage, idb);
  assert.deepEqual(c.store.S.mine.map(w => w.id).sort(), ['w1', 'w2']);
  assert.equal(c.store.S.settings.bodyKg, 71);
  assert.equal(c.store.S.live.workout.id, a.store.S.live.workout.id, 'the running one is not replaced');
  c.actions.discard();
  await c.store.settle();
  assert.equal((await start(storage, idb)).store.S.live.workout.id, running, 'the other one waited for its turn');
});
test('without a database the small storage is used, and without both the app still runs', async () => {
  const storage = smallStorage();
  const a = await start(storage, undefined);
  a.store.favourite('dip');
  await a.store.settle();
  assert.deepEqual((await start(storage, undefined)).store.S.favourites, ['dip']);
  const none = await start(undefined, undefined);
  assert.equal(none.store.saves, 'no');
  none.store.favourite('dip');
  assert.deepEqual(none.store.S.favourites, ['dip']);
});
test('older records are brought up to date, newer ones are left alone', () => {
  const steps = { favourite: { 1: b => ({ ...b, two: true }), 2: b => ({ ...b, three: true }) } };
  assert.deepEqual(L.readable(rec('a', { n: 1 }, { kind: 'favourite' }), { ...L.VERSION, favourite: 3 }, steps).body, {
    n: 1,
    two: true,
    three: true,
  });
  assert.equal(L.readable({ ...rec('a', { n: 1 }, { kind: 'favourite' }), v: 9 }), null);
  assert.equal(L.readable({ ...rec('a', { n: 1 }, { kind: 'favourite' }), kind: 'dream' }), null);
});
test('a record of a newer app stays on the disk untouched', async () => {
  const idb = new IDBFactory();
  const a = await start(smallStorage(), idb);
  await a.store.settle();
  const disk = await L.openDisk(idb, undefined);
  const strange = { kind: 'template', id: 'x', v: 99, body: { new: 'shape' } };
  await disk.write([strange], []);
  const b = await start(smallStorage(), idb);
  assert.equal(b.store.S.templates.length, 0);
  b.store.favourite('dip');
  await b.store.settle();
  assert.deepEqual(
    (await disk.all()).find(r => r.id === 'x'),
    strange,
  );
});
test('what a newer app wrote beside a note or a favourite is still there after a new start, and goes with them', async () => {
  const idb = new IDBFactory();
  const a = await start(smallStorage(), idb);
  a.store.take(a.store.book.arrived('note', 'dip', 1, { text: 'Slow', later: 1 }));
  a.store.take(a.store.book.arrived('favourite', 'dip', 2, { later: 2 }));
  await a.store.settle();
  const b = await start(smallStorage(), idb);
  assert.deepEqual([b.store.S.notes, b.store.S.favourites], [{ dip: 'Slow' }, ['dip']]);
  const sent = b.store.book.unsent().sent.filter(r => ['note', 'favourite'].includes(r.kind));
  assert.deepEqual(sent, [], 'nothing changed, so nothing goes to the server');
  const file = b.store.book.backup();
  assert.deepEqual(file.find(r => r.kind === 'note').body, { text: 'Slow', later: 1 });
  b.store.take(b.store.book.arrived('note', 'dip', 3, null));
  b.store.take(b.store.book.arrived('favourite', 'dip', 4, null));
  assert.deepEqual(b.store.S.beside, {});
});
test('a kind of record this app does not know waits on the disk for the update', async () => {
  const idb = new IDBFactory();
  const a = await start(smallStorage(), idb);
  await a.store.settle();
  // As it comes from the server for another device with a newer app.
  a.store.book.arrived('dream', 'd1', 4, { name: 'New' });
  await a.store.settle();
  const disk = await L.openDisk(idb, undefined);
  assert.deepEqual((await disk.all()).find(r => r.kind === 'dream')?.body, { name: 'New' });
});
test('a backup brings everything to another phone and deletes nothing there', async () => {
  const a = await start(smallStorage(stored(before)), new IDBFactory());
  const text = JSON.stringify({ app: 'svalo', v: 1, at: 1, records: a.store.book.backup() });
  const b = await start(smallStorage(), new IDBFactory());
  b.store.update(s => {
    s.mine = [workout('own')];
  });
  assert.equal(await b.loadBackup(new Blob([text])), 2);
  assert.deepEqual(b.store.S.mine.map(w => w.id).sort(), ['own', 'w1', 'w2']);
  assert.equal(b.store.S.notes['pull-up'], 'slow');
  assert.equal(await b.loadBackup(new Blob(['{"app":"other","records":[]}'])), null);
  assert.equal(await b.loadBackup(new Blob(['not a file'])), null);
});
test('people who trained along are in the file the person saves, never in a copy or at the server', async () => {
  const a = await start(smallStorage(), new IDBFactory());
  const petr = { id: 'p', name: 'Petr', at: 5, past: [workout('petr-one')] };
  a.store.update(s => {
    s.mine = [workout('own')];
    s.buddies = [petr];
  });
  const kinds = l => l.map(r => r.kind);
  assert.ok(!kinds(a.store.book.backup()).includes('buddy'));
  assert.ok(!a.store.book.unsent().sent.some(r => r.kind === 'buddy'));
  const text = JSON.stringify({ app: 'svalo', v: 1, at: 1, records: a.store.book.backup(true) });
  const b = await start(smallStorage(), new IDBFactory());
  assert.equal(await b.loadBackup(new Blob([text])), 1, 'their workouts do not count as the own ones');
  assert.deepEqual(b.store.S.buddies, [petr]);
  assert.deepEqual(
    b.store.S.mine.map(w => w.id),
    ['own'],
  );
  // What is here stays, also where nothing of the own is logged yet.
  const later = { ...petr, at: 9, past: [workout('petr-two'), ...petr.past] };
  const c = await start(smallStorage(), new IDBFactory());
  c.store.update(s => {
    s.buddies = [later];
  });
  await c.loadBackup(new Blob([text]));
  assert.deepEqual(c.store.S.buddies, [later]);
  // Damaged ones are left out, and clearing the phone takes them all.
  const odd = [1, { name: 'x' }, { id: 'q', name: 'Q', at: 1, past: [{ id: 'no' }] }].map((body, k) => ({
    v: 1,
    kind: 'buddy',
    id: `q${k}`,
    at: 1,
    body,
  }));
  const d = await start(smallStorage(), new IDBFactory());
  await d.loadBackup(new Blob([JSON.stringify({ app: 'svalo', v: 1, at: 1, records: odd })]));
  assert.ok(d.store.S.buddies.every(o => o.name && Array.isArray(o.past)));
  c.store.resetAll();
  assert.deepEqual(c.store.S.buddies, []);
});
test('an old backup does not undo what was corrected since', async () => {
  const a = await start(smallStorage(stored(before)), new IDBFactory());
  const text = JSON.stringify({ app: 'svalo', v: 1, at: 1, records: a.store.book.backup() });
  a.actions.correct(a.store.S.mine.find(w => w.id === 'w1'));
  a.store.update(s => {
    s.live.workout.items[0].sets[0].kg = 105;
  });
  a.actions.finish();
  a.actions.deleteWorkout('w2');
  a.store.update(s => {
    s.settings.bodyKg = 80;
  });
  await a.loadBackup(new Blob([text]));
  assert.equal(a.store.S.mine.find(w => w.id === 'w1').items[0].sets[0].kg, 105);
  assert.equal(a.store.S.settings.bodyKg, 80);
  assert.equal(a.store.S.mine.length, 2, 'the deleted one is back');
});
test('the second copy on the phone follows every change, also one of the same length', async () => {
  const a = await start(smallStorage(stored(before)), new IDBFactory());
  const copies = [];
  const write = async text => copies.push(text);
  await a.keepCopy(write);
  await a.keepCopy(write);
  assert.equal(copies.length, 1, 'nothing changed, nothing written');
  a.store.update(s => {
    s.notes = { 'pull-up': 'fast' };
  });
  await a.keepCopy(write);
  assert.equal(copies.length, 2);
  assert.match(copies[1], /fast/);
});
test('a damaged record is left out instead of breaking the app, and stays on the disk', async () => {
  const idb = new IDBFactory();
  const disk = await L.openDisk(idb, undefined);
  const bad = [
    { kind: 'workout', id: 'x', v: 1, body: { id: 'x', name: 'No list', start: 5 } },
    { kind: 'workout', id: 'y', v: 1, body: { id: 'y', name: 'No sets', start: 5, items: [{ id: 'i', ex: 'dip' }] } },
    { kind: 'live', id: 'me', v: 1, body: { workout: null } },
    { kind: 'template', id: 't', v: 1, body: { id: 't', name: 'T' } },
  ];
  await disk.write([...bad, { kind: 'workout', id: 'w', v: 1, body: workout('w') }], []);
  const a = await start(smallStorage(), idb);
  assert.deepEqual(
    a.store.history().map(w => w.id),
    ['w'],
  );
  assert.equal(a.store.S.live, null);
  await a.store.settle();
  assert.equal((await disk.all()).filter(r => ['x', 'y', 't'].includes(r.id)).length, 3);
});
test('a running workout is never replaced by another one', async () => {
  const a = await start(smallStorage(stored(before)), new IDBFactory());
  a.actions.startEmpty();
  const { id } = a.store.S.live.workout;
  a.actions.start(a.actions.fromTemplate(a.store.S.templates[0]));
  a.actions.correct(a.store.S.mine[0]);
  assert.equal(a.store.S.live.workout.id, id);
});
test('a correction is kept even if the workout was deleted on another phone meanwhile', async () => {
  const a = await start(smallStorage(stored(before)), new IDBFactory());
  a.actions.correct(a.store.S.mine.find(w => w.id === 'w1'));
  a.store.update(s => {
    s.mine = s.mine.filter(w => w.id !== 'w1');
  });
  assert.equal(a.actions.finish(), 'w1');
  assert.ok(a.store.S.mine.some(w => w.id === 'w1'));
});
test('a workout nobody finished ends with its last set, not hours later', async () => {
  const a = await start(smallStorage(), new IDBFactory());
  const H = 36e5;
  const run = last => {
    a.actions.start({ name: 'Legs', regions: [], items: [{ ex: 'back-squat', sets: 1 }] });
    a.store.update(s => {
      s.live.workout.start = Date.now() - 6 * H;
      Object.assign(s.live.workout.items[0].sets[0], { kg: 60, done: Date.now() - last });
    });
    const id = a.actions.finish();
    const w = a.store.S.mine.find(o => o.id === id);
    return Math.round((w.end - w.start) / H);
  };
  assert.equal(run(5 * H), 1);
  assert.equal(run(H / 2), 6);
});
test('years of workouts do not slow the lists down', async () => {
  const a = await start(smallStorage(), new IDBFactory());
  const ids = a.EXERCISES.map(e => e.id);
  const items = k =>
    Array.from({ length: 7 }, (_, j) => ({ ...item(ids[(k * 7 + j * 3) % 60], done(50, 8, 2)), id: `${k}-${j}` }));
  a.store.update(s => {
    s.mine = Array.from({ length: 1000 }, (_, k) => ({ ...workout(`w${k}`, Date.now() - k * 1e8), items: items(k) }));
  });
  assert.equal(a.store.lastTime(ids[0]).item.sets[0].kg, 50);
  const from = performance.now();
  // Sorting 150 exercises asks about 2000 times when each was done last. It took 5 seconds before there was an index.
  for (let k = 0; k < 15; k++) for (const id of ids) a.store.lastTime(id);
  assert.ok(performance.now() - from < 300);
});
test('the copy of the phone is used only when nothing else is there', async () => {
  const records = [{ kind: 'workout', id: 'r', v: 1, body: workout('r') }];
  const idb = new IDBFactory();
  const a = await start(smallStorage(), idb, async () => records);
  assert.deepEqual(
    a.store.S.mine.map(w => w.id),
    ['r'],
  );
  a.store.update(s => {
    s.mine = [];
  });
  await a.store.settle();
  assert.equal((await start(smallStorage(), idb, async () => records)).store.S.mine.length, 0);
});
test('deleting everything can be taken back', async () => {
  const a = await start(smallStorage(stored(before)), new IDBFactory());
  const old = a.store.resetAll();
  assert.equal(a.store.S.mine.length, 0);
  assert.equal(a.store.S.settings.theme, 'dark', 'the look stays');
  a.store.restoreAll(old);
  assert.equal(a.store.S.mine.length, 2);
});
test('saved text does not depend on the order of fields', () => {
  assert.equal(L.text({ a: 1, b: { c: 1, d: [1, { x: 1, y: 2 }] } }), L.text({ b: { d: [1, { y: 2, x: 1 }], c: 1 }, a: 1 }));
});
test('the counter is off for new people and stays where it was', () => {
  assert.equal(L.fresh().settings.counter, 'off');
  const seen = L.fresh();
  L.place(seen, { kind: 'device', id: 'me', body: { theme: 'dark' } });
  assert.equal(seen.settings.counter, 'figure');
  L.place(seen, { kind: 'device', id: 'me', body: { counter: 'off' } });
  assert.equal(seen.settings.counter, 'off');
});
test('a style nobody picked follows the first one, and a picked one is never changed', () => {
  const state = L.fresh();
  L.place(state, { kind: 'device', id: 'me', body: { style: '5', theme: 'dark' } });
  assert.deepEqual([state.settings.style, state.settings.newStyle, state.settings.theme], ['', true, 'dark']);
  L.place(state, { kind: 'device', id: 'me', body: { style: '5', newStyle: true } });
  assert.equal(state.settings.style, '5');
  assert.equal(L.fresh().settings.style, '');
  const other = L.fresh();
  L.place(other, { kind: 'device', id: 'me', body: { style: '4' } });
  assert.equal(other.settings.style, '4', 'what somebody picked is theirs');
});
test('a look or a scale that is gone becomes the nearest one there is', () => {
  for (const style of ['1', '2', '3']) {
    const s = L.fresh();
    L.place(s, { kind: 'device', id: 'me', body: { style, newStyle: true, scale: 'ember' } });
    assert.deepEqual([s.settings.style, s.settings.scale, s.settings.more], ['', 'heat', 'brighter']);
    // Changed afterwards, it stays changed.
    L.place(s, { kind: 'device', id: 'me', body: { ...s.settings, more: 'redder' } });
    assert.deepEqual([s.settings.scale, s.settings.more], ['heat', 'redder']);
  }
  for (const [style] of L.viewer.STYLES) {
    const s = L.fresh();
    L.place(s, { kind: 'device', id: 'me', body: { style, newStyle: true } });
    assert.equal(s.settings.style, style);
  }
  // From a newer app, a damaged file or an older body: the drawing must never meet a name it does not know.
  const odd = L.fresh();
  L.place(odd, {
    kind: 'device',
    id: 'me',
    body: {
      newStyle: true,
      style: '99',
      scale: 'plaid',
      up: 'constructor',
      more: 'x',
      figure: 'x',
      look: 5,
      outline: 'x',
      under: 'x',
    },
  });
  const { style, newStyle, figure, look, outline, under } = odd.settings;
  assert.deepEqual([style, newStyle, figure, look, outline, under], ['', true, 'male', 'muscle', 'double', 'window']);
  Object.assign(L.store.S.settings, odd.settings);
  assert.deepEqual(
    [L.scaleNow(), L.stopsNow().length, L.upShade()],
    [{ scale: 'heat', turned: false }, 5, L.colors.STRONGER.up.mint[1]],
  );
  Object.assign(L.store.S.settings, L.fresh().settings);
});
test('one verdict for a muscle: risen first, what went lower only when asked for', () => {
  assert.equal(L.verdictOf(['down', 'same', 'up'], true), 'up');
  assert.equal(L.verdictOf(['down', 'same'], true), 'down');
  assert.equal(L.verdictOf(['down', 'same'], false), 'same');
  assert.equal(L.verdictOf(['down', 'few'], false), null);
  assert.equal(L.verdictOf(['once'], true), null);
});
test('damaged settings from a file or another program are left out, whole ones and unknown ones stay', () => {
  const usual = L.fresh().settings;
  for (const junk of [null, 'x', 5, { a: 1 }, [null], [5, { id: 1, name: 'x' }, { id: 'x' }]])
    for (const kind of ['settings', 'device'])
      for (const k of Object.keys(usual)) {
        const s = L.fresh();
        L.place(s, { kind, id: 'me', body: { [k]: junk, later: 1 } });
        const got = s.settings[k];
        const same = v => (Array.isArray(v) ? 'list' : v === null ? 'null' : typeof v);
        assert.ok(same(got) === same(usual[k]), `${k}: ${JSON.stringify(junk)} became ${JSON.stringify(got)}`);
        assert.equal(s.settings.later, 1);
      }
  const green = { id: 'g', name: 'Green', kg: 20, dot: 'green', newer: true };
  const s = L.fresh();
  L.place(s, {
    kind: 'settings',
    id: 'me',
    body: { bands: [null, green, { id: 'b', name: 'Bad', kg: 'x' }, 'x'], easier: { from: 1, until: 2 } },
  });
  assert.deepEqual(s.settings.bands, [green, { id: 'b', name: 'Bad' }]);
  assert.deepEqual(s.settings.easier, { from: 1, until: 2 });
});
test('dumbbells typed as the total of both read as each, and no saved weight changes', () => {
  const s = L.fresh();
  L.place(s, { kind: 'device', id: 'me', body: { weight: 'total' } });
  assert.equal(s.settings.weight, 'read');
  L.place(s, { kind: 'device', id: 'me', body: { weight: 'side' } });
  assert.equal(s.settings.weight, 'side');
  for (const mode of L.WEIGHT_MODES) {
    assert.equal(L.toShown(24, 'pair', mode), 24);
    assert.equal(L.fromShown(24, 'pair', mode), 24);
    assert.equal(L.words.unit({ load: 'pair' }, mode), L.i18n.t('unit.each'));
  }
});
