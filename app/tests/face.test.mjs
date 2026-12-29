// The kettlebell with glasses: src/face.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { L } from './app.mjs';

const { at, blinking, lengthOf, mix, PLACES } = L.places;
const places = Object.keys(PLACES);
const pairs = ['own', 'big', 'eight', 'reading'];
const numbers = d => d.match(/-?\d*\.?\d+(e-?\d+)?/g).map(Number);

test('every place can be drawn at every moment and with all glasses', () => {
  for (const place of places)
    for (const glasses of pairs)
      for (let ms = 0; ms <= lengthOf(place) + 50; ms += 50) {
        const { shapes, outlines, transform } = L.draw(at(place, ms).look, glasses);
        for (const d of [...shapes.map(s => s.d), ...Object.values(outlines)]) {
          assert.match(d, /^M[-\d.MLHVCQAZ ]+$/i, `${place} ${ms} ${glasses}`);
          // 108 x 108 is the field of the icon; only lids reach out of it, and they are cut off.
          assert.ok(numbers(d).every(n => Number.isFinite(n) && Math.abs(n) < 140));
        }
        assert.doesNotMatch(transform, /NaN|undefined|Infinity/);
      }
});
test('it turns only away from the marks on its cheek', () => {
  for (const place of places)
    for (let ms = 0; ms <= lengthOf(place); ms += 25) {
      const { turn } = at(place, ms).look;
      assert.ok(turn >= 0 && turn <= 28, `${place} turns ${turn}`);
    }
});
test('a movement ends in the still picture, within a second and a half', () => {
  for (const place of places) {
    assert.ok(lengthOf(place) <= 1500, place);
    assert.deepEqual(at(place, lengthOf(place)), at(place));
    assert.deepEqual(at(place, 1e9), at(place));
  }
});
test('nothing jumps: no picture is far from the one before', () => {
  for (const place of places)
    for (let ms = 0; ms < lengthOf(place); ms += 16) {
      const [a, b] = [at(place, ms).look, at(place, ms + 16).look];
      // Eyes that read go back to the next line in one quick move.
      const most = place === 'news' ? 0.2 : 0.1;
      for (const k of ['dx', 'dy']) assert.ok(Math.abs(a[k] - b[k]) < most, `${place} ${ms} ${k}`);
      assert.ok(Math.abs(a.turn - b.turn) < 2, `${place} ${ms} turn`);
    }
});
test('What is new wears its own glasses, every other place those of the person', () => {
  assert.deepEqual(
    places.filter(p => PLACES[p].glasses),
    ['news'],
  );
});
test('a blink shuts both eyes in its middle and leaves nothing behind', () => {
  const { look } = at('sources');
  assert.deepEqual(blinking(look, 0).lids, [1, 1]);
  assert.equal(blinking(look, 90), look);
  assert.equal(blinking(look, -90), look);
  // Lids that hang already never open for a blink.
  const doubt = at('first').look;
  for (let ms = -85; ms <= 85; ms += 5) assert.ok(blinking(doubt, ms).lids.every((l, k) => l >= doubt.lids[k]));
});
test('half way between two looks', () => {
  const half = mix(at('empty').look, at('first').look, 0.5);
  assert.equal(half.turn, 7);
  assert.equal(half.brow, 0.5);
  assert.deepEqual(half.lids, [0.21, 0.02]);
});

