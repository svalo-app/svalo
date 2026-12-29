// Reads the exercises, equipment and versions out of the app's source, so the server checks plans by the same rules:
//   node server/tools/catalog.mjs [path to the app's src, default app/src]
// Writes catalog.json, which the server loads, and tests/catalog-cases.json, the app's own answers that a server test compares with.
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const server = fileURLToPath(new URL('..', import.meta.url));
const app = resolve(process.argv[2] ?? join(server, '../app/src'));
const { build } = createRequire(join(app, '../package.json'))('esbuild');

const temp = mkdtempSync(join(tmpdir(), 'svalo-catalog-'));
try {
  const file = join(temp, 'app.mjs');
  await build({
    stdin: {
      contents: `export { EXERCISES, REGIONS, exercise } from './exercises/exercises'; export { choices, NEEDS } from './exercises/versions'; export { valuesOf } from './exercises/origins'; export { EMPTY_STATED, inside, missing, PARTS, STARTS } from './gym/gym';`,
      resolveDir: app, loader: 'ts',
    },
    bundle: true, format: 'esm', platform: 'neutral', outfile: file, loader: { '.json': 'json' }, logLevel: 'error',
    // NEEDS is private in the app; this adds the export without touching its file
    plugins: [{ name: 'export-needs', setup: b => b.onLoad({ filter: /exercises[\\/]versions\.ts$/ }, a => ({ contents: readFileSync(a.path, 'utf8').replace(/^const NEEDS\b/m, 'export const NEEDS'), loader: 'ts' })) }],
  });
  const { EXERCISES: LIST, REGIONS, exercise, choices, NEEDS, valuesOf, STARTS, inside, missing, PARTS, EMPTY_STATED } = await import(pathToFileURL(file));
  const EXERCISES = [...LIST].sort((a, b) => (a.id < b.id ? -1 : 1));

  // versions with muscle values of their own; the first such choice in the id counts (exercises/origins.ts)
  const varied = e => Object.fromEntries(choices(e).flatMap(c => c.values.filter(Boolean).map(v => [`${c.id}:${v}`, valuesOf(`${e.id}~${c.id}:${v}`)]))
    .filter(([, m]) => m && JSON.stringify(m) !== JSON.stringify(e.muscles)));
  const some = (name, o) => (Object.keys(o).length ? { [name]: o } : {});

  const catalog = {
    v: 1,
    parts: PARTS.map(p => ({ id: p.id, name: p.name, group: p.group, ...(EMPTY_STATED[p.id] ? { empty: EMPTY_STATED[p.id] } : {}) })),
    regions: REGIONS,
    needs: NEEDS,
    exercises: EXERCISES.map(e => ({
      id: e.id, name: e.name, load: e.load, needs: e.needs, muscles: e.muscles,
      ...(e.timed ? { timed: true } : {}), ...(e.sides ? { sides: true } : {}), ...(e.lifts ? { lifts: true } : {}), ...(e.negatives ? { negatives: true } : {}), ...(e.retired ? { retired: true } : {}), ...(e.rare ? { rare: true } : {}), ...(e.light ? { light: true } : {}), ...some('varied', varied(e)),
      choices: choices(e).map(c => ({ group: c.id, values: c.values })), // the first value is the usual one, '' means nothing special
    })),
  };

  // an app newer than the body viewer beside it
  const bare = catalog.exercises.filter(e => !Object.keys(e.muscles).length).map(e => e.id);
  if (bare.length) throw new Error('no muscles, is body-viewer older than the app? ' + bare.join(', '));

  // every exercise, every single choice and every pair of choices of the longest list, in both kinds of gym
  const ids = EXERCISES.flatMap(e => {
    const one = choices(e).flatMap(c => c.values.filter(Boolean).map(v => [c.id, `${c.id}:${v}`]));
    return [e.id, ...one.map(o => `${e.id}~${o[1]}`), ...one.flatMap((a, i) => one.slice(i + 1).filter(b => b[0] !== a[0]).map(b => `${e.id}~${a[1]}~${b[1]}`))];
  });
  // what the app gives a big gym and one at home to begin with
  const gyms = ['big', 'home'].map(id => ({ id, answers: STARTS.find(s => s[0] === id)[1]() }));
  const cases = gyms.map(g => ({
    gym: { answers: g.answers },
    missing: Object.fromEntries(ids.map(id => [id, missing(exercise(id), inside(g))]).filter(([, m]) => m.length)),
    checked: ids.length,
  }));
  writeFileSync(join(server, 'catalog.json'), JSON.stringify(catalog, null, 1) + '\n');
  writeFileSync(join(server, 'tests/catalog-cases.json'), JSON.stringify({ ids, cases }) + '\n');
  console.log(`${EXERCISES.length} exercises, ${PARTS.length} parts, ${ids.length} versions checked in ${cases.length} gyms`);
} finally { rmSync(temp, { recursive: true, force: true }); }
