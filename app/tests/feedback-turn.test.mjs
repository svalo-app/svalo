// Messages to the owner when somebody else signs in, and ids from strangers. Goes into app/tests.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { smallStorage } from './app.mjs';
import { scratch } from './scratch.mjs';

const src = f => JSON.stringify(fileURLToPath(new URL(`../src/${f}`, import.meta.url)).replaceAll('\\', '/'));
const out = join(scratch(), 'feedback.mjs');
await build({
  stdin: {
    contents: `export * as store from ${src('shared/store.ts')}; export * as account from ${src('sync/account.ts')};
export * as outbox from ${src('feedback/outbox.ts')}; export * as names from ${src('i18n/names.ts')}; export * as friends from ${src('sync/friends.tsx')};`,
    resolveDir: '/',
  },
  bundle: true,
  format: 'esm',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  define: { __SHELL__: 'false' },
  outfile: out,
  logLevel: 'error',
});
let n = 0;
/** On the website: the sign-in is a cookie, so whoever signed in last is who every request speaks for. */
async function site() {
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const app = await import(`${pathToFileURL(out)}?${n++}`);
  await app.store.open();
  const me = id => ({ id, name: id, owner: false, passkeys: [], devices: [] });
  app.store.book.put('account', 'me', { me: me('eva'), cursor: null, notices: 0, proposals: 0 });
  app.account.openAccount();
  return { app, me };
}
const answer = v => ({ ok: true, status: 200, json: async () => structuredClone(v) });