/** Types like a person and gives back every picture: { t, look, seen }. */
function typing(letters, until, step = 1000 / 60) {
  const bell = L.follower();
  const seen = [];
  const left = [...letters];
  for (let t = 0; t <= until; t += step) {
    while (left.length && left[0].t <= t) {
      const { text } = left.shift();
      const end = -0.8 + text.length * 0.08;
      bell.type({ text, from: -0.8, to: end }, t);
    }
    const o = bell.next(t, step);
    seen.push(o && { t, ...o });
  }
  return seen;
}
const word = 'lat puley';
const typed = gap => [...word].map((_, k) => ({ t: k * gap, text: word.slice(0, k + 1) }));
test('whoever types on does not see it, and half a second after the last letter it is there', () => {
  const last = 8 * 316;
  const seen = typing(typed(316), last + 800).filter(Boolean);
  assert.ok(seen[0].t >= last + 500 && seen[0].t < last + 535, `${seen[0].t - last}`);
  assert.equal(seen[0].seen, 0);
  assert.equal(seen.at(-1).seen, 1);
});
test('it reads the word once more, doubts, and rests', () => {
  const seen = typing([{ t: 0, text: word }], 4000).filter(Boolean);
  const looks = seen.filter(o => o.t > 1130 && o.t < 1545).map(o => o.look.dx);
  assert.ok(looks.at(-1) - looks[0] > 0.1, 'along the letters');
  assert.ok(
    looks.every((x, k) => !k || x >= looks[k - 1] - 1e-9),
    'and never back',
  );
  const end = seen.at(-1);
  assert.ok(end.rest);
  assert.equal(end.look.brow, 1);
  assert.ok(seen.findIndex(o => o.rest) * (1000 / 60) < 2500, 'soon');
  for (const k of ['dx', 'dy', 'brow', 'turn', 'y']) assert.ok(Math.abs(end.look[k] - at('search').look[k]) < 1e-9, k);
});
test('no letter, correction or slow phone makes it jump', () => {
  const messy = [
    { t: 0, text: 'lat puley' },
    { t: 700, text: 'lat pule' },
    { t: 820, text: 'lat pul' },
    { t: 1500, text: 'lat puly' },
    { t: 2600, text: 'lat pulyy' },
    { t: 4700, text: 'l' },
    { t: 4760, text: 'lx' },
    { t: 6000, text: 'lx squats' },
  ];
  for (const step of [1000 / 120, 1000 / 60, 1000 / 20]) {
    const seen = typing(messy, 9000, step).filter(Boolean);
    seen.reduce((a, b) => {
      // In parts of the space that an eye has; the pupil of a face of 104 px moves 15 px for 1.
      const most = 0.15 * Math.max(1, (step * 60) / 1000);
      for (const k of ['dx', 'dy']) assert.ok(Math.abs(a.look[k] - b.look[k]) < most, `${k} at ${b.t}, ${step} ms`);
      assert.ok(Math.abs(a.look.turn - b.look.turn) < 2 * Math.max(1, (step * 60) / 1000));
      return b;
    });
    assert.ok(seen.at(-1).rest);
  }
});
test('while somebody types it looks up at the field, and reads only once they stop', () => {
  // Somebody unsure: a letter every 0.7 seconds, so it is there between them.
  const seen = typing(typed(700), 8 * 700 + 2500).filter(Boolean);
  const during = seen.filter(o => o.t < 8 * 700 + 850);
  assert.ok(during.length > 200);
  assert.ok(
    during.every(o => Math.abs(o.look.dx) < 1e-9 && o.look.dy < -0.3 && o.look.lids[0] < 1e-9),
    'its eyes stay in the middle',
  );
  assert.ok(Math.min(...seen.slice(during.length).map(o => o.look.dx)) < -0.1, 'then they go to the first letter');
  assert.ok(seen.at(-1).rest);
});

const read = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
test('it is only for the eye, not in the picture of a report, and rests for whoever wants less motion', () => {
  const part = read('face/Kettlebell.tsx');
  assert.match(part, /<svg class="kettlebell"[^>]*aria-hidden="true"/);
  assert.match(part, /prefers-reduced-motion: reduce/);
  assert.match(read('feedback/picture.ts'), /\.kettlebell/);
  // Never while a workout runs: each of the three that can be put on a screen asks for it.
  assert.equal(part.match(/if \(S\.live\) return null;/g).length, 3);
});
test('it stands on no screen where weights, bodies or effort are the matter', () => {
  const allowed = [
    'ChangesScreen',
    'ExerciseList',
    'GymScreen',
    'HistoryScreens',
    'Kettlebell',
    'ReceivedScreen',
    'SettingsScreen',
    'main',
  ];
  const uses = readdirSync(new URL('../src', import.meta.url), { recursive: true })
    .filter(f => f.endsWith('.tsx') && /<(Kettlebell|Follower|ChangesGlasses)\b/.test(read(f)))
    .map(f => f.replace(/^.*[\\/]/, '').replace('.tsx', ''));
  assert.deepEqual(
    uses.filter(f => !allowed.includes(f)),
    [],
  );
  assert.ok(uses.length > 5);
});
test('the glasses belong to the phone', () => {
  const s = L.fresh();
  s.settings.glasses = 'eight';
  const [device, me] = ['device', 'settings'].map(kind => L.split(s).find(r => r.kind === kind).body);
  assert.equal(device.glasses, 'eight');
  assert.ok(!('glasses' in me));
});
