// A computer: a list and its page beside each other, a mouse and a keyboard. What is typed or not saved survives.
import assert from 'node:assert/strict';
import { init, rec } from './share.mjs';

const DAY = 864e5;
const workout = (id, days, name, ex) => {
  const start = Date.now() - days * DAY - 72e5;
  const sets = [8, 8, 7].map(n => ({ kg: 60, n, done: 1 }));
  return rec('workout', id, { id, name, start, end: start + 36e5, gym: '', items: [{ id: `${id}1`, ex, sets }] });
};
const template = (id, name, ex) => rec('template', id, { id, name, items: [{ ex, sets: 3 }] });
const storage = Object.fromEntries([
  rec('settings', 'me', { bodyKg: 80, bodyAt: Date.now() }),
  workout('w1', 1, 'Push day', 'bench-press'),
  workout('w2', 0, 'Leg day', 'back-squat'),
  template('t1', 'Plan one', 'bench-press'),
  template('t2', 'Plan two', 'back-squat'),
]);
const CLIENTS = [{ id: 'e1', name: 'Eva', history: false, since: 1 }];
const signed = Object.fromEntries([
  rec('account', 'me', {
    me: { id: 'me', name: 'Adam', passkeys: [], devices: [] },
    cursor: null,
    notices: 0,
    proposals: 0,
    clients: CLIENTS,
  }),
]);
/** A server where Eva lets this person plan, as docs/api.md has it. `wait` holds its answer to a saved template back. */
async function coaching(page) {
  const server = { sent: [], wait: 0 };
  let record = {
    type: 'template',
    id: 'h1',
    rev: 1,
    body: { id: 'h1', name: 'Her plan', items: [{ ex: 'bench-press', sets: 3 }] },
  };
  await page.context().route('**/api/**', async route => {
    const q = route.request();
    const path = new URL(q.url()).pathname.replace('/api', '');
    if (path === '/sync')
      return route.fulfill({
        json: {
          v: 1,
          results: (q.postDataJSON()?.changes ?? []).map((_, k) => ({ ok: true, rev: k + 1 })),
          records: [],
          gyms: [],
          cursor: '1',
          more: false,
          resend: false,
          notices: 0,
          proposals: 0,
        },
      });
    if (path === '/coach') return route.fulfill({ json: { coaches: [], clients: CLIENTS } });
    if (path === '/coach/clients/e1/templates') return route.fulfill({ json: { templates: [record], own: [], gym: null } });
    if (path === '/coach/clients/e1/templates/h1') {
      const { base, body } = q.postDataJSON();
      server.sent.push({ base, body });
      record = { ...record, rev: record.rev + 1, body };
      await new Promise(done => setTimeout(done, server.wait));
      return route.fulfill({ json: { record } });
    }
    return route.fulfill({ status: 404, json: { error: { code: 'not_found', message: '' } } });
  });
  return server;
}
const COMPUTER = { mouse: true, width: 1280, height: 800, init, storage };
const parts = page => ({
  list: page.locator('.layer.listed'),
  open: page.locator('.layer.opened'),
  title: () => page.locator('.layer.opened h1').innerText(),
  depth: () => page.evaluate(() => history.state?.d ?? 0),
});

