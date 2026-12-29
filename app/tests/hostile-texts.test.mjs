import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';
import { phone, server, sync } from './server.mjs';

globalThis.location ??= { origin: 'https://gym.example', href: 'https://gym.example/' };
const all = {
  ...Object.fromEntries(
    Object.entries(L)
      .filter(([, v]) => v && typeof v === 'object')
      .flatMap(([, v]) => Object.entries(v)),
  ),
  ...L,
};
const ids = all.EXERCISES.map(e => e.id);
const secret = {
  id: 'w',
  name: 'Zelda day',
  start: Date.now() - 36e5,
  end: Date.now() - 6e4,
  bodyKg: 83.7,
  gym: 'zeldas',
  template: 'zt',
  hurt: ['knee'],
  coach: 'Zelda',
};
test('Strava text of every exercise: sets, name, load and nothing else', () => {
  let n = 0;
  for (const ex of ids)
    for (const kg of [0, 3, 12.5]) {
      const t = all.stravaText({
        ...secret,
        items: [
          {
            id: 'i',
            ex,
            coach: 'Zelda slow',
            note: 'Zelda',
            sets: [
              { kg, n: 8, done: 1, rir: 1, note: 'Zelda' },
              { kg: 99, n: 4 },
            ],
          },
        ],
      });
      n++;
      assert.ok(!/zelda|83[.,]7|86[.,]7|96[.,]2|hurt|rir|undefined|NaN|\[object|99/i.test(t), `${ex}: ${t}`);
      assert.equal(t.split('\n').length, 1, t);
      assert.ok(!/[,;°\r]/.test(t), t);
    }
  assert.ok(n > 1500);
});
test('hevy: private unless exactly switched on', () => {
  const w = { ...secret, items: [{ id: 'i', ex: 'back-squat', sets: [{ kg: 50, n: 5, done: 1 }] }] };
  assert.equal(all.toHevy(w, () => 'X').is_private, true);
  assert.equal(all.toHevy(w, () => 'X', false).is_private, true);
  assert.equal(all.toHevy(w, () => 'X', true).is_private, false);
  assert.ok(!/83\.7|zeldas|knee|zt"/.test(JSON.stringify(all.toHevy(w, () => 'X', true))));
});
test('which servers get the weight switch', () => {
  for (const [v, want] of [
    ['0.1.17', 0],
    ['0.1.18', 1],
    ['0.1.19', 1],
    ['0.2.0', 1],
    ['1.0.0', 1],
    ['', 0],
    ['x', 0],
    [undefined, 0],
    ['0.1', 0],
  ])
    assert.equal(!!all.knowsWeight(v), !!want, String(v));
});
test('hand-over link and templates carry no weight, new settings leave the phone only to the own account', async () => {
  const s = server({});
  globalThis.fetch = s;
  const a = await phone([]);
  a.store.update(st => {
    Object.assign(st.settings, {
      strava: true,
      weighSeen: true,
      weighSkip: 'zskip',
      bodyKg: 83.7,
      bodyAt: 5,
      weighAt: { g: 'end', h: 'sideways' },
    });
  });
  await sync(a).catch(() => {});
  const sent = JSON.stringify([...s.records.values()]);
  assert.ok(sent.includes('83.7'), 'control: weight syncs to the own account');
  assert.ok(!/zskip|weighSeen|"strava"/.test(sent), sent);
  if (L.hand) {
    const link = L.hand.handLink?.({
      ...secret,
      id: 'abcdefgh1234',
      items: [{ id: 'i', ex: 'pull-up', sets: [{ kg: 3, n: 5, done: 1 }] }],
    });
    const raw = atob(link.split('#w1')[1].slice(0, -4).replaceAll('-', '+').replaceAll('_', '/'));
    assert.ok(!/83\.7|knee|zeldas/.test(raw), raw);
  }
});
