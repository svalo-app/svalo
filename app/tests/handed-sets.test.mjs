// Sets handed to a friend by link or code. Whoever writes the link is a stranger to the phone that reads it.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { L } from './app.mjs';

const { store, hand, link } = L;
const { handLink, readHanded, sameSets, isHanded, overlapping } = hand;
globalThis.location ??= { origin: 'https://example.org' };
await store.open();
const START = Date.UTC(2026, 11, 24, 16, 0);
const band = { id: 'g', name: 'Green, the wide one', kg: 17.5 };
const w = (more = {}) => ({
  id: 'abcdefgh12',
  name: 'Hrudník a záda',
  start: START,
  end: START + 60 * 6e4,
  gym: 'hall',
  items: [
    {
      id: '1',
      ex: 'bench-press',
      sets: [
        { kg: 80, n: 8, bar: 20, rir: 2, done: 1 },
        { kg: 80, n: 8, bar: 20, rir: 2, done: 2 },
        { kg: 62.5, n: 12, bar: 20, drop: true, done: 3 },
        { kg: 80, n: 7, bar: 20 },
      ],
    },
    {
      id: '2',
      ex: 'pull-up',
      ss: 'x',
      sets: [
        { kg: 0, n: 4, down: true, done: 4 },
        { kg: 5, n: 6, rir: 0, done: 5 },
      ],
    },
    { id: '3', ex: 'plank', ss: 'x', sets: [{ kg: 0, n: 90, done: 6 }] },
    { id: '4', ex: 'pull-up~grip:wide', sets: [{ kg: 0, n: 10, band, done: 7 }] },
  ],
  ...more,
});
const code = o => link.codeOf(handLink(o));
const b64 = b => Buffer.from(b).toString('base64url');
/** A link made by hand, with the right check characters. */
const forge = (text, format = 'w1') => {
  const bytes = Buffer.from(text);
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  h = (h >>> 24) ^ (h & 0xffffff);
  return format + b64(bytes) + b64([h >>> 16, h >>> 8, h]);
};
const MIN = Math.round(START / 6e4).toString(36);
const HEAD = `Push|abcdefgh12|${MIN}|60|`;
const read = (rows, head = HEAD) => readHanded(forge([head, ...rows].join('\n')));
beforeEach(() =>
  store.update(s => {
    s.mine = [];
    s.gyms = [];
  }),
);

