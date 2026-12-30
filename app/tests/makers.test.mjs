// Who gets feedback outside the official app and server, what leaves the phone then, and what a built app says about its source.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { stampOf } from '../tools/stamp.mjs';
import { smallStorage } from './app.mjs';
import { scratch } from './scratch.mjs';

const MAKERS = 'https://makers.example';
const OWN = 'https://own.example';
const src = f => JSON.stringify(fileURLToPath(new URL(`../src/${f}`, import.meta.url)).replaceAll('\\', '/'));
const dir = scratch();
/** The website of a server. own: somebody built it, with an id of its own. */
async function bundle(name, own, makers = MAKERS) {
  const { outputFiles } = await build({
    stdin: {
      contents: `export * as store from ${src('shared/store.ts')}; export * as account from ${src('sync/account.ts')};
export * as outbox from ${src('feedback/outbox.ts')}; export * as makers from ${src('feedback/makers.ts')}; export * as version from ${src('shared/version.ts')};`,
      resolveDir: '/',
    },
    bundle: true,
    write: false,
    format: 'esm',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    define: {
      __SHELL__: 'false',
      __HOME__: JSON.stringify(MAKERS),
      __MAKERS__: JSON.stringify(makers),
      __STAMP__: own ? '"custom a1b2c3d4e5 changed"' : '""',
    },
    logLevel: 'error',
  });
  const text = outputFiles[0].text;
  const file = join(dir, `${name}.mjs`);
  writeFileSync(file, own ? text : text.replaceAll(/APP_ID = "app\.svalo\.custom"/g, 'APP_ID = "app.svalo"'));
  return pathToFileURL(file).href;
}
const official = await bundle('official', false);
const custom = await bundle('custom', true);
const nobody = await bundle('nobody', true, '');
let n = 0;
/** Every request: where to, what with. `fails`: what happens to those to the makers. */
let asked = [];
let fails = null;
let onAsk = () => {};
const answer = (status, v) => ({ ok: status < 400, status, json: async () => structuredClone(v) });
beforeEach(() => {
  asked = [];
  fails = null;
  onAsk = () => {};
  globalThis.document = Object.assign(new EventTarget(), { scripts: [] });
  globalThis.fetch = async (url, o) => {
    asked.push({ url: String(url), method: o.method, body: o.body && JSON.parse(o.body), o });
    onAsk();
    if (String(url).startsWith(MAKERS) && fails === 'offline') throw new TypeError('Failed to fetch');
    if (String(url).startsWith(MAKERS) && fails) return answer(422, { error: { code: fails, message: '' } });
    return answer(200, {});
  };
});
/** at: the page's address. who: signed in there. */
async function site(code, at, who = null, storage = smallStorage()) {
  globalThis.location = { origin: at, protocol: new URL(at).protocol, hash: '', pathname: '/', search: '' };
  globalThis.localStorage = storage;
  globalThis.indexedDB = undefined;
  const app = await import(`${code}?${n++}`);
  await app.store.open();
  if (who) {
    app.store.book.put('account', 'me', {
      me: { id: who, name: who, owner: false, passkeys: [], devices: [] },
      cursor: null,
      notices: 0,
      proposals: 0,
    });
    app.account.openAccount();
  }
  return { ...app, storage };
}
const MESSAGE = {
  kind: 'app',
  about: 'broken',
  text: 'The list jumps',
  app: { version: '0.3.0', platform: 'web' },
  seen: { picture: '/9j/', facts: { theme: 'dark' }, steps: [[1, 'home']] },
};
const to = () => asked.map(a => `${a.method} ${a.url.replace(/[0-9a-f-]{36}$/, '*')}`);

