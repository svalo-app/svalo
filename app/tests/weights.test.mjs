// Weight, plates and the sets of an exercise: what one tap changes, and what stays.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { done, item, L, olderPhone, twoGyms } from './app.mjs';

await L.store.open();
olderPhone(L);
const { S, update } = L.store;
const kinds = sets => sets.map(q => [q.kg, q.n]);

test('one tap on plus or minus, for every kind of weight', () => {
  const next = (load, kg, up, bar) => L.nextWeight({ load }, kg, up, bar);
  for (const [load, by] of [
    ['barbell', 2.5],
    ['pair', 2],
    ['single', 2],
    ['plates', 5],
    ['stack', 5],
    ['body', 2.5],
  ]) {
    assert.equal(next(load, 40, true), 40 + by, load);
    assert.equal(next(load, 40, false), 40 - by, load);
  }
  // Never below the bar, never below nothing.
  assert.equal(next('barbell', 21, false), 20);
  assert.equal(next('barbell', 15, false, 15), 15);
  assert.equal(next('stack', 3, false), 0);
  // Without a weight the first tap leads to the empty bar, or to the first step.
  assert.equal(next('barbell', null, true), 20);
  assert.equal(next('barbell', null, true, 10), 10);
  assert.equal(next('stack', null, true), 5);
  assert.equal(next('stack', null, false), 0);
  assert.equal(L.nextWeight({ load: 'stack', helped: true }, 20, false), 15);
  assert.equal(L.nextWeight({ load: 'body', helped: true }, 20, true), 25, 'help goes by the plates of the machine');
});
test('band colours go one by one and stop at both ends', () => {
  const most = L.BANDS.length - 1;
  const next = (k, up) => L.nextWeight({ load: 'band' }, k, up);
  assert.equal(next(1, true), 2);
  assert.equal(next(1, false), 0);
  assert.equal(next(0, false), 0);
  assert.equal(next(most, true), most);
  assert.equal(next(null, true), 1);
});
test('dumbbells go by the rack of the gym', () => {
  const g = twoGyms()[0];
  const rack = (kg, up) => L.nextDumbbell(kg, up, g);
  assert.equal(L.nextWeight({ load: 'pair' }, 10, true, undefined, rack), 12);
  assert.equal(L.nextWeight({ load: 'pair' }, 10, false, undefined, rack), 9);
  assert.equal(L.nextWeight({ load: 'pair' }, null, true, undefined, rack), 1);
  assert.equal(L.nextWeight({ load: 'pair' }, 1, false, undefined, rack), 0);
});
test('the plates of a gym are switched one by one, and only there', () => {
  update(s => {
    s.settings.plates = { on: true, kinds: {} };
  });
  const usual = [25, 20, 15, 10, 5, 2.5, 1.25];
  update(s => {
    s.gymId = 'hall';
  });
  assert.deepEqual(L.platesHere(), usual);
  L.switchPlate(1.25);
  assert.equal(L.stepHere('barbell'), 5, 'two of the smallest plate');
  assert.equal(L.stepHere('stack'), 5);
  const other = S.gyms.find(g => g.id !== L.store.gymNow().id).id;
  L.switchPlate(2);
  assert.deepEqual(L.platesHere(), [25, 20, 15, 10, 5, 2.5, 2], 'in its place, not at the end');
  L.switchPlate(1.25);
  assert.equal(L.stepHere('barbell'), 2.5);
  L.switchPlate(25);
  assert.deepEqual(L.platesHere(), [20, 15, 10, 5, 2.5, 2, 1.25]);
  assert.deepEqual(L.platesFor('back-squat', 71.5), { plates: [20, 2.5, 2, 1.25], missing: 0 });
  assert.equal(L.platesFor('back-squat', 20), null, 'an empty bar');
  assert.deepEqual(L.platesFor('back-squat', 55, 15).plates, [20], 'the bar is the one of the set');
  assert.deepEqual(L.platesFor('hack-squat', 80).plates, [20, 20], 'a machine has no bar');
  assert.equal(L.platesFor('leg-extension', 40), null);
  update(s => {
    s.gymId = other;
  });
  assert.deepEqual(L.platesHere(), usual);
  update(s => {
    s.gymId = '';
    s.settings.plates = { on: false, kinds: {} };
  });
});
test('with odd plates the fewest are found, not the biggest first', () => {
  assert.deepEqual(L.onEachSide(30, [25, 15, 2.5]), { plates: [15, 15], missing: 0 });
  assert.deepEqual(L.onEachSide(3, [2, 2.5]), { plates: [2.5], missing: 0.5 });
  assert.deepEqual(L.onEachSide(0, [5]), { plates: [], missing: 0 });
  assert.deepEqual(L.onEachSide(5, []), { plates: [], missing: 5 });
});

