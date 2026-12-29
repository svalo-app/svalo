// One exercise in several ways: what a tap on "Variant" does to a workout.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { done, item, L } from './app.mjs';

const { store, actions } = L;
await store.open();
const { S, update } = store;
const [PULL, BAND, MACHINE, SQUAT] = ['pull-up', 'pull-up~help:band', 'pull-up~help:machine', 'back-squat'];
const workout = (id, ago, ...all) => ({
  id,
  name: id,
  start: Date.now() - ago,
  end: Date.now() - ago + 36e5,
  gym: 'g',
  items: all,
});
const RED = { id: 'red', name: 'Red' };
const gym = answers => ({ id: 'g', name: 'G', private: true, answers, bars: [], empty: {}, ratio: {} });
const ALL = Object.fromEntries(L.PARTS.map(p => [p.id, 'here']));
beforeEach(() => {
  store.hush();
  update(s => {
    Object.assign(s, { live: null, draft: null, edit: null, mine: [], trash: [], templates: [], gyms: [gym(ALL)], gymId: 'g' });
    Object.assign(s.settings, { ask: 'never', rest: 'never', restSeconds: 0, easier: null, language: 'en', bands: [] });
    delete s.settings.myBands;
  });
});
const items = () => S.live.workout.items;
const now = () => actions.current(S.live);
/** Each set in a word: which exercise it belongs to, how it is done, done or not. */
const seen = () =>
  items().flatMap(i =>
    i.sets.map(
      s =>
        `${i.ex.replace('pull-up~help:', '')}${s.down ? ' down' : ''}${s.band ? ` ${s.band.id}` : ''} ${s.n}${s.done ? ' x' : ''}`,
    ),
  );
const begin = (...list) =>
  actions.start({ name: 'Day', regions: [], items: list.map(p => (typeof p === 'string' ? { ex: p, sets: 3 } : p)) });
const undo = () => {
  assert.ok(store.toast?.undo, 'there is a way back');
  store.toast.undo();
};
const take = how => actions.takeWay(S.live, now(), how);

