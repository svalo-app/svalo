// Finished sets to intervals.icu, against a made-up one: what is sent, to which activity, and what happens to the key.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { smallStorage } from './app.mjs';

const HOUR = 36e5;
const files = new Map();
globalThis.__files = files;
let net;
globalThis.__net = o => net(o);
const src = f => JSON.stringify(fileURLToPath(new URL(`../src/${f}`, import.meta.url)).replaceAll('\\', '/'));
const fake = `
  const f = globalThis.__files, at = o => o.directory + '/' + o.path;
  export const Directory = { Data: 'data', Cache: 'cache' }, Encoding = { UTF8: 'utf8' };
  export const Filesystem = {
    async writeFile(o) { f.set(at(o), o.data); return { uri: at(o) }; },
    async readFile(o) { if (!f.has(at(o))) throw new Error('none'); return { data: f.get(at(o)) }; },
    async deleteFile(o) { if (!f.delete(at(o))) throw new Error('none'); },
    async mkdir() {},
    async readdir() { return { files: [] }; },
    async rename(o) { f.set(o.toDirectory + '/' + o.to, f.get(o.directory + '/' + o.from)); f.delete(o.directory + '/' + o.from); },
  };
  export const CapacitorHttp = { request: async o => globalThis.__net(o) };
  export const Share = { async share() {} }, App = {}, registerPlugin = () => ({});`;
