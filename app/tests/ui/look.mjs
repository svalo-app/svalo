// The accent colour: chosen on the look page, seen on the main button, the open tab and ticked sets, and kept.
import assert from 'node:assert/strict';
import { rec } from './share.mjs';

const template = rec('template', 't1', {
  id: 't1',
  name: 'Two things',
  made: 1,
  items: ['pull-up', 'back-squat'].map(ex => ({ ex, sets: 3 })),
});
const css = (e, name) => e.evaluate((x, n) => getComputedStyle(x).getPropertyValue(n), name);
const rgb = hex => `rgb(${[1, 3, 5].map(k => Number.parseInt(hex.slice(k, k + 2), 16)).join(', ')})`;
const GOLD = '#e9b44c';

const steps =
  ({ violet, none, faint }) =>
  async x => {
    const { page, top, look, press, tab, back, words, next, reload } = x;
    const next1 = top.locator('.start-dock .main');
    assert.equal(await css(next1, 'background-color'), rgb(GOLD));
    await look('home');
    const open = page.locator('.tabs [aria-current]');
    assert.equal(
      (await css(open, 'box-shadow')).includes(rgb(GOLD)),
      !faint,
      'gold is hardly seen on white, so the tab keeps its dark line',
    );
    await tab('you');
    await press('settings');
    await press('settings.look', {}, false);
    const group = top.locator('.accents');
    const named = n => group.getByRole('button', { name: words(`accent.${n}`), exact: true });
    assert.equal(await named('gold').getAttribute('aria-pressed'), 'true');
    await look('gold');
    await named('violet').click();
    assert.equal(await named('violet').getAttribute('aria-pressed'), 'true');
    assert.equal(await css(named('violet'), 'background-color'), rgb(violet));
    await look('violet');
    // The other theme has its own shade of it.
    await press(faint ? 'settings.theme_dark' : 'settings.theme_light');
    assert.notEqual(await css(named('violet'), 'background-color'), rgb(violet));
    await look('violet-in-the-other-theme');
    await press('settings.theme_auto');
    await tab('home');
    assert.equal(await css(next1, 'background-color'), rgb(violet));
    assert.ok((await css(open, 'box-shadow')).includes(rgb(violet)));
    await look('home-violet');
    await reload();
    assert.equal(await css(next1, 'background-color'), rgb(violet), 'still there');

    // Any colour, also one that is hard to read on.
    await tab('you');
    await press('settings');
    await press('settings.look', {}, false);
    await group.locator('input').fill('#7f7f7f');
    assert.equal(await group.locator('[aria-pressed=true]').count(), 0);
    assert.equal(await css(group.locator('label'), 'background-color'), rgb('#7f7f7f'));
    await look('own');
    await tab('home');
    // The first drawing of the body takes an old browser ten seconds without a graphics chip.
    await top.locator('.today .row-main').first().click({ timeout: 30_000 });
    await next();
    const done = top.locator('.dock .btn.main');
    assert.equal(await css(done, 'background-color'), rgb('#7f7f7f'));
    await done.click();
    const tick = top.locator('.tick.done').first();
    await tick.waitFor();
    assert.equal(await css(tick, 'background-color'), rgb('#7f7f7f'));
    await look('set-done');
    await back();
    await tab('you');
    await press('settings');
    await press('settings.look', {}, false);
    await named('none').click();
    assert.equal(await css(named('none'), 'background-color'), rgb(none));
    await look('none');
  };
const base = { storage: Object.fromEntries([template]) };
export const ACCENT = {
  'the accent colour is chosen and kept': [base, steps({ violet: '#5b3fd6', none: '#14171c', faint: true })],
  'the accent colour in Czech, dark, on a small phone': [
    { ...base, locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    steps({ violet: '#9b7bff', none: '#f1f3f6', faint: false }),
  ],
};
