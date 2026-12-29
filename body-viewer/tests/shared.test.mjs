// The clipping check, the body check and the pace also run in the workshop page, in a worker: neither they nor what they use may need Node or a page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './common.mjs';
const read = f => readFileSync(join(root, 'src', f), 'utf8'),
  gather = (f, seen = new Set()) => {
    if (!seen.has(f)) {
      seen.add(f);
      for (const m of read(f).matchAll(/from '(.+?)'/g)) {
        assert.match(m[1], /^\.\/[\w.]+$/, `src/${f} imports ${m[1]}`);
        gather(m[1].slice(2), seen);
      }
    }
    return seen;
  };
const ENTRY = { 'clip.js': ['load', 'measure', 'allowed'], 'form.js': ['form', 'LIM', 'limits'], 'pace.js': ['pacer'] };

test('the shared checks need no Node and no page', () => {
  for (const f of Object.keys(ENTRY))
    for (const g of gather(f)) {
      const code = read(g)
          .replace(/\/\*[^]*?\*\/|\/\/.*$/gm, '')
          .replace(/'[^'\n]*'/g, "''"),
        odd = code.match(/\b(process|require|document|window|navigator|console|localStorage)\b(?!\s*:)/);
      assert.ok(!odd, `${f} uses src/${g}, which uses ${odd?.[1]}`);
    }
});
test('the shared checks keep their names', async () => {
  for (const [f, names] of Object.entries(ENTRY)) {
    const m = await import(`../src/${f}`);
    for (const n of names) assert.ok(n in m, `src/${f} has no ${n}`);
  }
});
