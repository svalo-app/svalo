// The text for Strava, and where the camera stands for the picture.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { done, item, L } from './app.mjs';

const { store } = L;
await store.open();
const language = l =>
  store.update(s => {
    s.settings.language = l;
  });
beforeEach(() => language('en'));
const text = (...items) => L.stravaText({ id: 'w', name: 'Secret name', start: 0, bodyKg: 81, gym: 'home', items });
const timed = (n, kg = 0) => ({ kg, n, done: 1 });

test('equal sets in a row are one line, others have their own, in the order they were done', () => {
  assert.equal(
    text(item('bench-press', done(60, 8), done(60, 8), done(65, 6), done(60, 8)), item('plank', timed(45), timed(45), timed(45))),
    '2x8 Barbell Bench press 60 kg\n1x6 Barbell Bench press 65 kg\n1x8 Barbell Bench press 60 kg\n3x45 seconds Plank',
  );
});
test('how hard a set was does not split a line', () => {
  assert.equal(text(item('deadlift', done(100, 5, 3), done(100, 5, 1))), '2x5 Barbell Deadlift 100 kg');
});
test('the names are English and say the equipment, also when the app speaks Czech', () => {
  const all = text(item('lateral-raise', done(8, 12)), item('kettlebell-swing', done(20, 10)), item('leg-press', done(120, 10)));
  assert.equal(all, '1x12 Dumbbell lateral raise 8 kg\n1x10 Kettlebell swing 20 kg\n1x10 Leg press 120 kg');
  language('cs');
  assert.equal(
    text(item('lateral-raise', done(8, 12)), item('kettlebell-swing', done(20, 10)), item('leg-press', done(120, 10))),
    all,
  );
});
test('weight on the body, help from a machine or a band, and negatives are told apart', () => {
  const one = (ex, s) => text(item(ex, s));
  assert.equal(one('pull-up', done(0, 8)), '1x8 Pull-up');
  assert.equal(one('pull-up', done(10, 5)), '1x5 Pull-up 10 kg');
  assert.equal(one('chin-up', done(10, 5)), '1x5 Weighted Chin-up 10 kg');
  assert.equal(one('dip', done(10, 5)), '1x5 Weighted Dip 10 kg');
  assert.equal(one('dip', done(0, 5)), '1x5 Dip');
  assert.equal(one('pull-up~help:machine', done(30, 8)), '1x8 Machine Assisted Pull-up');
  assert.equal(one('pull-up~help:band', done(5, 8)), '1x8 Band Assisted Pull-up');
  assert.equal(one('pull-up', { ...done(0, 3), down: true }), '1x3 Negative Pull-up');
  assert.equal(one('pull-up~grip:wide', done(0, 8)), '1x8 Wide Grip Pull-up');
});
test('sets that were not done, an empty workout, body weight, gym and the name stay out', () => {
  assert.equal(text(item('back-squat', { kg: 100, n: 5 }, { kg: 100, n: 0, done: 1 })), '');
  assert.doesNotMatch(text(item('back-squat', done(100, 5))), /Secret|81|home/);
});
test('the grip stands in front of the equipment, other choices behind the name', () => {
  assert.equal(L.nameThere('bench-press~grip:close'), 'Close Grip Barbell Bench press');
  assert.equal(L.nameThere('goblet-squat'), 'Goblet squat heels raised');
  assert.equal(L.nameThere('chin-up~grip:close', false, true), 'Weighted Close Grip Chin-up');
  assert.match(L.nameThere(L.OFFERED.find(e => e.name.includes('°')).id), /45 degree/);
});
test('no line of any exercise or version holds a comma or a degree sign, which would split it or be misread', () => {
  const ids = L.OFFERED.flatMap(e => [
    e.id,
    ...L.choices(e).flatMap(g => g.values.filter(Boolean).map(v => `${e.id}~${g.id}:${v}`)),
  ]);
  assert.ok(ids.length > L.OFFERED.length + 200);
  for (const id of ids) assert.match(text(item(id, done(22.5, 5))), /^1x5 (seconds )?[^,;°\n]*[^,;°\s]$/, id);
});
test('a name somebody gave their own exercise is made safe too', () => {
  store.update(s => {
    s.own = [{ id: 'own-abcdefgh', name: 'Row, 30° left;\nright', load: 'stack', muscles: {}, needs: [], made: 1 }];
  });
  assert.doesNotMatch(text(item('own-abcdefgh', done(20, 5))), /[,;°\n]/);
});
test('every exercise gives one line without a gap or a line break', () => {
  for (const e of L.OFFERED) assert.match(text(item(e.id, done(20, 5))), /^1x5 (seconds )?\S.*\S$/, e.id);
});

