// Taking Turns with a phone each, against the real server program: four people, a lost connection, a restart of the server.
//   npm run test:phones <path to svalo-server, default ../server/target/debug/svalo-server>
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scratch } from '../scratch.mjs';
import { addHall, hall } from './hall.mjs';
import { init, lastCopied, rec, records, visit } from './share.mjs';
import { open } from './use.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const bin = resolve(process.argv[2] ?? join(root, '../server/target/debug/svalo-server'));
const port = 8196;
const origin = `http://localhost:${port}`;
const env = {
  ...process.env,
  SVALO_ORIGIN: origin,
  SVALO_DB: join(scratch('phones-'), 's.db'),
  SVALO_LISTEN: `127.0.0.1:${port}`,
  SVALO_WEB: join(root, 'dist'),
  SVALO_SHELLS: `https://localhost http://localhost:${port - 1}`,
};
const wait = ms => new Promise(f => setTimeout(f, ms));
let server;
async function run() {
  server = spawn(bin, [], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 100 && !(await fetch(`${origin}/api/health`).catch(() => null))?.ok; i++) await wait(100);
  addHall(env.SVALO_DB);
}
const stop = async () => {
  const gone = new Promise(f => server.once('exit', f));
  server.kill();
  await gone;
};
/** The pages of the Android app, whose own server is another one that does not even answer. Needs `node tools/build.mjs shell`. */
const HOME = readFileSync(join(root, 'android-host.txt'), 'utf8').trim();
const ELSEWHERE = 'http://localhost:9';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const android = createServer((q, a) => {
  const name = q.url === '/' ? '/index.html' : new URL(q.url, origin).pathname;
  try {
    const file = readFileSync(join(root, 'dist-shell', name));
    a.setHeader('content-type', TYPES[extname(name)] ?? 'application/octet-stream');
    a.end(TYPES[extname(name)] ? file.toString().replaceAll(HOME, ELSEWHERE) : file);
  } catch {
    a.writeHead(404).end();
  }
}).listen(port - 1);
const ok = what => console.log(`ok  ${what}`);
const phones = [];
/** share: Chromium has no window for sharing here, so the link is copied instead. */
const start = () => {
  Object.defineProperty(navigator, 'share', { value: undefined });
};
async function person(name, o = {}) {
  const x = await open(`phones-${name}`, { port, init, ...o });
  await x.page.context().addInitScript(start);
  // On the real address the web server in front answers this page.
  await x.page.context().route(`${origin}/t`, async r => r.fulfill({ response: await r.fetch({ url: `${origin}/` }) }));
  await x.page.reload();
  phones.push(x);
  const live = async () => (await records(x.page)).find(r => r.kind === 'live')?.body;
  return Object.assign(x, {
    live,
    /** Ticked sets of the first exercise, by name. */
    async done() {
      const l = await live();
      if (!l?.together?.link) return {}; // still on the way in
      const count = w => (w.items[0]?.sets ?? []).filter(s => s.done).length;
      return Object.fromEntries([
        [l.together.link.name, count(l.workout)],
        ...l.together.people.map(p => [p.name, count(p.workout)]),
      ]);
    },
    main: () => x.top.locator('.dock .btn.main').first(),
  });
}
/** Until all of them have this many sets, by name. */
async function agree(what, want, all = phones) {
  let got;
  for (let k = 0; k < 150; k++) {
    got = await Promise.all(all.map(x => x.done()));
    if (got.every(g => Object.entries(want).every(([n, c]) => g[n] === c))) return;
    await wait(150);
  }
  assert.deepEqual(
    got,
    all.map(() => want),
    what,
  );
}
const set = (kg, n) => ({ kg, n, bar: 20, done: 1 });
const before = kg => ({
  id: 'w0aaaaaaaa',
  name: 'Before',
  start: Date.now() - 2e8,
  end: Date.now() - 1.9e8,
  gym: 'hall',
  items: [{ id: 'a', ex: 'bench-press', sets: [set(kg, 8), set(kg, 8), set(kg, 8)] }],
});
const storage = kg =>
  Object.fromEntries([
    rec('settings', 'me', { gymId: 'hall', ask: 'last' }),
    rec('shared_gym', 'hall', hall()),
    rec('template', 't1', { id: 't1', name: 'Chest day', made: 1, items: [{ ex: 'bench-press', sets: 3 }] }),
    rec('workout', 'w0aaaaaaaa', before(kg)),
  ]);

