// A class that starts a rule belongs to one folder's styles. Two folders with the same name change each other's screens:
// the band test once took the pictures' name of "Svalo for iPhone" and broke that page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').replace(/\/\*.*?\*\//gs, '');
const files = [...read('styles.css').matchAll(/^@import "\.\/([^"]+)";$/gm)].map(m => m[1]).filter(f => f !== 'theme.css');
const SHARED = 'shared/parts.css';

const names = css =>
  new Set([...css.matchAll(/([^{}]+)\{/g)].flatMap(m => m[1].split(',')).flatMap(s => s.match(/^\s*\.([\w-]+)/)?.[1] ?? []));

test('two folders never style the same class, unless it is a shared one', () => {
  const shared = names(read(SHARED));
  const owner = new Map();
  const twice = [];
  for (const f of files.filter(f => f !== SHARED))
    for (const n of names(read(f))) {
      if (owner.has(n) && !shared.has(n)) twice.push(`${n}: ${owner.get(n)} and ${f}`);
      owner.set(n, f);
    }
  assert.ok(owner.size > 50, 'the styles were read');
  assert.deepEqual(twice, []);
});
