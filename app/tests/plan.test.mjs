// An account without an invite, and what happens when the time of the copy on the server is over.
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
const PRICES = [
  { currency: 'CZK', year: 49_000, month: 6000 },
  { currency: 'EUR', year: 2000, month: 250 },
];
const soon = () => ({ flow: 'FLOW', expires: Date.now() + 6e5 });
const plan = (state, more = {}) => ({ state, until: Date.now() + 1e9, ...more });
const me = p => ({ id: 'me', name: 'M', owner: false, passkeys: [], devices: [], plan: p });

test('without an invite the yes to the terms goes along, with the version that was shown', async () => {
  const a = await nobody();
  const log = answers({
    'GET /ways': { mail: true, signup: { terms: '2027-01-15' }, pay: { test: false, prices: PRICES } },
    'POST /join/mail': soon,
  });
  assert.deepEqual(await a.ways.askWays(''), {
    app: false,
    mail: true,
    password: false,
    signup: '2027-01-15',
    pay: 'real',
    prices: [PRICES[1], PRICES[0]],
  });
  await assert.rejects(a.mail.askCode('join', '', 'm@example.com', 'Eva'), { code: 'link' });
  assert.equal(log.length, 1, 'nobody agrees to anything without having been asked');
  await a.mail.askCode('join', '', 'm@example.com', 'Eva', '2027-01-15');
  assert.deepEqual(log[1].body, { address: 'm@example.com', terms: '2027-01-15', health: true });
  // Other terms meanwhile: the new version is asked for, and the person hears why
  log.table['GET /ways'] = { signup: { terms: '2027-02-01' } };
  log.table['POST /join/mail'] = { code: 'invalid', status: 422, terms: '2027-02-01' };
  await assert.rejects(a.mail.askCode('join', '', 'm@example.com', 'Eva', '2027-01-15'), { code: 'terms' });
  await new Promise(ok => setTimeout(ok));
  assert.equal(a.ways.waysAt('').signup, '2027-02-01');
  log.table['POST /join/mail'] = { code: 'too_many', status: 429, tomorrow: true };
  await assert.rejects(a.mail.askCode('join', '', 'm@example.com', 'Eva', '2027-02-01'), { code: 'too_many_today' });
});
test('prices that make no sense are not offered', async () => {
  const a = await nobody();
  const log = answers({ 'GET /ways': {} });
  for (const [prices, left] of [
    [
      [{ currency: 'EUR', year: 2000, month: null }, { currency: 'USD', year: 2000 }, null],
      [{ currency: 'EUR', year: 2000, month: 0 }],
    ],
    [[{ currency: 'CZK', year: -1, month: '60' }], []],
    [{ currency: 'EUR' }, []],
  ]) {
    log.table['GET /ways'] = { pay: { test: true, prices } };
    assert.deepEqual((await a.ways.askWays('')).prices, left);
  }
});
test('with an invite nothing changes, and an older server offers none of it', async () => {
  const a = await nobody();
  const log = answers({ 'GET /ways': { mail: true, signup: { terms: 'x' } }, 'POST /join/mail': soon });
  await a.ways.askWays('');
  globalThis.location.hash = '#join=INVITE';
  a.links.readLink();
  await a.mail.askCode('join', '', 'm@example.com', 'Eva');
  assert.deepEqual(log[1].body, { address: 'm@example.com', invite: 'INVITE' });
  for (const old of [{ mail: true }, { mail: true, signup: null, pay: null }, { mail: true, signup: 'yes', pay: 0 }]) {
    log.table['GET /ways'] = old;
    const w = await a.ways.askWays('');
    assert.deepEqual([w.signup, w.pay, w.prices], ['', '', []]);
  }
});
test('coming back from paying opens the account once, and says nothing about what was paid', async () => {
  const a = await nobody();
  globalThis.location.hash = '#plan=done';
  assert.equal(a.links.readPaying(), true);
  assert.equal(globalThis.location.hash, '');
  assert.deepEqual([a.links.backFromPaying(), a.links.backFromPaying()], ['done', null]);
  globalThis.location.hash = '#plan=wait';
  assert.equal(a.links.readPaying(), true);
  assert.equal(a.links.backFromPaying(), 'wait');
  for (const other of ['#plan=paid', '#plan=done&x=1', '#planned', '']) {
    globalThis.location.hash = other;
    assert.equal(a.links.readPaying(), false, other);
  }
});

