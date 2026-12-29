// Taking Turns with a phone each: several copies of the app and made-up people.
import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { another, L, smallStorage } from './app.mjs';
import { on, roomServer } from './rooms.mjs';

const ORIGIN = 'https://gym.example';
globalThis.location = new URL(`${ORIGIN}/`);
globalThis.document ??= { hidden: false, addEventListener() {} };
globalThis.addEventListener ??= () => {};
const realFetch = globalThis.fetch;
let web;
const wait = ms => new Promise(r => setTimeout(r, ms));
/** Until something is true, for at most this long. */
async function until(what, f, ms = 8000) {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) assert.fail(`did not happen: ${what}`);
    await wait(10);
  }
}
let n = 0;
const open = [];
/** Another phone, with an account only if it has a name. */
async function phone(name, account = false, byes = null) {
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const app = await another(`phones${n++}`);
  const x = { name, app };
  const go =
    f =>
    (...a) =>
      on(name, () => f(...a));
  await go(async () => {
    await app.store.open();
    if (account) {
      app.store.book.put('account', 'me', { me: { id: name, name }, cursor: null, notices: 0, proposals: 0, token: 'SECRET' });
      app.account.openAccount();
      app.api.speakAs(null); // as on the website: a cookie
    }
    app.store.update(s => {
      s.gymId = 'home';
      Object.assign(s.settings, { ask: 'never', rest: 'auto' });
    });
    if (byes) app.store.book.put('account', 'byes', byes);
    app.room.startRooms();
  })();
  Object.assign(x, {
    go,
    live: () => app.store.S.live,
    link: () => app.store.S.live?.together?.link,
    place: id => app.turns.placeOf(x.live(), id === x.link()?.me ? 'me' : id),
    items: id => x.place(id).workout.items,
    done: (id, k = 0) => x.items(id)[k]?.sets.filter(s => s.done).length ?? 0,
    turn: () => (x.live().together.turn === 'me' ? x.link().me : x.live().together.turn),
    change: go(f => app.store.update(f)),
    tick: go(() => app.actions.tick()),
    finish: go(() => app.actions.finish()),
    code: () => app.room.roomLink(x.link()),
    join: go(async (link, called = name, as) => {
      assert.ok(app.received.take(link), 'the code is read');
      const got = await app.room.peek(app.received.received());
      assert.equal(typeof got, 'object', `looked in: ${got}`);
      app.room.join(got, called, as);
      return got;
    }),
    close: () => x.live() && x.change(s => void delete s.live.together?.link),
  });
  open.push(x);
  return x;
}
const plan = (...ids) => ({ name: 'Push', regions: [], items: ids.map(ex => ({ ex, sets: 3 })) });
const weigh = (x, id, kg, k = 0) =>
  x.change(() => {
    for (const s of x.items(id)[k].sets) Object.assign(s, { kg, n: 8, bar: 20 });
  });
/** The training without what only one phone knows. */
const picture = x => {
  const t = x.live().together;
  const out = {};
  for (const id of x.app.shared.peopleIn(x.link()))
    out[id] = x.items(id).map(i => [i.id, i.ex, i.sets.map(s => [s.id, s.kg, s.n, !!s.done])]);
  return JSON.stringify([x.turn(), t.order.map(id => (id === 'me' ? x.link().me : id)), t.bar ?? null, out]);
};
const same = (...all) => until('all phones show the same', () => new Set(all.map(picture)).size === 1);
/** Ana starts with bench presses, Bob joins with his own phone. */
async function two(...ids) {
  const a = await phone('Ana', true);
  const b = await phone('Bob');
  a.go(() => a.app.actions.startWith(plan(...(ids.length ? ids : ['bench-press'])), []))();
  if (!a.live().together) a.go(() => a.app.actions.invite([]))();
  await a.go(() => a.app.room.openRoom())();
  weigh(a, a.link().me, 60);
  await until('Ana is in the room', () => web.rooms.get(a.link().room)?.phones.size === 1);
  await wait(200);
  await b.join(a.code());
  weigh(b, b.link().me, 40);
  await until('Ana sees Bob', () => a.live().together.people.length === 1);
  await same(a, b);
  return { a, b, ana: a.link().me, bob: b.link().me };
}
beforeEach(() => {
  web = roomServer(ORIGIN);
  globalThis.fetch = web.fetch;
});
afterEach(() => {
  for (const x of open.splice(0)) x.close();
});
after(() => {
  globalThis.fetch = realFetch;
  // Pauses before the next try may still run.
  setTimeout(() => process.exit(), 500).unref();
});

