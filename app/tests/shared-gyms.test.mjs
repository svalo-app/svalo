// A gym that many people change: what arrives, what waits, what stays as this person set it, and how a gym is found.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { L, smallStorage, twoGyms } from './app.mjs';
import { phone } from './server.mjs';

// The app tries again after a failure, later and later. That must not keep this file open.
const wait = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...more) => {
  const clock = wait(f, ms, ...more);
  if (ms >= 5000) clock.unref();
  return clock;
};
globalThis.sessionStorage ??= smallStorage();
await L.store.open();
const { S, update } = L.store;
const { arrive, sorted, newsOf, openKept, unsure, doubted, waitsFor } = L.sharedGym;
const base = (more = {}) => ({
  id: 'gym-0001',
  name: 'Fitness MadeUp',
  private: false,
  answers: { cable: 'here', rack: 'here' },
  bars: [{ id: 'barbell', part: 'barbell', kg: 20 }],
  empty: {},
  ratio: {},
  rev: 1,
  ...more,
});
const said = (field, key, from, to, more = {}) => ({
  id: `${field}${key}`,
  gym: 'gym-0001',
  field,
  key,
  from,
  to,
  at: 1,
  sent: true,
  ...more,
});
beforeEach(() =>
  update(s => {
    s.gyms = twoGyms();
    s.edits = [];
    s.mine = [];
    s.gymId = '';
  }),
);

