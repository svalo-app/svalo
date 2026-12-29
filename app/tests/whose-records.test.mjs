// What a phone keeps, and whose it is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { another, done, item, L, olderPhone, smallStorage } from './app.mjs';
import { phone, server, sync } from './server.mjs';

const KINDS = ['workout', 'template', 'note', 'favourite', 'settings', 'gym', 'own', 'run'];
globalThis.sessionStorage = smallStorage();
globalThis.location = { origin: 'https://gym.example', hash: '', pathname: '/', search: '' };
const workout = (id, more = {}) => ({
  id,
  name: 'W',
  start: 1e12,
  end: 1e12 + 6e5,
  items: [item('back-squat', done(100, 5))],
  ...more,
});
const OWN = { id: 'own-abcdef1', name: 'My lift', load: 'barbell', needs: [], muscles: { chest: 1 }, note: 'after my surgery' };
/** The stand-in server, which also lets somebody in by a code. */
const doors = (s, me, token) => {
  const f = async (url, o) => {
    if (url.endsWith('/pair/finish')) return { ok: true, status: 200, json: async () => ({ me, token }) };
    if (url.endsWith('/signout')) return { ok: true, status: 200, json: async () => ({}) };
    return s(url, o);
  };
  return f;
};

test('runs, own exercises, body weight and deleted workouts of the last person are not handed to the next without a question', async () => {
  const s = server({ kinds: KINDS });
  globalThis.fetch = s;
  const a = await phone();
  a.store.update(o => {
    o.settings.bodyKg = 93;
    o.settings.running = { ...o.settings.running, on: true, week: { 1: { kind: 'easy' } } };
    o.own = [OWN];
    o.runs = [{ id: 'run-2026-12-20', at: 1.76e12, kind: 'long', usual: '2026-12-20' }];
    o.trash = [{ at: Date.now(), workout: workout('gone') }];
  });
  await a.account.signOut(false);
  const s2 = server({ kinds: KINDS });
  s2.put('settings', 'me', { bodyKg: 61 }); // the next person's account
  globalThis.fetch = doors(s2, { id: 'new', name: 'N' }, 'T');
  await a.account.pair('AAAA-BBBB');
  await a.engine.sync();
  const sent = Object.fromEntries([...s2.records].map(([k, r]) => [k, r.body]));
  assert.ok(a.account.undecided(), 'the question whose this is');
  assert.ok(!sent['own/own-abcdef1'] && !sent['run/run-2026-12-20'] && sent['settings/me'].bodyKg === 61);
});

test('signing out (keeping) and in again as the same person does not bring back what the other phone deleted or undo its changes', async () => {
  const s = server({ kinds: KINDS });
  globalThis.fetch = s;
  const [a, b] = [await phone(), await phone()];
  a.store.update(o => {
    o.mine = [workout('w1'), workout('w2', { start: 1.1e12, end: 1.1e12 + 6e5 })];
    o.notes = { dip: 'old' };
    o.settings.bodyKg = 90;
  });
  await sync(a, b);
  globalThis.fetch = doors(s, { id: 'me', name: 'M' }, 'T');
  await a.account.signOut(false);
  b.store.update(o => {
    o.mine = o.mine.filter(w => w.id !== 'w1');
    o.notes = { dip: 'new, elbows in' };
    o.settings.bodyKg = 80;
  });
  await sync(b);
  await a.account.pair('AAAA-BBBB');
  await sync(a, b);
  assert.deepEqual(
    [b.store.S.mine.map(w => w.id), b.store.S.notes.dip, b.store.S.settings.bodyKg],
    [['w2'], 'new, elbows in', 80],
  );
});
test('a workout deleted without a connection stays deleted after signing out and in again', async () => {
  const s = server({ kinds: KINDS });
  globalThis.fetch = s;
  const a = await phone();
  a.store.update(o => {
    o.mine = [workout('w1')];
  });
  await sync(a);
  a.store.update(o => {
    o.mine = [];
  });
  globalThis.fetch = doors(s, { id: 'me', name: 'M' }, 'T');
  await a.account.signOut(false);
  await a.account.pair('AAAA-BBBB');
  await sync(a);
  assert.equal(a.store.S.mine.length, 0);
});

