// Signing in through the browser, on the pages of the Android app: what a hostile link can do, and what survives when Android closes the app.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { smallStorage } from './app.mjs';

const HOME = 'https://official.example';
const OWN = 'https://own.example';
const LINK = 'https://back.example/app';
globalThis.location = { origin: 'https://localhost', hash: '', pathname: '/', search: '' };
globalThis.sessionStorage = smallStorage();
const src = f => JSON.stringify(fileURLToPath(new URL(`../src/${f}`, import.meta.url)).replaceAll('\\', '/'));
const made = link =>
  build({
    stdin: {
      contents: Object.entries({
        store: 'shared/store.ts',
        account: 'sync/account.ts',
        api: 'sync/api.ts',
        browser: 'sync/browser.ts',
        nav: 'shared/nav.ts',
        backup: 'data/backup.ts',
      })
        .map(([k, f]) => `export * as ${k} from ${src(f)};`)
        .join('\n'),
      resolveDir: '/',
    },
    bundle: true,
    write: false,
    format: 'esm',
    define: { __SHELL__: 'true', __WORKSHOP__: 'false', __HOME__: JSON.stringify(HOME), __LINK__: JSON.stringify(link) },
    logLevel: 'error',
    plugins: [
      {
        name: 'fake phone',
        setup(b) {
          b.onResolve({ filter: /^@capacitor\// }, () => ({ path: 'phone', namespace: 'fake' }));
          b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({
            contents: `export const Directory = {}, Encoding = {}, Share = {}, CapacitorHttp = {}, App = {};
              const no = async () => { throw new Error('none'); };
              export const Filesystem = { writeFile: async () => ({ uri: '' }), readFile: no, deleteFile: no, mkdir: async () => {}, readdir: async () => ({ files: [] }), rename: async () => {} };
              export const registerPlugin = () => ({ set: async () => {}, clear: async () => {}, awake: async () => {} });`,
          }));
        },
      },
    ],
  }).then(r => Buffer.from(r.outputFiles[0].contents).toString('base64'));
const bundles = {};
let phones = 0;
/** The same storage again is the app started again. */
async function app(storage = smallStorage(), link = LINK) {
  globalThis.localStorage = storage;
  globalThis.indexedDB = undefined;
  bundles[link] ??= made(link);
  const a = await import(`data:text/javascript;base64,${await bundles[link]}#${phones++}`);
  await a.store.open(a.backup.rescue);
  a.backup.goOn();
  a.account.openAccount();
  return { ...a, storage };
}
let log;
let opened;
/** What each server says to "/api/…", or how it fails. */
let say;
const EVA = { id: 'eva', name: 'Eva', owner: false, passkeys: [{ id: 'p' }], devices: [] };
const hash = async s => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).toString('base64url');
beforeEach(() => {
  log = [];
  opened = [];
  /** As the server does it: the code is worth something only with the secret of its round. */
  say = {
    '/ways': () => ({ app: true }),
    '/app/finish': async b =>
      b.code === `code-of-${(await hash(b.secret)).slice(0, 20)}` ? { token: 'T1', me: EVA } : { error: { code: 'forbidden' } },
  };
  globalThis.window = { open: url => opened.push(url) };
  globalThis.fetch = async (url, o = {}) => {
    const u = new URL(url);
    const body = o.body ? JSON.parse(o.body) : null;
    log.push({ at: u.origin, path: u.pathname, body, token: o.headers?.authorization });
    const a = await say[u.pathname.replace('/api', '')]?.(body);
    if (a === 'cut') throw new TypeError('no connection');
    if (!a) return { ok: false, status: 404, json: async () => ({ error: { code: 'not_found' } }) };
    return { ok: !a.error, status: a.error ? 403 : 200, json: async () => structuredClone(a) };
  };
});
const finishes = () => log.filter(l => l.path === '/api/app/finish');
/** The link that the right website would give. */
const right = address => `${LINK}#code=code-of-${/#app=([\w-]+)/.exec(address)[1].slice(0, 20)}`;
/** What became of an address, as main.tsx asks it. */
const back = async (a, url) => {
  let after;
  const ours = a.browser.comesIn(url, p => {
    after = p.then(
      came => came,
      e => e.code,
    );
  });
  return ours ? await after : 'not ours';
};

