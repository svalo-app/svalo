// The phone's clock is put back while a rest, a hold or the warm-up runs.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { L } from './app.mjs';

await L.store.open();
const { S, update } = L.store;
const { actions } = L;
const HOUR = 36e5;
const NOW = Date.now();
const begin = what => {
  update(s => {
    s.live = null;
  });
  actions.start({ name: 'W', regions: [], items: [{ ex: 'bench-press', sets: 3 }] });
  update(s => {
    Object.assign(s.live, what);
  });
};

test('a rest goes on as if the clock had not been put back', () => {
  begin({ rest: { from: NOW - 3e4, until: NOW + 6e4 } });
  actions.clockBack(HOUR, NOW - HOUR);
  assert.deepEqual(S.live.rest, { from: NOW - 3e4 - HOUR, until: NOW + 6e4 - HOUR }, '60 s are left, as before');
});
test('put back while the app was closed, the rest lasts no longer than planned', () => {
  begin({ rest: { from: NOW - 3e4, until: NOW + 6e4 } });
  actions.clockBack(0, NOW - HOUR);
  assert.equal(S.live.rest.until - (NOW - HOUR), 9e4);
});
test('a hold and the warm-up go on too', () => {
  begin({ hold: { from: NOW - 2e4 }, warm: { from: NOW - 6e4 } });
  actions.clockBack(HOUR, NOW - HOUR);
  assert.deepEqual([S.live.hold.from, S.live.warm.from], [NOW - 2e4 - HOUR, NOW - 6e4 - HOUR]);
});
test('a clock put right by a moment, or no workout at all, changes nothing', () => {
  const rest = { from: NOW, until: NOW + 9e4 };
  begin({ rest });
  actions.clockBack(300, NOW - 300);
  assert.deepEqual(S.live.rest, rest);
  update(s => {
    s.live = null;
  });
  actions.clockBack(HOUR, NOW - HOUR);
});
test('only a step back counts: a phone that slept looks like one put forward', () => {
  const { putBack } = L.sound;
  putBack(1e6, 1000);
  assert.equal(putBack(1e6 + 200, 1200), 0);
  assert.equal(putBack(1e6 + 400 - HOUR, 1400), HOUR);
  assert.equal(putBack(1e6 + 600 - HOUR, 1600), 0, 'it is said once');
  assert.equal(putBack(1e6 + 800, 1800), 0);
});
