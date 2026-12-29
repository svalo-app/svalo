// Shared gyms and other people: the rules of the server, a report, hiding a person, and what the owner of the server sees.
import assert from 'node:assert/strict';
import { rec } from './share.mjs';

const ID = 'made-up-0001';
const ADDRESS = { street: 'Příkladná 12', town: 'Vzorov', country: 'cz' };
const answers = { barbell: 'here', rack: 'here', dumbbells: 'here' };
const gym = (more = {}) => ({
  id: ID,
  name: 'Fitness MadeUp',
  private: false,
  answers,
  bars: [],
  empty: {},
  ratio: {},
  rev: 1,
  address: ADDRESS,
  ...more,
});
const TEXTS = {
  en: 'Everybody here sees a shared gym.\n\nNot allowed\n- insults\n- advertising',
  cs: 'Sdílené fitko tu vidí každý.\n\nZakázané jsou\n- urážky\n- reklama',
};
const OTHER = {
  id: 'edit-other',
  field: 'part',
  key: 'rack',
  from: null,
  to: 'here',
  at: Date.now() - 864e5,
  undone: false,
  mine: false,
};
const me = (gymCare, owner = false) => ({
  id: 'u',
  name: 'A',
  owner,
  passkeys: [],
  devices: [],
  ...(gymCare ? { gymCare } : {}),
});
/** A server that keeps what is told to it. care: missing for an older one. */
async function serving(page, { care, owner, more = {} } = {}) {
  const at = { hidden: [], sent: [], reports: [], asked: [], care };
  const listed = () => ({
    v: 1,
    country: 'cz',
    at: 1,
    gyms: at.hidden.length ? [] : [{ id: ID, rev: 1, name: 'Fitness MadeUp', address: ADDRESS, here: Object.keys(answers) }],
  });
  const table = {
    'GET /me': () => me(at.care, owner),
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
    'GET /rules': () => ({ version: '1', texts: TEXTS }),
    'PUT /rules/accepted': b => {
      at.care = { rules: { version: b.version, accepted: true } };
      return {};
    },
    'GET /gym-list': () => ({ countries: { cz: { n: 1, at: 1 } } }),
    'GET /gym-list/cz': listed,
    [`GET /gyms/${ID}`]: () => ({ ...gym(), removed: false }),
    [`GET /gyms/${ID}/edits`]: () => ({ edits: at.hidden.length ? [] : [OTHER] }),
    [`POST /gyms/${ID}/edits`]: b => {
      at.sent.push(...b.edits);
      return {
        results: b.edits.map(() => ({ ok: true })),
        gym: { ...gym({ rev: 2 }), removed: false, answers: { ...answers, bench: 'here' } },
      };
    },
    'POST /gyms': b => ({ ...b.gym, rev: 1, removed: false, mine: true }),
    'GET /gym-hidden': () => ({ hidden: at.hidden }),
    'POST /gym-hidden': b => {
      at.hidden = [{ id: 'hid1', at: Date.now(), gym: 'Fitness MadeUp' }];
      at.asked.push(b);
      return { id: 'hid1' };
    },
    'DELETE /gym-hidden/hid1': () => {
      at.hidden = [];
      return {};
    },
    ...more,
  };
  await page.route('**/api/**', async route => {
    const r = route.request();
    const name = `${r.method()} ${new URL(r.url()).pathname.replace('/api', '')}`;
    at.asked.push(name);
    const f = name.startsWith('PUT /gym-reports/') ? b => at.reports.push(b) && {} : table[name];
    if (at.offline) return route.abort();
    await route.fulfill({ status: f ? 200 : 404, json: f ? f(r.postDataJSON()) : { error: { code: 'not_found', message: '' } } });
  });
  return at;
}
const account = (care, owner) => rec('account', 'me', { me: me(care, owner), cursor: '1', notices: 0, proposals: 0 });
const storage = (care, owner) =>
  Object.fromEntries([rec('shared_gym', ID, gym()), rec('settings', 'me', { gymId: ID }), account(care, owner)]);
const NOT_YET = { rules: { version: '1', accepted: false } };
const reload = x => x.page.reload().then(() => x.page.locator('.screen').first().waitFor());
const flip = async (x, part) => {
  await x.unfold();
  await x.top.locator('.parts li', { hasText: part }).first().getByRole('switch').click({ force: true });
};
const bench = { en: /^Flat bench|^Bench/i, cs: /lavi/i };

