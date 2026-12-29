// Logging from the lock screen, from the page's side: the pages of the Android app with a made-up phone behind them.
// Run after npm run build:shell: node tests/ui/lock.mjs. The phone's own side is tested in android/app/src/test.
import assert from 'node:assert/strict';
import { serve } from './lib.mjs';
import { open } from './use.mjs';

/** Keeps the plan and the taps like the real one, and outlives a reload as that one outlives the page. */
const init = () => {
  const load = () => JSON.parse(localStorage.getItem('test-phone') ?? '{"log":[],"plan":null,"allowed":false,"shown":0}');
  const save = o => localStorage.setItem('test-phone', JSON.stringify(o));
  let told = () => {};
  const LockLog = {
    show: ({ plan }) => {
      const o = load();
      const { heard } = JSON.parse(plan);
      if (o.log.some(e => e.s > heard)) return { late: true };
      save({ ...o, plan: JSON.parse(plan), shown: o.shown + 1 });
      return { late: false };
    },
    taps: () => ({ taps: JSON.stringify(load().log) }),
    taken: ({ upTo }) => {
      const o = load();
      save({ ...o, log: o.log.filter(e => e.s > upTo) });
    },
    clear: () => save({ ...load(), plan: null }),
    allowed: () => ({ on: load().allowed }),
    ask: () => {
      const o = load();
      save({ ...o, allowed: window.sayYes ?? true });
      return { on: window.sayYes ?? true };
    },
    settings: () => {},
  };
  const plugins = {
    LockLog,
    RestAlarm: {},
    App: { getInfo: () => ({ build: '1' }) },
    Phone: { android: () => ({ version: '17' }) },
  };
  // The bridge as Capacitor's native side sets it up.
  const methods = p => [
    ...['set', 'clear', 'awake', ...Object.keys(plugins[p])].map(name => ({ name, rtype: 'promise' })),
    { name: 'addListener', rtype: 'callback' },
  ];
  window.androidBridge = {};
  window.Capacitor = {
    PluginHeaders: Object.keys(plugins).map(name => ({ name, methods: methods(name) })),
    nativePromise: async (p, m, o) => plugins[p][m]?.(o) ?? {},
    nativeCallback: (p, _, o, f) => {
      if (p === 'LockLog' && o.eventName === 'tap') told = f;
      return Promise.resolve('1');
    },
  };
  window.phone = {
    load,
    /** A tap on the next set, or on the question of the one before. quietly: the page is asleep and hears nothing. */
    tap: (what, quietly, more = {}) => {
      const o = load();
      const { plan: p } = o;
      const k = what === 'left' || what === 'undo' ? p.at - 1 : p.at;
      const s = p.steps[k];
      const now = Date.now();
      const kg = s.at >= 0 ? { kg: p.lists[s.list][s.at][0] } : {};
      o.log.push({
        s: Math.max(now, (o.log.at(-1)?.s ?? 0) + 1),
        workout: p.workout,
        what,
        item: s.item,
        k: s.k,
        ex: s.ex,
        at: now,
        n: s.n,
        ...kg,
        ...more,
      });
      if (what === 'done') p.at++;
      if (what === 'undo') p.at--;
      save(o);
      if (!quietly) told();
    },
  };
};
const stop = await serve({ DIST: 'dist-shell' }, 8141);
const x = await open('lock', { init, port: 8141 });
const { page, press, back, look, saw } = x;
try {
  const phone = () => page.evaluate(() => window.phone.load());
  const tap = (...a) => page.evaluate(b => window.phone.tap(...b), a);
  const plan = async () => {
    await page.waitForTimeout(400);
    return (await phone()).plan;
  };
  const ticked = () => page.evaluate(() => document.querySelectorAll('.sets .tick:not(.open)').length);

  // Off, and nothing asked, until it is switched on.
  await x.begin(2);
  assert.equal(await plan(), null);
  assert.equal((await phone()).allowed, false);
  await back();
  await press('settings');
  await press('settings.training', {}, false);
  await page.evaluate(() => (window.sayYes = false));
  await press('lock.full');
  await saw('lock.blocked');
  await look('blocked');
  await page.evaluate(() => (window.sayYes = true));
  await press('lock.quiet');
  await saw('lock.seen_quiet');
  await look('quiet');
  await press('lock.full');
  await saw('lock.seen_full');
  await page.locator('.layer:not(.below) .more-text summary').first().click();
  await saw('lock.alone');
  await look('full');
  await x.tab('home');
  await page.locator('.running').click();
  // The first exercise may have no weight yet.
  let p = await plan();
  assert.ok(p, 'the phone was told nothing');
  assert.equal(p.at, 0);
  console.log('plan', p.steps.length, 'sets,', JSON.stringify(p).length, 'characters');

  // The page hears a tap at once.
  await tap('done', false, { kg: 60 });
  await page.waitForTimeout(500);
  assert.equal(await ticked(), 1);
  assert.equal((await phone()).log.length, 0, 'the phone was not told that it is saved');
  p = await plan();
  assert.deepEqual([p.at, p.steps[0].k], [1, 0]);
  await look('one-tap');

  // Three while the page is gone; then the app starts anew.
  await tap('undo', true);
  await tap('done', true, { s: Date.now() + 50 });
  await page.evaluate(() => {
    const o = window.phone.load();
    const s = o.plan.steps[1];
    o.log.push({
      s: Date.now() + 99,
      workout: o.plan.workout,
      what: 'done',
      item: s.item,
      k: s.k,
      ex: s.ex,
      at: Date.now(),
      n: 5,
      kg: 62.5,
    });
    localStorage.setItem('test-phone', JSON.stringify(o));
  });
  const before = (await phone()).log.length;
  await x.reload();
  await page.locator('.running').click();
  await page.waitForTimeout(500);
  console.log('waiting before the restart:', before, 'after:', (await phone()).log.length);
  assert.equal((await phone()).log.length, 0);
  await look('after-restart');
  // The same list once more, as if the phone had missed the answer.
  const n = await ticked();
  assert.equal(n, 2);
  await x.reload();
  await page.locator('.running').click();
  await page.waitForTimeout(300);
  assert.equal(await ticked(), n);

  // Finished: the notification goes.
  await press('finish.short');
  await x.sheet.locator('.btn.main').first().click();
  // The first picture of the body may hold the page up.
  await page.waitForFunction(() => window.phone.load().plan === null, null, { timeout: 15_000 });
  await look('finished');
  assert.deepEqual(x.errors, []);
  console.log('ok');
} finally {
  await x.browser.close();
  stop();
}
