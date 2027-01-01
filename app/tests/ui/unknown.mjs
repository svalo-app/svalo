// A gym whose equipment is not all known: added with one tap less, everything offered, and its list grows after training.
import assert from 'node:assert/strict';
import { rec, records } from './share.mjs';

const ID = 'made-up-0001';
const gym = (more = {}) => ({
  id: ID,
  name: 'Fitness MadeUp',
  private: false,
  answers: {},
  bars: [],
  empty: {},
  ratio: {},
  rev: 1,
  address: { street: 'Příkladná 12', town: 'Vzorov', country: 'cz' },
  ...more,
});
const set = kg => ({ kg, reps: 10, rir: 2, done: true });
const trained = (...ex) =>
  rec('workout', 'w1', {
    id: 'w1',
    name: 'Legs',
    start: Date.now() - 36e5,
    end: Date.now() - 6e5,
    gym: ID,
    items: ex.map((e, k) => ({ id: `i${k}`, ex: e, sets: [set(40), set(40)] })),
  });
const at = (g, more = {}, ...r) =>
  Object.fromEntries([rec('shared_gym', ID, g), rec('settings', 'me', { gymId: ID, ...more }), ...r]);
const stored = async page => (await records(page)).find(r => r.kind === 'shared_gym').body.answers;

const add = async x => {
  const { page, top, sheet, look, press, tab, saw } = x;
  await tab('gym');
  await press('gyms.add');
  // Without a name the button leads to the name.
  await sheet.getByRole('textbox').blur();
  await sheet.locator('.btn.main').click();
  assert.equal(await sheet.getByRole('textbox').evaluate(e => e === document.activeElement), true);
  await sheet.getByRole('textbox').fill('Fitness MadeUp');
  await saw('gym.start_open_what');
  await look('new');
  await sheet.locator('.btn.main').click();
  await top.locator('details').first().waitFor();
  await page.waitForTimeout(300);
  await look('gym');
  await tab('home');
  await look('home');
  // One set on a machine, and the end asks about it.
  await press('home.start_empty');
  await top.getByRole('searchbox').fill('leg press');
  await top.locator('.rows:not(.off) .pick').first().waitFor();
  await look('list');
};
const grows = async x => {
  const { page, top, look, tab, saw, press, back, words } = x;
  await page.locator('.gym-line .row-main').click();
  await saw('gym.learn', { gym: 'Fitness MadeUp' });
  await look('asked');
  const chip = top.locator('.question .chips button');
  assert.deepEqual(
    await chip.evaluateAll(l => l.map(b => b.getAttribute('aria-pressed'))),
    Array(await chip.count()).fill('true'),
  );
  await chip.last().click();
  await look('one-left-out');
  const n = (await chip.count()) - 1;
  await top.locator('.question .btn.main').click();
  assert.equal(Object.values(await stored(page)).filter(v => v === 'here').length, n + 1, 'and that there is more');
  await look('added');
  await press('undo');
  assert.deepEqual(await stored(page), { 'rest-unknown': 'here' });
  await top.locator('.question .btn.main').click();
  await x.unfold();
  await look('equipment');
  const row = top.locator('fieldset.here').nth(3);
  await row.getByRole('button', { name: words('gym.not_here') }).click();
  await row.scrollIntoViewIfNeeded();
  await look('not-here');
  await press('gym.rest_none');
  assert.equal((await stored(page))['rest-unknown'], 'gone');
  await top.locator('.parts .switch').first().waitFor();
  await look('all-of-it');
  await press('undo');
  await top.locator('fieldset.here').first().waitFor();
  await back();
  await tab('library');
  await press('exercises');
  await top.getByRole('searchbox').fill('pec deck');
  await top.locator('.rows .icon-button, .rows .row-main').first().click();
  await page.waitForTimeout(300);
  await look('exercise');
};
const bands = async x => {
  const { top, look, saw } = x;
  await top.locator('.gym-line .row-main').click();
  await x.unfold();
  const row = top.locator('.parts li', { hasText: x.words('gym.own_bands') });
  await saw('gym.own_bands');
  assert.equal(await row.getByRole('switch').isChecked(), false, 'the gym has none');
  await row.scrollIntoViewIfNeeded();
  await look('bands');
};
/** Trained for real, up to the screen after the last set. */
const finished = async x => {
  const { page, top, sheet, look, press, saw, next } = x;
  await press('home.start_empty');
  await top.getByRole('searchbox').fill('leg press');
  await top.locator('.rows:not(.off) .pick').first().click();
  await next();
  await next();
  for (const k of ['4', '0']) await sheet.locator('.keys').getByRole('button', { name: k, exact: true }).click();
  await sheet.locator('.btn.main').click();
  await next();
  await press('finish.short');
  await sheet.locator('.btn.main').click();
  await saw('gym.learn', { gym: 'Fitness MadeUp' });
  await page.waitForTimeout(700);
  await look('summary');
  await top.locator('.question .btn.main').click();
  assert.equal((await stored(page))['leg-press'], 'here');
  const edits = (await records(page)).filter(r => r.kind === 'gym_edit').map(r => r.body);
  assert.ok(edits.length === 2 && edits.every(e => e.later > Date.now() + 8e7), 'others hear of it on another day');
  await look('summary-added');
};
const LEGS = trained('leg-press', 'leg-extension', 'seated-cable-row', 'back-squat');
export const UNKNOWN = {
  'unknown gym: added, and everything is offered': [{}, add],
  'unknown gym: added in Czech, dark, on a small phone': [{ dark: true, locale: 'cs-CZ', width: 340 }, add],
  'unknown gym: added in Slovak': [{ locale: 'sk-SK' }, add],
  'unknown gym: its list grows from training': [{ storage: at(gym(), {}, LEGS) }, grows],
  'unknown gym: its list grows, Czech, dark, small': [
    { storage: at(gym(), {}, LEGS), dark: true, locale: 'cs-CZ', width: 340 },
    grows,
  ],
  'unknown gym: its list grows, Slovak': [{ storage: at(gym(), {}, LEGS), locale: 'sk-SK', width: 340 }, grows],
  'unknown gym: asked after the workout': [{ storage: at(gym()) }, finished],
  'unknown gym: asked after the workout, Czech, dark, small': [
    { storage: at(gym()), dark: true, locale: 'cs-CZ', width: 340 },
    finished,
  ],
  'own bands are not on the list of the gym': [{ storage: at(gym({ answers: { rack: 'here' } }), { myBands: true }) }, bands],
  'own bands, Czech, dark, small': [
    { storage: at(gym({ answers: { rack: 'here' } }), { myBands: true }), dark: true, locale: 'cs-CZ', width: 340 },
    bands,
  ],
};
