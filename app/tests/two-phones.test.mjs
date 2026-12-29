// What two phones change at the same time, and what an older version left out.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { another, done, item, smallStorage } from './app.mjs';

/** The rules of docs/api.md for /sync, and shared gyms that take a name. */
function server() {
  const recs = new Map();
  let rev = 0;
  const gym = { id: 'hall', rev: 1, name: 'Hall', removed: false, answers: {}, bars: [], empty: {}, ratio: {} };
  const f = async (url, o) => {
    const b = JSON.parse(o.body);
    let a;
    if (url === '/api/sync') {
      const own = new Set();
      const results = b.changes.map(c => {
        const key = `${c.kind}/${c.id}`;
        const now = recs.get(key);
        if (now && now.rev !== c.base) return { ok: false, code: 'conflict', current: now };
        recs.set(key, { kind: c.kind, id: c.id, rev: ++rev, body: c.body, by: 'me', at: rev });
        own.add(rev);
        return { ok: true, rev };
      });
      const from = Number(b.cursor ?? 0);
      a = {
        v: 1,
        results,
        records: [...recs.values()].filter(r => r.rev > from && !own.has(r.rev)),
        gyms: from < gym.rev ? [gym] : [],
        cursor: String(rev),
        more: false,
        resend: false,
        notices: 0,
        proposals: 0,
      };
    } else {
      const results = b.edits.map(e => {
        if (e.field === 'name') gym.name = e.to;
        else if (e.to === null) delete gym.answers[e.key];
        else gym.answers[e.key] = e.to;
        return { ok: true };
      });
      gym.rev = ++rev;
      a = { results, gym };
    }
    a = structuredClone(a);
    await f.meanwhile?.(url);
    return { ok: true, status: 200, json: async () => a };
  };
  return Object.assign(f, { recs, gym });
}
let n = 0;
async function phone(from = another, storage = smallStorage(), fresh = true) {
  globalThis.localStorage = storage;
  globalThis.indexedDB = undefined;
  const app = await from(`rec${n++}`);
  await app.store.open();
  if (fresh) app.store.book.put('account', 'me', { me: { id: 'me', name: 'M' }, cursor: null, notices: 0, proposals: 0 });
  app.account.openAccount();
  await app.store.settle();
  return app;
}
const run = { id: 'run-2026-12-28', at: 1798455600000, kind: 'long', usual: '2026-12-28' };

