// Uses the built app the way a person does, in a phone-sized Chromium: npm run test:ui [words of a scenario], or list for their names.
// AGAIN=1 gives those that failed a second try, one after the other: for computers that are slow or busy, such as GitHub's.
// SLOW=4 waits four times as long for anything, AT_ONCE=2 walks with two browsers instead of three, PART=1/3 takes every third walk.
// Every step is checked for what must never show: text off the side, raw keys, empty blanks, errors. Pictures go to /tmp or SHOTS.

import './moved-day.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stored } from '../stored.mjs';
import { BANDS } from './bands.mjs';
import { CARE } from './care.mjs';
import { CLOSER } from './closer.mjs';
import { EDITING } from './editing.mjs';
import { FACES } from './faces.mjs';
import { FINISHED } from './finished.mjs';
import { FOCUS } from './focus.mjs';
import { GYMS } from './gyms.mjs';
import { hall } from './hall.mjs';
import { HURTS } from './hurts.mjs';
import { IPHONE } from './iphone.mjs';
import { LETTERS } from './letters.mjs';
import { serve } from './lib.mjs';
import { LOADING } from './loading.mjs';
import { ACCENT } from './look.mjs';
import { SHIFT, shift } from './moved-day.mjs';
import { OWN } from './own.mjs';
import { PLANTED } from './planted.mjs';
import { PLANTED_GYM } from './planted-gym.mjs';
import { QUICK } from './quick.mjs';
import { REPORTS } from './reports.mjs';
import { RUNNING } from './running.mjs';
import { SETTINGS } from './settings.mjs';
import { rec, SHARE } from './share.mjs';
import { SPARE } from './spare.mjs';
import { START } from './start.mjs';
import { STAYS } from './stays.mjs';
import { STRAVA } from './strava.mjs';
import { TRY } from './try.mjs';
import { TURNS } from './turns.mjs';
import { UNKNOWN } from './unknown.mjs';
import { open, shots } from './use.mjs';
import { VARIANTS } from './variants.mjs';
import { WANTED } from './wanted.mjs';
import { WEIGH } from './weigh.mjs';
import { WIDE } from './wide.mjs';
import { WORKSHOP } from './workshop.mjs';

const set = (kg, n) => ({ kg, n, done: 1 });
const DAY = 864e5;
const old = {
  v: 1,
  settings: { bodyKg: 77, theme: 'dark' },
  sampleFrom: null,
  mine: [
    {
      id: 'w1',
      name: 'My old legs',
      start: Date.now() - 2 * DAY,
      end: Date.now() - 2 * DAY + 36e5,
      gym: 'hall',
      items: [{ id: 'i1', ex: 'back-squat', sets: [set(92.5, 7)] }],
    },
  ],
  templates: [{ id: 't1', name: 'My old plan', items: [{ ex: 'pull-up', sets: 4 }] }],
  favourites: ['pull-up'],
  notes: { 'back-squat': 'Belt on' },
  gyms: [hall()],
  gymId: 'hall',
  draft: null,
  live: null,
};

/** Two fingers on the figure, this far from its middle at the start and at the end, in parts of its width. */
async function pinch(page, box, from, to) {
  const fingers = await page.context().newCDPSession(page);
  const send = (type, off) =>
    fingers.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        off === undefined
          ? []
          : [-1, 1].map((k, id) => ({ id, x: box.x + box.width * (0.5 + k * off), y: box.y + box.height * 0.5 })),
    });
  await send('touchStart', from);
  for (let k = 1; k <= 6; k++) await send('touchMove', from + ((to - from) * k) / 6);
  await send('touchEnd');
  await fingers.detach();
}
/** Every screen once, with data in it. */
const everyScreen = o => async x => {
  const { page, top, sheet, look, press, tab, back, next } = x;
  await look('first-start');
  // Ready-made templates bring no workouts with them.
  await press('ready');
  await look('ready-made');
  await top.locator('.rows .pick').nth(0).click();
  // A tap on the words does the same as the plus, and opens what was added.
  await top.locator('.rows .row-main').nth(3).click();
  await look('ready-made-added');
  await press('undo');
  await top.locator('.rows .row-main').nth(0).click();
  await top.locator('.rows .pick').nth(0).waitFor({ state: 'detached' });
  await look('ready-made-opened');
  await back();
  assert.equal(await top.locator('.rows .pick[aria-pressed=true]').count(), 1);
  await back();
  assert.equal(await top.locator('.home .rows li').count(), 1);
  await tab('history');
  assert.equal(await top.locator('.rows li').count(), 0);
  await tab('library');
  await press('ready');
  await top.locator('.rows .pick[aria-pressed=true]').click();
  await back();
  await tab('home');
  await press('sample.show');
  await look('home');
  await press('week');
  await look('week');
  await back();
  await press('muscles');
  await look('muscles');
  await back();
  await press('settings');
  await look('settings');
  for (const [key, name] of [
    ['settings.training', 'training'],
    ['settings.look', 'look'],
    ['settings.language', 'language'],
    ['data', 'data'],
  ]) {
    await press(key, {}, false);
    await look(name);
    await back();
  }
  await press('settings.style', {}, false);
  await page.waitForTimeout(900);
  await look('style');
  await back();
  await back();
  await tab('you');
  await look('you');
  await press('files', {}, false);
  await look('files');
  await back();
  await press('help', {}, false);
  await look('help');
  await press('credits');
  await look('credits');
  await press('licences');
  const map = top.locator('.licences summary', { hasText: /^maplibre-gl \d/ });
  await map.waitFor();
  await look('licences');
  await map.click();
  await top.locator('.licences details[open] pre', { hasText: 'Redistributions in binary form' }).waitFor();
  await look('licence');
  await back();
  await back();
  await back();
  await press('account', {}, false);
  await look('account');
  await back();
  await tab('body');
  await page.waitForTimeout(1200);
  await look('body');
  await tab('home');
  await top.locator('img.portrait').waitFor();
  await look('home-with-body');
  await tab('history');
  await look('history');
  await top.locator('.rows .row-main').first().click();
  await page.waitForTimeout(700);
  await look('past');
  // Nothing can be started from a made-up workout.
  assert.equal(await top.locator('.dock').count(), 0);
  await back();
  await tab('library');
  await look('no-templates');
  await press('template.new');
  await look('empty-template');
  await press('plan.add');
  await look('pick-for-a-template');
  for (const i of [1, 4]) await top.locator('.rows .pick').nth(i).click();
  await next();
  await look('new-template');
  // Swapped where it stands, and Undo brings it back.
  const planned = () => top.locator('.row-main .name b').allInnerTexts();
  const before = await planned();
  await top.locator('.rows .icon-btn, .icon-btn[aria-haspopup]').first().click();
  await look('planned');
  await press('more.swap');
  await look('swap-in-a-template');
  await top.locator('.rows .pick').first().click();
  await page.waitForTimeout(200);
  await look('swapped-in-a-template');
  const after = await planned();
  assert.notEqual(after[0], before[0]);
  assert.deepEqual(after.slice(1), before.slice(1));
  await press('undo');
  assert.deepEqual(await planned(), before);
  await back();
  await page.waitForTimeout(80);
  if (await page.locator('.sheet').count()) {
    await look('save-changes');
    await press('leave.drop');
  }
  await press('exercises');
  await look('exercises');
  await top.locator('.rows .row-main').nth(3).click();
  await page.waitForTimeout(900);
  await look('exercise');
  await press('origin.open');
  await look('origin');
  await back();
  await back();
  await tab('gym');
  await look('no-gym-yet');
  assert.equal(await page.getByRole('radio').count(), 0, 'the app brings no gym along');
  await press('gyms.add');
  await look('new-gym');
  await sheet.locator('input').first().fill(o.gym);
  await press('gym.add');
  await look('own-gym');
  await press('rename');
  await look('rename-gym');
  await back();
  await tab('home');
  await x.begin(3);
  await look('workout');
  await top.locator('button.value').first().click();
  await look('keypad');
  for (const k of ['4', '0']) await page.locator('.keys button', { hasText: k }).first().click();
  await sheet.locator('.btn.main').click();
  await next();
  await look('after-a-set');
  await top.locator('.strip-end').first().click();
  await look('order');
  await back();
  await page.waitForTimeout(80);
  for (const what of ['more.join', 'more.target_add', 'more.note_add', 'more.swap']) {
    await top.locator('.lift-head .icon-btn').last().click();
    await look('more');
    await press(what);
    await look(what);
    await back();
    await page.waitForTimeout(80);
    if (await page.locator('.sheet').count()) await back();
  }
  await press('finish.short');
  await look('finish');
  await sheet.locator('.btn.main').click();
  await page.waitForTimeout(700);
  await look('summary');
};

