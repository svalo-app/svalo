// Signing in, signing out and shared gyms: what is asked of the server, and what stays on the phone when it says no.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { done, item, L, smallStorage } from './app.mjs';
import { answers, nobody, phone } from './server.mjs';

globalThis.sessionStorage = smallStorage();
globalThis.location = { origin: 'https://gym.example', hash: '', pathname: '/', search: '' };
const ME = { id: 'me', name: 'M', passkeys: [] };
const NEW = { id: 'new', name: 'N', passkeys: [] };
const refused = code => ({ code });
const workout = id => ({ id, name: 'W', start: 1e12, end: 1e12 + 6e5, items: [item('back-squat', done(100, 5))] });
/** A browser with passkeys. */
function passkeys(cancelled = false) {
  const buffer = t => new TextEncoder().encode(t).buffer;
  const shown = [];
  const make = kind => async o => {
    shown.push([kind, o.publicKey]);
    if (cancelled) throw new Error('closed');
    return {
      id: 'k',
      rawId: buffer('k'),
      type: 'public-key',
      response: {
        clientDataJSON: buffer('d'),
        ...(kind === 'create'
          ? { attestationObject: buffer('a') }
          : { authenticatorData: buffer('b'), signature: buffer('s?>') }),
      },
      getClientExtensionResults: () => ({}),
    };
  };
  globalThis.PublicKeyCredential = class {};
  Object.defineProperty(navigator, 'credentials', { value: { create: make('create'), get: make('get') }, configurable: true });
  return shown;
}
const noPasskeys = () => {
  delete globalThis.PublicKeyCredential;
};
const FLOW = { flow: 'f', options: { challenge: 'AAEC', user: { id: 'Zm9v', name: 'x' }, allowCredentials: [{ id: '_-8' }] } };

