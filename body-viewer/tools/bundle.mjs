// Puts the page, code, data and both bodies into one file that opens with a double click: node tools/bundle.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  text = f => readFileSync(join(root, f), 'utf8');
const done = new Set(),
  out = []; // the modules share one scope, so names must be unique across files; imports are dropped
const names = new Map();
(function walk(f) {
  if (done.has(f)) return;
  done.add(f);
  const s = text('src/' + f);
  for (const m of s.matchAll(/from '\.\/([\w.]+)'/g)) walk(m[1]);
  out.push([f, s]);
})('app.js');
const mods = out.map(([f, s]) => {
  const ex = [...s.matchAll(/^export (?:const|function|class|async function) (\w+)/gm)].map(m => m[1]);
  names.set(f, ex);
  for (const [, n, from] of s.matchAll(/import \{([^}]+)\} from '\.\/([\w.]+)'/g))
    for (const x of n.split(',').map(x => x.trim()))
      if (x && !names.get(from).includes(x))
        throw new Error(
          `${f} takes ${x} from ${from}, which gives no such name. One export per line, not "export const a = 1, b = 2"`,
        );
  const body = s
    .replace(/import \{([^}]+)\} from '\.\/([\w.]+)';?/g, (m, n, from) => `const {${n}} = M['${from}'];`)
    .replace(/import \* as (\w+) from '\.\/([\w.]+)';?/g, (m, n, from) => `const ${n} = M['${from}'];`)
    .replace(/^export /gm, '');
  return `M['${f}'] = (() => {\n${body}\nreturn {${ex.join(', ')}};\n})();`;
});
const files = {};
for (const f of [
  'data/exercises.json',
  'data/timing.json',
  'data/frames.json',
  'data/muscles.json',
  'data/muscle-uses.json',
  'data/stand.json',
  'data/sample-log.json',
])
  files[f] = JSON.parse(text(f));
const bin = Object.fromEntries(
  ['body-male', 'body-female', 'fibres-male', 'fibres-female'].map(b => [
    `assets/${b}.bin`,
    gzipSync(readFileSync(join(root, `assets/${b}.bin`)), { level: 9 }).toString('base64'),
  ]),
);
const js = `'use strict';\nconst M = {};\nwindow.GYM_ASSETS = async f => { if (f.endsWith('.json')) return JSON.parse(document.getElementById('data').textContent)[f]; const s = atob(document.getElementById(f).textContent), a = new Uint8Array(s.length); for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i); return new Response(new Blob([a]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); };\n${mods.join('\n')}`;
const safe = s => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--'),
  page = text('index.html').replace(
    '<script type="module" src="src/app.js"></script>',
    () =>
      `<script type="application/json" id="data">${JSON.stringify(files).replace(/</g, '\\u003c')}</script>\n${Object.entries(bin)
        .map(([k, v]) => `<script type="text/plain" id="${k}">${v}</script>`)
        .join('\n')}\n<script>\n${safe(js)}\n</script>`,
  );
writeFileSync(join(root, 'body-viewer.html'), page);
console.log('body-viewer.html', (page.length / 1048576).toFixed(1), 'MB');
