// Something is open or on its way while another version comes in: neither of the two is lost without a word.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { done, item, L } from './app.mjs';
import { phone, server, sync } from './server.mjs';

const workout = (id, more = {}) => ({
  id,
  name: 'Legs',
  start: 1000,
  end: 2000,
  items: [item('back-squat', done(100, 8))],
  ...more,
});
const plans = [{ ex: 'back-squat', sets: 3 }];

test('a workout corrected here while another phone changed it: the other version waits for a choice', async () => {
  globalThis.fetch = server();
  const [a, b] = [await phone(), await phone()];
  a.store.update(s => {
    s.mine = [workout('w')];
  });
  await sync(a, b);
  b.actions.correct(b.store.S.mine[0]);
  a.store.update(s => {
    s.mine = s.mine.map(w => ({ ...w, items: [...w.items, item('dip', done(0, 8))] }));
  });
  await sync(a, b);
  b.store.update(s => {
    s.live.workout.name = 'Better name';
  });
  b.actions.finish();
  assert.equal(b.store.S.mine[0].name, 'Better name');
  assert.deepEqual(
    b.store.S.asides.map(o => [o.kind, o.other.items.length]),
    [['workout', 2]],
  );
});
test('a correction without a newer version asks nothing, and what was sent to Hevy meanwhile stays sent', async () => {
  const a = await phone();
  a.store.update(s => {
    s.mine = [workout('w')];
  });
  a.actions.correct(a.store.S.mine[0]);
  a.store.update(s => {
    s.mine = s.mine.map(w => ({ ...w, hevy: { id: 'h1', seen: 'x', mine: 'y', sent: true } }));
  });
  a.actions.finish();
  assert.equal(a.store.S.asides.length, 0);
  assert.equal(a.store.S.mine[0].hevy.id, 'h1');
});
/** Two phones with one template, open in the editor of the second while the first adds an exercise. */
async function editing() {
  globalThis.fetch = server();
  const [a, b] = [await phone(), await phone()];
  a.store.update(s => {
    s.templates = [{ id: 't', name: 'T', items: plans, made: 1 }];
  });
  await sync(a, b);
  b.actions.editTemplate(b.store.S.templates[0]);
  a.store.update(s => {
    s.templates = s.templates.map(o => ({ ...o, items: [...o.items, { ex: 'dip', sets: 3 }] }));
  });
  await sync(a, b);
  return b;
}
test('a template changed here while another phone changed it: the other version waits for a choice', async () => {
  const b = await editing();
  b.actions.editPlan('edit', d => {
    d.name = 'Better';
  });
  b.actions.saveTemplate(b.store.S.edit);
  assert.equal(b.store.S.edit, null);
  assert.deepEqual([b.store.S.templates[0].name, b.store.S.templates[0].items.length], ['Better', 1]);
  assert.deepEqual(
    b.store.S.asides.map(o => [o.kind, o.other.items.length]),
    [['template', 2]],
  );
});
test('a template that was only looked at keeps the newer version, and nobody is asked to save', async () => {
  const b = await editing();
  assert.equal(b.actions.unsaved(), false);
  b.actions.saveTemplate(b.store.S.edit);
  assert.equal(b.store.S.templates[0].items.length, 2);
  assert.equal(b.store.S.asides.length, 0);
});

const { store, actions, coaching, hevyScreen, busy, legs } = L;
await store.open();
beforeEach(() =>
  store.update(s => {
    Object.assign(s, { live: null, mine: [], templates: [], edit: null });
    s.settings.easier = null;
    s.settings.running.on = false;
  }),
);
const says = (code, status = 409) => ({ ok: false, status, json: async () => ({ error: { code, message: '' } }) });
const answer = v => ({ ok: true, status: 200, json: async () => structuredClone(v) });

