// The command that begins a new exercise: tools/new-exercise.mjs. Everything here stays in memory.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { begin, behind } from '../tools/new-exercise.mjs';
import { L } from './app.mjs';

const read = f => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').replaceAll('\r', '');
const file = f => read(f.startsWith('app/') ? f : `body-viewer/data/${f}`);

test('every file gets one entry more, and nothing else in it changes', () => {
  const { out, missing } = begin(read, 'offset-front-squat', "Somebody's front squat", 'dumbbell-front-squat');
  assert.deepEqual(missing, []);
  assert.equal(Object.keys(out).length, 6);
  for (const [f, text] of Object.entries(out)) {
    const was = read(f);
    assert.ok(text.includes('offset-front-squat'), f);
    if (!f.endsWith('.json')) continue;
    const added = JSON.stringify(JSON.parse(text)).length - JSON.stringify(JSON.parse(was)).length;
    assert.ok(added > 0, f);
    // Without the added part the text is the old one.
    let a = 0;
    while (was[a] === text[a]) a++;
    let z = 0;
    while (was.at(-1 - z) === text.at(-1 - z) && z < was.length - a) z++;
    assert.equal(a + z, was.length, f);
  }
  const moves = JSON.parse(out['body-viewer/data/exercises.json']).exercises;
  const [old, now] = ['dumbbell-front-squat', 'offset-front-squat'].map(id => moves.find(e => e.id === id));
  assert.deepEqual({ ...now, id: old.id, name: old.name, same: old.same }, old);
  assert.equal(now.same, undefined, 'a public list was not asked yet');
  assert.match(
    out['app/src/exercises/more.ts'],
    /\['offset-front-squat', "Somebody's front squat", 'pair', \[\['dumbbells'\]\]\],/,
  );
});
test('muscle values that were measured elsewhere say that they are carried over', () => {
  const { out } = begin(read, 'new-squat', 'New squat', 'back-squat');
  const { muscles } = JSON.parse(out['body-viewer/data/muscle-sources.json']).exercises['new-squat'];
  const from = JSON.parse(file('muscle-sources.json')).exercises['back-squat'].muscles;
  assert.deepEqual([muscles.quads.kind, muscles.quads.of, muscles.quads.like], ['similar', 'growth', 'back-squat']);
  for (const [m, v] of Object.entries(muscles)) {
    assert.equal(v.value, from[m].value);
    assert.ok(['similar', 'estimate'].includes(v.kind));
  }
  const joints = JSON.parse(out['app/src/hurts/joints.json']);
  assert.deepEqual(joints['new-squat half'], joints['back-squat half']);
});
test('what cannot be right stops before anything is written', () => {
  assert.throws(() => begin(read, 'back-squat', 'Back squat', 'front-squat'), /there already/);
  assert.throws(() => begin(read, 'Back Squat', 'Back squat', 'front-squat'), /small letters/);
  assert.throws(() => begin(read, 'new-squat', 'New squat', 'fornt-squat'), /Perhaps: .*squat/);
  assert.equal(behind('{\n "a": 1\n}', 'b', 'c'), null);
});
test('most exercises can be the model in all files', () => {
  const by = {};
  const seen = new Map();
  const cached = f => seen.get(f) ?? seen.set(f, read(f)).get(f);
  for (const e of L.EXERCISES.filter((_, k) => k % 25 === 0))
    try {
      for (const f of begin(cached, 'new-one', 'New one', e.id).missing) by[f] = [...(by[f] ?? []), e.id];
    } catch (x) {
      assert.match(x.message, /There is no/);
    }
  assert.deepEqual(
    Object.keys(by).filter(f => f !== 'app/src/exercises/more.ts'),
    [],
  );
});
