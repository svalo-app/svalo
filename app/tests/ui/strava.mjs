// A finished workout goes to Strava as text and as a picture.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { init, lastCopied, rec } from './share.mjs';
import { shots } from './use.mjs';

const DAY = 864e5;
const sets = (n, kg, reps, more = {}) => Array.from({ length: n }, () => ({ kg, n: reps, rir: 2, done: 1, ...more }));
const workout = (id, name, days, ...items) => {
  const start = Date.now() - days * DAY - 36e5;
  return rec('workout', id, {
    id,
    name,
    start,
    end: start + 52 * 6e4,
    items: items.map(([ex, s], k) => ({ id: `${id}${k}`, ex, sets: s })),
  });
};
const PUSH = workout(
  'push',
  'Push day',
  0,
  ['bench-press', [...sets(3, 60, 8), ...sets(1, 50, 12)]],
  ['lateral-raise', sets(3, 8, 12)],
  ['plank', sets(2, 0, 45)],
);
/** Others, only to look at: PICTURES=all. */
const MORE = [
  workout(
    'legs',
    'Legs',
    1,
    ['back-squat', sets(5, 100, 5)],
    ['romanian-deadlift', sets(4, 80, 8)],
    ['seated-calf-raise', sets(4, 40, 12)],
  ),
  workout(
    'pull',
    'Back and biceps',
    2,
    ['pull-up', sets(4, 0, 8)],
    ['seated-cable-row', sets(4, 50, 10)],
    ['dumbbell-curl', sets(3, 12, 10)],
  ),
  workout('arms', 'Only biceps, on a day with a really long name', 3, ['dumbbell-curl', sets(5, 12, 10)]),
  workout(
    'all',
    'Whole body',
    4,
    ['back-squat', sets(4, 100, 5)],
    ['bench-press', sets(4, 70, 6)],
    ['barbell-row', sets(4, 60, 8)],
    ['seated-calf-raise', sets(4, 40, 12)],
  ),
  workout('glutes', 'Glutes and hamstrings', 5, ['barbell-hip-thrust', sets(4, 100, 8)], ['lying-leg-curl', sets(4, 40, 10)]),
];
const all = process.env.PICTURES ? MORE : [];
/** The picture as it can be shared. */
const picture = async page => {
  await page.locator('.layer:not(.below) .dock .btn.main:enabled').waitFor({ timeout: 30000 });
  return page
    .locator('.shared canvas')
    .evaluate(c => ({ size: [c.width, c.height], data: c.toDataURL('image/jpeg', 0.9).split(',')[1] }));
};
export const STRAVA = {
  'a workout to share: the sets as text, a picture from both sides or one, and both at the end of every workout': [
    { init, storage: Object.fromEntries([PUSH, ...all]) },
    async ({ page, top, sheet, press, tab, look, words, back, next }) => {
      const keep = async name => {
        const { size, data } = await picture(page);
        assert.deepEqual(size, [1080, 1350]);
        writeFileSync(join(shots, `strava-${name}.jpg`), Buffer.from(data, 'base64'));
        return data;
      };
      await tab('history');
      for (const [k, id] of ['push', ...(all.length ? ['legs', 'pull', 'arms', 'all', 'glutes'] : [])].entries()) {
        await top.locator('.rows .row-main').nth(k).click();
        await press('send.share');
        await press('share.picture', {}, false);
        const both = await keep(id);
        if (k === 0) {
          await look('strava-picture');
          assert.equal(await top.getByRole('group', { name: words('picture.how_close') }).count(), 0, 'not for both sides');
          const all = [both];
          for (const [key, name] of [
            ['front', 'front'],
            ['near', 'front-near'],
            ['back', 'back'],
            ['whole', 'back-whole'],
            ['front', 'front-again'],
          ]) {
            const was = await page.evaluate(() => {
              window.was = document.querySelector('.shared canvas');
              return !!window.was;
            });
            assert.ok(was);
            await press(`picture.${key}`);
            await page.waitForFunction(() => document.querySelector('.shared canvas') !== window.was);
            all.push(await keep(`${id}-${name}`));
            await look(`strava-picture-${name}`);
          }
          assert.equal(new Set(all.slice(0, 5)).size, 5, 'every choice is another picture');
          assert.equal(all[5], all[1], 'the same choice is the same picture');
          await back();
          await press('share.picture', {}, false);
          await picture(page);
          assert.equal(await top.getByRole('button', { name: words('picture.front') }).getAttribute('aria-pressed'), 'true');
          await press('picture.both');
        }
        await back();
        await page.locator('.figure canvas').waitFor();
        if (k === 0) {
          await press('share.text', {}, false);
          const [day, ...rest] = (await lastCopied(page)).split('\n');
          assert.equal(day, '3x8 Barbell Bench press 60 kg');
          assert.deepEqual(rest, ['1x12 Barbell Bench press 50 kg', '3x12 Dumbbell lateral raise 8 kg', '2x45 seconds Plank']);
          await sheet.getByText(words('share.where')).waitFor();
          await look('strava-copied');
        }
        await back();
        await back();
      }
      const finish = async () => {
        await tab('home');
        await press('home.start_empty');
        await top.locator('input[type=search]').fill('push-up');
        await top.locator('.rows .pick').first().click();
        await next();
        await press('all_done');
        await press('finish.short');
        await page.waitForTimeout(300);
        if (await page.locator('.sheet').count()) await page.locator('.sheet .btn.main').click();
        await page.getByRole('button', { name: words('close') }).waitFor();
        await press('send.share');
        await look('strava-after');
        await back();
        await press('close');
      };
      await finish();
    },
  ],
  'a workout to share, Czech, dark, small phone': [
    { init, locale: 'cs-CZ', dark: true, width: 340, height: 640, storage: Object.fromEntries([PUSH]) },
    async ({ page, top, press, tab, look }) => {
      await tab('history');
      await top.locator('.rows .row-main').first().click();
      await press('send.share');
      await press('share.text', {}, false);
      assert.match(await lastCopied(page), /^3x8 Barbell Bench press 60 kg\n/);
      await page.locator('.toast').waitFor({ state: 'detached' });
      await look('copied');
      await press('share.picture', {}, false);
      await picture(page);
      await look('picture');
      await press('picture.back');
      await press('picture.near');
      await picture(page);
      await look('picture-back');
    },
  ],
};
