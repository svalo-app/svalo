// Exercises people make themselves: what they count for, where they are offered, and what a stranger's may do.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { done, item, L } from './app.mjs';

globalThis.location ??= { origin: 'https://gym.example', hash: '', pathname: '/' };
await L.store.open();
const { S, update } = L.store;
const row = {
  id: 'own-abcdef123',
  name: 'Meadows row',
  load: 'plates',
  sides: true,
  needs: [['t-bar'], ['barbell', 'ez-bar']],
  muscles: { lats: 0.95, biceps: 0.5 },
  like: 't-bar-row',
};
const own = (...list) =>
  update(s => {
    s.own = list;
  });
const workout = (id, ex, start, ...sets) => ({ id, name: 'W', start, end: start + 6e5, items: [item(ex, ...sets)] });
const DAY = 864e5;

test('only what a screen can draw is taken for an own exercise', () => {
  assert.ok(L.soundOwn(row));
  assert.ok(L.soundOwn({ ...row, needs: [], muscles: {}, later: { a: 1 } }), 'a field of a newer app stays');
  assert.ok(L.soundOwn({ ...row, other: { name: 'Sled', gyms: ['a'] }, now: 't-bar-row' }));
  for (const bad of [
    null,
    {},
    { ...row, id: 'bench-press' },
    { ...row, id: 'own-ABC defg' },
    { ...row, name: ' ' },
    { ...row, name: 5 },
    { ...row, load: 'rocket' },
    { ...row, needs: 'bar' },
    { ...row, needs: [[]] },
    { ...row, needs: [['Bar Bell']] },
    { ...row, muscles: null },
    { ...row, muscles: [1] },
    { ...row, muscles: { lats: 2 } },
    { ...row, muscles: { lats: 'much' } },
    { ...row, muscles: { lats: Number.NaN } },
    { ...row, other: 'Sled' },
    { ...row, other: { name: 'Sled', gyms: [1] } },
    { ...row, now: 7 },
    { ...row, like: 5 },
    { ...row, note: 7 },
    { ...row, from: {} },
    { ...row, asked: null },
  ])
    assert.equal(L.soundOwn(bad), false, JSON.stringify(bad));
  assert.match(L.newOwnId(), L.OWN_ID);
});
test('a report names the exercise of ours it was joined to, and covers the names of guests', () => {
  const guest = { ...row, id: 'own-zelda00002', name: 'Chest', other: { name: 'Sled', gyms: [] } };
  L.setOwn([{ ...row, now: 't-bar-row' }]);
  L.setGuests('link', [guest]);
  assert.equal(L.trail.realExercise(row.id), 't-bar-row');
  assert.equal(L.trail.realExercise('pull-up~help:band'), 'pull-up~help:band');
  assert.equal(L.trail.realExercise(guest.id), '');
  assert.deepEqual(L.guestNames(), ['Chest', 'Sled']);
  assert.equal(L.exercise('own-nobody0001').name, 'Custom exercise', 'an id says nothing, also not in a file');
  L.setOwn([]);
  L.setGuests('link', []);
});
test('it has a name, muscles and a place in the list, but no movement that is not its own', () => {
  own(row);
  const e = L.exercise(row.id);
  assert.equal(L.names.nameOf(row.id), 'Meadows row');
  assert.equal(e.load, 'plates');
  assert.ok(e.sides && !e.unknown && !e.light);
  assert.equal(L.motionOf(e), undefined);
  assert.ok(L.offered().some(o => o.id === row.id));
  assert.ok(!L.OFFERED.some(o => o.id === row.id), 'our list stays ours');
  assert.ok(
    L.find(
      'meadows',
      L.offered().map(o => o.id),
    ).has(row.id),
  );
  assert.equal(L.match.match('Meadows Row'), row.id, 'found again in a file of another app');
  own({ ...row, old: true });
  assert.equal(L.names.nameOf(row.id), 'Meadows row', 'removed ones keep their name in workouts');
  assert.ok(!L.offered().some(o => o.id === row.id));
  own({ ...row, muscles: { lats: 0.9, __proto__: 1, tail: 0.9 } });
  assert.deepEqual(L.exercise(row.id).muscles, { lats: 0.9 }, 'a muscle nobody knows counts for nothing');
});
test('it counts on the body map by its own muscles, and not at all without any', () => {
  const w = workout('w', row.id, Date.now() - DAY, done(40, 10, 1), done(40, 10, 1));
  own(row);
  const { muscles } = L.scoreHistory([w]);
  assert.ok(muscles.get('w').lats > muscles.get('w').biceps && muscles.get('w').biceps > 0);
  own({ ...row, muscles: {} });
  assert.deepEqual(
    Object.values(L.scoreHistory([w]).muscles.get('w') ?? {}).filter(v => v > 0),
    [],
  );
});
test('the gym decides: listed parts, alternatives, and equipment the person typed', () => {
  own(row);
  const e = () => L.exercise(row.id);
  assert.deepEqual(L.missing(e(), { 't-bar': 'here', 'ez-bar': 'here', barbell: 'gone' }), []);
  assert.deepEqual(L.missing(e(), { 't-bar': 'gone', 'ez-bar': 'here' }), ['t-bar']);
  const gym = id => ({
    id,
    name: id,
    private: true,
    answers: { 't-bar': 'here', barbell: 'here' },
    bars: [],
    empty: {},
    ratio: {},
  });
  own({ ...row, other: { name: 'Sled', gyms: ['a'] } });
  assert.deepEqual(L.missing(e(), L.inside(gym('a'))), []);
  const [lack] = L.missing(e(), L.inside(gym('b')));
  assert.equal(L.names.partName(lack), 'Sled');
  assert.deepEqual(L.missing(e(), L.inside(L.NO_GYM)), [], 'without a gym everything is offered');
  L.made.setOther(row.id, 'b', true);
  assert.deepEqual(S.own[0].other.gyms, ['a', 'b']);
  L.made.setOther(row.id, 'a', false);
  assert.deepEqual(S.own[0].other.gyms, ['b']);
});
test('joined to one of ours, its sets count there, and apart again nothing is lost', () => {
  const start = Date.now() - DAY;
  own({ ...row, load: L.exercise('t-bar-row').load, sides: false });
  update(s => {
    s.mine = [workout('w', row.id, start, done(60, 8, 1))];
    s.notes = { [row.id]: 'Elbow in' };
  });
  const before = structuredClone(S.mine);
  L.made.join(S.own[0], L.exercise('t-bar-row'));
  assert.equal(L.baseId(row.id), 't-bar-row');
  assert.equal(L.names.nameOf(row.id), L.names.nameOf('t-bar-row'));
  assert.ok(L.store.lastTime('t-bar-row'), 'the history is one');
  assert.equal(L.store.noteOf('t-bar-row'), 'Elbow in');
  assert.deepEqual(
    L.scoreHistory(S.mine).muscles,
    L.scoreHistory([{ ...S.mine[0], items: [item('t-bar-row', ...S.mine[0].items[0].sets)] }]).muscles,
  );
  assert.ok(!L.offered().some(o => o.id === row.id), 'one of them is enough in the list');
  assert.deepEqual(S.mine, before, 'the workout is not touched');
  // A friend gets ours, not a second description of it.
  const link = L.link.templateLink({ name: 'Back', items: [{ ex: row.id, sets: 3 }] });
  assert.deepEqual(L.link.readTemplate(L.link.codeOf(link)).items, [{ ex: 't-bar-row', sets: 3 }]);
  L.made.part(S.own[0]);
  assert.equal(L.baseId(row.id), row.id);
  assert.equal(L.store.lastTime('t-bar-row'), undefined);
  assert.ok(L.store.lastTime(row.id));
  own({ ...row, now: 'not-made-yet' });
  assert.equal(L.names.nameOf(row.id), 'Meadows row', 'an exercise only a newer app knows changes nothing here');
});
test('it is offered to be joined only when name and kind of weight are the same', () => {
  const ours = L.exercise('t-bar-row');
  const same = { ...row, name: 'T Bar Rows', load: ours.load, sides: !!ours.sides };
  own(same);
  assert.equal(L.made.arrived(same)?.id, 't-bar-row');
  for (const o of [
    { ...same, name: 'Meadows row' },
    { ...same, load: 'band' },
    { ...same, timed: true },
    { ...same, old: true },
    { ...same, now: 't-bar-row' },
  ]) {
    own(o);
    assert.equal(L.made.arrived(o), null);
  }
});

