// Every source the app names can be opened: the credits, the muscle values and the starting numbers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { text } from '../tools/compared.mjs';
import { L } from './app.mjs';

const read = f => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const LINK = /^https:\/\/[\w.-]+\.[a-z]+(\/\S*)?$/;

test('every credit links to the thing itself and to its licence', () => {
  assert.equal(L.CREDITS.length, 6);
  for (const c of L.CREDITS) {
    assert.ok(c.sources.length > 0, c.what);
    for (const [name, url] of c.sources) {
      assert.match(url, LINK, name);
      assert.notEqual(url, c.licence, name);
    }
    assert.match(c.licence, LINK, c.what);
    // An address inside the text cannot be tapped.
    assert.doesNotMatch(c.text, /https?:/, c.what);
  }
  const all = L.CREDITS.flatMap(c => c.sources.map(([, url]) => url));
  // This folder is what the notice of the 3D body names, and it does not open.
  assert.ok(!all.includes('https://dbarchive.biosciencedbc.jp/en/bodyparts3d/'));
});
test('every study behind a number has an address', () => {
  for (const f of ['../../body-viewer/data/muscle-sources.json', '../src/workout/training-defaults.json'])
    for (const [id, s] of Object.entries(read(f).sources)) {
      assert.match(s.url ?? '', LINK, id);
      assert.ok(s.text, id);
    }
});
test('every source an exercise names is in the list, so that it shows with its link', () => {
  for (const e of L.EXERCISES)
    for (const [m, o] of Object.entries(L.originsOf(e.id)))
      for (const id of o.from ?? []) assert.ok(L.sourceOf(id)?.url, `${e.id} ${m}: ${id}`);
});
test('what a movement was compared with is up to date and opens', () => {
  const now = readFileSync(new URL('../src/exercises/compared.json', import.meta.url), 'utf8');
  assert.ok(now === text(), 'node tools/compared.mjs after a new body-viewer');
  const without = [];
  for (const e of L.OFFERED) {
    const all = L.comparedWith(e);
    if (!all.length) without.push(e.id);
    for (const s of all) {
      assert.match(s.url, LINK, `${e.id}: ${s.text}`);
      assert.doesNotMatch(s.text, /research\/|\.md\b/, 'a file nobody else can open');
    }
    assert.equal(new Set(all.map(s => s.url)).size, all.length, e.id);
  }
  assert.deepEqual(without, []);
  const back = L.comparedWith(L.exercise('back-squat~depth:half')).map(s => s.url);
  assert.ok(back.length > 1 && back.length < 12);
  assert.match(L.comparedWith(L.exercise('lat-pulldown')).at(-1).url, /open-exercises-dataset\/#lat-pulldown$/);
});
