// npm test: all tests that need nothing installed, side by side. Ends with 1 if anything failed.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './common.mjs';
const list = readdirSync(join(root, 'tests'))
  .filter(f => f.endsWith('.test.mjs'))
  .map(f => [f, ['--test', '--test-reporter=spec', join(root, 'tests', f)]]);
list.push(['tools/check.mjs', [join(root, 'tools/check.mjs')]], ['tools/clip.mjs', [join(root, 'tools/clip.mjs')]]);
const done = await Promise.all(
  list.map(
    ([name, args]) =>
      new Promise(r => {
        const p = spawn(process.execPath, args),
          out = [];
        p.stdout.on('data', d => out.push(d));
        p.stderr.on('data', d => out.push(d));
        p.on('close', code => r({ name, code, text: Buffer.concat(out).toString() }));
      }),
  ),
);
for (const { name, code, text } of done) {
  console.log(`${code ? 'FAIL' : 'ok  '} ${name}`);
  if (code)
    console.log(
      text
        .split('\n')
        .filter(l => !/^ok /.test(l))
        .join('\n'),
    );
}
process.exit(done.some(d => d.code) ? 1 : 0);
