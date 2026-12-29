// Compares every movement with data/references.json and writes AUDIT.md: node tools/audit.mjs [--check] [id,id: only these, writes nothing]
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel } from '../src/model.js';
import { Skeleton, solve } from '../src/solver.js';
import { pick } from '../src/exercises.js';
import { frame, round } from '../src/timing.js';
import { measure, over, MEASURES } from '../src/measure.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  json = f => JSON.parse(readFileSync(join(root, f), 'utf8')),
  D = json('data/exercises.json'),
  REF = json('data/references.json'),
  B = ['male', 'female'];
D.timing = json('data/timing.json');
const sk = B.map(b => {
  const f = readFileSync(join(root, `assets/body-${b}.bin`));
  return new Skeleton(readModel(f.buffer.slice(f.byteOffset, f.byteOffset + f.length)));
});
const source = (key, id) => {
  const [name, url] = REF.sources[key],
    page = key === 'oed' && REF.pages[id];
  return page ? [`${name}, ${page[1]}`, `${url}#${page[0]}`] : [name, url];
};
const only = process.argv
  .slice(2)
  .find(a => !a.startsWith('--'))
  ?.split(',');
let bad = 0,
  rows = 0;
const f = x => (Math.abs(x) < 10 && x % 1 ? x.toFixed(1) : x.toFixed(0)).replace(/^-0(\.0)?$/, '0'),
  span = ([a, b]) => (f(a) === f(b) ? f(a) : `${f(a)} to ${f(b)}`),
  out = [];
const seen = new Map(),
  rep = (id, v) => {
    const k = id + ' ' + (v || '');
    if (!seen.has(k)) {
      const ex = pick(D, id, v);
      const { n, turn } = round(ex);
      seen.set(
        k,
        sk.map(b =>
          Object.assign(
            Array.from({ length: n }, (_, i) => {
              const { t, x } = frame(ex, i);
              return measure(b, ex, solve(b, ex, t, x));
            }),
            { turn },
          ),
        ),
      );
    }
    return seen.get(k);
  }; // each repetition is worked out once and used by all its rows
for (const e of D.exercises.filter(e => !only || only.includes(e.id))) {
  const list = REF.exercises[e.id];
  if (!list) {
    console.log('FAIL no reference for ' + e.id);
    bad++;
    continue;
  }
  out.push(
    `\n## ${e.name}`,
    '| What | When | Ours, male | Ours, female | Reference range | What the source says | Basis | Verdict |',
    '|---|---|---|---|---|---|---|---|',
  );
  for (const r of list) {
    for (const v of r.variant ? [r.variant] : e.variants ? Object.keys(e.variants) : [undefined]) {
      const got = rep(e.id, v).map(list => over(list, r)),
        ok = got.every(([a, b]) => a >= r.min - 0.5 * (r.max > 5) && b <= r.max + 0.5 * (r.max > 5)),
        [name, unit] = MEASURES[r.measure],
        src = r.source && source(r.source, e.id);
      rows++;
      if (!ok) {
        bad++;
        console.log(`FAIL ${e.id} ${v || ''} ${r.measure} ${r.at}: ${got.map(span).join(' / ')}, wanted ${r.min} to ${r.max}`);
      }
      out.push(
        `| ${name}${v ? ` (${pick(D, e.id, v).variantName})` : ''} | ${r.at} | ${span(got[0])} ${unit} | ${span(got[1])} ${unit} | ${r.min} to ${r.max} ${unit} | ${r.says}${src ? `. ${src[1] ? `[${src[0]}](${src[1]})` : src[0]}` : ''} | ${r.basis} | ${ok ? 'fits' : '**off**'} |`,
      );
    }
  }
}
if (!process.argv.includes('--check'))
  writeFileSync(
    join(root, 'AUDIT.md'),
    `# Movements compared with references
Written by \`node tools/audit.mjs\` from \`data/references.json\`. Do not edit by hand. ${rows - bad} of ${rows} rows fit.

The angles in this app are set by hand and worked out by the solver; none come from recordings. This table compares them with published technique.
- **Measured** rows: the source gives the numbers (mean ± one standard deviation), and that is the range.
- **Wording** rows: the source describes the technique in words, and the range is our reading of it.
- A row that fits means the movement agrees with that source on that point. It does not mean a coach has checked it.
${out.join('\n')}\n`,
  );
console.log(bad ? `${bad} of ${rows} audit rows off` : `audit: all ${rows} rows fit`);
process.exit(bad ? 1 : 0);
