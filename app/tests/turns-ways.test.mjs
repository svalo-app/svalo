// Made-up trainings with two or three phones in sync, in a fixed order that chance chose once. The phones hear of each other late, in any order
// or through a third one, and one may be closed and opened. No ticked set may get lost, and all must show the same in the end.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { another, smallStorage } from './app.mjs';

// Words at the bottom go after five seconds, and tries after a failure come later still. Nothing here waits for them, so they must not keep this file open.
const wait = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...more) => {
  const clock = wait(f, ms, ...more);
  if (ms >= 5000) clock.unref();
  return clock;
};
globalThis.location = new URL('https://gym.example/');
// Ids are made of the time and of chance, and lists are put in order by them. Here they are the same every time.
let clock = Date.UTC(2026, 11, 1);
Date.now = () => (clock += 10);
let any = 1;
crypto.getRandomValues = into => into.map(() => (any = (any * 48271) % 2147483647));
const apps = [];
for (const name of ['ann', 'ben', 'cid']) {
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const app = await another(`turns-${name}`);
  await app.store.open();
  apps.push(app);
}
const EXERCISES = ['bench-press', 'back-squat', 'pull-up', 'dumbbell-curl', 'plank', 'push-up', 'pull-up'];
const RED = { id: 'red', name: 'Red' };
const BAND = 'pull-up~help:band';
const WAYS = {
  'pull-up': [
    { ex: 'pull-up' },
    { ex: 'pull-up', down: true },
    { ex: BAND },
    { ex: BAND, band: RED },
    { ex: 'pull-up~help:machine' },
  ],
  'push-up': [{ ex: 'push-up' }, { ex: 'push-up~body:kneeling' }],
};
const live = a => a.store.S.live;
const link = a => live(a).together.link;
const ME = 'me';

/** What one phone sends, read by another. The room and its server only carry this text, see rooms.mjs for tests with them. */
function hear(a, from) {
  const got = a.shared.readText(from.shared.textOf(link(from)));
  assert.ok(got instanceof Map, 'every phone can read the others');
  const changed = a.shared.merge(link(a), got);
  if (!changed.size) return 0;
  const hooks = { fill() {}, ticked: (p, i, at) => a.actions.ticked(a.store.S, p, i, at) };
  a.store.update(s => a.shared.apply(s.live, changed, hooks));
  a.shared.note(live(a));
  return changed.size;
}
const personOf = (a, id) => (id === ME ? link(a).me : id);
/** Everybody's done sets as this phone has them. */
const doneOn = a =>
  new Set(
    live(a).together.order.flatMap(id =>
      a.turns
        .placeOf(live(a), id)
        .workout.items.flatMap(i => i.sets.filter(q => q.done).map(q => `${personOf(a, id)}:${i.id}:${q.id}`)),
    ),
  );
/** What the screens of a phone are made from, without whose turn it is: a phone that still asks somebody how hard it was gives the turn on in its own way. How hard a set was stays on the phone of whoever did it. */
const picture = a => ({
  away: live(a)
    .together.away.map(id => personOf(a, id))
    .sort(),
  ways: live(a).together.ways,
  same: live(a).together.same,
  bar: live(a).together.bar,
  people: a.shared.peopleIn(link(a)).map(id => {
    const p = a.turns.placeOf(live(a), id === link(a).me ? ME : id);
    return [
      id,
      p.workout.items.map(i => [
        i.id,
        i.ex,
        i.ss ?? '',
        i.sets.map(q => [q.id, q.kg, q.n, !!q.drop, !!q.done, !!q.down, q.band?.name]),
      ]),
    ];
  }),
});

