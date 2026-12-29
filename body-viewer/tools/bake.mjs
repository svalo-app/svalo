// Writes the solved motion as plain data for an app without the solver: node tools/bake.mjs
// motion/<body>/<exercise>[.<variant>].json: one whole repetition, there and back, at even times (framesPerSecond); start again at the end. With `cut` the last frame does not lead into the first.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel } from '../src/model.js';
import { Skeleton, solve } from '../src/solver.js';
import { props } from '../src/props.js';
import { pick, all } from '../src/exercises.js';
import { frame, frames as count, plan } from '../src/timing.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  D = JSON.parse(readFileSync(join(root, 'data/exercises.json'), 'utf8')),
  f = x => +x.toFixed(5),
  v = a => a.map(f),
  EVERY = 2;
D.timing = JSON.parse(readFileSync(join(root, 'data/timing.json'), 'utf8'));
let n = 0,
  bytes = 0;
for (const body of ['male', 'female']) {
  const b = readFileSync(join(root, `assets/body-${body}.bin`)),
    m = readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)),
    sk = new Skeleton(m),
    dir = join(root, 'motion', body);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [id, k] of all(D)) {
    const ex = pick(D, id, k),
      frames = Array.from({ length: Math.ceil(count(ex) / EVERY) }, (_, i) => {
        const { t, x } = frame(ex, i * EVERY);
        return solve(sk, ex, t, x);
      });
    const rotations = {};
    sk.joints.forEach((j, i) => {
      let p = null;
      const q = frames.map(fr => {
          let r = fr.q[i];
          if (p && r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + r[3] * p[3] < 0) r = r.map(x => -x);
          p = r;
          return v(r);
        }),
        still = q.every(r => r.every((x, a) => Math.abs(x - q[0][a]) < 1e-5));
      if (still && Math.abs(q[0][3]) > 0.999999) return;
      rotations[j.name] = still ? [q[0]] : q;
    });
    const out = JSON.stringify({
      exercise: id,
      variant: k ?? null,
      body,
      skeleton: m.source,
      units:
        'metres; quaternions x, y, z, w, local to the parent joint; one entry where a joint does not move; joints left out stay at rest',
      frames: frames.length,
      framesPerSecond: plan(ex).hz / EVERY,
      cut: !!plan(ex).cut,
      phaseStarts: plan(ex).marks,
      load: ex.load,
      loadOther: ex.loadOther,
      side: ex.side ?? 'both',
      seconds: +ex.seconds.toFixed(2),
      rootTranslation: frames.map(fr => v(fr.root)),
      rotations,
      equipment: frames.map(fr =>
        props(sk, ex, fr).map(p =>
          p.kind === 'tube' ? { tube: [v(p.a), v(p.b)], r: p.r, m: p.m } : { box: v(p.c), size: v(p.s), q: v(p.q), m: p.m },
        ),
      ),
    });
    writeFileSync(join(dir, `${id}${k ? '.' + k : ''}.json`), out);
    n++;
    bytes += out.length;
  }
}
console.log(n, 'files,', (bytes / 1048576).toFixed(1), 'MB');
