// Rules that could be broken without any other test noticing, found by breaking them on purpose.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { another, done, item, L, smallStorage } from './app.mjs';

const DAY = 864e5;
const NOW = Date.UTC(2026, 11, 24, 18);

// ---- a file from a watch, built byte by byte
const EPOCH = 631065600; // seconds from 1970 to the first moment of these files
const START = 1_100_000_000;
/** A definition: fields are [number, size, type]. */
const shape = (id, message, fields, { big = false, extra = [] } = {}) => [
  0x40 | id | (extra.length ? 0x20 : 0),
  0,
  big ? 1 : 0,
  ...(big ? [message >> 8, message & 255] : [message & 255, message >> 8]),
  fields.length,
  ...fields.flat(),
  ...(extra.length ? [extra.length, ...extra.flat()] : []),
];
const num = (v, size, big) => {
  const bytes = Array.from({ length: size }, (_, k) => Math.floor(v / 256 ** k) % 256);
  return big ? bytes.reverse() : bytes;
};
const whole = (...parts) => {
  const all = parts.flat();
  return new Uint8Array([14, 0x20, 0, 0, ...num(all.length, 4), ...Buffer.from('.FIT'), 0, 0, ...all, 0, 0]);
};
const SET = 225;
const SESSION = 18;
/** Reps, weight, kind, start, category. */
const SET_FIELDS = [
  [3, 2, 132],
  [4, 2, 132],
  [5, 1, 0],
  [6, 4, 134],
  [7, 2, 132],
];
const one = (head, reps, kg, at, category, big) => [
  head,
  ...num(reps, 2, big),
  ...num(kg * 16, 2, big),
  1,
  ...num(START + at, 4, big),
  ...num(category, 2, big),
];
const repsOf = w => w.items.map(i => [i.name, i.sets.map(q => [q.reps, q.weight])]);

test('a watch file: sets go by their time, and without a session the workout begins with the first', () => {
  const w = L.readFit(whole(shape(0, SET, SET_FIELDS), one(0, 5, 60, 300, 28), one(0, 8, 50, 100, 28), one(0, 10, 20, 500, 7)));
  assert.deepEqual(repsOf(w), [
    [
      '28',
      [
        [8, 50],
        [5, 60],
      ],
    ],
    ['7', [[10, 20]]],
  ]);
  assert.equal(w.start, (START + 100 + EPOCH) * 1000);
  assert.equal('end' in w, false);
});
test('a watch file: the other order of bytes, short headers and fields of other makers', () => {
  const session = [
    [2, 4, 134],
    [7, 4, 134],
  ];
  const w = L.readFit(
    whole(
      shape(1, SESSION, session, { big: true }),
      [1, ...num(START, 4, true), ...num(3_600_000, 4, true)],
      shape(2, SET, SET_FIELDS, { big: true, extra: [[0, 3, 0]] }),
      [...one(2, 8, 50, 100, 28, true), 9, 9, 9],
      // A short header: bit 7, the kind in bits 5 and 6, and a time in the rest that must not be taken for the kind.
      [...one(0x80 | (2 << 5) | 13, 6, 55, 200, 28, true), 9, 9, 9],
    ),
  );
  assert.deepEqual(repsOf(w), [
    [
      '28',
      [
        [8, 50],
        [6, 55],
      ],
    ],
  ]);
  assert.deepEqual([w.start, w.end], [(START + EPOCH) * 1000, (START + 3600 + EPOCH) * 1000]);
});
test('a watch file that is damaged on the way keeps the sets before it', () => {
  const good = [shape(0, SET, SET_FIELDS), one(0, 8, 50, 100, 28)].flat();
  for (const bad of [
    one(3, 5, 60, 300, 28), // of a kind nobody described
    [0x40, 0, 0, SET, 0, 200, 1, 1], // describes more than the file holds
  ])
    assert.deepEqual(repsOf(L.readFit(whole(good, bad))), [['28', [[8, 50]]]]);
  assert.equal(L.readFit(whole(shape(0, SET, SET_FIELDS))), null, 'no sets');
});