test('what an older version left out is asked for once after the update, and nothing deleted comes back', async () => {
  const f = (globalThis.fetch = server());
  const a = await phone();
  const w = { id: 'w', name: 'Legs', start: 1000, end: 2000, items: [item('back-squat', done(80, 8))] };
  a.store.update(s => {
    s.runs = [run];
    s.mine = [w];
  });
  await a.engine.sync();
  // An early version took in the workout, dropped the run, and went on; its account says nothing about kinds.
  const disk = smallStorage({
    'svalo:workout/w': JSON.stringify({ kind: 'workout', id: 'w', v: 1, body: w, rev: f.recs.get('workout/w').rev }),
    'svalo:account/me': JSON.stringify({
      kind: 'account',
      id: 'me',
      v: 1,
      body: {
        me: { id: 'me', name: 'M' },
        cursor: String(Math.max(...[...f.recs.values()].map(r => r.rev))),
        notices: 0,
        proposals: 0,
      },
    }),
  });
  a.store.update(s => {
    s.mine = [];
  });
  await a.engine.sync();
  const b = await phone(another, disk, false);
  await b.engine.sync();
  assert.deepEqual([b.store.S.runs.map(r => r.id), b.store.S.mine], [[run.id], []]);
  assert.ok(b.account.signedIn().kinds.includes('run'));
  const asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = (u, o) => {
    asked.push(JSON.parse(o.body).cursor);
    return real(u, o);
  };
  await b.engine.sync();
  assert.ok(asked.length && asked.every(Boolean), 'only once');
});
test('the usual week of runs, the path and the plates set on one phone stay when the other changed any setting offline', async () => {
  globalThis.fetch = server();
  const [a, b] = [await phone(), await phone()];
  await a.engine.sync();
  await b.engine.sync();
  await a.engine.sync();
  a.store.update(s => {
    s.settings.bodyKg = 71;
  });
  await a.engine.sync();
  await b.engine.sync();
  a.store.update(s => {
    s.settings.running = { ...s.settings.running, on: true, week: { 1: { kind: 'long' } }, race: { day: '2027-05-02' } };
    s.settings.plates = { on: true, kinds: { home: [20, 10] } };
  });
  await a.engine.sync();
  b.store.update(s => {
    s.gymId = 'home';
  });
  await b.engine.sync();
  await a.engine.sync();
  assert.deepEqual(
    [a.store.S.settings.running.on, a.store.S.settings.running.race, a.store.S.settings.plates.on, a.store.S.gymId],
    [true, { day: '2027-05-02' }, true, 'home'],
  );
});
test('a second change to a shared gym while the first is on its way is not lost', async () => {
  const f = (globalThis.fetch = server());
  const a = await phone();
  await a.engine.sync();
  const E = a;
  E.edit('hall', 'name', '', 'Hall n');
  f.meanwhile = async url => {
    if (url.includes('edits')) {
      f.meanwhile = null;
      E.edit('hall', 'name', '', 'Hall two');
    }
  };
  await a.engine.sync();
  await a.engine.sync();
  assert.deepEqual([a.store.S.gyms.find(g => g.id === 'hall').name, f.gym.name], ['Hall two', 'Hall two']);
});
const own = { id: 'own-abcdef123', name: 'Sled push', load: 'plates', needs: [], muscles: { quads: 1 } };
test('an own exercise removed on one phone keeps its name when the other has just logged it', async () => {
  globalThis.fetch = server();
  const [a, b] = [await phone(), await phone()];
  a.store.update(s => {
    s.own = [own];
  });
  await a.engine.sync();
  await b.engine.sync();
  b.store.update(s => {
    s.mine = [{ id: 'w', name: 'Legs', start: 1000, end: 2000, items: [item(own.id, done(80, 8))] }];
  });
  a.made.removeOwn(own.id);
  await a.engine.sync();
  await b.engine.sync();
  await a.engine.sync();
  assert.deepEqual(
    [a, b].map(p => p.exercise(own.id).name),
    ['Sled push', 'Sled push'],
  );
});
test('a movement given to an own exercise on one phone survives another change of it on the other', async () => {
  globalThis.fetch = server();
  const [a, b] = [await phone(), await phone()];
  a.store.update(s => {
    s.own = [{ ...own, other: { name: 'Sled', gyms: ['home'] } }];
  });
  await a.engine.sync();
  await b.engine.sync();
  a.made.change(own.id, o => ({ ...o, move: { svalo: 'movement', v: 1, name: 'Sled', like: 'x' }, note: 'low' }));
  b.made.setOther(own.id, 'hall', true);
  await a.engine.sync();
  await b.engine.sync();
  await a.engine.sync();
  const o = a.store.S.own[0];
  assert.deepEqual([!!o.move, o.note, o.other.gyms], [true, 'low', ['home', 'hall']]);
});
test('control: a phone of the same version gets the run', async () => {
  globalThis.fetch = server();
  const [a, b] = [await phone(), await phone()];
  a.store.update(s => {
    s.runs = [run];
  });
  await a.engine.sync();
  await b.engine.sync();
  assert.deepEqual(
    b.store.S.runs.map(r => r.id),
    [run.id],
  );
});
test('a change to a shared gym that is taken back while it is on its way is taken back on the server too', async () => {
  const f = (globalThis.fetch = server());
  const a = await phone();
  await a.engine.sync();
  a.edit('hall', 'name', '', 'Wrong');
  f.meanwhile = async url => {
    if (url.includes('edits')) {
      f.meanwhile = null;
      a.edit('hall', 'name', '', 'Hall');
    }
  };
  await a.engine.sync();
  await a.engine.sync();
  assert.deepEqual([a.store.S.gyms.find(g => g.id === 'hall').name, f.gym.name], ['Hall', 'Hall']);
});
test('bands added on two phones are kept from both, beside other settings', async () => {
  globalThis.fetch = server();
  const [a, b] = [await phone(), await phone()];
  a.store.update(s => {
    s.settings.bodyKg = 70;
  });
  await a.engine.sync();
  await b.engine.sync();
  a.store.update(s => {
    s.settings.bands = [{ id: 'red', name: 'Red' }];
    s.settings.weight = 'side';
  });
  b.store.update(s => {
    s.settings.bands = [{ id: 'blue', name: 'Blue' }];
    s.settings.bodyKg = 71;
  });
  await a.engine.sync();
  await b.engine.sync();
  await a.engine.sync();
  await b.engine.sync();
  for (const p of [a, b]) {
    assert.deepEqual(p.store.S.settings.bands.map(o => o.id).sort(), ['blue', 'red']);
    assert.deepEqual([p.store.S.settings.bodyKg, p.store.S.settings.weight], [71, 'side']);
  }
});

test('own bands that no longer come along stay at home on both phones', async () => {
  globalThis.fetch = server();
  const [a, b] = [await phone(), await phone()];
  const along = (p, v) => p.store.update(s => void (s.settings.myBands = v));
  along(a, true);
  for (const p of [a, b, a]) await p.engine.sync();
  assert.equal(b.store.S.settings.myBands, true);
  along(a, false);
  for (const p of [a, b, b, a]) await p.engine.sync();
  assert.deepEqual([a.store.S.settings.myBands, b.store.S.settings.myBands], [false, false]);
});
test('no switch takes a setting away: on the other phone a missing one changes nothing', () => {
  const src = new URL('../src/', import.meta.url);
  for (const f of readdirSync(src, { recursive: true }).filter(f => /\.tsx?$/.test(f)))
    for (const [, k] of readFileSync(new URL(f.replaceAll('\\', '/'), src), 'utf8').matchAll(/delete \w+\.settings\.(\w+)/g))
      assert.equal(k, 'noLook', `${f}: set ${k} to false instead. Only noLook stays on this phone`);
});
test('a workout thrown away in one tab is not lost when another tab has begun one', async () => {
  const tabs = [];
  const before = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = class {
    constructor() {
      tabs.push(this);
    }
    postMessage(m) {
      for (const o of tabs) if (o !== this) o.onmessage?.({ data: structuredClone(m) });
    }
  };
  globalThis.localStorage = smallStorage();
  const p = await another('tab-1');
  await p.store.open();
  const q = await another('tab-2');
  await q.store.open();
  globalThis.BroadcastChannel = before;
  p.actions.start({ name: 'First', regions: [], items: [{ ex: 'back-squat', sets: 1 }] });
  p.store.update(s => void (s.live.workout.items[0].sets[0].kg = 80));
  p.actions.tick();
  const { id } = p.store.S.live.workout;
  p.actions.discard();
  const { undo } = p.store.toast;
  await p.store.settle();
  q.actions.start({ name: 'Second', regions: [], items: [{ ex: 'push-up', sets: 1 }] });
  await q.store.settle();
  undo();
  const all = [p.store.S.live.workout, ...p.store.S.trash.map(o => o.workout), ...p.store.S.mine];
  assert.ok(all.some(w => w.id === id));
  assert.equal(p.store.S.live.workout.name, 'Second');
});
