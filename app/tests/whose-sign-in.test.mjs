// The browser's cookie can belong to somebody else than the app shows, and a sign-out can be refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { done, item, smallStorage } from './app.mjs';
import { phone } from './server.mjs';

globalThis.sessionStorage = smallStorage();
globalThis.location = { origin: 'https://gym.example', hash: '', pathname: '/', search: '' };
const workout = id => ({ id, name: 'W', start: 1e12, end: 1e12 + 6e5, items: [item('back-squat', done(100, 5))] });
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => structuredClone(body) });

test("the app notices when the browser's sign-in has become somebody else's", async () => {
  const a = await phone([{ kind: 'workout', id: 'anna-1', v: 1, body: workout('anna-1'), rev: 1, unsent: false }], 'e.1.0');
  a.store.update(s => {
    s.mine = [...s.mine, workout('anna-2')];
  });
  const sent = [];
  // The consent page signed Boris in: this server answers as his account does, unless the request says whose it is
  globalThis.fetch = async (url, o) => {
    if (JSON.stringify([o.headers, o.body ?? '']).includes('"me"'))
      return reply({ error: { code: 'signed_out', message: '' } }, 401);
    if (url === '/api/me') return reply({ id: 'boris', name: 'Boris', owner: false, passkeys: [], devices: [] });
    if (url !== '/api/sync') return reply({ error: { code: 'not_found', message: '' } }, 404);
    const { changes } = JSON.parse(o.body);
    sent.push(...changes.map(c => c.id));
    const boris = { kind: 'workout', id: 'boris-2', rev: 2, body: workout('boris-2'), by: 'me', at: 1 };
    const results = changes.map((_, k) => ({ ok: true, rev: 3 + k }));
    return reply({
      v: 1,
      results,
      records: [boris],
      gyms: [],
      cursor: 'e.9.0',
      more: false,
      resend: false,
      notices: 0,
      proposals: 0,
    });
  };
  await a.engine.sync();
  await a.account.attempt(a.account.refreshMe); // opening the account screen
  const seen = {
    sent: sent.filter(i => i.startsWith('anna')),
    here: a.store.S.mine.map(w => w.id),
    me: a.account.me().name,
    asked: a.account.undecided(),
  };
  assert.deepEqual(seen.sent, [], "Anna's workout went to Boris");
  assert.ok(!seen.here.includes('boris-2'), "Boris's workout is among Anna's");
  assert.notEqual(seen.me, 'Boris', 'the app became Boris without asking about what is here');
});

test('a sign-out that the server refused for now is not taken as done', async () => {
  const a = await phone();
  let busy = true;
  let ended = 0;
  globalThis.fetch = async url => {
    if (url !== '/api/signout') return reply({ error: { code: 'not_found', message: '' } }, 404);
    if (busy) return reply({ error: { code: 'too_many', message: '' } }, 429);
    ended++;
    return reply({});
  };
  await a.account.signOut(false);
  busy = false;
  await a.account.finishSignOut();
  assert.equal(ended, 1, 'the sign-in stays valid on the server, and nobody is told');
});