test('132 exercises or more have a variant to pick', () => {
  const able = L.EXERCISES.filter(e => L.hasWays(e.id)).length;
  assert.ok(able >= 132, `only ${able}: a variant got lost`);
});
test('another way is for the sets still to do, and the exercise stays one', () => {
  begin(PULL, SQUAT);
  actions.tick();
  take({ ex: BAND, band: RED });
  assert.deepEqual(seen().slice(0, 3), ['pull-up 10 x', 'band red 10', 'band red 10']);
  assert.deepEqual(L.kin(items(), items()[0]).length, 2);
  assert.equal(now().ex, BAND);
  undo();
  assert.deepEqual(seen().slice(0, 3), ['pull-up 10 x', 'pull-up 10', 'pull-up 10']);
  assert.equal(items().length, 2);
});
test('negatives stay in the same entry, with the reps of the last time they were done', () => {
  update(s => {
    s.mine = [workout('w', 3 * 864e5, item(PULL, done(0, 8), { ...done(0, 4), down: true }))];
  });
  begin(PULL);
  update(() => {
    for (const s of items()[0].sets) delete s.down;
  });
  take({ ex: PULL, down: true });
  assert.equal(items().length, 1);
  assert.deepEqual(seen(), ['pull-up down 4', 'pull-up down 4', 'pull-up down 4']);
  undo();
  assert.ok(items()[0].sets.every(s => !s.down));
});
test('what was ticked before the undo stays as it was done', () => {
  begin(PULL);
  take({ ex: MACHINE });
  update(() => {
    for (const s of now().sets) s.kg = 20;
  });
  actions.tick();
  undo();
  const all = items().flatMap(i => i.sets);
  assert.equal(all.filter(s => s.done).length, 1);
  assert.equal(items().find(i => i.sets.some(s => s.done)).ex, MACHINE);
  assert.equal(all.length, 3 + 1);
});
test('the next workout begins as the last one, set by set', () => {
  update(s => {
    s.settings.bands = [RED];
    s.mine = [
      workout('w', 3 * 864e5, item(PULL, done(0, 6)), item(BAND, { ...done(0, 9), band: RED }, { ...done(0, 8), band: RED })),
    ];
  });
  begin(PULL, SQUAT);
  assert.deepEqual(seen().slice(0, 3), ['pull-up 6', 'band red 9', 'band red 8']);
  // A plan for four sets: the last way goes on.
  update(s => {
    s.live = null;
  });
  begin({ ex: PULL, sets: 4 });
  assert.deepEqual(seen(), ['pull-up 6', 'band red 9', 'band red 8', 'band red 8']);
});
test('it does not where the plan names the ways itself, in a superset, or where something is missing', () => {
  const past = [workout('w', 3 * 864e5, item(PULL, done(0, 6)), item(BAND, { ...done(0, 9), band: RED }))];
  update(s => {
    s.mine = past;
  });
  begin({ ex: PULL, sets: 2 }, { ex: MACHINE, sets: 1 });
  assert.deepEqual(
    items().map(i => i.ex),
    [PULL, MACHINE],
  );
  update(s => {
    s.live = null;
  });
  begin({ ex: PULL, sets: 2, ss: 'a' }, { ex: SQUAT, sets: 2, ss: 'a' });
  assert.deepEqual(
    items().map(i => i.ex),
    [PULL, SQUAT],
  );
  update(s => {
    s.live = null;
    s.gyms = [gym({ ...ALL, band: 'gone' })];
  });
  begin({ ex: PULL, sets: 2 });
  assert.deepEqual(
    items().map(i => i.ex),
    [PULL],
  );
});
test('own bands count in every gym, and "only today" ends with the workout or the gym', () => {
  update(s => {
    s.gyms = [gym({ ...ALL, band: 'gone', 'assist-machine': 'gone' })];
  });
  const lacks = ex => L.missing(L.exercise(ex), store.here());
  assert.deepEqual(lacks(BAND), ['band']);
  update(s => {
    s.settings.myBands = true;
  });
  assert.deepEqual(lacks(BAND), []);
  begin(PULL);
  update(s => {
    s.live.got = ['assist-machine'];
  });
  assert.deepEqual(lacks(MACHINE), []);
  assert.equal(store.gymNow().answers['assist-machine'], 'gone', 'the list of the gym is as it was');
  update(s => {
    s.live = null;
  });
  assert.deepEqual(lacks(MACHINE), ['assist-machine']);
});
test('any band is not compared: not with itself, not with a band that has a name', () => {
  const some = done(0, 12, 1);
  const { best } = L.scoreHistory([workout('a', 864e5, item(BAND, some, { ...some, band: RED }))]);
  assert.deepEqual(Object.keys(best), [`${BAND}#red`]);
  assert.equal(L.tells(BAND, some), false);
  assert.equal(L.tells(BAND, { ...some, band: RED }), true);
  assert.equal(L.tells(PULL, some), true);
});
test('the round of a superset goes to the partner, not to another way of the same exercise', () => {
  const w = {
    id: 'w',
    start: 0,
    items: [
      { id: 'a', ex: PULL, ss: 's', sets: [done(0, 5)] },
      { id: 'b', ex: BAND, ss: 's', sets: [{ kg: 0, n: 5 }] },
      { id: 'c', ex: SQUAT, ss: 's', sets: [{ kg: 50, n: 5 }] },
    ],
  };
  assert.equal(L.after(w, w.items[0]).to.id, 'c');
});
test('one more set is done like the last, and removing the exercise takes all its ways', () => {
  begin(PULL, SQUAT);
  actions.tick();
  take({ ex: BAND, band: RED });
  actions.addSet();
  assert.deepEqual(seen().slice(0, 4), ['pull-up 10 x', 'band red 10', 'band red 10', 'band red 10']);
  actions.removeItem(items()[0].id, true);
  assert.deepEqual(
    items().map(i => i.ex),
    [SQUAT],
  );
  undo();
  assert.deepEqual(
    items().map(i => i.ex),
    [PULL, BAND, SQUAT],
  );
});
test('Undo after another window saved the workout: nothing is there twice, and what was done stays', () => {
  const elsewhere = () =>
    update(s => {
      s.live = structuredClone(s.live);
    });
  begin(PULL, SQUAT);
  actions.tick();
  take({ ex: PULL, down: true });
  elsewhere();
  actions.tick();
  undo();
  assert.deepEqual(seen().slice(0, 3), ['pull-up 10 x', 'pull-up down 10 x', 'pull-up 10']);
  assert.equal(items().length, 2);
  // Planned in two ways, then all in the first one.
  take({ ex: BAND, band: RED });
  actions.focus(items()[0].id);
  const before = seen();
  update(() => {
    delete items()[0].sets[1].done;
  });
  take({ ex: PULL, down: true });
  elsewhere();
  undo();
  assert.equal(new Set(items().map(i => i.id)).size, items().length);
  assert.equal(seen().length, before.length);
});
test('a set that somebody took out meanwhile does not come back with the undo', () => {
  begin(PULL);
  take({ ex: PULL, down: true });
  update(() => {
    items()[0].sets.pop();
  });
  undo();
  assert.deepEqual(seen(), ['pull-up 10', 'pull-up 10']);
});
test('done with a band only, it begins with the band the next time, unless the plan asks for a certain way', () => {
  update(s => {
    s.settings.bands = [RED];
    s.mine = [
      workout('b', 3 * 864e5, item(BAND, { ...done(0, 9), band: RED }, { ...done(0, 8), band: RED })),
      workout('a', 6 * 864e5, item(PULL, done(0, 3))),
    ];
  });
  begin({ ex: PULL, sets: 2 });
  assert.deepEqual(seen(), ['band red 9', 'band red 8']);
  update(s => {
    s.live = null;
  });
  begin({ ex: MACHINE, sets: 1 });
  assert.deepEqual(
    items().map(i => i.ex),
    [MACHINE],
  );
});
test('an exercise that was removed in another window can no longer be swapped, and nothing breaks', () => {
  begin(PULL, SQUAT);
  const { id } = items()[0];
  update(s => {
    s.live = structuredClone(s.live);
    s.live.workout.items.shift();
    s.live.item = items()[0].id;
  });
  actions.swap(id, BAND);
  assert.deepEqual(
    items().map(i => i.ex),
    [SQUAT],
  );
});
