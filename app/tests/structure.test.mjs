// Which file may use which: no circles, and the plugins of the phone and its storage only where they belong.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../src/', import.meta.url));
const files = readdirSync(root, { recursive: true })
  .map(f => f.replaceAll('\\', '/'))
  .filter(f => /\.tsx?$/.test(f) && !f.endsWith('.d.ts'));
const code = Object.fromEntries(files.map(f => [f, readFileSync(join(root, f), 'utf8')]));
const pulls = f => [...code[f].matchAll(/^import (type )?[^;]*? from '(\.[^']+)'/gm)].map(m => ({ type: !!m[1], from: m[2] }));
const target = (f, to) => new URL(to, `file:///${f}`).pathname.slice(1);
test('no file needs itself through others', () => {
  const next = f =>
    pulls(f)
      .filter(p => !p.type)
      .flatMap(p => [`${target(f, p.from)}.ts`, `${target(f, p.from)}.tsx`])
      .filter(o => code[o]);
  const done = new Set();
  const walk = (f, way) => {
    assert.ok(!way.includes(f), [...way.slice(way.indexOf(f)), f].join(' > '));
    if (done.has(f)) return;
    for (const o of next(f)) walk(o, [...way, f]);
    done.add(f);
  };
  for (const f of files) walk(f, []);
});
test('only src/data talks to the plugins of the phone, and storage beside the records is used in a few known places', () => {
  const bare = f => code[f].replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  const using = r => files.filter(f => r.test(bare(f))).sort();
  assert.ok(using(/@capacitor\/|registerPlugin/).every(f => f.startsWith('data/')));
  assert.deepEqual(using(/\b(localStorage|sessionStorage|indexedDB)\b/), [
    'data/phone.ts',
    'exercises/moves.ts',
    'hurts/today.ts',
    'shared/store.ts',
    'sync/mail.ts',
  ]);
});
