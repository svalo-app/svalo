// The camera and what a tap selects, without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies, json } from './common.mjs';
import { Renderer } from '../src/renderer.js';
import { solve } from '../src/solver.js';
import { pick, all } from '../src/exercises.js';
import { muscleMap } from '../src/muscles.js';
import { wholeMuscle } from '../src/select.js';
import { Player } from '../src/player.js';
import { meter } from '../src/meter.js';
import { frame, frames } from '../src/timing.js';
const muscles = json('data/muscles.json'),
  D = json('data/exercises.json'),
  camera = (o = {}) =>
    Object.assign(
      Object.create(Renderer.prototype),
      {
        cv: { clientWidth: 800, clientHeight: 700 },
        pad: [16, 90],
        wide: 0.62,
        tiles: null,
        yaw: 40,
        pitch: 8,
        center: [0, 0.9, 0],
        span: 2,
        stand: [0, 0],
      },
      o,
    );
// as much or more of the working muscles shows from the other side: counted on pictures of both sides, 30 December 2026
const FAR = [
  'turkish-get-up', // from the arm that holds the body up: it and the leg that sweeps back are the hard part
  'dumbbell-romanian-deadlift:staggered',
  'patrick-step-up:dumbbells',
  'patrick-step-up:flat',
  'preacher-curl:dumbbell',
  'machine-torso-rotation',
  'single-leg-hack-squat-calf-raise',
  'single-leg-press-calf-raise',
];
test('an exercise for one side is seen from the side that works', () => {
  for (const [id, v] of all(D)) {
    const ex = pick(D, id, v),
      key = v ? `${id}:${v}` : id,
      yaw = ex.side === 'r' ? -ex.view.yaw : ex.view.yaw;
    if (ex.side && !FAR.includes(key))
      assert.ok(yaw > -36 || yaw < -144, `${key}: seen from ${ex.view.yaw}, works on the ${ex.side}`);
  }
});
test('turning goes round the middle of the body, also after moving and zooming', () => {
  for (const { sk } of bodies)
    for (const [id, v] of all(D)) {
      const pose = solve(sk, pick(D, id, v), 0.5),
        P = sk.world(pose.q, pose.root).P,
        stand = [0, 2].map(a => (Math.min(...P.map(p => p[a])) + Math.max(...P.map(p => p[a]))) / 2);
      const r = camera({ stand, center: [stand[0], 0.9, stand[1]] });
      r.zoom(0.3, 520, 260);
      r.pan(60, 40);
      const at = () => r.project([stand[0], r.center[1], stand[1]])[0],
        before = at();
      for (let k = 0; k < 24; k++) {
        r.turn(15);
        assert.ok(
          Math.abs(at() - before) < 0.5,
          `${id}: the body moved ${(at() - before).toFixed(1)} dots after ${15 * (k + 1)} degrees`,
        );
      }
    }
});
test('sliding up and down moves along the body only', () => {
  const r = camera(),
    c = [...r.center];
  r.lift(50);
  assert.ok(r.center[1] > c[1] + 0.05);
  assert.equal(r.center[0], c[0]);
  assert.equal(r.center[2], c[2]);
  assert.equal(r.yaw, 40);
  r.lift(1e5);
  assert.ok(r.center[1] <= 2.3);
});
test('zoom keeps the point under the pointer', () => {
  const r = camera({ pitch: 0 }),
    c = r.camera(),
    k = r.view().k,
    spot = c.x.map((x, a) => r.center[a] + x * 120 * k + c.y[a] * 80 * k),
    [x, y] = r.project(spot);
  r.zoom(0.5, x, y);
  const [X, Y] = r.project(spot);
  assert.ok(Math.hypot(X - x, Y - y) < 1.5, `moved ${Math.hypot(X - x, Y - y).toFixed(1)}`);
});
for (const { name, model } of bodies)
  test(`a tapped muscle is marked on both sides and with all its heads, ${name}`, () => {
    const map = muscleMap(model, muscles),
      of = id => model.structures.find(s => s.id === id),
      swap = id => id.replace(/_([rl])$/, (m, s) => (s === 'r' ? '_l' : '_r'));
    let pairs = 0;
    for (const s of [...model.structures, ...model.patches.map(q => ({ ...of(q.covering), cell: q.cell }))]) {
      const g = map.groupOf(s.cell);
      if (!g) continue;
      const w = wholeMuscle(model, map, s.cell),
        twin = of(swap(s.id));
      assert.ok(w.has(s.cell));
      if (twin) {
        pairs++;
        assert.ok(w.has(twin.cell), `${s.id} without ${twin.id}`);
        assert.deepEqual([...wholeMuscle(model, map, twin.cell)].sort(), [...w].sort(), s.id + ' depends on the side');
      }
      for (const c of w) assert.equal(map.groupOf(c), g, s.id + ' reaches into another group');
    }
    assert.ok(pairs > 100);
    const chest = wholeMuscle(model, map, of('pectoralis_major_abdominal_r').cell);
    for (const h of ['clavicular', 'sternocostal', 'abdominal'])
      for (const e of 'rl') assert.ok(chest.has(of(`pectoralis_major_${h}_${e}`).cell), h + e);
    assert.ok(!wholeMuscle(model, map, of('vastus_lateralis_r').cell).has(of('vastus_medialis_r').cell));
  });
