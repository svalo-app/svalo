// npm test: all tests that need nothing installed, side by side. Ends with 1 if anything failed. A word behind it takes only those with that word in their name: npm test -- clip.mjs
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './common.mjs';
const list = readdirSync(join(root, 'tests'))
  .filter(f => f.endsWith('.test.mjs'))
  .map(f => [f, ['--test', '--test-reporter=spec', join(root, 'tests', f)]]);
list.push(['tools/check.mjs', [join(root, 'tools/check.mjs')]], ['tools/clip.mjs', [join(root, 'tools/clip.mjs')]]);
const mine = list.filter(([name]) => name.includes(process.argv[2] ?? ''));
if (!mine.length) throw new Error('no test has this name');
const began = Date.now();
const done = await Promise.all(
  mine.map(
    ([name, args]) =>
      new Promise(r => {
        const p = spawn(process.execPath, args),
          out = [];
        p.stdout.on('data', d => out.push(d));
        p.stderr.on('data', d => out.push(d));
        p.on('close', code => {
          code ??= 1; // killed by the machine, for example for lack of memory
          // At once, so that a run that is stopped shows what was still missing.
          console.log(`${code ? 'FAIL' : 'ok  '} ${name} (${Math.round((Date.now() - began) / 1000)} s)`);
          if (code)
            console.log(
              Buffer.concat(out)
                .toString()
                .split('\n')
                .filter(l => !/^ok /.test(l))
                .join('\n'),
            );
          r(code);
        });
      }),
  ),
);
process.exit(done.some(Boolean) ? 1 : 0);