test('one start without the database does not overwrite the Home gym and its equipment', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('off');
  };
  globalThis.localStorage = smallStorage();
  const idb = new IDBFactory();
  const start = async (db, n) => {
    globalThis.indexedDB = db;
    const app = await another(`c${n}`);
    await app.store.open();
    olderPhone(app);
    return app;
  };
  const a = await start(idb, 1);
  a.edit('home', 'part', 'rack', 'here');
  a.edit('home', 'empty', 'hack-squat', 40);
  a.store.update(o => {
    o.mine = [workout('w1')];
  });
  await a.store.settle();
  const refuses = {
    open: () => {
      const r = {};
      setTimeout(() => {
        r.error = new Error('busy');
        r.onerror?.();
      });
      return r;
    },
  };
  const b = await start(refuses, 2);
  assert.equal(b.store.S.mine.length, 0, 'an empty app this once');
  await b.store.settle();
  const c = await start(idb, 3);
  globalThis.indexedDB = undefined;
  const home = c.store.S.gyms.find(g => g.id === 'home');
  assert.deepEqual([home.answers.rack, home.empty], ['here', { 'hack-squat': 40 }]);
});

test('a backup never replaces what is here on a phone without workouts', async () => {
  globalThis.fetch = server({ kinds: KINDS });
  const a = await phone();
  a.store.update(o => {
    o.notes = { dip: 'mine' };
    o.own = [{ ...OWN, name: 'New name' }];
    o.runs = [{ id: 'run-2026-12-20', at: 1.76e12, kind: 'none', usual: '2026-12-20' }];
  });
  a.edit('home', 'part', 'rack', 'here');
  const rec = (kind, id, body) => ({ kind, id, v: 1, body });
  a.store.restore([
    rec('note', 'dip', { text: 'old' }),
    rec('own', OWN.id, OWN),
    rec('gym', 'home', { id: 'home', name: 'Home', private: true, answers: {}, bars: [], empty: {}, ratio: {} }),
  ]);
  const { S } = a.store;
  assert.deepEqual([S.notes.dip, S.own[0].name, S.gyms.find(g => g.id === 'home').answers.rack], ['mine', 'New name', 'here']);
});

test('the changes to a shared gym that nobody has seen yet are not cut off at 200', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('off');
  };
  const a = await phone();
  for (let k = 0; k < 230; k++) a.edit('hall', 'empty', `p${k}`, k + 1);
  assert.equal(a.store.S.edits.filter(e => !e.sent).length, 230);
});
test('a second change in the same field while the first is on its way is sent too', async () => {
  const s = server({ kinds: KINDS });
  const a = await phone();
  let gym = { id: 'hall', name: 'Hall', answers: {}, bars: [], empty: {}, ratio: {}, rev: 4 };
  let go;
  const wait = new Promise(r => (go = r));
  let posts = 0;
  globalThis.fetch = async (url, o) => {
    if (!url.endsWith('/edits')) return s(url, o);
    const { edits } = JSON.parse(o.body);
    if (!posts++) await wait;
    for (const e of edits) gym = { ...gym, empty: { ...gym.empty, [e.key]: e.to } };
    return { ok: true, status: 200, json: async () => ({ results: edits.map(() => ({ ok: true })), gym }) };
  };
  a.edit('hall', 'empty', 'hack-squat', 4);
  const run = a.engine.sync();
  while (!posts) await new Promise(r => setTimeout(r, 5));
  a.edit('hall', 'empty', 'hack-squat', 45);
  go();
  await run;
  await a.engine.sync();
  const here = a.store.S.gyms.find(g => g.id === 'hall').empty['hack-squat'];
  assert.deepEqual([here, gym.empty['hack-squat']], [45, 45]);
});