const plain = { back: 'back-squat' };
test('a new exercise takes the sets of last time that were done', () => {
  const last = item(plain.back, done(60, 8, 1), done(60, 7, 1), done(48, 9, 0));
  last.sets[2].drop = true;
  last.sets.push({ kg: 200, n: 1 });
  const i = L.makeItem(plain.back, last);
  assert.deepEqual(kinds(i.sets), [
    [60, 8],
    [60, 7],
    [48, 9],
  ]);
  assert.ok(i.sets[2].drop);
  assert.ok(
    i.sets.every(q => !q.done && q.rir === undefined),
    'planned, not done',
  );
  // The bar and the band come back as well, but no weight on a body that is helped.
  const helped = item('pull-up~help:band', { ...done(10, 5), band: { id: 'red', name: 'Red' } });
  assert.deepEqual(L.makeItem(helped.ex, helped).sets, [{ kg: 0, n: 5, band: { id: 'red', name: 'Red' } }]);
  assert.deepEqual(L.makeItem('pull-up', helped).sets, [{ kg: 10, n: 5 }]);
  assert.deepEqual(L.makeItem(plain.back, item(plain.back, { ...done(60, 5), bar: 15 })).sets, [{ kg: 60, n: 5, bar: 15 }]);
  // More or fewer sets than last time: the last one is repeated, drop sets stay out.
  assert.deepEqual(kinds(L.makeItem(plain.back, last, 4).sets), [
    [60, 8],
    [60, 7],
    [60, 7],
    [60, 7],
  ]);
  assert.deepEqual(kinds(L.makeItem(plain.back, last, 1).sets), [[60, 8]]);
});
test('without a last time: three sets, the middle of the target, seconds for a hold', () => {
  const first = (ex, ...more) => L.makeItem(ex, undefined, ...more).sets;
  assert.deepEqual(kinds(first(plain.back)), Array(3).fill([null, 10]));
  assert.deepEqual(kinds(first('push-up', 1)), [[0, 10]]);
  assert.deepEqual(kinds(first('plank', 1)), [[0, 30]]);
  const band = L.EXERCISES.find(e => e.load === 'band');
  assert.deepEqual(kinds(first(band.id, 1)), [[1, band.timed ? 30 : 10]]);
  const target = { n: [6, 9], kg: 50 };
  const i = L.makeItem(plain.back, undefined, 2, 'pair', { target, coach: 'Slow' });
  assert.deepEqual(kinds(i.sets), Array(2).fill([null, 8]));
  assert.deepEqual([i.ss, i.target, i.coach], ['pair', target, 'Slow']);
  assert.equal(L.makeItem(plain.back, undefined, 1e9).sets.length, 50, 'a plan from elsewhere may ask for anything');
});
test('ids are never the same', () => {
  const ids = Array.from({ length: 500 }, L.newId);
  assert.equal(new Set(ids).size, 500);
  assert.ok(ids.every(id => /^[a-z0-9]{15}$/.test(id)));
});
test('what comes next: drop sets, the round of a superset, then the other exercises', () => {
  const a = item(plain.back, done(60, 5, 1), { kg: 60, n: 5 });
  const b = { ...item('leg-extension', { kg: 40, n: 10 }), ss: 'x' };
  const c = { ...item('lying-leg-curl', { kg: 30, n: 10 }), ss: 'x' };
  const w = { id: 'w', items: [a, b, c] };
  const to = i => {
    const { to: o, rest } = L.after(w, i);
    return [o?.ex ?? null, rest];
  };
  assert.deepEqual(to(a), [plain.back, true]);
  assert.deepEqual(to(b), ['lying-leg-curl', false], 'no rest inside a round');
  assert.deepEqual(to(c), ['leg-extension', true], 'rest after it');
  c.sets[0].done = 1;
  assert.deepEqual(to(b), ['leg-extension', true], 'the partner is finished');
  b.sets[0].done = 1;
  assert.deepEqual(to(b), [plain.back, true], 'back to the one that was left open');
  a.sets[1].done = 1;
  assert.deepEqual(to(b), [null, false]);
  a.sets.push({ kg: 40, n: 8, drop: true });
  assert.deepEqual(to(a), [plain.back, false], 'a drop set follows at once');
  assert.equal(L.doneSets(w), 4);
  assert.equal(L.openSets(w), 1);
  assert.deepEqual([L.pending(a), L.pending(b)], [true, false]);
  assert.deepEqual([L.nextSet(a), L.nextSet(b)], [2, 0], 'all done: the last one');
});
test('another number of reps goes on to later sets that had the same, never to finished ones, a drop set or a set with its own', () => {
  const reps = (k, n, ...sets) => {
    const i = item(plain.back, ...sets);
    L.setReps(i, k, n);
    return i.sets.map(q => q.n);
  };
  const open = (n, more) => ({ kg: 0, n, ...more });
  assert.deepEqual(reps(0, 8, open(10), open(10), open(10)), [8, 8, 8], 'report of 28 December: the first time, set 1 changed');
  assert.deepEqual(reps(1, 8, open(10), open(10), open(10)), [10, 8, 8], 'the ones before stay');
  assert.deepEqual(reps(0, 9, open(10), open(8), open(6)), [9, 8, 6], 'a pyramid');
  assert.deepEqual(reps(0, 8, open(10), open(10, { drop: true }), open(10)), [8, 10, 8]);
  assert.deepEqual(reps(1, 12, open(10), open(10), { ...done(0, 10) }, open(10)), [10, 12, 10, 12]);
  assert.deepEqual(reps(0, 8, done(0, 10), open(10)), [8, 10], 'a finished set is put right alone');
});
test('another weight goes on to later sets that had the same, never to finished ones', () => {
  const i = item(plain.back, done(60, 5), { kg: 60, n: 5 }, { kg: 60, n: 5 }, { kg: 48, n: 8, drop: true }, { kg: 50, n: 5 });
  L.setWeight(i, 1, 70);
  assert.deepEqual(
    i.sets.map(q => q.kg),
    [60, 70, 70, 48, 50],
  );
  L.setWeight(i, 0, 65);
  assert.deepEqual(
    i.sets.map(q => q.kg),
    [65, 70, 70, 48, 50],
    'a finished set is put right alone',
  );
  const same = item(plain.back, done(60, 5), { kg: 60, n: 5 });
  L.setWeight(same, 0, 65);
  assert.equal(same.sets[1].kg, 60, 'also when the next one had the same');
  const between = item(plain.back, { kg: 60, n: 5 }, done(60, 5), { kg: 60, n: 5 });
  L.setWeight(between, 0, 65);
  assert.deepEqual(
    between.sets.map(q => q.kg),
    [65, 60, 65],
  );
  // The same bar said out loud moves nothing.
  L.setWeight(i, 1, 70, 20);
  assert.deepEqual(
    i.sets.map(q => q.kg),
    [65, 70, 70, 48, 50],
  );
  // The empty weight of a machine is for every set still to do.
  const press = item('hack-squat', { kg: 100, n: 8, bar: 30 }, { kg: 120, n: 8, bar: 30 });
  L.setWeight(press, 0, 110, 45);
  assert.deepEqual(
    press.sets.map(q => [q.kg, q.bar]),
    [
      [110, 45],
      [120, 45],
    ],
  );
  delete press.sets[0].bar;
  L.setWeight(press, 0, 110);
  assert.ok(press.sets.every(q => !('bar' in q)));
});
test('a band chosen for one set goes on to those that had the same', () => {
  const [red, blue] = ['red', 'blue'].map(id => ({ id, name: id }));
  const i = item('pull-up~help:band', { kg: 0, n: 5, band: red }, { kg: 0, n: 5, band: red }, { kg: 0, n: 5, band: blue });
  L.setBand(i, 0, blue);
  assert.deepEqual(
    i.sets.map(q => q.band.id),
    ['blue', 'blue', 'blue'],
  );
  L.setBand(i, 1, red);
  assert.deepEqual(
    i.sets.map(q => q.band.id),
    ['blue', 'red', 'red'],
  );
  L.setBand(i, 1, undefined);
  assert.deepEqual(
    i.sets.map(q => q.band?.id),
    ['blue', undefined, undefined],
  );
  assert.ok(!('band' in i.sets[1]));
  const some = item('pull-up', done(0, 5), { kg: 0, n: 5 }, done(0, 5), { kg: 0, n: 5 });
  L.setBand(some, 0, red);
  L.setBand(some, 1, blue);
  assert.deepEqual(
    some.sets.map(q => q.band?.id),
    ['red', 'blue', undefined, 'blue'],
    'finished ones change only by themselves',
  );
});
test('an exercise moved in the list lands where it was put', () => {
  const list = ['a', 'b', 'c', 'd'];
  L.move(list, 0, 2);
  assert.equal(list.join(''), 'bcad');
  L.move(list, 3, 0);
  assert.equal(list.join(''), 'dbca');
});
test('a target follows to another version only as far as it means the same', () => {
  const target = { n: [5, 8], kg: 20 };
  assert.deepEqual(L.targetFor('pull-up~grip:wide', 'pull-up', target), { target });
  assert.deepEqual(L.targetFor('pull-up~help:machine', 'pull-up', target), { target: { n: [5, 8] } });
  assert.deepEqual(L.targetFor('pull-up~help:machine', 'pull-up', { kg: 20 }), {});
  assert.deepEqual(L.targetFor('pull-up', 'pull-up', undefined), {});
});
test('a finished workout keeps what was done, and a superset of one is none', () => {
  const w = {
    id: 'w',
    items: [
      { ...item(plain.back, done(60, 5), { kg: 60, n: 5 }), ss: 'x' },
      { ...item('leg-press', { kg: 60, n: 5 }), ss: 'x' },
    ],
  };
  const kept = L.onlyDone(w);
  assert.deepEqual(
    kept.items.map(i => [i.ex, i.sets.length, i.ss]),
    [[plain.back, 1, undefined]],
  );
  assert.equal(w.items.length, 2, 'the open workout is not touched');
  assert.equal(w.items[0].ss, 'x');
  const two = [{ ss: 'a' }, { ss: 'a' }, { ss: 'b' }];
  L.tidy(two);
  assert.deepEqual(two, [{ ss: 'a' }, { ss: 'a' }, {}]);
  w.items[0].sets.push({ kg: 40, n: 9, drop: true });
  assert.deepEqual(L.planOf(w), [
    { ex: plain.back, sets: 2, ss: 'x' },
    { ex: 'leg-press', sets: 1, ss: 'x' },
  ]);
  const plan = { items: L.planOf(w) };
  assert.equal(L.differs(w, plan), false);
  w.items.reverse();
  assert.equal(L.differs(w, plan), true, 'another order is another plan');
});

