// The app against the real server program, with two people, passkeys, a coach and an AI:
//   npm run test:server <path to svalo-server, default ../server/target/debug/svalo-server>
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scratch } from '../scratch.mjs';
import { stored } from '../stored.mjs';
import { addHall, hall } from './hall.mjs';
import { mapFrom, TOWN } from './tiles.mjs';
import { open } from './use.mjs';

/** What a back squat was filled with. tests/madeup.test.mjs keeps this in step with src/history/sample.ts. */
const TRIAL = [
  [100, 8],
  [100, 8],
  [100, 7],
  [100, 7],
];

const root = fileURLToPath(new URL('../..', import.meta.url));
const bin = resolve(process.argv[2] ?? join(root, '../server/target/debug/svalo-server'));
const dir = scratch('server-');
const port = 8197;
const origin = `http://localhost:${port}`;
const env = {
  ...process.env,
  SVALO_ORIGIN: origin,
  SVALO_DB: join(dir, 's.db'),
  SVALO_LISTEN: `127.0.0.1:${port}`,
  SVALO_WEB: join(root, process.env.DIST ?? 'dist'),
};
// The list of gyms is open to everybody, as on a public server.
env.SVALO_GYM_LIST = 'on';
const server = spawn(bin, [], { env, stdio: ['ignore', 'inherit', 'inherit'] });
const wait = ms => new Promise(f => setTimeout(f, ms));
for (let i = 0; i < 100 && !(await fetch(`${origin}/api/health`).catch(() => null))?.ok; i++) await wait(100);
addHall(env.SVALO_DB);

/** A phone whose fingerprint reader always says yes. */
async function person(name, o = {}) {
  const x = await open(name, { port, ...o });
  const c = await x.page.context().newCDPSession(x.page);
  await c.send('WebAuthn.enable');
  const { authenticatorId } = await c.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  /** Whether the finger is the right one. */
  const reader = isUserVerified => c.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified });
  return { ...x, reader };
}
async function join1(x, link, name) {
  await x.page.goto(link);
  await x.page.getByPlaceholder(x.words('account.your_name')).fill(name);
  await x.look('invited');
  await x.press('account.create');
  await x.saw('gyms.hello', { name });
  await x.look('joined');
  // The app brings no gym along: the first one of this server is found, although it has no address.
  await x.press('gyms.find');
  await x.top.locator('.rows li button', { hasText: 'Iron Hall' }).click();
  await x.press('gym.train_here');
  assert.equal(new URL(x.page.url()).hash, '');
}
const settle = async x => {
  await wait(3600); // the app sends 3 s after a change
  await x.page.waitForLoadState('networkidle');
};
const train = async (x, kg) => {
  await x.tab('home');
  await x.begin(1);
  await x.top.locator('button.value').first().click();
  for (const k of String(kg)) await x.page.locator('.keys button', { hasText: k }).first().click();
  await x.sheet.locator('.btn.main').click();
  await x.next();
  await x.press('finish.short');
  await wait(200);
  if (await x.sheet.count()) await x.press('finish.save', { n: 1 }); // everything ticked: no question
  await wait(200);
};
const log = async (x, kg) => {
  await train(x, kg);
  await x.press('template.save_as');
  await x.look('template-name');
  await x.sheet.locator('input').first().fill('Our plan');
  await x.press('save');
  await x.next();
};
const setting = async (x, key) => {
  await x.tab('you');
  if (key === 'load.open') await x.press('files', {}, false);
  if (key === 'feedback') await x.press('help', {}, false);
  if (key !== 'load.open') await x.press(key, {}, false);
  await wait(300);
};
const home = async x => {
  await x.tab('home');
  await wait(100);
};

/** Hevy and friends as the app expects them from the server. */
const hevy = { sent: [], key: null, unsure: ['taken', 'lost'], keys: [] };
async function pretend(x) {
  const at = Date.UTC(2026, 10, 3, 17);
  const set = (weight_kg, reps) => ({ type: 'normal', weight_kg, reps, distance_meters: null, duration_seconds: null, rpe: 8 });
  const names = ['Squat (Barbell)', 'Bench Press (Barbell)', 'Pull Up'];
  const exercise = (k, ...sets) => ({ title: names[k], exercise_template_id: `T${k}`, superset_id: null, sets });
  const theirs = [0, 1].map(k => ({
    id: `h${k}`,
    title: `Hevy ${k + 1}`,
    start_time: new Date(at + k * 864e5).toISOString(),
    end_time: new Date(at + k * 864e5 + 36e5).toISOString(),
    exercises: [exercise(k, set(60, 8), set(60, 8)), exercise(2, set(0, 6))],
  }));
  const one = new Date();
  const today = `${one.getFullYear()}-${String(one.getMonth() + 1).padStart(2, '0')}-${String(one.getDate()).padStart(2, '0')}`;
  let sharing = false;
  await x.page.context().route(/\/api\/(hevy|friends)/, async route => {
    const q = route.request();
    const url = new URL(q.url());
    const path = url.pathname.replace('/api', '');
    const body = q.postDataJSON?.() ?? null;
    const say = o => route.fulfill({ json: o });
    if (path === '/friends') {
      if (body) sharing = body.sharing;
      return say({ sharing, friends: sharing ? [{ id: 'p', name: 'Petr', days: [today, '2026-12-01'] }] : [] });
    }
    if (path === '/hevy') {
      if (q.method() === 'PUT') hevy.key = body.key;
      if (q.method() === 'DELETE') hevy.key = null;
      return say({ connected: !!hevy.key });
    }
    if (path === '/hevy/exercises')
      return say({ page: 1, page_count: 1, exercise_templates: names.map((title, k) => ({ id: `T${k}`, title })) });
    if (path === '/hevy/events') {
      const events = theirs.slice(2).map(workout => ({ type: 'updated', workout }));
      return say({ page: 1, page_count: 1, events });
    }
    if (q.method() === 'POST') {
      hevy.keys.push(q.headers()['idempotency-key']);
      const unsure = hevy.unsure.shift();
      const doubt = () => route.fulfill({ status: 502, json: { error: { code: 'hevy_unsure', message: '' } } });
      if (unsure === 'lost') return doubt();
      const id = `s${hevy.sent.length}`;
      hevy.sent.push(body.workout);
      theirs.push({
        ...body.workout,
        id,
        exercises: body.workout.exercises.map(e => ({ ...e, title: names[Number(e.exercise_template_id[1])] })),
      });
      return unsure ? doubt() : say({ workout: [{ id }] });
    }
    const page = Number(url.searchParams.get('page'));
    return say({ page, page_count: Math.ceil(theirs.length / 2), workouts: theirs.slice(2 * page - 2, 2 * page) });
  });
  await x.page.reload();
  await wait(1200);
}

