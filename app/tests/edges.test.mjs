// The ends of what is allowed, and answers that are read from elsewhere: at the edge it is taken, one past it is not.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { another, done, item, L, olderPhone, twoGyms } from './app.mjs';

const DAY = 864e5;
const NOW = Date.UTC(2026, 11, 20, 12);
const BY = 'z'.repeat(16);
/** What a phone sends in Taking Turns: one register, with its ids written once. */
function sent(kind, ids, value, { count = 5, own = 0, by = BY } = {}) {
  const w = [...new Set([...ids, by])];
  return JSON.stringify({ v: 1, w, r: [[kind, ids.map(i => w.indexOf(i)), count, own, w.indexOf(by), value]] });
}
const reads = (...a) => L.shared.readText(sent(...a))?.size === 1;
const set = (kg, n, bar = null, drop = 0, down = 0, band = 0) => [kg, n, bar, drop, down, band];

test('a set from another phone: up to a ton and an hour, and a band has a name', () => {
  const ids = ['p1', 'i1', 's1'];
  for (const good of [
    set(1000, 3600, 1000, 1, 1),
    set(0, 1, 0),
    set(null, 8),
    set(null, 8, null, 0, 0, ['b1', 'Red', null]),
    set(null, 8, null, 0, 0, ['b'.repeat(60), 'x'.repeat(60), 1000]),
  ])
    assert.ok(reads('s', ids, good), JSON.stringify(good));
  for (const bad of [
    set(1000.5, 8),
    set(-1, 8),
    set(20, 0),
    set(20, 3601),
    set(20, 8.5),
    set(20, 8, 1001),
    set(20, 8, null, 2),
    set(20, 8, null, 0, true),
    set(null, 8, null, 0, 0, ['b1', '', null]),
    set(null, 8, null, 0, 0, ['b 1', 'Red', null]),
    set(null, 8, null, 0, 0, ['b'.repeat(61), 'Red', null]),
    set(null, 8, null, 0, 0, ['b1', 'x'.repeat(61), null]),
    set(null, 8, null, 0, 0, ['b1', 'Red', 1001]),
    set(null, 8, null, 0, 0, 1),
    [20, 8, null, 0, 0],
    [...set(20, 8), 0],
    0,
  ])
    assert.ok(!reads('s', ids, bad), JSON.stringify(bad));
});
test('a done set, a list and a name from another phone keep to their size', () => {
  const ids = ['p1', 'i1', 's1'];
  for (const good of [0, [1, 'dip', null], [1e14, 'dip', 0], [5, 'dip', 5], [5, 'own-abcdef', null]])
    assert.ok(reads('d', ids, good), JSON.stringify(good));
  for (const bad of [1, [0, 'dip', null], [1e14 + 1, 'dip', null], [5, 'dip', 6], [5, 'dip', -1], [5, 'Dip!', null], [5, 'dip']])
    assert.ok(!reads('d', ids, bad), JSON.stringify(bad));
  const row = (k, sets = 1) => [`i${k}`, 'dip', '', Array.from({ length: sets }, (_, n) => `s${k}-${n}`)];
  const rows = n => Array.from({ length: n }, (_, k) => row(k));
  assert.ok(reads('l', ['p1'], rows(40)));
  assert.ok(!reads('l', ['p1'], rows(41)));
  assert.ok(reads('l', ['p1'], [row(0, 50)]));
  assert.ok(!reads('l', ['p1'], [row(0, 51)]));
  assert.ok(!reads('l', ['p1'], [row(0), row(0)]), 'the same exercise twice');
  assert.ok(
    reads(
      'o',
      [],
      Array.from({ length: 8 }, (_, k) => `p${k}`),
    ),
  );
  assert.ok(
    !reads(
      'o',
      [],
      Array.from({ length: 9 }, (_, k) => `p${k}`),
    ),
  );
});
test('a message from another phone that does not add up is not read', () => {
  assert.ok(reads('n', ['p1'], 'Bob'));
  assert.ok(reads('n', ['p1'], 'Bob', { count: 1_000_000 }));
  assert.ok(!reads('n', ['p1'], 'Bob', { count: 1_000_001 }));
  assert.ok(!reads('n', ['p1'], 'Bob', { count: 0 }));
  assert.ok(!reads('n', [], 'Bob'), 'of nobody');
  assert.ok(!reads('n', ['p1', 'p2'], 'Bob'), 'of two');
  const w = ['p1', BY];
  const text = r => JSON.stringify({ v: 1, w, r: [r] });
  for (const bad of [
    ['n', [2], 5, 0, 1, 'x'],
    ['n', [-1], 5, 0, 1, 'x'],
    ['n', ['0'], 5, 0, 1, 'x'],
    ['n', 0, 5, 0, 1, 'x'],
    [5, [0], 5, 0, 1, 'x'],
  ])
    assert.equal(L.shared.readText(text(bad)).size, 0, JSON.stringify(bad));
  // Longer than any training needs: not even looked at.
  const long = n => sent('n', ['p1'], 'Bob').padEnd(n);
  assert.equal(L.shared.readText(long(48_000)).size, 1);
  assert.equal(L.shared.readText(long(48_001)), null);
});

