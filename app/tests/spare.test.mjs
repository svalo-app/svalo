// The spare key, and what follows when somebody comes in with one: "Ways back in" in docs/api.md.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { L, smallStorage } from './app.mjs';
import { answers, nobody, phone } from './server.mjs';

globalThis.sessionStorage = smallStorage();
beforeEach(() => {
  globalThis.location = { origin: 'https://my.example.com', hash: '', pathname: '/', search: '' };
});
const DOMAIN = 'my.example.com';
const HEALTH = { ok: true, version: '0.1.24', domain: DOMAIN };
const device = { id: 'd', name: 'Android', created: 1, used: 1, current: true };
const ME = {
  id: 'me',
  name: 'M',
  owner: false,
  passkeys: [],
  devices: [device],
  spareKey: { created: 1, doubtful: false },
  returns: [],
};
const KEY = '0123456789ABCDEFGHJK';

test('the same paper gives the same values for good', async () => {
  const { cleaned, valueOf } = L.spare;
  const paper = {
    '0123-4567-89AB-CDEF-GHJK': [
      KEY,
      'IJyxOjsKu8rQJAKglKwxVp1tct9zOjYF92BltoHFfVE',
      'vF0eYlnUROgVhuQLRRIReQ9I1oLiLs2z_27C-A8tL0Q',
    ],
    ' k7mp 2xqr-9wtz ovhn-iLc4': [
      'K7MP2XQR9WTZ0VHN11C4',
      'gSMcTNJWT-b-fiUdO657A9Jt4Q4LMy1lDu6RLhV1QEY',
      'BL5lUmBrm23U6L27OXxiq6CJSOCmFONFsGbT-dYyYe4',
    ],
  };
  for (const [typed, [key, signIn, drawer]] of Object.entries(paper)) {
    assert.equal(cleaned(typed), key);
    assert.deepEqual([await valueOf(key, DOMAIN), await valueOf(key, DOMAIN, 'drawer')], [signIn, drawer]);
    assert.notEqual(await valueOf(key, 'other.example.com'), signIn, 'another server gets another value');
  }
});
test('what cannot be a key is not taken for one', () => {
  const { cleaned, inFours, newKey } = L.spare;
  for (const no of ['', KEY.slice(1), `${KEY}0`, `U${KEY.slice(1)}`]) assert.equal(cleaned(no), null, no);
  const many = Array.from({ length: 200 }, newKey);
  assert.equal(new Set(many).size, 200);
  assert.ok(many.every(k => cleaned(inFours(k).toLowerCase()) === k));
  assert.equal(new Set(many.join('')).size, 32, 'every sign is used');
});
test('a server can name only itself: a foreign one never gets the value for another', async () => {
  const { spareDomain } = L.spare;
  const said = async (health, at = '') => {
    answers({ 'undefined /health': health });
    globalThis.fetch = (
      f => (url, o) =>
        f(url.replace(at, ''), o)
    )(globalThis.fetch);
    return spareDomain(at);
  };
  assert.equal(await said(HEALTH), DOMAIN);
  assert.equal(await said({ ...HEALTH, domain: 'example.com' }), 'example.com', 'a parent, as with passkeys');
  for (const domain of ['svalo.app', 'y.example.com', 'www.my.example.com', '', undefined, 7])
    assert.equal(await said({ ...HEALTH, domain }), null, String(domain));
  assert.equal(await said({ ...HEALTH, domain: 'svalo.app' }, 'https://svalo.app.evil.example'), null);
  assert.equal(await said({ ...HEALTH, version: '0.1.23' }), null, 'an older server');
  assert.equal(await said({ page: 'null', status: 200 }), null);
  assert.equal(await said('cut'), null);
});
test('versions of the server are compared as numbers', () => {
  const { atLeast } = L.api;
  const is = v => atLeast(v, 0, 1, 24);
  assert.deepEqual(['0.1.24', '0.1.100', '0.2.0', '1.0.0', '0.1.24-trial'].map(is), Array(5).fill(true));
  assert.deepEqual(['0.1.23', '0.1.9', '0.0.99', '', undefined, null].map(is), Array(6).fill(false));
});
test('signing in with the key sends its value, never the key, and a repeat has the same name', async () => {
  const a = await nobody();
  const log = answers({ 'POST /signin/key': 'cut' });
  await assert.rejects(a.account.useKey(KEY, DOMAIN), { code: 'offline' });
  log.table['POST /signin/key'] = { me: ME };
  await a.account.useKey(KEY, DOMAIN);
  const tries = log.filter(l => l.name === 'POST /signin/key');
  assert.equal(tries.length, 2);
  assert.equal(tries[0].headers['idempotency-key'], tries[1].headers['idempotency-key']);
  assert.equal(tries[1].body.value, 'IJyxOjsKu8rQJAKglKwxVp1tct9zOjYF92BltoHFfVE');
  assert.ok(!JSON.stringify(log).includes(KEY));
  assert.ok(a.account.canConfirm(), 'for ten minutes the key just typed is a confirmation');
  assert.match(tries[0].headers['idempotency-key'], /^[\w-]{32,100}$/);
  assert.equal(a.account.me().id, 'me');
  log.table['POST /signin/key'] = { code: 'forbidden' };
  await assert.rejects(a.account.useKey(KEY, DOMAIN), { code: 'key' });
  assert.notEqual(
    log.at(-1).headers['idempotency-key'],
    tries[0].headers['idempotency-key'],
    'after an answer it is a new request',
  );
});
test('a new key is shown once the server has it, and is kept nowhere', async () => {
  const a = await phone();
  const log = answers({ 'POST /spare-key': { code: 'server', status: 500 } });
  await assert.rejects(a.account.makeKey(DOMAIN), { code: 'server' });
  assert.equal(a.spare.shownTo('me'), '', 'nobody knows yet whether it counts');
  log.table['POST /spare-key'] = ME;
  await a.account.makeKey(DOMAIN);
  const key = a.spare.shownTo('me');
  assert.equal(key.length, 20);
  const [first, second] = log.filter(l => l.name === 'POST /spare-key');
  assert.equal(first.body.value, second.body.value, 'the next try is with the same key');
  await a.store.settle();
  const kept = Object.values({ ...globalThis.localStorage }).join() + JSON.stringify(a.store.S);
  assert.ok(!kept.includes(key) && !kept.includes(second.body.value));
  assert.equal(a.spare.shownTo('somebody'), '');
  log.table['POST /signout'] = {};
  await a.account.signOut(false);
  assert.equal(a.spare.shownTo('me'), '', 'gone with the sign-in');
});
test('joining with a key: a lost answer costs neither the invite nor the account', async () => {
  const a = await nobody();
  const log = answers({ 'POST /join/key': 'cut' });
  await assert.rejects(a.account.joinByKey('CODE', 'Eva', DOMAIN), { code: 'offline' });
  log.table['POST /join/key'] = { code: 'forbidden' };
  await assert.rejects(a.account.joinByKey('CODE', 'Eva', DOMAIN), { code: 'link' }, 'used by somebody else');
  let joined = '';
  log.table['POST /signin/key'] = b => (joined === b.value ? { me: ME } : { code: 'forbidden' });
  joined = log.find(l => l.name === 'POST /join/key').body.value;
  await a.account.joinByKey('CODE', 'Eva', DOMAIN);
  assert.equal(a.account.me().id, 'me');
  assert.equal(await a.spare.valueOf(a.spare.shownTo('me'), DOMAIN), joined, 'and the key that counts is shown');
  const b = await nobody();
  const other = answers({ 'POST /join/key': { code: 'forbidden' }, 'POST /signin/key': { me: ME } });
  await assert.rejects(b.account.joinByKey('CODE', 'Eva', DOMAIN), { code: 'link' });
  assert.deepEqual(other.names(), ['POST /join/key'], 'after a plain no nothing else is tried');
});
test('without a passkey the key confirms, and closing the sheet stops what was asked for', async () => {
  const a = await phone();
  let fresh = false;
  const log = answers({
    'GET /me': ME,
    'POST /signin/key': () => {
      fresh = true;
      return { me: ME };
    },
    'DELETE /devices/x': () => (fresh ? {} : { code: 'confirm' }),
  });
  await a.account.refreshMe();
  assert.ok(a.account.byKey() && a.account.canConfirm());
  const closed = a.account.drop('devices', 'x');
  await new Promise(go => setTimeout(go));
  assert.equal(a.nav.top().at, 'spareConfirm');
  a.spare.proofGiven(false);
  await assert.rejects(closed, { code: 'cancelled' });
  const typed = a.account.drop('devices', 'x');
  await new Promise(go => setTimeout(go));
  await a.account.useKey(KEY, DOMAIN);
  a.spare.proofGiven(true);
  await typed;
  assert.equal(log.filter(l => l.name === 'DELETE /devices/x').length, 3);
});
test('new here: it says until when, stays signed in and loses nothing', async () => {
  const a = await phone();
  answers({ 'DELETE /devices/x': { code: 'new_sign_in', until: 1e12 }, 'DELETE /devices/y': { code: 'new_sign_in' } });
  const { t } = a.i18n;
  assert.equal(await a.account.attempt(() => a.account.drop('devices', 'x')), false);
  assert.equal(a.store.toast.text, t('error.new_sign_in_when', { when: a.account.moment(1e12) }));
  await a.account.attempt(() => a.account.drop('devices', 'y'));
  assert.equal(a.store.toast.text, t('error.new_sign_in'));
  assert.equal(a.account.signedIn().out, undefined);
});
test('"This was me" stays on this device, and "This wasn’t me" asks the server', async () => {
  const a = await phone();
  const back = { id: 'r 1', how: 'spare', device: 'Linux', at: 1, until: 2, mine: false, refused: false, records: 3 };
  const log = answers({
    'GET /me': { ...ME, returns: [back] },
    'POST /returns/r%201/refuse': { ...ME, returns: [{ ...back, refused: true }] },
    'POST /returns/r%201/records': ME,
  });
  await a.account.refreshMe();
  a.account.nowKnown('r 1');
  assert.ok(a.account.known('r 1'));
  assert.deepEqual(log.names(), ['GET /me']);
  await a.account.refuse('r 1');
  assert.ok(a.account.me().returns[0].refused);
  await a.account.putBack('r 1');
  assert.deepEqual(a.account.me().returns, []);
  assert.ok(a.account.known('r 1'), 'still known after an answer');
});
