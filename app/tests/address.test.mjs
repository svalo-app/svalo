// The Android app and its server's address, "Which server" in README.md. Two servers stand side by side, and what belongs to one never reaches the other.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { done, item, L, smallStorage } from './app.mjs';

const HOME = 'https://official.example';
const OWN = 'https://own.example';
globalThis.location = { origin: 'https://localhost', hash: '', pathname: '/', search: '' };
globalThis.sessionStorage = smallStorage();
const files = new Map();
/** Answers of the phone itself: what lies beside the servers, and what Android says about the app. */
const outside = { asked: [], files: {}, build: 43, store: false, quiet: [], looks: [] };
globalThis.__phone = { files, outside };
let phones = 0;
let bundle;
/** own: an app that somebody built, with an id of its own. news: what stands in android-news.txt. */
async function code(own = false, news = '') {
  const src = f => JSON.stringify(fileURLToPath(new URL(`../src/${f}`, import.meta.url)).replaceAll('\\', '/'));
  const fake = `
    const { files: f, outside: w } = globalThis.__phone, at = o => o.directory + '/' + o.path;
    export const Directory = { Data: 'data', Cache: 'cache' }, Encoding = { UTF8: 'utf8' };
    export const Filesystem = {
      async writeFile(o) { f.set(at(o), o.data); return { uri: '' }; },
      async readFile(o) { if (!f.has(at(o))) throw new Error('none'); return { data: f.get(at(o)) }; },
      async deleteFile(o) { if (!f.delete(at(o))) throw new Error('none'); },
      async mkdir() {}, async readdir() { return { files: [] }; },
      async rename(o) { f.set(o.toDirectory + '/' + o.to, f.get(o.directory + '/' + o.from)); f.delete(o.directory + '/' + o.from); },
    };
    export const CapacitorHttp = { async get(o) { w.asked.push(o); const a = w.files[o.url]; if (a === 'cut') throw new Error('cut'); return a ? { status: 200, data: a } : { status: 404, data: 'no' }; } };
    export const Share = {}, App = { getInfo: async () => ({ build: String(w.build) }) };
    export const registerPlugin = () => ({ android: async () => ({ version: '16', store: w.store, play: w.play }), set: async () => {}, clear: async () => {}, awake: async () => {}, quiet: async o => { w.quiet.push(o.on); }, busy: async () => {}, look: async o => { w.looks.push(o); } });`;
  const { outputFiles } = await build({
    stdin: {
      contents: Object.entries({
        store: 'shared/store.ts',
        account: 'sync/account.ts',
        address: 'sync/address.ts',
        api: 'sync/api.ts',
        engine: 'sync/engine.ts',
        backup: 'data/backup.ts',
        outbox: 'feedback/outbox.ts',
        told: 'hurts/told.ts',
        edits: 'gym/edits.ts',
        update: 'sync/update.ts',
        version: 'shared/version.ts',
        links: 'sync/links.ts',
        moved: 'sync/moved.ts',
        room: 'together/room.ts',
      })
        .map(([k, f]) => `export * as ${k} from ${src(f)};`)
        .join('\n'),
      resolveDir: '/',
    },
    bundle: true,
    write: false,
    format: 'esm',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    define: { __SHELL__: 'true', __WORKSHOP__: 'false', __HOME__: JSON.stringify(HOME), __NEWS__: JSON.stringify(news) },
    logLevel: 'error',
    plugins: [
      {
        name: 'fake phone',
        setup(b) {
          b.onResolve({ filter: /^@capacitor\// }, () => ({ path: 'phone', namespace: 'fake' }));
          b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ contents: fake }));
        },
      },
    ],
  });
  const text = Buffer.from(outputFiles[0].contents).toString();
  assert.ok(text.includes('"app.svalo"'));
  return Buffer.from(own ? text : text.replaceAll(/APP_ID = "app\.svalo\.custom"/g, 'APP_ID = "app.svalo"')).toString('base64');
}
/** The app on a phone with this storage. The same storage again is the app started again. */
async function app(storage = smallStorage(), own = false, news = '') {
  globalThis.localStorage = storage;
  globalThis.indexedDB = undefined;
  bundle ??= code();
  const a = await import(`data:text/javascript;base64,${await (own || news ? code(own, news) : bundle)}#${phones++}`);
  await a.store.open(a.backup.rescue);
  a.store.update(s => {
    if (!s.gyms.length) s.gyms = [L.oldHome()];
  });
  a.backup.goOn();
  a.account.openAccount();
  return { ...a, storage };
}

