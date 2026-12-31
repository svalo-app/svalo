// Two phones and a server made after docs/api.md: nothing may get lost, whoever writes first (rule T1).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { another, done, item, L, olderPhone, smallStorage } from './app.mjs';

/** A small server with the rules of docs/api.md for /api/sync and gym edits. */
function server() {
  const recs = new Map();
  let rev = 0;
  const log = [];
  const gym = { id: 'hall', rev: 1, name: 'Iron Hall', removed: false, answers: {}, bars: [], empty: {}, ratio: {} };
  const seen = new Set();
  const answers = {
    '/api/sync': ({ cursor, changes }) => {
      const results = changes.map(c => {
        const key = `${c.kind}/${c.id}`;
        const now = recs.get(key);
        if (c.body?.bad) return { ok: false, code: 'invalid', message: 'bad' };
        if ((now?.rev ?? 0) !== c.base) return now ? { ok: false, code: 'conflict', current: now } : { ok: true, rev: ++rev };
        const next = { kind: c.kind, id: c.id, rev: ++rev, body: c.body, by: 'me', at: rev };
        recs.set(key, next);
        return { ok: true, rev };
      });
      const resend = f.lost;
      f.lost = false;
      const from = resend ? 0 : Number(cursor ?? 0);
      const records = [...recs.values()].filter(r => r.rev > from);
      return {
        v: 1,
        results,
        records: structuredClone(records),
        gyms: from < gym.rev ? [structuredClone(gym)] : [],
        cursor: String(rev),
        more: false,
        resend,
        notices: 0,
        proposals: 0,
      };
    },
    '/api/gyms/hall/edits': ({ edits }) => {
      const results = edits.map(e => {
        if (seen.has(e.id)) return { ok: true };
        seen.add(e.id);
        if ((gym.answers[e.key] ?? null) !== e.from) return { ok: false, code: 'conflict', now: gym.answers[e.key] };
        gym.answers[e.key] = e.to;
        return { ok: true };
      });
      gym.rev = ++rev;
      return { results, gym: structuredClone(gym) };
    },
  };
  const f = async (url, o) => {
    if (f.down) throw new TypeError('no connection');
    if (f.full) return { ok: false, status: 400, json: async () => ({ error: { code: 'invalid', message: 'full' } }) };
    const body = JSON.parse(o.body);
    log.push(body);
    const answer = answers[url](body);
    if (f.cut) {
      f.cut = false;
      throw new TypeError('cut off after the server had it');
    }
    return { ok: true, status: 200, json: async () => structuredClone(answer) };
  };
  return Object.assign(f, { recs, log, gym });
}
let n = 0;
async function phone() {
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const app = await another(`sync${n++}`);
  await app.store.open();
  olderPhone(app);
  app.store.book.put('account', 'me', { me: { id: 'me', name: 'M' }, cursor: null, notices: 0, proposals: 0 });
  app.account.openAccount();
  return app;
}
const two = async () => {
  globalThis.fetch = server();
  return [await phone(), await phone()];
};
const workout = (id, kg = 100) => ({ id, name: 'Legs', start: 1000, end: 2000, items: [item('back-squat', done(kg, 8))] });
const add = (p, ...w) =>
  p.store.update(s => {
    s.mine = [...s.mine, ...w];
  });
const sync = async (...phones) => {
  for (const p of phones) await p.engine.sync();
};

