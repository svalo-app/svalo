// intervals.icu from connecting to taking back, on the pages of the Android app with a made-up phone and a made-up intervals.icu.
// Run after SVALO_INTERVALS=4242 node tools/build.mjs shell: node tests/ui/intervals.mjs. Needs the ports 8195 and 8196.

import assert from 'node:assert/strict';
import { stored } from '../stored.mjs';
import { hall } from './hall.mjs';
import { serve } from './lib.mjs';
import { open } from './use.mjs';

const HOUR = 36e5;
/** Someone who trained two hours ago and three days ago. */
const been = () => {
  const w = (id, name, hours) => ({
    id,
    name,
    start: Date.now() - hours * HOUR,
    end: Date.now() - (hours - 1) * HOUR,
    gym: 'hall',
    items: [
      { id: 'i1', ex: 'back-squat', sets: [90, 90, 90].map(kg => ({ kg, n: 7, bar: 20, rir: 2, done: 1 })) },
      { id: 'i2', ex: 'dumbbell-bench-press', sets: [22, 22].map(kg => ({ kg, n: 10, done: 1 })) },
    ],
  });
  return {
    ...stored({
      v: 1,
      settings: { newsSeen: 'x' },
      sampleFrom: null,
      mine: [w('w1', 'Legs', 2), w('w0', 'Push', 74)],
      templates: [],
      favourites: [],
      notes: {},
      gyms: [hall()],
      gymId: 'hall',
      draft: null,
      live: null,
    }),
  };
};
/** The bridge as Capacitor's native side sets it up, and intervals.icu behind it. What it holds outlives a reload. */
const bridge = () => {
  const load = () => JSON.parse(localStorage.getItem('test-icu') ?? '{"list":[],"tokens":[],"log":[]}');
  const save = o => localStorage.setItem('test-icu', JSON.stringify(o));
  window.icu = { load, save };
  const request = ({ url, method, data, headers }) => {
    if (!url.startsWith('https://intervals.icu/')) throw new Error('no connection');
    const { pathname } = new URL(url);
    const o = load();
    o.log.push(`${method} ${pathname}`);
    save(o);
    const say = (status, d = null) => ({ status, data: d, headers: {}, url });
    if (o.down) throw new Error('no connection');
    if (pathname === '/api/oauth/token') {
      o.tokens.push('token-1234567');
      save(o);
      return say(200, {
        token_type: 'Bearer',
        access_token: 'token-1234567',
        scope: 'ACTIVITY:WRITE',
        athlete: { id: 'i1', name: 'Eva Example' },
      });
    }
    if (!o.tokens.includes(headers.authorization?.slice(7))) return say(401);
    if (pathname.endsWith('/disconnect-app')) {
      save({ ...o, tokens: [] });
      return say(200);
    }
    if (pathname.endsWith('/bulk')) {
      const made = data.map(a => ({ ...a, id: 'm1', source: 'OAUTH_CLIENT' }));
      save({ ...o, list: [...o.list, ...made] });
      return say(200, made);
    }
    if (pathname.endsWith('/activities')) return say(200, o.list);
    const a = o.list.find(b => pathname.endsWith(`/${b.id}`));
    if (!a) return say(404);
    if (method === 'PUT') a.strength = { ...data.strength, oauth_client_id: 4242 };
    save(o);
    return say(200, a);
  };
  const plugins = {
    App: { getInfo: () => ({ build: '80' }) },
    Phone: { android: () => ({ version: '17' }) },
    CapacitorHttp: { request, get: request },
  };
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
    nativeCallback: (p, _, o, f) => {
      if (p === 'App' && o.eventName === 'appUrlOpen') window.comeBack = url => f({ url });
      return Promise.resolve('1');
    },
  };
  // The official server is never asked by a test: as if there were no connection to it.
  const { fetch } = window;
  const eva = { token: 'T', me: { id: 'eva', name: 'Eva', owner: false, passkeys: [], devices: [] } };
  window.fetch = async (u, o) => {
    // Only the code from the website is taken.
    if (String(u) === 'https://my.svalo.app/api/pair/finish') return Response.json(eva);
    if (String(u).startsWith('https:')) throw new TypeError('no connection');
    return fetch(u, o);
  };
  window.opened = [];
  window.open = url => void window.opened.push(url);
};
const watch = (id, hours, more = {}) => ({
  id,
  name: 'Strength',
  type: 'WeightTraining',
  start_date: new Date(Date.now() - hours * HOUR + 6e4).toISOString(),
  elapsed_time: 3500,
  source: 'GARMIN_CONNECT',
  device_name: 'Garmin Forerunner 255',
  ...more,
});

