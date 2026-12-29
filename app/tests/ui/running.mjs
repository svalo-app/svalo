// Runs beside the lifting: a usual week, a run tapped in, the note before legs with its answers, and a race.
import assert from 'node:assert/strict';
import { rec, records } from './share.mjs';

const templates = [
  rec('template', 'legs', {
    id: 'legs',
    name: 'Legs A',
    made: 1,
    items: [
      { ex: 'back-squat', sets: 3 },
      { ex: 'romanian-deadlift', sets: 3 },
      { ex: 'split-squat', sets: 3 },
      { ex: 'calf-raise', sets: 3 },
    ],
  }),
  rec('template', 'push', { id: 'push', name: 'Push B', made: 2, items: [{ ex: 'bench-press', sets: 3 }] }),
];
const storage = Object.fromEntries([...templates, rec('settings', 'me', { gymId: '' })]);
const two = n => String(n).padStart(2, '0');
const iso = more => {
  const d = new Date();
  d.setDate(d.getDate() + more);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
const runs = async page => (await records(page)).filter(r => r.kind === 'run' && r.body).map(r => r.body);
const running = async page => (await records(page)).find(r => r.kind === 'settings').body.running;

const steps = async x => {
  const { page, top, sheet, look, press, tab, back, words, saw } = x;
  const legs = () => press('home.start_now', { name: 'Legs A' });
  // Off: nothing on Home, and legs start without a word.
  assert.equal(await top.getByText(words('running'), { exact: true }).count(), 0);
  await tab('you');
  await press('running', {}, false);
  await look('off');
  await top.getByRole('switch', { name: words('running.use') }).click({ force: true });
  await look('on');

  // The usual week: yesterday was a day for a long run.
  const wd = (new Date().getDay() + 5) % 7;
  await top.locator('.lines .line').nth(wd).click();
  await look('usual-day');
  await sheet.getByRole('radio', { name: words('run.long'), exact: false }).click();
  // Long and downhill is felt for two days, so the hour of this test does not matter.
  await sheet.getByRole('switch', { name: words('run.down_much') }).click({ force: true });
  await look('usual-day-long');
  await back();
  await look('week');
  await top.getByText(words('matters'), { exact: true }).scrollIntoViewIfNeeded();
  await top
    .getByRole('radio', { name: words('matters.lifting'), exact: false })
    .first()
    .click();
  await look('matters');
  assert.equal((await running(page)).matters, 'lifting');

  // Home says until when, and the note comes before legs.
  await tab('home');
  await saw('running');
  await look('home');
  await legs();
  await look('note');
  await press('legs.half');
  await page.waitForTimeout(300);
  await look('half-the-sets');
  const live = (await records(page)).find(r => r.kind === 'live').body.workout;
  assert.deepEqual(
    live.items.map(i => i.sets.length),
    [2, 1, 2, 1],
  );
  await discard(x);
  // The same clash is said again.
  await legs();
  await saw('legs.half');
  await press('legs.as_planned');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.sheet').count(), 0);
  await discard(x);

  // A run in two taps.
  await top.getByRole('button', { name: words('running.add'), exact: true }).click();
  await look('add');
  await press('run.sprint', {}, false);
  await page.waitForTimeout(200);
  assert.deepEqual(
    (await runs(page)).map(r => r.kind),
    ['sprint'],
  );
  await look('home-after-sprints');
  // Another workout instead: it is only planned.
  await legs();
  await look('note-tapped');
  await press('legs.other', { name: 'Push B' });
  await look('instead');
  await tab('home');

  // The list: change, move and drop.
  await top.locator('.gym-line.run .row-main').click();
  await look('these-days');
  await top.locator('.rows .row-main').first().click();
  await look('a-usual-run');
  await press('run.was_not');
  await page.waitForTimeout(200);
  await look('dropped');
  assert.deepEqual((await runs(page)).map(r => r.kind).sort(), ['none', 'sprint']);
  await press('undo');
  await page.waitForTimeout(200);
  assert.deepEqual(
    (await runs(page)).map(r => r.kind),
    ['sprint'],
  );
  await top.locator('.rows .row-main').nth(1).click();
  await sheet.locator('.chips button').nth(6).click();
  await look('moved');
  await back();
  assert.ok((await runs(page))[0].at > Date.now() + 864e5);

  // From the plan: fewer sets start from there, another workout takes the plan's place, and undo brings it back.
  await tab('home');
  await top
    .locator('.gym-line.run')
    .getByRole('button', { name: words('running.add'), exact: true })
    .click();
  await press('run.sprint', {}, false);
  await x.openPlan('Legs A');
  const go = () => top.locator('.dock .btn.main').click();
  await go();
  await press('legs.other', { name: 'Push B' });
  await saw('plan.replaced');
  await look('instead-in-the-plan');
  assert.equal(await top.locator('.sortable li').count(), 1);
  await press('undo');
  await page.waitForTimeout(100);
  assert.equal(await top.locator('.sortable li').count(), 4);
  await go();
  await press('legs.as_planned');
  await page.waitForTimeout(600);
  await look('as-planned');
  assert.equal((await records(page)).find(r => r.kind === 'live').body.workout.items[0].sets.length, 3);
  assert.equal(
    (await records(page)).some(r => r.kind === 'draft' && r.body),
    false,
    'the plan has done its job',
  );
  await discard(x);
  await tab('you');
  await press('running', {}, false);

  // A race: a date changes nothing, the question does.
  await top.locator('input[type=date]').fill(iso(30));
  await top.locator('input[type=date]').blur();
  await page.waitForTimeout(200);
  assert.equal((await running(page)).matters, 'lifting');
  await top.locator('.switch').last().scrollIntoViewIfNeeded();
  await look('race');
  await tab('home');
  await look('home-race');
  await press('race.first');
  await page.waitForTimeout(200);
  const r = await running(page);
  assert.deepEqual([r.matters, r.race.back], ['running', 'lifting']);
  await look('home-running-first');
};
const discard = async ({ press, tab }) => {
  await press('finish.short');
  await press('finish.close');
  await tab('home');
};
/** An easy run every day, so whatever day it is, today's may still come. */
const easy = {
  on: true,
  matters: 'both',
  week: Object.fromEntries(['1', '2', '3', '4', '5', '6', '7'].map(d => [d, { kind: 'easy' }])),
  race: null,
};
const daily = Object.fromEntries([...templates, rec('settings', 'me', { gymId: '', running: easy })]);
const first = async ({ page, top, look, press, words }) => {
  const line = words('running.lift_first', {
    run: words('running.when', { run: words('run.easy'), day: words('day.today') }),
  });
  await top.getByText(line, { exact: true }).scrollIntoViewIfNeeded();
  await look('lift-first');
  // The run was today already: nothing to put in order any more.
  await top.getByRole('button', { name: words('running.add'), exact: true }).click();
  await press('run.easy', {}, false);
  await page.waitForTimeout(200);
  assert.equal(await top.getByText(line, { exact: true }).count(), 0);
};
export const RUNNING = {
  'running: lifting first on a day with an easy run': [{ storage: daily }, first],
  'running: lifting first, Slovak, dark, small phone': [
    { storage: daily, locale: 'sk-SK', dark: true, width: 340, height: 660 },
    first,
  ],
  'running: a usual week, a note before legs, a race': [{ storage }, steps],
  'running in Czech, dark, on a small phone': [{ storage, locale: 'cs-CZ', dark: true, width: 340, height: 660 }, steps],
};
