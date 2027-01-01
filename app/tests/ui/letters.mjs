// Large letters of the phone, small screens and a phone on its side: nothing is cut off and nothing touches.
import assert from 'node:assert/strict';
import { cutOff } from './lib.mjs';

/** Goes to the screens with the least room, with made-up workouts on. */
const walk = async x => {
  const { page, top, tab, press } = x;
  const whole = async what => {
    await x.look(what);
    assert.deepEqual(await page.evaluate(cutOff), [], what);
  };
  await tab('gym');
  await whole('gyms');
  await press('gyms.add');
  await x.sheet.locator('input').first().fill('Garage');
  await whole('gym-name');
  await press('gym.add');
  await whole('gym');
  await x.unfold();
  await top.locator('main').evaluate(e => e.scrollTo(0, 0));
  await whole('equipment');
  await tab('home');
  await press('sample.show');
  await tab('home');
  await whole('home');
  // The card grows with its words. What it hides at its lower edge would not count as cut off by less than a letter.
  assert.ok(await top.locator('.body-card').evaluate(e => e.scrollHeight <= e.clientHeight), 'all of Last 7 days is there');
  await press('muscles', {}, false);
  await whole('by-muscle');
  await tab('body');
  await page.waitForTimeout(400);
  await whole('body');
  // An earlier month has an arrow on each side of its name.
  await press('history.earlier');
  await whole('body-earlier');
  await press('history.later');
  // A year of training has numbers like 53.9, and all bars still begin and end in one line.
  await top.locator('.bars').first().scrollIntoViewIfNeeded();
  await top.locator('.bars b').evaluateAll(all => {
    for (const b of all) {
      b.dataset.all = '53.9';
      if (b.textContent) b.textContent = '53.9';
    }
  });
  await x.look('body-numbers');
  const rows = await top.locator('.bars > :not(.scale)').evaluateAll(all =>
    all.map(row => {
      const words = e => {
        const r = document.createRange();
        r.selectNodeContents(e);
        return r.getBoundingClientRect();
      };
      const [name, track, n] = row.children;
      const t = track.getBoundingClientRect();
      return {
        name: words(name).right,
        from: t.left,
        to: t.right,
        n: words(n).left,
        end: words(n).right,
        edge: row.getBoundingClientRect().right,
      };
    }),
  );
  assert.ok(rows.length > 3);
  for (const r of rows) {
    assert.ok(r.name <= r.from && r.to <= r.n + 1 && r.end <= r.edge + 1, JSON.stringify(r));
    assert.ok(Math.abs(r.from - rows[0].from) < 1 && Math.abs(r.to - rows[0].to) < 1, 'all bars in one line');
  }
  await tab('you');
  await whole('you');
  await press('settings');
  for (const k of ['training', 'look', 'style']) {
    await press(`settings.${k}`, {}, false);
    await whole(k);
    await x.back();
  }
  await tab('library');
  await press('plans', {}, false);
  await top.locator('.chips button').nth(1).click();
  // Its last button lies over the list, so the list alone is looked at.
  await top.locator('.rows .stepper').first().scrollIntoViewIfNeeded();
  await x.look('plan');
  assert.deepEqual(
    (await page.evaluate(cutOff)).filter(l => !l.startsWith('touch')),
    [],
    'plan',
  );
  // A person may write a word of any length.
  await tab('gym');
  await press('gym.change');
  await press('gyms.add');
  await x.sheet.locator('input').first().fill('x'.repeat(60));
  await press('gym.add');
  await x.look('gym-with-a-long-name');
};
/** The sheet of variants has the picture, the list and the button on one screen. */
const variants = async ({ page, top, sheet, press, look, words }) => {
  await press('home.start_empty');
  await top.locator('input[type=search]').fill('pull-up');
  await top.locator('.finder .rows .pick').first().click();
  await top.locator('.dock .btn').click();
  await look('lift');
  await top.locator('.btn.variant').click();
  await sheet.locator('.variant-stage canvas').waitFor();
  const cut = async what => {
    await look(what);
    // The list scrolls under its edges.
    const list = await sheet.locator('.variant-list').innerText();
    const bad = (await page.evaluate(cutOff)).filter(l => !l.startsWith('touch') && !list.includes(l.replace(/^[^:]*: /, '')));
    assert.deepEqual(bad, [], what);
  };
  await cut('sheet');
  const room = () => sheet.locator('.variant-list').evaluate(e => e.clientHeight);
  assert.ok((await room()) > 100, 'room for the list');
  await sheet.locator('.variant-list button', { hasText: words('variant.band_why') }).click();
  await cut('bands');
  assert.ok((await room()) > 60, 'room for the list');
  await press('variant.new_band');
  await sheet.locator('.row-more input').fill('Modrá');
  await look('new-band');
};
export const LETTERS = {
  'variants with letters 1.5 times as large': [{ letters: 1.5 }, variants],
  'variants with letters 1.3 times as large, Czech, small phone': [
    { letters: 1.3, locale: 'cs-CZ', width: 320, height: 640 },
    variants,
  ],
  'letters 1.5 times as large': [{ letters: 1.5 }, walk],
  'letters 1.3 times as large, Czech, small phone': [{ letters: 1.3, locale: 'cs-CZ', width: 320, height: 640 }, walk],
  'letters 1.3 times as large, Slovak, small phone': [{ letters: 1.3, locale: 'sk-SK', width: 320, height: 640 }, walk],
  'variants with letters 1.3 times as large, Slovak, small phone': [
    { letters: 1.3, locale: 'sk-SK', width: 320, height: 640 },
    variants,
  ],
  'letters 1.5 times as large, Czech, small phone: the rest and the colours': [
    { letters: 1.5, locale: 'cs-CZ', width: 320, height: 640 },
    async ({ page, top, sheet, tab, press, begin, next, look }) => {
      await begin(2);
      await top.locator('button.value').first().click();
      for (const k of '40') await page.locator('.keys button', { hasText: k }).first().click();
      await sheet.locator('.btn.main').click();
      await next();
      await look('rest');
      const parts = await top.locator('.rest').evaluate(e => {
        const words = document.createRange();
        words.selectNodeContents(e.querySelector('b'));
        return [words, ...e.querySelectorAll('button')].map(q => q.getBoundingClientRect().toJSON());
      });
      for (const a of parts)
        for (const b of parts)
          if (a !== b)
            assert.ok(
              a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
              'nothing lies over the time',
            );
      await tab('you');
      await press('settings');
      await press('settings.look', {}, false);
      await look('colours');
      assert.deepEqual(
        (await page.evaluate(cutOff)).filter(l => l.startsWith('wider')),
        [],
      );
    },
  ],
  'phone on its side': [
    { width: 780, height: 360, locale: 'cs-CZ' },
    async ({ page, top, sheet, begin, next, look }) => {
      await begin(2);
      await top.locator('button.value').first().click();
      for (const k of '40') await page.locator('.keys button', { hasText: k }).first().click();
      await sheet.locator('.btn.main').click();
      await next();
      await page.waitForTimeout(300);
      await look('rest-on-its-side');
      const [room, value, plus] = await Promise.all(
        ['main.scroll', '.sets .on button.value', '.sets .on .pm'].map(s => top.locator(s).first().boundingBox()),
      );
      assert.ok(value.y >= room.y, 'the weight can be seen while the rest runs');
      assert.ok(plus.y + plus.height <= room.y + room.height, 'and so can plus and minus');
      assert.deepEqual(
        (await page.evaluate(cutOff)).filter(l => /[−+]15|\d:\d\d/.test(l)),
        [],
        'the rest has its place',
      );
      // Turned in the middle of the rest: the open set comes along.
      const seen = async what => {
        await page.waitForTimeout(300);
        const [r, p] = await Promise.all(['main.scroll', '.sets .on .pm'].map(s => top.locator(s).first().boundingBox()));
        assert.ok(p.y >= r.y && p.y + p.height <= r.y + r.height, what);
      };
      await page.setViewportSize({ width: 360, height: 780 });
      await page.waitForTimeout(200);
      await top.locator('main.scroll').evaluate(e => e.scrollTo(0, 0));
      await page.setViewportSize({ width: 780, height: 360 });
      await seen('turned on its side');
      await look('turned-during-a-rest');
      await page.setViewportSize({ width: 780, height: 320 });
      await page.setViewportSize({ width: 360, height: 640 });
      await seen('and back');
    },
  ],
  "the phone's clock is put back during a rest": [
    {
      init: () => {
        const now = Date.now;
        window.back = 0;
        Date.now = () => now() - window.back;
      },
    },
    async ({ page, top, sheet, begin, next, look }) => {
      await begin(1);
      await top.locator('button.value').first().click();
      for (const k of '40') await page.locator('.keys button', { hasText: k }).first().click();
      await sheet.locator('.btn.main').click();
      await next();
      const left = async () => {
        const [m, s] = (await top.getByRole('timer').innerText()).split(':').map(Number);
        return m * 60 + s;
      };
      const before = await left();
      await page.evaluate(() => {
        window.back = 36e5;
      });
      await page.waitForTimeout(700);
      const after = await left();
      assert.ok(after <= before && after > before - 5, `${before} s left, then ${after}`);
      await look('rest-goes-on');
    },
  ],
};
