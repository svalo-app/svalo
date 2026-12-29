// The page where people make a movement for their own exercise: from the exercise to the page and back, and the check.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { start } from '../../src/workshop/file.js';
import { rec, records } from './share.mjs';

const CS = JSON.parse(readFileSync(new URL('../../src/workshop/cs.json', import.meta.url), 'utf8'));
const mine = {
  id: 'own-abcdef123',
  name: 'Elbows-out row',
  load: 'pair',
  sides: false,
  needs: [],
  muscles: { lats: 0.9, biceps: 0.5 },
  like: 'lateral-raise',
};
const data = f => JSON.parse(readFileSync(new URL(`../../../body-viewer/data/${f}.json`, import.meta.url), 'utf8'));
const D = data('exercises');
const move = start(D, data('tempo'), 'lateral-raise', 'dumbbells');
move.body.arms.abduction = -35; // through the body
const crooked = { ...mine, id: 'own-abcdef456', name: 'Crooked raise', move: { ...move, note: 'check passed' } };
const storage = Object.fromEntries([
  rec('own', mine.id, mine),
  rec('own', crooked.id, crooked),
  rec('settings', 'me', { bodyKg: 77 }),
]);
/** What is left of a text without the Czech words of the page: English that nobody translated. */
const english = texts => {
  const known = Object.values(CS)
    .flatMap(s => s.toLowerCase().split(/\{\w+\}/))
    .filter(s => s.length > 1)
    .sort((a, b) => b.length - a.length);
  return texts.filter(t => /\p{L}{2}/u.test(known.reduce((rest, s) => rest.replaceAll(s, ' '), t.toLowerCase())));
};

