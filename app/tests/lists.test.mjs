// Lists that have to be complete. A place left out breaks nothing that anybody sees at once, so each one is asked for here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { L } from './app.mjs';

const json = f => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));

test('every exercise has a class for its rest and warm-up', () => {
  const { exercises } = json('../src/workout/training-defaults.json').rest;
  const without = L.EXERCISES.filter(e => !(e.id in exercises) && !(e.motion?.[0] in exercises)).map(e => e.id);
  assert.deepEqual(
    without,
    [],
    'counted as large. Add them to rest.exercises in src/workout/training-defaults.json: large, small or light',
  );
});
test('every muscle of the 3D body has a place in the list of muscles', () => {
  const { groups } = json('../../body-viewer/data/muscles.json');
  const known = L.REGIONS.flatMap(r => r.muscles);
  const without = Object.keys(groups).filter(m => !known.includes(m));
  assert.deepEqual(without, ['neck'], 'add it to REGIONS in src/exercises/exercises.ts. The neck is left out on purpose');
});
