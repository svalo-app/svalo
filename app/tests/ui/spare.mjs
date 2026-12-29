// Ways back in: the spare key made, typed and shown once, somebody who came in with one, and a link that waits.
import assert from 'node:assert/strict';
import { rec, records, visit } from './share.mjs';

const DAY = 864e5;
const KEY = '0123-4567-89ab-cdef-ghjk';
const passkey = { id: 'p', name: 'Android', created: 1e12, used: null };
const device = { id: 'd', name: 'Android', created: 1e12, used: Date.now(), current: true };
const person = (more = {}) => ({
  id: 'u',
  name: 'Eva',
  owner: false,
  mayInvite: false,
  passkeys: [passkey],
  devices: [device],
  spareKey: null,
  returns: [],
  recover: null,
  ...more,
});
const came = (more = {}) => ({
  id: 'r1',
  how: 'spare',
  device: 'Linux',
  at: Date.now() - 36e5,
  until: Date.now() + 7 * DAY,
  mine: false,
  refused: false,
  records: 0,
  ...more,
});
const signedIn = me => Object.fromEntries([rec('account', 'me', { me, cursor: '1', notices: 0, proposals: 0 })]);
/** The part of the server that lets people in. A test changes `state.me`, and says what else is asked. */
async function serving(page, state, more = {}) {
  const asked = [];
  const table = {
    'GET /health': { ok: true, version: '1.1.24', domain: 'localhost' },
    'GET /me': () => state.me,
    'GET /coach': { coaches: [], clients: [] },
    'GET /friends': { sharing: false, friends: [] },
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
    ...more,
  };
  await page.route('**/api/**', async route => {
    const r = route.request();
    const name = `${r.method()} ${new URL(r.url()).pathname.replace('/api', '')}`;
    asked.push({ name, body: r.postDataJSON() });
    const a = typeof table[name] === 'function' ? table[name](r.postDataJSON()) : table[name];
    await route.fulfill({
      status: a?.error ? 403 : a ? 200 : 404,
      json: a ?? { error: { code: 'not_found', message: '' } },
    });
  });
  return asked;
}
const no = (code, more) => ({ error: { code, message: '', ...more } });
/** A browser that cannot make a passkey. */
const without = () => {
  delete window.PublicKeyCredential;
};
const names = asked => asked.map(a => a.name);