/** Switched off in src/config.ts, the build has no such page. */
const hasWorkshop = readdirSync(new URL(`../../${process.env.DIST ?? 'dist'}`, import.meta.url)).some(f =>
  f.startsWith('workshop-'),
);
const SCENARIOS = {
  ...ACCENT,
  ...VARIANTS,
  ...WANTED,
  ...REPORTS,
  ...PLANTED,
  ...PLANTED_GYM,
  ...RUNNING,
  ...GYMS,
  ...CARE,
  ...UNKNOWN,
  ...HURTS,
  ...FOCUS,
  ...BANDS,
  ...QUICK,
  ...EDITING,
  ...START,
  ...FINISHED,
  ...TRY,
  ...WEIGH,
  ...OWN,
  ...LOADING,
  ...FACES,
  ...SETTINGS,
  ...SHARE,
  ...SPARE,
  ...IPHONE,
  ...STRAVA,
  ...CLOSER,
  ...STAYS,
  ...TURNS,
  ...LETTERS,
  ...WIDE,
  'every screen on an upright tablet': [{ mouse: true, width: 820, height: 1180, dark: true }, everyScreen({ gym: 'My house' })],
  ...(hasWorkshop ? WORKSHOP : {}),
  'every screen, English, light': [{}, everyScreen({ gym: 'My house' })],
  'every screen, Czech, dark, small phone': [
    { locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    everyScreen({ gym: 'Doma' }),
  ],
  'what was logged before is still there': [
    { storage: stored(old) },
    async ({ page, look, tab, press, top, reload, words }) => {
      const check = async when => {
        await tab('history');
        await page.getByText('My old legs').first().waitFor();
        await look(`history-${when}`);
        await top.locator('.rows .row-main').first().click();
        await page.getByText('92.5').first().waitFor();
        await page.goBack();
        await tab('library');
        await page.getByText('My old plan').first().waitFor();
        await look(`library-${when}`);
      };
      await check('first');
      await reload();
      await check('again');
      await tab('home');
      await tab('you');
      await press('weigh.title', {}, false);
      assert.equal(await top.getByLabel(words('settings.body_weight')).first().inputValue(), '77');
    },
  ],
  'a running workout survives a reload, and is saved once': [
    {},
    async ({ page, look, tab, top, begin, next, press, reload, sheet, words }) => {
      await begin(2);
      await top.locator('button.value').first().click();
      for (const k of ['5', '5']) await page.locator('.keys button', { hasText: k }).first().click();
      await sheet.locator('.btn.main').click();
      await next();
      await reload();
      await look('after-reload');
      await page
        .getByRole('button', { name: words('running.continue') })
        .first()
        .click();
      await look('continued');
      assert.match(await top.innerText(), /55/);
      await press('finish.short');
      await press('finish.save', { n: 1 });
      await page.waitForTimeout(300);
      await top.locator('.dock .btn.main').first().click();
      await reload();
      await tab('history');
      assert.equal(await top.locator('.rows .row-main').count(), 1);
      await look('history');
    },
  ],
  'templates and past workouts: start at once, add with undo, tick with undo, fill in a day': [
    { storage: stored(old) },
    async ({ page, look, tab, press, top, sheet, next, words }) => {
      const strip = () => page.locator('.strip button').count();
      // Play starts it, without the plan in between.
      await press('home.start_now', { name: 'My old plan' });
      await top.locator('button.value').first().waitFor();
      await page.goBack();
      assert.equal(await page.getByRole('button', { name: words('home.add_template', { name: 'My old plan' }) }).count(), 0);
      await page.locator('.running').click();
      await press('finish.short');
      await press('finish.close');
      // While another workout runs, it can be added to it.
      await press('home.start_empty');
      await top.locator('input[type=search]').fill('push-up');
      await top.locator('.rows .pick').first().click();
      await next();
      const before = await strip();
      await page.goBack();
      await press('home.add_template', { name: 'My old plan' });
      await page.locator('.toast').waitFor();
      assert.ok((await strip()) > before);
      await look('added');
      await press('undo');
      assert.equal(await strip(), before);
      // All sets at once, and back.
      if (await page.getByRole('button', { name: words('all_done') }).count()) {
        await press('all_done');
        await page.locator('.toast').waitFor();
        await look('ticked');
        await press('undo');
        assert.equal(await top.locator('.sets i.tick:not(.open)').count(), 0);
        await press('all_done');
      } else await next();
      await press('finish.short');
      await page.waitForTimeout(200);
      if (await sheet.count()) await sheet.locator('.btn.main').click();
      await page.waitForTimeout(300);
      // Close always ends on Home, wherever the workout was started from.
      await press('close');
      await page.getByText(words('home.start')).first().waitFor();
      // A forgotten day is filled from a template.
      await tab('history');
      await press('history.earlier');
      await top.locator('.cal button:not(.on)').first().click();
      await look('empty-day');
      await top.locator('.rows .row-main').first().click();
      await look('filled-day');
      await next();
      await press('dock.all_done', { n: 3 }).catch(() => next());
      await look('filled-in');
    },
  ],
  'deleting a workout can be taken back, now and later': [
    { storage: stored(old) },
    async ({ page, look, tab, press, top, saw, reload, words }) => {
      await tab('history');
      await top.locator('.rows .row-main').first().click();
      await press('history.delete');
      await page.locator('.toast').waitFor();
      await look('deleted');
      await press('undo');
      await page.getByText('My old legs').first().waitFor();
      if (!(await page.getByRole('button', { name: words('history.delete') }).count()))
        await top.locator('.rows .row-main').first().click();
      await press('history.delete');
      await reload();
      await tab('history');
      await press('data.deleted');
      await look('deleted-ones');
      await press('data.bring_back');
      await saw('data.none_deleted');
      await page.goBack();
      await tab('history');
      await page.getByText('My old legs').first().waitFor();
    },
  ],
  'three years of workouts from another app': [
    { storage: stored(old), width: 340, height: 640, dark: true, locale: 'cs-CZ' },
    async ({ page, look, press, top, saw, reload, tab, words, back }) => {
      const rows = ['Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE'];
      const MANY = 450;
      for (let k = 0; k < MANY; k++) {
        const day = new Date(Date.now() - (5 + 2.4 * k) * DAY).toISOString().slice(0, 10);
        for (const [name, kg] of Object.entries({
          'Squat (Barbell)': 100,
          'Bench Press (Barbell)': 80,
          'Dumbbell Row': 30,
          Running: 0,
        }))
          for (let n = 1; n <= 4; n++) rows.push(`${day} 17:30:00,Full body,1h 2m,${name},${n},${kg},${kg ? 8 : 0},0,0,,,8`);
      }
      // Two sets with help, written as a minus. In the newest workout, so that nothing else changes.
      const first = rows[1].split(',Squat')[0];
      for (const n of [1, 2]) rows.push(`${first},Pull Up,${n},-20,8,0,0,,,8`);
      await tab('you');
      await press('files', {}, false);
      const files = [{ name: 'strong.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n')) }];
      const choose = async () => {
        await page.locator('input[type=file][multiple]').setInputFiles(files);
        await saw('load.known');
      };
      await choose();
      await saw('load.minus', { what: 'Shyby nadhmatem, s dopomocí stroje' });
      await look('found');
      // One exercise by a guess, the other one stays out.
      await top.locator('.guesses button').first().click();
      await top
        .locator('li', { hasText: 'Running' })
        .getByRole('button', { name: words('load.pick') })
        .click();
      await look('pick-one');
      await page.goBack();
      await look('answered');
      const add = async () => {
        const from = Date.now();
        await press('load.add', { n: MANY });
        await saw('load.added', { n: MANY });
        assert.ok(Date.now() - from < 2500, 'adding takes too long');
      };
      await add();
      await look('history');
      await press('undo');
      assert.equal(await top.locator('.rows .row-main').count(), 1);
      await tab('you');
      await press('files', {}, false);
      await choose();
      await top.locator('.guesses button').first().click();
      await add();
      await page.waitForTimeout(600);
      await reload();
      await tab('body');
      await page.waitForTimeout(900);
      await tab('history');
      assert.ok((await top.locator('.rows .row-main').count()) > 5);
      await look('after-restart');
      // The two long lists, on a processor four times slower than this one. Sorting them once took 4 seconds on a laptop.
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await cdp.send('Performance.enable');
      const spent = async () =>
        Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value * 1000]));
      const opens = async (what, open) => {
        // What the step before left to do does not count.
        await page.evaluate(() => new Promise(r => requestIdleCallback(r, { timeout: 5000 })));
        const before = await spent();
        const from = Date.now();
        await open();
        await top.locator('.rows li').nth(40).waitFor({ state: 'attached' });
        const ms = Date.now() - from;
        const after = await spent();
        const part = k => Math.round(after[`${k}Duration`] - before[`${k}Duration`]);
        // The same sum everywhere tells a busy computer from a slow list: about 340 ms where the lists take 150.
        const sum = await page.evaluate(() => {
          const t = performance.now();
          let n = 0;
          for (let i = 1; i < 1e7; i++) n += Math.sqrt(i) % 3;
          return n && Math.round(performance.now() - t);
        });
        console.log(
          `        ${what}: ${ms} ms, scripts ${part('Script')}, styles ${part('RecalcStyle')}, layout ${part('Layout')}, fixed sum ${sum}`,
        );
        assert.ok(ms < 1500, `${what} took ${ms} ms to open, a fixed sum ${sum} ms`);
      };
      await tab('library');
      await opens('the exercises', () =>
        top
          .getByRole('button', { name: new RegExp(`^${words('exercises')}`) })
          .first()
          .click(),
      );
      // The answer given for the first file is remembered.
      await tab('you');
      await press('files', {}, false);
      await choose();
      assert.equal(await page.getByText(words('load.unknown')).count(), 1); // running
      assert.equal(await top.locator('.guesses').count(), 0);
      await back();
      await back();
      await tab('home');
      await opens('the picker', () => press('home.start_empty'));
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      // A version with a name of its own can be picked although the plain exercise was done many times.
      await top.locator('input[type=search]').fill('front squat');
      const front = top.locator('.finder .rows li', { hasText: 'vpředu na ramenou' });
      await front.locator('.pick').click();
      assert.equal(await front.locator('.pick').getAttribute('aria-pressed'), 'true');
      await look('front-squat');
      await top.locator('.dock .btn').click();
      await top.locator('.btn.variant', { hasText: 'Vpředu na ramenou' }).waitFor();
      await look('front-squat-added');
    },
  ],
  'a short week, an easier week and the parts of a muscle': [
    {
      storage: {
        ...stored({
          ...old,
          mine: [
            {
              ...old.mine[0],
              items: [
                { id: 'i1', ex: 'leg-press', sets: [set(140, 10), set(140, 10), set(140, 10)] },
                { id: 'i2', ex: 'leg-extension', sets: [set(50, 12)] },
                { id: 'i3', ex: 'seated-calf-raise', sets: [set(40, 12), set(40, 12)] },
              ],
            },
          ],
          templates: [
            { id: 't1', name: 'My old plan', items: [{ ex: 'bench-press', sets: 4, target: { kg: [60, 70], n: [6, 8] } }] },
          ],
        }),
      },
    },
    async ({ page, look, press, tab, top, back, next, words }) => {
      await press('week');
      await look('easier-ways');
      await press('week.kg', {}, false);
      await look('lighter-week');
      await press('week');
      await press('week.easier_end', {}, false);
      await press('week');
      await press('week.sets', {}, false);
      await look('easier-week');
      await press('week');
      await press('week.short', {}, false);
      await look('short-week');
      assert.equal(await top.locator('.rows li, .plan li').count(), 6);
      await back();
      // Four sets in the template are two now, and the line about safety stands there once.
      await press('home.start_now', { name: 'My old plan' });
      await look('barbell-first-time');
      assert.equal(await top.locator('.sets > li').count(), 2);
      assert.equal(await top.getByText('Collars on', { exact: false }).count(), 1);
      // The lower planned weight stands there and says whose it is, until a set is done.
      assert.equal(await top.locator('.value.idea').innerText(), '60');
      assert.equal(await top.getByText(words('recommended.title')).count(), 1);
      assert.equal(await top.locator('.set-row', { hasText: words('recommended.short') }).count(), 1);
      await next();
      assert.equal(await top.getByText(words('recommended.title')).count(), 0);
      await next();
      assert.equal(await top.getByText('Collars on', { exact: false }).count(), 0);
      await back();
      await tab('body');
      await page.waitForTimeout(1200);
      assert.equal(await top.locator('.bars .half').count(), 2, 'quads across the hip, upper calf');
      await top.locator('.bars button', { hasText: 'Quads' }).click();
      await look('quads-in-parts');
    },
  ],
  'a plan for two goals is changed by hand and saved as templates': [
    {},
    async ({ page, look, press, tab, top, back }) => {
      const goal = name => top.locator('.chips').first().getByRole('button', { name }).click();
      const pick = name => top.locator('.seg').getByRole('button', { name, exact: true }).click();
      await tab('library');
      await press('plans');
      // Health is there to begin with: the same workout twice, so one template.
      await top.getByRole('button', { name: 'Save as 1 template' }).waitFor();
      await goal('Running');
      await goal('Build muscle');
      await goal('Health');
      await pick('4');
      await pick('75');
      await look('plan-for-two-goals');
      await top.getByText('Every muscle reaches its mark.').waitFor();
      assert.equal(await top.locator('.note').count(), 1, 'where the two goals meet');
      const rows = top.locator('.rows > li');
      const count = await rows.count();
      await press('plan.set_less', { what: 'Bench press' });
      await top.getByText(/below (its|their) mark/).waitFor();
      await rows.nth(1).locator('.row-main').click();
      await look('plan-swap');
      const was = await rows.nth(1).locator('.row-main b').innerText();
      await rows.nth(1).locator('.chips button').first().click();
      assert.notEqual(await rows.nth(1).locator('.row-main b').innerText(), was);
      await press('undo');
      assert.equal(await rows.nth(1).locator('.row-main b').innerText(), was);
      // A look at an exercise loses nothing.
      await rows.nth(1).locator('.row-main').click();
      await press('plans.look');
      await back();
      assert.match(await rows.first().innerText(), /3 sets/);
      // Another wish makes a new plan, and the changed one can be brought back.
      await pick('60');
      await press('undo');
      assert.match(await rows.first().innerText(), /3 sets/);
      assert.equal(await rows.count(), count);
      await top.getByRole('button', { name: 'Save as 4 templates' }).click();
      assert.equal(await top.locator('.rows > li').count(), 4);
      await press('undo');
      assert.equal(await top.locator('.rows > li').count(), 0);
      assert.equal(await page.locator('.toast').count(), 0);
    },
  ],
  'plans and ready templates take only what the gym has, and anything on request': [
    {
      storage: {
        ...stored({
          ...old,
          gyms: [{ id: 'garage', name: 'Garage', private: true, answers: { dumbbells: 'here', bench: 'here' }, bars: 20 }],
          gymId: 'garage',
        }),
      },
    },
    async ({ look, press, tab, top, back, words }) => {
      const only = () => top.getByText(words('plans.only_here'), { exact: true });
      const rows = top.locator('.rows > li');
      const text = () => top.locator('.rows').first().innerText();
      await tab('library');
      await press('plans');
      await top.getByText('Garage').waitFor();
      await top.getByText('Instead of Back squat').waitFor();
      await top.getByText(/exercises chosen for what this gym has/).waitFor();
      await look('plan-for-my-gym');
      assert.equal(await top.locator('.rows .warn-text').count(), 0, 'nothing impossible');
      // Without the offer everything is used, and what is not possible here says so.
      await only().click();
      assert.match(await text(), /Back squat/);
      await top.getByText(/not possible here/).waitFor();
      await look('plan-for-any-gym');
      const lacking = await top.locator('.rows .warn-text').count();
      await press('plans.fit');
      assert.equal(await top.locator('.rows .warn-text').count(), 0, 'swapped for what is here');
      await top.getByText('Instead of Lat pulldown').scrollIntoViewIfNeeded();
      await look('plan-swapped-in');
      await press('undo');
      assert.equal(await top.locator('.rows .warn-text').count(), lacking);
      // A plan changed by hand is kept when the switch moves.
      await press('plan.set_more', { what: 'Back squat' });
      const mine = await rows.first().innerText();
      await only().click();
      assert.equal(await rows.first().innerText(), mine);
      await back();
      await press('ready');
      const row = top.locator('.rows > li').first();
      await row.getByText(/swapped for what this gym has/).waitFor();
      const shown = await row.locator('small').nth(1).innerText();
      assert.match(shown, /Goblet squat/i);
      await look('ready-for-my-gym');
      await row.locator('.pick').click();
      // What was added is what was shown, and the switch does not change it afterwards.
      await only().click();
      assert.equal(await row.locator('small').nth(1).innerText(), shown);
      assert.match(await rows.nth(1).innerText(), /Bench press/);
    },
  ],
  'a gym with bands alone: what is left out is said, in Czech': [
    {
      locale: 'cs-CZ',
      storage: {
        ...stored({
          ...old,
          gyms: [{ id: 'hotel', name: 'Hotel', private: true, answers: { band: 'here' }, bars: 20 }],
          gymId: 'hotel',
        }),
      },
    },
    async ({ look, press, tab, top, back, saw, words }) => {
      const said = key => top.getByText(words(key, { what: '' }).trim()).first();
      await tab('library');
      await press('plans');
      await top.getByRole('button', { name: words('goal.muscle') }).click();
      await said('plans.nothing').scrollIntoViewIfNeeded();
      await look('left-out');
      await back();
      await press('ready');
      await said('plans.none_close').scrollIntoViewIfNeeded();
      await look('nothing-close');
      await saw('ready');
    },
  ],
  'without a gym a plan uses everything and says how to change that': [
    { storage: { ...stored({ ...old, gymId: '' }) } },
    async ({ look, press, tab, top, sheet, words }) => {
      await tab('library');
      await press('plans');
      await top.getByText(words('plans.no_gym')).waitFor();
      assert.equal(await top.getByText(words('plans.only_here'), { exact: true }).count(), 0);
      await look('plan-without-a-gym');
      await top.getByText(words('plans.any_gym')).click();
      // Chosen right here, and the plan follows.
      await sheet.getByText('Iron Hall').click();
      await top.getByText('Instead of Seated cable row').waitFor();
      await look('plan-after-choosing');
    },
  ],
  'the body: what was trained, what got stronger, and a picture of it': [
    {
      storage: {
        ...stored({
          ...old,
          mine: Array.from({ length: 39 }, (_, k) => {
            const back = 1 + Math.round((38 - k) * 2.33);
            const kg = (first, gain) => first + gain * k + [0, 2, -1, 1, -2][k % 5];
            const three = (ex, w) => ({ id: `${ex}${k}`, ex, sets: [1, 2, 3].map(() => ({ ...set(w, 8), rir: 2 })) });
            return {
              ...old.mine[0],
              id: `d${k}`,
              name: 'Day',
              start: Date.now() - back * DAY,
              end: Date.now() - back * DAY + 36e5,
              items: [
                k % 2 ? three('bench-press', kg(80, 0)) : three('back-squat', kg(100, 0.5)),
                three('barbell-row', kg(70, 0.02)),
              ],
            };
          }),
        }),
      },
      dark: true,
    },
    async ({ words, page, top, sheet, look, press, tab, back, saw }) => {
      await tab('body');
      await top.locator('.figure canvas').waitFor();
      await page.waitForTimeout(1500);
      await look('trained');
      assert.equal(await top.locator('.sums button').count(), 3);
      const sum = () => top.locator('.sums [aria-pressed=true]').textContent();
      const now = await sum();
      await press('history.earlier');
      assert.notEqual(await sum(), now);
      await look('a-month-back');
      await press('history.later');
      assert.equal(await sum(), now);
      // Two bodies stand still under a finger that goes over them.
      const canvas = () => top.locator('.figure canvas');
      const box = await canvas().boundingBox();
      const tool = name => top.locator('.figure-tools').getByRole('button', { name, exact: true });
      const at = (x, y) => [box.x + box.width * x, box.y + box.height * y];
      // The picture once it has stopped changing. A busy computer needs longer for the last details.
      const settled = async () => {
        let shot = await canvas().screenshot();
        for (let n = 0; n < 40; n++) {
          await page.waitForTimeout(300);
          const next = await canvas().screenshot();
          if (next.equals(shot)) return next;
          shot = next;
        }
        assert.fail('the picture never comes to rest');
      };
      const still = await settled();
      await page.mouse.move(...at(0.3, 0.5));
      await page.mouse.down();
      await page.mouse.move(...at(0.6, 0.4), { steps: 5 });
      await page.mouse.up();
      assert.ok(still.equals(await settled()), 'the two bodies have moved');
      // The second body is the one from behind. That one fills the screen then.
      await page.mouse.click(...at(0.71, 0.42));
      await tool('Other side').waitFor();
      await page.waitForTimeout(700);
      const whole = await canvas().boundingBox();
      const { width, height } = page.viewportSize();
      assert.ok(whole.width === width && whole.height > 0.9 * height, 'the body does not have the full screen');
      assert.equal(await top.locator('.tag').isVisible(), false, 'the first tap only opens it');
      await look('full-nothing-picked');
      await page.mouse.click(whole.x + whole.width * 0.53, whole.y + whole.height * 0.4);
      await page.waitForTimeout(700);
      const name = await top.locator('.tag b').textContent();
      assert.match(name, /Lower back|Lats|Upper back|Mid back|Traps/);
      assert.ok(await top.locator('.use').textContent());
      await look('full');
      assert.equal(await tool('Whole view').count(), 0);
      // Fingers go through the name, so that two of them zoom anywhere, and a tap on it changes nothing.
      const tag = await top.locator('.tag').boundingBox();
      const onName = [tag.x + 20, tag.y + tag.height / 2];
      assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).tagName, onName), 'CANVAS');
      await page.mouse.click(...onName);
      await page.waitForTimeout(400);
      assert.equal(await top.locator('.tag b').textContent(), name);
      await pinch(page, whole, 0.1, 0.3);
      await tool('Whole view').waitFor();
      await look('full-close');
      await tool('Other side').click();
      await page.waitForTimeout(900);
      await look('full-other-side');
      await tool('Whole view').click();
      await tool('Whole view').waitFor({ state: 'detached' });
      // It is farther away now, but still on the side it was turned to. Out of sight, the muscle has its name above.
      await page.waitForTimeout(700);
      assert.equal(await top.locator('.tag').isVisible(), false);
      assert.equal((await top.locator('.use b').textContent()).trim(), name);
      await look('full-turned');
      await tool('Other side').click();
      await page.waitForTimeout(900);
      assert.equal(await top.locator('.tag b').textContent(), name);
      assert.ok(await top.locator('.tag').isVisible());
      assert.equal(await tool('Whole view').count(), 0);
      // The muscle stays picked on the tab, with its sets.
      await press('body.sets');
      await top.locator('.picked.one').waitFor();
      assert.equal(await top.locator('.picked.one h2').textContent(), name);
      await look('muscle');
      // Two fingers open a body too, one of them on each body. Back leads to the tab.
      await tool('Full screen').waitFor();
      await pinch(page, box, 0.12, 0.35);
      await tool('Whole view').waitFor();
      await press('body.stronger');
      await look('full-stronger');
      await press('body.trained');
      await page.goBack();
      await tool('Full screen').waitFor();
      await press('body.is_stronger');
      await look('muscle-stronger');
      await press('body.all_muscles');
      await page.waitForTimeout(500);
      await look('stronger');
      assert.equal((await top.locator('.tiles b.up').count()) > 0, true);
      const risen = top.locator('.lifts section, section.lifts').first();
      assert.match(await risen.textContent(), /Clearly stronger.*Back squat/);
      await risen.locator('.lift-row').first().click();
      await saw('strong.rises');
      await press('strong.percent');
      await look('lift-open');
      await press('picture.share');
      const src = () => sheet.locator('img.shared').getAttribute('src');
      await sheet.locator('img.shared').waitFor();
      await look('picture');
      const first = await src();
      await press('picture.percent');
      await page.waitForFunction(old => document.querySelector('img.shared').src !== old, first);
      await press('picture.lifts');
      await page.waitForTimeout(400);
      await look('picture-without-lifts');
      // Old browsers do not tell Playwright of a download.
      const file = process.env.BROWSER ? null : page.waitForEvent('download');
      await press('save');
      if (file) assert.match((await file).suggestedFilename(), /^svalo-stronger-\d{4}-\d\d-\d\d-\d{6}\.jpg$/);
      await saw('picture.saved');
      await back();
      // Tapped in the same moment as the tab opens, before the figure has a size.
      await tab('history');
      await page.evaluate(
        ([body, share]) => {
          const named = (from, name) => [...document.querySelectorAll(from)].find(b => b.textContent.trim() === name);
          const wait = new MutationObserver(() => {
            const b = named('.body-screen button', share);
            if (!b) return;
            wait.disconnect();
            b.click();
          });
          wait.observe(document.body, { childList: true, subtree: true });
          named('nav button, nav a', body).click();
        },
        [words('tab.body'), words('picture.share')],
      );
      await sheet.locator('img.shared').waitFor();
      await back();
      for (const p of ['workout', 'week', 'year']) {
        await press('body.trained');
        await press(`period.${p}`);
        await look(p);
      }
      await tab('history');
      await press('history.earlier');
      const cut = await top.locator('.rows').evaluate(e => e.scrollHeight - e.clientHeight);
      assert.ok(cut < 2, `the list of the month is cut by ${cut} pixels`);
      await look('history');
    },
  ],
  'a fast screen: a moving body is drawn at most 120 times a second, and rests when it stops': [
    {
      storage: stored(old),
      width: 340,
      height: 640,
      // A made-up screen with 240 refreshes a second: every refresh of the real one is one of its own, and the clock goes with it.
      init: () => {
        const real = window.requestAnimationFrame.bind(window);
        const start = performance.now();
        let n = 0;
        let asked = [];
        window.refreshes = () => n;
        performance.now = () => start + (n * 1000) / 240;
        window.requestAnimationFrame = f => asked.push(f) + n * 1000;
        window.cancelAnimationFrame = id => {
          if (Math.floor((id - 1) / 1000) === n) asked[(id - 1) % 1000] = () => {};
        };
        const each = () => {
          n++;
          const now = asked;
          asked = [];
          for (const f of now) f(performance.now());
          real(each);
        };
        real(each);
        // Drawing itself is left out: a computer without a graphics chip would need minutes.
        window.drawn = [];
        const context = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (...a) {
          const gl = context.apply(this, a);
          if (a[0] === 'webgl2' && gl)
            gl.drawElements = () => {
              if (window.drawn.at(-1) !== n) window.drawn.push(n);
            };
          return gl;
        };
      },
    },
    async ({ page, press, tab }) => {
      await tab('body');
      await press('body.full');
      await press('body.turn');
      const passed = async k =>
        page.waitForFunction(to => window.refreshes() > to, k + (await page.evaluate(() => window.refreshes())), {
          timeout: 60000,
        });
      await passed(120);
      const from = await page.evaluate(() => window.drawn.length);
      const at = await page.evaluate(() => window.refreshes());
      await passed(120);
      const [drawn, now] = await page.evaluate(() => [window.drawn.length, window.refreshes()]);
      const share = (drawn - from) / (now - at);
      assert.ok(share > 0.2 && share < 0.55, `${Math.round(share * 240)} pictures a second on a screen of 240 Hz`);
      await press('body.stop');
      await passed(60);
      const still = await page.evaluate(() => window.drawn.length);
      await passed(60);
      assert.equal(await page.evaluate(() => window.drawn.length), still, 'a body that stands still is drawn');
    },
  ],
  'one frame counter, that covers nothing and is right': [
    { storage: stored(old), width: 340, height: 640 },
    async ({ page, look, press, tab, back }) => {
      // Beside the figure without being asked for, nowhere else.
      const counter = page.locator('.fps');
      assert.equal(await counter.isVisible(), false);
      // Counts the pictures of the figure by itself: frames in which something was drawn.
      await page.evaluate(() => {
        window.drawn = [];
        let now = 0;
        const each = at => {
          now = at;
          requestAnimationFrame(each);
        };
        requestAnimationFrame(each);
        const { drawElements } = WebGL2RenderingContext.prototype;
        WebGL2RenderingContext.prototype.drawElements = function (...a) {
          if (window.drawn.at(-1) !== now) window.drawn.push(now);
          return drawElements.apply(this, a);
        };
      });
      await tab('body');
      await press('body.full');
      await press('body.turn');
      await page.waitForFunction(() => /^Figure: \d/.test(document.querySelector('.fps').textContent), null, { timeout: 15000 });
      await page.waitForTimeout(2500);
      // One moment says little when a busy computer draws 5 pictures a second, and taking a picture of the screen holds everything up.
      const compare = () => {
        const box = document.querySelector('.fps');
        if (!/\d fps/.test(box.textContent)) return null; // more than half a second without a picture counts as still
        const under = document.querySelector('.under').getBoundingClientRect();
        const says = Number(/(\d+) fps/.exec(box.textContent)[1]);
        const last = window.drawn.filter(at => at > window.drawn.at(-1) - 1500);
        const real = (1000 * (last.length - 1)) / (last.at(-1) - last[0]);
        return {
          n: document.querySelectorAll('.fps, .meter').length,
          says,
          real,
          clear: box.getBoundingClientRect().bottom <= under.top,
        };
      };
      const all = [];
      for (let k = 0; k < 20 && all.length < 5; k++) {
        const one = await page.evaluate(compare);
        if (one) all.push(one);
        await page.waitForTimeout(500);
      }
      // Several browsers at once on a computer without a graphics chip can be slower than that. Then still is right.
      const lately = await page.evaluate(() => window.drawn.filter(at => at > window.drawn.at(-1) - 8000).length / 8);
      if (!all.length) assert.ok(lately < 3, `it says still, ${lately.toFixed(1)} a second were drawn`);
      if (!all.length) return;
      const got = all.sort((a, b) => a.says / a.real - b.says / b.real)[all.length >> 1];
      await look('body');
      assert.equal(got.n, 1);
      assert.ok(got.clear, 'the counter covers the screen');
      assert.ok(Math.abs(got.says / got.real - 1) < 0.5, `it says ${got.says}, ${got.real.toFixed(1)} were drawn`);
      await press('body.stop');
      await page.waitForFunction(() => document.querySelector('.fps').textContent === 'Figure: still', null, { timeout: 15000 });
      await back();
      await tab('history');
      await page.waitForTimeout(100);
      assert.equal(await counter.isVisible(), false);
      await tab('home');
      await tab('you');
      await press('help', {}, false);
      await press('fps.all');
      await page.waitForFunction(() => /^\d+ fps/.test(document.querySelector('.fps').textContent));
      await look('settings');
      await page.getByRole('button', { name: 'Off', exact: true }).last().click();
      assert.equal(await counter.count(), 0);
      await back();
    },
  ],
  'two tabs, a full phone and a broken screen lose nothing': [
    {
      storage: {
        ...stored({
          ...old,
          templates: [],
          gyms: [{ id: 'odd', name: 'Odd', private: true, answers: {}, bars: 5 }, hall()],
          gymId: 'odd',
        }),
      },
    },
    async ({ page, top, look, press, tab, next, reload, saw, words }) => {
      // A screen that cannot be drawn says so, and the other tabs go on.
      await tab('gym');
      await saw('crash.title');
      await look('broken');
      await tab('home');
      await page.locator('.gym-line .link').click();
      await page.locator('.sheet').getByText('Iron Hall').first().click();
      // Another tab follows, and can go on where this one is.
      const other = await page.context().newPage();
      await other.goto(page.url());
      await press('home.start_now', { name: 'My old legs' });
      await other.locator('.running').click();
      const ticks = p => p.locator('.sets .tick:not(.open)').count();
      await page.evaluate(() => {
        const { put } = IDBObjectStore.prototype;
        window.free = () => (IDBObjectStore.prototype.put = put);
        IDBObjectStore.prototype.put = () => {
          throw new DOMException('full', 'QuotaExceededError');
        };
      });
      await next();
      const warn = top.getByText(words('save.later'));
      await warn.waitFor();
      await look('not-saved');
      assert.ok((await ticks(page)) > 0);
      await page.evaluate(() => window.free());
      await warn.waitFor({ state: 'detached' });
      await other.waitForTimeout(200);
      assert.equal(await ticks(other), await ticks(page));
      await other.close();
      await reload();
      await page.locator('.running').click();
      assert.ok((await ticks(page)) > 0);
      await press('ask.skip');
      await next();
      await look('after');
    },
  ],
  "the installed app: Google's backup is asked once and changed in the settings": [
    {
      shell: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36',
      init: () => {
        const files = JSON.parse(sessionStorage.getItem('files') ?? '{}');
        window.files = files;
        const methods = names => names.map(name => ({ name, rtype: 'promise' }));
        window.androidBridge = { postMessage() {} };
        window.Capacitor = {
          PluginHeaders: [
            { name: 'RestAlarm', methods: methods(['set', 'clear', 'awake']) },
            { name: 'Phone', methods: methods(['android']) },
            { name: 'App', methods: [{ name: 'addListener', rtype: 'callback' }, ...methods(['getInfo'])] },
            { name: 'Filesystem', methods: methods(['writeFile', 'readFile', 'deleteFile', 'mkdir', 'rename', 'readdir']) },
          ],
          nativeCallback: () => 'listener',
          nativePromise: async (_, method, o) => {
            if (method === 'android') return { version: sessionStorage.getItem('android') ?? '14' };
            if (method === 'getInfo') return { version: '1.1.62', build: '62' };
            if (method === 'readdir') return { files: [] };
            if (method === 'writeFile') files[o.path] = o.data;
            if (method === 'rename') {
              files[o.to] = files[o.from];
              delete files[o.from];
            }
            if (method === 'deleteFile') delete files[o.path];
            if (method === 'readFile' && !(o.path in files)) throw new Error('none');
            sessionStorage.setItem('files', JSON.stringify(files));
            return method === 'readFile' ? { data: files[o.path] } : {};
          },
        };
      },
    },
    async ({ page, top, press, look, saw, back, words, reload }) => {
      const cloud = async () => {
        await page.waitForTimeout(400);
        return page.evaluate(() => window.files['backup/svalo.json']);
      };
      // The browser calls every Android 10. Android 8 cannot encrypt a backup.
      await page.evaluate(() => sessionStorage.setItem('android', '8.1.0'));
      await reload();
      await page.waitForTimeout(400);
      assert.equal(await page.getByText(words('cloud.ask')).count(), 0, 'not offered on Android 8');
      await page.evaluate(() => sessionStorage.setItem('android', '14'));
      await reload();
      await page.waitForTimeout(400);
      assert.equal(await page.getByText(words('cloud.ask')).count(), 0, 'nothing to back up yet');
      const now = Date.now();
      const sets = [{ kg: 60, n: 8, done: now - 36e5 }];
      const first = { id: 'w', name: 'First', start: now - 72e5, end: now - 36e5, items: [{ id: 'i', ex: 'back-squat', sets }] };
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), rec('workout', 'w', first));
      await reload();
      await saw('cloud.ask');
      await look('asked');
      assert.equal(await cloud(), undefined);
      await press('cloud.yes');
      assert.equal(await page.getByText(words('cloud.ask')).count(), 0);
      assert.equal(JSON.parse(await cloud()).app, 'svalo');
      await press('settings');
      await press('data', {}, false);
      await look('on');
      await top.locator('.switch').first().click();
      await saw('cloud.off');
      assert.deepEqual(JSON.parse(await cloud()).records, []);
      await look('off');
      await back();
    },
  ],
  'the installed app: the phone rings when a rest ends out of sight': [
    {
      shell: true,
      // Stands in for the Android side and writes down what it is asked to do.
      init: () => {
        window.asked = [];
        const methods = names => names.map(name => ({ name, rtype: 'promise' }));
        window.androidBridge = { postMessage() {} };
        window.Capacitor = {
          PluginHeaders: [
            { name: 'RestAlarm', methods: methods(['set', 'clear', 'awake']) },
            { name: 'Phone', methods: methods(['android']) },
            { name: 'App', methods: [{ name: 'addListener', rtype: 'callback' }, ...methods(['getInfo'])] },
          ],
          nativeCallback: () => 'listener',
          nativePromise: async (plugin, method, o) => {
            if (method === 'android') return { version: '16', level: 36 };
            if (method === 'getInfo') return { version: '1.1.62', build: '62' };
            window.asked.push([plugin, method, o]);
            return {};
          },
        };
      },
    },
    async ({ page, top, tab, sheet, press, next, begin, look, reload }) => {
      await page.clock.install(); // its own clock, so that minutes can pass
      await reload();
      const asked = async () => {
        await page.waitForTimeout(500);
        return page.evaluate(() => window.asked.splice(0).map(([, method, o]) => [method, o?.ms ?? o?.on ?? null]));
      };
      const hide = hidden =>
        page.evaluate(h => {
          Object.defineProperty(document, 'hidden', { value: h, configurable: true });
          document.dispatchEvent(new Event('visibilitychange'));
        }, hidden);
      await begin(1);
      assert.deepEqual(await asked(), [['awake', true]], 'the screen stays on during a workout');
      await top.locator('button.value').first().click();
      for (const k of '20') await page.locator('.keys button', { hasText: k }).first().click();
      await sheet.locator('.btn.main').click();
      await next();
      const [[method, ms]] = await asked();
      assert.equal(method, 'set');
      assert.ok(ms > 55_000 && ms <= 180_000, `the alarm is in ${ms} ms`);
      await look('resting');
      // Out of sight the page leaves the alarm alone, also when the time comes.
      await hide(true);
      await page.clock.fastForward(200_000);
      assert.deepEqual(await asked(), [], 'the page took back the alarm');
      await hide(false);
      await page.clock.fastForward(1000);
      assert.deepEqual(await asked(), [
        ['awake', true],
        ['clear', null],
      ]);
      // A phone left lying may go dark, and a finished workout keeps nothing on.
      await page.clock.fastForward(21 * 60_000);
      assert.deepEqual(await asked(), [['awake', false]]);
      await press('finish.short');
      await look('finishing');
      await reload();
      await tab('you');
      await press('help', {}, false);
      await press('feedback');
      // Android itself said 16; the browser may say anything.
      await top.getByText('Android 16, ').waitFor();
      await look('system-in-app');
    },
  ],
  'the installed app: a set is on the disk before the phone is asked for its alarm': [
    {
      shell: true,
      // A slow disk, and an Android side that notes what is still being written when it is called. The writes of a tap come one
      // after another: all of them must fit into the second the app waits (PATIENCE), on a busy computer too.
      init: () => {
        window.writing = 0;
        window.asked = [];
        const begin = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function (stores, mode, o) {
          const t = begin.call(this, stores, mode, o);
          if (mode !== 'readwrite') return t;
          window.writing++;
          t.addEventListener('complete', () => window.writing--);
          const until = performance.now() + 150;
          const wait = () => {
            if (performance.now() < until) t.objectStore('records').count().onsuccess = wait;
          };
          wait();
          return t;
        };
        const methods = names => names.map(name => ({ name, rtype: 'promise' }));
        window.androidBridge = { postMessage() {} };
        window.Capacitor = {
          PluginHeaders: [
            { name: 'RestAlarm', methods: methods(['set', 'clear', 'awake']) },
            { name: 'App', methods: [{ name: 'addListener', rtype: 'callback' }, ...methods(['getInfo'])] },
          ],
          nativeCallback: () => 'listener',
          nativePromise: async (_, method) => {
            if (method === 'getInfo') return { version: '1.1.62', build: '62' };
            if (method === 'set') window.asked.push(window.writing);
            return {};
          },
        };
      },
    },
    async ({ page, top, sheet, next, begin }) => {
      await begin(1);
      await top.locator('button.value').first().click();
      for (const k of '20') await page.locator('.keys button', { hasText: k }).first().click();
      await sheet.locator('.btn.main').click();
      await next();
      await page.waitForFunction(() => window.asked.length);
      assert.deepEqual(await page.evaluate(() => window.asked), [0], 'the alarm was set while the set was still being written');
    },
  ],
  'a finger on a text scrolls and selects nothing, but fields and codes can be selected': [
    { height: 560 },
    async ({ page, top, tab, words, press }) => {
      // The set to try and the question after it leave the heading below the edge of so small a screen.
      await press('weigh.later');
      await press('weigh.later');
      const picked = () => page.evaluate(() => String(getSelection()));
      const touch = await page.context().newCDPSession(page);
      /** Rests there like a finger that wants to select, and tells whether the menu was let through. */
      const hold = async at => {
        await page.evaluate(() => {
          window.menu = null;
          addEventListener('contextmenu', e => setTimeout(() => (window.menu = !e.defaultPrevented)), {
            once: true,
            capture: true,
          });
        });
        const b = await at.boundingBox();
        await touch.send('Input.synthesizeTapGesture', { x: b.x + 12, y: b.y + b.height / 2, duration: 900 });
        await page.waitForTimeout(150);
        return page.evaluate(() => window.menu);
      };
      const heading = top.getByText(words('home.today')).first();
      assert.notEqual(await hold(heading), true, 'no menu on a heading');
      assert.equal(await picked(), '');
      await heading.dblclick();
      assert.equal(await picked(), '');
      const b = await heading.boundingBox();
      const move = (type, y) =>
        touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: b.x + 20, y }] });
      await move('touchStart', b.y + 8);
      for (let k = 1; k <= 10; k++) await move('touchMove', b.y + 8 - 15 * k);
      await move('touchEnd');
      await page.waitForTimeout(300);
      assert.ok(
        (await page.evaluate(() => document.querySelector('.home').scrollTop)) > 30,
        'a drag that begins on a text scrolls',
      );
      assert.equal(await picked(), '');
      await tab('library');
      await top.locator('.seg button').nth(1).click();
      const field = top.locator('input[type=search]').first();
      await field.fill('squat');
      await field.dblclick();
      assert.equal(await field.evaluate(e => e.value.slice(e.selectionStart, e.selectionEnd)), 'squat');
      const style = await page.evaluate(() => {
        const e = Object.assign(document.createElement('b'), { className: 'code' });
        document.querySelector('.screen').append(e);
        const s = getComputedStyle(e).userSelect;
        e.remove();
        return s;
      });
      assert.equal(style, 'text');
    },
  ],
  'a movement is slowed down, stops where it is, and a report says where': [
    {},
    async ({ page, top, sheet, tab, press, back, look, saw }) => {
      await tab('library');
      await top.locator('.seg button').nth(1).click();
      await top.locator('.rows .row-main').first().click();
      await top.locator('.figure canvas').waitFor();
      const where = async () => {
        await press('feedback.report');
        const closed = sheet.locator('details:not([open]) > summary');
        while (await closed.count()) await closed.first().click();
        const said = await sheet.innerText();
        await back();
        return Number(/, (\d+) %/.exec(said)?.[1]);
      };
      await press('body.pace', { pace: '1×' });
      await press('body.pace', { pace: '½×' });
      await press('play');
      await page.waitForTimeout(700);
      await look('quarter-speed');
      await press('pause');
      const first = await where();
      assert.ok(first >= 0 && first <= 100);
      await page.waitForTimeout(300);
      assert.equal(await where(), first, 'it stands still');
      await press('body.pace', { pace: '¼×' });
      await page.locator('.sped').waitFor();
      await press('body.pace', { pace: '2×' });
      await top.getByRole('button', { name: /1×/ }).waitFor();
      assert.equal(await page.locator('.sped').count(), 0);
      // By hand: it stops, and stands where the finger let go.
      await press('play');
      await top.locator('.figure input[type=range]').fill('0.4');
      assert.equal(await where(), 40);
      await look('by-hand');
      // Negatives start at twice the speed and say how long the way down really takes.
      await back();
      await top.locator('input[type=search]').fill('pull-up');
      await top.locator('.rows .row-main').first().click();
      await press('negatives.name');
      await saw('body.sped_down', { n: 5 });
      await look('negatives-sped-up');
      await press('negatives.name');
      await press('exercise.both_ways');
      await top.getByRole('button', { name: /1×/ }).waitFor();
    },
  ],
  "the colours of the muscles are the person's: which way they run, and the shade of what got stronger": [
    {
      storage: {
        ...stored({
          ...old,
          // Ember is gone: whoever had it keeps colours that glow brighter.
          settings: { ...old.settings, scale: 'ember' },
          mine: Array.from({ length: 30 }, (_, k) => {
            const three = (ex, kg) => ({ id: `${ex}${k}`, ex, sets: [1, 2, 3].map(() => ({ ...set(kg, 8), rir: 2 })) });
            const at = Date.now() - (1 + Math.round((29 - k) * 2.9)) * DAY;
            const items = [
              three('leg-extension', 50 + k),
              three('dumbbell-curl', 20 - 0.3 * k),
              three('bench-press', 80 + (k % 2)),
            ];
            return { ...old.mine[0], id: `c${k}`, name: 'Day', start: at, end: at + 36e5, items };
          }),
        }),
      },
      width: 340,
      height: 640,
    },
    async ({ page, top, look, press, tab, back }) => {
      const ink = () =>
        top
          .locator('.legend-row i')
          .nth(1)
          .evaluate(e => e.style.background);
      const verdicts = () => top.locator('.verdicts').innerText();
      await tab('body');
      await top.locator('.figure canvas').waitFor();
      const glows = await ink();
      await look('ember-before');
      await press('body.stronger');
      assert.equal(await verdicts(), 'Clearly stronger\nNo clear change');
      await page.waitForTimeout(600);
      await look('stronger-mint');
      await tab('home');
      await press('settings');
      await press('settings.style', {}, false);
      assert.equal(await top.getByRole('button', { name: 'Brighter', pressed: true }).count(), 1);
      // The body above shows each choice, the legend among them.
      assert.equal(await ink(), glows);
      await look('preview');
      await press('more.redder');
      assert.notEqual(await ink(), glows);
      const legend = top.locator('.switch', { hasText: 'Colour legend on the body' });
      await legend.click();
      assert.equal(await top.locator('.legend').count(), 0);
      await look('preview-without-legend');
      await legend.click();
      assert.equal(await top.locator('.legend-row').count(), 1);
      await top.getByRole('radio', { name: 'Lime' }).click();
      assert.equal(await verdicts(), 'Clearly stronger\nNo clear change');
      await top.getByText('Also show muscles that went lower').click();
      assert.equal(await verdicts(), 'Clearly stronger\nNo clear change\nClearly lower');
      await legend.click();
      await legend.click();
      assert.equal(await top.locator('.verdicts').count(), 1, 'the legend leaves the picture as it is');
      await top.getByRole('heading', { name: 'Stronger muscles' }).scrollIntoViewIfNeeded();
      await look('settings');
      await top.getByRole('radio', { name: 'Color-blind safe' }).click();
      assert.equal(await top.locator('.verdicts').count(), 0, 'back to what was trained');
      assert.equal(await top.getByText('More work is').count(), 0, 'this scale runs one way only');
      await top.getByRole('radio', { name: 'Heat', exact: true }).click();
      await back();
      await tab('body');
      await page.waitForTimeout(600);
      assert.equal(await verdicts(), 'Clearly stronger\nNo clear change\nClearly lower');
      await look('stronger-lime-and-lower');
      await press('body.trained');
      assert.notEqual(await ink(), glows);
      await look('redder');
    },
  ],
  'the other body, the other looks and the depth of a squat': [
    { worker: true },
    async ({ page, top, tab, press, back, look, reload, begin: _, stopServer, saw }) => {
      const style = async () => {
        await tab('home');
        await press('settings');
        await press('settings.style', {}, false);
        await top.locator('.figure canvas').waitFor();
        await page.waitForTimeout(500);
      };
      await page.evaluate(() =>
        navigator.serviceWorker.ready.then(r => r.active.state === 'activated' || new Promise(f => setTimeout(f, 800))),
      );
      await reload();
      await style();
      for (const v of ['xray', 'wire', 'muscle']) {
        await press(`look.${v}`);
        await page.waitForTimeout(300);
        await look(v);
      }
      await press('figure.female');
      await page.waitForTimeout(1500);
      await look('female');
      await back();
      await back();
      await tab('library');
      await top.locator('.seg button').nth(1).click();
      await top.locator('input[type=search]').fill('back squat');
      await top.locator('.rows .row-main').first().click();
      await top.locator('.figure canvas').waitFor();
      await top.locator('.figure input[type=range]').fill('0.5');
      await page.waitForTimeout(300);
      await look('female-squat');
      await back();
      // Fetched once, so it is there without a connection.
      stopServer();
      await reload();
      await tab('body');
      await page.waitForTimeout(1500);
      assert.equal(await page.locator('.figure canvas').count(), 1);
      await look('female-offline');
      await style();
      await saw('figure.female');
      assert.equal(await top.getByRole('button', { name: 'Female' }).getAttribute('aria-pressed'), 'true');
    },
  ],
  'the frame counter has a name, and a message that waits goes with everything else': [
    {},
    async ({ top, tab, press, saw, look, reload, back }) => {
      const feedback = async () => {
        await tab('you');
        await press('help', {}, false);
        await press('feedback');
      };
      await feedback();
      assert.doesNotMatch(await top.innerText(), /Android \d|OS X|Linux [\d.]/, 'no made-up version of the system');
      await top.locator('textarea').fill('The bar is bent & rusty');
      assert.equal(await top.locator('a[href^="mailto:"]').count(), 0, 'only the official app offers our own mailbox');
      await look('without-an-account');
      await top.locator('textarea').fill('The bar is bent');
      await press('feedback.send');
      await saw('feedback.waiting');
      await back();
      await top.getByRole('heading', { name: 'Frame counter' }).scrollIntoViewIfNeeded();
      await look('frame-counter');
      await tab('home');
      await press('settings');
      await press('data');
      await press('data.delete_all');
      await reload(); // closed before the time for "Undo" was over
      await feedback();
      await top.locator('textarea').waitFor();
      assert.equal(await top.getByText('The bar is bent').count(), 0, 'nothing is left to be sent');
    },
  ],
  'a new person says where they train, and need not know what it has': [
    {},
    async ({ page, top, sheet, look, press, tab, saw, back }) => {
      const possible = async () => Number(/\d+/.exec(await top.locator('.gym-line small').innerText())?.[0] ?? 0);
      assert.equal(await possible(), 0);
      // Works before that as well: nothing is called missing, and what only a gym can know asks for it.
      await tab('library');
      await press('exercises');
      assert.equal(await top.locator('.off-title').count(), 0);
      await tab('home');
      await top.locator('.gym-line').click();
      assert.equal(await sheet.getByRole('radio', { checked: true }).count(), 0);
      await look('where');
      await press('gyms.add');
      await look('new-gym');
      assert.equal(await sheet.getByRole('radio').count(), 4, 'there is no gym to copy yet');
      await sheet.locator('input').first().fill('Big one');
      await press('gym.add');
      await saw('gym.equipment');
      await tab('home');
      assert.ok((await possible()) > 190, `${await possible()} exercises`);
      assert.equal(await page.locator('.gym-line b').innerText(), 'Big one');
      await back().catch(() => {});
    },
  ],
  'a hold with dumbbells asks for the weight and shows it': [
    {
      storage: Object.fromEntries([
        [
          'svalo:template/t1',
          JSON.stringify({
            kind: 'template',
            id: 't1',
            v: 1,
            body: { id: 't1', name: 'Grip', made: 1, items: [{ ex: 'farmers-hold', sets: 2 }] },
          }),
        ],
      ]),
    },
    async ({ page, top, sheet, look, press }) => {
      await press('home.start_now', { name: 'Grip' });
      await page.waitForTimeout(400);
      const dials = top.locator('.editor .dial');
      assert.equal(await dials.count(), 2, 'weight and seconds');
      assert.equal(await dials.first().locator('.value').innerText(), '?');
      await look('asks');
      await top.locator('.btn.main').last().click();
      for (const k of ['3', '0']) await sheet.locator('.keys').getByRole('button', { name: k, exact: true }).click();
      await sheet.locator('.btn.main').click();
      await page.waitForTimeout(300);
      assert.equal(await dials.first().locator('.value').innerText(), '30');
      await top.getByRole('button', { name: 'Done', exact: true }).click();
      await page.waitForTimeout(300);
      assert.match(await top.locator('.set-row').first().innerText(), /30 × 30 s|30 kg/);
      await look('done');
    },
  ],
  'dips with only the assisted machine can be picked': [
    {
      storage: Object.fromEntries(
        [
          { kind: 'settings', id: 'me', body: { gymId: 'small' } },
          {
            kind: 'gym',
            id: 'small',
            body: { id: 'small', name: 'Small', private: true, answers: { 'assist-machine': 'here' } },
          },
        ].map(r => [`svalo:${r.kind}/${r.id}`, JSON.stringify({ ...r, v: 1 })]),
      ),
    },
    async ({ top, press, look }) => {
      await press('home.start_empty');
      await top.locator('input[type=search]').fill('dip');
      await look('dips');
      await top.locator('.rows:not(.off) li', { hasText: 'Dip, machine help' }).locator('.pick').click();
      await press('plan.start', { n: 1 });
      await look('assisted');
      assert.equal(await top.getByText('Not here').count(), 0);
    },
  ],
  'opens and works without a connection': [
    { worker: true },
    async ({ page, top, look, tab, press, begin, next, reload, stopServer }) => {
      await page.evaluate(() =>
        navigator.serviceWorker.ready.then(r => r.active.state === 'activated' || new Promise(f => setTimeout(f, 800))),
      );
      await reload();
      stopServer();
      await reload();
      await tab('body');
      await page.waitForTimeout(1500);
      assert.equal(await page.locator('.figure canvas').count(), 1, 'the 3D body needs its files');
      await look('body-offline');
      await tab('you');
      await press('help', {}, false);
      await press('credits');
      await press('licences');
      await top.locator('.licences summary').first().waitFor();
      await tab('home');
      await press('try.start');
      await press('done');
      await top.locator('.answers button').first().click();
      await page.waitForTimeout(900);
      assert.equal(await top.locator('.figure canvas').count(), 1);
      await look('one-set-offline');
      await press('close');
      await begin(1);
      await next();
      await look('logging-offline');
    },
  ],
};