test('who gets it, and who may choose', async () => {
  const cases = [
    // build, address, signed in, may choose, who gets it
    [official, MAKERS, 'eva', false, ['owner']],
    [official, MAKERS, null, false, ['makers']],
    [custom, MAKERS, 'eva', false, ['owner']],
    [custom, MAKERS, null, false, ['makers']],
    [official, OWN, 'eva', true, ['makers']],
    [official, OWN, null, true, ['makers']],
    [custom, OWN, 'eva', true, ['makers']],
    [custom, OWN, null, true, ['makers']],
    [nobody, OWN, 'eva', false, ['owner']],
    // Trials on this computer never reach anybody else
    [official, 'http://localhost:8080', null, false, ['owner']],
    [custom, 'http://localhost:8080', 'eva', false, ['owner']],
    [custom, 'http://localhost:8080', null, false, ['owner']],
  ];
  for (const [code, at, who, may, gets] of cases) {
    const { makers } = await site(code, at, who);
    const which = JSON.stringify([code.split('/').at(-1), at, who]);
    assert.equal(makers.mayChoose(), may, which);
    assert.deepEqual(makers.receivers(), gets, which);
    makers.choose('both');
    assert.deepEqual(makers.receivers(), may ? ['makers', 'owner'] : gets, `${which}, both`);
    makers.choose('owner');
    assert.deepEqual(makers.receivers(), may ? ['owner'] : gets, `${which}, owner`);
  }
  assert.deepEqual(asked, [], 'looking at the choice asks nobody');
});
test('the official app at the official server does what it always did', async () => {
  const { outbox, store } = await site(official, MAKERS, 'eva');
  outbox.write(MESSAGE);
  await outbox.sendAll();
  assert.deepEqual(to(), [`PUT /api/feedback/*`]);
  assert.deepEqual(asked[0].body, MESSAGE);
  assert.equal(store.book.get('account', 'reports'), null);
});
test('the makers get the words and what was added, without a name or the server', async () => {
  const { outbox, makers } = await site(custom, OWN, 'eva');
  outbox.hideName(true);
  const id = outbox.write(MESSAGE);
  assert.ok(outbox.stillHere(id));
  await outbox.sendAll();
  assert.ok(!outbox.stillHere(id));
  assert.deepEqual(to(), [`PUT ${MAKERS}/api/reports/*`]);
  const { body, o, url } = asked[0];
  assert.deepEqual(body, MESSAGE);
  assert.deepEqual(
    [o.credentials, o.referrerPolicy, o.redirect, Object.keys(o.headers)],
    ['omit', 'no-referrer', 'error', ['content-type']],
  );
  assert.ok(!JSON.stringify(asked).includes('own.example') && !JSON.stringify(asked).includes('eva'));
  assert.ok(!url.includes(id), 'the owner of the server knows that id, and could take the report back');
  assert.deepEqual(
    makers.reports().map(r => [r.sent, r.message.text, r.message.seen]),
    [[true, 'The list jumps', undefined]],
  );
  await outbox.sendAll();
  assert.equal(asked.length, 1, 'once');
});
test('the official app sends without an account, and says what became of it', async () => {
  const { outbox, makers } = await site(official, MAKERS);
  fails = 'offline';
  const id = outbox.write(MESSAGE);
  assert.deepEqual(outbox.waiting(), [], 'nothing waits for a sign-in');
  assert.equal(await outbox.sendQuietly(), 'offline');
  assert.equal(outbox.howItWent(id, 'offline'), 'kept_offline');
  assert.equal(outbox.howItWent(id, 'too_many'), 'kept');
  fails = null;
  await outbox.sendAll();
  assert.equal(outbox.howItWent(id), 'thanks');
  assert.deepEqual(to().at(-1), `PUT ${MAKERS}/api/reports/*`);
  assert.equal(makers.reports().length, 1);
});
test('sent without an account, it can be taken back after signing in', async () => {
  const storage = smallStorage();
  const before = await site(official, MAKERS, null, storage);
  before.outbox.write(MESSAGE);
  await before.outbox.sendAll();
  const [{ id }] = before.makers.reports();
  const { makers } = await site(official, MAKERS, 'eva', storage);
  assert.deepEqual(
    makers.reports().map(r => [r.id, r.sent]),
    [[id, true]],
  );
  await makers.takeBack(id);
  assert.deepEqual([asked.at(-1).method, asked.at(-1).url], ['DELETE', `${MAKERS}/api/reports/${id}`]);
  assert.deepEqual(makers.reports(), []);
});
test('signed out by the server, a message goes without the account', async () => {
  const { outbox, account, store } = await site(official, MAKERS, 'eva');
  store.book.put('account', 'me', { ...store.book.get('account', 'me'), out: true });
  account.openAccount();
  assert.equal(account.signedIn().out, true);
  outbox.write(MESSAGE);
  await outbox.sendAll();
  assert.deepEqual(to(), [`PUT ${MAKERS}/api/reports/*`]);
  assert.ok(!JSON.stringify(asked[0].body).includes('eva'));
});
test('one from before that waits for a sign-in stays until the person sends it without one', async () => {
  const { outbox, makers, store } = await site(official, MAKERS);
  const old = { id: crypto.randomUUID(), at: 1, by: null, message: { ...MESSAGE, nameless: true } };
  store.book.put('account', 'outbox', { list: [old] });
  await outbox.sendQuietly();
  assert.deepEqual([asked.length, outbox.howItWent(old.id)], [0, 'kept_owner']);
  assert.ok(makers.goesWithout());
  outbox.sendWithout(old.id);
  await outbox.sendAll();
  assert.deepEqual(to(), [`PUT ${MAKERS}/api/reports/*`]);
  const { picture: _, ...seen } = MESSAGE.seen;
  assert.deepEqual(asked[0].body, { ...MESSAGE, seen }, 'no picture, and no word about a name');
  assert.deepEqual([outbox.waiting(), outbox.howItWent(old.id)], [[], 'thanks']);
  // On somebody else's server it was written to other people.
  const own = await site(official, OWN);
  own.makers.choose('owner');
  const id = own.outbox.write(MESSAGE);
  await own.outbox.sendAll();
  assert.deepEqual([own.makers.goesWithout(), own.outbox.howItWent(id)], [false, 'kept_sign_in']);
});
test('a server that takes no pictures gets the report without it', async () => {
  const { outbox, makers } = await site(custom, OWN);
  fails = 'invalid';
  const id = outbox.write(MESSAGE);
  await assert.rejects(outbox.sendAll(), { code: 'invalid' });
  assert.deepEqual(
    asked.map(a => a.body.seen),
    [MESSAGE.seen, { facts: { theme: 'dark' }, steps: [[1, 'home']] }],
  );
  assert.ok(outbox.stillHere(id), 'refused without it too: it waits');
  fails = null;
  // The pretended server says nothing of a picture, as one that had no room
  assert.equal(await outbox.sendAll(), false);
  assert.deepEqual(makers.reports()[0].sent, true);
  outbox.write({ ...MESSAGE, seen: { steps: [[1, 'home']] } });
  assert.equal(await outbox.sendAll(), true, 'none was sent, so none is missed');
});
test('both: one who cannot be reached does not hold up the other', async () => {
  const { outbox, makers } = await site(custom, OWN, 'eva');
  makers.choose('both');
  fails = 'offline';
  const id = outbox.write(MESSAGE);
  await assert.rejects(outbox.sendAll(), { code: 'offline' });
  assert.deepEqual(to(), [`PUT ${MAKERS}/api/reports/*`, 'PUT /api/feedback/*']);
  assert.equal(asked[1].body.seen.picture, '/9j/', 'the owner of the server gets the picture');
  assert.deepEqual([outbox.waiting().length, outbox.stillHere(id)], [0, true]);
  fails = null;
  await outbox.sendAll();
  assert.deepEqual([asked.length, outbox.stillHere(id)], [3, false], 'only what was missing');
});
test('without an account it goes at once, and the part for the owner waits', async () => {
  const { outbox, makers } = await site(custom, OWN);
  makers.choose('both');
  const id = outbox.write(MESSAGE);
  await outbox.sendAll();
  assert.deepEqual(to(), [`PUT ${MAKERS}/api/reports/*`]);
  assert.equal(outbox.howItWent(id), 'kept_owner');
});
test('a server that is full is left alone for hours, and a tap asks it again', async () => {
  const { outbox } = await site(custom, OWN, 'eva');
  const real = Date.now;
  try {
    fails = 'too_many';
    outbox.write(MESSAGE);
    await assert.rejects(outbox.sendAll(), { code: 'too_many' });
    for (let k = 0; k < 50; k++) await outbox.sendQuietly();
    assert.equal(asked.length, 1);
    await outbox.sendAll().catch(() => {});
    assert.equal(asked.length, 2);
    Date.now = () => real() + 7 * 3_600_000;
    fails = null;
    await outbox.sendQuietly();
    assert.equal(asked.length, 3);
    await outbox.sendQuietly();
    assert.equal(asked.length, 3, 'nothing is left');
  } finally {
    Date.now = real;
  }
});
test('nothing is asked of the makers as long as nobody sent anything', async () => {
  const { outbox } = await site(custom, OWN, 'eva');
  for (let k = 0; k < 5; k++) await outbox.sendQuietly();
  assert.deepEqual(asked, []);
});
test('taken back: gone at once, and there as soon as it can be', async () => {
  const { outbox, makers, storage } = await site(custom, OWN, 'eva');
  outbox.write(MESSAGE);
  await outbox.sendAll();
  const [{ id }] = makers.reports();
  fails = 'offline';
  const taking = makers.takeBack(id);
  assert.deepEqual(makers.reports(), []);
  await taking;
  assert.ok(
    ![...Array(storage.length).keys()].some(k => storage.getItem(storage.key(k)).includes('jumps')),
    'the words are gone from the phone',
  );
  fails = null;
  await outbox.sendAll();
  assert.deepEqual(asked.at(-1).url, `${MAKERS}/api/reports/${id}`);
  assert.equal(asked.at(-1).method, 'DELETE');
  const before = asked.length;
  await outbox.sendAll();
  assert.equal(asked.length, before);
});
test('taking it back never overtakes the report', async () => {
  const { outbox, makers } = await site(custom, OWN, 'eva');
  outbox.write(MESSAGE);
  let taking;
  onAsk = () => {
    onAsk = () => {};
    taking = makers.takeBack(makers.reports()[0].id);
  };
  await outbox.sendAll();
  await taking;
  assert.deepEqual(
    asked.map(a => a.method),
    ['PUT', 'DELETE'],
  );
});
test('the next person on this phone does not see it, and what the screen showed does not wait', async () => {
  const { outbox, makers, account, store } = await site(custom, OWN, 'eva');
  fails = 'offline';
  outbox.write(MESSAGE);
  await outbox.sendAll().catch(() => {});
  const done = globalThis.fetch;
  globalThis.fetch = async (url, o) =>
    String(url).endsWith('/pair/finish')
      ? answer(200, { me: { id: 'petr', name: 'petr', owner: false, passkeys: [], devices: [] } })
      : done(url, o);
  await account.pair('CODE');
  account.decide('clear');
  assert.deepEqual(makers.reports(), []);
  const [r] = store.book.get('account', 'reports').list;
  assert.deepEqual([r.message.text, r.message.seen], ['The list jumps', undefined]);
});
test('a website that may talk only to its own server says so', async () => {
  const { outbox } = await site(custom, OWN, 'eva');
  fails = 'offline';
  onAsk = () => queueMicrotask(() => document.dispatchEvent(new Event('securitypolicyviolation')));
  outbox.write(MESSAGE);
  await assert.rejects(outbox.sendAll(), { code: 'blocked' });
});
test('only so many old ones stay in the list, and one that waits never goes', async () => {
  const { outbox, makers } = await site(custom, OWN, 'eva');
  fails = 'offline';
  const waits = outbox.write({ ...MESSAGE, text: 'waits' });
  await outbox.sendAll().catch(() => {});
  fails = null;
  await outbox.sendAll();
  for (let k = 0; k < 25; k++) {
    outbox.write({ ...MESSAGE, text: `n${k}` });
    await outbox.sendAll();
  }
  assert.ok(!outbox.stillHere(waits));
  assert.deepEqual([makers.reports().length, makers.reports()[0].message.text], [20, 'n24']);
});