test('changes by others come in at once and are told, the first look at a gym is no news', () => {
  const next = base({ rev: 2, name: 'New', answers: { cable: 'here', 'leg-press': 'here' } });
  assert.equal(arrive(undefined, next, []).news, undefined);
  const { rev: _, ...old } = base();
  assert.equal(arrive(old, next, []).news, undefined, 'a gym from before this version');
  const g = arrive(base(), next, []);
  assert.deepEqual(g.answers, next.answers);
  assert.deepEqual(
    g.news.map(n => [n.field, n.key, n.from, n.to]),
    [
      ['name', undefined, 'Fitness MadeUp', 'New'],
      ['part', 'rack', 'here', null],
      ['part', 'leg-press', null, 'here'],
    ],
  );
  assert.deepEqual(newsOf(g), [], 'not told before it is clear whose change it was');
  assert.equal(
    newsOf(sorted(g, [said('name', undefined, 'Fitness MadeUp', 'New')])).length,
    2,
    'my own from another phone is no news',
  );
  const back = arrive(g, base({ rev: 3 }), []);
  assert.equal(back.news, undefined, 'there and back is nothing');
});
test('what this person set stays while others say something else, until they choose', () => {
  const mine = [said('part', 'cable', 'here', 'gone')];
  const was = base({ answers: { cable: 'gone', rack: 'here' } });
  const g = sorted(arrive(was, base({ rev: 2 }), mine), [...mine, said('part', 'cable', 'gone', 'here', { id: 'x', by: 'P' })]);
  assert.equal(g.answers.cable, 'gone');
  assert.deepEqual(openKept(g), [{ field: 'part', key: 'cable', to: 'gone', theirs: 'here', sure: true }]);
  const again = arrive(g, base({ rev: 3 }), mine);
  assert.deepEqual([again.answers.cable, openKept(again).length], ['gone', 1]);
  // The same person changed their mind on another phone.
  const other = sorted(arrive(was, base({ rev: 2 }), mine), [...mine, said('part', 'cable', 'gone', 'here', { id: 'y' })]);
  assert.deepEqual([other.answers.cable, other.kept], ['here', undefined]);
  // Both choices.
  const put = o =>
    update(s => {
      s.gyms = [o];
    });
  put(g);
  L.sharedGym.keepMine(g.id, openKept(g)[0]);
  const settled = S.gyms.find(o => o.id === g.id);
  assert.deepEqual([settled.answers.cable, openKept(settled)], ['gone', []]);
  assert.equal(openKept(arrive(settled, base({ rev: 4 }), mine)).length, 0, 'not asked twice');
  assert.equal(
    arrive(settled, base({ rev: 5, answers: { cable: 'gone', rack: 'here' } }), mine).kept,
    undefined,
    'they agree now',
  );
  put(g);
  L.sharedGym.takeTheirs(g.id, openKept(g)[0]);
  assert.deepEqual([S.gyms.find(o => o.id === g.id).answers.cable, S.edits], ['here', []], 'nothing is sent for it');
});
test('a part never mentioned and one that is gone are the same; unknown claims are left out', () => {
  const gone = { answers: { cable: 'here', rack: 'here', rope: 'gone' } };
  assert.equal(arrive(base(), base({ rev: 2, ...gone }), []).news, undefined);
  const doubts = [
    { field: 'same', to: 'other-gym', since: 1, mine: true },
    { field: 'removed', to: true, since: 1, mine: false },
  ];
  const g = arrive(base(), base({ rev: 2, doubts }), []);
  assert.deepEqual([g.id, g.doubts], ['gym-0001', undefined]);
});
test('one’s own claim counts on the own phone while it waits, a claim of somebody else only shows', () => {
  const doubts = [
    { field: 'part', key: 'cable', to: 'gone', since: 1, mine: true },
    { field: 'part', key: 'rack', to: 'gone', since: 1, mine: false },
    { field: 'closed', to: true, since: 1, mine: false },
  ];
  const g = arrive(base(), base({ rev: 2, doubts }), []);
  assert.deepEqual([g.answers, g.closed], [{ cable: 'gone', rack: 'here' }, undefined]);
  assert.ok(waitsFor(g, { field: 'part', key: 'cable' }));
  assert.equal(doubted(g).length, 2);
  const both = { ...g, doubts: [...doubts, { field: 'part', key: 'cable', to: 'here', since: 1, mine: false }] };
  assert.equal(doubted(both).length, 2, 'they have answered that one');
  // Saying something about it answers it here at once.
  update(s => {
    s.gyms = [g];
  });
  L.gymEdits.confirm(g.id, doubts[1]);
  L.edit(g.id, 'closed', '', true);
  const now = S.gyms.find(o => o.id === g.id);
  assert.deepEqual([doubted(now), now.answers.rack, !!now.closed], [[], 'here', true]);
  assert.deepEqual(
    S.edits.map(e => [e.field, e.key, e.from, e.to]),
    [
      ['part', 'rack', 'here', 'here'],
      ['closed', undefined, false, true],
    ],
  );
  assert.equal(L.canUndo(S.edits[0]), false, '"still here" changed nothing');
});
test('after a set on something doubted the app asks once, and only when it is clear what was used', () => {
  const doubts = [{ field: 'part', key: 'lat-seat', to: 'gone', since: 1, mine: false }];
  update(s => {
    s.gyms = [base({ doubts })];
    s.gymId = 'gym-0001';
  });
  L.store.hush();
  L.gymNotes.askStill({ needs: [['lat-seat', 'cable']] });
  assert.equal(L.store.toast, null);
  L.gymNotes.askStill({ needs: [['cable'], ['lat-seat']] });
  L.store.toast.undo();
  assert.deepEqual(doubted(L.store.gymNow()), []);
  L.store.hush();
  update(s => {
    s.gyms = [base({ doubts })];
  });
  L.gymNotes.askStill({ needs: [['lat-seat']] });
  assert.equal(L.store.toast, null);
});