test('playing in time shows the frames of the plan, in order', () => {
  const D = json('data/exercises.json');
  D.timing = json('data/timing.json');
  const { model, sk } = bodies[0],
    got = {},
    r = {
      model,
      setPose: w => {
        got.w = w;
      },
      setProps() {},
      setSwell() {},
    },
    p = new Player(r, model, muscles);
  for (const id of ['back-squat', 'vertical-jump', 'jump-lunge', 'box-jump']) {
    const ex = pick(D, id),
      n = frames(ex);
    for (const k of [0, 7, n >> 1, n - 1]) {
      p.play(ex, (k + 1e-9) / n);
      const { t, x } = frame(ex, k),
        s = solve(sk, ex, t, x),
        W = sk.world(s.q, s.root);
      W.P.forEach((a, i) => assert.ok(Math.hypot(...a.map((v, c) => v - got.w.P[i][c])) < 1e-4, `${id} frame ${k}`));
    }
    assert.equal(p.play(ex, 1.25).phase, p.play(ex, 0.25).phase);
    assert.ok(p.length(ex) > 0.5);
  }
});
const JUMPS = Object.entries(json('data/tempo.json').exercises)
  .filter(([id, p]) => p.kind === 'jump' || id === 'burpee')
  .map(([id]) => id);
// 6 mm: an arm that leaves its full stretch bends fastest there (cable rear delt row 5.3 on rig 1.2.0)
test('still pictures between saved steps stay true to the solver', () => {
  const { model, sk } = bodies[0],
    got = {},
    r = {
      model,
      setPose: w => {
        got.w = w;
      },
      setProps: l => {
        got.l = l;
      },
      setSwell() {},
    },
    p = new Player(r, model, muscles);
  let worst = 0,
    where = '';
  for (const [id, v] of all(D)) {
    const ex = pick(D, id, v);
    if (JUMPS.includes(id)) continue; /* their way between two key poses is only used with the timing, see above */
    for (const t of [0.0137, 0.3121, 0.5, 0.7389, 0.9874]) {
      p.show(ex, t);
      const s = solve(sk, ex, t),
        W = sk.world(s.q, s.root);
      W.P.forEach((a, i) => {
        const d = Math.hypot(...a.map((x, k) => x - got.w.P[i][k]));
        if (d > worst) {
          worst = d;
          where = `${id} ${v || ''} ${t} ${model.joints[i].name}`;
        }
      });
      assert.ok(got.l.every(q => [...(q.a || q.c)].every(Number.isFinite)));
    }
  }
  assert.ok(worst < 0.006, `${(worst * 1000).toFixed(1)} mm off in ${where}`);
});
test('the read-out counts pictures and knows rest from slowness', () => {
  const r = {},
    box = {},
    m = meter(box, r),
    now = performance.now();
  m.on(true);
  assert.match(box.textContent, /still/);
  for (let k = 0; k < 50; k++) r.onframe({ at: now - 1000 + k * 20 + (k > 30 ? 10 : 0), cpu: 1, gpu: 4, sharpness: 1 });
  const q = m.read(now + 5);
  assert.ok(Math.abs(q.fps - 50) < 2, 'fps ' + q.fps);
  assert.equal(Math.round(q.worst), 30);
  assert.equal(m.read(now + 900).fps, null);
  m.on(false);
  assert.equal(r.onframe, null);
});
