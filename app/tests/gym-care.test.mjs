// The rules of a server for shared gyms: asked only where there are some, and nothing goes out, or is lost, before a yes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L, smallStorage } from './app.mjs';
import { answers, phone } from './server.mjs';

globalThis.sessionStorage ??= smallStorage();
const ID = 'gym-0001';
const gym = (more = {}) => ({
  id: ID,
  name: 'Fitness MadeUp',
  answers: { cable: 'here' },
  bars: [],
  empty: {},
  ratio: {},
  rev: 1,
  ...more,
});
const ME = { id: 'me', name: 'M', owner: false, passkeys: [], devices: [] };
const synced = b => ({
  v: 1,
  records: [],
  gyms: [],
  cursor: '1',
  more: false,
  resend: false,
  notices: 0,
  proposals: 0,
  results: b.changes.map((_, k) => ({ ok: true, rev: k + 1 })),
});
const EDITS = `POST /gyms/${ID}/edits`;
/** gymCare: what the server says about it, undefined for an older one. */
async function person(gymCare) {
  const a = await phone();
  a.store.update(s => {
    s.gyms = [gym({ private: false })];
    s.gymId = ID;
  });
  const log = answers({
    'GET /me': () => ({ ...ME, ...(gymCare ? { gymCare } : {}) }),
    'POST /sync': synced,
    [EDITS]: ({ edits }) => ({ results: edits.map(() => ({ ok: true })), gym: gym({ rev: 2, removed: false }) }),
    [`GET /gyms/${ID}/edits`]: { edits: [] },
  });
  const say = () => a.gymEdits.edit(ID, 'part', 'rack', 'here');
  const unsent = () => a.store.S.edits.filter(e => !e.sent).length;
  return { a, log, say, unsent, sent: () => log.names().filter(n => n === EDITS).length };
}

test('an older server and one without rules get changes at once', async () => {
  for (const care of [undefined, {}]) {
    const { a, say, unsent, sent } = await person(care);
    say();
    await a.engine.sync();
    assert.deepEqual([sent(), unsent(), a.gymRules.heldBack()], [1, 0, 0]);
  }
});
test('a change waits on the phone until the rules are accepted, everything else syncs, and then it goes', async () => {
  const care = { rules: { version: '1', accepted: false } };
  const { a, log, say, unsent, sent } = await person(care);
  say();
  a.store.update(s => {
    s.notes = { ...s.notes, 'back-squat': 'Belt on' };
  });
  await a.engine.sync();
  assert.deepEqual([sent(), unsent(), a.gymRules.heldBack()], [0, 1, 1]);
  assert.ok(
    log.some(l => l.name === 'POST /sync' && l.body.changes.length),
    'the note went',
  );
  assert.equal(a.store.S.gyms[0].answers.rack, 'here', 'it counts here');
  log.table['PUT /rules/accepted'] = ({ version }) => {
    care.rules = { version, accepted: true };
    return {};
  };
  await a.gymRules.acceptRules('1');
  await a.engine.sync();
  assert.deepEqual([sent(), unsent(), a.gymRules.heldBack()], [1, 0, 0]);
});
test('rules that were accepted on another phone, or taken away, hold nothing up', async () => {
  for (const later of [{ rules: { version: '1', accepted: true } }, {}]) {
    const care = { rules: { version: '1', accepted: false } };
    const { a, say, sent } = await person(care);
    say();
    await a.engine.sync();
    assert.equal(sent(), 0);
    delete care.rules;
    Object.assign(care, later);
    await a.engine.sync();
    assert.equal(sent(), 1);
  }
});
test('rules that changed while somebody read them are not accepted unread', async () => {
  const { a, log, say, sent } = await person({ rules: { version: '1', accepted: false } });
  log.table['PUT /rules/accepted'] = { code: 'conflict', status: 409 };
  log.table['GET /rules'] = { version: '2', texts: { en: 'New' } };
  say();
  await assert.rejects(a.gymRules.acceptRules('1'), e => e.code === 'conflict');
  assert.equal(a.gymRules.rulesNow().version, '2');
  await a.engine.sync();
  assert.equal(sent(), 0);
});
test('a private gym has nothing to do with it', async () => {
  const { a, unsent } = await person({ rules: { version: '1', accepted: false } });
  let said = 0;
  a.gymEdits.onSaid(() => said++);
  a.store.update(s => {
    s.gyms = [gym({ id: 'garage-1', private: true })];
  });
  a.gymEdits.edit('garage-1', 'part', 'rack', 'here');
  assert.deepEqual([said, unsent()], [0, 0]);
});
test('the text is cut into headings, lists and paragraphs, and comes in a language the server has', () => {
  const { blocks, rulesText } = L.gymRules;
  assert.deepEqual(blocks('One\ntwo\n\nPlease\n- a\n- b\r\n\r\n\n- <b>c</b>\n'), [
    { lines: ['One', 'two'], list: false },
    { head: 'Please', lines: ['a', 'b'], list: true },
    { lines: ['<b>c</b>'], list: true },
  ]);
  assert.deepEqual(rulesText({ version: '1', texts: { de: 'Regeln' } }), { lang: 'de', text: 'Regeln' });
  assert.equal(rulesText({ version: '1', texts: { de: 'Regeln', en: 'Rules' } }).lang, 'en');
});
