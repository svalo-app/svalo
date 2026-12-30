// You, Settings and every page under them: each change shows in the picture on top at once, and stays after a new start.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bridge } from './bridge.mjs';

const CZECH = JSON.parse(readFileSync(new URL('../../src/exercises/names/cs.json', import.meta.url), 'utf8')).exercises;

const set = (kg, n) => ({ kg, n, done: 1, rir: 1 });
const body = {
  settings: { bodyKg: 80, gymId: 'house', language: 'auto' },
  gyms: [
    {
      id: 'house',
      name: 'Garage',
      private: true,
      answers: { barbell: 'here', rack: 'here', bench: 'here', dumbbells: 'here', 'pull-up-bar': 'here' },
      bars: [{ id: 'x', part: 'barbell', kg: 20 }],
      empty: {},
      ratio: {},
    },
  ],
};
const start = Date.now() - 2 * 864e5;
const rec = (kind, id, b) => [`svalo:${kind}/${id}`, JSON.stringify({ kind, id, v: 1, body: b })];
const workout = {
  id: 'w1',
  name: 'Legs',
  start,
  end: start + 36e5,
  gym: 'house',
  bodyKg: 80,
  items: [
    { id: 'a', ex: 'back-squat', sets: [set(100, 5)] },
    { id: 'b', ex: 'dumbbell-bench-press', sets: [set(24, 8)] },
  ],
};
/** Weights typed as the total of both dumbbells: a choice that is gone. */
const storage = Object.fromEntries([
  rec('settings', 'me', body.settings),
  rec('device', 'me', { weight: 'total' }),
  rec('gym', 'house', body.gyms[0]),
  rec('workout', 'w1', workout),
]);
const walk = async ({ page, top, look, press, tab, back, words, reload }) => {
  const tried = top.locator('.tried-out');
  const has = async (what, yes = true) =>
    assert.equal((await tried.innerText()).replace(/\u00a0/g, ' ').includes(what), yes, `${what} in ${await tried.innerText()}`);
  const kept = () => page.evaluate(() => localStorage.getItem('svalo:workout/w1'));
  const before = await kept();
  await tab('you');
  await look('you');
  for (const [key, name] of [
    ['weigh.title', 'body-weight'],
    ['running', 'running'],
    ['files', 'files'],
    ['help', 'help'],
  ]) {
    await press(key, {}, false);
    await look(name);
    await back();
  }
  // Both ways lead to the same page.
  await top.getByRole('button', { name: words('settings'), exact: true }).click();
  await look('settings-from-you');
  await tab('home');
  await press('settings');
  await press('settings.training', {}, false);
  await look('training');
  await has(words('unit.each'));
  await has('100');
  await press('settings.weight_side');
  await has('40');
  await look('one-side');
  await press('settings.ask_never');
  await has(words('settings.asks_last'), false);
  await press('settings.rest_off');
  await has(words('settings.rests_auto'), false);
  await top.locator('label.switch', { hasText: words('plates.show') }).click();
  await has(words('plates.each'));
  await look('plates');
  // The picture stays in sight while the page moves under it.
  await top.locator('.scroll').evaluate(e => e.scrollTo(0, 400));
  await page.waitForTimeout(100);
  assert.ok((await tried.boundingBox()).y < 120 && (await tried.boundingBox()).y >= 0, 'the picture stays on top');
  await look('scrolled');
  await back();
  await press('settings.look', {}, false);
  await look('appearance');
  await press('settings.theme_dark');
  await look('appearance-dark');
  await back();
  await press('settings.style', {}, false);
  await page.waitForTimeout(1200);
  await look('body-and-muscles');
  await back();
  await press('settings.language', {}, false);
  await look('language');
  const squat = CZECH['back-squat'];
  const pick = name => page.getByRole('radiogroup').nth(1).getByRole('radio', { name, exact: true }).click();
  await pick('Čeština');
  await has(squat);
  await pick('English');
  await has('Back squat');
  await has(words('reps')); // the app speaks on as before
  await look('exercises-in-english');
  await page.getByRole('radiogroup').nth(1).getByRole('radio').first().click();
  await back();
  await press('data', {}, false);
  await look('data');
  await reload();
  await tab('home');
  await press('settings');
  await press('settings.training', {}, false);
  await has('40');
  assert.equal(await kept(), before, 'a saved workout is left as it was');
};
/** Change how the body looks while looking at it. The button is on every large body, the sheet covers none of it. */
const onTheBody = async ({ page, look, tab, words }) => {
  const sheet = page.locator('.sheet.low');
  const canvas = page.locator('.figure canvas');
  const open = () =>
    page
      .locator('.figure-tools, .large')
      .getByRole('button', { name: words('settings.style'), exact: true })
      .click();
  const above = async what => {
    await page.waitForTimeout(400);
    const [body, over] = [await canvas.boundingBox(), await sheet.boundingBox()];
    assert.ok(body.y + body.height <= over.y + 14, `${what}: the sheet covers the body`);
    assert.ok(body.height > 200, `${what}: the body is ${body.height} px high`);
  };
  const pick = async key => {
    const b = sheet.getByRole('button', { name: words(key), exact: true });
    await b.click();
    await page.waitForTimeout(400);
    assert.equal(await b.getAttribute('aria-pressed'), 'true');
  };
  await tab('body');
  await canvas.waitFor();
  await open();
  await above('the tab');
  const picture = async () => (await page.screenshot({ clip: { x: 60, y: 100, width: 200, height: 120 } })).toString('base64');
  const before = await picture();
  await pick('look.xray');
  assert.notEqual(await picture(), before, 'the body on the screen changes with the tap');
  await look('the-tab');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });
  await page
    .locator('.figure-tools')
    .getByRole('button', { name: words('body.full'), exact: true })
    .click();
  await page.locator('.stage.full canvas').waitFor();
  const high = (await canvas.boundingBox()).height;
  await open();
  await above('one body');
  await pick('look.muscle');
  await look('one-body');
  await page.goBack();
  await sheet.waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  assert.equal((await canvas.boundingBox()).height, high, 'the body has its whole room again');
  await page.goBack();
  await tab('library');
  await page.getByText(words('exercises'), { exact: true }).first().click();
  await page.locator('input[type=search]').fill('hammer curl');
  await page.locator('.layer:not(.below) .rows li button').last().click();
  await page.locator('.enlarge').click();
  await page.locator('.large canvas').waitFor();
  await open();
  await above('a movement');
  await pick('look.wire');
  await look('a-movement');
  // Only the upper of two windows closes.
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.large').count(), 1);
};
export const SETTINGS = {
  'how the body looks, changed on the body itself': [{ storage, width: 384 }, onTheBody],
  'how the body looks, changed on the body itself, Czech, dark, small phone': [
    { storage, width: 320, height: 568, dark: true, locale: 'cs-CZ' },
    onTheBody,
  ],
  'You and Settings, each choice shows at once': [{ storage, width: 384 }, walk],
  'You and Settings in Czech, dark, on a small phone': [{ storage, width: 340, dark: true, locale: 'cs-CZ' }, walk],
  'the installed app: privacy and what Svalo is not, without an account': [
    { shell: true, init: bridge, locale: 'sk-SK', dark: true },
    async ({ page, top, tab, press, look, words }) => {
      await tab('you');
      await look('you');
      assert.equal(
        await top.getByRole('link', { name: words('privacy') }).count(),
        0,
        'only the official app names the official privacy page',
      );
      // Every connected app has its own line. An AI and Hevy need an account, so they are missing here.
      const lines = top.locator('section').filter({ has: page.getByRole('heading', { name: words('connected'), exact: true }) });
      const names = await lines.locator('.line > span').evaluateAll(spans => spans.map(el => el.firstChild.textContent));
      assert.deepEqual(names, [words('files')], 'intervals.icu waits for a number of your own');
      assert.equal(await top.getByText(words('connected.ai')).count(), 0);
      await press('help', {}, false);
      await top.getByText(words('help.medical')).waitFor();
      const source = top.getByRole('link', { name: words('source') });
      assert.equal(await source.getAttribute('href'), 'https://github.com/svalo-app/svalo');
      await look('help');
      await press('changes', {}, false);
      await top.locator('.kettlebell').waitFor();
      await look('news');
    },
  ],
};
