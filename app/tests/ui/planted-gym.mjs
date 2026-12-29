// A shared gym's address and what hurt, planted: no report may hold either, from any screen around them.
import assert from 'node:assert/strict';
import { REPORTS } from './reports.mjs';

const base = Object.values(REPORTS)[0][0];
const w = JSON.parse(base.storage['svalo:workout/w3']).body;
const put = (kind, id, body) => ({ [`svalo:${kind}/${id}`]: JSON.stringify({ kind, id, v: 1, body }) });
const { 'svalo:gym/house': _, ...rest } = base.storage;
const storage = {
  ...rest,
  ...put('settings', 'me', { ...JSON.parse(rest['svalo:settings/me']).body, gymId: 'house' }),
  ...put('shared_gym', 'house', {
    id: 'house',
    name: 'Zelda house',
    rev: 1,
    removed: false,
    address: { street: 'Zelda street 7', town: 'Zeldaville', country: 'cz' },
    at: [49.1234, 16.6543],
    place: 'Zelda street 7, Zeldaville',
    answers: { barbell: 'here', rack: 'here', 'pull-up-bar': 'here' },
    bars: [],
    empty: {},
    ratio: {},
  }),
  ...put('workout', 'w3', { ...w, hurt: ['elbow'] }),
};
const BAD = [/zelda/i, /83[.,]7/, /49[.,]12/, /16[.,]65/, /\belbow\b/i];
const steps = async x => {
  const { page, top, sheet, tab, back, words } = x;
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
    assert.equal(html.length, picture ? 1 : 0, name);
    for (const re of BAD) {
      assert.doesNotMatch(told, re, `${name} told`);
      assert.doesNotMatch(html.join(), re, `${name} drawn`);
    }
    await back();
  };
  await tab('home');
  await rep('home', true);
  await tab('gym');
  assert.match(await top.innerText(), /Zelda/);
  await x.look('gym');
  await rep('shared gym', true);
  await tab('history');
  await rep('history', true);
  await top.locator('.rows .row-main').first().click();
  assert.match(await top.innerText(), /elbow/i, 'control: the past workout says it');
  await x.look('past');
  await rep('past with hurt', false);
  await back();
  await rep('history after it', true);
  await tab('gym');
  await rep('gym after it', true);
  assert.deepEqual(sent, []);
};
export const PLANTED_GYM = {
  'planted address of a gym and what hurt stay out of reports': [{ storage, init: base.init }, steps],
};
