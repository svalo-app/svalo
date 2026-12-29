// Large lists that the app reads only when somebody needs them (tools/when-asked.mjs).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { moduleFor } from '../tools/when-asked.mjs';

const at = path => new URL(path, import.meta.url);
const read = path => JSON.parse(readFileSync(at(path), 'utf8'));
const load = async (code, name) =>
  (await import(`data:text/javascript;charset=utf-8,${encodeURIComponent(code)}#${name}`)).default;
const FILES = ['exercises', 'timing', 'frames', 'muscle-sources']
  .map(f => `../../body-viewer/data/${f}.json`)
  .concat('../src/exercises/howto.json', '../src/exercises/steps/cs.json');

for (const file of FILES)
  test(`${file.split('/').at(-1)} is read when asked for, not at the start, and says the same`, async () => {
    const real = JSON.parse;
    let reads = 0;
    JSON.parse = (...a) => {
      reads++;
      return real(...a);
    };
    try {
      const code = moduleFor(read(file));
      reads = 0;
      const data = await load(code, file);
      assert.equal(reads, 0, 'nothing is read while the app starts');
      const key = Object.keys(data).at(-1);
      assert.equal(data[key], data[key]);
      assert.ok(Object.hasOwn(data, key));
      assert.equal(Object.hasOwn(data, 'constructor'), false);
      assert.deepEqual(data, read(file));
    } finally {
      JSON.parse = real;
    }
  });

test('a small list is left as it is', () => assert.equal(moduleFor({ a: 1 }), undefined));
