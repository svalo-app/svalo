// Taking Turns: several people on one phone, each with their own workout.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { another, L, smallStorage } from './app.mjs';

const { store, actions, turns, bar } = L;
const live = () => store.S.live;
const place = id => turns.placeOf(live(), id);
const turn = () => live().together.turn;
const item = (id, k = 0) => place(id).workout.items[k];
const done = (id, k = 0) => item(id, k).sets.filter(s => s.done).length;
const plan = (...ids) => ({ name: 'Push', regions: [], items: ids.map(ex => ({ ex, sets: 3 })) });
const PETR = { id: 'p', name: 'Petr' };
const JANA = { id: 'j', name: 'Jana' };
const weigh = (id, kg, k = 0) =>
  store.update(() => {
    for (const s of item(id, k).sets) Object.assign(s, { kg, n: 8, bar: 20 });
  });
const begin = (people, ...ids) => {
  actions.startWith(plan(...ids), people);
  for (const id of ['me', ...people.map(p => p.id)]) weigh(id, 60);
};
await store.open();
beforeEach(() => {
  store.update(s => {
    s.live = null;
    s.mine = [];
    s.buddies = [];
    s.gymId = 'home';
    Object.assign(s.settings, { ask: 'never', rest: 'auto', fewest: false, bodyAt: 1 });
  });
});

