// Reports from every screen. Everything a person can write holds a secret word, and no picture, step, fault or detail may contain it.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { shots } from './use.mjs';

const SECRET = 'Zelda';
/** 83.7 kg of body weight, and what a pull-up with 3 kg makes of it. */
const NEVER = [/zelda/i, /83[.,]7/, /86[.,]7/];
const DAY = 864e5;
const set = (kg, n, more) => ({ kg, n, done: 1, rir: 1, ...more });
const band = { id: 'b1', name: `${SECRET} band`, kg: 20 };
const workout = (id, days, live) => ({
  id,
  name: `${SECRET} day`,
  start: Date.now() - days * DAY,
  ...(live ? {} : { end: Date.now() - days * DAY + 36e5 }),
  gym: 'house',
  bodyKg: 83.7,
  template: 't1',
  items: [
    { id: 'i1', ex: 'pull-up', sets: [set(days, 6), set(days, 5)] },
    { id: 'i2', ex: 'pull-up~help:band', sets: [set(0, 9, { band }), set(0, 5, { down: true })] },
    { id: 'i3', ex: 'back-squat', coach: `${SECRET} says slow`, sets: [set(100, 5), set(90, 5, { drop: true })] },
  ],
});
const rec = (kind, id, body) => [`svalo:${kind}/${id}`, JSON.stringify({ kind, id, v: 1, body })];
const storage = Object.fromEntries([
  rec('settings', 'me', { bodyKg: 83.7, gymId: 'house', bands: [{ ...band, dot: 'red', from: 'typed' }] }),
  rec('device', 'me', { counter: 'off', language: 'auto' }),
  ...[3, 9, 20].map(d => rec('workout', `w${d}`, workout(`w${d}`, d))),
  rec('template', 't1', {
    id: 't1',
    name: `${SECRET} plan`,
    items: [
      { ex: 'pull-up', sets: 3, coach: `${SECRET}, slowly` },
      { ex: 'back-squat', sets: 3 },
    ],
  }),
  ...['pull-up', 'back-squat'].map(ex => rec('note', ex, { text: `Rest 90 s, ask ${SECRET} 1234` })),
  rec('gym', 'house', {
    id: 'house',
    name: `${SECRET} house`,
    place: `${SECRET} street`,
    private: true,
    answers: { 'pull-up-bar': 'here', band: 'here', barbell: 'here', rack: 'here', 'leg-press': 'here', 'lat-pulldown': 'here' },
    bars: [{ id: 'x', part: 'barbell', kg: 20 }],
    empty: {},
    ratio: {},
  }),
  rec('own', 'own-zelda00001', {
    id: 'own-zelda00001',
    name: `${SECRET} row`,
    load: 'plates',
    needs: [['barbell']],
    other: { name: `${SECRET} sled`, gyms: ['house'] },
    muscles: { lats: 1, biceps: 0.5 },
    like: 't-bar-row',
    note: `As ${SECRET} showed it`,
  }),
  rec('buddy', 'z1', {
    id: 'z1',
    name: `${SECRET}na`,
    at: Date.now() - 3 * DAY,
    past: [{ ...workout('z3', 3), items: workout('z3', 3).items.slice(2) }],
  }),
  rec('account', 'last', { id: 'z', name: SECRET }),
]);
/** Runs before the app: keeps what the app draws its picture from. */
const catchPages = () => {
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  window.pages = [];
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    ...src,
    set(v) {
      if (v.startsWith('data:image/svg+xml')) window.pages.push(decodeURIComponent(v.slice(v.indexOf(',') + 1)));
      src.set.call(this, v);
    },
  });
};

