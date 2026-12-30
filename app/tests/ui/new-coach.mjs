// A coach without an account comes in with one link, and the owner of a server hears about a newer one. Against the real server program, from 0.3.1:
//   npm run test:coach <path to svalo-server>
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scratch } from '../scratch.mjs';
import { open } from './use.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const bin = resolve(process.argv[2] ?? join(root, '../server/target/debug/svalo-server'));
const dir = scratch('new-coach-');
const port = 8196;
const origin = `http://localhost:${port}`;
const told = join(dir, 'news.json');
const env = {
  ...process.env,
  SVALO_ORIGIN: origin,
  SVALO_DB: join(dir, 's.db'),
  SVALO_LISTEN: `127.0.0.1:${port}`,
  SVALO_WEB: join(root, 'dist'),
  SVALO_NEWS: 'on',
  SVALO_NEWS_WISH: join(dir, 'wanted'),
  SVALO_NEWS_TOLD: told,
};
// What the timer beside a real server would have written: nobody asks GitHub here.
const releases = [{ version: '99.0.1', server: '99.0.0', day: '2027-01-02', repair: true }];
writeFileSync(told, JSON.stringify({ from: 'svalo-app/svalo', asked: Date.now(), releases }));
const server = spawn(bin, [], { env, stdio: ['ignore', 'ignore', 'inherit'] });
const wait = ms => new Promise(f => setTimeout(f, ms));
for (let i = 0; i < 100 && !(await fetch(`${origin}/api/health`).catch(() => null))?.ok; i++) await wait(100);
const invite = (...a) =>
  execFileSync(bin, ['invite', ...a], { env })
    .toString()
    .trim();
async function person(name, o = {}) {
  const x = await open(name, { port, width: 340, ...o });
  await x.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const c = await x.page.context().newCDPSession(x.page);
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
  return x;
}
const joins = async (x, name) => {
  await x.page.getByPlaceholder(x.words('account.your_name')).fill(name);
  await x.press('account.create');
};
const setting = async (x, key) => {
  await x.tab('you');
  await x.press(key, {}, false);
  await wait(500);
};
const api = (x, path) => x.page.evaluate(async p => (await fetch(`/api${p}`, { headers: { 'X-Svalo': '1' } })).json(), path);
const linkFor = async (x, newcomer) => {
  await setting(x, 'coach');
  await x.top.locator('.switch').first().click(); // past workouts too
  const no = x.top.locator('label.switch', { hasText: x.words('coach.newcomer') });
  if (newcomer) {
    await no.click();
    await x.saw('coach.newcomer_what');
    await x.look('newcomer');
  }
  await x.press('coach.invite');
  await wait(400);
  await x.press('invite.copy_link');
  return x.page.evaluate(() => navigator.clipboard.readText());
};
try {
  const eva = await person('Eva', { locale: 'sk-SK' });
  await eva.page.goto(invite('--owner'));
  await joins(eva, 'Eva');
  await eva.saw('gyms.hello', { name: 'Eva' });
  await eva.page.goto(origin);

  // A plain link: whoever has no account is told what is missing, as before.
  const plain = await linkFor(eva, false);
  const lost = await person('lost', { locale: 'en-GB' });
  await lost.page.goto(plain);
  await lost.saw('coach.no_account');
  assert.equal(await lost.top.getByText(lost.words('coach.new_here')).count(), 0);
  await lost.browser.close();

  // One link for both: an account, and planning for Eva.
  await eva.page.goto(origin);
  const link = await linkFor(eva, true);
  await eva.look('link');
  const petra = await person('Petra', { locale: 'cs-CZ', dark: true });
  await petra.page.goto(link);
  await petra.saw('coach.offer', { who: 'Eva' });
  await petra.look('asked');
  await petra.press('coach.new_here');
  await petra.saw('coach.offer_history');
  await petra.look('join');
  await joins(petra, 'Petra');
  await petra.saw('template.new'); // the page of the person they plan for
  await petra.look('client');
  const seen = await api(petra, '/coach');
  assert.deepEqual([seen.clients.length, seen.clients[0].name, seen.clients[0].history], [1, 'Eva', true]);
  assert.equal(new URL(petra.page.url()).hash, '');
  assert.equal((await api(petra, '/me')).owner, false);
  console.log('ok  one link makes the account and the coach');

  // It works once.
  const late = await person('late');
  await late.page.goto(link);
  await late.saw('invite.gone');
  await late.browser.close();
  console.log('ok  and it is used up');

  // The owner hears of a newer server and can switch that off.
  await setting(eva, 'account');
  await eva.saw('notice.new_server_repair', { who: '99.0.0' });
  const a = eva.top.locator('a.source', { hasText: eva.words('server.at_github') });
  assert.equal(await a.getAttribute('href'), 'https://github.com/svalo-app/svalo/releases/tag/v99.0.1');
  await a.scrollIntoViewIfNeeded();
  await eva.look('server');
  const s = eva.top.locator('label.switch', { hasText: eva.words('server.news') });
  await s.click();
  await wait(800);
  assert.equal((await api(eva, '/server')).news.on, false);
  assert.equal(await a.count(), 0);
  await setting(petra, 'account');
  assert.equal(await petra.top.getByText(petra.words('server.yours')).count(), 0, 'only the owner');
  console.log('ok  the owner hears of a newer server and can switch it off');
  await eva.browser.close();
  await petra.browser.close();
} finally {
  server.kill();
}