const rules = lang => async x => {
  const { page, top, sheet, look, press, saw, tab, words } = x;
  const at = await serving(page, { care: NOT_YET });
  await reload(x);
  await look('home');
  assert.equal(await page.locator('.sheet').count(), 0, 'nothing at the start');
  await tab('gym');
  assert.equal(await page.locator('.sheet').count(), 0, 'nothing for looking at a gym');
  await flip(x, bench[lang]);
  await sheet.getByText(words('care.rules')).first().waitFor();
  await saw('care.accept');
  await look('rules-asked');
  assert.match(await sheet.innerText(), lang === 'cs' ? /urážky/ : /insults/);
  await press('weigh.later');
  await saw('care.held', { n: 1 });
  await look('rules-later');
  await flip(x, bench[lang]);
  await flip(x, bench[lang]);
  await page.waitForTimeout(4000);
  assert.equal(await page.locator('.sheet').count(), 0, 'asked once');
  assert.equal(at.sent.length, 0, 'nothing went out before the yes');
  await top.getByText(words('care.held_what')).click();
  await press('care.accept');
  await page.waitForTimeout(1500);
  assert.ok(at.sent.length >= 1, 'the change went after the yes');
  assert.equal(await top.getByText(words('care.held_what')).count(), 0);
  await look('rules-accepted');
  // Read again, with nothing to accept.
  await tab('you');
  await page
    .getByRole('button', { name: words('account'), exact: false })
    .first()
    .click();
  await press('care.hidden');
  await look('hidden-nobody');
  await press('care.rules');
  await look('rules-read');
  assert.equal(await sheet.getByText(words('care.accept')).count(), 0);
};
const without = care => async x => {
  const { page, tab, words, top } = x;
  const at = await serving(page, { care });
  await reload(x);
  await tab('gym');
  await flip(x, bench.en);
  await page.waitForTimeout(4500);
  assert.equal(await page.locator('.sheet').count(), 0);
  assert.equal(at.sent.length, 1, 'it went at once');
  assert.equal(await top.getByText(words('care.say')).count(), care ? 1 : 0);
  assert.ok(!at.asked.includes('GET /rules'));
};
const offline = async x => {
  const { page, tab, words, top, saw } = x;
  const at = await serving(page, { care: NOT_YET });
  await reload(x);
  at.offline = true;
  await tab('gym');
  await flip(x, bench.en);
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('.sheet').count(), 0, 'no question that cannot be answered');
  await saw('care.held', { n: 1 });
  at.offline = false;
  await top.getByText(words('care.held_what')).click();
  await saw('care.accept');
  await x.press('care.accept');
  await page.waitForTimeout(1500);
  assert.equal(at.sent.length, 1);
};
const told = async x => {
  const { page, top, sheet, look, press, saw, tab, back } = x;
  const at = await serving(page, { care: {} });
  await reload(x);
  await tab('gym');
  await top.locator('main').evaluate(e => e.scrollTo(0, e.scrollHeight));
  await look('gym-end');
  await press('gym.log', {}, false);
  await look('log');
  await top.getByRole('button', { name: x.words('care.say') }).click();
  await look('say-change');
  assert.ok(await sheet.locator('.btn.main').isDisabled());
  await press('care.why_offensive');
  await sheet.locator('textarea').fill('Rude words');
  await look('say-why');
  await press('care.report');
  await saw('feedback.thanks');
  assert.deepEqual(at.reports, [{ gym: ID, edit: 'edit-other', why: 'offensive', text: 'Rude words' }]);
  // By the change of somebody without a name.
  await top.getByRole('button', { name: x.words('care.say') }).click();
  await press('care.hide');
  await saw('care.hid');
  assert.deepEqual(
    at.asked.filter(a => typeof a === 'object'),
    [{ gym: ID, edit: 'edit-other' }],
  );
  assert.equal(await top.locator('.rows li').count(), 0, 'their change is gone');
  await look('log-hidden');
  await back();
  await tab('you');
  await page
    .getByRole('button', { name: x.words('account') })
    .first()
    .click();
  await press('care.hidden');
  await look('hidden');
  await press('care.unhide');
  await saw('care.hidden_none');
};
const found = async x => {
  const { page, top, look, press, saw } = x;
  const at = await serving(page, { care: {} });
  await reload(x);
  await x.tab('gym');
  await press('gyms.find');
  await top.locator('.rows li button', { hasText: 'Fitness MadeUp' }).first().click();
  await top.locator('main').evaluate(e => e.scrollTo(0, e.scrollHeight));
  await look('seen');
  await press('care.say');
  await look('say-gym');
  await press('care.hide');
  await saw('care.hid');
  await page.waitForTimeout(600);
  await look('find-without');
  assert.equal(await top.locator('.rows li button', { hasText: 'Fitness MadeUp' }).count(), 0);
  await press('undo');
  await page.waitForTimeout(800);
  await look('find-again');
  assert.equal(at.hidden.length, 0);
  assert.equal(await top.locator('.rows li button', { hasText: 'Fitness MadeUp' }).count(), 1, 'and there again');
};
const REPORTED = [
  {
    n: 2,
    at: Date.now(),
    done: false,
    why: 'offensive',
    text: 'Rude words',
    gym: { id: ID, name: 'Fitness MadeUp', address: ADDRESS, removed: false },
    by: 'Zdeněk',
    edit: OTHER,
  },
  {
    n: 1,
    at: Date.now() - 864e5,
    done: false,
    why: 'private',
    text: '',
    gym: { id: ID, name: 'Fitness MadeUp', address: ADDRESS, removed: false },
    by: null,
  },
];
const owner = async x => {
  const { page, top, look, press, tab, words } = x;
  const acts = [];
  let left = REPORTED;
  await serving(page, {
    care: {},
    owner: true,
    more: {
      'GET /feedback': () => ({ feedback: [], more: false }),
      'GET /feedback/all': () => ({ feedback: [], waiting: 0, more: false }),
      'GET /gym-homes': () => ({ homes: [] }),
      'GET /gym-reports': () => ({ reports: left, waiting: left.length, more: false }),
      'POST /gym-reports/2/act': b => {
        acts.push(b);
        left = left.filter(r => r.n !== 2);
        return {};
      },
      'POST /gym-reports/1/act': b => {
        acts.push(b);
        left = b.what === 'restore' ? [REPORTED[1]] : [];
        return {};
      },
      'PATCH /gym-reports/1': b => {
        acts.push(b);
        left = [];
        return {};
      },
    },
  });
  await reload(x);
  await tab('you');
  await press('help', {}, false);
  await press('feedback', {}, false);
  await top.getByText(words('care.reports_n', { n: 2 })).click();
  await look('reports');
  await press('care.undo');
  assert.equal(acts.length, 0, 'the first tap only asks');
  await press('care.undo_yes');
  await page.waitForTimeout(300);
  await look('reports-one');
  await press('care.remove');
  await press('care.remove_yes');
  await top.getByText(words('care.reports')).waitFor({ state: 'detached' });
  await press('undo');
  await top.getByText(words('care.reports')).waitFor();
  await press('feedback.mark');
  await page.waitForTimeout(300);
  assert.deepEqual(acts, [{ what: 'undo' }, { what: 'remove' }, { what: 'restore' }, { done: true }]);
  assert.equal(await top.getByText(words('care.reports')).count(), 0);
};
/** A gym to share: the rules come first, and what was typed is still there after "Not now". */
const sharing = async x => {
  const { page, top, sheet, look, press, saw, tab, words } = x;
  const at = await serving(page, { care: NOT_YET });
  await reload(x);
  await tab('gym');
  await press('gym.share');
  await top.getByRole('switch').first().click({ force: true });
  await press('gym.share');
  await saw('care.accept');
  await look('rules-sharing');
  await press('weigh.later');
  assert.ok(!at.asked.includes('POST /gyms'));
  await press('gym.share');
  await saw('care.accept');
  await press('care.accept');
  await page.waitForTimeout(1500);
  assert.ok(at.asked.includes('POST /gyms'));
  assert.equal(await sheet.count(), 0);
  assert.equal(await top.getByText(words('care.say')).count(), 0, 'nobody reports their own gym');
  await look('shared');
};
/** What strangers wrote is text and nothing else, wherever it is shown. */
const BAD = '<img src=x onerror="window.ran=1"><script>window.ran=1</script>';
const hostile = async x => {
  const { page, top, sheet, press, tab, words } = x;
  const reported = {
    ...REPORTED[0],
    why: BAD,
    text: BAD,
    by: BAD,
    gym: { ...REPORTED[0].gym, name: BAD, address: { ...ADDRESS, street: BAD } },
    edit: { ...OTHER, field: 'name', key: null, from: BAD, to: BAD },
  };
  await serving(page, {
    care: NOT_YET,
    owner: true,
    more: {
      'GET /rules': () => ({ version: BAD, texts: { en: `${BAD}\n\n${BAD}\n- ${BAD}` } }),
      'GET /gym-hidden': () => ({ hidden: [{ id: BAD, at: Date.now(), gym: BAD, by: BAD }] }),
      'GET /feedback/all': () => ({ feedback: [], waiting: 0, more: false }),
      'GET /gym-homes': () => ({ homes: [] }),
      'GET /gym-reports': () => ({ reports: [reported], waiting: 1, more: false }),
    },
  });
  const clean = async (where, box) => {
    await box.getByText('<img src=x').first().waitFor();
    assert.equal(await page.locator('img[src="x"]').count(), 0, where);
    assert.equal(await page.evaluate(() => window.ran), undefined, where);
  };
  await reload(x);
  await tab('you');
  await press('help', {}, false);
  await press('feedback', {}, false);
  await top.getByText(words('care.reports_n', { n: 1 })).click();
  await clean('reports', top);
  await tab('you');
  await page
    .getByRole('button', { name: words('account') })
    .first()
    .click();
  await press('care.hidden');
  await clean('hidden', top);
  await press('care.rules');
  await clean('rules', sheet);
};
/** An answer that comes late closes only its own sheet. */
const late = async x => {
  const { page, top, sheet, press, tab, words } = x;
  await serving(page, { care: {} });
  await page.route('**/api/gym-reports/**', async route => {
    await new Promise(done => setTimeout(done, 1200));
    await route.fulfill({ status: 200, json: {} });
  });
  await reload(x);
  await tab('gym');
  await press('gym.log', {}, false);
  await top.getByRole('button', { name: words('care.say') }).click();
  await press('care.why_ad');
  await press('care.report');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });
  await page.waitForTimeout(2000);
  assert.equal(await top.locator('h1').innerText(), words('gym.log'), 'the screen below stays');
};
const garage = Object.fromEntries([
  rec('gym', 'garage-1', gym({ id: 'garage-1', name: 'Garage', private: true, address: undefined, rev: undefined })),
  rec('settings', 'me', { gymId: 'garage-1' }),
  account(NOT_YET),
]);
export const CARE = {
  'rules before the first change of a gym': [{ storage: storage(NOT_YET) }, rules('en')],
  'rules in Czech, narrow and light': [
    {
      storage: { ...storage(NOT_YET), ...Object.fromEntries([rec('settings', 'me', { gymId: ID, theme: 'light' })]) },
      locale: 'cs-CZ',
      width: 340,
    },
    rules('cs'),
  ],
  'a server without rules asks nothing': [{ storage: storage({}) }, without({})],
  'an older server shows nothing of rules and reports': [{ storage: storage() }, without(undefined)],
  'rules without a connection': [{ storage: storage(NOT_YET) }, offline],
  'rules before a gym is shared': [{ storage: garage }, sharing],
  'reporting and hiding by a change': [{ storage: storage({}) }, told],
  'reporting and hiding by a change, Czech, dark': [{ storage: storage({}), locale: 'cs-CZ', width: 340, dark: true }, told],
  'hiding by a gym in the list': [
    { storage: Object.fromEntries([rec('settings', 'me', { gymId: '' }), account({})]), dark: true },
    found,
  ],
  'what strangers wrote about gyms is only text': [{ storage: storage(NOT_YET, true) }, hostile],
  'a report that is answered late closes nothing else': [{ storage: storage({}) }, late],
  'reports for the owner of the server': [{ storage: storage({}, true) }, owner],
  'reports for the owner, Czech, dark': [{ storage: storage({}, true), locale: 'cs-CZ', width: 340, dark: true }, owner],
};
