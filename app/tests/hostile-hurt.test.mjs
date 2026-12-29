// What hurts stays private, whatever a coach or a server answers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';
import { phone, server, sync } from './server.mjs';

globalThis.location ??= { origin: 'https://gym.example', href: 'https://gym.example/' };
const W = {
  id: 'w',
  name: 'Legs',
  start: Date.now() - 36e5,
  end: Date.now() - 6e4,
  hurt: ['knee', 'quads'],
  items: [{ id: 'i', ex: 'back-squat', sets: [{ kg: 50, n: 5, done: 1 }] }],
};
const clean = (n, o) =>
  assert.ok(
    !/hurt|knee|"quads"/i.test(typeof o === 'string' ? o : (JSON.stringify(o) ?? '')),
    `${n}: ${typeof o === 'string' ? o : JSON.stringify(o)}`,
  );
test('no way out of a workout tells what hurt', () => {
  const all = {
    ...L,
    ...Object.fromEntries(
      Object.entries(L)
        .filter(([, v]) => v && typeof v === 'object')
        .flatMap(([, v]) => Object.entries(v)),
    ),
  };
  const ran = [];
  for (const [n, f] of Object.entries({
    stravaText: all.stravaText,
    strengthOf: all.strengthOf,
    newActivity: all.newActivity,
    planOf: all.planOf,
    handLink: all.handLink,
    toHevy: all.toHevy && (w => all.toHevy(w, () => 'X')),
    printHere: all.printHere,
  })) {
    if (typeof f !== 'function') continue;
    ran.push(n);
    const o = f(structuredClone(W));
    const s =
      typeof o === 'string' && o.includes('#w')
        ? atob(o.split('#w1')[1].slice(0, -4).replaceAll('-', '+').replaceAll('_', '/'))
        : o;
    clean(n, s);
  }
});
test('strange coach answers never count as a yes', async () => {
  for (const coaches of [
    null,
    {},
    'yes',
    [null],
    [{}],
    [{ id: 'c1', name: 'A', history: true, hurts: false }],
    [{ id: 'c1', name: 'A', history: true }],
    [{ id: 'c1', name: 'A', history: true, hurts: true, since: 1 }],
  ]) {
    const s = server({});
    globalThis.fetch = async (u, o) =>
      u.startsWith('/api/coach') ? { ok: true, status: 200, json: async () => ({ coaches, clients: [] }) } : s(u, o);
    const a = await phone([]);
    a.hurts.setHurting(['knee']);
    a.store.update(st => {
      st.live = { workout: { ...W, hurt: undefined, end: undefined }, item: 'i', set: 0 };
    });
    await a.actions.finish();
    await a.coaching.refreshCoach().catch(() => {});
    await sync(a).catch(() => {});
    await new Promise(r => setTimeout(r, 20));
    if (coaches?.[0]?.hurts === true) {
      assert.deepEqual(a.store.S.mine[0].hurt, ['knee'], 'control');
      continue;
    }
    clean(JSON.stringify(coaches), [...s.records.values()]);
    clean('own', a.store.S.mine);
  }
});
