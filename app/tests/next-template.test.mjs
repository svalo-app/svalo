// Which template Home offers first.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

const DAY = 864e5;
const now = 1000 * DAY;
/** Names with how many days ago each was done, null for never. */
const order = list =>
  L.inTurn(list, ([, days]) => (days == null ? undefined : now - days * DAY), now)
    .map(([name]) => name)
    .join(' ');

test('the one done longest ago is next', () => {
  assert.equal(
    order([
      ['a', 2],
      ['b', 6],
      ['c', 4],
    ]),
    'b c a',
  );
});
test('a new one comes before the others, in the order they were made', () => {
  assert.equal(
    order([
      ['a', 2],
      ['b', null],
      ['c', null],
    ]),
    'b c a',
  );
});
test('one that was put aside for a month does not stay on top', () => {
  assert.equal(
    order([
      ['old', 40],
      ['a', 3],
      ['b', 5],
    ]),
    'b a old',
  );
  assert.equal(
    order([
      ['old', 40],
      ['older', 60],
    ]),
    'older old',
  );
});
