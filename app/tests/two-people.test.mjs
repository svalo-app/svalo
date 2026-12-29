// Two people one after the other on the same phone: nothing of the first one reaches the second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { another, done, item, smallStorage } from './app.mjs';

const empty = { v: 1, results: [], records: [], gyms: [], cursor: '1', more: false, notices: 0, proposals: 0 };
let n = 0;
/** On the website: the sign-in is a cookie, so whoever signed in last is who every request speaks for. */
async function site(who) {
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const app = await another(`turn${n++}`);
  await app.store.open();
  const me = id => ({ id, name: id, owner: false, passkeys: [], devices: [] });
  if (who) app.store.book.put('account', 'me', { me: me(who), cursor: null, notices: 0, proposals: 0 });
  app.account.openAccount();
  return { app, me };
}
test('a running sync stops when somebody else signs in, before they have chosen', async () => {
  const { app, me } = await site('eva');
  let cookie = 'eva';
  const got = [];
  let release;
  globalThis.fetch = async (url, o) => {
    const body = JSON.parse(o.body);
    let v = {};
    if (url.endsWith('/sync')) {
      got.push({ cookie, ids: body.changes.map(c => c.id) });
      if (got.length === 1) await new Promise(ok => (release = ok));
      v = { ...empty, results: body.changes.map((_, k) => ({ ok: true, rev: got.length * 1000 + k })) };
    } else if (url.endsWith('/pair/finish')) {
      cookie = 'petr';
      v = { me: me('petr') };
    }
    return { ok: true, status: 200, json: async () => structuredClone(v) };
  };
  app.store.update(s => {
    s.mine = Array.from({ length: 700 }, (_, k) => ({
      id: `eva${k}`,
      name: 'x',
      start: k + 1,
      end: k + 2,
      items: [item('dip', done(0, 8))],
    }));
  });
  const running = app.engine.sync();
  await new Promise(ok => setTimeout(ok));
  await app.account.pair('CODE');
  assert.ok(app.account.undecided());
  release();
  await running;
  assert.deepEqual(got.filter(g => g.cookie === 'petr').flatMap(g => g.ids).length, 0, "Eva's records went to Petr");
});
test('notes and templates left behind are asked about as well, not only workouts', async () => {
  const { app, me } = await site('eva');
  globalThis.fetch = async (url, o) => ({
    ok: true,
    status: 200,
    json: async () =>
      url.endsWith('/pair/finish')
        ? { me: me('petr') }
        : url.endsWith('/sync')
          ? { ...empty, results: JSON.parse(o.body).changes.map((_, k) => ({ ok: true, rev: k + 1 })) }
          : {},
  });
  app.store.update(s => {
    s.notes = { dip: 'my shoulder hurts' };
  });
  await app.account.signOut(false);
  await app.account.pair('CODE');
  assert.ok(app.account.undecided(), 'nobody was asked');
});