function training(number) {
  let seed = number * 104_729 + 1;
  const chance = n => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const pick = list => list[chance(list.length)];
  const phones = apps.slice(0, 2 + chance(2));
  for (const a of phones)
    a.store.update(s => {
      Object.assign(s, { live: null, mine: [], buddies: [], gymId: 'home' });
      s.settings.ask = pick(['never', 'last', 'every']);
    });
  const items = Array.from({ length: 1 + chance(3) }, () => ({ ex: pick(EXERCISES), sets: 1 + chance(3) }));
  const [first] = phones;
  first.actions.startWith({ name: 'Legs', regions: [], items }, [{ id: 'guest', name: 'Guest' }]);
  const room = { host: 'https://gym.example', room: 'r'.repeat(16), key: 'k'.repeat(22), until: Date.now() + 9e6 };
  const phoneName = k => `phone${k}`.padEnd(16, '0');
  first.store.update(s => {
    s.live.together.kit = { plates: [20], fewest: false };
    s.live.together.link = { ...room, starter: true, phone: phoneName(0), me: 'ma', name: 'Ann', regs: {} };
  });
  first.shared.note(live(first));
  for (const [k, a] of phones.entries()) {
    if (!k) continue;
    const from = { ...room, starter: false, phone: phoneName(k), me: '', name: '', regs: {} };
    for (const b of phones.slice(0, k)) a.shared.merge(from, b.shared.readText(b.shared.textOf(link(b))));
    const people = a.shared.peopleIn(from).map(id => ({ id, name: id, phone: !!a.shared.phoneIn(from, id), away: false }));
    a.room.join(
      { link: from, people, title: 'Legs' },
      `P${k}`,
      people.some(p => p.id === 'guest' && !p.phone) && !chance(3) ? 'guest' : undefined,
    );
    a.shared.note(live(a));
  }
  /** Sets that somebody ticked, and those that somebody took back on any phone. */
  const ticked = new Set();
  const takenBack = new Set();
  const steps = [];
  const story = () => `training ${number}: ${steps.join(', ')}`;
  const TAKES = ['untick', 'undo last', 'undo', 'remove exercise', 'remove set'];
  const act = {
    tick(a, d, i, q) {
      if (d.ask) return a.actions.answer(pick([null, 1]));
      if (!q || q.done) return;
      if (q.kg == null) a.store.update(() => a.setWeight(i, d.set, 40));
      a.actions.tick();
    },
    round: (a, _, i) => i && a.actions.tickRound(a.turns.stationOf(live(a), i.id)),
    weight: (a, d, i, q) => q && a.store.update(() => a.setWeight(i, d.set, 10 + chance(90))),
    'add exercise': a => a.actions.addExercises([pick(EXERCISES)]),
    'other exercise': (a, _, __, ___, ids) => a.actions.swap(pick(ids), pick(EXERCISES)),
    'remove exercise': (a, _, __, ___, ids) => ids.length > 1 && a.actions.removeItem(pick(ids)),
    order: (a, _, __, ___, ids) => a.actions.reorder(chance(ids.length), chance(ids.length)),
    superset(a, _, __, ___, ids) {
      const [one, two] = [pick(ids), pick(ids)];
      if (one !== two) a.actions.joinWith(one, two);
    },
    apart: (a, _, __, ___, ids) => a.actions.split(pick(ids)),
    look: (a, _, __, ___, ids) => a.actions.focus(pick(ids)),
    later: (a, _, __, ___, ids) => a.actions.doLater(pick(ids)),
    'add set': (a, _, i) => i && a.actions.addSet(),
    'drop set': (a, _, i) => i && a.actions.addSet(true),
    'remove set': (a, _, i) => i?.sets.length > 1 && a.actions.removeSet(),
    way(a, d, i) {
      const all = i && WAYS[i.ex.split('~')[0]];
      if (all) a.actions.takeWay(d, i, pick(all));
    },
    untick: (a, _, __, q) => q?.done && a.actions.untick(),
    'undo last': a => a.actions.undoLast(),
    undo: a => a.store.toast?.undo?.(),
    leave: a => {
      const who = pick(live(a).together.order);
      a.store.update(() => a.turns.leave(live(a), who));
    },
    'close and open'(a) {
      const saved = JSON.parse(JSON.stringify(live(a)));
      a.store.update(s => {
        s.live = saved;
        a.mend(s);
      });
      a.store.hush();
      a.shared.restate(link(a));
    },
  };
  const EVERY = [...Object.keys(act), 'way', 'way', 'undo', 'tick', 'tick', 'tick', 'tick', 'hear', 'hear', 'hear', 'hear'];
  for (let k = 0; k < 25; k++) {
    const a = pick(phones);
    const what = pick(EVERY);
    steps.push(`${phones.indexOf(a)} ${what}`);
    if (what === 'hear') {
      hear(a, pick(phones.filter(b => b !== a)));
      continue;
    }
    const was = doneOn(a);
    const d = a.actions.desk();
    const i = a.actions.current(d);
    const ids = d.workout.items.map(o => o.id);
    if (ids.length) act[what](a, d, i, i?.sets[d.set], ids);
    a.shared.note(live(a));
    const now = doneOn(a);
    for (const id of now) if (!was.has(id)) ticked.add(id);
    for (const id of was) {
      if (now.has(id)) continue;
      assert.ok(TAKES.includes(what), `"${what}" took a ticked set away. ${story()}`);
      takenBack.add(id);
    }
  }
  let rounds = 0;
  for (let news = 1; news; rounds++) {
    assert.ok(rounds < 20, `the phones never come to rest. ${story()}`);
    news = 0;
    for (const a of phones) for (const b of phones) if (a !== b) news += hear(a, b);
  }
  const [one, ...others] = phones.map(picture);
  for (const o of others) assert.deepEqual(o, one, `the phones differ. ${story()}`);
  for (const a of phones) {
    const done = doneOn(a);
    for (const id of ticked) assert.ok(done.has(id) || takenBack.has(id), `lost the set ${id}. ${story()}`);
    const here = a.turns.present(live(a));
    if (here.length) assert.ok(here.includes(live(a).together.turn), `it is the turn of somebody who left. ${story()}`);
    for (const p of a.turns.everybody(live(a)))
      for (const i of p.workout.items)
        assert.equal(new Set(i.sets.map(q => q.id)).size, i.sets.length, `a set twice. ${story()}`);
  }
}
// TRAININGS=5000 node --test tests/turns-ways.test.mjs tries more of them.
const TRAININGS = Number(process.env.TRAININGS ?? 150);
test('made-up trainings with phones in sync: no ticked set gets lost and all show the same in the end', () => {
  for (let k = 1; k <= TRAININGS; k++) training(k);
});
