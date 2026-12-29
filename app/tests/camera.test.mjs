// Where the camera stands in front of the body, and how far it may be moved.
import assert from 'node:assert/strict';
import test from 'node:test';
import { L } from './app.mjs';

const { APART, backTo, centerOf, hold, other, outside, placeOf } = L.camera;
const near = (a, b, why) => {
  for (const [k, x] of a.entries()) assert.ok(Math.abs(x - b[k]) < 1e-9, `${why ?? ''} ${a} is not ${b}`);
};
const values = ({ x, y, deep }) => [x, y, deep];
/** Where a point of the body, counted from its axis, is in the picture: to the right, and up. */
const seen = (c, [x, y, z]) => {
  const a = (c.yaw * Math.PI) / 180;
  const [dx, dz] = [c.stand[0] + x - c.center[0], c.stand[1] + z - c.center[2]];
  return [dx * Math.cos(a) - dz * Math.sin(a), y - c.center[1]];
};
const WHOLE = { y: 0.86, span: 1.92 };

test('a place in the picture and the camera that looks at it are the same thing', () => {
  for (const yaw of [0, 28, 90, 208, -75])
    for (const place of [
      { x: 0.5, y: 0.86, deep: 0 },
      { x: -0.2, y: 1.3, deep: 0.12 },
    ]) {
      const stand = [0.03, -0.08];
      near(values(placeOf({ yaw, stand, center: centerOf({ yaw, stand }, place) })), values(place), yaw);
    }
  near(values(placeOf({ yaw: 0, center: [0.2, 1, 0.1] })), [0.2, 1, 0.1]);
});

test('the second body stands beside the first one, and is seen from its other side', () => {
  const stand = [0.02, -0.05];
  const first = { yaw: 28, stand, center: centerOf({ yaw: 28, stand }, { x: APART, y: 0.86, deep: 0 }) };
  const second = { ...first, ...other(first) };
  near(seen(first, [0, 0.86, 0]), [-APART, 0]);
  near(seen(second, [0, 0.86, 0]), [APART, 0]);
  // What is right of the middle on one of them is left of it on the other.
  const hand = [0.3, 0.9, 0];
  near([seen(first, hand)[0] + APART], [-(seen(second, hand)[0] - APART)]);
  const again = other(second);
  near(again.center, first.center);
  assert.equal(again.yaw - first.yaw, 360);
});

test('the view stays on the body', () => {
  const stand = [0, 0];
  const looking = (place, span) => ({ yaw: 28, stand, span, center: centerOf({ yaw: 28, stand }, place) });
  // The whole body is the furthest away it goes, and there it stands in the middle.
  const far = looking({ x: 0.4, y: 1.4, deep: 0 }, 2.6);
  hold(far, WHOLE, 0.7);
  near([far.span, ...values(placeOf(far))], [1.92, 0, 0.86, 0]);
  // Closer, a hand is reached, the empty room beside it is not.
  const close = looking({ x: 0.9, y: 1.2, deep: 0 }, 0.5);
  hold(close, WHOLE, 0.12);
  const at = placeOf(close);
  assert.ok(at.x > 0.3 && at.x < 0.36, String(at.x));
  near([close.span, at.y], [0.5, 1.2]);
  // Neither above the head nor under the feet.
  for (const [y, end] of [
    [3, 1.57],
    [-2, 0.15],
  ]) {
    const c = looking({ x: 0, y, deep: 0 }, 0.5);
    hold(c, WHOLE, 0.12);
    near([c.center[1]], [end]);
  }
});

/** Points all over a standing body, seen from the front: legs, trunk with the arms beside it, head. */
const BODY = [];
for (let y = 0; y <= 1.7; y += 0.04)
  for (let x = -0.3; x <= 0.3; x += 0.04)
    if (y > 1.45 ? Math.abs(x) < 0.09 : y > 0.75 ? Math.abs(x) < 0.27 : Math.abs(Math.abs(x) - 0.12) < 0.07) BODY.push([x, y]);
const from = (x, y) => BODY.map(p => [p[0] - x, p[1] - y]);
test('wherever the view is dragged and however close it is, a good part of the body stays in it', () => {
  for (const tall of [0.125, 0.3, 0.6, 0.96, 2])
    for (const wide of [0.5, 1.2])
      for (const [x, y] of [
        [0, 9],
        [0, -9],
        [9, 0.8],
        [-9, 0.8],
        [1.3, 2.3],
        [-1.3, 0],
        [0.4, 0.4],
        [0, 1.9],
      ]) {
        const half = [tall * wide, tall];
        const by = backTo(from(x, y), half);
        const now = from(x + by[0], y + by[1]);
        // The middle half of the view each way holds some of the body, or its edge at the very closest.
        const near = Math.min(...now.map(p => Math.hypot(...p)));
        assert.ok(near <= 0.3 * Math.min(...half) + 0.021, `${tall} ${wide} ${x} ${y}: ${near}`);
        const high = now.map(p => p[1]);
        const inside = Math.min(tall, Math.max(...high)) - Math.max(-tall, Math.min(...high));
        assert.ok(inside > 0.5 * Math.min(1.7, 2 * tall), `${tall} ${x} ${y}: ${inside} m of it`);
        const again = backTo(now, half);
        assert.ok(Math.hypot(...again) < 0.02, 'it stays there');
      }
});
test('a view that has enough of the body in it is left alone', () => {
  for (const [x, y, tall] of [
    [0, 0.86, 0.96],
    [0.1, 1.2, 0.3],
    [0, 1.6, 0.15],
    [0.24, 1, 0.125],
    [0, 1.1, 0.96],
  ])
    assert.deepEqual(backTo(from(x, y), [tall * 0.5, tall]), [0, 0], `${x} ${y}`);
  assert.deepEqual(backTo([], [1, 1]), [0, 0]);
});

test('close up and from above the view goes back until nothing is cut open', () => {
  // A trunk of 30 by 20 cm with a head on it, and the view on its middle from this many degrees above.
  const skin = [];
  for (let y = 0.8; y <= 1.78; y += 0.03)
    for (let a = 0; a < 6.3; a += 0.2) {
      const [w, d] = y > 1.5 ? [0.08, 0.1] : [0.15, 0.1];
      skin.push([Math.cos(a) * w, y, Math.sin(a) * d]);
    }
  const half = [0.06, 0.125];
  const nearest = 0.294;
  for (const degrees of [-30, 0, 30, 75])
    for (const y of [0.9, 1.2, 1.6]) {
      const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
      const from = back => skin.map(p => [p[0], (p[1] - y) * cos - p[2] * sin, (p[1] - y) * sin + p[2] * cos - back]);
      const back = outside(from(0), half, nearest);
      const before = from(back).filter(p => Math.abs(p[0]) < half[0] && Math.abs(p[1]) < half[1]);
      assert.ok(before.length && Math.max(...before.map(p => p[2])) < nearest, `${degrees} ${y}`);
      assert.ok(outside(from(back), half, nearest) < 1e-9, 'it stays there');
      // Straight ahead there is room enough.
      if (!degrees) assert.equal(back, 0);
      if (degrees === 75 && y < 1.3) assert.ok(back > 0.1, String(back));
    }
  assert.equal(outside([], half, nearest), 0);
});