// ---- Taking Turns, what one phone tells another
const link = (me, phone) => ({
  host: 'https://gym.example',
  room: 'r',
  key: 'k',
  phone,
  me,
  name: me === 'ana' ? 'Ana' : 'Ben',
  starter: me === 'ana',
  until: NOW + DAY,
  regs: {},
});
const live = (id, sets, together) => ({
  workout: { id, name: 'Legs', start: NOW, items: sets },
  item: sets[0]?.id ?? 'warm',
  set: 0,
  together: { people: [], order: ['me'], away: [], turn: 'me', ways: {}, same: {}, own: {}, ...together },
});
const squat = (id, ...sets) => ({ id, ex: 'back-squat', sets });
const open = kg => ({ kg, n: 5, bar: 20 });
/** Ana's phone, on which Ben was added by hand, and what a new phone of Ben makes of it. */
function pair(change, ticked = () => {}) {
  const ben = {
    id: 'ben',
    name: 'Ben',
    workout: { id: 'w2', name: 'Legs', start: NOW, items: [squat('b1', open(60), open(60))] },
    item: 'b1',
    set: 0,
  };
  const a = live('w1', [squat('a1', open(100), open(100))], {
    people: [ben],
    order: ['me', 'ben'],
    same: { b1: 'a1' },
    link: link('ana', 'A'.repeat(16)),
  });
  change(a);
  L.shared.note(a);
  const b = live('w3', [], { link: link('ben', 'B'.repeat(16)) });
  const hear = () => {
    const changed = L.shared.merge(b.together.link, new Map(Object.entries(structuredClone(a.together.link.regs))));
    L.shared.apply(b, changed, { fill() {}, ticked }, NOW);
  };
  hear();
  return { a, b, hear };
}
test('another phone gets the turn, the plates and who shares a rack', () => {
  const { a, b, hear } = pair(l => {
    l.together.turn = 'ben';
    l.together.ways = { a1: 'round' };
    l.together.kit = { plates: [20, 10, 5], fewest: true };
    l.together.bar = { at: 'a1', bar: 20, load: [20, 20] };
    l.together.own = { 40: [25, 15] };
  });
  const t = b.together;
  assert.deepEqual(t.order, ['ana', 'me']);
  assert.equal(t.turn, 'me');
  assert.deepEqual(t.ways, { a1: 'round' });
  assert.deepEqual(t.same, { b1: 'a1' });
  assert.deepEqual(t.kit, { plates: [20, 10, 5], fewest: true });
  assert.deepEqual(t.bar, { at: 'a1', bar: 20, load: [20, 20] });
  assert.deepEqual(t.own, { 40: [25, 15] });
  assert.deepEqual([b.item, b.set], ['b1', 0]);
  // And changes to it afterwards.
  a.together.ways = { a1: 'one' };
  a.together.own = {};
  delete a.together.bar;
  L.shared.note(a);
  hear();
  assert.deepEqual([t.ways, t.own, 'bar' in t], [{ a1: 'one' }, {}, false]);
});
test('a set done just now starts a rest on the other phone, one done long ago does not', () => {
  const heard = ago => {
    const rests = [];
    const { b } = pair(
      l => {
        l.together.people[0].workout.items[0].sets[0].done = NOW - ago;
      },
      (_, i, at) => rests.push([i.id, at]),
    );
    return [b.workout.items[0].sets[0].done, b.set, rests];
  };
  assert.deepEqual(heard(1000), [NOW - 1000, 1, [['b1', NOW - 1000]]]);
  // The clock of the other phone is ahead: never later than now.
  assert.deepEqual(heard(-60_000), [NOW, 1, [['b1', NOW]]]);
  assert.deepEqual(heard(DAY / 24), [NOW - DAY / 24, 1, []]);
});
test('a set and its superset change as the other phone says, and marks go away again', () => {
  const { a, b, hear } = pair(l => {
    const [i] = l.together.people[0].workout.items;
    i.ss = 'x';
    Object.assign(i.sets[1], { drop: true, down: true, band: { id: 'b', name: 'Red', kg: 5 } });
  });
  const [i] = b.workout.items;
  const { id, ...marked } = i.sets[1];
  assert.deepEqual([i.ss, marked], ['x', { ...open(60), drop: true, down: true, band: { id: 'b', name: 'Red', kg: 5 } }]);
  const theirs = a.together.people[0].workout.items[0];
  delete theirs.ss;
  theirs.sets[1] = { id, kg: 40, n: 3 };
  L.shared.note(a);
  hear();
  assert.equal('ss' in b.workout.items[0], false);
  assert.deepEqual(b.workout.items[0].sets[1], { id, kg: 40, n: 3 });
});

