// How much memory the app takes, in a Chromium with the screen of a phone: node tests/ui/memory.mjs [how many exercises to open, 40]   (about 2 minutes)
// Prints for each step what the pages' process holds for itself (anonymous memory and swap, what Google counts), the part of it that scripts hold, and what was handed to the graphics chip.
// On a phone the graphics part lies in the app's own process or in the chip's driver, here in the process that stands in for the chip.
import { readFileSync } from 'node:fs';
import { serve } from './lib.mjs';
import { open } from './use.mjs';

/** Counts what is handed to the graphics chip and not taken back. */
const counted = () => {
  const held = new Map();
  const bound = new WeakMap();
  const G = WebGL2RenderingContext.prototype;
  const wrap = (name, after) => {
    const was = G[name];
    G[name] = function (...a) {
      const r = was.apply(this, a);
      after.call(this, a, r);
      return r;
    };
  };
  const of = gl => bound.get(gl) ?? bound.set(gl, new Map()).get(gl);
  const DOT = { 32856: 4, 6408: 4, 33321: 1, 33189: 2, 33190: 4, 6403: 1, 35056: 4, 35907: 4 }; // RGBA8, RGBA, R8, depth 16 and 24
  wrap('bindBuffer', function ([t, b]) {
    of(this).set(t, b);
  });
  wrap('bindVertexArray', function ([v]) {
    const m = of(this);
    if (m.get('vao')) m.get('vao').elements = m.get(0x8893);
    m.set('vao', v);
    m.set(0x8893, v?.elements ?? null);
  });
  wrap('bufferData', function ([t, d]) {
    const b = of(this).get(t);
    if (b) held.set(b, typeof d === 'number' ? d : (d?.byteLength ?? 0));
  });
  wrap('bindTexture', function ([t, x]) {
    of(this).set(t, x);
  });
  wrap('texImage2D', function (a) {
    if (a.length > 6) held.set(of(this).get(a[0]), a[3] * a[4] * (DOT[a[2]] ?? 4));
  });
  wrap('texStorage2D', function ([t, , f, w, h]) {
    held.set(of(this).get(t), w * h * (DOT[f] ?? 4));
  });
  wrap('bindRenderbuffer', function ([t, x]) {
    of(this).set(t, x);
  });
  wrap('renderbufferStorage', function ([t, f, w, h]) {
    held.set(of(this).get(t), w * h * (DOT[f] ?? 4));
  });
  wrap('renderbufferStorageMultisample', function ([t, n, f, w, h]) {
    held.set(of(this).get(t), Math.max(1, n) * w * h * (DOT[f] ?? 4));
  });
  for (const k of ['deleteBuffer', 'deleteTexture', 'deleteRenderbuffer']) wrap(k, ([x]) => held.delete(x));
  globalThis.graphics = () => {
    const sum = { buffers: 0, pictures: 0 };
    for (const [k, n] of held) sum[k instanceof WebGLBuffer ? 'buffers' : 'pictures'] += n;
    // The canvas itself: colour and depth, and twice more colour while it is shown.
    let screen = 0;
    for (const c of document.querySelectorAll('canvas')) screen += c.width * c.height * 4 * 3;
    return { ...sum, screen, canvases: document.querySelectorAll('canvas').length };
  };
};
const many = Number(process.argv[2] ?? 40);
const port = 8197;
const stop = await serve({}, port);
const { page, browser, tab, top, errors } = await open('memory', {
  width: 412,
  height: 915,
  dots: 2.625, // 1080 by 2400, the most common screen
  motion: true,
  port,
  before: [counted],
  args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'],
});
const own = pid => {
  try {
    const s = readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
    const kb = k => Number(new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(s)?.[1] ?? 0);
    return kb('Anonymous') + kb('Swap');
  } catch {
    return 0;
  }
};
const cdp = await browser.newBrowserCDPSession();
const rows = [];
const measure = async what => {
  await page.waitForTimeout(1500);
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
  const kb = type => Math.max(0, ...processInfo.filter(p => p.type === type).map(p => own(p.id)));
  const { heap, g } = await page.evaluate(() => {
    globalThis.gc?.();
    return { heap: performance.memory.usedJSHeapSize, g: globalThis.graphics() };
  });
  rows.push({
    step: what,
    'pages MB': Math.round(kb('renderer') / 1024),
    'scripts MB': Math.round(heap / 2 ** 20),
    'chip: body MB': +(g.buffers / 2 ** 20).toFixed(1),
    'chip: pictures MB': +(g.pictures / 2 ** 20).toFixed(1),
    'chip: screen MB': +(g.screen / 2 ** 20).toFixed(1),
    canvases: g.canvases,
  });
  console.log(JSON.stringify(rows.at(-1)));
};
try {
  await measure('home');
  await tab('library');
  await top.locator('.seg button').nth(1).click();
  await measure('list of exercises');
  await top.locator('.rows .row-main').first().click();
  await top.locator('.figure canvas').waitFor();
  await page.waitForTimeout(4000);
  await measure('first exercise plays');
  for (let k = 1; k <= many; k++) {
    await page.goBack();
    await page.waitForTimeout(150);
    await top.locator('.rows .row-main').nth(k).click();
    await top.locator('.figure canvas').waitFor();
    await page.waitForTimeout(500);
    if (k === Math.round(many / 2) || k === many) await measure(`${k + 1} exercises seen`);
  }
  await tab('body');
  const canvas = top.locator('.figure canvas');
  await canvas.waitFor();
  await page.waitForTimeout(2000);
  await measure('body map');
  const b = await canvas.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 3);
  for (let k = 0; k < 12; k++) await page.mouse.wheel(0, -400);
  await page.waitForTimeout(6000); // the finer surface is made while one looks
  await measure('body map, as close as it goes');
  await tab('home');
  await measure('home again');
} finally {
  await browser.close();
  stop();
}
console.table(rows);
if (errors.length) console.log(errors);