test('the browser gets the hash and never the secret, and the way back signs in', async () => {
  const a = await app();
  assert.equal(await a.browser.openBrowser(HOME, { next: 'intervals' }), true);
  const { secret } = a.browser.round();
  assert.equal(secret.length, 43);
  assert.deepEqual(opened, [`${HOME}/#app=${await hash(secret)}`]);
  assert.ok(!JSON.stringify(log).includes(secret), 'the secret left the phone too early');
  assert.deepEqual(await back(a, right(opened[0])), { as: undefined, next: 'intervals' });
  assert.equal(a.account.me().name, 'Eva');
  assert.equal(a.browser.round(), null);
  assert.ok(!JSON.stringify([...Array(a.storage.length)].map((_, k) => a.storage.getItem(a.storage.key(k)))).includes(secret));
  assert.deepEqual(
    finishes().map(l => [l.at, l.token, l.body.token, l.body.as]),
    [[HOME, undefined, true, undefined]],
  );
});

test('Android closes the app meanwhile, and the round goes on', async () => {
  const a = await app();
  await a.browser.openBrowser(OWN);
  await a.store.settle();
  const b = await app(a.storage);
  assert.ok(b.browser.round());
  assert.deepEqual(await back(b, right(opened[0])), { as: undefined, next: undefined });
  assert.equal(finishes()[0].at, OWN, 'the code goes only to the server the round began with');
  assert.equal(b.account.signedIn().at, OWN);
});

test('links nobody asked for: nothing leaves the phone', async () => {
  const a = await app();
  assert.equal(await back(a, `${LINK}#code=${'x'.repeat(43)}`), null);
  for (const url of [
    `${LINK}/#code=${'x'.repeat(43)}`,
    `${LINK}x#code=${'x'.repeat(43)}`,
    `http://back.example/app#code=${'x'.repeat(43)}`,
    `https://a:b@back.example/app#code=${'x'.repeat(43)}`,
    `https://back.example.evil.example/app#code=${'x'.repeat(43)}`,
    `${HOME}/app#code=${'x'.repeat(43)}`,
    `svalo://back.example/app#code=${'x'.repeat(43)}`,
    'nonsense',
  ])
    assert.equal(await back(a, url), 'not ours', url);
  await a.browser.openBrowser(HOME);
  for (const url of [LINK, `${LINK}?code=${'x'.repeat(43)}`, `${LINK}#code=short`, `${LINK}#code=${'x'.repeat(30)}&at=${OWN}`])
    assert.equal(await back(a, url), null, url);
  assert.deepEqual(finishes(), []);
});

test("somebody else's code signs nobody in and does not end the round", async () => {
  const a = await app();
  await a.browser.openBrowser(HOME);
  assert.equal(await back(a, `${LINK}#code=code-of-${'z'.repeat(20)}`), 'back');
  assert.equal(a.account.me(), undefined);
  assert.ok(await back(a, right(opened[0])));
  assert.equal(a.account.me().name, 'Eva');
  // Used, and signed in: the same link again is quiet.
  log = [];
  assert.equal(await back(a, right(opened[0])), null);
  assert.deepEqual(log, []);
});

test('a round lives for fifteen minutes, and a new one ends the last', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const a = await app();
  await a.browser.openBrowser(HOME);
  await a.browser.openBrowser(HOME);
  assert.equal(await back(a, right(opened[0])), 'back', 'the first secret is gone');
  t.mock.timers.tick(15 * 6e4 + 1);
  assert.equal(a.browser.round(), null);
  log = [];
  assert.equal(await back(a, right(opened[1])), null);
  assert.deepEqual(log, []);
});

test('an answer that got lost is asked for again with the same code', async t => {
  const a = await app();
  await a.browser.openBrowser(HOME);
  const answer = say['/app/finish'];
  let tries = 0;
  say['/app/finish'] = b => (tries++ < 2 ? 'cut' : answer(b));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const done = back(a, right(opened[0]));
  for (let k = 0; k < 20; k++) {
    await new Promise(setImmediate);
    t.mock.timers.tick(5000);
  }
  assert.ok(await done);
  assert.equal(tries, 3);
  assert.equal(a.account.me().name, 'Eva');
});

test('a server without it, an older one, and an app without the address ask for the code', async () => {
  const a = await app();
  assert.equal(a.browser.byBrowser(HOME), true, 'expected of the official one before it answers');
  assert.equal(a.browser.byBrowser(OWN), false);
  say['/ways'] = () => ({ password: true, app: false });
  assert.equal(await a.browser.openBrowser(HOME), false);
  assert.equal(a.browser.byBrowser(HOME), false);
  delete say['/ways'];
  assert.equal(await a.browser.openBrowser(OWN), false);
  say['/ways'] = () => 'cut';
  await assert.rejects(a.browser.openBrowser(HOME), { code: 'offline' });
  assert.deepEqual([opened, a.browser.round()], [[], null]);
  const b = await app(smallStorage(), '');
  say['/ways'] = () => ({ app: true });
  assert.deepEqual([b.browser.byBrowser(HOME), await b.browser.openBrowser(HOME)], [false, false]);
  assert.equal(await back(b, `${LINK}#code=${'x'.repeat(43)}`), 'not ours');
});

