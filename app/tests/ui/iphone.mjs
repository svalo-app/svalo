// Svalo on an iPhone: how it gets to the Home Screen, for whom, and what somebody finds there who began in Safari. The browser only calls itself an iPhone.
import assert from 'node:assert/strict';
import { init, lastCopied, rec, records, visit } from './share.mjs';

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const chrome = `${IOS} CriOS/149.0.0.0 Mobile/15E148 Safari/604.1`;
const edge = `${IOS} Version/18.0 EdgiOS/149.0.0.0 Mobile/15E148 Safari/604.1`;
const safari = v => `${IOS} Version/${v} Mobile/15E148 Safari/604.1`;
const start = Date.now() - 2 * 864e5;
const workout = {
  id: 'w1',
  name: 'Legs',
  start,
  end: start + 36e5,
  gym: '',
  bodyKg: 80,
  items: [{ id: 'i1', ex: 'back-squat', sets: [{ kg: 60, n: 5, done: 1, rir: 2 }] }],
};
const logged = Object.fromEntries([rec('workout', 'w1', workout)]);
/** As if it was opened from the Home Screen. What is handed to the share sheet is kept, and a download is counted. */
const onHomeScreen = () => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = q => (/display-mode: standalone/.test(q) ? { ...real('all'), matches: true } : real(q));
  window.shared = [];
  window.downloads = 0;
  Object.defineProperty(navigator, 'canShare', { value: () => true });
  Object.defineProperty(navigator, 'share', {
    value: async o => {
      if (window.refuse) throw new DOMException('no', window.refuse);
      window.shared.push(o.files[0].name);
    },
  });
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download) window.downloads++;
    else click.call(this);
  };
};
const steps = where => [
  { userAgent: where.agent ?? safari(where.version), ...where.phone },
  async ({ top, look, press, saw, back, tab, words }) => {
    await saw('app.iphone_why');
    await look('home');
    await press('app.iphone', {}, false);
    await saw(where.says);
    await saw(where.add ?? 'app.ios_add');
    await saw('app.ios_log_there');
    assert.equal(await top.getByText(words('app.ios_take')).count(), 0, 'nothing logged, nothing to take along');
    await look('steps');
    await top.getByText(words('app.ios_no_intervals')).scrollIntoViewIfNeeded();
    await look('steps-end');
    await back();
    await press('app.hide');
    assert.equal(await top.getByText(words('app.iphone_why')).count(), 0);
    // Closed on the first screen, it stays where the app's news and help are.
    await tab('you');
    await press('help', {}, false);
    await press('app.iphone');
    await saw(where.says);
  },
];

