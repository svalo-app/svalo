// A tab that is closed, loaded again or dies lets go of the lock on its journal, so the next start reads what the tab had not saved.
// Run after npm run build: node tests/ui/locks.mjs. Syncing waits for no lock at all, only the journals look at them (src/data/keeper.ts).
import assert from 'node:assert/strict';
import { serve } from './lib.mjs';
import { open } from './use.mjs';

const stop = await serve({}, 8145);
/** The first thing a page sees when it starts: which locks others still hold. */
const init = () => {
  const query = navigator.locks.query.bind(navigator.locks);
  navigator.locks.query = async () => {
    const all = await query();
    if (window.found === undefined) window.found = all.held.length; // also for a browser from 2020
    return all;
  };
};
const x = await open('locks', { port: 8145, init });
const { page } = x;
const found = p => p.waitForFunction(() => window.found !== undefined).then(() => p.evaluate(() => window.found));
const context = page.context();
const url = page.url();
try {
  assert.equal(await found(page), 0);
  for (let k = 0; k < 5; k++) {
    await page.reload();
    assert.equal(await found(page), 0, 'loaded again');
  }
  const second = await context.newPage();
  await second.goto(url);
  assert.equal(await found(second), 1, 'a second tab sees that the first is open');
  await second.close();
  await page.reload();
  assert.equal(await found(page), 0, 'the second tab was closed');
  // The page's process ends without a word, as when the phone needs the memory.
  const cdp = await context.newCDPSession(page);
  const gone = page.waitForEvent('crash');
  void cdp.send('Page.crash').catch(() => {});
  await gone;
  const next = await context.newPage();
  await next.goto(url);
  assert.equal(await found(next), 0, 'the tab died');
  console.log('ok');
} finally {
  await x.browser.close();
  stop();
}
