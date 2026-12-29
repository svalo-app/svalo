// Templates inside links. A link is written by strangers and kept for years, so both sides are tested hard.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

const { readTemplate, templateLink, codeOf, sameTemplate, appLink, wordsFor } = L.link;
globalThis.location ??= { origin: 'https://example.org' };
const code = link => codeOf(link);
const b64 = b => Buffer.from(b).toString('base64url');
/** A link made by hand, with the right check characters. */
const forge = (text, format = '1') => {
  const bytes = Buffer.from(text);
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  h = (h >>> 24) ^ (h & 0xffffff);
  return format + b64(bytes) + b64([h >>> 16, h >>> 8, h]);
};
const full = {
  name: 'Tah a záda',
  items: [
    { ex: 'barbell-row', sets: 4, target: { n: [8, 10], kg: [40, 42.5] }, coach: 'Pomalu dolů' },
    { ex: 'pull-up~grip:wide', sets: 3, ss: 'x', target: { n: [4, 6] } },
    { ex: 'plank', sets: 2, ss: 'x', target: { n: [30, 30] } },
  ],
};

test('a template comes out of its link as it went in', () => {
  const r = readTemplate(code(templateLink(full, { kg: true, words: true })));
  assert.equal(r.name, full.name);
  assert.deepEqual(
    r.items.map(({ ss, ...i }) => ({ ...i, together: !!ss })),
    full.items.map(({ ss, coach, ...i }) => ({ ...i, together: !!ss })),
  );
  assert.equal(r.items[1].ss, r.items[2].ss);
  assert.notEqual(r.items[1].ss, 'x', 'an id of the sender came along');
  assert.deepEqual(r.said, { 'barbell-row': 'Pomalu dolů' });
  assert.deepEqual([r.unknown, r.usual, r.more], [0, [], 0]);
  assert.ok(
    r.items.every(i => !('coach' in i)),
    "a stranger's words stand where the AI reads instructions",
  );
});
test('every ready-made template fits into a link and a code to scan', () => {
  for (const o of L.ready.READY.map(L.ready.templateOf)) {
    const link = templateLink(o);
    assert.ok(link.length <= L.link.QR_LONGEST, `${o.name}: ${link.length}`);
    const r = readTemplate(code(link));
    assert.deepEqual(
      r.items.map(i => [i.ex, i.sets, i.target?.n]),
      o.items.map(i => [i.ex, i.sets, i.target?.n]),
    );
    assert.ok(sameTemplate(o, r), o.name);
  }
});
test('every exercise and every version survives the way there and back', () => {
  for (const e of L.EXERCISES)
    for (const ex of [e.id, ...L.choices(e).flatMap(g => g.values.filter(Boolean).map(v => L.versionId(e, { [g.id]: v })))]) {
      const r = readTemplate(code(templateLink({ name: 'One', items: [{ ex, sets: 1 }] })));
      assert.deepEqual([r.items?.[0].ex, r.usual], [ex, []], ex);
    }
});
test('links from the first day stay readable', () => {
  // Never change these three. They are in chats of real people.
  const first = {
    push: '1UHVzaApiZW5jaC1wcmVzc3wzCmRpcHwzIcCc',
    full: '1VGFoIGEgesOhZGEKYmFyYmVsbC1yb3d8NHx8OC0xMHw0MC00Mi41fFBvbWFsdSBkb2zFrwpwdWxsLXVwfmdyaXA6d2lkZXwzfGF8NC02CnBsYW5rfDJ8YXwzMA3CrT',
    week: '1UHVzaApiZW5jaC1wcmVzc3wzCgpQdWxsCnB1bGwtdXB8M3xhfDQtNgpiYXJiZWxsLXJvd3wzfGE-hRA',
  };
  assert.deepEqual(readTemplate(first.push), {
    name: 'Push',
    items: [
      { ex: 'bench-press', sets: 3 },
      { ex: 'dip', sets: 3 },
    ],
    own: [],
    unknown: 0,
    usual: [],
    more: 0,
  });
  const r = readTemplate(first.full);
  assert.ok(sameTemplate(r, full));
  assert.equal(readTemplate(first.week).more, 1);
});
test('nothing private is in a link', () => {
  const secret = 'SECRET';
  const o = {
    id: `${secret}1`,
    name: 'Legs',
    made: 77777,
    note: secret,
    said: { 'leg-press': `${secret}2` },
    items: [
      {
        ex: 'back-squat',
        sets: 3,
        ss: `${secret}3`,
        note: secret,
        band: { id: secret, name: secret },
        target: { n: [5, 8], kg: [77, 88] },
        coach: `${secret}4`,
      },
      { ex: 'leg-press', sets: 3, ss: `${secret}3`, last: secret, target: { kg: [99, 99] } },
    ],
  };
  const text = along => Buffer.from(code(templateLink(o, along)).slice(1, -4), 'base64url').toString();
  assert.equal(text(), 'Legs\nback-squat|3|a|5-8\nleg-press|3|a');
  assert.doesNotMatch(text(), /SECRET|77|88|99/);
  assert.doesNotMatch(text({ kg: true }), /SECRET/);
  assert.match(text({ kg: true }), /77-88/);
  assert.match(text({ words: true }), /SECRET4/);
  assert.doesNotMatch(text({ words: true }), /77|88|99|SECRET[13]|SECRET(?!\d)/);
  assert.match(text({ words: true }), /SECRET2/, 'words of an earlier sender go along with the switch');
});
test('a past workout goes as a plan, without what was lifted', () => {
  const w = {
    items: [
      {
        id: 'q',
        ex: 'back-squat',
        sets: [
          { kg: 123, n: 9, done: 1 },
          { kg: 123, n: 9, done: 1 },
        ],
        target: { n: [5, 8] },
      },
    ],
  };
  const items = L.planOf(w);
  const text = Buffer.from(
    code(templateLink({ name: 'Legs', items }, { kg: true, words: true })).slice(1, -4),
    'base64url',
  ).toString();
  assert.match(text, /^Legs\nback-squat\|2\|\|5-8/);
  assert.doesNotMatch(text, /123|9/);
});
test('a stroke, a line break and invisible letters cannot break the format', () => {
  const o = { name: 'A|B\n\nC\u202e\u200bD', items: [{ ex: 'back-squat', sets: 1, coach: 'one|two\nthree\u{e0041}' }] };
  const r = readTemplate(code(templateLink(o, { words: true })));
  assert.equal(r.name, 'A B CD');
  assert.equal(r.said['back-squat'], 'one two three');
});
test('what does not fit is said, not cut', () => {
  const many = n => ({ name: 'x', items: Array.from({ length: n }, () => ({ ex: 'back-squat', sets: 3 })) });
  assert.ok(templateLink(many(30)));
  assert.equal(templateLink(many(31)), null);
  assert.equal(templateLink({ name: 'x', items: [] }), null);
  assert.equal(templateLink({ name: 'x', items: [{ ex: 'back-squat', sets: 21 }] }), null);
  assert.equal(templateLink({ name: 'x', items: [{ ex: 'from-a-newer-app', sets: 1 }] }), null);
  const long = {
    name: 'x',
    items: ['back-squat', 'dip', 'plank', 'bench-press'].map(ex => ({ ex, sets: 3, coach: 'y'.repeat(499) })),
  };
  assert.equal(templateLink(long, { words: true }), null);
  assert.ok(templateLink(long));
});

