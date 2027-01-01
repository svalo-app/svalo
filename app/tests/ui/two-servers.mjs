// The pages of the Android app with two real servers side by side: another address, what stays behind, and nothing that strays.
//   npm run test:servers <path to svalo-server, default ../server/target/debug/svalo-server>. Needs npm run build and build:shell.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { scratch } from '../scratch.mjs';
import { addHall } from './hall.mjs';
import { rec } from './share.mjs';
import { open } from './use.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const bin = resolve(process.argv[2] ?? join(root, '../server/target/debug/svalo-server'));
const PAGES = 8190;
const wait = ms => new Promise(f => setTimeout(f, ms));
const ok = what => console.log(`ok  ${what}`);

/** A server with a data folder of its own. */
function machine(port) {
  const origin = `http://localhost:${port}`;
  const env = {
    ...process.env,
    SVALO_ORIGIN: origin,
    SVALO_DB: join(scratch('two-'), 's.db'),
    SVALO_LISTEN: `127.0.0.1:${port}`,
    SVALO_WEB: join(root, 'dist'),
    SVALO_SHELLS: `https://localhost http://localhost:${PAGES}`,
  };
  let p;
  return {
    origin,
    port,
    async run() {
      p = spawn(bin, [], { env, stdio: ['ignore', 'ignore', 'inherit'] });
      for (let i = 0; i < 100 && !(await fetch(`${origin}/api/health`).catch(() => null))?.ok; i++) await wait(100);
      addHall(env.SVALO_DB);
    },
    async stop() {
      if (p.exitCode !== null || p.signalCode) return;
      const gone = new Promise(f => p.once('exit', f));
      p.kill();
      await gone;
    },
    /** The owner has to look after a server and can't lock it, so for that Eva is somebody like everybody else. */
    noOwner() {
      const db = new DatabaseSync(env.SVALO_DB);
      db.exec('PRAGMA busy_timeout = 5000; UPDATE users SET owner = 0');
      db.close();
    },
    invite: () => execFileSync(bin, ['invite', '--owner'], { env }).toString().trim(),
  };
}
const first = machine(8191);
const second = machine(8192);
/** The pages of the Android app, for which the first server is the official one. They get the official id, because only that app can move an account there. */
const HOME = readFileSync(join(root, 'android-host.txt'), 'utf8').trim();
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const pages = createServer((q, a) => {
  const name = q.url === '/' ? '/index.html' : new URL(q.url, first.origin).pathname;
  try {
    const file = readFileSync(join(root, 'dist-shell', name));
    a.setHeader('content-type', TYPES[extname(name)] ?? 'application/octet-stream');
    a.end(
      TYPES[extname(name)]
        ? file.toString().replaceAll(HOME, first.origin).replaceAll('"app.svalo.custom"', '"app.svalo"')
        : file,
    );
  } catch {
    a.writeHead(404).end();
  }
}).listen(PAGES);

const storage = Object.fromEntries([rec('settings', 'me', { gymId: 'hall', appSeen: true })]);
/** Eva's account on the website of a server, for its codes. */
async function website(m) {
  const x = await open(`two-web-${m.port}`, { port: m.port, storage });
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
  await x.page.goto(m.invite());
  await x.page.getByPlaceholder(x.words('account.your_name')).fill('Eva');
  await x.press('account.create');
  await x.saw('gyms.hello', { name: 'Eva' });
  const account = async () => {
    await x.page.goto(m.origin);
    await x.press('tab.you');
    await x.press('account', {}, false);
  };
  return {
    ...x,
    async code() {
      await account();
      await x.press('account.add_device');
      return x.page.locator('b.code').innerText();
    },
    async devices() {
      await account();
      await wait(500);
      return x.page.locator('.rows li').count();
    },
  };
}