const gym = (id, name, more = {}) => ({
  id,
  name,
  rev: 5,
  removed: false,
  address: { street: 'Long street 1', town: 'Brno', country: 'cz' },
  answers: { barbell: 'here' },
  bars: [],
  empty: {},
  ratio: {},
  ...more,
});
/** Every request that left, with the server it went to. down: servers that do not answer now. */
let log;
let down;
let gyms;
/** The account behind a code at each server. */
let people;
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => structuredClone(body) });
beforeEach(() => {
  log = [];
  down = new Set();
  files.clear();
  Object.assign(outside, { asked: [], files: {}, store: false, play: false, quiet: [], looks: [] });
  gyms = { [HOME]: [gym('hall', 'Hall'), gym('g1', 'Shared one')], [OWN]: [gym('hall', 'Hall there', { rev: 2 })] };
  people = { [HOME]: { id: 'eva', name: 'Eva' }, [OWN]: { id: 'eva-own', name: 'Eva' } };
  globalThis.fetch = async (url, o = {}) => {
    const { origin, pathname } = new URL(url);
    const body = o.body ? JSON.parse(o.body) : null;
    log.push({
      at: origin,
      path: pathname,
      body,
      redirect: o.redirect,
      token: o.headers?.authorization ?? '',
      text: `${url} ${o.body ?? ''}`,
    });
    if (down.has(origin)) throw new TypeError('no connection');
    if (pathname === '/api/health') return reply(gyms[origin] ? { ok: true, version: '0.3.0' } : {});
    if (pathname === '/api/pair/finish')
      return reply({ token: `sign-in of ${origin}`, me: { ...people[origin], owner: false, passkeys: [], devices: [] } });
    if (pathname === '/api/signout') return reply({});
    if (pathname === '/api/sync')
      return reply({
        v: 1,
        results: body.changes.map((_, k) => ({ ok: true, rev: k + 1 })),
        records: [],
        gyms: gyms[origin].filter(g => body.gyms.includes(g.id)),
        cursor: `${origin}/1`,
        more: false,
        resend: false,
        notices: 0,
        proposals: 0,
      });
    const edits = /^\/api\/gyms\/(.+)\/edits$/.exec(pathname)?.[1];
    if (edits && body)
      return reply({ results: body.edits.map(() => ({ ok: true })), gym: gyms[origin].find(g => g.id === edits) });
    if (edits) return reply({ edits: [] });
    return reply({ error: { code: 'not_found', message: '' } }, 404);
  };
});
/** What may never happen, whatever a test did. */
function nothingStrayed() {
  for (const r of log) {
    if (r.token) assert.equal(r.token, `Bearer sign-in of ${r.at}`, `${r.path} at ${r.at}`);
    assert.equal(r.redirect, 'error', `${r.path} would follow an answer that leads elsewhere`);
  }
}
const to = at => log.filter(r => r.at === at);
const workout = id => ({ id, name: 'W', start: 1e12, end: 1e12 + 6e5, gym: 'g1', items: [item('back-squat', done(100, 5))] });
const logs = (a, ...ids) =>
  a.store.update(s => {
    s.mine = [...s.mine, ...ids.map(workout)];
  });

test('an address is only an address: encrypted, without a path, a name or anything hidden', async () => {
  const { typedAddress } = (await app()).address;
  for (const [typed, want] of Object.entries({
    'own.example': OWN,
    ' https://own.example/ ': OWN,
    'HTTPS://OWN.example': OWN,
    'own.example:8443': `${OWN}:8443`,
    'own.example:443': OWN,
    'http://localhost:8787': 'http://localhost:8787',
    // Letters that only look the same are shown as what they are.
    'оwn.example': 'https://xn--wn-emc.example',
  }))
    assert.equal(typedAddress(typed), want, typed);
  for (const typed of [
    '',
    ' ',
    'http://own.example',
    'ftp://own.example',
    'own.example/svalo',
    'https://own.example/#join=abc',
    'own.example?x=1',
    'eva@own.example',
    'https://official.example@own.example',
    'https://official.example\\@own.example',
    'own example',
    'own.example\nevil.example',
    'javascript:alert(1)',
    'https:https://own.example',
    '//',
  ])
    assert.equal(typedAddress(typed), null, JSON.stringify(typed));
});

test('a new app is with the official server and asks it nothing by itself', async () => {
  const a = await app();
  assert.equal(a.address.serverNow(), HOME);
  await a.engine.sync();
  assert.deepEqual(log, []);
});

test('the address stays with the sign-in, also after a restart, and signing out leaves the phone there', async () => {
  const a = await app();
  await a.account.pair('AAAA-BBBB', OWN);
  await a.engine.sync();
  await a.store.settle();
  assert.deepEqual([a.account.signedIn().at, a.address.serverNow()], [OWN, OWN]);
  const b = await app(a.storage);
  await b.engine.sync();
  assert.equal(b.links.coachLink('c'), `${OWN}/#coach=c`);
  assert.equal(b.address.hereHost(), OWN);
  await b.account.signOut(false);
  assert.equal(b.address.serverNow(), OWN);
  assert.deepEqual(to(HOME), []);
  assert.ok(to(OWN).some(r => r.path === '/api/sync' && r.token));
  nothingStrayed();
});