const invited = { kind: 'join', history: false, weight: false, expires: Date.now() + DAY, from: 'Adam' };
export const SPARE = {
  'way back: where the server sends mails, the address comes first and the key is the small second choice': [
    { init: without },
    async ({ page, top, look, press, saw, words }) => {
      const state = { me: person({ passkeys: [], email: null, spareKey: { created: Date.now(), doubtful: false } }) };
      await serving(page, state, {
        'GET /ways': { mail: true, password: true },
        'POST /invites/look': invited,
        'POST /join/key': () => ({ me: state.me }),
      });
      await visit(page, `${new URL(page.url()).origin}/#join=CODE`);
      await saw('mail.join');
      assert.equal(await top.getByText(words('spare.join_what')).count(), 0);
      assert.match(await top.getByRole('button', { name: words('mail.join') }).getAttribute('class'), /main/);
      await look('invite');
      await press('spare.or');
      await saw('spare.finder');
      await look('invite-key');
      await top.getByPlaceholder(words('account.your_name')).fill('Eva');
      await press('spare.join');
      await saw('spare.once');
    },
  ],
  'way back: on Home for whoever has none, an address where mails go out': [
    { storage: signedIn(person({ email: null })), locale: 'cs-CZ', dark: true, width: 340, height: 640 },
    async ({ page, top, look, press, saw, words, reload }) => {
      const state = { me: person({ email: null }) };
      const ways = { mail: true, password: false };
      await serving(page, state, {
        'GET /ways': () => ways,
        'POST /me/email': () => ({ flow: 'f', expires: Date.now() + 6e5 }),
      });
      await reload();
      await saw('mail.offer_why');
      await look('home');
      await press('spare.offer', {}, false);
      await saw('mail.whoever');
      await look('way-back');
      await press('weigh.later');
      // Without mails the key is offered as before, in the account.
      ways.mail = false;
      await reload();
      await saw('spare.offer_why');
      // With an address nothing is missing.
      ways.mail = true;
      state.me = person({ email: { address: 'eva@example.com' } });
      await reload();
      await page.waitForTimeout(800);
      assert.equal(await top.getByText(words('spare.offer')).count(), 0);
    },
  ],
  'spare key: the only way in, typed to confirm, a new one shown once': [
    { init: without, storage: signedIn(person({ passkeys: [], spareKey: { created: 1e12, doubtful: true } })) },
    async ({ page, top, sheet, look, press, tab, saw, words }) => {
      const state = { me: person({ passkeys: [], spareKey: { created: 1e12, doubtful: true } }) };
      let fresh = false;
      const asked = await serving(page, state, {
        'POST /signin/key': () => {
          fresh = true;
          return { me: state.me };
        },
        'POST /spare-key': () => {
          if (!fresh) return no('confirm');
          state.me = person({ passkeys: [], spareKey: { created: Date.now(), doubtful: false } });
          return state.me;
        },
      });
      await tab('you');
      await press('account', {}, false);
      await saw('spare.doubtful');
      await look('account');
      await press('spare.new');
      await press('spare.new');
      await saw('spare.confirm');
      await look('confirm');
      const field = sheet.getByPlaceholder(words('spare.title'));
      await field.fill('0123');
      await press('spare.go_on');
      await saw('spare.not_whole');
      await field.fill(KEY);
      await press('spare.go_on');
      await saw('spare.once');
      await look('shown');
      const key = await top.locator('.code.spare').textContent();
      assert.match(key, /^([0-9A-HJKMNP-TV-Z]{4}-){4}[0-9A-HJKMNP-TV-Z]{4}$/);
      assert.ok(!JSON.stringify(await records(page)).includes(key.slice(0, 4) + key.slice(5, 9)), 'kept nowhere');
      assert.ok(!JSON.stringify(asked).includes(key.replaceAll('-', '')), 'sent nowhere');
      await press('spare.have');
      await look('made');
      assert.equal(await top.locator('.code.spare').count(), 0);
    },
  ],
  'spare key: joining and signing in where no passkey can be made': [
    { init: without },
    async ({ page, top, look, press, tab, saw, back, words }) => {
      const state = { me: person({ passkeys: [], spareKey: { created: Date.now(), doubtful: false } }) };
      const asked = await serving(page, state, {
        'POST /invites/look': { kind: 'join', history: false, weight: false, expires: Date.now() + DAY, from: 'Adam' },
        'POST /join/key': () => ({ me: state.me }),
        'POST /signin/key': () => ({ me: state.me }),
        'POST /spare-key': () => {
          state.me = { ...state.me, spareKey: { created: Date.now() + 1, doubtful: false } };
          return state.me;
        },
        'POST /signout': {},
      });
      await visit(page, `${new URL(page.url()).origin}/#join=CODE`);
      await saw('spare.join_what');
      await look('join');
      await top.getByPlaceholder(words('account.your_name')).fill('Eva');
      await press('spare.join');
      await saw('spare.once');
      await look('joined');
      await back();
      await saw('spare.not_yet');
      await look('not-yet');
      // The app was closed with the key on screen: it is gone, so a new one is offered.
      await page.reload();
      await saw('spare.never');
      await look('never-written');
      await press('spare.never', {}, false);
      await saw('spare.never_why');
      await look('never-written-account');
      await press('spare.new');
      await press('spare.new');
      await saw('spare.once');
      await tab('home');
      await press('spare.not_yet', {}, false);
      await press('spare.have');
      await tab('you');
      await press('account', {}, false);
      await press('account.sign_out');
      await top.getByRole('button', { name: words('account.out_keep', { n: 0 }) }).click();
      await press('spare.use');
      await look('sign-in');
      await top.getByPlaceholder(words('spare.title')).fill(KEY);
      await press('account.sign_in');
      await saw('account.your_name');
      assert.equal(asked.findLast(a => a.name === 'POST /signin/key').body.value.length, 43);
    },
  ],
  'spare key: somebody came in, is refused, and what they changed goes back': [
    { storage: signedIn(person({ returns: [came()] })) },
    async ({ page, top, sheet, look, press, saw, words }) => {
      const gone = key => top.getByText(words(key)).waitFor({ state: 'detached' });
      const link = { starts: Date.now() + 2 * DAY, expires: Date.now() + 3 * DAY };
      const state = { me: person({ returns: [came({ records: 4 }), came({ id: 'r2', how: 'link', at: 1e12 })], recover: link }) };
      const became = change => () => {
        state.me = { ...state.me, ...change(state.me) };
        return state.me;
      };
      const asked = await serving(page, state, {
        'POST /returns/r1/refuse': became(m => ({ returns: m.returns.map(r => (r.id === 'r1' ? { ...r, refused: true } : r)) })),
        'POST /returns/r1/records': became(m => ({ returns: m.returns.filter(r => r.id !== 'r1') })),
        'POST /recover/stop': became(() => ({ recover: null })),
      });
      await page.reload();
      await saw('back.link');
      await look('home');
      await press('back.not_me');
      await saw('back.with_link');
      await look('refused');
      await press('back.was_me');
      await press('back.put');
      await gone('back.changed_text');
      await press('back.stop');
      await gone('back.link');
      await look('quiet');
      assert.ok(!names(asked).some(n => n.includes('r2')), '"This was me" asks nobody');
      // Without a passkey the key ends as well, so a new one comes first.
      state.me = person({ passkeys: [], spareKey: { created: 1e12, doubtful: false }, returns: [came({ id: 'r3' })] });
      await page.reload();
      await press('back.not_me');
      await look('new-first');
      await press('back.without');
      await look('without');
      assert.equal(await sheet.getByRole('button').count(), 3, 'tell, close and the one that ends it');
    },
  ],
  'spare key: a new device says what is closed, and until when': [
    { storage: signedIn(person({ returns: [came({ mine: true })] })) },
    async ({ page, look, press, tab, saw }) => {
      const state = { me: person({ returns: [came({ mine: true })] }) };
      await serving(page, state, { 'DELETE /me': no('new_sign_in', { until: Date.now() + 7 * DAY }) });
      await page.reload();
      await tab('you');
      await press('account', {}, false);
      await saw('back.closed');
      await look('account');
      await press('account.delete');
      await press('account.delete_yes');
      await page.locator('.toast').getByText('Closed until').waitFor();
      await look('closed');
      assert.ok(
        (await records(page)).some(r => r.id === 'me' && r.kind === 'account'),
        'still signed in',
      );
    },
  ],
};