test('a workout logged on one phone appears on the other, and a deleted one goes', async () => {
  const [a, b] = await two();
  add(a, workout('w1'), workout('w2'));
  await sync(a, b);
  assert.deepEqual(b.store.S.mine.map(w => w.id).sort(), ['w1', 'w2']);
  b.actions.deleteWorkout('w1');
  await sync(b, a);
  assert.deepEqual(
    a.store.S.mine.map(w => w.id),
    ['w2'],
  );
  assert.equal(a.store.book.left.waiting + b.store.book.left.waiting, 0);
});
test('two phones settle and stop sending', async () => {
  const [a, b] = await two();
  add(a, workout('w1'));
  a.store.update(s => {
    s.settings.bodyKg = 75;
  });
  await sync(a, b, a, b);
  const before = fetch.log.length;
  await sync(a, b, a, b);
  assert.deepEqual(
    fetch.log.slice(before).flatMap(q => q.changes ?? []),
    [],
  );
  assert.equal(b.store.S.settings.bodyKg, a.store.S.settings.bodyKg);
});
test('bands added on two phones without a connection are both kept, and a removed one stays away', async () => {
  const [a, b] = await two();
  const bands = p => p.store.S.settings.bands.map(o => o.name + (o.old ? ' (old)' : '')).sort();
  const put = (p, list) =>
    p.store.update(s => {
      s.settings.bands = list;
    });
  put(a, [{ id: '1', name: 'Both' }]);
  await sync(a, b);
  put(a, [
    { id: '1', name: 'Both', old: true },
    { id: '2', name: 'From a' },
  ]);
  put(b, [...b.store.S.settings.bands, { id: '3', name: 'From b' }]);
  await sync(a, b, a, b);
  assert.deepEqual(bands(a), ['Both (old)', 'From a', 'From b']);
  assert.deepEqual(bands(b), bands(a));
  assert.equal(a.store.book.left.waiting + b.store.book.left.waiting, 0);
});
test('the same note edited on both: the phone that syncs later wins, both end the same', async () => {
  const [a, b] = await two();
  a.store.update(s => {
    s.notes = { dip: 'one' };
  });
  await sync(a, b);
  a.store.update(s => {
    s.notes = { dip: 'from a' };
  });
  b.store.update(s => {
    s.notes = { dip: 'from b' };
  });
  await sync(a, b, a);
  assert.equal(a.store.S.notes.dip, 'from b');
  assert.equal(b.store.S.notes.dip, 'from b');
});
test('deleted here but edited there: the edit stays', async () => {
  const [a, b] = await two();
  a.store.update(s => {
    s.templates = [{ id: 't', name: 'T', items: [{ ex: 'dip', sets: 3 }], made: 1 }];
  });
  await sync(a, b);
  a.actions.deleteTemplate('t');
  b.store.update(s => {
    s.templates = [{ ...s.templates[0], name: 'Better' }];
  });
  await sync(b, a, b);
  assert.equal(a.store.S.templates[0]?.name, 'Better');
  assert.equal(b.store.S.templates[0]?.name, 'Better');
});
test('the same workout changed on two phones: the later one stays, the other one waits for a choice', async () => {
  const [a, b] = await two();
  add(a, workout('w'));
  await sync(a, b);
  const with3 = p =>
    p.store.update(s => {
      s.mine = s.mine.map(w => ({ ...w, items: [...w.items, item('dip', done(null, 8, 3))] }));
    });
  with3(a); // an exercise added on one
  b.store.update(s => {
    s.mine = s.mine.map(w => ({ ...w, name: 'Legs and arms' })); // the name on the other
  });
  await sync(a, b, a, b);
  assert.deepEqual([a.store.S.mine[0].name, a.store.S.mine[0].items.length], ['Legs and arms', 1]);
  assert.equal(a.store.S.asides.length, 0);
  const [aside] = b.store.S.asides;
  assert.equal(b.store.S.asides.length, 1);
  assert.equal(aside.other.items.length, 2);
  assert.deepEqual(
    b.asides.differences(aside).map(d => d.what),
    ['Name', b.exercise('dip').name],
  );
  assert.ok(!fetch.log.some(l => l.changes?.some(c => c.kind === 'aside')), 'it never leaves the phone');
  // The other one after all: it goes to both, and undo brings the choice back.
  b.asides.takeOther(aside);
  await sync(b, a);
  assert.equal(a.store.S.mine[0].items.length, 2);
  assert.equal(b.store.S.asides.length, 0);
  b.store.toast.undo();
  await sync(b, a);
  assert.equal(a.store.S.mine[0].name, 'Legs and arms');
  assert.equal(b.store.S.asides.length, 1);
  b.asides.keepMine(b.store.S.asides[0]);
  b.store.toast.undo();
  assert.equal(b.store.S.asides.length, 1);
  b.asides.keepMine(b.store.S.asides[0]);
  assert.equal(b.store.S.asides.length, 0);
});
test('a template changed on two phones can stay in both versions', async () => {
  const [a, b] = await two();
  a.store.update(s => {
    s.templates = [{ id: 't', name: 'T', items: [{ ex: 'dip', sets: 3 }], made: 1 }];
  });
  await sync(a, b);
  for (const [p, sets] of [
    [a, 4],
    [b, 5],
  ])
    p.store.update(s => {
      s.templates = [{ ...s.templates[0], items: [{ ex: 'dip', sets }] }];
    });
  await sync(a, b);
  b.asides.keepBoth(b.store.S.asides[0]);
  await sync(b, a);
  assert.deepEqual(a.store.S.templates.map(o => o.items[0].sets).sort(), [4, 5]);
  assert.equal(a.store.S.asides.length + b.store.S.asides.length, 0);
});
test('its own version coming back is no change of somebody else', async () => {
  const [a, b] = await two();
  add(a, workout('w'));
  await sync(a, b);
  const rename = (p, name) =>
    p.store.update(s => {
      s.mine = s.mine.map(w => ({ ...w, name }));
    });
  rename(a, 'One');
  fetch.cut = true; // the server had it, this phone does not know
  await a.engine.sync();
  rename(a, 'Two');
  await sync(a, b);
  assert.equal(a.store.S.asides.length, 0);
  assert.equal(b.store.S.mine[0].name, 'Two');
  // The same change on both is no difference either.
  rename(a, 'Three');
  rename(b, 'Three');
  await sync(a, b, a);
  assert.equal(a.store.S.asides.length + b.store.S.asides.length, 0);
});
test('after a server lost its last days, the phone sends them again', async () => {
  const [a, b] = await two();
  add(a, workout('w1'));
  await sync(a, b);
  const copy = new Map(fetch.recs);
  add(a, workout('w2'));
  a.actions.deleteWorkout('w1');
  await sync(a);
  fetch.recs.clear();
  for (const [k, v] of copy) fetch.recs.set(k, v);
  fetch.lost = true;
  await sync(a);
  fetch.lost = true;
  await sync(b, a, b);
  assert.deepEqual(a.store.S.mine.map(w => w.id).sort(), b.store.S.mine.map(w => w.id).sort());
  assert.ok(a.store.S.mine.some(w => w.id === 'w2'));
});
test('no connection loses nothing, and a cut connection sends nothing twice', async () => {
  const [a, b] = await two();
  add(a, workout('w1'));
  fetch.down = true;
  await sync(a);
  assert.ok(a.store.book.left.waiting > 0);
  fetch.down = false;
  fetch.cut = true;
  await sync(a);
  await sync(a, b);
  assert.equal(b.store.S.mine.length, 1);
  assert.equal(a.store.S.mine.length, 1);
  assert.equal(a.store.book.left.waiting, 0);
});
test('an edit made while the request runs is sent in the next one', async () => {
  const [a, b] = await two();
  a.store.update(s => {
    s.notes = { dip: 'one' };
  });
  const run = a.engine.sync();
  a.store.update(s => {
    s.notes = { dip: 'two' };
  });
  await run;
  await sync(a, b);
  assert.equal(b.store.S.notes.dip, 'two');
});
test('a full server is said once, nothing is lost, and it goes on when there is room', async () => {
  const [a, b] = await two();
  fetch.full = true;
  add(a, workout('w'));
  await sync(a);
  assert.equal(a.store.toast.text, a.i18n.t('account.stuck'));
  assert.equal(a.account.signedIn().stuck, true);
  assert.equal(a.store.book.left.waiting > 0, true);
  fetch.full = false;
  await sync(a, b);
  assert.equal(a.account.signedIn().stuck, false);
  assert.equal(b.store.S.mine.length, 1);
});
test('a record the server refuses does not block the others', async () => {
  const [a, b] = await two();
  add(a, { ...workout('bad'), bad: true }, workout('good'));
  await sync(a, b);
  assert.deepEqual(
    b.store.S.mine.map(w => w.id),
    ['good'],
  );
  assert.equal(a.store.S.mine.length, 2, 'it stays on this phone');
});
test('made-up workouts, the running one and the look of the app are never sent', async () => {
  const [a] = await two();
  a.store.update(s => {
    s.sampleFrom = Date.now();
    s.settings.theme = 'dark';
  });
  a.actions.startEmpty();
  await sync(a);
  const sent = fetch.log.flatMap(q => q.changes ?? []);
  assert.ok(
    sent.every(c => ['settings'].includes(c.kind) || c.kind === 'gym'),
    JSON.stringify(sent.map(c => c.kind)),
  );
  assert.equal(sent.find(c => c.kind === 'settings').body.theme, undefined);
});
test('answers about a shared gym from two people come together; the later of two different ones is dropped and said', async () => {
  const [a, b] = await two();
  await sync(a, b);
  a.edit('hall', 'part', 'rack', 'here');
  a.edit('hall', 'part', 'cable', 'here');
  b.edit('hall', 'part', 'rope', 'gone');
  b.edit('hall', 'part', 'cable', 'gone');
  await sync(a, b, a);
  const all = { 'rest-unknown': 'here', rack: 'here', cable: 'here', rope: 'gone' };
  for (const p of [a, b]) assert.deepEqual(p.store.S.gyms.find(g => g.id === 'hall').answers, all);
  assert.match(b.store.toast.text, /Iron Hall/);
});
test('a server hears of it only when its day has come, and the phone has it until then', async () => {
  const [p, q] = await two();
  await p.engine.sync();
  const had = p.store.S.gyms.find(g => g.id === 'hall').answers;
  p.edit('hall', 'part', 'rope', 'here', Date.now() + 864e5);
  await p.engine.sync();
  const mine = () => p.store.S.edits.filter(e => e.key === 'rope');
  assert.deepEqual(
    mine().map(e => !!e.sent),
    [false],
  );
  assert.equal(p.store.S.gyms.find(g => g.id === 'hall').answers.rope, 'here');
  await q.engine.sync();
  assert.equal(q.store.S.gyms.find(g => g.id === 'hall').answers.rope, had.rope);
  const real = Date.now;
  Date.now = () => real() + 2 * 864e5;
  try {
    await p.engine.sync();
    await q.engine.sync();
  } finally {
    Date.now = real;
  }
  assert.deepEqual(
    mine().map(e => !!e.sent),
    [true],
  );
  assert.equal(q.store.S.gyms.find(g => g.id === 'hall').answers.rope, 'here');
});
test('signing out keeps everything here, and signing in as somebody else sends it as new', async () => {
  const [a] = await two();
  add(a, workout('w1'));
  await sync(a);
  await a.account.signOut(false);
  assert.equal(a.store.S.mine.length, 1);
  assert.ok(a.store.book.unsent().changes.every(c => c.base === 0));
});
test('signing out and clearing this phone never deletes anything on the server', async () => {
  const [a, b] = await two();
  add(a, workout('w1'));
  await sync(a, b);
  await a.account.signOut(true);
  assert.equal(a.store.S.mine.length, 0);
  a.store.book.put('account', 'me', { me: { id: 'me', name: 'M' }, cursor: null, notices: 0, proposals: 0 });
  a.account.openAccount();
  await sync(a, b);
  assert.equal(a.store.S.mine.length, 1);
  assert.equal(b.store.S.mine.length, 1);
});
test('a big history goes in several requests', () => {
  const changes = Array.from({ length: 10 }, (_, k) => ({
    kind: 'workout',
    id: String(k),
    base: 0,
    body: { x: 'y'.repeat(100) },
  }));
  const first = L.engine.batch({ changes, sent: changes }, 400);
  assert.ok(first.changes.length >= 2 && first.changes.length < 5);
  assert.equal(first.changes.length, first.sent.length);
  assert.equal(L.engine.batch({ changes, sent: changes }, 1).changes.length, 1, 'one that is too big still goes');
});
test('the chosen gym stays chosen while a first sync comes in parts, and none is chosen for somebody whose gym is deleted', async () => {
  const [a, b] = await two();
  const settings = () => fetch.recs.get('settings/me').body.gymId;
  a.store.update(s => {
    s.gyms = [...s.gyms, { id: 'cellar', name: 'Cellar', private: true, answers: {}, bars: [], empty: {}, ratio: {} }];
    s.gymId = 'cellar';
  });
  await sync(a);
  assert.equal(settings(), 'cellar');
  // The server hands out what it has in two parts, the gym in the second.
  const whole = fetch;
  const half = Object.assign(
    async (url, o) => {
      const answer = await whole(url, o);
      if (!url.endsWith('/sync') || half.done) return answer;
      half.done = true;
      const v = await answer.json();
      return {
        ...answer,
        json: async () => ({ ...v, records: v.records.filter(r => r.kind !== 'gym'), cursor: '0', more: true }),
      };
    },
    { recs: whole.recs, log: whole.log },
  );
  globalThis.fetch = half;
  await sync(b);
  globalThis.fetch = whole;
  assert.equal(b.store.gymNow().id, 'cellar');
  await sync(b, a);
  assert.equal(settings(), 'cellar', 'and nobody else loses it');

  a.store.update(s => {
    s.gyms = s.gyms.filter(g => g.id !== 'cellar');
    s.gymId = '';
  });
  await sync(a, b);
  assert.equal(b.store.chosenGym(), '', 'not another gym in its place');
});
test('a phone that is new to an account takes its settings and its Home, and replaces neither with what every phone starts with', async () => {
  const [a, b, c] = [...(await two()), await phone()];
  const home = p => p.store.S.gyms.find(g => g.id === 'home');
  a.store.update(s => {
    s.settings.bodyKg = 72;
    s.settings.ask = 'every';
    s.settings.plates = { on: true, kinds: { home: [20, 10] } };
    s.gymId = 'home';
    s.gyms = s.gyms.map(g => (g.id === 'home' ? { ...g, name: 'Cellar', answers: { ...g.answers, rack: 'here' } } : g));
  });
  await sync(a, b, a);
  for (const p of [a, b]) {
    assert.equal(p.store.S.settings.bodyKg, 72);
    assert.equal(p.store.S.settings.ask, 'every');
    assert.deepEqual(p.store.S.settings.plates, { on: true, kinds: { home: [20, 10] } });
    assert.equal(p.store.gymNow().name, 'Cellar');
    assert.equal(home(p).answers.rack, 'here');
  }
  // What somebody chose on the new phone before signing in was a choice.
  c.store.update(s => {
    s.settings.restSeconds = 120;
    s.gymId = 'hall';
  });
  await sync(c, a);
  for (const p of [a, c]) {
    assert.equal(p.store.S.settings.restSeconds, 120);
    assert.equal(p.store.S.settings.bodyKg, 72);
    assert.equal(p.store.S.gymId, 'hall');
    assert.equal(home(p).name, 'Cellar');
  }
  const before = fetch.log.length;
  await sync(a, b, c);
  await sync(a, b, c);
  assert.equal(fetch.log.slice(before + 3).flatMap(q => q.changes ?? []).length, 0, 'and it settles');
});
test('a Home deleted elsewhere does not come back with a new phone', async () => {
  const [a, b] = await two();
  await sync(a);
  a.store.update(s => {
    s.gyms = s.gyms.filter(g => g.id !== 'home');
  });
  await sync(a, b, a);
  for (const p of [a, b]) assert.ok(!p.store.S.gyms.some(g => g.id === 'home'));
});