test('two phones: what one ticks shows on the other, and whoever has time taps for both', async () => {
  const { a, b, ana, bob } = await two();
  assert.equal(a.turn(), ana);
  a.tick();
  await same(a, b);
  assert.deepEqual([b.done(ana), b.turn()], [1, bob]);
  a.tick(); // Ana taps for Bob, whose hands are at the bar
  await same(a, b);
  assert.deepEqual([b.done(bob), b.items(bob)[0].sets[0].kg, b.turn()], [1, 40, ana]);
  assert.ok(b.live().rest, "Bob's rest runs on his phone");
  b.tick();
  b.tick();
  await same(a, b);
  assert.deepEqual([a.done(ana), a.done(bob)], [2, 2]);
});
test('two people tick the same set at once: it counts once, and the turn goes on once', async () => {
  const { a, b, ana, bob } = await two();
  a.tick();
  b.tick();
  await same(a, b);
  assert.deepEqual([a.done(ana), a.done(bob), a.turn()], [1, 0, bob]);
});
test('a lost connection: both go on, nothing is lost, and the lists join afterwards', async () => {
  const { a, b, ana, bob } = await two('bench-press', 'back-squat');
  web.down.add('Bob');
  a.tick();
  b.tick(); // the same set
  b.tick(); // his own, which Ana cannot see
  a.go(() => a.app.actions.addExercises(['push-up']))();
  await wait(400);
  assert.deepEqual([a.done(bob), b.done(bob), b.items(bob).length], [0, 1, 2]);
  assert.equal(
    on('Bob', () => b.app.room.status),
    'waiting',
    'and he is told',
  );
  web.down.delete('Bob');
  for (const r of web.rooms.values()) for (const w of [...r.wake]) w();
  await same(a, b);
  assert.deepEqual([a.done(ana), a.done(bob), b.items(bob).length, a.items(ana).length], [1, 1, 3, 3]);
});
test('a phone that was away for ten minutes gets the sets, but no rest from back then', async () => {
  const { a, b, ana, bob } = await two();
  a.tick();
  await same(a, b);
  web.down.add('Bob');
  a.tick(); // for Bob
  await wait(200);
  const real = Date.now;
  try {
    Date.now = () => real() + 11 * 6e4;
    a.tick();
    web.down.delete('Bob');
    for (const w of [...web.rooms.get(a.link().room).wake]) w();
    await same(a, b);
    assert.deepEqual([b.done(ana), b.done(bob), b.turn()], [2, 1, bob]);
    assert.equal(b.live().rest, undefined);
  } finally {
    Date.now = real;
  }
});
test('a set ticked on one phone while another takes the exercise away stays', async () => {
  const { a, b, bob } = await two('bench-press', 'back-squat');
  a.tick();
  await same(a, b);
  web.down.add('Ana');
  web.down.add('Bob');
  b.tick();
  a.change(() => {
    a.items(bob).shift();
  });
  await wait(300);
  web.down.clear();
  await until('Ana has it back', () => a.items(bob).some(i => i.ex === 'bench-press' && i.sets.some(s => s.done)));
  await same(a, b);
  assert.equal(
    b
      .items(bob)
      .flatMap(i => i.sets)
      .filter(s => s.done).length,
    1,
  );
});
test('a button that another phone has just changed takes no tap for a moment', async () => {
  const { a, b, bob } = await two();
  await until('time to read', () => !b.app.room.justChanged());
  a.tick();
  assert.equal(a.app.room.justChanged(), false, 'whoever taps goes on at once');
  await until('it is his turn', () => b.turn() === bob);
  assert.equal(b.app.room.justChanged(), true);
  await until('time to read', () => !b.app.room.justChanged(), 1500);
  // His weight changes nothing about what her button would do.
  weigh(b, bob, 45);
  await until('Ana has it', () => a.items(bob)[0].sets[1].kg === 45);
  assert.equal(a.app.room.justChanged(), false);
});
test('somebody leaves: their own phone keeps their sets, the others go on without them', async () => {
  const { a, b, ana, bob } = await two();
  a.tick();
  await same(a, b);
  b.tick();
  await same(a, b);
  a.tick();
  await until('it is his turn', () => b.turn() === bob);
  const id = b.finish();
  assert.ok(id);
  const mine = b.app.store.S.mine;
  assert.equal(mine.length, 1);
  assert.deepEqual(
    mine[0].items.map(i => i.sets.map(s => [s.kg, s.id])),
    [[[40, undefined]]],
  );
  assert.equal(b.app.store.S.buddies.length, 0, "nobody else's sets are kept on his phone");
  await until('Ana hears of it', () => a.live().together.away.includes(bob));
  assert.equal(a.turn(), ana);
  a.tick();
  assert.equal(a.done(ana), 3);
  a.finish();
  assert.equal(a.app.store.S.buddies.length, 0, 'he keeps them himself');
  assert.equal(a.app.store.S.mine[0].items[0].sets.length, 3);
});
test('somebody finishes without a connection and closes the app: the others hear of it once it is opened again', async () => {
  const { a, b, ana, bob } = await two();
  a.tick();
  await same(a, b);
  web.down.add('Bob');
  b.tick();
  assert.ok(b.finish());
  const kept = structuredClone(b.app.store.book.get('account', 'byes'));
  assert.equal(kept.list.length, 1);
  assert.ok(!a.live().together.away.includes(bob));
  b.app.store.book.put('account', 'byes', null);
  const again = await phone('Bob again', false, kept);
  await until('Ana hears of it', () => a.live().together.away.includes(bob));
  assert.deepEqual([a.turn(), a.done(bob)], [ana, 1], 'also of his last set');
  await until('nothing is left to say', () => !again.app.store.book.get('account', 'byes'));
});
test('somebody clears their phone in the middle: the others hear of it, and nothing of the training is kept', async () => {
  const { a, b, bob } = await two();
  const { setTimeout: slow } = globalThis;
  globalThis.setTimeout = (f, ms, ...rest) => slow(f, ms / 10, ...rest);
  await b.go(() => b.app.account.signOut(true))();
  assert.equal(b.live(), null);
  assert.equal(b.app.store.book.get('account', 'byes'), null);
  await until('Ana hears of it', () => a.live().together.away.includes(bob)).finally(() => {
    globalThis.setTimeout = slow;
  });
});
test('the server is started again in the middle, and the training goes on', async () => {
  const { a, b, ana, bob } = await two();
  a.tick();
  await same(a, b);
  web.restart();
  b.tick();
  await until('all is there again', () => web.rooms.get(a.link().room)?.phones.size === 2, 20_000);
  await same(a, b);
  assert.deepEqual([a.done(ana), a.done(bob)], [1, 1]);
});
test('three phones and somebody without one: that person can be taken over by a phone', async () => {
  const { a, b, ana, bob } = await two();
  a.go(() => a.app.actions.invite([{ id: 'cyril', name: 'Cyril' }]))();
  await same(a, b);
  a.tick();
  await same(a, b);
  b.tick();
  await same(a, b);
  weigh(a, 'cyril', 30);
  a.tick();
  await same(a, b);
  assert.deepEqual([b.done('cyril'), b.turn()], [1, ana]);
  const c = await phone('Cyril');
  const seen = await c.join(a.code(), 'Cyril', 'cyril');
  assert.deepEqual(
    seen.people.map(p => [p.name, p.phone]),
    [
      ['Ana', true],
      ['Bob', true],
      ['Cyril', false],
    ],
  );
  await same(a, b, c);
  assert.equal(c.live().workout.items[0].sets.filter(s => s.done).length, 1, 'with what was done already');
  await until('Ana knows', () => a.place('cyril').phone);
  c.tick();
  await same(a, b, c);
  assert.equal(a.done(ana), 2);
  a.finish();
  assert.equal(a.app.store.S.buddies.length, 0, 'his own phone has them now');
  c.finish();
  assert.equal(c.app.store.S.mine[0].items[0].sets.length, 1);
  void bob;
});
test('without a phone of their own, somebody is kept on the phone that started', async () => {
  const { a, b } = await two();
  a.go(() => a.app.actions.invite([{ id: 'cyril', name: 'Cyril' }]))();
  weigh(a, 'cyril', 30);
  for (let k = 0; k < 9; k++) a.tick();
  await same(a, b);
  await until("Bob's phone knows", () => !a.app.turns.everybody(a.live()).some(p => a.app.turns.unheard(a.live(), p).length));
  b.finish();
  assert.equal(b.app.store.S.buddies.length, 0);
  a.finish();
  assert.deepEqual(
    a.app.store.S.buddies.map(o => [o.name, o.past[0].items[0].sets.length]),
    [['Cyril', 3]],
  );
});
test('how hard a set was, notes and the sign-in never leave the phone', async () => {
  const { a, b, ana, bob } = await two();
  a.change(s => Object.assign(s.settings, { ask: 'every', bodyKg: 71.7 }));
  a.change(s => void (s.notes = { 'bench-press': 'PRIVATE' }));
  a.tick();
  assert.equal(a.place(ana).ask, a.items(ana)[0].id);
  a.go(() => a.app.actions.answer(2))();
  assert.equal(a.items(ana)[0].sets[0].rir, 2);
  await same(a, b);
  assert.equal(b.items(ana)[0].sets[0].rir, undefined);
  assert.equal(b.place(ana).ask, undefined);
  assert.doesNotMatch(a.app.shared.textOf(a.link()), /PRIVATE|91\.7/);
  const reg = Object.entries(a.link().regs).find(([k]) => k.startsWith(`d:${ana}`))[1];
  assert.equal(reg[3][2], null);
  // What was sent to the room: only the pass, no cookies, no token, and nothing readable.
  const sent = web.log.filter(r => r.url.includes('/phones'));
  assert.ok(sent.length > 4);
  for (const r of sent) {
    assert.deepEqual([r.credentials, r.redirect, r.referrerPolicy, r.cache], ['omit', 'error', 'no-referrer', 'no-store']);
    assert.match(r.headers.authorization, /^Bearer [\w-]{43}$/);
    // Locked letters are random, so a short name can stand in them by chance (about one run in eight).
    if (r.body) assert.match(r.body, /^\{"data":"[\w-]+"\}$/);
    // The room and the pass are random as well.
    const plain = JSON.stringify([r.url, r.headers]).replace(a.link().room, '').replace(r.headers.authorization, '');
    assert.doesNotMatch(plain, /Ana|Bob/, plain);
    assert.doesNotMatch(JSON.stringify([r.url, r.headers, r.body]), new RegExp(`SECRET|bench-press|${a.link().key}`));
  }
  void bob;
});
test('an exercise that Ana made is drawn on the other phone, and kept there only by whoever did it', async () => {
  const a = await phone('Ana', true);
  const id = 'own-abcdef123';
  a.change(s => {
    s.own = [
      {
        id,
        name: 'Meadows row',
        load: 'plates',
        sides: true,
        needs: [['t-bar']],
        muscles: { lats: 0.95 },
        like: 't-bar-row',
        note: 'MINE',
      },
    ];
  });
  a.go(() => a.app.actions.startWith(plan(id), []))();
  a.go(() => a.app.actions.invite([]))();
  await a.go(() => a.app.room.openRoom())();
  weigh(a, a.link().me, 60);
  await wait(400);
  const [b, c] = [await phone('Bob'), await phone('Cyril')];
  for (const x of [b, c]) await x.join(a.code());
  assert.equal(b.app.names.nameOf(id), 'Meadows row');
  assert.deepEqual(b.app.store.S.own, [], 'nothing is kept before the end');
  weigh(b, b.link().me, 40);
  await same(a, b, c);
  a.tick();
  await same(a, b, c);
  b.tick();
  b.finish();
  assert.deepEqual(
    b.app.store.S.own.map(o => [o.id, o.name, o.note]),
    [[id, 'Meadows row', undefined]],
  );
  assert.equal(b.app.names.nameOf(id), 'Meadows row');
  c.finish();
  assert.deepEqual(c.app.store.S.own, []);
});
test('the person themself is right when two phones disagree at the same moment', async () => {
  const { a, b, bob } = await two();
  web.down.add('Ana');
  web.down.add('Bob');
  a.change(() => void (a.items(bob)[0].sets[0].kg = 100));
  b.change(() => void (b.items(bob)[0].sets[0].kg = 42.5));
  web.down.clear();
  await wait(100);
  await same(a, b);
  assert.equal(a.items(bob)[0].sets[0].kg, 42.5);
});
test('messages in any order, twice or late give the same picture', async () => {
  const { a, b } = await two('bench-press', 'back-squat');
  const { shared } = L;
  const copies = [a.link().regs, b.link().regs];
  web.down.add('Ana').add('Bob');
  const parts = [];
  for (let k = 0; k < 8; k++) {
    (k % 3 ? a : b).tick();
    if (k === 3) a.go(() => a.app.actions.undoLast())();
    if (k === 5) b.go(() => b.app.actions.addSet())();
    for (const x of [a, b]) parts.push(shared.readText(x.app.shared.textOf(x.link())));
  }
  const pictures = new Set();
  for (let round = 0; round < 40; round++) {
    const link = { regs: structuredClone(copies[round % 2]) };
    const order = [...parts, ...parts].sort(() => Math.random() - 0.5);
    for (const p of order) shared.merge(link, p);
    pictures.add(JSON.stringify(Object.entries(link.regs).sort()));
  }
  assert.equal(pictures.size, 1);
});
test('hostile messages change nothing they should not', async () => {
  const { a, b, ana } = await two();
  const { shared } = a.app;
  const by = 'z'.repeat(16);
  const bad = [
    ['n', ['__proto__'], 5, 0, by, 'x'],
    ['constructor', [], 5, 0, by, 'x'],
    ['__proto__', [], 5, 0, by, 'x'],
    ['n', [ana], 9e15, 0, by, 'x'],
    ['n', [ana], 1.5, 0, by, 'x'],
    ['n', [ana], 5, 2, by, 'x'],
    ['n', [ana], 5, 0, 'short', 'x'],
    ['n', [ana], 5, 0, by, 'x'.repeat(500)],
    ['n', [ana], 5, 0, by, 'a\u202eb'],
    ['n', [ana], 5, 0, by, { toString: 1 }],
    ['o', [], 5, 0, by, ['me', ana]],
    ['l', [ana], 5, 0, by, [['a', '<img src=x>', '', ['b']]]],
    ['l', [ana], 5, 0, by, [['a', 'own-aaaaaaaa', '', ['b', 'b']]]],
    ['s', [ana, 'a', 'b'], 5, 0, by, [1e9, 8, null, 0, 0, 0]],
    ['s', [ana, 'a', 'b'], 5, 0, by, [10, -8, null, 0, 0, 0]],
    ['d', [ana, 'a', 'b'], 5, 0, by, [Number.MAX_VALUE, 'bench-press', null]],
    ['k', ['1e3'], 5, 0, by, [5]],
  ];
  const w = [];
  const no = s => (w.includes(s) ? w.indexOf(s) : w.push(s) - 1);
  const text = JSON.stringify({ v: 1, w, r: bad.map(([k, ids, c, o, p, v]) => [k, ids.map(no), c, o, no(p), v]) });
  assert.deepEqual([...shared.readText(text).keys()], []);
  for (const t of ['', 'null', '[]', '{}', '{"v":1}', '{"v":1,"w":[],"r":[[]]}', '{"v":1,"w":[1],"r":[]}', '['.repeat(50_000)])
    assert.ok(!shared.readText(t)?.size, t.slice(0, 20));
  assert.equal(shared.readText('{"v":2}'), 'newer');
  assert.equal({}.x, undefined);
  // The server passes one phone's message off as another's, changes a letter, or sends nonsense.
  const room = web.rooms.get(a.link().room);
  const [first, second] = room.phones.values();
  const was = picture(a);
  const keep = first.data;
  for (const data of [second.data, `A${keep.slice(1)}`, `${keep.slice(0, -4)}AAAA`, 'x', '', '%%%']) {
    first.data = data;
    first.v = ++room.v;
    second.v = ++room.v;
    for (const wake of [...room.wake]) wake();
    await wait(30);
  }
  assert.equal(picture(a), was);
  assert.equal(picture(b), was);
  a.tick();
  await same(a, b);
});
test('a hostile server: answers without end, of the wrong kind, or none', async () => {
  const { a, ana } = await two();
  const c = await phone('Cyril');
  const code = a.app.room.readRoom(a.code().split('#')[1], a.code());
  const real = web.fetch;
  const huge = () => {
    let sent = 0;
    return new ReadableStream({
      pull(to) {
        to.enqueue(new Uint8Array(65_536).fill(32));
        sent += 65_536;
        assert.ok(sent < 5e6, 'it reads on and on');
      },
    });
  };
  for (const make of [
    () => new Response(huge()),
    () => new Response('null'),
    () => new Response('[1'),
    () => new Response('{"phones":{"length":1e9}}'),
    () =>
      new Response(`{"born":{},"v":"x","phones":[${'null,'.repeat(100)}7,{"id":"x"},{"id":"${'a'.repeat(16)}","v":1,"data":5}]}`),
    () => new Response('{}', { status: 500 }),
  ]) {
    globalThis.fetch = (url, o) => (on.name && String(o.headers?.authorization) && make()) || real(url, o);
    const got = await c.go(() => c.app.room.peek(code))();
    assert.equal(got, 'offline');
  }
  globalThis.fetch = real;
  assert.equal(await c.go(() => c.app.room.peek({ ...code, key: 'A'.repeat(22) }))(), 'gone');
  assert.equal(c.live(), null);
  a.tick();
  assert.equal(a.done(ana), 1);
});
/** Registers as another phone in the training would send them. */
const said = (x, regs) => {
  const w = [];
  const no = s => (w.includes(s) ? w.indexOf(s) : w.push(s) - 1);
  const by = 'z'.repeat(16);
  return x.app.shared.readText(JSON.stringify({ v: 1, w, r: regs.map(([k, ids, v]) => [k, ids.map(no), 1000, 0, no(by), v]) }));
};
test('plates that no gym has cannot keep a phone busy', async () => {
  const { a } = await two();
  // Twenty sizes from 1 to 20 kg give a million orders for 180 kg.
  for (const odd of [Array.from({ length: 20 }, (_, k) => k + 1), [20, 20], [0.001]])
    assert.equal(said(a, [['q', [], [odd, 1]]]).size, 0);
  assert.equal(said(a, [['q', [], [[20, 10, 5], 1]]]).size, 1);
});
test('a server that answers at once with nothing new is not asked in a circle', async () => {
  const { a } = await two();
  let asked = 0;
  const real = globalThis.fetch;
  globalThis.fetch = (url, o) => {
    if (o?.method !== 'GET') return real(url, o);
    asked++;
    return real(
      String(url)
        .replace(/wait=\d+/, 'wait=0')
        .replace(/seen=\d+/, 'seen=0'),
      o,
    );
  };
  a.tick();
  await wait(1500);
  globalThis.fetch = real;
  assert.ok(asked < 25, `${asked} times in 1.5 s by two phones`);
});
test('a training without the plates of whoever started stays together after a start of the app', async () => {
  const { a } = await two();
  const t = structuredClone(a.live().together);
  delete t.kit;
  assert.ok(a.app.turns.fits(t));
});
test('a phone whose clock is years behind does not move the start of a training', async () => {
  const { a, ana } = await two();
  const c = await phone('Cyril');
  const code = a.app.room.readRoom(a.code().split('#')[1], a.code());
  const got = await c.go(() => c.app.room.peek(code))();
  const i = a.items(ana)[0];
  c.app.shared.merge(
    got.link,
    said(c, [
      ['f', [ana], ''],
      ['d', [ana, i.id, i.sets[0].id], [1, 'bench-press', null]],
    ]),
  );
  c.go(() => c.app.room.join(got, 'Ana', ana))();
  assert.ok(Date.now() - c.live().workout.start < 6e4);
});
test('who joins without a gym of their own is not given one', async () => {
  const { a } = await two();
  const c = await phone('Cyril');
  c.change(s => {
    s.gymId = '';
    s.gyms = [];
  });
  await c.join(a.code());
  assert.equal(c.live().workout.gym, 'other', 'a workout without a word about the gym counts as Iron Hall');
});
test('no code to scan gets into the picture of a report', () => {
  const svg = L.shareSheets.Code({ text: `${ORIGIN}/t#r1abc` });
  assert.equal(svg.props['data-own'], true);
});
test('only safe addresses are read from a code', () => {
  const { room } = L;
  const code = `r1${'a'.repeat(16)}${'b'.repeat(22)}`;
  const read = link => {
    const got = room.readRoom(code, link);
    return typeof got === 'object' ? got.host : got;
  };
  assert.equal(read(`https://gym.example/t#${code}`), 'https://gym.example');
  assert.equal(read(`https://gym.example:8443/t#${code}`), 'https://gym.example:8443');
  assert.equal(read(`http://localhost:8123/t#${code}`), 'http://localhost:8123');
  assert.equal(read(`Come: https://gym.example/t#${code} now`), 'https://gym.example');
  assert.equal(read(`/t#${code}`), ORIGIN, 'the page it was opened on');
  for (const bad of ['http://gym.example', 'https://gym.example@evil.example', 'https://a:b@evil.example'])
    assert.equal(read(`${bad}/t#${code}`), 'wrong', bad);
  assert.equal(room.readRoom('r2abc', ''), 'newer');
  assert.equal(room.readRoom('r1abc', ''), 'wrong');
  assert.equal(room.reaches({ host: 'https://evil.example' }), false, 'a website stays with its own server');
});
test('one phone alone sends nothing and shares nothing', async () => {
  const a = await phone('Solo', true);
  a.go(() => a.app.actions.startWith(plan('bench-press'), [{ id: 'petr', name: 'Petr' }]))();
  for (const id of ['me', 'petr']) weigh(a, id, 60);
  for (let k = 0; k < 6; k++) a.tick();
  await wait(50);
  assert.equal(a.live().together.link, undefined);
  assert.equal(a.items('me')[0].sets[0].id, undefined, 'sets have ids only while in sync');
  assert.equal(web.log.filter(r => r.by === 'Solo' && r.url.includes('/rooms')).length, 0);
  a.finish();
  assert.deepEqual([a.app.store.S.mine.length, a.app.store.S.buddies.length], [1, 1]);
});
test('an older server cannot open a room, and the training goes on alone', async () => {
  const a = await phone('Ana', true);
  a.go(() => a.app.actions.startWith(plan('bench-press'), [{ id: 'petr', name: 'Petr' }]))();
  globalThis.fetch = async () => new Response('{"error":{"code":"not_found","message":""}}', { status: 404 });
  await assert.rejects(a.go(() => a.app.room.openRoom())());
  assert.equal(a.live().together.link, undefined);
  weigh(a, 'me', 60);
  a.tick();
  assert.equal(a.done('me'), 1);
});
test('whoever started ends it: each phone goes on with its own person, and can take it back at first', async () => {
  const { a, b, ana, bob } = await two();
  a.go(() => a.app.actions.invite([{ id: 'cyril', name: 'Cyril' }]))();
  await same(a, b);
  a.tick();
  await same(a, b);
  const { room } = a.link();
  a.go(() => a.app.room.closeRoom())();
  assert.equal(a.live().together.link, undefined);
  assert.deepEqual(a.live().together.order, ['me', 'cyril'], 'Bob goes on on his phone, Cyril has none');
  a.go(a.app.store.toast.undo)();
  await same(a, b);
  a.go(() => a.app.room.closeRoom())();
  await until('the room is gone', () => !web.rooms.has(room), 15_000);
  assert.deepEqual(b.live().together.away.sort(), [ana, 'cyril'].sort(), 'nobody waits for who is gone');
  assert.equal(b.turn(), bob);
  b.tick();
  assert.deepEqual([b.done(ana), b.done(bob)], [1, 1]);
  assert.equal(b.turn(), bob);
  await until('Bob is told that it lost the others', () => b.app.room.status === 'waiting');
  // The next tries are up to half a minute apart.
  const { setTimeout: slow } = globalThis;
  globalThis.setTimeout = (f, ms, ...a) => slow(f, ms / 100, ...a);
  await until('and then that it was ended', () => b.app.room.status === 'gone').finally(() => {
    globalThis.setTimeout = slow;
  });
});
test('somebody who joined can leave with their sets, also when another one disturbs them', async () => {
  const { a, b, bob } = await two();
  a.tick();
  await same(a, b);
  b.tick();
  await same(a, b);
  // Nobody can write this register any more: its count is at the end.
  const [i] = b.items(bob);
  const key = `s:${bob}:${i.id}:${i.sets[1].id}`;
  a.link().regs[key] = [1_000_000, 0, a.link().phone, [1, 1, null, 0, 0, 0]];
  a.tick();
  await until('it is disturbed', () => b.items(bob)[0].sets[1].kg === 1);
  b.go(() => b.app.room.closeRoom())();
  assert.equal(b.live().together, undefined, 'a training like any other');
  b.change(s => Object.assign(s.live.workout.items[0].sets[1], { kg: 45, n: 8 }));
  await until('Ana sees that he left', () => a.live().together.away.includes(bob), 12_000);
  assert.equal(b.live().workout.items[0].sets[1].kg, 45);
  b.finish();
  assert.deepEqual(
    b.app.store.S.mine[0].items[0].sets.map(s => s.kg),
    [40],
  );
  assert.ok(web.rooms.has(a.link().room), 'the others go on');
});
test('whoever leaves keeps the exercises of others that they do', async () => {
  const a = await phone('Ana', true);
  const id = 'own-abcdef123';
  a.change(s => {
    s.own = [
      { id, name: 'Meadows row', load: 'plates', sides: true, needs: [['t-bar']], muscles: { lats: 0.95 }, like: 't-bar-row' },
    ];
  });
  a.go(() => a.app.actions.startWith(plan(id), []))();
  a.go(() => a.app.actions.invite([]))();
  await a.go(() => a.app.room.openRoom())();
  await until('the room is there', () => web.rooms.get(a.link().room)?.phones.size === 1);
  const b = await phone('Bob');
  await b.join(a.code());
  b.go(() => b.app.room.closeRoom())();
  assert.equal(b.app.names.nameOf(id), 'Meadows row');
  assert.equal(b.app.store.S.own.length, 1);
});