const reports = async x => {
  const { page, top, sheet, press, tab, back, words, name: folder } = x;
  const missed = new Set();
  let many = 0;
  let secrets = 0;
  let secret;
  /** Opens the report from this screen and reads all of it. */
  const report = async (name, picture = true) => {
    // biome-ignore lint/performance/useDomNodeTextContent: only what is seen counts
    const seen = await page.evaluate(() => document.querySelector('#app').innerText);
    await page.locator('.sheet .tell, .layer:not(.below) .tell').last().click();
    await sheet.getByText(words('feedback.goes_along')).waitFor();
    if (picture) await sheet.locator('img.seen').waitFor();
    const on = await page.evaluate(() => document.querySelectorAll('.layer:not(.below) .switch input:checked').length);
    for (const s of await sheet.locator('.along summary').all()) await s.click();
    const told = await sheet.innerText();
    const html = await page.evaluate(() => window.pages.splice(0));
    assert.equal(html.length, picture ? 1 : 0, `${name}: ${picture ? 'a' : 'no'} picture`);
    // The outlines of the flat body are full of numbers, and one may be that of the weight.
    const drawn = (html[0] ?? '').replace(/<style>[\s\S]*?<\/style>|(?<=<path[^>]*) d="[^"]*"/g, '');
    for (const re of [...NEVER, ...(secret ? [secret] : [])]) {
      assert.doesNotMatch(told, re, `${name}: the details`);
      assert.doesNotMatch(drawn, re, `${name}: the picture`);
    }
    assert.match(told, /style: /);
    const text = drawn.replace(/<[^>]+>/g, '\n').replaceAll('&amp;', '&');
    if (picture)
      for (const line of seen.split('\n'))
        if (line.trim() && !text.includes(line.trim()) && !NEVER.some(re => re.test(line))) missed.add(`${name}: ${line.trim()}`);
    // A switch that is on must not be drawn as off, in the screen or in what lies below it.
    if (picture) assert.ok((drawn.match(/<input[^>]*checked/g) ?? []).length >= on, `${name}: ${on} switches are on`);
    if (picture)
      writeFileSync(
        `${shots}/${folder}/${name}.jpg`,
        Buffer.from((await sheet.locator('img.seen').getAttribute('src')).split(',')[1], 'base64'),
      );
    many++;
    if (NEVER.some(re => re.test(seen))) secrets++;
    await back();
  };
  const r = report;

  await r('home');
  await press('muscles');
  await r('muscles');
  await back();
  for (const [key, name, from] of [
    ['band.mine', 'bands', 'you'],
    ['files', 'files', 'you'],
    ['help', 'help', 'you'],
    ['settings.training', 'training', 'settings'],
    ['settings.look', 'look', 'settings'],
    ['settings.language', 'language', 'settings'],
    ['data', 'data', 'settings'],
    ['credits', 'credits', 'help'],
    ['changes', 'changes', 'help'],
  ]) {
    await tab(from === 'settings' ? 'home' : 'you');
    if (from !== 'you') await press(from, {}, false);
    if (name === 'bands' || name === 'training') await r(from);
    await press(key, {}, false);
    await r(name);
    if (name === 'bands') {
      await top
        .getByRole('button', { name: new RegExp(`^${SECRET} band`) })
        .first()
        .click();
      await r('band');
      await press('band.test');
      await r('band-test');
      await back();
      if (await page.locator('.sheet').count()) await back();
    }
    await back();
  }
  await tab('you');
  await press('account', {}, false);
  await r('account', false);
  await back();
  await tab('body');
  await page.locator('.figure canvas').waitFor();
  await r('body');
  await tab('history');
  await r('history');
  await top.locator('.rows .row-main').first().click();
  await r('past');
  await back();
  await tab('library');
  await r('templates');
  await press('link.paste');
  await r('paste', false);
  await back();
  await top.locator('.rows .row-main').first().click();
  await r('template');
  await press('send');
  await r('send', false);
  await back();
  await top
    .locator(`.icon-btn[aria-label^="${words('more_for', { what: '' }).trim()}"]`)
    .first()
    .click();
  await r('planned');
  await back();
  await press('plan.add');
  await r('pick');
  await back();
  await back();
  await press('exercises');
  await r('exercises');
  await top.getByRole('searchbox').fill(SECRET);
  await r('search');
  await top.getByRole('searchbox').fill('pull-up');
  await top.locator('.rows .row-main').first().click();
  await page.locator('.figure canvas').waitFor();
  await top.locator('.progress').scrollIntoViewIfNeeded();
  await r('exercise');
  await press('origin.open');
  await r('origin');
  await back();
  await back();
  // What a person made themselves: its name, its words and its equipment.
  await top.getByRole('searchbox').fill(`${SECRET} row`);
  await top.locator('.rows .row-main').first().click();
  await page.locator('.figure canvas').waitFor();
  await r('own-exercise');
  await press('own.change');
  await r('own-form', false);
  await back();
  await press('own.ask');
  await r('own-ask', false);
  await back();
  await press('own.join_other');
  await r('own-join', false);
  await back();
  await back();
  await top.getByRole('searchbox').fill('pull-up');
  await top.locator('.rows .row-main').first().click();
  await page.locator('.figure canvas').waitFor();
  await press('variant.all');
  await r('variant');
  await press('path.title');
  await r('path-start');
  await press('path.on');
  await r('path');
  await back();
  await back();
  await tab('gym');
  await r('gym');
  await press('rename');
  await r('gym-name');
  await back();
  await press('gym.change');
  await r('gyms');
  await back();
  await tab('home');
  await x.openPlan(SECRET);
  await r('plan');
  await x.next();
  await r('workout');
  await top.locator('.when').first().click();
  await r('when');
  await back();
  await top.locator('button.value').first().click();
  await r('keypad');
  await back();
  await top.locator('.strip-end').first().click();
  await r('order');
  await back();
  for (const key of ['more.note_edit', 'more.join', 'more.target_add', 'more.swap']) {
    await top.locator('.lift-head .icon-btn').last().click();
    if (key === 'more.note_edit') await r('more');
    if (!(await sheet.getByRole('button', { name: words(key), exact: true }).count())) {
      await back();
      continue;
    }
    await press(key);
    await r(key.replace('.', '-'));
    await back();
    if (await page.locator('.sheet').count()) await back();
  }
  await press('done');
  await r('after-a-set');
  await press('finish.short');
  await r('finish');
  await sheet.locator('.btn.main').click();
  await page.waitForTimeout(500);
  await r('summary');
  // A friend at the same bar: their name stands on half the screen.
  await x.next();
  await tab('home');
  await x.openPlan(SECRET);
  await top.getByRole('button', { name: words('turns') }).click();
  await sheet.locator('.switch').first().click();
  // Somebody new, called like a word of the app.
  const odd = words('tab.library');
  await sheet.getByRole('textbox').fill(odd);
  await press('turns.add');
  await r('turns', false);
  await press('turns.start', { n: 3 });
  secret = new RegExp(`\\b${odd}\\b`);
  await top.locator('.strip button').nth(2).click();
  for (const name of ['together', 'together-second', 'together-third']) {
    await r(name);
    await x.next();
    // Somebody new has no weight yet.
    if (await page.locator('.sheet').count()) {
      for (const k of ['4', '0']) await sheet.locator('.keys').getByRole('button', { name: k, exact: true }).click();
      await press('set');
      await x.next();
    }
    while (await top.locator('.ask').count()) {
      await r(`${name}-question`);
      await top.locator('.answers button').nth(1).click();
    }
  }
  await top.locator('.lift .acts .btn').last().click();
  await r('together-swap');
  await back();
  await press('finish.short');
  await sheet.locator('.btn.main').click();
  await page.waitForTimeout(500);
  await r('together-summary');
  secret = undefined;
  await top.locator('.line').first().click();
  await r('hand', false);
  await back();
  await x.next();
  await tab('you');
  await press('turns', {}, false);
  await r('buddies', false);
  assert.ok(many > 34 && secrets > 25, `${many} reports, ${secrets} of screens with a secret on them`);
  if (process.env.COVERED) console.log([...missed].join('\n'));
};
export const REPORTS = {
  'reports: a secret word in everything a person writes is in no picture, step or detail': [
    { storage, init: catchPages },
    reports,
  ],
  'reports: the same in Czech, dark': [{ storage, init: catchPages, locale: 'cs-CZ', dark: true }, reports],
};
