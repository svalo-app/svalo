// Uses every function once, and looks at what comes of it.

import assert from 'node:assert/strict';
import { stored } from '../stored.mjs';
import { HALL_PLATES, hall } from './hall.mjs';

const DAY = 864e5;
const done = (kg, n, rir) => ({ kg, n, done: 1, ...(rir == null ? {} : { rir }) });
const past = (id, days, ...items) => ({
  id,
  name: id,
  start: Date.now() - days * DAY,
  end: Date.now() - days * DAY + 36e5,
  gym: 'hall',
  items: items.map(([ex, ...sets], k) => ({ id: `${id}${k}`, ex, sets })),
});
const start = more => ({
  storage: {
    ...stored({
      v: 1,
      settings: { bodyKg: 80, bodyAt: Date.now(), plates: { on: false, kinds: { hall: HALL_PLATES } }, ...more.settings },
      sampleFrom: null,
      mine: more.mine ?? [
        past('Older', 7, ['back-squat', done(100, 8), done(100, 8, 3)], ['pull-up', done(0, 8, 2)]),
        past('Newer', 3, ['back-squat', done(100, 8), done(100, 8, 3)], ['leg-press', done(120, 10), done(120, 10, 1)]),
      ],
      templates: more.templates ?? [],
      favourites: ['dip'],
      notes: {},
      gymId: 'hall',
      gyms: [hall(Object.fromEntries((more.without ?? []).map(p => [p, 'gone'])))],
      draft: null,
      live: null,
    }),
  },
});
/** What a scenario does again and again. */
const hands = x => {
  const { page, top, sheet, press, words } = x;
  const said = async re => {
    await page.waitForTimeout(60);
    assert.match(await top.innerText(), re);
  };
  const keys = async text => {
    for (const k of text) await sheet.locator('.keys').getByRole('button', { name: k, exact: true }).click();
  };
  return {
    said,
    keys,
    more: async what => {
      await top.locator('.lift-head .icon-btn').last().click();
      await press(what);
    },
    find: async (...names) => {
      for (const name of names) {
        await top.locator('input[type=search]').fill(name);
        await top.locator('.rows:not(.off) .pick').first().click();
      }
      await x.next();
    },
    /** The weight of the set on screen. */
    weigh: async kg => {
      await top.locator('button.value').first().click();
      await keys(kg);
      await sheet.locator('.btn.main').click();
    },
    strip: () => top.locator('.strip button:not(.add) > span:first-child').allInnerTexts(),
    ways: () => top.locator('.strip button:not(.add) small').allInnerTexts(),
    group: name => page.locator('.layer:not(.below), .sheet').getByRole('group', { name: words(name), exact: true }),
  };
};

const rotation = {
  mine: [
    { ...past('Full body', 2, ['back-squat', done(100, 8), done(100, 8)], ['bench-press', done(70, 8)]), template: 'c' },
    { ...past('Lower body', 4, ['leg-press', done(140, 10), done(140, 10)]), template: 'b' },
    { ...past('Upper body', 6, ['bench-press', done(70, 8), done(70, 8)], ['lat-pulldown', done(60, 10)]), template: 'a' },
  ],
  templates: [
    { id: 'c', name: 'Full body', items: [{ ex: 'back-squat', sets: 3 }] },
    { id: 'a', name: 'Upper body', items: [{ ex: 'bench-press', sets: 3 }] },
    { id: 'b', name: 'Lower body', items: [{ ex: 'leg-press', sets: 3 }] },
  ],
};
/** Home and You with three templates in use. */
const home = async x => {
  const { page, top, look, press, tab, back } = x;
  const { height } = page.viewportSize();
  // The news of an update show once, if it brought any.
  const news = top.locator('.news-card .icon-btn');
  if (await news.count()) await news.click();
  // The templates take turns: what was done longest ago is on top.
  assert.deepEqual(await top.locator('.home .rows .row-main b').allInnerTexts(), ['Upper body', 'Lower body', 'Full body']);
  if (height >= 740) {
    // The list may go on below, but what Start begins is seen beside it.
    const [picked, dock] = [await top.locator('.inside').boundingBox(), await top.locator('.start-dock').boundingBox()];
    assert.ok(picked.y + picked.height <= dock.y, 'the picked template and its exercises are in sight');
  }
  await tab('body');
  await top.locator('.figure canvas').waitFor();
  // Back leads to Home from any tab, and only from there out of the app.
  await back();
  await top.locator('.home').waitFor();
  assert.equal(await page.evaluate(() => history.state.d), 0);
  await press('settings');
  await press('settings.look', {}, false);
  await back();
  await back();
  await top.locator('.home').waitFor();
  for (const t of ['library', 'body', 'history'])
    await page
      .locator('footer nav')
      .getByRole('button', { name: x.words(`tab.${t}`), exact: true })
      .click();
  assert.equal(await page.evaluate(() => history.state.d), 1, 'going from tab to tab adds nothing');
  await back();
  await top.locator('.home').waitFor();
  // Drawn in the shape of its place, or the body would be stretched.
  const picture = top.locator('img.portrait');
  await picture.waitFor();
  const [natural, shown] = await picture.evaluate(e => [e.naturalWidth / e.naturalHeight, e.clientWidth / e.clientHeight]);
  if (height >= 740) assert.ok(Math.abs(natural / shown - 1) < 0.02, `${natural} is shown as ${shown}`);
  const first = await picture.getAttribute('src');
  await look('home');
  await x.reload();
  assert.equal(await top.locator('img.portrait').getAttribute('src'), first, 'kept, not drawn again');
  // The card opens the body, the gym its equipment, and both lead back.
  await top.locator('.body-card').click();
  await top.locator('.body-screen').waitFor();
  await tab('home');
  await top.locator('.gym-line .row-main').click();
  await top.locator('details').first().waitFor();
  await look('gym');
  await x.unfold();
  await look('equipment');
  await back();
  // The icon opens the settings from Home and from You, and Back leads to where it was tapped.
  await press('settings');
  await x.saw('settings.training');
  await look('settings');
  await back();
  await top.locator('.home').waitFor();
  await tab('you');
  await press('settings');
  await x.saw('settings.language');
  await back();
  await x.saw('you.features');
  await look('you');
  await tab('home');
  await top.locator('.start-dock .main').click();
  await look('started');
  await back();
  await look('while-it-runs');
  assert.deepEqual(
    await top.locator('.home .rows .row-main b').allInnerTexts(),
    ['Lower body', 'Full body'],
    'not the running one',
  );
};

