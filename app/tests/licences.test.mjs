// Everybody whose work is inside the app is named with the words of their licence.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { licences } from '../tools/licences.mjs';
import { scratch } from './scratch.mjs';

const all = licences();
const of = name => all.find(([names]) => names.some(n => n.startsWith(name)))?.[1] ?? '';
test('every library inside the app has its licence with it', () => {
  const { packages } = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  for (const [path, p] of Object.entries(packages))
    if (path && !p.dev && !p.optional) assert.ok(of(`${path.split('node_modules/').at(-1)} ${p.version}`), path);
  assert.match(of('maplibre-gl'), /Redistributions in binary form/);
  assert.match(of('preact'), /Jason Miller/);
  assert.match(of('@fontsource/barlow'), /SIL OPEN FONT LICENSE/i);
  assert.match(of('Hypertrophica'), /Pavel Mazánek/);
  assert.match(of('AndroidX'), /Apache License/);
  for (const [names, words] of all) assert.ok(words.length > 30, names[0]);
});
test('a library without one stops the build', () => {
  const at = scratch('licences');
  mkdirSync(join(at, 'node_modules/new'), { recursive: true });
  const lock = p => writeFileSync(join(at, 'package-lock.json'), JSON.stringify({ packages: { '': {}, 'node_modules/new': p } }));
  lock({ version: '1.0.0', license: 'MIT' });
  assert.throws(() => licences(at), /No licence found for new/);
  lock({ version: '1.0.0', license: 'MIT', dev: true });
  licences(at);
});
