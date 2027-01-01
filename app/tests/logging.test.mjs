// The buttons of planning and logging. Each undo takes back only its own change: what was ticked meanwhile stays.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { done, item, L, twoGyms } from './app.mjs';

const { store, actions, nav } = L;
await store.open();
const { S, update } = store;
beforeEach(() => {
  store.hush();
  update(s => {
    Object.assign(s, { live: null, draft: null, edit: null, mine: [], trash: [], templates: [], gymId: '' });
    Object.assign(s.settings, { ask: 'never', rest: 'never', restSeconds: 0, easier: null, language: 'en' });
  });
});
const [SQUAT, PRESS, CURL] = ['back-squat', 'bench-press', 'lying-leg-curl'];
const begin = (...exs) => {
  actions.start({ name: 'Day', regions: [], items: exs.map(ex => ({ ex, sets: 2 })) });
  update(s => {
    for (const i of s.live.workout.items) for (const q of i.sets) q.kg = 50;
  });
};
const items = () => S.live.workout.items;
const at = () => actions.current(S.live)?.ex;
const list = () => items().map(i => i.ex);
const id = ex => items().find(i => i.ex === ex).id;
const undo = () => {
  assert.ok(store.toast?.undo, 'there is a way back');
  store.toast.undo();
};

test('starting never replaces an open workout, and a plan somebody still works on stays', () => {
  const d = { name: 'A', regions: [], items: [{ ex: SQUAT, sets: 1 }] };
  update(s => {
    s.draft = { name: 'Other', regions: [], items: [] };
  });
  actions.start(d);
  const { id: first } = S.live.workout;
  actions.start({ ...d, name: 'B' });
  assert.equal(S.live.workout.id, first);
  assert.equal(S.draft.name, 'Other');
  assert.equal(nav.top().at, 'workout');
  update(s => {
    s.live = null;
  });
  actions.start(S.draft);
  assert.equal(S.draft, null, 'the plan became the workout');
  assert.equal(S.live.item, 'warm', 'nothing in it yet');
});
test('a workout written down later has its day and its length', () => {
  const day = Date.now() - 3 * 864e5;
  actions.start({ name: 'A', regions: [], items: [{ ex: SQUAT, sets: 1 }], on: day });
  assert.equal(S.live.workout.start, day);
  update(s => {
    items()[0].sets[0].kg = 50;
    s.settings.rest = 'auto';
  });
  actions.tick();
  assert.equal(items()[0].sets[0].done, day);
  assert.equal(S.live.rest, undefined, 'no timer for the past');
  const saved = actions.finish();
  const w = S.mine.find(o => o.id === saved);
  assert.equal(w.end, day + 36e5);
  assert.equal(S.live, null);
});
test('a tick leads to the next set, and the last one to the next exercise', () => {
  begin(SQUAT, PRESS);
  actions.tick();
  assert.deepEqual([at(), S.live.set], [SQUAT, 1]);
  actions.tick();
  assert.deepEqual([at(), S.live.set], [PRESS, 0]);
  actions.beside(-1);
  assert.equal(at(), SQUAT);
  actions.beside(-1);
  assert.equal(S.live.item, 'warm');
  actions.beside(-1);
  assert.equal(S.live.item, 'warm', 'nothing before it');
  actions.beside(1);
  actions.focus(id(SQUAT), 1);
  actions.untick();
  assert.equal(items()[0].sets[1].done, undefined);
  assert.ok(items()[0].sets[0].done);
});
test('how many more were possible is asked when the person wants it, never about a hold', () => {
  begin(SQUAT, PRESS);
  const [squat] = items();
  const asks = (ask, i = squat) => {
    update(s => {
      s.settings.ask = ask;
    });
    return actions.asksAfter(S, i);
  };
  assert.deepEqual(
    ['every', 'last', 'never'].map(a => asks(a)),
    [true, false, false],
  );
  actions.tick();
  actions.tick();
  assert.equal(asks('last'), true);
  assert.equal(asks('every', item('plank', done(0, 30))), false);
  update(s => {
    s.settings.ask = 'every';
  });
  actions.tick();
  assert.equal(S.live.ask, id(PRESS));
  assert.equal(S.live.set, 0, 'the question is about this set');
  actions.answer(2);
  assert.equal(items()[1].sets[0].rir, 2);
  assert.equal(S.live.set, 1);
  actions.focus(id(PRESS), 0);
  actions.answer(null);
  assert.equal(items()[1].sets[0].rir, undefined);
});
test('the rest runs as long as the person chose, else as it suits the exercise', () => {
  begin(SQUAT, PRESS);
  update(s => {
    s.settings.rest = 'auto';
    s.settings.restSeconds = 75;
  });
  actions.tick();
  assert.equal(S.live.rest.until - S.live.rest.from, 75e3);
  update(s => {
    s.settings.restSeconds = 0;
  });
  actions.rest();
  assert.equal(S.live.rest.until - S.live.rest.from, L.restFor(SQUAT, 10) * 1000);
  actions.untick();
  assert.equal(S.live.rest, undefined);
});
test('all sets at once, and back again without the ones ticked before', () => {
  begin(SQUAT, PRESS);
  actions.tick();
  update(() => {
    items()[0].sets.push({ kg: null, n: 5 });
  });
  actions.tickAll();
  assert.deepEqual(
    items()[0].sets.map(q => !!q.done),
    [true, true, false],
    'a set without a weight is not done',
  );
  undo();
  assert.deepEqual(
    items()[0].sets.map(q => !!q.done),
    [true, false, false],
  );
  assert.equal(at(), SQUAT);
});
test('one more set, or a lighter one straight after', () => {
  begin(SQUAT);
  actions.addSet();
  assert.deepEqual(
    items()[0].sets.map(q => q.kg),
    [50, 50, 50],
  );
  assert.equal(S.live.set, 0);
  update(s => {
    s.settings.rest = 'auto';
  });
  actions.tick();
  assert.ok(S.live.rest);
  actions.addSet(true);
  const drop = items()[0].sets[1];
  assert.equal(drop.drop, true, 'after the set just done');
  assert.equal(drop.kg, 40);
  assert.equal(drop.done, undefined);
  assert.equal(S.live.set, 1);
  assert.equal(S.live.rest, undefined, 'a drop set does not wait');
});
test('a removed set comes back in its place', () => {
  begin(SQUAT, PRESS);
  update(() => {
    items()[0].sets = [done(50, 5), { kg: 60, n: 4 }, { kg: 70, n: 3 }];
  });
  actions.focus(id(SQUAT), 1);
  actions.removeSet();
  assert.deepEqual(
    items()[0].sets.map(q => q.kg),
    [50, 70],
  );
  assert.equal(S.live.set, 1);
  actions.tick();
  undo();
  assert.deepEqual(
    items()[0].sets.map(q => [q.kg, !!q.done]),
    [
      [50, true],
      [60, false],
      [70, true],
    ],
    'and what was ticked meanwhile stays',
  );
  // Undone after the workout was over: nothing happens.
  actions.focus(id(SQUAT), 0);
  actions.removeSet();
  const { undo: late } = store.toast;
  update(s => {
    s.live = null;
  });
  late();
  assert.equal(S.live, null);
});
test('a removed exercise comes back with its sets, its place and its superset', () => {
  begin(SQUAT, PRESS, CURL);
  actions.joinWith(id(SQUAT), id(CURL));
  assert.deepEqual(list(), [SQUAT, CURL, PRESS], 'partners stand together');
  assert.ok(items()[0].ss && items()[0].ss === items()[1].ss && !items()[2].ss);
  actions.focus(id(CURL), 0);
  actions.tick();
  actions.removeItem(id(CURL));
  assert.deepEqual(list(), [SQUAT, PRESS]);
  assert.equal(items()[0].ss, undefined, 'alone it is no superset');
  undo();
  assert.deepEqual(list(), [SQUAT, CURL, PRESS]);
  assert.equal(items()[0].ss, items()[1].ss);
  assert.ok(items()[0].ss && items()[1].sets[0].done);
  assert.equal(at(), CURL);
  actions.split(id(CURL));
  assert.ok(items().every(i => !i.ss));
  for (const ex of [SQUAT, CURL, PRESS]) actions.removeItem(id(ex));
  assert.deepEqual([list(), S.live.item], [[], 'warm']);
});
test('a third exercise joins a superset, and one leaves it for another', () => {
  begin(SQUAT, PRESS, CURL, 'lat-pulldown');
  actions.joinWith(id(SQUAT), id(CURL));
  actions.joinWith(id(CURL), id('lat-pulldown'));
  assert.deepEqual(list(), [SQUAT, CURL, 'lat-pulldown', PRESS]);
  const { ss } = items()[0];
  assert.deepEqual(
    items().map(i => i.ss === ss),
    [true, true, true, false],
  );
});
test('another exercise in place of one: done sets stay with the old one', () => {
  begin(SQUAT, PRESS);
  actions.tick();
  actions.swap(id(SQUAT), 'leg-press');
  assert.deepEqual(list(), [SQUAT, 'leg-press', PRESS]);
  assert.deepEqual(
    items().map(i => i.sets.length),
    [1, 1, 2],
  );
  assert.equal(at(), 'leg-press');
  undo();
  assert.deepEqual(list(), [SQUAT, PRESS]);
  assert.deepEqual(
    items()[0].sets.map(q => !!q.done),
    [true, false],
  );
  assert.equal(at(), SQUAT);
  // Untouched, it goes away altogether, and comes back altogether.
  actions.swap(id(PRESS), 'push-up');
  assert.deepEqual(list(), [SQUAT, 'push-up']);
  actions.tick();
  undo();
  assert.deepEqual(list(), [SQUAT, PRESS, 'push-up'], 'a set done meanwhile was done with the new one');
  assert.equal(items()[2].sets.length, 1);
  assert.equal(items()[1].sets.length, 2);
});
test('target and words of the coach go to another version, not to another exercise', () => {
  begin('pull-up');
  update(() => {
    Object.assign(items()[0], { target: { n: [5, 8], kg: 10 }, coach: 'Slow' });
  });
  actions.swap(items()[0].id, 'pull-up~grip:wide');
  assert.deepEqual([items()[0].target, items()[0].coach], [{ n: [5, 8], kg: 10 }, 'Slow']);
  actions.swap(items()[0].id, 'lat-pulldown');
  assert.deepEqual([items()[0].target, items()[0].coach], [undefined, undefined]);
});
test('the machine is taken: the exercise goes to the end with its partners', () => {
  begin(SQUAT, CURL, PRESS);
  actions.joinWith(id(SQUAT), id(CURL));
  actions.doLater(id(SQUAT));
  assert.deepEqual(list(), [PRESS, SQUAT, CURL]);
  assert.equal(at(), PRESS);
  actions.reorder(0, 2);
  assert.deepEqual(list(), [SQUAT, CURL, PRESS]);
});
test('exercises added on the way: on screen at once only when nothing else is left', () => {
  begin(SQUAT);
  actions.addExercises([PRESS]);
  assert.deepEqual([list(), at()], [[SQUAT, PRESS], SQUAT]);
  update(() => {
    for (const i of items()) for (const q of i.sets) q.done = 1;
  });
  actions.addExercises([CURL], id(PRESS));
  assert.equal(at(), CURL);
  assert.equal(items()[1].ss, items()[2].ss);
  assert.ok(items()[2].ss);
  actions.addToWorkout([
    { ex: 'leg-press', sets: 1 },
    { ex: 'lat-pulldown', sets: 1 },
  ]);
  assert.equal(items().length, 5);
  update(() => {
    items()[4].sets[0].done = 1;
  });
  undo();
  assert.deepEqual(list(), [SQUAT, PRESS, CURL, 'lat-pulldown'], 'the one already done stays');
});
test('thrown away it goes to the trash with what was done, and back', () => {
  begin(SQUAT, PRESS);
  actions.tick();
  const { id: w } = S.live.workout;
  actions.discard();
  assert.equal(S.live, null);
  assert.deepEqual(
    S.trash.map(o => [o.workout.id, o.workout.items.length]),
    [[w, 1]],
  );
  undo();
  assert.equal(S.live.workout.items.length, 2, 'whole, with the sets still to do');
  assert.deepEqual(S.trash, []);
  // Nothing done: nothing to keep.
  update(() => {
    delete items()[0].sets[0].done;
  });
  assert.equal(actions.finish(), null);
  assert.deepEqual([S.live, S.trash, S.mine], [null, [], []]);
  store.hush();
  actions.discard();
  assert.equal(store.toast, null);
});
test('a corrected workout takes the place of the old one, and is not doubled', () => {
  const w = (name, start) => ({ id: name, name, start, end: start + 30 * 6e4, items: [item(SQUAT, done(100, 5), done(100, 4))] });
  update(s => {
    s.mine = [w('b', 2e12), w('a', 1e12)];
  });
  actions.correct(S.mine[1]);
  assert.equal(S.live.later.minutes, 30);
  update(() => {
    items()[0].sets[0].kg = 110;
  });
  assert.equal(S.mine[1].items[0].sets[0].kg, 100, 'the saved one is untouched until the end');
  assert.equal(actions.finish(), 'a');
  assert.deepEqual(
    S.mine.map(o => [o.id, o.items[0].sets[0].kg, o.end - o.start]),
    [
      ['b', 100, 30 * 6e4],
      ['a', 110, 30 * 6e4],
    ],
  );
  // Left without saving: as it was, and not in the trash.
  actions.correct(S.mine[1]);
  actions.discard();
  assert.deepEqual([S.mine.length, S.trash.length], [2, 0]);
  // Deleted on another phone meanwhile: the correction is worth more.
  actions.correct(S.mine[1]);
  update(s => {
    s.mine = s.mine.slice(0, 1);
  });
  actions.finish();
  assert.equal(S.mine.length, 2);
});
test('a deleted workout waits in the trash and comes back once', () => {
  const w = { id: 'a', name: 'A', start: 1e12, end: 1e12 + 1, items: [item(SQUAT, done(100, 5))] };
  update(s => {
    s.mine = [w];
  });
  actions.deleteWorkout('gone');
  actions.deleteWorkout('a');
  assert.deepEqual([S.mine.length, S.trash.length], [0, 1]);
  undo();
  actions.bringBack('a');
  assert.deepEqual([S.mine.length, S.trash.length], [1, 0]);
});