for (const [what, take] of [
  ['a set', x => x.app.actions.removeSet()],
  ['an exercise', x => x.app.actions.removeItem(x.items(x.link().me)[0].id)],
  ['a swapped exercise', x => x.app.actions.swap(x.items(x.link().me)[0].id, 'dip')],
])
  test(`Undo after ${what} was done on another phone meanwhile: nothing is there twice, and all see the same`, async () => {
    const { a, b, ana } = await two('bench-press', 'back-squat');
    web.down.add('Bob');
    a.go(take)(a);
    const undo = a.app.store.toast.undo;
    b.tick();
    web.down.delete('Bob');
    await until('the set came back', () => a.items(ana).some(i => i.ex === 'bench-press' && i.sets[0].done));
    await same(a, b);
    a.go(undo)();
    const items = a.items(ana);
    assert.equal(new Set(items.map(i => i.id)).size, items.length, 'no exercise twice');
    const sets = items.flatMap(i => i.sets.map(s => s.id));
    assert.equal(new Set(sets).size, sets.length, 'no set twice');
    assert.equal(items.find(i => i.ex === 'bench-press').sets.length, 3);
    await wait(300);
    await same(a, b);
  });

/** A sheet or screen over the workout, as a tap opens it. */
const cover = (x, r) =>
  x.go(() => {
    if (!x.app.nav.routes.some(o => o.at === 'workout')) x.app.nav.go({ at: 'workout' });
    x.app.nav.go(r);
  })();
