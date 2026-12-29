// Picking a variant, 25 December: the button under the name, one sheet, the large picture, equipment that is not on the list.

import assert from 'node:assert/strict';
import { stored } from '../stored.mjs';
import { hall } from './hall.mjs';

const DAY = 864e5;
const set = (kg, n, more) => ({ kg, n, done: 1, rir: 2, ...more });
const start = ({ mine = [], answers = {}, bands = [], more = {} } = {}) => ({
  ...more,
  storage: {
    ...stored({
      v: 1,
      settings: { bodyKg: 80, bodyAt: Date.now(), bands },
      sampleFrom: null,
      mine: mine.map(([days, ...items], k) => ({
        id: `w${k}`,
        name: `w${k}`,
        start: Date.now() - days * DAY,
        end: Date.now() - days * DAY + 36e5,
        gym: 'hall',
        items: items.map(([ex, ...sets], i) => ({ id: `w${k}${i}`, ex, sets })),
      })),
      templates: [],
      favourites: [],
      notes: {},
      gymId: 'hall',
      gyms: [{ ...hall(answers), name: 'Garage', bars: [] }],
      draft: null,
      live: null,
    }),
  },
});
const POOR = { band: 'gone', 'assist-machine': 'gone' };
const begin = async ({ press, top }, ...names) => {
  await press('home.start_empty');
  for (const n of names) {
    await top.locator('input[type=search]').fill(n);
    await top.locator('.finder .rows .pick').first().click();
  }
  await top.locator('.dock .btn').click();
  await top.locator('.lift').waitFor();
};
const lines = l => l.allInnerTexts().then(a => a.map(s => s.replace(/\s+/g, ' ').trim()));

