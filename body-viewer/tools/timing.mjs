// Works out how every repetition runs in time and writes data/timing.json: node tools/timing.mjs [id,id]. The work itself is src/pace.js. Rules and sources: data/tempo.json and README, "Timing".
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFile } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { readModel } from '../src/model.js';
import { Skeleton } from '../src/solver.js';
import { pick, all } from '../src/exercises.js';
import { pacer } from '../src/pace.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  json = f => JSON.parse(readFileSync(join(root, f), 'utf8'));
const D = json('data/exercises.json'),
  tempo = json('data/tempo.json'),
  b = readFileSync(join(root, 'assets/body-male.bin')),
  sk = new Skeleton(readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
export const { pace, load, footing, stands } = pacer(sk, tempo, process.argv.includes('--part') ? undefined : console.log);

// The whole library is shared out over the processor cores; a list of exercises is worked out here and put into the file.
const file = join(root, 'data/timing.json'),
  save = o =>
    writeFileSync(
      file,
      '{\n' +
        all(D)
          .map(([id, v]) => (v ? `${id} ${v}` : id))
          .filter(k => o[k])
          .sort()
          .map(k => `${JSON.stringify(k)}:${JSON.stringify(o[k])}`)
          .join(',\n') +
        '\n}\n',
    );
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const only = process.argv[2]?.split(','),
    part = process.argv.includes('--part'),
    out = {};
  if (!only) {
    const ids = D.exercises.map(e => e.id),
      cores = Math.max(1, Math.min(8, availableParallelism())),
      done = await Promise.all(
        Array.from(
          { length: cores },
          (_, c) =>
            new Promise((ok, no) =>
              execFile(
                process.execPath,
                [fileURLToPath(import.meta.url), ids.filter((_, i) => i % cores === c).join(','), '--part'],
                { encoding: 'utf8', maxBuffer: 1e8 },
                (e, text, err) => (e ? no(new Error(err)) : ok(JSON.parse(text))),
              ),
            ),
        ),
      );
    save(Object.assign(out, ...done));
    const T = Object.values(out).map(p => p.t.length / p.hz);
    console.log(
      Object.keys(out).length,
      'plans, a repetition takes',
      Math.min(...T).toFixed(1),
      'to',
      Math.max(...T).toFixed(1),
      's',
    );
  } else {
    for (const [id, v] of all(D)) {
      if (!only.includes(id)) continue;
      const ex = pick(D, id, v),
        name = v ? `${id} ${v}` : id,
        base = tempo.exercises[id],
        plan = base && { ...base, ...base.versions?.[v] };
      if (!plan) throw new Error('no plan in data/tempo.json for ' + id);
      out[name] = pace(ex, plan, name, v);
    }
    if (part) process.stdout.write(JSON.stringify(out));
    else save({ ...(existsSync(file) ? json('data/timing.json') : {}), ...out });
  }
}
