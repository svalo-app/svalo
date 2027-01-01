// An update is needed: the website while it is open, and the Android app with a made-up phone behind its pages.
// Run after npm run build and npm run build:shell: node tests/ui/update.mjs. It needs the ports 8191 to 8194.

import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stored } from '../stored.mjs';
import { hall } from './hall.mjs';
import { serve } from './lib.mjs';
import { open } from './use.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const NEWS = JSON.parse(readFileSync(join(root, 'src/i18n/changes.json'), 'utf8'));
/** Everything in the list is newer than what this person saw last. */
const NEW = NEWS.flatMap(n => n.items).length;
/** Somebody who has trained, and last looked at the news of this version. */
const been = newsSeen => ({
  ...stored({
    v: 1,
    settings: { newsSeen },
    sampleFrom: null,
    mine: [
      {
        id: 'w1',
        name: 'Legs',
        start: Date.now() - 2 * 864e5,
        end: Date.now() - 2 * 864e5 + 36e5,
        gym: 'hall',
        items: [{ id: 'i1', ex: 'back-squat', sets: [{ kg: 90, n: 7, done: 1 }] }],
      },
    ],
    templates: [],
    favourites: [],
    notes: {},
    gyms: [hall()],
    gymId: 'hall',
    draft: null,
    live: null,
  }),
});
const wake = page => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