test('a sign-in without an address is sent nowhere, and the person signs in again', async () => {
  for (const at of [undefined, 'http://own.example', 'own.example', 7, null, 'https://eva:x@own.example']) {
    const body = { me: people[HOME], token: 'SECRET', cursor: 'c', notices: 0, proposals: 0, at };
    const a = await app(smallStorage({ 'svalo:account/me': JSON.stringify({ kind: 'account', id: 'me', v: 1, body }) }));
    await a.engine.sync();
    await a.account.attempt(a.account.refreshMe);
    assert.ok(a.account.signedIn().out);
  }
  assert.ok(!JSON.stringify(log).includes('SECRET'));
  const owed = { kind: 'account', id: 'owed', v: 1, body: { list: [{ token: 'SECRET' }, { token: 'SECRET', at: 'nowhere' }] } };
  const a = await app(smallStorage({ 'svalo:account/owed': JSON.stringify(owed) }));
  await a.account.finishSignOut();
  assert.ok(!JSON.stringify(log).includes('SECRET'));
  assert.equal(a.store.book.get('account', 'owed'), null);
});

test('somebody who is signed in cannot send a code anywhere else', async () => {
  const a = await app();
  await a.account.pair('AAAA');
  log.length = 0;
  await assert.rejects(a.account.pair('BBBB', OWN));
  a.account.note({ out: true });
  await assert.rejects(a.account.pair('BBBB', OWN), undefined, 'a sign-in that ran out belongs to its server');
  await a.account.signOut(false);
  await assert.rejects(a.account.pair('BBBB', 'http://own.example'));
  await assert.rejects(a.account.pair('BBBB', `${OWN}/x`));
  assert.deepEqual(to(OWN), []);
  nothingStrayed();
});

test('a wrong code at another server changes nothing here', async () => {
  const a = await app();
  const good = globalThis.fetch;
  globalThis.fetch = async (url, o) =>
    url.endsWith('/pair/finish') ? reply({ error: { code: 'forbidden', message: '' } }, 403) : good(url, o);
  await assert.rejects(a.account.pair('AAAA', OWN));
  assert.deepEqual([a.address.serverNow(), a.account.signedIn(), a.store.book.get('account', 'server')], [HOME, null, null]);
});

/** Eva at the official server, with a chosen shared gym, a workout, and things that server never got. */
async function eva() {
  const a = await app();
  await a.account.pair('AAAA');
  a.store.update(s => {
    s.gyms = [...s.gyms, ...gyms[HOME].map(g => ({ ...g, private: false, kept: [], news: [] }))];
    s.gymId = 'g1';
  });
  logs(a, 'w1');
  await a.engine.sync();
  down.add(HOME);
  a.edits.edit('g1', 'part', 'rack', 'here');
  a.edits.edit('hall', 'part', 'rack', 'here');
  a.outbox.write({ kind: 'app', about: 'idea', text: 'Words for the official owner' });
  a.told.askedAbout('coach-1');
  a.store.book.put('account', 'nameless', { by: 'eva', may: true, hide: true });
  await a.account.signOut(false);
  return a;
}

test('another server: the person sees first what the last one never got, and can go back and send it', async () => {
  const a = await eva();
  assert.ok(a.store.S.edits.filter(e => !e.sent).length >= 2, 'control');
  log.length = 0;
  await a.account.pair('CCCC', OWN);
  const asked = a.account.undecided();
  assert.deepEqual(asked, {
    name: 'Eva',
    whose: 'Eva',
    moves: { from: HOME, to: OWN, gyms: 2, changes: a.store.S.edits.filter(e => !e.sent).length, messages: 1 },
  });
  await a.engine.sync();
  assert.deepEqual(
    to(OWN).map(r => r.path),
    ['/api/pair/finish'],
    'nothing is sent before the answer',
  );
  await a.account.undecide();
  assert.equal(to(OWN).at(-1).path, '/api/signout');
  assert.equal(a.address.serverNow(), HOME);
  // Back at the first one everything goes where it belongs.
  down.clear();
  await a.account.pair('DDDD');
  assert.equal(a.account.undecided(), null);
  await a.engine.sync();
  await a.outbox.sendAll().catch(() => {});
  assert.ok(to(HOME).some(r => r.path === '/api/gyms/g1/edits'));
  assert.ok(to(HOME).some(r => r.path === '/api/gyms/hall/edits'));
  assert.ok(to(HOME).some(r => r.text.includes('Words for')));
  nothingStrayed();
});

test('another server: a message written while nobody was signed in stays with the owner it was meant for', async () => {
  const a = await app();
  a.outbox.write({ kind: 'app', about: 'idea', text: 'Words for the official owner' });
  await a.account.pair('CCCC', OWN);
  assert.equal(a.account.undecided()?.moves?.messages, 1, 'said first, also to somebody who was never signed in');
  await a.account.undecide();
  assert.equal(a.outbox.waiting().length, 1, 'Cancel keeps it');
  await a.account.pair('DDDD', OWN);
  a.account.decide('keep');
  await a.engine.sync();
  await a.outbox.sendAll().catch(() => {});
  assert.ok(!to(OWN).some(r => r.text.includes('Words for')));
  const b = await app();
  b.outbox.write({ kind: 'app', about: 'idea', text: 'Words for the official owner' });
  await b.account.pair('EEEE');
  assert.equal(b.account.undecided(), null);
  await b.outbox.sendAll().catch(() => {});
  assert.ok(to(HOME).some(r => r.text.includes('Words for')));
  nothingStrayed();
});