const planned = () => S.draft.items.map(p => p.ex);
test('a plan replaced or thrown away can be brought back', () => {
  actions.plan({ name: 'A', items: [{ ex: SQUAT, sets: 3 }] });
  actions.plan({ name: 'B' });
  assert.deepEqual([S.draft.name, planned()], ['B', []]);
  undo();
  assert.deepEqual([S.draft.name, planned()], ['A', [SQUAT]]);
  actions.dropDraft();
  assert.equal(S.draft, null);
  undo();
  assert.equal(S.draft.name, 'A');
  actions.dropDraft();
  const { undo: late } = store.toast;
  actions.plan({ name: 'C' });
  late();
  assert.equal(S.draft.name, 'C', 'a newer plan is not overwritten');
});
test('an exercise taken out of a plan comes back in its place and its superset', () => {
  update(s => {
    s.draft = {
      name: 'A',
      regions: [],
      items: [
        { ex: SQUAT, sets: 3, ss: 'x' },
        { ex: PRESS, sets: 3, ss: 'x' },
        { ex: CURL, sets: 3 },
      ],
    };
  });
  actions.removeFromPlan('draft', 9);
  actions.removeFromPlan('draft', 0);
  assert.deepEqual(S.draft.items, [
    { ex: PRESS, sets: 3 },
    { ex: CURL, sets: 3 },
  ]);
  undo();
  assert.deepEqual(planned(), [SQUAT, PRESS, CURL]);
  assert.deepEqual(
    S.draft.items.map(p => p.ss),
    ['x', 'x', undefined],
  );
});
test('an exercise in a template is swapped where it stands, and Undo brings the old one back', () => {
  actions.editTemplate();
  actions.addToPlan('edit', [SQUAT, PRESS, CURL]);
  actions.editPlan('edit', d => {
    d.items[0].ss = d.items[1].ss = 'x';
    d.items[1].sets = 5;
    d.items[1].coach = 'elbows in';
  });
  const was = structuredClone(S.edit.items);
  actions.swapInPlan('edit', 1, 'push-up');
  assert.deepEqual(S.edit.items, [was[0], { ex: 'push-up', sets: 5, ss: 'x' }, was[2]]);
  undo();
  assert.deepEqual(S.edit.items, was);
  actions.swapInPlan('edit', 7, 'push-up');
  assert.deepEqual(S.edit.items, was, 'a place that is gone changes nothing');
  update(s => {
    s.edit = null;
  });
});
test('a template is changed, not doubled, and unsaved changes are noticed', () => {
  actions.editTemplate();
  assert.equal(actions.unsaved(), false);
  actions.addToPlan('edit', [SQUAT, PRESS]);
  assert.equal(actions.unsaved(), true);
  const one = actions.saveTemplate(S.edit);
  assert.equal(S.edit, null);
  assert.equal(actions.unsaved(), false);
  assert.ok(S.templates[0].name.trim(), 'named by its muscles');
  const { made } = S.templates[0];
  actions.editTemplate(S.templates[0]);
  assert.equal(actions.unsaved(), false);
  assert.equal(actions.templateOf(S.edit), one);
  actions.editPlan('edit', d => {
    d.name = '  Legs ';
    d.items.pop();
  });
  assert.equal(S.templates[0].items.length, 2, 'not before it is saved');
  assert.equal(actions.unsaved(), true);
  assert.equal(actions.saveTemplate(S.edit), one);
  assert.deepEqual(
    S.templates.map(o => [o.id, o.name, o.items.length, o.made]),
    [[one, 'Legs', 1, made]],
  );
  update(s => {
    s.templates = [
      { ...s.templates[0], made: 5 },
      { id: 'later', name: 'L', items: [], made: 9 },
    ];
  });
  actions.deleteTemplate('gone');
  actions.deleteTemplate(one);
  undo();
  assert.deepEqual(
    S.templates.map(o => o.id),
    [one, 'later'],
    'back in its place',
  );
});
test('words of the sender stay with the template until they are taken away', () => {
  update(s => {
    s.templates = [{ id: 't', name: 'T', items: [], said: { [SQUAT]: 'Deep', [PRESS]: 'Slow' } }];
  });
  assert.equal(actions.saidIn('t', `${SQUAT}~depth:parallel`), 'Deep');
  assert.equal(actions.saidIn(undefined, SQUAT), '');
  actions.unsay({ name: 'T', regions: [], items: [], template: 't' }, SQUAT);
  assert.deepEqual([actions.saidIn('t', SQUAT), actions.saidIn('t', PRESS)], ['', 'Slow']);
});
test('a workout repeated or filled into a day has the same exercises', () => {
  const w = { id: 'w', name: 'Old', start: 1e12, end: 1e12, items: [item(SQUAT, done(100, 5), done(100, 5))], template: 'gone' };
  const again = actions.fromWorkout(w);
  assert.deepEqual(again.items, [{ ex: SQUAT, sets: 2 }]);
  assert.equal(again.template, undefined, 'a deleted template is not named');
  update(s => {
    s.draft = { name: 'x', regions: [], items: [], on: 1234 };
  });
  actions.fillPlan(again);
  assert.deepEqual([S.draft.name, S.draft.on, planned()], ['Old', 1234, [SQUAT]]);
});
test('a new exercise gets the bar this gym has, never less than the empty bar', () => {
  const gym = {
    ...twoGyms()[0],
    id: 'g',
    private: false,
    answers: { barbell: 'here', rack: 'here', 'hack-squat': 'here' },
    bars: [{ id: 'b', part: 'barbell', kg: 15 }],
    empty: { 'hack-squat': 40 },
  };
  const { gyms } = S;
  const w = { id: 'w', name: 'W', start: 1e12, end: 1e12 + 1, gym: 'g' };
  update(s => {
    s.gyms = [...gyms, gym];
    s.gymId = 'g';
    s.mine = [
      {
        ...w,
        items: [
          item(SQUAT, { ...done(12.5, 5), bar: 10 }),
          item('hack-squat', done(20, 5)),
          item('push-up', { ...done(0, 5), bar: 3 }),
        ],
      },
    ];
  });
  actions.start({ name: 'A', regions: [], items: [SQUAT, 'hack-squat', 'push-up'].map(ex => ({ ex, sets: 1 })) });
  assert.deepEqual(
    items().map(i => i.sets.map(q => [q.kg, q.bar])),
    [[[15, 15]], [[20, 40]], [[0, undefined]]],
  );
  update(s => {
    s.gyms = gyms;
  });
});
test('a band of last time comes as it is now', () => {
  const band = { id: 'r', name: 'Old', kg: 20 };
  update(s => {
    s.settings.bands = [{ ...band, name: 'New', kg: 18 }];
    s.mine = [{ id: 'w', name: 'W', start: 1e12, end: 1e12, items: [item('pull-up~help:band', { ...done(0, 5), band })] }];
  });
  actions.start({ name: 'A', regions: [], items: [{ ex: 'pull-up~help:band', sets: 1 }] });
  assert.deepEqual(items()[0].sets[0].band, { id: 'r', name: 'New', kg: 18 });
  actions.addSet();
  assert.deepEqual(items()[0].sets[1].band, { id: 'r', name: 'New', kg: 18 });
  update(s => {
    s.settings.bands = [];
  });
});
test('a hold is as long as it was, and at least a second', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1.8e12 });
  begin('plank');
  update(s => {
    s.live.hold = { from: Date.now() };
  });
  t.mock.timers.setTime(1.8e12 + 41600);
  actions.tick();
  assert.equal(items()[0].sets[0].n, 42);
  assert.equal(S.live.hold, undefined);
  update(s => {
    s.live.hold = { from: Date.now() };
  });
  actions.tick();
  assert.equal(items()[0].sets[1].n, 1);
});
test('the line about safety goes after the first set with a bar', () => {
  update(s => {
    s.settings.careful = [];
  });
  begin(SQUAT, CURL);
  for (let k = 0; k < 4; k++) actions.tick();
  assert.deepEqual(S.settings.careful, [SQUAT]);
});
test('a plan without a name is called by the two muscles it trains most', () => {
  const one = ex => actions.nameFor([{ ex, sets: 1 }]);
  const both = actions.nameFor([
    { ex: 'leg-extension', sets: 5 },
    { ex: 'lying-leg-curl', sets: 1 },
    { ex: 'bench-press', sets: 3 },
  ]);
  assert.equal(both.split(', ').length, 2, both);
  assert.equal(both.split(', ')[0], one('leg-extension').split(', ')[0]);
  assert.ok(!both.includes(one('lying-leg-curl')));
  assert.equal(actions.nameFor([]), actions.autoName([]));
  assert.ok(actions.autoName([]));
});

