// What must not happen to the person's data, whoever signs in, whatever a file or the server says.
// Each test is one weak spot that a review found once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { build } from 'esbuild';
import { another, done, item, L, olderPhone, smallStorage } from './app.mjs';
import { stored } from './stored.mjs';

const workout = (id, more = {}) => ({
  id,
  name: 'Legs',
  start: 1000,
  end: 2000,
  items: [item('back-squat', done(100, 8))],
  ...more,
});
const empty = { v: 1, results: [], records: [], gyms: [], cursor: '1', more: false, notices: 0, proposals: 0 };
/** A server that notes what it is asked. answers: by path, a value or a function of the request. */
function server(answers = {}) {
  const log = [];
  const f = async (url, o) => {
    const body = o.body ? JSON.parse(o.body) : undefined;
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    log.push({ path, body, token: o.headers.authorization });
    if (f.down) throw new TypeError('no connection');
    const a =
      answers[path] ??
      (path === '/api/sync' ? { ...empty, results: body.changes.map((_, k) => ({ ok: true, rev: k + 1 })) } : {});
    const v = await (typeof a === 'function' ? a(body) : a);
    return { ok: true, status: 200, json: async () => structuredClone(v) };
  };
  globalThis.fetch = f;
  return Object.assign(f, { log });
}
const session = id => ({ me: { id, name: id, owner: false, passkeys: [], devices: [] }, token: `token-${id}` });
let n = 0;
async function phone(who, storage = smallStorage()) {
  globalThis.localStorage = storage;
  globalThis.indexedDB = undefined;
  const app = await another(`security${n++}`);
  await app.store.open();
  olderPhone(app);
  if (who) {
    const a = session(who);
    app.store.book.put('account', 'me', { ...a, cursor: null, notices: 0, proposals: 0 });
  }
  app.account.openAccount();
  return app;
}
const log = (app, ...w) =>
  app.store.update(s => {
    s.mine = [...s.mine, ...w];
  });

// ---- one person's data never becomes another's

test('a shared gym never takes the place of a private one', async () => {
  server();
  const app = await phone('eva');
  const mine = app.store.S.gyms.find(g => g.private);
  app.engine.takeGym({ ...mine, name: 'Somebody', private: false, rev: 5, removed: false });
  app.store.settled();
  assert.ok(
    app.store.S.gyms.some(g => g.private && g.name === mine.name),
    'the private gym is gone',
  );
});
test('a gym gets an id of its own when it is shared', async () => {
  const s = server({ '/api/gyms': ({ gym }) => ({ ...gym, rev: 5, removed: false }) });
  const app = await phone('eva');
  await app.engine.shareGym(
    app.store.S.gyms.find(g => g.id === 'home'),
    'home',
  );
  const sent = s.log.find(q => q.path === '/api/gyms').body.gym.id;
  assert.notEqual(sent, 'home', 'every phone has a gym with this id');
});
test('what belongs to a gym moves along when it is shared: its plates and the workouts of friends', async () => {
  const s = server({ '/api/gyms': ({ gym }) => ({ ...gym, rev: 5, removed: false }) });
  const app = await phone('eva');
  const done = { ...workout('of-petr'), gym: 'home' };
  app.store.update(o => {
    o.settings.plates = { on: true, kinds: { home: [20, 10, 5], hall: [25] } };
    o.buddies = [{ id: 'b1', name: 'Petr', at: 1, past: [done] }];
  });
  await app.engine.shareGym(
    app.store.S.gyms.find(g => g.id === 'home'),
    'home',
  );
  const { id } = s.log.find(q => q.path === '/api/gyms').body.gym;
  assert.deepEqual(app.store.S.settings.plates.kinds, { [id]: [20, 10, 5], hall: [25] });
  assert.equal(app.store.S.buddies[0].past[0].gym, id);
});
test('after a sign-in ran out, somebody else who signs in does not get the data', async () => {
  const s = server({ '/api/pair/finish': session('petr') });
  const app = await phone('eva');
  log(app, workout('of-eva'));
  await app.engine.sync();
  app.account.note({ out: true });
  const before = s.log.length;
  await app.account.pair('CODE').catch(() => {});
  await app.engine.sync();
  const sent = s.log.slice(before).filter(q => q.path === '/api/sync' && q.token === 'Bearer token-petr');
  assert.ok(!JSON.stringify(sent).includes('of-eva'), "Eva's workouts were sent to Petr's account without asking");
});
test('a late answer for one person is not used for the next', async () => {
  let answer;
  let syncs = 0;
  server({
    '/api/pair/finish': session('petr'),
    '/api/sync': () => (syncs++ ? empty : new Promise(ok => (answer = ok))),
  });
  const app = await phone('eva');
  const running = app.engine.sync();
  await new Promise(ok => setTimeout(ok));
  await app.account.signOut(true);
  await app.account.pair('CODE');
  answer({ ...empty, cursor: '99', records: [{ kind: 'note', id: 'dip', rev: 9, body: { text: 'of Eva' } }] });
  await running;
  assert.equal(app.store.S.notes.dip, undefined, "Eva's note is in Petr's app");
  assert.notEqual(app.account.signedIn()?.cursor, '99');
});

