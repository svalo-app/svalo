// Logging from the lock screen: the phone goes through the workout in the same order and with the same numbers as the app,
// and every tap counts once, whenever and however often it arrives.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { another, L, smallStorage } from './app.mjs';

let n = 0;
const kinds = {
  bench: () => ({ id: 'a', ex: 'bench-press', sets: Array.from({ length: 3 }, () => ({ kg: 80, n: 8, bar: 20 })) }),
  curl: () => ({ id: 'b', ex: 'dumbbell-curl', sets: Array.from({ length: 2 }, () => ({ kg: 9, n: 10 })) }),
  pull: () => ({
    id: 'c',
    ex: 'pull-up',
    sets: [
      { kg: 0, n: 5 },
      { kg: 0, n: 4, down: true },
    ],
  }),
  plank: () => ({ id: 'd', ex: 'plank', sets: [{ kg: 0, n: 45 }] }),
  fresh: () => ({ id: 'e', ex: 'leg-press', sets: [{ kg: null, n: 10 }] }),
  drop: () => ({
    id: 'f',
    ex: 'leg-extension',
    sets: [
      { kg: 50, n: 10 },
      { kg: 40, n: 10, drop: true },
    ],
  }),
};
async function app(items, settings = {}) {
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const a = await another(`lock${n++}`);
  await a.store.open();
  a.store.update(s => {
    Object.assign(s.settings, { lock: 'full', language: 'en' }, settings);
    s.live = { workout: { id: 'w', name: 'Push', start: 1, items }, item: items[0].id, set: 0 };
  });
  return a;
}
const all = () => [kinds.bench(), kinds.curl(), kinds.pull(), kinds.plank(), kinds.fresh(), kinds.drop()];
const plan = a => a.lock.lockPlan(a.store.S);
const tap = (a, e) => a.store.update(s => a.lock.hear(s, { workout: 'w', at: 1000 * e.s, ...e }));
/** What the phone sends for a step. */
const doneOf = (p, step, s, more = {}) => ({
  s,
  what: 'done',
  item: step.item,
  k: step.k,
  ex: step.ex,
  ...(step.at >= 0 ? { kg: p.lists[step.list][step.at][0] } : {}),
  n: step.n,
  ...more,
});
const sets = a => a.store.S.live.workout.items.map(i => i.sets);

