// The first minute with Svalo: offered once on Home, one made-up set in three steps, and not a trace of it in the person's own data.
import assert from 'node:assert/strict';
import { rec, records } from './share.mjs';

const kept = async page => {
  await page.waitForTimeout(250);
  return (await records(page)).filter(r => ['workout', 'live', 'template', 'draft'].includes(r.kind) && r.body);
};
const steps = async x => {
  const { page, top, sheet, look, press, words, tab, back, reload } = x;
  const card = key => top.locator('.question', { hasText: words(key) });
  await card('try.title').waitFor();
  assert.equal(await card('weigh.ask').count(), 0, 'one thing after the other');
  await look('home');
  // Put away for good, and it says where it went.
  await press('weigh.later');
  await page.locator('.toast', { hasText: words('help') }).waitFor();
  await card('weigh.ask').waitFor();
  await reload();
  assert.equal(await card('try.title').count(), 0);
  await tab('you');
  await press('help', {}, false);
  await look('help');
  await press('try.title');

  await top.locator('.try').waitFor();
  await look('set');
  // Everything to tap stands above the button at the bottom, on the smallest phone too.
  const dock = (await top.locator('.dock').boundingBox()).y;
  const plus = top.getByRole('button', { name: words('editor.more'), exact: true });
  await plus.evaluate(e => e.scrollIntoView({ block: 'end' }));
  const at = await plus.boundingBox();
  assert.ok(at.y + at.height <= dock);
  const values = top.locator('.editor .value');
  await plus.click();
  await press('editor.fewer_reps');
  assert.match((await values.allInnerTexts()).join(' '), /^42[.,]5 9$/);
  for (let k = 0; k < 11; k++) await press('editor.less');
  assert.equal(await values.first().innerText(), '20', 'never less than the bar');
  for (let k = 0; k < 8; k++) await press('editor.more');
  await press('editor.more_reps');
  await press('done');
  await look('ask');
  await top.locator('.answers button').nth(2).click();

  const bars = () => top.locator('.bars b').allInnerTexts();
  assert.match((await bars()).join(' '), /^1 0[.,]5 0[.,]5$/);
  await page.waitForTimeout(600);
  await look('did');
  await press('try.more');
  await press('try.more');
  assert.equal((await bars())[0], '3');
  await top.getByText(words('try.full')).waitFor();
  await top.locator('.seg button').last().click();
  assert.equal((await bars())[0], '2', 'three sets that were too easy');
  await top.locator('main').evaluate(e => e.scrollTo(0, 9999));
  await look('did-easy');
  // On to what a real one begins with, and Back ends where it began.
  await press('gyms.title');
  await sheet.getByText(words('gyms.add')).waitFor();
  await back();
  await top.getByText(words('feedback'), { exact: true }).waitFor();
  assert.deepEqual(await kept(page), []);
};
const again = async x => {
  const { page, top, press, tab } = x;
  assert.equal(await top.locator('.question', { hasText: x.words('try.title') }).count(), 0, 'who has trained is not new');
  const before = await kept(page);
  await tab('you');
  await press('help', {}, false);
  await press('try.title');
  await press('done');
  await top.locator('.answers button').first().click();
  // Nothing left and one set: the same again.
  await top.getByText(x.words('tip.same')).waitFor();
  assert.equal(await top.locator('.dock button').count(), 1);
  await press('close');
  assert.deepEqual(await kept(page), before);
};
const trained = Object.fromEntries([
  rec('workout', 'w1', {
    id: 'w1',
    name: 'Mine',
    start: Date.now() - 864e5,
    end: Date.now() - 864e5 + 36e5,
    items: [{ id: 'i1', ex: 'bench-press', sets: [{ kg: 60, n: 8, rir: 2, done: 1 }] }],
  }),
]);
export const TRY = {
  'one set to try, for somebody new': [{ width: 400, height: 869 }, steps],
  'one set to try, Czech, dark, on the smallest phone': [{ width: 320, height: 568, dark: true, locale: 'cs-CZ' }, steps],
  'one set to try in Slovak with large letters': [{ width: 360, height: 740, letters: 1.3, locale: 'sk-SK' }, steps],
  'one set to try, once more under Help': [{ width: 400, height: 869, storage: trained }, again],
};
