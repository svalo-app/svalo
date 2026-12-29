// Two phones, and a server that went back to a copy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { another, done, item, smallStorage } from './app.mjs';

/** /api/sync as server/src/sync does it: the epoch in the cursor, base 0 only in the request with an unknown cursor, "same" and own echo. */
function server() {
  let recs = new Map(),
    rev = 0,
    epoch = 'a',
    kept;
  const f = async (url, o) => {
    if (url !== '/api/sync') return { ok: false, status: 404, json: async () => ({ error: { code: 'not_found', message: '' } }) };
    const { cursor, changes } = JSON.parse(o.body);
    f.log.push(changes);
    const [e, r] = (cursor ?? '').split('.');
    const known = e === epoch && Number(r) <= rev;
    const resend = !!cursor && !known;
    const from = known ? Number(r) : 0;
    const own = new Set();
    const results = changes.map(c => {
      const key = `${c.kind}/${c.id}`,
        now = recs.get(key),
        base = resend ? 0 : c.base;
      if (now && JSON.stringify(now.body) === JSON.stringify(c.body)) return { ok: true, rev: now.rev };
      if (now && now.rev !== base && !(now.body === null && base === 0)) return { ok: false, code: 'conflict', current: now };
      recs.set(key, { kind: c.kind, id: c.id, rev: ++rev, body: c.body, by: 'me', at: rev });
      own.add(rev);
      return { ok: true, rev };
    });
    const records = [...recs.values()].filter(q => q.rev > from && !own.has(q.rev) && (from || q.body));
    const a = structuredClone({
      v: 1,
      results,
      records,
      gyms: [],
      cursor: `${epoch}.${rev}.0`,
      more: false,
      resend,
      notices: 0,
      proposals: 0,
    });
    return { ok: true, status: 200, json: async () => a };
  };
  return Object.assign(f, {
    log: [],
    get: k => recs.get(k)?.body,
    backup: () => (kept = [structuredClone(recs), rev]),
    restore: () => {
      [recs, rev] = structuredClone(kept);
      epoch += 'x';
    },
  });
}
let n = 0;
async function phone() {
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const app = await another(`variants${n++}`);
  await app.store.open();
  app.store.book.put('account', 'me', { me: { id: 'me', name: 'M' }, cursor: null, notices: 0, proposals: 0 });
  app.account.openAccount();
  return app;
}
const workout = id => ({ id, name: 'Legs', start: 1000, end: 2000, items: [item('back-squat', done(100, 8))] });
const add = (p, w) =>
  p.store.update(s => {
    s.mine = [...s.mine, w];
  });
const rename = (p, name, id = 'w') =>
  p.store.update(s => {
    s.mine = s.mine.map(w => (w.id === id ? { ...w, name } : w));
  });
/** A phone whose workout went on after the server's nightly copy. */
async function after() {
  globalThis.fetch = server();
  const a = await phone();
  add(a, workout('w'));
  await a.engine.sync();
  fetch.backup();
  for (const name of ['Two', 'Three', 'Four']) {
    rename(a, name);
    await a.engine.sync();
  }
  assert.equal(fetch.get('workout/w').name, 'Four');
  return a;
}
test('a copy was put back: the newer version on the phone goes to the server again', async () => {
  const a = await after();
  fetch.restore();
  for (let k = 0; k < 3; k++) await a.engine.sync();
  assert.equal(a.store.S.mine[0].name, 'Four');
  assert.equal(fetch.get('workout/w').name, 'Four');
});
test('a copy was put back: an edit made afterwards arrives, without asking for ever', async () => {
  const a = await after();
  fetch.restore();
  await a.engine.sync();
  fetch.log.length = 0;
  rename(a, 'Five');
  await a.engine.sync();
  assert.equal(fetch.get('workout/w').name, 'Five');
  assert.ok(fetch.log.length < 5);
});
test('different settings changed on two phones are both kept', async () => {
  globalThis.fetch = server();
  const a = await phone();
  await a.engine.sync();
  const b = await phone();
  await b.engine.sync();
  await a.engine.sync();
  a.store.update(s => {
    s.settings.path = { ex: 'pull-up', from: 5 };
  });
  b.store.update(s => {
    s.settings.bodyKg = 71;
  });
  await a.engine.sync();
  await b.engine.sync();
  await a.engine.sync();
  assert.equal(a.store.S.settings.bodyKg, 71);
  assert.ok(a.store.S.settings.path, 'the path is gone, and nobody was told');
});
test('a batch stays under the 4 MB of the server, counted in bytes', async () => {
  const a = await phone();
  const changes = Array.from({ length: 40 }, (_, k) => ({
    kind: 'workout',
    id: `w${k}`,
    base: 0,
    body: { t: 'ž'.repeat(100_000) },
  }));
  const got = a.engine.batch({ changes, sent: changes });
  assert.ok(new TextEncoder().encode(JSON.stringify(got.changes)).length <= 4 * 1024 * 1024);
});
