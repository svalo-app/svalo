// What happens to a workout or a template while it is open for editing: deleted, renamed, or changed from its own screen.
// Two reports of 28 December 2026: a workout deleted while it was edited came back, and none could be renamed.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { another, done, item, smallStorage } from './app.mjs';

let n = 0;
/** A phone, or the same one after a restart when it gets its old disk back. */
async function phone(disk = { storage: smallStorage(), idb: new IDBFactory() }, account = false) {
  globalThis.localStorage = disk.storage;
  globalThis.indexedDB = disk.idb;
  const app = await another(`editing${n++}`);
  await app.store.open();
  if (account && !app.store.book.get('account', 'me'))
    app.store.book.put('account', 'me', { me: { id: 'me', name: 'M' }, cursor: null, notices: 0, proposals: 0 });
  app.account.openAccount();
  await app.store.settle();
  return { ...app, disk };
}
/** The rules of docs/api.md for /sync. */
function server() {
  const recs = new Map();
  let rev = 0;
  return Object.assign(
    async (_, o) => {
      const { changes, cursor } = JSON.parse(o.body);
      const own = new Set();
      const results = changes.map(c => {
        const now = recs.get(`${c.kind}/${c.id}`);
        if (now && now.rev !== c.base) return { ok: false, code: 'conflict', current: now };
        recs.set(`${c.kind}/${c.id}`, { kind: c.kind, id: c.id, rev: ++rev, body: c.body, by: 'me', at: rev });
        own.add(rev);
        return { ok: true, rev };
      });
      const records = [...recs.values()].filter(r => r.rev > Number(cursor ?? 0) && !own.has(r.rev));
      const more = { gyms: [], more: false, resend: false, notices: 0, proposals: 0 };
      const all = structuredClone({ v: 1, results, records, cursor: String(rev), ...more });
      return { ok: true, status: 200, json: async () => all };
    },
    { recs },
  );
}
const W = { id: 'w', name: 'Legs', start: 1000, end: 2000, template: 't', items: [item('back-squat', done(80, 8), done(80, 7))] };
const T = { id: 't', name: 'Legs', made: 1, items: [{ ex: 'back-squat', sets: 2 }] };
const fill = app =>
  app.store.update(s => {
    s.mine = [structuredClone(W)];
    s.templates = [structuredClone(T)];
  });
const mine = app => app.store.S.mine.map(w => w.id);

test('a workout deleted while it is being edited is gone, also after a restart and on the other phone', async () => {
  const f = (globalThis.fetch = server());
  const a = await phone(undefined, true);
  const b = await phone(undefined, true);
  fill(a);
  await a.engine.sync();
  await b.engine.sync();
  assert.deepEqual(mine(b), ['w'], 'control: the other phone has it');
  a.actions.correct(a.store.S.mine[0]);
  a.actions.deleteWorkout('w');
  assert.equal(a.store.S.live, null, 'nothing is being edited any more');
  await a.engine.sync();
  await b.engine.sync();
  assert.deepEqual([mine(a), mine(b)], [[], []]);
  assert.equal(f.recs.get('workout/w').body, null);
  await a.store.settle();
  const again = await phone(a.disk);
  assert.deepEqual([mine(again), again.store.S.live, again.store.S.trash.map(o => o.workout.id)], [[], null, ['w']]);
});
test('undo brings it back with the open edit', async () => {
  const a = await phone();
  fill(a);
  a.actions.correct(a.store.S.mine[0]);
  a.store.update(s => {
    s.live.workout.items[0].sets[0].kg = 90;
  });
  a.actions.deleteWorkout('w');
  a.store.toast.undo();
  assert.deepEqual([mine(a), a.store.S.trash.length], [['w'], 0]);
  assert.equal(a.actions.finish(), 'w');
  assert.equal(a.store.S.mine[0].items[0].sets[0].kg, 90);
  assert.equal(a.store.S.asides.length, 0);
});
test('deleting another workout leaves the open one alone', async () => {
  const a = await phone();
  fill(a);
  a.store.update(s => {
    s.mine = [...s.mine, { ...structuredClone(W), id: 'x' }];
  });
  a.actions.correct(a.store.S.mine[0]);
  a.actions.deleteWorkout('x');
  assert.equal(a.store.S.live.was.id, 'w');
  a.actions.discard();
  a.actions.startEmpty();
  const { id } = a.store.S.live.workout;
  a.actions.deleteWorkout('w');
  assert.equal(a.store.S.live.workout.id, id, 'a running one goes on');
});
test('an edit that is worth more than a deletion elsewhere leaves nothing in the trash', async () => {
  const a = await phone();
  fill(a);
  a.actions.correct(a.store.S.mine[0]);
  a.store.update(s => {
    s.trash = [{ at: 5, workout: s.mine[0] }];
    s.mine = [];
  });
  a.actions.finish();
  assert.deepEqual([mine(a), a.store.S.trash.length], [['w'], 0]);
});
test('a running workout that is thrown away stays away', async () => {
  const a = await phone();
  fill(a);
  a.actions.start(a.actions.fromTemplate(a.store.S.templates[0]));
  a.actions.discard();
  await a.store.settle();
  const again = await phone(a.disk);
  assert.deepEqual([again.store.S.live, mine(again)], [null, ['w']]);
});
test('a template deleted while it is being edited is gone', async () => {
  const a = await phone();
  fill(a);
  const edit = id => ({ name: 'Legs', regions: [], items: [], goal: { kind: 'template', id } });
  a.store.update(s => {
    s.edit = edit('t');
  });
  a.actions.deleteTemplate('t');
  assert.deepEqual([a.store.S.edit, a.store.S.templates], [null, []]);
  a.store.update(s => {
    s.templates = [structuredClone(T)];
    s.edit = edit('other');
  });
  a.actions.deleteTemplate('t');
  assert.equal(a.store.S.edit.goal.id, 'other', 'another one stays open');
});