// ---- the code for the wall
const { wallCode, readWall, WALL_PARTS } = L.gymWall;
const ADDRESS = { street: 'Příkladná 12', town: 'Brno', country: 'cz' };
test('a gym goes into a code and comes out the same, a private one without its id and address', () => {
  const g = base({ address: ADDRESS, answers: L.only(['cable', 'rack', 'dip-belt', 'dumbbells']) });
  const at = Date.UTC(2026, 11, 25);
  const code = wallCode(g, at + 5e6);
  assert.ok(code.length < 200, `${code.length} characters`);
  const o = readWall(code);
  assert.deepEqual([o.id, o.day, o.gym.name, o.gym.address, o.gym.private], [g.id, at, g.name, ADDRESS, false]);
  assert.deepEqual(Object.keys(o.gym.answers).sort(), Object.keys(g.answers).sort());
  assert.equal(L.possibleCount(L.inside(o.gym)), L.possibleCount(L.inside(g)));
  const own = readWall(wallCode({ ...g, private: true }));
  assert.deepEqual([own.id, own.gym.address, own.gym.private], ['', undefined, true]);
  assert.equal(L.link.codeOf(`https://gym.example/t#${code}`), code);
});
test('every part has its place in the code for good', () => {
  assert.equal(WALL_PARTS.length, new Set(WALL_PARTS).size);
  for (const p of L.PARTS) assert.ok(WALL_PARTS.includes(p.id), `${p.id}: add it at the end of WALL_PARTS`);
  // Codes hang on walls: this one was made on 25 December 2026 and has to open forever.
  assert.deepEqual(WALL_PARTS.slice(0, 3).concat(WALL_PARTS[24], WALL_PARTS[64]), [
    'dumbbells',
    'bench',
    'barbell',
    'leg-press',
    'dip-belt',
  ]);
});
test('a code somebody made up is refused whole', () => {
  const make = text => readWall(L.link.wrap('g1', text));
  const head = (o = {}) => {
    const { name = 'G', id = 'gym-0001', street = 'A 1', town = 'B', country = 'cz', day = '20812', more = '' } = o;
    return `${name}|${id}|${street}|${town}|${country}|${day}${more}\n${o.kit ?? '7'}`;
  };
  assert.equal(typeof make(head()), 'object');
  assert.deepEqual(Object.keys(make(head({ kit: `${'0'.repeat(20)}v` })).gym.answers), [], 'parts of a newer app are left out');
  for (const bad of [
    { name: '' },
    { name: 'x'.repeat(81) },
    { id: '../me' },
    { id: 'home' },
    { street: '' },
    { country: 'xx' },
    { town: 'x'.repeat(81) },
    { day: 'today' },
    { more: '|1' },
    { more: '\n7' },
    { kit: 'Z' },
    { kit: '7'.repeat(101) },
    { kit: '__proto__' },
  ])
    assert.equal(make(head(bad)), 'wrong', JSON.stringify(bad));
  const code = wallCode(base());
  assert.equal(readWall(`${code.slice(0, 9)}A${code.slice(10)}`), 'broken');
  assert.equal(readWall(code.replace('g1', 'g2')), 'newer');
  assert.equal(readWall('1abc'), 'none');
  assert.equal(make(head({ name: 'A\u202eB\u200b' })).gym.name, 'AB', 'signs nobody sees are taken out');
});

