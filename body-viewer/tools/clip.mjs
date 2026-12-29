// Finds things that go into each other, float or move although they should stand: node tools/clip.mjs [id,id] [--all: also what is allowed] [--every: every moment instead of 24 of a repetition; about 15 minutes for all, so do it for what you changed]
// Body against equipment, body part against body part, equipment against equipment and against the floor; every exercise, version, negative and help, both bodies, whole repetition.
// The check itself is src/clip.js. Limits and the contacts that are meant, each with its reason, are in data/contact.json. Part of `npm test`.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';
import { execFile } from 'node:child_process';
import { readModel } from '../src/model.js';
import { pick } from '../src/exercises.js';
import { frames, plan } from '../src/timing.js';
import * as clip from '../src/clip.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  json = f => JSON.parse(readFileSync(join(root, f), 'utf8')),
  D = json('data/exercises.json'),
  C = json('data/contact.json');
D.timing = json('data/timing.json');
const args = process.argv.slice(2),
  every = args.includes('--all'),
  close = args.includes('--every'),
  jumps = new Set(
    Object.entries(json('data/tempo.json').exercises)
      .filter(([, p]) => p.kind === 'jump')
      .map(([id]) => id),
  ), // jumps are too fast for 24 moments, a foot can pass a box edge in between
  only = args.find(a => !a.startsWith('--'))?.split(',');
const versions = e => [...(e.variants ? Object.keys(e.variants) : [undefined]), ...(e.negatives ? ['negatives'] : [])],
  list = D.exercises.flatMap(e => versions(e).map(v => [e.id, v]));

export const { measure } = clip,
  allowed = (what, id, v) => clip.allowed(C, what, id, v);
/** One body, 'male' or 'female', ready to be measured. */
export const load = body => {
  const b = readFileSync(join(root, `assets/body-${body}.bin`));
  return clip.load(readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
};
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!only) {
    // one process per core
    const ids = D.exercises.map(e => e.id),
      cores = Math.max(1, Math.min(8, availableParallelism())),
      parts = Array.from({ length: cores }, (_, c) => ids.filter((_, i) => i % cores === c)).filter(p => p.length);
    const done = await Promise.all(
      parts.map(
        p =>
          new Promise(r =>
            execFile(
              process.execPath,
              [fileURLToPath(import.meta.url), p.join(','), ...(every ? ['--all'] : []), ...(close ? ['--every'] : [])],
              { encoding: 'utf8', maxBuffer: 1e8 },
              (e, out, err) => r({ out, err, code: e ? e.code : 0 }),
            ).stdout.on('data', x => process.stderr.write(x)),
          ),
      ),
    ); // what is found shows at once, all of it comes again at the end
    let seen = 0,
      bad = 0;
    for (const { out, err, code } of done) {
      const lines = out.split('\n').filter(Boolean);
      for (const l of lines)
        if (/^(FAIL|meant)/.test(l)) {
          console.log(l);
          bad += l.startsWith('FAIL');
        }
      const m = out.match(/(\d+) looked at/);
      if (m) seen += +m[1];
      else {
        bad++;
        console.log('FAIL the check stopped: ' + err.slice(0, 400));
      }
    }
    if (seen !== 2 * list.length) {
      bad++;
      console.log(`FAIL ${seen} of ${2 * list.length} movements were looked at`);
    }
    console.log(bad ? `${bad} places where things go into each other, float or move` : `clipping: none in ${seen} movements`);
    process.exit(bad ? 1 : 0);
  }
  let bad = 0,
    looked = 0;
  for (const body of ['male', 'female']) {
    const B = load(body);
    for (const [id, v] of list.filter(([k]) => only.includes(k))) {
      looked++;
      const ex = pick(D, id, v),
        hz = plan(ex).hz,
        F = frames(ex);
      for (const [what, { d, n, p }] of Object.entries(measure(B, ex, close || jumps.has(id) ? Infinity : 24)).sort(
        (a, c) => c[1].d - a[1].d,
      )) {
        const [max, r] = allowed(what, id, v),
          over = d * 1000 > max;
        if (over) bad++;
        if (over || every)
          console.log(
            `${over ? 'FAIL' : 'meant'} ${body} ${id}${v ? ' ' + v : ''}: ${what} ${(d * 1000).toFixed(0)} mm at ${(n / hz).toFixed(2)} s (share ${(n / F).toFixed(2)}), allowed ${max}${process.env.WHERE ? ' #' + p.map(v => v.toFixed(2)) : ''}${r ? ': ' + r.why : ''}`,
          );
      }
    }
  }
  console.log(`${looked} looked at, ${bad} bad`);
  process.exit(bad ? 1 : 0);
}
