// Where features meet: a run in the legs and a training with others, exercises of one's own with a movement, and deleting everything while all of it is in use.
import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { another, smallStorage } from './app.mjs';
import { on, roomServer } from './rooms.mjs';

const ORIGIN = 'https://gym.example';
globalThis.location = new URL(`${ORIGIN}/`);
globalThis.document ??= { hidden: false, addEventListener() {} };
globalThis.addEventListener ??= () => {};
const realFetch = globalThis.fetch;
const HOUR = 36e5;
const DAY = 24 * HOUR;
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(what, f, ms = 8000) {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) assert.fail(`did not happen: ${what}`);
    await wait(10);
  }
}
const OWN = {
  id: 'own-abcdef123',
  name: 'Meadows row',
  load: 'plates',
  sides: true,
  needs: [['t-bar']],
  muscles: { lats: 0.95 },
  like: 't-bar-row',
  note: 'MINE',
  asked: 'message-1234',
  move: { svalo: 'movement', v: 1, name: 'SECRET movement', like: 't-bar-row' },
};
const squats = {
  name: 'Legs',
  regions: [],
  items: [
    { ex: 'back-squat', sets: 4 },
    { ex: 'leg-press', sets: 4 },
  ],
};
let web;
let n = 0;
const phones = [];
/** One phone. storage: what an earlier start of the app left there. */
async function phone(name, { storage = smallStorage(), signedIn = false } = {}) {
  globalThis.localStorage = storage;
  globalThis.indexedDB = undefined;
  const app = await another(`meets${n++}`);
  const go =
    f =>
    (...a) =>
      on(name, () => f(...a));
  await go(async () => {
    await app.store.open();
    if (signedIn) {
      app.store.book.put('account', 'me', { me: { id: name, name }, cursor: null, notices: 0, proposals: 0, token: 'TOKEN' });
      app.account.openAccount();
      app.api.speakAs(null);
    }
    app.room.startRooms();
  })();
  const x = { ...app, name, storage, go, S: () => app.store.S, change: f => go(() => app.store.update(f))() };
  phones.push(x);
  return x;
}
beforeEach(() => {
  web = roomServer(ORIGIN);
  globalThis.fetch = web.fetch;
});
afterEach(() => {
  for (const x of phones.splice(0)) if (x.S().live) x.change(s => void delete s.live.together?.link);
});
after(() => {
  globalThis.fetch = realFetch;
  setTimeout(() => process.exit(), 300).unref();
});
const sorted = v =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(
        Object.keys(v)
          .sort()
          .map(k => [k, sorted(v[k])]),
      )
    : v;
/** Everything a person can have, as records. The gyms every phone starts with are not theirs. */
const records = x =>
  x
    .split(x.S())
    .filter(p => p.kind !== 'shared_gym' && p.id !== 'home')
    .map(p => [p.kind, p.id, JSON.stringify(p.body, (_, v) => sorted(v))])
    .sort();
const long = { kind: 'long' };
const ran = (x, back = 0) => {
  x.change(s => {
    s.settings.running.on = true;
  });
  x.go(() => x.runs.addRun(x.running.dayOf(Date.now() - back * DAY), long))();
};
const sets = (x, id) => x.turns.placeOf(x.S().live, id).workout.items.map(i => i.sets.length);