test('an own exercise in a link: a muscle counts from 1 to 100 per cent', () => {
  const read = muscles => L.link.readOwnLine(`own-a|Sled push|plates|||${muscles}`);
  assert.deepEqual(read('quads1,glutes100')[1].muscles, { quads: 0.01, glutes: 1 });
  for (const bad of ['quads0', 'quads101', 'quads', '50', 'quads-5', 'quads50,,glutes50']) assert.equal(read(bad), null, bad);
  assert.equal(L.link.readOwnLine('own-a|Sled push|plates||||||pull|more'), null, 'a field too many');
});

const pull = (id, start, ...sets) => ({ id, name: 'Pull', start, end: start + 36e5, items: [item('pull-up', ...sets)] });
test('the first free pull-up: done, not only lowered, and the earliest one', () => {
  const late = pull('late', NOW, done(null, 1));
  const early = pull('early', NOW - DAY, done(null, 1));
  const lowered = pull('lowered', NOW - 2 * DAY, { ...done(null, 5), down: true });
  const open = pull('open', NOW - 3 * DAY, { kg: null, n: 5 });
  const none = pull('none', NOW - 4 * DAY, done(null, 0));
  for (const log of [
    [late, early, lowered, open, none],
    [none, open, lowered, early, late],
  ])
    assert.equal(L.firstFree('pull-up', log)?.id, 'early');
  assert.equal(L.firstFree('pull-up', [lowered, open, none]), undefined);
  // Counted from the end of the workout, so one that was running when the path began counts.
  assert.equal(L.firstFree('pull-up', [late, early], early.end)?.id, 'early');
  assert.equal(L.firstFree('pull-up', [late, early], early.end + 1)?.id, 'late');
});

test('from Hevy: supersets stay together, a failed set has nothing left, and an odd end is left out', () => {
  const one = (title, superset_id, ...sets) => ({ title, exercise_template_id: title, superset_id, sets });
  const s = more => ({ type: 'normal', weight_kg: 20, reps: 8, duration_seconds: null, rpe: null, ...more });
  const from = L.hevy.fromHevy([
    {
      id: 'h1',
      title: 'Push',
      start_time: '2026-12-01T10:00:00Z',
      end_time: '2026-12-01T09:00:00Z',
      exercises: [
        one('A', 0, s({ type: 'failure' }), s({ rpe: 10 }), s({ rpe: 7 }), s({ rpe: 6 }), s({ rpe: 6.5 })),
        one('B', 0, s({ type: 'warmup' }), s({ weight_kg: 0 })),
        one('C', null, s()),
      ],
    },
    { id: 'h2', title: 'Broken', start_time: 'yesterday', end_time: '', exercises: [] },
  ]);
  const [w] = from.workouts;
  assert.equal(from.workouts.length, 1);
  assert.equal('end' in w, false, 'an end before the beginning is no end');
  assert.deepEqual(
    w.items.map(i => i.ss),
    ['0', '0', undefined],
  );
  assert.deepEqual(
    w.items[0].sets.map(q => q.rir),
    [0, 0, 3, 5, 5],
  );
  assert.equal(w.items[1].sets.length, 1);
  assert.equal(w.items[1].sets[0].weight, null);
});