async function pack(id) {
  const { outputFiles } = await build({
    stdin: {
      contents: [
        `export * as store from ${src('shared/store.ts')};`,
        `export * as account from ${src('sync/account.ts')};`,
        `export * as backup from ${src('data/backup.ts')};`,
        `export * as pure from ${src('exchange/intervals.ts')};`,
        `export * as i18n from ${src('i18n/i18n.ts')};`,
        `export * as icu from ${src('exchange/intervals-link.ts')};`,
      ].join('\n'),
      resolveDir: '/',
    },
    bundle: true,
    write: false,
    format: 'esm',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    define: { __SHELL__: 'true', __HOME__: '"https://gym.example.com"', __INTERVALS__: JSON.stringify(id) },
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
  return `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`;
}
const CODE = await pack('4242');
let phones = 0;
/** who: null for nobody signed in. */
const EVA = { me: { id: 'eva', name: 'Eva' }, token: 'T', at: 'https://gym.example.com', cursor: null, notices: 0, proposals: 0 };
async function phone(storage = smallStorage(), code = CODE, who = EVA) {
  globalThis.localStorage = storage;
  globalThis.indexedDB = undefined;
  const app = await import(`${code}#${phones++}`);
  await app.store.open();
  if (!app.store.book.get('account', 'me')) app.store.book.put('account', 'me', who);
  app.account.openAccount();
  return app;
}
let opened = [];
globalThis.window.open = url => void opened.push(url);
const pause = () => new Promise(ok => setTimeout(ok));

/** intervals.icu as its documentation and two programs that use it describe it. */
function icu(activities = []) {
  const s = {
    activities,
    log: [],
    tokens: new Set(),
    codes: new Map(),
    down: false,
    name: 'Eva Example',
    scope: 'ACTIVITY:WRITE',
  };
  const say = (status, data = null, headers = {}) => ({ status, data, headers });
  const body = strength => ({ ...strength, oauth_client_id: 4242 });
  s.net = async o => {
    const u = new URL(o.url);
    s.log.push({ ...o, path: u.pathname, query: u.searchParams });
    if (s.down) throw new Error('no connection');
    if (s.says) return s.says(o) ?? s.answer(o, u);
    return s.answer(o, u);
  };
  s.answer = (o, u) => {
    if (u.pathname === '/api/oauth/token') {
      const c = s.codes.get(o.data.code);
      s.codes.delete(o.data.code);
      const proof = createHash('sha256').update(o.data.code_verifier).digest('base64url');
      if (!c || c.challenge !== proof || o.data.client_id !== '4242' || o.data.client_secret) return say(400, 'bad');
      const token = `token-${s.log.length}-secret`;
      s.tokens.add(token);
      return say(200, { token_type: 'Bearer', access_token: token, scope: s.scope, athlete: { id: 'i77', name: s.name } });
    }
    const token = (o.headers.authorization ?? '').replace('Bearer ', '');
    if (!s.tokens.has(token)) return say(401);
    if (u.pathname === '/api/v1/disconnect-app') return say(s.tokens.delete(token) ? 200 : 401);
    if (u.pathname === '/api/v1/athlete/0/activities') return say(200, structuredClone(s.activities));
    if (u.pathname === '/api/v1/athlete/0/activities/manual/bulk') {
      return say(
        200,
        o.data.map(a => {
          const old = s.activities.find(b => b.external_id === a.external_id);
          const made = { ...old, id: old?.id ?? `m${s.activities.length}`, source: 'OAUTH_CLIENT', ...structuredClone(a) };
          if (s.forgetful) delete made.strength;
          s.activities = [...s.activities.filter(b => b !== old), made];
          return structuredClone(made);
        }),
      );
    }
    const a = s.activities.find(b => u.pathname === `/api/v1/activity/${b.id}`);
    if (!a) return say(404);
    if (o.method === 'PUT' && !s.deaf) a.strength = body(structuredClone(o.data.strength));
    return say(200, structuredClone(a));
  };
  net = s.net;
  return s;
}
const at = Date.now() - 2 * HOUR;
const utc = ms => `${new Date(ms).toISOString().slice(0, 19)}Z`;
const watch = (id, start, minutes, more = {}) => ({
  id,
  name: 'Strength',
  type: 'WeightTraining',
  start_date: utc(start),
  start_date_local: utc(start + HOUR).slice(0, 19),
  elapsed_time: minutes * 60,
  source: 'GARMIN_CONNECT',
  device_name: 'Garmin Forerunner 255',
  ...more,
});
const set = (kg, n, more = {}) => ({ kg, n, done: 1, ...more });
const item = (ex, ...sets) => ({ id: ex, ex, sets });
const workout = (id = 'w1', more = {}) => ({
  id,
  name: 'Legs',
  start: at,
  end: at + HOUR,
  bodyKg: 81,
  items: [item('back-squat', set(100, 5, { bar: 20, rir: 2 }), set(100, 5, { bar: 20, rir: 1 }))],
  ...more,
});
const log = (app, ...w) => app.store.update(s => void (s.mine = [...s.mine, ...w]));
/** Signs in as the browser would. */
async function signIn(app, s, change = {}) {
  opened = [];
  await app.icu.connect();
  const u = new URL(opened[0]);
  const q = u.searchParams;
  s.codes.set('CODE', { challenge: q.get('code_challenge') });
  const url = new URL(q.get('redirect_uri'));
  url.search = new URLSearchParams({ code: 'CODE', state: q.get('state'), ...change });
  let after;
  const ours = app.icu.comesBack(String(url), p => (after = p));
  return { u, ours, url: String(url), result: await after };
}
async function ready(activities) {
  const s = icu(activities);
  const app = await phone();
  await signIn(app, s);
  s.log.length = 0;
  return { s, app };
}
const refuses = (code, p) => assert.rejects(p, e => e.code === code);
const asked = s => s.log.map(q => `${q.method} ${q.path}`);
beforeEach(() => files.clear());

// ---- what is sent

const strength = async (...items) => (await phone()).pure.strengthOf(workout('w', { items })).exercises;
test('weights mean the same there', async () => {
  const [dumbbells, bar, plates] = await strength(
    item('dumbbell-bench-press', set(22, 10)),
    item('back-squat', set(80, 5, { bar: 20 })),
    item('hack-squat', set(100, 8, { bar: 45 })),
  );
  assert.equal(dumbbells.implements, 2);
  assert.deepEqual(dumbbells.sets, [{ reps: 10, kg: 22 }]);
  assert.deepEqual([bar.sets, bar.implements, bar.measure], [[{ reps: 5, kg: 80 }], undefined, 'weight_reps']);
  assert.deepEqual(plates.sets, [{ reps: 8, kg: 145 }]);
});
test('body weight, help, bands and time', async () => {
  const [plain, more, bands, plank] = await strength(
    item('pull-up', set(0, 6)),
    item('dip', set(10, 6)),
    item('pallof-press', set(3, 12)),
    item('bear-hold', set(null, 60)),
  );
  assert.deepEqual([plain.measure, plain.sets], ['reps', [{ reps: 6 }]]);
  assert.deepEqual([more.measure, more.sets], ['weighted_reps', [{ reps: 6, kg: 10 }]]);
  assert.deepEqual([bands.measure, bands.sets], ['reps', [{ reps: 12 }]], 'the number of a band is its colour');
  assert.deepEqual([plank.measure, plank.sets], ['time', [{ seconds: 60 }]]);
});
test('reps left become an effort, except "4 or more"', async () => {
  const [e] = await strength(
    item('back-squat', set(80, 5, { rir: 0 }), set(80, 5, { rir: 3 }), set(80, 5, { rir: 5 }), set(80, 5)),
  );
  assert.deepEqual(
    e.sets.map(s => s.rpe),
    [10, 7, undefined, undefined],
  );
});
test('only done sets; negatives apart; drop sets and supersets marked', async () => {
  const all = await strength(
    { ...item('pull-up', set(0, 3), set(0, 4, { down: true })), ss: 'x9' },
    { ...item('push-up', { kg: 0, n: 9 }), ss: 'x9' },
    { ...item('dip', set(0, 8), set(0, 5, { drop: true })), ss: 'x9' },
  );
  assert.deepEqual(
    all.map(e => e.name),
    ['Pull-up', 'Pull-up, negatives', 'Dip'],
  );
  assert.ok(all.every(e => e.superset === '1'));
  assert.equal(all[2].sets[1].type, 'drop');
});
test('every exercise fits what intervals.icu knows', async () => {
  const app = await phone();
  const MUSCLES =
    'abductors abs adductors biceps brachialis calves chest forearms glutes hamstrings hip-flexors lats lower-back neck obliques quads serratus shoulders soleus tibialis traps triceps';
  const { L } = await import('./app.mjs');
  for (const e of L.EXERCISES) {
    const [x] = app.pure.strengthOf(workout('w', { items: [item(e.id, set(20, 5))] })).exercises;
    for (const m of [...x.muscles, ...x.secondary]) assert.ok(MUSCLES.split(' ').includes(m), `${e.id}: ${m}`);
    if (!e.light) assert.ok(x.muscles.length, `${e.id} has no main muscle`);
    assert.ok(!x.muscles.some(m => x.secondary.includes(m)), e.id);
    assert.ok(Number.isInteger(x.sets[0].reps ?? x.sets[0].seconds), e.id);
  }
});
test('no note, body weight, gym or template goes along', async () => {
  const { s, app } = await ready([]);
  const w = workout('w1', {
    gym: 'secret-gym',
    template: 'secret-template',
    start: at - 48 * HOUR,
    end: at - 47 * HOUR,
    items: [{ ...item('back-squat', set(100, 5)), coach: 'secret-coach' }],
  });
  app.store.update(o => void (o.notes['back-squat'] = 'secret-note'));
  log(app, w);
  await app.icu.sendNew(w);
  const sent = JSON.stringify(s.log);
  assert.doesNotMatch(sent, /secret-(gym|template|coach|note)|"81"|bodyKg/);
});

// ---- which activity

test('the activity of the watch: 5 minutes apart at most, length within a fifth', async () => {
  const { pure } = await phone();
  const w = workout();
  const fit = (...l) => pure.fitting(w, l.map(pure.readActivity));
  const M = 6e4;
  assert.equal(fit(watch('a', at + 5 * M, 60)).sure.length, 1);
  assert.equal(fit(watch('a', at + 5 * M + 1000, 60)).sure.length, 0);
  assert.equal(fit(watch('a', at, 75)).sure.length, 1, '15 of 75 minutes is a fifth');
  assert.equal(fit(watch('a', at, 76)).sure.length, 0);
  assert.equal(fit(watch('a', at, 76)).maybe.length, 1, 'then it is asked');
  assert.equal(fit(watch('a', at, 60, { type: 'Run' })).sure.length, 0);
  assert.equal(fit(watch('a', at + 2 * HOUR, 60)).maybe.length, 0);
  assert.deepEqual(
    fit(watch('far', at + 4 * M, 60), watch('near', at + M, 60)).sure.map(a => a.id),
    ['near', 'far'],
  );
});
test('an activity from Strava is never offered', async () => {
  const { pure } = await phone();
  const stub = { id: 's1', source: 'STRAVA', start_date_local: pure.local(at), _note: 'STRAVA activities are not available' };
  const f = pure.fitting(workout(), [pure.readActivity(stub)]);
  assert.deepEqual([f.sure, f.maybe, f.strava], [[], [], true]);
});
test('strange answers are left out', async () => {
  const { pure } = await phone();
  for (const bad of [null, 1, {}, { id: '../x', start_date: utc(at) }, { id: 'a', start_date: 'soon' }])
    assert.equal(pure.readActivity(bad), null);
});
test('one activity is not used for two workouts', async () => {
  const { app } = await ready([watch('a', at, 60)]);
  const [w, other] = [workout(), workout('w2')];
  log(app, w, other);
  await app.icu.send(w, { id: 'a' });
  await app.icu.look(other);
  assert.equal(app.icu.foundFor(other).sure.length, 0);
});

// ---- signing in

test('the sign-in carries a proof, a fresh state and no secret', async () => {
  const s = icu();
  const app = await phone();
  const { u, ours, result } = await signIn(app, s);
  assert.equal(u.origin + u.pathname, 'https://intervals.icu/oauth/authorize');
  assert.deepEqual(
    ['client_id', 'redirect_uri', 'scope', 'code_challenge_method'].map(k => u.searchParams.get(k)),
    ['4242', 'https://gym.example.com/intervals', 'ACTIVITY:WRITE', 'S256'],
  );
  assert.ok(u.searchParams.get('state').length >= 43);
  assert.ok(ours && result);
  const { form, data, headers } = s.log[0];
  assert.equal(form, undefined);
  assert.match(data.code_verifier, /^[\w-]{43,128}$/);
  assert.equal(headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(app.icu.link().name, 'Eva Example');
  const first = u.searchParams.get('state');
  assert.notEqual((await signIn(app, s)).u.searchParams.get('state'), first);
});
test('a wrong state is ignored and does not end the sign-in that waits', async () => {
  const s = icu();
  const app = await phone();
  assert.equal((await signIn(app, s, { state: 'other' })).result, false);
  assert.equal(s.log.length, 0);
  assert.equal(app.icu.link(), null);
  assert.ok(app.store.book.get('account', 'intervals-try'));
});
test('an address works once', async () => {
  const s = icu();
  const app = await phone();
  const { url } = await signIn(app, s);
  const n = s.log.length;
  let again;
  app.icu.comesBack(url, p => (again = p));
  assert.equal(await again, false);
  assert.equal(s.log.length, n);
});
test('after ten minutes the sign-in is over', async t => {
  const s = icu();
  const app = await phone();
  const real = Date.now;
  t.after(() => (Date.now = real));
  opened = [];
  await app.icu.connect();
  const state = new URL(opened[0]).searchParams.get('state');
  Date.now = () => real() + 10 * 6e4 + 1000;
  let after;
  app.icu.comesBack(`https://gym.example.com/intervals?code=CODE&state=${state}`, p => (after = p));
  await refuses('intervals_late', after);
  assert.equal(s.log.length, 0);
});
test('only somebody with an account on the official server can connect', async () => {
  const s = icu();
  const nobody = await phone(undefined, CODE, null);
  assert.equal(nobody.icu.mayConnect(), 'sign_in');
  const other = await phone(undefined, CODE, { ...EVA, at: 'https://own.example.com' });
  assert.equal(other.icu.mayConnect(), 'elsewhere');
  opened = [];
  for (const app of [nobody, other]) await refuses('intervals_refused', app.icu.connect());
  assert.deepEqual([opened, s.log], [[], []], 'intervals.icu is not even opened');
  assert.equal((await phone()).icu.mayConnect(), 'yes');
});
test('a sign-in that waits is worth nothing once the account is gone', async () => {
  const s = icu();
  const app = await phone();
  opened = [];
  await app.icu.connect();
  const state = new URL(opened[0]).searchParams.get('state');
  app.account.note({ at: 'https://own.example.com' });
  let after;
  app.icu.comesBack(`https://gym.example.com/intervals?code=CODE&state=${state}`, p => (after = p));
  await refuses('intervals_late', after);
  assert.equal(s.log.length, 0);
});
test('only our own address is the way back', async () => {
  const app = await phone();
  icu();
  for (const url of [
    'https://gym.example.com/t#1abc',
    'https://gym.example.com/intervals/?code=a&state=b',
    'https://gym.example.com/intervalsx?code=a&state=b',
    'http://gym.example.com/intervals?code=a&state=b',
    'https://gym.example.com.evil.example/intervals?code=a&state=b',
    'https://x@gym.example.com/intervals?code=a&state=b',
    'svalo://intervals?code=a&state=b',
    'nonsense',
  ])
    assert.equal(
      app.icu.comesBack(url, () => assert.fail(url)),
      false,
      url,
    );
});
test('a no there, a missing right and a key that is no key connect nothing', async () => {
  const s = icu();
  const app = await phone();
  await refuses('intervals_no', signIn(app, s, { error: 'access_denied' }));
  s.scope = 'ACTIVITY:READ';
  await refuses('intervals_right', signIn(app, s));
  await pause();
  assert.equal(s.tokens.size, 0, 'the useless token was ended');
  s.says = o => (o.url.endsWith('/token') ? { status: 200, data: { access_token: 'a\r\nx: y zzzz' }, headers: {} } : null);
  await refuses('intervals_refused', signIn(app, s));
  assert.equal(app.icu.link(), null);
});

// ---- sending

test('sets go into the activity of the watch, and nothing else of it is changed', async () => {
  const { s, app } = await ready([watch('a', at, 60, { average_heartrate: 121 })]);
  const w = workout();
  log(app, w);
  assert.equal(app.icu.waiting()?.id, 'w1');
  await app.icu.look(w);
  assert.equal(app.icu.foundFor(w).sure[0].device, 'Garmin Forerunner 255');
  assert.ok(!asked(s).some(q => q.startsWith('PUT')), 'nothing is sent by looking');
  assert.equal(await app.icu.send(w, { id: 'a' }), true);
  const put = s.log.find(q => q.method === 'PUT');
  assert.deepEqual(Object.keys(put.data), ['strength']);
  assert.equal(s.activities[0].strength.exercises[0].sets.length, 2);
  assert.equal(s.activities[0].average_heartrate, 121);
  assert.equal(app.icu.waiting(), undefined, 'not asked about again');
});
test('looking by itself never sends', async () => {
  const { s, app } = await ready([watch('a', at, 60)]);
  log(app, workout());
  await app.icu.lookQuietly();
  await app.icu.lookQuietly();
  assert.deepEqual(asked(s), ['GET /api/v1/athlete/0/activities'], 'and not twice within five minutes');
});
test('right after connecting, the newest workout that surely fits is found, also one from before, and nothing is sent', async () => {
  const day = 24 * HOUR;
  const old = { id: 'w2', name: 'Pull', start: at - 3 * day, end: at - 3 * day + HOUR };
  const { s, app } = await ready([watch('b', old.start, 60)]);
  const long = workout('w3', { start: at - 20 * day, end: at - 20 * day + HOUR });
  log(app, workout(), workout('w2', old), long);
  assert.equal(app.icu.best(), undefined);
  await app.icu.lookBack();
  assert.equal(app.icu.best().id, 'w2');
  assert.deepEqual(
    app.icu.recent().map(w => w.id),
    ['w1', 'w2'],
    'two weeks, the newest first',
  );
  assert.deepEqual([...new Set(asked(s))], ['GET /api/v1/athlete/0/activities']);
  app.icu.decline(app.icu.best());
  assert.equal(app.icu.best(), undefined);
  assert.deepEqual(
    app.icu.recent().map(w => w.id),
    ['w1'],
  );
});
test('sets of another program are replaced only when that was asked', async () => {
  const theirs = { source: 'HEVY', exercises: [{ id: 'x', name: 'Squat', sets: [{ reps: 3, kg: 60 }] }] };
  const { s, app } = await ready([watch('a', at, 60, { strength: theirs })]);
  const w = workout();
  log(app, w);
  assert.equal(await app.icu.send(w, { id: 'a' }), false);
  assert.deepEqual(s.activities[0].strength, theirs);
  assert.equal(await app.icu.send(w, { id: 'a' }, true), true);
  assert.equal(s.activities[0].strength.exercises[0].name, 'Back squat');
});
test('a corrected workout can be sent again, and taken back', async () => {
  const { s, app } = await ready([watch('a', at, 60)]);
  const w = workout();
  log(app, w);
  await app.icu.send(w, { id: 'a' });
  assert.equal(app.icu.changedSince(w), false);
  app.i18n.speak('cs');
  assert.equal(app.icu.changedSince(w), false, 'another language is no change');
  app.i18n.speak('en');
  const now = workout('w1', { items: [item('back-squat', set(105, 5))] });
  assert.equal(app.icu.changedSince(now), true);
  assert.equal(await app.icu.send(now, { id: 'a' }), true);
  assert.equal(s.activities[0].strength.exercises[0].sets.length, 1);
  assert.equal(await app.icu.takeBack(now), true);
  assert.deepEqual(s.activities[0].strength.exercises, []);
  assert.equal(app.icu.sentOf(now), undefined);
  assert.equal(app.icu.waiting(), undefined, 'and it is not asked about again');
});
test('taking back leaves the sets of a program that came later', async () => {
  const { s, app } = await ready([watch('a', at, 60)]);
  const w = workout();
  log(app, w);
  await app.icu.send(w, { id: 'a' });
  const theirs = { source: 'HEVY', exercises: [{ id: 'x', sets: [{ reps: 1 }] }] };
  s.activities[0].strength = theirs;
  assert.equal(await app.icu.takeBack(w), false);
  assert.deepEqual(s.activities[0].strength, theirs);
});
test('an answer without the sets is not taken for a success', async () => {
  const { s, app } = await ready([watch('a', at, 60)]);
  const w = workout();
  log(app, w);
  s.deaf = true;
  await refuses('intervals_lost', app.icu.send(w, { id: 'a' }));
  assert.equal(app.icu.sentOf(w), undefined);
});
test('a new activity sent twice is one, also when it comes back without its sets', async () => {
  const { s, app } = await ready([]);
  const w = workout();
  log(app, w);
  s.forgetful = true;
  await app.icu.sendNew(w);
  assert.equal(s.activities[0].strength.exercises.length, 1, 'then they are put in afterwards');
  await app.icu.sendNew(w);
  assert.equal(s.activities.length, 1);
  const { type, elapsed_time: t, external_id: e } = s.activities[0];
  assert.deepEqual([type, t, e], ['WeightTraining', 3600, 'svalo-w1']);
});
test('an activity deleted there can be chosen anew', async () => {
  const { s, app } = await ready([watch('a', at, 60)]);
  const w = workout();
  log(app, w);
  await app.icu.send(w, { id: 'a' });
  s.activities = [];
  await refuses('intervals_gone', app.icu.takeBack(w));
  assert.equal(app.icu.sentOf(w), undefined);
});

// ---- faults and limits

test('without a connection nothing is lost and nothing is said', async () => {
  const { s, app } = await ready([watch('a', at, 60)]);
  const w = workout();
  log(app, w);
  s.down = true;
  await app.icu.lookQuietly();
  await refuses('intervals_down', app.icu.send(w, { id: 'a' }));
  assert.equal(app.icu.waiting()?.id, 'w1');
});
test('told to wait, the app waits', async t => {
  const { s, app } = await ready([watch('a', at, 60)]);
  const real = Date.now;
  t.after(() => (Date.now = real));
  s.says = () => ({ status: 429, data: null, headers: { 'Retry-After': '120' } });
  await refuses('intervals_busy', app.icu.look(workout()));
  s.says = null;
  const n = s.log.length;
  Date.now = () => real() + 119e3;
  await refuses('intervals_busy', app.icu.look(workout()));
  assert.equal(s.log.length, n, 'not even asked');
  Date.now = () => real() + 121e3;
  await app.icu.look(workout());
});
test('an answer that leads elsewhere is not followed', async () => {
  const { s, app } = await ready([]);
  s.says = () => ({ status: 302, data: null, headers: { location: 'https://evil.example/' } });
  await refuses('intervals_down', app.icu.look(workout()));
  assert.equal(s.log.length, 1);
  assert.ok(s.log.every(q => q.disableRedirects === true));
});
test('every request goes to intervals.icu, and none deletes an activity', async () => {
  const { s, app } = await ready([watch('a', at, 60)]);
  const w = workout();
  log(app, w);
  await app.icu.look(w);
  await app.icu.send(w, { id: 'a' });
  await app.icu.takeBack(w);
  app.icu.disconnect();
  await pause();
  assert.ok(s.log.every(q => q.url.startsWith('https://intervals.icu/api/')));
  assert.deepEqual(
    asked(s).filter(q => q.startsWith('DELETE')),
    ['DELETE /api/v1/disconnect-app'],
  );
});
test('a connection ended there says so once and asks for nothing more', async () => {
  const { s, app } = await ready([watch('a', at, 60)]);
  log(app, workout());
  s.tokens.clear();
  await refuses('intervals_out', app.icu.look(workout()));
  assert.equal(app.icu.connected(), null);
  assert.equal(app.icu.waiting(), undefined);
  await signIn(app, s);
  assert.ok(app.icu.connected());
});

// ---- the key

test('the key is in no file, copy, backup or sync', async () => {
  const { app } = await ready([watch('a', at, 60)]);
  const w = workout();
  log(app, w);
  await app.icu.send(w, { id: 'a' });
  await app.backup.chooseCloud(true);
  await app.backup.keepCopy();
  await app.backup.saveBackup();
  assert.ok(files.size >= 3);
  const key = app.icu.link().token;
  for (const [name, data] of files) assert.ok(!data.includes(key) && !data.includes('intervals'), name);
  assert.ok(!JSON.stringify(app.store.book.unsent()).includes(key));
  assert.ok(!JSON.stringify(app.store.S).includes(key));
});
test('disconnecting ends the key there and here, also later when there was no connection', async () => {
  const storage = smallStorage();
  const s = icu();
  const app = await phone(storage);
  await signIn(app, s);
  s.down = true;
  app.icu.disconnect();
  await pause();
  assert.equal(app.icu.link(), null);
  assert.equal(s.tokens.size, 1);
  await app.store.settle();
  s.down = false;
  const next = await phone(storage);
  await next.icu.lookQuietly();
  assert.equal(s.tokens.size, 0);
  assert.equal(next.store.book.get('account', 'intervals-owed'), null);
});
test('the key ends with a sign-out, and when somebody else signs in', async () => {
  const person = id => ({ me: { id, name: id, owner: false, passkeys: [], devices: [] }, token: `svalo-${id}` });
  let who = 'eva';
  globalThis.fetch = async url => ({
    ok: true,
    status: 200,
    json: async () => (url.endsWith('/pair/finish') ? person(who) : {}),
  });
  const s = icu();
  const app = await phone();
  await signIn(app, s);
  await app.account.pair('A');
  assert.ok(app.icu.connected(), 'the same person made an account');
  await app.account.signOut(false);
  await pause();
  assert.equal(app.icu.link(), null);
  assert.equal(s.tokens.size, 0);

  await app.account.pair('A');
  log(app, workout());
  await signIn(app, s);
  app.account.note({ out: true });
  who = 'petr';
  await app.account.pair('B');
  assert.equal(app.icu.connected(), null, 'nothing is sent while it is open whose data this is');
  app.account.decide('keep');
  await pause();
  assert.equal(app.icu.link(), null);
  assert.equal(s.tokens.size, 0);
});
test('an answer that comes after disconnecting is thrown away', async () => {
  const { s, app } = await ready([watch('a', at, 60)]);
  const w = workout();
  log(app, w);
  let go;
  s.says = o =>
    o.method === 'GET' ? new Promise(ok => (go = () => ok({ status: 200, data: s.activities, headers: {} }))) : null;
  const running = app.icu.look(w);
  await pause();
  app.icu.disconnect();
  go();
  await refuses('cancelled', running);
  assert.equal(app.icu.foundFor(w), undefined);
});
test('without a number of its own the app shows and does nothing', async () => {
  const app = await phone(smallStorage(), await pack(''));
  const s = icu();
  assert.equal(app.icu.offered(), false);
  assert.equal(app.icu.connected(), null);
  await app.icu.lookQuietly();
  assert.equal(
    app.icu.comesBack('https://gym.example.com/intervals?code=a&state=b', () => assert.fail()),
    false,
  );
  assert.equal(s.log.length, 0);
});
