// "What matters to you" as a person does it: a goal, a tap on the body, a tap in the list, what it moves on the Body tab, and all of it back.
import assert from 'node:assert/strict';
import { rec, records } from './share.mjs';

const DAY = 864e5;
const set = { kg: 60, n: 8, done: 1 };
const on = (days, ...ex) => ({
  id: `w${days}`,
  name: 'Mine',
  start: Date.now() - days * DAY,
  end: Date.now() - days * DAY + 36e5,
  gym: '',
  items: ex.map((e, k) => ({ id: `i${k}`, ex: e, sets: [set, set, set] })),
});
const stored = list => Object.fromEntries([rec('settings', 'me', { gymId: '' }), ...list.map(w => rec('workout', w.id, w))]);
const often = stored([on(1, 'bench-press', 'barbell-row'), on(3, 'back-squat'), on(5, 'bench-press'), on(40, 'back-squat')]);
const rarely = stored([on(3, 'bench-press', 'barbell-row'), on(50, 'back-squat', 'calf-raise')]);
const saved = async page => (await records(page)).find(r => r.kind === 'settings')?.body.focus ?? null;

const steps = calves => async x => {
  const { page, top, tab, press, look, back } = x;
  const marks = () => top.locator('.bars .scale small').allInnerTexts();
  await tab('body');
  await press('period.week');
  assert.deepEqual(await marks(), ['10']);
  await look('body-before');
  await press('focus.title', {}, false);
  await page.waitForTimeout(700);
  await look('nothing-picked');
  assert.equal(await saved(page), null);

  await press('goal.running');
  await top.locator('.note').waitFor();
  await page.waitForTimeout(300);
  await look('runner');
  // The left of the picture shows the front: a finger on the chest.
  const stage = await top.locator('.stage').boundingBox();
  const told = top.locator('.told');
  for (const down of [0.24, 0.27, 0.3]) {
    if (await told.innerText()) break;
    await page.mouse.click(stage.x + stage.width * 0.27, stage.y + stage.height * down);
    await page.waitForTimeout(250);
  }
  assert.notEqual(await told.innerText(), '', 'a tap on the body counts');
  await look('tapped-on-the-body');
  await top.locator('.levels button', { hasText: calves }).first().click();
  await page.waitForTimeout(200);
  const kept = await saved(page);
  assert.deepEqual(kept.kinds, ['running']);
  assert.equal(kept.hand.calves, 'more');
  assert.equal(Object.keys(kept.hand).length, 2);
  await top.locator('main').evaluate(m => m.scrollTo(0, m.scrollHeight));
  await look('list');
  for (const d of await top.locator('details').all()) await d.evaluate(e => e.setAttribute('open', ''));
  await look('all-open');

  // What was set by hand stands by itself, whatever goals come and go, and one of them can be taken back.
  const picks = top.locator('.focus .chips').nth(1).getByRole('button');
  assert.equal(await picks.count(), 2);
  await press('goal.muscle');
  await press('goal.muscle');
  assert.deepEqual(await saved(page), kept);
  assert.equal(await top.locator('.levels .mine').count(), 2);
  await picks.filter({ hasNotText: calves }).click();
  assert.equal(await picks.count(), 1);
  assert.equal(await told.innerText(), '', 'what was taken back is not told as picked');
  const left = await saved(page);
  assert.deepEqual(left, { kinds: ['running'], hand: { calves: 'more' } });
  await top.locator('main').evaluate(m => m.scrollTo(0, 0));
  await look('one-pick-left');

  await back();
  await press('body.least');
  assert.deepEqual((await marks()).sort(), ['10', '4']);
  assert.equal(await top.locator('.bars > button span').first().innerText(), calves);
  await look('body-after');
  await x.reload();
  await tab('you');
  await look('you');
  await press('focus.title', {}, false);
  await press('focus.reset');
  assert.equal(await saved(page), null);
  await press('undo');
  assert.deepEqual(await saved(page), left);
  await press('focus.reset');
  await back();
  await tab('body');
  await press('period.week');
  assert.deepEqual(await marks(), ['10']);
};
const now = async ({ tab, press, top, look, saw }) => {
  await tab('body');
  await saw('body.last_trained');
  await look('last-trained');
  await press('period.week');
  assert.equal(await top.locator('.last-trained li').count(), 2);
  assert.equal(await top.locator('.bars .scale').count(), 0);
  await look('last-trained-week');
};
/** Report of 28 December: a month without a workout has no empty chart and nothing to put in order. */
const nothingYet = async ({ tab, press, top, look, saw, words }) => {
  await tab('body');
  await press('period.month');
  await saw('body.nothing_yet');
  assert.equal(await top.locator('.by-time, .bars').count(), 0);
  for (const key of ['body.most', 'picture.share'])
    assert.equal(await top.getByRole('button', { name: words(key), exact: true }).count(), 0, key);
  await look('nothing-yet');
};
/** A runner who did only the upper body this week: that was a week with training, and the chest can still be picked. */
const runner = Object.fromEntries([
  rec('settings', 'me', { gymId: '', focus: { kinds: ['running'], hand: {} } }),
  ...[on(1, 'bench-press'), on(4, 'bench-press')].map(w => rec('workout', w.id, w)),
]);
const littleIsThere =
  chest =>
  async ({ tab, press, top, look, saw }) => {
    await tab('home');
    await saw('home.least');
    assert.equal(await top.locator('.body-card').getByText(chest).count(), 0, 'the chest is no gap');
    await look('home-runner');
    await press('muscles', {}, false);
    await top.locator('.regions button', { hasText: chest }).waitFor();
    await look('by-muscle-runner');
  };
export const FOCUS = {
  'What matters to you: a goal, the body, the list, and back': [{ storage: often }, steps('Calves')],
  'What matters to you in Czech, dark, on a small phone': [
    { storage: often, width: 340, dark: true, locale: 'cs-CZ' },
    steps('Lýtka'),
  ],
  'What matters little is no gap, but its sets count and it can be picked': [{ storage: runner }, littleIsThere('Chest')],
  'Training now and then shows when, and no marks': [{ storage: rarely }, now],
  'A month without a workout is no empty chart': [{ width: 340, dark: true, locale: 'cs-CZ' }, nothingYet],
};