test("messages that wait are not sent as the next person's", async () => {
  const { app, me } = await site();
  let cookie = 'eva';
  const got = [];
  let release;
  globalThis.fetch = async (url, o) => {
    if (url.includes('/feedback/')) {
      got.push({ cookie, text: JSON.parse(o.body).text });
      if (got.length === 1) await new Promise(ok => (release = ok));
    } else if (url.endsWith('/pair/finish')) {
      cookie = 'petr';
      return answer({ me: me('petr') });
    }
    return answer({});
  };
  app.outbox.write({ kind: 'app', text: 'one' });
  app.outbox.write({ kind: 'app', text: 'two, about my back' });
  const sending = app.outbox.sendAll().catch(() => {});
  await new Promise(ok => setTimeout(ok));
  await app.account.pair('CODE');
  release();
  await sending;
  assert.deepEqual(
    got.filter(g => g.cookie === 'petr'),
    [],
    "Eva's message went out as Petr's",
  );
});
test('a clock change never switches sharing with friends on again', async () => {
  const { app } = await site();
  let sharing = true;
  let release;
  globalThis.fetch = async (_, o) => {
    if (o.method === 'GET') {
      const seen = sharing;
      await new Promise(ok => (release = ok));
      return answer({ available: true, sharing: seen, friends: [] });
    }
    sharing = JSON.parse(o.body).sharing ?? sharing;
    return answer({ available: true, sharing, friends: [] });
  };
  const asking = app.friends.refreshFriends();
  await new Promise(ok => setTimeout(ok));
  sharing = false; // switched off here or on another device, while the answer was on its way
  release();
  await asking;
  assert.equal(sharing, false, 'the days are shown again');
});
test('an exercise id from somebody else opens in the list of the owner', async () => {
  const { app } = await site();
  for (const id of [
    'constructor',
    '__proto__',
    'dip~',
    'dip~grip',
    'dip~grip:',
    '~',
    ':',
    '~:',
    'x~a:b~a:c',
    'toString~constructor:constructor',
  ])
    assert.equal(typeof app.names.nameOf(id), 'string', id);
});
test('somebody else signing in is asked when only an unsent message is left here', async () => {
  const { app, me } = await site();
  globalThis.fetch = async url => answer(url.endsWith('/pair/finish') ? { me: me('petr') } : {});
  app.store.book.put('account', 'last', { id: 'eva', name: 'eva' });
  app.store.book.put('account', 'me', null);
  app.account.openAccount();
  assert.equal(app.account.signedIn(), null);
  app.outbox.write({ kind: 'app', text: 'my shoulder' });
  await app.account.pair('CODE');
  assert.equal(app.account.undecided()?.whose ?? app.account.undecided(), 'eva');
  assert.equal(app.account.signedIn(), null, 'petr is not in before the answer');
  app.account.decide('clear');
  assert.equal(app.outbox.waiting().length, 0);
});
test('a report names the version of Android only when Android said it', async () => {
  const { outbox } = (await site()).app;
  const { systemOf } = outbox;
  const chrome =
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
  assert.equal(systemOf(chrome), 'Android, Chrome 143');
  assert.equal(systemOf(chrome, '16'), 'Android 16, Chrome 143');
  assert.equal(systemOf('Mozilla/5.0 (Android 10; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0'), 'Android, Firefox 146');
  const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  assert.equal(systemOf(`${ios} Version/26.1 Mobile/15E148 Safari/604.1`), 'iPhone, Safari 26.1');
  assert.equal(systemOf(`${ios} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`), 'iPhone, Chrome 143');
  assert.equal(
    systemOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'),
    'Windows, Chrome 143',
  );
  assert.equal(systemOf(''), '');
});
const seen = { steps: [[3, 'finish.short']], facts: { screen: 'workout' }, picture: 'AAAA' };
test('what the screen showed does not wait on the device for somebody who is gone, their words do', async () => {
  const { app, me } = await site();
  globalThis.fetch = async url => answer(url.endsWith('/pair/finish') ? { me: me('petr') } : {});
  app.outbox.write({ kind: 'app', text: 'it froze', seen });
  assert.deepEqual(app.outbox.waiting()[0].message.seen, seen);
  await app.account.pair('CODE');
  const left = app.store.book.get('account', 'outbox').list;
  assert.deepEqual(
    left.map(w => [w.by, w.message]),
    [['eva', { kind: 'app', text: 'it froze' }]],
  );
});
test('a report never lies in a saved copy', async () => {
  const { app } = await site();
  app.outbox.write({ kind: 'app', text: 'it froze', seen });
  assert.doesNotMatch(JSON.stringify(app.store.book.backup()), /froze|AAAA/);
});
test('a server that does not take the picture still gets the words', async () => {
  const { app } = await site();
  const got = [];
  globalThis.fetch = async (_, o) => {
    const m = JSON.parse(o.body);
    got.push(m);
    return m.seen ? { ok: false, status: 400, json: async () => ({ error: { code: 'invalid', message: '' } }) } : answer({});
  };
  app.outbox.write({ kind: 'app', text: 'it froze', seen });
  await app.outbox.sendAll();
  assert.deepEqual(got, [
    { kind: 'app', text: 'it froze', seen },
    { kind: 'app', text: 'it froze' },
  ]);
  assert.equal(app.outbox.waiting().length, 0);
});
test('a message the server refuses does not hold up the ones after it', async () => {
  const { app } = await site();
  globalThis.fetch = async (_, o) =>
    JSON.parse(o.body).text === '\u2060'
      ? { ok: false, status: 400, json: async () => ({ error: { code: 'invalid', message: '' } }) }
      : answer({});
  for (const text of ['\u2060', 'the bar is 15 kg']) app.outbox.write({ kind: 'app', text });
  await assert.rejects(app.outbox.sendAll(), { code: 'invalid' }, 'it is said that something stayed');
  assert.deepEqual(
    app.outbox.waiting().map(w => w.message.text),
    ['\u2060'],
  );
});
const refuses = { ok: false, status: 400, json: async () => ({ error: { code: 'invalid', message: '' } }) };
test('a name stays out only where the server said that it can, and the choice is kept for the next message', async () => {
  const { app } = await site();
  const got = [];
  let may;
  globalThis.fetch = async (_, o) => {
    if (o.method === 'GET') return answer({ feedback: [], ...(may === undefined ? {} : { mayBeNameless: may }) });
    got.push(JSON.parse(o.body));
    return answer({});
  };
  const { outbox } = app;
  for (may of [undefined, false, 'true', 1]) {
    await outbox.askSent();
    outbox.hideName(true);
    assert.equal(outbox.hidesName(), false, `after ${may} the screen says that the name is seen`);
  }
  outbox.write({ kind: 'app', text: 'one' });
  may = true;
  await outbox.askSent();
  assert.equal(outbox.hidesName(), true);
  outbox.write({ kind: 'app', text: 'two' });
  outbox.write({ kind: 'app', text: 'three' });
  outbox.hideName(false);
  outbox.write({ kind: 'app', text: 'four' });
  await outbox.sendAll();
  assert.deepEqual(got, [
    { kind: 'app', text: 'one' },
    { kind: 'app', text: 'two', nameless: true },
    { kind: 'app', text: 'three', nameless: true },
    { kind: 'app', text: 'four' },
  ]);
});
test('a server that cannot keep the name out never gets the message with it', async () => {
  const { app } = await site();
  const got = [];
  globalThis.fetch = async (_, o) => {
    if (o.method === 'GET') return answer({ feedback: [], mayBeNameless: true });
    got.push(JSON.parse(o.body));
    return got.at(-1).nameless ? refuses : answer({});
  };
  await app.outbox.askSent();
  app.outbox.hideName(true);
  app.outbox.write({ kind: 'app', text: 'my coach is loud', seen });
  await assert.rejects(app.outbox.sendAll(), { code: 'invalid' });
  assert.ok(got.length > 0 && got.every(m => m.nameless === true));
  assert.equal(app.outbox.waiting().length, 1, 'it waits here');
});
test("the choice is one person's, and is not in a saved copy", async () => {
  const { app, me } = await site();
  globalThis.fetch = async url =>
    answer(url.endsWith('/pair/finish') ? { me: me('petr') } : { feedback: [], mayBeNameless: true });
  await app.outbox.askSent();
  app.outbox.hideName(true);
  assert.doesNotMatch(JSON.stringify(app.store.book.backup()), /nameless/);
  await app.account.pair('CODE');
  app.account.decide('keep');
  assert.equal(app.account.me().id, 'petr');
  assert.equal(app.outbox.hidesName(), false);
  app.store.resetAll();
  assert.equal(app.store.book.get('account', 'nameless'), null);
});
