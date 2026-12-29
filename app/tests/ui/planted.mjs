// Words planted in a workout must not show up in any report or outside request.
import assert from 'node:assert/strict';
import { REPORTS } from './reports.mjs';

const base = Object.values(REPORTS)[0][0];
const DAY = 864e5;
const w = JSON.parse(base.storage['svalo:workout/w3']).body;
const put = (kind, id, body) => ({ [`svalo:${kind}/${id}`]: JSON.stringify({ kind, id, v: 1, body }) });
const storage = {
  ...base.storage,
  ...put('settings', 'me', {
    ...JSON.parse(base.storage['svalo:settings/me']).body,
    bodyAt: Date.now() - 60 * DAY,
    weighAt: { house: 'end' },
  }),
  ...put('trash', 'zt', { at: Date.now() - DAY, workout: { ...w, id: 'zt' } }),
};
const BAD = [/zelda/i, /83[.,]7/, /86[.,]7/, /91[.,]3/];
const steps = async x => {
  const { page, top, sheet, press, tab, back, words } = x;
  const sent = [];
  page.on('request', q => {
    if (!/^(blob:)?http:\/\/localhost/.test(q.url())) sent.push(q.url());
  });
  const rep = async (name, picture) => {
    await page.locator('.sheet .tell, .layer:not(.below) .tell').last().click();
    await sheet.getByText(words('feedback.goes_along')).waitFor();
    if (picture) await sheet.locator('img.seen').waitFor();
    else await page.waitForTimeout(400);
    for (const s of await sheet.locator('.along summary').all()) await s.click();
    const told = await sheet.innerText();
    const html = (await page.evaluate(() => window.pages.splice(0))).map(h =>
      h.replace(/<style>[\s\S]*?<\/style>|(?<=<path[^>]*) d="[^"]*"/g, ''),
    );
    if (picture !== undefined) assert.equal(html.length, picture ? 1 : 0, `${name} pictures`);
    for (const re of BAD) {
      assert.doesNotMatch(told, re, `${name} told`);
      assert.doesNotMatch(html.join(), re, `${name} drawn`);
    }
    await back();
  };
  const tell = () => page.locator('.sheet .tell, .layer:not(.below) .tell').count();
  await tab('you');
  await rep('you', true);
  await press('weigh.title', {}, false);
  if (await tell()) await rep('bodyWeight', false);
  await top.locator('input[inputmode=decimal]').first().fill('91.3');
  await back();
  await rep('you after', true);
  await tab('history');
  await press('data.deleted');
  assert.match(await top.innerText(), /Zelda/);
  await rep('trash', true);
  await back();
  await tab('gym');
  await rep('gym', true);
  await tab('history');
  await top.locator('.rows .row-main').first().click();
  await rep('past', true);
  await page
    .context()
    .grantPermissions(['clipboard-read', 'clipboard-write'])
    .catch(() => {});
  await press('send.share');
  await press('share.text', {}, false);
  await page.waitForTimeout(300);
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => 'no clipboard');
  assert.match(clip, /kg/);
  for (const re of [/83[.,]7/, /91[.,]3/, /street|house|day/i]) assert.doesNotMatch(clip, re);
  await press('share.picture', {}, false);
  await page.locator('.shared canvas').waitFor({ timeout: 60000 });
  await x.look('strava-picture');
  if (await tell()) await rep('workoutPicture', false);
  await back();
  await back();
  // the line after a workout
  await tab('home');
  await x.openPlan('Zelda');
  await x.next();
  await press('done');
  await press('finish.short');
  await sheet.locator('.btn.main').click();
  await page.waitForTimeout(600);
  await rep('summary', true);
  if (await top.locator('.weigh-line').count()) {
    await top.locator('.weigh-line .row-main').click();
    if (await page.locator('.sheet .tell').count()) await rep('weigh sheet', false);
    await sheet.locator('input').first().fill('83.7');
    await press('save');
    await rep('summary toast', true);
  }
  assert.deepEqual(sent, [], 'requests to somewhere else');
};
export const PLANTED = { 'planted words stay out of reports and of the text for Strava': [{ storage, init: base.init }, steps] };