test('the steps come in the order the app goes, also through supersets and drop sets', async () => {
  for (const ss of [false, true]) {
    const items = all();
    if (ss) items[0].ss = items[1].ss = 'x';
    const a = await app(items);
    const p = plan(a);
    const app_ = [];
    while (a.store.S.live.workout.items.some(L.pending)) {
      const l = a.store.S.live;
      const step = p.steps[app_.length];
      assert.deepEqual([step.item, step.k], [l.item, l.set]);
      app_.push(`${l.item}${l.set}`);
      a.actions.tick();
      const now = a.store.S.live;
      assert.equal(step.rest, now.rest ? Math.round((now.rest.until - now.rest.from) / 1000) : 0, `rest after ${app_.at(-1)}`);
      assert.equal(!!step.ask, !!now.ask, `question after ${app_.at(-1)}`);
      if (now.ask) a.actions.answer(null);
    }
    assert.equal(p.steps.length, app_.length);
  }
});
test('taps on the phone give the same workout as taps in the app', async () => {
  const [a, b] = [await app(all()), await app(all())];
  const p = plan(a);
  let s = 0;
  for (const step of p.steps) {
    tap(a, doneOf(p, step, ++s));
    if (step.ask) tap(a, { s: ++s, what: 'left', item: step.item, k: step.k, rir: 1 });
    b.actions.tick();
    if (b.store.S.live.ask) b.actions.answer(1);
  }
  const bare = x => sets(x).map(l => l.map(({ done, ...q }) => ({ ...q, done: !!done })));
  assert.deepEqual(bare(a), bare(b));
  assert.equal(a.store.S.live.ask, b.store.S.live.ask);
});
test('the lists of weights hold what plus and minus in the app would give', async () => {
  const a = await app(all());
  const p = plan(a);
  const of = id => p.steps.find(s => s.item === id);
  const around = id => {
    const { list, at } = of(id);
    return p.lists[list].slice(Math.max(0, at - 1), at + 2).map(w => w[0]);
  };
  assert.deepEqual(around('a'), [77.5, 80, 82.5]);
  assert.deepEqual(around('b'), [8, 9, 10], 'by 1 kg up to 10, as in the rack');
  assert.equal(p.lists[of('a').list][0][0], 20, 'not below the bar');
  assert.equal(of('d').list, -1, 'no weight on a plank');
  assert.equal(of('e').at, -1, 'not known yet');
  assert.equal(of('e').unknown, true);
  assert.equal(p.lists[of('c').list][of('c').at][2], '', 'only reps on body weight');
});
test('a hold with dumbbells has a weight, a held body has none until one is typed', async () => {
  const hold = (id, ex, kg) => ({ id, ex, sets: [{ kg, n: 30 }] });
  const a = await app([
    hold('a', 'farmers-hold', 30),
    hold('b', 'farmers-hold', null),
    hold('c', 'plank', 0),
    hold('d', 'plank', 10),
  ]);
  const [known, open, body, more] = plan(a).steps;
  assert.ok(known.at >= 0 && known.unit, 'its weight can be changed');
  assert.ok(open.list >= 0 && open.unknown, 'and is asked for where nobody knows it');
  assert.equal(body.list, -1);
  assert.ok(more.list >= 0);
});
test('another weight and other reps go on to the later sets, even before the set is done', async () => {
  const a = await app([kinds.bench()]);
  tap(a, { s: 1, what: 'change', item: 'a', k: 0, kg: 82.5, n: 7 });
  assert.deepEqual(
    sets(a)[0].map(q => [q.kg, q.n, !!q.done]),
    [
      [82.5, 7, false],
      [82.5, 7, false],
      [82.5, 7, false],
    ],
  );
});
test('the same tap again, late or out of an older list, counts once', async () => {
  const a = await app([kinds.bench()]);
  const p = plan(a);
  const e = doneOf(p, p.steps[0], 5);
  tap(a, e);
  tap(a, e);
  assert.equal(sets(a)[0].filter(q => q.done).length, 1);
  assert.equal(a.store.S.live.set, 1);
  // Ticked in the app at the same moment as on the phone.
  a.actions.tick();
  tap(a, doneOf(p, p.steps[1], 6, { n: 3 }));
  assert.equal(sets(a)[0].filter(q => q.done).length, 2);
  assert.equal(sets(a)[0][1].n, 8);
});
test('how far the phone was heard is saved together with the set, and survives a restart', async () => {
  const store = smallStorage();
  globalThis.localStorage = store;
  globalThis.indexedDB = undefined;
  const a = await another(`lock${n++}`);
  await a.store.open();
  a.store.update(s => {
    s.settings.lock = 'full';
    s.live = { workout: { id: 'w', name: 'Push', start: 1, items: [kinds.bench()] }, item: 'a', set: 0 };
  });
  const p = plan(a);
  tap(a, doneOf(p, p.steps[0], 7));
  await a.store.settle();
  // Closed before the phone was told that it may forget the tap.
  const b = await another(`lock${n++}`);
  await b.store.open();
  assert.equal(b.store.S.live.heard, 7);
  tap(b, doneOf(p, p.steps[0], 7));
  assert.equal(sets(b)[0].filter(q => q.done).length, 1);
});
test('undo takes back the set, its answer and the rest', async () => {
  const a = await app([kinds.bench()], { ask: 'every' });
  const p = plan(a);
  tap(a, doneOf(p, p.steps[0], 1));
  assert.ok(a.store.S.live.ask);
  tap(a, { s: 2, what: 'left', item: 'a', k: 0, rir: 5 });
  assert.equal(sets(a)[0][0].rir, 5);
  assert.equal(a.store.S.live.set, 1);
  tap(a, { s: 3, what: 'undo', item: 'a', k: 0 });
  const { live } = a.store.S;
  assert.deepEqual(
    [live.set, live.rest, live.ask, sets(a)[0][0].done, sets(a)[0][0].rir],
    [0, undefined, undefined, undefined, undefined],
  );
});
test('the rest counts from the tap, not from when the app wakes up', async () => {
  const a = await app([kinds.bench()]);
  const p = plan(a);
  tap(a, doneOf(p, p.steps[0], 1, { at: 500_000 }));
  assert.equal(a.store.S.live.rest.from, 500_000);
  assert.equal(a.store.S.live.rest.until, 500_000 + p.steps[0].rest * 1000);
});
test('a set that arrives after the workout was finished is still added, once', async () => {
  const a = await app([kinds.bench(), kinds.curl()]);
  const p = plan(a);
  tap(a, doneOf(p, p.steps[0], 1));
  a.actions.answer(null);
  a.actions.finish();
  for (let k = 0; k < 2; k++) tap(a, doneOf(p, p.steps[1], 2, { n: 6 }));
  tap(a, doneOf(p, p.steps[3], 3));
  const w = a.store.S.mine[0];
  assert.deepEqual(
    w.items.map(i => [i.ex, i.sets.map(q => q.n)]),
    [
      ['bench-press', [8, 6]],
      ['dumbbell-curl', [10]],
    ],
  );
});
test('a set is kept when its place was removed, and dropped when its exercise was', async () => {
  const a = await app([kinds.bench(), kinds.curl()]);
  const p = plan(a);
  a.store.update(s => s.live.workout.items[0].sets.splice(2, 1));
  tap(a, doneOf(p, p.steps[2], 1));
  assert.equal(sets(a)[0].length, 3);
  a.store.update(s => s.live.workout.items.splice(1, 1));
  tap(a, doneOf(p, p.steps[3], 2));
  assert.equal(a.store.S.live.workout.items.length, 1);
});
test('the plan starts where the person is, with the last set before it to undo', async () => {
  const a = await app([kinds.bench(), kinds.curl()], { ask: 'every' });
  assert.equal(plan(a).at, 0);
  a.actions.tick();
  let p = plan(a);
  assert.deepEqual([p.at, p.ask, p.steps[0].k, p.steps[1].k], [1, 0, 0, 1]);
  a.actions.answer(2);
  a.actions.focus('b', 1); // out of order
  p = plan(a);
  assert.deepEqual([p.ask, p.steps[p.at].item, p.steps[p.at].k, p.steps[p.at + 1].k], [-1, 'b', 1, 0]);
  assert.equal(p.steps.length - p.at, 4);
});
test('nothing is told to the phone unless it was switched on, nor while writing down an old workout', async () => {
  assert.equal(L.fresh().settings.lock, 'off');
  const a = await app([kinds.bench()], { lock: 'off' });
  assert.equal(plan(a), null);
  a.store.update(s => {
    s.settings.lock = 'full';
    s.live.later = { minutes: 60 };
  });
  assert.equal(plan(a), null);
});
test('"Without them" shows no name, weight or number, and the taps still count', async () => {
  const a = await app(all(), { lock: 'quiet' });
  const p = plan(a);
  assert.deepEqual(p.lists, []);
  for (const s of p.steps) {
    assert.equal(s.title, 'Workout');
    for (const f of ['n', 'unit', 'word', 'list']) assert.ok(!(f in s), f);
  }
  assert.ok(!JSON.stringify(p.words).includes('Bench'));
  tap(a, { s: 1, what: 'done', item: 'a', k: 0, ex: 'bench-press' });
  assert.deepEqual([sets(a)[0][0].kg, sets(a)[0][0].n, !!sets(a)[0][0].done], [80, 8, true]);
});
test('the choice stays on this device', async () => {
  const a = await app([kinds.bench()]);
  const of = kind => a.split(a.store.S).find(p => p.kind === kind).body;
  assert.equal(of('device').lock, 'full');
  assert.ok(!('lock' in of('settings')));
});

