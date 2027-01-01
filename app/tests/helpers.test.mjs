// Small muscles that only help a group: they have a name and a line of their own in every language, and never count by themselves.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { L } from './app.mjs';

const { helpers, groups } = JSON.parse(readFileSync(new URL('../../body-viewer/data/muscles.json', import.meta.url), 'utf8'));
const { muscleName, helperLine, englishMuscle } = L.names;

test('the anconeus is not called triceps', () => {
  L.i18n.speak('en');
  assert.equal(muscleName('anconeus'), 'Anconeus');
  assert.equal(helperLine('anconeus'), 'Helps the triceps');
  assert.equal(helperLine('triceps'), '', 'a muscle that counts keeps its numbers');
  L.i18n.speak('cs');
  assert.equal(helperLine('anconeus'), 'Pomáhá tricepsu');
  assert.equal(englishMuscle('anconeus'), 'Anconeus');
  L.i18n.speak('en');
});
test('a helper belongs to a group and is none itself', () => {
  for (const [id, h] of Object.entries(helpers)) {
    assert.ok(groups[h.of], id);
    assert.ok(!groups[id], id);
  }
});