async function walk(port, name, o) {
  const stop = await serve({ DIST: 'dist-trial' }, port);
  const x = await open(name, { port, init: bridge, storage: been(), ...o });
  const { page, top, look, press, saw, back, words, tab } = x;
  const icu = () => page.evaluate(() => window.icu.load());
  const holds = list => page.evaluate(l => window.icu.save({ ...window.icu.load(), list: l }), list);
  const card = top.locator('.question').filter({ hasText: 'intervals.icu' });
  /** A text up to the time in it. */
  const timed = key =>
    top
      .getByText(words(key, { time: '|' }).split('|')[0])
      .first()
      .waitFor();
  /** You, intervals.icu under Connected apps. */
  const enter = async () => {
    await tab('you');
    const line = top.getByRole('button', { name: /^intervals\.icu/ });
    await line.scrollIntoViewIfNeeded();
    await look('apps');
    await line.click();
  };
  try {
    await page.waitForTimeout(400);
    assert.equal(await card.count(), 0, 'nobody is asked before it is switched on');
    // It comes with an account on the official server.
    const become = async (id, data) => {
      await page.evaluate(
        ([k, r]) => localStorage.setItem(k, r),
        [`svalo:account/${id}`, JSON.stringify({ kind: 'account', id, v: 1, body: data })],
      );
      await x.reload();
      await page.waitForTimeout(400);
    };
    await tab('you');
    await top.locator('button.line', { hasText: 'intervals.icu' }).click();
    await saw('intervals.first');
    await look('no-account');
    await press('intervals.sign_in');
    await look('sign-in');
    // This phone was at another server before: said so, and one tap away from the official one.
    await become('server', { at: 'https://own.example.com' });
    await enter();
    await page.getByText('own.example.com').waitFor();
    assert.equal(await top.getByRole('button', { name: words('intervals.connect'), exact: true }).count(), 0);
    await look('elsewhere');
    await press('intervals.sign_in');
    await top.getByRole('button', { name: 'my.svalo.app', exact: true }).click();
    // The code instead of the browser, and back here with it.
    await press('account.code_instead');
    await press('account.code_get');
    assert.deepEqual(await page.evaluate(() => window.opened.splice(0)), ['https://my.svalo.app/#code']);
    await page.locator('input.code').fill('ABCD-EFGH');
    await press('account.use_code');
    await saw('intervals.connect');
    await look('off');
    await press('intervals.info');
    await look('info');
    await back();
    await press('intervals.connect');
    await page.waitForFunction(() => window.opened.length === 1);
    const state = await page.evaluate(() => new URL(window.opened[0]).searchParams.get('state'));
    const host = await page.evaluate(() => new URL(new URL(window.opened[0]).searchParams.get('redirect_uri')).origin);
    await holds([watch('a', 2)]);
    // Android closed the app meanwhile; the address opens it again.
    await x.reload();
    await page.waitForFunction(() => window.comeBack);
    await page.evaluate(u => window.comeBack(u), `${host}/intervals?code=c1&state=${state}`);
    await saw('intervals.connected');
    await page.getByText('Eva Example').waitFor();
    // The last workout is offered at once, also one from before.
    await saw('intervals.add', { n: 5 });
    await saw('intervals.others');
    await look('connected');
    assert.ok(!(await icu()).log.some(q => !/^(GET|POST \/api\/oauth)/.test(q)), 'looking only reads');

    // The watch has not brought it yet: Home is quiet, the workout itself says so.
    await holds([]);
    await x.reload();
    await page.waitForTimeout(400);
    await enter();
    await saw('intervals.nothing_fits');
    await look('nothing-fits');
    await page.getByRole('button', { name: /Legs/ }).last().click();
    await timed('intervals.none');
    await look('not-there-yet');

    // It is there now, and Home asks.
    await holds([watch('a', 2)]);
    await press('intervals.look');
    await saw('intervals.add', { n: 5 });
    await look('found');
    await tab('home');
    await card.waitFor();
    await card.scrollIntoViewIfNeeded();
    await look('home');
    assert.ok(!(await icu()).log.some(q => q.startsWith('PUT')), 'nothing was sent without a tap');
    await card.locator('.btn.two').click();
    await saw('intervals.sent', { n: 5 });
    await look('sent');
    assert.equal(await card.count(), 0);
    const [sent] = (await icu()).list;
    assert.deepEqual(
      sent.strength.exercises.map(e => [e.sets.length, e.implements ?? 1]),
      [
        [3, 1],
        [2, 2],
      ],
    );

    // Corrected here afterwards, sent again, taken back.
    await tab('history');
    await top.locator('.rows .row-main', { hasText: 'Legs' }).first().click();
    await saw('intervals.there', { n: 5 });
    await look('past-sent');
    await press('intervals.take_back');
    await page.waitForFunction(() => window.icu.load().list[0].strength.exercises.length === 0);
    await page.getByRole('button', { name: words('intervals.add_short') }).waitFor();
    await look('taken-back');

    // Sets of another program: one more tap.
    await holds([watch('a', 2, { strength: { source: 'HEVY', exercises: [{ id: 'x', sets: [{ reps: 1 }, { reps: 2 }] }] } })]);
    await press('intervals.add_short');
    const pick = card.locator('.btn.two');
    // What was found before may still say that it is empty; the tap looks again and stops.
    await pick.click();
    await saw('intervals.really', { n: 2 });
    assert.equal((await icu()).list[0].strength.source, 'HEVY');
    await look('replace');
    await pick.click();
    await saw('intervals.sent', { n: 5 });

    // Three days ago without a watch: a new activity.
    await back();
    await top
      .locator('.rows .row-main', { hasText: 'Push' })
      .first()
      .click()
      .catch(async () => {
        await press('history.earlier');
        await top.locator('.rows .row-main', { hasText: 'Push' }).first().click();
      });
    await press('intervals.add_short');
    await timed('intervals.none_late');
    await look('no-watch');
    await press('intervals.new');
    await saw('intervals.there', { n: 5 });
    await look('made');

    // Svalo was removed over there: the workout says so, with the button, and is still on the screen afterwards.
    await page.evaluate(() => window.icu.save({ ...window.icu.load(), tokens: [] }));
    await press('intervals.take_back');
    const connectAgain = card.getByRole('button', { name: words('intervals.connect'), exact: true });
    await connectAgain.waitFor();
    await look('ended');
    await enter();
    assert.equal(await top.getByRole('button', { name: words('intervals.disconnect'), exact: true }).count(), 0);
    await look('ended-screen');
    await tab('history');
    await top.locator('.rows .row-main', { hasText: 'Legs' }).first().click();
    await page.evaluate(() => window.opened.splice(0));
    await connectAgain.click();
    await page.waitForFunction(() => window.opened.length === 1);
    const once = await page.evaluate(() => new URL(window.opened[0]).searchParams.get('state'));
    await page.evaluate(u => window.comeBack(u), `${host}/intervals?code=c2&state=${once}`);
    await saw('intervals.there', { n: 5 });
    await tab('home');
    await enter();
    await press('intervals.disconnect');
    await saw('intervals.disconnected');
    await look('disconnected');
    await page.waitForFunction(() => window.icu.load().tokens.length === 0);
    assert.deepEqual(x.errors, []);
    console.log(`ok  ${name}`);
  } finally {
    await x.browser.close();
    stop();
  }
}
const results = await Promise.allSettled([
  walk(8195, 'intervals-en-light', { locale: 'en-GB' }),
  walk(8196, 'intervals-cs-dark', { locale: 'cs-CZ', dark: true, width: 340, height: 640 }),
]);
for (const r of results) if (r.status === 'rejected') console.error(r.reason);
if (results.some(r => r.status === 'rejected')) process.exit(1);