test('the sets come out of the link as they went in, only what was done', () => {
  const r = readHanded(code(w()));
  assert.equal(r.unknown, 0);
  assert.deepEqual(r.usual, []);
  const { workout: o } = r;
  assert.deepEqual([o.id, o.name, o.start, o.end], ['abcdefgh12', 'Hrudník a záda', START, START + 36e5]);
  const plain = q => ({ ...q, done: undefined, ...(q.band ? { band: { name: q.band.name, kg: q.band.kg } } : {}) });
  assert.deepEqual(
    o.items.map(i => [i.ex, i.sets.map(plain)]),
    w().items.map(i => [i.ex, i.sets.filter(q => q.done).map(plain)]),
  );
  assert.equal(o.items[1].ss, o.items[2].ss);
  assert.ok(o.items[1].ss && !o.items[0].ss && !o.items[3].ss);
  const times = o.items.flatMap(i => i.sets.map(q => q.done));
  assert.ok(times.every((at, k) => at > START && at <= o.end && (!k || at > times[k - 1])));
});
test('the same code read twice is the same workout', () => {
  const [a, b] = [1, 2].map(() => readHanded(code(w())).workout);
  assert.equal(a.id, b.id);
  assert.ok(sameSets(a, b));
  b.items[0].sets[0].kg = 82.5;
  assert.ok(!sameSets(a, b));
});
test('a code of a usual training stays small enough for a camera', () => {
  const long = w({
    items: Array.from({ length: 8 }, (_, k) => ({
      id: String(k),
      ex: 'bench-press',
      sets: Array.from({ length: 4 }, (_, n) => ({ kg: 60 + n * 2.5, n: 8, bar: 20, rir: 2, done: 1 })),
    })),
  });
  assert.ok(handLink(long).length < link.QR_LONGEST, String(handLink(long).length));
});
test('one that was left open for days can be handed on too, as a day', () => {
  const start = Date.now() - 3 * 864e5;
  const got = readHanded(code(w({ start, end: start + 30 * 36e5 }))).workout;
  assert.equal(got.end - got.start, 864e5);
});
test('a private gym, a note and the name of the person stay at home', () => {
  store.update(s => {
    s.gyms = [
      { id: 'garage', name: 'My garage', private: true, has: [], ratio: {} },
      { id: 'open', name: 'Open gym', has: [], ratio: {} },
    ];
  });
  const text = o => Buffer.from(code(o).slice(2, -4), 'base64url').toString();
  assert.doesNotMatch(text(w({ gym: 'garage', note: 'sore knee', bodyKg: 81 })), /garage|knee|81/);
  assert.match(text(w({ gym: 'open' })), /\|open\n/);
});
test('names cannot break the format or bring control characters', () => {
  const r = readHanded(code(w({ name: `A|B\nbench-press||1x1 \u202e\u0000${'x'.repeat(200)}` })));
  assert.equal(r.workout.items.length, 4);
  assert.ok(r.workout.name.length <= 80);
  // biome-ignore lint/suspicious/noControlCharactersInRegex: exactly these must be gone
  assert.doesNotMatch(r.workout.name, /[\n|\u0000\u202e]/);
});
test('one wrong value refuses all of it', () => {
  assert.equal(read(['bench-press||80x8']).workout.items.length, 1);
  for (const row of [
    '',
    'bench-press||',
    'bench-press||80',
    'bench-press||80x0',
    'bench-press||80x5*0',
    'bench-press||80x5*00',
    'bench-press||80x5;80x5*0',
    'bench-press||80x3601',
    'bench-press||1001x5',
    'bench-press||-5x5',
    'bench-press||80x8b0',
    'bench-press||80x8r9',
    'bench-press||80x8;<b>',
    'bench-press||80x8|more',
    'bench-press|A|80x8',
    '__proto__||80x8',
    'bench-press~grip:<img>||80x8',
    `bench-press||${Array(12).fill('80x8*99').join(';')}`,
  ])
    assert.equal(read([row]), 'wrong', row);
  assert.equal(read(Array(41).fill('bench-press||1x1')), 'wrong');
  assert.equal(read(['=|5', 'bench-press||1x1']), 'wrong');
  assert.equal(read([...Array(21).fill('=Red|5'), 'bench-press||1x1']), 'wrong');
  assert.equal(read([]), 'wrong');
  for (const head of [
    `Push|abcdefgh12|${MIN}|0|`,
    `Push|abcdefgh12|${MIN}|1441|`,
    `Push|abcdefgh12|${MIN}|5-6|`,
    `Push|abcdefgh12|1|60|`,
    `Push|abcdefgh12|zzzzzzzz|60|`,
    `Push|../../x|${MIN}|60|`,
    `Push|short|${MIN}|60|`,
    `Push|abcdefgh12|${MIN}|60|<x>`,
    `Push|abcdefgh12|${MIN}|60||x`,
    'Push',
    '',
  ])
    assert.equal(read(['bench-press||80x8'], head), 'wrong', head);
});
test('damaged, longer and newer codes are told apart', () => {
  const c = code(w());
  assert.equal(readHanded(`${c.slice(0, 20)}A${c.slice(21)}`), 'broken');
  assert.equal(readHanded(c.slice(0, -6)), 'broken');
  assert.equal(readHanded(`w2${c.slice(2)}`), 'newer');
  assert.equal(readHanded(`w1${'A'.repeat(link.READ)}`), 'wrong');
  assert.equal(readHanded('1abc'), 'none');
  assert.ok(!isHanded(link.codeOf(link.templateLink({ name: 'A', items: [{ ex: 'dip', sets: 3 }] }))));
  // Whatever is written there, nothing throws.
  let seed = 7;
  const next = n => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const good = Buffer.from(c.slice(2, -4), 'base64url').toString();
  for (let k = 0; k < 3000; k++) {
    const text = [...good];
    for (let m = 0; m < 1 + next(4); m++) text[next(text.length)] = [...'|;x*@rdvb=~:\n09zé'][next(17)];
    const r = readHanded(forge(text.join('')));
    if (typeof r === 'string') continue;
    for (const s of r.workout.items.flatMap(i => i.sets))
      assert.ok(s.n >= 1 && s.n <= 3600 && (s.kg == null || (s.kg >= 0 && s.kg <= 1000)));
  }
});
test('an exercise of a newer version is left out and counted, an unknown version comes as the usual one', () => {
  const r = read(['no-such-lift||10x5', 'bench-press~grip:sideways||80x8', 'plank||0x60']);
  assert.equal(r.unknown, 1);
  assert.equal(r.workout.items.length, 2);
  assert.equal(r.usual.length, 1);
});
test('what the friend logged around that time is found, the same workout is not', () => {
  const { workout } = readHanded(code(w()));
  const own = (id, from, to) => ({ ...w(), id, start: START + from * 6e4, end: START + to * 6e4 });
  store.update(s => {
    s.mine = [own('earlier000', -90, -10), own('abcdefgh12', 0, 60)];
  });
  assert.equal(overlapping(workout), undefined);
  store.update(s => {
    s.mine = [own('during0000', 30, 90)];
  });
  assert.equal(overlapping(workout).id, 'during0000');
});
