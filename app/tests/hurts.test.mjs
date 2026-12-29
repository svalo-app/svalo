// "This hurts today": what an exercise does with a joint, what is offered instead, and that the answer never leaves the phone.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { L } from './app.mjs';
import { phone, server, sync } from './server.mjs';

const { fact, level, others, usedBy, JOINT_IDS } = L.parts;
const ex = id => L.exercise(id);
const rows = JSON.parse(readFileSync(new URL('../src/hurts/joints.json', import.meta.url)));

test('every exercise that is offered has its joints measured, also in the versions that are drawn', () => {
  const plays = [...L.OFFERED.map(e => L.motionOf(e)?.play), ...Object.keys(L.DRAWN).map(k => L.drawnAs(k))].filter(Boolean);
  const lacking = plays.map(p => p.filter(Boolean).join(' ')).filter(p => !rows[p]);
  assert.deepEqual([...new Set(lacking)], []);
  for (const [k, row] of Object.entries(rows)) assert.ok(row.length === 10 && row.every(Number.isInteger), k);
});
test('a mark is a fact, by movement, by a muscle, or by weight that is held still', () => {
  assert.equal(level(ex('back-squat'), 'knee'), 2);
  assert.match(fact(ex('back-squat'), 'knee'), /^Knee bends about 1[23][05]°$/);
  assert.equal(level(ex('bench-press'), 'knee'), 0);
  assert.equal(level(ex('bench-press'), 'wrist'), 1);
  assert.equal(fact(ex('bench-press'), 'wrist'), 'Wrist holds weight, nearly still');
  assert.equal(fact(ex('deadlift'), 'wrist'), 'Wrist nearly still, inner forearm working');
  assert.equal(level(ex('back-squat'), 'quads'), 2);
  assert.equal(fact(ex('back-squat'), 'quads'), 'Quads: main muscle');
  assert.equal(fact(ex('leg-extension'), 'shoulder'), 'Shoulder nearly still');
});
test('what is not known says so, and is never offered as an exercise that leaves it alone', () => {
  const unsure = L.OFFERED.filter(e => JOINT_IDS.some(j => level(e, j) === null));
  assert.ok(unsure.length > 5 && unsure.length < 40, String(unsure.length));
  for (const e of unsure) {
    const j = JOINT_IDS.find(o => level(e, o) === null);
    assert.match(fact(e, j), /not known yet$/);
  }
  for (const j of JOINT_IDS)
    for (const e of L.OFFERED.filter(o => level(o, j)))
      for (const o of others(e, [j], L.anything(), []).list) assert.notEqual(level(o, j), null, `${e.id} ${o.id} ${j}`);
});
test('an exercise of the person without a movement: only its muscles are known', () => {
  const own = { ...ex('back-squat'), id: 'own-1', motion: undefined, muscles: { quads: 1 } };
  assert.equal(level(own, 'knee'), 1);
  assert.equal(level(own, 'elbow'), null);
  assert.match(fact(own, 'elbow'), /not known yet/);
});
test('others: the same main muscle first with the part at rest, then with less of it, never one that is there already', () => {
  const free = L.anything();
  let marked = 0;
  let offers = 0;
  for (const e of L.OFFERED)
    for (const j of JOINT_IDS) {
      if (!level(e, j)) continue;
      marked++;
      const o = others(e, [j], free, ['leg-press']);
      if (o.list.length) offers++;
      for (const x of o.list) {
        assert.ok(x.muscles[o.goal] >= 0.7, `${e.id} ${x.id}`);
        assert.ok(o.rest ? level(x, j) === 0 : level(x, j) < level(e, j), `${e.id} ${x.id} ${j}`);
        assert.ok(x.id !== e.id && x.id !== 'leg-press');
      }
    }
  assert.ok(offers / marked > 0.7, `${offers} of ${marked}`);
  // For nothing but what hurts.
  assert.deepEqual(others(ex('leg-extension'), ['quads'], free, []), { rest: false, goal: undefined, list: [] });
});
test('two parts at once: an offer never uses one of them more', () => {
  const hurts = ['knee', 'lower_back'];
  const e = ex('back-squat');
  assert.deepEqual(usedBy(e, hurts), hurts);
  for (const o of others(e, hurts, L.anything(), []).list)
    for (const p of hurts) assert.ok((level(o, p) ?? 9) <= level(e, p), `${o.id} ${p}`);
});
test('it counts until midnight and is removed after it', t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 25, 23, 50) });
  L.hurts.setHurting(['knee', 'quads']);
  assert.deepEqual(L.hurts.hurting(), ['knee', 'quads']);
  assert.ok(localStorage.getItem('svalo-hurts'));
  t.mock.timers.setTime(new Date(2026, 11, 26, 0, 1).getTime());
  assert.deepEqual(L.hurts.hurting(), []);
  assert.equal(localStorage.getItem('svalo-hurts'), null);
});
test('it is in no record: not for the server, not in a backup, and clearing this phone takes it along', () => {
  L.hurts.setHurting(['knee']);
  assert.ok(!JSON.stringify(L.split(L.store.S)).includes('hurt'));
  L.store.forgetBeside();
  assert.deepEqual(L.hurts.hurting(), []);
  assert.equal(localStorage.getItem('svalo-hurts'), null);
});
test('clearing this phone takes the workouts of the old prototype along', () => {
  localStorage.setItem('svalo-early-form', '{"workouts":[1]}');
  L.store.forgetBeside();
  assert.equal(localStorage.getItem('svalo-early-form'), null);
});
test('a report never says that something hurts', () => {
  assert.equal(L.trail.nameOfRoute({ at: 'hurts' }), 'private');
  assert.equal(L.trail.nameOfRoute({ at: 'instead', k: 1 }), 'private');
  assert.ok(!L.trail.isOpen({ at: 'hurts' }) && !L.trail.isOpen({ at: 'instead' }));
});
test('somebody else who signs in on this phone does not see what hurts, whatever they choose', async () => {
  for (const [filled, choice] of [[false], [true, 'keep'], [true, 'clear']]) {
    globalThis.fetch = server({});
    const a = await phone();
    if (filled) a.store.update(o => void (o.notes = { dip: 'mine' }));
    a.hurts.setHurting(['knee']);
    await a.account.signOut(false);
    assert.deepEqual(a.hurts.hurting(), ['knee'], 'signed out, still the same person');
    const next = server({});
    globalThis.fetch = async (url, o) =>
      url.endsWith('/pair/finish')
        ? { ok: true, status: 200, json: async () => ({ me: { id: 'new', name: 'N' }, token: 'T' }) }
        : next(url, o);
    await a.account.pair('AAAA-BBBB');
    assert.equal(!!a.account.undecided(), filled);
    if (filled) a.account.decide(choice);
    assert.deepEqual(a.hurts.hurting(), [], `${filled} ${choice}`);
    assert.equal(localStorage.getItem('svalo-hurts'), null);
  }
});

