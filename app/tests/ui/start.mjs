// Starting and editing: one tap picks, two buttons that never move, and a plan that opens into its sets.
import assert from 'node:assert/strict';
import { hall } from './hall.mjs';
import { rec, records } from './share.mjs';

const DAY = 864e5;
const set = (kg, n) => ({ kg, n, rir: 2, done: 1 });
const sets = (kg, n) => [set(kg, n), set(kg, n), set(kg, n)];
const template = (id, name, ...exs) => rec('template', id, { id, name, made: 1, items: exs.map(ex => ({ ex, sets: 3 })) });
const workout = (id, days, name, more, ...items) =>
  rec('workout', id, {
    id,
    name,
    start: Date.now() - days * DAY,
    end: Date.now() - days * DAY + 36e5,
    gym: 'hall',
    items: items.map(([ex, kg, n], k) => ({ id: `i${k}`, ex, sets: sets(kg, n) })),
    ...more,
  });
const storage = () =>
  Object.fromEntries([
    rec('settings', 'me', { gymId: 'hall', careful: ['bench-press', 'back-squat'] }),
    rec('gym', 'hall', hall()),
    template('push', 'Push', 'bench-press', 'dumbbell-curl', 'pull-up'),
    template('legs', 'A long name for the legs and the back', 'back-squat'),
    workout('w1', 5, 'Push', { template: 'push' }, ['bench-press', 70, 8], ['dumbbell-curl', 12, 10], ['pull-up', 0, 8]),
    workout('w2', 3, 'Legs', { template: 'legs' }, ['back-squat', 90, 6]),
    workout('w3', 1, 'On my own', {}, ['bench-press', 72.5, 5]),
  ]);
