// Taking Turns: three people at one bar, from the start to the friend's own phone.
import assert from 'node:assert/strict';
import { hall } from './hall.mjs';
import { at, init, lastCopied, rec, records, visit } from './share.mjs';

const HOUR = 36e5;
const set = (kg, n, more = {}) => ({ kg, n, done: 1, ...more });
const past = (id, items) => ({
  id,
  name: 'Before',
  start: Date.now() - 50 * HOUR,
  end: Date.now() - 49 * HOUR,
  gym: 'hall',
  items,
});
const three = (kg, n, more) => [set(kg, n, more), set(kg, n, more), set(kg, n, more)];
const storage = Object.fromEntries([
  rec('settings', 'me', { gymId: 'hall', bands: [{ id: 'g', name: 'Green one', dot: 'green', kg: 20 }], ask: 'last' }),
  rec('shared_gym', 'hall', hall()),
  rec('template', 't1', {
    id: 't1',
    name: 'Chest and back',
    made: 1,
    items: [
      { ex: 'bench-press', sets: 3 },
      { ex: 'pull-up', sets: 3 },
    ],
  }),
  rec('workout', 'w0aaaaaaaa', past('w0aaaaaaaa', [{ id: 'a', ex: 'bench-press', sets: three(80, 8, { bar: 20 }) }])),
  rec('buddy', 'petr', {
    id: 'petr',
    name: 'Zdislav',
    at: Date.now() - 49 * HOUR,
    past: [
      past('p0aaaaaaaa', [
        { id: 'a', ex: 'bench-press', sets: three(50, 8, { bar: 20 }) },
        { id: 'b', ex: 'pull-up', sets: three(0, 5, { down: true }) },
      ]),
    ],
  }),
]);
const live = async page => (await records(page)).find(r => r.kind === 'live')?.body;
const walk = async x => {
  const { page, top, sheet, press, look, words, back, saw, next, reload } = x;
  const done = async who => {
    const l = await live(page);
    const w = who ? l.together.people.find(p => p.name === who).workout : l.workout;
    return w.items.map(i => i.sets.filter(s => s.done).length);
  };
  const step = async f => {
    await f();
    await page.waitForTimeout(120);
  };
  const main = () => top.locator('.dock .btn.main').first();
  await x.openPlan('Chest and back');
  await look('plan');
  await top.getByRole('button', { name: words('turns') }).click();
  await sheet.getByText('Zdislav').click();
  await sheet.getByRole('textbox').fill('Kunhuta');
  await press('turns.add');
  await look('who');
  await press('turns.start', { n: 3 });
  await look('bench');
  assert.equal(await top.locator('.lanes > li').count(), 3);
  assert.match(await top.locator('.loading').innerText(), /15, 15/);
  // One by one, as the plates change. Kunhuta has no weight yet.
  await step(next);
  assert.equal(await main().innerText(), words('turns.done', { name: 'Zdislav' }));
  assert.match(await top.locator('.loading').innerText(), new RegExp(words('loading.off', { plates: '15' })));
  await look('bench-second');
  await step(next);
  assert.equal(await main().innerText(), words('dock.enter_weight'));
  await main().click();
  for (const k of ['4', '0']) await sheet.locator('.keys').getByRole('button', { name: k, exact: true }).click();
  await press('set');
  await look('bench-third');
  await step(next);
  assert.deepEqual(
    [await done(), await done('Zdislav'), await done('Kunhuta')],
    [
      [1, 0],
      [1, 0],
      [1, 0],
    ],
  );
  // The last one was a mistake: back, and the turn with it.
  await step(() => top.locator('.undo-set').click());
  assert.deepEqual(await done('Kunhuta'), [0, 0]);
  await step(next);
  await top.locator('.loading').click();
  await look('plates');
  await sheet.locator('.menu button').nth(1).click();
  await look('plates-own');
  await sheet.getByRole('button', { name: words('loading.hints_goal'), exact: true }).click();
  await back();
  await look('hint-goal');
  // Everything is still there after the app was closed.
  await reload();
  await press('running.continue', {}, false);
  assert.equal((await live(page)).together.people.length, 2);
  // Whoever leaves keeps the set.
  await top.getByRole('button', { name: words('turns.people', { n: 3 }) }).click();
  await look('people');
  await sheet
    .getByRole('button', { name: words('turns.leaves') })
    .nth(2)
    .click();
  await look('people-left');
  await back();
  for (let k = 0; k < 12 && (await done())[0] + (await done('Zdislav'))[0] < 6; k++) {
    if (await top.locator('.ask').count()) await step(() => top.locator('.answers button').nth(2).click());
    else await step(next);
  }
  await look('question');
  assert.match(await top.locator('.ask').innerText(), /Zdislav|You|Ty/);
  while (await top.locator('.ask').count()) await step(() => top.locator('.answers button').nth(1).click());
  // Pull-ups: nothing changes at the bar, so a whole round at once, each in their own way.
  await look('pull-ups');
  assert.equal(await main().innerText(), words('turns.round_done'));
  assert.match(await top.locator('.lanes').innerText(), new RegExp(words('negatives'), 'i'));
  await step(next);
  assert.deepEqual([(await done())[1], (await done('Zdislav'))[1], (await done('Kunhuta'))[1]], [1, 1, 0]);
  await top.locator('.lane-row', { hasText: 'Zdislav' }).click();
  await look('pull-ups-open');
  await step(() => top.locator('.dock .btn.main').nth(1).click());
  await step(() => press('undo'));
  assert.equal((await done('Zdislav'))[1], 1);
  await step(() => top.locator('.dock .btn.main').nth(1).click());
  await look('round-question');
  while (await top.locator('.ask').count()) await step(() => top.locator('.answers button').nth(3).click());
  await look('all-done');
  await main().click();
  await saw('hand.others');
  await look('summary');
  // Only the owner's sets are in the owner's history.
  const all = await records(page);
  const mine = all.filter(r => r.kind === 'workout' && r.body).map(r => r.body);
  assert.equal(mine.length, 2);
  const now = mine.find(w => w.id !== 'w0aaaaaaaa');
  assert.ok(now.items.every(i => i.sets.every(s => !s.down)));
  assert.doesNotMatch(JSON.stringify(mine), /Zdislav|Kunhuta/);
  assert.ok(all.filter(r => r.kind === 'buddy').every(r => !r.unsent && !r.rev));
  await top.locator('.line', { hasText: 'Zdislav' }).click();
  await look('hand');
  await sheet.locator('svg.qr').waitFor();
  await sheet.locator('.pair .btn').first().click();
  const link = await lastCopied(page);
  assert.doesNotMatch(Buffer.from(link.split('#')[1].slice(2, -4), 'base64url').toString(), /Zdislav|Kunhuta/);
  await back();

  // The friend: nothing is saved before a yes, the same code twice is one workout.
  await visit(page, at(page, link));
  await look('take');
  assert.match(await top.innerText(), new RegExp(words('take.overlaps', { time: '' }).split(/,|\./)[0]));
  assert.equal((await records(page)).filter(r => r.kind === 'workout' && r.body).length, 2);
  await press('take.add');
  await look('taken');
  await visit(page, at(page, link));
  await saw('take.have');
  assert.equal(await top.getByRole('button', { name: words('take.add') }).count(), 0);
  const got = (await records(page)).filter(r => r.kind === 'workout' && r.body).map(r => r.body);
  assert.equal(got.length, 3);
  const theirs = got.find(w => ![now.id, 'w0aaaaaaaa'].includes(w.id));
  assert.deepEqual(
    theirs.items.map(i => i.sets.map(s => [s.kg, !!s.down])),
    [
      [
        [50, false],
        [50, false],
        [50, false],
      ],
      [
        [0, true],
        [0, true],
        [0, true],
      ],
    ],
  );
  await back();
  await x.tab('you');
  await press('turns', {}, false);
  await look('buddies');
  await top.locator('.link.danger').first().click();
  assert.equal(await top.locator('section').count(), 1);
  await press('undo');
  assert.equal(await top.locator('section').count(), 2);
};
export const TURNS = {
  'taking turns: three people, one phone, and a friend takes the sets home': [{ init, storage }, walk],
  'taking turns in Czech, dark, on a small phone': [
    { init, storage, dark: true, width: 320, height: 640, locale: 'cs-CZ' },
    walk,
  ],
};