// ---- for a coach

const DONE = [{ id: 'i', ex: 'back-squat', sets: [{ kg: 50, n: 5, done: 1 }] }];
const past = (id, more = {}) => ({ id, name: id, start: Date.now() - 36e5, end: Date.now() - 6e4, items: DONE, ...more });
const inBook = (id, body, more = {}) => ({ kind: 'workout', id, v: 1, body, ...more });
/** A server with these coaches. asked: what was sent to it. */
function withCoaches(coaches) {
  const s = server({});
  const asked = [];
  const f = async (url, o) => {
    if (!url.startsWith('/api/coach')) return s(url, o);
    if (f.down) throw new TypeError('no connection');
    asked.push([o.method, url, o.body && JSON.parse(o.body)]);
    if (o.method === 'PATCH')
      Object.assign(
        coaches.find(c => url.endsWith(c.id)),
        JSON.parse(o.body),
      );
    return { ok: true, status: 200, json: async () => structuredClone({ coaches, clients: [] }) };
  };
  return Object.assign(f, { asked, sync: s });
}
const coach = more => ({ id: 'c1', name: 'Adam', history: true, weight: false, since: 1, ...more });
/** Finishes a workout of one exercise while the knee hurts. */
function train(a, live = {}) {
  a.hurts.setHurting(['knee', 'quads']);
  a.store.update(s => {
    s.live = { workout: past('w'), item: 'i', set: 0, ...live };
    delete s.live.workout.end;
  });
  return a.actions.finish();
}
const hurtOf = (a, id = 'w') => a.store.S.mine.find(w => w.id === id).hurt;

