// A band of one's own: a colour that is not among the eight, and the test for its help, step by step.
import assert from 'node:assert/strict';
import { rec, records } from './share.mjs';

const saved = async page => (await records(page)).find(r => r.kind === 'settings')?.body.bands ?? [];
const slide = (el, to) =>
  el.evaluate((e, v) => {
    e.value = v;
    e.dispatchEvent(new Event('input', { bubbles: true }));
  }, String(to));
const steps = async ({ page, top, sheet, tab, press, look, back }) => {
  await tab('you');
  await press('band.mine');
  await press('band.add');
  await sheet.getByRole('textbox').first().fill('Turquoise, long');
  await press('band.own');
  await look('own-colour');
  await slide(sheet.locator('.hue'), 175);
  await slide(sheet.locator('.light'), 45);
  // One of the eight is tried, and the own one is still there.
  await press('band.red');
  assert.equal(await sheet.locator('.mixer').count(), 0);
  await press('band.own');
  assert.equal(await sheet.locator('.hue').inputValue(), '175');
  await look('turquoise');
  await press('band.test');
  await look('test');
  assert.equal(await sheet.locator('.band-steps li').count(), 5);
  await sheet.locator('.band-steps input').last().scrollIntoViewIfNeeded();
  await look('dumbbell');
  await press('band.with_scale');
  const fields = sheet.locator('.band-steps input');
  await fields.nth(0).fill('24');
  await fields.nth(1).fill('9');
  await fields.nth(1).scrollIntoViewIfNeeded();
  await look('scale-typed');
  await sheet.evaluate(e => {
    for (const s of [e, ...e.querySelectorAll('*')]) if (s.scrollHeight > s.clientHeight + 4) s.scrollTop = s.scrollHeight;
  });
  await look('scale-sum');
  await press('save');
  await page.waitForTimeout(300);
  const [b] = await saved(page);
  assert.deepEqual([b.dot, b.kg, b.low, b.high, b.from], ['#1dc9ba', 16.5, 24, 9, 'scale']);
  await look('list');
  // It opens again as it was mixed.
  await top.locator('.row-main').click();
  assert.equal(await sheet.locator('.hue').inputValue(), '175');
  await back();
};
const light = { storage: Object.fromEntries([rec('settings', 'me', { gymId: '' })]) };
export const BANDS = {
  'A band in any colour, and the test for its help': [light, steps],
  'A band in any colour, in Slovak, dark, on a small phone': [{ ...light, width: 340, dark: true, locale: 'sk-SK' }, steps],
};
