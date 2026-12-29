// The clock of a phone jumps: summer time, a flight, a wrong time put right. Nothing logged may get lost or end before it began.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { done, item, L } from './app.mjs';

const { store, actions, periods, i18n } = L;
const MIN = 6e4;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const zone = process.env.TZ;
await store.open();
beforeEach(() => {
  process.env.TZ = 'Europe/Bratislava';
  store.update(s => {
    s.live = null;
    s.mine = [];
    s.trash = [];
    Object.assign(s.settings, { ask: 'never', rest: 'auto', restSeconds: 0, easier: null, language: 'en' });
  });
});
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});
/** Sets the clock. The time goes on only when a test says so. */
const at = (t, iso) => t.mock.timers.enable({ apis: ['Date'], now: Date.parse(iso) });
const begin = (sets = 3) => {
  actions.start({ name: 'Legs', regions: [], items: [{ ex: 'back-squat', sets }] });
  store.update(s => {
    for (const q of s.live.workout.items[0].sets) q.kg = 60;
  });
};
const squat = (id, start, end = start + HOUR) => ({ id, name: 'Legs', start, end, items: [item('back-squat', done(100, 5, 2))] });
const have = (...list) =>
  store.update(s => {
    s.mine = list;
  });

test('a flight in the middle of a workout changes neither its length nor its sets', t => {
  at(t, '2026-12-24T09:00:00Z');
  begin();
  t.mock.timers.setTime(Date.parse('2026-12-24T09:10:00Z'));
  actions.tick();
  process.env.TZ = 'America/New_York';
  t.mock.timers.setTime(Date.parse('2026-12-24T09:20:00Z'));
  actions.tick();
  assert.equal(store.S.live.rest.until - store.S.live.rest.from, 120 * 1000);
  const id = actions.finish();
  const w = store.S.mine.find(o => o.id === id);
  assert.equal(w.end - w.start, 20 * MIN);
  assert.equal(w.items[0].sets.length, 2);
});
test('a clock put back during a workout: every set stays, and it does not end before it began', t => {
  at(t, '2026-12-24T12:00:00Z');
  begin();
  actions.tick();
  t.mock.timers.setTime(Date.parse('2026-12-24T10:05:00Z'));
  actions.tick();
  const id = actions.finish();
  const w = store.S.mine.find(o => o.id === id);
  assert.equal(w.items[0].sets.length, 2);
  assert.ok(w.end >= w.start, `${w.end - w.start} ms long`);
});
test('a hold that runs over a clock put back is one second, not less than none', t => {
  at(t, '2026-12-24T12:00:00Z');
  actions.start({ name: 'Core', regions: [], items: [{ ex: 'plank', sets: 1 }] });
  store.update(s => {
    s.live.workout.items[0].sets[0].kg = 0;
    s.live.hold = { from: Date.now() };
  });
  t.mock.timers.setTime(Date.parse('2026-12-24T11:00:00Z'));
  actions.tick();
  assert.equal(store.S.live.workout.items[0].sets[0].n, 1);
  assert.equal(store.S.live.hold, undefined);
});
test('an easier week ends seven days later at midnight, also when summer time begins or ends in it', t => {
  for (const [from, until] of [
    ['2027-03-25T17:00:00+01:00', '2027-04-01T00:00:00+02:00'],
    ['2027-10-28T17:00:00+02:00', '2027-11-04T00:00:00+01:00'],
    ['2026-12-24T17:00:00+01:00', '2026-12-31T00:00:00+01:00'],
  ]) {
    at(t, from);
    L.busy.startEasier();
    assert.equal(store.S.settings.easier.until, Date.parse(until), from);
    t.mock.timers.reset();
  }
});
test('weeks and months lose no workout when the clock changes', t => {
  // 28 March and 31 October 2027 have 23 and 25 hours.
  at(t, '2027-11-15T12:00:00+01:00');
  for (const day of ['2027-03-28', '2027-10-31']) {
    const noon = Date.parse(`${day}T12:00:00Z`);
    const list = Array.from({ length: 28 }, (_, k) => squat(`${day}-${k}`, noon + (k - 14) * DAY));
    // The first and the last quarter of an hour of that day.
    const next = new Date(noon);
    next.setHours(24, 0, 0, 0);
    list.push(squat(`${day}-late`, next.getTime() - 15 * MIN), squat(`${day}-early`, new Date(noon).setHours(0, 15, 0, 0)));
    have(...list);
    const { slots, of } = periods.strip(noon);
    assert.equal(of, 'week');
    const ids = slots.flatMap(o => o.workouts.map(w => w.id));
    assert.equal(new Set(ids).size, ids.length, 'none is counted twice');
    for (let k = 1; k < slots.length; k++) {
      const from = new Date(slots[k].from);
      assert.deepEqual([from.getDay(), from.getHours()], [1, 0], 'a week starts on Monday at midnight');
    }
    const months = [periods.month(periods.monthStart(noon)), periods.month(periods.monthStart(noon, 1))];
    assert.equal(
      months[0].workouts.length + months[1].workouts.length + periods.month(periods.monthStart(noon, -1)).workouts.length,
      30,
    );
    assert.ok(months[0].workouts.some(w => w.id.endsWith('late')));
  }
});
test('today and yesterday go by the calendar of the place where the phone is now', t => {
  at(t, '2027-03-29T00:30:00+02:00'); // the night after the short day
  assert.equal(i18n.day(Date.parse('2027-03-28T23:50:00+02:00')), 'yesterday');
  assert.equal(i18n.day(Date.parse('2027-03-28T00:10:00+01:00')), 'yesterday');
  assert.equal(i18n.day(Date.parse('2027-03-29T00:05:00+02:00')), 'today');
  process.env.TZ = 'America/New_York';
  assert.equal(i18n.day(Date.parse('2027-03-28T23:50:00+02:00')), 'today');
});
test('times on the screen follow a flight without starting the app again', t => {
  at(t, '2026-12-24T12:00:00Z');
  assert.equal(i18n.time(Date.now()), '13:00');
  process.env.TZ = 'America/New_York';
  assert.equal(i18n.time(Date.now()), '7:00');
});
test('a deleted workout is kept for 30 days and not longer', t => {
  at(t, '2026-12-01T12:00:00Z');
  have(squat('w', Date.now() - DAY));
  actions.deleteWorkout('w');
  t.mock.timers.setTime(Date.now() + 29.9 * DAY);
  store.settled();
  assert.equal(store.S.trash.length, 1);
  t.mock.timers.setTime(Date.now() + 0.2 * DAY);
  store.settled();
  assert.equal(store.S.trash.length, 0);
});
