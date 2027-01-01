// Hands that are quicker than the screen: what they do before it has caught up counts, and counts once.
import assert from 'node:assert/strict';

export const QUICK = {
  'a name typed before the sheet has quite opened stays in its field': [
    {},
    async ({ page, sheet, tab, press, look }) => {
      await tab('you');
      await press('band.mine');
      await page.evaluate(() => {
        // The field gets the finger in the moment it is there.
        const seen = new MutationObserver(() => {
          const field = document.querySelector('.sheet input:not([type=range])');
          if (!field) return;
          seen.disconnect();
          field.focus();
        });
        seen.observe(document.body, { childList: true, subtree: true });
      });
      await press('band.add');
      const field = sheet.getByRole('textbox').first();
      await field.waitFor();
      await page.waitForTimeout(400);
      assert.equal(await field.evaluate(e => e === document.activeElement), true, 'the sheet took the focus away');
      await page.keyboard.type('Turquoise');
      assert.equal(await field.inputValue(), 'Turquoise');
      await look('typed');
    },
  ],
  'two quick fingers open the body once': [
    {},
    async ({ page, top, tab, look }) => {
      await tab('body');
      await top.locator('.figure canvas').waitFor();
      await page.waitForTimeout(700);
      const depth = () => page.evaluate(() => history.state.d);
      const before = await depth();
      await page.evaluate(() => {
        const cv = document.querySelector('.layer:not(.below) .figure canvas');
        // These fingers are made up, and the browser refuses to hold them.
        cv.setPointerCapture = () => {};
        const b = cv.getBoundingClientRect();
        const send = (type, off) => {
          for (const k of [-1, 1])
            cv.dispatchEvent(
              new PointerEvent(type, {
                bubbles: true,
                pointerId: 900 + k,
                pointerType: 'touch',
                clientX: b.x + b.width * (0.25 + k * off),
                clientY: b.y + b.height / 2,
              }),
            );
        };
        send('pointerdown', 0.05);
        for (let k = 1; k <= 8; k++) send('pointermove', 0.05 + k * 0.02);
        send('pointerup', 0.21);
      });
      await page.waitForTimeout(700);
      assert.equal((await depth()) - before, 1, 'opened more than once');
      await look('full');
      await page.goBack();
      await page.waitForTimeout(400);
      assert.equal(await depth(), before);
    },
  ],
};
