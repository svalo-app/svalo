// The kettlebell with glasses in its places: what it does, when it stands still, and where it must not be.
import assert from 'node:assert/strict';
import { at, init, lastCopied, rec, records, visit } from './share.mjs';

const template = rec('template', 't1', {
  id: 't1',
  name: 'Three things',
  made: 1,
  items: ['back-squat', 'pull-up', 'bench-press'].map(ex => ({ ex, sets: 3 })),
});
const storage = Object.fromEntries([template]);
/** What is drawn right now, as one text. */
const drawn = bell => bell.evaluate(e => [...e.querySelectorAll('g, g path')].map(p => p.outerHTML).join());
/** Waits until two pictures in a row are the same. */
async function comesToRest(page, bell, most = 4000) {
  const start = Date.now();
  for (let last = ''; Date.now() - start < most; ) {
    const now = await drawn(bell);
    if (now === last) return Date.now() - start;
    last = now;
    await page.waitForTimeout(120);
  }
  throw new Error('it never comes to rest');
}
/** How many pictures the page draws in this time. */
const changes = (bell, ms = 500) =>
  bell.evaluate(
    (e, ms) =>
      new Promise(done => {
        let n = 0;
        const eye = new MutationObserver(() => n++);
        eye.observe(e, { subtree: true, attributes: true, childList: true });
        setTimeout(() => {
          eye.disconnect();
          done(n);
        }, ms);
      }),
    ms,
  );

/** It moves. A busy computer may need a while for the first picture. */
async function moves(bell) {
  let n = 0;
  for (let k = 0; k < 12 && n <= 5; k++) n += await changes(bell);
  return n > 5;
}

const steps = motion => async x => {
  const { page, top, sheet, look, press, tab, back, words, begin } = x;
  const bell = top.locator('.kettlebell');
  // Before a gym is chosen, and no longer afterwards.
  const choose = top.locator('.gym-line .link');
  await choose.click();
  await sheet.locator('.kettlebell').waitFor();
  assert.equal(await changes(sheet.locator('.kettlebell')), 0, 'this one never moves');
  await look('gyms');
  await press('gyms.add');
  await sheet.locator('input').first().fill('Garage');
  await press('gym.add');
  await tab('home');
  await choose.click();
  await sheet.waitFor();
  assert.equal(await sheet.locator('.kettlebell').count(), 0);
  await back();

  await tab('history');
  await bell.waitFor();
  assert.equal(await bell.getAttribute('aria-hidden'), 'true');
  await look('empty-month');

  // A word that finds nothing: nobody sees it while typing, and it is gone with the first result.
  await tab('library');
  await press('exercises');
  const field = top.getByRole('searchbox');
  await field.fill('');
  // Watched from inside the page: a busy computer types slowly and answers late, and the reading takes only a second.
  await page.evaluate(() => {
    const seen = { typed: 0, came: 0, drawn: 0 };
    window.seen = seen;
    addEventListener('input', () => Object.assign(seen, { typed: performance.now(), came: 0, drawn: 0 }), true);
    new MutationObserver(() => {
      if (!document.querySelector('.layer:not(.below) .follower .kettlebell')) return;
      seen.came ||= performance.now();
      seen.drawn++;
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  await field.pressSequentially('zzqx', { delay: 90 });
  const spot = await top.locator('.follower').boundingBox();
  await bell.waitFor();
  if (motion) {
    await page.waitForTimeout(1000);
    assert.ok((await comesToRest(page, bell)) < 3000);
    const { typed, came, drawn } = await page.evaluate(() => window.seen);
    assert.ok(came - typed > 400, `not while somebody types: ${came - typed} ms after the last letter`);
    assert.ok(drawn > 5, 'it reads');
    await page.waitForTimeout(200);
  }
  assert.equal(await changes(bell), 0, 'it rests, and costs nothing then');
  assert.deepEqual(await top.locator('.follower').boundingBox(), spot, 'nothing moved out of its way');
  await look('nothing-found');
  const before = await drawn(bell);
  await field.press('Backspace');
  await page.waitForTimeout(200);
  if (motion) assert.notEqual(await drawn(bell), before, 'it looks up again');
  await field.fill('squat');
  await top.locator('.rows .row-main').first().waitFor();
  assert.equal(await bell.count(), 0);
  // No favourites is no search.
  await field.fill('');
  await top.locator('.chips button').first().click();
  assert.equal(await bell.count(), 0);
  await top.locator('.chips button').first().click();

  // The credits: another pair with every tap, on every screen, and saved.
  await tab('you');
  await press('help', {}, false);
  await press('credits', {}, false);
  const glasses = top.getByRole('button', { name: words('credits.glasses') });
  if (motion) await page.waitForTimeout(1300);
  await look('credits');
  const box = await glasses.boundingBox();
  assert.ok(box.width >= 44 && box.height >= 44);
  const pairs = [await drawn(bell)];
  for (const pair of ['big', 'eight', 'own']) {
    await glasses.click();
    await page.waitForTimeout(400);
    pairs.push(await drawn(bell));
    const saved = (await records(page)).find(r => r.kind === 'device');
    assert.equal(saved.body.glasses, pair);
    if (pair !== 'own') await look(`credits-${pair}`);
  }
  assert.equal(new Set(pairs).size, 3);
  assert.equal(pairs[3], pairs[0]);
  await glasses.click();
  await page.waitForTimeout(300);
  await tab('history');
  await look('empty-month-big-glasses');

  // What is new: its reading glasses, whatever else it wears.
  await tab('you');
  await press('help', {}, false);
  await press('changes', {}, false);
  await bell.waitFor();
  if (motion) assert.ok(await moves(bell), 'it reads');
  await page.waitForTimeout(motion ? 1200 : 0);
  assert.equal(await changes(bell), 0);
  await look('news');

  // A friend's template.
  await tab('library');
  await press('templates');
  // The first drawing of the body takes an old browser ten seconds without a graphics chip.
  await top.getByText('Three things').click({ timeout: 30_000 });
  await press('send');
  await press('invite.copy_link');
  await visit(page, at(page, await lastCopied(page)));
  await bell.waitFor();
  await look('from-a-friend');
  await press('received.again');

  // Never while a workout runs.
  await tab('home');
  await begin(1);
  await tab('history');
  assert.equal(await page.locator('.kettlebell').count(), 0);
  await look('empty-month-in-a-workout');
};
export const FACES = {
  'the kettlebell in its places, with its movements': [{ init, storage, motion: true }, steps(true)],
  'the kettlebell stands still, Czech, dark, small phone': [
    { init, storage, locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    steps(false),
  ],
};
