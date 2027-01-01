// Two devices of one person, one of them with an older app: it may show less, but never lose what only the newer one knows. Against the real server program:
//   npm run test:older <path to svalo-server> <dist of an older app>
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scratch } from '../scratch.mjs';
import { rec, records } from './share.mjs';
import { open } from './use.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const [bin, older] = [process.argv[2], process.argv[3]].map(p => resolve(p ?? '.'));
assert.ok(existsSync(join(older, 'index.html')), 'the second argument is the dist folder of an older app');
const port = 8195;
const origin = `http://localhost:${port}`;
const env = {
  ...process.env,
  SVALO_ORIGIN: origin,
  SVALO_DB: join(scratch('older-'), 's.db'),
  SVALO_LISTEN: `127.0.0.1:${port}`,
  SVALO_WEB: join(root, 'dist'),
};
const server = spawn(bin, [], { env, stdio: ['ignore', 'ignore', 'inherit'] });
const wait = ms => new Promise(f => setTimeout(f, ms));
for (let i = 0; i < 100 && !(await fetch(`${origin}/api/health`).catch(() => null))?.ok; i++) await wait(100);

const DAY = 864e5;
const garage = {
  id: 'garage',
  name: 'Garage',
  private: true,
  answers: { 'rest-unknown': 'here', rack: 'here' },
  bars: [],
  empty: {},
  ratio: {},
};
/** Written here and not sent yet. */
const unsent = (kind, id, b) => rec(kind, id, b).map((s, k) => (k ? JSON.stringify({ ...JSON.parse(s), unsent: true }) : s));
const storage = Object.fromEntries([
  unsent('settings', 'me', { gymId: 'garage', easyGoals: true, focus: { kinds: ['muscle'], hand: {} } }),
  unsent('gym', 'garage', garage),
  unsent('template', 'u', { id: 'u', name: 'Upper', made: Date.now() - DAY, times: 3, items: [{ ex: 'bench-press', sets: 3 }] }),
]);
const skied = Date.now() - 2 * DAY;
storage[rec('workout', 's', {})[0]] = unsent('workout', 's', {
  id: 's',
  name: 'Skiing',
  start: skied,
  end: skied + 18e5,
  gym: 'garage',
  items: [
    {
      id: 'i',
      ex: 'ski-erg',
      sets: [
        { kg: 0, n: 240, done: skied, m: 1000, kcal: 62 },
        { kg: 0, n: 200, done: skied },
      ],
    },
  ],
})[1];
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};
/** The older pages in place of the server's. */
const before = context =>
  context.route(
    u => u.origin === origin && !u.pathname.startsWith('/api/'),
    r => {
      const { pathname } = new URL(r.request().url());
      const file = join(older, pathname === '/' ? 'index.html' : pathname);
      return existsSync(file)
        ? r.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' })
        : r.fulfill({ status: 404, body: '' });
    },
  );