rmSync(shots, { recursive: true, force: true });
const want = process.argv.slice(2).join(' ');
if (want === 'list') {
  console.log(Object.keys(SCENARIOS).join('\n'));
  process.exit();
}
const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number);
const all = Object.entries(SCENARIOS)
  .filter(([n]) => new RegExp(want).test(n))
  .filter((_, k) => k % parts === part - 1);
if (!all.length) throw new Error('no walk has this name');
let failed = [];
let port = 8430;
async function run(walk) {
  const [name, [options, steps]] = walk;
  const at = Date.now();
  const mine = port++;
  if (options.shell) execFileSync(process.execPath, [fileURLToPath(new URL('../../tools/build.mjs', import.meta.url)), 'shell']);
  const stop = await serve(options.shell ? { DIST: 'dist-shell' } : {}, mine);
  let x;
  try {
    x = await open(name.replace(/\W+/g, '-'), { ...options, port: mine, before: [shift, SHIFT] });
    await steps({ ...x, stopServer: stop });
    console.log(`ok      ${name} (${((Date.now() - at) / 1000).toFixed(0)} s)`);
  } catch (e) {
    failed.push(walk);
    await x?.shot('failed').catch(() => {}); // a page too busy for a picture must not end the other walks
    console.log(
      `FAILED  ${name}\n        ${String(e.stack ?? e)
        .split('\n')
        .slice(0, 14)
        .join('\n        ')}`,
    );
  } finally {
    await x?.browser.close();
    stop();
  }
}
await Promise.all(
  Array.from({ length: Number(process.env.AT_ONCE) || 3 }, async () => {
    for (let s = all.shift(); s; s = all.shift()) await run(s);
  }),
);
if (process.env.AGAIN && failed.length <= 10) {
  const once = failed;
  failed = [];
  if (once.length) console.log(`\n${once.length} failed. Once more, one after the other:`);
  for (const s of once) await run(s);
}
console.log(failed.length ? `${failed.length} failed, pictures in ${shots}` : `all passed, pictures in ${shots}`);
process.exit(failed.length ? 1 : 0);
