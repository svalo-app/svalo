// The second device of a person: what the account has comes there, and what every new phone starts with never goes over it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { phone, server, sync } from './server.mjs';

const settings = p => {
  const { bodyKg, restSeconds, weight, ask, bands, careful } = p.store.S.settings;
  return { gym: p.store.S.gymId, bodyKg, restSeconds, weight, ask, bands: bands.map(b => b.name), careful };
};
const SET = { gym: 'hall', bodyKg: 72, restSeconds: 90, weight: 'side', ask: 'every', bands: ['Red'], careful: ['deadlift'] };
const first = async () => {
  globalThis.fetch = server();
  const a = await phone();
  a.store.update(s => {
    s.gymId = 'hall';
    Object.assign(s.settings, { bodyKg: 72, restSeconds: 90, weight: 'side', ask: 'every', careful: ['deadlift'] });
    s.settings.bands = [{ id: 'r', name: 'Red' }];
  });
  await sync(a);
  return a;
};

test('signing in on a second phone brings the settings there, and does not reset them everywhere', async () => {
  const a = await first();
  const b = await phone();
  await sync(b, a, b);
  assert.deepEqual(settings(b), SET);
  assert.deepEqual(settings(a), SET);
});
test('what was changed on the second phone before signing in counts, the rest comes from the account', async () => {
  const a = await first();
  const b = await phone();
  b.store.update(s => {
    s.settings.bodyKg = 71;
  });
  await sync(b, a, b);
  assert.deepEqual(settings(b), { ...SET, bodyKg: 71 });
  assert.deepEqual(settings(a), { ...SET, bodyKg: 71 });
});
test('the gym at home comes along with its equipment, and is not emptied by the new phone', async () => {
  globalThis.fetch = server();
  const a = await phone();
  a.edit('home', 'part', 'rack', 'here');
  a.edit('home', 'empty', 'hack-squat', 40);
  const home = p => p.store.S.gyms.find(g => g.id === 'home');
  await sync(a);
  const b = await phone();
  await sync(b, a, b);
  for (const p of [a, b]) assert.deepEqual([home(p).answers.rack, home(p).empty], ['here', { 'hack-squat': 40 }]);
});
test('bands from before the sign-in join those of the account', async () => {
  const a = await first();
  const b = await phone();
  b.store.update(s => {
    s.settings.bands = [{ id: 'b', name: 'Blue' }];
  });
  await sync(b, a, b);
  for (const p of [a, b]) assert.deepEqual(settings(p).bands.sort(), ['Blue', 'Red']);
  assert.equal(settings(a).bodyKg, 72);
});
test('a new phone that signs in changes nothing at the server', async () => {
  await first();
  const before = JSON.stringify([...fetch.records]);
  const b = await phone();
  await sync(b, b);
  assert.equal(JSON.stringify([...fetch.records]), before);
});