const phones = [];
/** Workouts in History since December 2026, which holds the made-up one below. History shows one month at a time. */
async function logged(x) {
  const now = new Date();
  let n = 0;
  await x.tab('history');
  for (let k = (now.getFullYear() - 2026) * 12 + now.getMonth() - 11; k >= 0; k--) {
    n += await x.top.locator('.rows .row-main').count();
    if (k) await x.press('history.earlier');
  }
  return n;
}
try {
  // Done with the made-up weights that an earlier build filled in. It looks like any other workout.
  const set = (kg, n) => ({ kg, n, done: 1 });
  const trial = {
    id: 'trial',
    name: 'Trial',
    start: Date.UTC(2026, 11, 24, 6),
    end: Date.UTC(2026, 11, 24, 7),
    gym: 'hall',
    items: [{ id: 't1', ex: 'back-squat', sets: TRIAL.map(([kg, n]) => set(kg, n)) }],
  };
  const old = {
    v: 1,
    settings: { bodyKg: 82 },
    mine: [trial],
    templates: [],
    gyms: [hall()],
    gymId: 'hall',
    draft: null,
    live: null,
  };
  const eva = await person('eva', { storage: stored(old) });
  phones.push(eva);
  // Workouts from before the account stay, and go along to the server.
  await train(eva, 20);
  await eva.next();
  await eva.page.goto('about:blank');
  await join1(eva, execFileSync(bin, ['invite', '--owner'], { env }).toString().trim(), 'Eva');
  await setting(eva, 'account');
  await eva.look('account');
  await home(eva);
  assert.equal(await logged(eva), 2);
  await setting(eva, 'account');
  console.log('ok  joined with an invite link and a passkey');

  // ---- a second device with a code
  await eva.press('account.add_device');
  await eva.page.locator('.give .code').waitFor();
  await eva.look('device-code');
  const code = await eva.page.locator('.give .code').innerText();
  const tablet = await open('tablet', { port });
  phones.push(tablet);
  await setting(tablet, 'account');
  await tablet.page.locator('input.code').fill('ABCD-EFGH');
  await tablet.top.locator('.btn.wide').click();
  await tablet.saw('error.code');
  await tablet.look('wrong-code');
  await tablet.page.locator('input.code').fill(code.toLowerCase());
  await tablet.top.locator('.btn.wide').click();
  await tablet.saw('account.devices');
  await tablet.look('paired');
  await home(tablet);

  // ---- a made-up workout that reached the server, removed on one device
  const card = x => x.top.locator('.card-row', { hasText: x.words('madeup.look') });
  await card(tablet).click();
  await tablet.look('made-up');
  const tick = tablet.top.locator('.rows .pick');
  assert.equal(await tick.count(), 1, 'the real workout is not in question');
  assert.equal(await tick.getAttribute('aria-pressed'), 'false', 'nothing unsure is ticked');
  await tick.click();
  await tablet.next();
  await wait(200);
  await tablet.look('made-up-removed');
  assert.equal(await card(tablet).count(), 0);
  await tablet.press('undo');
  await card(tablet).click();
  await tablet.top.locator('.rows .pick').click();
  await tablet.next();
  await settle(tablet);
  await eva.press('account.sync');
  await wait(500);
  await home(eva);
  await eva.tab('home');
  assert.equal(await card(eva).count(), 0, 'gone on the other device too');
  assert.equal(await logged(eva), 1);
  // Shown made-up workouts stay on the device: a new one would have none of them.
  console.log('ok  a made-up workout on the server is found, removed everywhere, and nothing else is touched');
  await home(eva);
  await log(eva, 35);
  await settle(eva);
  await setting(tablet, 'account');
  await tablet.press('account.sync');
  await wait(500);
  await home(tablet);
  assert.equal(await logged(tablet), 2);
  await tablet.tab('library');
  await tablet.page.getByText('Our plan').waitFor();
  console.log('ok  a second device with a code has the workout and the template');

  // ---- own bands, added on two devices before either has heard of the other's
  const bands = async who => {
    await setting(who, 'band.mine');
  };
  const addBand = async (who, name) => {
    await who.page.context().setOffline(true);
    await bands(who);
    await who.press('band.add');
    await who.sheet.getByRole('textbox').first().fill(name);
    await who.press('save');
    await home(who);
  };
  await addBand(eva, 'Green one');
  await addBand(tablet, 'Red one');
  for (const who of [eva, tablet, eva]) {
    await who.page.context().setOffline(false);
    await setting(who, 'account');
    await who.press('account.sync');
    await wait(500);
    await home(who);
  }
  for (const who of [eva, tablet]) {
    await bands(who);
    const names = await who.top.locator('.sortable .row-main b').allInnerTexts();
    assert.deepEqual(names.map(n => n.trim()).sort(), ['Green one', 'Red one']);
    await home(who);
  }
  assert.equal(await logged(eva), 2, 'the workouts are untouched');
  console.log('ok  bands added on two devices without a connection are on both');

  // ---- a second person, and a shared gym
  await setting(eva, 'account');
  await eva.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const links = [];
  for (const [n, key] of ['account.make_link', 'invite.another', 'invite.another'].entries()) {
    await eva.press(key);
    await eva.saw('invite.link', { n: n + 1 });
    await eva.top
      .locator('.invites li')
      .nth(n)
      .getByRole('button', { name: eva.words('invite.copy') })
      .click();
    await wait(100);
    links.push(await eva.page.evaluate(() => navigator.clipboard.readText()));
  }
  assert.equal(new Set(links).size, 3);
  await eva.look('invites');
  await home(eva);
  await setting(eva, 'account');
  assert.equal(await eva.top.locator('.invites li').count(), 3, 'still there after leaving the screen');
  await home(eva);
  const [plain, second] = links.map(l => l.split('&')[0]);

  // Inside a chat app: no account there, but the way out, with the invite still in the address
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  const inside = await person('inside', { userAgent: `${IPHONE} Mobile/15E148`, locale: 'cs-CZ', width: 340 });
  phones.push(inside);
  await inside.page.goto(`${plain}&gift=xmas`);
  await inside.saw('invite.gift_from', { who: 'Eva' });
  await inside.saw('invite.elsewhere', { browser: 'Safari' });
  assert.equal(await inside.top.locator('.whole-link').inputValue(), `${plain}&gift=xmas`);
  assert.equal(inside.page.url(), `${plain}&gift=xmas`);
  await inside.look('inside-a-chat-app');

  const ANDROID =
    'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
  const adam = await person('adam', { userAgent: ANDROID });
  phones.push(adam);
  let apk = { status: 404, body: 'not found' };
  await adam.page.context().route('**/svalo-app.json', r => r.fulfill(apk));
  // The fingerprint window closed: the way to another browser, and then it works after all.
  await adam.reader(false);
  await adam.page.goto(`${plain}&gift=xmas`);
  await adam.saw('invite.gift_from', { who: 'Eva' });
  await adam.page.getByPlaceholder(adam.words('account.your_name')).fill('Adam');
  await adam.press('account.create');
  await adam.saw('invite.stuck');
  await adam.look('passkey-closed');
  await adam.reader(true);
  await join1(adam, `${plain}&gift=xmas`, 'Adam');
  assert.equal(await adam.page.getByText('Our plan').count(), 0, 'nothing of anybody else');
  assert.equal(await adam.page.getByText(adam.words('app.android')).count(), 0, 'no file yet, no offer');

  // The same link once more, on another phone
  await inside.page.goto('about:blank');
  await inside.page.goto(plain);
  await inside.saw('invite.gone');
  await inside.look('used-link');
  await inside.press('invite.without');
  await inside.saw('home.start_empty');
  assert.equal(new URL(inside.page.url()).hash, '');
  // An iPhone too old to translate passkeys itself
  const ola = await person('ola', {
    userAgent: `${IPHONE} Version/17.6 Mobile/15E148 Safari/604.1`,
    init: () => {
      delete PublicKeyCredential.parseCreationOptionsFromJSON;
      delete PublicKeyCredential.parseRequestOptionsFromJSON;
      delete PublicKeyCredential.prototype.toJSON;
    },
  });
  phones.push(ola);
  await join1(ola, second, 'Ola');
  await ola.press('app.iphone', {}, false);
  await ola.look('home-screen');
  console.log('ok  three invites, a gift, a chat app, a used link, a closed passkey window and an older iPhone');

  // ---- the Android app, once the file is there
  apk = {
    json: {
      id: 'app.svalo.custom',
      versionName: '1.1.50',
      versionCode: 50,
      size: 6_200_000,
      sha256: '0'.repeat(64),
      date: '2026-12-24',
    },
  };
  await adam.page.reload();
  await adam.press('app.android', {}, false);
  await adam.press('app.make_code');
  await adam.top.locator('.code').waitFor();
  await adam.look('android-app');
  assert.equal(await adam.top.locator('a[download]').getAttribute('href'), '/svalo-app.apk');
  await home(adam);
  await adam.press('app.hide');
  assert.equal(await adam.page.getByText(adam.words('app.android')).count(), 0);
  await adam.press('app.hide'); // the offer of a spare key
  assert.equal(await adam.page.getByText(adam.words('spare.offer')).count(), 0);
  await adam.tab('home');
  await adam.tab('you');
  await adam.look('you');
  await adam.press('help', {}, false);
  await adam.saw('app.android');
  await home(adam);
  console.log('ok  the Android app is offered only when its file is there, with a code for the same account');
  // The app brings no gym along. Whoever has an account finds the first one of the server, also without an address.
  for (const x of [adam, eva]) {
    await x.tab('gym');
    if (!(await x.top.locator('details').count())) {
      await x.press('gyms.find');
      await x.top.locator('.rows li button', { hasText: 'Iron Hall' }).click();
      await x.press('gym.train_here');
      await settle(x);
      await x.tab('gym');
    }
    await x.unfold();
  }
  // One that is there as well is a change for everybody at once. That one is gone would wait for a second person.
  await adam.top.locator('.parts li input[role=switch]:not(:checked)').first().click({ force: true });
  await settle(adam);
  await eva.press('gym.log', {}, false).catch(async () => {
    await eva.top.locator('button.line').last().click();
  });
  await eva.page.getByText('Adam', { exact: false }).first().waitFor();
  await eva.look('gym-changes');
  await home(eva);
  console.log("ok  somebody else's tick in the shared gym shows with their name");

  // ---- a gym that looks after itself: one person's word waits for a second one
  const inGym = async (x, f) => {
    await x.tab('gym');
    await x.unfold();
    await f(x);
    await settle(x);
  };
  const said = async (x, key) => {
    await x.page.reload();
    await x.page.locator('.screen').first().waitFor();
    await settle(x);
    await x.tab('gym');
    await x.saw(key);
  };
  await inGym(eva, x => x.stands('Leg press', false));
  await eva.saw('gym.waits');
  await said(adam, 'gym.somebody_says');
  await adam.look('gym-doubt');
  assert.match(await adam.top.locator('.question').innerText(), /Leg press: Not here/);
  await adam.press('gym.wrong');
  await settle(adam);
  // Eva said something else, so hers stays until she decides.
  await eva.page.reload();
  await eva.page.locator('.screen').first().waitFor();
  await settle(eva);
  await eva.tab('home');
  // Adam's tick from before, and the machine.
  await eva.press('gym.changes', { n: 2 }, false);
  await eva.look('gym-hers');
  await eva.press('gym.take_theirs');
  await eva.press('done');
  await inGym(adam, x => x.stands('Leg press', false));
  await said(eva, 'gym.somebody_says');
  await eva.press('gym.right');
  await settle(eva);
  const api = (x, path) => x.page.evaluate(p => fetch(`/api${p}`).then(r => r.json()), path);
  const there = await api(eva, '/gyms/hall');
  assert.deepEqual([there.answers['leg-press'], there.doubts], ['gone', undefined], 'two people said so');
  console.log('ok  a machine one person calls gone waits, the other one disagrees or confirms');
  const country = async x => {
    await x.top.locator('.country').click();
    await x.top.locator('.picker input').fill('Cze');
    await x.top.locator('.picker .row-main').first().click();
  };
  const type = async (x, street) => {
    const field = key => x.top.getByRole('textbox', { name: x.words(key), exact: true });
    await field('gym.street').fill(street);
    await field('gym.town').fill('Vzorov');
    await country(x);
  };
  /** The page where the address of the gym changes. */
  const where = async x => {
    const line = x.top.getByRole('button', { name: x.words('gym.address_map') });
    if (await line.count()) await line.first().click();
    if (await x.top.getByRole('button', { name: x.words('gym.where_edit') }).count()) await x.press('gym.where_edit');
  };
  // Adam adds a gym with an address, a stranger without an account finds it and Eva gets its code.
  await adam.tab('gym');
  await adam.press('gym.change');
  for (const name of ['Fitness MadeUp', 'Double']) {
    await adam.press('gyms.add');
    await type(adam, 'Příkladná 12');
    await adam.press('gym.where_next');
    await adam.sheet.locator('input').first().fill(name);
    await adam.press('gym.add');
    if (name === 'Double') break;
    await adam.top.getByText('Příkladná 12, Vzorov').first().waitFor();
    await adam.press('gym.change');
  }
  await adam.saw('gym.is_it');
  await adam.look('gym-is-it');
  await adam.sheet.getByText('Fitness MadeUp').click();
  await settle(adam);
  let listed = null;
  for (let k = 0; k < 70 && !listed; k++) {
    listed = await fetch(`${origin}/api/gym-list/cz`).then(r => (r.ok ? r.json() : null));
    if (!listed?.gyms?.length) listed = null;
    if (!listed) await wait(1000);
  }
  assert.deepEqual(listed.gyms[0].here, ['rest-unknown'], 'nobody said what it has, and everybody hears just that');
  const stranger = await person('stranger');
  phones.push(stranger);
  await stranger.press('choose');
  await stranger.press('gyms.find');
  await stranger.press('find.show');
  await stranger.top.locator('.rows li button').first().click();
  await stranger.look('gym-found');
  await stranger.press('gym.train_here');
  await stranger.saw('gym.train_here_now', { gym: 'Fitness MadeUp' });
  const [canDo] = (await stranger.top.locator('.gym-line').innerText()).match(/\d{3}/) ?? [0];
  assert.ok(Number(canDo) > 400, `nothing is held back while nobody knows what is there, not ${canDo} exercises`);
  await stranger.browser.close();
  await eva.tab('home');
  await eva.press('change');
  await eva.press('gyms.find');
  // Signed in, she sees gyms without an address too, so there are two lists to choose from.
  await country(eva);
  await eva.top.locator('.rows li button', { hasText: 'Fitness MadeUp' }).click();
  await eva.press('gym.train_here');
  await settle(eva);
  await eva.tab('home');
  await eva.press('change');
  await eva.sheet.getByText('Iron Hall').first().click();
  await adam.tab('home');
  await adam.press('change');
  await adam.sheet.getByText('Iron Hall').first().click();
  await settle(eva);
  console.log('ok  a gym shared with its address is found in the list, also without an account, and not added twice');
  // An address comes off at once for the owner of the server and for whoever added the gym, for others it waits.
  const strangersSee = async name =>
    (await fetch(`${origin}/api/gym-list/cz`).then(async r => (r.ok ? (await r.json()).gyms : []))).some(g => g.name === name);
  const address = async (x, name) => {
    await x.tab('home');
    await x.press('change');
    await x.sheet.getByText(name).first().click();
    await x.tab('gym');
    await where(x);
    await settle(x);
  };
  const idOf = (x, name) =>
    x.page.evaluate(async n => {
      const all = await Promise.all(
        ['cz', 'zz'].map(c => fetch(`/api/gym-list/${c}`).then(r => (r.ok ? r.json() : { gyms: [] }))),
      );
      return all.flatMap(l => l.gyms).find(g => g.name === n)?.id;
    }, name);
  const madeUp = await idOf(adam, 'Fitness MadeUp');
  await address(eva, 'Fitness MadeUp');
  await eva.press('gym.address_hide');
  await eva.saw('gym.address_off');
  await settle(eva);
  const hidden = await api(adam, `/gyms/${madeUp}`);
  assert.deepEqual([hidden.home, hidden.address ?? null, hidden.place || null], [true, null, null]);
  assert.ok(!JSON.stringify(await api(adam, `/gyms/${madeUp}/edits`)).includes('Příkladná'), 'nor in the history');
  assert.ok(!(await strangersSee('Fitness MadeUp')));
  await address(adam, 'Fitness MadeUp');
  await type(adam, 'Příkladná 14');
  await adam.press('save');
  await settle(adam);
  const again = await api(adam, `/gyms/${madeUp}`);
  assert.deepEqual([again.home, again.address?.street], [undefined, 'Příkladná 14'], 'who added it can give it one again');
  await mapFrom(adam.page);
  await where(adam);
  await adam.press('gym.map_show');
  await adam.page.waitForFunction(() => document.querySelector('.map-at.middle'));
  await adam.page.waitForTimeout(1500);
  for (let k = 0; k < 4; k++) {
    await adam.top.getByRole('button', { name: adam.words('gym.map_closer') }).click();
    await adam.page.waitForTimeout(500);
  }
  await adam.press('save');
  await settle(adam);
  const [lat, lon] = (await api(adam, `/gyms/${madeUp}`)).at;
  assert.ok(Math.abs(lat - TOWN[0]) < 0.001 && Math.abs(lon - TOWN[1]) < 0.001, `the server has the pin at ${lat}, ${lon}`);
  // Adam says it of a gym that Eva added.
  await eva.page.evaluate(
    gym =>
      fetch('/api/gyms', {
        method: 'POST',
        headers: { 'x-svalo': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ gym }),
      }).then(r => {
        if (!r.ok) throw new Error(`${r.status}`);
      }),
    {
      id: 'made-up-villa',
      name: 'Villa',
      private: false,
      address: { street: 'Vzorová 3', town: 'Vzorov', country: 'cz' },
      answers: { rack: 'here' },
      bars: [],
      empty: {},
      ratio: {},
    },
  );
  assert.ok(await strangersSee('Villa'));
  await adam.tab('home');
  await adam.press('change');
  await adam.press('gyms.find');
  await country(adam);
  await adam.top.locator('.rows li button', { hasText: 'Villa' }).click();
  await adam.press('gym.train_here');
  await settle(adam);
  await address(adam, 'Villa');
  await adam.press('gym.address_hide');
  await adam.saw('gym.address_off_waits');
  await settle(adam);
  const villa = await api(eva, '/gyms/made-up-villa');
  assert.deepEqual([villa.home, villa.address?.street], [undefined, 'Vzorová 3'], 'one voice does not take it off');
  assert.ok(!(await strangersSee('Villa')), 'while it waits, strangers do not get the gym');
  await adam.tab('gym');
  await adam.saw('gym.waits');
  await where(adam);
  await adam.look('home-waits');
  await adam.press('gym.not_home');
  await settle(adam);
  assert.ok(await strangersSee('Villa'), 'taken back');
  await adam.top.getByText('Vzorová 3').first().waitFor();
  await where(adam);
  await adam.press('gym.address_hide');
  await settle(adam);
  // The owner reads of it where feedback is read, says no, and the second time yes.
  const reads = async () => {
    await setting(eva, 'feedback');
    await eva.saw('gym.homes_n', { n: 1 });
    await eva.press('feedback.inbox', {}, false);
    await eva.saw('gym.homes');
    await eva.top.getByText('Vzorová 3').waitFor();
  };
  await reads();
  await eva.look('homes');
  await eva.press('gym.not_a_home');
  await settle(eva);
  await eva.top.getByText('Vzorová 3').waitFor({ state: 'detached' });
  assert.ok(await strangersSee('Villa'), 'the owner said no');
  await adam.page.reload();
  await adam.page.locator('.screen').first().waitFor();
  await settle(adam);
  await adam.tab('gym');
  await adam.top.getByText('Vzorová 3').first().waitFor();
  await where(adam);
  await adam.press('gym.address_hide');
  await settle(adam);
  await reads();
  await eva.press('gym.is_home');
  await eva.press('gym.is_home_yes');
  await settle(eva);
  assert.equal((await api(eva, '/gyms/made-up-villa')).home, true);
  await adam.page.reload();
  await adam.page.locator('.screen').first().waitFor();
  await settle(adam);
  await adam.tab('gym');
  await where(adam);
  await adam.saw('gym.home_closed');
  await adam.look('home-closed');
  assert.ok(!(await adam.page.evaluate(() => document.body.textContent)).includes('Vzorová'));
  await adam.page.keyboard.press('Escape');
  // Adam adds one at home from the start.
  await adam.tab('gym');
  await adam.press('gym.change');
  await adam.press('gyms.add');
  await adam.press('gym.where_mine');
  await adam.sheet.locator('input').first().fill('Garage');
  await adam.press('gym.add');
  await adam.press('gym.share');
  await adam.top.locator('label.switch', { hasText: "This is at somebody's home" }).click();
  await adam.saw('gym.home_what');
  await adam.press('gym.share');
  await adam.saw('gym.at_home');
  const named = async x => (await api(x, '/gym-list/zz')).gyms.some(g => g.name === 'Garage' && g.home);
  assert.ok(await named(eva), 'a friend with an account finds it');
  for (const x of [eva, adam]) {
    await x.tab('home');
    await x.press('change');
    await x.sheet.getByText('Iron Hall').first().click();
  }
  await settle(eva);
  await settle(adam);
  console.log("ok  an address comes off at once for whoever added the gym, and a gym at somebody's home never has one");

  // ---- Adam coaches Eva
  await setting(eva, 'coach');
  // Body weight is offered only together with the workouts it stands with.
  const seen = eva.top.locator('.switch', {
    hasText: new RegExp([eva.words('coach.sees_history'), eva.words('coach.sees_weight')].join('|')),
  });
  assert.equal(await seen.count(), 1);
  await seen.first().click();
  await eva.saw('coach.sees_weight');
  await seen.first().click();
  assert.equal(await seen.count(), 1);
  await eva.press('coach.invite');
  await eva.look('coach-link');
  await eva.press('invite.copy_link');
  const pass = await eva.page.evaluate(() => navigator.clipboard.readText());
  await home(eva);
  await adam.page.goto(pass); // the app is open already
  await adam.saw('coach.offer', { who: 'Eva' });
  await adam.look('coach-offer');
  // Some servers leave the equipment out: here a gym with nothing in it is put into the answer.
  await adam.page.route('**/api/coach/clients/*/templates', async r => {
    if (r.request().method() !== 'GET') return r.continue();
    const answer = await r.fetch();
    const body = await answer.json();
    await r.fulfill({
      response: answer,
      json: { ...body, gym: { id: 'empty', name: 'Home', private: true, answers: { 'rest-unknown': 'gone' } } },
    });
  });
  await adam.press('coach.accept');
  await adam.page.getByText('Our plan').first().waitFor();
  await adam.look('client');
  await adam.page.getByText('Our plan').first().click();
  await adam.top.locator('.stepper button').last().click();
  await adam.page.locator('.warn-text').first().waitFor();
  await adam.look('client-plan');
  await adam.page.unroute('**/api/coach/clients/*/templates');
  await adam.next();
  await wait(500);
  await adam.look('client-saved');
  await adam.page.reload();
  await wait(800);
  await adam.tab('library');
  await adam.press('coach.clients');
  await adam.page.getByText('Eva').first().waitFor();
  await adam.look('clients');
  await eva.page.reload();
  await wait(1200);
  await eva.page.locator('.badge').first().click();
  await eva.page.getByText('Adam').first().waitFor();
  await wait(200);
  await eva.look('notices');
  await eva.press('undo');
  await eva.saw('log.undone').catch(() => {});
  await wait(400);
  await eva.look('undone');
  await home(eva);
  console.log('ok  a coach changed a template, the person was told and took it back');

  // ---- the same template changed on both devices of one person, one of them without a connection
  const more = async (x, times) => {
    await x.tab('library');
    await x.page.getByText('Our plan').first().click();
    // A tap on the first exercise opens its sets.
    const first = x.top.locator('.sortable li').first();
    await first.locator('.name').click();
    for (let k = 0; k < times; k++) await first.getByRole('button', { name: x.words('add_set') }).click();
    await x.next();
    await wait(200);
    await home(x);
  };
  const net = tablet.page.context();
  await setting(tablet, 'account');
  await tablet.press('account.sync');
  await wait(500);
  await home(tablet);
  await net.setOffline(true);
  await more(tablet, 2);
  await more(eva, 1);
  await settle(eva);
  await net.setOffline(false);
  await tablet.tab('home');
  await tablet.page.getByText(tablet.words('aside.title', { name: 'Our plan' })).click();
  await tablet.look('two-versions');
  assert.equal(await tablet.sheet.locator('.versus tbody tr').count(), 1);
  const cells = await tablet.sheet.locator('.versus tbody td').allInnerTexts();
  assert.equal(Number.parseInt(cells[0], 10), Number.parseInt(cells[1], 10) + 1, String(cells));
  await tablet.press('aside.take');
  await wait(100);
  assert.equal(await tablet.page.getByText(tablet.words('aside.choose')).count(), 0);
  await tablet.look('version-taken');
  console.log('ok  a template changed on two devices: both versions shown, the other one taken');

  // ---- an exercise Eva made herself is on her other device, and her coach can plan with it
  const make = async (x, name) => {
    await x.tab('library');
    await x.press('exercises');
    await x.top.getByRole('searchbox').fill(name);
    await x.press('own.add');
    await x.top.getByRole('button', { name: x.words('own.load_pair'), exact: true }).click();
    await x.top
      .locator('.chips button')
      .filter({ hasText: x.words('own.load_band') })
      .first()
      .waitFor();
    await x.top.locator('textarea').fill('Only for me: mind the left knee.');
    await x.press('save');
    await x.page.getByText(name).first().waitFor();
    await home(x);
  };
  await make(eva, 'Sled drag');
  await settle(eva);
  await setting(tablet, 'account');
  await tablet.press('account.sync');
  await wait(500);
  await home(tablet);
  await tablet.tab('library');
  await tablet.press('exercises');
  await tablet.top.getByText('Sled drag').first().waitFor();
  await home(tablet);
  await adam.page.reload();
  await wait(800);
  await adam.tab('library');
  await adam.press('coach.clients');
  await adam.page.getByText('Eva').first().click();
  await adam.page.getByText('Our plan').first().click();
  await adam.press('plan.add');
  await adam.top.getByText('Sled drag').first().waitFor();
  await adam.look('client-pick');
  await adam.top.locator('.area .pick').first().click();
  await adam.next();
  await adam.top.getByText('Sled drag').first().waitFor();
  await adam.look('client-plan-own');
  const saving = adam.page.waitForRequest(r => r.method() !== 'GET' && r.url().includes('/api/coach/clients/'));
  await adam.next();
  await wait(500);
  assert.doesNotMatch(await adam.page.locator('#app').innerText(), /left knee/, 'the description is hers');
  await home(adam);
  // The server knows every choice that the app offers: the coach plans with the newest ones, and later an AI does.
  const sent = await saving;
  const NEWEST = ['incline-shrug~body:chest on the bench', 'bodyweight-triceps-extension~body:hands on a bar'];
  /** Puts these into the plan just saved, as the app does. */
  const planned = (base, items) =>
    adam.page.evaluate(
      ([url, body]) =>
        fetch(url, {
          method: 'PUT',
          headers: { 'content-type': 'application/json', 'x-svalo': '1' },
          body: JSON.stringify(body),
        }).then(async r => ({ status: r.status, ...(await r.json()) })),
      [sent.url(), { base, body: { ...sent.postDataJSON().body, items } }],
    );
  const { rev } = (await (await sent.response()).json()).record;
  const [before, sets] = [sent.postDataJSON().body.items, 3];
  const none = await planned(rev, [{ ex: 'incline-shrug~body:upside down', sets }]);
  assert.equal(none.status, 422);
  const two = await planned(
    rev,
    [...NEWEST, 'ski-erg'].map(ex => ({ ex, sets })),
  );
  assert.equal(two.status, 200, JSON.stringify(two));
  assert.equal((await planned(two.record.rev, before)).status, 200);
  await adam.tab('library');
  await adam.press('exercises');
  await adam.top.getByRole('searchbox').fill('Sled');
  assert.equal(await adam.top.getByText('Sled drag').count(), 0, 'it is not offered to the coach');
  await home(adam);
  await eva.page.reload();
  await wait(1200);
  await eva.tab('library');
  await eva.press('templates');
  assert.match(await eva.top.innerText(), /Our plan[\s\S]*Sled drag/);
  await eva.look('own-from-the-coach');
  await home(eva);
  console.log('ok  an exercise of her own is on her other device, and her coach planned with it');

  // ---- past workouts are a switch of their own, and the coach can be sent away
  const visit = async () => {
    await adam.page.reload();
    await wait(800);
    await adam.tab('library');
    await adam.press('coach.clients');
    await adam.page.getByText('Eva').first().click();
    await wait(400);
  };
  await visit();
  await adam.saw('coach.no_history');
  await adam.page.getByText('Our plan').first().click();
  await adam.saw('coach.no_last');
  assert.equal(await adam.top.locator('.last-time').count(), 0);
  await adam.look('client-plan-not-shared');
  await adam.back();
  await setting(eva, 'coach');
  await eva.top.locator('.switch').first().click();
  await wait(300);
  await visit();
  assert.equal(await adam.page.getByText(adam.words('coach.no_history')).count(), 0);
  const done = await adam.top.locator('details.card li').allTextContents();
  assert.ok(done.length && done.every(l => /\d/.test(l)), `a coach sees sets, not only names: ${done.slice(0, 3).join(' | ')}`);
  await adam.look('client-history');
  // One tap on an exercise shows every time of it.
  await adam.top.locator('details.card summary').first().click();
  await adam.top.locator('details.card li button').first().click();
  await adam.top.locator('.time').first().waitFor();
  await adam.look('client-times');
  await adam.back();
  // The last time stands in the plan.
  await adam.page.getByText('Our plan').first().click();
  await adam.top.locator('.last-time').first().waitFor();
  assert.equal(await adam.page.getByText(adam.words('coach.no_last')).count(), 0);
  await adam.look('client-plan-last');
  await adam.back();
  // Her body weight is a second switch, and none of it shows before.
  const weighed = () => adam.page.getByText(/body weight [\d.]+ kg/).count();
  assert.equal(await weighed(), 0);
  const weight = eva.top.locator('.card .switch', { hasText: eva.words('coach.sees_weight') });
  assert.equal(await weight.locator('input').getAttribute('aria-checked'), 'false');
  await weight.click();
  await wait(300);
  await eva.look('coach-sees-weight');
  await visit();
  assert.ok((await weighed()) > 0, 'a coach sees the body weight once it is switched on');
  await adam.look('client-weight');
  // Without past workouts there is nothing it could stand with, and it does not come back with them.
  const first = eva.top.locator('.card .switch').first();
  await first.click();
  await wait(300);
  assert.equal(await weight.count(), 0);
  await first.click();
  await wait(300);
  await visit();
  assert.equal(await weighed(), 0);
  // ---- what hurt: asked once on the finished workout, seen by the coach only after a yes, and taken out again
  const hurt = () => adam.page.getByText(/hurt: knee/).count();
  const mark = () =>
    eva.page.evaluate(() => {
      localStorage.setItem('svalo-hurts', JSON.stringify({ day: new Date().toDateString(), parts: ['knee'] }));
    });
  const written = () =>
    eva.page.evaluate(
      () =>
        new Promise((done, no) => {
          const q = indexedDB.open('svalo');
          q.onerror = no;
          q.onsuccess = () => {
            const all = q.result.transaction(q.result.objectStoreNames).objectStore(q.result.objectStoreNames[0]).getAll();
            all.onsuccess = () => {
              q.result.close();
              done(all.result.filter(r => r.kind === 'workout' && r.body?.hurt).map(r => r.body.hurt));
            };
          };
        }),
    );
  await home(eva);
  await mark();
  await eva.page.reload();
  await wait(1200);
  await train(eva, 50);
  await eva.saw('hurts.show_coach', { who: 'Adam' });
  await eva.look('hurts-question');
  await settle(eva);
  assert.deepEqual(await written(), [], 'nothing about it is saved before the yes');
  await visit();
  assert.equal(await hurt(), 0);
  await eva.press('hurts.show_yes');
  await eva.top.locator('.hurts-told .icon-btn').waitFor();
  await eva.saw('hurts.told', { who: 'Adam' });
  assert.equal(await eva.page.getByText(eva.words('hurts.show_coach', { who: 'Adam' })).count(), 0);
  await eva.look('hurts-told');
  await settle(eva);
  assert.deepEqual(await written(), [['knee']]);
  await visit();
  assert.equal(await hurt(), 1, 'the coach sees it with this one workout');
  await adam.look('client-hurt');
  // The next one goes by itself, and nobody is asked again.
  await train(eva, 50);
  await eva.top.locator('.hurts-told .icon-btn').waitFor();
  await eva.saw('hurts.told', { who: 'Adam' });
  assert.equal(await eva.page.getByText(eva.words('hurts.show_coach', { who: 'Adam' })).count(), 0);
  await settle(eva);
  await visit();
  assert.equal(await hurt(), 2);
  await eva.top.locator('.hurts-told button').click();
  await eva.saw('hurts.is_out');
  await settle(eva);
  await visit();
  assert.equal(await hurt(), 1);
  await setting(eva, 'coach');
  await eva.look('coach-sees-hurts');
  await eva.press('hurts.out_all');
  await settle(eva);
  assert.deepEqual(await written(), []);
  await visit();
  assert.equal(await hurt(), 0);
  const hurts = eva.top.locator('.card .switch', { hasText: eva.words('coach.sees_hurts') });
  assert.equal(await hurts.locator('input').getAttribute('aria-checked'), 'true');
  await hurts.click();
  await wait(400);
  assert.equal(await hurts.locator('input').getAttribute('aria-checked'), 'false');
  // Off: the next workout says nothing, and the app does not ask a second time.
  await train(eva, 50);
  await wait(500);
  assert.equal(await eva.page.locator('.hurts-told').count(), 0);
  await settle(eva);
  assert.deepEqual(await written(), []);
  // The steps after this one count her workouts.
  for (let k = 0; k < 3; k++) {
    await eva.tab('history');
    await eva.top.locator('.rows .row-main').first().click();
    await eva.press('history.delete');
    await wait(200);
  }
  await setting(eva, 'coach');
  console.log('ok  the coach saw what hurt only after a yes, and no longer once it was taken out');

  await eva.press('coach.end');
  await wait(300);
  await home(eva);
  await adam.page.reload();
  await wait(1200);
  await adam.tab('library');
  assert.equal(await adam.page.getByText('Eva').count(), 0);
  console.log('ok  the coach saw past workouts only with the switch, and nothing after the end');

  // ---- an AI with a key
  await setting(eva, 'ai');
  await eva.top.locator('input[type=text]').fill('My helper');
  await eva.press('ai.make_key');
  await eva.saw('ai.copy_key');
  await eva.look('ai');
  await eva.press('ai.copy_key');
  const key = await eva.page.evaluate(() => navigator.clipboard.readText());
  // Another one, removed at once: nothing is left to copy, and there is room for a new one (report of 28 December).
  await eva.reload();
  await setting(eva, 'ai');
  assert.equal(await eva.top.getByRole('button', { name: eva.words('ai.copy_key') }).count(), 0, 'shown only once');
  await eva.top.locator('input[type=text]').fill('A mistake');
  await eva.press('ai.make_key');
  await eva.saw('ai.copy_key');
  await eva.press('remove_what', { what: 'A mistake' });
  await eva.saw('ai.key_name');
  assert.equal(
    await eva.top.getByRole('button', { name: eva.words('ai.copy_key') }).count(),
    0,
    'a removed key cannot be copied',
  );
  await eva.top.getByRole('button', { name: eva.words('remove_what', { what: 'My helper' }) }).waitFor();
  await home(eva);
  const ask = async (name, args) =>
    (
      await (
        await fetch(`${origin}/mcp`, {
          method: 'POST',
          headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
        })
      ).json()
    ).result;
  const items = [
    { exercise: 'push-up', sets: 3 },
    { exercise: 'dip', sets: 4 },
  ];
  assert.equal(
    (await ask('propose_workout', { name: 'From the AI', reason: 'You trained legs <b>yesterday</b>.', items })).isError,
    false,
  );
  assert.equal((await ask('propose_template', { name: 'AI plan', reason: 'Twice a week.', items })).isError, false);
  const newest = NEWEST.map(exercise => ({ exercise, sets: 3 }));
  const ways = await ask('propose_template', { name: 'Two more ways', reason: 'New.', items: newest });
  assert.equal(ways.isError, false, JSON.stringify(ways));
  await eva.page.reload();
  await wait(1200);
  await eva.page.locator('.badge').first().click();
  await eva.page.getByText('From the AI').first().waitFor();
  await eva.look('proposals');
  await eva.page.getByText('AI plan').first().click();
  await eva.look('proposal');
  await eva.press('ai.accept');
  await wait(400);
  await eva.page.getByText('Two more ways').first().click();
  await eva.page.getByText('Incline shrug, chest on the bench').first().waitFor();
  await eva.page.getByText('Bodyweight triceps extension, hands on a bar').first().waitFor();
  await eva.look('proposal-newest-ways');
  await eva.press('ai.accept');
  await wait(400);
  // ---- a change of an own template says what it changes, and can be taken back
  const { templates } = JSON.parse((await ask('list_templates', {})).content[0].text);
  const own = templates.find(o => o.name === 'Our plan');
  assert.equal((await ask('propose_template', { name: 'Our plan', reason: 'Less.', items, template: own.id })).isError, false);
  await eva.page.reload();
  await wait(1200);
  await eva.page.locator('.badge').first().click();
  await eva.top.locator('.rows .row-main', { hasText: 'Our plan' }).first().click();
  await eva.look('proposal-change');
  await eva.press('ai.accept');
  await eva.press('undo');
  await wait(300);
  await eva.page.getByText('From the AI').first().click();
  await eva.press('ai.use');
  await wait(400);
  await eva.look('plan-from-the-ai');
  await home(eva);
  await eva.tab('library');
  await eva.page.getByText('AI plan').first().waitFor();
  console.log('ok  an AI proposed a workout and a template, both accepted in the app');

  // ---- machines from a photo: each change can be left out or corrected, and one undo takes them back
  const machines = [{ machine: 'hack-squat', label: 'Big press', empty_kg: 47, unsure: ['empty_kg'] }, { machine: 'leg-press' }];
  const photo = await ask('propose_machine', { machines, reason: 'Read from <i>your</i> photo.', doubts: 'Hard to see.' });
  assert.equal(photo.isError, false, JSON.stringify(photo));
  await eva.page.reload();
  await wait(1200);
  await eva.page.locator('.badge').first().click();
  await eva.top.locator('.rows .row-main', { hasText: 'Big press' }).first().click();
  await eva.page.getByText('Read from <i>your</i> photo.').waitFor();
  await eva.look('machines');
  await eva.top.locator('.rows.machine input[type=checkbox]').last().uncheck();
  await eva.top.locator('.rows.machine input:not([type=checkbox])').first().fill('45');
  await eva.look('machines-changed');
  // Without an answer the changes stay, and the way back leads to before the first try.
  await eva.page.route('**/proposals/*/accept', r => r.abort());
  await eva.press('ai.accept');
  await eva.page.locator('.toast', { hasText: eva.words('machine.kept') }).waitFor();
  await eva.page.unroute('**/proposals/*/accept');
  await wait(500);
  await eva.press('ai.accept');
  await wait(500);
  const emptyWeight = async kg => {
    for (let k = 0; k < 20; k++) {
      const all = JSON.parse((await ask('list_machines', {})).content[0].text).machines;
      if (all.find(m => m.id === 'hack-squat').empty_kg === kg) return;
      await wait(500);
    }
    assert.fail(`the gym on the server never said ${kg}`);
  };
  await emptyWeight(45);
  // The coach's change on the same screen has an Undo as well.
  await eva.page
    .locator('.toast')
    .getByRole('button', { name: eva.words('undo') })
    .click();
  await emptyWeight(null);
  await home(eva);
  console.log('ok  an AI proposed machines, one was left out, a weight corrected, and the undo took them back');

  // ---- the ski erg: ticked in the shared gym, seconds logged, and both are on the server
  const skiing = () => ask('propose_template', { name: 'On skis', reason: 'New.', items: [{ exercise: 'ski-erg', sets: 3 }] });
  assert.match((await skiing()).content[0].text, /has no Ski erg/, 'an AI plans only with what stands there');
  await inGym(adam, x => x.stands('Ski erg'));
  assert.equal((await skiing()).isError, false);
  const { machines: nowThere } = JSON.parse((await ask('list_machines', {})).content[0].text);
  assert.ok(
    nowThere.some(m => m.id === 'ski-erg'),
    'everybody who trains there has it',
  );
  await eva.page.reload();
  await wait(1200);
  await eva.tab('home');
  await eva.press('home.start_empty');
  await eva.top.locator('input[type=search]').fill('skierg');
  await eva.top.locator('.rows:not(.off) .pick').first().click();
  await eva.next();
  await eva.top.locator('.dock').getByRole('button', { name: 'Done', exact: true }).click();
  await eva.press('finish.short');
  await eva.sheet.locator('.btn.main').click();
  await eva.page.getByText('30 s').first().waitFor();
  await settle(eva);
  await home(eva);
  await setting(tablet, 'account');
  await tablet.press('account.sync');
  await wait(500);
  await home(tablet);
  await tablet.tab('history');
  await tablet.top.locator('.rows .row-main').first().click();
  await tablet.top.getByText('Ski erg').first().waitFor();
  await tablet.top.getByText('30 s').first().waitFor();
  await home(tablet);
  // The steps after this one count her workouts.
  await eva.tab('history');
  await eva.top.locator('.rows .row-main').first().click();
  await eva.press('history.delete');
  await settle(eva);
  await home(eva);
  console.log('ok  the ski erg was ticked in the shared gym, and its seconds are on her other device');

  // ---- a mistake in an exercise and a word about the app, read by the owner
  await adam.page.context().setOffline(true);
  await adam.tab('library');
  await adam.top.locator('.seg button').nth(1).click();
  await adam.top.locator('.rows .row-main').first().click();
  await adam.top.locator('.figure canvas').waitFor();
  await adam.press('feedback.report');
  await adam.press('feedback.movement');
  await adam.sheet.locator('textarea').fill('The knees go <b>in</b>.');
  await adam.look('report');
  await adam.press('feedback.send');
  await adam.saw('feedback.kept_offline');
  assert.equal(await adam.page.locator('.kettlebell').count(), 0, 'nothing flew off yet');
  await home(adam);
  await adam.page.context().setOffline(false);
  await setting(adam, 'feedback');
  await adam.saw('feedback.waiting');
  await adam.look('feedback-waiting');
  await adam.top.locator('textarea').fill('More gyms, please.');
  await adam.press('feedback.send');
  await adam.saw('feedback.thanks');
  assert.equal(await adam.page.locator('.toast .kettlebell').count(), 1, 'it looks after its paper plane');
  assert.equal(await adam.page.getByText(adam.words('feedback.waiting')).count(), 0, 'the one from before went along');
  assert.equal(await adam.top.locator('.said').count(), 2);
  await adam.look('feedback-sent');
  await home(adam);
  // One from the Library with the picture, without the last steps.
  await adam.tab('library');
  await adam.top.getByRole('button', { name: adam.words('tell') }).click();
  await adam.sheet.locator('img.seen').waitFor();
  await adam.sheet.locator('.switch', { hasText: adam.words('feedback.steps') }).click();
  await adam.sheet.locator('textarea').fill('Look at this list.');
  await adam.look('report-app');
  const pictureSent = await adam.sheet.locator('img.seen').getAttribute('src');
  await adam.press('feedback.send');
  await adam.saw('feedback.thanks');
  await home(adam);
  await eva.page.reload();
  await wait(1200);
  await eva.page.locator('.badge').first().click();
  await eva.page
    .getByText(eva.words('notice.feedback', { who: 'Adam' }))
    .first()
    .click();
  await eva.page.getByText('The knees go <b>in</b>.').waitFor();
  const withPicture = eva.top.locator('.card', { hasText: 'Look at this list.' });
  await withPicture.getByRole('button', { name: eva.words('feedback.picture') }).click();
  await withPicture.locator('img.seen').waitFor();
  assert.equal(await withPicture.locator('img.seen').getAttribute('src'), pictureSent, 'the owner sees what the sheet showed');
  assert.equal(await withPicture.getByText(eva.words('feedback.steps')).count(), 0, 'what was switched off did not go');
  await withPicture.locator('summary').last().click();
  await eva.look('inbox');
  const knees = eva.top.locator('.card', { hasText: 'The knees go' });
  await knees.getByRole('button', { name: eva.words('feedback.mark') }).click();
  await wait(300);
  assert.equal(await eva.top.locator('.said').count(), 2, 'only what is new');
  const [file] = await Promise.all([eva.page.waitForEvent('download'), eva.press('feedback.save')]);
  const saved = JSON.parse(readFileSync(await file.path(), 'utf8'));
  assert.equal(saved.length, 3);
  const shown = saved.find(m => m.text === 'Look at this list.').seen;
  assert.equal(`data:image/jpeg;base64,${shown.picture}`, pictureSent);
  assert.equal(shown.steps, undefined);
  assert.equal(saved.find(m => m.seen === shown).app.screen, 'library');
  const report = saved.find(m => m.kind === 'exercise');
  assert.ok(
    report.exercise && report.moment >= 0 && report.moment <= 1 && report.app.screen.startsWith('style 5, turn'),
    JSON.stringify(report),
  );
  await home(eva);
  await setting(adam, 'feedback');
  await adam.saw('feedback.done');
  await home(adam);
  console.log('ok  a mistake written offline and a wish reached the owner, who ticked one off and saved both');

  // ---- a message without a name
  const showsName = () => adam.top.locator('.switch', { hasText: adam.words('feedback.show_name') });
  await setting(adam, 'feedback');
  await showsName().click();
  await adam.saw('feedback.who_nameless');
  await adam.look('feedback-nameless');
  await adam.top.locator('textarea').fill('The stairs are steep.');
  await adam.press('feedback.send');
  await adam.saw('feedback.thanks');
  await adam.saw('feedback.nameless');
  await adam.page.reload();
  await wait(1200);
  await home(adam);
  await setting(adam, 'feedback');
  await adam.saw('feedback.who_nameless');
  await showsName().click();
  await adam.saw('feedback.who');
  await home(adam);
  await eva.page.reload();
  await wait(1200);
  await eva.page.locator('.badge').first().click();
  await eva.page.getByText(eva.words('notice.feedback_nameless')).first().click();
  const steep = eva.top.locator('.card', { hasText: 'The stairs are steep.' });
  await steep.getByText(eva.words('feedback.nameless')).waitFor();
  assert.doesNotMatch(await steep.innerText(), /Adam/);
  await eva.look('inbox-nameless');
  await home(eva);
  console.log('ok  a message without a name: the owner sees the words, and the choice stays for the next one');

  // ---- the movement for an exercise Adam made
  await make(adam, 'Tyre flip');
  await adam.tab('library');
  await adam.press('exercises');
  await adam.top.getByText('Tyre flip').first().click();
  await adam.press('own.ask');
  await adam.press('feedback.send');
  await adam.saw('feedback.thanks');
  await home(adam);
  await setting(adam, 'feedback');
  await adam.saw('feedback.missing');
  await adam.look('asked-for');
  await home(adam);
  await setting(eva, 'feedback');
  await eva.press('feedback.inbox');
  await eva.saw('feedback.missing');
  assert.match(await eva.top.locator('.said').first().innerText(), /^Tyre flip/);
  await eva.look('inbox-asked-for');
  await home(eva);
  console.log('ok  the movement for an own exercise was asked for, and the owner reads what it is');

  // ---- Adam makes it himself and sends it, Eva opens it. Switched off in src/config.ts, there is no such page
  if (readdirSync(env.SVALO_WEB).some(f => f.startsWith('workshop-'))) {
    const ready = x => x.page.waitForFunction(() => window.workshop?.S.file, null, { timeout: 60_000 });
    await adam.tab('library');
    await adam.press('exercises');
    await adam.top.getByText('Tyre flip').first().click();
    await adam.press('own.move_make');
    await ready(adam);
    await adam.page.evaluate(() => {
      const w = window.workshop;
      const f = structuredClone(w.original('lateral-raise:dumbbells'));
      f.body.arms.abduction = [8, 77];
      w.put({ ...f, name: 'Tyre flip' });
    });
    await adam.page.waitForFunction(() => window.workshop.S.ok, null, { timeout: 120_000 });
    await adam.page.locator('#openSend').click();
    await adam.page.locator('#mine').check({ force: true });
    await adam.page.locator('#doSend').click();
    await adam.saw('feedback.thanks');
    await settle(adam);
    const kept = ['s.db', 's.db-wal'].map(f => readFileSync(join(dir, f), 'latin1')).join('');
    assert.match(kept, /"move":\{/, 'the exercise is kept with its movement');
    await home(adam);
    await setting(eva, 'feedback');
    await eva.press('feedback.inbox');
    await eva.press('own.move_look');
    await ready(eva);
    assert.deepEqual(await eva.page.evaluate(() => window.workshop.S.file.body.arms.abduction), [8, 77]);
    await eva.page.waitForFunction(() => window.workshop.S.ok, null, { timeout: 120_000 });
    assert.ok(await eva.page.locator('#useIt').isHidden(), "there is no exercise of Eva's to use it for");
    await eva.shot('a-movement-to-look-at');
    await eva.page.locator('#leave').click();
    await eva.page.locator('.layer:not(.below)').waitFor();
    await home(eva);
    console.log('ok  a movement went from the workshop into the exercise and to the owner, who opened it');
  }

  // ---- devices, in the account
  await setting(eva, 'account');
  await eva.page.locator('.rows .icon-btn').first().waitFor();
  await eva.look('devices');
  await home(eva);
  // ---- friends on the real server
  await adam.page.reload();
  await wait(1200);
  await adam.tab('you');
  if (await adam.top.locator('.line', { hasText: adam.words('friends') }).count()) {
    await adam.press('friends', {}, false);
    await adam.top.locator('.switch').first().click();
    await home(adam);
    await train(adam, 40);
    await settle(adam);
    await setting(eva, 'friends');
    assert.equal(await eva.top.getByText('Adam').count(), 0, 'nobody is shown before switching on');
    await eva.top.locator('.switch').first().click();
    await eva.top.getByText('Adam').first().waitFor();
    await eva.top.locator('.days .on').first().waitFor();
    await eva.look('friends-real');
    await eva.top.locator('.switch').first().click();
    await wait(500);
    await home(eva);
    await eva.tab('you');
    await wait(500);
    assert.equal(await eva.page.getByText('Hevy', { exact: true }).count(), 0, 'Hevy is off on this server');
    console.log('ok  friends show after both switched on, and Hevy stays out of sight while it is off');
  }
  await home(eva);
  await home(adam);
  // ---- friends and Hevy, both made up here: the server of this test may not know them yet
  await pretend(eva);
  await setting(eva, 'friends');
  await eva.top.locator('.switch').first().click();
  await eva.top.getByText('Petr').first().waitFor();
  await eva.look('friends');
  await home(eva);
  await eva.tab('home');
  await eva.saw('friends.trained', { who: 'Petr', day: eva.words('day.today') });
  await eva.look('friend-trained');
  console.log('ok  (made-up server) a friend who switched it on shows with the day, and only then');

  await setting(eva, 'hevy.sync');
  await eva.look('hevy-off');
  await eva.top.locator('input[type=password]').fill('made-up-key');
  await eva.press('hevy.connect');
  await eva.press('hevy.both');
  await eva.press('hevy.compare');
  await eva.saw('hevy.new_there', { n: 2 });
  await eva.look('hevy-compared');
  assert.equal(hevy.sent.length, 0, 'nothing is sent by looking');
  const here = await eva.top.locator('.rows .pick').count();
  await eva.press('hevy.look');
  await eva.look('hevy-before-adding');
  await eva.next();
  await wait(300);
  await eva.look('hevy-added');
  await setting(eva, 'hevy.sync');
  await eva.press('hevy.compare');
  await eva.saw('hevy.nothing_new');
  assert.equal(await eva.top.locator('.rows .pick').count(), here, 'what came from Hevy does not go back');
  await eva.top.locator('.rows .pick[aria-pressed=true]').first().click(); // one stays here
  const n = await eva.top.locator('.rows .pick[aria-pressed=true]').count();
  await eva.look('hevy-before-sending');
  await eva.press('hevy.send', { n });
  await eva.saw('hevy.sent', { n });
  assert.equal(hevy.sent.length, n);
  assert.ok(hevy.sent.every(w => w.is_private && w.exercises.length));
  await eva.look('hevy-sent');
  // The first one Hevy had taken without saying so. The next one gets lost, and goes out again under another key.
  await eva.top.locator('.rows .pick').first().click();
  await eva.press('hevy.send', { n: 1 });
  await eva.saw('error.hevy_unsure');
  assert.equal(hevy.sent.length, n);
  await eva.press('hevy.send', { n: 1 });
  await eva.saw('hevy.nothing_here');
  assert.equal(hevy.sent.length, n + 1);
  assert.equal(new Set(hevy.keys).size, hevy.keys.length);
  await eva.press('hevy.from_start');
  await eva.saw('hevy.nothing_new');
  await home(eva);
  console.log('ok  (made-up Hevy) nothing without a tap, nothing twice, and one left out stays out');

  // ---- Adam uses the code of his account on the tablet, where Eva's sign-in ran out
  const codeOf = x =>
    x.page.evaluate(async () => {
      const headers = { 'x-svalo': '1', 'content-type': 'application/json' };
      return (await (await fetch('/api/pair', { method: 'POST', headers, body: '{}' })).json()).code;
    });
  const adams = await codeOf(adam);
  await tablet.page.evaluate(() => fetch('/api/signout', { method: 'POST', headers: { 'x-svalo': '1' } }));
  await tablet.page.reload();
  await wait(1200);
  await setting(tablet, 'account');
  await tablet.saw('account.ran_out');
  await tablet.page.locator('input.code').fill(adams);
  await tablet.top.locator('.btn.wide').first().click();
  await tablet.saw('account.other', { whose: 'Eva' });
  await tablet.look('somebody-else');
  await tablet.press('account.other_clear', { name: 'Adam' });
  await tablet.saw('account.your_name');
  await home(tablet);
  await tablet.tab('library');
  assert.equal(await tablet.page.getByText('Our plan').count(), 0);
  await settle(adam);
  await adam.tab('library');
  assert.equal(await adam.page.getByText('Our plan').count(), 0, "nothing of Eva's reached Adam");
  console.log("ok  somebody else on Eva's device was asked first, and got none of her data");

  // ---- a spare key, somebody else with the paper, and a link from whoever runs the server
  const invited = () => execFileSync(bin, ['invite'], { env }).toString().trim();
  const olga = await person('olga');
  phones.push(olga);
  await join1(olga, invited(), 'Olga');
  await log(olga, 30);
  await settle(olga);
  await setting(olga, 'account');
  await olga.press('spare.make');
  await olga.saw('spare.once');
  const paper = await olga.top.locator('.code.spare').textContent();
  await olga.look('spare-key');
  await olga.press('spare.have');
  /** A browser that cannot make a passkey. */
  const bare = { init: () => delete window.PublicKeyCredential };
  const thief = await open('thief', { port, ...bare });
  phones.push(thief);
  const byKey = async (x, key) => {
    await setting(x, 'account');
    await x.press('spare.use');
    await x.top.getByPlaceholder(x.words('spare.title')).fill(key);
    await x.press('account.sign_in');
  };
  await byKey(thief, 'ABCD-EFGH-JKMN-PQRS-TVWX');
  await thief.saw('error.key');
  await home(thief);
  await byKey(thief, paper.toLowerCase());
  await thief.saw('back.closed');
  await thief.look('new-here');
  // What came in with the key may make a key as well. It is as new as this device, and ends with it.
  await thief.press('spare.make');
  await thief.saw('spare.once');
  const made = await thief.top.locator('.code.spare').textContent();
  await thief.press('spare.have');
  await thief.top
    .getByRole('button', { name: /^Sign out / })
    .first()
    .click();
  await thief.page.locator('.toast').getByText('Closed until').waitFor();
  await settle(thief);
  await thief.tab('library');
  await thief.top.getByText('Our plan').first().click();
  await thief.press('delete');
  await settle(thief);
  await home(olga);
  await olga.page.reload();
  await olga.saw('back.with_key');
  await olga.look('came-in');
  await olga.press('back.not_me');
  await olga.press('back.put');
  await settle(olga);
  await olga.tab('library');
  await olga.top.getByText('Our plan').first().waitFor();
  await olga.look('back-again');
  await thief.page.reload();
  await setting(thief, 'account');
  await thief.saw('account.ran_out');
  await thief.press('account.sign_out');
  for (const key of [paper, made]) {
    await byKey(thief, key);
    await thief.saw('error.key');
    await thief.page.reload();
  }
  await thief.look('used-up');
  console.log('ok  a spare key lets somebody in, an older device ends it and puts back what they deleted');

  const admin = (...what) => execFileSync(bin, what, { env }).toString().trim();
  const personId = name =>
    admin('people')
      .split('\n')
      .find(l => l.includes(name))
      .match(/[\w-]{16,}/)[0];
  const link = () => JSON.parse(admin('recover', personId('Olga'))).link;
  const early = link();
  await thief.page.goto(early);
  await thief.page.reload();
  await thief.page.goto('about:blank');
  await thief.page.goto(early);
  await thief.page.getByText(/^This link works from /).waitFor();
  await thief.look('too-early');
  await home(olga);
  await olga.page.reload();
  await olga.saw('back.link');
  await olga.look('link-waits');
  await olga.press('back.stop');
  await olga.saw('back.stopped');
  await thief.page.goto('about:blank');
  await thief.page.goto(early);
  await thief.saw('invite.gone');
  // Now one that works at once, by a device without passkeys: in with a key, and new.
  const now = JSON.parse(admin('recover', personId('Olga'), '--now')).link;
  await thief.page.goto('about:blank');
  await thief.page.goto(now);
  await thief.press('spare.join');
  await thief.saw('spare.once');
  await thief.press('spare.have');
  await home(olga);
  await olga.page.reload();
  await olga.saw('back.with_link');
  await olga.press('back.was_me');
  await olga.page.reload();
  await wait(500);
  assert.equal(await olga.page.getByText(olga.words('back.with_link')).count(), 0, 'answered once');
  console.log('ok  a link into the account waits, can be stopped, and is told');

  // ---- joining without a passkey: the key is the way in, and confirms
  const petra = await open('petra', { port, ...bare });
  phones.push(petra);
  await petra.page.goto(invited());
  await petra.page.getByPlaceholder(petra.words('account.your_name')).fill('Petra');
  await petra.press('spare.join');
  const hers = await petra.top.locator('.code.spare').textContent();
  await petra.press('spare.have');
  await petra.saw('gyms.hello', { name: 'Petra' });
  await petra.back();
  await log(petra, 20);
  await settle(petra);
  await setting(petra, 'account');
  await petra.press('account.sign_out');
  await petra.press('account.out_clear');
  await petra.press('spare.use');
  await petra.top.getByPlaceholder(petra.words('spare.title')).fill(hers);
  await petra.press('account.sign_in');
  await petra.saw('account.your_name');
  await settle(petra);
  await petra.tab('history');
  assert.equal(await petra.top.locator('.rows .row-main').count(), 1, 'the same key again, and the training is back');

  // ---- paused by whoever runs the server
  admin('pause', personId('Petra'));
  await train(petra, 25);
  await petra.next();
  await settle(petra);
  await setting(petra, 'account');
  await petra.saw('error.paused');
  await petra.look('paused');
  admin('resume', personId('Petra'));
  await petra.press('account.sync');
  await settle(petra);
  await petra.saw('account.your_name');
  assert.equal(await petra.top.getByText(petra.words('error.paused')).count(), 0);
  assert.equal(
    await petra.top
      .locator('p.dim')
      .getByText(/wait to be sent/)
      .count(),
    0,
  );
  console.log('ok  joining with a key alone, and a paused account that goes on');

  // ---- leaving
  await setting(tablet, 'account');
  await tablet.press('account.sign_out');
  await tablet.press('account.out_clear');
  await tablet.saw('account.why');
  await home(tablet);
  await setting(eva, 'account');
  await eva.press('account.delete');
  await eva.look('delete-account');
  await eva.press('account.delete_yes');
  await eva.saw('account.why');
  await home(eva);
  await eva.tab('history');
  await eva.page.locator('.rows .row-main').first().waitFor();
  assert.doesNotMatch(execFileSync(bin, ['people'], { env }).toString(), /Eva/);
  console.log('ok  the account is gone from the server, the workouts stay on the phone');
} catch (e) {
  for (const x of phones) await x.shot('failed').catch(() => {}); // one may be closed already
  console.log(
    `FAILED  ${String(e.stack ?? e)
      .split('\n')
      .slice(0, 25)
      .join('\n        ')}`,
  );
  process.exitCode = 1;
} finally {
  for (const x of phones) await x.browser.close();
  server.kill();
}