export const WANTED = {
  'which plates to load, once it is switched on': [
    start({}),
    async x => {
      const { top, look, press, tab, words } = x;
      const { said } = hands(x);
      const each = () => top.getByText(words('plates.each')).count();
      await press('home.start_now', { name: 'Newer' });
      assert.equal(await each(), 0, 'off until somebody wants it');
      await tab('home');
      await press('settings');
      await press('settings.training', {}, false);
      await top.locator('.switch', { hasText: words('plates.show') }).click();
      await look('plates');
      await tab('home');
      await x.page.locator('.running').click();
      await said(/Each side: 25 \+ 15/);
      await look('plates-in-the-workout');
      // The gym itself has them too, among what its equipment weighs.
      await tab('home');
      await top.locator('.gym-line .row-main').first().click();
      await look('plates-of-the-gym');
      await x.unfold();
      await top.locator('.sizes button', { hasText: /^25$/ }).click();
      await tab('home');
      await x.page.locator('.running').click();
      await said(/Each side: 20 \+ 20/);
    },
  ],
  'the path to a first pull-up, from switching on to the first one': [
    start({
      mine: [2, 5].map(d => past(`Pull ${d}`, d, ['pull-up~help:machine', done(30, 8, 2), done(30, 8, 1)])),
    }),
    async x => {
      const { top, sheet, look, press, saw, tab, words } = x;
      const { said, find, strip } = hands(x);
      await tab('library');
      await press('exercises', {}, false);
      await top.locator('input[type=search]').fill('pull-up');
      await top.locator('.rows .row-main').first().click();
      await press('path.title');
      // The log says negatives, so that is the answer to begin with.
      assert.equal(await sheet.locator('[role=radio][aria-checked=true]').innerText(), words('path.answer_2'));
      // Far from 80 kg nobody taps 18 times.
      const weight = sheet.getByRole('textbox', { name: words('settings.body_weight') });
      await weight.fill('62,5');
      await weight.blur();
      assert.equal(await weight.inputValue(), '62.5');
      await weight.fill('7');
      await weight.blur();
      assert.equal(await weight.inputValue(), '62.5', 'nobody weighs 7 kg');
      await sheet.getByRole('button', { name: words('settings.kg_less') }).click();
      assert.equal(await weight.inputValue(), '61.5');
      // 30 kg of help are half of that: another answer than with 80 kg.
      assert.equal(await sheet.locator('[role=radio][aria-checked=true]').innerText(), words('path.answer_1'));
      await weight.fill('80');
      assert.equal(await sheet.locator('[role=radio][aria-checked=true]').innerText(), words('path.answer_2'));
      await look('where-are-you');
      await press('path.on');
      await saw('path.step_2');
      await said(/3 × 3 to 5 slow lowerings/);
      await look('path');
      // From the page straight into a plan.
      await press('path.plan_it');
      await saw('path.plan');
      await said(/Negatives\s· 3 to 5 slow lowerings/);
      await look('planned');
      await tab('home');
      await top.locator('.home .row-main', { hasText: words('path.step_2') }).click();
      await saw('path.what_2');
      await tab('home');
      await look('home-on-the-path');
      // On top of the list when something is added.
      await press('home.start_empty');
      await find('pulldown');
      await top.locator('.strip-row .add').click();
      await saw('path.today');
      await top.locator('.card.path .icon-btn').last().click();
      await top.locator('.card.path .switch').click();
      await look('todays-part');
      await press('pick.add', { n: 2 });
      assert.deepEqual((await strip()).slice(1), ['Chin-up'], 'two ways of one exercise');
      assert.equal(await top.locator('.sets > li').count(), 5);
      await said(/lowerings/);
      await look('negatives');
      await press('undo');
      await said(/Lat pulldown/);
    },
  ],
  'the first pull-up: put off, tried, done': [
    start({
      without: ['assist-machine'],
      mine: [2, 5].map(d => past(`Pull ${d}`, d, ['pull-up~help:machine', done(15, 8, 2), done(15, 8, 1)])),
    }),
    async x => {
      const { top, look, press, saw, tab, words } = x;
      const { find } = hands(x);
      const offer = () => top.getByText(words('path.try')).count();
      const start = async () => {
        await press('home.start_empty');
        await find('pull-up');
      };
      await start();
      assert.equal(await offer(), 0, 'not a word before it is switched on');
      await top.locator('.btn.variant').click();
      await press('path.title');
      await x.sheet.locator('.switch', { hasText: words('path.chin') }).click();
      await press('path.on');
      await x.back();
      await saw('path.by_help');
      await look('offered');
      await press('tip.use');
      assert.deepEqual(await top.locator('.sets .set-main').allInnerTexts(), Array(3).fill('Body × 3 Negatives'));
      await look('the-try');
      // Put off: the set is gone and nothing is said about it.
      await press('path.not_today');
      assert.equal(await top.locator('.sets > li').count(), 3);
      assert.equal(await offer(), 0);
      assert.equal(await x.page.locator('.toast').count(), 0);
      // Somebody who wants to try goes to the last step.
      await tab('library');
      await press('exercises', {}, false);
      await top.locator('input[type=search]').fill('pull-up');
      await top.locator('.rows .row-main').first().click();
      await press('path.title');
      await saw('path.what_3');
      await look('last-step');
      // One free rep is logged: from then on the page has its day, and the path is over.
      await tab('home');
      await x.page.locator('.running').click();
      await top.locator('.btn.variant').click();
      await x.sheet.locator('.usual button').click();
      await x.sheet.locator('.btn.main').click();
      await x.next();
      await top.getByRole('button', { name: words('finish.short'), exact: true }).click();
      await press('finish.save', { n: 1 });
      await tab('library');
      await press('exercises', {}, false);
      await top.locator('input[type=search]').fill('pull-up');
      await top.locator('.rows .row-main').first().click();
      await saw('path.first');
      assert.equal(await top.getByRole('button', { name: words('path.title') }).count(), 0);
      await look('the-first-one');
    },
  ],
  'the first chin-up on the way to a pull-up': [
    start({
      mine: [2, 5].map(d => past(`Pull ${d}`, d, ['pull-up~help:machine', done(15, 8, 2), done(15, 8, 1)])),
      settings: { path: { ex: 'pull-up', from: Date.now() - 20 * DAY } },
    }),
    async x => {
      const { top, look, press, saw, tab, words } = x;
      const { find } = hands(x);
      const page = async () => {
        await tab('home');
        await top.locator('.home .row-main', { hasText: words('path.plan') }).click();
      };
      // Somebody on the path since an earlier version: nothing moved, and the chin-up is a choice.
      await page();
      await saw('path.what_3');
      await look('on-it-already');
      await top.locator('.switch', { hasText: words('path.chin') }).click();
      await saw('path.what_chin');
      await saw('path.after');
      await look('chin-up-first');
      await tab('home');
      await press('home.start_empty');
      await find('chin-up');
      await saw('path.try_chin');
      await press('tip.use');
      await look('the-chin-up');
      await x.next();
      await top.getByRole('button', { name: words('finish.short'), exact: true }).click();
      await press('finish.save', { n: 1 });
      await page();
      await saw('path.what_4');
      await look('after-the-chin-up');
      await tab('library');
      await press('exercises', {}, false);
      await top.locator('input[type=search]').fill('chin-up');
      await top.locator('.rows .row-main').first().click();
      await saw('path.first_chin');
    },
  ],
  'Home and You, light': [{ ...start(rotation), width: 360, height: 740 }, home],
  'Home and You, dark, Czech': [{ ...start(rotation), width: 360, height: 740, dark: true, locale: 'cs-CZ' }, home],
  'Home and You, small phone': [{ ...start(rotation), width: 340, height: 600 }, home],
  'at the gym: suggestion, drop set, superset, order, swap, note, target, version': [
    start({}),
    async x => {
      const { page, top, sheet, look, press, saw, begin: _, words } = x;
      const { said, more, find, weigh, strip } = hands(x);
      await press('home.start_empty');
      await find('back squat', 'pull-up', 'push-up', 'leg press');
      // Filled in from last time, a suggestion with its reason, taken over only by a tap.
      await said(/Last time/);
      await saw('tip.up_why');
      assert.match(await top.locator('button.value').first().innerText(), /^100$/);
      // No plates of 1.25 kg in this gym, so the next step is 5 kg.
      await press('tip.use');
      assert.match(await top.locator('button.value').first().innerText(), /^105$/);
      await look('suggestion');
      // a drop set after the first set, lighter and without a rest before it.
      await x.next();
      await top.locator('.rest').waitFor();
      await press('drop_set');
      assert.equal(await top.locator('.rest').count(), 0);
      await said(/Drop set/);
      assert.match(await top.locator('button.value').first().innerText(), /^85$/);
      await look('drop-set');
      await x.next();
      await x.next();
      await top.locator('.ask .answers button').nth(2).click();
      assert.equal((await top.locator('.sets, .lift').count()) > 0, true);
      // a superset, and the round goes from one to the other.
      const [, second, third] = (await strip()).slice(1);
      await more('more.join');
      await sheet.locator('.menu button', { hasText: third }).click();
      await saw('superset_with', { what: third });
      await look('superset');
      if (await page.getByRole('button', { name: words('dock.enter_weight') }).count()) await weigh('5');
      await x.next();
      if (await top.locator('.ask').count()) await press('ask.skip');
      assert.equal(await top.locator('.lift-name h2').innerText(), third);
      assert.equal(await top.locator('.rest').count(), 0, 'no rest inside the round');
      await more('more.split');
      // another order, and an exercise for another one, both can be taken back.
      const before = await strip();
      await top.locator('.strip-end').first().click();
      await page.waitForTimeout(100);
      const grip = await sheet.locator('.grip').last().boundingBox();
      await page.mouse.move(grip.x + 10, grip.y + 10);
      await page.mouse.down();
      await page.mouse.move(grip.x + 10, grip.y - grip.height * 1.2, { steps: 5 });
      await page.mouse.up();
      await x.back();
      assert.notDeepEqual(await strip(), before);
      const now = await strip();
      await press('swap');
      await top.locator('.rows:not(.off) .pick').first().click();
      assert.notDeepEqual(await strip(), now);
      await press('undo');
      assert.deepEqual(await strip(), now);
      // A lasting note and a target range.
      await more('more.note_add');
      await sheet.locator('textarea').fill('Slow and deep');
      await sheet.locator('.btn.main').click();
      await said(/Slow and deep/);
      await more('more.target_add');
      const f = sheet.locator('.range input');
      const n = await f.count();
      await f.nth(n - 2).fill('8');
      await f.nth(n - 1).fill('10');
      await sheet.locator('.btn.main').click();
      await said(/8 to 10 reps/);
      // another version has its own name and its own last time.
      await top.locator('.strip button', { hasText: second }).click();
      await top.locator('.btn.variant').click();
      await press('variant.grip');
      await sheet.getByRole('button', { name: 'Wide', exact: true }).click();
      await look('version');
      await sheet.locator('.btn.main').click();
      await said(/[Ww]ide/);
      await look('all-of-it');
    },
  ],
  'at the gym: help from a band has no kilograms, help from a machine is taken off': [
    start({
      mine: [
        past('Older', 7, ['pull-up~help:band', done(20, 8), done(20, 8, 5)]),
        past('Newer', 3, ['pull-up~help:band', done(20, 8), done(20, 8, 5)], ['dip~help:machine', done(20, 8), done(20, 8, 3)]),
      ],
    }),
    async x => {
      const { top, look, press, tab } = x;
      const { said, find } = hands(x);
      await tab('gym');
      await x.unfold();
      for (const name of ['Resistance bands', 'Assisted pull-up']) await x.stands(name);
      await tab('home');
      await press('home.start_empty');
      await find('pull-up', 'dip');
      await said(/[Bb]and help/);
      await said(/20 kg, not counted: 8, 8/);
      assert.equal(await top.locator('.editor .dial').count(), 1, 'only reps');
      assert.doesNotMatch(await top.innerText(), /Body ×/, 'not the whole body');
      assert.equal(await top.locator('.tip').count(), 0, 'no extra weight for somebody who needs help');
      await look('band-help');
      await top.locator('.strip button', { hasText: 'Dip' }).click();
      await said(/kg help/);
      await said(/60 with your body/);
      await look('machine-help');
    },
  ],
  'at the gym: the way up with less help from a machine': [
    start({
      mine: [7, 3].map(d => past(`W${d}`, d, ['pull-up~help:machine', done(5, 8), done(5, 8, 3)])),
    }),
    async x => {
      const { top, sheet, look, press, tab, page } = x;
      const { said, find } = hands(x);
      await tab('gym');
      await x.unfold();
      await x.stands('Assisted pull-up');
      await tab('home');
      await press('home.start_empty');
      await find('pull-up');
      await said(/5 kg help/);
      await said(/try it without help/);
      await look('last-step-of-help');
      await press('tip.use');
      await said(/Pull-up/);
      assert.doesNotMatch(await top.innerText(), /kg help/, 'on with the exercise itself');
      // Typing a minus is typing help: the same grip, on the machine.
      await top.locator('.editor .value').first().click();
      await sheet.getByRole('button', { name: /help from a machine/ }).click();
      for (const k of ['2', '0']) await sheet.locator('.keys').getByRole('button', { name: k, exact: true }).click();
      await look('typing-help');
      await press('set');
      await said(/[Mm]achine help/);
      await said(/60 with your body/);
      await look('typed-help');
      await press('back');
      await page.locator('.running').waitFor();
    },
  ],
  'at the gym: negatives, only where they are possible': [
    start({
      without: ['assist-machine'],
      mine: [7, 3].map(d =>
        past(`W${d}`, d, ['pull-up', { ...done(0, 5, 2), down: true }, { ...done(0, 5, 1), down: true }], ['dip', done(0, 5, 1)]),
      ),
    }),
    async x => {
      const { top, look, press, sheet } = x;
      const { said, find } = hands(x);
      await press('home.start_empty');
      await find('pull-up', 'dip', 'biceps curl');
      await said(/negatives: 5, 5/);
      await said(/Try one full rep first/);
      assert.doesNotMatch(await top.innerText(), /Start with a few/, 'only the first time');
      await look('negatives');
      await top.locator('.lift-name h2').click();
      assert.equal(await top.getByRole('button', { name: 'Negatives', exact: true }).getAttribute('aria-pressed'), 'true');
      await said(/Get up from a box/);
      await look('negatives-picture');
      await press('exercise.both_ways');
      assert.doesNotMatch(await top.innerText(), /Get up from a box/);
      await x.back();
      await press('tip.use');
      assert.match(await top.locator('.btn.variant').innerText(), /No help/);
      assert.equal(await top.locator('.set-row', { hasText: 'negatives' }).count(), 1, 'the second set stays');
      await press('done');
      await press('done');
      await said(/could you have lowered with control/);
      await look('negatives-asked');
      await top.locator('.answers button').nth(1).click();
      await top.locator('.strip button', { hasText: 'Dip' }).click();
      await top.locator('.btn.variant').click();
      await sheet.locator('.variant-list li', { hasText: 'Negatives' }).locator('button').click();
      await sheet.locator('.btn.main').click();
      await said(/lowerings/);
      await top.locator('.strip button', { hasText: 'curl' }).click();
      await top.locator('.btn.variant').click();
      assert.doesNotMatch(await sheet.innerText(), /Negatives/, 'not on a curl');
      await x.back();
      await top.locator('.strip button', { hasText: 'Pull-up' }).click();
      await top.locator('.btn.variant').click();
      await look('easier-ways');
      const ways = await sheet.locator('.variant-list li').allInnerTexts();
      assert.match(
        ways.find(w => /[Mm]achine/.test(w)),
        /Not on the gym's list/,
        'what this gym lacks says so',
      );
      await sheet.getByRole('button', { name: /Lat pulldown/ }).click();
      await sheet.locator('.btn.main').click();
      await said(/Lat pulldown/);
    },
  ],
  'at the gym: own bands, and a test of how much one helps': [
    start({ mine: [past('W', 3, ['pull-up~help:band', done(0, 10), done(0, 10, 1)])] }),
    async x => {
      const { top, sheet, look, press, tab } = x;
      const { said, find } = hands(x);
      await tab('gym');
      await x.unfold();
      await x.stands('Resistance bands');
      await tab('home');
      await press('home.start_empty');
      await find('pull-up');
      await top.getByRole('button', { name: /Any band/ }).click();
      await press('band.add');
      await sheet.getByRole('textbox', { name: 'Name' }).fill('Thick one');
      await sheet.getByRole('button', { name: 'Green' }).click();
      await look('band-new');
      await press('band.test');
      await sheet.getByRole('textbox', { name: 'Dumbbell at the lower mark' }).fill('30');
      await sheet.getByRole('textbox', { name: 'Dumbbell at the upper mark' }).fill('10');
      assert.match(await sheet.innerText(), /\(30 \+ 10\) \/ 2 = about 20 kg help/);
      await look('band-test');
      await press('save');
      await said(/Thick one, about 20 kg help/);
      await look('band-on-the-set');
      assert.equal(await top.locator('.editor .dial').count(), 1, 'only reps');
      await press('all_done');
      await top.locator('.answers button').nth(1).click();
      await press('finish.short');
      await said(/Thick one, about 20 kg help: 10, 10/);
      await look('band-saved');
    },
  ],
  'one line from a band to a belt, the thinner band next, and what is new': [
    start({
      settings: {
        bands: [
          { id: 'g', name: 'Green one', dot: 'green', kg: 30, from: 'typed' },
          { id: 'r', name: 'Red one', dot: 'red', kg: 15, from: 'printed' },
        ],
      },
      mine: [
        past('A', 40, ['pull-up~help:band', { ...done(0, 10, 1), band: { id: 'g', name: 'Green one', kg: 30 } }]),
        past('B', 33, ['pull-up~help:band', { ...done(0, 10, 1), band: { id: 'g', name: 'Green one', kg: 30 } }]),
        past('C', 20, ['pull-up~help:machine', done(20, 8, 2)]),
        past('D', 12, ['pull-up~help:machine', done(10, 8, 2)]),
        past('E', 5, ['pull-up', done(0, 5, 1), { ...done(0, 6, 1), down: true }]),
      ],
    }),
    async x => {
      const { page, top, look, press, tab } = x;
      const { said } = hands(x);
      await tab('library');
      await top.getByRole('button', { name: 'Exercises', exact: true }).click();
      await top.getByRole('searchbox').fill('pull-up');
      await top.getByText('Pull-up', { exact: true }).first().click();
      const chart = top.locator('.progress');
      await chart.scrollIntoViewIfNeeded();
      assert.equal(await chart.locator('circle.machine').count(), 3, 'two points and the key');
      assert.equal(await chart.locator('circle.band').count(), 3);
      await said(/Most negatives in one set 6 reps/);
      await look('one-line');
      await page.goBack();
      await tab('you');
      await top.getByRole('button', { name: /My bands/ }).click();
      await said(/about 30 kg help, your own estimate/);
      await look('my-bands');
      await top.getByRole('button', { name: 'Remove Red one' }).click();
      await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
      await said(/about 15 kg help, printed on the band/);
      await page.goBack();
      await press('help', {}, false);
      await top.getByRole('button', { name: /What is new/ }).click();
      await look('what-is-new');
      await page.goBack();
      await page.goBack();
    },
  ],
  'harder ways and what takes practice': [
    { ...start({}), width: 384 },
    async x => {
      const { page, top, sheet, look, press, tab } = x;
      const { find, said } = hands(x);
      await tab('library');
      await press('exercises');
      await top.getByRole('searchbox').fill('lat pulldown');
      await top.locator('.rows .row-main').first().click();
      await press('variant.all');
      assert.match(await sheet.innerText(), /Harder/);
      await look('harder');
      await sheet.locator('.variant-list button').first().click();
      await sheet.locator('.btn.main').click();
      await page.goBack();
      await page.goBack();
      await tab('home');
      await press('home.start_empty');
      await find('Deadlift');
      await top.locator('.lift-name h2').click();
      await said(/Takes practice/);
      await said(/Back and hips/);
      await look('takes-practice');
      await page.goBack();
      await press('swap');
      await said(/Takes practice/);
      await look('swap');
    },
  ],
  'the better calf raise, what a movement was compared with, and a step-up in three ways': [
    { ...start({}), width: 384 },
    async x => {
      const { page, top, sheet, look, press, tab } = x;
      const { said } = hands(x);
      await tab('library');
      await press('exercises');
      const search = top.getByRole('searchbox');
      await search.fill('calf raise');
      await top
        .locator('.rows .row-main', { hasText: /^Calf raise/ })
        .first()
        .click();
      const better = top.getByRole('button', { name: 'Single-leg calf raise', exact: true });
      await better.scrollIntoViewIfNeeded();
      await said(/balance is trained too/);
      await look('better');
      await better.click();
      await said(/0 kg/);
      await press('origin.open');
      const link = sheet.getByRole('link', { name: /Arnsdorff 2011/ });
      await link.scrollIntoViewIfNeeded();
      assert.match(await link.getAttribute('href'), /PMC4738962$/);
      await look('compared');
      await page.goBack();
      await page.goBack();
      await page.goBack();
      await search.fill('lateral step-up');
      await top.locator('.rows .row-main').first().click();
      await said(/arms free for balance/);
      await look('own-weight');
      await press('variant.all');
      await look('three-ways');
      await sheet.getByRole('button', { name: 'Held in front of the chest' }).click();
      await look('one-weight');
      await sheet.locator('.btn.main').click();
      await said(/close to the chest/);
      await look('chest');
    },
  ],
  'harder ways and practice in Czech, dark, on a small phone': [
    { ...start({}), locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    async x => {
      const { page, top, sheet, look, press, tab } = x;
      const { find, said } = hands(x);
      await tab('library');
      await press('exercises');
      await top.getByRole('searchbox').fill('stahování');
      await top.locator('.rows .row-main').first().click();
      await press('variant.all');
      assert.match(await sheet.innerText(), /Těžší/);
      await look('harder');
      await sheet.locator('.variant-list button').first().click();
      await sheet.locator('.btn.main').click();
      await page.goBack();
      await page.goBack();
      await tab('home');
      await press('home.start_empty');
      await find('Mrtvý tah');
      await top.locator('.lift-name h2').click();
      await said(/Chce to nácvik/);
      await said(/záda a kyčle/);
      await look('takes-practice');
      await page.goBack();
      await press('swap');
      await said(/Chce to nácvik/);
      await look('swap');
    },
  ],
  'easier versions in Czech, dark, on a small phone': [
    {
      ...start({
        settings: {
          bands: [
            { id: 'g', name: 'Zelená z Decathlonu, ta tlustá', dot: 'green', kg: 30, from: 'printed' },
            { id: 'r', name: 'Červená', dot: 'red' },
          ],
        },
        mine: [7, 3].map(d =>
          past(`W${d}`, d, [
            'pull-up~help:band',
            { ...done(0, 10, 1), band: { id: 'g', name: 'Zelená z Decathlonu, ta tlustá', kg: 30 } },
          ]),
        ),
      }),
      locale: 'cs-CZ',
      dark: true,
      width: 340,
      height: 640,
    },
    async x => {
      const { page, top, sheet, look, press, tab } = x;
      const { find, said } = hands(x);
      await tab('gym');
      await x.unfold();
      await x.stands('gumy');
      await tab('home');
      await press('home.start_empty');
      await find('Shyb', 'Klik');
      await said(/tenčí odporovou gumu, Červená/);
      await look('thinner-band');
      await press('tip.use');
      await said(/Červená/);
      await top.locator('.which-band').click();
      await look('which-band');
      await press('band.add');
      await look('new-band');
      await sheet.locator('input').first().fill('Modrá');
      await press('band.test');
      await look('test');
      await page.goBack();
      await top.locator('.strip button').nth(2).click();
      await top.locator('.btn.variant').click();
      await sheet.locator('.variant-list button', { hasText: 'Negativní' }).click();
      assert.match(await sheet.innerText(), /Začni jen s pár/);
      await look('negatives');
      await sheet.locator('.btn.main').click();
      await top.locator('.btn.variant').click();
      await look('easier');
      await page.goBack();
      await press('done');
      await look('asked');
    },
  ],
  'at the gym: the steps say the depth of the squat that was picked': [
    start({}),
    async x => {
      const { page, top, sheet, look, press } = x;
      const { find, more } = hands(x);
      await press('home.start_empty');
      await find('back squat');
      for (const [chip, says] of [
        [/quarter/i, /60 degrees/],
        [/parallel/i, /parallel to the floor/],
      ]) {
        await top.locator('.btn.variant').click();
        await sheet.getByRole('button', { name: chip }).last().click();
        await sheet.locator('.btn.main').click();
        await more('more.about');
        const steps = top.locator('.cues');
        await steps.scrollIntoViewIfNeeded();
        assert.match(await steps.innerText(), says);
        assert.doesNotMatch(await steps.innerText(), /as far as you can/);
        await look(`steps-${chip.source}`);
        await page.goBack();
      }
    },
  ],
  'at the gym: nothing in the hands is 0 kg, and the exercise that was only that still opens': [
    start({
      mine: [
        past('Old', 9, ['bodyweight-patrick-step-up', done(0, 8, 2), done(0, 8, 2)]),
        past('New', 4, ['patrick-step-up', done(0, 8, 3), done(0, 8, 3)]),
      ],
      templates: [{ id: 't1', name: 'Old plan', items: [{ ex: 'bodyweight-patrick-step-up', sets: 2 }] }],
    }),
    async x => {
      const { top, look, press, tab } = x;
      const { said, find, weigh, more } = hands(x);
      await tab('library');
      await top.getByText('Old plan').first().click();
      await said(/Bodyweight Patrick step-up/);
      await look('old-plan');
      await tab('home');
      await press('home.start_empty');
      await top.locator('input[type=search]').fill('patrick');
      assert.equal(await top.locator('.rows .pick').count(), 1);
      await find('patrick');
      assert.equal(await top.locator('button.value').first().innerText(), '0');
      await look('as-last-time');
      await weigh('5');
      await weigh('0');
      assert.equal(await top.locator('button.value').first().innerText(), '0');
      await look('nothing-in-the-hands');
      await x.next();
      await said(/0 × \d|0 kg/);
      await look('one-set');
      await more('more.about');
      await look('steps');
    },
  ],
  'a slip of the finger is asked about once, and a note stays however its window is closed': [
    start({}),
    async x => {
      const { top, page, sheet, press, look, words, back } = x;
      const { keys, find, more } = hands(x);
      await press('home.start_empty');
      await find('back squat');
      const field = top.locator('button.value').first();
      await field.click();
      await keys('1000');
      const set = sheet.locator('.btn.main');
      await set.click();
      assert.match(await sheet.locator('.warn').innerText(), /100/, 'it says what was the most');
      assert.equal(await set.innerText(), words('keypad.keep'));
      await look('is-that-right');
      await sheet.locator('.keys button').last().click();
      assert.equal(await sheet.locator('.warn').count(), 0, 'gone with the next key');
      await sheet.locator('.keys button').nth(10).click();
      await set.click();
      await set.click();
      assert.match(await field.innerText(), /1.?000/, 'the second tap keeps it');
      await field.click();
      await keys('105');
      await set.click();
      assert.equal(await sheet.count(), 0, 'a usual step asks nothing');
      // The window of the note, closed without Save.
      await more('more.note_add');
      await sheet.locator('textarea').fill('Seat on 4');
      await back();
      await top.locator('.note', { hasText: 'Seat on 4' }).waitFor();
      await look('note-kept');
      await page.locator('.toast button').click();
      await top.locator('.note', { hasText: 'Seat on 4' }).waitFor({ state: 'detached' });
      await more('more.note_add');
      await sheet.locator('textarea').fill('Seat on 5');
      await page.mouse.click(190, 20);
      await top.locator('.note', { hasText: 'Seat on 5' }).waitFor();
      await x.reload();
    },
  ],
  'at the gym: bars, body weight, holds, warm-up, rest by hand': [
    start({ settings: { rest: 'hand' } }),
    async x => {
      const { page, top, sheet, look, press, saw } = x;
      const { said, keys, find, group } = hands(x);
      await press('home.start_empty');
      await find('back squat', 'pull-up', 'plank');
      // another bar in the middle of the exercise. The plates stay, 2 x 40.
      await top.locator('button.value').first().click();
      await press('bar.other');
      await keys('15');
      await said(/./);
      assert.match(await sheet.innerText(), /15 bar \+ 2 × 40 = 95/);
      await look('other-bar');
      await sheet.locator('.btn.main').click();
      assert.match(await top.locator('button.value').first().innerText(), /^95$/);
      // no rest by itself, only when it is asked for.
      await x.next();
      assert.equal(await top.locator('.rest').count(), 0);
      await page.getByRole('button', { name: /^Rest \d/ }).click();
      await top.locator('.rest').waitFor();
      await press('rest.skip');
      // the body counts, 80 kg and 10 kg more.
      await top.locator('.strip button', { hasText: 'Pull-up' }).click();
      await top.locator('button.value').first().click();
      await keys('10');
      await sheet.locator('.btn.main').click();
      await saw('also.body', { all: 90 });
      // a hold is timed and logs its seconds.
      await top.locator('.strip button', { hasText: 'Plank' }).click();
      await press('dock.start_hold', { n: 30 });
      await page.waitForTimeout(2100);
      await look('hold');
      await press('stop');
      await said(/\b[23] s/);
      // the warm-up is one field, by hand or timed.
      await top.locator('.strip button').first().click();
      await press('warmup.more');
      await press('warmup.more');
      await said(/2 min/);
      await press('warmup.time');
      const bar = top.locator('button.when').first();
      assert.match(await bar.innerText(), /^since \d+:\d\d( [AP]M)?$/, 'only the warm-up counts now');
      await said(/part of the workout/);
      await look('warm-up-runs');
      await top.locator('.strip button', { hasText: 'Pull-up' }).click();
      assert.match(await top.locator('.strip button').first().innerText(), /running/);
      // The first set ends it.
      await x.next();
      assert.doesNotMatch(await top.locator('.strip button').first().innerText(), /running/);
      await top.locator('.strip button').first().click();
      await said(/1 min/);
      await look('warm-up');
      assert.equal(await group('ask.question').count(), 0);
    },
  ],
  'dumbbells: the next one there is, the bigger beside it, and the racks of the gym': [
    start({
      mine: [10, 6, 3].map(days => past(`Fly ${days}`, days, ['dumbbell-fly', done(6, 13), done(6, 13, 1)])),
    }),
    async x => {
      const { top, look, press, saw, tab } = x;
      const { find, weigh } = hands(x);
      const value = async () => (await top.locator('button.value').first().innerText()).replace(',', '.');
      await press('home.start_empty');
      await find('dumbbell chest fly');
      await saw('tip.up', { kg: '7 kg each' });
      await look('next-dumbbell');
      await top.locator('.tip .link').click();
      assert.equal(await value(), '8');
      const up = () => top.locator('.dial').first().locator('button').last().click();
      await up();
      await up();
      await up();
      assert.equal(await value(), '12');
      await weigh('12');
      await up();
      assert.equal(await value(), '14');
      await press('finish.short');
      await x.page.locator('.sheet .danger').click();
      await tab('gym');
      await x.unfold();
      await top.getByText(x.words('gym.dumbbells_second'), { exact: true }).click();
      await look('racks');
      await tab('home');
      await press('home.start_empty');
      await find('dumbbell chest fly');
      await top.locator('.tip .link', { hasText: /7[.,]5/ }).waitFor();
      await look('second-rack');
    },
  ],
  'a changed template is asked about once, and each answer does what it says': [
    start({ templates: [{ id: 't', name: 'Legs', items: [{ ex: 'back-squat', sets: 2 }] }] }),
    async x => {
      const { page, top, sheet, look, press, saw, tab } = x;
      const { find } = hands(x);
      const train = async () => {
        await press('home.start_now', { name: 'Legs' });
        await top.locator('.strip-row .add').click();
        await find('push-up');
        for (let k = 0; k < 2; k++) {
          await press('all_done');
          await press('ask.skip');
          await page.locator('.toast span').click(); // a tap on its words puts it away
        }
        await press('finish.short');
        if (await sheet.count()) await sheet.locator('.btn.main').click();
        await saw('summary.differs', { name: 'Legs' });
      };
      const exercises = async () => {
        await press('close');
        await tab('library');
        const text = await top.locator('.rows li').allInnerTexts();
        await tab('home');
        return text;
      };
      await train();
      await look('question');
      await press('summary.just_today');
      assert.doesNotMatch((await exercises()).join(), /Push-up/);
      await train();
      await press('summary.update', { name: 'Legs' });
      assert.match((await exercises()).join(), /Push-up/);
    },
  ],
  'gyms: what is missing goes to the bottom with another way, and back with undo': [
    start({}),
    async x => {
      const { page, top, sheet, look, press, saw, tab } = x;
      const { find, said, strip } = hands(x);
      // No rack here, so no squat with a bar.
      await tab('gym');
      await x.unfold();
      await x.stands('Leg press', false);
      await tab('library');
      await press('exercises');
      // With the keyboard open about 370 px are left: the results must still be in sight.
      const { width, height } = page.viewportSize();
      await page.setViewportSize({ width: 340, height: 370 });
      const search = top.locator('input[type=search]');
      await search.click();
      const at = await top.locator('.finder .rows li').first().boundingBox();
      assert.ok(at.y + at.height <= 370, `the first exercise ends at ${at.y + at.height}`);
      await search.fill('dips');
      const second = await top.locator('.finder .rows li').nth(1).boundingBox();
      assert.ok(second.y + second.height <= 370, `the second result ends at ${second.y + second.height}`);
      await look('search-with-the-keyboard');
      // The muscle filter stays while searching, and what it leaves out stands below it.
      const chip = top.locator('.finder .chips button', { hasText: /^Biceps$/ });
      await search.fill('row');
      await chip.click();
      await search.fill('curl');
      assert.equal(await chip.getAttribute('aria-pressed'), 'true');
      await saw('list.outside');
      const heads = await top.locator('.finder').innerText();
      assert.ok(heads.indexOf('Dumbbell curl') < heads.indexOf('Outside the filter') || !heads.includes('Dumbbell curl'));
      assert.match(await top.locator('.finder section.area').last().innerText(), /leg curl/i);
      await look('search-within-a-muscle');
      await chip.click();
      await page.setViewportSize({ width, height });
      // Many names: eight of them, a picture beside each, and the equipment to choose from.
      await search.fill('row');
      const list = top.locator('.finder > .rows').first();
      assert.equal(await list.locator('li').count(), 8);
      await list.locator('.mini img').first().waitFor();
      assert.ok(
        await list
          .locator('.mini img')
          .first()
          .evaluate(e => e.decode().then(() => e.naturalWidth === 112)),
      );
      const byMachine = top.locator('.finder .chips button', { hasText: /^Machine \d+$/ });
      await byMachine.click();
      await look('search-by-equipment');
      const names = await top.locator('.finder .rows li b').allInnerTexts();
      assert.ok(names.includes('Machine row') && !names.includes('Seated cable row'), names.join());
      await byMachine.click();
      await top
        .locator('.finder .btn', { hasText: /^Show all/ })
        .first()
        .click();
      assert.ok((await list.locator('li').count()) > 20);
      await search.fill('leg press');
      await saw('list.not_possible');
      assert.match(await top.locator('.rows.off').innerText(), /Missing: Leg press/);
      await look('greyed-out');
      // A past workout with it names what could be done instead, and one tap takes it.
      await tab('home');
      await press('home.start_now', { name: 'Newer' });
      await top.locator('.strip button', { hasText: 'Leg press' }).click();
      await said(/Missing: Leg press/);
      const before = await strip();
      await top.locator('.warn.tip .btn').first().click();
      assert.notDeepEqual(await strip(), before);
      await look('something-else-instead');
      // another gym in the middle of the workout.
      await top.locator('.bar .when').last().click();
      await press('gyms.add');
      await sheet.locator('input').first().fill('My house');
      await press('gym.add');
      // the pulley ratio is worked out from a measurement.
      await look('house');
      await press('gym.change');
      await sheet.getByText('Iron Hall').first().click();
      // what an empty machine weighs, with where to look and what makers state.
      await x.unfold();
      const machine = top.locator('.rows .split-row').filter({ hasText: 'Hack squat' });
      await machine.click();
      await saw('empty.range', { low: 33.5, high: 75.7 });
      await look('empty-weight');
      await sheet.locator('input').fill('39,5');
      await sheet.locator('.btn.main').click();
      await said(/39\.5 kg/);
      await top.locator('section', { hasText: 'Pulley ratios' }).locator('.split-row').first().click();
      await look('pulley-ratio');
      await sheet.locator('input').fill('48');
      await saw('ratio.found', { ratio: '2 : 1', stack: 40, hand: 20 });
      await sheet.locator('.btn.main').click();
      await said(/2 : 1/);
      // the change is in the history of the gym and can be taken back.
      await press('gym.log');
      await look('gym-changes');
      const undo = top.getByRole('button', { name: 'Undo' });
      const n = await undo.count();
      assert.ok(n >= 2);
      await undo.last().click();
      await page.waitForTimeout(100);
      await x.back();
      await x.unfold();
      assert.ok(await top.locator('.parts li', { hasText: 'Leg press' }).first().getByRole('switch').isChecked());
      assert.equal(typeof find, 'function');
    },
  ],
  'ski erg: ticked in the gym, found, logged in seconds': [
    { ...start({}), width: 384 },
    async x => {
      const { page, top, sheet, look, press, tab, words } = x;
      const { find, said } = hands(x);
      // Without the machine it is not among what this gym can do.
      await press('home.start_empty');
      await top.locator('input[type=search]').fill('skierg');
      assert.equal(await top.locator('.rows:not(.off)', { hasText: 'Ski erg' }).count(), 0);
      await page.goBack();
      await tab('home');
      await top.locator('.gym-line .row-main').click();
      await x.unfold();
      await x.stands('Ski erg');
      await top.locator('.parts li', { hasText: 'Ski erg' }).first().scrollIntoViewIfNeeded();
      await look('ticked');
      await tab('home');
      await press('home.start_empty');
      await find('skierg');
      await said(/Ski erg/);
      await look('workout');
      // By the clock, as a plank, and typed.
      await press('dock.start_hold', { n: 30 });
      await page.waitForTimeout(2100);
      await press('stop');
      await said(/\b[23] s/);
      await top.locator('.lift-name h2').click();
      await said(/half a metre from the machine/);
      await look('its-page');
      await page.goBack();
      // The display of the machine is read off after the set, when the next one is on already.
      await look('read-off');
      await top.getByRole('button', { name: /Metres and calories/ }).click();
      await sheet.getByLabel('Metres').fill('1 0a00');
      await sheet.getByLabel('Calories').fill('62');
      await look('display');
      await page.keyboard.press('Enter');
      await said(/1000 m, 62 kcal/);
      assert.equal(await top.getByRole('button', { name: /Metres and calories/ }).count(), 0, 'nothing left to read off');
      await top.locator('.set-row', { hasText: '1000 m' }).click();
      await top.getByRole('button', { name: /Metres and calories/ }).click();
      assert.equal(await sheet.getByLabel('Metres').inputValue(), '1000');
      await sheet.getByLabel('Metres').fill('1040');
      await sheet.locator('.btn.main').click();
      await look('display-changed');
      await top.getByRole('button', { name: words('finish.short') }).click();
      await sheet.locator('.btn.main').click();
      await said(/\b[23] s \(1040 m, 62 kcal\)/);
      await look('finished');
    },
  ],
  'at the gym: bands, each side, and the instruction of a plan': [
    start({
      templates: [
        {
          id: 't',
          name: 'Sides',
          items: [
            { ex: 'split-squat', sets: 2 },
            { ex: 'pallof-press', sets: 2 },
          ],
        },
      ],
    }),
    async x => {
      const { page, top, sheet, look, press, saw, tab } = x;
      const { said } = hands(x);
      // The band is not in the list of this gym until somebody saw it there.
      await tab('gym');
      await x.unfold();
      await x.stands('Resistance bands');
      await tab('home');
      await x.openPlan('Sides');
      // an instruction of its own beside the person's note.
      await top.locator('li').last().locator('.icon-btn').last().click();
      await sheet.locator('textarea').fill('Three seconds out');
      await press('save');
      await press('plan.start', { n: 2 });
      await said(/each side/i);
      await top.locator('button.value').first().click();
      await sheet.locator('.keys').getByRole('button', { name: '8', exact: true }).click();
      await sheet.locator('.btn.main').click();
      await press('all_done');
      await press('ask.skip');
      await saw('coach.says', { text: 'Three seconds out' });
      await press('editor.stronger');
      await said(/[Bb]lack/);
      await x.next();
      await look('band');
      await press('finish.short');
      await sheet.locator('.btn.main').click();
      await page.waitForTimeout(200);
      await said(/8 kg each: 10, 10 each side/);
      await said(/[Bb]lack band: 10/);
      await look('summary');
    },
  ],
  'planning: favourites, muscles, what is missing, and weights typed two ways': [
    start({}),
    async x => {
      const { page, top, look, press, saw, tab } = x;
      // Pick a muscle, get what fits, the missing ones first and only as an offer.
      await press('muscles');
      await top.locator('.regions button', { hasText: 'Chest' }).click();
      await press('home.choose');
      await press('list.favourites');
      assert.match(await top.locator('.rows').first().innerText(), /Dip/);
      await press('list.favourites');
      await top.locator('.rows .pick').first().click();
      await x.next();
      await press('plan.add');
      await page.locator('.chips button[aria-pressed=true]').first().click();
      await saw('list.round_off');
      await look('what-is-missing');
      await x.back();
      await look('plan');
      await x.back();
      await x.back();
      // the same 100 kg in both ways.
      const shows = async (way, value) => {
        await press('settings');
        await press('settings.training', {}, false);
        await press(`settings.weight_${way}`);
        await tab('home');
        await press('home.start_now', { name: 'Newer' });
        assert.match(await top.locator('button.value').first().innerText(), value, way);
        await press('finish.short');
        await page.locator('.sheet .danger').click();
      };
      await shows('side', /^40$/);
      await shows('read', /^100$/);
      // the calendar has it, and it can be done again.
      await tab('history');
      await top.locator('.rows .row-main').first().click();
      await press('history.repeat');
      await saw('plan.start', { n: 2 });
      await look('again');
    },
  ],
  'damaged settings keep no screen from opening': [
    {
      storage: Object.fromEntries(
        [
          {
            kind: 'settings',
            id: 'me',
            v: 1,
            body: { bands: [null, { id: 'g', name: 'Green' }], weight: 'x', rest: 'x', ask: 'x', hevy: 5 },
          },
          {
            kind: 'device',
            id: 'me',
            v: 1,
            body: {
              theme: 'x',
              scale: 'x',
              style: 'x',
              figure: 'x',
              look: 'x',
              outline: 'x',
              under: 'x',
              language: 'x',
              counter: 'x',
              cloud: 'x',
            },
          },
        ].map(r => [`svalo:${r.kind}/${r.id}`, JSON.stringify(r)]),
      ),
    },
    async x => {
      const { press, saw, tab, look, top } = x;
      await tab('body');
      await tab('library');
      await tab('history');
      await tab('home');
      await press('settings');
      await saw('settings.language');
      for (const key of ['settings.training', 'settings.look', 'settings.language', 'settings.style']) {
        await press(key, {}, false);
        await x.back();
      }
      await tab('you');
      await saw('band.mine');
      await look('you');
      await press('band.mine', {}, false);
      assert.match(await top.innerText(), /Green/);
    },
  ],
  ...Object.fromEntries(
    [
      ['en-GB', false],
      ['cs-CZ', true],
    ].map(([locale, dark]) => [
      `small print waits behind one link at the end, ${locale}`,
      [
        { locale, dark, width: 340 },
        async x => {
          const { page, press, saw, tab, look, top, sheet, back, words } = x;
          /** Closed: the words are not on the screen. One tap on the link and they are, inside the visible part. */
          const opens = async (link, inside, where = top) => {
            const text = where.getByText(words(inside), { exact: true });
            assert.equal(await text.isVisible(), false, inside);
            await where.locator('.more-text summary', { hasText: words(link) }).click();
            await text.waitFor();
            await page.waitForTimeout(100);
            const [t, s] = await Promise.all([
              text.boundingBox(),
              page.locator('.sheet, .layer:not(.below) .scroll').last().boundingBox(),
            ]);
            assert.ok(t.y >= s.y - 1 && t.y + t.height <= s.y + s.height + 1, `${inside} can be read without scrolling`);
            await look(link);
          };
          await tab('library');
          await press('plans');
          await opens('plans.made', 'plans.about');
          await back();
          await press('exercises');
          await top.getByRole('searchbox').fill('back squat');
          await top.locator('.rows .row-main').first().click();
          // What to do stays on the page, the study behind it does not.
          assert.ok((await top.locator('p[data-app]').innerText()).length > 20);
          assert.equal(await top.locator('a').count(), 0);
          await press('origin.open');
          await sheet.getByText(words('origin.tip'), { exact: true }).waitFor();
          assert.ok((await sheet.locator('a.source').count()) >= 2, 'both studies of the tip');
          for (const a of await sheet.locator('a.source').all()) assert.match(await a.getAttribute('href'), /^https:/);
          await sheet.locator('a.source').last().scrollIntoViewIfNeeded();
          await look('sources');
          await back();
          await back();
          await top.getByRole('searchbox').fill('pull-up');
          await top.locator('.rows .row-main').first().click();
          await press('variant.all');
          await press('path.title');
          await press('path.on');
          await saw('path.stop');
          await opens('path.long', 'path.days');
          await tab('you');
          await press('account', {}, false);
          await opens('account.why', 'account.optional');
          await back();
          await top.locator('.tell').click();
          await sheet.locator('img.seen').waitFor();
          await sheet.locator('.more-text summary', { hasText: words('feedback.more_along') }).click();
          // On any server but the official one Svalo promises nothing about copies.
          await sheet.getByText(`${words('feedback.how_long')} ${words('copies.other')}`).waitFor();
        },
      ],
    ]),
  ),
};