const readable = link => Buffer.from(L.link.codeOf(link).slice(1, -4), 'base64url').toString();
const sent = (o, along) =>
  L.link.templateLink(
    {
      name: 'Pull day',
      items: [
        { ex: 'pull-up', sets: 3 },
        { ex: o.id, sets: 3 },
      ],
    },
    along,
  );
test('in a link it goes along whole, without its id and without a note nobody switched on', () => {
  const o = { ...row, note: 'Stand beside it.', other: { name: 'Sled', gyms: ['secret-gym'] }, asked: 'secret-asked' };
  own(o);
  const link = sent(o);
  assert.doesNotMatch(readable(link), /abcdef|secret|Stand/);
  const r = L.link.readTemplate(L.link.codeOf(link));
  const [got] = r.own;
  assert.notEqual(got.id, o.id);
  assert.equal(r.items[1].ex, got.id);
  const { id: _, from, ...rest } = got;
  assert.equal(from, 'link');
  const { id: _id, ...said } = row;
  assert.deepEqual(rest, { ...said, other: { name: 'Sled', gyms: [] } }, 'where it stands stays here');
  assert.equal(L.link.readTemplate(L.link.codeOf(sent(o, { words: true }))).own[0].note, 'Stand beside it.');
  assert.ok(L.soundOwn(got));
});
test('a movement somebody made themselves stays with them: no link carries it, and none brings one', () => {
  const move = { svalo: 'movement', v: 1, name: 'Secret swing', like: 't-bar-row', body: {} };
  own(row);
  const without = sent(row, { words: true, kg: true });
  own({ ...row, move });
  assert.ok(L.soundOwn({ ...row, move }));
  assert.equal(sent({ ...row, move }, { words: true, kg: true }), without);
  assert.ok(!('move' in L.link.readTemplate(L.link.codeOf(without)).own[0]));
  const more = `Day\nown-a|3\n\n|own\nown-a|Row|plates||||||note|${JSON.stringify(move)}`;
  assert.equal(L.link.readTemplate(L.link.wrap('1', more)), 'wrong');
});
test('what a stranger writes into a link is refused or harmless', () => {
  const read = (...lines) => L.link.readTemplate(L.link.wrap('1', ['Day\nown-a|3\n', '|own', ...lines].join('\n')));
  const good = 'own-a|Row|plates|s|t-bar|lats95';
  assert.equal(read(good).own.length, 1);
  for (const bad of [
    'own-a||plates||t-bar|lats95',
    'own-a|Row|rocket||t-bar|lats95',
    'bench-press|Row|plates||t-bar|lats95',
    `own-a|${'x'.repeat(61)}|plates||t-bar|lats95`,
    `own-a|Row|plates||${Array(7).fill('t-bar').join(',')}|lats95`,
    `own-a|Row|plates||t-bar|${Array(31).fill('lats95').join(',')}`,
    `own-a|Row|plates||t-bar|lats95||${'x'.repeat(61)}`,
    `own-a|Row|plates||t-bar|lats95|||${'x'.repeat(501)}`,
    `${good}||||more`,
  ])
    assert.equal(read(bad), 'wrong', bad.slice(0, 60));
  assert.equal(read(...Array(31).fill(good)), 'wrong');
  for (const odd of [
    'own-a|Row|plates||t-bar|__proto__95',
    'own-a|Row|plates||t-bar|constructor95',
    'own-a|Row|plates||__proto__|lats95',
  ]) {
    const r = read(odd);
    if (typeof r !== 'string') assert.ok(L.soundOwn(r.own[0]) && !('polluted' in {}), odd);
  }
  assert.equal({}.lats, undefined);
  const hidden = read('own-a|R\u202eow\u200b|plates||t-bar|lats95');
  assert.equal(hidden.own[0].name, 'Row', 'nothing invisible');
  // Without its description the row is one exercise more that nobody knows.
  const none = L.link.readTemplate(L.link.wrap('1', 'Day\npull-up|3\nown-a|3'));
  assert.equal(none.unknown, 1);
  assert.equal(none.own.length, 0);
});
test("somebody else's can be looked at but is never offered, and a client's only in a plan for them", () => {
  own();
  L.setGuests('link', [{ ...row, id: 'own-link00001' }]);
  L.setGuests('client', [{ ...row, id: 'own-client001', name: 'Hers' }]);
  assert.equal(L.names.nameOf('own-link00001'), 'Meadows row');
  assert.equal(L.names.nameOf('own-client001'), 'Hers');
  assert.ok(!L.offered().some(e => e.own));
  assert.deepEqual(
    L.guestsOffered().map(e => e.id),
    ['own-client001'],
  );
  L.setGuests('link', []);
  L.setGuests('client', []);
  assert.ok(L.exercise('own-link00001').unknown);
});
test('sets a friend logged for somebody go along without the exercises that friend does not have', () => {
  own(row);
  const start = Date.now() - DAY;
  const w = { ...workout('0123456789abcdef', 'pull-up', start, done(null, 8)), start, end: start + 6e5 };
  w.items.push(item(row.id, done(40, 10)));
  const link = L.hand.handLink(w);
  assert.doesNotMatch(readable(link), /abcdef123|Meadows/);
  const got = L.hand.readHanded(L.link.codeOf(link));
  assert.equal(got.workout.items.length, 1);
  assert.equal(got.unknown, 1);
});
test('one that a deleted workout or a friend still has keeps its name when it is removed', () => {
  const w = workout('w1', row.id, Date.now() - DAY, done(40, 10));
  const clear = () =>
    update(s => {
      s.mine = [];
      s.trash = [];
      s.buddies = [];
      s.templates = [];
    });
  clear();
  for (const [where, put] of [
    ['trash', s => (s.trash = [{ at: Date.now(), workout: w }])],
    ['a friend', s => (s.buddies = [{ id: 'b1', name: 'Petr', at: w.start, past: [w] }])],
    ['a template', s => (s.templates = [{ id: 't1', name: 'T', items: [{ ex: row.id, sets: 3 }] }])],
  ]) {
    own(row);
    update(put);
    assert.ok(L.made.removeOwn(row.id), where);
    assert.equal(L.names.nameOf(row.id), 'Meadows row', where);
    assert.ok(!L.offered().some(e => e.id === row.id), where);
    clear();
  }
  own(row);
  assert.ok(!L.made.removeOwn(row.id));
  assert.deepEqual(L.store.S.own, []);
  assert.equal(L.names.nameOf(row.id), 'Custom exercise', 'never the bare id');
});
test('nobody is offered a removed or a weightless one in place of another', () => {
  own(
    { ...row, needs: [] },
    { ...row, id: 'own-gone00001', name: 'Gone', needs: [], old: true },
    { ...row, id: 'own-light0001', name: 'Light', needs: [], muscles: {} },
  );
  const l = L.substitutes(L.exercise('t-bar-row'), {}, 50).map(e => e.id);
  assert.ok(!l.includes('own-gone00001') && !l.includes('own-light0001'));
  own();
});