test('taking a change over from Hevy keeps the sets Hevy never got', async () => {
  const { hevy, load } = L;
  const AT = Date.UTC(2026, 11, 1, 17);
  const names = [{ id: 'T-B', title: 'Bench Press (Barbell)' }];
  const known = hevy.namesThere(names);
  const mine = {
    id: 'a',
    name: 'Push',
    start: AT,
    end: AT + 36e5,
    gym: 'hall',
    items: [
      { id: 'i1', ex: 'bench-press', sets: [done(80, 8), { ...done(90, 3), down: true }] },
      { id: 'i2', ex: 'own-abcdef1', sets: [done(20, 12)] },
    ],
  };
  const body = hevy.toHevy(mine, ex => hevy.there(ex, known, {}));
  const w = { ...mine, hevy: { id: 'h1', seen: hevy.printThere(body), mine: hevy.printHere(mine), sent: true } };
  // In Hevy only the title is corrected.
  const theirs = {
    id: 'h1',
    ...body,
    title: 'Push day',
    exercises: body.exercises.map(e => ({ ...e, title: 'Bench Press (Barbell)' })),
  };
  const c = hevy.compare([theirs], [], [w], new Set());
  assert.equal(c.changed.length, 1);
  const now = hevy.updated(c.changed[0].mine, theirs, load.link(hevy.fromHevy([theirs])));
  assert.equal(now.items.flatMap(i => i.sets).length, 3);
});

test('the same table of Strong opened again in another time zone doubles nothing', async () => {
  const csv =
    'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Weight Unit,Reps\n2026-03-02 18:00:00,Push,45m,Bench Press (Barbell),1,80,kg,8\n2026-03-04 18:00:00,Push,45m,Bench Press (Barbell),1,82,kg,8\n';
  globalThis.fetch = async () => {
    throw new TypeError('off');
  };
  const a = await phone();
  const was = process.env.TZ;
  const load = async tz => {
    process.env.TZ = tz;
    new Date().getTimezoneOffset();
    const o = await a.load.readFiles([new File([csv], 'strong.csv')]);
    const p = a.load.plan(o, a.load.link(o), 'kg', 'hall');
    a.load.keep(p.workouts);
  };
  await load('Europe/Prague');
  assert.equal(a.store.S.mine.length, 2);
  await load('Europe/London');
  if (was === undefined) delete process.env.TZ;
  else process.env.TZ = was;
  assert.equal(a.store.S.mine.length, 2);
});

test('"cancel" when somebody else signed in leaves the yes to Google\'s backup', async () => {
  const s = server({ kinds: KINDS });
  globalThis.fetch = s;
  const a = await phone();
  a.store.update(o => {
    o.mine = [workout('w1')];
    o.settings.cloud = 'yes';
  });
  await sync(a);
  a.account.note({ out: true });
  globalThis.fetch = doors(s, { id: 'new', name: 'N' }, 'T');
  await a.account.pair('AAAA-BBBB');
  assert.ok(a.account.undecided());
  await a.account.undecide();
  assert.equal(a.store.S.settings.cloud, 'yes');
});

