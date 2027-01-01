// Shared gyms: what others changed, a claim that waits, finding a gym, its address, and the code for the wall.
import assert from 'node:assert/strict';
import { hall } from './hall.mjs';
import { at, init, lastCopied, rec, records, visit } from './share.mjs';
import { HOST, mapFrom, RULES, realMap, TOWN, under } from './tiles.mjs';

const DAY = 864e5;
const ADDRESS = { street: 'Příkladná 12', town: 'Vzorov', country: 'cz' };
const ID = 'made-up-0001';
const gym = (more = {}) => ({
  id: ID,
  name: 'Fitness MadeUp',
  private: false,
  answers: { barbell: 'here', rack: 'here', dumbbells: 'here', 'leg-press': 'here', 'pec-deck': 'here' },
  bars: [{ id: 'x', part: 'barbell', kg: 20 }],
  empty: {},
  ratio: {},
  rev: 1,
  address: ADDRESS,
  ...more,
});
const garage = rec('gym', 'garage-1', gym({ id: 'garage-1', name: 'Garage', private: true, address: undefined, rev: undefined }));
/** Writes over what stands in the fields of an address. A country only when it is not there yet. */
const typed = async ({ top, words }, street, town, country) => {
  const change = top.getByRole('button', { name: words('gym.where_change'), exact: true });
  if (await change.count()) await change.click();
  const field = key => top.getByRole('textbox', { name: words(key), exact: true });
  await field('gym.street').fill(street);
  if (town !== undefined) await field('gym.town').fill(town);
  if (!country) return;
  await top.locator('.country').click();
  await top.locator('.picker input').fill(country);
  await top.locator('.picker .row-main').first().click();
};
/** The middle of the map to a place, as a finger would do it in many steps. */
const closer = async ({ page, top, words }, times = 4) => {
  for (let k = 0; k < times; k++) {
    await top.getByRole('button', { name: words('gym.map_closer') }).click();
    await page.waitForTimeout(500);
  }
};
const account = (owner = true) =>
  rec('account', 'me', {
    me: { id: 'u', name: 'A', owner, passkeys: [], devices: [] },
    cursor: '1',
    notices: 0,
    proposals: 0,
  });
const synced = b => ({
  v: 1,
  records: [],
  gyms: [],
  cursor: '2',
  more: false,
  resend: false,
  notices: 0,
  proposals: 0,
  results: b.changes.map((_, k) => ({ ok: true, rev: k + 1 })),
});
const seeded = (...r) => Object.fromEntries(r);
const gymsOf = async page => (await records(page)).filter(r => /gym$/.test(r.kind) && r.body).map(r => r.body);
/** As in docs/api.md: lists of parts, and nothing where there is nothing. */
const listed = (id, town) => ({
  id,
  rev: 1,
  name: 'Fitness MadeUp',
  address: { ...ADDRESS, town },
  here: Object.keys(gym().answers),
  bars: gym().bars,
});
const list = { v: 1, country: 'cz', at: 1, gyms: [listed(ID, 'Vzorov'), listed('made-up-0002', 'Dolní Kladkovice')] };
/** The part of the server that shows gyms. */
const serving = (page, more = {}) => {
  const asked = [];
  const table = { 'GET /gym-list': { countries: { cz: { n: 2, at: 1 } } }, 'GET /gym-list/cz': list, ...more };
  return page
    .route('**/api/**', async route => {
      const r = route.request();
      const name = `${r.method()} ${new URL(r.url()).pathname.replace('/api', '')}`;
      asked.push(name);
      const a = typeof table[name] === 'function' ? table[name](r.postDataJSON()) : table[name];
      await route.fulfill({
        status: a?.error ? 409 : a ? 200 : 404,
        json: a ?? { error: { code: 'not_found', message: '' } },
      });
    })
    .then(() => asked);
};
const said = {
  doubts: [
    { field: 'part', key: 'pec-deck', to: 'gone', since: Date.now() - 2 * DAY, mine: false },
    { field: 'name', to: 'MadeUp Gym & Spa', since: Date.now(), mine: false },
    { field: 'part', key: 'rack', to: 'gone', since: Date.now(), mine: true },
  ],
  fresh: ['dumbbells'],
  news: [
    { field: 'part', key: 'leg-press', from: null, to: 'here', sure: true },
    { field: 'address', from: { ...ADDRESS, street: 'Stará 1' }, to: ADDRESS, sure: true },
  ],
  kept: [{ field: 'part', key: 'barbell', to: 'here', theirs: 'gone', sure: true }],
};
const changed = async x => {
  const { page, top, sheet, look, press, saw, back, words } = x;
  await look('home');
  await press('gym.changes', { n: 3 }, false);
  await look('changes');
  await sheet
    .locator('li', { hasText: words('gym.address') })
    .getByRole('button')
    .click();
  await press('gym.take_theirs');
  await look('changes-answered');
  await press('done');
  assert.equal(await page.getByText(words('gym.changes', { n: 3 })).count(), 0);
  await top.locator('.gym-line .row-main').click();
  await saw('gym.somebody_says');
  await look('gym');
  await x.unfold();
  await look('equipment');
  await saw('gym.waits');
  await saw('gym.fresh');
  await press('gym.wrong');
  await press('gym.right');
  assert.equal(await page.getByText(words('gym.somebody_says')).count(), 0);
  await look('equipment-answered');
  await top.locator('main').evaluate(e => e.scrollTo(0, e.scrollHeight));
  await look('equipment-end');
  const now = (await gymsOf(page)).find(g => g.id === ID);
  assert.deepEqual(
    [now.name, now.address.street, now.answers.barbell, now.news],
    ['MadeUp Gym & Spa', 'Stará 1', 'gone', undefined],
  );
  await press('gym.closed_for_good');
  await saw('gym.said_closed');
  // One person's word is not "confirmed today".
  await top.locator('.question', { hasText: words('gym.waits') }).waitFor();
  await press('undo');
  await press('gym.address_map', {}, false);
  await look('where');
  await press('gym.where_edit');
  await typed(x, '');
  assert.ok(await top.locator('.dock .btn.main').isDisabled());
  await typed(x, 'Nová 5');
  await look('address');
  await press('save');
  assert.equal((await gymsOf(page)).find(g => g.id === ID).address.street, 'Nová 5');
  await back();
  await press('gym.code', {}, false);
  await look('code');
  await back();
};
const mine = seeded(rec('shared_gym', ID, gym(said)), rec('settings', 'me', { gymId: ID }));