// ---- places
const { search, likelyCountry, mapLink, soundAddress, COUNTRIES, countryName } = L.gymPlaces;
test('a gym is found by its name, street or town, without accents', () => {
  const all = [
    base({ id: 'a', name: 'Iron', address: ADDRESS }),
    base({ id: 'b', name: 'Fitness Brno', address: { ...ADDRESS, town: 'Praha' } }),
    base({ id: 'c', name: 'Iron', address: { ...ADDRESS, street: 'Dlouhá 3', town: 'Ostrava' } }),
  ];
  const ids = text => search(all, text).map(g => g.id);
  assert.deepEqual(ids('brno'), ['b', 'a']);
  assert.deepEqual(ids('iron prikl'), ['a']);
  assert.deepEqual(ids('ron'), []);
  assert.deepEqual(ids(' DLOUHA, 3 '), ['c']);
  assert.equal(ids('').length, 3);
});
test('countries, addresses and the way to a map', () => {
  assert.equal(new Set(COUNTRIES).size, 249);
  assert.equal(likelyCountry(['en', 'cs-CZ']), 'cz');
  assert.equal(likelyCountry(['sr-Latn-RS']), 'rs');
  assert.equal(likelyCountry(['en']), '');
  assert.equal(countryName('zz'), L.i18n.t('gym.no_country'));
  assert.ok(
    soundAddress(ADDRESS) &&
      !soundAddress({ ...ADDRESS, town: ' ' }) &&
      !soundAddress({ ...ADDRESS, country: 'zz' }) &&
      !soundAddress(null),
  );
  const g = { name: 'A&B (x)', address: ADDRESS };
  assert.equal(mapLink(g, true), `geo:0,0?q=${encodeURIComponent('Příkladná 12, Brno, CZ')}`);
  assert.match(mapLink(g, false), /^https:\/\/www\.openstreetmap\.org\/search\?query=P/);
  assert.match(mapLink({ ...g, at: [49.2, 16.6] }, true), /^geo:49\.2,16\.6\?q=49\.2,16\.6\(A%26B/);
  assert.match(mapLink({ ...g, at: [49.2, 16.6] }, false), /mlat=49\.2&mlon=16\.6/);
  assert.equal(mapLink({ name: 'x', at: ['1);x', 2] }, true), '', 'only numbers');
  assert.equal(mapLink({ name: 'x' }, true), '');
});

// ---- with a server
const SYNC = { v: 1, results: [], records: [], gyms: [], cursor: '1', more: false, resend: false, notices: 0, proposals: 0 };
/** Answers by "METHOD /path". What is not listed is unknown to the server. */
function answers(table) {
  const log = [];
  globalThis.fetch = async (url, o = {}) => {
    const name = `${o.method ?? 'GET'} ${url.replace('/api', '')}`;
    const body = o.body && JSON.parse(o.body);
    log.push({ name, body, o });
    const a = typeof table[name] === 'function' ? table[name](body) : table[name];
    if (a === undefined || a.code)
      return { ok: false, status: a?.status ?? 404, json: async () => ({ error: { code: 'not_found', message: '', ...a } }) };
    return { ok: true, status: 200, json: async () => structuredClone(a) };
  };
  return Object.assign(log, { table, names: () => log.map(l => l.name) });
}
const server = g => {
  const { private: _, ...rest } = base(g);
  return { ...rest, removed: false };
};
const syncing =
  more =>
  ({ changes }) => ({ ...SYNC, results: changes.map((_, k) => ({ ok: true, rev: k + 1 })), ...more });
test('a sync asks only for the gyms of this phone, and fetches the ones that are missing', async () => {
  const a = await phone();
  a.store.update(s => {
    s.gymId = 'gym-0001';
    s.mine = [{ id: 'w', name: 'W', start: 1e12, end: 1e12 + 1, gym: 'gym-0002', items: [] }];
  });
  const log = answers({ 'POST /sync': syncing(), 'GET /gyms/gym-0001': server() });
  await a.engine.sync();
  assert.deepEqual(log.find(l => l.name === 'POST /sync').body.gyms, ['hall', 'gym-0001']);
  assert.equal(a.store.gymNow().name, 'Fitness MadeUp');
  assert.equal(a.store.gymNow().private, false);
  const before = log.length;
  await a.engine.sync();
  assert.deepEqual(log.names().slice(before), ['POST /sync'], 'what the server does not have is not asked for again and again');
});
test('“gone” waits on the server and counts here; the change of somebody else is told after the history was read', async () => {
  const a = await phone();
  let g = server();
  const log = answers({ 'POST /sync': () => syncing({ gyms: [g] })({ changes: [] }) });
  await a.engine.sync();
  const gym = () => a.store.S.gyms.find(o => o.id === g.id);
  a.edit(g.id, 'part', 'cable', 'gone');
  g = server({ rev: 2, doubts: [{ field: 'part', key: 'cable', to: 'gone', since: 1, mine: true }] });
  log.table['POST /gyms/gym-0001/edits'] = () => ({ results: [{ ok: true, state: 'waits' }], gym: g });
  await a.engine.sync();
  assert.deepEqual([gym().answers.cable, a.store.S.edits[0].state, gym().news], ['gone', 'waits', undefined]);
  // Somebody confirms it and renames the gym.
  g = server({ rev: 3, name: 'Other', answers: { cable: 'gone', rack: 'here' } });
  await a.engine.sync();
  assert.ok(unsure(gym()), 'no history to be had: it stays quiet');
  log.table['GET /gyms/gym-0001/edits'] = {
    edits: [
      { ...said('part', 'cable', 'here', 'gone', { id: a.store.S.edits[0].id }), mine: true, undone: false, state: 'done' },
      { ...said('name', undefined, 'Fitness MadeUp', 'Other', { id: 'n', at: 2 }), mine: false, undone: false },
    ],
  };
  await a.engine.sync();
  assert.deepEqual(
    gym().news.map(n => [n.field, n.from, n.to, n.sure]),
    [['name', 'Fitness MadeUp', 'Other', true]],
  );
  assert.deepEqual(
    a.store.S.edits.map(e => [e.id === 'n', e.by, e.state]),
    [
      [false, undefined, undefined],
      [true, '', undefined],
    ],
  );
});
test('a gym is shared with its address, and one that is there already is shown first', async () => {
  const a = await phone();
  a.store.update(s => {
    s.gyms = [...s.gyms, { ...base({ id: 'mine-001', private: true }), news: [], listed: { country: 'cz', at: 1 } }];
  });
  const mine = a.store.S.gyms.find(g => g.id === 'mine-001');
  const same = [{ id: 'gym-0001', name: 'X', address: ADDRESS }];
  const log = answers({
    'POST /gyms': ({ gym, anyway }) =>
      anyway ? { ...gym, rev: 1, removed: false } : { code: 'conflict', status: 409, now: { same } },
  });
  await assert.rejects(a.engine.shareGym(mine, ADDRESS), e => e.code === 'conflict' && e.now.same.length === 1);
  assert.ok(
    a.store.S.gyms.some(g => g.id === 'mine-001' && g.private),
    'nothing changed here',
  );
  await a.engine.shareGym(mine, ADDRESS, true);
  const { gym } = log.at(-1).body;
  assert.deepEqual([gym.address, gym.place], [ADDRESS, 'Příkladná 12, Brno']);
  assert.ok(!['news', 'listed', 'rev', 'kept', 'doubts'].some(k => k in gym), 'what is only for this phone stays here');
});
test('without an account the list is asked for without a sign-in, only after a tap, then once a week', async () => {
  const a = await phone();
  a.store.book.put('account', 'me', null);
  a.account.openAccount();
  // The shape of docs/api.md: lists of parts, and nothing where there is nothing.
  const listed = { id: 'gym-0001', rev: 1, name: 'Fitness MadeUp', address: ADDRESS, here: ['cable', 'rack'], gone: ['rope'] };
  const log = answers({ 'GET /gym-list/cz': { country: 'cz', at: 1, gyms: [listed, { id: 5 }, null] } });
  await a.gymList.freshen();
  assert.equal(log.length, 0, 'nothing leaves before somebody looks for a gym');
  const gyms = await a.gymList.gymsIn('cz');
  assert.equal(gyms.length, 1, 'what cannot be read is left out');
  assert.deepEqual([gyms[0].answers, gyms[0].bars, gyms[0].empty], [{ cable: 'here', rack: 'here', rope: 'gone' }, [], {}]);
  assert.equal(log[0].o.credentials, 'omit');
  assert.ok(!log[0].o.headers);
  a.gymList.addSeen(a.gymList.fromList(gyms[0], 'cz'), 'gym-0001');
  const gym = () => a.store.S.gyms.find(g => g.id === 'gym-0001');
  await a.gymList.freshen();
  assert.equal(log.length, 1, 'not again within a week');
  log.table['GET /gym-list/cz'].gyms = [{ ...listed, rev: 2, name: 'New name' }];
  await a.gymList.freshen(Date.now() + 8 * 864e5);
  assert.deepEqual([gym().name, gym().news.map(n => [n.field, n.sure])], ['New name', [['name', true]]]);
  assert.equal(log.length, 2);
  // One without an address, found while signed in: the server does not name those to nobody, and the others are renewed all the same.
  a.store.update(s => {
    s.gyms = [{ ...gym(), id: 'gym-0002', listed: { country: 'zz', at: 1 } }, ...s.gyms];
  });
  await a.gymList.freshen(Date.now() + 16 * 864e5);
  assert.equal(log.length, 3);
  assert.equal(log.at(-1).name, 'GET /gym-list/cz');
  log.table['GET /gym-list/cz'] = { code: 'signed_out', status: 401 };
  await assert.rejects(a.gymList.gymsIn('cz'), e => e.code === 'list_closed');
});

test('a gym at somebody’s home is shared without any address', async () => {
  const a = await phone();
  a.store.update(s => {
    s.gyms = [...s.gyms, base({ id: 'mine-002', private: true, address: ADDRESS, place: 'Brno', at: [49, 16] })];
  });
  const log = answers({ 'POST /gyms': ({ gym }) => ({ ...gym, rev: 1, removed: false, mayHide: true }) });
  await a.engine.shareGym(
    a.store.S.gyms.find(g => g.id === 'mine-002'),
    'home',
  );
  const { gym } = log.at(-1).body;
  assert.equal(gym.home, true);
  assert.ok(!['address', 'place', 'at', 'mayHide'].some(k => k in gym));
});
test('when a gym turns out to be a home, its address is gone from everywhere on the phone', async () => {
  const a = await phone();
  const typed = { ...said('address', '', null, ADDRESS), by: undefined };
  const kept = [{ field: 'address', to: ADDRESS, theirs: { ...ADDRESS, street: 'Stará 1' }, sure: true }];
  const news = [{ field: 'address', from: null, to: ADDRESS, sure: true }];
  a.store.update(s => {
    s.gyms = [base({ address: ADDRESS, place: 'Příkladná 12, Brno', at: [49, 16], kept, news })];
    s.edits = [typed];
  });
  a.engine.takeGym(base({ rev: 2, removed: false, home: true }));
  const { S } = a.store;
  assert.ok(!/Příkladná|Stará|49/.test(JSON.stringify([S.gyms, S.edits])), JSON.stringify([S.gyms, S.edits]));
  assert.deepEqual(
    S.gyms[0].news.map(n => [n.field, n.from, n.to]),
    [['home', false, true]],
  );
});
test('saying that a gym is a home takes the address off here at once, and giving it one again brings it back', () => {
  update(s => {
    s.gyms = [base({ address: ADDRESS, place: 'Brno' })];
  });
  L.gymEdits.edit('gym-0001', 'home', '', true);
  assert.deepEqual([S.gyms[0].home, S.gyms[0].address, S.gyms[0].place], [true, undefined, undefined]);
  const server = base({ address: ADDRESS, doubts: [{ field: 'home', to: true, since: 1, mine: true }] });
  const g = arrive(S.gyms[0], { ...server, rev: 2 }, [{ ...S.edits[0], sent: true }]);
  assert.deepEqual([g.home, g.address, g.news], [true, undefined, undefined], 'one’s own claim counts here while it waits');
  L.gymEdits.edit('gym-0001', 'home', '', false);
  L.gymEdits.edit('gym-0001', 'address', '', ADDRESS);
  assert.deepEqual([S.gyms[0].home, S.gyms[0].address], [undefined, ADDRESS]);
});

test('a word that a gym is a home which was not agreed brings the address back, as news and not as a question', () => {
  const was = base({ home: true });
  const mine = { ...said('home', '', false, true), key: undefined };
  const g = arrive(was, base({ rev: 2, address: ADDRESS }), [mine], true);
  assert.deepEqual([g.home, g.address, g.kept], [undefined, ADDRESS, undefined]);
  assert.deepEqual(
    g.news.map(n => [n.field, n.from, n.to]),
    [['home', true, false]],
  );
});
test('a refused word about a home says why, and the address is back without news', async () => {
  for (const [code, words] of [
    ['invalid', /three gyms/],
    ['forbidden', /a week old/],
  ]) {
    const a = await phone();
    const back = { results: [{ ok: false, code }], gym: { ...server(), address: ADDRESS, rev: 2 } };
    answers({ 'POST /sync': syncing(), 'POST /gyms/gym-0001/edits': back });
    a.store.update(s => {
      s.gyms = [base({ home: true })];
      s.edits = [{ id: 'home-word-1', gym: 'gym-0001', field: 'home', from: false, to: true, at: 1 }];
    });
    await a.engine.sync();
    const g = a.store.S.gyms.find(o => o.id === 'gym-0001');
    assert.deepEqual([g.home, g.address, g.news, a.store.S.edits], [undefined, ADDRESS, undefined, []]);
    assert.match(a.store.toast.text, words);
  }
});
test('only what this person said about this very spot of this gym is kept against others', () => {
  const was = base();
  const server = base({ rev: 2, answers: { cable: 'here' } });
  const mine = said('part', 'rack', 'gone', 'here');
  const kept = edit => arrive(was, server, edit ? [edit] : []).kept?.length ?? 0;
  assert.equal(kept(mine), 1, 'control');
  assert.equal(kept(null), 0);
  assert.equal(kept({ ...mine, gym: 'gym-0002' }), 0, 'another gym');
  assert.equal(kept({ ...mine, by: 'Petr' }), 0, 'somebody else');
  assert.equal(kept({ ...mine, undone: true }), 0, 'taken back');
  assert.equal(kept({ ...mine, key: 'cable' }), 0, 'another part');
});
test('the pin goes along when a gym is shared, and the line for older apps is no longer than the server takes', async () => {
  const a = await phone();
  a.store.update(s => {
    s.gyms = [...s.gyms, base({ id: 'mine-002', private: true })];
  });
  const mine = () => a.store.S.gyms.find(g => g.id === 'mine-002');
  // The server says no, so the same gym can be tried again.
  const log = answers({ 'POST /gyms': () => ({ code: 'conflict', status: 409, now: { same: [] } }) });
  const long = { ...ADDRESS, street: 'Ř'.repeat(150) };
  await a.engine.shareGym(mine(), long, false, [49.2, 16.6]).catch(() => {});
  await a.engine.shareGym(mine(), ADDRESS).catch(() => {});
  await a.engine.shareGym(mine(), 'home', false, [49.2, 16.6]).catch(() => {});
  const [first, second, home] = log.map(r => r.body.gym);
  assert.deepEqual([first.at, [...first.place].length], [[49.2, 16.6], 120]);
  assert.ok(!('at' in second));
  assert.ok(!('at' in home) && !('address' in home), 'a home never says where it is');
});
test('every shared gym this phone has heard of is in the list once, a private one never', () => {
  const { known, keepListed } = L.gymKnown;
  update(s => {
    s.gyms = [base(), base({ id: 'gym-0002', rev: undefined }), base({ id: 'mine-001', private: true })];
  });
  assert.deepEqual(
    known().map(g => [g.id, g.rev]),
    [
      ['gym-0001', 1],
      ['gym-0002', 0],
    ],
  );
  keepListed({ gyms: [{ ...base({ rev: 9 }), removed: false }] });
  assert.deepEqual(
    known().map(g => [g.id, g.rev]),
    [
      ['gym-0001', 9],
      ['gym-0002', 0],
    ],
  );
});
test('a value of a gym in words', () => {
  const { t } = L.i18n;
  const { valueText } = L.gymWords;
  assert.equal(valueText('part', 'here'), t('gym.here'));
  assert.equal(valueText('part', 'gone'), t('gym.not_here'));
  for (const none of [undefined, null, ''])
    assert.equal(valueText('part', none), t('gym.unlisted'), 'it may be there all the same');
  for (const none of [undefined, null, '']) assert.equal(valueText('address', none), t('log.none'));
  assert.equal(valueText('empty', 15), '15 kg');
});
test('the likely country: any other counts for more than the one every phone starts with', () => {
  assert.equal(likelyCountry(['en-US', 'de-AT']), 'at');
  assert.equal(likelyCountry(['en-US']), 'us');
});
