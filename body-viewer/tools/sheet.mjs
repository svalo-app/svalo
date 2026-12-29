// Contact sheet for looking at movements: node tools/sheet.mjs out.jpg '[{"ex":"back-squat","t":0}, ...]' [columns] [playwright path]
// Needs Playwright and Pillow; only a development aid.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'),
  [out, list, cols = '5', pw = process.env.PLAYWRIGHT || 'playwright'] = process.argv.slice(2),
  { chromium } = createRequire(import.meta.url)(pw);
const T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' },
  srv = createServer((q, r) => {
    try {
      const f = join(root, normalize(decodeURI(q.url.split('?')[0])));
      r.setHeader('content-type', T[extname(f)] || 'application/octet-stream');
      r.end(readFileSync(f));
    } catch {
      r.statusCode = 404;
      r.end();
    }
  }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }),
  p = await b.newPage();
p.on('pageerror', e => console.log('ERR', e.message));
p.on('console', m => m.type() === 'error' && console.log(m.text()));
await p.goto(`http://localhost:${srv.address().port}/tools/sheet.html`);
await p.waitForFunction('window.ready', null, { timeout: 20000 });
const dir = mkdtempSync(join(tmpdir(), 'sheet-')),
  files = [];
for (const [i, o] of JSON.parse(list).entries()) {
  const d = await p.evaluate(o => shot(o), o),
    f = join(dir, `${i}.jpg`);
  writeFileSync(f, Buffer.from(d.split(',')[1], 'base64'));
  files.push(f);
}
await b.close();
srv.close();
execFileSync('python3', [
  '-c',
  `import sys\nfrom PIL import Image\nc=int(sys.argv[2]);I=[Image.open(f) for f in sys.argv[3:]];w=max(i.width for i in I);h=max(i.height for i in I);S=Image.new('RGB',(w*min(c,len(I)),h*-(-len(I)//c)))\nfor k,i in enumerate(I): S.paste(i,((k%c)*w,(k//c)*h))\nS.save(sys.argv[1],quality=90)`,
  out,
  cols,
  ...files,
]);
