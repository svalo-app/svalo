// A new version of the app starts by itself only when nothing can be lost by it: never in a workout, never while something is not saved.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { another, done, item, smallStorage } from './app.mjs';

const quiet = async () => {
  for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));
};
let n = 0;
/** A page with a service worker. waiting: a new version was fetched before. first: nothing looks after this page yet. */
async function page({ waiting = false, first = false, prepare } = {}) {
  const on = {};
  const seen = { reloads: 0, started: [], looks: 0 };
  const listen = (name, f) => {
    on[name] = f;
  };
  const next = { postMessage: m => seen.started.push(m) };
  const worker = {
    waiting: waiting ? next : null,
    update: async () => {
      seen.looks++;
    },
    addEventListener: listen,
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { controller: first ? null : {}, addEventListener: listen, register: async () => worker },
  });
  globalThis.document = { hidden: false, addEventListener: listen };
  globalThis.location = { reload: () => seen.reloads++ };
  globalThis.caches = { keys: async () => ['svalo-later', 'svalo-b', 'svalo-a'] };
  globalThis.localStorage = smallStorage();
  globalThis.indexedDB = undefined;
  const a = await another(`update${n++}`);
  await a.store.open();
  prepare?.(a);
  a.update.watchForUpdates();
  await quiet();
  return { a, on, seen, worker, next };
}
const training = a =>
  a.store.update(s => {
    s.live = {
      workout: { id: 'w', name: 'Legs', start: 1, items: [item('back-squat', done(100, 5))] },
      item: 'back-squat',
      set: 0,
    };
  });

test('a version that waits starts with a page just opened, but not in the middle of a workout', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let ms = 100;
  t.mock.method(performance, 'now', () => ms);
  assert.deepEqual((await page({ waiting: true })).seen.started, ['start']);
  const busy = await page({ waiting: true, prepare: training });
  assert.deepEqual(busy.seen.started, []);
  assert.ok(busy.a.update.updateNow(), 'the person can start it');
  ms = 5000;
  const { a, seen } = await page({ waiting: true });
  assert.deepEqual(seen.started, [], 'somebody already uses this page');
  a.update.startNewer();
  assert.deepEqual([seen.started, seen.reloads], [['start'], 0]);
  assert.equal((await page()).seen.started.length, 0);
});
test('when the new version takes over, the page is opened again once, and only when everything is saved', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { on, seen } = await page();
  on.controllerchange();
  on.controllerchange();
  await quiet();
  assert.equal(seen.reloads, 1);
  const fresh = await page({ first: true });
  fresh.on.controllerchange();
  await quiet();
  assert.equal(fresh.seen.reloads, 0, 'the very first one replaces nothing');
  fresh.on.controllerchange();
  await quiet();
  assert.equal(fresh.seen.reloads, 1);

  const full = await page();
  globalThis.localStorage.setItem = () => {
    throw new Error('full');
  };
  training(full.a);
  await full.a.store.settle();
  assert.notEqual(full.a.store.saves, 'yes');
  full.on.controllerchange();
  await quiet();
  assert.equal(full.seen.reloads, 0, 'the sets are only on this page');
});
test('it looks for a new version when the app comes back and every hour, not while it is hidden', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { on, seen } = await page();
  on.visibilitychange();
  t.mock.timers.tick(36e5);
  assert.equal(seen.looks, 2);
  document.hidden = true;
  on.visibilitychange();
  t.mock.timers.tick(36e5);
  assert.equal(seen.looks, 2);
});