test('what hurt goes into the workout only once the server says that a coach may see it', async () => {
  for (const [list, goes, waits] of [
    [[], false, false],
    [[coach({})], false, false], // an older server
    [[coach({ hurts: false, history: false })], false, false],
    [[coach({ hurts: false })], false, true],
    [[coach({ hurts: false }), coach({ id: 'c2', hurts: true })], true, false],
  ]) {
    globalThis.fetch = withCoaches(list);
    const a = await phone();
    assert.equal(train(a), 'w');
    assert.equal(hurtOf(a), undefined, 'never before the server was asked');
    await a.coaching.refreshCoach();
    assert.deepEqual(hurtOf(a), goes ? ['knee', 'quads'] : undefined, JSON.stringify(list));
    assert.deepEqual(Object.keys(a.hurts.waiting()), waits ? ['w'] : []);
  }
});
test('without a connection the workout is saved and what hurt waits, until midnight at most', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 25, 20, 0) });
  const f = withCoaches([coach({ hurts: true })]);
  globalThis.fetch = f;
  f.down = true;
  const a = await phone();
  train(a);
  await assert.rejects(a.coaching.refreshCoach(), { code: 'offline' });
  assert.equal(a.store.S.mine.length, 1);
  assert.equal(hurtOf(a), undefined);
  // It is still there when the app is opened again.
  assert.deepEqual(JSON.parse(localStorage.getItem('svalo-hurts')).after, { w: ['knee', 'quads'] });
  t.mock.timers.setTime(new Date(2026, 11, 26, 0, 1).getTime());
  f.down = false;
  await a.coaching.refreshCoach();
  assert.equal(hurtOf(a), undefined);
  assert.equal(localStorage.getItem('svalo-hurts'), null);
});
test('a day filled in later, a correction and "nothing hurts" say nothing', async () => {
  globalThis.fetch = withCoaches([coach({ hurts: true })]);
  for (const live of [{ later: { minutes: 30 } }, { was: past('w') }]) {
    const a = await phone();
    train(a, live);
    await a.coaching.refreshCoach();
    assert.equal(hurtOf(a), undefined);
  }
  const a = await phone();
  train(a);
  a.hurts.setHurting([]);
  await a.coaching.refreshCoach();
  assert.equal(hurtOf(a), undefined);
});
test('yes and no are kept, and the same coach is not asked about again', async () => {
  const f = withCoaches([coach({ hurts: false })]);
  globalThis.fetch = f;
  const a = await phone();
  train(a);
  await a.coaching.refreshCoach();
  assert.ok(!a.told.wasAsked('c1'));
  await a.coaching.showHurts('c1', true);
  assert.deepEqual(
    f.asked.filter(q => q[0] === 'PATCH'),
    [['PATCH', '/api/coach/coaches/c1', { hurts: true }]],
  );
  assert.ok(a.told.wasAsked('c1'));
  assert.deepEqual(hurtOf(a), ['knee', 'quads']);
  assert.deepEqual(a.account.signedIn().hurtTo, ['Adam']);
  a.told.askedAbout('c2');
  assert.ok(a.told.wasAsked('c2') && a.told.wasAsked('c1') && !a.told.wasAsked('c3'));
});
test('after a no, a yes on the same day does not bring up the workouts before it', async () => {
  globalThis.fetch = withCoaches([coach({ hurts: false })]);
  const a = await phone();
  train(a);
  await a.coaching.refreshCoach();
  assert.equal(a.coaching.toAsk().id, 'c1');
  a.told.askedAbout('c1');
  a.coaching.settleHurts();
  assert.deepEqual(a.hurts.waiting(), {});
  assert.deepEqual(a.hurts.hurting(), ['knee', 'quads'], 'the marks of today stay');
  await a.coaching.showHurts('c1', true);
  assert.equal(hurtOf(a), undefined);
});
test('a no from the server changes nothing and counts as no answer', async () => {
  const f = withCoaches([coach({ hurts: false })]);
  globalThis.fetch = async (url, o) =>
    o.method === 'PATCH'
      ? { ok: false, status: 403, json: async () => ({ error: { code: 'confirm', message: '' } }) }
      : f(url, o);
  const a = await phone();
  train(a);
  await assert.rejects(a.coaching.showHurts('c1', true), { code: 'confirm' });
  assert.equal(hurtOf(a), undefined);
  assert.ok(!a.told.wasAsked('c1'));
  assert.deepEqual(Object.keys(a.hurts.waiting()), ['w']);
});
test('no file holds it: neither the one saved by hand, nor the copy on the phone, nor the table', async () => {
  globalThis.fetch = server({});
  const a = await phone([inBook('w', past('w', { hurt: ['knee'] }))]);
  assert.deepEqual(hurtOf(a), ['knee']);
  for (const all of [false, true]) {
    const files = a.store.book.backup(all);
    assert.ok(!JSON.stringify(files).includes('hurt'));
    assert.deepEqual(files.find(r => r.id === 'w').body.items, DONE);
    // The same body each time, or the copy would be written again and again.
    assert.equal(files.find(r => r.id === 'w').body, a.store.book.backup(all).find(r => r.id === 'w').body);
  }
  assert.deepEqual(hurtOf(a), ['knee'], 'the workout itself keeps it');
});
test('taking it out reaches the workout, the bin and a version set aside, and can be undone', async () => {
  globalThis.fetch = server({});
  const a = await phone([
    inBook('w', past('w', { hurt: ['knee'] })),
    inBook('x', past('x', { hurt: ['hip'] })),
    { kind: 'trash', id: 'b', v: 1, body: { at: Date.now(), workout: past('b', { hurt: ['hip'] }) } },
    {
      kind: 'aside',
      id: 'q',
      v: 1,
      body: { id: 'q', at: 1, kind: 'workout', other: past('x', { hurt: ['hip'], name: 'other' }) },
    },
  ]);
  a.told.takeOutOf('w');
  assert.deepEqual([hurtOf(a), hurtOf(a, 'x')], [undefined, ['hip']]);
  a.told.takeAllOut();
  assert.ok(!JSON.stringify(a.split(a.store.S)).includes('"hurt"'));
  await sync(a);
  assert.ok(![...globalThis.fetch.records.values()].some(r => r.body?.hurt));
});
test('taken out elsewhere while the workout is being corrected here: it stays out', async () => {
  globalThis.fetch = server({});
  const a = await phone([inBook('w', past('w', { hurt: ['knee'] }))]);
  a.actions.correct(a.store.S.mine[0]);
  a.told.takeOutOf('w');
  a.actions.finish();
  assert.equal(hurtOf(a), undefined);
  assert.equal(a.store.S.asides.length, 0, 'and nobody is asked which version stays');
});
test('a copy without it meets the account that has it: nobody is asked', async () => {
  const w = past('w');
  for (const [copied, stays] of [
    [true, ['knee']],
    [undefined, undefined],
  ]) {
    const s = server({});
    s.put('workout', 'w', { ...w, hurt: ['knee'] });
    globalThis.fetch = s;
    const a = await phone([inBook('w', w, { unsent: true, ...(copied ? { copied } : {}) })]);
    await sync(a);
    assert.equal(a.store.S.asides.length, 0);
    // A copy the phone made by itself is older than the account. In a file nobody can tell whether it was taken out: then it stays out.
    assert.deepEqual(hurtOf(a), stays);
    assert.deepEqual(s.records.get('workout/w').body.hurt, stays);
  }
});
test('whatever a record holds there, the workout opens and only known parts are read', () => {
  const { hurtIn } = L.told;
  assert.deepEqual(hurtIn(past('w', { hurt: ['knee', 'knee', 'quads', 'heart', 7, null] })), ['knee', 'quads']);
  for (const hurt of ['knee', 7, null, {}, { length: 3 }]) assert.deepEqual(hurtIn(past('w', { hurt })), []);
  assert.deepEqual(hurtIn(past('w')), []);
  assert.equal(L.parts.partNames(['knee', 'lower_back']), 'Knee, lower back');
});
