// Which screens stand beside each other on a wide screen, and that every list shown there may be seen in a report.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { L } from './app.mjs';

const stack = (...at) => at.map(a => ({ at: a }));
const beside = (...at) => L.besideTop(stack(...at));

test('a phone keeps one screen, a tablet held upright too', () => {
  assert.deepEqual([320, 599, 600, 839, 840, 1920].map(L.roomFor), [0, 0, 1, 1, 2, 2]);
});
test('what was opened from a list stands beside it', () => {
  assert.equal(beside('history', 'past'), 0);
  assert.equal(beside('library', 'exercise'), 0);
  assert.equal(beside('library', 'plan'), 0);
  assert.equal(beside('history', 'past', 'exercise'), 0, 'the list stays, whatever is opened in turn');
  assert.equal(beside('home', 'workout', 'exercise'), 1);
  assert.equal(beside('home', 'workout', 'pick', 'exercise'), 2);
  assert.equal(beside('library', 'plan', 'pick'), 1);
  assert.equal(beside('home', 'settings', 'look'), 1);
});
test('settings opened from You do not push You away', () => {
  assert.equal(beside('you', 'settings'), 0);
  assert.equal(beside('you', 'settings', 'look'), 0);
});
test('some need the whole width, and Home is no list', () => {
  for (const s of [
    ['home'],
    ['history'],
    ['home', 'workout'],
    ['history', 'workout'],
    ['body', 'figure'],
    ['library', 'summary'],
    ['home', 'gym'],
  ])
    assert.equal(beside(...s), -1, s.join());
});
test('every list may be in a report, as it is in the picture beside the open screen', () => {
  const trail = readFileSync(new URL('../src/feedback/trail.ts', import.meta.url), 'utf8');
  const open = trail.slice(trail.indexOf('const OPEN'), trail.indexOf('export const isOpen'));
  for (const at of L.LISTS) assert.ok(open.includes(`'${at}'`), at);
});
