// Feedback from somebody else's server to those who make the app: node tests/ui/makers.mjs <svalo-server>. Build first. Two addresses are made up inside the browser, and nothing leaves this computer: own.example is the built website, and what goes to my.svalo.app is handed to the program that was named, started here with the entry open.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const program = process.argv[2];
if (!program) throw new Error('Name the server program: node tests/ui/makers.mjs <svalo-server>');
const dist = fileURLToPath(new URL('../../dist/', import.meta.url));
const shots = fileURLToPath(new URL('../../../shots/makers/', import.meta.url));
mkdirSync(shots, { recursive: true });
const PORT = 8198;
const OWN = 'https://own.example';
const MAKERS = readFileSync(new URL('../../feedback-host.txt', import.meta.url), 'utf8').trim();
const folder = mkdtempSync(join(tmpdir(), 'svalo-makers-'));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('SVALO_')));
const server = spawn(program, [], {
  env: {
    ...env,
    SVALO_ORIGIN: `http://localhost:${PORT}`,
    SVALO_LISTEN: `127.0.0.1:${PORT}`,
    SVALO_DB: join(folder, 'svalo.db'),
    SVALO_OPEN_REPORTS: 'pictures',
  },
  stdio: 'inherit',
});
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};
/** As the server and the Caddy example send it. */
const page = connect =>
  `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' ${connect}; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
let browser;
/** One person's browser. connect: where else the website may talk to. site: whose website it is. */
async function visit(lang, connect = `${MAKERS}/api/reports/`, site = OWN) {
  const words = JSON.parse(readFileSync(new URL(`../../src/i18n/${lang}.json`, import.meta.url), 'utf8'));
  const context = await browser.newContext({
    viewport: { width: 360, height: 780 },
    deviceScaleFactor: 1.5,
    isMobile: true,
    hasTouch: true,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    locale: lang,
  });
  const x = {
    asked: [],
    shut: false,
    t: (k, p = {}) => Object.entries(p).reduce((s, [n, v]) => s.replaceAll(`{${n}}`, v), words[k]),
  };
  await context.route('**/*', async r => {
    const q = r.request();
    const u = new URL(q.url());
    if (u.origin === MAKERS && u.pathname.startsWith('/api/reports/')) {
      if (x.shut) return r.abort();
      const got = await fetch(`http://127.0.0.1:${PORT}${u.pathname}`, {
        method: q.method(),
        headers: { origin: OWN, 'content-type': 'application/json' },
        body: q.postData() ?? undefined,
      });
      const answer = await got.text();
      x.asked.push({
        method: q.method(),
        status: got.status,
        headers: q.headers(),
        body: q.postDataJSON(),
        got: answer && JSON.parse(answer),
      });
      return r.fulfill({ status: got.status, headers: Object.fromEntries(got.headers), body: answer });
    }
    if (u.origin !== site) return r.abort();
    if (u.pathname.startsWith('/api/'))
      return r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":{"code":"signed_out","message":""}}' });
    const file = join(dist, u.pathname === '/' ? 'index.html' : u.pathname);
    if (!existsSync(file)) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({
      body: readFileSync(file),
      headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-security-policy': page(connect) },
    });
  });
  x.page = await context.newPage();
  x.page.setDefaultTimeout(15_000);
  await x.page.goto(`${site}/`);
  await x.page.locator('.screen').first().waitFor();
  x.top = x.page.locator('.layer:not(.below)').last();
  x.sheet = x.page.locator('.sheet').last();
  x.see = (key, p) => x.page.getByText(x.t(key, p)).first().waitFor();
  x.press = (key, where = x.page) =>
    where
      .getByRole('button', { name: x.t(key), exact: true })
      .last()
      .click();
  x.look = name => x.page.screenshot({ path: `${shots}/${lang}-${name}.jpg`, type: 'jpeg', quality: 80 });
  return x;
}
const text = async x => x.page.locator('.sheet').last().innerText();
try {
  for (let k = 0; ; k++) {
    const up = await fetch(`http://127.0.0.1:${PORT}/api/health`).then(
      r => r.ok,
      () => false,
    );
    if (up) break;
    if (k > 50) throw new Error('The server does not start');
    await new Promise(ok => setTimeout(ok, 100));
  }
  browser = await chromium.launch({
    ...(process.env.BROWSER ? { executablePath: process.env.BROWSER } : {}),
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  });
  const to = new URL(MAKERS).host;

  for (const lang of ['en', 'cs', 'sk']) {
    const x = await visit(lang);
    await x.page.locator('.tell').first().click();
    await x.see('feedback.makers', { to });
    assert.equal(await x.sheet.locator('img.seen').count(), 0, 'a picture goes only if somebody adds it');
    await x.look('makers');
    await x.sheet.getByText(x.t('feedback.picture'), { exact: true }).click();
    await x.sheet.locator('img.seen').waitFor();
    await x.see('feedback.covered');
    await x.sheet.locator('img.seen').scrollIntoViewIfNeeded();
    await x.look('picture');
    await x.press('feedback.to_both', x.sheet);
    assert.equal(await x.sheet.locator('img.seen').count(), 1);
    await x.see('feedback.no_account');
    await x.look('both');
    await x.press('feedback.to_owner', x.sheet);
    await x.see('feedback.no_account');
    assert.ok(!(await text(x)).includes(to), 'then nothing goes to the makers');
    assert.equal(await x.sheet.locator('a[href^="mailto:"]').count(), 0, 'a mail would go to the makers');
    await x.look('owner');
    // Three words beside each other fit into their buttons
    for (const b of await x.sheet.locator('.seg button').all())
      assert.ok(
        await b.evaluate(e => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1),
        await b.innerText(),
      );
    assert.deepEqual(x.asked, [], 'nobody was asked anything before Send');
    await x.page.context().close();
  }

  const x = await visit('en');
  await x.page.locator('.tell').first().click();
  await x.sheet.locator('textarea').fill('The list jumps');
  await x.press('feedback.send', x.sheet);
  await x.see('feedback.thanks');
  assert.deepEqual([x.asked.length, x.asked[0].method, x.asked[0].status], [1, 'PUT', 200]);
  const { body, headers } = x.asked[0];
  assert.equal(body.text, 'The list jumps');
  assert.ok(body.seen.facts && !body.seen.picture && !JSON.stringify(body).includes('own.example'));
  assert.ok(!headers.cookie && !headers.authorization && !headers.referer, JSON.stringify(headers));
  console.log('ok  a report went to the makers without an account, name or picture, and nothing in it names the server');

  // With the picture: the server has read what this browser drew, and wrote it anew
  await x.page.locator('.tell').first().click();
  await x.sheet.locator('textarea').fill('Look');
  await x.sheet.getByText(x.t('feedback.picture'), { exact: true }).click();
  await x.sheet.locator('img.seen').waitFor();
  await x.press('feedback.send', x.sheet);
  await x.see('feedback.thanks');
  assert.deepEqual([x.asked.length, x.asked[1].status, x.asked[1].got], [2, 200, { picture: true }]);
  console.log(`ok  one with a picture, ${Math.round(x.asked[1].body.seen.picture.length / 1366)} KB`);
  x.asked.length = 1;

  // Without a connection it waits, goes with the next one, and both can be taken back
  await x.page.evaluate(() => {
    location.hash = '';
  });
  x.shut = true;
  await x.page.locator('.tell').first().click();
  await x.sheet.locator('textarea').fill('In the cellar');
  await x.press('feedback.send', x.sheet);
  await x.see('feedback.kept_offline');
  await x.page.locator('footer button').last().click();
  await x.page
    .getByRole('button', { name: x.t('help') })
    .last()
    .click();
  await x.page
    .getByRole('button', { name: x.t('feedback'), exact: true })
    .last()
    .click();
  await x.see('feedback.waiting');
  await x.look('waiting');
  x.shut = false;
  await x.page.locator('textarea').last().fill('Upstairs again');
  await x.press('feedback.send');
  await x.see('feedback.thanks');
  await x.page.getByText(x.t('feedback.waiting')).waitFor({ state: 'detached' });
  await x.look('sent');
  assert.equal(x.asked.filter(a => a.method === 'PUT' && a.status === 200).length, 3);
  for (let left = 4; left; left--) {
    await x.page
      .getByRole('button', { name: x.t('feedback.withdraw') })
      .first()
      .click();
    await x.page.waitForFunction(
      ([label, n]) => document.querySelectorAll(`[aria-label="${label}"]`).length === n,
      [x.t('feedback.withdraw'), left - 1],
    );
  }
  for (let k = 0; x.asked.filter(a => a.method === 'DELETE').length < 4 && k < 50; k++) await x.page.waitForTimeout(50);
  assert.equal(x.asked.filter(a => a.method === 'DELETE' && a.status === 200).length, 4);
  console.log('ok  one written without a connection went later, and all were taken back');

  // At the makers' own website, without an account
  for (const lang of ['en', 'cs', 'sk']) {
    const o = await visit(lang, '', MAKERS);
    await o.page.locator('.tell').first().click();
    await o.see('feedback.makers', { to });
    assert.equal(await o.sheet.locator('.seg').count(), 0, 'nothing to choose');
    assert.equal(await o.sheet.locator('a[href^="mailto:"]').count(), 0, 'an own build names no address for mail');
    await o.look('official');
    o.shut = true;
    await o.sheet.locator('textarea').fill('Under the ground');
    await o.press('feedback.send', o.sheet);
    await o.see('feedback.kept_offline');
    await o.look('official-offline');
    // The server takes ten a minute, so only one language goes on to send.
    o.shut = lang !== 'en';
    // One from before, when messages waited for a sign-in
    await o.page.evaluate(
      () =>
        new Promise((done, fail) => {
          const open = indexedDB.open('svalo');
          open.onerror = () => fail(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const name = db.objectStoreNames[0];
            const all = db.transaction(name, 'readwrite');
            const store = all.objectStore(name);
            all.onabort = () => fail(all.error);
            all.oncomplete = () => {
              db.close();
              done();
            };
            store.getAll().onsuccess = e => {
              const one = e.target.result.find(r => r.id === 'reports');
              const message = { ...one.body.list[0].message, text: 'From before', seen: { picture: '/9j/', facts: { a: 'b' } } };
              const id = crypto.randomUUID();
              store.put(
                { ...one, id: 'outbox', body: { list: [{ id, at: Date.now() - 36e5, by: null, message }] } },
                'account/outbox',
              );
            };
          };
        }),
    );
    await o.page.reload();
    await o.page.locator('footer button').last().click();
    for (const key of ['help', 'feedback'])
      await o.page
        .getByRole('button', { name: o.t(key), exact: key === 'feedback' })
        .last()
        .click();
    await o.see('feedback.waits_sign_in');
    await o.page.getByText(o.t('feedback.send_without')).scrollIntoViewIfNeeded();
    await o.look('official-waits');
    await o.page.waitForFunction(() => document.querySelectorAll('.rows li').length === 2);
    if (o.shut) {
      await o.page.context().close();
      continue;
    }
    assert.deepEqual(
      o.asked.map(a => a.body.text),
      ['Under the ground'],
      'the start sent what waited for a connection, and nothing that waits for a sign-in',
    );
    await o.press('feedback.send_without');
    await o.see('feedback.thanks');
    await o.page.getByText(o.t('feedback.waiting')).waitFor({ state: 'detached' });
    await o.look('official-sent');
    const { body } = o.asked[1];
    assert.deepEqual([o.asked[1].status, body.text, body.seen], [200, 'From before', { facts: { a: 'b' } }]);
    await o.page.context().close();
  }
  console.log("ok  at the makers' own website it goes without an account too, and one from before only after a tap");

  const y = await visit('en', '');
  await y.page.locator('.tell').first().click();
  await y.sheet.locator('textarea').fill('Shut in');
  await y.press('feedback.send', y.sheet);
  await y.see('error.blocked');
  await y.look('blocked');
  assert.deepEqual(y.asked, []);
  console.log('ok  a website that may not talk to the makers says so');
} finally {
  await browser?.close();
  server.kill();
  rmSync(folder, { recursive: true, force: true });
}