const kilos = list => list.map(q => q.kg);
test('warm-up sets come before the first heavy exercise of a muscle, and only there', () => {
  const heavy = item(plain.back, { kg: 100, n: 5 });
  const w = { id: 'w', items: [heavy] };
  const warm = L.warmUpSets(w, heavy);
  assert.ok(warm.length > 1);
  assert.deepEqual(
    kilos(warm),
    kilos(warm).sort((a, b) => a - b),
  );
  assert.ok(warm.every(q => q.kg >= 20 && q.kg < 100 && q.n === undefined && q.reps > 0));
  // An empty bar needs no warm-up, and the same weight is not offered twice.
  assert.deepEqual(L.warmUpSets(w, item(plain.back, { kg: 20, n: 5 })), []);
  const light = kilos(L.warmUpSets(w, item(plain.back, { kg: 27.5, n: 5 })));
  assert.equal(new Set(light).size, light.length);
  assert.deepEqual(L.warmUpSets(w, item(plain.back, { kg: null, n: 5 })), []);
  assert.deepEqual(L.warmUpSets(w, item('leg-extension', { kg: 50, n: 10 })), [], 'one joint');
  const again = item('leg-press', { kg: 150, n: 8 });
  assert.deepEqual(L.warmUpSets({ ...w, items: [heavy, again] }, again), [], 'these muscles are warm');
  assert.ok(L.warmUpSets({ ...w, items: [again, heavy] }, again).length, 'what comes later warms nothing');
  const press = item('bench-press', { kg: 80, n: 5 });
  assert.ok(L.warmUpSets({ ...w, items: [heavy, press] }, press).length, 'another muscle');
  heavy.sets[0].done = 1;
  assert.deepEqual(L.warmUpSets(w, heavy), []);
});
test('rest: longest after few heavy reps, less for one joint, and like ours for one of your own', () => {
  const [heavy, large, small] = [L.restFor(plain.back, 5), L.restFor(plain.back, 6), L.restFor('leg-extension', 5)];
  assert.ok(heavy > large && large > small && small >= 60, `${heavy} ${large} ${small}`);
  assert.equal(L.restFor(`${plain.back}~depth:parallel`, 5), heavy, 'a version rests like the exercise');
  L.setOwn([
    { id: 'own-abcdef123', name: 'X', load: 'barbell', needs: [], muscles: { quads: 1 }, like: plain.back },
    { id: 'own-abcdef124', name: 'Y', load: 'barbell', needs: [], muscles: { quads: 1 } },
  ]);
  assert.equal(L.restFor('own-abcdef123', 5), heavy);
  assert.ok(L.restFor('own-abcdef124', 5) > 0);
  L.setOwn([]);
  assert.ok(L.restFor('constructor', 5) > 0, 'a name every object has');
});
test('two exercises go well together when their muscles are opposite', () => {
  const pair = (a, b) => L.pairing(L.exercise(a), L.exercise(b));
  assert.equal(pair('bench-press', 'barbell-row'), 'opposite');
  assert.equal(pair('barbell-row', 'bench-press'), 'opposite', 'either way round');
  assert.equal(pair('back-squat', 'leg-extension'), 'same');
  assert.equal(pair('bench-press', 'back-squat'), 'other');
});
test('a tip has both languages and its source', () => {
  const tip = L.hintFor('seated-calf-raise');
  assert.ok(tip.note && tip.note_cs && tip.note !== tip.note_cs);
  assert.ok(tip.sources.length);
  for (const s of tip.sources) assert.match(s.url, /^https:/);
  assert.equal(L.hintFor('constructor'), undefined);
});
test('bands: help in kg puts them in order, one without stays where it is', () => {
  const b = (id, kg) => ({ id, name: id, ...(kg == null ? {} : { kg }) });
  const list = [b('a', 30), b('x'), b('c', 10)];
  const ids = l => l.map(o => o.id).join('');
  assert.equal(ids(L.keepBand(list, b('b', 20))), 'axbc');
  assert.equal(ids(L.keepBand(list, b('c', 40))), 'cxa', 'tested again');
  assert.equal(ids(L.keepBand([b('c', 10), b('a', 30)], { ...b('c', 10), name: 'new' })), 'ca', 'a new name moves nothing');
  assert.equal(L.thinner(list, 'a').id, 'x');
  assert.equal(L.thinner(list, 'c'), undefined);
  assert.equal(L.thinner(list, 'gone'), undefined);
  assert.equal(L.thinner([list[0], { ...list[1], old: true }, list[2]], 'a').id, 'c', 'removed ones are skipped');
  assert.deepEqual(L.onSet({ ...b('x'), dot: 'red' }), { id: 'x', name: 'x' });
  assert.deepEqual(L.whole([null, 5, { id: 1, name: 'x' }, { id: 'x' }, { ...b('y'), kg: 'much', later: 1 }]), [
    { id: 'y', name: 'y', later: 1 },
  ]);
  assert.deepEqual(L.whole('damaged'), []);
});