/** The sheet before the browser is up. */
const asked = async a => {
  while (a.nav.routes.at(-1).at !== 'toBrowser') await new Promise(setImmediate);
};
const signedIn = async () => {
  const a = await app();
  await a.browser.openBrowser(HOME);
  await back(a, right(opened.pop()));
  log = [];
  return a;
};
test('a confirmation keeps the sign-in, and what was asked for goes on by itself', async () => {
  const a = await signedIn();
  let sure = false;
  say['/pair'] = () => (sure ? { code: 'AAAA-BBBB', expires: 1 } : { error: { code: 'confirm' } });
  say['/app/finish'] = b => {
    sure = b.as === 'eva';
    return { me: EVA };
  };
  const code = a.account.pairCode();
  await asked(a);
  assert.deepEqual(opened, [], 'nobody is sent to the browser without a word');
  a.browser.leaveNow(true);
  while (!opened.length) await new Promise(setImmediate);
  assert.match(opened[0], /&as=eva$/);
  assert.equal(await back(a, right(opened[0])), null, 'what was asked for speaks for itself');
  assert.equal((await code).code, 'AAAA-BBBB');
  assert.equal(finishes()[0].token, 'Bearer T1');
  assert.equal(a.account.signedIn().token, 'T1');
});
test('whoever does not want to go to the browser stays, and nothing was begun', async () => {
  const a = await signedIn();
  say['/pair'] = () => ({ error: { code: 'confirm' } });
  const code = a.account.pairCode().catch(e => e.code);
  await asked(a);
  a.browser.leaveNow(false);
  assert.equal(await code, 'cancelled');
  assert.deepEqual([opened, a.browser.round()], [[], null]);
});
test('Android closes the app while somebody confirms: it knows where they were', async () => {
  const a = await signedIn();
  say['/coach/invites'] = () => ({ error: { code: 'confirm' } });
  say['/app/finish'] = () => ({ me: EVA });
  a.nav.go({ at: 'coach' });
  void a.account.confirmed(() => a.api.call('POST', '/coach/invites', { history: false })).catch(() => {});
  await asked(a);
  a.browser.leaveNow(true);
  while (!opened.length) await new Promise(setImmediate);
  await a.store.settle();
  const b = await app(a.storage);
  assert.deepEqual(await back(b, right(opened[0])), { as: 'eva', next: 'coach' });
});
test('a confirmation by somebody else does nothing', async () => {
  const a = await signedIn();
  say['/pair'] = () => ({ error: { code: 'confirm' } });
  say['/app/finish'] = () => ({ error: { code: 'other_person' } });
  const code = a.account.pairCode().catch(e => e.code);
  await asked(a);
  assert.deepEqual(opened, [], 'nobody is sent to the browser without a word');
  a.browser.leaveNow(true);
  while (!opened.length) await new Promise(setImmediate);
  await back(a, right(opened[0]));
  assert.equal(await code, 'other_person');
  assert.equal(a.account.me().id, 'eva');
  assert.equal(log.filter(l => l.path === '/api/pair').length, 1);
});
test('signing out ends a round that waits', async () => {
  const a = await signedIn();
  say['/pair'] = () => ({ error: { code: 'confirm' } });
  say['/signout'] = () => ({});
  void a.account.pairCode().catch(() => {});
  await asked(a);
  assert.deepEqual(opened, [], 'nobody is sent to the browser without a word');
  a.browser.leaveNow(true);
  while (!opened.length) await new Promise(setImmediate);
  await a.account.signOut(false);
  assert.equal(a.browser.round(), null);
  assert.equal(await back(a, right(opened[0])), null);
  assert.deepEqual(finishes(), []);
});

test('the address stands in one file, and the manifest opens exactly it', () => {
  const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.match(read('android-link.txt').trim(), /^(https:\/\/[\w.-]+\/app)?$/);
  const filters = read('android/app/src/main/AndroidManifest.xml').match(/<intent-filter[\s\S]*?<\/intent-filter>/g);
  const ours = filters.filter(f => f.includes('linkHost'));
  assert.equal(ours.length, 1);
  assert.match(ours[0], /autoVerify="true"/);
  assert.equal(ours[0].match(/<data/g).length, 1);
  assert.match(ours[0], /<data android:scheme="https" android:host="\$\{linkHost\}" android:path="\/app" \/>/);
});
