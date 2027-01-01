// A template goes to a friend by link and comes out on another phone.
import assert from 'node:assert/strict';

export const rec = (kind, id, body) => [`svalo:${kind}/${id}`, JSON.stringify({ kind, id, v: 1, body })];
const gym = rec('gym', 'house', {
  id: 'house',
  name: 'Garage',
  answers: { barbell: 'here', rack: 'here', bench: 'here', 'leg-press': 'gone', 'pull-up-bar': 'here' },
  bars: [{ id: 'x', part: 'barbell', kg: 20 }],
  empty: {},
  ratio: {},
});
const template = rec('template', 't1', {
  id: 't1',
  name: 'Legs & more',
  made: 1,
  items: [
    { ex: 'back-squat', sets: 4, target: { n: [5, 8], kg: [60, 70] }, coach: 'Careful with the knee' },
    { ex: 'leg-press', sets: 3, ss: 'q', target: { n: [10, 12] } },
    { ex: 'pull-up~grip:wide', sets: 2, ss: 'q' },
  ],
});
const day = Date.now() - 4 * 864e5;
const before = rec('workout', 'w1', {
  id: 'w1',
  name: 'Push',
  start: day,
  end: day + 36e5,
  gym: 'house',
  items: [{ id: 'a', ex: 'bench-press', sets: [8, 8, 7].map(n => ({ kg: 70, n, rir: 2, done: 1 })) }],
});
/** Keeps what the page puts on the clipboard. */
export const init = () => {
  window.copied = [];
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async s => void window.copied.push(s) } });
};
export const lastCopied = page => page.evaluate(() => window.copied.at(-1));
export const at = (page, link) => {
  const { origin } = new URL(page.url());
  return origin + link.slice(link.indexOf('/t#'));
};
/** Opens an address in the same tab as if the page was opened with it. */
export const visit = async (page, to) => {
  await page.goto('about:blank');
  await page.goto(to);
  await page.locator('.layer:not(.below) .screen').waitFor();
};
/** What is saved on the phone. */
export const records = page =>
  page.evaluate(
    () =>
      new Promise((done, fail) => {
        const open = indexedDB.open('svalo');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const all = db.transaction(db.objectStoreNames[0]).objectStore(db.objectStoreNames[0]).getAll();
          all.onsuccess = () => {
            db.close();
            done(all.result);
          };
        };
      }),
  );
const templates = async page =>
  (await records(page))
    .filter(r => r.kind === 'template' && r.body)
    .map(r => r.body)
    .sort((a, b) => a.made - b.made);

const pushed = Object.fromEntries([gym, before, rec('settings', 'me', { gymId: 'house' })]);
/** Pasted, asked, chosen, planned for today and started. */
const inWords =
  squat =>
  async ({ page, top, press, tab, look, words, saw, sheet, back }) => {
    await tab('library');
    await press('link.paste');
    await sheet
      .locator('textarea')
      .fill('Monday\n- Bench press 3x8 50 kg, elbows in\n- Flat DB something 3x10\n- Zorgle 2x5\n- Pull-up 3x6\n- stretch a bit');
    await look('pasted');
    await press('link.open');
    await saw('received.written');
    await look('written');
    const use = top.getByRole('button', { name: words('ai.use') });
    assert.ok(await use.isDisabled(), 'nothing goes on while something is unclear');
    // The second question first: it is left out. The other gets an exercise of the whole list.
    await top.locator('.question').nth(1).getByText(words('received.leave_out')).click();
    await top.locator('.question').getByText(words('received.other'), { exact: true }).click();
    await top.locator('input[type="search"], input').first().fill('back squat');
    await look('pick');
    await top.getByRole('button', { name: words('pick.swap_to', { what: squat }), exact: true }).click();
    await top.locator('.two-weights').first().waitFor();
    await look('two-weights');
    const [plan, own] = await top.locator('.two-weights button').all();
    assert.equal(await plan.getAttribute('aria-pressed'), 'true');
    await own.click();
    assert.equal(await own.getAttribute('aria-pressed'), 'true');
    await plan.click();
    await use.click();
    assert.match(await top.innerText(), /elbows in/);
    await look('today');
    assert.deepEqual(await templates(page), []);
    await back();
    await tab('home');
    assert.match(await top.locator('.today li').first().innerText(), new RegExp(`Monday\\s+${words('home.planned')}`));
    await look('home');
    await press('home.start_now', { name: 'Monday' });
    await look('started');
    const live = (await records(page)).find(r => r.kind === 'live').body;
    assert.deepEqual(
      live.workout.items[0].sets.map(q => q.kg),
      [50, 50, 50],
    );
    assert.equal(live.workout.items.length, 3);
  };