test('a weight that looks like a slip of the finger is asked about, a real step is not', () => {
  const { looksWrong } = L;
  // Never done before: only what almost nobody lifts.
  assert.deepEqual([looksWrong('barbell', 200, null), looksWrong('barbell', 2255, null)], [false, true]);
  assert.deepEqual([looksWrong('pair', 50, null), looksWrong('pair', 225, null)], [false, true]);
  // Known: a missing point, not a good day.
  assert.deepEqual([looksWrong('pair', 225, 22.5), looksWrong('pair', 30, 22.5)], [true, false]);
  assert.equal(looksWrong('pair', 5, 1), false, 'small weights double fast');
  assert.equal(looksWrong('barbell', 350, 330), false, 'whoever lifts that much is not asked every time');
  assert.equal(looksWrong('band', 6, null), false);
});
test('the heaviest set so far counts only what was done', () => {
  const was = structuredClone(S.mine);
  update(s => {
    s.mine = [{ id: 'h', name: '', start: 1, end: 2, items: [item('back-squat', done(80, 5), done(100, 1), { kg: 500, n: 1 })] }];
  });
  assert.equal(L.store.heaviest('back-squat'), 100);
  assert.equal(L.store.heaviest('bench-press'), null);
  update(s => {
    s.mine = was;
  });
});
