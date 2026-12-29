// "This hurts today" as a person does it: tap the body, see the marks in the plan, take another exercise, undo, leave one out, and the same in a workout.
import assert from 'node:assert/strict';
import { rec, records } from './share.mjs';

const plan = rec('template', 'legs', {
  id: 'legs',
  name: 'Legs A',
  made: 1,
  items: [
    { ex: 'back-squat', sets: 3 },
    { ex: 'bench-press', sets: 3 },
    { ex: 'leg-extension', sets: 3 },
  ],
});
const storage = Object.fromEntries([plan, rec('settings', 'me', { gymId: '' })]);
const signed = {
  ...storage,
  ...Object.fromEntries([
    rec('account', 'me', {
      me: { id: 'me', name: 'Eva', passkeys: [], devices: [] },
      cursor: null,
      notices: 0,
      proposals: 0,
    }),
  ]),
};
const kept = page => page.evaluate(() => localStorage.getItem('svalo-hurts'));

const steps = async x => {
  const { page, top, sheet, look, press, words, saw } = x;
  const joint = id => top.locator('.spots button').and(page.getByLabel(words(`joint.${id}`), { exact: true }));
  const marks = () => top.locator('.hurts-mark').count();
  await x.openPlan();
  await top.locator('.hurts-ask').waitFor();
  assert.equal(await marks(), 0);
  await look('plan');
  await press('hurts.ask');
  await top.locator('.spots:not([hidden]) button').first().waitFor();
  await page.waitForTimeout(500);
  await look('body');
  // The buttons stand on the body, inside the picture, and a finger on the middle of each one means that one.
  const stage = await top.locator('.stage').boundingBox();
  const boxes = await top.locator('.spots button').evaluateAll(all =>
    all.map(b => {
      const r = b.getBoundingClientRect();
      return { cx: r.x + r.width / 2, cy: r.y + r.height / 2, id: b.dataset.id };
    }),
  );
  assert.equal(boxes.length, 13);
  for (const b of boxes) {
    assert.ok(b.cx > stage.x && b.cx < stage.x + stage.width && b.cy > stage.y && b.cy < stage.y + stage.height, b.id);
    await page.mouse.click(b.cx, b.cy);
    assert.deepEqual(JSON.parse(await kept(page))?.parts, [b.id]);
    await page.mouse.click(b.cx, b.cy);
    assert.equal(await kept(page), null);
  }
  // With a keyboard too.
  await joint('hip').first().focus();
  await page.keyboard.press('Enter');
  assert.deepEqual(JSON.parse(await kept(page)).parts, ['hip']);
  await page.keyboard.press('Enter');
  await joint('knee').first().click({ force: true });
  assert.equal(await joint('knee').first().getAttribute('aria-pressed'), 'true');
  await look('knee');
  // A muscle on the picture: the chest, between the two shoulders.
  const [a, b] = boxes;
  await page.mouse.click((a.cx + b.cx) / 2 + 6, a.cy + 24);
  await page.waitForTimeout(400);
  assert.equal(JSON.parse(await kept(page)).parts.length, 2, 'a tap on a muscle counts');
  await look('knee-and-muscle');
  await top.locator('.chips').first().locator('button[aria-pressed=true]').last().click();
  assert.deepEqual(JSON.parse(await kept(page)).parts, ['knee']);
  await top.locator('.dock .btn.main').click();
  await page.waitForTimeout(200);
  await look('marked');
  assert.equal(await marks(), 2);
  assert.match(await top.locator('.hurts-fact').first().innerText(), /1[23]\d\s?°/);
  // Nothing in the saved records says so.
  assert.ok(!JSON.stringify(await records(page)).includes('knee'));

  // A report sent now has no picture, and nothing in it says what hurts.
  await top.locator('.bar .tell').click();
  await page.waitForTimeout(600);
  await look('report');
  for (const d of await sheet.locator('details').all()) await d.evaluate(e => e.setAttribute('open', ''));
  assert.equal(await sheet.locator('img.seen').count(), 0);
  assert.doesNotMatch(await sheet.innerText(), /hurt|knee|koleno|bol[íe]/i);
  await x.back();
  await page.waitForTimeout(150);

  // Another one, and back.
  await top.locator('.hurts-mark .link').first().click();
  await look('others');
  const offered = await sheet.locator('.menu button b').allInnerTexts();
  assert.equal(offered.length, 3);
  await sheet.locator('.menu button').first().click();
  await page.waitForTimeout(200);
  assert.ok((await top.locator('.sortable, .rows').first().innerText()).includes(offered[0]));
  await look('another-one');
  await press('undo');
  assert.equal(await marks(), 2);
  await top.locator('.hurts-mark .link').last().click();
  await look('nothing-else-for-it');
  await press('hurts.skip');
  assert.equal(await marks(), 1);
  await press('undo');
  assert.equal(await marks(), 2);

  // A reload keeps it for today; another day does not.
  await x.reload();
  assert.deepEqual(JSON.parse(await kept(page)).parts, ['knee']);

  // In the workout: marked there too, and the way in is in its menu.
  await x.openPlan();
  await page.waitForTimeout(200);
  await top.locator('.dock .btn.main').click();
  await top.locator('button.value').first().waitFor();
  await look('workout');
  assert.equal(await marks(), 1);
  await top.locator('.hurts-mark .link').click();
  await sheet.locator('.menu button').first().click();
  await page.waitForTimeout(200);
  assert.equal(await top.locator('.lift h2').innerText(), offered[0]);
  await press('undo');
  assert.equal(await marks(), 1);
  await top.locator('.lift-head .icon-btn').last().click();
  await look('menu');
  await press('hurts.ask');
  await top.locator('.spots:not([hidden]) button').first().waitFor();
  await joint('knee').first().click({ force: true });
  await saw('hurts.nothing');
  await top.locator('.dock .btn.main').click();
  assert.equal(await marks(), 0);
  assert.equal(await kept(page), null);
};
/** Yesterday's answer is gone when the app is opened. */
const nextDay = async ({ page }) => {
  await page.waitForTimeout(300);
  assert.equal(await kept(page), null);
};
/** What a report would send: the whole of it, as the app keeps it for the server. */
const reported = async x => {
  await x.top.locator('.bar .tell').click();
  await x.page.waitForTimeout(600);
  for (const d of await x.sheet.locator('details').all()) await d.evaluate(e => e.setAttribute('open', ''));
  const said = await x.sheet.innerText();
  const pictures = await x.sheet.locator('img.seen').count();
  await x.back();
  await x.page.waitForTimeout(150);
  return { said, pictures };
};
/** A report from the screens themselves names the one below, and a page that still shows yesterday's marks after midnight is not drawn. */
const reports = async x => {
  const { page, top, press } = x;
  await page.clock.install({ time: new Date(2026, 11, 25, 23, 50) });
  await x.reload();
  await x.openPlan();
  await press('hurts.ask');
  await top.locator('.chips button').first().click();
  const there = await reported(x);
  assert.doesNotMatch(there.said, /private|hurt/i);
  assert.equal(there.pictures, 0);
  assert.doesNotMatch(there.said, /: plan\s+\d+ s: plan/, 'the gap where a private screen was');
  await top.locator('.dock .btn.main').click();
  assert.ok((await top.locator('.hurts-mark').count()) > 0);
  await page.clock.fastForward(20 * 60_000);
  assert.ok((await top.locator('.hurts-mark, .hurts-today').count()) > 0, 'nothing has drawn the page again');
  assert.equal((await reported(x)).pictures, 0);
};
/** A server with one coach, as docs/api.md has it. */
const signedIn = async x => {
  const coach = { id: 'c1', name: 'Petra', history: true, weight: false, hurts: false, since: 1 };
  const sent = [];
  await x.page.context().route('**/api/**', route => {
    const q = route.request();
    const path = new URL(q.url()).pathname.replace('/api', '');
    const body = q.method() === 'GET' ? null : q.postDataJSON();
    if (path === '/sync') {
      // Chromium 83 does not tell this tool what was sent.
      const changes = body?.changes ?? [];
      sent.push(...changes);
      const results = changes.map((_, k) => ({ ok: true, rev: sent.length + k }));
      return route.fulfill({
        json: { v: 1, results, records: [], gyms: [], cursor: '1', more: false, resend: false, notices: 0, proposals: 0 },
      });
    }
    if (path === '/coach') return route.fulfill({ json: { coaches: [coach], clients: [] } });
    if (path === '/coach/coaches/c1') return route.fulfill({ json: Object.assign(coach, body ?? { hurts: !coach.hurts }) });
    return route.fulfill({ status: 404, json: { error: { code: 'not_found', message: '' } } });
  });
  return { coach, sent };
};
/** A coach may see what hurt: a no is kept, a yes in the settings counts from the next workout on, and every way to see and end it. */
const forCoach = async x => {
  const { page, top, look, press } = x;
  const { coach, sent } = await signedIn(x);
  await page.evaluate(() =>
    localStorage.setItem('svalo-hurts', JSON.stringify({ day: new Date().toDateString(), parts: ['knee', 'lower_back'] })),
  );
  await x.reload();
  const train = async () => {
    await x.tab('home');
    await x.begin(1);
    await top.locator('button.value').first().click();
    for (const k of '50') await page.locator('.keys button', { hasText: k }).first().click();
    await x.sheet.locator('.btn.main').click();
    await x.next();
    await press('finish.short');
    await page.waitForTimeout(200);
    if (await x.sheet.count()) await press('finish.save', { n: 1 });
  };
  const question = top.locator('.hurts-told.question');
  const told = top.locator('.hurts-told .icon-btn');
  await train();
  await question.waitFor();
  await look('question');
  await press('hurts.show_no');
  assert.equal(await question.count(), 0);
  assert.equal(coach.hurts, false);
  await train();
  await page.waitForTimeout(600);
  assert.equal(await top.locator('.hurts-told').count(), 0, 'a no is not asked again');
  assert.ok(!JSON.stringify(sent).includes('knee'));

  await x.tab('you');
  await press('coach', {}, false);
  const see = top.locator('.switch', { hasText: x.words('coach.sees_hurts') });
  await see.click();
  await page.waitForTimeout(300);
  assert.ok(coach.hurts);
  await look('switch');
  assert.equal(await top.locator('.link.danger').count(), 0, 'the workouts after a no stay as they are');
  await train();
  await told.waitFor();
  await look('told');
  assert.equal((await reported(x)).pictures, 0);
  await x.tab('history');
  await top.locator('.rows .row-main').first().click();
  await told.waitFor();
  await look('past');
  // Nothing hurts any more, but the page says what did.
  await page.evaluate(() => localStorage.removeItem('svalo-hurts'));
  await x.reload();
  await x.tab('history');
  await top.locator('.rows .row-main').first().click();
  await told.waitFor();
  const { pictures, said } = await reported(x);
  assert.equal(pictures, 0);
  assert.doesNotMatch(said, /hurt|knee|koleno|bol[íe]/i);
  await told.click();
  await look('taken-out');
  assert.equal(await told.count(), 0);
  await press('undo');
  await told.waitFor();
  // Where it is asked, it says who will see it.
  await x.tab('home');
  await x.begin(1);
  await top.locator('.lift-head .icon-btn').last().click();
  await press('hurts.ask');
  await x.saw('hurts.seen_by', { who: 'Petra' });
  await look('who-sees');
};
export const HURTS = {
  'what hurt, for a coach, English, light': [{ storage: signed }, forCoach],
  'what hurt, for a coach, Czech, dark, small phone': [
    { storage: signed, locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    forCoach,
  ],
  'a report while something hurts, and just after midnight': [{ storage }, reports],
  'this hurts today, English, light': [{ storage }, steps],
  'this hurts today, Czech, dark, small phone': [{ storage, locale: 'cs-CZ', dark: true, width: 340, height: 640 }, steps],
  'what hurt yesterday is gone': [
    { storage: { ...storage, 'svalo-hurts': JSON.stringify({ day: 'Thu Dec 24 2020', parts: ['knee'] }) } },
    nextDay,
  ],
};
