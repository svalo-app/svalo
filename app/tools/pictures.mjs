// Draws the small picture of every exercise for the lists: node tools/pictures.mjs [ids]. Without ids all of them, about two minutes.
// Run it after a movement was added or changed. Needs Playwright (PLAYWRIGHT=<its folder>) and ../body-viewer; only a development aid.
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { L } from '../tests/app.mjs';

const FILE = fileURLToPath(new URL('../assets/pictures.json', import.meta.url));
const root = fileURLToPath(new URL('../../body-viewer', import.meta.url));
/** Twice what the list shows, so that it is sharp on a phone. */
const SIZE = 112;
const DRAWN = 336;
/** So much is cut off on each side: the room around the body, which a small picture has no use for. */
const MARGIN = 0.11;
/** Seen from another side than in the app, where a wall would stand in front of the body. */
const TURNED = {
  'handstand-push-up': { yaw: -120 },
  // half way these look like another exercise
  'kettlebell-clean': { t: 0 },
  'kettlebell-snatch': { t: 0 },
  'medicine-ball-slam': { t: 0.28 },
  'turkish-get-up': { t: 0.24 },
};
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');

const only = process.argv.slice(2);
const jobs = [...L.OFFERED.map(e => e.id), ...L.KNOWN_VERSIONS]
  .filter(id => !only.length || only.includes(id))
  .map(id => ({ id, play: L.motionOf(L.exercise(id))?.play }))
  .filter(j => j.play);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = createServer((q, r) => {
  try {
    const file = join(root, normalize(decodeURI(q.url.split('?')[0])));
    r.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream');
    r.end(readFileSync(file));
  } catch {
    r.statusCode = 404;
    r.end();
  }
}).listen(0);
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const out = only.length ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
const waiting = [...jobs];
await Promise.all(
  [0, 1, 2].map(async () => {
    const page = await browser.newPage();
    await page.goto(`http://localhost:${server.address().port}/tools/sheet.html`);
    await page.waitForFunction('window.ready');
    for (let j = waiting.shift(); j; j = waiting.shift())
      out[j.id] = await page.evaluate(
        async ({ play, turned, SIZE, DRAWN, MARGIN }) => {
          const img = new Image();
          img.src = await window.shot({ ex: play[0], variant: play[1], t: 0.5, w: DRAWN, h: DRAWN, gear: 'solid', ...turned });
          await img.decode();
          const c = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
          const g = c.getContext('2d');
          g.imageSmoothingQuality = 'high';
          const [x, side] = [img.width * MARGIN, img.width * (1 - 2 * MARGIN)];
          g.drawImage(img, x, x, side, side, 0, 0, SIZE, SIZE);
          return c.toDataURL('image/webp', 0.7).split(',')[1];
        },
        { play: j.play, turned: TURNED[j.id], SIZE, DRAWN, MARGIN },
      );
  }),
);
await browser.close();
server.close();
const lines = Object.keys(out)
  .sort()
  .map(id => ` ${JSON.stringify(id)}: "${out[id]}"`);
writeFileSync(FILE, `{\n${lines.join(',\n')}\n}\n`);
console.log(`${jobs.length} drawn, ${lines.length} in the file, ${(readFileSync(FILE).length / 1024).toFixed(0)} KB`);
process.exit(0);
