// How many pictures a second are drawn, on screens of different speed and with a graphics card that is more or less busy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { limit } from '../src/limit.js';
/** Plays for some seconds as the pages do: a loop at every refresh, and a queue that draws at the next one. gpu: milliseconds a picture takes the card. round: how finely the browser's clock runs. */
function run(hz, gpu, { seconds = 8, round = 0, hand = false, jitter = 0 } = {}) {
  const r = { gpu: 0 },
    l = limit(r),
    at = [];
  let queued = false,
    free = 0,
    n = 0;
  for (let t = 1000; t < 1000 + seconds * 1000; ) {
    const now = round ? Math.round(t / round) * round : t;
    if (queued && l.draw(now)) {
      queued = false;
      at.push(t);
      if (gpu) r.gpu = gpu + 1e-4 * (n++ % 7);
      free = Math.max(free, t) + gpu;
    }
    if (hand || l.play(now)) queued = true;
    // a card that is behind holds the next refresh back
    t += 1000 / hz;
    while (free > t + 1000 / hz) t += 1000 / hz;
    t += jitter * (n % 2 ? 1 : -1);
  }
  const late = at.filter(t => t > 1000 + (seconds - 3) * 1000),
    gaps = late.slice(1).map((t, i) => t - late[i]);
  return {
    rate: 1000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length),
    even: Math.max(...gaps) - Math.min(...gaps),
    l,
    first: at[0] - 1000,
  };
}
const near = (a, b, what) => assert.ok(Math.abs(a - b) < b * 0.03, `${what}: ${a.toFixed(1)} instead of ${b}`);
test('never more than 120 a second, and always the same gap', () => {
  for (const [hz, want] of [
    [60, 60],
    [75, 75],
    [90, 90],
    [120, 120],
    [144, 72],
    [165, 82.5],
    [240, 120],
    [360, 120],
  ]) {
    const x = run(hz, 1);
    near(x.rate, want, `${hz} Hz`);
    assert.ok(x.even < 0.01, `${hz} Hz stutters by ${x.even.toFixed(1)} ms`);
  }
});
test('a busy graphics card gets time to rest, but the figure keeps at least 50', () => {
  for (const [hz, gpu, want] of [
    [165, 5, 82.5],
    [165, 7, 55],
    [240, 5, 80],
    [120, 5, 60],
    [120, 3, 120],
    [60, 12, 60],
    [90, 8, 90],
    [144, 9, 72],
  ])
    near(run(hz, gpu).rate, want, `${hz} Hz with ${gpu} ms`);
});
test('a card that was full from the start is still noticed', () => near(run(165, 9).rate, 55, '165 Hz with 9 ms'));
test('clocks that are rounded, and a hand that turns the figure', () => {
  near(run(120, 1, { round: 1 }).rate, 120, 'rounded 120 Hz');
  near(run(60, 1, { round: 1 }).rate, 60, 'rounded 60 Hz');
  assert.ok(run(165, 1, { round: 1 }).rate < 121);
  assert.ok(run(165, 1, { hand: true }).rate < 121);
  near(run(60, 1, { jitter: 1 }).rate, 60, 'uneven 60 Hz');
});
test('the first picture of a movement comes within a fifth of a second', () => assert.ok(run(60, 1).first < 200));
test('moved to another screen it keeps up, with and without the clock of the card', () => {
  for (const gpu of [0, 4, 8])
    for (const [from, to, least] of [
      [165, 60, 59],
      [240, 60, 59],
      [240, 75, 74],
      [165, 90, 89],
      [60, 165, 54],
      [60, 240, 59],
    ]) {
      const r = { gpu: 0 },
        l = limit(r);
      let t = 0,
        n = 0,
        queued = false;
      const go = (hz, s) => {
        n = 0;
        for (let i = 0; i < hz * s; i++) {
          t += 1000 / hz;
          if (queued && l.draw(t)) {
            queued = false;
            n++;
            if (gpu) r.gpu = gpu + 1e-4 * (n % 7);
          }
          if (l.play(t)) queued = true;
        }
        return n / s;
      };
      go(from, 8);
      go(to, gpu ? 8 : 1);
      const rate = go(to, 4);
      assert.ok(rate >= least && rate < 121, `${from} to ${to} Hz with ${gpu} ms: ${rate}`);
    }
});