test('another server: training goes along, what was for the last server never does', async () => {
  const a = await eva();
  log.length = 0;
  await a.account.pair('CCCC', OWN);
  a.account.decide('keep');
  await a.engine.sync();
  await a.outbox.sendAll().catch(() => {});
  await a.engine.sync();
  const { S, book } = a.store;
  assert.deepEqual(
    S.mine.map(w => [w.id, w.gym]),
    [['w1', 'g1']],
  );
  const g1 = S.gyms.find(g => g.id === 'g1');
  assert.deepEqual(
    [g1.private, g1.rev, g1.name, g1.place, S.gymId],
    [true, undefined, 'Shared one', 'Long street 1, Brno', 'g1'],
    'the chosen gym is a private one with the same id',
  );
  const hall = S.gyms.find(g => g.id === 'hall');
  assert.deepEqual([hall.private, hall.name], [true, 'Hall'], 'never the one that has the same id on the new server');
  assert.deepEqual(S.edits, []);
  assert.deepEqual(
    ['asked', 'nameless', 'outbox'].map(k => book.get('account', k)),
    [null, null, null],
  );
  const sent = to(OWN);
  const changes = sent.flatMap(r => r.body?.changes ?? []).map(c => `${c.kind}/${c.id}`);
  assert.ok(changes.includes('workout/w1') && changes.includes('gym/g1'), changes.join());
  assert.ok(!sent.some(r => r.path.endsWith('/edits') && r.body), 'a claim about a gym of the other server');
  assert.ok(!sent.some(r => /Words for|coach-1|official/.test(r.text)));
  assert.equal(sent.find(r => r.path === '/api/sync').body.cursor, null, 'it begins from the start there');
  // The first server still has to hear of the sign-out, and only it.
  assert.deepEqual(book.get('account', 'owed').list, [{ token: `sign-in of ${HOME}`, at: HOME }]);
  down.clear();
  await a.account.finishSignOut();
  assert.equal(to(HOME).at(-1).path, '/api/signout');
  assert.equal(book.get('account', 'owed'), null);
  nothingStrayed();
});

test('another server: clearing leaves nothing of the first one', async () => {
  const a = await eva();
  await a.account.pair('CCCC', OWN);
  a.account.decide('clear');
  await a.engine.sync();
  assert.deepEqual([a.store.S.mine, a.store.S.edits], [[], []]);
  assert.ok(!a.store.S.gyms.some(g => g.id === 'g1'));
  assert.ok(!to(OWN).some(r => /"w1"|"g1"|Words for/.test(r.text)));
  nothingStrayed();
});

test('the same id at another server is somebody else', async () => {
  people[OWN] = { ...people[HOME] };
  const a = await app();
  await a.account.pair('AAAA');
  logs(a, 'w1');
  await a.engine.sync();
  await a.account.signOut(false);
  await a.account.pair('BBBB', OWN);
  assert.ok(a.account.undecided(), 'it would go on from the place of the other server');
  a.account.decide('keep');
  assert.equal(a.account.signedIn().cursor, null);
  await a.engine.sync();
  assert.ok(to(OWN).some(r => r.body?.changes?.some(c => c.id === 'w1' && c.base === 0)));
  nothingStrayed();
});

test('without an account only a gym from the last server is a reason to ask', async () => {
  const plain = await app();
  logs(plain, 'w1');
  await plain.account.pair('AAAA', OWN);
  assert.equal(plain.account.undecided(), null, 'their own training goes along, as with any first sign-in');
  const a = await app();
  a.store.update(s => {
    s.gyms = [...s.gyms, { ...gym('g1', 'Shared one'), private: false }];
  });
  await a.account.pair('AAAA', OWN);
  assert.deepEqual(a.account.undecided(), {
    name: 'Eva',
    whose: '',
    moves: { from: HOME, to: OWN, gyms: 1, changes: 0, messages: 0 },
  });
  a.account.decide('keep');
  await a.engine.sync();
  assert.ok(!to(OWN).some(r => r.body?.gyms?.includes('g1') && a.store.S.gymId !== 'g1'));
  nothingStrayed();
});

test('two servers left without a connection both hear of it later', async () => {
  const a = await app();
  await a.account.pair('AAAA');
  down.add(HOME);
  await a.account.signOut(true);
  await a.account.pair('BBBB', OWN);
  down.add(OWN);
  await a.account.signOut(true);
  assert.equal(a.store.book.get('account', 'owed').list.length, 2);
  down.delete(OWN);
  log.length = 0;
  await a.account.finishSignOut();
  assert.deepEqual(
    a.store.book.get('account', 'owed').list,
    [{ token: `sign-in of ${HOME}`, at: HOME }],
    'one that is down holds up nobody',
  );
  down.clear();
  await a.account.finishSignOut();
  assert.equal(a.store.book.get('account', 'owed'), null);
  nothingStrayed();
});