export const WIDE = {
  'a computer: a list stays beside what was opened from it': [
    COMPUTER,
    async ({ page, look, tab, press, words, errors }) => {
      const { list, open, title, depth } = parts(page);
      await tab('history');
      // The newest one is there without a click.
      assert.match(await title(), /Leg day/);
      await look('history');
      await list.locator('.did', { hasText: 'Push day' }).click();
      assert.match(await title(), /Push day/);
      assert.match(await list.locator('[aria-current=true]').innerText(), /Push day/);
      const once = await depth();
      await list.locator('.did', { hasText: 'Leg day' }).click();
      await page.waitForTimeout(100);
      assert.match(await title(), /Leg day/);
      assert.equal(await depth(), once, 'one step back leads out, however many were looked at');
      // Deeper, and from there straight to another one in the list.
      await open.locator('.did-work .row-main').first().click();
      assert.match(await title(), /squat/i);
      await look('exercise-beside-history');
      await page.waitForTimeout(450);
      await list.locator('.did', { hasText: 'Push day' }).click();
      await page.waitForTimeout(150);
      assert.match(await title(), /Push day/);
      assert.equal(await depth(), once);
      // What opens nothing leaves the page beside it alone.
      await list.getByRole('button', { name: words('history.earlier') }).click();
      await page.waitForTimeout(50);
      assert.match(await title(), /Push day/);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      assert.match(await title(), /Leg day/);
      // A button of the page nobody opened works like on a phone.
      await open.getByRole('button', { name: words('history.delete') }).click();
      await page.waitForTimeout(450);
      assert.match(await title(), /Push day/);
      await press('undo');
      assert.match(await title(), /Leg day/);

      await tab('you');
      await look('you');
      await list.getByRole('button', { name: words('settings.training') }).count();
      await open.locator('.line').nth(1).click();
      await look('appearance');
      assert.equal(await list.locator('h1').innerText(), words('tab.you'));
      assert.deepEqual(errors, []);
    },
  ],
  'a computer: changes in a template are not lost by a click beside it': [
    COMPUTER,
    async ({ page, look, tab, press, words, sheet }) => {
      const { list, open } = parts(page);
      await tab('library');
      await list.locator('.row-main', { hasText: 'Plan one' }).click();
      const name = open.locator('input[type=text]').first();
      await name.fill('Plan one b');
      await list.locator('.row-main', { hasText: 'Plan two' }).click();
      await sheet.waitFor();
      await look('asked');
      await press('leave.stay');
      await page.waitForTimeout(450);
      assert.equal(await name.inputValue(), 'Plan one b');
      await page.locator('footer nav button').first().click();
      await press('leave.drop');
      await page.waitForTimeout(450);
      await list.locator('.row-main', { hasText: 'Plan two' }).click();
      assert.equal(await name.inputValue(), 'Plan two');
      // Picking stands beside the template, and so does the page of an exercise beside the list.
      await press('plan.add');
      await look('pick-beside-template');
      assert.equal(await list.locator('h1').innerText(), words('template.edit'));
    },
  ],
  'a computer: keys': [
    COMPUTER,
    async ({ page, look, tab, words, top, next, begin, sheet }) => {
      const { list, open, title } = parts(page);
      await tab('library');
      await list.getByRole('button', { name: words('exercises'), exact: true }).click();
      await page.keyboard.press('/');
      await page.keyboard.type('deadlift');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowUp');
      await look('found');
      await page.keyboard.press('Enter');
      assert.match(await title(), /deadlift/i);
      await page.keyboard.press('Escape');
      await open.waitFor({ state: 'detached' });
      assert.equal(await list.locator('input[type=search]').inputValue(), 'deadlift');
      // A window made small and large again.
      await page.setViewportSize({ width: 390, height: 780 });
      await look('small-window');
      assert.equal(await page.locator('.nothing').count(), 0);
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.locator('.nothing').waitFor();
      assert.equal(await list.locator('input[type=search]').inputValue(), 'deadlift');

      await tab('home');
      await begin(2);
      await look('workout');
      await top.locator('button.value').first().click();
      await page.keyboard.type('62,5');
      await look('typed');
      await page.keyboard.press('Enter');
      await sheet.waitFor({ state: 'detached' });
      assert.equal(await top.locator('.value').first().innerText(), '62.5');
      // A key that was clicked is not typed once more.
      await top.locator('button.value').first().click();
      await page.locator('.keys button', { hasText: '7' }).click();
      await page.keyboard.press('0');
      await page.keyboard.press('Enter');
      await sheet.waitFor({ state: 'detached' });
      assert.equal(await top.locator('.value').first().innerText(), '70');
      await next();
      // The menu opens at the mouse.
      const dots = top.locator('.lift-head .icon-btn').last();
      const at = await dots.boundingBox();
      await dots.click();
      const menu = await sheet.boundingBox();
      assert.ok(menu.y < at.y + at.height && menu.x + menu.width > at.x, 'the menu is far from the mouse');
      await look('menu');
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'detached' });
      // The page of the exercise beside the workout, which goes on.
      await top.locator('.lift-name button').first().click();
      await look('exercise-beside-workout');
      await list.locator('.pm button').nth(1).click();
      await page.waitForTimeout(50);
      assert.equal(await open.count(), 1, 'more weight does not close the page');
      await list.getByRole('button', { name: words('finish.short') }).click();
      await sheet.locator('.btn.main').click();
      await page
        .getByText(words('did.minutes', { n: 1 }))
        .first()
        .waitFor();
      await look('summary');
    },
  ],
  'a computer: a private page beside a list is in no picture of a report': [
    COMPUTER,
    async ({ page, tab, words, sheet }) => {
      const { list, open } = parts(page);
      const told = async () => {
        await list.locator('.tell').click();
        await sheet.waitFor();
        await page.waitForTimeout(1500);
        const n = await sheet.locator('img.seen').count();
        await page.keyboard.press('Escape');
        await page.waitForTimeout(450);
        return n;
      };
      await tab('you');
      assert.equal(await told(), 1);
      await list.locator('.line', { hasText: words('weigh.title') }).click();
      assert.equal(await open.locator('h1').innerText(), words('weigh.title'));
      assert.equal(await told(), 0);
    },
  ],
  'a computer: a tab asks about a template below what is open': [
    COMPUTER,
    async ({ page, tab, press, words, sheet }) => {
      const { list, open, depth } = parts(page);
      const tabs = page.locator('footer nav button');
      await tab('library');
      const before = await depth();
      await list.locator('.row-main', { hasText: 'Plan one' }).click();
      await open.locator('input[type=text]').first().fill('Plan one b');
      await press('plan.add');
      // The template now lies on the left, and an exercise is picked beside it, with its page on top.
      for (const deeper of [false, true]) {
        if (deeper) {
          await press('plan.add');
          await open.locator('.icon-btn.info, [aria-label^="About"]').first().click();
        }
        await page.waitForTimeout(450);
        await tabs.first().click();
        await sheet.waitFor();
        await press('leave.stay');
        await page.waitForTimeout(450);
        assert.equal(await open.locator('h1').innerText(), words('template.edit'));
        assert.equal(await open.locator('input[type=text]').first().inputValue(), 'Plan one b');
        assert.equal(await depth(), before + 1);
      }
      await tabs.first().click();
      await sheet.locator('.btn.main').click();
      await page.waitForTimeout(450);
      assert.equal(await depth(), before);
      await list.locator('.row-main', { hasText: 'Plan one b' }).waitFor();
    },
  ],
  'a computer: a coach saves a template while an exercise is picked beside it': [
    { ...COMPUTER, storage: { ...storage, ...signed } },
    async x => {
      const { page, tab, press, words, look, top } = x;
      const { list, open, depth } = parts(page);
      const server = await coaching(page);
      await x.reload();
      await tab('library');
      await list.getByRole('button', { name: words('coach.clients'), exact: true }).click();
      await list.getByText('Eva', { exact: true }).click();
      const before = await depth();
      for (const later of [false, true]) {
        const kept = server.sent.length;
        await top.locator('.row-main', { hasText: 'Her plan' }).click();
        await top.locator('.stepper button').last().click();
        await press('plan.add');
        assert.equal(await list.locator('h1').innerText(), words('template.edit'));
        await open.locator('.pick').first().click();
        if (!later) await look('pick-beside-a-clients-template');
        // The answer is slow: the page of an exercise is opened on top meanwhile.
        const save = list.getByRole('button', { name: words('save'), exact: true });
        server.wait = later ? 700 : 0;
        await save.click();
        if (later) await open.locator('.icon-btn.info, [aria-label^="About"]').first().click();
        // The template and what was open beside it close.
        await page.waitForFunction(d => history.state?.d === d, before);
        await page.waitForTimeout(300);
        assert.equal(server.sent.length, kept + 1, 'sent once');
        assert.equal(server.sent.at(-1).body.items.length, 1, 'what was only ticked is not in it');
        assert.equal(await depth(), before);
        assert.equal(await top.locator('h1').innerText(), 'Eva');
        assert.equal(await page.locator('.layer.opened h1').innerText(), 'Eva');
      }
      const [first, second] = server.sent;
      assert.deepEqual([second.base, second.body.items[0].sets], [first.base + 1, first.body.items[0].sets + 1]);
      await look('client-after-saving');
    },
  ],
};
