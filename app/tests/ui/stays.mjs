// The body can be moved and zoomed, but never pulled off the screen.
import assert from 'node:assert/strict';
import { rec } from './share.mjs';

const start = Date.now() - 36e5;
const PAST = rec('workout', 'push', {
  id: 'push',
  name: 'Push day',
  start,
  end: start + 3e6,
  items: [{ id: 'a', ex: 'bench-press', sets: [1, 2, 3].map(() => ({ kg: 60, n: 8, rir: 2, done: 1 })) }],
});
/** Waits until everything asked of the graphics is drawn. Without a graphics chip the pulls pile up there, and a picture would have to wait for all of them. */
const drawn = page =>
  page
    .locator('.layer:not(.below) .figure canvas')
    .evaluate(c => c.getContext('webgl2').readPixels(0, 0, 1, 1, 6408, 5121, new Uint8Array(4)));
/** How much of the picture is body, in percent; the buttons on it alone are 4. The room behind it is much darker. */
const share = async page => {
  await page.waitForTimeout(150);
  await drawn(page);
  // Of the page, not of the canvas: that would wait until it held still for two pictures in a row, too long on a slow machine.
  const clip = await page.locator('.layer:not(.below) .figure canvas').boundingBox();
  const shot = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async s => {
    const m = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
    const c = Object.assign(document.createElement('canvas'), { width: m.width, height: m.height }).getContext('2d');
    c.drawImage(m, 0, 0);
    const { data } = c.getImageData(0, 0, m.width, m.height);
    let n = 0;
    for (let k = 0; k < data.length; k += 4) n += Math.max(data[k], data[k + 1], data[k + 2]) > 75 ? 1 : 0;
    return (400 * n) / data.length;
  }, shot);
};
async function pull({ page, look }, name, least) {
  const b = await page.locator('.layer:not(.below) .figure canvas').boundingBox();
  const hand = await page.context().newCDPSession(page);
  const fingers = async at => {
    const send = (type, points) =>
      hand.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map((p, id) => ({ id, x: b.x + b.width / 2 + p[0], y: b.y + b.height / 2 + p[1] })),
      });
    await send('touchStart', at(-1));
    for (let k = -3; k <= 4; k++) await send('touchMove', at(k / 4));
    await send('touchEnd', []);
  };
  const [w, h] = [b.width * 0.4, b.height * 0.42];
  const low = [];
  for (const near of [0, 1]) {
    // Closer each time.
    if (near)
      await fingers(k => [
        [-50 - 45 * k, 0],
        [50 + 45 * k, 0],
      ]);
    for (const [way, x, y] of [
      ['down', 0, h],
      ['up', 0, -h],
      ['left', -w, 0],
      ['right', w, 0],
    ]) {
      // One finger moves it up and down, two move it sideways.
      for (let n = 0; n < 4; n++) {
        await fingers(k =>
          x
            ? [
                [x * k * 0.7 - 25, 0],
                [x * k * 0.7 + 25, 0],
              ]
            : [[0, y * k]],
        );
        await drawn(page);
      }
      const seen = await share(page);
      await look(`${name}-${near}-${way}`);
      low.push([Math.round(seen), near, way]);
    }
  }
  low.sort((p, q) => p[0] - q[0]);
  if (process.env.SAY) console.log(name, JSON.stringify(low));
  assert.ok(low[0][0] >= least, `${name}: only ${low[0]}`);
}
export const STAYS = {
  'the body stays on the screen however it is pulled': [
    { width: 360, height: 740, storage: Object.fromEntries([PAST]) },
    async x => {
      const { page, top, tab } = x;
      await tab('history');
      await top.locator('.rows .row-main').first().click();
      await top.locator('.figure canvas').waitFor();
      await top.locator('.figure').evaluate(e => e.scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(400);
      await pull(x, 'workout', 6);
    },
  ],
  'nor can the one on the full screen': [
    { width: 360, height: 740, storage: Object.fromEntries([PAST]) },
    async x => {
      const { page, top, tab, press } = x;
      await tab('body');
      await top.locator('.figure canvas').waitFor();
      await press('body.full');
      await page.waitForTimeout(500);
      await pull(x, 'full', 15);
    },
  ],
  'nor can a moving body be pulled off it': [
    { width: 360, height: 740 },
    async x => {
      const { page, top, tab } = x;
      await tab('library');
      await top.locator('.seg button').nth(1).click();
      await top.locator('input[type=search]').fill('back squat');
      await top.locator('.rows .row-main').first().click();
      await top.locator('.figure canvas').waitFor();
      await page.waitForTimeout(500);
      await pull(x, 'squat', 7);
    },
  ],
  'the body waits for a connection when it is not here yet': [
    {},
    async ({ page, top, tab, saw, look, words, errors }) => {
      await page.route(/body-male/, r => r.abort());
      await tab('body');
      await saw('error.offline');
      assert.equal(await top.getByText(words('body.failed')).count(), 0);
      errors.length = 0;
      await look('no-body');
      await page.unroute(/body-male/);
      await page.evaluate(() => dispatchEvent(new Event('online')));
      await top.locator('.figure canvas').waitFor();
      assert.equal(await top.locator('.figure-note').count(), 0);
      errors.length = 0;
    },
  ],
};
