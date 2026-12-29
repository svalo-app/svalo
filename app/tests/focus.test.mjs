// What matters to somebody moves marks and the order of things, and nothing else. The rules: src/focus/focus.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

const {
  BIG,
  isSet,
  leastFirst,
  levels,
  MARK,
  markFor,
  readFocus,
  shownLevels,
  takenBack,
  tapped,
  toggleKind,
  wantedBy,
  withoutGoals,
} = L.focus;
const { KINDS } = L.goals;
const of = (kinds, hand = {}) => ({ kinds, hand });
const all = Object.keys(BIG);
const DAY = 864e5;
await L.store.open();

test('without a goal everything is as it always was', () => {
  assert.equal(levels(null), null);
  assert.equal(levels(of([])), null);
  assert.equal(markFor(null, 10)('chest'), 10);
  const sets = { chest: 3, lats: 1 };
  assert.deepEqual(
    leastFirst(sets, of([]), all),
    [...all].sort((a, b) => (sets[a] ?? 0) - (sets[b] ?? 0)),
  );
  const plan = [{ ex: 'back-squat', sets: 3 }];
  assert.deepEqual(L.areas(plan, { calves: 2 }, new Set(), of([])), L.areas(plan, { calves: 2 }));
});
test('the mark of More is the one the app always had', () => {
  assert.equal(MARK.more, L.WEEK_GOOD);
});
test('of several goals the higher level wins, and by hand wins over goals', () => {
  assert.equal(levels(of(['running'])).quads, 'normal');
  assert.equal(levels(of(['running', 'muscle'])).quads, 'more');
  assert.equal(levels(of(['muscle'], { calves: 'little' })).calves, 'little');
  assert.equal(levels(of(['muscle'], { calves: 'little' })).chest, 'more');
  assert.equal(levels(of(['running'])).chest, undefined);
  assert.equal(markFor(of(['running']), 10)('chest'), 0);
});
test('one muscle at More makes the others of "Build muscle" normal', () => {
  const f = tapped(of(['muscle']), 'biceps');
  assert.equal(levels(f).biceps, 'more');
  assert.equal(levels(f).chest, 'normal');
});
test('a tap goes round and ends where it began', () => {
  let f = tapped(null, 'biceps');
  assert.deepEqual(f, of([], { biceps: 'more' }));
  assert.equal(shownLevels(f).chest, 'normal');
  f = tapped(f, 'biceps');
  assert.equal(shownLevels(f).biceps, 'little');
  assert.equal(tapped(f, 'biceps'), null);
  // A small one starts at Little.
  f = tapped(null, 'adductors');
  assert.equal(shownLevels(f).adductors, 'normal');
  assert.equal(shownLevels(tapped(f, 'adductors')).adductors, 'more');
});
test('every muscle reaches every level by taps, whatever the goals', () => {
  for (const start of [null, ...KINDS.map(k => of([k])), of(['running', 'muscle']), of(['muscle'], { chest: 'more' })])
    for (const m of [...all, 'adductors']) {
      const seen = new Set();
      let f = start;
      for (let k = 0; k < 6; k++) {
        f = tapped(f, m);
        seen.add(shownLevels(f)[m] ?? 'little');
      }
      assert.deepEqual([...seen].sort(), ['little', 'more', 'normal'], `${JSON.stringify(start)} ${m}`);
    }
});
test('what was set by hand stays when a goal comes and goes', () => {
  const mine = of([], { biceps: 'more' });
  const f = toggleKind(mine, 'running');
  assert.deepEqual(f, of(['running'], { biceps: 'more' }));
  assert.deepEqual(toggleKind(f, 'running'), mine);
  assert.equal(toggleKind(of(['running']), 'running'), null);
});
test('one pick can be taken back, and the goals can go without the picks', () => {
  const f = of(['running'], { calves: 'more', adductors: 'normal' });
  assert.deepEqual(takenBack(f, 'adductors'), of(['running'], { calves: 'more' }));
  assert.equal(levels(takenBack(f, 'calves')).calves, 'normal');
  assert.equal(takenBack(of([], { calves: 'more' }), 'calves'), null);
  assert.deepEqual(withoutGoals(f), of([], f.hand));
  assert.equal(withoutGoals(of(['running'])), null);
  assert.ok(wantedBy(f, 'calves') && !wantedBy(f, 'adductors') && !wantedBy(null, 'chest'));
});
test('"Least first": furthest below its own mark on top, Little at the end', () => {
  const f = of(['running'], { calves: 'more' });
  const list = leastFirst({ quads: 3, hamstrings: 4, glutes: 4, calves: 5, abs: 4, chest: 0 }, f, all);
  assert.deepEqual(list.slice(0, 2), ['calves', 'quads']);
  assert.ok(list.indexOf('chest') > list.indexOf('abs'));
  assert.deepEqual([...list].sort(), [...all].sort());
});
test('to round it off: what matters comes first and what matters little is never offered', () => {
  const first = k =>
    L.areas([], {}, new Set(), of([k]))
      .slice(0, 3)
      .map(a => a.region);
  assert.deepEqual(first('running'), ['quads', 'hamstrings', 'glutes']);
  assert.ok(first('swimming').includes('chest'));
  for (const kinds of KINDS.map(k => [k])) {
    const list = L.areas([{ ex: 'back-squat', sets: 3 }], {}, new Set(), of(kinds));
    assert.equal(list.length, L.REGIONS.length, 'every area can still be found');
    for (const o of L.recommend(list, a => L.EXERCISES.filter(e => L.trains(e, a.region))))
      assert.ok(markFor(of(kinds), 0)(o.area.weak.muscle) > 0, `${kinds}: ${o.area.weak.muscle}`);
  }
  // Swimming asks for the rear of the shoulder, so that is what is missing there.
  const shoulders = L.areas([], {}, new Set(), of(['swimming'])).find(a => a.region === 'shoulders');
  assert.ok(['shoulders_rear', 'rotator_cuff'].includes(shoulders.weak.muscle));
});
test('twice the mark needs twice the sets', () => {
  const f = of(['running'], { calves: 'more' });
  const plan = [
    { ex: 'calf-raise', sets: 4 },
    { ex: 'leg-extension', sets: 3 },
    { ex: 'lying-leg-curl', sets: 3 },
    { ex: 'hip-thrust', sets: 3 },
  ];
  assert.equal(L.areas(plan, {}, new Set(), f).filter(a => !a.little && a.region !== 'core')[0].region, 'calves');
});
test('from a file or a newer version only what is known comes in', () => {
  assert.equal(readFocus(null), null);
  assert.equal(readFocus('more'), null);
  assert.equal(readFocus({ kinds: 'running', hand: [] }), null);
  assert.deepEqual(readFocus({ kinds: ['running', 'golf', 'running'], hand: { biceps: 'more', tail: 'more', abs: 'most' } }), {
    kinds: ['running'],
    hand: { biceps: 'more' },
  });
  assert.equal(readFocus({ kinds: [], hand: { constructor: 'more', abs: 'constructor' } }), null);
  assert.equal(readFocus({ kinds: [], hand: { biceps: ['more'], abs: [['more']] } }), null, 'a list is no level');
  assert.ok(isSet(readFocus({ kinds: ['health'] })));
});
test('colours and scores never ask what matters', () => {
  const squat = { id: 'w', name: '', start: Date.now() - DAY, gym: '', items: [L.makeItem('back-squat', undefined, 3)] };
  for (const s of squat.items[0].sets) Object.assign(s, { kg: 100, n: 8, done: 1 });
  const seen = f => {
    L.store.update(s => {
      s.mine = [squat];
      s.settings.focus = f;
    });
    return JSON.stringify([L.periods.period('week').colours, L.periods.period('week').sets, L.store.workIn(squat)]);
  };
  const plain = seen(null);
  assert.ok(plain.includes('quads'));
  for (const k of KINDS) assert.equal(seen(of([k], { quads: 'little' })), plain, k);
});
test('now and then: no marks, but the day each area was last trained', () => {
  const on = (days, ...ex) => {
    const items = ex.map(e => L.makeItem(e, undefined, 3));
    for (const i of items) for (const s of i.sets) Object.assign(s, { kg: 50, n: 8, done: 1 });
    return { id: `d${days}`, name: '', start: Date.now() - days * DAY, gym: '', items };
  };
  const mine = list =>
    L.store.update(s => {
      s.mine = list;
    });
  mine([on(2, 'bench-press')]);
  assert.equal(L.periods.rarely(), false, 'somebody new is not rare');
  mine([on(2, 'bench-press'), on(9, 'bench-press'), on(20, 'bench-press'), on(60, 'back-squat')]);
  assert.equal(L.periods.rarely(), false);
  mine([on(2, 'bench-press', 'barbell-row'), on(40, 'bench-press', 'back-squat'), on(80, 'back-squat')]);
  assert.equal(L.periods.rarely(), true);
  assert.deepEqual(
    L.periods.lastTrained().map(o => o.regions),
    [['chest', 'back'], ['quads']],
  );
});
test('a goal added and taken away again leaves what was set by hand', () => {
  const mine = tapped(toggleKind(null, 'cycling'), 'biceps');
  assert.equal(levels(mine).biceps, 'normal');
  const climbs = toggleKind(mine, 'climbing');
  assert.equal(levels(climbs).biceps, 'normal');
  assert.deepEqual(toggleKind(climbs, 'climbing'), mine);
});
test('the goals stay in the order they were picked', () => {
  const f = of(['skills', 'cycling', 'skills', 'unknown']);
  assert.deepEqual(readFocus(f).kinds, ['skills', 'cycling']);
});