test('legs tired from a run: the note comes before a workout alone, and whoever trains along does the same sets', async () => {
  const a = await phone('Ana');
  ran(a);
  a.go(() => a.actions.start(squats))();
  assert.deepEqual([a.S().live, a.nav.top().at], [null, 'legs']);
  a.go(() => a.actions.start({ ...squats, items: a.legs.halfLegs(squats.items) }, false, true))();
  a.go(() => a.actions.invite([{ id: 'p', name: 'Petr' }]))();
  assert.deepEqual(
    [sets(a, 'me'), sets(a, 'p')],
    [
      [2, 2],
      [2, 2],
    ],
  );
  a.go(() => a.actions.finish())();
});
test('a training with others starts at once, also with tired legs, and a run is nobody else’s business', async () => {
  const a = await phone('Ana', { signedIn: true });
  ran(a);
  a.change(s => {
    s.settings.running.race = { day: a.running.dayOf(Date.now() + 3 * DAY) };
  });
  a.go(() => a.actions.startWith(squats, [{ id: 'p', name: 'Petr' }]))();
  assert.deepEqual([sets(a, 'me'), sets(a, 'p'), a.nav.top().at], [[4, 4], [4, 4], 'workout']);
  await a.go(() => a.room.openRoom())();
  await until('Ana is in the room', () => web.rooms.get(a.S().live.together.link.room)?.phones.size === 1);
  // Whole words: an id made by chance may hold "run".
  assert.doesNotMatch(a.shared.textOf(a.S().live.together.link), /"(run|running|race|long)"/);
});
test('a workout with an exercise of one’s own that has a movement goes by link without the movement', async () => {
  const [a, b] = [await phone('Ana'), await phone('Bob')];
  a.change(s => {
    s.own = [structuredClone(OWN)];
  });
  const template = {
    name: 'Back',
    items: [
      { ex: OWN.id, sets: 3 },
      { ex: 'dip', sets: 2 },
    ],
  };
  const link = a.link.templateLink(template, { words: true });
  assert.ok(link.length < 2000);
  assert.ok(b.received.take(link));
  const got = b.link.readTemplate(link.split('#')[1]);
  assert.equal(got.own.length, 1);
  assert.deepEqual(
    ['move', 'asked'].filter(k => k in got.own[0]),
    [],
  );
  assert.notEqual(got.own[0].id, OWN.id);
  assert.deepEqual([got.own[0].name, got.own[0].from, got.unknown], ['Meadows row', 'link', 0]);
});