export const IPHONE = {
  'iPhone, Safari 27: the steps, English, light': steps({ version: '27.2', says: 'app.ios_share_menu', add: 'app.ios_add_more' }),
  'iPhone, Safari 26: the steps, Czech, dark, small phone': steps({
    version: '26.1',
    says: 'app.ios_share_dots',
    add: 'app.ios_add_more',
    phone: { locale: 'cs-CZ', dark: true, width: 340, height: 640 },
  }),
  'iPhone, Safari 18: the steps, Slovak, small phone': steps({
    version: '18.5',
    says: 'app.ios_share_bar',
    phone: { locale: 'sk-SK', width: 340, height: 640 },
  }),
  'iPhone, Chrome: Share is in the address bar': steps({ agent: chrome, says: 'app.ios_share_beside' }),
  'iPhone, Edge: Share is somewhere in its menu': steps({ agent: edge, says: 'app.ios_share_other' }),
  'iPhone: from svalo.app straight to the steps, with workouts to take along': [
    { userAgent: safari('27.2'), storage: logged },
    async ({ page, top, look, press, saw, back }) => {
      await visit(page, `${new URL(page.url()).origin}/#iphone`);
      await saw('app.ios_take');
      assert.equal(new URL(page.url()).hash, '', 'not in the address that is added to the Home Screen');
      await top.locator('section').first().scrollIntoViewIfNeeded();
      await look('take-along');
      const file = page.waitForEvent('download');
      await press('data.save');
      assert.match((await file).suggestedFilename(), /^svalo-\d{4}-\d\d-\d\d\.json$/);
      await back();
      await saw('app.iphone_why');
    },
  ],
  'iPhone: in a chat app the way to Safari, elsewhere no steps': [
    { init, userAgent: `${IOS} Mobile/22H20 Instagram 408.0.0 (iPhone15,2; iOS 18_7; cs_CZ)` },
    async ({ page, look, press, saw }) => {
      const { origin } = new URL(page.url());
      await visit(page, `${origin}/#iphone`);
      await saw('app.ios_in_safari');
      await look('chat-app');
      await press('invite.copy_link');
      assert.equal(await lastCopied(page), `${origin}/#iphone`);
    },
  ],
  'no iPhone: the address of the steps is only the start page': [
    {},
    async ({ page, saw, top, words }) => {
      await visit(page, `${new URL(page.url()).origin}/#iphone`);
      await saw('home.start_empty');
      assert.equal(await top.getByText(words('app.iphone')).count(), 0);
      assert.equal(new URL(page.url()).hash, '');
    },
  ],
  'iPhone, from the Home Screen: no steps, a way for what is in Safari, files by the share sheet': [
    { userAgent: `${IOS} Mobile/15E148`, init: onHomeScreen },
    async ({ page, top, look, press, saw, back, words }) => {
      await look('home');
      assert.equal(await top.getByText(words('app.iphone')).count(), 0);
      await press('app.from_safari', {}, false);
      await saw('app.from_safari_file');
      await look('from-safari');
      await press('data');
      const file = JSON.stringify({ app: 'svalo', v: 1, at: 1, records: [{ kind: 'workout', id: 'w1', v: 1, body: workout }] });
      await top
        .locator('input[type=file]')
        .setInputFiles({ name: 'svalo.json', mimeType: 'application/json', buffer: Buffer.from(file) });
      await saw('data.loaded', { n: 1 });
      await page.waitForTimeout(100);
      assert.ok((await records(page)).some(r => r.kind === 'workout' && r.id === 'w1'));
      await press('data.save');
      assert.match(await page.evaluate(() => window.shared.join()), /^svalo-.*\.json$/);
      assert.equal(await page.evaluate(() => window.downloads), 0, 'a download there leads to a page without a way back');
      await back();
      await back();
      assert.equal(await top.getByText(words('app.from_safari')).count(), 0, 'with workouts here nobody is asked any more');
    },
  ],
  'iPad, from the Home Screen: files by the share sheet, and a refused one is said': [
    {
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
      width: 820,
      height: 1180,
      storage: logged,
      init: `(${onHomeScreen})();Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });`,
    },
    async ({ page, top, look, press, saw, back, tab }) => {
      await tab('you');
      await top.getByRole('button', { name: 'Settings' }).first().click();
      await press('data', {}, false);
      await press('data.save');
      await page.waitForTimeout(100);
      assert.match(await page.evaluate(() => window.shared.join()), /^svalo-.*\.json$/);
      assert.equal(await page.evaluate(() => window.downloads), 0, 'a download there leads to a page without a way back');
      await look('saved');
      await back();
      await tab('history');
      await top.locator('.rows .row-main').first().click();
      await top.getByRole('button', { name: 'Share', exact: true }).click();
      await press('share.picture', {}, false);
      const share = top.getByRole('button', { name: 'Share', exact: true });
      const quiet = () => top.locator('p[role=status]').innerText();
      await page.waitForTimeout(1500);
      for (const [refusal, says] of [
        ['AbortError', ''],
        ['NotAllowedError', 'That did not work. Nothing was saved.'],
      ]) {
        await page.evaluate(name => {
          window.refuse = name;
        }, refusal);
        await share.click();
        await page.waitForTimeout(200);
        assert.equal(await quiet(), says, refusal);
      }
      await saw('picture.failed');
      await look('refused');
    },
  ],
};
