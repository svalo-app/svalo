// Made-up days on two or three phones of one person, in a fixed order that chance chose once: cut connections, answers in pages,
// a server that was put back to an older copy, phones that restart. No workout may get lost, and all must agree in the end (rule T1).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { another, smallStorage } from './app.mjs';

// The tries after a failure and other waiting would run into the next made-up day.
const wait = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...more) => (ms >= 1000 ? 0 : wait(f, ms, ...more));

// Node 24 has the locks of a browser. There a tab that dies lets go of its lock (tests/ui/locks.mjs); the phones of this test live in one
// program and could not, so whoever goes on after a restart would take the journal for one of a tab that is still open.
Object.defineProperty(globalThis.navigator, 'locks', { value: undefined, configurable: true });

const sorted = (_, v) =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
    : v;
const text = v => JSON.stringify(v ?? null, sorted);

/** A server with the rules of server/src/sync: its own numbers, a new name for them after it was put back, answers in pages. */
function server(page = 500) {
  let now = { recs: new Map(), rev: 0, name: 'n0' };
  let copy = null;
  let names = 0;
  const record = ({ kind, id, rev, body }) => ({ kind, id, rev, body, by: 'me', at: 1 });
  const push = (session, c, base, own) => {
    const key = `${c.kind}/${c.id}`;
    const old = now.recs.get(key);
    if (!old && !c.body) return { ok: true, rev: 0 };
    if (old && text(old.body) === text(c.body)) {
      own.add(old.rev);
      return { ok: true, rev: old.rev };
    }
    const echo = old?.session === session && old?.base === base;
    if (old && old.rev !== base && !echo && (old.body || base)) return { ok: false, code: 'conflict', current: record(old) };
    now.recs.set(key, { kind: c.kind, id: c.id, body: c.body, rev: ++now.rev, base, session });
    own.add(now.rev);
    return { ok: true, rev: now.rev };
  };
  return {
    has: id => now.recs.get(`workout/${id}`)?.body,
    get rev() {
      return now.rev;
    },
    save() {
      copy = structuredClone(now);
    },
    putBack() {
      if (copy) now = { ...structuredClone(copy), name: `n${++names}` };
    },
    sync(session, { cursor, changes }) {
      const [name, at] = cursor?.split('.') ?? [];
      const known = name === now.name && Number(at) <= now.rev;
      const resend = !!cursor && !known;
      const from = known ? Number(at) : 0;
      const own = new Set();
      const results = changes.map(c => push(session, c, resend ? 0 : c.base, own));
      const news = [...now.recs.values()].filter(r => r.rev > from && (from || r.body)).sort((a, b) => a.rev - b.rev);
      const cut = news.slice(0, page);
      const reached = news.length > page ? cut.at(-1).rev : now.rev;
      const records = cut.filter(r => !own.has(r.rev)).map(record);
      const rest = { gyms: [], notices: 0, proposals: 0 };
      return { v: 1, results, records, cursor: `${now.name}.${reached}.0`, more: reached < now.rev, resend, ...rest };
    },
  };
}

/** Whose phone is asking. What happens to the answer: down = no connection, lost = the server had it, during = something is done here meanwhile. */
let asking;
globalThis.fetch = async (url, o) => {
  const p = asking;
  const { trouble, during } = p;
  p.trouble = p.during = undefined;
  await null;
  if (trouble === 'down') throw new TypeError('no connection');
  if (!url.endsWith('/sync'))
    return { ok: false, status: 404, json: async () => ({ error: { code: 'not_found', message: '' } }) };
  const answer = structuredClone(p.server.sync(p.session, JSON.parse(o.body)));
  if (trouble === 'lost') throw new TypeError('cut off after the server had it');
  during?.();
  return { ok: true, status: 200, json: async () => answer };
};