test('a code signs in, and what is here belongs to that person from then on', async () => {
  const a = await nobody();
  a.store.update(s => {
    s.mine = [workout('w')];
  });
  const log = answers({ 'POST /pair/finish': { me: ME, token: 'T1' }, 'PATCH /me': ({ name }) => ({ ...ME, name }) });
  let arrived = 0;
  a.account.onSignedIn(() => arrived++);
  await a.account.pair(' abc-1 ');
  assert.equal(log[0].body.code, 'ABC-1');
  assert.equal(log[0].headers.authorization, undefined);
  assert.deepEqual([a.account.me(), a.account.undecided(), arrived], [ME, null, 1]);
  assert.equal(a.store.S.mine.length, 1);
  await a.account.rename('Mara');
  assert.equal(log[1].headers.authorization, 'Bearer T1');
  assert.equal(log[1].headers['x-svalo'], '1', 'no other page can ask for this');
  assert.equal(a.account.me().name, 'Mara');
});
test('a wrong code, a server that is down and a strange answer are told apart', async () => {
  const a = await nobody();
  const say = async answer => {
    answers({ 'POST /pair/finish': answer });
    a.store.hush();
    assert.equal(await a.account.attempt(() => a.account.pair('X')), false);
    assert.equal(a.account.me(), undefined);
    return a.store.toast?.text;
  };
  const words = code => a.i18n.t(`error.${code}`);
  assert.equal(await say({ code: 'forbidden' }), words('code'));
  assert.equal(await say({ code: 'too_many' }), words('too_many'));
  assert.equal(await say({ code: 'brand_new' }), words('server'), 'a code of a newer server');
  assert.equal(await say('cut'), words('offline'));
  assert.equal(await say({ page: '<html>', status: 502 }), words('server'));
  assert.equal(await say({ page: '<html>', status: 404 }), words('offline'), 'a page of a hotel network');
  assert.equal(await say({ page: 'null', status: 200 }), words('server'));
  await assert.rejects(
    a.account.attempt(() => Promise.reject(new TypeError('ours'))),
    TypeError,
    'a fault of our own is not hidden',
  );
});
test('a passkey: bytes go to the browser and text to the server, and closing the question says nothing', async () => {
  const a = await nobody();
  const shown = passkeys();
  const log = answers({
    'POST /join/start': FLOW,
    'POST /join/finish': { me: ME },
    'POST /signin/start': FLOW,
    'POST /signin/finish': { me: ME },
  });
  await a.account.join('INV', 'M');
  assert.deepEqual(log[0].body, { invite: 'INV', name: 'M' });
  const [[kind, asked]] = shown;
  assert.equal(kind, 'create');
  assert.deepEqual([...asked.challenge], [0, 1, 2]);
  assert.deepEqual([...asked.user.id], [102, 111, 111]);
  assert.deepEqual([...asked.allowCredentials[0].id], [255, 239]);
  assert.deepEqual(
    [log[1].body.flow, log[1].body.credential.rawId, log[1].body.credential.response.attestationObject],
    ['f', 'aw', 'YQ'],
  );
  await a.account.signIn();
  const { response } = log.at(-1).body.credential;
  assert.deepEqual([response.signature, response.userHandle], ['cz8-', null], 'safe in an address, without = at the end');
  passkeys(true);
  a.store.hush();
  assert.equal(await a.account.attempt(a.account.signIn), false);
  assert.equal(a.store.toast, null);
  assert.deepEqual(a.account.me(), ME);
  noPasskeys();
});
test("somebody else's data on this phone: it goes along, is cleared, or the new sign-in ends", async () => {
  for (const what of ['keep', 'clear', 'undecide']) {
    const a = await phone([{ kind: 'workout', id: 'w', v: 1, body: workout('w'), rev: 3, unsent: false }], '3');
    assert.equal(a.store.S.mine.length, 1, 'the workout is read');
    const log = answers({ 'POST /pair/finish': { me: NEW, token: 'T2' }, 'POST /signout': {} });
    await a.account.pair('X');
    assert.deepEqual(a.account.undecided(), { name: 'N', whose: 'M', moves: null });
    assert.equal(a.account.signedIn().out, true, 'nothing is sent before the answer');
    if (what === 'undecide') {
      await a.account.undecide();
      assert.equal(log.at(-1).headers.authorization, 'Bearer T2', 'the new sign-in ends, not the old one');
      assert.equal(a.account.me().id, 'me');
      assert.equal(a.store.S.mine.length, 1);
    } else {
      a.account.decide(what);
      assert.equal(a.account.me().id, 'new');
      assert.equal(a.account.signedIn().cursor, null, 'everything of the new account comes');
      assert.equal(a.store.S.mine.length, what === 'keep' ? 1 : 0);
      const sent = a.store.book.unsent().changes.filter(c => c.kind === 'workout');
      assert.deepEqual(
        sent.map(c => [c.id, c.base, !!c.body]),
        what === 'keep' ? [['w', 0, true]] : [],
        'and clearing never deletes anything at the server',
      );
    }
    assert.equal(a.account.undecided(), null);
    a.account.decide('clear');
    assert.equal(a.store.S.mine.length, what === 'clear' ? 0 : 1, 'only one answer counts');
  }
});
test('a sign-out without a connection is told to the server later, with the old sign-in', async () => {
  const a = await phone();
  a.account.note({ token: 'OLD' });
  a.account.openAccount();
  const log = answers({ 'POST /signout': 'cut' });
  await a.account.signOut(false);
  assert.equal(a.account.me(), undefined);
  await a.account.finishSignOut();
  assert.ok(a.store.book.get('account', 'owed'), 'still owed');
  log.table['POST /signout'] = {};
  await a.account.finishSignOut();
  assert.equal(log.at(-1).headers.authorization, 'Bearer OLD');
  assert.equal(a.store.book.get('account', 'owed'), null);
  const before = log.length;
  await a.account.finishSignOut();
  assert.equal(log.length, before, 'once is enough');
  // The server answers that this sign-in is gone already: done as well.
  a.store.book.put('account', 'owed', { token: 'OLD' });
  log.table['POST /signout'] = { code: 'signed_out', status: 401 };
  await a.account.finishSignOut();
  assert.equal(a.store.book.get('account', 'owed'), null);
});
test('a serious step wants a fresh passkey of the same person', async () => {
  const a = await phone();
  passkeys();
  let fresh = false;
  let who = ME;
  const log = answers({
    'POST /invites': () => (fresh ? { link: 'L', expires: 1 } : { code: 'confirm' }),
    'POST /signin/start': FLOW,
    'POST /signin/finish': () => {
      fresh = true;
      return { me: who };
    },
    'DELETE /devices/a%2Fb': {},
    'GET /me': { ...ME, name: 'After' },
  });
  assert.equal((await a.account.invite()).link, 'L');
  assert.deepEqual(log.names(), ['POST /invites', 'POST /signin/start', 'POST /signin/finish', 'POST /invites']);
  await a.account.drop('devices', 'a/b');
  assert.equal(a.account.me().name, 'After');
  fresh = false;
  who = NEW;
  const before = log.length;
  await assert.rejects(a.account.invite(), refused('cancelled'));
  assert.equal(
    log
      .names()
      .slice(before)
      .filter(n => n === 'POST /invites').length,
    1,
    "not asked for in somebody else's name",
  );
  noPasskeys();
  const b = await phone();
  fresh = false;
  await assert.rejects(b.account.invite(), refused('confirm'));
});
test('who may invite: what the server says, and with an older one only the owner', async () => {
  const a = await phone();
  const may = me => {
    a.account.note({ me: { ...ME, ...me } });
    return a.account.mayInvite();
  };
  assert.deepEqual(
    [may({}), may({ owner: true }), may({ owner: true, mayInvite: false }), may({ mayInvite: true })],
    [false, true, false, true],
  );
  a.account.note({ notices: 2, proposals: 1 });
  assert.equal(a.account.news(), 3);
});
test('a deleted account leaves the workouts here', async () => {
  const a = await phone();
  a.store.update(s => {
    s.mine = [workout('w')];
  });
  const log = answers({ 'DELETE /me': 'cut' });
  await assert.rejects(a.account.deleteAccount(), refused('offline'));
  assert.deepEqual(a.account.me(), ME, 'not deleted, so still signed in');
  log.table['DELETE /me'] = {};
  await a.account.deleteAccount();
  assert.equal(a.account.me(), undefined);
  assert.equal(a.store.S.mine.length, 1);
});
test('a deletion whose answer was lost: the next try says what a refused sign-in means then', async () => {
  const a = await phone();
  const log = answers({ 'DELETE /me': { code: 'signed_out', status: 401 }, 'GET /me': ME });
  await assert.rejects(a.account.deleteAccount(), refused('signed_out'), 'without a lost answer the sign-in just ran out');
  log.table['DELETE /me'] = 'cut';
  await assert.rejects(a.account.deleteAccount(), refused('offline'));
  assert.equal(a.account.signedIn().ending, true);
  await a.account.refreshMe();
  assert.equal(a.account.signedIn().ending, undefined, 'the account is still there');
  await assert.rejects(a.account.deleteAccount(), refused('offline'));
  log.table['DELETE /me'] = { code: 'signed_out', status: 401 };
  await a.account.deleteAccount();
  assert.equal(a.account.signedIn().out, true);
  assert.equal(a.account.signedIn().ending, true);
});