const REST = { v: 1, gyms: [], more: false, resend: false, notices: 0, proposals: 0, records: [] };
const kept = (id, n) => ({ kind: 'note', id, v: 1, body: { text: `mine ${n}` }, rev: 0, unsent: true });
/** A server that takes deletions only once the time is over. */
function resting(state) {
  let rev = 5;
  const table = {
    'GET /me': () => me(plan(state.now)),
    'POST /sync': b => {
      if (state.now === 'ended' && b.changes.some(c => c.body)) return { code: 'ended' };
      return { ...REST, results: b.changes.map(() => ({ ok: true, rev: ++rev })), cursor: String(rev) };
    },
  };
  return answers(table);
}
const settle = () => new Promise(ok => setTimeout(ok, 30));
const sent = log =>
  log.filter(l => l.name === 'POST /sync').map(l => l.body.changes.map(c => `${c.body ? 'save' : 'delete'} ${c.id}`));

test('the time runs out: nothing on the phone is lost, only deletions go, and after paying all of it goes', async () => {
  const state = { now: 'free' };
  const log = resting(state);
  const a = await phone([kept('dip', 1), { ...kept('row', 2), rev: 3, unsent: false }]);
  await a.engine.sync();
  await settle();
  assert.ok(sent(log)[0].includes('save dip'));
  state.now = 'ended';
  log.length = 0;
  a.store.update(s => {
    const { row: _, ...rest } = s.notes;
    s.notes = { ...rest, squat: 'new' };
  });
  await a.engine.sync(true);
  await settle();
  assert.equal(a.account.me().plan.state, 'ended');
  assert.equal(a.account.signedIn().out, undefined, 'nobody is signed out because of it');
  assert.deepEqual(sent(log), [['delete row', 'save squat'], ['delete row']]);
  assert.ok(sent(log).length < 4, `it does not ask in a loop: ${sent(log).length}`);
  assert.deepEqual(a.store.book.get('note', 'squat'), { text: 'new' });
  assert.ok(a.store.book.left.waiting >= 1);
  // Paid on another device
  state.now = 'paid';
  log.length = 0;
  await a.engine.sync(true);
  await settle();
  assert.deepEqual(sent(log)[0], ['save squat']);
  assert.equal(a.store.book.left.waiting, 0);
});
test('after the end many deletions go in as many requests as the server wants', async () => {
  const log = resting({ now: 'ended' });
  const a = await phone(Array.from({ length: 1200 }, (_, k) => ({ ...kept(`n${k}`, k), rev: 1, unsent: false })));
  await a.engine.sync();
  await settle();
  log.length = 0;
  a.store.update(s => {
    s.notes = {};
  });
  await a.engine.sync(true);
  await settle();
  assert.deepEqual(
    sent(log).map(l => l.length),
    [500, 500, 200],
  );
  assert.ok(
    a.store.book.unsent().changes.every(c => c.body),
    'no deletion is left',
  );
});
test('a page that the Android app opened knows it, because nobody may be led from there to paying', async () => {
  for (const [hash, read, by] of [
    ['#app=CHALLENGE', 'readLink', true],
    ['#code', 'askedForCode', true],
    ['#join=INVITE', 'readLink', false],
    ['#plan=done', 'readPaying', false],
  ]) {
    const a = await nobody();
    globalThis.location.hash = hash;
    assert.ok(a.links[read](), hash);
    assert.equal(a.links.openedByApp(), by, hash);
  }
});
