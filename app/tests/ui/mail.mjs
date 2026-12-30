// Signing in with an address, with the real server and a pretend mail service: joining, codes, passwords, warnings, and what waits.
//   npm run test:mail <path to svalo-server, default ../server/target/debug/svalo-server>. Needs npm run build and build:shell.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createLine } from 'node:net';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scratch } from '../scratch.mjs';
import { bridge } from './bridge.mjs';
import { addHall } from './hall.mjs';
import { rec } from './share.mjs';
import { open } from './use.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const bin = resolve(process.argv[2] ?? join(root, '../server/target/debug/svalo-server'));
const read = f => readFileSync(join(root, f), 'utf8').trim();
const [HOME, LINK] = [read('android-host.txt'), read('android-link.txt')];
const [PORT, PAGES, MAILS] = [8193, 8194, 8198];
const origin = `http://localhost:${PORT}`;
const wait = ms => new Promise(f => setTimeout(f, ms));
const env = {
  PATH: process.env.PATH,
  SVALO_ORIGIN: origin,
  SVALO_LISTEN: `127.0.0.1:${PORT}`,
  SVALO_WEB: join(root, 'dist'),
  SVALO_SHELLS: `https://localhost http://localhost:${PAGES}`,
  SVALO_APP_LINK: LINK,
  SVALO_MAIL_HOST: 'localhost',
  SVALO_MAIL_CONNECT: `127.0.0.1:${MAILS}`,
  SVALO_MAIL_USER: 'svalo',
  SVALO_MAIL_PASSWORD: 'pretend',
  SVALO_MAIL_FROM: 'svalo@example.com',
};
const mails = [];
/** A mail service that takes everything. The server speaks plainly only with one on the same machine. */
const post = createLine(line => {
  const say = text => line.write(`${text}\r\n`);
  let [to, letter, got] = ['', null, ''];
  const take = l => {
    if (letter) {
      if (l !== '.') return void letter.push(l);
      const cut = letter.indexOf('');
      const heads = letter.slice(0, cut).join('\n');
      const body = letter.slice(cut + 1);
      const text = /base64/i.test(heads) ? Buffer.from(body.join(''), 'base64').toString() : body.join('\n');
      mails.push({ to, subject: /^Subject: (.*)$/m.exec(heads)[1], text: text.replaceAll('\r', '') });
      letter = null;
      return say('250 taken');
    }
    if (/^EHLO/i.test(l)) say('250-here\r\n250 AUTH PLAIN LOGIN');
    else if (/^AUTH/i.test(l)) say('235 come in');
    else if (/^DATA/i.test(l)) {
      letter = [];
      say('354 go on');
    } else {
      to = /^RCPT TO:<(.*)>/i.exec(l)?.[1] ?? to;
      say(/^QUIT/i.test(l) ? '221 bye' : '250 fine');
    }
  };
  line.on('error', () => {});
  line.on('data', d => {
    const lines = (got + d).split('\r\n');
    got = lines.pop();
    lines.forEach(take);
  });
  say('220 here');
}).listen(MAILS, '127.0.0.1');
/** The code in the newest mail to somebody. The mail is taken out, so that the next one can't be mistaken for it. */
async function codeFor(to, subject = /code|changed/) {
  for (let i = 0; i < 100; i++) {
    const k = mails.findLastIndex(m => m.to === to && subject.test(m.subject));
    if (k >= 0) return /^ {4}(\w{4}-?\w{4})$/m.exec(mails.splice(k, 1)[0].text)[1];
    await wait(50);
  }
  throw new Error(`no mail for ${to}: ${mails.map(m => `${m.to} ${m.subject}`)}`);
}
let server;
/** It counts how often somebody tries, and everybody here is one visitor. Started again it counts from nothing. */
async function again() {
  if (server) {
    const gone = new Promise(f => server.once('exit', f));
    server.kill();
    await gone;
  }
  server = spawn(bin, [], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 100 && !(await fetch(`${origin}/api/health`).catch(() => null))?.ok; i++) await wait(100);
  addHall(env.SVALO_DB);
}
async function fresh() {
  mails.length = 0;
  env.SVALO_DB = join(scratch('mail-'), 's.db');
  await again();
}
const invite = (...more) =>
  execFileSync(bin, ['invite', ...more], { env })
    .toString()
    .trim();
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const pages = createServer((q, a) => {
  const name = q.url === '/' ? '/index.html' : new URL(q.url, origin).pathname;
  try {
    const file = readFileSync(join(root, 'dist-shell', name));
    a.setHeader('content-type', TYPES[extname(name)] ?? 'application/octet-stream');
    a.end(TYPES[extname(name)] ? file.toString().replaceAll(HOME, origin) : file);
  } catch {
    a.writeHead(404).end();
  }
}).listen(PAGES);
const storage = Object.fromEntries([rec('settings', 'me', { gymId: 'hall', appSeen: true })]);

