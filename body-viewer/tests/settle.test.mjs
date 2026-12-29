// Three places that somebody marked: a spike at the shoulder, muscle tips above the collarbone, bare bone at the hip. See tools/settle.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies, json } from './common.mjs';
import { joints, blend } from '../src/model.js';
import { solve } from '../src/solver.js';
import { pick } from '../src/exercises.js';
import { frame, frames } from '../src/timing.js';
import { len, sub } from '../src/math.js';
const D = json('data/exercises.json'),
  STRETCH = 1.75, // times its resting length that all but a twentieth of the edges of the shoulder muscle stay under (2.0 and 2.1 before)
  LIFT = 0.012, // metres that the tips of the serratus may leave the ribs (33 and 36 mm before)
  BARE = 2.5, // cm2 of bone that may show at the hip, from the side (14 to 22 before, 2 at most now)
  SPOT = 0.075; // metres round the hip joint that are looked at
D.timing = json('data/timing.json');
/** The full model in a moment of an exercise: triangles as [id, three resting places, three places now]. */
function posed({ model: m, sk }, id, u, test, variant) {
  const ex = pick(D, id, variant),
    F = frames(ex),
    { t, x } = frame(ex, Math.floor(u * F)),
    s = solve(sk, ex, t, x),
    w = sk.world(s.q, s.root),
    J = joints(m, w),
    M = new Float64Array(12),
    own = new Map([...m.structures.map(q => [q.cell, q.id]), ...m.patches.map(q => [q.cell, q.covering])]),
    out = [];
  for (const p of m.parts.filter(q => q.lod === 'full')) {
    const v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength);
    for (let k = 0; k < p.ibuf.length; k += 3) {
      const I = [...p.ibuf.slice(k, k + 3)],
        name = own.get(v.getUint16(I[0] * 20 + 6, true)) || '';
      if (!test.test(name)) continue;
      const X = I.map(i => [0, 2, 4].map(a => v.getInt16(i * 20 + a, true) * m.scale)),
        Y = I.map((i, n) => {
          blend(J, v, i * 20, M);
          return [0, 4, 8].map(r => M[r] * X[n][0] + M[r + 1] * X[n][1] + M[r + 2] * X[n][2] + M[r + 3]);
        });
      out.push([name, X, Y]);
    }
  }
  return { T: out, P: w.P };
}
for (const body of bodies) {
  test(`${body.name}: the rear shoulder is not torn with raised elbows`, () => {
    const { T } = posed(body, 'cuban-press', 0.154, /^deltoid_posterior_l$/),
      l = T.flatMap(([, X, Y]) =>
        [0, 1, 2].flatMap(k => {
          const rest = len(sub(X[k], X[(k + 1) % 3]));
          return rest > 0.002 ? [len(sub(Y[k], Y[(k + 1) % 3])) / rest] : [];
        }),
      ).sort((a, b) => a - b),
      s = l[Math.floor(l.length * 0.95)];
    assert.ok(s < STRETCH, `stretched ${s.toFixed(2)} times`);
  });
  test(`${body.name}: the tips of the serratus stay on the ribs in a shrug`, () => {
    const corner = body.model.joints.find(j => j.name === 'blade_angle_l').pos,
      size = corner[0] / 0.092,
      { T } = posed(body, 'shrug', 0.522, /^(serratus_anterior|ribs)_l$/, 'dumbbells'),
      points = test => T.filter(([id]) => test.test(id)).flatMap(([, X, Y]) => X.map((x, k) => [x, Y[k]])),
      ribs = points(/^ribs/),
      tips = points(/^serratus/).filter(([x]) => x[1] > corner[1] + 0.13 * size && x[2] > corner[2] + 0.075 * size);
    assert.ok(tips.length > 10);
    const off = Math.max(
      ...tips.map(([x, y]) => {
        const [r, now] = ribs.reduce((a, q) => (len(sub(q[0], x)) < len(sub(a[0], x)) ? q : a));
        return len(sub(sub(y, x), sub(now, r)));
      }),
    );
    assert.ok(off < LIFT, `${(off * 1000).toFixed(0)} mm off`);
  });
  for (const [id, u] of [
    ['weighted-decline-sit-up', 0.547],
    ['seated-dumbbell-press', 0.2],
    ['back-squat', 0.5],
  ])
    test(`${body.name}: no bone shows at the hip in ${id}`, () => {
      const { T, P } = posed(body, id, u, /_l$/),
        hip = P[body.model.joints.findIndex(j => j.name === 'thigh_l')],
        STEP = 0.002,
        N = Math.ceil((2 * SPOT) / STEP),
        near = new Float32Array(N * N).fill(-9),
        bone = new Uint8Array(N * N); // seen from the left, dot by dot
      for (const [name, , Y] of T) {
        if (/^(iliotibial|hand|foot)|arm|radius|ulna/.test(name)) continue;
        const q = Y.map(y => [(y[2] - hip[2] + SPOT) / STEP, (y[1] - hip[1] + SPOT) / STEP, y[0]]),
          [A, B, C] = q,
          area = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
        if (Math.abs(area) < 1e-9) continue;
        const range = k => [
            Math.max(0, Math.ceil(Math.min(A[k], B[k], C[k]))),
            Math.min(N - 1, Math.floor(Math.max(A[k], B[k], C[k]))),
          ],
          [x0, x1] = range(0),
          [y0, y1] = range(1);
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const b = ((x - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (y - A[1])) / area,
              c = ((B[0] - A[0]) * (y - A[1]) - (x - A[0]) * (B[1] - A[1])) / area;
            if (b < 0 || c < 0 || b + c > 1) continue;
            const d = A[2] + b * (B[2] - A[2]) + c * (C[2] - A[2]),
              at = y * N + x;
            if (d > near[at]) {
              near[at] = d;
              bone[at] = /^(femur|hip_bone)/.test(name) ? 1 : 0;
            }
          }
      }
      let bare = 0;
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) if (bone[y * N + x] && Math.hypot(x * STEP - SPOT, y * STEP - SPOT) < SPOT) bare++;
      const cm = bare * (STEP * 100) ** 2;
      assert.ok(cm < BARE, `${cm.toFixed(1)} cm2 of bone`);
    });
}
