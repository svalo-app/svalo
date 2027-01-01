// The rules of sync one by one: the question about two versions, how much goes in one request, tries, deletions after a start from a copy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { done, item } from './app.mjs';
import { phone, server, sync } from './server.mjs';

const workout = (id, start = 1e12) => ({ id, name: 'Legs', start, end: start + 6e5, items: [item('back-squat', done(100, 5))] });
const template = (id, name, ...items) => ({ id, name, items });
const aside = (kind, other, id = 'a1') => ({ id, at: 1, kind, other });
const put = (a, change) => a.store.update(change);

test('two versions of a template: sets, goal and hints that differ are named, in the order here', async () => {
  const a = await phone();
  const mine = template(
    't',
    'Legs',
    { ex: 'dip', sets: 3 },
    { ex: 'back-squat', sets: 3, coach: 'Slow' },
    { ex: 'dip', sets: 1 },
    { ex: 'chin-up', sets: 2 },
  );
  const theirs = template('t', 'Legs B', { ex: 'back-squat', sets: 4 }, { ex: 'dip', sets: 3 }, { ex: 'chin-up', sets: 2 });
  put(a, s => {
    s.templates = [mine];
    s.asides = [aside('template', theirs)];
  });
  const [name, dip, squat, ...more] = a.asides.differences(a.store.S.asides[0]);
  const sets = n => a.i18n.t('count.sets', { n });
  assert.deepEqual([name.what, name.mine, name.other], [a.i18n.t('aside.name'), 'Legs', 'Legs B']);
  assert.deepEqual([dip.mine, dip.other], [`${sets(3)}; ${sets(1)}`, sets(3)], 'the same exercise twice is one line');
  assert.deepEqual([squat.mine, squat.other], [`${sets(3)}, Slow`, sets(4)]);
  assert.deepEqual(more, [], 'what is the same is left out');
  put(a, s => {
    s.templates = [];
  });
  assert.deepEqual(a.asides.differences(aside('template', theirs)), [], 'nothing to compare with');
});
test('two versions of a workout: another time is named, an exercise only one has is "not there"', async () => {
  const a = await phone();
  const theirs = { ...workout('w', 1e12 + 864e5), items: [item('dip', done(0, 8))] };
  put(a, s => {
    s.mine = [workout('w')];
  });
  const [when, squat, dip, ...more] = a.asides.differences(aside('workout', theirs));
  const none = a.i18n.t('aside.none');
  assert.equal(when.what, a.i18n.t('aside.when'));
  assert.notEqual(when.mine, when.other);
  assert.deepEqual([squat.other, dip.mine, more], [none, none, []]);
  assert.ok(squat.mine !== none && dip.other !== none);
  assert.deepEqual(a.asides.differences(aside('workout', { ...workout('w'), end: undefined })).length, 1, 'one without an end');
});
test('the choice between two versions, and undo of it', async () => {
  const a = await phone();
  const t = [template('t', 'Mine', { ex: 'dip', sets: 3 }), template('t', 'Theirs', { ex: 'dip', sets: 5 })];
  const question = aside('template', t[1]);
  put(a, s => {
    s.templates = [t[0]];
    s.asides = [question, aside('workout', workout('other'), 'a2')];
    s.mine = [workout('other')];
  });
  const now = () => [
    a.store.S.templates.map(o => o.name).join(),
    a.store.S.asides
      .map(o => o.id)
      .sort()
      .join(),
  ];
  a.asides.takeOther(question);
  assert.deepEqual(now(), ['Theirs', 'a2']);
  a.store.toast.undo();
  assert.deepEqual(now(), ['Mine', 'a1,a2']);
  a.asides.keepMine(question);
  assert.deepEqual(now(), ['Mine', 'a2']);
  assert.ok(a.store.toast.text.includes('Mine'));
  a.store.toast.undo();
  assert.deepEqual(now(), ['Mine', 'a1,a2']);
  a.asides.keepBoth(question);
  assert.deepEqual(now(), [`Mine,${a.i18n.t('aside.copy_name', { name: 'Theirs' })}`, 'a2']);
  assert.notEqual(a.store.S.templates[1].id, 't');
  a.asides.keepBoth(aside('workout', workout('other'), 'a2'));
  assert.deepEqual([a.store.S.mine.length, now()[1]], [1, 'a2'], 'a workout there twice would count twice');
});
test('one request takes as many changes as fit, and always at least one', async () => {
  const a = await phone();
  const changes = ['a', 'b', 'ž'].map(id => ({ kind: 'note', id, base: 0, body: { text: 'x' } }));
  const all = { changes, sent: changes.map(c => c.id) };
  const size = c => new TextEncoder().encode(JSON.stringify(c)).length;
  const fits = most => a.engine.batch(all, most).sent.join('');
  const [one, , last] = changes.map(size);
  assert.ok(last > one, 'counted in bytes, as the server counts');
  assert.deepEqual(
    [fits(1), fits(2 * one - 1), fits(2 * one), fits(2 * one + last - 1), fits(2 * one + last)],
    ['a', 'a', 'ab', 'ab', 'abž'],
  );
});
test('after some tries it waits for the next change, and a success starts the count anew', async t => {
  const a = await phone();
  let asked = 0;
  globalThis.fetch = async () => {
    asked++;
    throw new TypeError('no connection');
  };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const quiet = async () => {
    for (let k = 0; k < 50; k++) await new Promise(r => setImmediate(r));
  };
  await a.engine.sync();
  const tries = [];
  for (const s of [5, 10, 20, 40, 80, 160, 320]) {
    t.mock.timers.tick(s * 1000);
    await quiet();
    tries.push(asked);
  }
  assert.deepEqual(tries, [2, 3, 4, 5, 6, 6, 6]);
  globalThis.fetch = server();
  await a.engine.sync();
  globalThis.fetch = async () => {
    asked++;
    throw new TypeError('no connection');
  };
  await a.engine.sync();
  t.mock.timers.tick(5000);
  await quiet();
  assert.equal(asked, 8);
});
test('a request the server cannot read is said once, and forgotten once a sync goes through', async () => {
  const a = await phone();
  const good = server();
  globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: { code: 'invalid', message: 'no' } }) });
  await a.engine.sync();
  assert.deepEqual([a.account.signedIn().stuck, a.store.toast.text], [true, a.i18n.t('account.stuck')]);
  a.store.hush();
  await a.engine.sync();
  assert.equal(a.store.toast, null);
  globalThis.fetch = good;
  await a.engine.sync();
  assert.equal(a.account.signedIn().stuck, false);
});
test('a paused account: said once, asked rarely, still signed in, and everything goes along when it runs again', async t => {
  const a = await phone();
  const good = server();
  let asked = 0;
  globalThis.fetch = async () => {
    asked++;
    return { ok: false, status: 403, json: async () => ({ error: { code: 'paused', message: 'no' } }) };
  };
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1e12 });
  await a.engine.sync();
  const { paused, out } = a.account.signedIn();
  assert.deepEqual([paused, out, a.store.toast.text], [true, undefined, a.i18n.t('error.paused')]);
  a.store.hush();
  put(a, s => {
    s.mine = [workout('w')];
  });
  await a.engine.sync();
  t.mock.timers.tick(59 * 6e4);
  await a.engine.sync();
  assert.deepEqual([asked, a.store.S.mine.length], [1, 1], 'not after every change');
  t.mock.timers.tick(6e4);
  await a.engine.sync();
  assert.deepEqual([asked, a.store.toast], [2, null], 'once an hour, without a word');
  globalThis.fetch = good;
  await a.engine.sync();
  assert.ok(!good.records.has('workout/w'));
  await a.engine.sync(true);
  assert.equal(a.account.signedIn().paused, false, 'a tap asks at once');
  assert.ok(good.records.has('workout/w'));
});
test('a device at a server that somebody left: it reads on, keeps what is new, and all of it goes once they stay', async t => {
  const a = await phone();
  const good = server();
  let moved = { id: 'm1', to: 'https://new.example', device: 'Android', at: 1, due: null };
  const asked = [];
  const ok = o => ({ ok: true, status: 200, json: async () => o });
  globalThis.fetch = async (url, o) => {
    const body = o.body ? JSON.parse(o.body) : null;
    asked.push(url);
    if (url === '/api/me') return ok({ id: 'me', name: 'M', passkeys: [], moved });
    if (url === '/api/later/m1/stop') {
      moved = null;
      return ok({});
    }
    if (moved && url === '/api/sync' && body.changes.length)
      return {
        ok: false,
        status: 403,
        json: async () => ({ error: { code: 'moved', message: 'no', to: moved.to, until: null } }),
      };
    return good(url, o);
  };
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1e12 });
  const logs = (id, start) =>
    put(a, s => {
      s.mine = [...s.mine, workout(id, start)];
    });
  logs('w', 1e12);
  await a.engine.sync();
  assert.deepEqual([a.moved.away()?.to, a.store.toast.text], ['https://new.example', a.i18n.t('error.moved')], 'said once');
  assert.ok(a.account.signedIn() && !a.account.signedIn().out, 'never signed out because of it');
  a.store.hush();
  // From then on it asks for news without sending anything.
  good.put('workout', 'other', workout('other', 2e12));
  await a.engine.sync();
  assert.deepEqual(a.store.S.mine.map(w => w.id).sort(), ['other', 'w']);
  assert.ok(!good.records.has('workout/w'));
  assert.ok(a.store.book.left.waiting > 0);
  const n = asked.length;
  logs('w2', 3e12);
  await a.engine.sync();
  assert.deepEqual([asked.length, a.store.toast], [n, null], 'not after every change, and without a word');
  t.mock.timers.tick(60 * 6e4);
  await a.engine.sync();
  assert.ok(asked.length > n, 'once an hour');
  // "Stop, stay here" on this device.
  await a.moved.comeBack();
  await a.engine.sync(true);
  assert.equal(a.moved.away(), null);
  assert.ok(good.records.has('workout/w') && good.records.has('workout/w2'));
  // Taken back on another device: this one hears of it by itself.
  moved = { id: 'm1', to: 'https://new.example', device: 'Android', at: 1, due: 5 };
  logs('w3', 4e12);
  await a.engine.sync(true);
  assert.equal(a.moved.away().due, 5);
  moved = null;
  await a.engine.sync(true);
  assert.ok(good.records.has('workout/w3'));
});
test('somebody signs out while an answer is under way: nothing of it is taken in', async () => {
  const a = await phone();
  const s = server();
  s.put('workout', 'w', workout('w'));
  globalThis.fetch = async (url, o) => {
    const answer = await s(url, o);
    if (url === '/api/sync') await a.account.signOut(false);
    return answer;
  };
  await sync(a);
  assert.deepEqual([a.store.S.mine, a.account.signedIn(), a.store.toast?.text === a.i18n.t('error.server')], [[], null, false]);
});
test('what a page needs after a sync is asked for once, not after every change', async () => {
  const a = await phone();
  globalThis.fetch = server();
  let asked = 0;
  a.engine.onSynced(async () => {
    asked++;
  });
  await sync(a);
  await sync(a);
  assert.equal(asked, 1);
});
test('a phone that starts from its copy asks for all that was deleted, page by page, and lets go only of what is still as in the copy', async () => {
  const from = id => ({ kind: 'workout', id, v: 1, body: workout(id), copied: true });
  const a = await phone([
    from('old1'),
    from('old2'),
    from('kept'),
    { kind: 'workout', id: 'mine', v: 1, body: workout('mine'), unsent: true },
  ]);
  const s = server();
  const gone = (id, rev) => ({ kind: 'workout', id, rev, body: null });
  const pages = {
    '': { deleted: [gone('old1', 9), gone('mine', 8)], more: true },
    '?before=8': { deleted: [gone('old2', 4)], more: false },
  };
  const asked = [];
  globalThis.fetch = async (url, o) => {
    const [path, q] = url.split('/records/deleted');
    if (q === undefined) return s(url, o);
    asked.push(q);
    assert.equal(path, '/api');
    return { ok: true, status: 200, json: async () => structuredClone(pages[q]) };
  };
  await sync(a);
  assert.deepEqual(asked, ['', '?before=8']);
  assert.deepEqual(a.store.S.mine.map(w => w.id).sort(), ['kept', 'mine']);
  assert.ok(!s.records.has('workout/old1') && !s.records.has('workout/old2') && s.records.has('workout/mine'));
  await sync(a);
  assert.equal(asked.length, 2, 'only before the first sync');
});
test('without a connection for that list nothing is sent yet, or the deleted ones would come back everywhere', async () => {
  const a = await phone([{ kind: 'workout', id: 'old', v: 1, body: workout('old'), copied: true, unsent: true }]);
  const s = server();
  const f = Object.assign((url, o) => (url.includes('deleted') ? Promise.reject(new TypeError('cut')) : s(url, o)), {});
  globalThis.fetch = f;
  await sync(a);
  assert.equal(s.log.length, 0);
  globalThis.fetch = s; // from before this list: it answers "not found", and the sync goes on
  await sync(a);
  assert.ok(s.records.has('workout/old'));
});
test('it syncs at the start, three seconds after the last change, when the connection or the app comes back, and every three minutes while it is seen', async t => {
  const a = await phone();
  const s = server();
  globalThis.fetch = s;
  const on = {};
  const listen = (name, f) => {
    on[name] = f;
  };
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  globalThis.addEventListener = listen;
  globalThis.document = { hidden: false, addEventListener: listen };
  const quiet = async () => {
    for (let k = 0; k < 50; k++) await new Promise(r => setImmediate(r));
  };
  /** How many requests something brings. */
  const asks = async f => {
    const before = s.log.length;
    f();
    await quiet();
    return s.log.length - before;
  };
  const wait = ms => asks(() => t.mock.timers.tick(ms));
  assert.ok((await asks(() => a.engine.startSync())) > 0);
  const write = kg =>
    put(a, o => {
      o.settings.bodyKg = kg;
    });
  assert.equal(await asks(() => write(70)), 0);
  assert.equal(await wait(2999), 0);
  assert.equal(await asks(() => write(71)), 0);
  assert.equal(await wait(2999), 0, 'it waits until somebody stops changing things');
  assert.equal(await wait(1), 1);
  assert.equal(s.records.get('settings/me').body.bodyKg, 71);
  assert.equal(await asks(() => on.online()), 1);
  assert.equal(await asks(() => on.visibilitychange()), 1);
  assert.equal(await wait(18e4 - 5999), 1);
  document.hidden = true;
  assert.equal(await wait(18e4), 0);
  delete globalThis.document;
  delete globalThis.addEventListener;
});
test('what the server refuses from a new device is kept, and goes again once the device is no longer new', async t => {
  const s = server();
  const a = await phone();
  const day = 864e5;
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  a.account.note({
    me: { ...a.account.me(), returns: [{ id: 'r', mine: true, refused: false, until: 1e12 + 7 * day, records: 0 }] },
  });
  s.kinds(['settings', 'gym']);
  globalThis.fetch = s;
  put(a, o => {
    o.mine = [workout('w')];
  });
  await sync(a);
  const left = () => a.store.book.left;
  assert.deepEqual(left(), { waiting: 0, refused: 1 });
  s.kinds(['settings', 'gym', 'workout']);
  t.mock.timers.tick(6 * day);
  await sync(a);
  assert.deepEqual([left().refused, a.store.S.mine.length, s.records.has('workout/w')], [1, 1, false], 'still new');
  t.mock.timers.tick(2 * day);
  await sync(a);
  assert.deepEqual([left(), s.records.has('workout/w')], [{ waiting: 0, refused: 0 }, true]);
});