await first.run();
await second.run();
/** From 0.3.5 a server can lock the copy somebody left. */
const [, minor, patch] = (await (await fetch(`${second.origin}/api/health`)).json()).version.split('.').map(Number);
const locks = minor > 3 || (minor === 3 && patch >= 5);
let failed;
try {
  const [here, there] = [await website(first), await website(second)];
  for (const [name, look] of [
    ['light', {}],
    ['dark', { locale: 'cs-CZ', dark: true, width: 340, height: 700 }],
  ]) {
    const eva = await open(`two-app-${name}`, { port: PAGES, storage, ...look });
    const { page, top, words } = eva;
    // The phone itself asks for this one, so there is no rule about addresses.
    await page.context().route('**/svalo-app.json', r =>
      r.fulfill({
        status: 404,
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
        body: '',
      }),
    );
    await eva.reload();
    eva.errors.length = 0;
    const sent = [];
    page.on('request', r => {
      if (r.url().includes('/api/')) sent.push({ url: r.url(), text: JSON.stringify([r.headers().authorization, r.postData()]) });
    });
    const account = async () => {
      await eva.tab('you');
      await eva.press('account', {}, false);
    };
    const type = async code => {
      await page.locator('input.code').fill(code);
      await eva.press('account.use_code');
    };
    const devices = await here.devices();
    const many = name === 'light' ? 0 : 1; // the last round left a workout there
    await account();
    // This server does not know the way through the browser, so the code is asked for.
    await eva.saw('account.code_from', { at: first.origin });
    await eva.look('sign-in');
    await type(await here.code());
    await eva.saw('account.your_name');
    await eva.look('signed-in');
    assert.equal(await here.devices(), devices + 1);
    // A shared gym, changed while the server cannot be reached.
    await eva.tab('gym');
    await eva.look('gym');
    await wait(3600);
    await first.stop();
    await eva.unfold();
    await eva.stands('Leg press', false);
    await eva.look('gym-changed');
    await account();
    await eva.press('account.sign_out');
    await eva.press('account.out_keep', { n: many });
    await eva.saw('account.out_later');
    // Another address: nonsense, one without a Svalo, and the second server.
    await eva.press('account.address_other');
    const field = page.locator('input[inputmode=url]');
    for (const [typed, say, p] of [
      ['gym.example.com/svalo', 'account.address_wrong'],
      [`http://localhost:${PAGES}`, 'account.address_silent', { at: `http://localhost:${PAGES}` }],
    ]) {
      await field.fill(typed);
      await eva.press('account.address_use');
      await eva.saw(say, p);
      await eva.look(say.slice(8));
    }
    await field.fill(second.origin);
    await eva.press('account.address_use');
    await page.getByText(second.origin, { exact: true }).waitFor();
    await eva.look('second-address');
    sent.length = 0;
    await type(await there.code());
    await eva.saw('account.other_place');
    await eva.saw('account.moves', { from: first.origin, to: second.origin });
    // In the last round the gym has come back as one of her own, so nothing is lost with it.
    if (many) assert.equal(await page.locator('.warn').count(), 0);
    else await page.locator('.warn').first().waitFor();
    await eva.look('what-stays');
    // Back: the second server forgets this phone.
    await eva.press('cancel');
    await eva.saw('account.code_from', { at: first.origin });
    await eva.press('account.address_other');
    await field.fill(second.origin);
    await eva.press('account.address_use');
    await page.getByText(second.origin, { exact: true }).waitFor();
    await type(await there.code());
    await eva.saw('account.other_place');
    await page
      .getByRole('button', { name: words(many ? 'account.other_keep' : 'account.other_keep_rest', { n: many, name: 'Eva' }) })
      .click();
    await eva.saw('account.your_name');
    await page.getByText(second.origin, { exact: true }).waitFor();
    await eva.look('at-the-second');
    await eva.press('account.sync');
    await wait(1500);
    const strayed = sent.filter(r => r.url.startsWith(second.origin) && /\/edits$/.test(r.url));
    assert.deepEqual(strayed, [], 'a change for the first server');
    // The first server comes back and hears of the sign-out.
    await first.run();
    await eva.press('account.sync');
    await wait(1500);
    assert.equal(await here.devices(), devices, 'the sign-in at the first server has ended');
    const signs = new Map();
    for (const r of sent) {
      const token = /Bearer [^"]+/.exec(r.text)?.[0];
      if (token) signs.set(token, (signs.get(token) ?? new Set()).add(new URL(r.url).origin));
    }
    assert.ok(signs.size >= 2);
    for (const at of signs.values()) assert.equal(at.size, 1, 'one sign-in went to two servers');
    // After a restart it is still with the second one.
    sent.length = 0;
    await eva.reload();
    await wait(1500);
    assert.ok(sent.some(r => r.url.startsWith(second.origin)));
    assert.ok(!sent.some(r => r.url.startsWith(first.origin)));
    ok(`${name}: from one server to another and nothing strays`);
    // Back to the official one with the button: a workout goes along, and the second server keeps its copy.
    await eva.tab('home');
    await eva.begin(1);
    await top.locator('.btn.main').click();
    await wait(500);
    // The first time there is no weight yet, so it is asked for.
    if (!many) {
      await eva.sheet.locator('.btn.main').click();
      await wait(300);
      await top.locator('.btn.main').click();
      await wait(300);
    }
    await eva.press('finish.short');
    await wait(300);
    if (await eva.sheet.count()) await eva.sheet.locator('.btn.main').click();
    await wait(500);
    await wait(3600);
    const place = { to: first.origin, from: second.origin };
    await account();
    await page.getByRole('button', { name: words('move.title', place) }).click();
    await eva.saw('move.along');
    await eva.look('move');
    const old = await there.devices();
    await page.locator('input.code').fill('AAAABBBB');
    await eva.press('move.go');
    await page.locator('.toast').waitFor();
    await eva.look('move-wrong-code');
    await page.locator('input.code').fill(await here.code());
    if (many && locks) second.noOwner();
    sent.length = 0;
    await eva.press('move.go');
    // Whose account it is stands there before anything goes.
    await eva.saw('account.moves', { from: second.origin, to: first.origin });
    await eva.look('move-whose');
    assert.ok(!sent.some(r => r.text.includes('workout')));
    await page.locator('.stack .btn.main').click();
    await page.getByRole('button', { name: words('move.leave') }).waitFor();
    await eva.look('moved');
    await wait(500);
    const heard = sent.filter(r => r.url.startsWith(second.origin));
    assert.ok(
      !heard.some(r => /workout|moved|signout/.test(r.url + r.text)),
      'the old server is only asked, and hears nothing yet',
    );
    assert.equal(await page.getByRole('button', { name: words('move.lock') }).count(), many && locks ? 1 : 0);
    assert.ok(sent.some(r => r.url.startsWith(first.origin) && r.text.includes('workout')));
    assert.equal(await there.devices(), old);
    if (many && locks) {
      // A server takes only an address with https there, and these two have none.
      await page.route('**/api/me/moved', r => r.continue({ postData: JSON.stringify({ to: 'https://my.svalo.app' }) }));
      await eva.press('move.lock');
    } else await eva.press('move.leave');
    await wait(1000);
    await eva.saw('account.your_name');
    await eva.look('move-ended');
    assert.equal(await there.devices(), old - 1);
    ok(`${name}: the button moves everything to the official server, and the old copy stays`);
    if (!many || !locks) continue;
    assert.equal(await there.page.getByText(there.words('away')).count(), 1);
    await there.look('away');
    // To be deleted it takes a passkey, and one tap takes everything back.
    await there.press('away.delete');
    await there.page.getByText(there.words('away.locked')).waitFor({ state: 'detached' });
    assert.equal(await there.page.getByRole('button', { name: there.words('away.delete') }).count(), 0);
    await there.look('away-deleted-later');
    await there.page.goto(second.origin);
    await there.page.getByText(there.words('away')).waitFor();
    await there.look('away-home');
    await there.press('away.stop');
    await there.saw('away.back');
    await there.page.getByText(there.words('away'), { exact: true }).waitFor({ state: 'detached' });
    ok(`${name}: the copy that was left is locked, waits to be deleted, and opens again with one tap`);
  }
} catch (e) {
  failed = e;
}
await first.stop();
await second.stop();
pages.close();
if (failed) throw failed;
process.exit(0);