const EVA = 'eva@example.com';
const NEW = 'eva.new@example.com';
const [GOOD, BETTER, OTHER] = ['green kettle walks home', 'seven lamps under water', 'four spoons in the rain'];
const made = [];
/** A device, and what people do on it. */
async function device(name, o) {
  const x = await open(name, { port: PORT, storage, ...o });
  const { page, words } = x;
  const shown = page.locator('.sheet, .layer:not(.below)').last();
  const type = (key, text) => shown.getByLabel(words(key), { exact: true }).fill(text);
  const account = async () => {
    await x.tab('you');
    await x.press('account', {}, false);
  };
  /** Asks for a code and types the one that comes. */
  const byCode = async (address, button) => {
    await type('mail.address', address);
    await x.press('mail.send');
    await shown.getByLabel(words('mail.code')).waitFor();
    await type('mail.code', await codeFor(address));
    await x.press(button);
  };
  const out = async () => {
    await x.press('account.sign_out');
    await x.press('account.out_keep', { n: 0 });
    await shown.getByRole('button', { name: words('mail.by') }).waitFor();
  };
  const byWord = async (address, word) => {
    await x.press('password.title');
    await type('mail.address', address);
    await type('password.title', word);
    await x.press('account.sign_in');
  };
  /** The button of the form, where others on the screen are called the same. */
  const send = () => shown.locator('form button[type="submit"]').click();
  const passkeys = async () => {
    const c = await page.context().newCDPSession(page);
    await c.send('WebAuthn.enable');
    await c.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
  };
  made.push(x);
  return { ...x, passkeys, type, send, account, byCode, out, byWord };
}
let failed;
try {
  for (const [name, look] of [
    ['light', {}],
    ['dark', { locale: process.env.CZECH ?? 'cs-CZ', dark: true, width: 340, height: 640 }],
  ]) {
    await fresh();
    const owners = invite('--owner');
    const eva = await device(`mail-${name}`, look);
    await eva.passkeys();
    await eva.page.goto(invite());
    await eva.page.getByPlaceholder(eva.words('account.your_name')).fill('Eva');
    await eva.look('invited');
    await eva.press('account.create');
    // Asked right after joining, an address first. Nobody has to.
    await eva.saw('mail.why');
    await eva.look('way-back');
    await eva.press('spare.or');
    await eva.saw('spare.finder');
    await eva.look('way-back-key');
    await eva.press('weigh.later');
    await eva.saw('gyms.hello', { name: 'Eva' });
    await eva.back();

    // Home still offers it, and an address given there is all that it wants.
    await eva.tab('home');
    await eva.press('spare.offer', {}, false);
    await eva.saw('mail.whoever');
    await eva.press('weigh.later');
    await eva.saw('mail.offer_why');

    // The address, and a password beside it. Both confirmed with the passkey.
    await eva.account();
    await eva.saw('mail.title');
    await eva.press('mail.add');
    await eva.look('add');
    await eva.type('mail.address', EVA);
    await eva.press('mail.send');
    await eva.type('mail.code', await codeFor(EVA));
    await eva.press('mail.use');
    await eva.saw('password.none');
    await eva.look('account');
    await eva.press('password.make');
    await eva.type('password.new', 'short');
    await eva.send();
    await eva.saw('weak.short');
    await eva.type('password.new', 'aaaaaaaaaaaaaaaaaaaa');
    await eva.send();
    await eva.saw('weak.repeated');
    await eva.look('weak');
    await eva.type('password.new', GOOD);
    await eva.send();
    await eva.press('mail.change');
    await eva.press('cancel');

    // Another device, with a code. It is new until the password is typed as well.
    const two = await device(`mail-two-${name}`, look);
    await two.account();
    await two.look('sign-in');
    await two.press('mail.by');
    await two.look('by-mail');
    await two.byCode(EVA, 'account.sign_in');
    await two.saw('back.closed');
    await two.look('new-here');
    await eva.page.reload();
    await eva.saw('back.with_mail');
    await eva.look('came-in');
    await two.press('password.title');
    await two.type('password.title', `${GOOD}!`);
    await two.press('account.app_yes_confirm');
    await two.saw('error.password');
    await two.type('password.title', GOOD);
    await two.press('account.app_yes_confirm');
    await two.page.getByText(two.words('back.closed')).waitFor({ state: 'detached' });
    console.log(`ok  ${name}: a new device with a code, and its limits end with the password`);

    // Known by its mark, so a password alone makes it no new one.
    await two.out();
    await two.byWord(EVA, GOOD);
    await two.saw('account.your_name');
    assert.equal(await two.page.getByText(two.words('back.closed')).count(), 0);
    // Ended from the first device, the mark is dead. After the next sign-in there is another.
    await again();
    await eva.page.reload();
    await eva.account();
    await eva.press('account.sign_out_device', { name: 'Linux' });
    await two.page.reload();
    await two.account();
    await two.byWord(EVA, GOOD);
    await two.saw('back.closed');
    await two.press('mail.by');
    await two.byCode(EVA, 'account.app_yes_confirm');
    await two.page.getByText(two.words('back.closed')).waitFor({ state: 'detached' });
    await two.out();
    await two.byWord(EVA, GOOD);
    await two.saw('account.your_name');
    assert.equal(await two.page.getByText(two.words('back.closed')).count(), 0);
    console.log(`ok  ${name}: known again after a sign-in that was ended from elsewhere`);
    // A mailbox alone changes the password. The old one works beside it for a week, and stopping that keeps it.
    await again();
    await two.out();
    await two.press('mail.by');
    await two.byCode(EVA, 'account.sign_in');
    await two.saw('account.your_name');
    await two.top.locator('.split-row button').last().click();
    await two.type('password.new', OTHER);
    await two.send();
    await two.saw('later.both');
    await two.look('password-before');
    await eva.page.reload();
    await eva.saw('later.both');
    await eva.look('password-before');
    await eva.press('back.stop');
    await eva.saw('later.old_stays');
    assert.equal(await eva.page.getByText(eva.words('later.both')).count(), 0);
    await two.out();
    await two.byWord(EVA, OTHER);
    await two.saw('error.password');
    await two.type('password.title', GOOD);
    await two.press('account.sign_in');
    await two.saw('account.your_name');
    console.log(`ok  ${name}: a password changed with a mailbox alone, and stopped from the other device`);
    await again();
    await two.out();
    // Forgotten.
    await two.press('password.title');
    await two.look('by-password');
    await two.press('password.forgot');
    await two.type('mail.address', EVA);
    await two.press('mail.send');
    let code = await codeFor(EVA, /new (Svalo )?password/);
    await two.type('mail.code', code);
    await two.type('password.new', 'svalosvalosvalo');
    await two.press('password.use');
    await two.page.locator('.toast').waitFor();
    await two.look('forgot');
    await two.type('password.new', BETTER); // the code still works
    await two.press('password.use');
    await two.saw('account.your_name');
    console.log(`ok  ${name}: in with the password, and a new one by e-mail`);

    // "This wasn't me", from the first device: the password from before is back.
    await eva.page.reload();
    await eva.press('back.not_me');
    await eva.saw('back.ended_mail');
    await eva.look('ended');
    await eva.account();
    await eva.look('shut');

    // Another address. The old one hears of it and takes it back.
    await eva.press('mail.change');
    await eva.look('change');
    await eva.type('mail.address', NEW);
    await eva.press('mail.send');
    await eva.type('mail.code', await codeFor(NEW));
    await eva.press('mail.use');
    await eva.page.waitForTimeout(300);
    await eva.look('changed');
    // The shut mailbox gets no code: it could be read by whoever was just sent away. The next one, which is open, does.
    assert.ok(!mails.some(m => m.to === EVA && /^Your address at Svalo was changed$/.test(m.subject)));
    await eva.press('mail.change');
    await eva.type('mail.address', EVA);
    await eva.press('mail.send');
    await eva.type('mail.code', await codeFor(EVA, /code/));
    await eva.press('mail.use');
    await eva.page.waitForTimeout(300);
    // On the device whose sign-in was ended, as if it were the person's own.
    await again();
    await two.page.reload();
    await two.account();
    await two.press('mail.changed');
    await two.type('mail.address', NEW);
    await two.type('mail.code', await codeFor(NEW, /address at Svalo was changed$/));
    await two.look('take-back');
    await two.press('mail.changed_do');
    await two.saw('mail.changed_done');
    // The password from before counts again, also where the last sign-in was ended from elsewhere.
    await two.byWord(NEW, GOOD);
    await two.saw('account.your_name');
    await eva.page.reload();
    await eva.account();
    await eva.page.getByText(NEW).first().waitFor();
    console.log(`ok  ${name}: an end to a sign-in of somebody else, another address, and the old one is back`);
    await eva.browser.close();
    await two.browser.close();

    // Somebody with nothing but an address.
    await again();
    const JAN = 'jan@example.com';
    const jan = await device(`mail-jan-${name}`, look);
    await jan.page.goto(invite());
    await jan.page.getByPlaceholder(jan.words('account.your_name')).fill('Jan');
    await jan.look('invited');
    await jan.press('mail.join');
    await jan.type('mail.address', 'jan@');
    await jan.press('mail.send');
    await jan.saw('mail.not_whole');
    await jan.type('mail.address', JAN);
    await jan.look('join');
    await jan.press('mail.send');
    code = await codeFor(JAN);
    await jan.look('join-code');
    // The browser threw the page away while the mail was read, and the invite was already out of the address.
    await jan.page.goto(origin);
    await jan.page.getByLabel(jan.words('mail.code')).waitFor();
    await jan.type('mail.code', '0000-0000');
    await jan.press('mail.join');
    await jan.saw('error.mail_code');
    await jan.type('mail.code', code.toLowerCase().replace('-', ' '));
    await jan.press('mail.join');
    await jan.saw('gyms.hello', { name: 'Jan' });
    assert.equal(await jan.page.evaluate(() => sessionStorage.length), 0);
    await jan.back();
    console.log(`ok  ${name}: joined with an address, although the page was thrown away meanwhile`);

    // A coach's link brings somebody new the same way, also over a page that was thrown away. From server 0.3.1.
    await again();
    const boss = await device(`mail-boss-${name}`, look);
    await boss.passkeys();
    await boss.page.goto(owners);
    await boss.page.getByPlaceholder(boss.words('account.your_name')).fill('Boss');
    await boss.press('account.create');
    await boss.saw('mail.why');
    const plans = await boss.page.evaluate(async () => {
      const headers = { 'content-type': 'application/json', 'X-Svalo': '1' };
      const body = JSON.stringify({ history: false, newcomer: true });
      return (await fetch('/api/coach/invites', { method: 'POST', headers, body })).json();
    });
    if (plans.newcomer) {
      const coach = await device(`mail-coach-${name}`, look);
      await coach.page.goto(`${origin}/#coach=${plans.code}`);
      await coach.press('coach.new_here');
      await coach.page.getByPlaceholder(coach.words('account.your_name')).fill('Petra');
      await coach.press('mail.join');
      await coach.type('mail.address', 'petra@example.com');
      await coach.press('mail.send');
      code = await codeFor('petra@example.com');
      await coach.page.goto(origin);
      await coach.page.getByLabel(coach.words('mail.code')).waitFor();
      await coach.look('code-again');
      await coach.type('mail.code', code);
      await coach.press('mail.join');
      await coach.saw('template.new'); // the page of the person they plan for
      await coach.look('plans');
      await coach.browser.close();
      console.log(`ok  ${name}: a coach without an account came in with an address and their one link`);
    }
    await boss.browser.close();

    // Deleting waits, and stops. In the app the code needs no browser.
    await jan.account();
    await jan.press('account.delete');
    await jan.press('account.delete_yes');
    await jan.page
      .getByText(jan.words('later.leave', { when: '' }).trim(), { exact: false })
      .first()
      .waitFor();
    await jan.look('waits');
    await jan.press('back.stop');
    await jan.saw('later.stopped');
    console.log(`ok  ${name}: deleting waits seven days, and stops`);
    const app = await device(`mail-app-${name}`, { ...look, port: PAGES, init: bridge });
    await app.account();
    await app.press('mail.by');
    await app.look('in-the-app');
    await app.byCode(JAN, 'account.sign_in');
    await app.saw('account.your_name');
    assert.ok(!(await app.page.evaluate(() => JSON.stringify(localStorage))).includes('"flow"'));
    await app.look('app-in');
    console.log(`ok  ${name}: a code in the app itself`);
    if (!LINK) {
      console.log(`--  ${name}: android-link.txt is empty, so this app does not sign in through the browser`);
      await jan.browser.close();
      await app.browser.close();
      continue;
    }
    // Through the browser, and there with a code. The page is thrown away meanwhile, and still knows the app that waits.
    await app.out();
    await app.press('account.sign_in');
    await app.page.waitForFunction(() => window.opened.length);
    const address = await app.page.evaluate(() => window.opened.pop());
    await jan.account();
    await jan.out();
    await jan.page.goto('about:blank');
    await jan.page.goto(address);
    await jan.saw('account.app_first');
    await jan.look('app-first');
    await jan.press('mail.by');
    await jan.type('mail.address', JAN);
    await jan.press('mail.send');
    // The mail can be here before the answer is.
    await jan.page.getByLabel(jan.words('mail.code')).waitFor();
    code = await codeFor(JAN);
    await jan.page.goto('about:blank');
    await jan.page.goto(origin);
    await jan.page.getByLabel(jan.words('mail.code')).waitFor();
    await jan.type('mail.code', code);
    await jan.press('account.sign_in');
    // Only a passkey on this very page goes straight on.
    await jan.saw('account.app_as', { name: 'Jan' });
    assert.equal(await jan.page.getByRole('link', { name: jan.words('account.app_open') }).count(), 0);
    await jan.press('account.app_yes');
    const link = await jan.page.getByRole('link', { name: jan.words('account.app_open') }).getAttribute('href');
    await app.page.evaluate(l => window.comeBack(l), link);
    await app.saw('account.signed_in', { name: 'Jan' });
    console.log(`ok  ${name}: a code on the page that the app opened`);
    await jan.browser.close();
    await app.browser.close();
  }
} catch (e) {
  failed = e;
  for (const [k, x] of made.entries()) await x.shot(`failed-${k}`).catch(() => {});
}
server.kill();
pages.close();
post.close();
if (failed) throw failed;
process.exit(0);
