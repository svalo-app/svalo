// What waits on this phone must not come back later, or go to somebody else.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { another, done, item, L, smallStorage } from './app.mjs';

const note = (id, text) => ({ kind: 'note', id, v: 1, body: { text } });
const workout = (id, name) => ({ id, name, start: 1000, end: 2000, items: [item('back-squat', done(100, 8))] });
const session = id => ({ me: { id, name: id, owner: false, passkeys: [], devices: [] }, token: `token-${id}` });
const answer = v => ({ ok: true, status: 200, json: async () => structuredClone(v) });
const everything = s => JSON.stringify([...Array(s.length).keys()].map(k => [s.key(k), s.getItem(s.key(k))]));
let n = 0;
async function start(storage, idb) {
  globalThis.localStorage = storage;
  globalThis.indexedDB = idb;
  const app = await another(`comes-back-${n++}`);
  await app.store.open();
  app.account.openAccount();
  return app;
}
beforeEach(() => {
  globalThis.location = { origin: 'https://my.example.com', pathname: '/', search: '', hash: '' };
  globalThis.sessionStorage = smallStorage();
  globalThis.fetch = async () => answer({});
});
/** A disk that refuses writes for as long as it is full. */
const disk = records => {
  const d = L.memoryDisk(records);
  const real = d.write;
  const o = { ...d, name: 'database', full: true, write: (p, x) => (o.full ? Promise.reject(new Error('full')) : real(p, x)) };
  return o;
};

