// Small rules that only a page or the slow library check used to touch: the log's muscle scores, the body's weights, values over a repetition and the name tag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies, json } from './common.mjs';
import { scoreLog, period, PERIODS } from '../src/log.js';
import { weights, centre, BODY } from '../src/mass.js';
import { over } from '../src/measure.js';
import { label } from '../src/label.js';
import { pick } from '../src/exercises.js';
import { solve } from '../src/solver.js';
const near = (a, b, by = 1e-6, what) => assert.ok(Math.abs(a - b) <= by, `${what || ''} ${a} is not ${b}`);

test('a log gives hard sets per muscle, oldest workout first', () => {
  const full = [100, 8, 1],
    log = {
      loads: { a: { chest: 1, triceps: 0.5, abs: 0.2 }, b: { chest: 0.7 } },
      workouts: {
        x: {
          name: 'X',
          exercises: [
            { exercise: 'a', sets: [full, full, full] },
            { exercise: 'b', sets: [full] },
          ],
        },
        y: { name: 'Y', exercises: [{ exercise: 'a', sets: [full] }] },
      },
      weeks: [[['y', 1]], [['x', 2]]],
    };
  const list = scoreLog(log, { exercises: [] });
  assert.deepEqual(
    list.map(w => [w.name, w.day]),
    [
      ['X', 9],
      ['Y', 1],
    ],
  );
  assert.deepEqual(list[0].sets, { chest: 4, triceps: 1.5 });
  assert.deepEqual(list[1].sets, { chest: 1, triceps: 0.5 }); // main 1, helper half, below .3 nothing
});
test('earlier workouts judge an unrated set for 90 days and not longer', () => {
  const chest = ago => {
    const list = scoreLog(
      {
        loads: { a: { chest: 1 } },
        workouts: {
          hard: { exercises: [{ exercise: 'a', sets: [[100, 10, 0]] }] },
          easy: { exercises: [{ exercise: 'a', sets: [[50, 10]] }] },
        },
        weeks: [
          [
            ['easy', 0],
            ['hard', ago],
          ],
        ],
      },
      { exercises: [] },
    );
    return list.at(-1).sets.chest;
  };
  assert.ok(chest(90) < 0.3, 'half of the weight with the same reps is easy');
  near(chest(91), 1); // nothing known: 2 left
});
test('a week adds up, a month is the average week, and days before it do not count', () => {
  const list = [
    [28, 40],
    [27, 8],
    [7, 4],
    [6, 2],
    [0, 6],
  ].map(([day, n]) => ({ day, name: '', sets: { chest: n } }));
  near(period(list, 0).chest.sets, 6);
  near(period(list, 0).chest.colour, Math.sqrt(6 / 11));
  near(period(list, 1).chest.sets, 8);
  near(period(list, 1).chest.colour, Math.sqrt(8 / 15));
  near(period(list, 4).chest.sets, (8 + 4 + 0 + 8) / 4);
  near(period(list, 4).chest.colour, (Math.sqrt(8 / 15) + Math.sqrt(4 / 15) + Math.sqrt(8 / 15)) / 4);
  assert.deepEqual(
    Object.values(PERIODS).map(p => p.weeks),
    [0, 1, 4, 52],
  );
});
test('the parts of the body weigh as much as the body, and the load is added where it is held', () => {
  const D = json('data/exercises.json');
  for (const { sk, name } of bodies) {
    const pose = solve(sk, pick(D, 'front-squat'), 0),
      sum = l => l.reduce((a, [m]) => a + m, 0),
      body = weights(sk, pose),
      c = centre(body);
    near(sum(body), BODY, 0.1, name);
    assert.ok(body.every(([m, p]) => m > 0 && p.every(Number.isFinite)));
    near(c[0], 0, 0.01, 'the middle, left to right');
    assert.ok(c[1] > 0.5 * sk.size * 0.9 && c[1] < 1.2, `the middle at ${c[1].toFixed(2)} m`);
    for (const at of ['hands', 'hand', 'back', 'ankles', 'left ankle']) {
      const l = weights(sk, pose, { kg: 60, at }),
        more = l.slice(body.length);
      near(sum(l), BODY + 60, 0.1, at);
      assert.equal(more.length, at === 'hands' || at === 'ankles' ? 2 : 1, at);
      const y = centre(more)[1],
        feet = /ankle/.test(at);
      assert.ok(feet ? y < 0.2 : y > 1, `${at}: ${y.toFixed(2)} m up`);
      if (at === 'left ankle') assert.ok(more[0][1][0] > 0.1, 'the left of the body');
      if (at === 'hands' || at === 'ankles' || at === 'back') near(centre(more)[0], 0, 0.01, at);
    }
  }
  assert.deepEqual(
    centre([
      [1, [0, 0, 0]],
      [3, [4, 8, -4]],
    ]),
    [3, 6, -3],
  );
});
test('a value over a repetition: start, end, most, change and all of it', () => {
  const list = [
      { knee: 10, wide: 1 },
      { knee: 90, wide: 4 },
      { knee: 40, wide: 2 },
    ],
    of = (at, measure = 'knee', turn) => over(Object.assign([...list], turn === undefined ? {} : { turn }), { measure, at });
  assert.deepEqual(
    [of('start'), of('end'), of('end', 'knee', 1), of('most'), of()],
    [
      [10, 10],
      [40, 40],
      [90, 90],
      [90, 90],
      [10, 90],
    ],
  );
  assert.deepEqual(of('change'), [80, 80]);
  assert.deepEqual(over([{ armLift: 179 }, { armLift: -179 }, { armLift: 170 }], { measure: 'armLift', at: 'change' }), [11, 11]); // 179 and -179 are 2 apart
});
test('the name tag stays on the picture, off the muscle, and on its side while the muscle moves', () => {
  const made = [],
    make = tag => {
      const e = {
        tag,
        style: {},
        at: {},
        offsetWidth: 120,
        offsetHeight: 40,
        setAttribute: (k, v) => {
          e.at[k] = v;
        },
        append() {},
      };
      made.push(e);
      return e;
    },
    before = globalThis.document;
  globalThis.document = { createElement: make, createElementNS: (_, t) => make(t) };
  try {
    const box = { clientWidth: 400, clientHeight: 700, append() {} };
    let cleared = 0;
    const l = label(box, () => cleared++),
      tag = made.find(e => e.className === 'tag'),
      svg = made.find(e => e.tag === 'svg'),
      spot = () => tag.style.transform.match(/-?\d+/g).slice(0, 2).map(Number);
    l.set('Chest', '4 hard sets');
    assert.equal(made.find(e => e.tag === 'small').hidden, true);
    l.set('Chest', '4 hard sets', 'Pushes');
    assert.equal(made.find(e => e.tag === 'small').hidden, false);
    made.find(e => e.tag === 'button').onclick();
    assert.equal(cleared, 1);
    for (const x of [0, 60, 199, 201, 340, 400])
      for (const y of [0, 100, 350, 690])
        for (const size of [0, 80, 400]) {
          l.turned();
          l.place([x, y], size);
          const [a, b] = spot();
          assert.ok(a >= 10 && a + 120 <= 384 && b >= 60 && b + 40 <= 640, `${x}, ${y}, ${size}: tag at ${a}, ${b}`);
        }
    const side = x => {
      l.place([x, 350], 40);
      const [a] = spot();
      return a + 120 <= x - 40 ? 'left' : a >= x + 40 ? 'right' : 'over';
    };
    l.turned();
    assert.equal(side(190), 'left');
    assert.equal(side(205), 'left', 'it does not jump');
    l.turned();
    assert.equal(side(205), 'right');
    assert.equal(side(195), 'right');
    l.place(null);
    assert.deepEqual([svg.style.display, tag.style.display], ['none', 'none']);
    l.place([190, 350], 40);
    assert.equal(tag.style.display, '');
  } finally {
    globalThis.document = before;
  }
});
