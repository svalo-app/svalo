// Taking Turns, rule by rule, on made-up trainings: whose sets a phone keeps, who comes next, and what a message between phones does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

const { store, turns, shared } = L;
await store.open();
const [ONE, TWO, THREE] = ['a', 'b', 'c'].map(c => c.repeat(16));
const set = (id, ...done) => ({ id, kg: 60, n: 8, ...(done.length ? { done: done[0] } : {}) });
const item = (id, ex, ...sets) => ({ id, ex, sets });
const workout = (...items) => ({ id: 'w', name: 'Legs', start: 1, items });
const person = (id, items, more = {}) => ({
  id,
  name: id,
  workout: workout(...items),
  item: items[0]?.id ?? 'warm',
  set: 0,
  ...more,
});
const squat = (who, sets = 2) => item(`${who}-squat`, 'back-squat', ...Array.from({ length: sets }, (_, k) => set(`${who}${k}`)));
/** A training of the owner and these people. link: with phones in sync. */
function live(people, { link, items = [squat('me')], ...more } = {}) {
  const { workout: w, item: at, set: k } = person('me', items);
  const order = ['me', ...people.map(p => p.id)];
  const together = { order, people, turn: 'me', away: [], ways: {}, same: {}, own: {}, ...more };
  const room = {
    host: 'https://gym.example',
    room: 'r',
    key: 'k',
    phone: ONE,
    me: 'mia',
    name: 'Mia',
    starter: true,
    until: 9e15,
    regs: {},
  };
  return { workout: w, item: at, set: k, together: link ? { ...together, link: { ...room, ...link } } : together };
}