/** One workout for both sides: the plan the page makes, what a person taps, and the list of taps the phone's own test (RoundTest.java) gets from it. */
const file = new URL('./lock-case.json', import.meta.url);
const story = () => [kinds.bench(), kinds.curl(), kinds.pull(), kinds.drop()];
test('the phone and the app make the same workout out of the same taps', async () => {
  const [a, b] = [await app(story()), await app(story())];
  const { plan: known, play, taps } = JSON.parse(readFileSync(file, 'utf8'));
  const p = JSON.parse(JSON.stringify(plan(a)));
  // A changed rule or text: node --test with WRITE=1, then run the phone's test, which says what its list is now.
  if (process.env.WRITE) writeFileSync(file, `${JSON.stringify({ plan: p, play, taps }, null, 1)}\n`);
  else assert.deepEqual(p, known);
  for (const e of taps) a.store.update(s => a.lock.hear(s, e));
  const { actions, store } = b;
  const set = () => {
    const l = store.S.live;
    return [l.workout.items.find(i => i.id === l.item), l.set];
  };
  for (const [what, by] of play) {
    const [i, k] = set();
    if (what === 'done') actions.tick();
    else if (what === 'left') actions.answer(by < 0 ? null : by);
    else if (what === 'reps') store.update(() => L.setReps(i, k, i.sets[k].n + by));
    else if (what === 'weight')
      store.update(() => {
        const e = L.exercise(i.ex);
        const rack = i.id === 'b' && ((kg, up) => L.nextDumbbell(kg, up, store.gymNow()));
        L.setWeight(i, k, L.nextWeight(e, i.sets[k].kg, by > 0, i.sets[k].bar, rack || undefined));
      });
    else {
      const l = store.S.live;
      const all = l.workout.items.flatMap(o => o.sets.map((q, n) => ({ o, q, n }))).filter(x => x.q.done);
      const last = all.at(-1);
      actions.focus(last.o.id, last.n);
      actions.untick();
    }
  }
  const bare = x => sets(x).map(l => l.map(({ done, ...q }) => ({ ...q, done: !!done })));
  assert.deepEqual(bare(a), bare(b));
});
test('with several people the lock screen leaves logging alone', async () => {
  const a = await app([kinds.bench()]);
  assert.ok(plan(a));
  a.store.update(s => {
    const { workout, item, set } = s.live;
    const their = { id: 'p', name: 'Petr', workout: { ...workout, id: 'p1' }, item, set };
    s.live.together = { order: ['me', 'p'], people: [their], turn: 'me', away: [], ways: {}, same: {}, own: {} };
  });
  assert.equal(plan(a), null);
});