const PULL = 'pull-up';
const lower = { ex: PULL, kind: 'negatives', sets: 3, n: [3, 3] };
const helped = { ex: 'pull-up~help:machine', kind: 'help', sets: 2, n: [6, 8] };
test("today's part of the path takes the place of the same work, but never of a set done", () => {
  update(s => {
    s.draft = { name: 'A', regions: [], items: [SQUAT, 'lat-pulldown', PRESS].map(ex => ({ ex, sets: 3 })) };
  });
  assert.deepEqual(actions.instead('draft', [lower], PULL), [1]);
  assert.deepEqual(actions.instead('draft', [{ ...lower, ex: 'lat-pulldown' }], PULL), [], 'itself is not in the way');
  assert.deepEqual(actions.instead('edit', [lower], PULL), []);
  actions.addPart('draft', [helped, lower], [1]);
  assert.deepEqual(S.draft.items, [
    { ex: SQUAT, sets: 3 },
    { ex: helped.ex, sets: 2, target: { n: [6, 8] } },
    { ex: PULL, sets: 3, target: { n: [3, 3] } },
    { ex: PRESS, sets: 3 },
  ]);
  actions.addPart('draft', [{ ex: CURL, sets: 1 }]);
  assert.deepEqual(S.draft.items.at(-1), { ex: CURL, sets: 1 });

  begin(SQUAT, 'lat-pulldown', PRESS);
  assert.deepEqual(actions.instead('workout', [lower], PULL), [1]);
  update(() => {
    items()[1].sets[0].done = 1;
  });
  assert.deepEqual(actions.instead('workout', [lower], PULL), []);
  update(() => {
    delete items()[1].sets[0].done;
  });
  actions.focus(id('lat-pulldown'), 0);
  actions.addPart('workout', [lower], [1]);
  assert.deepEqual([list(), at()], [[SQUAT, PULL, PRESS], PULL]);
  assert.deepEqual(items()[1].sets, Array(3).fill({ kg: 0, n: 3, down: true }));
  actions.tick();
  undo();
  assert.deepEqual([...list()].sort(), ['lat-pulldown', PULL, SQUAT, PRESS].sort(), 'what was done stays');
  assert.equal(
    items()
      .find(i => i.ex === PULL)
      .sets.filter(q => q.done).length,
    1,
  );
  assert.equal(at(), 'lat-pulldown');
});
test("today's part added beside the others does not jump to it", () => {
  begin(SQUAT);
  actions.addPart('workout', [lower]);
  assert.deepEqual([list(), at()], [[SQUAT, PULL], SQUAT]);
  assert.equal(store.toast, null);
});
test('the first try comes before everything, and can be put off', () => {
  begin(PULL, SQUAT);
  actions.tryNow(S.live, items()[0], 'try', PULL);
  assert.deepEqual(
    items()[0].sets.map(q => [q.n, !!q.down]),
    [
      [1, false],
      [3, true],
      [3, true],
    ],
    'after the try the rest are negatives',
  );
  assert.equal(S.live.set, 0);
  const before = Date.now();
  actions.notToday(S.live, items()[0], items()[0].sets[0]);
  assert.ok(S.settings.notToday >= before);
  assert.equal(items()[0].sets.length, 2);
  // Another exercise is on screen: the try stands before it.
  actions.focus(id(SQUAT), 0);
  actions.tryNow(S.live, items()[1], 'try', PULL);
  assert.deepEqual([list(), at(), items()[1].sets.length], [[PULL, PULL, SQUAT], PULL, 1]);
  actions.notToday(S.live, items()[1], items()[1].sets[0]);
  assert.deepEqual([list(), at()], [[PULL, SQUAT], SQUAT]);
  actions.tryNow(S.live, items()[1], 'negatives', PULL);
  assert.deepEqual([list(), items()[1].sets.map(q => [q.n, q.down])], [[PULL, PULL, SQUAT], Array(3).fill([3, true])]);
});
test('Taking Turns: a round ticked at once goes back as a whole', () => {
  begin(SQUAT, PRESS);
  actions.invite([{ id: 'p', name: 'P' }]);
  update(s => {
    for (const i of s.live.together.people[0].workout.items) for (const q of i.sets) q.kg = 40;
  });
  const friend = () => S.live.together.people[0];
  const count = () => [items(), friend().workout.items].map(l => l.flatMap(i => i.sets).filter(q => q.done).length);
  const turn = S.live.together.turn;
  actions.tickRound(id(SQUAT));
  assert.deepEqual(count(), [1, 1]);
  undo();
  assert.deepEqual([count(), S.live.together.turn, at()], [[0, 0], turn, SQUAT]);
  assert.equal(S.live.rest, undefined);
  actions.tickRound(id(SQUAT), 'p');
  assert.deepEqual(count(), [0, 1], 'only one of them');
  actions.undoLast();
  assert.deepEqual([count(), S.live.together.turn, friend().set], [[0, 0], 'p', 0]);
  // The order and the exercises are the same for both.
  actions.reorder(0, 1);
  assert.deepEqual(
    friend().workout.items.map(i => i.ex),
    [PRESS, SQUAT],
  );
  actions.addExercises([CURL]);
  assert.equal(friend().workout.items.at(-1).ex, CURL);
  assert.notEqual(friend().workout.items.at(-1), items().at(-1), 'with sets of their own');
});
test('the first set ends a warm-up that is being timed, and only one clock counts', t => {
  const { i18n, words } = L;
  update(s => {
    s.live = {
      workout: {
        id: 'w',
        name: 'Pull',
        start: 1e12,
        items: [
          {
            id: 'i',
            ex: 'pull-up',
            sets: [
              { kg: 0, n: 5 },
              { kg: 0, n: 5 },
            ],
          },
        ],
      },
      item: 'i',
      set: 0,
      warm: { from: 1e12 + 6e4 },
    };
  });
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 + 9 * 6e4 });
  actions.tick();
  assert.deepEqual([S.live.warm, S.live.workout.warmup], [undefined, 8]);
  const at = i18n.t('workout.since', { time: i18n.time(1e12) });
  const say = (after, alone) => words.sinceText(1e12, 1e12 + after, alone);
  assert.equal(say(24.9 * 6e4, true), i18n.facts(at, i18n.t('minutes', { n: 24 })));
  assert.deepEqual([say(3e4, true), say(24 * 6e4, false)], [at, at]);
});
test('on the way to a first pull-up, one without help and without a last time is lowered', () => {
  const lowered = () => items()[0].sets.map(s => !!s.down);
  const on = more =>
    update(s => {
      s.live = null;
      s.mine = [];
      s.settings.path = { ex: PULL, from: 1, ...more };
    });
  try {
    on();
    begin(PULL);
    assert.deepEqual([list(), lowered().every(Boolean)], [[PULL], true]);
    on();
    begin('chin-up');
    assert.ok(!lowered().some(Boolean), 'a chin-up only while it is the goal');
    on({ via: 'chin-up' });
    begin('chin-up');
    assert.ok(lowered().every(Boolean));
    on({ off: true });
    begin(PULL);
    assert.ok(!lowered().some(Boolean), 'switched off');
  } finally {
    update(s => {
      s.settings.path = null;
    });
  }
});
test('metres and calories of a machine with a display stay with their set, and nothing else is judged by them', () => {
  begin('ski-erg');
  const [a, b] = items()[0].sets;
  Object.assign(a, { kg: 0, n: 240 });
  actions.focus(id('ski-erg'), 0);
  actions.tick();
  update(() => L.setDisplay(a, { m: 1000.4, kcal: 62 }));
  assert.deepEqual([a.m, a.kcal], [1000, 62]);
  assert.equal(L.words.setsText(items()[0]), '240 s (1000 m, 62 kcal)');
  assert.ok(L.hasDisplay('ski-erg') && L.hasDisplay('rowing-machine') && !L.hasDisplay('plank'));
  // Not a number, less than nothing, or further than anybody skis: nothing is kept.
  update(() => L.setDisplay(a, { m: Number.NaN, kcal: -1 }));
  assert.ok(!('m' in a) && !('kcal' in a));
  update(() => L.setDisplay(a, { m: 9e9 }));
  assert.ok(!('m' in a));
  // Taken back with the tick, and never carried into the next set or the next time.
  update(() => L.setDisplay(a, { m: 900, kcal: 55 }));
  assert.ok(!('m' in b));
  const next = L.makeItem('ski-erg', items()[0]);
  assert.ok(next.sets.every(s => s.n && !('m' in s) && !('kcal' in s)));
  actions.focus(id('ski-erg'), 0);
  actions.untick();
  assert.deepEqual(
    Object.keys(a).filter(k => ['done', 'rir', 'm', 'kcal'].includes(k)),
    [],
  );
});
test('a workout nobody finished is asked about after hours without a set, never one that is filled in', () => {
  begin(SQUAT);
  const { workout } = S.live;
  const HOUR = 36e5;
  assert.equal(actions.forgotten(workout.start + 3 * HOUR), null, 'a long break is none');
  assert.equal(actions.forgotten(workout.start + 5 * HOUR), S.live);
  update(() => {
    items()[0].sets[0].done = workout.start + 2 * HOUR;
  });
  assert.equal(actions.forgotten(workout.start + 5 * HOUR), null, 'the last set counts');
  assert.equal(actions.forgotten(workout.start + 7 * HOUR), S.live);
  update(s => {
    s.live.later = { minutes: 60 };
  });
  assert.equal(actions.forgotten(workout.start + 90 * HOUR), null);
  const since = hours => L.words.sinceText(workout.start, workout.start + hours * HOUR, true);
  assert.match(since(1), /60 min$/);
  assert.doesNotMatch(since(40), /min/);
  assert.notEqual(since(40).length, since(1).split('\u00a0')[0].length, 'with its day');
});

test('a clock that ran for hours counts them', () => {
  const { clock } = L.words;
  assert.deepEqual([0, 61e3, 3599e3, 36e5, 40 * 36e5 + 2e3].map(clock), ['0:00', '1:01', '59:59', '1:00:00', '40:00:02']);
});