const steps = lang => async x => {
  const { page, top, look, press, tab, back, saw, words, errors } = x;
  const said = s => (lang === 'cs' ? CS[s] : s);
  const kept = async () => (await records(page)).find(r => r.id === mine.id).body;
  const picture = async what => {
    await x.shot(`page-${what}`);
    // A page that is wider than the phone makes everything smaller, and nothing "goes off the side".
    assert.ok(await page.evaluate(w => innerWidth <= w, page.viewportSize().width), `${what}: wider than the phone`);
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll('body *')]
        .filter(e => {
          const r = e.getBoundingClientRect();
          return r.width && !e.closest('.scroll, pre, svg') && (r.right > innerWidth + 1 || r.left < -1);
        })
        .map(e => `${e.tagName} ${e.id} ${e.textContent.slice(0, 40)}`),
    );
    assert.deepEqual(wide.slice(0, 4), [], `${what}: off the side`);
    assert.deepEqual(errors, [], what);
  };
  const ready = () => page.waitForFunction(() => window.workshop?.missed && window.workshop.S.file, null, { timeout: 60_000 });
  const passed = () => page.waitForFunction(() => window.workshop.S.ok, null, { timeout: 120_000 });
  const toExercise = async (name = mine.name) => {
    await tab('library');
    await press('exercises');
    await top.getByText(name).first().click();
  };

  await toExercise();
  await look('before');
  // Without a connection the app stays where it is and says so.
  await page.context().setOffline(true);
  await press('own.move_make');
  await saw('own.move_no_page');
  await look('no-connection');
  await page.context().setOffline(false);
  await press('own.move_make');
  await ready();
  assert.equal(await page.evaluate(() => document.documentElement.lang), lang);
  assert.equal(await page.evaluate(() => window.workshop.S.file.name), mine.name);
  await picture('open');
  // The phone's back button leads to the exercise again, with nothing changed.
  await back();
  await top.waitFor();
  await saw('own.move_make');
  assert.equal((await kept()).move, undefined);
  await tab('home');
  await toExercise();
  await press('own.move_make');
  await ready();

  // Every start, every tab: no English word in the Czech page.
  if (lang === 'cs') {
    const missed = await page.evaluate(async () => {
      const w = window.workshop;
      for (const o of [...document.querySelectorAll('#like option')]) {
        w.put(w.original(o.value));
        for (const b of document.querySelectorAll('#tabs button')) b.click();
      }
      return [...w.missed];
    });
    // Names of new exercises may come later than the exercises, tests/workshop.test.mjs tells them.
    const names = new Set(D.exercises.flatMap(e => [e.name, ...Object.values(e.variants ?? {}).map(v => v.name)]));
    assert.deepEqual(english(missed.filter(s => !names.has(s))), []);
    await page.reload();
    await ready();
    await page.evaluate(() => window.workshop.put(window.workshop.original('lateral-raise:dumbbells')));
  }
  for (const [k, name] of Object.entries({ legs: 'Legs', trunk: 'Body', props: 'Gear', pace: 'Pace', arms: 'Arms' })) {
    await page
      .locator('#tabs')
      .getByRole('button', { name: said(name), exact: true })
      .click();
    await picture(k);
  }
  // Unchanged it is still ours, and cannot be used.
  await page.locator('#openSend').click();
  assert.ok(await page.locator('#useIt').isDisabled());
  await picture('unchanged');
  await page.locator('#send [data-close]').click();
  // A damaged answer of an AI is told, and changes nothing.
  await page.locator('#openAI').click();
  await page.locator('#answer').fill('Sure! {"svalo":"movement","v":1,"name":"<img src=x onerror=alert(1)>"}');
  await page.locator('#useAI').click();
  assert.ok(await page.locator('#problems li').count());
  await picture('damaged-answer');
  await page.locator('#ai [data-close]').click();

  // One number, one step.
  const before = await page.evaluate(() => JSON.stringify(window.workshop.S.file.body));
  await page
    .getByRole('button', { name: new RegExp(`^${said('Less')}: ${said('Arm out to the side')}`) })
    .last()
    .click();
  assert.notEqual(await page.evaluate(() => JSON.stringify(window.workshop.S.file.body)), before);
  await passed();
  await picture('changed');
  await page.locator('#openSend').click();
  assert.ok(await page.locator('#useIt').isEnabled());
  assert.ok(await page.locator('#doSend').isDisabled(), 'sending needs the yes to own work');
  await page.locator('#note').fill('Up to shoulder height.');
  await picture('use-or-send');
  await page.locator('#useIt').click();

  // Back in the app: checked here once more, then shown. Nothing was sent.
  await top.waitFor();
  await page.waitForTimeout(300);
  assert.equal((await kept()).move.note, 'Up to shoulder height.');
  assert.ok(!(await records(page)).find(r => r.id === 'outbox')?.body?.list?.length);
  assert.equal((await top.getByText(mine.name).count()) > 0, true, 'the exercise opens by itself');
  await page.getByText(words('own.move_shown')).waitFor({ timeout: 120_000 });
  await page.locator('.figure canvas').waitFor();
  await page.waitForTimeout(900);
  await look('its-own-movement');
  await top.getByRole('button', { name: words('own.move_change') }).scrollIntoViewIfNeeded();
  await look('its-buttons');

  // Changed once more, and sent as well.
  await press('own.move_change');
  await ready();
  assert.equal(await page.evaluate(() => window.workshop.S.file.note), 'Up to shoulder height.');
  await passed();
  await page.locator('#openSend').click();
  await page.locator('#mine').check({ force: true });
  await page.locator('#by').fill('Eva');
  await picture('ready-to-send');
  await page.locator('#doSend').click();
  await top.waitFor();
  await page.waitForTimeout(500);
  const box = (await records(page)).find(r => r.id === 'outbox').body.list;
  assert.equal(box.length, 1);
  assert.equal(box[0].message.movement.by, 'Eva');
  assert.deepEqual(box[0].message.movement, (await kept()).move);
  assert.ok(new TextEncoder().encode(JSON.stringify(box[0].message.movement)).length <= 8000);

  // Removed, with undo.
  assert.equal((await top.getByText(mine.name).count()) > 0, true, 'the exercise opens by itself');
  await press('own.move_remove');
  await page.waitForTimeout(100);
  assert.equal((await kept()).move, undefined);
  await press('undo');
  await page.waitForTimeout(100);
  assert.ok((await kept()).move);
  await saw('own.move_shown');
  await look('after-undo');
  // One that does not pass is never shown, whatever it says about itself.
  await toExercise(crooked.name);
  await page.getByText(words('own.move_checking')).waitFor();
  await page.getByText(words('own.move_refused')).waitFor({ timeout: 120_000 });
  await look('refused');
};

export const WORKSHOP = {
  "workshop: a movement of one's own is made, checked, shown and sent": [{ storage }, steps('en')],
  'workshop in Czech, dark, on a small phone': [{ storage, locale: 'cs-CZ', dark: true, width: 340, height: 640 }, steps('cs')],
};
