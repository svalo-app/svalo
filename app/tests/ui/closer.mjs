// The animation of an exercise is as large as the screen allows, and stays in the picture.
import assert from 'node:assert/strict';

/** Opens an exercise from the library, and gives what reads and moves its picture. */
async function at({ page, top, sheet, tab, press, back }, name) {
  await tab('library');
  await top.locator('.seg button').nth(1).click();
  await top.locator('input[type=search]').fill(name);
  await top.locator('.rows .row-main').first().click();
  const canvas = top.locator('.figure canvas');
  await canvas.waitFor();
  await page.waitForTimeout(500);
  const fingers = async at => {
    const b = await canvas.boundingBox();
    const hand = await page.context().newCDPSession(page);
    const send = (type, points) =>
      hand.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map(p => ({ id: p.id, x: b.x + b.width / 2 + p.x, y: b.y + b.height / 2 + p.y })),
      });
    await send('touchStart', at(0));
    for (let k = 1; k <= 6; k++) await send('touchMove', at(k / 6));
    await send('touchEnd', []);
    await page.waitForTimeout(200);
  };
  return {
    height: () => top.locator('.stage').evaluate(e => e.clientHeight),
    /** What a report says about the camera: how far it is turned, and how many metres of height it sees. */
    async view() {
      await press('feedback.report');
      const closed = sheet.locator('details:not([open]) > summary');
      while (await closed.count()) await closed.first().click();
      const [, turn, metres] = /turn (\d+), tilt \d+, ([\d.]+) m/.exec(await sheet.innerText()) ?? [];
      await back();
      await top.locator('main').evaluate(e => e.scrollTo(0, 0));
      assert.ok(metres, 'the report says where the camera is');
      return { turn: Number(turn), metres: Number(metres) };
    },
    /** One finger sideways, or two that go apart. In touches, which an old browser also understands. */
    drag: across => fingers(k => [{ id: 0, x: across * k, y: 0 }]),
    pinch: by => fingers(k => [-1, 1].map((side, id) => ({ id, x: side * 40 * (1 + (by - 1) * k), y: 0 }))),
  };
}
export const CLOSER = {
  'the small muscle behind the elbow says its own name, and that it helps the triceps': [
    { width: 390, height: 844 },
    async x => {
      const { look, top, page } = x;
      await at(x, 'triceps pushdown');
      await top.locator('.muscles button', { hasText: 'Triceps' }).click();
      await page.waitForTimeout(900);
      const said = async part =>
        (await top.locator('.tag').isVisible()) && (await top.locator(`.tag ${part}`).first().textContent());
      assert.equal(await said('b'), 'Triceps');
      const box = await top.locator('.figure canvas').boundingBox();
      let found = false;
      for (let h = 0.32; h < 0.45 && !found; h += 0.015)
        for (let w = 0.55; w < 0.7 && !found; w += 0.02) {
          await page.mouse.click(box.x + box.width * w, box.y + box.height * h);
          await page.waitForTimeout(330); // a quicker one would be the second half of a double tap
          found = (await said('b')) === 'Anconeus';
        }
      assert.ok(found, 'a tap finds it');
      assert.equal(await said('span'), 'Helps the triceps');
      await look('elbow-helper');
    },
  ],
  'a worked muscle on the far side turns to the front, and a second tap finds the one under it': [
    { width: 390, height: 844 },
    async x => {
      const { look, top, page } = x;
      const squat = await at(x, 'back squat');
      const before = await squat.view();
      await top.locator('.muscles button', { hasText: 'Lower back' }).click();
      await page.waitForTimeout(900);
      const after = await squat.view();
      const behind = v => Math.cos((v.turn * Math.PI) / 180);
      assert.ok(behind(after) < -0.3, `lower back is seen from ${after.turn}, before from ${before.turn}`);
      assert.equal(await top.locator('.tag b').textContent(), 'Lower back');
      await look('hidden-by-name');
      // The same muscle again clears it, and the body stays as it is turned now.
      await top.locator('.muscles button', { hasText: 'Lower back' }).click();
      await page.waitForTimeout(300);
      assert.equal(await top.locator('.tag').isVisible(), false);
      assert.equal((await squat.view()).turn, after.turn);
      const box = await top.locator('.figure canvas').boundingBox();
      const tap = async h => {
        await page.mouse.click(box.x + box.width * 0.52, box.y + box.height * h);
        await page.waitForTimeout(500);
        return (await top.locator('.tag').isVisible()) ? await top.locator('.tag b').textContent() : null;
      };
      // From the neck down the middle of the back, until a tap finds a muscle with another one under it.
      const found = [];
      for (let h = 0.2; h < 0.6 && found.length < 2; h += 0.03) {
        found.length = 0;
        const [one, two, three] = [await tap(h), await tap(h), await tap(h)];
        if (one && two && one !== two) found.push(one, two);
        else if (three) await tap(h);
        if (found.length) assert.equal(three, null, `${one}, ${two}, then ${three}`);
      }
      assert.equal(found.length, 2, 'no muscle has another one under it');
    },
  ],
  'the animation is as tall as the exercise needs, and turning keeps it in': [
    { width: 360, height: 740 },
    async x => {
      const { look, press, back, page } = x;
      const squat = await at(x, 'back squat');
      const tall = await squat.height();
      assert.ok(tall > 340 && tall <= 0.55 * 740 + 1, `${tall}`);
      const first = await squat.view();
      await look('squat');
      await squat.drag(90);
      const turned = await squat.view();
      assert.notEqual(turned.turn, first.turn);
      await look('squat-turned');
      // Two fingers take over: from then on turning leaves the distance alone.
      await squat.pinch(1.8);
      const near = await squat.view();
      assert.ok(near.metres < 0.8 * turned.metres, `${near.metres} of ${turned.metres}`);
      await look('squat-pinched');
      await squat.drag(-60);
      assert.equal((await squat.view()).metres, near.metres);
      await press('body.reset');
      await page.waitForTimeout(700);
      assert.deepEqual(await squat.view(), first);
      // A phone held sideways has less room below.
      await page.setViewportSize({ width: 740, height: 360 });
      await page.waitForTimeout(300);
      assert.equal(await squat.height(), 260);
      await look('sideways');
      await page.setViewportSize({ width: 360, height: 740 });
      await page.waitForTimeout(300);
      assert.equal(await squat.height(), tall);
      await back();
      const flat = await at(x, 'push-up');
      assert.ok((await flat.height()) < tall, 'a low movement gets a low picture');
      await look('push-up');
    },
  ],
  'a small movement at a large machine is shown whole, then from closer': [
    { width: 360, height: 740, motion: true },
    async x => {
      const { look, press, page } = x;
      const curl = await at(x, 'cable curl');
      const tall = await curl.height();
      // The first repetition takes a few seconds, the way closer one and a half.
      await page.waitForTimeout(12_000);
      await press('pause');
      const near = await curl.view();
      await look('closer');
      // Standing still after Reset it shows everything, as it began.
      await curl.drag(80);
      await press('body.reset');
      await page.waitForTimeout(700);
      const whole = await curl.view();
      assert.ok(near.metres < 0.75 * whole.metres, `${near.metres} of ${whole.metres}`);
      assert.equal(near.turn, whole.turn);
      assert.equal(await curl.height(), tall, 'nothing below it moves');
      await look('whole');
    },
  ],
};