// ---- the path to a first pull-up
const pull = (ago, ex, ...sets) => ({
  id: `w${ago}`,
  name: '',
  start: NOW - ago * DAY,
  end: NOW - ago * DAY + 36e5,
  bodyKg: 80,
  items: [item(ex, ...sets)],
});
const path = { ex: 'pull-up', from: NOW - 300 * DAY };
const stand = log => L.standing(path, log, 80, NOW);
test('two workouts count as a row up to exactly 21 days apart, and a break begins after 56 days', () => {
  const helped = ago => pull(ago, 'pull-up~help:machine', { ...done(30, 8), rir: 1 });
  assert.equal(stand([helped(2), helped(23)]).step, 2);
  assert.equal(stand([helped(2), helped(23.01)]).step, 1);
  assert.equal(stand([helped(56), helped(60)]).weeks, undefined);
  assert.equal(stand([helped(56.01), helped(60)]).weeks, 8);
});
test('only sets that were done, and no drop sets, lead on along the path', () => {
  const good = { ...done(30, 8), rir: 1 };
  const twice = (...sets) => [pull(2, 'pull-up~help:machine', ...sets), pull(5, 'pull-up~help:machine', ...sets)];
  assert.equal(stand(twice(good)).step, 2);
  assert.equal(stand(twice({ ...good, done: undefined })).step, 1);
  assert.equal(stand(twice({ ...good, drop: true })).step, 1);
  // The last normal set is what counts, whatever was dropped after it.
  assert.equal(stand(twice(good, { ...done(70, 8), rir: 1, drop: true })).step, 2);
});

// ---- the lock screen
let n = 0;
test('an answer from the lock screen goes on only while its question is open', async () => {
  globalThis.localStorage = smallStorage();
  const a = await another(`leftovers${n++}`);
  await a.store.open();
  a.store.update(s => {
    Object.assign(s.settings, { lock: 'full', ask: 'every' });
    const set = () => ({ kg: 80, n: 8, bar: 20 });
    s.live = {
      workout: { id: 'w', name: '', start: 1, items: [{ id: 'a', ex: 'bench-press', sets: [set(), set(), set()] }] },
      item: 'a',
      set: 0,
    };
  });
  const tap = e => a.store.update(s => a.lock.hear(s, { workout: 'w', item: 'a', at: 1000 * e.s, ...e }));
  const now = () => [a.store.S.live.ask, a.store.S.live.set];
  tap({ s: 1, what: 'done', k: 0, kg: 80, n: 8 });
  assert.deepEqual(now(), ['a', 0]);
  tap({ s: 2, what: 'answer', k: 1, rir: 4 }); // about a set that is not done
  assert.deepEqual(now(), ['a', 0]);
  assert.equal(a.store.S.live.workout.items[0].sets[1].rir, undefined);
  tap({ s: 3, what: 'answer', k: 0, rir: 2 });
  assert.deepEqual(now(), [undefined, 1]);
  assert.equal(a.store.S.live.workout.items[0].sets[0].rir, 2);
});