const GOOD = 'Push\nbench-press|3|a|8-10|40-42.5|slowly\ndip|3|a';
test('the link made by hand is a good one', () => assert.equal(readTemplate(forge(GOOD)).items.length, 2));
test('one wrong value refuses the whole link', () => {
  const swap = (a, b) => GOOD.replace(a, b);
  const bad = {
    'no name': swap('Push', ''),
    'a name of invisible letters': swap('Push', '\u200b\u202e'),
    'long name': swap('Push', 'x'.repeat(81)),
    'stroke in the name': swap('Push', 'a|b'),
    'no exercises': 'Push',
    '31 exercises': `Push\n${Array(31).fill('dip|1').join('\n')}`,
    'no sets': swap('press|3', 'press|'),
    '0 sets': swap('press|3', 'press|0'),
    '21 sets': swap('press|3', 'press|21'),
    'a range of sets': swap('press|3', 'press|3-3'),
    'half a set': swap('press|3', 'press|2.5'),
    'sets as a word': swap('press|3', 'press|three'),
    '1e1 sets': swap('press|3', 'press|1e1'),
    'hex sets': swap('press|3', 'press|0x3'),
    'long superset': swap('|a|', '|ab|'),
    'superset of code': swap('|a|', '|<|'),
    'reps turned round': swap('8-10', '10-8'),
    'reps 0': swap('8-10', '0'),
    'reps 3601': swap('8-10', '3601'),
    'reps minus': swap('8-10', '-8'),
    'reps open': swap('8-10', '8-'),
    'reps with a point': swap('8-10', '8.5'),
    'reps Infinity': swap('8-10', 'Infinity'),
    'reps NaN': swap('8-10', 'NaN'),
    'reps with a space': swap('8-10', '8 - 10'),
    'other digits': swap('8-10', '٨'),
    'kg 1001': swap('40-42.5', '1001'),
    'kg with two points': swap('40-42.5', '4.2.5'),
    'kg with a comma': swap('40-42.5', '42,5'),
    'kg 1e3': swap('40-42.5', '1e3'),
    'kg turned round': swap('40-42.5', '42.5-40'),
    'long words': swap('slowly', 'x'.repeat(501)),
    'a seventh field': swap('slowly', 'slowly|more'),
    'no exercise': swap('bench-press', ''),
    'exercise of code': swap('bench-press', '<img src=x>'),
    'exercise in capitals': swap('bench-press', 'BENCH'),
    'empty version': swap('bench-press', 'bench-press~'),
    'a line with nothing at the end': `${GOOD}\n`,
  };
  for (const [what, text] of Object.entries(bad)) assert.equal(readTemplate(forge(text)), 'wrong', what);
});
test('names every object has are no exercises', () => {
  for (const id of ['constructor', 'tostring', 'valueof', '--proto--', 'hasownproperty'])
    assert.notEqual(readTemplate(forge(`x\n${id}|3\ndip|3`)).items?.length, 2, id);
  assert.equal(readTemplate(forge('x\n__proto__|3')), 'wrong');
  assert.equal(readTemplate(forge('x\nconstructor|3\ndip|3')).unknown, 1);
  assert.deepEqual(readTemplate(forge('x\npull-up~constructor:x|3')).usual, ['pull-up']);
});
test('what a newer Svalo knows is counted or named, never guessed', () => {
  const r = readTemplate(forge('x\nmoon-press|3|a\ndip|3|a\npull-up~grip:moon|2|||'.replace('|||', '')));
  assert.equal(r.unknown, 1);
  assert.deepEqual(
    r.items,
    [
      { ex: 'dip', sets: 3 },
      { ex: 'pull-up', sets: 2 },
    ],
    'a superset of one is none',
  );
  assert.deepEqual(r.usual, ['pull-up']);
  assert.equal(readTemplate(forge(GOOD, '2')), 'newer');
  assert.equal(readTemplate(forge(`${GOOD}\n\nPull\ndip|3`)).more, 1);
});
test('damaged links are refused at once', () => {
  const good = forge(GOOD);
  for (const n of [1, 2, 5, 9, 40]) assert.equal(readTemplate(good.slice(0, -n)), 'broken', `cut by ${n}`);
  assert.equal(readTemplate(''), 'none');
  assert.equal(readTemplate('join'), 'none');
  assert.equal(readTemplate('1'), 'broken');
  assert.equal(readTemplate(`1${'A'.repeat(8000)}`), 'wrong');
  assert.equal(readTemplate(forge(Buffer.from([0x50, 0xff, 0xfe]))), 'broken', 'no UTF-8');
  const start = performance.now();
  // The same damage in every run, so that a failure can be repeated.
  let seed = 7;
  const random = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 5000; k++) {
    const c = [...good];
    for (let j = 0; j <= random(3); j++) c[random(c.length)] = String.fromCharCode(33 + random(94));
    const r = readTemplate(c.join(''));
    assert.ok(typeof r === 'string' || c.join('') === good, c.join(''));
  }
  // Damage inside the text, with the check made right again: read or refused, never a crash.
  for (let k = 0; k < 5000; k++) {
    const b = Buffer.from(GOOD);
    for (let j = 0; j <= random(4); j++) b[random(b.length)] = random(256);
    const r = readTemplate(forge(b));
    if (typeof r === 'string') continue;
    assert.ok(r.items.every(i => i.sets >= 1 && i.sets <= 20 && !L.exercise(i.ex).unknown));
  }
  assert.ok(performance.now() - start < 3000);
});
test('a pasted text is searched for a template and for nothing else', () => {
  const link = templateLink(full);
  assert.equal(codeOf(`Look at this: ${link}, it is good`), code(link));
  assert.equal(codeOf(appLink(link)), code(link));
  assert.equal(codeOf('https://other.example/t#1abc'), '1abc', 'the address does not matter');
  for (const text of [
    'https://a.example/#join=abc',
    'https://a.example/t#join=abc',
    'svalo:t#join=abc',
    'svalo:t#coach=1abc',
    'svalo://join/abc',
    'hello',
    '',
  ])
    assert.equal(readTemplate(codeOf(text)), 'none', text);
});
test("the coach's words come before those of whoever sent the template", () => {
  assert.equal(wordsFor({ said: { dip: 'a' } }, { ex: 'dip~help:band', sets: 1 }), 'a');
  assert.equal(wordsFor({ said: { dip: 'a' } }, { ex: 'dip', sets: 1, coach: 'b' }), 'b');
  assert.equal(wordsFor({}, { ex: 'dip', sets: 1 }), '');
});