test('a phone that begins again from its own copy knows whose server it was', async () => {
  const a = await app();
  await a.account.pair('AAAA', OWN);
  logs(a, 'w1');
  await a.backup.keepCopy();
  assert.match(files.get('data/svalo-copy.json'), /"server":"https:\/\/own\.example"/);
  assert.ok(!files.get('data/svalo-copy.json').includes('sign-in of'));
  const b = await app(); // the phone cleared the web storage
  assert.equal(b.store.S.mine.length, 1);
  assert.equal(b.address.serverNow(), OWN);
  await b.account.pair('BBBB', OWN);
  assert.equal(b.account.undecided(), null, 'the same person at the same server');
  const c = await app();
  await c.account.pair('CCCC', HOME);
  assert.ok(c.account.undecided()?.moves);
  // A changed copy cannot lead the app to an address that is none.
  files.set('data/svalo-copy.json', files.get('data/svalo-copy.json').replace(OWN, 'http://own.example'));
  assert.equal((await app()).address.serverNow(), HOME);
});

test('a saved file says nothing about the server, and shared gyms in it are asked for anew', async () => {
  const a = await app();
  await a.account.pair('AAAA', OWN);
  a.store.update(s => {
    s.gyms = [...s.gyms, { ...gym('g1', 'Shared one'), private: false }];
  });
  const file = JSON.stringify({ app: 'svalo', v: 1, at: 1, records: a.store.book.backup(true) });
  assert.ok(!file.includes('own.example'));
  const b = await app();
  await b.backup.loadBackup(new Blob([file]));
  assert.deepEqual(
    b.store.S.gyms.filter(g => !g.private).map(g => g.rev),
    [undefined],
  );
});

test('a newer app comes from the official server or else the own one, only with our id, and never from a redirect', async () => {
  const file = (code, more = {}) => ({ id: 'app.svalo', versionName: `0.${code}.0`, versionCode: code, size: 9, ...more });
  const offered = async at => {
    const a = await app();
    if (at) await a.account.pair('AAAA', at);
    outside.asked = [];
    await a.update.askNewest(true);
    return [a.update.newest?.versionCode, a.update.newest && a.update.apk()];
  };
  const json = at => `${at}/svalo-app.json`;
  outside.files = { [json(HOME)]: file(50) };
  assert.deepEqual(await offered(), [50, `${HOME}/svalo-app.apk`]);
  assert.deepEqual(await offered(OWN), [50, `${HOME}/svalo-app.apk`]);
  assert.deepEqual(
    outside.asked.map(o => [o.url, o.disableRedirects, JSON.stringify(o.headers ?? {}).includes('sign-in')]),
    [[json(HOME), true, false]],
  );
  assert.equal(outside.asked[0].headers['user-agent'], 'Svalo', 'else Android names the model of the phone');
  outside.files[json(OWN)] = file(60);
  assert.deepEqual(
    await offered(OWN),
    [50, `${HOME}/svalo-app.apk`],
    'another server never hides a repair behind a higher number',
  );
  outside.files[json(HOME)] = file(43);
  assert.deepEqual(await offered(OWN), [60, `${OWN}/svalo-app.apk`], 'a phone at a server of its own');
  const left = await app();
  await left.account.pair('AAAA', OWN);
  await left.update.askNewest(true);
  assert.equal(left.update.strangeSource(), OWN);
  await left.account.signOut(true);
  await left.account.pair('BBBB', HOME);
  await left.update.askNewest(true);
  assert.equal(left.update.newest, null, 'the offer of a server that was left goes away');
  outside.files[json(HOME)] = file(50);
  assert.deepEqual(await offered(), [50, `${HOME}/svalo-app.apk`], 'a server this phone is not with is never asked');
  outside.files[json(OWN)] = file(43);
  assert.deepEqual(await offered(OWN), [50, `${HOME}/svalo-app.apk`], 'the own server is behind');
  for (const other of ['cut', file(60, { id: 'com.example.other' }), file(60, { id: undefined }), 'a page']) {
    outside.files[json(OWN)] = other;
    assert.deepEqual(await offered(OWN), [50, `${HOME}/svalo-app.apk`]);
  }
  outside.store = true;
  outside.asked = [];
  assert.deepEqual(await offered(OWN), [undefined, null], 'Google Play updates what it has installed');
  assert.deepEqual(outside.asked, []);
});