test('a damaged training together is told from a sound one', () => {
  const good = () => live([person('p', [squat('p')])]);
  assert.ok(turns.fits(good().together));
  assert.ok(turns.fits(live([person('p', [squat('p')])], { link: {} }).together));
  const bad = {
    order: ['p'],
    people: [],
    turn: 'nobody',
    away: undefined,
    ways: null,
    same: 5,
    own: undefined,
    link: {},
    kit: { plates: 5 },
  };
  for (const [k, v] of Object.entries(bad)) {
    const { together } = live([person('p', [squat('p')])], k === 'kit' ? { link: {} } : {});
    assert.ok(!turns.fits({ ...together, [k]: v }), k);
  }
  for (const p of [
    { name: 5 },
    { workout: undefined },
    { workout: workout(item('x', 'dip')) },
    { workout: workout({ id: 'x', ex: 'dip' }) },
  ]) {
    const l = live([person('p', [squat('p')], p)]);
    const empty = p.workout?.items[0]?.sets?.length === 0;
    assert.ok(!turns.fits(l.together), empty ? 'an exercise without sets' : JSON.stringify(p));
  }
});
test('whose sets a phone keeps: its own, and of those without a phone the one that started or the last one left', () => {
  const people = () => [person('ben', [squat('ben')], { phone: TWO }), person('cid', [squat('cid')])];
  const kept = l => turns.keptHere(l).map(p => turns.personOf(p)?.id ?? 'me');
  assert.deepEqual(kept(live(people())), ['me', 'ben', 'cid'], 'without phones in sync all of them');
  assert.deepEqual(kept(live(people(), { link: { starter: true } })), ['me', 'cid']);
  assert.deepEqual(kept(live(people(), { link: { starter: false } })), ['me']);
  assert.deepEqual(
    kept(live(people(), { link: { starter: false }, away: ['ben'] })),
    ['me', 'cid'],
    'nobody else is left to keep them',
  );
  const must = l => turns.mustFinish(l);
  assert.deepEqual(must(live(people())), ['me', 'ben', 'cid']);
  assert.deepEqual(must(live(people(), { link: { starter: true } })), ['me', 'cid']);
  assert.deepEqual(must(live(people(), { link: { starter: true }, away: ['cid'] })), ['me']);
  const asked = l => turns.everybody(l).map(p => turns.asksHere(l, p));
  assert.deepEqual(asked(live(people())), [true, true, true]);
  assert.deepEqual(asked(live(people(), { link: {} })), [true, false, true], 'their own phone asks them');
});
test('sets ticked here for somebody whose own phone never said that it knows are kept here as well', () => {
  const ben = () => person('ben', [item('ben-squat', 'back-squat', set('b0', 100), set('b1', 200), set('b2'))], { phone: TWO });
  const key = k => `d:ben:ben-squat:${k}`;
  const reg = at => [1, 0, ONE, [at, 'back-squat', null]];
  const lost = link => {
    const l = live([ben()], { link });
    return turns.unheard(l, l.together.people[0]).flatMap(i => i.sets.map(q => q.id));
  };
  assert.deepEqual(lost({ regs: {} }), ['b0', 'b1']);
  const regs = { [key('b0')]: reg(100), [key('b1')]: reg(200) };
  assert.deepEqual(lost({ regs }), ['b0', 'b1'], 'sent, but not confirmed');
  assert.deepEqual(lost({ regs, told: { [key('b0')]: 100 } }), ['b1']);
  assert.deepEqual(lost({ regs, told: { [key('b0')]: 100, [key('b1')]: 199 } }), ['b1'], 'it knows of another time only');
  assert.deepEqual(lost({ regs, told: { [key('b0')]: 100, [key('b1')]: 200 } }), []);
  assert.deepEqual(lost({ regs: { ...regs, [key('b0')]: [2, 0, ONE, 0] }, told: { [key('b0')]: 100, [key('b1')]: 200 } }), [
    'b0',
  ]);
  const alone = live([ben()]);
  assert.deepEqual(turns.unheard(alone, alone.together.people[0]), [], 'this phone keeps everything anyway');
  const mine = live([ben()], { link: {} });
  mine.workout.items[0].sets[0].done = 1;
  assert.deepEqual(turns.unheard(mine, mine), [], 'the owner is here');
});
test('who comes next: whoever waits at the same exercise, then more sets of the same person, then whoever has any', () => {
  const next = (l, at = ['me-squat']) => {
    turns.passOn(l, new Set(at));
    return l.together.turn;
  };
  const at = (id, sets) => person(id, [item(`${id}-squat`, 'back-squat', ...sets)]);
  const same = { 'p-squat': 'me-squat', 'q-squat': 'me-squat' };
  const open = id => [set(`${id}0`)];
  const over = id => [set(`${id}0`, 5)];
  assert.equal(next(live([at('p', open('p')), at('q', open('q'))], { same })), 'p');
  assert.equal(next(live([at('p', over('p')), at('q', open('q'))], { same })), 'q');
  assert.equal(next(live([at('p', open('p')), at('q', open('q'))], { same, away: ['p'] })), 'q');
  assert.equal(next(live([at('p', open('p')), at('q', open('q'))], { same, turn: 'q' })), 'me', 'round the circle');
  assert.equal(next(live([at('p', open('p')), at('q', open('q'))], { same, turn: 'p' })), 'q');
  assert.equal(next(live([at('p', open('p'))], {})), 'me', 'the other one stands at another exercise');
  const done = [item('me-squat', 'back-squat', set('m', 5))];
  assert.equal(next(live([at('p', open('p'))], { items: done })), 'p', 'who has any');
  assert.equal(next(live([at('p', over('p'))], { items: done })), 'me', 'nobody has: it stays');
  assert.equal(
    next(live([at('p', over('p')), at('q', over('q'))], { items: done, away: ['me'] })),
    'p',
    'but not with somebody who left',
  );
  const asks = { ...at('q', over('q')), ask: 'q-squat' };
  assert.equal(next(live([at('p', open('p')), asks], { same })), 'q', 'an open question comes first');
  assert.equal(next(live([at('p', open('p')), asks], { same, link: {} })), 'p', 'with a phone each nobody waits for an answer');
  const drop = [item('me-squat', 'back-squat', set('m0', 5), { ...set('m1'), drop: true })];
  const dropped = live([at('p', open('p'))], { items: drop, same });
  dropped.set = 1;
  assert.equal(next(dropped), 'me', 'a drop set follows at once');
  const alone = { workout: workout(squat('me')), item: 'me-squat', set: 0 };
  assert.doesNotThrow(() => turns.passOn(alone, new Set()));
  assert.equal(turns.skipTo(alone), undefined);
});
test('leaving stops what runs for that person, only once, and never the last one', () => {
  const p = person('p', [squat('p')], { ask: 'p-squat', rest: { from: 1, until: 2 }, hold: { from: 1 }, warm: { from: 1 } });
  const l = live([p], { turn: 'p' });
  turns.leave(l, 'p');
  assert.deepEqual([l.together.away, l.together.turn], [['p'], 'me']);
  for (const k of ['ask', 'rest', 'hold', 'warm']) assert.ok(!(k in l.together.people[0]), k);
  assert.equal(l.together.people[0].workout.items[0].sets.length, 2, 'the sets stay');
  turns.leave(l, 'p');
  turns.leave(l, 'me');
  assert.deepEqual(l.together.away, ['p']);
});
test('everybody goes to one exercise: the turn stays while that person has a set there', () => {
  const two = who => [squat(who), item(`${who}-dip`, 'dip', set(`${who}d`))];
  const same = { 'p-squat': 'me-squat', 'p-dip': 'me-dip' };
  const l = live([person('p', two('p'))], { items: two('me'), same, turn: 'p' });
  turns.goTo(l, 'me-dip');
  assert.deepEqual([l.item, l.together.people[0].item, l.together.turn], ['me-dip', 'p-dip', 'p']);
  l.together.people[0].workout.items[1].sets[0].done = 5;
  turns.goTo(l, 'me-dip');
  assert.equal(l.together.turn, 'me');
  l.workout.items[1].sets[0].done = 6;
  turns.goTo(l, 'me-dip');
  assert.equal(l.together.turn, 'me', 'nobody has one: it stays');
  assert.deepEqual(turns.waiting(l, 'me-dip'), []);
  assert.deepEqual([turns.roundsLeft(l, 'me-dip'), turns.roundsLeft(l, 'me-squat')], [0, 2]);
});
test('given the turn, somebody goes to that exercise, but an open question there stays open', () => {
  const l = live([person('p', [squat('p')], { ask: 'p-squat', set: 1 })], { same: { 'p-squat': 'me-squat' } });
  turns.giveTurn(l, 'p', 'me-squat');
  assert.deepEqual([l.together.turn, l.together.people[0].ask], ['p', 'p-squat']);
  const other = live([person('p', [item('p-dip', 'dip', set('d')), squat('p')], { ask: 'p-dip' })], {
    same: { 'p-squat': 'me-squat' },
  });
  turns.giveTurn(other, 'p', 'me-squat');
  assert.deepEqual([other.together.people[0].item, other.together.people[0].ask], ['p-squat', undefined]);
  turns.giveTurn(other, 'me');
  assert.equal(other.together.turn, 'me');
});
test('a whole round while the bar stays as it is, one by one while plates change or a clock runs', () => {
  const at = (kg, bar = 20) => person('p', [item('p-squat', 'back-squat', { ...set('p0'), kg, bar })]);
  const mine = kg => [item('me-squat', 'back-squat', { ...set('m0'), kg, bar: 20 })];
  const way = (p, items, more) => turns.wayAt(live([p], { items, same: { 'p-squat': 'me-squat' }, ...more }), 'me-squat');
  assert.equal(way(at(60), mine(60)), 'round');
  assert.equal(way(at(62.5), mine(60)), 'one');
  assert.equal(way(at(60, 15), mine(60)), 'one', 'another bar');
  assert.equal(way(at(null), mine(null)), 'one', 'nobody knows yet');
  const free = who => item(`${who}-squat`, 'push-up', set(`${who}0`));
  assert.equal(way(person('p', [free('p')]), [free('me')]), 'round');
  const held = who => item(`${who}-squat`, 'plank', set(`${who}0`));
  assert.equal(way(person('p', [held('p')]), [held('me')]), 'one');
  assert.equal(way(at(62.5), mine(60), { ways: { 'me-squat': 'round' } }), 'round', 'once begun it stays');
  assert.equal(way(at(60), mine(60), { away: ['p'] }), 'one', 'alone there is no round');
  const l = live([at(62.5)], { items: mine(60), same: { 'p-squat': 'me-squat' } });
  turns.keepWay(l, 'me-squat');
  l.workout.items[0].sets[0].kg = 62.5;
  assert.equal(turns.wayAt(l, 'me-squat'), 'one');
});
test('the coming sets for the plates: four rounds in the order of the turns, only at this bar', () => {
  const sets = (who, n) => Array.from({ length: n }, (_, k) => ({ ...set(`${who}${k}`), kg: 60 + k }));
  const l = live(
    [person('p', [item('p-squat', 'back-squat', ...sets('p', 6))]), person('q', [item('q-press', 'leg-press', ...sets('q', 6))])],
    {
      items: [item('me-squat', 'back-squat', { ...set('m0', 5) }, ...sets('m', 6).slice(1))],
      same: { 'p-squat': 'me-squat', 'q-press': 'me-squat' },
      turn: 'p',
    },
  );
  assert.deepEqual(
    turns.coming(l, 'me-squat').map(o => o.set.id),
    ['p0', 'm1', 'p1', 'm2', 'p2', 'm3', 'p3', 'm4'],
  );
  l.together.people[0].workout.items[0].sets[1].kg = null;
  assert.deepEqual(
    turns.coming(l, 'me-squat', 2).map(o => o.set.id),
    ['p0', 'm1', 'm2'],
  );
});
test('the last set done is found whoever did it, and nobody who left is asked for it', () => {
  const p = person('p', [item('p-squat', 'back-squat', set('p0', 300), set('p1'))]);
  const l = live([p], { items: [item('me-squat', 'back-squat', set('m0', 200), set('m1', 250))] });
  const last = () => turns.lastDone(l) && [turns.lastDone(l).id, turns.lastDone(l).k];
  assert.deepEqual(last(), ['p', 0]);
  l.together.away = ['p'];
  assert.deepEqual(last(), ['me', 1]);
  l.workout.items[0].sets = [set('m0')];
  assert.equal(last(), null);
});

