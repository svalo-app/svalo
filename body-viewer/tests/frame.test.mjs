// How near the camera stands: nothing that counts leaves the picture, at any moment, from any side, on any screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies, json } from './common.mjs';
import { Renderer } from '../src/renderer.js';
import { Player } from '../src/player.js';
import { pick, all } from '../src/exercises.js';
import { Framing, PITCH, pointsOf, heightFor, fit } from '../src/frame.js';
import { outer, moments, groups } from '../tools/frames.mjs';
const D = json('data/exercises.json'),
  muscles = json('data/muscles.json'),
  LIST = all(D),
  key = ([id, v]) => {
    const e = pick(D, id, v);
    return e.variantId ? `${id} ${e.variantId}` : id;
  };
D.timing = json('data/timing.json');
D.frames = json('data/frames.json');
const screen = (W, H, pad = [8, 44], o = {}) =>
  Object.assign(
    Object.create(Renderer.prototype),
    {
      cv: { clientWidth: W, clientHeight: H },
      pad,
      wide: 0.62,
      tiles: null,
      yaw: 0,
      pitch: 8,
      center: [0, 0.9, 0],
      span: 2,
      stand: [0, 0],
    },
    o,
  );
test('every movement has its points on every body', () => {
  for (const { name } of bodies) {
    const F = D.frames[name];
    assert.deepEqual(Object.keys(F).sort(), LIST.map(key).sort(), `${name}: run npm run frames`);
  }
});
test('both bodies go closer in the same movements, and closer is closer', () => {
  const near = Object.keys(D.frames.male).filter(k => Array.isArray(D.frames.male[k]));
  assert.ok(near.length > 10);
  for (const { name } of bodies) {
    assert.deepEqual(
      Object.keys(D.frames[name]).filter(k => Array.isArray(D.frames[name][k])),
      near,
    );
    for (const k of near) {
      const [id, v] = k.split(' '),
        ex = pick(D, id, v),
        p = pointsOf(ex, name),
        size = q => fit(q, ex.view.yaw, PITCH, { W: 360, H: 420, pad: [8, 44] }).span;
      assert.ok(size(p.work) * 1.4 < size(p.all), k);
    }
  }
});
for (const { name, model } of bodies)
  test(`body and moving things stay in the picture, ${name}`, () => {
    const r = {
        model,
        setModel() {},
        setPose() {},
        setSwell() {},
        setProps(l) {
          this.list = l;
        },
      },
      p = new Player(r, model, muscles),
      s = outer(model),
      bad = [];
    LIST.forEach(([id, v], i) => {
      const ex = pick(D, id, v),
        g = groups(moments(p, r, s, ex, 9, 0.37), ex),
        pts = pointsOf(ex, name); // moments the points were not made from
      const looks = [
        [360, heightFor(ex, name, { W: 360, pad: [8, 44] }), 0],
        [320 + (i % 3) * 46, 300, 37 * i],
        [900, 420, 90 + 53 * i],
      ];
      for (const [what, list] of [
        ['person', g.person],
        ...(pts.work
          ? [
              ['all', g.all],
              ['work', g.work],
            ]
          : []),
      ])
        for (const [W, H, turn] of looks) {
          const c = screen(W, H),
            yaw = ex.view.yaw + turn;
          Object.assign(c, { yaw, pitch: PITCH, wide: 0.01 }, fit(pts[what], yaw, PITCH, { W, H, pad: c.pad }));
          const m = c.camera().m;
          let out = -99;
          for (const q of list) {
            const w = m[3] * q[0] + m[7] * q[1] + m[11] * q[2] + m[15],
              x = (((m[0] * q[0] + m[4] * q[1] + m[8] * q[2] + m[12]) / w) * 0.5 + 0.5) * W,
              y = (0.5 - ((m[1] * q[0] + m[5] * q[1] + m[9] * q[2] + m[13]) / w) * 0.5) * H;
            out = Math.max(out, -x, x - W, -y, y - (H - 44));
          }
          if (out > 0) bad.push(`${key([id, v])} ${what} ${W}x${H}: ${out.toFixed(1)} px out`);
        }
    });
    assert.deepEqual(bad, []);
  });
test('turning keeps the figure in, zooming and tilting let go, starting again comes back', () => {
  const ex = pick(D, 'lat-pulldown'),
    r = screen(360, 420),
    f = new Framing(r, ex, 'male'),
    first = { ...r };
  assert.equal(r.yaw, ex.view.yaw);
  r.turn(90);
  f.update();
  const want = fit(f.points.person, r.yaw, PITCH, { W: 360, H: 420, pad: r.pad });
  assert.deepEqual([r.center, r.span], [want.center, want.span]);
  f.free = true;
  r.zoom(0.5);
  const near = r.span;
  f.update(2);
  assert.equal(r.span, near);
  f.start();
  assert.ok(Math.abs(r.span - first.span) < 1e-9 && r.yaw === first.yaw);
  r.tilt(20);
  f.update();
  assert.ok(f.free);
});
test('goes closer after the first repetition, smoothly, and not where movement is unwanted', t => {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const ex = pick(D, 'cable-curl', 'rope'),
    r = screen(360, 420),
    f = new Framing(r, ex, 'male'),
    wide = r.span;
  assert.equal(f.update(0.99), false);
  assert.equal(r.span, wide);
  assert.equal(f.update(1), false);
  let last = r.span;
  for (let k = 0; k < 13; k++) {
    now += 100;
    assert.ok(f.update(1 + k / 10));
    assert.ok(r.span <= last);
    last = r.span;
  }
  now += 200;
  assert.equal(f.update(2), false);
  assert.ok(r.span < wide / 1.4);
  f.start(true);
  assert.ok(f.from);
  now += 500;
  f.update(0);
  assert.ok(Math.abs(r.span - wide) < 1e-6);
  const q = screen(360, 420),
    still = new Framing(q, ex, 'male', { still: true }),
    one = q.span;
  assert.ok(one < wide);
  still.update(5);
  assert.equal(q.span, one);
});
test('a movement without points keeps its own view', () => {
  const ex = { ...pick(D, 'back-squat'), frame: undefined },
    r = screen(360, 300),
    f = new Framing(r, ex, 'male');
  assert.equal(r.span, ex.view.span);
  assert.equal(f.update(3), false);
  assert.equal(heightFor(ex, 'male', { W: 360, pad: [8, 44] }), null);
});
