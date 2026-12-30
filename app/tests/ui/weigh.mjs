// The body weight as a person meets it: the first question, the switch of a gym, the line in a workout, and correcting an old one.
import assert from 'node:assert/strict';
import { hall } from './hall.mjs';
import { rec, records } from './share.mjs';

const DAY = 864e5;
const plan = rec('template', 'pull', {
  id: 'pull',
  name: 'Pull day',
  made: 1,
  items: [
    { ex: 'pull-up', sets: 1 },
    { ex: 'back-squat', sets: 1 },
  ],
});
const all = async (page, kind) => {
  await page.waitForTimeout(250);
  return (await records(page)).filter(r => r.kind === kind).map(r => r.body);
};
const line = x => x.top.locator('.weigh-line');
const begin = async x => {
  await x.top.locator('.start-dock .main').click();
  await x.top.locator('button.value').first().waitFor();
};
/** Ticks everything and finishes. */
const end = async x => {
  for (let k = 0; k < 9 && !(await x.top.locator('.dock .split').count()); k++) {
    const skip = x.top.locator('.dock .ask .link');
    if (await skip.count()) await skip.click();
    else {
      const ask = await x.top.locator('.dock .btn.main').innerText();
      if (ask === x.words('dock.enter_weight')) {
        await x.top.locator('.dock .btn.main').click();
        for (const d of '60') await x.sheet.locator('.keys').getByRole('button', { name: d, exact: true }).click();
        await x.sheet.locator('.btn.main').click();
      } else await x.top.locator('.dock .btn.main').click();
    }
    await x.page.waitForTimeout(500);
  }
  await x.top.locator('.dock .split .btn.main:not(.quiet)').click();
  await x.page.waitForTimeout(200);
};
const steps = async x => {
  const { page, top, sheet, look, press, words, tab, back } = x;
  // Nobody said it yet: asked once on Home, after the set to try, and put away for good.
  await top.locator('.question', { hasText: words('try.title') }).waitFor();
  await press('weigh.later');
  const card = top.locator('.question', { hasText: words('weigh.ask') });
  await card.waitFor();
  await card.scrollIntoViewIfNeeded();
  await look('first-question');
  await card.getByRole('button', { name: words('weigh.later'), exact: true }).click();
  assert.equal(await card.count(), 0);
  await x.reload();
  assert.equal(await card.count(), 0);

  // Pull-ups need it.
  await begin(x);
  await line(x).waitFor();
  assert.equal(await line(x).locator('.btn').count(), 0, 'nothing to repeat yet');
  await look('line');
  await line(x).locator('.row-main').click();
  await look('sheet');
  assert.ok(await sheet.locator('.btn.main').isDisabled());
  await sheet.locator('input').fill('82,4');
  await press('save');
  assert.equal(await line(x).count(), 0);
  await look('typed');
  await press('undo');
  await line(x).waitFor();
  await line(x).locator('.row-main').click();
  await sheet.locator('input').fill('82.4');
  await press('save');
  await page.waitForTimeout(150);
  assert.equal((await all(page, 'live'))[0].workout.bodyKg, 82.4);
  await end(x);
  assert.equal(await line(x).count(), 0);
  assert.equal((await all(page, 'workout'))[0].bodyKg, 82.4);

  // The switch of the gym, at the end of the workout.
  await tab('gym');
  await top.getByText(words('weigh.here'), { exact: true }).click();
  await top.getByRole('button', { name: words('weigh.at_end'), exact: true }).click();
  await top.getByText(words('weigh.here'), { exact: true }).scrollIntoViewIfNeeded();
  await look('gym');
  assert.deepEqual((await all(page, 'settings'))[0].weighAt, { hall: 'end' });
  // Another day.
  await page.clock.install({ time: Date.now() + DAY });
  await x.reload();
  await tab('home');
  await begin(x);
  assert.equal(await line(x).count(), 0, 'not before the end');
  await page.clock.resume();
  await end(x);
  await line(x).waitFor();
  await look('after');
  await line(x).locator('.btn').click();
  assert.equal(await line(x).count(), 0);

  // The first one was weighed wrong.
  await tab('history');
  await top.locator('.rows .row-main').last().click();
  await press('edit');
  await top.locator('.bar .when').first().click();
  await look('that-day');
  await sheet.locator('.stepper input').fill('79');
  await press('save');
  await page.waitForTimeout(200);
  await top.locator('.bar .btn.small').click();
  await page.waitForTimeout(200);
  const kgs = (await all(page, 'workout')).sort((a, b) => a.start - b.start).map(w => w.bodyKg);
  assert.deepEqual(kgs, [79, 82.4]);
  await back();
  await tab('home');
  await tab('you');
  await press('weigh.title', {}, false);
  await look('body-weight');
};
const storage = Object.fromEntries([plan, rec('settings', 'me', { gymId: 'hall' }), rec('shared_gym', 'hall', hall())]);
export const WEIGH = {
  'body weight, English, light': [{ storage }, steps],
  'body weight, Czech, dark, small phone': [{ storage, locale: 'cs-CZ', dark: true, width: 340, height: 640 }, steps],
};
