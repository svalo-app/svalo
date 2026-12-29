// What an AI may need to write a workout for this app, for the pages of svalo.app: node tools/for-ai.mjs <folder>
//   check.mjs      reads a workout as the app does and says what it understood. Runs in Node, asks no server.
//   exercises.txt  every exercise with its versions
// Make both anew with each version of the app: they are made from its own code and data.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const HEAD = `// Reads a workout the way the Svalo app does and says what it understood. It only prints; it opens no file and no connection.
//   node check.mjs 'https://my.svalo.app/t#Push;Bench_press_3x8_60kg'      a link, or the workout in words
//   node check.mjs < workout.txt
// It ends with 0 when the app takes all of it, with 1 when it would ask or leave something out. Licence: AGPL-3.0-only.
`;
const root = fileURLToPath(new URL('..', import.meta.url));
const src = f => JSON.stringify(join(root, 'src', f).replaceAll('\\', '/'));
/** Long texts that no answer of the checker needs. */
const without = {
  name: 'without',
  setup: b =>
    b.onLoad({ filter: /(steps[\\/]\w+|i18n[\\/](things[\\/])?(cs|sk)|muscle-uses)\.json$/ }, () => ({
      contents: '{}',
      loader: 'json',
    })),
};
export async function bundled(contents) {
  const r = await build({
    stdin: { contents, resolveDir: root },
    bundle: true,
    minify: true,
    write: false,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    define: { __SHELL__: 'false', __WORKSHOP__: 'false' },
    plugins: [without],
    logLevel: 'error',
  });
  return r.outputFiles[0].text;
}
export const checker = async () =>
  HEAD +
  (await bundled(`import { checked } from ${src('library/checker.ts')};
import { readFileSync } from 'node:fs';
const { good, lines } = checked(process.argv.slice(2).join(' ') || readFileSync(0, 'utf8'));
console.log(lines.join('\\n'));
process.exitCode = good ? 0 : 1;`));

export function exercisesText({ offered, choices }) {
  const rows = offered().map(e => {
    const versions = choices(e).flatMap(c => c.values.slice(1).map(v => `${c.id}:${v}`));
    const note = [e.timed && 'seconds', e.sides && 'each side'].filter(Boolean).join(', ');
    return `${e.id}${note ? ` (${note})` : ''}${versions.length ? ` | ${versions.join(', ')}` : ''}`;
  });
  return `# Exercises Svalo knows: name | versions. Write a version behind the name with ~, several one after the other: pull-up~grip:wide
# (seconds): 3x30s instead of reps. (each side): reps are for one side.

${rows.sort().join('\n')}
`;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) throw new Error('node tools/for-ai.mjs <folder>');
  const { L } = await import('../tests/app.mjs');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'check.mjs'), await checker());
  writeFileSync(join(out, 'exercises.txt'), exercisesText(L));
}
