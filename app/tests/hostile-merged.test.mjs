// Switches about privacy when data from several places comes together: only a plain yes opens them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';
import { phone, server, sync } from './server.mjs';

globalThis.location ??= { origin: 'https://gym.example', href: 'https://gym.example/' };
const J = v => ({ ok: true, status: 200, json: async () => structuredClone(v) });
const bad = () => ({
  ok: false,
  status: 400,
  json: async () => ({ error: { code: 'invalid', message: 'unknown field nameless' } }),
});
test('only a plain true opens the switch, and a chosen "no name" is never lost on the way', async () => {
  for (const say of [undefined, null, 'true', 1, {}, [], false, true]) {
    const a = await phone([]);
    const got = [];
    let old = false;
    globalThis.fetch = async (u, o) =>
      u.includes('/feedback/')
        ? got.push(JSON.parse(o.body)) && old && 'nameless' in JSON.parse(o.body)
          ? bad()
          : J({})
        : J({ feedback: [], mayBeNameless: say });
    await a.outbox.askSent();
    a.outbox.hideName(true);
    assert.equal(a.outbox.hidesName(), say === true, JSON.stringify(say));
    a.outbox.write({ kind: 'app', text: 'x', seen: { facts: {}, picture: 'p' } });
    if (say === true) {
      old = true;
      await a.outbox.sendAll().catch(() => {});
      assert.ok(got.length >= 1 && got.every(m => m.nameless === true), JSON.stringify(got));
      assert.equal(a.outbox.waiting().length, 1, 'waits');
      a.outbox.hideName(false);
      await a.outbox.sendAll().catch(() => {});
      assert.ok(
        got.every(m => m.nameless === true),
        'a later change does not name an older message',
      );
      // the server forgets that it can: the screen says "sees your name"
      globalThis.fetch = async () => J({ feedback: [] });
      await a.outbox.askSent();
      assert.equal(a.outbox.hidesName(), false);
      // somebody else on this phone starts without the choice
      a.outbox.hideName(true);
      a.store.book.put('account', 'me', { me: { id: 'petr', name: 'P' }, cursor: null });
      a.account.openAccount();
      assert.equal(a.outbox.mayHide(), false);
    }
    assert.ok(!JSON.stringify(a.store.book.backup(true)).includes('nameless'));
  }
});
test('hevy open: from sync, backup or build 41 never a yes', async () => {
  const s = server({});
  globalThis.fetch = s;
  s.put('settings', 'me', { hevy: { since: null, send: true, open: true, picked: {}, unsure: {} }, hevyOpen: true });
  const a = await phone([
    { kind: 'settings', id: 'me', v: 1, body: { hevy: { since: null, send: true, open: true, picked: {}, unsure: {} } } },
  ]);
  await sync(a);
  assert.equal(a.store.S.settings.hevyOpen, false);
  assert.equal('open' in a.store.S.settings.hevy, false);
  assert.equal(a.store.S.settings.hevy.send, true);
  a.store.update(o => {
    o.settings.hevyOpen = true;
  });
  await sync(a);
  assert.ok(!JSON.stringify([...s.log]).includes('hevyOpen'), 'stays here');
  assert.ok(!JSON.stringify(a.store.book.backup(true)).includes('hevyOpen'));
  const b = await phone([]);
  await b.store.restore?.([
    { kind: 'device', id: 'me', v: 1, body: { hevyOpen: true } },
    { kind: 'settings', id: 'me', v: 1, body: { hevyOpen: true } },
  ]);
  assert.equal(b.store.S.settings.hevyOpen, false);
  const c = await phone([]);
  s.put('settings', 'me', { hevyOpen: true, hevy: { since: null, send: true, picked: {}, unsure: {} } });
  globalThis.fetch = s;
  await sync(c);
  assert.deepEqual([c.store.S.settings.hevyOpen, c.store.S.settings.hevy.send], [false, true]);
});
test('hurt and a shared gym in one workout: no way out names it', async () => {
  const gym = {
    id: 'sg',
    name: 'Iron',
    address: { street: 'Main 1', town: 'Brno', country: 'cz' },
    answers: { rack: 'here' },
    bars: [],
    empty: {},
    ratio: {},
  };
  const w = {
    id: 'abcdefgh12',
    name: 'Legs',
    gym: 'sg',
    start: Date.now() - 36e5,
    end: Date.now() - 6e4,
    hurt: ['knee'],
    bodyKg: 83.7,
    items: [{ id: 'i', ex: 'back-squat', sets: [{ kg: 50, n: 5, done: 1 }] }],
  };
  const a = await phone([
    { kind: 'shared_gym', id: 'sg', v: 1, body: gym },
    { kind: 'workout', id: w.id, v: 1, body: w },
  ]);
  const back = JSON.stringify(a.store.book.backup(true));
  assert.ok(back.includes('Legs') && !back.includes('knee') && !back.includes('hurt'));
  const wall = Object.values(L.gymWall)
    .filter(f => typeof f === 'function')
    .map(f => {
      try {
        return JSON.stringify(f(gym)) ?? '';
      } catch {
        return '';
      }
    })
    .join();
  assert.ok(!/knee|83\.7|Legs/.test(wall));
  assert.ok(!/Main|Iron|knee|83\.7/.test(a.strava?.stravaText?.(w) ?? L.stravaText(w)));
});
