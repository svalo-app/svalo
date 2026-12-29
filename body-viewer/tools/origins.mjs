// origins.mjs: copies the muscle values from data/muscle-sources.json into data/exercises.json and notes for every exercise how well its movement is backed.
// movementBasis: measured = at least one angle comes from a measurement, described = only from written instructions, own = our reading, no source. --check only reports.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  json = f => JSON.parse(readFileSync(join(root, f), 'utf8'));
const D = json('data/exercises.json'),
  R = json('data/references.json'),
  M = json('data/muscle-sources.json');
const one = v =>
  Array.isArray(v)
    ? `[${v.map(one).join(', ')}]`
    : v && typeof v === 'object'
      ? Object.keys(v).length
        ? `{ ${Object.entries(v)
            .map(([k, x]) => `${JSON.stringify(k)}: ${one(x)}`)
            .join(', ')} }`
        : '{}'
      : JSON.stringify(v);
const text = e =>
  '  {\n' +
  Object.entries(e)
    .map(([k, v]) =>
      k === 'variants'
        ? `   "variants": {\n${Object.entries(v)
            .map(([n, x]) => `    ${JSON.stringify(n)}: ${one(x)}`)
            .join(',\n')}\n   }`
        : `   ${JSON.stringify(k)}: ${one(v)}`,
    )
    .join(',\n') +
  '\n  }';
export const sourceOf = (id, variant) => {
  const at = k => M.exercises[k] || M.exercises[M.aliases[k]];
  return (variant && at(`${id}.${variant}`)) || at(id) || null;
};
const values = s => Object.fromEntries(Object.entries(s.muscles).map(([m, d]) => [m, d.value]));
const missing = [];
for (const e of D.exercises) {
  const rows = R.exercises[e.id] || [],
    base = sourceOf(e.id);
  if (base) e.load = values(base);
  let all = !!base;
  for (const [n, v] of Object.entries(e.variants || {})) {
    const s = M.exercises[`${e.id}.${n}`] || M.exercises[M.aliases[`${e.id}.${n}`]];
    if (s) v.load = values(s);
    else if (v.load) {
      all = false;
      missing.push(`${e.id}.${n}`);
    }
  }
  if (!base) missing.push(e.id);
  e.loadBasis = all ? 'sources' : 'estimate';
  e.movementBasis = rows.some(r => r.basis === 'measured')
    ? 'measured'
    : rows.some(r => r.source && r.source !== 'own')
      ? 'described'
      : 'own';
}
const file = join(root, 'data/exercises.json'),
  out = `{\n "about": ${JSON.stringify(D.about)},\n "exercises": [\n${D.exercises.map(text).join(',\n')}\n ]\n}\n`,
  same = out === readFileSync(file, 'utf8').replace(/\r/g, '');
const count = k => D.exercises.filter(e => e.movementBasis === k).length;
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(
    `${D.exercises.length} exercises. Movement: ${count('measured')} measured, ${count('described')} described, ${count('own')} our own reading (${D.exercises
      .filter(e => e.movementBasis === 'own')
      .map(e => e.id)
      .join(', ')}).`,
  );
  console.log(
    missing.length ? `No origin yet for the muscle values of: ${missing.join(', ')}` : 'Every muscle value has an origin.',
  );
  if (process.argv.includes('--check')) {
    if (!same) {
      console.log('data/exercises.json is out of date, run node tools/origins.mjs');
      process.exitCode = 1;
    }
  } else if (!same) writeFileSync(file, out);
}