await run();
try {
  const eva = await person('Eva', { storage: storage(80), width: 340, height: 700 });
  const cdp = await eva.page.context().newCDPSession(eva.page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  // Without an account the sheet says what is missing.
  await eva.openPlan('Chest day');
  await eva.top.getByRole('button', { name: eva.words('turns') }).click();
  await eva.look('choose');
  await eva.press('sync.title');
  await eva.saw('sync.account');
  await eva.look('no-account');
  await eva.page.goto(execFileSync(bin, ['invite', '--owner'], { env }).toString().trim());
  await eva.page.getByPlaceholder(eva.words('account.your_name')).fill('Eva');
  await eva.press('account.create');
  await eva.page.waitForFunction(() => !document.querySelector('input[type=text]'));
  await wait(300);
  await eva.page.goto(origin);
  await eva.press('running.continue', {}, false);
  const people = x => x.top.getByRole('button', { name: /people|person|lidi|člověk/i }).first();
  await people(eva).click();
  await eva.press('sync.start');
  await eva.sheet.locator('svg.qr').waitFor();
  await eva.saw('sync.on');
  await eva.look('code');
  await eva.sheet.getByRole('button', { name: eva.words('invite.copy_link') }).scrollIntoViewIfNeeded();
  await eva.look('code-below');
  await eva.press('invite.copy_link');
  const link = await lastCopied(eva.page);
  assert.match(link, /^http:\/\/localhost:8196\/t#r1[\w-]{38}$/);
  await eva.back();
  ok('the code is on the first phone');

  const bob = await person('Bob', { storage: storage(50), locale: 'cs-CZ', dark: true, width: 340, height: 700 });
  await visit(bob.page, link);
  await bob.saw('join.go');
  await bob.look('join');
  assert.equal(new URL(bob.page.url()).hash, '', 'the key leaves the address');
  assert.equal(await bob.live(), undefined, 'nothing happens before the tap');
  assert.equal(await bob.top.getByRole('button', { name: bob.words('join.go') }).isEnabled(), false);
  await bob.top.locator('input[type=text]').fill('Bob');
  // Whoever goes back while the server is slow has not joined.
  const rooms = '**/api/rooms/**';
  const slow = async r => {
    await wait(1000);
    await r.continue().catch(() => {});
  };
  const context = bob.page.context();
  await context.route(rooms, slow);
  await bob.press('join.go');
  await bob.saw('join.asking');
  await bob.page.goBack();
  await wait(1500);
  assert.equal(await bob.live(), undefined, 'nobody joins after going back');
  await context.unroute(rooms, slow);
  await visit(bob.page, link);
  await bob.saw('join.go');
  // Without an answer a new person joins all the same, and the phones meet later.
  await bob.top.locator('input[type=text]').fill('Bob');
  const none = r => r.abort();
  await context.route(rooms, none);
  await bob.press('join.go');
  for (let k = 0; k < 50 && !(await bob.live()); k++) await wait(100);
  assert.equal((await bob.live())?.together.link.name, 'Bob');
  await context.unroute(rooms, none);
  await agree('Bob is in', { Eva: 0, Bob: 0 });
  await bob.look('joined');
  await eva.look('bob-is-here');
  assert.equal((await eva.live()).together.people[0].workout.items[0].sets[0].kg, 50, 'with his own weights');
  ok('a second phone joins, with its own weights');

  const dana = await person('Dana', { storage: storage(40), dark: true });
  await visit(dana.page, link);
  await dana.top.locator('input[type=text]').fill('Dana');
  await dana.press('join.go');
  await agree('Dana is in', { Eva: 0, Bob: 0, Dana: 0 });
  await dana.look('joined');
  ok('and a third');

  // Two people tap the same button at the same moment.
  // Playwright's own click waits for the button to stand still, which can take longer than the news from the other phone.
  await Promise.all([eva, bob].map(x => x.main().evaluate(b => b.click())));
  await agree('one set, not two', { Eva: 1, Bob: 0, Dana: 0 });
  ok('two taps on one set at once count once');
  // A tap that comes just after the button has changed was meant for the set before.
  const late = bob.page.evaluate(async () => {
    const label = () => document.querySelector('.layer:not(.below) .dock .btn.main')?.textContent;
    const old = label();
    while (label() === old) await new Promise(f => setTimeout(f, 10));
    document.querySelector('.layer:not(.below) .dock .btn.main')?.click();
  });
  await dana.main().click(); // for Bob, who lifts
  await late;
  await agree('Dana tapped for Bob', { Eva: 1, Bob: 1, Dana: 0 });
  await bob.look('bob-rests');

  // The connection is gone in the middle.
  await bob.page.context().setOffline(true);
  await bob.main().click(); // for Dana
  await dana.main().click(); // the same one
  await agree('one phone less', { Eva: 1, Bob: 1, Dana: 1 }, [eva, dana]);
  await eva.main().click();
  await agree('two phones go on', { Eva: 2, Bob: 1, Dana: 1 }, [eva, dana]);
  await bob.saw('sync.short_off');
  await bob.main().click();
  await bob.look('no-connection');
  await bob.page.context().setOffline(false);
  await agree('and join again', { Eva: 2, Bob: 1, Dana: 1 });
  await bob.saw('sync.short_on');
  ok('a lost connection: nothing lost, nothing twice');

  // The server is updated in the middle.
  await stop();
  await wait(500);
  await eva.main().click();
  await eva.saw('sync.short_off');
  await run();
  await agree('after the restart', { Eva: 2, Bob: 2, Dana: 1 });
  ok('a restart of the server in the middle');

  // Bob goes home early.
  await bob.press('finish.short');
  await wait(300);
  if (await bob.sheet.count()) {
    await bob.look('leaving');
    assert.equal(await bob.sheet.locator('.btn.main').innerText(), 'Uložit 2 série');
    await bob.sheet.locator('.btn.main').click();
  }
  await bob.page.waitForTimeout(500);
  await bob.look('summary');
  const mine = async x =>
    (await records(x.page)).filter(r => r.kind === 'workout' && r.body && r.id !== 'w0aaaaaaaa').map(r => r.body);
  const [his, ...more] = await mine(bob);
  assert.equal(more.length, 0);
  assert.deepEqual(
    his.items.map(i => i.sets.map(s => s.kg)),
    [[50, 50]],
  );
  assert.equal((await records(bob.page)).filter(r => r.kind === 'buddy' && r.body).length, 0);
  for (let k = 0; k < 50 && !(await eva.live()).together.away.length; k++) await wait(100);
  assert.equal((await eva.live()).together.away.length, 1);
  await people(eva).click();
  await eva.look('bob-left');
  await eva.back();
  ok('somebody leaves with their own sets, and the others see it');

  // Closed and opened again.
  await dana.reload();
  await dana.press('running.continue', {}, false);
  for (let k = 0; k < 12; k++) {
    const { Eva, Dana } = await dana.done();
    if (Eva + Dana >= 6) break;
    if (await dana.top.locator('.ask').count()) await dana.top.locator('.answers button').nth(1).click();
    else await dana.main().click();
    await wait(250);
  }
  await agree('all done', { Eva: 3, Bob: 2, Dana: 3 }, [eva, dana]);
  await eva.look('last-question');
  // Each phone asks its own person only.
  assert.equal(await eva.top.locator('.ask').count(), 1);
  assert.equal((await dana.top.locator('.ask').count()) <= 1, true);
  for (const x of [eva, dana]) {
    if (await x.top.locator('.ask').count()) await x.top.locator('.answers button').nth(2).click();
    await wait(200);
    if (await x.top.getByRole('button', { name: x.words('finish.short') }).count()) await x.press('finish.short');
    else await x.main().click();
    await wait(300);
    if (await x.sheet.count()) await x.sheet.locator('.btn.main').click();
    await wait(400);
    await x.look('summary');
    const [w] = await mine(x);
    assert.equal(w.items[0].sets.length, 3);
    assert.ok(
      w.items[0].sets.every(s => !s.id),
      'nothing of the sync stays in the history',
    );
  }
  ok('each phone keeps its own sets');

  // Somebody with the Android app and a server of their own.
  await eva.press('close');
  await eva.tab('home');
  await eva.openPlan('Chest day');
  await eva.top.getByRole('button', { name: eva.words('turns') }).click();
  await eva.press('sync.title');
  await eva.press('sync.start');
  await eva.sheet.locator('svg.qr').waitFor();
  await eva.press('invite.copy_link');
  const second = await lastCopied(eva.page);
  assert.notEqual(second, link);
  await eva.back();
  const cyril = await person('Cyril', { storage: storage(70), port: port - 1, width: 340, height: 700 });
  const asked = [];
  cyril.page.on('request', q => asked.push(q));
  await cyril.tab('library');
  await cyril.press('link.paste');
  await cyril.sheet.locator('textarea').fill(second);
  await cyril.press('link.open');
  await cyril.saw('join.connect');
  await cyril.look('another-server');
  assert.equal(asked.filter(q => q.url().startsWith(origin)).length, 0, 'nothing is asked before the yes');
  await cyril.press('join.connect');
  await cyril.top.locator('input[type=text]').fill('Cyril');
  await cyril.press('join.go');
  await agree('from another server', { Eva: 0, Cyril: 0 }, [eva, cyril]);
  await cyril.main().click();
  await agree('for Eva', { Eva: 1, Cyril: 0 }, [eva, cyril]);
  await eva.look('cyril-is-next');
  await eva.saw('turns.done', { name: 'Cyril' });
  await eva.main().click();
  await agree('both ways', { Eva: 1, Cyril: 1 }, [eva, cyril]);
  // Eva opens the number pad for herself, and Cyril taps "Done, Eva" meanwhile.
  await wait(900);
  await eva.top.locator('button.value').first().click();
  await eva.look('keypad-for-eva');
  await cyril.main().click();
  await agree('Cyril tapped for Eva', { Eva: 2, Cyril: 1 }, [eva, cyril]);
  for (const k of ['6', '5']) await eva.sheet.locator('.keys').getByRole('button', { name: k, exact: true }).click();
  await eva.look('keypad-after-the-turn');
  await eva.press('set');
  let hers;
  for (let k = 0; k < 40 && hers?.[1] !== 65; k++) {
    await wait(100);
    hers = (await cyril.live()).together.people.find(p => p.name === 'Eva').workout.items[0].sets.map(s => s.kg);
  }
  assert.deepEqual(hers, [80, 65, 80]);
  assert.ok(
    (await cyril.live()).workout.items[0].sets.every(s => s.kg === 70),
    'not on Cyril',
  );
  await eva.saw('turns.done', { name: 'Cyril' });
  // The start was wrong. The connection stays.
  await eva.top.locator('.bar-text .when').first().click();
  await eva.look('when');
  await eva.press('save');
  await wait(300);
  await eva.reload();
  await eva.press('running.continue', {}, false);
  // Somebody without a phone is on the list, and a page that is open too long does not make two of them.
  await people(eva).click();
  await eva.sheet.getByRole('textbox').fill('Filip');
  await eva.press('turns.add');
  await eva.back();
  const [filip, copy] = [
    await person('Filip', { locale: 'cs-CZ', width: 340, height: 700 }),
    await person('Copy', { dark: true, width: 340 }),
  ];
  for (const x of [filip, copy]) {
    await visit(x.page, second);
    await x.top.getByRole('button', { name: 'Filip', exact: true }).waitFor();
    assert.equal(
      await x.top
        .locator('.dock, main')
        .getByRole('button', { name: x.words('join.go') })
        .isEnabled(),
      false,
    );
    await x.look('who-are-you');
    await x.top.getByRole('button', { name: 'Filip', exact: true }).click();
  }
  await filip.press('join.go');
  await agree('Filip is in', { Eva: 2, Cyril: 1, Filip: 0 }, [eva, cyril, filip]);
  await copy.press('join.go');
  await copy.saw('join.taken', { name: 'Filip' });
  await copy.look('taken');
  assert.equal(await copy.live(), undefined);
  // Filip's phone goes into the locker, and somebody ticks for him.
  await filip.page.context().setOffline(true);
  for (let k = 0; k < 6 && !(await eva.done()).Filip; k++) {
    await eva.main().click();
    await wait(900);
    if (!(await eva.sheet.count())) continue;
    // Nobody knows his weight yet.
    for (const k of ['3', '0']) await eva.sheet.locator('.keys').getByRole('button', { name: k, exact: true }).click();
    await eva.press('set');
  }
  await eva.press('finish.short');
  await eva.saw('finish.unheard', { name: 'Filip', n: 1 });
  await eva.look('unheard');
  await eva.back();
  await filip.page.context().setOffline(false);
  await agree('Filip has it', { Filip: 1 }, [eva, cyril, filip]);
  await filip.look('back-from-the-locker');
  ok('a number for one person, one person on two phones, a phone in the locker');
  for (const q of asked.filter(o => o.url().startsWith(origin) && o.method() !== 'OPTIONS')) {
    const sent = await q.allHeaders();
    assert.match(sent.authorization, /^Bearer [\w-]{43}$/);
    assert.equal(sent.cookie, undefined);
    assert.equal(sent.referer, undefined);
  }
  ok('a phone whose own server is another one');
  // Whoever joined can leave as well, and take that back for a moment.
  await people(cyril).click();
  await cyril.sheet.getByRole('button', { name: cyril.words('sync.leave') }).scrollIntoViewIfNeeded();
  await cyril.look('leave');
  const had = await cyril.done();
  await cyril.press('sync.leave');
  await cyril.saw('sync.alone');
  await cyril.look('alone');
  const own = await cyril.live();
  assert.equal(own.together, undefined);
  assert.equal(own.workout.items[0].sets.filter(s => s.done).length, had.Cyril);
  for (let k = 0; k < 150 && !(await eva.live()).together.away.length; k++) await wait(100);
  assert.equal((await eva.live()).together.away.length, 1);
  ok('somebody who joined leaves and trains on alone');

  // The code is worth nothing to somebody in a training of their own, and later on.
  await visit(bob.page, link.replace(/.{4}$/, 'AAAA'));
  await bob.saw('join.gone');
  await bob.look('gone');
  for (const x of phones) assert.deepEqual(x.errors, [], x.name);
} finally {
  for (const x of phones) await x.browser.close();
  await stop();
  android.close();
}