/** A phone where all of it is in use: a training with another phone, runs, a race, own exercises, a plan, notes and a gym. */
async function full() {
  const a = await phone('Ana', { signedIn: true });
  ran(a);
  const at = Date.now() - 3 * DAY;
  a.change(s => {
    s.own = [structuredClone(OWN)];
    s.settings.running.week = { 7: { kind: 'long' } };
    s.settings.running.race = { day: a.running.dayOf(Date.now() + 30 * DAY), back: 'both' };
    s.settings.bodyKg = 66;
    s.notes = { [OWN.id]: 'SECRET note' };
    s.favourites = [OWN.id, 'dip'];
    s.templates = [{ id: 't-secret-1', name: 'SECRET plan', made: 1, items: [{ ex: OWN.id, sets: 3 }] }];
    s.gyms = [
      ...s.gyms,
      { id: 'cellar', name: 'SECRET cellar', private: true, answers: { 't-bar': 'here' }, bars: [], empty: {}, ratio: {} },
    ];
    s.gymId = 'cellar';
    s.mine = [
      {
        id: 'w-secret-1',
        name: 'SECRET',
        start: at,
        end: at + HOUR,
        gym: 'cellar',
        items: [{ id: 'i', ex: OWN.id, sets: [{ kg: 40, n: 8, done: at + 1 }] }],
      },
    ];
    s.buddies = [{ id: 'p', name: 'SECRET Petr', at, past: [] }];
  });
  a.go(() => a.actions.startWith({ name: 'Back', regions: [], items: [{ ex: OWN.id, sets: 3 }] }, []))();
  a.go(() => a.actions.invite([]))();
  await a.go(() => a.room.openRoom())();
  const b = await phone('Bob');
  await until('the room is there', () => web.rooms.get(a.S().live.together.link.room)?.phones.size === 1);
  assert.ok(b.received.take(a.room.roomLink(a.S().live.together.link)));
  const got = await b.go(() => b.room.peek(b.received.received()))();
  b.go(() => b.room.join(got, 'Bob'))();
  await until('Ana sees Bob', () => a.S().live.together.people.length === 1);
  a.go(() => a.actions.tick())();
  const { me } = a.S().live.together.link;
  await until('Ana’s set reaches Bob', () => b.turns.placeOf(b.S().live, me).workout.items[0].sets[0].done);
  return { a, b };
}
test('deleting everything while all of it is in use leaves nothing, here or after the next start', async () => {
  const { a, b } = await full();
  const me = a.S().live.together.link.me;
  a.go(() => a.store.resetAll())();
  const kept = new Set(['settings', 'device']);
  assert.deepEqual(
    records(a).filter(([kind]) => !kept.has(kind)),
    [],
  );
  assert.deepEqual([a.S().live, a.S().settings.running, a.S().gymId], [null, a.running.NOT_RUNNING, '']);
  assert.equal(a.exercise(OWN.id).own, undefined, 'nothing of it is drawn any more');
  assert.equal(a.runs.tiredNow(), null);
  assert.equal(a.go(() => a.runs.askAboutLegs(squats))(), false);
  await a.store.settle();
  let left = '';
  for (let k = 0; k < a.storage.length; k++) left += a.storage.getItem(a.storage.key(k));
  assert.doesNotMatch(left, /SECRET|Meadows|abcdef123/);
  const again = await phone('Ana', { storage: a.storage });
  assert.deepEqual(
    records(again).filter(([kind]) => !kept.has(kind)),
    [],
  );
  // Bob trains on, with Ana's set and her exercise.
  b.go(() => b.store.update(() => b.turns.giveTurn(b.S().live, 'me')))();
  b.go(() => b.actions.tick())();
  assert.equal(b.turns.placeOf(b.S().live, me).workout.items[0].sets.filter(s => s.done).length, 1);
  b.go(() => b.actions.finish())();
  assert.deepEqual([b.S().mine.length, b.S().own.map(o => o.name)], [1, ['Meadows row']]);
});
test('taken back, everything is there again, and the training goes on together', async () => {
  const { a, b } = await full();
  const before = records(a);
  const old = a.go(() => a.store.resetAll())();
  await wait(50);
  a.go(() => a.store.restoreAll(old))();
  assert.deepEqual(records(a), before);
  assert.equal(a.exercise(OWN.id).name, 'Meadows row');
  assert.ok(a.runs.tiredNow());
  b.go(() => b.store.update(() => b.turns.giveTurn(b.S().live, 'me')))();
  b.go(() => b.actions.tick())();
  const bob = b.S().live.together.link.me;
  await until('Bob’s set reaches Ana', () => a.turns.placeOf(a.S().live, bob).workout.items[0].sets[0].done);
  await a.store.settle();
  const again = await phone('Ana', { storage: a.storage });
  assert.deepEqual(
    records(again)
      .filter(([kind]) => kind !== 'live')
      .sort(),
    records(a)
      .filter(([kind]) => kind !== 'live')
      .sort(),
  );
});

test('what lies beside the records goes as well, but only when nobody can take it back any more', async t => {
  const src = f => JSON.stringify(fileURLToPath(new URL(`../src/${f}`, import.meta.url)));
  const { outputFiles } = await build({
    stdin: {
      contents: `export * as store from ${src('shared/store.ts')}; export { deleteAll } from ${src('settings/deleteAll.ts')};`,
      resolveDir: '/',
    },
    bundle: true,
    write: false,
    format: 'esm',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    define: { __SHELL__: 'false', __WORKSHOP__: 'true' },
    logLevel: 'error',
  });
  const { store, deleteAll } = await import(
    `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
  );
  // svalo-body: the picture of the body beside the home page.
  const beside = ['svalo-workshop-1', 'svalo-workshop-in', 'svalo-workshop-1-for', 'svalo-body'];
  const left = () => beside.filter(k => localStorage.getItem(k) !== null);
  const fill = () => {
    for (const k of beside) localStorage.setItem(k, '{"name":"SECRET movement"}');
  };
  globalThis.localStorage = smallStorage();
  await store.open();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  fill();
  store.update(s => {
    s.own = [structuredClone(OWN)];
  });
  deleteAll();
  assert.deepEqual([store.S.own.length, left().length], [0, 4]);
  store.toast.undo();
  t.mock.timers.tick(20_000);
  assert.deepEqual([store.S.own.length, left().length], [1, 4], 'taken back');
  deleteAll();
  t.mock.timers.tick(20_000);
  assert.deepEqual([store.S.own.length, left()], [0, []]);
});