const placed = more => seeded(rec('shared_gym', ID, gym(more)), rec('settings', 'me', { gymId: ID }));
/** The first map: asked once, nothing before the yes, and the address of the gym changed by its pin. */
const mapped = async x => {
  const { page, top, look, press, saw, back, tab, words } = x;
  const asked = await mapFrom(page);
  const refused = await under(page, RULES);
  const now = async () => (await gymsOf(page)).find(g => g.id === ID);
  await tab('gym');
  await saw('gym.no_pin');
  await press('gym.address_map', {}, false);
  await press('gym.where_edit');
  await saw('gym.map_ask');
  await look('map-asks');
  assert.equal(asked.length, 0, 'the map service was asked before the yes');
  await press('gym.map_show');
  // It begins with the country and finds the town of the address by its name.
  await page.waitForFunction(() => document.querySelector('.map-at.middle'));
  await page.waitForTimeout(1500);
  await look('map-town');
  await closer(x);
  // What somebody typed stays until they take the other one.
  await top.locator('.read', { hasText: ADDRESS.street }).waitFor();
  await press('gym.where_take');
  await look('map-read');
  const said = await top.locator('.read b').first().innerText();
  assert.match(said, /^Příkladná \d+ \d+$/);
  await press('save');
  const { at, address } = await now();
  const [lat, lon] = at;
  assert.ok(Math.abs(lat - TOWN[0]) < 0.001 && Math.abs(lon - TOWN[1]) < 0.001, `${lat}, ${lon}`);
  assert.match(String(lat), /^\d+\.\d{1,4}$/);
  assert.deepEqual(address, { street: said, town: 'Vzorov', country: 'cz' });
  await page.waitForFunction(() => document.querySelector('.map-at:not(.middle)'));
  await look('map-set');
  // Moved by a finger's way: the pin goes along, and so does what the map says.
  await press('gym.where_edit');
  await page.waitForFunction(() => document.querySelector('.map-at.middle'));
  await page.waitForTimeout(800);
  const box = await top.locator('.map-box').boundingBox();
  await page.mouse.move(box.x + 200, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 100, { steps: 6 });
  await page.waitForTimeout(200);
  await page.mouse.up();
  await page.waitForTimeout(600);
  await press('save');
  assert.ok((await now()).at[1] > lon + 0.0001, 'the pin did not follow the map');
  assert.equal((await now()).address.street, said, 'the address changes only when somebody says so');
  assert.ok(asked.length > 1);
  for (const a of asked) {
    assert.ok(a.url.startsWith(`${HOST}/planet`), a.url);
    assert.equal(a.headers.referer, undefined);
    assert.equal(a.headers.cookie, undefined);
  }
  assert.equal(await page.evaluate(() => window.hurt), undefined, 'words of the service became a part of the page');
  const n = asked.length;
  await tab('you');
  await tab('gym');
  await press('gym.address_map', {}, false);
  await page.waitForFunction(() => document.querySelector('.map-at:not(.middle)'));
  assert.equal(await top.getByText(words('gym.map_ask')).count(), 0, 'asked twice');
  assert.ok(asked.length > n);
  assert.deepEqual(refused, []);
  // Taken back in Settings: no map, and not one more question to the service.
  await back();
  const last = asked.length;
  await back();
  await tab('you');
  await press('settings', {}, false);
  await press('data', {}, false);
  await look('map-settings');
  await top.getByText(words('settings.maps')).click();
  assert.equal(await top.getByText(words('settings.maps')).count(), 0);
  while (!(await page.locator('nav button').count())) await back();
  await tab('gym');
  await press('gym.address_map', {}, false);
  await saw('gym.map_ask');
  await page.waitForTimeout(500);
  assert.equal(asked.length, last);
};
/** A new gym from the map of all: found there, looked at, and one added where none is. */
const LISTED = { ...listed(ID, 'Vzorov'), at: [TOWN[0] + 0.002, TOWN[1] + 0.002] };
const added = async x => {
  const { page, top, sheet, look, press, saw, back } = x;
  let sent;
  const tiles = await mapFrom(page);
  await serving(page, {
    'POST /sync': synced,
    'GET /gym-list': { countries: { cz: { n: 2, at: 1 }, sk: { n: 1, at: 1 }, zz: { n: 1, at: 1 } } },
    'GET /gym-list/sk': {
      ...list,
      country: 'sk',
      gyms: [{ ...listed('made-up-0004'), name: 'Kladka', address: { street: 'Vzorová 1', town: 'Vzorovce', country: 'sk' } }],
    },
    'GET /gym-list/cz': { ...list, gyms: [LISTED, listed('made-up-0002', 'Dolní Kladkovice')] },
    // One without an address stands in no country, and is found all the same.
    'GET /gym-list/zz': { ...list, country: 'zz', gyms: [{ ...listed('made-up-0003'), name: 'Železárna', address: undefined }] },
    'POST /gyms': b => {
      sent = b.gym;
      return { ...b.gym, rev: 1, removed: false };
    },
  });
  await press('choose');
  await press('gyms.find');
  await top.locator('.rows li').first().waitFor();
  await look('find-asks');
  assert.equal(tiles.length, 0, 'no map before the yes');
  await press('gym.map_show');
  await page.waitForFunction(() => document.querySelector('.map[aria-busy=false]'));
  await page.waitForTimeout(1200);
  await saw('find.no_pin');
  await top.locator('.rows li button', { hasText: 'Železárna' }).waitFor();
  await look('find-map');
  // The gym in the middle of all that are known is the one with a pin.
  const box = await top.locator('.map-box').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await press('gym.is_there_open');
  await look('found');
  await back();
  await page.waitForFunction(() => document.querySelector('.map[aria-busy=false]'));
  await page.waitForTimeout(800);
  await press('find.large');
  await page.waitForTimeout(400);
  await look('find-large');
  await press('find.small');
  // In another country, and found without choosing that one first.
  await top.getByRole('searchbox').fill('kladka');
  await top.locator('.rows li button', { hasText: 'Vzorovce' }).waitFor();
  await top.getByRole('searchbox').fill('praha');
  await top.locator('.town').first().click();
  await page.waitForTimeout(500);
  await saw('find.none_here');
  await top.getByRole('searchbox').fill('');
  await press('find.add_here');
  await page.waitForFunction(() => document.querySelector('.map-at.middle'));
  await look('where');
  assert.ok(await top.locator('.dock .btn.main').isDisabled(), 'a place nobody looked at closely');
  await top.locator('.map-find input').fill('praha');
  await top.locator('.town').first().click();
  await back();
  await sheet.or(top).first().waitFor();
  await top.locator('.rows li button', { hasText: 'Dolní Kladkovice' }).waitFor();
  assert.equal(sent, undefined);
};
/** A new gym in the made-up town, from the pin to the page of the gym. */
const pinned = async x => {
  const { page, top, sheet, look, press, saw } = x;
  let sent;
  await mapFrom(page);
  await serving(page, {
    'POST /sync': synced,
    'POST /gyms': b => {
      sent = b.gym;
      return { ...b.gym, rev: 1, removed: false };
    },
  });
  await x.tab('gym');
  await press('gym.change');
  await press('gyms.add');
  await press('gym.map_show');
  await page.waitForFunction(() => document.querySelector('.map-at.middle'));
  await page.waitForTimeout(1200);
  await closer(x, 3);
  await page.waitForTimeout(600);
  // A hundred metres from a gym that is known the question is whether it is that one.
  await saw('gym.is_there', { gym: 'Fitness MadeUp' });
  await look('is-there');
  const box = await top.locator('.map-box').boundingBox();
  for (let k = 0; k < 3; k++) {
    await page.mouse.move(box.x + 300, box.y + 150);
    await page.mouse.down();
    await page.mouse.move(box.x + 40, box.y + 150, { steps: 6 });
    await page.waitForTimeout(200);
    await page.mouse.up();
    await page.waitForTimeout(500);
  }
  const street = await top.locator('.read b').first().innerText();
  assert.match(street, /^Příkladná \d+( \d+)?$/);
  await look('read');
  await press('gym.where_next');
  await sheet.getByText(`${street}, Vzorov`).waitFor();
  await sheet.getByRole('textbox').fill('Železárna');
  await look('name');
  await press('gym.add');
  await top.getByText(`${street}, Vzorov`).first().waitFor();
  await look('added');
  assert.deepEqual([sent.name, sent.address, sent.private], ['Železárna', { street, town: 'Vzorov', country: 'cz' }, false]);
  assert.ok(sent.at[1] > TOWN[1]);
};

