// Signing in to the Android app through the browser, with the real server: there, back, confirming, and links nobody asked for.
//   npm run test:browser <path to svalo-server, default ../server/target/debug/svalo-server>. Needs npm run build and build:shell.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scratch } from '../scratch.mjs';
import { bridge } from './bridge.mjs';
import { addHall } from './hall.mjs';
import { rec } from './share.mjs';
import { open } from './use.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const bin = resolve(process.argv[2] ?? join(root, '../server/target/debug/svalo-server'));
const read = f => readFileSync(join(root, f), 'utf8').trim();
const [HOME, LINK] = [read('android-host.txt'), read('android-link.txt')];
if (!LINK) {
  console.log('android-link.txt is empty, so this app signs in with a code. Nothing to test here.');
  process.exit(0);
}
const [PORT, PAGES] = [8193, 8194];
const origin = `http://localhost:${PORT}`;
const wait = ms => new Promise(f => setTimeout(f, ms));
const env = {
  ...process.env,
  SVALO_ORIGIN: origin,
  SVALO_LISTEN: `127.0.0.1:${PORT}`,
  SVALO_WEB: join(root, 'dist'),
  SVALO_SHELLS: `https://localhost http://localhost:${PAGES}`,
  SVALO_APP_LINK: LINK,
};
let server;
/** A new one for each round: it takes only so many codes an hour from one address. */
async function fresh() {
  if (server) {
    const gone = new Promise(f => server.once('exit', f));
    server.kill();
    await gone;
  }
  env.SVALO_DB = join(scratch('browser-'), 's.db');
  server = spawn(bin, [], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 100 && !(await fetch(`${origin}/api/health`).catch(() => null))?.ok; i++) await wait(100);
  addHall(env.SVALO_DB);
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const pages = createServer((q, a) => {
  const name = q.url === '/' ? '/index.html' : new URL(q.url, origin).pathname;
  try {
    const file = readFileSync(join(root, 'dist-shell', name));
    a.setHeader('content-type', TYPES[extname(name)] ?? 'application/octet-stream');
    a.end(TYPES[extname(name)] ? file.toString().replaceAll(HOME, origin) : file);
  } catch {
    a.writeHead(404).end();
  }
}).listen(PAGES);

const storage = Object.fromEntries([rec('settings', 'me', { gymId: 'hall', appSeen: true })]);
/** Eva on the website, with an account. */
async function website(name, look) {
  const x = await open(name, { port: PORT, storage, ...look });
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
  // What stands behind the link on a phone without the app.
  await x.page
    .context()
    .route(`${LINK}*`, r => r.fulfill({ contentType: 'text/html', body: '<h1>Open this in the Svalo app</h1>' }));
  await x.page.goto(execFileSync(bin, ['invite', '--owner'], { env }).toString().trim());
  await x.page.getByPlaceholder(x.words('account.your_name')).fill('Eva');
  await x.press('account.create');
  await x.saw('gyms.hello', { name: 'Eva' });
  return x;
}

let failed;
try {
  for (const [name, look] of [
    ['light', {}],
    ['dark', { locale: process.env.CZECH ?? 'cs-CZ', dark: true, width: 340, height: 640 }],
  ]) {
    await fresh();
    const web = await website(`browser-web-${name}`, look);
    const app = await open(`browser-app-${name}`, { port: PAGES, storage, init: bridge, ...look });
    const { page } = app;
    const sent = [];
    page.on('request', r => r.url().includes('/api/') && sent.push(`${new URL(r.url()).pathname} ${r.postData() ?? ''}`));
    const account = async () => {
      await app.tab('you');
      await app.press('account', {}, false);
    };
    const opened = async () => {
      await page.waitForFunction(() => window.opened.length);
      return page.evaluate(() => window.opened.pop());
    };
    /** Opens what the app has opened. */
    const there = async address => {
      await web.page.goto('about:blank');
      await web.page.goto(address);
    };
    const yes = async key => {
      await web.press(key);
      return follow();
    };
    const follow = async () => {
      const button = web.page.getByRole('link', { name: web.words('account.app_open') });
      await button.waitFor();
      await web.look('open-svalo');
      const link = await button.getAttribute('href');
      assert.ok(link.startsWith(`${LINK}#code=`));
      await button.click();
      await web.page.waitForURL(`${LINK}*`);
      return link;
    };
    const back = link => page.evaluate(l => window.comeBack(l), link);

    // A link that nobody asked for: nothing leaves the phone.
    await back(`${LINK}#code=${'A'.repeat(43)}`);
    await app.saw('account.nobody_asked');
    await app.look('nobody-asked');
    assert.ok(!sent.some(s => s.startsWith('/api/app')));

    await account();
    await app.saw('account.in_browser', { host: origin });
    await app.look('sign-in');
    await app.press('account.sign_in');
    let address = await opened();
    assert.match(address, new RegExp(`^${origin}/#app=[\\w-]{43}$`));
    await app.saw('account.unfinished');
    await app.look('unfinished');
    // Android closed the app meanwhile.
    await app.reload();
    await account();
    await app.saw('account.unfinished');

    // Signed in there already: the page asks first.
    await there(address);
    await web.saw('account.app_as', { name: 'Eva' });
    assert.equal(new URL(web.page.url()).hash, '');
    await web.look('app-as');
    let link = await yes('account.app_yes');
    // Somebody else's code comes first. It is refused, and the round goes on.
    await back(`${LINK}#code=${'B'.repeat(43)}`);
    await app.saw('error.back');
    await app.look('wrong-code');
    await back(link);
    await app.saw('account.signed_in', { name: 'Eva' });
    await app.saw('account.your_name');
    await app.look('signed-in');
    assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes('"secret"'));
    // The same link again does nothing.
    sent.length = 0;
    await back(link);
    await wait(500);
    assert.ok(!sent.some(s => s.startsWith('/api/app')));
    console.log(`ok  ${name}: signed in through the browser, also after the app was closed in between`);

    // Something that needs a confirmation goes on by itself once it is there.
    await app.press('account.add_device');
    await app.saw('account.to_browser', { host: origin });
    await app.back();
    assert.equal(await page.evaluate(() => window.opened.length), 0, 'nobody is sent to the browser without a word');
    await app.tab('you');
    await app.press('coach', {}, false);
    await app.press('coach.invite');
    await app.saw('account.to_browser', { host: origin });
    await app.look('to-browser');
    await app.press('account.open_browser');
    address = await opened();
    assert.match(address, /#app=[\w-]{43}&as=[\w-]+$/);
    await there(address);
    await web.saw('account.app_confirm', { name: 'Eva' });
    await web.look('app-confirm');
    link = await yes('account.app_yes_confirm');
    await back(link);
    // The link for the coach is there at once, to send, to copy and to scan.
    await app.top.getByRole('button', { name: app.words('send.share'), exact: true }).waitFor();
    await app.press('send.qr');
    await page.locator('svg.qr').waitFor();
    assert.equal(await page.locator('.toast').filter({ hasText: 'Eva' }).count(), 0, 'nobody signed in anew');
    await app.look('coach-link');
    await page.evaluate(() => {
      navigator.clipboard.writeText = async text => {
        window.copied = text;
      };
    });
    await app.press('invite.copy_link');
    const pass = await page.evaluate(() => window.copied);
    assert.match(pass, new RegExp(`^${origin}/#coach=[\\w-]+$`));
    // The coach opens it without an account, once in a browser and once inside a chat app.
    const WhatsApp =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Version/4.0 Chrome/140.0 Mobile Safari/537.36';
    for (const [where, userAgent, key] of [
      ['browser', undefined, 'coach.no_account'],
      ['chat', WhatsApp, 'invite.elsewhere'],
    ]) {
      const coach = await open(`browser-coach-${where}-${name}`, { port: PORT, storage, ...look, userAgent });
      await coach.page.goto('about:blank');
      await coach.page.goto(pass);
      await coach.saw('coach.offer', { who: 'Eva' });
      await coach.saw(key, { browser: 'Chrome' });
      if (where === 'chat') {
        assert.equal(await coach.page.locator('.whole-link').inputValue(), pass);
        assert.equal(await coach.top.locator('.btn.main').count(), 1, 'one way on, not two');
      }
      await coach.look('asked');
      await coach.browser.close();
    }
    console.log(`ok  ${name}: a coach is invited, with a word before the browser and a link to forward`);
    // Confirmed just now, so the code for a device comes without the browser.
    await account();
    await app.press('account.add_device');
    await page.locator('b.code').waitFor();
    await app.look('confirmed');
    console.log(`ok  ${name}: a confirmation in the browser, and the app goes on with what was asked`);

    // Signed out on both: the page signs in first, and one tap is enough after the passkey.
    await app.press('account.sign_out');
    await app.press('account.out_keep', { n: 0 });
    await web.page.goto(origin);
    await web.press('tab.you');
    await web.press('account', {}, false);
    await web.press('account.sign_out');
    await web.press('account.out_keep', { n: 0 });
    await app.saw('account.in_browser', { host: origin });
    await app.press('account.sign_in');
    await there(await opened());
    await web.saw('account.app_first');
    await web.look('app-first');
    await web.press('account.sign_in');
    await back(await follow());
    await app.saw('account.signed_in', { name: 'Eva' });
    console.log(`ok  ${name}: signed out in the browser too: passkey, one tap, in the app`);

    // The code instead, and back.
    await app.press('account.sign_out');
    await app.press('account.out_keep', { n: 0 });
    await app.press('account.code_instead');
    await app.press('account.code_get');
    address = await opened();
    assert.equal(address, `${origin}/#code`);
    await app.look('by-code');
    await there(address);
    await web.saw('account.code_for_app');
    await web.press('app.make_code');
    const code = await web.page.locator('b.code').innerText();
    await web.look('code-for-app');
    await page.locator('input.code').fill(code);
    await app.press('account.use_code');
    await app.saw('account.your_name');
    console.log(`ok  ${name}: with a code from the page that the app opens`);
    // Too late, or made up.
    await there(`${origin}/#app=short`);
    await web.saw('account.app_late');
    await web.look('app-late');
    await web.browser.close();
    await app.browser.close();
  }
} catch (e) {
  failed = e;
}
server.kill();
pages.close();
if (failed) throw failed;
process.exit(0);