/** A plan for a week, pasted as an AI writes it: a template for each day that stays on. */
const aWeek = async ({ page, top, press, tab, look, words, sheet, back }) => {
  await tab('library');
  await press('link.paste');
  await sheet
    .locator('textarea')
    .fill(
      "Here's a 4-day plan:\n\n## **Day 1: Push (Chest, Shoulders, Triceps)**\n\n| Exercise | Sets | Reps | Weight | Rest |\n|---|---|---|---|---|\n| Bench Press | 4 | 6-8 | 50 kg | 3 min |\n| Overhead Press | 3 | 8-10 | 30 kg | 2 min |\n| Triceps Pushdown | 3 | 10-12 | | 90 s |\n\n## **Day 2: Pull (Back, Biceps)**\n\n1. **Deadlift** – 3 sets × 5 reps\n2. **Flat DB something** – 3 sets × 10 reps\n3. **Pull-Up** – 3-4 sets × 6 reps\n\n## **Day 3: Legs**\n\n- Leg press 3x10\n- Farmers walk 3x40 m\n- Zorgle 2x5\n\n## **Day 4: Full body**\n\n- Back squat 5x5\n- Plank 3x45 sec\n\n### Tips\n- Rest well.",
    );
  await press('link.open');
  const days = top.locator('.day');
  await days.nth(3).waitFor();
  assert.equal(await days.count(), 4);
  await look('week');
  const add = top.locator('.dock .btn.main');
  assert.ok(await add.isDisabled(), 'nothing goes on while something is unclear');
  await top.locator('.dock .link').click();
  await page.waitForTimeout(150);
  await look('week-question');
  await days.nth(1).locator('.question').getByText(words('received.other'), { exact: true }).click();
  await top.locator('input').first().fill('barbell row');
  await top.locator('.rows button').first().waitFor();
  await back();
  await days.nth(1).locator('.question').getByText(words('received.leave_out')).click();
  // The day with the other question stays out, and its question with it.
  await days.nth(2).locator('input').click();
  assert.equal(await days.nth(2).locator('.question, .rows').count(), 0);
  await page.waitForTimeout(100);
  await look('week-ready');
  await top.locator('main').evaluate(m => m.scrollTo(0, m.scrollHeight));
  await look('week-end');
  await add.click();
  await page.waitForTimeout(150);
  await look('added');
  const made = await templates(page);
  assert.deepEqual(
    made.map(o => [o.name, o.items.length]),
    [
      ['Day 1: Push (Chest, Shoulders, Triceps)', 3],
      ['Day 2: Pull (Back, Biceps)', 2],
      ['Day 4: Full body', 2],
    ],
  );
  // The same in one link. It goes on to the installed app as it came.
  await visit(page, `${new URL(page.url()).origin}/t#Push;Dip_3x8;;Legs;Squat_5x5`);
  assert.equal(await top.locator('.day').count(), 2);
  await look('link');
  await press('invite.copy_link');
  assert.match(await lastCopied(page), /\/t#Push;Dip_3x8;;Legs;Squat_5x5$/);
};

/** What an AI proposes by the connector: its weight counts until the person taps their own. The server is played here, as docs/api.md has it. */
const proposed = async x => {
  const { page, top, press, look } = x;
  const items = [
    { ex: 'bench-press', sets: 3, target: { n: [8, 8], kg: [50, 50] } },
    { ex: 'pull-up', sets: 3, target: { n: [5, 5] } },
  ];
  const one = {
    id: 'p1',
    from: 'An AI',
    at: Date.now(),
    state: 'open',
    kind: 'workout',
    name: 'Light day',
    gym: 'house',
    items,
    reason: 'Rest.',
  };
  await page.context().route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname.replace('/api', '');
    if (path === '/sync')
      return route.fulfill({
        json: { v: 1, results: [], records: [], gyms: [], cursor: '1', more: false, resend: false, notices: 0, proposals: 1 },
      });
    if (path === '/proposals') return route.fulfill({ json: { proposals: [one] } });
    if (path === '/proposals/p1/accept') return route.fulfill({ json: {} });
    return route.fulfill({ status: 404, json: { error: { code: 'not_found', message: '' } } });
  });
  await x.reload();
  await page.locator('.badge').first().click();
  await page.getByText('Light day').first().click();
  await top.locator('.two-weights').waitFor();
  assert.equal(await top.locator('.two-weights').count(), 1, 'only where there is something to choose');
  await look('proposal');
  await top.locator('.two-weights button').nth(1).click();
  await look('own');
  await press('ai.use');
  await page.getByText(x.words('plan.add')).waitFor();
  await top.locator('.dock .btn.main').first().click();
  await page.waitForTimeout(200);
  const live = (await records(page)).find(r => r.kind === 'live').body;
  assert.ok(
    live.workout.items[0].sets.every(q => q.kg >= 70),
    'the own weight was chosen',
  );
};
/** Findings of 28 December: a new key stands in a frame of its own, and is gone with its connection. Friends says what it is for. */
const keyMade = async x => {
  const { page, top, press, look, saw, tab, words } = x;
  let keys = [];
  await page.context().route('**/api/**', route => {
    const q = route.request();
    const what = `${q.method()} ${new URL(q.url()).pathname.replace('/api', '')}`;
    if (what === 'POST /ai/keys') {
      keys = [{ id: 'k1', name: q.postDataJSON().name, kind: 'key', history: false, created: 1, used: null }];
      return route.fulfill({ json: { id: 'k1', key: 'made-up-key' } });
    }
    if (what === 'DELETE /ai/k1') keys = [];
    const json = {
      'GET /ai': { url: 'https://svalo.example/mcp', connections: keys },
      'GET /friends': { sharing: true, friends: [] },
      'GET /proposals': { proposals: [] },
    }[what.replace('DELETE /ai/k1', 'GET /proposals').replace('PATCH', 'GET')];
    return route.fulfill(json ? { json } : { status: 404, json: { error: { code: 'not_found', message: '' } } });
  });
  await tab('you');
  await press('ai', {}, false);
  await saw('ai.address');
  await look('new-key');
  const copy = top.getByRole('button', { name: words('ai.copy_key') });
  await top.locator('input[type=text]').fill('Laptop');
  await press('ai.make_key');
  await copy.waitFor();
  await look('made');
  await press('remove_what', { what: 'Laptop' });
  await copy.waitFor({ state: 'detached' });
  await saw('ai.key_name');
  await tab('you');
  await look('you');
  await press('friends', {}, false);
  await page.waitForTimeout(300);
  await saw('friends.none');
  await look('friends');
};
const signed = Object.fromEntries([
  rec('account', 'me', { me: { id: 'me', name: 'Eva', passkeys: [], devices: [] }, cursor: null, notices: 0, proposals: 1 }),
]);