// ---- signing out

test('signing out without a connection does not claim to be done', async () => {
  const s = server();
  const app = await phone('eva');
  s.down = true;
  const said = await app.account.signOut(false).then(
    () => app.store.toast,
    e => e,
  );
  assert.ok(said, 'the sign-in still works on the server and nobody was told');
});
test('signing out and deleting leaves nothing in the small storage', async () => {
  server();
  const storage = smallStorage(stored({ settings: { bodyKg: 77 }, mine: [workout('w1', { name: 'Secret legs' })] }));
  const app = await phone('eva', storage);
  assert.equal(app.store.S.mine.length, 1);
  await app.account.signOut(true);
  await app.store.settle();
  const left = [...Array(storage.length).keys()].map(k => storage.getItem(storage.key(k))).join();
  assert.ok(!left.includes('Secret legs'));
});
test('signing out in one tab signs out the others', async () => {
  const tabs = [];
  globalThis.BroadcastChannel = class {
    constructor() {
      tabs.push(this);
    }
    postMessage(m) {
      for (const t of tabs) if (t !== this) t.onmessage?.({ data: structuredClone(m) });
    }
  };
  try {
    const s = server();
    const storage = smallStorage();
    const a = await phone('eva', storage);
    await a.store.settle();
    const b = await phone(null, storage);
    assert.equal(b.account.me()?.id, 'eva');
    await a.account.signOut(true);
    await a.store.settle();
    const before = s.log.length;
    await b.engine.sync();
    assert.equal(b.account.signedIn(), null);
    assert.equal(s.log.length, before, 'the other tab still talks to the server as Eva');
  } finally {
    delete globalThis.BroadcastChannel;
  }
});