test('a template saved for a client counts as saved when only the answer was lost', async () => {
  const kept = { id: 'c1', name: 'Legs', items: plans };
  const save = there => {
    store.update(s => {
      s.edit = { name: 'Legs', regions: [], items: plans, goal: { kind: 'client', person: 'eva', id: 'c1', base: 3 } };
    });
    globalThis.fetch = async (_, o) =>
      o.method === 'PUT'
        ? says('conflict')
        : answer({ templates: [{ kind: 'template', id: 'c1', rev: 4, body: there }], gym: null });
    return coaching.saveForClient(store.S.edit);
  };
  assert.equal(await save(kept), true);
  assert.equal(store.S.edit, null);
  assert.equal(await save({ ...kept, items: [{ ex: 'dip', sets: 3 }] }), false, 'the client really changed it');
  assert.ok(store.S.edit, 'the plan is still there');
});
test('a workout Hevy refuses does not stop the others, and a newer version is not written over', async () => {
  const list = ['w1', 'w2', 'w3'].map((id, k) => workout(id, { start: 1000 + k * 1e7, end: 2000 + k * 1e7 }));
  store.update(s => {
    s.mine = list;
  });
  let k = 0;
  globalThis.fetch = async (_, o) => {
    if (o.method !== 'POST') return answer({ workouts: [], page_count: 1 });
    k++;
    if (k === 1) return says('hevy_refused', 422);
    if (k === 2)
      store.update(s => {
        s.mine = s.mine.map(w => (w.id === 'w2' ? { ...w, name: 'Newer' } : w));
      });
    return answer({ id: `h${k}` });
  };
  const left = await hevyScreen.sendAll(
    list,
    ex => `T-${ex}`,
    () => {},
  );
  assert.deepEqual(
    left.map(w => w.id),
    ['w1'],
  );
  assert.deepEqual(
    store.S.mine.map(w => [w.name, w.hevy?.id]),
    [
      ['Legs', undefined],
      ['Newer', 'h2'],
      ['Legs', 'h3'],
    ],
  );
});
test('an easier week with half the leg sets because of a run does not ask to change the template', () => {
  const items = Object.entries({ 'back-squat': 5, 'leg-press': 3, 'bench-press': 4, 'romanian-deadlift': 5 }).map(
    ([ex, sets]) => ({
      ex,
      sets,
    }),
  );
  const o = { id: 't', name: 'Legs', items };
  const train = list => {
    actions.start({ ...actions.fromTemplate(o), items: list }, false, true);
    store.update(s => {
      for (const i of s.live.workout.items) for (const q of i.sets) Object.assign(q, { kg: 50, done: Date.now() });
    });
    const id = actions.finish();
    return store.S.mine.find(w => w.id === id);
  };
  store.update(s => {
    s.templates = [o];
    s.settings.easier = { from: Date.now() - 1e6, until: Date.now() + 1e8 };
    s.settings.running.on = true;
  });
  const eased = busy.eased(items);
  assert.equal(busy.changed(train(legs.halfLegs(eased)), o), false);
  assert.equal(busy.changed(train(legs.withoutLegs(eased)), o), false);
  assert.equal(busy.changed(train(eased.slice(1)), o), true, 'an exercise left out by hand is a change');
});
test("undo of today's pull-up part puts the exercise back to its place", () => {
  const plan = (...ids) => ({ name: 'Pull', regions: [], items: ids.map(ex => ({ ex, sets: 3 })) });
  const now = () => store.S.live.workout.items.map(i => i.ex);
  const part = [{ ex: 'pull-up', kind: 'negatives', sets: 3, n: [3, 3] }];
  const ids = ['bench-press', 'lat-pulldown', 'back-squat', 'chin-up'];
  actions.start(plan(...ids), false, true);
  actions.addPart('workout', part, [1, 3]);
  assert.deepEqual(now(), ['bench-press', 'pull-up', 'back-squat']);
  store.toast.undo();
  assert.deepEqual(now(), ids);
});
