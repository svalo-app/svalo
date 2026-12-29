// Many made-up ways through a workout, alone and in turns. Whatever came before, undo gives back exactly what was there,
// and nobody ever stands on an exercise or a set that does not exist. The same ways in every run.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { another, L, olderPhone, smallStorage } from './app.mjs';

const WAYS = 150;
const STEPS = 25;
const EX = 'bench-press back-squat dumbbell-curl pull-up plank leg-press lat-pulldown push-up deadlift dip leg-extension'.split(
  ' ',
);
const MORE = 'hammer-curl';
/** Those that offer an undo of their own. */
const UNDONE = ['tickAll', 'tickRound', 'removeSet', 'removeItem', 'swap', 'add'];

/** Always the same numbers for the same start. */
function dice(seed) {
  let at = seed;
  return n => {
    at = (at * 1103515245 + 12345) % 2 ** 31;
    return Math.floor(at / 65536) % n;
  };
}
const itemsOf = l => JSON.stringify([l.workout.items, l.together?.people.map(p => p.workout.items)]);
/** A weight for sets that have none yet, as nobody can tick those. */
const weigh = sets => {
  for (const q of sets) q.kg ??= 20;
};

test('undo gives back exactly what was there, whatever came before', async () => {
  assert.ok(L.exercise(MORE));
  globalThis.localStorage = smallStorage();
  const app = await another('undo');
  await app.store.open();
  olderPhone(app);
  const { actions, store, turns } = app;
  const live = () => store.S.live;
  const undone = new Set();
  for (let way = 0; way < WAYS; way++) {
    const roll = dice(way * 7919 + 1);
    const pick = list => list[roll(list.length)];
    store.update(s => {
      s.live = null;
      s.settings.ask = pick(['never', 'every', 'last']);
      s.gymId = pick(['', s.gyms[0].id]);
    });
    const planned = new Set(Array.from({ length: 1 + roll(4) }, () => pick(EX)));
    actions.start({ name: 'Legs', regions: [], items: [...planned].map(ex => ({ ex, sets: 1 + roll(4) })) });
    const others = [
      { id: 'p1', name: 'Ana' },
      { id: 'p2', name: 'Ben' },
    ].slice(0, roll(3));
    if (others.length) actions.invite(others);
    const trail = [];
    for (let step = 0; step < STEPS; step++) {
      const l = live();
      const desk = turns.deskOf(l);
      const { items } = desk.workout;
      const now = actions.current(desk);
      const set = now?.sets[desk.set];
      const free = EX.filter(e => !items.some(i => i.ex === e));
      const station = now && turns.stationOf(l, now.id);
      const can = {
        tick: set && !set.done && (() => actions.tick()),
        answer: desk.ask && (() => actions.answer(roll(4))),
        tickAll: now && !desk.ask && now.sets.some(q => !q.done) && (() => actions.tickAll()),
        tickRound:
          l.together && now && turns.waiting(l, station).length && (() => actions.tickRound(station, undefined, !!roll(2))),
        addSet: now && (() => actions.addSet(!!roll(2))),
        removeSet: now?.sets.length > 1 && (() => actions.removeSet()),
        untick: set?.done && !desk.ask && (() => actions.untick()),
        undoLast: () => actions.undoLast(),
        removeItem: items.length && (() => actions.removeItem(pick(items).id)),
        swap: items.length && (() => actions.swap(pick(items).id, pick(free))),
        doLater: items.length && (() => actions.doLater(pick(items).id)),
        reorder: items.length > 1 && (() => actions.reorder(roll(items.length), roll(items.length))),
        add: () => actions.addToWorkout([{ ex: pick([...free, MORE]), sets: 2 }]),
        join: items.length > 1 && (() => actions.joinWith(items[0].id, items[1 + roll(items.length - 1)].id)),
        split: items.length && (() => actions.split(pick(items).id)),
        focus: items.length && (() => actions.focus(pick(items).id)),
      };
      const what = pick(Object.keys(can).filter(k => can[k]));
      for (const p of turns.everybody(l)) for (const i of p.workout.items) weigh(i.sets);
      const was = itemsOf(l);
      const said = store.toast;
      trail.push(what);
      const where = `way ${way}: ${trail.join(', ')}`;
      can[what]();
      for (const p of turns.everybody(live())) {
        const all = p.workout.items;
        assert.equal(new Set(all.map(i => i.id)).size, all.length, `an exercise twice, ${where}`);
        assert.ok(
          all.every(i => i.sets.length),
          `an exercise without sets, ${where}`,
        );
        const on = all.find(i => i.id === p.item);
        assert.ok(on ? on.sets[p.set] : p.item === 'warm' || !all.length, `nothing to stand on, ${where}`);
        assert.ok(!p.ask || all.some(i => i.id === p.ask), `a question about nothing, ${where}`);
        for (const i of all) if (i.ss) assert.ok(all.filter(o => o.ss === i.ss).length > 1, `a superset of one, ${where}`);
      }
      if (UNDONE.includes(what) && store.toast?.undo && store.toast !== said) {
        // Another window of the website saved the workout in between: everything is there anew.
        if (roll(2)) {
          store.take({ kind: 'live', id: 'me', body: structuredClone(live()) });
          store.settled();
        }
        store.toast.undo();
        assert.equal(itemsOf(live()), was, `not as before, ${where}`);
        undone.add(what);
      }
    }
  }
  assert.deepEqual([...undone].sort(), [...UNDONE].sort(), 'each of them came up');
});
