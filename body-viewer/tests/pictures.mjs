// Takes the pictures in tests/pictures.json and compares them with the saved ones: npm run test:pictures [-- --accept] [-- --only squat]
// Writes tests/out/report.html with before, now and difference side by side. Needs Playwright (npm i -D playwright, or PLAYWRIGHT=<folder>).
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { createRequire } from 'node:module';
import { root, json } from './common.mjs';
const arg = process.argv.slice(2),
  save = arg.includes('--accept'),
  only = arg.includes('--only') ? arg[arg.indexOf('--only') + 1] : '',
  { size, shots, through } = json('tests/pictures.json'),
  base = join(root, 'tests/baseline/pictures'),
  out = join(root, 'tests/out');
mkdirSync(base, { recursive: true });
mkdirSync(out, { recursive: true });
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright'));
} catch {
  console.log('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}
const LIMIT = 0.4; // percent of the picture that may differ visibly; the same code gives 0 on one computer, another graphics driver may shift edges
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
  errors = [];
const jobs = ['male', 'female'].flatMap(body =>
    Object.entries(shots)
      .filter(([k]) => k.includes(only))
      .map(([k, o]) => ({ name: `${body}-${k}`, shot: { w: size[0], h: size[1], ...o, body } })),
  ),
  rows = [],
  hidden = [];
let looked = 0;
await Promise.all(
  ['male', 'female'].map(async body => {
    // one page for each body
    const p = await b.newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(`http://localhost:${srv.address().port}/tools/sheet.html`);
    await p.waitForFunction('window.ready', null, { timeout: 30000 });
    for (const j of jobs.filter(j => j.shot.body === body)) {
      const file = join(base, j.name + '.webp'),
        old = existsSync(file) && !save ? 'data:image/webp;base64,' + readFileSync(file).toString('base64') : null;
      const res = await p.evaluate(
        async ({ shot: o, old }) => {
          await shot(o);
          const webp = document.getElementById('c').toDataURL('image/webp', 0.9),
            px = async u => {
              const i = new Image();
              i.src = u;
              await i.decode();
              const c = new OffscreenCanvas(i.width, i.height),
                g = c.getContext('2d');
              g.drawImage(i, 0, 0);
              return g.getImageData(0, 0, i.width, i.height);
            };
          if (!old) return { webp };
          const [a, b] = [await px(old), await px(webp)];
          if (a.width !== b.width || a.height !== b.height) return { webp, part: 100 };
          const d = new ImageData(a.width, a.height);
          let n = 0;
          for (let k = 0; k < a.data.length; k += 4) {
            const e = Math.max(...[0, 1, 2].map(c => Math.abs(a.data[k + c] - b.data[k + c]))),
              hit = e > 32;
            n += hit;
            const g = b.data[k + 1] * 0.3;
            d.data.set(hit ? [255, 60, 60, 255] : [g, g, g, 255], k);
          }
          const c = document.createElement('canvas');
          c.width = a.width;
          c.height = a.height;
          c.getContext('2d').putImageData(d, 0, 0);
          return { webp, part: (100 * n) / (a.width * a.height), diff: c.toDataURL('image/webp', 0.8) };
        },
        { shot: j.shot, old },
      );
      if (save) writeFileSync(file, Buffer.from(res.webp.split(',')[1], 'base64'));
      rows.push({ ...j, old, ...res });
    }
    // Seeing through: each view is drawn whole, without the thing, without anything see-through, and without both. Where the thing shows when nothing is before it, it must still show in the whole picture. Thin edge lines may cover it, a patch of 3 by 3 dots may not go.
    if (!save && (!only || only === 'through'))
      for (const [ex, t] of through.ex)
        for (const [i, yaw] of through.yaw.entries())
          for (const thing of ['equipment', 'body']) {
            const pitch = through.pitch[i % through.pitch.length],
              lost = await p.evaluate(
                async ({ o, thing }) => {
                  await shot(o);
                  const r = viewer.r,
                    gl = r.gl,
                    W = r.cv.width,
                    H = r.cv.height,
                    all = { firm: r.firm, glass: r.glass, parts: r.parts },
                    take = (thingOn, glassOn) => {
                      r.firm = thing === 'equipment' && !thingOn ? 0 : all.firm;
                      r.parts = thing === 'body' && !thingOn ? [] : all.parts;
                      r.glass = glassOn ? all.glass : [];
                      r.draw(true);
                      const d = new Uint8Array(W * H * 4);
                      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, d);
                      return d;
                    };
                  const whole = take(1, 1),
                    without = take(0, 1),
                    clear = take(1, 0),
                    empty = take(0, 0);
                  Object.assign(r, all);
                  let shows = 0,
                    gone = 0;
                  const lost = new Uint8Array(W * H);
                  for (let k = 0; k < whole.length; k += 4) {
                    const far = (a, b) => Math.max(...[0, 1, 2].map(c => Math.abs(a[k + c] - b[k + c]))),
                      free = far(clear, empty);
                    if (free < 60) continue;
                    shows++;
                    lost[k / 4] = far(whole, without) < free * 0.25;
                  }
                  for (let i = W + 1; i < lost.length - W - 1; i++)
                    if ([0, 1, -1, W, -W, W + 1, W - 1, 1 - W, -W - 1].every(d => lost[i + d])) gone++;
                  return { shows, gone };
                },
                { o: { ex, t, yaw, pitch, body, w: 240, h: 280 }, thing },
              );
            looked++;
            if (lost.gone > 2)
              hidden.push(
                `${body} ${ex} from ${yaw}/${pitch}: ${lost.gone} of ${lost.shows} dots of the ${thing} vanish behind something see-through`,
              );
          }
  }),
);
// A phone's graphics chip may forget the depth of a picture when another one is drawn in between (Android 16, 28 December 2026: jagged dark patches on the second of two bodies). Here it always does, and the picture has to stay the same.
let forgetful = 0;
if (!save && (!only || only === 'forgetful')) {
  const p = await b.newPage({ deviceScaleFactor: 1 });
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://localhost:${srv.address().port}/tools/sheet.html`);
  await p.waitForFunction('window.ready', null, { timeout: 40000 });
  const o = { w: 260, h: 300, body: 'male' },
    list = {
      window: { ex: 'seal-row', t: 1, yaw: 180, pitch: 50 },
      'window and outline behind equipment': { ex: 'back-squat', t: 0.5, yaw: 180, selected: 'lower_back' },
      stripes: { ex: 'seal-row', t: 1, yaw: 180, pitch: 50, under: 'stripes' },
      comic: { ex: 'seal-row', t: 1, yaw: 180, pitch: 50, style: 6, selected: 'upper_back' },
      skeleton: { ex: 'biceps-curl', t: 0.5, look: 'xray', selected: 'biceps' },
      'two bodies': { ex: 'seal-row', t: 1, yaw: 60, pitch: 20, selected: 'upper_back', two: true },
    };
  for (const [name, shot] of Object.entries(list)) {
    const n = await p.evaluate(
      async o => {
        const { r } = viewer,
          { gl } = r,
          bind = gl.bindFramebuffer,
          { scene } = r,
          take = async () => {
            await shot(o);
            r.moved = true;
            r.draw(true);
            const px = new Uint8Array(r.cv.width * r.cv.height * 4);
            gl.readPixels(0, 0, r.cv.width, r.cv.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return px;
          };
        if (o.two)
          r.scene = (style, box) => {
            // the way the app draws a second body over one half
            scene.call(r, style, box);
            const [, , w, h] = box;
            r.yaw += 180;
            r.cam = r.camera();
            gl.enable(gl.SCISSOR_TEST);
            gl.scissor(w >> 1, 0, w >> 1, h);
            gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
            scene.call(r, style, box);
            gl.disable(gl.SCISSOR_TEST);
            r.yaw -= 180;
          };
        const right = await take();
        let away = false;
        gl.bindFramebuffer = (to, f) => {
          bind.call(gl, to, f);
          if (f) away = true;
          else if (away) {
            away = false;
            const cut = gl.isEnabled(gl.SCISSOR_TEST),
              deep = gl.getParameter(gl.DEPTH_WRITEMASK);
            gl.disable(gl.SCISSOR_TEST);
            gl.depthMask(true);
            gl.clearDepth(0.5);
            gl.clear(gl.DEPTH_BUFFER_BIT);
            gl.clearDepth(1);
            gl.depthMask(deep);
            if (cut) gl.enable(gl.SCISSOR_TEST);
          }
        };
        const now = await take();
        delete gl.bindFramebuffer;
        delete r.scene;
        let n = 0;
        for (let i = 0; i < now.length; i += 4) if ([0, 1, 2].some(k => Math.abs(now[i + k] - right[i + k]) > 2)) n++;
        return n;
      },
      { ...o, ...shot },
    );
    forgetful++;
    if (n) errors.push(`${name}: ${n} dots change when the graphics chip forgets the depth`);
  }
}
await b.close();
srv.close();
const bad = rows.filter(r => !save && (!r.old || r.part > LIMIT)).sort((a, b) => (b.part ?? 101) - (a.part ?? 101)),
  img = u => (u ? `<img src="${u}">` : '<p>nothing saved</p>');
writeFileSync(
  join(out, 'report.html'),
  `<!doctype html><meta charset="utf-8"><title>Pictures</title><style>body{font:15px system-ui;background:#101216;color:#e8eaef;margin:24px}section{margin:0 0 28px}div{display:flex;gap:8px;flex-wrap:wrap}img{max-width:360px}</style><h1>${save ? `${rows.length} pictures saved` : `${bad.length} of ${rows.length} pictures differ`}</h1><p>${save ? '' : 'Before, now, and the difference in red.'}</p>${(save ? rows : bad).map(r => `<section><h2>${r.name}${r.part === undefined ? '' : `, ${r.part.toFixed(2)}% differs`}</h2><div>${save ? img(r.webp) : img(r.old) + img(r.webp) + img(r.diff)}</div></section>`).join('')}`,
);
for (const e of errors) console.log('ERROR', e);
for (const h of hidden) console.log('FAIL', h);
if (forgetful && !errors.length) console.log(`${forgetful} of ${forgetful} pictures stay right on a forgetful graphics chip`);
if (looked) console.log(`${looked - hidden.length} of ${looked} views through see-through equipment right`);
for (const r of bad) console.log(`FAIL ${r.name}: ${r.old ? r.part.toFixed(2) + '% differs' : 'nothing saved'}`);
console.log(
  save
    ? `saved ${rows.length} pictures`
    : bad.length
      ? `${bad.length} of ${rows.length} pictures differ, see tests/out/report.html`
      : `all ${rows.length} pictures as before`,
);
process.exit(errors.length || bad.length || hidden.length ? 1 : 0);