const PICK = async x => {
  const { page, top, sheet, press, look, words } = x;
  const row = name => sheet.locator('.variant-list li', { hasText: name }).first();
  const foot = sheet.locator('.btn.main').last();
  await begin(x, 'pull-up');
  const button = top.locator('.btn.variant');
  assert.match(await button.innerText(), new RegExp(words('variant.no_help')));
  await look('button');
  await button.click();
  await sheet.locator('.variant-stage canvas').waitFor();
  await page.waitForTimeout(500);
  await look('sheet');
  assert.match(await sheet.locator('[aria-current=true]').innerText(), new RegExp(words('variant.now')));
  // A row only selects: the workout below stays as it was.
  await row(words('variant.machine_why')).locator('button').first().click();
  assert.match(await button.innerText(), new RegExp(words('variant.no_help')));
  // No bands yet: three are ready, and any.
  await row(words('variant.band_why')).locator('button').first().click();
  await look('bands');
  await sheet.getByRole('button', { name: words('variant.band_thick'), exact: true }).click();
  await look('band-chosen');
  await page.waitForTimeout(400);
  // The picture opens large, and the way can be changed there.
  await sheet.locator('.enlarge').click();
  await page.locator('.large canvas').waitFor();
  await page.waitForTimeout(600);
  await look('large');
  const was = await page.locator('.large-nav b').innerText();
  await page.locator('.large-nav .icon-btn').last().click();
  assert.notEqual(await page.locator('.large-nav b').innerText(), was);
  await page.locator('.large-nav .icon-btn').first().click();
  await page.goBack();
  await sheet.locator('.variant-stage canvas').waitFor();
  await foot.click();
  await sheet.waitFor({ state: 'detached' });
  assert.match(await button.innerText(), new RegExp(words('variant.band_thick')));
  await look('used');
  await press('done');
  // Back to no help for the rest: what is done stays, and the exercise stays one.
  await button.click();
  await row(words('variant.no_help_why')).locator('button').first().click();
  await sheet.locator('.btn.main').last().click();
  assert.equal(await top.locator('.strip button[aria-label]').count(), 1, 'one exercise');
  assert.equal(await top.locator('.sets > li').count(), 3);
  assert.equal(await top.locator('.used button').count(), 1);
  await look('mixed');
  await top.locator('.used button').first().click();
  assert.match(await button.innerText(), new RegExp(words('variant.band_thick')));
};
export const VARIANTS = {
  'variants: a band that was never written down, thick, and back to no help': [
    start({ answers: { band: 'here', 'assist-machine': 'here' } }),
    PICK,
  ],
  'variants: the same in Czech, dark, on a small phone': [
    start({
      answers: { band: 'here', 'assist-machine': 'here' },
      more: { locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    }),
    PICK,
  ],
  'variants: what the list of the gym lacks can be taken, for today, for good, or as my own': [
    start({ answers: POOR }),
    async ({ page, top, sheet, press, look, words, ...x }) => {
      await begin({ press, top, ...x }, 'pull-up');
      const button = top.locator('.btn.variant');
      const row = name => sheet.locator('.variant-list li', { hasText: name }).first().locator('button').first();
      await button.click();
      await row(words('variant.machine_why')).click();
      await look('not-listed');
      await press('take.today');
      await sheet.waitFor({ state: 'detached' });
      assert.doesNotMatch(await top.innerText(), /Missing/);
      await look('only-today');
      await button.click();
      await row(words('variant.band_why')).click();
      await look('whose-band');
      await press('take.mine');
      await sheet.waitFor({ state: 'detached' });
      assert.match(await button.innerText(), /band/i);
      assert.doesNotMatch(await top.innerText(), /Missing/);
    },
  ],
  'variants: on the smallest phone the ways stay in sight beside the question about missing equipment': [
    start({ answers: POOR, more: { locale: 'cs-CZ', width: 320, height: 568 } }),
    async ({ top, sheet, look, words, ...x }) => {
      await begin({ top, ...x }, 'shyby nadhmatem');
      await top.locator('.btn.variant').click();
      const row = name => sheet.locator('.variant-list li', { hasText: name }).first().locator('button').first();
      await row(words('variant.machine_why')).click();
      await look('missing');
      const list = await sheet.locator('.variant-list').boundingBox();
      assert.ok(list.height > 120, `the list is ${list.height} high`);
      await row(words('variant.no_help_why')).click();
      await sheet.locator('.btn.main').last().click();
      await sheet.waitFor({ state: 'detached' });
    },
  ],
  'variants: the next workout begins as the last one, set by set, with the reason on each button': [
    start({
      answers: { band: 'here', 'assist-machine': 'here' },
      bands: [{ id: 'red', name: 'Red', dot: 'red' }],
      mine: [
        [
          3,
          ['pull-up', set(0, 6)],
          ['pull-up~help:band', set(0, 8, { band: { id: 'red', name: 'Red' } }), set(0, 7, { band: { id: 'red', name: 'Red' } })],
          ['dip', set(0, 8)],
        ],
      ],
    }),
    async ({ page, top, sheet, press, look, words, ...x }) => {
      await begin({ press, top, ...x }, 'pull-up', 'biceps curl');
      assert.equal(await top.locator('.sets > li').count(), 3);
      assert.match((await lines(top.locator('.sets > li')))[1], /Red/);
      const used = await lines(top.locator('.used button'));
      assert.equal(used.length, 2);
      assert.match(used[1], /last time, sets 2 and 3/);
      await look('as-last-time');
      assert.equal(await top.locator('.strip button').count(), 3, 'warm-up, two exercises');
      await top.locator('.strip button', { hasText: 'curl' }).click();
      assert.ok((await top.locator('.btn.variant').count()) <= 1);
      await page.waitForTimeout(100);
    },
  ],
  'picking: a tap on the row or its picture picks, the page about it has a button of its own': [
    start({}),
    async ({ top, press, look }) => {
      await press('home.start_empty');
      await top.locator('input[type=search]').fill('machine row');
      const row = top.locator('.rows li').first();
      const on = () => row.locator('.pick').getAttribute('aria-pressed');
      await row.locator('.row-main').click();
      assert.equal(await on(), 'true');
      await row.locator('.mini').click();
      assert.equal(await on(), 'false');
      await row.locator('.row-main').click();
      await row.locator('.icon-btn').click();
      await top.locator('.figure').waitFor();
      await look('about');
      await press('back');
      assert.equal(await on(), 'true', 'what was picked stays picked');
      await top.locator('.dock .btn').click();
      await top.locator('.lift h2', { hasText: 'Machine row' }).waitFor();
    },
  ],
  'variants: equipment that is not on the list, while adding and swapping': [
    start({ answers: { ...POOR, 'leg-press': 'gone', dumbbells: 'gone', kettlebells: 'gone' }, more: { width: 340 } }),
    async ({ top, press, look }) => {
      await press('home.start_empty');
      const find = async (text, name) => {
        await top.locator('input[type=search]').fill(text);
        return top.locator('.rows.off li', { hasText: name }).first();
      };
      let row = await find('leg press', 'Leg press');
      await row.locator('.pick').click();
      await look('add-asked');
      await press('take.add');
      assert.equal(await row.locator('.pick').getAttribute('aria-pressed'), 'true');
      await look('added');
      await top.locator('.dock .btn').click();
      await top.locator('.lift').waitFor();
      assert.doesNotMatch(await top.innerText(), /Missing/);
      // Of several that would do it asks which one is there.
      await press('swap');
      row = await find('goblet squat', 'Goblet squat');
      await row.locator('.pick').click();
      await look('which-one');
      await row.locator('.chips button').last().click();
      await press('take.today');
      await top.locator('.lift h2', { hasText: 'Goblet' }).waitFor();
      assert.doesNotMatch(await top.innerText(), /Missing/);
      await look('swapped');
    },
  ],
  'variants: in a plan only the version is picked': [
    start({ answers: POOR }),
    async ({ page, top, sheet, press, look, words, tab }) => {
      await tab('library');
      await press('template.new');
      await top
        .getByRole('button', { name: words('pick.title') })
        .first()
        .click();
      await top.locator('input[type=search]').fill('pull-up');
      await top.locator('.finder .rows .pick').first().click();
      await top.locator('.dock .btn').click();
      await top.locator('.rows .icon-btn').last().click();
      await press('variant');
      await page.waitForTimeout(400);
      assert.doesNotMatch(await sheet.innerText(), new RegExp(`${words('negatives.name')}|${words('variant.more_weight')}`));
      await look('plan-sheet');
      await press('variant.grip');
      await sheet.getByRole('button', { name: 'Wide', exact: true }).click();
      await sheet.locator('.btn.main').click();
      await page.waitForTimeout(100);
      await look('plan-after');
    },
  ],
  'variants: nothing to pick, no button': [
    start({}),
    async ({ top, press, look, ...x }) => {
      await begin({ press, top, ...x }, 'wrist curl');
      assert.equal(await top.locator('.btn.variant').count(), 0);
      await look('no-button');
    },
  ],
  'variants: looked at on the page about an exercise, and in a plan': [
    start({}),
    async ({ page, top, sheet, press, look }) => {
      await press('home.start_empty');
      await top.locator('input[type=search]').fill('pull-up');
      await top.locator('.rows .icon-btn').first().click();
      await top.locator('.enlarge').click();
      await page.locator('.large canvas').waitFor();
      await page.waitForTimeout(400);
      await look('about-large');
      await page.goBack();
      await press('variant.all');
      await page.waitForTimeout(400);
      await look('about-variants');
      await sheet.locator('.variant-list li', { hasText: 'Lat pulldown' }).locator('button').click();
      await sheet.locator('.btn.main').click();
      await top.locator('h1, h2', { hasText: 'Lat pulldown' }).first().waitFor();
      await look('about-another');
    },
  ],
};