/** A street with its number, typed into the search or as an address: the pin and the address go together. */
const searched = async x => {
  const { page, top, sheet, look, press, saw, words } = x;
  let sent;
  await mapFrom(page);
  await serving(page, {
    'POST /sync': synced,
    'POST /gyms': b => {
      sent = b.gym;
      return { ...b.gym, rev: 1, removed: false };
    },
  });
  await x.tab('gym');
  await press('gyms.add');
  await press('gym.map_show');
  await page.waitForFunction(() => document.querySelector('.map-at.middle'));
  const field = top.locator('.map-find input');
  // Nobody is left in front of an empty screen.
  await field.fill('Zelezarna');
  await saw('gym.where_unknown');
  await look('unknown');
  await field.fill('prikladna 9 93, brno');
  await top.locator('.spot').first().waitFor();
  await look('street');
  await top.locator('.spot').first().click();
  await page.waitForTimeout(900);
  await top.locator('.read b', { hasText: 'Příkladná 9 93' }).waitFor();
  assert.equal(await top.getByText(words('gym.pin_missing')).count(), 0);
  await look('house');
  // An address typed by hand that is somewhere else: nobody moves the pin without being asked.
  await typed(x, 'Příkladná 3 87', 'Brno');
  await saw('gym.where_elsewhere');
  await look('elsewhere');
  await press('gym.where_go');
  await top.getByText(words('gym.where_elsewhere')).waitFor({ state: 'detached' });
  await page.waitForTimeout(700);
  await press('gym.where_next');
  // What the map did not know was the name.
  assert.equal(await sheet.getByRole('textbox').inputValue(), 'Zelezarna');
  await sheet.getByRole('textbox').fill('Železárna');
  await press('gym.add');
  await top.getByText('Příkladná 3 87, Brno').first().waitFor();
  assert.deepEqual(sent.address, { street: 'Příkladná 3 87', town: 'Brno', country: 'cz' });
  // House 87 stands at 49.1965, on the street called 3 and not on the 9.
  assert.ok(Math.abs(sent.at[0] - 49.1965) < 0.0012, `the pin is at ${sent.at}`);
};
/** REAL_FIND="<street and number, town>" npm run test:ui 'real search' */
const reallySearched = async x => {
  const { page, top, look, press } = x;
  await realMap(page);
  await serving(page, { 'POST /sync': synced });
  await x.tab('gym');
  await press('gyms.add');
  await press('gym.map_show');
  await page.waitForFunction(() => document.querySelector('.map-at.middle'), null, { timeout: 30_000 });
  const field = top.locator('.map-find input');
  await field.fill('Fitness');
  await page.waitForTimeout(6000);
  await look('name');
  await field.fill(process.env.REAL_FIND);
  await top.locator('.spot').first().waitFor({ timeout: 40_000 });
  await look('found');
  await top.locator('.spot').first().click();
  await page.waitForTimeout(8000);
  await look('there');
  await press('gym.where_next');
  await page.waitForTimeout(500);
  await look('name-it');
};
/** Typed without going close on the map: the map goes there, so the gym gets its pin. */
const typedOnly = async x => {
  const { page, top, look, press, saw } = x;
  await mapFrom(page);
  await serving(page, { 'POST /sync': synced });
  await x.tab('gym');
  await press('gyms.add');
  await press('gym.map_show');
  await page.waitForFunction(() => document.querySelector('.map-at.middle'));
  await page.waitForTimeout(800);
  await press('gym.where_type');
  await typed(x, 'Nikde 5', 'Brno', 'Cze');
  await saw('gym.pin_missing');
  await look('no-pin');
  await typed(x, 'Příkladná 9 500', 'Brno');
  // The street without the house: said, and only a moved pin counts.
  await saw('gym.pin_house');
  await look('which-house');
  await typed(x, 'Příkladná 9 93', 'Brno');
  await page.waitForTimeout(2200);
  assert.equal(await top.locator('main p.dim').count(), 0, 'the pin is there');
  await look('pin-there');
};

