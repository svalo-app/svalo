// What a finished workout shows: the flat body in the history, and numbers, the time before and Share on its page.
import assert from 'node:assert/strict';
import { hall } from './hall.mjs';
import { init, lastCopied, rec } from './share.mjs';

const DAY = 864e5;
const sets = (kg, ...n) => n.map((r, k) => ({ kg, n: r, rir: 2 - k, done: 1 }));
const workout = (id, days, name, minutes, ...items) => {
  const start = Date.now() - days * DAY - 72e5;
  return rec('workout', id, {
    id,
    name,
    start,
    end: start + minutes * 6e4,
    gym: 'hall',
    bodyKg: 80,
    items: items.map(([ex, ...s], k) => ({ id: `${id}${k}`, ex, sets: sets(...s) })),
  });
};
const PUSH = [
  ['overhead-press', 40, 8, 8, 7],
  ['lateral-raise', 10, 12, 12, 11],
];
const storage = lower =>
  Object.fromEntries([
    rec('settings', 'me', { gymId: 'hall', bodyKg: 80, bodyAt: Date.now() }),
    // Settings of this phone only.
    rec('device', 'me', { counter: 'off', lower }),
    rec('gym', 'hall', hall()),
    workout('w1', 9, 'Push', 58, ['bench-press', 70, 8, 8, 7], ...PUSH, ['triceps-pushdown', 25, 12, 12, 11]),
    workout('w2', 7, 'Pull', 61, ['pull-up', 0, 8, 7, 6], ['dumbbell-row', 28, 10, 10, 9]),
    workout('w3', 5, 'Legs', 66, ['back-squat', 90, 6, 6, 5], ['romanian-deadlift', 80, 8, 8, 8]),
    workout('w4', 2, 'Push', 60, ['bench-press', 72.5, 8, 8, 7], ...PUSH, ['triceps-pushdown', 27.5, 12, 12, 11]),
    workout('w5', 0, 'Pull', 63, ['pull-up', 0, 8, 8, 6], ['dumbbell-row', 26, 10, 10, 10], ['dumbbell-curl', 12, 10, 10, 9]),
  ]);
const row = (top, k) => top.locator('.rows .did').nth(k);
const steps =
  lower =>
  async ({ page, top, sheet, look, press, back, tab, words }) => {
    await tab('history');
    // The month may have begun in between.
    const seen = await top.locator('.did').count();
    assert.equal(await row(top, 0).locator('svg').count(), 2, 'front and back');
    const painted = k =>
      row(top, k)
        .locator('.muscle')
        .evaluateAll(l => l.filter(p => p.style.fill).length);
    assert.ok((await painted(0)) > 4);
    await look('history');
    await row(top, 0).click();
    // Pull: a rep more with the same body, a lighter dumbbell, and curls for the first time.
    const work = top.locator('.did-work li');
    assert.equal(await work.count(), 3);
    assert.match(await work.nth(0).innerText(), /\+1 /);
    const less = await work.nth(1).innerText();
    if (lower) assert.match(less, /[-−]7[.,]1/);
    else assert.doesNotMatch(less, /%/, 'what went lower is told only to those who asked');
    assert.doesNotMatch(
      await work.nth(2).innerText(),
      new RegExp(words('did.before').split(',')[0]),
      'nothing before the first time',
    );
    assert.match(await top.locator('.did-facts').innerText(), /1\/2/);
    await look('pull');
    await back();
    if (seen < 2) return;
    await row(top, 1).click();
    // 72.5 × 23 + 40 × 23 + 2 × 10 × 35 + 27.5 × 35
    assert.match(await top.locator('.did-facts').innerText(), /60.*12.*4250.*2\/4/s);
    assert.match(await work.nth(0).innerText(), /70 kg.*\+3[.,]6\s?%/s);
    assert.match(await work.nth(1).innerText(), new RegExp(`${words('did.same')}$`));
    await look('push');
    await top.locator('.did-facts').evaluate(e => e.scrollIntoView({ block: 'start' }));
    await look('push-facts');
    await work.last().scrollIntoViewIfNeeded();
    await look('push-end');
    await press('send.share');
    await look('share');
    assert.equal(await sheet.locator('.rows button').count(), 3);
    await press('share.text', {}, false);
    assert.match(await lastCopied(page), /^2x8 Barbell Bench press 72.5 kg\n/);
    await sheet.getByText(words('share.where')).waitFor();
    await look('share-copied');
    await press('share.picture', {}, false);
    await page.locator('.shared canvas').waitFor({ timeout: 30000 });
    await back();
    await press('send', {}, false);
    await sheet.getByText(words('send.what')).waitFor();
    await back();
    assert.equal(await page.locator('.sheet').count(), 0, 'one step back to the workout');
    // How hard each set was stands with the exercise.
    await work.nth(0).locator('button').click();
    assert.ok((await top.locator('.plain .blocks i').count()) >= 6);
    await top.locator('.plain .blocks').first().scrollIntoViewIfNeeded();
    await look('exercise');
  };
export const FINISHED = {
  'a finished workout: muscles in the history, the time before, kilograms and Share': [
    { init, height: 869, width: 400, storage: storage(false), dark: true },
    steps(false),
  ],
  'a finished workout in Czech on a small phone': [
    { init, locale: 'cs-CZ', width: 320, height: 568, storage: storage(true) },
    steps(true),
  ],
  'a finished workout in Slovak with large letters': [
    { init, locale: 'sk-SK', width: 360, height: 740, dark: true, storage: storage(false), letters: 1.3 },
    steps(false),
  ],
  'a finished workout in Slovak, light': [
    { init, locale: 'sk-SK', width: 400, height: 869, storage: storage(true) },
    steps(true),
  ],
};