test('Done gives the turn to the next one, and each has their own sets and rest', () => {
  begin([PETR, JANA], 'bench-press', 'back-squat');
  weigh('p', 50);
  assert.equal(turn(), 'me');
  actions.tick();
  assert.deepEqual([turn(), done('me'), done('p')], ['p', 1, 0]);
  assert.ok(live().rest, 'the owner rests');
  assert.equal(place('p').rest, undefined, 'and nobody else');
  actions.tick();
  actions.tick();
  assert.equal(turn(), 'me');
  assert.equal(item('p').sets[0].kg, 50);
  for (let k = 0; k < 6; k++) actions.tick();
  assert.deepEqual([done('me'), done('p'), done('j')], [3, 3, 3]);
  assert.equal(turn(), 'me', 'on to the next exercise, from the start');
  assert.equal(place('me').item, item('me', 1).id);
});
test('a turn is skipped without losing a set, and a name gives it back', () => {
  begin([PETR], 'bench-press');
  const next = turns.skipTo(live());
  assert.equal(next, 'p');
  store.update(() => turns.giveTurn(live(), next));
  actions.tick();
  assert.equal(turn(), 'me');
  store.update(() => turns.giveTurn(live(), 'p', item('me').id));
  actions.tick();
  assert.deepEqual([done('me'), done('p'), turn()], [0, 2, 'me']);
  for (let k = 0; k < 4; k++) actions.tick();
  assert.deepEqual([done('me'), done('p')], [3, 3]);
});
test('somebody joins in the middle and starts at their own first set', () => {
  begin([PETR], 'bench-press', 'back-squat');
  actions.tick();
  actions.tick();
  actions.invite([JANA]);
  assert.equal(place('j').item, item('me').id);
  assert.equal(place('j').set, 0);
  assert.deepEqual([done('me'), done('p'), done('j')], [1, 1, 0]);
  weigh('j', 40);
  for (let k = 0; k < 7; k++) actions.tick();
  assert.deepEqual([done('me'), done('p'), done('j')], [3, 3, 3]);
});
test('somebody leaves: their sets stay, the turn goes on, and they can come back', () => {
  begin([PETR], 'bench-press');
  actions.tick();
  actions.tick();
  actions.tick();
  assert.equal(turn(), 'p');
  store.update(() => turns.leave(live(), 'p'));
  assert.deepEqual([turn(), done('p')], ['me', 1]);
  store.update(() => turns.leave(live(), 'me'));
  assert.deepEqual(turns.present(live()), ['me'], 'the last one cannot leave');
  actions.invite([PETR]);
  assert.deepEqual(turns.present(live()), ['me', 'p']);
  assert.equal(done('p'), 1);
  const id = actions.finish();
  assert.ok(id);
  assert.equal(store.S.buddies[0].past[0].items[0].sets.length, 1);
});
test('the owner is not touched by the sets of others', () => {
  begin([PETR], 'bench-press', 'back-squat');
  weigh('p', 140);
  for (let k = 0; k < 6; k++) actions.tick();
  const id = actions.finish();
  const alone = store.S.mine.find(w => w.id === id);
  assert.deepEqual(
    alone.items.map(i => [i.ex, i.sets.map(s => s.kg)]),
    [['bench-press', [60, 60, 60]]],
  );
  assert.deepEqual(Object.keys(alone).sort(), ['bodyKg', 'end', 'gym', 'id', 'items', 'name', 'start']);
  assert.equal(store.S.mine.length, 1);
  assert.equal(store.lastTime('bench-press').item.sets[0].kg, 60);
  assert.ok(L.bestFor(store.best(), 'bench-press', Date.now() + 1e6) < 100);
  assert.equal(store.S.buddies[0].past[0].items[0].sets[0].kg, 140);
  assert.ok(!('bodyKg' in store.S.buddies[0].past[0]));
  // Next time everybody gets their own weights.
  actions.startWith(plan('bench-press'), [PETR]);
  assert.deepEqual([item('me').sets[0].kg, item('p').sets[0].kg], [60, 140]);
});
test('only others trained: nothing lands in the owner’s history', () => {
  begin([PETR], 'bench-press');
  store.update(() => turns.giveTurn(live(), 'p'));
  actions.tick();
  assert.equal(actions.finish(), '');
  assert.deepEqual([live(), store.S.mine.length, store.S.buddies.length], [null, 0, 1]);
});
test('pull-ups each in their own way', () => {
  begin([PETR], 'pull-up');
  for (const id of ['me', 'p']) weigh(id, 0);
  store.update(() => {
    for (const s of item('p').sets) s.down = true;
  });
  assert.equal(turns.wayAt(live(), item('me').id), 'round');
  actions.tickRound(item('me').id, undefined, true);
  actions.finish();
  assert.equal(
    store.S.mine[0].items[0].sets.some(s => s.down),
    false,
  );
  assert.equal(
    store.S.buddies[0].past[0].items[0].sets.every(s => s.down),
    true,
  );
});
test('one by one while plates change, else a round, and it stays as it was once it began', () => {
  begin([PETR], 'bench-press', 'dumbbell-curl', 'plank');
  const [bench, curl, plank] = live().workout.items.map(i => i.id);
  assert.equal(turns.wayAt(live(), bench), 'round');
  weigh('p', 50);
  assert.equal(turns.wayAt(live(), bench), 'one');
  weigh('p', 10, 1);
  assert.equal(turns.wayAt(live(), curl), 'round', 'everybody has their own dumbbells');
  assert.equal(turns.wayAt(live(), plank), 'one', 'the clock belongs to one person');
  actions.tick();
  weigh('p', 60);
  assert.equal(turns.wayAt(live(), bench), 'one');
});
test('a round ticks one set of everybody, all rounds the rest, and one undo takes all of it back', () => {
  begin([PETR, JANA], 'pull-up', 'bench-press');
  const at = item('me').id;
  for (const id of ['me', 'p', 'j']) weigh(id, 0);
  actions.tickRound(at);
  assert.deepEqual([done('me'), done('p'), done('j'), turn()], [1, 1, 1, 'me']);
  assert.equal(turns.roundsLeft(live(), at), 2);
  actions.tickRound(at, 'p');
  assert.deepEqual([done('me'), done('p'), done('j')], [1, 2, 1]);
  actions.tickRound(at, undefined, true);
  assert.deepEqual([done('me'), done('p'), done('j')], [3, 3, 3]);
  assert.equal(place('p').item, item('p', 1).id);
  L.store.toast.undo();
  assert.deepEqual([done('me'), done('p'), done('j')], [1, 2, 1]);
  assert.deepEqual(
    ['me', 'p', 'j'].map(id => place(id).item),
    [at, at, at],
  );
});
test('the question comes to everybody in turn before it goes on', () => {
  store.update(s => {
    s.settings.ask = 'last';
  });
  begin([PETR], 'pull-up', 'bench-press');
  const at = item('me').id;
  for (const id of ['me', 'p']) weigh(id, 0);
  actions.tickRound(at, undefined, true);
  assert.deepEqual([turn(), !!place('me').ask, !!place('p').ask], ['me', true, true]);
  actions.answer(1);
  assert.equal(turn(), 'p');
  actions.answer(3);
  assert.deepEqual([item('me').sets[2].rir, item('p').sets[2].rir], [1, 3]);
  assert.deepEqual([turn(), place('me').item, place('p').item], ['me', item('me', 1).id, item('p', 1).id]);
});
test('undo takes back the last set of whoever did it, with the turn', () => {
  begin([PETR], 'bench-press');
  weigh('p', 50);
  actions.tick();
  store.update(() => {
    item('me').sets[0].done -= 1000;
  });
  actions.tick();
  assert.equal(turn(), 'me');
  actions.undoLast();
  assert.deepEqual([turn(), done('me'), done('p'), place('p').set], ['p', 1, 0, 0]);
  actions.undoLast();
  assert.deepEqual([turn(), done('me')], ['me', 0]);
});
test('a new exercise is for everybody, another one in its place only for whoever has the turn', () => {
  begin([PETR], 'bench-press');
  actions.addExercises(['pull-up']);
  assert.deepEqual([item('me', 1).ex, item('p', 1).ex], ['pull-up', 'pull-up']);
  assert.equal(item('me', 1).id, item('p', 1).id);
  store.update(() => turns.giveTurn(live(), 'p'));
  actions.swap(item('p').id, 'push-up');
  assert.deepEqual([item('me').ex, item('p').ex], ['bench-press', 'push-up']);
  actions.tick();
  assert.equal(turn(), 'me', 'they still take turns');
  actions.tick();
  assert.equal(turn(), 'p');
  // Swapped in the middle: the sets done stay with the old one.
  actions.swap(item('p').id, 'bench-press');
  assert.deepEqual(
    place('p').workout.items.map(i => [i.ex, i.sets.length]),
    [
      ['push-up', 1],
      ['bench-press', 2],
      ['pull-up', 3],
    ],
  );
  assert.equal(turns.itemAt(live(), place('p'), item('me').id).ex, 'bench-press');
  L.store.toast.undo();
  assert.deepEqual([place('p').workout.items.length, item('p').ex, item('p').sets.length], [2, 'push-up', 3]);
});
test('different exercises: nobody waits for anybody', () => {
  begin([PETR], 'bench-press', 'back-squat');
  store.update(() => {
    turns.giveTurn(live(), 'p');
    turns.enter(place('p'), item('p', 1));
  });
  actions.tick();
  assert.equal(turn(), 'p', 'goes on alone');
  store.update(() => turns.giveTurn(live(), 'me'));
  actions.tick();
  assert.equal(turn(), 'me');
});
test('a superset goes round by exercise', () => {
  begin([PETR], 'bench-press', 'pull-up');
  for (const id of ['me', 'p']) weigh(id, 0, 1);
  actions.joinWith(item('me').id, item('me', 1).id);
  assert.ok(item('p').ss && item('p').ss === item('p', 1).ss);
  const seen = [];
  for (let k = 0; k < 8; k++) {
    seen.push(`${turn()} ${actions.current(actions.desk()).ex}`);
    actions.tick();
  }
  assert.deepEqual(seen.slice(0, 5), ['me bench-press', 'p bench-press', 'me pull-up', 'p pull-up', 'me bench-press']);
  assert.deepEqual([done('me'), done('p'), done('me', 1), done('p', 1)], [2, 2, 2, 2]);
});
test('a drop set follows at once, the others wait for it', () => {
  begin([PETR], 'bench-press');
  weigh('p', 50);
  actions.addSet(true);
  store.update(() => {
    const [a, b, c, d] = item('me').sets;
    item('me').sets = [a, d, b, c].filter(Boolean);
  });
  assert.ok(item('me').sets.some(s => s.drop));
  const k = item('me').sets.findIndex(s => s.drop);
  while (item('me').sets.findIndex(s => !s.done) < k) {
    store.update(() => turns.giveTurn(live(), 'me', item('me').id));
    actions.tick();
  }
  assert.equal(turn(), 'me');
  actions.tick();
  assert.equal(turn(), 'p');
});
test('taking sets back never gives the turn to somebody who has left', () => {
  for (const all of [() => actions.tickAll(), () => actions.tickRound(item('me').id)]) {
    begin([PETR], 'bench-press');
    all();
    const { undo } = store.toast;
    store.update(() => turns.leave(live(), 'me'));
    undo();
    assert.equal(turn(), 'p');
    store.update(s => {
      s.live = null;
    });
  }
});
test('an exercise that comes back does not pull its partner out of another superset', () => {
  begin([], 'bench-press', 'pull-up', 'back-squat');
  const [a, b, c] = live().workout.items;
  actions.joinWith(a.id, b.id);
  actions.removeItem(a.id);
  const { undo } = store.toast;
  actions.joinWith(b.id, c.id);
  undo();
  const now = id => live().workout.items.find(i => i.id === id).ss;
  assert.ok(now(b.id) && now(b.id) === now(c.id));
  assert.equal(now(a.id), undefined);
});
test('every way through a workout ends with all sets done', () => {
  let seed = 7;
  const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 60; run++) {
    store.update(s => {
      s.live = null;
      s.settings.ask = ['never', 'last', 'every'][run % 3];
    });
    begin([PETR, JANA].slice(0, 1 + (run % 2)), 'bench-press', 'pull-up', 'dumbbell-curl');
    for (let k = 0; k < 400; k++) {
      const l = live();
      const p = actions.desk();
      const all = turns.everybody(l).flatMap(o => (turns.present(l).includes(o.id ?? 'me') ? o.workout.items : []));
      if (!all.some(L.pending) && !turns.everybody(l).some(o => o.ask)) break;
      if (p.ask) actions.answer(rnd(4));
      else {
        const i = actions.current(p);
        const what = rnd(9);
        const at = turns.stationOf(l, i.id);
        if (what === 0) store.update(() => turns.giveTurn(l, turns.present(l)[rnd(turns.present(l).length)]));
        else if (what === 1) actions.undoLast();
        else if (what === 2) actions.tickRound(at);
        else if (what === 3) actions.focus(actions.desk().workout.items[rnd(3)].id);
        else if (what === 4 && rnd(20) === 0) store.update(() => turns.leave(l, turn()));
        else if (!i.sets[p.set].done) actions.tick();
        else {
          const o = p.workout.items.find(L.pending);
          // Somebody tapped the name of a person who is finished.
          if (o) actions.focus(o.id);
          else store.update(() => turns.passOn(l, new Set()));
        }
      }
      assert.ok(turns.present(l).includes(turn()), 'whoever has the turn is there');
      const now = actions.desk();
      assert.ok(now.workout.items.find(i => i.id === now.item)?.sets[now.set], 'on a set that exists');
      assert.ok(k < 399, `run ${run} never ends`);
    }
  }
});
test('the plates follow the turns, and own combinations count', () => {
  begin([PETR], 'bench-press', 'pull-up');
  weigh('me', 80);
  weigh('p', 50);
  const at = item('me').id;
  let b = bar.turnOfBar(live(), at);
  assert.deepEqual([b.on, b.off], [[15, 15], []]);
  actions.tick();
  b = bar.turnOfBar(live(), at);
  assert.deepEqual([b.on, b.off, b.load], [[], [15], [15]]);
  actions.tick();
  assert.deepEqual(bar.turnOfBar(live(), at).on, [15]);
  store.update(() => {
    live().together.own[15] = [10, 5];
  });
  store.update(() => turns.giveTurn(live(), 'p'));
  assert.deepEqual(bar.turnOfBar(live(), at).load, [10, 5]);
  weigh('p', 51);
  b = bar.turnOfBar(live(), at);
  assert.deepEqual([b.load, b.near], [null, [50, 52.5]]);
  assert.equal(bar.turnOfBar(live(), item('me', 1).id), null, 'no plates at a pull-up');
});
test('the rule for plates gives what was checked against a full search', () => {
  const cases = JSON.parse(readFileSync(new URL('plates-cases.json', import.meta.url), 'utf8'));
  const expected = JSON.parse(readFileSync(new URL('plates-expected.json', import.meta.url), 'utf8'));
  const show = l => (l ? l.join(' + ') || 'empty bar' : 'not possible');
  for (const bigFirst of [true, false])
    for (const c of cases) {
      const one = (kg, k) => ({ kg, bar: c.bars?.[k] ?? 20, ...(c.load?.[kg] ? { load: c.load[kg] } : {}) });
      const sets = c.seq ? c.seq.map(kg => one(kg)) : Array.from({ length: c.rounds }, () => c.kg.map(one)).flat();
      const { loads } = L.platesRule.plan({ now: c.now, sets, plates: c.plates, floor: c.floor, bigFirst });
      const name = c.name + (bigFirst ? '' : ' (fewest moves)');
      assert.deepEqual(loads.map(show), expected[name], name);
    }
});
test('people, turn and plates are still there after the app was closed, and a damaged record costs only the others', async () => {
  const storage = smallStorage();
  globalThis.localStorage = storage;
  const a = await another('turns-a');
  await a.store.open();
  a.store.update(s => {
    s.gymId = 'home';
    s.settings.ask = 'never';
  });
  a.actions.startWith(plan('bench-press'), [PETR]);
  a.store.update(s => {
    for (const p of a.turns.everybody(s.live)) for (const q of p.workout.items[0].sets) Object.assign(q, { kg: 80, bar: 20 });
    s.live.together.people[0].workout.items[0].sets[0].kg = 50;
  });
  a.actions.tick();
  await a.store.settle();
  const b = await another('turns-b');
  await b.store.open();
  assert.deepEqual(b.store.S.live, a.store.S.live);
  assert.deepEqual(b.store.S.live.together.bar.load, [15, 15]);
  assert.equal(b.store.S.live.together.turn, 'p');
  b.store.update(s => {
    s.live.together.order = ['nobody'];
  });
  await b.store.settle();
  const c = await another('turns-c');
  await c.store.open();
  assert.equal(c.store.S.live.together, undefined);
  assert.equal(c.store.S.live.workout.items[0].sets.filter(q => q.done).length, 1);
});

test('filled in later: the last set is still the last one, and a friend gets the same day', () => {
  begin([PETR], 'bench-press', 'back-squat');
  const from = Date.now() - 864e5;
  store.update(() => {
    for (const p of turns.everybody(live())) {
      p.workout.start = from;
      p.later = { minutes: 60 };
    }
  });
  for (let k = 0; k < 4; k++) {
    const was = turn();
    actions.tick();
    assert.equal(turns.lastDone(live()).id, was);
  }
  actions.undoLast();
  assert.deepEqual([done('me'), done('p')], [2, 1]);
  actions.finish();
  assert.equal(store.S.buddies[0].past[0].start, from);
});