test('what was opened for one person stays with them, also when another phone gives the turn on', async () => {
  const { a, b, ana, bob } = await two('bench-press', 'back-squat');
  const { actions, turns, nav } = a.app;
  cover(a, { at: 'keypad', field: 'kg' });
  b.tick(); // Bob taps "Done, Ana"
  await until('turn', () => a.turn() === bob);
  assert.equal(turns.deskId(a.live()), 'me');
  // As the keypad saves it.
  a.change(() => {
    const l = actions.desk();
    assert.equal(l.set, 0, 'the set it was opened for, not the next one');
    L.setWeight(actions.current(l), l.set, 65);
  });
  a.go(() => nav.back())();
  await wait(5);
  await same(a, b);
  assert.deepEqual([b.items(ana)[0].sets[0].kg, b.items(ana)[0].sets[1].kg], [65, 60]);
  assert.ok(
    b.items(bob)[0].sets.every(s => s.kg === 40),
    'nothing of it is on Bob',
  );
  assert.equal(turns.deskId(a.live()), bob, 'and then the turn is where it is');
  assert.equal(a.live().set, 1);
  // Another exercise, chosen in the picker, which closes before the change.
  for (let k = 0; k < 1; k++) a.tick();
  await same(a, b);
  assert.equal(a.turn(), ana);
  const id = a.items(ana)[0].id;
  cover(a, { at: 'pick', for: 'workout', swap: id });
  b.tick();
  await until('turn', () => a.turn() === bob);
  a.go(() => {
    nav.back();
    actions.swap(id, 'dip');
  })();
  await wait(5);
  await same(a, b);
  assert.deepEqual(
    a.items(bob).map(i => i.ex),
    ['bench-press', 'back-squat'],
  );
  assert.ok(a.items(ana).some(i => i.ex === 'dip'));
});
test('a sheet closes when what it was opened for is taken away on another phone', async () => {
  const { a, b, ana } = await two('bench-press', 'back-squat');
  cover(a, { at: 'keypad', field: 'kg' });
  b.go(() => b.app.actions.removeItem(b.items(ana)[0].id))();
  await until('it closes', () => a.app.nav.top().at === 'workout');
  await same(a, b);
  assert.equal(a.live().item, a.items(ana)[0].id);
});
test('two phones join as the same person at once: one of them is told, and nobody has the sets twice', async () => {
  const a = await phone('Ana', true);
  a.go(() =>
    a.app.actions.startWith(plan('bench-press'), [
      { id: 'bob', name: 'Bob' },
      { id: 'dan', name: 'Dan' },
    ]),
  )();
  await a.go(() => a.app.room.openRoom())();
  for (const id of [a.link().me, 'bob', 'dan']) weigh(a, id, 50);
  await until('room', () => web.rooms.get(a.link().room)?.phones.size === 1);
  await wait(250);
  const [b, c] = [await phone('Bob'), await phone('Dan')];
  const look = x =>
    x.go(async () => {
      x.app.received.take(a.code());
      return x.app.room.peek(x.app.received.received());
    })();
  const [pb, pc] = [await look(b), await look(c)];
  b.go(() => b.app.room.join(pb, 'Bob', 'bob'))();
  c.go(() => c.app.room.join(pc, 'Bob', 'bob'))();
  await until('one of them is told', () => !b.live() !== !c.live());
  const [won, lost] = b.live() ? [b, c] : [c, b];
  assert.match(lost.app.store.toast.text, /Bob/);
  await same(a, won);
  assert.ok(!a.live().together.away.includes('bob'), 'nobody says that Bob has gone');
  // Now as Dan.
  await lost.join(a.code(), 'Dan', 'dan');
  await same(a, won, lost);
  for (let k = 0; k < 9; k++) a.tick();
  await same(a, won, lost);
  await until('their phones know', () => a.live().together.people.every(p => !a.app.turns.unheard(a.live(), p).length));
  for (const x of [won, lost, a]) x.finish();
  assert.deepEqual(
    [won, lost].map(x => x.app.store.S.mine[0].items[0].sets.length),
    [3, 3],
  );
  assert.deepEqual(a.app.store.S.buddies, []);
});
test('a superset that an AI called "A" takes nobody\'s plan away', async () => {
  const a = await phone('Ana', true);
  const items = [
    { ex: 'bench-press', sets: 3, ss: 'A' },
    { ex: 'barbell-row', sets: 3, ss: 'A' },
    { ex: 'back-squat', sets: 3 },
  ];
  a.go(() => a.app.actions.startWith({ name: 'P', regions: [], items }, []))();
  a.go(() => a.app.actions.invite([]))();
  await a.go(() => a.app.room.openRoom())();
  const ana = a.link().me;
  await until('room', () => web.rooms.get(a.link().room)?.phones.size === 1);
  for (const k of [0, 1, 2]) weigh(a, ana, 60, k);
  await wait(300);
  const b = await phone('Bob');
  assert.equal((await b.join(a.code())).exercises.length, 3);
  a.tick();
  await same(a, b);
  assert.equal(a.items(ana).length, 3);
  assert.equal(b.live().workout.items.length, 3);
  const [one, two, three] = a.items(ana);
  assert.ok(one.ss && one.ss === two.ss && !three.ss);
});
test('a weight that the others refuse does not take the set away', async () => {
  const { a, b, ana } = await two();
  a.change(() => void (a.items(ana)[0].sets[1].kg = 1200));
  const l = b.items(ana)[0].sets.length;
  a.tick();
  b.tick();
  await wait(500);
  assert.equal(a.items(ana)[0].sets.length, l);
  assert.equal(a.items(ana)[0].sets[1].kg, 1200);
});
test('an answer about effort on one phone closes the question on the other', async () => {
  const { a, b } = await two();
  for (const x of [a, b]) x.change(s => void (s.settings.ask = 'every'));
  a.go(() => a.app.actions.invite([{ id: 'cyril', name: 'Cyril' }]))();
  await same(a, b);
  a.change(() => void Object.assign(a.items('cyril')[0].sets[0], { kg: 30, n: 8, bar: 20 }));
  a.change(() => a.app.turns.giveTurn(a.live(), 'cyril'));
  await same(a, b);
  b.tick();
  await until('both ask', () => a.place('cyril').ask && b.place('cyril').ask);
  a.go(() => a.app.actions.answer(2))();
  await until('Bob has it', () => b.items('cyril')[0].sets[0].rir === 2);
  assert.equal(b.place('cyril').ask, undefined);
});
test('a phone that sleeps until the room is gone: its sets are kept where they were ticked', async () => {
  const { a, b, ana, bob } = await two();
  a.tick();
  a.tick();
  await same(a, b);
  await until("Bob's phone says that it knows", () => !a.app.turns.unheard(a.live(), a.place(bob)).length);
  web.down.add('Bob');
  for (let k = 0; k < 4; k++) a.tick();
  assert.equal(a.done(bob), 3);
  assert.equal(a.app.turns.unheard(a.live(), a.place(bob))[0].sets.length, 2);
  a.finish();
  const [kept] = a.app.store.S.buddies;
  assert.deepEqual([kept.name, kept.past[0].items[0].sets.length], ['Bob', 2], 'only what his phone does not have');
  assert.equal(b.done(bob), 1);
  void ana;
});
test('leaving keeps such sets too, and taking that back takes them back', async () => {
  const { a, b, bob } = await two();
  web.down.add('Bob');
  a.tick();
  a.tick();
  a.go(() => a.app.room.closeRoom())();
  assert.equal(a.app.store.S.buddies[0].past[0].items[0].sets.length, 1);
  a.go(a.app.store.toast.undo)();
  assert.deepEqual(a.app.store.S.buddies, []);
  assert.equal(a.done(bob), 1);
  void b;
});
test('a training whose time was set in an older Svalo gets its connection back', async () => {
  const { a, b, ana, bob } = await two();
  const saved = structuredClone(a.live());
  for (const p of [saved, ...saved.together.people]) p.later = { minutes: 60 };
  a.change(s => void (s.live = saved));
  a.go(() => a.app.room.startRooms())();
  b.tick();
  await same(a, b);
  b.tick();
  await same(a, b);
  assert.deepEqual([a.done(ana), a.done(bob), a.live().later], [1, 1, undefined]);
});
test('thrown away and brought back, an exercise of somebody else keeps its name', async () => {
  const a = await phone('Ana', true);
  const id = 'own-abcdef123';
  a.change(s => {
    s.own = [
      { id, name: 'Meadows row', load: 'plates', sides: true, needs: [['t-bar']], muscles: { lats: 0.95 }, like: 't-bar-row' },
    ];
  });
  a.go(() => a.app.actions.startWith(plan(id), []))();
  a.go(() => a.app.actions.invite([]))();
  await a.go(() => a.app.room.openRoom())();
  await until('room', () => web.rooms.get(a.link().room)?.phones.size === 1);
  const b = await phone('Bob');
  await b.join(a.code());
  weigh(b, b.link().me, 40);
  b.change(s => void (s.live.together.turn = 'me'));
  b.tick();
  b.go(() => b.app.actions.discard())();
  b.go(() => b.app.actions.bringBack(b.app.store.S.trash[0].workout.id))();
  assert.equal(b.app.names.nameOf(id), 'Meadows row');
});
