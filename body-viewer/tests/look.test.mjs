// The finer surface, the fibre lines and the colour scales, without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies } from './common.mjs';
import { finer } from '../src/finer.js';
import { SCALES, STRONGER, stopsOf, isTurned, heat, hex } from '../src/colors.js';
import { STYLES, CLOSEST, Renderer } from '../src/renderer.js';
for (const { name, model } of bodies) {
  const part = model.parts.find(p => p.lod === 'full' && p.layer === 'muscles'),
    v = new DataView(part.vbuf.buffer, part.vbuf.byteOffset, part.vbuf.byteLength),
    key = (d, o) => [0, 2, 4].map(k => d.getInt16(o + k, true)).join();
  test(`the finer surface has no cracks and stays close to the plain one, ${name}`, () => {
    const I = Uint32Array.from(part.ibuf),
      old = new Uint32Array(part.vbuf.slice().buffer),
      work = finer(old, 20, I, model.scale);
    let steps = 0,
      s;
    do {
      s = work.next();
      steps++;
    } while (!s.done);
    const { points, corners } = s.value,
      d = new DataView(points.buffer, points.byteOffset, points.byteLength);
    assert.equal(corners.length, I.length * 4);
    assert.ok(steps > I.length / 3 / 256, `only ${steps} steps, the page would stand still`);
    assert.deepEqual(points.subarray(0, old.length), old); // the old points stay where they are
    const mid = new Map();
    let far = 0;
    for (let t = 0; t < I.length; t += 3)
      for (const [a, b, m] of [
        [I[t], I[t + 1], corners[4 * t + 1]],
        [I[t + 1], I[t + 2], corners[4 * t + 5]],
        [I[t + 2], I[t], corners[4 * t + 2]],
      ]) {
        const k = [key(v, a * 20), key(v, b * 20)].sort().join('|'),
          at = key(d, m * 20);
        if (mid.has(k)) assert.equal(mid.get(k), at, 'two triangles at one edge got different points');
        else mid.set(k, at);
        const p = [0, 2, 4].map(
          q => d.getInt16(m * 20 + q, true) - (v.getInt16(a * 20 + q, true) + v.getInt16(b * 20 + q, true)) / 2,
        );
        far = Math.max(far, Math.hypot(...p) * model.scale);
        let w = 0;
        for (let q = 0; q < 4; q++) w += d.getUint8(m * 20 + 16 + q);
        assert.equal(w, 255);
      }
    assert.ok(far < 0.006, `${(far * 1000).toFixed(1)} mm away`);
  });
  test(`fibre lines run smoothly where the muscles can be seen, ${name}`, () => {
    // not in zigzags along the edges of the triangles
    // For two triangles at one edge, laid flat: the angle between the ways in which the place across the fibres grows.
    const I = part.ibuf,
      S = model.strands,
      cells = new Set(
        model.structures
          .filter(s => /^(vastus_|rectus_femoris|pectoralis_major|latissimus|deltoid|biceps_brachii|gluteus_maximus)/.test(s.id))
          .map(s => s.cell),
      ),
      P = i => [0, 2, 4].map(k => v.getInt16(i * 20 + k, true) * model.scale),
      edges = new Map(),
      turns = [];
    for (let t = 0; t < I.length; t += 3) {
      if (!cells.has(v.getUint16(I[t] * 20 + 6, true)) || !((part.seen[(t / 3) >> 3] >> ((t / 3) & 7)) & 1)) continue;
      for (const [a, b, c] of [
        [I[t], I[t + 1], I[t + 2]],
        [I[t + 1], I[t + 2], I[t]],
        [I[t + 2], I[t], I[t + 1]],
      ]) {
        const [i, j] = a < b ? [a, b] : [b, a],
          k = i * 1e6 + j,
          A = P(i),
          e = P(j).map((x, q) => x - A[q]),
          f = P(c).map((x, q) => x - A[q]),
          l = Math.hypot(...e),
          s = (e[0] * f[0] + e[1] * f[1] + e[2] * f[2]) / l,
          h = Math.sqrt(Math.max(0, f[0] ** 2 + f[1] ** 2 + f[2] ** 2 - s * s)),
          along = (S[2 * j] - S[2 * i]) / l,
          up = (S[2 * c] - S[2 * i] - s * along) / h,
          o = edges.get(k);
        if (h < 0.002 || l < 0.002) continue;
        if (o === undefined) edges.set(k, up);
        else {
          const d = (Math.abs(Math.atan2(up, along) - Math.atan2(-o, along)) * 180) / Math.PI;
          turns.push(Math.min(d, 360 - d));
        }
      }
    }
    turns.sort((a, b) => a - b);
    const at = q => turns[Math.floor(q * turns.length)];
    assert.ok(
      turns.length > 10000 && at(0.5) < 4.8 && at(0.8) < 23,
      `${turns.length} edges, middle ${at(0.5).toFixed(1)} degrees, 8 of 10 under ${at(0.8).toFixed(1)}`,
    );
  });
}
test('styles and scales', () => {
  assert.deepEqual(STYLES.map(([k]) => k).sort(), ['0', '4', '5', '6']);
  assert.equal(stopsOf('heat', true), SCALES.heat.turned);
  assert.equal(stopsOf('pump', true), SCALES.pump.stops);
  assert.deepEqual(heat('red', 1, false, true), hex(SCALES.red.turned[4]));
  assert.deepEqual(
    ['red', 'bright', 'theme'].map(w => [isTurned(w, true), isTurned(w, false)]),
    [
      [false, false],
      [true, true],
      [true, false],
    ],
  );
  assert.equal(Object.keys(STRONGER.up)[0], 'mint');
});
test('zoom stops before the detail ends', () => {
  const r = Object.assign(Object.create(Renderer.prototype), {
    cv: { clientWidth: 400, clientHeight: 800 },
    pad: [0, 0],
    wide: 0.6,
    tiles: null,
    yaw: 0,
    pitch: 0,
    center: [0, 1, 0],
    span: 2,
  });
  r.zoom(0.001, 200, 400);
  assert.equal(r.span, CLOSEST);
  r.zoom(1e6);
  assert.equal(r.span, 4);
});