// ---- between phones

/** Two phones with the same training: what one notes, the other reads and brings in. */
function pair() {
  const mine = () => [squat('m'), item('m-dip', 'dip', set('md'))];
  const a = live([person('ben', [squat('b')], { phone: TWO }), person('cid', [squat('c')])], {
    link: {},
    items: mine(),
    kit: { plates: [20, 10], fewest: false },
  });
  assert.ok(shared.note(a), 'everything is new');
  const b = live([], { link: { phone: TWO, me: 'ben', name: 'Ben', starter: false }, items: [], order: ['me'] });
  const ticks = [];
  const filled = [];
  const hooks = { fill: i => filled.push(i), ticked: (p, i, at) => ticks.push([turns.personOf(p)?.id ?? 'me', i.id, at]) };
  const send = (from, to, now) => {
    const changed = shared.merge(to.together.link, shared.readText(shared.textOf(from.together.link)));
    if (changed.size) shared.apply(to, changed, hooks, now);
    return changed;
  };
  send(a, b);
  filled.length = 0;
  return { a, b, send, ticks, filled };
}
const people = l => l.together.people.map(p => [p.id, p.name, p.phone]);
test('the first message brings the whole training: people, whose phone is whose, sets, plates', () => {
  const { a, b, send } = pair();
  assert.deepEqual(people(b), [
    ['mia', 'Mia', ONE],
    ['cid', 'cid', undefined],
  ]);
  assert.deepEqual(b.together.order, ['mia', 'me', 'cid']);
  assert.equal(b.together.turn, 'mia');
  assert.deepEqual(
    b.workout.items.map(i => [i.id, i.ex, i.sets.map(q => q.id)]),
    [['b-squat', 'back-squat', ['b0', 'b1']]],
  );
  assert.deepEqual(
    b.together.people[0].workout.items.map(i => i.id),
    ['m-squat', 'm-dip'],
  );
  assert.deepEqual(b.together.kit, { plates: [20, 10], fewest: false });
  assert.equal(shared.titleIn(b.together.link), 'Legs');
  assert.deepEqual(shared.exercisesOf(b.together.link, 'mia'), ['back-squat', 'dip']);
  assert.equal(shared.note(b), false, 'and there is nothing to send back');
  assert.equal(send(b, a).size, 0);
});
test('a tick goes over with its time, and how hard it was only for somebody without a phone', () => {
  const { a, b, send, ticks } = pair();
  const now = 1e12;
  const [mine, cid] = [a.workout.items[0].sets[0], a.together.people[1].workout.items[0].sets[0]];
  Object.assign(mine, { done: now - 5000, rir: 3 });
  Object.assign(cid, { done: now - 4000, rir: 2, bar: 15, drop: true, down: true, band: { id: 'red', name: 'Red', kg: 9 } });
  assert.ok(shared.note(a));
  assert.equal(shared.note(a), false, 'once is enough');
  send(a, b, now);
  const there = b.together.people.map(p => p.workout.items[0].sets[0]);
  assert.deepEqual([there[0].done, there[0].rir], [now - 5000, undefined]);
  assert.deepEqual(there[1], {
    id: 'c0',
    kg: 60,
    n: 8,
    bar: 15,
    drop: true,
    down: true,
    band: { id: 'red', name: 'Red', kg: 9 },
    done: now - 4000,
    rir: 2,
  });
  assert.deepEqual(
    ticks.map(t => t[0]),
    ['mia', 'cid'],
  );
  // Taken back, with everything that belonged to it.
  for (const k of ['done', 'rir', 'bar', 'drop', 'down', 'band']) delete cid[k];
  a.together.people[1].workout.items[0].sets[0] = cid;
  shared.note(a);
  b.together.people[1].rest = { from: 1, until: 2 };
  send(a, b, now);
  assert.deepEqual(b.together.people[1].workout.items[0].sets[0], { id: 'c0', kg: 60, n: 8 });
  assert.equal(b.together.people[1].rest, undefined, 'the rest after it ends too');
});
test('an old tick starts no rest, and a clock that runs ahead does not put a set into the future', () => {
  const { a, b, send, ticks } = pair();
  const now = 1e12;
  a.workout.items[0].sets[0].done = now - 10 * 6e4;
  shared.note(a);
  send(a, b, now);
  assert.deepEqual(ticks, []);
  a.workout.items[0].sets[1].done = now + 9e6;
  shared.note(a);
  send(a, b, now);
  assert.equal(b.together.people[0].workout.items[0].sets[1].done, now);
  assert.equal(ticks.length, 1);
});
test('a set that somebody took off the list after it was done on another phone stays, behind the done ones', () => {
  const { a, b, send } = pair();
  a.workout.items[0].sets[0].done = 100;
  shared.note(a);
  // Meanwhile Ben took both exercises of Mia away.
  b.together.people[0].workout.items = [item('new', 'plank', set('n0'))];
  shared.note(b);
  send(a, b, 1e12);
  send(b, a, 1e12);
  send(a, b, 1e12);
  const list = p => p.workout.items.map(i => [i.id, i.sets.map(q => q.id)]);
  assert.deepEqual(list(a), [
    ['new', ['n0']],
    ['m-squat', ['m0']],
  ]);
  assert.deepEqual(list(b.together.people[0]), list(a));
  assert.equal(a.workout.items[1].ex, 'back-squat');
});
test('the higher count wins, then the person’s own phone, then the higher phone, and the same again is no news', () => {
  const name = (count, own, phone, value) => new Map([['n:p1', [count, own, phone, value]]]);
  const link = { regs: {} };
  const says = (...r) => [shared.merge(link, name(...r)).size, link.regs['n:p1'][3]];
  assert.deepEqual(says(2, 0, TWO, 'two'), [1, 'two']);
  assert.deepEqual(says(1, 1, THREE, 'older'), [0, 'two']);
  assert.deepEqual(says(2, 0, ONE, 'lower phone'), [0, 'two']);
  assert.deepEqual(says(2, 0, THREE, 'three'), [1, 'three']);
  assert.deepEqual(says(2, 1, ONE, 'their own'), [1, 'their own']);
  assert.deepEqual(says(2, 1, ONE, 'their own'), [0, 'their own']);
  assert.deepEqual(says(3, 0, ONE, 'their own'), [0, 'their own'], 'written again with the same words');
  assert.equal(link.regs['n:p1'][0], 3);
});
test('a full training takes no new names, but goes on hearing of those it has', () => {
  const regs = Object.fromEntries(Array.from({ length: 6000 }, (_, k) => [`n:p${k}`, [1, 0, ONE, 'x']]));
  const link = { regs };
  const changed = shared.merge(
    link,
    new Map([
      ['n:new', [1, 0, ONE, 'y']],
      ['n:p5', [2, 0, ONE, 'y']],
    ]),
  );
  assert.deepEqual([...changed], ['n:p5']);
  delete link.regs['n:p6'];
  assert.equal(shared.merge(link, new Map([['n:new', [1, 0, ONE, 'y']]])).size, 1);
});
test('from a newer Svalo: said, not guessed at', () => {
  assert.equal(shared.readText('{"v":2,"w":[],"r":[]}'), 'newer');
  for (const no of [
    '{"v":0,"w":[],"r":[]}',
    '{"v":1,"w":[]}',
    '{"v":1,"w":[5],"r":[]}',
    `{"v":1,"w":["${'x'.repeat(41)}"],"r":[]}`,
    'null',
    '5',
    '{',
    '{"v":1001,"w":[],"r":[]}',
  ])
    assert.equal(shared.readText(no), null, no);
  assert.equal(shared.readText(`{"v":1,"w":["${'x'.repeat(40)}"],"r":[]}`).size, 0);
});
test('ways, stations, plates and own ways to load go over, and an own way that is taken back goes too', () => {
  const { a, b, send } = pair();
  const t = a.together;
  t.ways['m-squat'] = 'round';
  t.ways['m-dip'] = 'one';
  t.same['c-squat'] = 'm-squat';
  t.own[21.25] = [20, 1.25];
  t.bar = { at: 'm-squat', bar: 20, load: [20] };
  t.turn = 'cid';
  t.away = ['ben'];
  shared.note(a);
  send(a, b);
  const { ways, same, own, bar, turn, away } = b.together;
  assert.deepEqual([ways, same, own], [{ 'm-squat': 'round', 'm-dip': 'one' }, { 'c-squat': 'm-squat' }, { 21.25: [20, 1.25] }]);
  assert.deepEqual([bar, turn, away], [{ at: 'm-squat', bar: 20, load: [20] }, 'cid', ['me']]);
  delete t.own[21.25];
  delete t.bar;
  shared.note(a);
  send(a, b);
  assert.deepEqual([b.together.own, b.together.bar], [{}, undefined]);
});
test('what is open on a phone stays open until what it was about is gone', () => {
  const { a, b, send } = pair();
  const cid = b.together.people[1];
  Object.assign(cid, { ask: 'c-squat', item: 'c-squat', set: 0 });
  a.together.people[1].workout.items[0].sets[1].kg = 70;
  shared.note(a);
  send(a, b);
  assert.deepEqual([cid.ask, cid.workout.items[0].sets[1].kg], ['c-squat', 70]);
  a.together.people[1].workout.items = [item('c-new', 'plank', set('cn'))];
  a.together.people[1].item = 'c-new';
  shared.note(a);
  send(a, b);
  assert.deepEqual([cid.ask, cid.item, cid.set], [undefined, 'c-new', 0]);
  a.together.people[1].workout.items = [];
  shared.note(a);
  send(a, b);
  assert.deepEqual([cid.item, cid.set], ['warm', 0]);
});
test('an exercise that others added for the owner of a phone gets their own weights there, and these go to the others', () => {
  const { a, b, send, filled } = pair();
  const [ben, cid] = a.together.people;
  ben.workout.items.push(item('b-row', 'barbell-row', set('br')), item('b-done', 'dip', set('bd', 50)));
  cid.workout.items.push(item('c-row', 'barbell-row', set('cr')));
  shared.note(a);
  send(a, b);
  assert.deepEqual(
    filled.map(i => i.id),
    ['b-row'],
    'not one that was done already, and nobody else’s',
  );
  assert.equal(shared.note(b), false);
  filled[0].sets[0].kg = 42.5;
  assert.equal(shared.note(b), true);
  send(b, a);
  assert.equal(ben.workout.items[1].sets[0].kg, 42.5);
});
test('at most eight people fit, and a phone always finds its own', () => {
  const regs = Object.fromEntries(Array.from({ length: 9 }, (_, k) => [`n:p${k}`, [1, 0, ONE, `P${k}`]]));
  assert.equal(shared.peopleIn({ regs }).length, 8);
  regs.o = [1, 0, ONE, ['p8', 'gone', 'p3']];
  assert.deepEqual(shared.peopleIn({ regs }).slice(0, 3), ['p8', 'p3', 'p0'], 'first in the order of the turns');
  const l = live([], { link: { me: 'mia', regs: { 'n:p1': [1, 0, TWO, 'Ben'] } } });
  shared.apply(l, new Set(['n:p1']), { fill() {}, ticked() {} });
  assert.deepEqual(l.together.order, ['p1', 'me']);
});