let n = 0;
test('a server that lost its place: what goes again is still waiting after the app was closed', async () => {
  const a = await another(`edges${n++}`);
  await a.store.open();
  olderPhone(a);
  a.store.update(s => {
    s.mine = ['w1', 'w2'].map((id, k) => ({
      id,
      name: 'Legs',
      start: NOW - k * DAY,
      end: NOW + 1,
      items: [item('back-squat', done(100, 8))],
    }));
  });
  const { book } = a.store;
  const { changes, sent: gone } = book.unsent();
  assert.equal(changes.filter(c => c.kind === 'workout').length, 2);
  gone.forEach((r, k) => {
    book.accepted(r, k + 1);
  });
  assert.equal(book.unsent().changes.length, 0);
  book.resend(new Set(['workout/w1']));
  await a.store.savedFirst();
  const b = await another(`edges${n++}`);
  await b.store.open();
  olderPhone(b);
  const again = b.store.book.unsent().changes.filter(c => c.kind === 'workout');
  assert.deepEqual(
    again.map(c => [c.id, c.base]),
    [['w2', 0]],
  );
});
test('a deleted template is gone alone, and comes back to its place', async () => {
  const a = await another(`edges${n++}`);
  await a.store.open();
  olderPhone(a);
  const make = (id, made) => ({ id, name: id, items: [{ ex: 'dip', sets: 3 }], made });
  a.store.update(s => {
    s.templates = [make('t1', 1), make('t2', 2), make('t3', 3)];
  });
  const ids = () => a.store.S.templates.map(o => o.id).join();
  a.actions.deleteTemplate('nothing');
  assert.equal(ids(), 't1,t2,t3');
  a.actions.deleteTemplate('t2');
  assert.equal(ids(), 't1,t3');
  a.store.toast.undo();
  assert.equal(ids(), 't1,t2,t3');
});
test('the app brings no gym along, also not for workouts from a gym this phone does not know', () => {
  const work = gym => ({ id: 'w', name: 'W', start: 1, end: 2, items: [], ...(gym ? { gym } : {}) });
  assert.deepEqual(L.fresh().gyms, []);
  for (const change of [
    { mine: [work('hall')] },
    { mine: [work()] },
    { gymId: 'hall' },
    { trash: [{ at: Date.now(), workout: work() }] },
  ]) {
    const s = { ...L.fresh(), ...change };
    L.mend(s);
    assert.deepEqual(s.gyms, []);
  }
});
test('the two gyms of an older phone stay, and are no reason to ask whose they are', () => {
  const old = twoGyms().map(g => ({ kind: g.private ? 'gym' : 'shared_gym', id: g.id, v: 1, body: g }));
  const s = L.join(old);
  assert.deepEqual(
    s.gyms.map(g => g.id),
    ['hall', 'home'],
  );
  assert.deepEqual(L.touched(s), []);
  s.gyms[1] = { ...s.gyms[1], answers: { rack: 'here' } };
  assert.deepEqual(
    L.touched(s).map(p => p.id),
    ['home'],
  );
});

/** Opens the app with a link, in a browser of this kind. Says what it found, and where the page stands afterwards. */
const CHROME = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
async function opened(address, agent = CHROME) {
  globalThis.location = new URL(address);
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: agent }, configurable: true });
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.window.history.replaceState = (_, __, to) => {
    globalThis.location = new URL(to, globalThis.location);
  };
  const { links } = await another(`edges${n++}`);
  const go = to => {
    if (to) globalThis.location = new URL(to, globalThis.location);
    return links.readLink();
  };
  return { links, go, first: go(), at: () => globalThis.location.href };
}
test('an invite is taken out of the address, and a used one is not opened again', async () => {
  const { links, go, first, at } = await opened('https://gym.example/?a=1#join=Ab-c_9');
  assert.equal(first, 'join');
  assert.equal(at(), 'https://gym.example/?a=1');
  assert.deepEqual([links.sent('join'), links.sent('coach'), links.isGift()], ['Ab-c_9', '', false]);
  assert.equal(links.openedLink(), 'https://gym.example/#join=Ab-c_9');
  links.used();
  assert.equal(links.sent('join'), '');
  assert.equal(go('https://gym.example/#join=Ab-c_9'), null, 'the browser had kept the address');
  assert.equal(at(), 'https://gym.example/');
  assert.equal(go('https://gym.example/#coach=other'), 'coach');
  assert.deepEqual([links.sent('join'), links.sent('coach')], ['', 'other']);
  assert.equal(links.openedLink(), 'https://gym.example/#coach=other');
  assert.equal(go('https://gym.example/#body'), null);
  assert.equal(links.sent('coach'), 'other', 'an ordinary page changes nothing');
});
test('an invite as a gift stays one when it goes on to another browser', async () => {
  const gift = 'https://gym.example/#join=abc&gift=xmas';
  const { links, first, at } = await opened(gift, `${CHROME} [FB_IAB/Orca-Android;]`);
  assert.equal(first, 'join');
  assert.equal(at(), gift, 'the browser of a chat app hands the address on, so it stays whole');
  assert.equal(links.isGift(), true);
  assert.equal(links.openedLink(), gift);
  assert.equal((await opened('https://gym.example/#join=abc&gift=xmasses')).links.isGift(), false);
  links.used();
});
test('the page for templates never opens an invite, and a pasted link gives its code', async () => {
  const { links, first, at } = await opened('https://gym.example/t#join=abc');
  assert.equal(first, null);
  assert.equal(at(), 'https://gym.example/t#join=abc');
  assert.equal(links.coachLink('xyz'), 'https://gym.example/#coach=xyz');
  for (const [text, code] of [
    ['https://gym.example/#coach=x-y_z', 'x-y_z'],
    ['Here: https://gym.example/#join=abc&gift=xmas', 'abc'],
    ['  abc ', 'abc'],
  ])
    assert.equal(links.codeIn(text), code);
});