const free = [];
const taken = [];
let copies = 0;
let phones = 0;
async function open(p) {
  asking = p;
  globalThis.localStorage = p.disk;
  globalThis.indexedDB = undefined;
  p.app = free.pop() ?? (await another(`ways${copies++}`));
  taken.push(p.app);
  await p.app.store.open();
  p.app.account.openAccount();
}
async function phone(server) {
  const p = { server, disk: smallStorage(), session: `s${phones++}` };
  await open(p);
  p.app.store.book.put('account', 'me', { me: { id: 'me', name: 'M' }, cursor: null, notices: 0, proposals: 0 });
  p.app.account.openAccount();
  return p;
}
const sync = async (...list) => {
  for (const p of list) {
    asking = p;
    await p.app.engine.sync();
    await p.app.store.settle();
  }
};
const state = p => p.app.store.S;
const set = kg => ({ kg, n: 5, done: kg });
const workout = (id, ...kg) => ({
  id,
  name: 'Legs',
  start: 1000,
  end: 2000,
  items: [{ id: 'i', ex: 'back-squat', sets: kg.map(set) }],
});
const weights = w => w?.items[0].sets.map(s => s.kg);
const log = (p, w) =>
  p.app.store.update(s => {
    s.mine = [...s.mine, w];
  });
const edit = (p, id, kg) =>
  p.app.store.update(s => {
    s.mine = s.mine.map(w => (w.id === id ? workout(id, ...weights(w), kg) : w));
  });
/** What stands on a phone and what it asks about, by weights. */
const here = (p, id) => [
  weights(state(p).mine.find(w => w.id === id)),
  ...state(p)
    .asides.filter(a => a.other.id === id)
    .map(a => weights(a.other)),
];
/** Back to storage for the next phones. A module that remembers something keeps it by ids that never come again. */
const done = () => free.push(...taken.splice(0));

test('a server put back to an older copy: the newer version of a workout on one phone is not lost to an older one on another', async () => {
  const s = server();
  const [a, b] = [await phone(s), await phone(s)];
  s.save();
  log(a, workout('back1', 1));
  await sync(a, b);
  edit(a, 'back1', 2);
  s.putBack();
  await sync(a, b, a, b);
  const kept = [...here(a, 'back1'), ...here(b, 'back1')].map(String);
  assert.ok(kept.includes('1,2'), `the set of 2 kg is gone, left: ${kept.join(' and ')}`);
  assert.equal(text(state(a).mine), text(state(b).mine));
  done();
});
test('the same with a higher number of the older version: what this phone had is asked about', async () => {
  const s = server();
  const [a, b] = [await phone(s), await phone(s)];
  log(a, workout('back2', 1));
  await sync(a, b);
  s.save();
  edit(a, 'back2', 2);
  await sync(a);
  s.putBack();
  for (const kg of [3, 4, 5]) {
    edit(b, 'back2', kg);
    await sync(b);
  }
  await sync(a);
  assert.deepEqual(here(a, 'back2'), [
    [1, 3, 4, 5],
    [1, 2],
  ]);
  done();
});
test('an answer after such a copy that comes in pages is treated alike on every page', async () => {
  const s = server(1);
  const [a] = [await phone(s)];
  for (const id of ['page1', 'page2', 'page3']) log(a, workout(id, 1));
  await sync(a);
  s.save();
  for (const id of ['page1', 'page2', 'page3']) edit(a, id, 2);
  await sync(a);
  s.putBack();
  await sync(a);
  for (const id of ['page1', 'page2', 'page3']) assert.equal(text(s.has(id)), text(workout(id, 1, 2)), id);
  assert.equal(state(a).asides.length, 0, 'this phone sent the older versions itself, so there is nothing to ask');
  done();
});
test('a new workout deleted while its first sync is under way is deleted everywhere', async () => {
  const s = server();
  const [a, b] = [await phone(s), await phone(s)];
  log(a, workout('gone1', 1));
  a.during = () => a.app.actions.deleteWorkout('gone1');
  await sync(a, b, a, b);
  assert.equal(s.has('gone1') ?? null, null);
  assert.deepEqual([state(a).mine, state(b).mine], [[], []]);
  assert.equal(state(a).trash.length, 1, 'it can still be brought back');
  a.app.actions.bringBack('gone1');
  await sync(a, b);
  assert.deepEqual(here(b, 'gone1'), [[1]]);
  done();
});