const live = async page => (await records(page)).find(r => r.kind === 'live' && r.body)?.body;
const steps = async x => {
  const { page, top, look, press, back, tab, words } = x;
  const news = top.locator('.news-card .icon-btn');
  if (await news.count()) await news.click();
  const rows = top.locator('.today .row-main');
  const dock = () =>
    top
      .locator('.start-dock')
      .evaluate(e => [...e.children].map(c => c.getBoundingClientRect()).map(r => [r.x, r.y, r.width, r.height].map(Math.round)));
  // The next one is picked by itself, with its exercises. Last the workout from no template.
  assert.deepEqual(await rows.locator('b').allInnerTexts(), ['Push', 'A long name for the legs and the back', 'On my own']);
  assert.equal(await rows.nth(0).getAttribute('aria-pressed'), 'true');
  assert.match(await top.locator('.inside').innerText(), /3 × 5 · 72[.,]5 kg/);
  await look('home');
  const place = await dock();
  await rows.nth(1).click();
  assert.equal(await top.locator('.inside').count(), 1);
  assert.match(await top.locator('.start-dock .main').innerText(), /[“„]A long name for the legs and the back[”“]/);
  assert.deepEqual(await dock(), place, 'the buttons stay where they are');
  await look('home-long-name');
  // Closing the list of exercises starts nothing.
  await press('home.start_empty');
  await top.locator('.finder .rows .pick').first().waitFor();
  assert.ok(await top.locator('.dock .btn.main').isDisabled());
  await look('empty');
  await back();
  assert.equal(await page.locator('.running').count(), 0);
  assert.equal(await rows.nth(1).getAttribute('aria-pressed'), 'true', 'still picked');

  // Into the plan: a tap opens the sets, and what is typed counts at once.
  await x.openPlan('Push');
  const curl = top.locator('.sortable li').nth(1);
  await curl.locator('.name').click();
  const fields = curl.locator('input');
  assert.equal(await fields.count(), 6);
  await fields.nth(0).fill('14');
  await fields.nth(3).fill('9');
  await page.keyboard.press('Enter');
  assert.deepEqual(await fields.evaluateAll(l => l.map(e => e.value)), ['14', '10', '14', '9', '14', '9']);
  await look('sets');
  await fields.nth(0).fill('');
  await fields.nth(1).click();
  assert.equal(await fields.nth(0).inputValue(), '14', 'an emptied field is as before');
  await curl.getByRole('button', { name: words('add_set') }).click();
  assert.equal(await fields.count(), 8);
  await curl.locator('.plan-set .icon-btn').first().click();
  assert.deepEqual(await fields.evaluateAll(l => l.map(e => e.value)), ['14', '9', '14', '9', '14', '9']);
  // The body alone asks for extra weight, and a row opens beside another one.
  await top.locator('.sortable li').nth(2).locator('.name').click();
  assert.equal(await top.locator('.plan-sets').count(), 2);
  await look('two-open');
  // An open row is taller than its neighbours, and still goes where it is dragged.
  const handle = top.locator('.sortable li').nth(0).locator('.grip');
  if (page.viewportSize().height > 800) {
    await handle.scrollIntoViewIfNeeded();
    const [grip, middle] = [await handle.boundingBox(), await curl.boundingBox()];
    await page.mouse.move(grip.x + 10, grip.y + 10);
    await page.mouse.down();
    await page.mouse.move(grip.x + 10, middle.y + middle.height / 2 + 20, { steps: 6 });
    await look('dragged');
    await page.mouse.up();
  } else await handle.press('ArrowDown');
  await page.waitForTimeout(200);
  const names = top.locator('.sortable .name b');
  assert.match((await names.allInnerTexts()).join(), /^[^,]*(curl|zdvih)[^,]*,Bench press,/);
  await top
    .locator('.sortable li')
    .nth(0)
    .getByRole('button', { name: words('more.swap') })
    .click();
  await top.locator('.finder .rows li').first().waitFor();
  await look('swap');
  await back();

  // On Home it is the plan for today now, on top. It starts as it was typed.
  await tab('home');
  assert.match(await rows.nth(0).innerText(), new RegExp(`Push\\s+${words('home.planned')}`));
  assert.equal(await rows.count(), 3, 'not a second time as its template');
  await look('home-planned');
  await press('home.start_now', { name: 'Push' });
  await top.locator('button.value').first().waitFor();
  const { items } = (await live(page)).workout;
  assert.deepEqual(
    items[0].sets.map(s => [s.kg, s.n]),
    [
      [14, 9],
      [14, 9],
      [14, 9],
    ],
  );

  // The list and Add never leave the screen, whatever the row between them shows.
  const ends = top.locator('.strip-end');
  const { width } = page.viewportSize();
  for (const k of [0, 1]) {
    const r = await ends.nth(k).boundingBox();
    assert.ok(r.x >= 0 && r.x + r.width <= width && r.width >= 44 && r.height >= 44);
  }
  assert.equal(await ends.nth(0).locator('small').innerText(), '1/3');
  await look('workout');
  await ends.nth(0).click();
  await look('list');
  await page
    .locator('.sheet .sortable li')
    .nth(1)
    .getByRole('button', { name: /^(Swap|Vyměnit|Vymeniť)/ })
    .click();
  await top.locator('.finder .rows .pick').first().waitFor();
  await back();
  await ends.nth(1).click();
  await top.locator('.finder .rows .pick').first().waitFor();
};
const template2 = async x => {
  const { page, top, press, look, tab } = x;
  // Numbers typed into a template stay in it.
  await tab('library');
  await top.locator('.rows .row-main', { hasText: 'Push' }).first().click();
  await top.locator('.sortable .name').first().click();
  await top.locator('.plan-sets input').first().fill('60');
  await look('template');
  await press('save');
  await page.waitForTimeout(300);
  const body = (await records(page)).find(r => r.kind === 'template' && r.id === 'push').body;
  assert.deepEqual(
    body.begin['bench-press'].sets.map(s => s.kg),
    [60, 60, 60],
  );
  assert.ok(body.items.every(i => !('begin' in i)));
  await tab('home');
  await press('home.start_now', { name: 'Push' });
  await top.locator('button.value').first().waitFor();
  assert.equal((await live(page)).workout.items[0].sets[0].kg, 60);
};
export const START = {
  'starting: pick, type into the plan, start, list and Add': [{ width: 400, height: 869, dark: true, storage: storage() }, steps],
  'starting in Czech on the smallest phone': [{ width: 320, height: 568, locale: 'cs-CZ', storage: storage() }, steps],
  'starting in Slovak with large letters': [
    { width: 360, height: 740, locale: 'sk-SK', letters: 1.3, storage: storage() },
    steps,
  ],
  'a template keeps typed weights': [{ width: 400, height: 869, storage: storage() }, template2],
};