/** The Android version of the app, with a pretended file system. */
const files = new Map();
let phones = 0;
async function shell() {
  const src = f => JSON.stringify(fileURLToPath(new URL(`../src/${f}`, import.meta.url)).replaceAll('\\', '/'));
  globalThis.__files = files;
  const fake = `
    const f = globalThis.__files, at = o => o.directory + '/' + o.path;
    export const Directory = { Data: 'data', Cache: 'cache' }, Encoding = { UTF8: 'utf8' };
    export const Filesystem = {
      async writeFile(o) { f.set(at(o), o.data); return { uri: 'file:///' + at(o) }; },
      async readFile(o) { if (!f.has(at(o))) throw new Error('none'); return { data: f.get(at(o)) }; },
      async deleteFile(o) { if (!f.delete(at(o))) throw new Error('none'); },
      async mkdir() {},
      async readdir(o) { return { files: [...f.keys()].filter(k => k.startsWith(o.directory + '/')).map(k => ({ name: k.slice(o.directory.length + 1), type: 'file' })) }; },
      async rename(o) { f.set(o.toDirectory + '/' + o.to, f.get(o.directory + '/' + o.from)); f.delete(o.directory + '/' + o.from); },
    };
    export const Share = { async share() {} }, App = {}, registerPlugin = () => ({ set: async () => {}, clear: async () => {}, awake: async () => {} });`;
  const { outputFiles } = await build({
    stdin: {
      contents: `export * as store from ${src('shared/store.ts')}; export * as account from ${src('sync/account.ts')}; export * as backup from ${src('data/backup.ts')};`,
      resolveDir: '/',
    },
    bundle: true,
    write: false,
    format: 'esm',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    define: { __SHELL__: 'true', __HOME__: '"https://gym.example.com"' },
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
  // The number makes every call a phone of its own.
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}#${phones++}`);
}
test('on the phone, signing out and deleting also removes the safety copy and exported files', async () => {
  server();
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const app = await shell();
  await app.store.open();
  olderPhone(app);
  app.store.book.put('account', 'me', { ...session('eva'), cursor: null, notices: 0, proposals: 0 });
  app.account.openAccount();
  log(app, workout('w1', { name: 'Secret legs' }));
  await app.backup.keepCopy();
  await app.backup.saveBackup();
  assert.ok([...files.values()].join().includes('Secret legs'));
  await app.account.signOut(true);
  await app.store.settle();
  await new Promise(ok => setTimeout(ok, 50));
  const left = [...files].filter(([, text]) => text.includes('Secret legs')).map(([name]) => name);
  assert.deepEqual(left, []);
});

test("Google's backup holds the training only after a yes, never the sign-in, and is emptied with a no", async () => {
  server();
  files.clear();
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const app = await shell();
  await app.store.open();
  olderPhone(app);
  app.store.book.put('account', 'me', { ...session('eva'), token: 'secret-token', cursor: null, notices: 0, proposals: 0 });
  app.account.openAccount();
  const CLOUD = 'data/backup/svalo.json';
  const names = () => [...files.keys()].filter(k => k.startsWith('data/backup/'));
  const settled = () => new Promise(ok => setTimeout(ok, 50));
  log(app, workout('w1', { name: 'Secret legs' }));
  await app.backup.keepCopy();
  assert.deepEqual(names(), [], 'not asked is a no');
  await app.backup.chooseCloud(true);
  assert.deepEqual(names(), [CLOUD], 'one file, nothing unfinished beside it');
  assert.match(files.get(CLOUD), /Secret legs/);
  assert.doesNotMatch(files.get(CLOUD), /secret-token|cursor/);
  log(app, workout('w2', { name: 'Secret arms' }));
  await app.backup.keepCopy();
  assert.match(files.get(CLOUD), /Secret arms/);
  await app.backup.chooseCloud(false);
  assert.deepEqual(JSON.parse(files.get(CLOUD)).records, [], 'overwritten, not removed');
  log(app, workout('w3', { name: 'Secret back' }));
  await app.backup.keepCopy();
  assert.doesNotMatch(files.get(CLOUD), /Secret/);
  // Yes and no in one go: the no wins.
  const yes = app.backup.chooseCloud(true);
  await app.backup.chooseCloud(false);
  await yes;
  assert.doesNotMatch(files.get(CLOUD), /Secret/);
  // Somebody else signs in: the yes was not theirs.
  await app.backup.chooseCloud(true);
  assert.match(files.get(CLOUD), /Secret/);
  await app.account.signOut(false);
  server({ '/api/pair/finish': session('petr') });
  await app.account.pair('ABCD-EFGH');
  await settled();
  assert.equal(app.account.undecided()?.whose, 'eva');
  assert.equal(app.store.S.settings.cloud, '');
  assert.doesNotMatch(files.get(CLOUD), /Secret/);
});
test('a new phone starts from what Google brought back and goes on with the yes', async () => {
  files.clear();
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const app = await shell();
  const rec = (kind, id, body) => ({ kind, id, v: 1, body });
  const file = records => JSON.stringify({ app: 'svalo', v: 1, at: 1, records });
  files.set('data/backup/svalo.json', file([rec('workout', 'w1', workout('w1')), rec('account', 'me', { token: 'x' })]));
  await app.store.open(app.backup.rescue);
  olderPhone(app);
  app.backup.goOn();
  assert.equal(app.store.S.mine.length, 1);
  assert.equal(app.store.S.settings.cloud, 'yes');
  assert.equal(app.store.book.get('account', 'me'), null);
  // An emptied file is no yes, and brings nothing.
  const other = await shell();
  globalThis.localStorage = smallStorage();
  files.set('data/backup/svalo.json', file([]));
  await other.store.open(other.backup.rescue);
  olderPhone(other);
  other.backup.goOn();
  assert.deepEqual([other.store.S.mine.length, other.store.S.settings.cloud], [0, '']);
});

test('somebody else signing in on a phone that Google filled is asked first, and the yes is gone', async () => {
  server();
  files.clear();
  const fresh = async () => {
    globalThis.localStorage = smallStorage();
    globalThis.indexedDB = undefined;
    const app = await shell();
    await app.store.open(app.backup.rescue);
    olderPhone(app);
    app.backup.goOn();
    app.account.openAccount();
    return app;
  };
  const old = await fresh();
  old.store.book.put('account', 'me', { ...session('eva'), token: 'secret-token', cursor: null, notices: 0, proposals: 0 });
  old.account.openAccount();
  log(old, workout('w1', { name: 'Secret legs' }));
  await old.backup.chooseCloud(true);
  const file = files.get('data/backup/svalo.json');
  assert.deepEqual(JSON.parse(file).by, { id: 'eva', name: 'eva' });
  await old.backup.saveBackup();
  assert.ok(
    [...files].every(([name, text]) => name.startsWith('data/') || !text.includes('"by"')),
    'a file to pass on names nobody',
  );
  const restored = async who => {
    files.clear();
    files.set('data/backup/svalo.json', file);
    server({ '/api/pair/finish': session(who) });
    const app = await fresh();
    assert.deepEqual([app.store.S.mine.length, app.store.S.settings.cloud], [1, 'yes']);
    await app.account.pair('ABCD-EFGH');
    await new Promise(ok => setTimeout(ok, 50));
    return app;
  };
  const petr = await restored('petr');
  assert.equal(petr.account.undecided()?.whose, 'eva');
  assert.equal(petr.store.S.settings.cloud, '');
  assert.doesNotMatch(files.get('data/backup/svalo.json'), /Secret/);
  const eva = await restored('eva');
  assert.equal(eva.account.undecided(), null, 'the same person is asked nothing');
  assert.equal(eva.account.me().id, 'eva');
  assert.equal(eva.store.S.settings.cloud, 'yes');
});

// ---- files and data from elsewhere

test('a backup brings back only what a backup holds', () => {
  const rec = (kind, id, body) => ({ kind, id, v: 1, body });
  const got = L.unpack(
    JSON.stringify({
      app: 'svalo',
      v: 1,
      records: [
        rec('note', 'dip', { text: 'x' }),
        rec('account', 'me', { token: 'x' }),
        rec('gym_edit', 'e', { id: 'e', gym: 'hall', field: 'part', key: 'barbell', from: null, to: 'gone', at: 1 }),
        rec('device', 'me', { language: 'xx' }),
        rec('live', 'me', { workout: workout('w') }),
      ],
    }),
  );
  assert.deepEqual(
    got.map(r => r.kind),
    ['note'],
  );
});
test('no text runs as a formula in a spreadsheet', () => {
  for (const c of ['=1+1', '@SUM(1)', '+1+1', '-1+1', '\t=1+1', '\r=1+1', ' =1+1', 'a;=1+1', 'a\t=1+1']) {
    const cell = L.writeTable([[c]]).trimEnd();
    const value = cell.startsWith('"') ? cell.slice(1, -1) : cell;
    assert.ok(!/^[\s]*[=+\-@]/.test(value), JSON.stringify(cell));
    // a spreadsheet that cuts at semicolons or tabs must not find one in the middle either
    if (/[;\t]/.test(c)) assert.ok(cell.startsWith('"'), JSON.stringify(cell));
  }
  assert.equal(L.writeTable([[-5, 2.5]]), '-5,2.5\r\n', 'numbers stay numbers');
});
/** A zip with one packed file, as small as the format allows. */
function zip(name, bytes) {
  const packed = deflateRawSync(bytes, { level: 9 });
  const id = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(id.length, 26);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(8, 10);
  entry.writeUInt32LE(packed.length, 20);
  entry.writeUInt32LE(bytes.length, 24);
  entry.writeUInt16LE(id.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + id.length, 12);
  end.writeUInt32LE(30 + id.length + packed.length, 16);
  return new Uint8Array(Buffer.concat([local, id, packed, entry, id, end]));
}
test('a small zip cannot unfold into more than the phone can hold', async () => {
  const MOST = 100 << 20;
  let size = 0;
  try {
    for await (const f of L.unzip(zip('a.csv', Buffer.alloc(150 << 20)), () => true)) size = Math.max(size, f.bytes.length);
  } catch {
    // refusing is right
  }
  assert.ok(size <= MOST, `${size >> 20} MB came out of a zip of 150 KB`);
  let normal = '';
  for await (const f of L.unzip(zip('a.csv', Buffer.from('a,b')), () => true)) normal = new TextDecoder().decode(f.bytes);
  assert.equal(normal, 'a,b');
});
test('a plan with a million sets is cut', () => {
  assert.ok(L.makeItem('dip', undefined, 1e5).sets.length <= 100);
});

// ---- odd values from the server, a coach or a file must not take the app down

test('dates out of range are left empty', () => {
  for (const at of [1e300, -1e300, 8.64e15 + 1, Number.NaN]) {
    assert.equal(typeof L.i18n.day(at), 'string');
    assert.equal(typeof L.i18n.time(at), 'string');
  }
});
test('an unknown language falls back to one we have', () => {
  L.i18n.speak('xx');
  try {
    assert.equal(typeof L.i18n.t('day.today'), 'string');
  } finally {
    L.i18n.speak('en');
  }
});
test('names that every JavaScript object has are ordinary names', async () => {
  server();
  const app = await phone();
  for (const ex of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    log(app, workout(`w-${ex}`, { items: [item(ex, done(100, 8, 2))] }));
    app.store.history();
    app.store.noteOf(ex);
    assert.equal(app.howTo(ex), undefined, `howTo ${ex}`);
    assert.equal(app.hintFor(ex), undefined, `hintFor ${ex}`);
    app.i18n.speak('cs');
    assert.equal(app.i18n.named('exercises', ex, 'English'), 'English', `named ${ex}`);
    app.i18n.speak('en');
    const m = app.match.match(ex);
    assert.ok(m === null || typeof m === 'string', `match ${ex}`);
  }
});

// ---- Google's backup, tried harder

async function filled(who, cloud) {
  server();
  files.clear();
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const app = await shell();
  await app.store.open();
  olderPhone(app);
  if (who) app.store.book.put('account', 'me', { ...session(who), token: 't', cursor: null, notices: 0, proposals: 0 });
  app.account.openAccount();
  if (cloud) await app.backup.chooseCloud(true);
  return app;
}
const google = () => files.get('data/backup/svalo.json') ?? '';
const pause = () => new Promise(ok => setTimeout(ok, 30));
test('a no wins at whatever moment of the first yes it comes', async () => {
  const lost = [];
  for (let k = 0; k < 60; k++) {
    const app = await filled('eva');
    log(app, workout('w1', { name: 'Secret legs' }));
    await app.store.settle?.();
    const yes = app.backup.chooseCloud(true);
    for (let i = 0; i < k; i++) await null;
    const no = app.backup.chooseCloud(false);
    await Promise.all([yes, no]);
    await pause();
    if (/Secret/.test(google())) lost.push(k);
  }
  assert.deepEqual(lost, [], 'the full file stayed after the no');
});
test('a no wins at whatever moment of a later copy it comes', async () => {
  const lost = [];
  for (let k = 0; k < 60; k++) {
    const app = await filled('eva', true);
    log(app, workout('w1', { name: 'Secret legs' }));
    const copy = app.backup.keepCopy();
    for (let i = 0; i < k; i++) await null;
    await Promise.all([copy, app.backup.chooseCloud(false)]);
    await pause();
    if (/Secret/.test(google())) lost.push(k);
  }
  assert.deepEqual(lost, [], 'the full file stayed after the no');
});
test('the yes ends with the person, also when nothing else of theirs is left', async () => {
  const app = await filled('eva', true);
  await app.account.signOut(false);
  server({ '/api/pair/finish': session('petr') });
  await app.account.pair('ABCD-EFGH');
  await pause();
  assert.equal(app.account.me()?.id ?? app.account.undecided()?.name, 'petr');
  assert.equal(app.store.S.settings.cloud, '', 'Petr never said yes');
  log(app, workout('w1', { name: 'Secret of Petr' }));
  await app.backup.keepCopy();
  assert.doesNotMatch(google(), /Secret/);
});
test('the last workout deleted here also goes from the file for Google', async () => {
  const app = await filled('eva', true);
  log(app, workout('w1', { name: 'Secret legs' }));
  await app.backup.keepCopy();
  app.store.update(s => {
    s.mine = [];
  });
  await app.backup.keepCopy();
  assert.doesNotMatch(google(), /Secret/);
});
test('no file and no other device can say yes to Google', async () => {
  const app = await filled('eva');
  const text = JSON.stringify({
    app: 'svalo',
    v: 1,
    at: 1,
    records: [{ kind: 'settings', id: 'me', v: 1, body: { cloud: 'yes', bodyKg: 80 } }],
  });
  await app.backup.loadBackup(new Blob([text]));
  assert.notEqual(app.store.S.settings.cloud, 'yes');
});
test('a no that was cut off is finished at the next start', async () => {
  const app = await filled('eva', true);
  log(app, workout('w1', { name: 'Secret legs' }));
  await app.backup.keepCopy();
  const full = google();
  assert.match(full, /Secret/);
  await app.backup.chooseCloud(false);
  files.set('data/backup/svalo.json', full); // as if the app had been closed before the file was emptied
  app.backup.goOn();
  await pause();
  assert.doesNotMatch(google(), /Secret/);
});
test('a no also holds on a phone that is full', async () => {
  const app = await filled('eva', true);
  log(app, workout('w1', { name: 'Secret legs' }));
  await app.backup.keepCopy();
  const { set } = files;
  files.set = () => {
    throw new Error('no space left');
  };
  try {
    await app.backup.chooseCloud(false);
  } finally {
    files.set = set;
  }
  assert.equal(google(), '');
});
