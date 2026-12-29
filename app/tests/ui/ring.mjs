// The end of a rest, when the app was started again in the middle of it: rings once, also when nobody has touched the screen since.
// Run after npm run build and npm run build:shell: node tests/ui/ring.mjs. The sound of the phone itself is in android/app/src/main, Bell.java.
import assert from 'node:assert/strict';
import { serve } from './lib.mjs';
import { rec } from './share.mjs';
import { open } from './use.mjs';

const REST = 8;
/** Counts the tones that a page really starts, and says with which state of the sound. */
const init = () => {
  window.tones = [];
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...a) {
    window.tones.push(this.context.state);
    return start.apply(this, a);
  };
};
/** The bridge as Capacitor's native side sets it up, with a phone that says yes to everything. */
const bridge = () => {
  const names = { RestAlarm: ['set', 'clear', 'awake'], App: ['getInfo'], Phone: ['android'] };
  window.androidBridge = {};
  window.Capacitor = {
    PluginHeaders: Object.entries(names).map(([name, all]) => ({
      name,
      methods: [...all.map(m => ({ name: m, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }],
    })),
    nativePromise: async (_, m, o) => {
      if (m === 'set') setTimeout(() => (window.over = true), o.ms);
      return m === 'getInfo' ? { build: '1' } : m === 'android' ? { version: '17' } : {};
    },
    nativeCallback: () => Promise.resolve('1'),
  };
};
const storage = Object.fromEntries([rec('settings', 'me', { bodyKg: 77, restSeconds: REST, ask: 'never' })]);

/** away: on another app when the rest ends. Ticks a set, starts the app again and waits for the end of the rest. Returns the tones since the restart. */
async function restart(dist, port, args, touch, away) {
  const stop = await serve({ DIST: dist }, port);
  const x = await open(`ring-${dist}`, { port, args, storage, init: dist === 'dist-shell' ? `(${init})();(${bridge})()` : init });
  const { page } = x;
  try {
    await x.begin(1);
    const tick = () => x.top.locator('.dock .btn.main').first().click();
    await tick(); // asks for the weight first, it is a new exercise
    for (const n of ['6', '0']) await x.sheet.getByRole('button', { name: n, exact: true }).click();
    await x.sheet.locator('.btn.main').first().click();
    if (!(await page.locator('.sets .tick:not(.open)').count())) await tick();
    await page.locator('.sets .tick:not(.open)').first().waitFor();
    await page.waitForTimeout(300);
    await x.reload();
    if (touch) await page.touchscreen.tap(190, 60);
    if (away) {
      // Another app is open when the rest ends, so the phone rings. Back a second later the page keeps quiet.
      const hide = on =>
        page.evaluate(v => {
          Object.defineProperty(document, 'hidden', { value: v, configurable: true });
          document.dispatchEvent(new Event('visibilitychange'));
        }, on);
      await hide(true);
      await page.waitForFunction(() => window.over, null, { timeout: 30_000 });
      await page.waitForTimeout(600);
      await hide(false);
    }
    await page.waitForTimeout(REST * 1000 + 1500);
    const tones = await page.evaluate(() => window.tones);
    // Late taps must not bring a sound that was missed.
    if (!touch) {
      await page.touchscreen.tap(190, 60);
      await page.waitForTimeout(REST * 500);
      assert.equal(await page.evaluate(() => window.tones.length), tones.length, 'rang late');
    }
    assert.deepEqual(x.errors, []);
    return tones;
  } finally {
    await x.browser.close();
    stop();
  }
}
// Capacitor lets the page of the Android app make a sound without a tap (Bridge.java, setMediaPlaybackRequiresUserGesture).
const free = ['--autoplay-policy=no-user-gesture-required'];
const once = ['running', 'running']; // one ring is two tones
assert.deepEqual(await restart('dist-shell', 8142, free, false), once, 'the Android app, nobody touches it');
assert.deepEqual(await restart('dist-shell', 8142, free, true), once, 'the Android app, touched');
assert.deepEqual(
  await restart('dist-shell', 8142, free, true, true),
  [],
  'the phone has rung, the page came back a moment later',
);
assert.deepEqual(await restart('dist', 8143, [], true), once, 'the website, touched once');
// Whether a page may make a sound right after it was loaded again is the browser's choice. Never twice, and never late.
const quiet = await restart('dist', 8143, [], false);
assert.ok(!quiet.length || quiet.join() === once.join(), `the website, not touched: ${quiet}`);
console.log('ok');