test('a phone that starts from its older copy and signs in does not undo what is newer in the account', async () => {
  const s = server({ kinds: KINDS });
  s.put('workout', 'w1', workout('w1'));
  s.put('workout', 'w1', null); // deleted since the copy was made
  s.put('note', 'dip', { text: 'new' });
  const gone = { ...s.records.get('workout/w1') };
  const real = doors(s, { id: 'me', name: 'M' }, 'T');
  globalThis.fetch = async (url, o) => {
    if (url.startsWith('/api/records/deleted'))
      return { ok: true, status: 200, json: async () => ({ deleted: [gone], more: false }) };
    // An answer from the start leaves deletions out, and what is new to it comes back (store.rs).
    if (url === '/api/sync' && !JSON.parse(o.body).cursor) s.records.delete('workout/w1');
    return real(url, o);
  };
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const a = await another('b3');
  const rec = (kind, id, body) => ({ kind, id, v: 1, body });
  await a.store.open(async () => [
    rec('workout', 'w1', workout('w1')),
    rec('workout', 'w2', workout('w2', { start: 1.1e12, end: 1.1e12 + 6e5 })),
    rec('note', 'dip', { text: 'old' }),
    rec('note', 'squat', { text: 'old' }),
  ]);
  a.store.update(o => {
    o.notes = { ...o.notes, squat: 'typed just now' };
  });
  a.account.openAccount();
  s.put('note', 'squat', { text: 'there' });
  await a.account.pair('AAAA-BBBB');
  await sync(a);
  assert.deepEqual(
    a.store.S.mine.map(w => w.id),
    ['w2'],
  );
  assert.ok(!s.records.has('workout/w1') && s.records.get('workout/w2').body);
  assert.deepEqual([s.records.get('note/dip').body.text, s.records.get('note/squat').body.text], ['new', 'typed just now']);
});

test('the copy on the phone is also made for somebody who has templates and runs, but no workout yet', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('off');
  };
  globalThis.localStorage = smallStorage();
  await L.store.open();
  olderPhone(L);
  L.store.update(o => {
    o.mine = [];
    o.templates = [{ id: 't', name: 'Legs', items: [], made: 1 }];
    o.runs = [{ id: 'run-2026-12-20', at: 1.76e12, kind: 'long' }];
  });
  const written = [];
  await L.keepCopy(async t => void written.push(t));
  assert.equal(written.length, 1);
});

test('"Delete everything" after signing out never deletes anything in the account', async () => {
  const s = server({ kinds: KINDS });
  globalThis.fetch = s;
  const a = await phone();
  a.store.update(o => {
    o.mine = [workout('w1')];
    o.notes = { dip: 'x' };
  });
  await sync(a);
  globalThis.fetch = doors(s, { id: 'me', name: 'M' }, 'T');
  await a.account.signOut(false);
  a.account.forgetSignIn(); // what deleteAll() does first
  a.store.resetAll();
  await a.account.pair('AAAA-BBBB');
  await sync(a);
  assert.ok(s.records.get('workout/w1').body && s.records.get('note/dip').body);
  assert.equal(a.store.S.mine.length, 1);
});
test('somebody else signs in and keeps what is here: it goes to them as new, and nothing of their own is deleted', async () => {
  const s = server({ kinds: KINDS });
  globalThis.fetch = s;
  const a = await phone();
  a.store.update(o => {
    o.mine = [workout('w1'), workout('w2')];
  });
  await sync(a);
  globalThis.fetch = doors(s, { id: 'me', name: 'M' }, 'T');
  await a.account.signOut(false);
  a.store.update(o => {
    o.mine = o.mine.filter(w => w.id !== 'w2');
  });
  const s2 = server({ kinds: KINDS });
  s2.put('workout', 'w2', workout('w2', { name: 'Theirs' }));
  globalThis.fetch = doors(s2, { id: 'new', name: 'N' }, 'T2');
  await a.account.pair('AAAA-BBBB');
  a.account.decide('keep');
  await sync(a);
  assert.deepEqual(
    ['w1', 'w2'].map(i => s2.records.get(`workout/${i}`).body?.name),
    ['W', 'Theirs'],
  );
});
test('a new phone where only a gym was picked asks nobody whose this is', async () => {
  const s = server({ kinds: KINDS });
  const a = await phone();
  globalThis.fetch = doors(s, { id: 'me', name: 'M' }, 'T');
  a.store.update(o => {
    o.gymId = 'hall';
    o.settings.theme = 'dark';
  });
  await a.account.signOut(false);
  globalThis.fetch = doors(server({ kinds: KINDS }), { id: 'new', name: 'N' }, 'T2');
  await a.account.pair('AAAA-BBBB');
  assert.equal(a.account.undecided(), null);
});