async function website(port, locale) {
  const dir = mkdtempSync(join(tmpdir(), 'svalo-update-'));
  cpSync(join(root, 'dist'), dir, { recursive: true });
  /** Another build: the worker's list has another name. */
  const publish = n => {
    const f = join(dir, 'sw.js');
    writeFileSync(f, readFileSync(f, 'utf8').replace(/"svalo-\w+"/, `"svalo-${n}"`));
  };
  const stop = await serve({ DIST: relative(root, dir) }, port);
  const x = await open(`update-website-${locale}`, { port, locale, worker: true, storage: been('') });
  const { page, top, look, press, saw, begin, back } = x;
  const card = top.locator('.update');
  const caches = () => page.evaluate(() => window.caches.keys());
  try {
    await page.evaluate(() =>
      navigator.serviceWorker.ready.then(r => r.active.state === 'activated' || new Promise(f => setTimeout(f, 800))),
    );
    await x.reload();
    assert.equal(await card.count(), 0, 'nothing newer is there');

    // The news since the version last seen, once.
    await top.locator('.home').waitFor();
    if (NEW) {
      await top.locator('.news-card').waitFor();
      await look('news-card');
      await top.locator('.news-card .row-main').click();
    } else {
      // An update without news: no empty card, and the page says that there are none.
      await page.waitForTimeout(500);
      assert.equal(await top.locator('.news-card').count(), 0, 'nothing to tell');
      await x.tab('you');
      await press('help', {}, false);
      await press('changes', {}, false);
      await saw('changes.none');
    }
    await look('news');
    assert.equal(await top.locator('.news .shot').count(), NEW);
    if (NEW) await back();
    else await x.tab('home');
    assert.equal(await top.locator('.news-card').count(), 0, 'read once');
    await x.reload();
    assert.equal(await top.locator('.news-card').count(), 0, 'and not again after a new start');

    // A version that comes out in the middle of a workout waits.
    await begin(1);
    await page.waitForTimeout(5200); // later than the time in which a new page may start over by itself
    publish('next1');
    // On a busy machine the browser may still be at its own look from the opening, and that one saw the old version. The next one finds it.
    await page.waitForFunction(
      async () => {
        const r = await navigator.serviceWorker.getRegistration();
        if (!r.waiting && !r.installing) document.dispatchEvent(new Event('visibilitychange'));
        return !!r.waiting;
      },
      null,
      { polling: 1000 },
    );
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.toast').count(), 0, 'nobody is asked between two sets');
    await back();
    assert.equal(await card.count(), 0, 'nor on the start screen while the workout runs');
    // Opened again in the middle of the workout: still the same one, and still there.
    await x.reload();
    assert.equal(await page.locator('.running').count(), 1);
    assert.ok((await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => !!r.waiting))) === true);
    await page.locator('.running').click();
    await page
      .getByRole('button', { name: x.words('finish.short'), exact: true })
      .first()
      .click();
    await x.sheet.locator('.btn').last().click();
    await x.tab('home');
    await saw('update.needed');
    await look('update-needed');
    // Closed, it stays away until the next version. A line in You still has it.
    await press('app.hide');
    assert.equal(await card.count(), 0);
    await wake(page);
    await page.waitForTimeout(300);
    assert.equal(await card.count(), 0, 'closed');
    await x.tab('you');
    assert.equal(await card.count(), 0);
    await top.locator('button.line', { hasText: x.words('update.needed') }).waitFor();
    await look('closed-line-in-you');
    await x.tab('home');
    await page.waitForFunction(() => performance.now() > 5200); // the page was opened again above
    publish('next2');
    await wake(page);
    await saw('update.needed');
    const loaded = page.waitForEvent('load');
    await press('update.start');
    await loaded;
    await page.locator('.screen').first().waitFor();
    await page.waitForTimeout(300);
    assert.equal(await card.count(), 0);
    assert.deepEqual(
      (await caches()).filter(n => n !== 'svalo-later'),
      ['svalo-next2'],
      'the new version runs',
    );
    await x.tab('history');
    // It was two days ago, so on the first days of a month it stands in the month before.
    if (new Date(Date.now() - 2 * 864e5).getMonth() !== new Date().getMonth()) await press('history.earlier');
    assert.ok(await page.getByText('Legs').first().isVisible(), 'the workouts are still there');

    // Without a connection the app opens and says nothing.
    stop();
    await x.reload();
    await wake(page);
    await page.waitForTimeout(300);
    assert.equal(await card.count(), 0);
    assert.deepEqual(x.errors, []);
    console.log(`ok  website ${locale}`);
  } finally {
    await x.browser.close();
    stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The bridge as Capacitor's native side sets it up. The server is what localStorage says. */
const bridge = () => {
  const plugins = {
    App: { getInfo: () => ({ build: '80' }) },
    Phone: { android: () => ({ version: '17' }), memory: () => ({ mb: 100 }) },
    // Web.java: what it knows lies in localStorage, what it was told in window.told.
    Web: {
      state: () => JSON.parse(localStorage.getItem('test-web') ?? '{}'),
      quiet: ({ on }) => void window.told.push(on ? 'quiet' : 'looks'),
      look: ({ tapped, now }) => {
        window.told.push(now ? 'now' : 'look');
        if (now) {
          const web = JSON.parse(localStorage.getItem('test-web') ?? '{}');
          if (web.base && localStorage.getItem('test-list'))
            localStorage.setItem('test-web', JSON.stringify({ ...web, heard: Date.now() }));
        }
        // Slowly, so that the page can be seen while it waits.
        const next = tapped && Number(localStorage.getItem('test-comes'));
        if (!tapped || next === null) return;
        return new Promise(done =>
          setTimeout(() => {
            if (next) localStorage.setItem('test-web', JSON.stringify({ ...JSON.parse(localStorage.getItem('test-web')), next }));
            done();
          }, 1200),
        );
      },
      start: () => {
        window.told.push('start');
        return { yes: true };
      },
      up: () => {
        window.told.push('up');
        // From now on it waits for nothing any more.
        const web = JSON.parse(localStorage.getItem('test-web') ?? '{}');
        if (web.next && web.next === web.now) localStorage.setItem('test-web', JSON.stringify({ ...web, next: 0 }));
      },
      busy: ({ on }) => void window.told.push(on ? 'busy' : 'free'),
      back: () => void window.told.push('back'),
      told: () => {
        window.told.push('told');
        const web = JSON.parse(localStorage.getItem('test-web') ?? '{}');
        if (web.failed) localStorage.setItem('test-web', JSON.stringify({ ...web, failed: 0 }));
      },
    },
    CapacitorHttp: {
      request: ({ url }) => {
        window.told.push(url);
        const list = localStorage.getItem('test-list');
        if (list && url.includes('/web/')) return { status: 200, data: JSON.parse(list), headers: {}, url };
        const said = localStorage.getItem(url.startsWith('https://gym.example.com/') ? 'test-own' : 'test-server');
        if (!said || !url.endsWith('/svalo-app.json')) throw new Error('no connection');
        return { status: 200, data: JSON.parse(said), headers: {}, url };
      },
    },
  };
  plugins.CapacitorHttp.get = plugins.CapacitorHttp.request;
  window.told = [];
  window.androidBridge = {};
  window.Capacitor = {
    PluginHeaders: Object.keys(plugins).map(name => ({
      name,
      methods: [
        ...Object.keys(plugins[name]).map(m => ({ name: m, rtype: 'promise' })),
        { name: 'addListener', rtype: 'callback' },
      ],
    })),
    nativePromise: async (p, m, o) => plugins[p][m]?.(o) ?? {},
    nativeCallback: () => Promise.resolve('1'),
  };
  window.opened = [];
  window.open = url => void window.opened.push(url);
};
async function android(port, locale, dark) {
  // The official app hears of a newer one without an account. Here only its id is put into the pages.
  const dir = mkdtempSync(join(tmpdir(), 'svalo-official-'));
  cpSync(join(root, 'dist-shell'), dir, { recursive: true });
  for (const f of readdirSync(dir).filter(n => /^app-\w+\.js$/.test(n)))
    writeFileSync(join(dir, f), readFileSync(join(dir, f), 'utf8').replaceAll('"app.svalo.custom"', '"app.svalo"'));
  const stop = await serve({ DIST: relative(root, dir) }, port);
  const x = await open(`update-android-${locale}`, {
    port,
    locale,
    dark,
    width: 340,
    height: 640,
    init: bridge,
    storage: been(version),
  });
  const { page, top, look, press, saw, begin, back } = x;
  const card = top.locator('.update');
  const server = o => page.evaluate(s => localStorage.setItem('test-server', s), JSON.stringify(o));
  try {
    await page.waitForTimeout(500);
    assert.equal(await card.count(), 0, 'no connection, no notice');
    await server({ id: 'app.svalo', versionName: '0.3.0', versionCode: 80, size: 7e6 });
    await wake(page);
    await page.waitForTimeout(200);
    assert.equal(await card.count(), 0, 'it is the newest');
    await server({ id: 'app.svalo', versionName: '0.3.0', versionCode: 81, size: 7e6 });
    await x.reload();
    await card.waitFor();
    await look('update-needed');
    await begin(1);
    await back();
    assert.equal(await card.count(), 0, 'not while a workout runs');
    await x.reload();
    await page.waitForTimeout(500);
    assert.equal(await card.count(), 0, 'nor after the app was opened again in the middle of it');
    await page.locator('.running').click();
    await page
      .getByRole('button', { name: x.words('finish.short'), exact: true })
      .first()
      .click();
    await x.sheet.locator('.btn').last().click();
    await x.tab('you');
    await saw('update.needed');
    await look('you');
    await press('app.download');
    await saw('update.open_file');
    assert.deepEqual(
      (await page.evaluate(() => window.opened)).map(u => new URL(u).pathname),
      ['/svalo-app.apk'],
    );
    await look('downloaded');
    await press('app.hide');
    await x.reload();
    await page.waitForTimeout(500);
    assert.equal(await card.count(), 0, 'closed, also after a new start');
    await x.tab('you');
    await top.locator('button.line', { hasText: x.words('update.needed') }).click();
    await saw('update.open_file');
    assert.equal((await page.evaluate(() => window.opened)).length, 1, 'the line downloads it too');
    await look('closed-line-in-you');
    await server({ id: 'app.svalo', versionName: '0.3.1', versionCode: 82, size: 7e6 });
    await x.reload();
    await card.waitFor();
    await look('the-next-version');
    await x.tab('you');
    await press('help', {}, false);
    await press('changes', {}, false);
    await look('news');
    // Newer pages that Web.java has fetched.
    await server({ id: 'app.svalo', versionName: '0.3.0', versionCode: 80, size: 7e6 });
    const web = o => page.evaluate(s => localStorage.setItem('test-web', s), JSON.stringify(o));
    const told = () => page.evaluate(() => window.told);
    // Its own first start: until these pages have said that they are up, Java still counts them as waiting.
    await web({ base: '0.3.0', now: 1, next: 1, heard: Date.now(), failed: 0 });
    await x.reload();
    for (let k = 0; k < 14; k++) {
      await page.waitForTimeout(200);
      assert.equal(await card.count(), 0, 'nothing newer than what runs');
    }
    assert.ok((await told()).includes('up'));
    // One that did not start is told once and not offered again, although Java keeps it for one more try.
    await web({ base: '0.3.0', now: 1, next: 2, heard: Date.now(), failed: 2 });
    await x.reload();
    await page.locator('.toast').waitFor();
    assert.match(await page.locator('.toast').innerText(), /0\.3\.0-2/);
    await page.waitForTimeout(2300);
    for (const what of ['look', 'free', 'told', 'up']) assert.ok((await told()).includes(what), what);
    assert.equal(await card.count(), 0, 'the one that failed');
    await x.reload();
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.toast').count(), 0, 'said once');
    assert.equal(await card.count(), 0, 'nor after the next start');
    await x.tab('you');
    assert.equal(await top.locator('button.line', { hasText: x.words('update.needed') }).count(), 0);
    await x.tab('home');
    // Newer ones that Java left on the server, because they are large.
    const list = {
      sub: 3,
      files: [
        { name: 'index.html', packed: 1e3 },
        { name: 'body-0.bin', packed: 6.83e6 },
      ],
    };
    await page.evaluate(m => localStorage.setItem('test-list', JSON.stringify({ m, s: '' })), btoa(JSON.stringify(list)));
    await web({ base: '0.3.0', now: 1, next: 0, heard: Date.now(), failed: 0 });
    await x.reload();
    await card.waitFor();
    assert.match(await card.innerText(), /6[.,]8 MB/);
    await look('on-the-server');
    await press('update.get');
    await look('on-its-way');
    await page.locator('.toast').waitFor();
    assert.equal(await page.locator('.toast').innerText(), x.words('update.not_here'));
    await page.evaluate(() => localStorage.setItem('test-comes', '3'));
    await press('update.get');
    await page.getByRole('button', { name: x.words('update.start'), exact: true }).waitFor();
    await page.evaluate(() => localStorage.removeItem('test-list'));
    await web({ base: '0.3.0', now: 1, next: 3, heard: Date.now(), failed: 0 });
    await x.reload();
    await card.waitFor();
    await look('newer-pages');
    await press('update.start');
    await page.waitForTimeout(200);
    assert.ok((await told()).includes('start'));
    assert.equal((await page.evaluate(() => window.opened)).length, 0, 'nothing to download');
    await x.tab('you');
    await press('help', {}, false);
    await press('changes', {}, false);
    await top.locator('details summary').click();
    await look('back-to-the-installed');
    await press('web.back');
    await page.waitForTimeout(200);
    assert.ok((await told()).includes('back'));
    await web({});
    // Another server offers a file of its own. The official one is asked first, and only a file from elsewhere says whose it is.
    const own = 'https://gym.example.com';
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    await page.context().route(`${own}/**`, r => {
      const path = new URL(r.request().url()).pathname;
      const me = { id: 'u1', name: 'Eva', owner: false, passkeys: [], devices: [] };
      if (path === '/api/health') return r.fulfill({ headers, json: { ok: true, version: '1.1.21' } });
      if (path === '/api/pair/finish') return r.fulfill({ headers, json: { token: 'made-up', me } });
      return r.abort();
    });
    await server({ id: 'app.svalo', versionName: '0.3.1', versionCode: 82, size: 7e6 });
    await page.evaluate(() =>
      localStorage.setItem('test-own', '{"id":"app.svalo","versionName":"9.9.9","versionCode":999,"size":7000000}'),
    );
    await x.reload();
    await x.tab('you');
    await press('account', {}, false);
    await press('account.address_other');
    await page.locator('input[inputmode=url]').fill('gym.example.com');
    await press('account.address_use');
    await page.getByText(own, { exact: true }).waitFor();
    await page.locator('input.code').fill('ABCDEFGH');
    await press('account.use_code');
    // The gym was shared on the server before, so it asks what happens with what is here.
    await saw('account.other_place');
    await press('account.other_keep', { n: 1, name: 'Eva' });
    await saw('account.your_name');
    await x.reload();
    await card.waitFor();
    assert.match(await card.innerText(), /0\.3\.1/, 'a repair is not hidden behind a higher number');
    assert.doesNotMatch(await card.innerText(), /gym\.example/);
    await server({ id: 'app.svalo', versionName: '0.3.0', versionCode: 80, size: 7e6 });
    await x.reload();
    await card.waitFor();
    await saw('update.from', { server: 'gym.example.com' });
    await look('file-of-another-server');
    // Switched off, nothing is asked: not at a start, not on return. The person can still look.
    const settings = async () => {
      await x.tab('you');
      await press('settings');
    };
    const asked = async () => (await told()).filter(w => /^(look|now|https:.*svalo-app.json|https:.*[/]web[/].*)$/.test(w));
    await settings();
    const on = top.getByRole('switch', { name: x.words('update.looks') });
    assert.equal(await on.getAttribute('aria-checked'), 'true');
    await saw('update.looks_at', { server: 'my.svalo.app, gym.example.com' });
    await look('looks');
    await on.locator('..').click();
    await saw('update.looks_off');
    await look('looks-off');
    assert.equal((await told()).at(-1), 'quiet', 'Java looks by itself too, and has to know');
    await web({ base: '0.3.0', now: 1, next: 0, heard: 5, failed: 0 });
    await server({ id: 'app.svalo', versionName: '0.3.1', versionCode: 82, size: 7e6 });
    await x.reload();
    await wake(page);
    await page.waitForTimeout(800);
    assert.deepEqual(await asked(), [], 'nothing is asked');
    assert.ok((await told()).includes('quiet'), 'said again at every start');
    assert.equal(await card.count(), 0);
    await settings();
    await press('update.look');
    await card.waitFor();
    assert.match(await card.innerText(), /0\.3\.1/);
    await look('looked');
    await press('app.hide');
    // Closed it stays closed, asked again it is there again.
    await press('update.look');
    await card.waitFor();
    // Larger pages are told and wait for a tap of their own.
    await server({ id: 'app.svalo', versionName: '0.3.0', versionCode: 80, size: 7e6 });
    await page.evaluate(() => localStorage.setItem('test-own', '{}'));
    await page.evaluate(
      m => localStorage.setItem('test-list', JSON.stringify({ m, s: '' })),
      btoa(JSON.stringify({ ...list, sub: 4 })),
    ); // 3 was left above
    await press('update.look');
    await card.getByRole('button', { name: x.words('update.get') }).waitFor();
    await page.evaluate(() => localStorage.removeItem('test-list'));
    await press('update.look');
    await page.locator('.toast').waitFor();
    assert.equal(await page.locator('.toast').innerText(), x.words('update.none'));
    assert.equal(await card.count(), 0);
    await page.locator('.toast').waitFor({ state: 'detached', timeout: 15000 });
    await page.evaluate(() => localStorage.removeItem('test-server'));
    await press('update.look');
    await page.getByText(x.words('update.silent')).waitFor();
    await on.locator('..').click();
    await page.waitForTimeout(200);
    assert.equal((await told()).at(-1), 'looks');
    assert.deepEqual(x.errors, []);
    console.log(`ok  Android ${locale}`);
  } finally {
    await x.browser.close();
    stop();
  }
}
const results = await Promise.allSettled([
  website(8191, 'en-GB'),
  website(8192, 'cs-CZ'),
  android(8193, 'cs-CZ', true),
  android(8194, 'en-GB', false),
]);
for (const r of results) if (r.status === 'rejected') console.error(r.reason);
if (results.some(r => r.status === 'rejected')) process.exit(1);