test('a journal worked in after a failed first write never puts old versions back at a later start', async () => {
  const storage = smallStorage({
    'svalo-journal:1-old': JSON.stringify([
      ['note/a', note('a', 'old')],
      ['note/gone', note('gone', 'x')],
    ]),
  });
  const d = disk([]);
  const { keeper } = await L.Keeper.open(d, storage);
  assert.equal(keeper.works, false);
  d.full = false; // there is room again
  keeper.save([note('a', 'corrected')], ['note/gone']);
  await keeper.settle();
  assert.equal(keeper.works, true);
  assert.deepEqual(
    (await d.all()).map(r => r.body.text),
    ['corrected'],
  );
  const next = await L.Keeper.open(d, storage);
  assert.deepEqual(
    next.records.map(r => r.body.text),
    ['corrected'],
    'the next start took the old journal again',
  );
});
test('nor does it bring back the sign-in and workouts of somebody who cleared this phone', async () => {
  const eva = { kind: 'account', id: 'me', v: 1, body: { ...session('eva'), cursor: null, notices: 0, proposals: 0 } };
  const w = { kind: 'workout', id: 'w1', v: 1, body: workout('w1', 'Secret legs') };
  const storage = smallStorage({
    'svalo-journal:1-old': JSON.stringify([
      ['account/me', eva],
      ['workout/w1', w],
    ]),
  });
  // The first write of this start fails, all later ones work.
  const idb = new IDBFactory();
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = () => {
    throw new Error('full');
  };
  const a = await start(storage, idb).finally(() => {
    IDBObjectStore.prototype.put = put;
  });
  assert.equal(a.account.me().id, 'eva');
  await a.account.signOut(true);
  await a.store.settle();
  assert.equal(a.store.saves, 'yes');
  const b = await start(storage, idb);
  assert.equal(b.account.me(), undefined, 'Eva is signed in again');
  assert.deepEqual(b.store.S.mine, []);
});
test('clearing this phone also clears a running workout that waits in the small storage', async () => {
  const live = name => ({
    kind: 'live',
    id: 'me',
    v: 1,
    body: { workout: { ...workout('l', name), bodyKg: 81 }, item: 'warm', set: 0 },
  });
  const idb = new IDBFactory();
  const a = await start(smallStorage(), idb);
  a.store.update(s => {
    s.live = live('Now').body;
  });
  await a.store.settle();
  // Logged in a start in which the database was refused.
  const storage = smallStorage({ 'svalo:live/me': JSON.stringify(live('Secret legs')) });
  const b = await start(storage, idb);
  assert.equal(b.store.S.live.workout.name, 'Now');
  b.store.book.put('account', 'me', { ...session('eva'), cursor: null, notices: 0, proposals: 0 });
  b.account.openAccount();
  await b.account.signOut(true);
  await b.store.settle();
  const c = await start(storage, idb);
  assert.equal(c.store.S.live, null, "the next person has Eva's workout open");
});
test('what somebody else logged while the database was refused does not move into the account here', async () => {
  const idb = new IDBFactory();
  const a = await start(smallStorage(), idb);
  a.store.book.put('account', 'me', { ...session('eva'), cursor: '5', notices: 0, proposals: 0 });
  await a.store.settle();
  const storage = smallStorage();
  const b = await start(storage, undefined); // refused once: the app is empty and signed out
  assert.equal(b.account.me(), undefined);
  globalThis.fetch = async url => answer(url.endsWith('/pair/finish') ? session('petr') : {});
  await b.account.pair('ABCD-EFGH');
  b.store.update(s => {
    s.mine = [workout('p1', "Petr's legs")];
  });
  await b.store.settle();
  const c = await start(storage, idb);
  assert.equal(c.account.me().id, 'eva');
  assert.deepEqual(
    c.store.book
      .unsent()
      .changes.filter(o => o.kind === 'workout')
      .map(o => o.body.name),
    [],
    "goes to Eva's account",
  );
});
test('a message that was withdrawn while another one was on its way is not sent', async () => {
  const a = await start(smallStorage(), undefined);
  a.store.book.put('account', 'me', { ...session('eva'), cursor: null, notices: 0, proposals: 0 });
  a.account.openAccount();
  const got = [];
  let release;
  globalThis.fetch = async (_, o) => {
    got.push(JSON.parse(o.body).text);
    if (got.length === 1) await new Promise(ok => (release = ok));
    return answer({});
  };
  a.outbox.write({ kind: 'app', text: 'one' });
  const two = a.outbox.write({ kind: 'app', text: 'two, about my back' });
  const sending = a.outbox.sendAll();
  await new Promise(ok => setTimeout(ok));
  a.outbox.drop(two);
  release();
  await sending;
  assert.deepEqual(got, ['one']);
});
test('clearing this phone also clears an address whose code is too old', async t => {
  const a = await start(smallStorage(), undefined);
  a.store.book.put('account', 'me', { ...session('eva'), cursor: null, notices: 0, proposals: 0 });
  a.account.openAccount();
  globalThis.fetch = async () => answer({ flow: 'FLOW', expires: Date.now() + 6e5 });
  await a.mail.askCode('email', '', 'eva@example.com');
  assert.match(everything(sessionStorage), /eva@example/);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 36e5 });
  await a.account.signOut(true);
  assert.doesNotMatch(everything(sessionStorage), /eva@example/);
});
test('"Cancel" at the question whose data this is ends the new sign-in also when the server was not reached', async () => {
  const a = await start(smallStorage(), undefined);
  a.store.book.put('account', 'me', { ...session('eva'), cursor: null, notices: 0, proposals: 0 });
  a.account.openAccount();
  a.store.update(s => {
    s.mine = [workout('w1', 'Legs')];
  });
  let down = false;
  const ended = [];
  globalThis.fetch = async (url, o) => {
    if (down) throw new TypeError('no connection');
    if (url.endsWith('/signout')) ended.push(o.headers.authorization);
    return answer(url.endsWith('/pair/finish') ? session('petr') : {});
  };
  await a.account.pair('ABCD-EFGH');
  assert.equal(a.account.undecided().name, 'petr');
  down = true;
  await a.account.undecide();
  down = false;
  await a.account.finishSignOut();
  assert.deepEqual(ended, ['Bearer token-petr'], "Petr's sign-in stays open and nobody was told");
});
test('nor does one that is worked in come back when the app is closed between two writes', async () => {
  const storage = smallStorage({ 'svalo-journal:1-old': JSON.stringify([['note/a', note('a', 'old')]]) });
  const d = disk([]);
  const { keeper } = await L.Keeper.open(d, storage);
  d.full = false;
  keeper.save([note('a', 'corrected')]);
  await keeper.settle();
  d.full = true;
  keeper.save([note('b', 'waits')]);
  await keeper.settle();
  // Without locks: Node 24 has them, and the first one, still open here, would count as another tab.
  const next = await L.Keeper.open(d, storage, undefined, null);
  assert.deepEqual(next.records.map(r => r.body.text).sort(), ['corrected', 'waits']);
});
test("nor does this start's own one, when the small storage is full as well", async () => {
  const storage = smallStorage();
  const d = disk([]);
  const { keeper } = await L.Keeper.open(d, storage);
  keeper.save([note('a', 'old')]);
  await keeper.settle();
  const put = storage.setItem;
  storage.setItem = () => {
    throw new Error('full');
  };
  keeper.save([note('a', 'corrected')]);
  d.full = false;
  // Something new comes while the correction is being written, so that the journal is still needed.
  const real = d.write;
  let more = () => {
    more = () => {};
    keeper.save([note('b', 'waits')]);
    d.full = true;
  };
  d.write = async (p, x) => {
    await real(p, x);
    more();
  };
  await keeper.settle();
  storage.setItem = put;
  const next = await L.Keeper.open(d, storage);
  assert.equal(next.records.find(r => r.id === 'a').body.text, 'corrected');
});
test('on the website, too, "Cancel" ends the new sign-in later, and never the one of the person here', async () => {
  const a = await start(smallStorage(), undefined);
  a.store.book.put('account', 'me', { me: session('eva').me, cursor: null, notices: 0, proposals: 0 });
  a.account.openAccount();
  a.store.update(s => {
    s.mine = [workout('w1', 'Legs')];
  });
  let down = false;
  let ended = 0;
  globalThis.fetch = async url => {
    if (down) throw new TypeError('no connection');
    if (url.endsWith('/signout')) ended++;
    return answer(url.endsWith('/pair/finish') ? { me: session(ended ? 'eva' : 'petr').me } : {});
  };
  await a.account.pair('ABCD-EFGH');
  down = true;
  await a.account.undecide();
  down = false;
  await a.account.finishSignOut();
  assert.equal(ended, 1);
  await a.account.pair('ABCD-EFGH');
  await a.account.finishSignOut();
  assert.equal(ended, 1);
});