export const SHARE = {
  "an AI's weight and the own one in a proposal": [{ init, storage: { ...pushed, ...signed } }, proposed],
  'a key for an AI is made and removed, and Friends without friends': [
    {
      init,
      width: 340,
      dark: true,
      locale: 'sk-SK',
      storage: Object.fromEntries([
        rec('account', 'me', {
          me: { id: 'me', name: 'Eva', passkeys: [], devices: [] },
          cursor: null,
          notices: 0,
          proposals: 0,
          friends: { sharing: true, friends: [] },
        }),
      ]),
    },
    keyMade,
  ],
  'a template is sent by link, with weights and instructions only when switched on': [
    { init, storage: Object.fromEntries([gym, template, rec('settings', 'me', { gymId: 'house' })]) },
    async ({ page, top, sheet, press, tab, look, words, back }) => {
      await tab('library');
      await top.getByText('Legs & more').click();
      await press('send');
      await look('send');
      await press('invite.copy_link');
      const plain = await lastCopied(page);
      const read = link => Buffer.from(link.split('#')[1].slice(1, -4), 'base64url').toString();
      assert.equal(read(plain), 'Legs & more\nback-squat|4||5-8\nleg-press|3|a|10-12\npull-up~grip:wide|2|a');
      await sheet.getByRole('switch', { name: words('send.kg') }).click({ force: true });
      await sheet.getByRole('switch', { name: words('send.words') }).click({ force: true });
      await look('send-all');
      assert.match(await sheet.innerText(), /Careful with the knee/);
      await press('invite.copy_link');
      const all = await lastCopied(page);
      assert.match(read(all), /back-squat\|4\|\|5-8\|60-70\|Careful with the knee/);
      await press('send.qr');
      await sheet.locator('svg.qr').scrollIntoViewIfNeeded();
      await page.locator('.toast').waitFor({ state: 'detached' });
      await look('qr');
      await back();
      await back();

      // The friend: nothing is saved before the tap, and nothing of the link stays in the address.
      await visit(page, at(page, all));
      await look('received-again');
      assert.match(await top.innerText(), new RegExp(words('received.have')));
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).hash, '/');
      assert.equal((await templates(page)).length, 1);
      await visit(page, at(page, plain));
      await look('received');
      assert.doesNotMatch(await top.innerText(), new RegExp(`Careful|60|${words('received.have')}`));
      assert.match(await top.innerText(), /Garage/);
      await top.locator('.warn-text .link').first().click();
      await top.locator('.rows .name').first().click();
      await page.locator('.figure canvas').waitFor();
      await back();
      await press('received.add');
      await page.waitForTimeout(100);
      const [, added] = await templates(page);
      assert.equal(added.items.length, 3);
      assert.notEqual(added.items[1].ex, 'leg-press', 'the swap is saved');
      assert.notEqual(added.id, 't1');
      await look('added');
      await press('undo');
      await page.waitForTimeout(100);
      assert.equal((await templates(page)).length, 1);
    },
  ],
  "a sender's words stand beside the exercise, never as the coach's": [
    { init, storage: Object.fromEntries([gym, template, rec('settings', 'me', { gymId: 'house' })]) },
    async ({ page, top, press, tab, words, look, next, sheet }) => {
      await tab('library');
      await top.getByText('Legs & more').click();
      await press('send');
      await sheet.getByRole('switch', { name: words('send.words') }).click({ force: true });
      await press('invite.copy_link');
      const link = await lastCopied(page);
      await visit(page, at(page, link));
      await press('received.add');
      await page.waitForTimeout(100);
      const [, o] = await templates(page);
      assert.deepEqual(o.said, { 'back-squat': 'Careful with the knee' });
      assert.doesNotMatch(JSON.stringify(o.items), /coach|Careful/);
      const says = words('said', { text: 'Careful with the knee' });
      await top.locator('.rows .pick').last().click();
      await next();
      assert.ok((await top.locator('.advice').innerText()).includes(says));
      await look('in-the-workout');
      // A link that comes in the middle of a workout leaves it alone.
      await visit(page, at(page, link));
      await press('received.again');
      await page.waitForTimeout(100);
      assert.equal((await templates(page)).length, 3);
      assert.ok((await records(page)).some(r => r.kind === 'live' && r.body));
    },
  ],
  'a workout in words asks what is unclear, waits on Home and starts with the weight that was chosen': [
    { init, storage: pushed },
    inWords('Back squat'),
  ],
  'a workout in words on a small Czech phone in the dark': [
    { init, storage: pushed, locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    inWords('Dřep s osou'),
  ],
  'a pasted week becomes a template for each day that stays on': [{ init, storage: pushed }, aWeek],
  'a pasted week on a small Czech phone in the dark': [
    { init, storage: pushed, locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    aWeek,
  ],
  'a new person opens a link, a bad one stays closed, and an invite does nothing there': [
    { init, locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    async ({ page, top, sheet, press, tab, look, words, saw }) => {
      const { origin } = new URL(page.url());
      const push = '1UHVzaApiZW5jaC1wcmVzc3wzCmRpcHwzIcCc';
      await visit(page, `${origin}/t#${push}`);
      await look('new-person');
      assert.equal(await top.locator('.rows li .warn-text').count(), 0, 'nobody without a gym is told what is missing');
      await visit(page, `${origin}/t#${push.slice(0, -2)}`);
      await saw('link.broken');
      await look('broken');
      await visit(page, `${origin}/t#2abc`);
      await saw('link.newer');
      await look('newer');
      for (const hash of ['join=1abc', 'coach=abc', 'x&join=abc', '']) {
        await visit(page, `${origin}/t#${hash}`);
        assert.equal(await top.locator('.home').count(), 1, `${hash} opened something`);
        assert.equal(new URL(page.url()).hash, '');
      }
      assert.deepEqual(await templates(page), []);
      // Pasted: only what is a template, from any address.
      await tab('library');
      await press('link.paste');
      await sheet.locator('textarea').fill('https://gym.example/#join=abc');
      await press('link.open');
      await saw('link.none');
      await look('nothing-in-it');
      await sheet.locator('textarea').fill(`Mrkni: https://gym.example/t#${push}`);
      await press('link.open');
      await saw('received');
      assert.match(await top.innerText(), /Push/);
      await press('received.add');
      await page.waitForTimeout(100);
      assert.equal((await templates(page)).length, 1);
      assert.match(await top.innerText(), new RegExp(words('tab.library')));
    },
  ],
  "a link inside a chat app's browser is kept whole for the real one": [
    {
      init,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 [FB_IAB/Messenger]',
    },
    async ({ page, top, look, press, words }) => {
      const { origin } = new URL(page.url());
      const to = `${origin}/t#1UHVzaApiZW5jaC1wcmVzc3wzCmRpcHwzIcCc`;
      await visit(page, to);
      await look('inside-a-chat');
      assert.equal(page.url(), to);
      assert.equal(await top.getByRole('button', { name: words('received.add') }).count(), 0);
      await press('invite.copy_link');
      assert.equal(await lastCopied(page), to);
    },
  ],
};
