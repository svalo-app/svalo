// How sharp the figure is while it moves: a fast card draws more dots, a slow one fewer, and nobody waits for the sharp picture after letting go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Renderer } from '../src/renderer.js';

/** Moves the figure for some seconds at 60 pictures a second. usual: what a picture at 2 dots takes the card, in ms. */
function run(usual, full, { exact = true, seconds = 30 } = {}) {
  const r = Object.create(Renderer.prototype),
    real = performance.now,
    dots = () => Math.min(full, Math.min(full, 2) * [1.5, 1.25, 1, 0.82, 0.68, 0.56][r.step + 2]),
    seen = [];
  Object.assign(r, { step: 0, wait: 4000, times: [], ratioFull: full, shadows: true, finest: true });
  let now = 5000;
  performance.now = () => now;
  try {
    for (; now < 5000 + seconds * 1000; now += 1000 / 60) {
      const ms = usual * (dots() / Math.min(full, 2)) ** 2;
      r.pace(exact ? ms : Math.max(1000 / 60, ms), exact);
      seen.push([dots(), ms]);
    }
  } finally {
    performance.now = real;
  }
  return { dots: dots(), most: Math.max(...seen.map(s => s[1])), seen };
}
test('a phone with a fast card turns the figure as sharp as it stands', () => {
  assert.equal(run(1.2, 3).dots, 3);
  assert.equal(run(2, 3).dots, 2.5);
  assert.equal(run(1.2, 2.6).dots, 2.6);
});
test('the card never works longer for it than half of a refresh at 120 Hz', () => {
  for (let ms = 0.5; ms < 4; ms += 0.1) assert.ok(run(ms, 3).most <= Math.max(ms, 3.5), `${ms}`);
});
test('everything else stays as it was: a busy card, a computer, a browser that does not tell the time', () => {
  assert.equal(run(4, 3).dots, 2);
  assert.equal(run(1, 2).dots, 2);
  assert.equal(run(1, 1).dots, 1);
  assert.equal(run(1, 3, { exact: false }).dots, 2);
  assert.ok(run(20, 3).dots < 2);
});
test('it does not change to and fro', () => {
  for (const ms of [1, 2, 2.3, 5, 9]) {
    const { seen } = run(ms, 3, { seconds: 60 });
    const late = new Set(seen.slice(-1800).map(s => s[0]));
    assert.equal(late.size, 1, `${ms} ms: ${[...late]}`);
  }
});
test('a card that gets slower goes back to fewer dots', () => {
  const r = Object.create(Renderer.prototype);
  Object.assign(r, { step: -2, wait: 4000, times: [], ratioFull: 3 });
  for (let k = 0; k < 6; k++) r.pace(5, true);
  assert.equal(r.step, -1);
});
test('the sharp picture comes at once after letting go, and later while a finger rests', async () => {
  const wait = async let_go => {
    const r = Object.create(Renderer.prototype);
    const from = performance.now();
    return new Promise(done => {
      Object.assign(r, {
        ratioNow: 2,
        ratioFull: 3,
        sel: -1,
        moving: true,
        left: -1e9,
        draw: () => done(performance.now() - from),
      });
      if (let_go) r.rest();
      else r.settle();
    });
  };
  const [after, resting] = await Promise.all([wait(true), wait(false)]);
  assert.ok(after >= 39 && resting >= 159 && after < resting, `${after} ${resting}`);
  const still = Object.create(Renderer.prototype);
  Object.assign(still, { ratioNow: 3, ratioFull: 3, sel: -1, moving: false, draw: assert.fail });
  still.rest();
  assert.equal(still.later, undefined);
});
