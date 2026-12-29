// What people have saved keeps its meaning: no exercise, version, equipment or muscle may vanish or become something else. The list: tools/ids.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as table from '../src/workshop/file.js';
import { added, broken, kept, today } from '../tools/ids.mjs';
import { L } from './app.mjs';

const muscles = JSON.parse(readFileSync(new URL('../../body-viewer/data/muscles.json', import.meta.url), 'utf8')).groups;
const old = kept();
const now = today({ ...L, muscles }, table);

test('everything that was ever in the app is there, and means the same', () => {
  assert.deepEqual(broken(old, now), []);
});
test('what is new is written down: node tools/ids.mjs', () => {
  assert.equal(added(old, now).n, 0, 'node tools/ids.mjs adds it');
});
test('a change that would touch old workouts is noticed, an addition is not', () => {
  const said = f => {
    const other = structuredClone(now);
    f(other);
    return broken(old, other);
  };
  const [id] = Object.entries(old.exercises).find(([, l]) => l.some(g => g.startsWith('grip: ')));
  const grip = (o, f) => {
    const k = o.exercises[id].findIndex(g => g.startsWith('grip: '));
    o.exercises[id][k] = `grip: ${f(o.exercises[id][k].slice(6).split(' | ')).join(' | ')}`;
  };
  assert.match(said(o => delete o.exercises['back-squat'])[0], /back-squat is gone/);
  assert.match(said(o => (o.exercises['back-squat'][0] = 'pair'))[0], /old weights/);
  assert.match(said(o => grip(o, l => l.toReversed()))[0], /the usual one was/);
  assert.match(said(o => grip(o, l => l.slice(0, -1)))[0], /is gone/);
  assert.match(said(o => o.parts.shift())[0], /parts: /);
  assert.deepEqual(
    said(o => {
      grip(o, l => [...l, 'new one']);
      o.exercises['new-exercise'] = ['body'];
      o.parts.push('new-part');
    }),
    [],
  );
});