const EVERY = [
  ...['log', 'log', 'edit', 'edit', 'edit', 'delete', 'back', 'choose', 'note', 'weight', 'template', 'rename'],
  ...['sync', 'sync', 'sync', 'down', 'lost', 'during', 'restart', 'cut off', 'save', 'put back'],
];
async function day(number) {
  let seed = number * 7919 + 1;
  const chance = n => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const pick = list => list[chance(list.length)];
  const s = server(pick([500, 500, 2, 5]));
  const all = [];
  for (let k = 0; k < 2 + chance(2); k++) all.push(await phone(s));
  /** Every version of a workout that somebody made. False once it was replaced or deleted on purpose. */
  const wanted = new Map();
  const steps = [];
  let n = 0;
  const replaced = w => wanted.set(text(w), false);
  const act = {
    log(p) {
      const w = workout(`d${number}-${n++}`, n);
      log(p, w);
      wanted.set(text(w), true);
    },
    edit(p) {
      const w = pick(state(p).mine);
      if (!w) return;
      edit(p, w.id, 100 + n++);
      replaced(w);
      wanted.set(text(state(p).mine.find(o => o.id === w.id)), true);
    },
    delete(p) {
      const w = pick(state(p).mine);
      if (!w) return;
      p.app.actions.deleteWorkout(w.id);
      replaced(w);
    },
    back(p) {
      const o = pick(state(p).trash);
      if (o) p.app.actions.bringBack(o.workout.id);
    },
    choose(p) {
      const a = pick(state(p).asides);
      if (!a) return;
      const mine = p.app.asides.mineOf(a);
      if (chance(2)) {
        p.app.asides.keepMine(a);
        replaced(a.other);
      } else {
        p.app.asides.takeOther(a);
        replaced(mine);
      }
    },
    note: p =>
      p.app.store.update(o => {
        o.notes['back-squat'] = `note ${n++}`;
      }),
    weight: p =>
      p.app.store.update(o => {
        o.settings.bodyKg = 60 + n++;
      }),
    template: p =>
      p.app.store.update(o => {
        o.templates = [...o.templates, { id: `t${number}-${n++}`, name: 'Plan', items: [{ ex: 'dip', sets: 3 }], made: n }];
      }),
    rename: p =>
      p.app.store.update(o => {
        const one = pick(o.templates);
        o.templates = o.templates.map(t => (t === one ? { ...t, name: `Plan ${n++}` } : t));
      }),
    sync: p => sync(p),
    down(p) {
      p.trouble = 'down';
      return sync(p);
    },
    lost(p) {
      p.trouble = 'lost';
      return sync(p);
    },
    during(p) {
      const what = pick(['log', 'edit', 'edit', 'delete']);
      steps.push(`(${what})`);
      p.during = () => act[what](p);
      return sync(p);
    },
    restart: p => open(p),
    /** The phone goes off right after a set, before anything slow was written. */
    async 'cut off'(p) {
      act.log(p);
      const left = Object.fromEntries(
        Array.from({ length: p.disk.length }, (_, k) => [p.disk.key(k), p.disk.getItem(p.disk.key(k))]),
      );
      await p.app.store.settle();
      p.disk = smallStorage(left);
      await open(p);
    },
    save: () => s.save(),
    'put back': () => s.putBack(),
  };
  for (let k = 0; k < 24; k++) {
    const p = pick(all);
    const what = pick(EVERY);
    steps.push(`${all.indexOf(p)} ${what}`);
    asking = p;
    p.trouble = p.during = undefined;
    await act[what](p);
    await p.app.store.settle();
  }
  const story = `day ${number}: ${steps.join(', ')}`;
  for (const p of all) p.trouble = p.during = undefined;
  let rounds = 0;
  for (let before = -1; before !== s.rev || rounds < 3; rounds++) {
    assert.ok(rounds < 12, `the phones never stop sending. ${story}`);
    before = s.rev;
    await sync(...all);
  }
  const seen = p => {
    const { mine, templates, notes, settings } = state(p);
    const byId = list => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
    return text([byId(mine), byId(templates), notes, settings.bodyKg]);
  };
  for (const p of all) {
    assert.equal(seen(p), seen(all[0]), `the phones differ. ${story}`);
    assert.deepEqual(p.app.store.book.left, { waiting: 0, refused: 0 }, `something still waits. ${story}`);
    for (const w of state(p).mine) assert.equal(text(s.has(w.id)), text(w), `the server has another version. ${story}`);
  }
  const left = new Set(all.flatMap(p => [...state(p).mine, ...state(p).asides.map(a => a.other)]).map(text));
  for (const [w, is] of wanted) if (is) assert.ok(left.has(w), `lost ${w}. ${story}`);
  done();
}
// DAYS=5000 node --test tests/sync-ways.test.mjs tries more of them.
const DAYS = Number(process.env.DAYS ?? 200);
test('made-up days on two or three phones: nothing gets lost and all agree in the end', async () => {
  for (let k = 1; k <= DAYS; k++) await day(k);
});
