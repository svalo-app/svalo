// Three reports of 28 December: a workout gets another name, one deleted while it is edited stays deleted, and the set that is on
// has its box where the others have theirs.
import assert from 'node:assert/strict';
import { hall } from './hall.mjs';
import { rec, records } from './share.mjs';

const start = Date.now() - 36e5;
const set = (kg, n) => ({ kg, n, rir: 2, done: 1 });
const storage = () =>
  Object.fromEntries([
    rec('settings', 'me', { gymId: 'hall' }),
    rec('gym', 'hall', hall()),
    rec('template', 't', { id: 't', name: 'Leg day', made: 1, items: [{ ex: 'back-squat', sets: 3 }] }),
    rec('workout', 'w', {
      id: 'w',
      name: 'Leg day',
      template: 't',
      start: start - 864e5,
      end: start - 828e5,
      gym: 'hall',
      items: [{ id: 'a', ex: 'back-squat', sets: [set(60, 8), set(60, 8), set(60, 8)] }],
    }),
  ]);
const workouts = async page => (await records(page)).filter(r => r.kind === 'workout' && r.body).map(r => r.body);
const steps = async ({ page, top, sheet, tab, press, look, words }) => {
  const rename = async (from, to) => {
    await press('workout.rename', { name: from });
    await look('name');
    await sheet.getByRole('textbox').fill(to);
    await press('save');
    await page.waitForTimeout(150);
  };
  const head = () => top.locator('h1').innerText();
  // From the template, renamed at once. The template keeps its name.
  await tab('home');
  await press('home.start_now', { name: 'Leg day' });
  await rename('Leg day', 'Heavy legs before the long weekend in the mountains');
  assert.match(await head(), /^Heavy legs before/);
  await rename('Heavy legs before the long weekend in the mountains', 'Heavy legs');
  // The box of the set that is on stands exactly under the others, and does what the main button does.
  const boxes = () =>
    top
      .locator('.sets .tick')
      .evaluateAll(l => l.map(e => [Math.round(e.getBoundingClientRect().x), e.classList.contains('done')]));
  const before = await boxes();
  assert.equal(before.length, 3);
  assert.equal(new Set(before.map(b => b[0])).size, 1, 'one under the other');
  const box = top.getByRole('checkbox');
  assert.equal(await box.getAttribute('aria-checked'), 'false');
  await look('box');
  await box.click();
  await page.waitForTimeout(700);
  assert.deepEqual(
    (await boxes()).map(b => b[1]),
    [true, false, false],
  );
  await look('second-set');
  // A done one opened again: its box takes it back.
  await top.locator('.set-row').first().click();
  await page.waitForTimeout(700);
  assert.equal(await box.getAttribute('aria-checked'), 'true');
  await look('done-one');
  await box.click();
  assert.equal(await box.getAttribute('aria-checked'), 'false');
  await page.waitForTimeout(700);
  await box.click();
  await press('finish.short');
  await sheet.locator('.btn.main').click();
  await page.waitForTimeout(300);
  await look('saved');
  await rename('Heavy legs', 'Morning legs');
  assert.match(await head(), /Morning legs/);
  await press('close');
  const [w] = (await workouts(page)).filter(o => o.id !== 'w');
  assert.deepEqual([w.name, w.template], ['Morning legs', 't']);
  // The older one: opened for editing, left, renamed and then deleted. Nothing stays open.
  await tab('history');
  await top.getByText('Leg day', { exact: true }).first().click();
  await press('edit');
  await tab('history');
  assert.equal(await page.locator('.running').count(), 1, 'control: it is being edited');
  await top.getByText('Leg day', { exact: true }).first().click();
  await rename('Leg day', 'Old legs');
  await look('history');
  await press('history.delete');
  await page.waitForTimeout(300);
  await look('deleted');
  await tab('home');
  assert.equal(await page.locator('.running').count(), 0, 'nothing is being edited');
  assert.equal(await top.getByText(words('running.correcting')).count(), 0);
  assert.deepEqual(
    (await workouts(page)).map(o => o.name),
    ['Morning legs'],
  );
};
export const EDITING = {
  'another name for a workout, a box at the set that is on, and a deleted one stays deleted': [{ storage: storage() }, steps],
  'the same in Czech, dark, on a small phone': [
    { storage: storage(), locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    steps,
  ],
};