/** Only when asked for, because it needs the real service: REAL_MAP="Brno" npm run test:ui 'real map' */
const real = process.env.REAL_MAP;
const inTown = placed({ address: { ...ADDRESS, town: real } });
const really = async ({ page, top, look, press, tab, words }) => {
  const asked = await realMap(page);
  await tab('gym');
  await press('gym.address_map', {}, false);
  await press('gym.where_edit');
  await press('gym.map_show');
  await page.waitForFunction(() => document.querySelector('.map-at.middle'), null, { timeout: 30_000 });
  await page.waitForTimeout(4000);
  await look('town');
  for (const name of ['streets', 'houses', 'door']) {
    for (let k = 0; k < 2; k++) {
      await top.getByRole('button', { name: words('gym.map_closer') }).click();
      await page.waitForTimeout(600);
    }
    await page.waitForTimeout(3000);
    await look(name);
  }
  console.log(await top.locator('main').innerText());
  console.log(`${asked.length} pieces, ${(asked.reduce((n, [, size]) => n + size, 0) / 1024).toFixed(0)} KB unpacked`);
};

export const GYMS = {
  'map of a gym: a website whose rules do not name the map service yet': [
    { storage: mine },
    async ({ page, press, saw, tab }) => {
      const asked = await mapFrom(page);
      const refused = await under(page, RULES.replace(` ${HOST}`, ''));
      await tab('gym');
      await press('gym.address_map', {}, false);
      await press('gym.where_edit');
      await press('gym.map_show');
      await saw('gym.map_failed');
      assert.ok(refused.length > 0);
      assert.equal(asked.length, 0);
    },
  ],
  ...(real && {
    'real map': [{ storage: inTown }, really],
    'real map in Czech, dark': [{ storage: inTown, locale: 'cs-CZ', dark: true }, really],
  }),
  'map of a gym: asked once, and a pin set by hand': [{ storage: mine }, mapped],
  'map of a gym in Czech, dark, on a small phone': [
    { storage: mine, locale: 'cs-CZ', dark: true, width: 320, height: 568 },
    mapped,
  ],
  ...(process.env.REAL_FIND && {
    'real search': [{ storage: seeded(account()), locale: 'sk-SK', width: 400, height: 869 }, reallySearched],
  }),
  'a gym is searched for by street, number and name': [{ storage: seeded(account()) }, searched],
  'a gym searched for in Czech, dark, on a small phone': [
    { storage: seeded(account()), locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    searched,
  ],
  'a typed address brings the pin along': [{ storage: seeded(account()) }, typedOnly],
  'find a gym on the map, and what is without a pin stands below': [{ storage: seeded(account()), locale: 'cs-CZ' }, added],
  'the same in Czech, dark, on a small phone': [
    { storage: seeded(account()), locale: 'cs-CZ', dark: true, width: 340, height: 600 },
    added,
  ],
  'a new gym: the address is read from the pin': [
    { storage: seeded(rec('shared_gym', ID, gym({ at: TOWN })), rec('settings', 'me', { gymId: ID }), account()) },
    pinned,
  ],
  'a new gym in Czech, dark, on a small phone': [
    {
      storage: seeded(rec('shared_gym', ID, gym({ at: TOWN })), rec('settings', 'me', { gymId: ID }), account()),
      locale: 'cs-CZ',
      dark: true,
      width: 340,
      height: 640,
    },
    pinned,
  ],
  'map of a gym: without a connection it says why, and the map app stays': [
    { storage: mine },
    async x => {
      const { page, look, press, saw, tab } = x;
      await tab('gym');
      await press('gym.address_map', {}, false);
      await press('gym.where_edit');
      await press('gym.map_show');
      await saw('gym.map_failed');
      await look('map-failed');
      // Without a map the address can still be typed.
      await typed(x, 'Nová 5');
      await mapFrom(page);
      await press('invite.again');
      await page.waitForFunction(() => document.querySelector('.map-at.middle'));
    },
  ],
  'map of a gym: somebody else puts the pin elsewhere, and the service names another host': [
    {
      storage: placed({
        at: TOWN,
        doubts: [{ field: 'at', to: [TOWN[0] + 0.0006, TOWN[1] + 0.0008], since: Date.now() - DAY, mine: false }],
      }),
    },
    async ({ page, top, look, press, saw, back, tab, words }) => {
      const asked = await mapFrom(page);
      await tab('gym');
      await saw('gym.somebody_says');
      await press('gym.pin_look');
      await press('gym.map_show');
      await page.waitForFunction(() => document.querySelectorAll('.map-at').length === 2);
      await saw('gym.pin_other');
      await page.waitForTimeout(500);
      await look('map-other-pin');
      await press('gym.right');
      assert.deepEqual((await gymsOf(page)).find(g => g.id === ID).at, [TOWN[0] + 0.0006, TOWN[1] + 0.0008]);
      assert.equal(await top.getByText(words('gym.pin_other')).count(), 0);
      await back();
      const elsewhere = [];
      page.on('request', r => r.url().includes('elsewhere') && elsewhere.push(r.url()));
      await page.context().unroute(`${HOST}/**`);
      await mapFrom(page, { more: { tiles: ['https://elsewhere.example/{z}/{x}/{y}.pbf'] } });
      await press('gym.address_map', {}, false);
      await saw('gym.map_failed');
      assert.deepEqual(elsewhere, []);
      assert.ok(asked.length);
    },
  ],
  'shared gym: a phone without a map app says so and offers a page': [
    { storage: mine, userAgent: 'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36' },
    async ({ page, top, look, press, saw, tab, words }) => {
      await tab('gym');
      await press('gym.address_map', {}, false);
      const map = top.locator('a', { hasText: words('gym.map_app') });
      assert.match(await map.getAttribute('href'), /^geo:0,0\?q=/);
      await page.evaluate(() => {
        window.open = url => (window.opened = url);
        // No app takes it here, and the test must not wait for one.
        addEventListener('click', e => e.target.closest('a[href^="geo:"]') && e.preventDefault());
      });
      await map.click();
      await page.evaluate(() => dispatchEvent(new Event('blur')));
      await page.waitForTimeout(1800);
      assert.equal(await page.getByText(words('gym.no_map')).count(), 0, 'an app came to the front');
      await map.click();
      await saw('gym.no_map');
      await look('no-map');
      await press('gym.map_web');
      assert.match(await page.evaluate(() => window.opened), /^https:\/\/www\.openstreetmap\.org\/search/);
    },
  ],
  'shared gym: changes by others are told, answered and taken back': [{ storage: mine }, changed],
  'shared gym: the same in Czech, dark and narrow': [{ storage: mine, dark: true, locale: 'cs-CZ', width: 340 }, changed],
  'shared gym: found in the list of a country, asked for only after a tap': [
    { dark: true },
    async ({ page, top, look, press, saw, back }) => {
      const asked = await serving(page);
      await press('choose');
      await press('gyms.find');
      await look('before');
      assert.deepEqual(asked, [], 'nothing is asked before the tap');
      await press('find.show');
      await top.locator('.country').waitFor();
      // The phone says en-GB, which has no gyms here, so the only country with some is taken.
      await top.locator('.rows li').nth(1).waitFor();
      await look('list');
      await top.locator('input[type=search]').fill('kladkovice');
      assert.equal(await top.locator('.rows li').count(), 1);
      await top.locator('input[type=search]').fill('xyz');
      await saw('find.nothing');
      await top.locator('input[type=search]').fill('vzorov priklad');
      await top.locator('.rows li button').click();
      await look('gym');
      await back();
      assert.equal(await top.locator('input[type=search]').inputValue(), 'vzorov priklad', 'Back leads to the same list');
      await top.locator('.rows li button').click();
      await press('gym.train_here');
      await saw('gym.train_here_now', { gym: 'Fitness MadeUp' });
      await look('home');
      const got = (await gymsOf(page)).find(g => g.id === ID);
      assert.deepEqual([got.private, got.listed.country], [false, 'cz']);
      await press('undo');
      assert.ok(!(await gymsOf(page)).some(g => g.id === ID));
      assert.deepEqual(asked, ['GET /gym-list', 'GET /gym-list/cz']);
    },
  ],
  'shared gym: the list goes with the person who asked for it': [
    {
      storage: seeded(
        rec('settings', 'me', { gymId: 'hall' }),
        rec('shared_gym', 'hall', hall()),
        rec('account', 'me', {
          me: { id: 'u', name: 'A', owner: false, passkeys: [], devices: [] },
          cursor: '1',
          notices: 0,
          proposals: 0,
        }),
      ),
    },
    async ({ page, top, press, tab, saw }) => {
      await serving(page, { 'POST /signout': {} });
      const find = async () => {
        await tab('gym');
        await press('gym.change');
        await press('gyms.find');
      };
      await find();
      await top.locator('.rows li').first().waitFor();
      await tab('you');
      await press('account', {}, false);
      await press('account.sign_out');
      await press('account.out_keep', { n: 0 });
      // Perhaps with another server from now on, so nobody picks a gym of the last one.
      await find();
      await saw('find.what');
    },
  ],
  'shared gym: a server without a list, or with none for strangers, says so': [
    { locale: 'cs-CZ', width: 340 },
    async ({ page, look, press, saw }) => {
      await page.route('**/api/**', r => r.fulfill({ status: 401, json: { error: { code: 'signed_out', message: '' } } }));
      await press('choose');
      await press('gyms.find');
      await press('find.show');
      await saw('error.list_closed');
      await look('closed');
      await press('gyms.add');
      await look('add');
    },
  ],
  'shared gym: the code of a private gym makes a copy on another phone': [
    { init, storage: seeded(garage, rec('settings', 'me', { gymId: 'garage-1' })) },
    async ({ page, top, look, press, saw }) => {
      await top.locator('.gym-line .row-main').click();
      await press('gym.code', {}, false);
      await look('code');
      await press('invite.copy_link');
      const link = await lastCopied(page);
      assert.match(link, /\/t#g1[\w-]+$/);
      assert.ok(!Buffer.from(link.split('#g1')[1], 'base64url').toString().includes('garage-1'), 'the id stays here');
      await visit(page, at(page, link));
      await look('received');
      await press('gym.train_here');
      await saw('gym.train_here_now', { gym: 'Garage' });
      const all = (await gymsOf(page)).filter(g => g.name === 'Garage');
      assert.deepEqual(
        all.map(g => g.private),
        [true, true],
      );
      assert.notEqual(all[0].id, all[1].id);
      assert.equal(new URL(page.url()).pathname, '/');
      await visit(page, at(page, `${link.slice(0, -2)}AA`));
      await saw('link.broken');
    },
  ],
  'shared gym: sharing asks for the address and shows the one that is there': [
    {
      storage: seeded(
        garage,
        rec('settings', 'me', { gymId: 'garage-1' }),
        rec('account', 'me', {
          me: { id: 'u', name: 'A', owner: true, passkeys: [], devices: [] },
          cursor: '1',
          notices: 0,
          proposals: 0,
        }),
      ),
    },
    async x => {
      const { page, top, sheet, look, press, saw, words } = x;
      const same = [{ id: ID, name: 'Fitness MadeUp', address: ADDRESS }];
      const asked = await serving(page, {
        'POST /sync': b => ({
          v: 1,
          records: [],
          gyms: [],
          cursor: '2',
          more: false,
          resend: false,
          notices: 0,
          proposals: 0,
          results: b.changes.map((_, k) => ({ ok: true, rev: k + 1 })),
        }),
        'POST /gyms': b =>
          b.anyway ? { ...b.gym, rev: 1, removed: false } : { error: { code: 'conflict', message: '', now: { same } } },
        [`GET /gyms/${ID}`]: { ...gym(), removed: false },
      });
      await top.locator('.gym-line .row-main').click();
      await press('gym.share');
      await look('share');
      assert.ok(await top.locator('.dock .btn.main').isDisabled());
      await typed(x, 'Příkladná 12', 'Vzorov', 'Cze');
      await press('gym.share');
      await saw('gym.is_it');
      await look('is-it');
      await top.locator('.rows').getByText('Fitness MadeUp').click();
      await top.getByRole('heading', { name: 'Fitness MadeUp' }).waitFor();
      await look('theirs');
      assert.ok(
        (await gymsOf(page)).some(g => g.name === 'Garage' && g.private),
        'the own one stays private',
      );
      assert.equal(asked.filter(n => n === 'POST /gyms').length, 1);
      await press('gym.change');
      await sheet.getByText('Garage').click();
      await press('gym.share');
      await typed(x, 'Příkladná 12', 'Vzorov', 'Cze');
      await press('gym.share');
      await press('gym.is_another');
      await top.getByText(`Příkladná 12, Vzorov\u00a0· ${words('gym.shared')}`).waitFor();
      await look('shared');
    },
  ],
  'the equipment changes in a second window while the list of exercises is open in the first': [
    { storage: seeded(garage, rec('settings', 'me', { gymId: 'garage-1' })) },
    async ({ page, top, look, tab, press }) => {
      await tab('library');
      await press('exercises');
      await top.getByRole('searchbox').fill('leg press');
      const row = part => top.locator(`${part} b`).getByText('Leg press', { exact: true });
      await row('.rows:not(.off)').waitFor();
      const other = await page.context().newPage();
      await other.goto(page.url());
      await other.locator('.gym-line .row-main').click();
      await other.locator('details').first().waitFor();
      await other.evaluate(() => {
        for (const o of document.querySelectorAll('details')) o.open = true;
      });
      const machine = other.getByRole('switch', { name: 'Leg press', exact: true });
      await machine.click({ force: true });
      await row('.rows.off').waitFor();
      await look('gone-meanwhile');
      // What comes back moves nothing in the list on the screen. The next question finds it.
      await machine.click({ force: true });
      await other.waitForTimeout(200);
      await row('.rows.off').waitFor();
      await top.getByRole('searchbox').fill('press leg');
      await row('.rows:not(.off)').waitFor();
      await look('here-again');
    },
  ],
  'shared gym: one at somebody’s home has no address, and an address comes off': [
    {
      storage: seeded(
        garage,
        rec('settings', 'me', { gymId: 'garage-1' }),
        rec('account', 'me', {
          me: { id: 'u', name: 'A', owner: true, passkeys: [], devices: [] },
          cursor: '1',
          notices: 0,
          proposals: 0,
        }),
      ),
    },
    async x => {
      const { page, top, look, press, saw, words } = x;
      let shared;
      const asked = await serving(page, {
        'GET /gym-list': { countries: {}, open: true },
        'POST /sync': b => ({
          v: 1,
          records: [],
          gyms: [],
          cursor: '2',
          more: false,
          resend: false,
          notices: 0,
          proposals: 0,
          results: b.changes.map((_, k) => ({ ok: true, rev: k + 1 })),
        }),
        'POST /gyms': b => {
          shared = b.gym;
          return { ...b.gym, rev: 1, removed: false, mayHide: true };
        },
      });
      await top.locator('.gym-line .row-main').click();
      await press('gym.share');
      await saw('gym.address_open');
      await top.getByRole('switch', { name: words('gym.home_switch') }).click({ force: true });
      await saw('gym.home_what');
      assert.equal(await top.locator('main input[type=text], .country').count(), 0);
      await look('home');
      await press('gym.share');
      await saw('gym.at_home');
      await look('home-shared');
      assert.ok(shared.home && !shared.address && !shared.place);
      assert.ok(asked.includes('POST /gyms'));
      // Not a home after all, and then one again.
      await press('gym.address_map', {}, false);
      await typed(x, 'Příkladná 12', 'Vzorov', 'Cze');
      await press('save');
      const now = async () => (await gymsOf(page)).find(g => g.home || g.address);
      assert.equal((await now()).address.town, 'Vzorov');
      assert.equal((await now()).home, undefined);
      await press('gym.address_map', {}, false);
      await press('gym.where_edit');
      await look('address-off');
      await press('gym.address_hide');
      await saw('gym.address_off');
      assert.deepEqual([(await now()).home, (await now()).address], [true, undefined]);
      await press('undo');
      assert.equal((await now()).address.town, 'Vzorov');
    },
  ],
};
