// The Android app and its server's address, "Which server" in README.md. Two servers stand side by side, and what belongs to one never reaches the other.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { done, item, smallStorage } from './app.mjs';

const HOME = 'https://official.example';
const OWN = 'https://own.example';
globalThis.location = { origin: 'https://localhost', hash: '', pathname: '/', search: '' };
globalThis.sessionStorage = smallStorage();
const files = new Map();
/** Answers of the phone itself: what lies beside the servers, and what Android says about the app. */
const outside = { asked: [], files: {}, build: 43, store: false };
globalThis.__phone = { files, outside };
let phones = 0;
let bundle;
/** own: an app that somebody built, with an id of its own. */
async function code(own = false) {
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
    export const registerPlugin = () => ({ android: async () => ({ version: '16', store: w.store }), set: async () => {}, clear: async () => {}, awake: async () => {} });`;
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
        links: 'sync/links.ts',
        chaos: 'data/state.ts',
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
    define: { __SHELL__: 'true', __WORKSHOP__: 'false', __HOME__: JSON.stringify(HOME) },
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
  return Buffer.from(own ? text.replaceAll(/APP_ID = "app\.svalo"/g, 'APP_ID = "app.svalo.example"') : text).toString('base64');
}
/** The app on a phone with this storage. The same storage again is the app started again. */
async function app(storage = smallStorage(), own = false) {
  globalThis.localStorage = storage;
  globalThis.indexedDB = undefined;
  bundle ??= code();
  const a = await import(`data:text/javascript;base64,${await (own ? code(true) : bundle)}#${phones++}`);
  await a.store.open(a.backup.rescue);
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
  Object.assign(outside, { asked: [], files: {}, store: false });
  gyms = { [HOME]: [gym('hall', 'First gym'), gym('g1', 'Shared one')], [OWN]: [gym('hall', 'First gym there', { rev: 2 })] };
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
    if (pathname === '/api/health') return reply(gyms[origin] ? { ok: true, version: '1.1.21' } : {});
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

const HOSTILE = f => {
  const good = globalThis.fetch;
  globalThis.fetch = async (u, o) => (await f(new URL(u), o)) ?? good(u, o);
};
test('A wrong server: answers without a token, without a person, with odd ids', async () => {
  for (const ans of [
    { me: { id: 'eva', name: 'Eva', passkeys: [], devices: [] } },
    {},
    null,
    { token: 'x' },
    { token: 'x', me: { id: '__proto__', name: 'P' } },
    { token: { a: 1 }, me: { id: 'eva', name: 'x'.repeat(1e5) } },
  ]) {
    const a = await app();
    await a.account.pair('AAAA');
    logs(a, 'w1');
    await a.engine.sync();
    await a.account.signOut(false);
    log.length = 0;
    HOSTILE(u => (u.origin === OWN && u.pathname === '/api/pair/finish' ? reply(ans) : null));
    let threw = '';
    await a.account.pair('BBBB', OWN).catch(e => {
      threw = e.constructor.name;
    });
    const asked = !!a.account.undecided();
    console.log(
      JSON.stringify(ans)?.slice(0, 60),
      '| threw',
      threw,
      '| asked',
      asked,
      '| at',
      a.address.serverNow(),
      '| home heard',
      to(HOME).length,
    );
    assert.equal(a.address.serverNow(), HOME);
    assert.equal(a.store.S.mine.length, 1);
    if (asked) {
      await a.account.undecide();
      assert.ok(to(HOME).every(r => !r.token));
    }
    assert.ok(!log.some(r => r.at === OWN && /official/.test(r.token)));
  }
});
test('B an answer of the first server that comes after the move is not taken', async () => {
  const a = await app();
  await a.account.pair('AAAA');
  logs(a, 'w1');
  let free;
  const held = new Promise(f => {
    free = f;
  });
  HOSTILE(async u => {
    if (u.origin === HOME && u.pathname === '/api/sync') {
      await held;
      return reply({
        v: 1,
        results: [],
        records: [{ kind: 'workout', id: 'late', rev: 3, body: workout('late') }],
        gyms: [],
        cursor: 'home-late',
        more: false,
        resend: false,
        notices: 7,
        proposals: 0,
      });
    }
  });
  const s = a.engine.sync();
  await new Promise(f => setTimeout(f, 20));
  await a.account.signOut(false);
  await a.account.pair('BBBB', OWN);
  if (a.account.undecided()) a.account.decide('keep');
  free();
  await s;
  await new Promise(f => setTimeout(f, 50));
  await a.engine.sync();
  assert.ok(!a.store.S.mine.some(w => w.id === 'late'));
  assert.notEqual(a.account.signedIn().cursor, 'home-late');
  assert.equal(a.account.signedIn().at, OWN);
  nothingStrayed();
});
test('C a file somebody was given never changes server, sign-in or settings of this phone', async () => {
  const a = await app();
  const recs = [
    { kind: 'account', id: 'me', v: 1, body: { me: { id: 'x', name: 'X' }, token: 'T', at: OWN } },
    { kind: 'account', id: 'server', v: 1, body: { at: OWN } },
    { kind: 'account', id: 'owed', v: 1, body: { list: [{ token: 'T', at: OWN }] } },
    { kind: 'device', id: 'device', v: 1, body: { cloud: 'yes', gymId: 'zz' } },
    { kind: 'workout', id: 'w9', v: 1, body: workout('w9') },
  ];
  const n = a.store.restore(recs);
  await a.store.settle();
  const b = await app(a.storage);
  for (const p of [a, b]) {
    assert.equal(p.address.serverNow(), HOME);
    assert.equal(p.account.signedIn(), null);
    assert.notEqual(p.store.S.settings.cloud, 'yes');
  }
  console.log('taken', n, Object.keys(a.backup));
  await b.account.finishSignOut();
  assert.deepEqual(log, []);
});
test('D updates: a server of somebody else', async () => {
  const a = await app();
  await a.account.pair('AAAA', OWN);
  outside.files[`${OWN}/svalo-app.json`] = { id: 'app.svalo', versionName: '9.9.9', versionCode: 999, size: 5 };
  outside.files[`${HOME}/svalo-app.json`] = { id: 'app.svalo', versionName: '1.2.17', versionCode: 44, size: 5 };
  await a.update.askNewest(true);
  console.log(
    'offered',
    a.update.newest?.versionName,
    a.update.apk(),
    'asked',
    outside.asked.map(o => o.url),
  );
  await a.account.signOut(true);
  await a.update.askNewest(true);
  console.log('after leaving', a.update.newest?.versionName, a.update.apk(), a.address.serverNow());
});
test('E an own build asks the official server nothing', async () => {
  const a = await app(smallStorage(), true);
  await a.update.askNewest(true);
  await a.account.pair('AAAA', OWN);
  await a.update.askNewest(true);
  assert.ok(!outside.asked.some(o => o.url.startsWith(HOME)));
  console.log(outside.asked.map(o => [o.url, JSON.stringify(o.headers), o.disableRedirects]));
});
test('F killed at every write of a move: never a sign-in at the wrong server', async () => {
  for (let stop = 0; stop < 40; stop++) {
    down.clear();
    const a = await app();
    await a.account.pair('AAAA');
    logs(a, 'w1');
    await a.engine.sync();
    await a.account.signOut(false);
    await a.account.pair('BBBB', OWN);
    let n = 0;
    const st = a.storage,
      real = st.setItem.bind(st),
      rem = st.removeItem.bind(st);
    let dead = false;
    st.setItem = (k, v) => {
      if (n++ >= stop) dead = true;
      if (!dead) real(k, v);
    };
    st.removeItem = k => {
      if (n++ >= stop) dead = true;
      if (!dead) rem(k);
    };
    a.account.decide('keep');
    st.setItem = real;
    st.removeItem = rem;
    log.length = 0;
    const b = await app(st);
    await b.engine.sync();
    const s = b.account.signedIn();
    if (s?.token) assert.equal(s.token, `sign-in of ${b.address.serverNow()}`);
    nothingStrayed();
    assert.equal(b.store.S.mine.length, 1, `lost at ${stop}`);
    if (!dead) {
      console.log('writes in a move', n);
      break;
    }
  }
});
test('G message written while signed out', async () => {
  const a = await app();
  await a.account.pair('AAAA');
  await a.account.signOut(false);
  a.outbox.write({ kind: 'app', about: 'idea', text: 'after leaving' });
  await a.account.pair('BBBB', OWN);
  console.log('undecided', JSON.stringify(a.account.undecided()));
  if (a.account.undecided()) a.account.decide('keep');
  await a.engine.sync();
  await a.outbox.sendAll().catch(() => {});
  console.log(
    'own server gets it',
    to(OWN).some(r => /after leaving/.test(r.text)),
  );
});