const body = { y: 0.86, span: 1.92 };
/** A patch of skin: height from and to, half its width, facing the front (1) or the back (-1). */
const patch = (low, high, half, facing, work) =>
  Array.from({ length: 60 }, (_, k) => ({
    p: [half * (k % 2 ? 1 : -1), low + ((high - low) * k) / 59, 0.1 * facing],
    n: [0, 0, facing],
    work,
  }));
test('a side is shown close to what worked there, and nothing that worked hard is cut off', () => {
  const push = [...patch(1.15, 1.4, 0.18, 1, 0.9), ...patch(0.9, 1.3, 0.1, -1, 0.5)];
  const chest = L.closeUp(push, false);
  assert.ok(Math.abs(chest.yaw) < 45, 'from the front');
  assert.ok(chest.span < 0.7);
  assert.ok(chest.center[1] - chest.span / 2 < 1.15 && chest.center[1] + chest.span / 2 > 1.4);
  assert.ok(chest.span * chest.wide > 0.36, 'both sides fit');
  const back = L.closeUp(push, true);
  assert.ok(Math.abs(back.yaw - 180) < 45, 'from behind');
  assert.ok(Math.abs(back.center[1] - 1.1) < 0.05, 'at what worked behind');
});
test('a side with next to no work, muscles from the shoulders to the calves, or no work at all give no close picture', () => {
  assert.equal(L.closeUp([...patch(1.15, 1.4, 0.18, 1, 0.9), ...patch(0.9, 1.3, 0.1, -1, 0.1)], true), null);
  assert.equal(L.closeUp([...patch(1.2, 1.45, 0.2, 1, 0.8), ...patch(0.2, 0.4, 0.15, 1, 0.8)], false), null);
  assert.equal(L.closeUp(patch(0, 1.8, 0.2, 1, 0), false), null);
  assert.equal(L.closeUp([], false), null);
});
test('something light far away does not keep the camera from going close', () => {
  const v = L.closeUp([...patch(0.5, 0.95, 0.15, -1, 1), ...patch(1.4, 1.65, 0.1, -1, 0.6)], true);
  assert.ok(v && v.center[1] < 0.9);
});
test('the whole body is seen from in front and from behind at the same size', () => {
  const [front, back] = [L.wholeView(body, false), L.wholeView(body, true)];
  assert.equal(front.span, body.span);
  assert.deepEqual({ ...back, yaw: back.yaw - 180 }, front);
});
test('the picture starts with both sides, keeps what was chosen on this phone, and an unknown choice means both', () => {
  const kept = v => {
    const s = L.fresh();
    L.place(s, { kind: 'device', id: 'me', v: 1, body: { newStyle: true, ...(v ? { picture: v } : {}) } });
    return s.settings.picture;
  };
  assert.equal(kept(), undefined);
  assert.equal(L.SHOWN[0], 'both');
  assert.equal(kept('back-near'), 'back-near');
  assert.equal(kept('from above'), 'both');
  const s = L.fresh();
  s.settings.picture = 'front';
  const [own, device] = L.split(s);
  assert.equal(device.body.picture, 'front');
  assert.ok(!('picture' in own.body));
});
