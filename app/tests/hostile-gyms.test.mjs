// Shared gyms made to do harm: by a code, a map link or an answer of a server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L, smallStorage } from './app.mjs';

globalThis.sessionStorage ??= smallStorage();
await L.store.open();
const W = L.gymWall,
  P = L.gymPlaces;
const G = L.sharedGym;
const readWall = W.readWall,
  wallCode = W.wallCode;
let seed = 20251225;
const rnd = n => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
const NASTY = [
  '__proto__',
  'constructor',
  '<img src=x onerror=alert(1)>',
  'javascript:alert(1)',
  'a|b',
  'x'.repeat(5000),
  '\u202e\u200b',
  '%',
  '"\'`',
  '&#x3c;',
  'gym-0001',
  'hall',
  'home',
  '../../me',
  'cz',
  'XX',
  'ab',
  '20812',
  '-1',
  '99999',
  '7',
  'v'.repeat(100),
  '__proto__7',
  '\0',
  '\ud800',
  '😀'.repeat(81),
  'geo:0,0',
  '?q=1&x=2#',
  '',
  ' ',
];
test('made up codes: never an error, and what is taken is sound', () => {
  const proto = Object.keys(Object.prototype).length;
  let read = 0;
  for (let k = 0; k < 60000; k++) {
    const f = ['G', 'gym-0001', 'A 1', 'B', 'cz', '20812'];
    for (let c = rnd(4); c > 0; c--) f[rnd(6)] = NASTY[rnd(NASTY.length)];
    const text = `${f.join('|')}\n${rnd(3) ? 'v7'.repeat(rnd(12)) : NASTY[rnd(NASTY.length)]}${rnd(9) ? '' : '\n'}`;
    let code;
    try {
      code = L.link.wrap('g1', text);
    } catch {
      continue;
    }
    if (!rnd(10)) code = code.slice(0, rnd(code.length));
    const o = readWall(code);
    if (typeof o === 'string') {
      assert.ok(['none', 'broken', 'newer', 'wrong'].includes(o));
      continue;
    }
    read++;
    assert.ok(o.id === '' || (/^[\w-]{4,64}$/.test(o.id) && !['home', 'other'].includes(o.id)));
    assert.equal(o.gym.private, !o.id);
    assert.ok([...o.gym.name].length <= 80 && o.gym.name.trim());
    assert.ok(!/[\u202a-\u202e\u200b\0]/.test(JSON.stringify(o.gym)));
    if (o.gym.address) assert.ok(P.soundAddress(o.gym.address));
    assert.ok(Object.keys(o.gym.answers).every(p => W.WALL_PARTS.includes(p)));
    for (const android of [true, false]) {
      const m = P.mapLink(o.gym, android);
      assert.ok(m === '' || m.startsWith(android ? 'geo:0,0?q=' : 'https://www.openstreetmap.org/search?query='), m);
      assert.ok(!/["<>\s]/.test(m));
      if (m) assert.equal(new URL(m).hash, '');
    }
  }
  assert.equal(Object.keys(Object.prototype).length, proto);
  assert.ok(read > 10000, `only ${read} could be read`);
});
test('a map link with a made up position', () => {
  for (const at of [
    [NaN, 1],
    [Infinity, 2],
    ['1&x=1', 2],
    ['javascript:1', 2],
    [1, '"><b>'],
  ])
    assert.equal(P.mapLink({ name: 'x', at }, false), '', String(at));
  const m = P.mapLink({ name: ')&q=evil"<', at: [50.1, 14.2] }, true);
  assert.ok(m.startsWith('geo:50.1,14.2?q=50.1,14.2('));
  assert.ok(!/["<>&]/.test(m.slice(5)));
});
test('a server answer with keys of objects and strange claims does not break the gym', () => {
  const base = { id: 'gym-0001', name: 'A', private: false, answers: { cable: 'here' }, bars: [], empty: {}, ratio: {}, rev: 1 };
  const evil = JSON.parse(
    '{"id":"gym-0001","name":"B","private":false,"rev":2,"answers":{"__proto__":"here","constructor":"gone"},"bars":[],"empty":{"__proto__":5},"ratio":{"toString":2}}',
  );
  for (const key of ['__proto__', 'constructor', 'toString', 'x'.repeat(500)])
    for (const field of [
      'name',
      'place',
      'part',
      'bar',
      'empty',
      'ratio',
      'address',
      'at',
      'closed',
      'removed',
      'owner',
      '__proto__',
    ])
      for (const mine of [true, false]) {
        const d = [
          { field, key, to: { polluted: 1 }, since: 1, mine },
          { field, to: null, since: 1, mine },
        ];
        const g = G.arrive(base, { ...evil, doubts: d }, []);
        assert.equal(g.id, 'gym-0001');
        assert.equal({}.polluted, undefined);
        assert.equal(g.polluted, undefined);
        G.sorted(g, []);
        G.newsOf(g);
        G.openKept(g);
        G.doubted(g);
        L.inside(g);
        L.possibleCount(L.inside(g));
      }
});
test('a gym of one person sends no address and no id into its code, whatever it holds', () => {
  const g = {
    id: 'secret-id-123',
    name: 'Home',
    private: true,
    answers: {},
    bars: [],
    empty: {},
    ratio: {},
    place: 'Secret 5',
    at: [50.123, 14.456],
    address: { street: 'Secret 5', town: 'Hidden', country: 'cz' },
  };
  const t = L.link.unwrap('g1', wallCode(g));
  for (const s of ['secret', 'Secret', 'Hidden', '50.12', 'cz']) assert.ok(!t.includes(s), s);
});
