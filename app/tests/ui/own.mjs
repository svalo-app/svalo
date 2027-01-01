// An exercise of one's own: made from a similar one, logged, sent to a friend, asked for and joined.
import assert from 'node:assert/strict';
import { at, init, lastCopied, rec, records, visit } from './share.mjs';

const gym = rec('gym', 'house', {
  id: 'house',
  name: 'Garage',
  answers: { barbell: 'here', rack: 'here', bench: 'here' },
  bars: [{ id: 'x', part: 'barbell', kg: 20 }],
  empty: {},
  ratio: {},
});
const other = rec('gym', 'cellar', { id: 'cellar', name: 'Cellar', answers: {}, bars: [], empty: {}, ratio: {} });
const owns = async page => (await records(page)).filter(r => r.kind === 'own' && r.body).map(r => r.body);
const storage = Object.fromEntries([gym, other, rec('settings', 'me', { gymId: 'house' })]);

const steps = async x => {
  const { page, top, sheet, look, press, tab, back, next, words, saw } = x;
  await tab('library');
  await press('exercises');
  // Nothing found: the name goes along into the form.
  await top.getByRole('searchbox').fill('Basement row');
  await look('search');
  await press('own.add');
  await look('form');
  await top
    .getByRole('button', { name: words('own.similar'), exact: false })
    .first()
    .click();
  assert.ok(await top.locator('.chips button.main').count(), 'the muscles of the similar one');
  await look('from-a-similar-one');
  // One tap more on a main muscle makes it a helping one, the next takes it off.
  const muscle = top.locator('.chips button.main').first();
  const which = (await muscle.innerText()).split('\n')[0];
  const same = top
    .locator('.chips button')
    .filter({ hasText: new RegExp(`^${which}`) })
    .first();
  await same.click();
  assert.match(await same.getAttribute('class'), /helps/);
  await same.click();
  await same.click();
  assert.match(await same.getAttribute('class'), /main/);
  await same.scrollIntoViewIfNeeded();
  await look('muscles');
  await top.locator('.folds summary').first().click();
  await top.locator('.folds .chips').first().scrollIntoViewIfNeeded();
  await look('parts');
  const texts = top.locator('input[type=text]');
  await texts.last().fill('Landmine sleeve');
  await top.locator('textarea').fill('Stand beside the bar. Pull with one hand.');
  await saw('own.which_gyms');
  await look('form-filled');
  // Left for a moment, it is still there.
  await back();
  await press('own.add');
  assert.equal(await texts.last().inputValue(), 'Landmine sleeve');
  await press('save');
  await look('in-the-list');
  const [o] = await owns(page);
  assert.equal(o.name, 'Basement row');
  assert.deepEqual(o.other, { name: 'Landmine sleeve', gyms: ['house'] });
  assert.ok(o.like && Object.keys(o.muscles).length);
  await top.getByRole('searchbox').fill('');
  assert.match(await top.locator('.area').first().innerText(), /Basement row/);
  await look('list');
  await top.getByText('Basement row').first().click();
  await page.locator('.figure canvas').waitFor();
  await look('exercise');
  await saw('own.estimate');
  await top.getByText(words('own.ask'), { exact: true }).scrollIntoViewIfNeeded();
  await look('exercise-below');
  // Shows all that is sent, and waits without an account.
  await press('own.ask');
  await sheet.locator('input[inputmode=url]').fill('https://video.example/meadows');
  await look('ask');
  const said = await sheet.locator('.said').innerText();
  assert.match(said, /^Basement row\n[\s\S]*Landmine sleeve[\s\S]*Pull with one hand[\s\S]*video\.example/);
  await press('feedback.send');
  await page.waitForTimeout(300);
  const box = (await records(page)).find(r => r.id === 'outbox').body.list;
  assert.equal(box.length, 1);
  assert.deepEqual(Object.keys(box[0].message).sort(), ['about', 'exercise', 'kind', 'text']);
  assert.equal(box[0].message.text, said);
  assert.equal((await owns(page))[0].asked, box[0].id);

  // Logged like any other.
  await tab('home');
  await press('home.start_empty');
  await top.locator('.rows .pick').first().click();
  await next();
  assert.match(await top.innerText(), /Basement row/);
  await look('logging');
  await next();
  if (await page.locator('.sheet').count()) {
    for (const k of ['4', '0']) await sheet.locator('.keys').getByRole('button', { name: k, exact: true }).click();
    await sheet.locator('.btn.main').click();
    await next();
  }
  await look('after-a-set');
  await press('finish.short');
  await sheet.locator('.btn.main').click();
  await page.waitForTimeout(400);
  await look('summary');
  await tab('body');
  await page.waitForTimeout(600);
  await look('body');

  // The kind of weight stays now. A gym without the sleeve does not allow it.
  await tab('library');
  await press('exercises');
  await top.getByText('Basement row').first().click();
  await press('own.change');
  await saw('own.fixed');
  await look('change');
  await back();
  await tab('gym');
  await x.unfold();
  await top.getByText(words('own.gym'), { exact: true }).scrollIntoViewIfNeeded();
  await look('equipment');
  await top.locator('.switch').filter({ hasText: 'Landmine sleeve' }).click();
  await page.waitForTimeout(100);
  assert.deepEqual((await owns(page))[0].other.gyms, []);
  await tab('library');
  await press('exercises');
  await top.getByRole('searchbox').fill('Basement');
  assert.match(await top.locator('.rows.off').innerText(), /Landmine sleeve/);
  await look('not-possible');

  // Joined to one of ours, and apart again.
  await top.getByText('Basement row').first().click();
  // The form says what this gym lacks before anybody saves it.
  await press('own.change');
  await saw('own.not_here', { gym: 'Garage', parts: 'Landmine sleeve' });
  await look('not-here');
  await back();
  await press('own.join_other');
  // Whatever this gym has: the question is what it is, not whether it can be done now.
  assert.equal(await top.locator('.off-title').count(), 0);
  await top.getByRole('searchbox').fill(o.like.replaceAll('-', ' '));
  await look('join');
  await top.locator('.rows .pick').first().click();
  await page.waitForTimeout(300);
  await look('joined');
  assert.equal((await owns(page))[0].now, o.like);
  await saw('own.counts_here', { name: 'Basement row' });
  assert.ok(
    (await records(page)).some(r => r.kind === 'workout' && r.body?.items[0].ex === o.id),
    'the workout stays as it was',
  );
  await press('own.separate');
  await page.waitForTimeout(100);
  assert.equal((await owns(page))[0].now, undefined);

  // Along in a template, to a friend who sees who made it.
  await tab('history');
  await top.locator('.rows .row-main').first().click();
  await press('send');
  await look('send');
  await press('invite.copy_link');
  const link = await lastCopied(page);
  assert.doesNotMatch(Buffer.from(link.split('#')[1].slice(1, -4), 'base64url').toString(), /Stand beside|own-[a-z0-9]{6}/);
  await back();
  await tab('library');
  await press('exercises');
  await top.getByRole('searchbox').fill('Basement');
  await top.getByText('Basement row').first().click();
  await press('own.change');
  await press('own.remove');
  await page.waitForTimeout(100);
  await look('removed');
  assert.equal((await owns(page))[0].old, true);
  await visit(page, at(page, link));
  await look('received');
  await saw('received.own', { n: 1 });
  await top.locator('.rows .name').first().click();
  await page.locator('.figure canvas').waitFor();
  await saw('own.estimate_theirs');
  await look('somebody-elses');
  await back();
  await press('received.add');
  await page.waitForTimeout(100);
  const all = await owns(page);
  assert.equal(all.length, 2);
  assert.equal(all.find(q => q.from)?.from, 'link');
  await press('undo');
  await page.waitForTimeout(100);
  assert.equal((await owns(page)).length, 1);

  // One without a single set is gone for good when it is removed, and its page with it.
  await tab('library');
  await press('exercises');
  await press('own.add');
  await top.locator('input[type=text]').first().fill('Tyre drag');
  await press('save');
  await top.getByRole('searchbox').fill('Tyre drag');
  await top.getByText('Tyre drag').first().click();
  await press('own.change');
  await press('own.remove');
  await page.waitForTimeout(500);
  await look('gone-for-good');
  assert.equal(await top.getByRole('searchbox').count(), 1, 'back in the list');
  assert.equal((await owns(page)).length, 1);
};
/** Somebody new looks for what Svalo doesn't have. */
const missing = async x => {
  const { top, look, press, tab, back, saw } = x;
  const field = () => top.getByRole('searchbox');
  await tab('library');
  await press('exercises');
  await field().fill('atlas stone');
  await saw('list.none_own');
  await look('none');
  await press('own.add');
  assert.equal(await top.locator('input[type=text]').first().inputValue(), 'atlas stone', 'the name goes along');
  await back();
  await field().fill('treadmill');
  await saw('list.cardio');
  await look('cardio');
  await press('running');
  await saw('running.what');
  await back();
  assert.equal(await field().inputValue(), 'treadmill');
  // Czech for running, which otherwise finds everything that is done behind something.
  await field().fill('běhání');
  await saw('list.cardio');
  await look('cardio-czech');
  await field().fill('bicycle crunch');
  assert.equal(await top.getByText(x.words('list.cardio')).count(), 0);
};
export const OWN = {
  'a search for what Svalo does not have: own exercise, and where runs go': [{ init, storage }, missing],
  'the same search in Slovak on a small phone with large letters': [
    { init, storage, locale: 'sk-SK', dark: true, width: 320, height: 568, letters: 1.3 },
    missing,
  ],
  'own exercise: made, logged, asked for, joined, sent and removed': [{ init, storage }, steps],
  'own exercise in Czech, dark, on a small phone': [
    { init, storage, locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    steps,
  ],
};