test('an app that somebody built, with an id of its own, asks the official server for nothing', async () => {
  const a = await app(undefined, true);
  outside.files = Object.fromEntries(
    [HOME, OWN].map(at => [`${at}/svalo-app.json`, { id: 'app.svalo', versionName: '9', versionCode: 99, size: 9 }]),
  );
  await a.update.askNewest(true);
  await a.engine.sync();
  assert.deepEqual([log, outside.asked], [[], []]);
  await a.account.pair('AAAA', OWN);
  await a.update.askNewest(true);
  assert.deepEqual(
    outside.asked.map(o => o.url),
    [`${OWN}/svalo-app.json`],
  );
  assert.equal(a.update.newest, null, 'the official app would not replace it');
  assert.match(log.find(r => r.path === '/api/pair/finish').body.device, /, own build$/);
});
test('an app that somebody built asks for a newer file where its maker said, also before anybody signs in', async () => {
  const NEWS = 'https://maker.example/app';
  outside.files = { [`${NEWS}/svalo-app.json`]: { id: 'app.svalo.custom', versionName: '9', versionCode: 99, size: 9 } };
  const a = await app(undefined, true, NEWS);
  assert.deepEqual(a.update.asksAt(), [NEWS]);
  assert.equal(await a.update.lookNow(), 'new');
  assert.deepEqual([a.update.newest.versionCode, a.update.apk()], [99, `${NEWS}/svalo-app.apk`]);
  assert.equal(a.update.strangeSource(), '', 'chosen when it was built, like ours in the official app');
  await a.account.pair('AAAA', OWN);
  assert.deepEqual(a.update.asksAt(), [NEWS], 'and nowhere else');
  // The official app asks the official server, whatever stands in the file.
  const b = await app(undefined, false, NEWS);
  assert.deepEqual(b.update.asksAt(), [HOME]);
  assert.equal(readFileSync(new URL('../android-news.txt', import.meta.url), 'utf8').trim(), '');
});
test('a look for a newer version says whether anybody answered', async () => {
  outside.files = {};
  const a = await app();
  assert.equal(await a.update.lookNow(), 'silent');
  outside.files[`${HOME}/svalo-app.json`] = { id: 'app.svalo', versionName: '9', versionCode: 43, size: 9 };
  assert.equal(await a.update.lookNow(), 'none');
  outside.files[`${HOME}/svalo-app.json`].versionCode = 44;
  assert.equal(await a.update.lookNow(), 'new');
});
test('switched off, nobody looks for a newer version, neither the page nor Android', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const before = globalThis.document;
  const on = {};
  globalThis.document = { hidden: false, addEventListener: (k, f) => (on[k] = f) };
  const quiet = async () => {
    for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));
  };
  try {
    const a = await app();
    const look = yes =>
      a.store.update(s => {
        s.settings.noLook = !yes;
      });
    look(false);
    a.update.watchForUpdates();
    await quiet();
    on.visibilitychange();
    t.mock.timers.tick(36e5);
    await quiet();
    assert.deepEqual([outside.asked, outside.looks, outside.quiet], [[], [], [true]]);
    look(true);
    on.visibilitychange();
    await quiet();
    assert.deepEqual([outside.asked[0]?.url, outside.looks.length, outside.quiet], [`${HOME}/svalo-app.json`, 1, [true, false]]);
    look(false);
    look(false);
    await quiet();
    assert.deepEqual(outside.quiet, [true, false, true], 'Android is told once for every change');
  } finally {
    globalThis.document = before;
  }
});
test('only WiFi and a cable count as free for large files, and a phone that does not say is asked first', async () => {
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const a = await app();
  try {
    for (const [connection, free] of [
      [{ type: 'wifi' }, true],
      [{ type: 'ethernet' }, true],
      [{ type: 'cellular' }, false],
      [{}, false],
      [undefined, false],
    ]) {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { connection } });
      outside.looks = [];
      await a.update.lookNow();
      assert.deepEqual(outside.looks, [{ tapped: false, now: true, free }], JSON.stringify(connection));
    }
  } finally {
    Object.defineProperty(globalThis, 'navigator', nav);
  }
});

test('only what answers as a Svalo is one', async () => {
  const { answers } = (await app()).api;
  assert.deepEqual(await Promise.all([HOME, OWN, 'https://else.example'].map(answers)), [true, true, false]);
  down.add(OWN);
  assert.equal(await answers(OWN), false);
});