const SYNC = { v: 1, results: [], records: [], gyms: [], cursor: '1', more: false, resend: false, notices: 0, proposals: 0 };
/** Takes everything that is sent. */
const taking =
  more =>
  ({ changes }) => ({ ...SYNC, results: changes.map((_, k) => ({ ok: true, rev: k + 1 })), ...more });
const gymOf = a => a.store.S.gyms.find(g => g.id === 'hall');
test('changes to a shared gym go to everyone, and one that came too late is said', async () => {
  const a = await phone();
  const shared = { id: 'hall', name: 'Hall', answers: { ghd: 'here' }, bars: [], empty: {}, rev: 4 };
  let results = [{ ok: true }, { ok: false }];
  const log = answers({
    'POST /sync': taking(),
    'POST /gyms/hall/edits': () => ({ results, gym: shared }),
  });
  a.edit('hall', 'part', 'ghd', 'here');
  a.edit('hall', 'part', 'rings', 'gone');
  await a.engine.sync();
  const [{ body }] = log.filter(l => l.name.endsWith('/edits'));
  assert.deepEqual(
    body.edits.map(e => [e.field, e.key, e.to]),
    [
      ['part', 'ghd', 'here'],
      ['part', 'rings', 'gone'],
    ],
  );
  assert.ok(body.edits.every(e => !('sent' in e) && !('gym' in e) && !('at' in e)));
  assert.deepEqual(gymOf(a).answers, { ghd: 'here' }, 'as the server has it now');
  assert.equal(gymOf(a).private, false);
  assert.deepEqual(
    a.store.S.edits.map(e => [e.key, e.sent]),
    [['ghd', true]],
    'the one that lost is not shown as done',
  );
  assert.equal(a.store.toast.text, a.i18n.t('gym.others_changed', { gym: 'Hall', n: 1 }));
  // Something the server cannot read is not sent forever.
  results = [];
  log.table['POST /gyms/hall/edits'] = { code: 'invalid', status: 400 };
  a.edit('hall', 'part', 'rope', 'gone');
  await a.engine.sync();
  const before = log.length;
  await a.engine.sync();
  assert.ok(!log.names().slice(before).includes('POST /gyms/hall/edits'));
  assert.equal(gymOf(a).answers.rope, 'gone', 'here it stays');
});
test('a gym from the server keeps what was changed here and is still on its way', async () => {
  const a = await phone();
  answers({
    'POST /sync': taking({ gyms: [{ id: 'hall', name: 'Hall', answers: { rope: 'here' }, bars: [], empty: {}, rev: 9 }] }),
    'POST /gyms/hall/edits': 'cut',
  });
  a.edit('hall', 'part', 'cable', 'gone');
  await a.engine.sync();
  assert.deepEqual(gymOf(a).answers, { rope: 'here', cable: 'gone' });
  assert.deepEqual(gymOf(a).ratio, {}, 'an older server knows no pulleys');
  const sent = more => ({
    'POST /sync': taking({ gyms: [{ id: 'g2', name: 'G', answers: {}, bars: [], empty: {}, rev: 9, ...more }] }),
  });
  const ids = () => a.store.S.gyms.map(g => g.id);
  answers(sent({}));
  await a.engine.sync();
  assert.ok(ids().includes('g2'));
  answers(sent({ removed: true }));
  await a.engine.sync();
  assert.ok(!ids().includes('g2'));
  assert.ok(ids().includes('hall'), 'a gym nobody mentioned stays');
});
test('the history of a gym: theirs from the server, mine that wait beside them, nothing twice', async () => {
  const a = await phone();
  const e = (id, at, more = {}) => ({ id, field: 'part', key: 'cable', from: null, to: 'here', at, ...more });
  a.store.update(s => {
    s.edits = [
      e('old', 1, { gym: 'hall', sent: true }),
      e('wait', 5, { gym: 'hall' }),
      e('there', 6, { gym: 'hall' }),
      e('x', 2, { gym: 'home' }),
    ];
  });
  answers({ 'GET /gyms/hall/edits': { edits: [e('there', 6, { by: 'P' }), e('new', 3, { by: 'P' })] } });
  await a.engine.fetchEdits('hall');
  assert.deepEqual(
    a.store.S.edits.map(o => o.id),
    ['x', 'new', 'wait', 'there'],
  );
  assert.equal(a.store.S.edits.find(o => o.id === 'there').by, 'P');
});
test('a sign-in that ran out stops the sending, an update that is needed is said', async () => {
  const a = await phone();
  const log = answers({ 'POST /sync': { code: 'update_app', status: 400 } });
  await a.engine.sync();
  assert.equal(a.store.toast.text, a.i18n.t('error.update_app'));
  assert.ok(!a.account.signedIn().out);
  log.table['POST /sync'] = { code: 'signed_out', status: 401 };
  await a.engine.sync();
  assert.equal(a.account.signedIn().out, true);
  const before = log.length;
  await a.engine.sync();
  assert.equal(log.length, before);
  assert.equal(a.engine.syncing(), false);
});
test('a sign-in that was ended from elsewhere: whichever request hears it, the screens say so', async () => {
  const a = await phone();
  answers({ 'GET /me': { code: 'signed_out', status: 401 } });
  await assert.rejects(a.account.refreshMe(), { code: 'signed_out' });
  assert.equal(a.account.signedIn().out, true);
  // Somebody else's question, to another server, says nothing about the person here
  const b = await phone();
  answers({ 'POST https://other.example/email/undo': { code: 'signed_out', status: 401 } });
  await assert.rejects(b.mail.addressBack('https://other.example', 'm@example.com', 'x'), { code: 'signed_out' });
  assert.ok(!b.account.signedIn().out);
});
test('a private gym shared with everybody takes its workouts, its plates and its equipment along', async () => {
  const a = await phone();
  const own = {
    id: 'own-abcdef1',
    name: 'S',
    load: 'body',
    needs: [],
    muscles: {},
    other: { name: 'Sled', gyms: ['home', 'x'] },
  };
  a.store.update(s => {
    s.gymId = 'home';
    s.settings.plates = { on: true, kinds: { home: [20, 10], x: [5] } };
    s.mine = [
      { ...workout('w'), gym: 'home' },
      { ...workout('v'), gym: 'hall' },
    ];
    s.trash = [{ at: Date.now(), workout: { ...workout('t'), gym: 'home' } }];
    s.live = { workout: { ...workout('l'), end: undefined, gym: 'home' }, item: 'warm', set: 0 };
    s.own = [own];
    s.edits = [{ id: 'e', gym: 'home', field: 'name', from: '', to: 'H', at: 1 }];
  });
  let id;
  const log = answers({
    'POST /gyms': ({ gym }) => {
      ({ id } = gym);
      return { ...gym, rev: 1 };
    },
    'POST /sync': taking(),
  });
  const { S } = a.store;
  await a.engine.shareGym(
    S.gyms.find(g => g.id === 'home'),
    'home',
  );
  assert.notEqual(id, 'home', 'every phone has a home');
  assert.deepEqual(
    [S.gymId, S.gyms.map(g => [g.id, g.private])],
    [
      id,
      [
        ['hall', false],
        [id, false],
      ],
    ],
  );
  assert.deepEqual(S.settings.plates.kinds, { [id]: [20, 10], x: [5] });
  assert.deepEqual([S.mine.map(w => w.gym), S.trash[0].workout.gym, S.live.workout.gym], [[id, 'hall'], id, id]);
  assert.deepEqual(S.own[0].other.gyms, [id, 'x']);
  await a.engine.sync();
  assert.ok(!log.names().some(n => n.endsWith('/edits')), 'the gym was sent whole');
});
test('after a cut connection it tries again by itself, each time later', async t => {
  const a = await phone();
  const log = answers({ 'POST /sync': 'cut' });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // Lets every promise that is ready run on.
  const quiet = async () => {
    for (let k = 0; k < 50; k++) await new Promise(r => setImmediate(r));
  };
  await a.engine.sync();
  const after = async ms => {
    t.mock.timers.tick(ms);
    await quiet();
    return log.length;
  };
  assert.equal(log.length, 1);
  assert.deepEqual([await after(4999), await after(1)], [1, 2]);
  assert.deepEqual([await after(9999), await after(1)], [2, 3]);
  log.table['POST /sync'] = taking();
  await after(20_000);
  assert.ok(a.account.signedIn().synced);
  const done = log.length;
  assert.equal(await after(3e5), done, 'then it is quiet');
});
test('a change while a sync runs goes with the next one, at once', async () => {
  const a = await phone();
  let first = true;
  const log = answers({
    'POST /sync': body => {
      if (first && body) {
        first = false;
        a.store.update(s => {
          s.notes = { dip: 'Slow' };
        });
        void a.engine.sync();
      }
      return taking()(body);
    },
  });
  await a.engine.sync();
  while (a.engine.syncing()) await a.engine.sync();
  assert.ok(log.some(l => l.body.changes?.some(c => c.kind === 'note' && c.body.text === 'Slow')));
  assert.deepEqual(a.store.book.unsent().changes, []);
});
test('leaving and coming: what a screen keeps and sign-ins elsewhere end, and the other person starts from the beginning', async () => {
  const a = await nobody();
  const heard = [];
  a.account.onNewPerson(() => heard.push('forget'));
  a.account.onGone(() => heard.push('gone'));
  a.account.onSignedIn(() => heard.push('sync'));
  const log = answers({ 'POST /pair/finish': { me: ME, token: 'T1' }, 'POST /signout': {} });
  await a.account.pair('X');
  assert.deepEqual(heard.splice(0), ['forget', 'sync'], 'nobody was here before');
  a.store.update(s => {
    s.mine = [workout('w')];
  });
  a.account.note({ cursor: 'e.7.0', kinds: 'workout' });
  await a.account.signOut(false);
  assert.deepEqual(heard.splice(0), ['forget', 'gone']);
  assert.equal(log.at(-1).headers.authorization, 'Bearer T1');
  await a.account.pair('X');
  assert.deepEqual([a.account.signedIn().cursor, a.account.signedIn().kinds], ['e.7.0', 'workout'], 'the same person goes on');
  assert.equal(a.store.book.get('account', 'last'), null, 'and nobody has left');
  await a.account.signOut(false);
  heard.length = 0;
  log.table['POST /pair/finish'] = { me: NEW, token: 'T2' };
  await a.account.pair('X');
  assert.deepEqual(heard, ['forget'], 'only asked so far');
  a.account.decide('keep');
  assert.deepEqual(heard, ['forget', 'gone', 'forget', 'sync']);
  assert.deepEqual([a.account.signedIn().cursor, a.account.signedIn().kinds], [null, undefined]);
  assert.deepEqual([a.account.signedIn().notices, a.account.signedIn().proposals, a.account.news()], [0, 0, 0]);
});
test('signed out with clearing: the workouts are gone here, and the account is not told to delete anything', async () => {
  const a = await phone([{ kind: 'workout', id: 'w', v: 1, body: workout('w'), rev: 3 }], '3');
  answers({ 'POST /signout': {}, 'POST /pair/finish': { me: ME } });
  await a.account.signOut(true);
  assert.deepEqual([a.store.S.mine, a.account.me(), a.account.news()], [[], undefined, 0]);
  assert.equal(a.store.book.get('account', 'last'), null);
  await a.account.pair('X');
  assert.equal(a.account.signedIn().cursor, null, 'everything comes again');
  assert.deepEqual(
    a.store.book.unsent().changes.filter(c => !c.body),
    [],
  );
});
test('the account is deleted: what stays here belongs to no sync that could go on', async () => {
  const a = await phone([{ kind: 'workout', id: 'w', v: 1, body: workout('w'), rev: 3 }], 'e.3.0');
  answers({ 'DELETE /me': {} });
  await a.account.deleteAccount();
  assert.deepEqual(a.store.book.get('account', 'last'), { id: 'me', name: 'M' });
  assert.deepEqual(
    a.store.book
      .unsent()
      .changes.map(c => [c.id, c.base])
      .filter(([id]) => id === 'w'),
    [['w', 0]],
  );
});
test('an old sign-out of the website never ends a new sign-in', async () => {
  const a = await phone();
  const log = answers({ 'POST /signout': 'cut', 'POST /pair/finish': { me: ME } });
  await a.account.signOut(false);
  assert.deepEqual(a.store.book.get('account', 'owed'), { list: [{}] }, 'the cookie is the sign-in');
  assert.equal(a.store.toast.text, a.i18n.t('account.out_later'));
  log.table['POST /signout'] = {};
  await a.account.pair('X');
  const before = log.length;
  await a.account.finishSignOut();
  assert.deepEqual([log.length, a.store.book.get('account', 'owed')], [before, null]);
});
test('a device is called by what it is', async () => {
  const was =
    Object.getOwnPropertyDescriptor(navigator, 'userAgent') ?? Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgent');
  const a = await nobody();
  const log = answers({ 'POST /pair/finish': { code: 'forbidden' } });
  const devices = {
    'Mozilla/5.0 (Linux; Android 14)': 'Android',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)': 'iPhone',
    'Mozilla/5.0 (iPad; CPU OS 12_0 like Mac OS X)': 'iPhone',
    'Mozilla/5.0 (Windows NT 10.0; Win64)': 'Windows',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)': 'Mac',
    'Mozilla/5.0 (X11; Linux x86_64)': 'Linux',
  };
  for (const [agent, name] of Object.entries(devices)) {
    Object.defineProperty(navigator, 'userAgent', { value: agent, configurable: true });
    await a.account.pair('X').catch(() => {});
    assert.equal(log.at(-1).body.device, name);
    assert.ok(!('token' in log.at(-1).body), 'only the Android app asks for a token');
  }
  Object.defineProperty(navigator, 'userAgent', was);
});
test('one more passkey is made after a fresh one, and the list is asked for again', async () => {
  const a = await phone();
  passkeys();
  const log = answers({
    'POST /passkeys/start': FLOW,
    'POST /passkeys/finish': {},
    'GET /me': { ...ME, name: 'Two keys' },
  });
  await a.account.addPasskey();
  assert.deepEqual(log.names(), ['POST /passkeys/start', 'POST /passkeys/finish', 'GET /me']);
  assert.deepEqual([log[1].body.flow, log[1].body.credential.response.transports], ['f', []]);
  assert.equal(a.account.me().name, 'Two keys');
  log.table['POST /passkeys/finish'] = { code: 'forbidden' };
  await assert.rejects(a.account.addPasskey(), refused('passkey'), 'named after what was refused');
  Object.defineProperty(navigator, 'credentials', { value: { create: async () => null }, configurable: true });
  await assert.rejects(a.account.addPasskey(), refused('cancelled'));
  noPasskeys();
});
test('what goes with a request: the person with the cookie, a token alone, a name for what may happen only once', async () => {
  const a = await phone();
  const log = answers({ 'GET /x': {}, 'POST /x': {}, 'POST /signout': {} });
  const seen = async (...o) => {
    await a.api.call(...o);
    return log.at(-1).headers;
  };
  assert.deepEqual(await seen('GET', '/x'), { 'x-svalo-person': 'me' });
  assert.deepEqual(await seen('POST', '/x', {}, { once: 'n1' }), {
    'content-type': 'application/json',
    'x-svalo': '1',
    'idempotency-key': 'n1',
    'x-svalo-person': 'me',
  });
  assert.deepEqual(await seen('POST', '/x', undefined, { as: { at: '', token: 'T' } }), {
    'x-svalo': '1',
    authorization: 'Bearer T',
  });
  assert.ok(!('x-svalo-person' in (await seen('POST', '/signout', {}))), 'signing out ends whatever sign-in the browser has');
  a.api.speakAs({ at: '', token: 'MINE', whose: 'me' });
  assert.deepEqual(await seen('GET', '/x'), { authorization: 'Bearer MINE' });
  assert.deepEqual(await seen('GET', '/x', undefined, { as: { at: '', token: 'T' } }), { authorization: 'Bearer T' });
});
test('an answer for the person before is thrown away, also when it fails', async () => {
  const a = await phone();
  for (const ends of ['answer', 'cut']) {
    globalThis.fetch = async () => {
      a.api.nextTurn();
      if (ends === 'cut') throw new TypeError('no connection');
      return { ok: true, status: 200, json: async () => ({ id: 'theirs' }) };
    };
    await assert.rejects(a.api.call('GET', '/me'), refused('cancelled'));
  }
});
test('server trouble from 500 on, and only a plain "not allowed" gets the name of the thing', async () => {
  const a = await phone();
  const asked = async (status, page = '{}') => {
    globalThis.fetch = async () => ({ ok: status < 400, status, json: async () => JSON.parse(page) });
    return a.api.call('GET', '/me').then(
      () => 'fine',
      e => e.code,
    );
  };
  assert.deepEqual([await asked(499), await asked(500), await asked(200)], ['offline', 'server', 'fine']);
  assert.equal(await asked(200, '{"error":{"code":"conflict"}}'), 'conflict', 'a refusal counts whatever the number');
  const named = code => a.api.about('link', Promise.reject(new a.api.ApiError(code, 'why'))).catch(e => [e.code, e.message]);
  assert.deepEqual(
    [await named('forbidden'), await named('conflict')],
    [
      ['link', 'why'],
      ['conflict', 'why'],
    ],
  );
  globalThis.fetch = async () => ({ ok: false, blob: async () => 'an error page' });
  await assert.rejects(a.api.fileBeside('chunk.js'), refused('offline'));
});
test('the sign-in is still there after the app was closed, and gone after signing out', async () => {
  const a = await nobody();
  answers({ 'POST /pair/finish': { me: ME, token: 'T1' }, 'POST /signout': {} });
  const saved = () => a.store.book.get('account', 'me');
  await a.account.pair('X');
  assert.deepEqual([saved().me, saved().token], [ME, 'T1']);
  a.account.note({ out: true });
  await a.account.pair('X');
  assert.ok(!('out' in saved()), 'signed in again');
  await a.account.signOut(false);
  assert.equal(saved(), null);
});
test('somebody else on an empty phone: sign-ins of the last person elsewhere end without a question', async () => {
  const a = await nobody();
  answers({ 'POST /pair/finish': { me: ME }, 'POST /signout': {} });
  await a.account.pair('X');
  await a.account.signOut(false);
  let gone = 0;
  a.account.onGone(() => gone++);
  answers({ 'POST /pair/finish': { me: NEW } });
  await a.account.pair('X');
  assert.deepEqual([a.account.undecided(), a.account.me(), gone], [null, NEW, 1]);
});

test('body weight for a coach or an AI is offered only with a server that can keep it', () => {
  const { knowsWeight } = L.sees;
  assert.deepEqual(['0.1.18', '0.1.20', '0.2.0', '1.0.0'].map(knowsWeight), [true, true, true, true]);
  assert.deepEqual(
    ['0.1.17', '0.1.9', '0.0.30', '', 'x', undefined].map(v => knowsWeight(v)),
    Array(6).fill(false),
  );
});