const body = async (x, kind, id) => (await records(x.page)).find(r => r.kind === kind && (!id || r.id === id))?.body;
const setting = async (x, ...keys) => {
  await x.tab('you');
  for (const k of keys) await x.press(k, {}, false);
  await wait(300);
};
const sync = async x => {
  await setting(x, 'account');
  await x.press('account.sync');
  await wait(700);
  await x.tab('home');
};
const settle = async x => {
  await wait(3600); // the app sends 3 s after a change
  await x.page.waitForLoadState('networkidle');
};
/** Says that a gym has this. From 0.3.1-2 on a gym that is not all known asks with two buttons in place of a switch. */
const has = async (x, part) => {
  const asked = x.top.locator('fieldset.here', { hasText: part }).first();
  if (await asked.count()) await asked.getByRole('button', { name: x.words('gym.here'), exact: true }).click();
  else await x.stands(part);
};
const ok = what => console.log(`ok  ${what}`);
const phones = [];
try {
  const now = await open('older-new', { port, storage });
  phones.push(now);
  const c = await now.page.context().newCDPSession(now.page);
  await c.send('WebAuthn.enable');
  await c.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await now.page.goto(execFileSync(bin, ['invite', '--owner'], { env }).toString().trim());
  await now.page.getByPlaceholder(now.words('account.your_name')).fill('Eva');
  await now.press('account.create');
  await wait(1000);
  await now.page.goto(origin);
  await settle(now);
  await setting(now, 'account');
  await now.press('account.add_device');
  const code = await now.page.locator('.give .code').innerText();

  const old = await open('older-old', { port, ways: before });
  phones.push(old);
  const [is, was] = await Promise.all(phones.map(x => x.page.evaluate(() => [...document.scripts].map(s => s.src).join())));
  assert.notEqual(is, was, 'two different apps');
  await setting(old, 'account');
  await old.page.locator('input.code').fill(code);
  await old.top.locator('.btn.wide').click();
  await old.saw('account.devices');
  await settle(old);
  await old.tab('home');
  await old.look('older-app');
  const all = async (x, times, easy, where) => {
    assert.equal((await body(x, 'template', 'u')).times, times, `${where}: how often the template is done`);
    assert.equal((await body(x, 'settings')).easyGoals, easy, `${where}: easier goals`);
    assert.equal((await body(x, 'gym', 'garage')).answers['rest-unknown'], 'here', `${where}: the gym is not all known`);
  };
  await all(old, 3, true, 'arrived at the older app');
  ok('the older app takes what it does not know, and keeps it');

  // The older app saves all three.
  await old.tab('library');
  await old.page.getByText('Upper').first().click();
  await old.top.locator('.sortable li .name').first().click();
  await old.top
    .locator('.sortable li')
    .first()
    .getByRole('button', { name: old.words('add_set') })
    .click();
  await old.next();
  await old.tab('home');
  await setting(old, 'settings', 'settings.training');
  await old.press('settings.ask_never');
  await old.tab('gym');
  await old.unfold();
  await has(old, 'Cable');
  await old.look('gym-in-the-older-app');
  await old.tab('history');
  // On the first days of a month it stands in the month before.
  if (new Date(skied).getMonth() !== new Date().getMonth()) await old.press('history.earlier');
  await old.top.getByText('Skiing', { exact: true }).first().click();
  await old.press('edit');
  await old.top.locator('.set-row').last().click();
  await old.top.getByRole('button', { name: old.words('editor.more_seconds') }).click();
  await old.press('save');
  await old.tab('home');
  await settle(old);
  await sync(now);
  const [far, near] = (await body(now, 'workout', 's')).items[0].sets;
  assert.deepEqual([far.m, far.kcal, near.n], [1000, 62, 205], 'metres and calories live through a change in the older app');
  await all(now, 3, true, 'back at the newer app');
  const more = await body(now, 'template', 'u');
  assert.equal(more.items[0].sets.length ?? more.items[0].sets, 4, 'the change of the older app came');
  assert.equal((await body(now, 'settings')).ask, 'never');
  assert.equal((await body(now, 'gym', 'garage')).answers.cable, 'here');
  ok('the older app saved a template, a setting and a gym, and nothing newer is lost');

  // Both change without having heard of each other: the older one something else, and last.
  await old.page.context().setOffline(true);
  await setting(old, 'settings', 'settings.training');
  await old.press('settings.ask_every');
  await old.tab('home');
  await now.tab('body');
  await now.press('body.goals');
  await now.press('change');
  await now.press('goals.full');
  await now.tab('library');
  await now.top.locator('.row-main', { hasText: 'Upper' }).first().click();
  await now.top.locator('.ahead').click();
  await now.top.locator('.week-row', { hasText: 'Upper' }).getByRole('button').last().click();
  await now.look('four-times-a-week');
  await settle(now);
  await old.page.context().setOffline(false);
  await sync(old);
  await settle(old);
  await sync(now);
  for (const x of [old, now]) await all(x, 4, false, x.name);
  assert.notEqual((await body(now, 'settings')).ask, 'never', 'and the other change is there too');
  ok('changes made at the same time in both apps are all there');

  // A new gym for everybody: what training taught waits on the phone, and the older app changes the same gym.
  await now.tab('gym');
  await now.press('gym.change');
  await now.press('gyms.add');
  await now.top.locator('input').nth(0).fill('Příkladná 12');
  await now.top.locator('input').nth(1).fill('Vzorov');
  await now.press('gym.where_next');
  await now.sheet.locator('input').first().fill('Fitness MadeUp');
  await now.press('gym.add');
  await now.top.getByText('Příkladná 12, Vzorov').first().waitFor();
  await now.look('new-gym');
  await now.tab('home');
  await now.press('home.start_empty');
  await now.top.getByRole('searchbox').fill('leg press');
  await now.top.locator('.rows:not(.off) .pick').first().click();
  await now.next();
  await now.next();
  for (const k of '40') await now.sheet.locator('.keys').getByRole('button', { name: k, exact: true }).click();
  await now.sheet.locator('.btn.main').click();
  await now.next();
  await now.press('finish.short');
  await now.sheet.locator('.btn.main').click();
  await now.saw('gym.learn', { gym: 'Fitness MadeUp' });
  await now.top.locator('.question .btn.main').click();
  await wait(300);
  const { gymId } = await body(now, 'settings');
  const there = () =>
    now.page
      .evaluate(async p => (await fetch(p, { headers: { 'X-Svalo': '1' } })).json(), `/api/gyms/${gymId}`)
      .then(g => (g.gym ?? g).answers);
  assert.equal((await body(now, 'shared_gym', gymId)).answers['leg-press'], 'here');
  await settle(now);
  assert.deepEqual(await there(), { 'rest-unknown': 'here' }, 'the server has not heard of it');
  await sync(old);
  await settle(old);
  await old.tab('gym');
  await old.unfold();
  await has(old, 'Hack squat');
  await old.look('new-gym-in-the-older-app');
  await settle(old);
  await sync(now);
  assert.deepEqual(await there(), { 'rest-unknown': 'here', 'hack-squat': 'here' });
  const mine = (await body(now, 'shared_gym', gymId)).answers;
  assert.deepEqual(mine, { 'rest-unknown': 'here', 'hack-squat': 'here', 'leg-press': 'here' }, 'and here all three');
  ok('a gym not all known is changed by the older app: it stays so, and what waits on the phone is still there');
} catch (e) {
  for (const x of phones) await x.shot('failed').catch(() => {});
  throw e;
} finally {
  for (const x of phones) await x.browser.close();
  server.kill();
}