// ---- the name

test('an open workout gets another name and keeps its template, which keeps its own', async () => {
  const a = await phone();
  fill(a);
  a.actions.start(a.actions.fromTemplate(a.store.S.templates[0]));
  a.actions.renameWorkout('  Heavy \n  legs ');
  a.store.update(s => {
    s.live.workout.items[0].sets[0] = done(80, 8);
  });
  const id = a.actions.finish();
  const w = a.store.S.mine.find(o => o.id === id);
  assert.deepEqual([w.name, w.template, a.store.S.templates[0].name], ['Heavy legs', 't', 'Legs']);
});
test('one in the history gets another name, an empty one changes nothing, and the other phone hears of it', async () => {
  globalThis.fetch = server();
  const a = await phone(undefined, true);
  const b = await phone(undefined, true);
  fill(a);
  await a.engine.sync();
  a.actions.renameWorkout('x'.repeat(99), 'w');
  assert.equal(a.store.S.mine[0].name.length, 60, 'no longer than a coach gets to see');
  a.actions.renameWorkout('Morning', 'w');
  a.actions.renameWorkout('   ', 'w');
  await a.engine.sync();
  await b.engine.sync();
  assert.deepEqual(b.store.S.mine, [{ ...W, name: 'Morning' }]);
  assert.equal(b.store.S.templates[0].name, 'Legs');
});
test('renamed or made a template from the history while it is being edited, nobody is asked which one stays', async () => {
  const a = await phone();
  fill(a);
  a.actions.correct(a.store.S.mine[0]);
  a.actions.renameWorkout('Morning', 'w');
  assert.equal(a.store.S.live.workout.name, 'Morning');
  a.actions.templateFrom(a.store.S.mine[0], 'Second');
  a.store.update(s => {
    s.live.workout.items[0].sets[0].kg = 90;
  });
  a.actions.finish();
  const [w] = a.store.S.mine;
  assert.deepEqual([w.name, w.items[0].sets[0].kg, a.store.S.asides.length], ['Morning', 90, 0]);
  assert.equal(a.store.S.templates.find(o => o.id === w.template).name, 'Second');
});
test('only the workout that was meant gets the name, without spaces around it', async () => {
  const a = await phone();
  fill(a);
  a.store.update(s => {
    s.mine = [...s.mine, { ...structuredClone(W), id: 'x' }];
  });
  a.actions.renameWorkout(` ${'x'.repeat(59)} yy`, 'w');
  assert.deepEqual(
    a.store.S.mine.map(w => w.name),
    ['x'.repeat(59), 'Legs'],
  );
});
test('whoever trains on this phone as well gets the new name, unless theirs has one of its own', async () => {
  const a = await phone();
  const two = [
    { id: 'p', name: 'Petr' },
    { id: 'j', name: 'Jana' },
  ];
  a.actions.startWith({ name: 'Push', regions: [], items: [{ ex: 'bench-press', sets: 1 }] }, two);
  const of = id => a.turns.placeOf(a.store.S.live, id).workout;
  a.store.update(() => {
    of('j').name = 'Her own';
  });
  a.actions.renameWorkout('Chest');
  assert.deepEqual(
    ['me', 'p', 'j'].map(id => of(id).name),
    ['Chest', 'Chest', 'Her own'],
  );
});
