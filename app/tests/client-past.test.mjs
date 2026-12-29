// What a coach sees of a client's past workouts: the last time under a plan, every time of one exercise, and nothing without the switch.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { phone } from './server.mjs';

const app = await phone();
const { coaching, clientPast, chart, words } = app;
const DAY = 864e5;
const NOW = 1.79e12;
const answer = v => ({ ok: true, status: 200, json: async () => structuredClone(v) });
const says = (code, status) => ({ ok: false, status, json: async () => ({ error: { code, message: '' } }) });
/** The server sends sets without a tick. */
const past = (id, days, items, more = {}) => ({
  id,
  name: 'W',
  start: NOW - days * DAY,
  end: NOW - days * DAY + 36e5,
  items: items.map(([ex, ...sets], k) => ({
    id: `${id}-${k}`,
    ex,
    sets: sets.map(([kg, n, rir]) => ({ kg, n, ...(rir == null ? {} : { rir }) })),
  })),
  ...more,
});
let shared = true;
let pages = [];
let asked = [];
beforeEach(async () => {
  shared = true;
  asked = [];
  globalThis.fetch = async u => {
    const url = String(u);
    if (url.endsWith('/coach')) return answer({ coaches: [], clients: [{ id: 'eva', name: 'Eva', history: shared, since: 1 }] });
    asked.push(url);
    if (!shared) return says('forbidden', 403);
    return answer(pages[asked.length - 1]);
  };
  await coaching.refreshCoach();
});
const load = async (...list) => {
  [pages, asked] = [list, []];
  await coaching.loadPast('eva');
};

test('the last time is the latest one, with its sets as done', async () => {
  await load({
    workouts: [past('b', 2, [['bench-press', [70, 8], [70, 8], [70, 7, 2]]]), past('a', 6, [['bench-press', [67.5, 8]]])],
    more: false,
  });
  const last = coaching.lastOf('eva', 'bench-press');
  assert.equal(last.at, NOW - 2 * DAY);
  assert.match(words.setsText(last.item), /70.*8, 8, 7/);
  assert.equal(words.leftOver(last.item), '2 reps left');
  assert.equal(coaching.lastOf('eva', 'back-squat'), null);
  assert.equal(coaching.timesOf('eva', 'bench-press').length, 2);
});
test('the same version comes before a newer time in another one', async () => {
  const [plain, other] = ['pull-up', 'pull-up~help:machine'];
  assert.notEqual(app.record(plain), app.record(other));
  await load({ workouts: [past('b', 1, [[other, [20, 8]]]), past('a', 5, [[plain, [0, 5]]])], more: false });
  assert.equal(coaching.lastOf('eva', plain).item.ex, plain);
  assert.equal(coaching.lastOf('eva', other).item.ex, other);
  assert.equal(coaching.timesOf('eva', plain).length, 2, 'the list holds every version');
  await load({ workouts: [past('b', 1, [[other, [20, 8]]])], more: false });
  assert.equal(coaching.lastOf('eva', plain).item.ex, other, 'better than nothing, and the screen names the version');
});
test('how hard it was: the last set alone in words, several each, and nothing where nobody said', () => {
  const of = (...rirs) => words.leftOver({ id: 'i', ex: 'bench-press', sets: rirs.map(rir => ({ kg: 70, n: 8, done: 1, rir })) });
  assert.equal(of(undefined, undefined), '');
  assert.equal(of(undefined, 1), '1 rep left');
  assert.equal(of(undefined, 5), '4 or more reps left');
  assert.equal(of(3, undefined, 0), 'reps left: 3, –, 0');
  assert.equal(of(5, 2), 'reps left: 4+, 2');
  assert.equal(of(2, undefined), 'reps left: 2, –', 'not taken for the last set');
});
test('older workouts are added below, asked for from the oldest one here', async () => {
  await load(
    { workouts: [past('b', 1, [['bench-press', [70, 8]]])], more: true },
    { workouts: [past('a', 9, [['bench-press', [60, 8]]])], more: false },
  );
  assert.equal(coaching.pastOf('eva').more, true);
  await coaching.loadPast('eva', true);
  assert.match(asked[1], new RegExp(`before=${NOW - DAY}$`));
  assert.deepEqual(
    coaching.pastOf('eva').workouts.map(w => w.id),
    ['b', 'a'],
  );
  assert.equal(coaching.pastOf('eva').more, false);
});
test('nothing is left once the client switches it off, also when the coach finds out only by asking', async () => {
  const one = { workouts: [past('b', 1, [['bench-press', [70, 8]]])], more: false };
  await load(one);
  shared = false;
  await coaching.refreshCoach();
  assert.equal(coaching.pastOf('eva'), undefined);
  assert.equal(coaching.lastOf('eva', 'bench-press'), null);
  shared = true;
  await coaching.refreshCoach();
  asked = [];
  await load(one);
  assert.ok(coaching.pastOf('eva'));
  shared = false;
  await coaching.loadPast('eva');
  assert.equal(coaching.clients()[0].history, false, 'the screens can say why');
  shared = true;
  await coaching.refreshCoach();
  assert.equal(coaching.pastOf('eva'), undefined, 'it does not come back by itself');
});
test("the chart is the client's, and never guesses with the coach's body weight", async () => {
  const twice = (ex, a, b, more) => ({ workouts: [past('b', 1, [[ex, a]], more), past('a', 8, [[ex, b]], more)], more: false });
  await load(twice('bench-press', [70, 8, 2], [60, 8, 2]));
  const { points, unit } = chart.progress('bench-press', clientPast.chartOf('eva', 'bench-press'));
  assert.equal(unit, 'kg');
  assert.ok(points.length === 2 && points[1].v > points[0].v);
  await load(twice('pull-up', [0, 8], [0, 6]));
  assert.equal(chart.progress('pull-up', clientPast.chartOf('eva', 'pull-up')).unit, 'reps');
  await load(twice('pull-up', [10, 5], [0, 8]));
  assert.equal(clientPast.chartOf('eva', 'pull-up'), null, 'fewer reps with 10 kg more is not weaker');
  await load(twice('pull-up', [10, 5], [0, 8], { bodyKg: 70 }));
  assert.equal(chart.progress('pull-up', clientPast.chartOf('eva', 'pull-up')).unit, 'kg');
});