test('one place names the official server, and the id is the same everywhere', () => {
  const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const id = /APP_ID: string = '([\w.]+)'/.exec(read('src/config.ts'))[1];
  assert.notEqual(id, 'app.svalo', 'that one is the official app');
  assert.equal(JSON.parse(read('capacitor.config.json')).appId, id);
  assert.ok(read('android/app/build.gradle').includes(`applicationId "${id}"`));
  assert.match(read('android-host.txt').trim(), /^https:\/\/[\w.-]+$/);
  for (const f of [
    'android/app/build.gradle',
    'android/app/src/main/AndroidManifest.xml',
    'android/app/src/main/res/values/strings.xml',
    'capacitor.config.json',
    'src/config.ts',
  ])
    assert.doesNotMatch(read(f), /(?<!'ahoj@)svalo\.app(?!\w)/, f);
});

test('the build for Google Play says so in one line of its manifest, and an app that says nothing is taken for one', async () => {
  const words = async play => {
    outside.play = play;
    const a = await app();
    await a.version.learnAndroid();
    return a.version.onlyWords();
  };
  assert.deepEqual([await words(false), await words(true), await words(undefined)], [false, true, true]);
  const read = f => readFileSync(new URL(`../android/app/${f}`, import.meta.url), 'utf8');
  assert.match(
    read('src/main/AndroidManifest.xml'),
    /<meta-data android:name="app\.svalo\.play" android:value="\$\{forPlay\}" \/>/,
  );
  assert.match(read('build.gradle'), /forPlay: project\.hasProperty\('play'\) \? 'true' : 'false'/);
});

test('nothing in the app leads to paying or giving money: Google Play wants its own way for that', () => {
  const src = new URL('../src/', import.meta.url);
  const files = readdirSync(src, { recursive: true }).filter(f => /\.(tsx?|json)$/.test(f));
  assert.ok(files.length > 200);
  // One file may, and only the website draws it: the Android app is what Google Play gets.
  const PAYING = 'sync/Paying.tsx';
  assert.match(
    readFileSync(new URL('sync/Plan.tsx', src), 'utf8'),
    /words = SHELL \|\| openedByApp\(\)[\s\S]*__PAYING__ && !!pay && !words && \(?\s*<Paying /,
  );
  assert.match(readFileSync(new URL('../tools/build.mjs', import.meta.url), 'utf8'), /__PAYING__: String\(!shell\)/);
  assert.equal(files.filter(f => readFileSync(new URL(f.replaceAll('\\', '/'), src), 'utf8').includes('<Paying')).length, 1);
  for (const f of files.filter(f => f.replaceAll('\\', '/') !== PAYING))
    assert.doesNotMatch(
      readFileSync(new URL(f.replaceAll('\\', '/'), src), 'utf8'),
      /ko-?fi\b|paypal|patreon|stripe\.com|gopay\.c|buymeacoffee|liberapay|github\.com\/sponsors|\bdonat(e|ions?)\b/i,
      f,
    );
});

/** Eva at her own server, with a workout there and a shared gym chosen. */
async function atHome() {
  const a = await app();
  await a.account.pair('AAAA', OWN);
  gyms[OWN].push(gym('g1', 'Shared one'));
  a.store.update(s => {
    s.gyms = [...s.gyms, { ...gym('g1', 'Shared one'), private: false, kept: [], news: [] }];
    s.gymId = 'g1';
  });
  logs(a, 'w1', 'w2');
  await a.engine.sync();
  log.length = 0;
  return a;
}
const ids = r => (r.body?.changes ?? []).map(c => c.id);

test('moving to the official server: everything goes there once more, and the old sign-in ends only at the end', async () => {
  const a = await atHome();
  assert.equal(a.account.canMove(), true);
  await a.account.move('CCCC');
  a.account.moveOn();
  assert.deepEqual([a.address.serverNow(), a.account.movedFrom(), a.account.canMove()], [HOME, OWN, false]);
  await a.engine.sync();
  assert.ok(['w1', 'w2'].every(id => to(HOME).some(r => ids(r).includes(id))));
  assert.deepEqual(a.store.book.left, { waiting: 0, refused: 0 });
  assert.equal(a.store.S.gyms.find(g => g.id === 'g1').private, true, 'a shared gym is a private one now');
  assert.deepEqual(to(OWN), [], 'the old server hears nothing by itself');
  // The phone is switched off before the last question.
  await a.store.settle();
  const b = await app(a.storage);
  assert.equal(b.account.movedFrom(), OWN);
  await b.account.endMove();
  assert.deepEqual(
    to(OWN).map(r => r.path),
    ['/api/signout'],
    'signed out, and nothing is deleted',
  );
  assert.deepEqual([b.account.movedFrom(), b.store.book.get('account', 'owed'), b.store.S.mine.length], [null, null, 2]);
  nothingStrayed();
});
test('the old copy is locked only where the server can do it, with the old sign-in, and only when somebody asks', async () => {
  const a = await atHome();
  await a.account.move('CCCC');
  a.account.moveOn();
  await a.engine.sync();
  assert.deepEqual(await a.moved.oldPlace(), { can: false, locked: false, since: false }, 'a server from before');
  const plain = globalThis.fetch;
  const was = {
    me: { id: 'eva-own', name: 'Eva', owner: false, passkeys: [], devices: [], moved: null },
    records: [],
    count: { workout: 1 },
    all: [],
    deleted: [],
  };
  let version = '0.3.5';
  globalThis.fetch = async (url, o = {}) => {
    const { origin, pathname } = new URL(url);
    const answer = await plain(url, o);
    if (origin === HOME && pathname === '/api/records/count') return reply({ workout: 1 });
    if (origin === HOME && pathname === '/api/records/deleted') return reply({ deleted: was.deleted, more: false });
    if (origin !== OWN) return answer;
    if (pathname === '/api/health') return reply({ version });
    if (pathname === '/api/me' || pathname === '/api/me/moved') return reply(was.me);
    if (pathname === '/api/records/count') return reply(was.count);
    if (pathname === '/api/sync') {
      const { cursor } = JSON.parse(o.body);
      return reply({ ...(await answer.json()), records: cursor ? was.records : was.all });
    }
    return answer;
  };
  log.length = 0;
  assert.deepEqual(await a.moved.oldPlace(), { can: true, locked: false, since: false });
  const asked = to(OWN).find(r => r.path === '/api/sync').body;
  assert.deepEqual(
    [asked.cursor, asked.changes, asked.gyms],
    [`${OWN}/1`, [], []],
    'only what came after the move, and nothing is sent',
  );
  assert.ok(!to(OWN).some(r => /moved|signout/.test(r.path)), 'asking changes nothing');
  // More there than at the new server: only what this phone never had counts, not what was deleted since.
  was.count = { workout: 2 };
  was.all = [{ kind: 'workout', id: 'tablet', rev: 3, body: { id: 'tablet' }, by: 'me', at: 1 }];
  assert.equal((await a.moved.oldPlace()).since, true, 'a workout that never got here');
  was.deleted = [{ kind: 'workout', id: 'tablet', rev: 9, body: null, by: 'me', at: 2 }];
  assert.equal((await a.moved.oldPlace()).since, false, 'deleted after the move');
  was.records = [{ kind: 'note', id: 'dip', rev: 9, body: { text: 'x' }, by: 'me', at: 1 }];
  assert.equal((await a.moved.oldPlace()).since, true, 'another device wrote there after the move');
  await a.moved.lockOld();
  assert.deepEqual(
    [to(OWN).at(-1).path, to(OWN).at(-1).body],
    ['/api/me/moved', { to: HOME }],
    'locked, and no word of deleting',
  );
  // Its owner looks after it, and another phone may have been first.
  for (const [me, is] of [
    [{ owner: true }, { can: false, locked: false }],
    [{ moved: { id: 'm', to: HOME, device: 'Android', at: 1, due: null } }, { can: false, locked: true }],
  ]) {
    const { me: before } = was;
    was.me = { ...before, ...me };
    assert.deepEqual(await a.moved.oldPlace(), { ...is, since: false });
    was.me = before;
  }
  version = '0.3.4'; // there the address stays in the news after a move was taken back
  assert.equal((await a.moved.oldPlace()).can, false);
  await a.account.endMove();
  assert.equal(to(OWN).at(-1).path, '/api/signout');
  assert.equal(a.store.book.get('account', 'owed'), null);
  await assert.rejects(a.moved.lockOld());
  nothingStrayed();
});
test('nothing goes to the official server before the name there was seen', async () => {
  const a = await atHome();
  people[HOME] = { id: 'petr', name: 'Petr' }; // whose browser it was
  await a.account.move('CCCC');
  await a.engine.sync();
  assert.equal(a.account.arrivingAs(), 'Petr');
  assert.deepEqual([a.address.serverNow(), a.account.me().id, a.account.movedFrom()], [OWN, 'eva-own', null]);
  assert.deepEqual(
    to(HOME).map(r => r.path),
    ['/api/pair/finish'],
  );
  await a.account.stayHere();
  assert.deepEqual(
    to(HOME).map(r => [r.path, r.token]),
    [
      ['/api/pair/finish', ''],
      ['/api/signout', `Bearer sign-in of ${HOME}`],
    ],
  );
  a.account.moveOn(); // a tap that came too late
  assert.deepEqual([a.address.serverNow(), a.account.arrivingAs(), a.store.book.left.waiting], [OWN, undefined, 0]);
  // Without a connection the new sign-in ends later, and signing out ends it too.
  await a.account.move('CCCC');
  down.add(HOME);
  await a.account.signOut(false);
  assert.equal(a.account.arrivingAs(), undefined);
  down.clear();
  await a.account.finishSignOut();
  assert.equal(to(HOME).at(-1).path, '/api/signout');
  assert.equal(a.store.book.get('account', 'owed'), null);
  nothingStrayed();
});
test('moving with a wrong code or without a connection changes nothing', async () => {
  const a = await atHome();
  const good = globalThis.fetch;
  globalThis.fetch = async (url, o) =>
    url.endsWith('/pair/finish') ? reply({ error: { code: 'forbidden', message: '' } }, 403) : good(url, o);
  await assert.rejects(a.account.move('AAAA'));
  globalThis.fetch = good;
  down.add(HOME);
  await assert.rejects(a.account.move('AAAA'));
  assert.deepEqual([a.address.serverNow(), a.account.movedFrom(), a.account.me().id], [OWN, null, 'eva-own']);
  assert.deepEqual(a.store.book.left, { waiting: 0, refused: 0 });
  nothingStrayed();
});
test('the old server is told as soon as it answers, and leaving the new one ends both sign-ins', async () => {
  const a = await atHome();
  down.add(OWN);
  await a.account.move('CCCC');
  a.account.moveOn();
  await a.engine.sync();
  await a.account.signOut(false);
  assert.equal(a.account.movedFrom(), null);
  assert.ok(!to(OWN).some(r => r.path !== '/api/signout'));
  down.clear();
  log.length = 0;
  await a.account.finishSignOut();
  assert.deepEqual(
    log.map(r => [r.at, r.path]),
    [[OWN, '/api/signout']],
  );
  nothingStrayed();
});
test('only the official app moves, only from another server and only somebody who is signed in', async () => {
  const a = await app();
  assert.equal(a.account.canMove(), false);
  await a.account.pair('AAAA');
  assert.equal(a.account.canMove(), false, 'there already');
  await assert.rejects(a.account.move('BBBB'));
  const b = await atHome();
  b.account.note({ out: true });
  assert.equal(b.account.canMove(), false);
  const c = await app(smallStorage(), true);
  await c.account.pair('AAAA', OWN);
  assert.equal(c.account.canMove(), false, 'an app somebody built knows no official server');
  nothingStrayed();
});
test('the app says where its source is', () => {
  const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const source = /export const SOURCE: string = '([^']*)'/.exec(read('src/config.ts'))[1];
  assert.match(source, /^https:\/\/\S+$/, 'the licence asks for it');
});
