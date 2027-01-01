// Signing in with an address: what is kept, what is sent and to whom, and what a mailbox may not do.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { smallStorage } from './app.mjs';
import { answers, nobody, phone } from './server.mjs';

globalThis.matchMedia = () => ({ matches: false });
const HERE = { origin: 'https://my.example.com', pathname: '/', search: '' };
const history = { state: null, replaceState: () => Object.assign(globalThis.location, { hash: '' }) };
beforeEach(() => {
  globalThis.location = { ...HERE, hash: '' };
  globalThis.sessionStorage = smallStorage();
  globalThis.window = { ...globalThis.window, history };
});
const device = { id: 'd', name: 'Linux', created: 1, used: 1, current: true };
const ME = {
  id: 'me',
  name: 'M',
  owner: false,
  passkeys: [],
  devices: [device],
  spareKey: null,
  returns: [],
  email: { address: 'm@example.com', since: 1, shut: null },
  password: null,
  later: [],
};
const soon = () => ({ flow: 'FLOW', expires: Date.now() + 6e5 });
const kept = () => JSON.stringify([...Array(sessionStorage.length)].map((_, k) => sessionStorage.getItem(sessionStorage.key(k))));

test('a code lets somebody in, and nothing of it stays', async () => {
  const a = await nobody();
  const log = answers({ 'POST /signin/mail': soon, 'POST /signin/mail/finish': { me: ME } });
  await a.mail.askCode('signin', '', ' m@example.com ');
  assert.deepEqual(log[0].body, { address: 'm@example.com' });
  const open = a.mail.openCode('signin', '');
  assert.equal(open.flow, 'FLOW');
  assert.equal(a.mail.openCode('forgot'), null, 'a code for one thing is none for another');
  assert.equal(a.mail.openCode('signin', 'https://other.example'), null, 'nor for another server');
  await a.mail.typeCode(open, ' 7k3p-0119 ');
  assert.equal(log[1].body.flow, 'FLOW');
  assert.equal(log[1].body.code, '7k3p-0119');
  assert.match(log[1].headers['idempotency-key'], /^[\w-]{32,100}$/);
  assert.equal(a.account.me().id, 'me');
  assert.equal(a.mail.openCode(), null);
  assert.equal(sessionStorage.length, 0);
});
test('an answer that got lost is asked for again under the same name', async () => {
  const a = await nobody();
  const log = answers({ 'POST /signin/mail': soon, 'POST /signin/mail/finish': 'cut' });
  await a.mail.askCode('signin', '', 'm@example.com');
  const open = a.mail.openCode();
  await assert.rejects(a.mail.typeCode(open, '7K3P0119'), { code: 'offline' });
  assert.ok(a.mail.openCode(), 'it can be typed again');
  log.table['POST /signin/mail/finish'] = { me: ME };
  await a.mail.typeCode(open, '7K3P0119');
  assert.equal(log[1].headers['idempotency-key'], log[2].headers['idempotency-key']);
});
test('the browser throws the page away: the code can still be typed, and the invite is still known', async () => {
  const a = await nobody();
  answers({ 'POST /join/mail': soon });
  globalThis.location.hash = '#join=INVITE&gift=xmas';
  assert.equal(a.links.readLink(), 'join');
  await a.mail.askCode('join', '', 'm@example.com', 'Eva');
  const b = await nobody();
  const log = answers({ 'POST /join/mail': soon, 'POST /join/mail/finish': { me: ME } });
  assert.equal(b.links.sent('join'), '');
  assert.equal(b.mail.codeWaits(), true);
  assert.deepEqual([b.links.sent('join'), b.links.isGift()], ['INVITE', true]);
  await b.mail.typeCode(b.mail.openCode('join'), '7K3P0119');
  assert.equal(log[0].body.name, 'Eva');
});
test('a name that is corrected after the code was sent is the one that is kept', async () => {
  const a = await nobody();
  const log = answers({ 'POST /join/mail': soon, 'POST /join/mail/finish': 'cut' });
  globalThis.location.hash = '#join=INVITE';
  a.links.readLink();
  await a.mail.askCode('join', '', 'm@example.com', 'Evva');
  const open = a.mail.openCode('join');
  await assert.rejects(a.mail.typeCode(open, '7K3P0119'), { code: 'offline' });
  log.table['POST /join/mail/finish'] = { me: ME };
  await a.mail.typeCode({ ...open, name: 'Eva' }, '7K3P0119');
  assert.deepEqual([log[1].body.name, log[2].body.name], ['Evva', 'Eva']);
});
test('too old: nothing is left of it, and nobody is asked for a code', async () => {
  const a = await nobody();
  answers({ 'POST /signin/mail': soon });
  await a.mail.askCode('signin', '', 'm@example.com');
  const { now } = Date;
  Date.now = () => now() + 11 * 6e4;
  try {
    const b = await nobody();
    assert.equal(b.mail.codeWaits(), false);
    assert.equal(kept(), '[]');
  } finally {
    Date.now = now;
  }
});
test('a phone whose clock runs hours ahead still asks for the code', async () => {
  const a = await nobody();
  answers({ 'POST /signin/mail': { flow: 'F', expires: Date.now() - 14 * 36e5 } });
  await a.mail.askCode('signin', '', 'm@example.com');
  assert.equal(a.mail.openCode('signin', '')?.flow, 'F');
});
test('a wrong code, a wrong password and too many tries each have their own words', async () => {
  const a = await nobody();
  const log = answers({
    'POST /signin/mail': soon,
    'POST /signin/mail/finish': { code: 'forbidden' },
    'POST /signin/password': { code: 'forbidden' },
    'POST /join/mail': { code: 'forbidden' },
  });
  await a.mail.askCode('signin', '', 'm@example.com');
  await assert.rejects(a.mail.typeCode(a.mail.openCode(), '00000000'), { code: 'mail_code' });
  await assert.rejects(a.mail.byPassword('', 'm@example.com', 'green kettle walks home'), { code: 'password' });
  globalThis.location.hash = '#join=INVITE';
  a.links.readLink();
  await assert.rejects(a.mail.askCode('join', '', 'm@example.com', 'Eva'), { code: 'link' });
  log.table['POST /signin/mail'] = { code: 'too_many', status: 429 };
  await assert.rejects(a.mail.askCode('signin', '', 'm@example.com'), { code: 'too_many_mail' });
});
test('a password goes to the server and nowhere else', async () => {
  const a = await nobody();
  const word = 'green kettle walks home';
  const log = answers({ 'POST /signin/password': { me: ME } });
  await a.mail.byPassword('', 'm@example.com', word);
  assert.equal(log[0].body.password, word);
  const disk = [...Array(localStorage.length)].map((_, k) => localStorage.getItem(localStorage.key(k)));
  assert.ok(!JSON.stringify([disk, kept()]).includes(word));
});
test('the mark: asked for once, sent with the next sign-in, and gone when the phone is cleared', async () => {
  const a = await phone();
  const log = answers({ 'POST /known': { known: 'MARK' }, 'POST /signout': {}, 'POST /signin/mail': soon });
  await a.account.beKnown();
  await a.account.beKnown();
  assert.deepEqual(log.names(), ['POST /known']);
  await a.account.signOut(false);
  await a.mail.askCode('signin', '', 'm@example.com');
  assert.equal(log.at(-1).body.known, 'MARK');
  assert.equal(a.marks.markAt('https://other.example'), undefined, 'no other server hears of it');
  const b = await phone();
  answers({ 'POST /known': { known: 'MARK' }, 'POST /signout': {} });
  await b.account.beKnown();
  await b.account.signOut(true);
  assert.equal(b.marks.markAt(''), undefined);
});
test('the mark: a new one after each sign-in and after a month, in place of the last', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const a = await nobody();
  let n = 0;
  const as = id => ({
    me: {
      ...ME,
      devices: [
        { ...device, id: 'other', current: false },
        { ...device, id },
      ],
    },
  });
  const log = answers({ 'POST /known': () => ({ known: `MARK${++n}` }), 'POST /signin/password': as('one') });
  const signIn = () => a.mail.byPassword('', 'm@example.com', 'green kettle walks home');
  await signIn();
  await a.account.beKnown();
  await a.account.beKnown();
  assert.equal(a.marks.markAt(''), 'MARK1');
  // Ended from elsewhere, and signed in again: the old mark goes along, and is not kept
  log.table['POST /signin/password'] = as('two');
  await signIn();
  assert.equal(log.at(-1).body.known, 'MARK1');
  await a.account.beKnown();
  await a.account.beKnown();
  assert.deepEqual([a.marks.markAt(''), n], ['MARK2', 2]);
  t.mock.timers.tick(29 * 864e5);
  await a.account.beKnown();
  assert.equal(n, 2);
  t.mock.timers.tick(2 * 864e5);
  await a.account.beKnown();
  assert.deepEqual([a.marks.markAt(''), n], ['MARK3', 3]);
});
test('an older server knows no marks, and nothing is said about it', async () => {
  const a = await phone();
  answers({});
  await a.account.beKnown();
  assert.equal(a.marks.markAt(''), undefined);
});
test('with nothing but an address: a code confirms, except where a passkey or the spare key has to', async () => {
  const a = await phone();
  let fresh = false;
  const log = answers({
    'GET /me': ME,
    'POST /signin/mail': soon,
    'POST /signin/mail/finish': () => {
      fresh = true;
      return { me: ME };
    },
    'DELETE /devices/x': () => (fresh ? {} : { code: 'confirm' }),
    'POST /invites': { code: 'confirm', with: 'passkey' },
  });
  await a.account.refreshMe();
  assert.ok(a.account.canConfirm());
  const asked = a.account.drop('devices', 'x');
  await new Promise(go => setTimeout(go));
  assert.deepEqual(a.nav.top(), { at: 'spareConfirm' });
  await a.mail.askCode('signin', '', 'm@example.com');
  await a.mail.typeCode(a.mail.openCode(), '7K3P0119');
  a.spare.proofGiven(true);
  await asked;
  assert.equal(log.filter(l => l.name === 'DELETE /devices/x').length, 2);
  const depth = a.nav.routes.length;
  await assert.rejects(a.account.invite(), { code: 'confirm', why: 'passkey' });
  assert.equal(a.nav.routes.length, depth, 'nobody is asked for a code that would not count');
});
test('deleting that waits signs nobody out, and can be stopped', async () => {
  const a = await phone();
  const later = [{ id: 'l/1', what: 'leave', arg: '', device: 'Linux', at: 1, due: Date.now() + 6e8 }];
  const log = answers({
    'DELETE /me': { waits: true },
    'GET /me': { ...ME, later },
    'POST /later/l%2F1/stop': ME,
  });
  await a.account.deleteAccount();
  assert.equal(a.account.me().later.length, 1);
  await a.account.stopLater(later[0]);
  assert.equal(a.account.me().later.length, 0);
  assert.equal(log.at(-1).name, 'POST /later/l%2F1/stop');
});
test('a password that only a mailbox replaced is one of the steps, and stopping it keeps the old one', async () => {
  const a = await phone();
  const before = { id: 'p1', device: 'Linux', at: 1, due: Date.now() + 6e8 };
  const spare = { ...before, id: 's1', what: 'spare', arg: 'replaced' };
  const log = answers({
    'GET /me': { ...ME, password: { created: 5, before }, later: [spare] },
    'POST /later/p1/stop': { ...ME, password: { created: 2, before: null }, later: [spare] },
    'POST /later/s1/stop': { ...ME, spareKey: { created: 3, doubtful: false } },
  });
  await a.account.refreshMe();
  assert.deepEqual(
    a.account.steps().map(l => [l.id, l.what, l.arg]),
    [
      ['s1', 'spare', 'replaced'],
      ['p1', 'password', 'replaced'],
    ],
  );
  await a.account.stopLater(a.account.steps()[1]);
  assert.deepEqual(a.account.steps(), [spare]);
  a.spare.showKey('NEW KEY', 'me');
  await a.account.stopLater(spare);
  assert.equal(a.spare.shownTo('me'), '', 'the new key opens nothing any more');
  assert.equal(log.at(-1).name, 'POST /later/s1/stop');
  a.account.note({ out: true });
  assert.deepEqual(a.account.steps(), []);
});
test('while a step waits, the last device that could stop it goes only with a way of the person, not with a code', async () => {
  const a = await phone();
  const refused = { code: 'confirm', with: 'own' };
  let own = false;
  const log = answers({ 'GET /me': ME, 'DELETE /devices/x': () => (own ? {} : refused) });
  await a.account.refreshMe();
  const depth = a.nav.routes.length;
  await assert.rejects(a.account.drop('devices', 'x'), { code: 'confirm', why: 'own' });
  assert.equal(a.nav.routes.length, depth, 'nobody is asked for a code that would not count');
  a.account.tell(await a.account.drop('devices', 'x').catch(e => e));
  assert.equal(a.store.toast.text, a.i18n.t('error.confirm_own'));
  a.store.toast.undo();
  assert.equal(a.nav.top().at, 'account');
  // With a password it is typed.
  log.table['GET /me'] = { ...ME, password: { created: 1 } };
  await a.account.refreshMe();
  const asked = a.account.drop('devices', 'x');
  await new Promise(go => setTimeout(go));
  assert.deepEqual(a.nav.top(), { at: 'spareConfirm', needs: 'own' });
  own = true;
  a.spare.proofGiven(true);
  await asked;
});
test('whole addresses, and what only looks like one', async () => {
  const { mail } = await nobody();
  for (const yes of ['m@example.com', ' Eva.Nova+svalo@mail.example.co.uk ']) assert.ok(mail.wholeAddress(yes), yes);
  for (const no of ['', 'eva', 'eva@', 'eva@host', '@example.com', 'a b@example.com', 'ева@example.com', 'eva@exаmple.com'])
    assert.ok(!mail.wholeAddress(no), no);
});