// ---- what a built app says about its source

test('the version names the source only in an app that somebody built, and fits the server', async () => {
  assert.equal((await site(official, MAKERS)).version.versionNow(), 'test ()');
  const v = (await site(custom, OWN)).version.versionNow();
  assert.equal(v, 'test (custom a1b2c3d4e5 changed)');
  // The longest that a build can say. The server takes 60.
  assert.ok('10.20.30-40 (12345, 9512dc7800, custom a1b2c3d4e5 changed)'.length <= 60);
});
test('clean, changed, from a ZIP, or unknown', () => {
  const run = (at, ...w) =>
    execFileSync(
      'git',
      [
        '-C',
        at,
        '-c',
        'user.name=x',
        '-c',
        'user.email=x@example.com',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'init.defaultBranch=main',
        ...w,
      ],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    ).trim();
  const own = join(dir, 'stamp');
  const app = join(own, 'app');
  for (const d of [app, join(own, 'body-viewer'), join(own, 'texts')]) mkdirSync(d, { recursive: true });
  const put = (f, text) => writeFileSync(join(own, f), text);
  put('app/commit.txt', readFileSync(new URL('../commit.txt', import.meta.url)));
  put('app/a.ts', 'a');
  put('app/.gitignore', 'dist/\n');
  put('body-viewer/b.js', 'b');
  put('texts/c.md', 'c');
  const commit = () => {
    run(own, 'add', '-A');
    run(own, 'commit', '-qm', 'x');
    return run(own, 'rev-parse', 'HEAD').slice(0, 10);
  };
  run(own, 'init', '-q');
  assert.equal(stampOf(app), 'no commit', 'a folder of somebody else’s repository');
  const first = commit();
  assert.equal(stampOf(app), first);
  put('texts/c.md', 'other words');
  mkdirSync(join(app, 'dist'));
  put('app/dist/x.js', 'made by the build');
  assert.equal(stampOf(app), first, 'texts and built files make no other app');
  for (const f of ['app/a.ts', 'body-viewer/b.js', 'app/new.ts']) {
    put(f, 'other');
    assert.equal(stampOf(app), `${first} changed`, f);
    if (f === 'app/new.ts') break;
    run(own, 'checkout', '-q', '--', f);
  }
  const second = commit();
  assert.equal(stampOf(app), second, 'nobody here knows which commits are published');
  // With the published repository at hand, a commit on top of it is a change
  run(own, 'remote', 'add', 'upstream', 'https://github.com/svalo-app/svalo.git');
  run(own, 'update-ref', 'refs/remotes/upstream/main', 'HEAD~1');
  assert.equal(stampOf(app), `${first} changed`);
  run(own, 'update-ref', 'refs/remotes/upstream/main', 'HEAD');
  assert.equal(stampOf(app), second);
  // GitHub packs a ZIP like this, and .gitattributes has the commit written into it
  put('app/commit.txt', `${'0123456789'.repeat(4)}\n`);
  assert.equal(stampOf(app), '0123456789 zip');
});
test('git writes the commit into a ZIP', () => {
  assert.match(readFileSync(new URL('../.gitattributes', import.meta.url), 'utf8'), /^commit\.txt export-subst$/m);
  assert.equal(readFileSync(new URL('../commit.txt', import.meta.url), 'utf8').trim(), '$Format:%H$');
});
test('reports go to the official server unless a maker names another', () => {
  assert.equal(readFileSync(new URL('../feedback-host.txt', import.meta.url), 'utf8').trim(), 'https://my.svalo.app');
});
test('a report that is refused does not hold up the next one, and each keeps its own state', async () => {
  const { outbox, makers } = await site(custom, OWN, 'eva');
  fails = 'offline';
  const seen = { facts: { theme: 'dark' } };
  outbox.write({ ...MESSAGE, seen, text: 'first' });
  outbox.write({ ...MESSAGE, seen, text: 'second' });
  await outbox.sendAll().catch(() => {});
  let k = 0;
  onAsk = () => {
    fails = k++ ? null : 'invalid';
  };
  await assert.rejects(outbox.sendAll(), { code: 'invalid' });
  assert.deepEqual(
    makers.reports().map(r => [r.message.text, !!r.sent, !!r.message.seen]),
    [
      ['second', true, false],
      ['first', false, true],
    ],
  );
});
test('taken back without a connection still goes out when many newer ones went in between', async () => {
  const { outbox, makers, store } = await site(custom, OWN, 'eva');
  outbox.write(MESSAGE);
  await outbox.sendAll();
  const [{ id }] = makers.reports();
  fails = 'offline';
  await makers.takeBack(id);
  fails = null;
  // The oldest goes first, so what was taken back is not among those that the list drops.
  for (let k = 0; k < 25; k++) outbox.write({ ...MESSAGE, text: `n${k}` });
  await outbox.sendAll();
  assert.equal(asked.filter(a => a.method === 'DELETE' && a.url.endsWith(id)).length > 1, true);
  for (const r of makers.reports()) await makers.takeBack(r.id);
  assert.equal(store.book.get('account', 'reports'), null, 'nothing is kept for nothing');
});
