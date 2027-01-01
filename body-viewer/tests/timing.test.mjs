// The physics of the movement in time: what is in the air falls, what stands is in balance, nothing jerks, every repetition closes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies, json } from './common.mjs';
import { pick, all as list } from '../src/exercises.js';
import { solve } from '../src/solver.js';
import { Renderer } from '../src/renderer.js';
import { frame, frames, plan, seconds, phase, repetition } from '../src/timing.js';
import { weights, centre } from '../src/mass.js';
import { footing, stands, load } from '../tools/timing.mjs';
import { sub, len } from '../src/math.js';
const D = json('data/exercises.json');
D.timing = json('data/timing.json');
const all = list(D).map(([id, v]) => ({ id, name: v ? `${id} ${v}` : id, ex: pick(D, id, v) })),
  report = bad => assert.equal(bad.length, 0, '\n' + bad.join('\n'));
const tempo = json('data/tempo.json'),
  G = 9.81,
  FAST = ['jump', 'throw', 'kick', 'clean'],
  kind = id => tempo.exercises[id].kind,
  male = bodies.find(b => b.name === 'male').sk;
// The whole pose is kept only for jumps: all of them together are more than 2 GB, too much for a small machine.
const run = (sk, ex, pose = true) =>
    Array.from({ length: frames(ex) }, (_, k) => {
      const { t, x } = frame(ex, k),
        p = solve(sk, ex, t, x);
      return { p: pose ? p : null, W: sk.world(p.q, p.root).P };
    }),
  done = new Map(
    all.map(({ name, id, ex }) => [name, { id, ex, n: frames(ex), hz: plan(ex).hz, f: run(male, ex, kind(id) === 'jump') }]),
  );
test('every exercise has a plan of its own and a believable length', () => {
  // several parts, or slow on purpose, have their own seconds in tempo.json
  const bad = [],
    LONG = { 'turkish-get-up': 17 }; // seven steps up and the same back down; people take about half a minute
  for (const { name, id, ex } of all) {
    if (!ex.track) bad.push(name + ': no plan, run node tools/timing.mjs');
    const s = seconds(ex) / (plan(ex).mirror ? 2 : 1);
    if (!FAST.includes(kind(id)) && (s < 1 || s > (ex.keys ? (LONG[id] ?? 10) : tempo.exercises[id].seconds ? 13 : 6)))
      bad.push(`${name}: ${s.toFixed(1)} s`);
  }
  report(bad);
});
test('the phases follow each other', () => {
  const bad = [];
  for (const { name, ex } of all) {
    const n = frames(ex),
      seen = [];
    for (let k = 0; k < n; k++) {
      const p = phase(ex, k / n);
      assert.ok(p >= 0 && p <= 3);
      if (seen.at(-1) !== p) seen.push(p);
    }
    if (seen.length > 10) bad.push(`${name}: ${seen}`);
  }
  report(bad);
});
test('a repetition ends where the next one starts', () => {
  const bad = [];
  for (const [name, { ex, f }] of done) {
    if (plan(ex).cut) continue;
    const step = (a, b) => Math.max(...a.W.map((p, j) => len(sub(p, b.W[j])))),
      usual = Math.max(...f.slice(1).map((q, k) => step(f[k], q))),
      last = step(f.at(-1), f[0]);
    if (last > usual + 0.002 && last > 0.012) bad.push(`${name}: jumps ${(1000 * last).toFixed(0)} mm`);
  }
  report(bad);
});
const HOP = ['pull-up negatives', 'chin-up negatives', 'dip negatives']; // a small hop is part of their way up
test('lowering only: about five seconds down, a quicker way up with help, and the feet stay on the box', () => {
  const bad = [];
  let seen = 0;
  for (const [name, { ex, hz, n, f }] of done)
    if (ex.keys && name.endsWith(' negatives')) {
      seen++;
      const [a, b, c, d] = plan(ex).marks.map(k => (k * n) / hz),
        down = b - a,
        up = d - c;
      if (down < 4 || down > 6) bad.push(`${name}: ${down.toFixed(1)} s down`);
      if (up > 0.6 * down) bad.push(`${name}: ${up.toFixed(1)} s up`);
      const box = ex.props.find(q => q.kind === 'box');
      if (!box) continue;
      let stood = 0;
      for (const { W } of f)
        for (const j of ['foot_r', 'toes_r', 'shin_r', 'foot_l', 'toes_l', 'shin_l']) {
          const [x, y, z] = W[male.index.get(j)],
            in_ = Math.abs(x) < box.width / 2 && Math.abs(z - box.z) < box.depth / 2;
          if (in_ && y < box.y + 0.005) bad.push(`${name}: ${j} in the box`);
          if (in_ && j === 'foot_r' && y < box.y + 0.065) stood++;
        }
      if (stood < 0.3 * hz) bad.push(name + ': does not stand on the box');
      if (n < 200) bad.push(name + ': too short');
    }
  assert.equal(seen, D.exercises.filter(e => e.negatives).length);
  assert.ok(seen >= 8);
  report(bad);
});
test('no limb is thrown about: speeds and accelerations stay human', () => {
  const bad = [];
  for (const [name, { id, ex, n, hz, f }] of done) {
    const fast = FAST.includes(kind(id)),
      cut = plan(ex).cut;
    let a = 0,
      v = 0,
      at = '';
    for (let k = cut ? 1 : 0; k < n - (cut ? 1 : 0); k++)
      f[k].W.forEach((c, j) => {
        const q = f[(k + 1) % n].W[j],
          o = f[(k + n - 1) % n].W[j],
          y = len(sub(sub(q, c), sub(c, o))) * hz * hz;
        v = Math.max(v, len(sub(q, c)) * hz);
        if (y > a) {
          a = y;
          at = `${male.joints[j].name} at ${(k / hz).toFixed(2)} s`;
        }
      });
    if (a > (fast ? 150 : HOP.includes(name) ? 50 : 36) || v > (fast ? 10.5 : 5))
      bad.push(`${name}: ${a.toFixed(0)} m/s2 (${at}), ${v.toFixed(1)} m/s`);
  }
  report(bad);
});
for (const { name: body, sk } of bodies)
  test(`${body}: in the air the body falls with gravity, on the floor it is pushed, never pulled`, () => {
    const bad = [];
    for (const { name, id, ex } of all)
      if (kind(id) === 'jump') {
        const p = plan(ex),
          f = body === 'male' ? done.get(name).f : run(sk, ex),
          C = f.map(q => centre(weights(sk, q.p, null))[1]),
          n = f.length,
          air = f.map((_, k) => p.air.some(([a, b]) => k > a && k < b - 1)),
          edge = f.map((_, k) => p.air.some(([a, b]) => [a, b - 1, b % n].includes(k))),
          most = id === 'depth-jump' ? 6 : 4.6; // a bounce of 0.15 s: down 2.8 m/s and up 2.5 m/s make 1 + 5.3 / (9.81 * 0.15) = 4.6 body weights on average
        let falls = 0;
        for (let k = 1; k < n - 1; k++) {
          const g = (C[k + 1] + C[k - 1] - 2 * C[k]) * p.hz ** 2;
          if (air[k]) {
            falls++;
            if (Math.abs(g + G) > (body === 'male' ? 0.8 : 1.6))
              bad.push(`${name} ${(k / p.hz).toFixed(2)} s: ${g.toFixed(1)} m/s2 in the air`);
          } else if ((!edge[k] && 1 + g / G > most) || 1 + g / G < -0.9)
            bad.push(`${name} ${(k / p.hz).toFixed(2)} s: ${(1 + g / G).toFixed(1)} body weights on the floor`);
        }
        if (falls < 5) bad.push(name + ': never in the air');
      }
    report(bad);
  });
test('who stands is in balance: the push of the floor stays under the feet', () => {
  // measured from the middle of the foot; the heel ends 11 cm behind it, the toes 17 cm in front
  const bad = [];
  let seen = 0;
  for (const { name, id, ex } of all) {
    const p = plan(ex);
    if (kind(id) === 'jump' || p.mirror || !stands(ex, p)) continue;
    seen++;
    // while somebody drops under a flying bar the floor hardly pushes: then the place of the push says nothing, its moment does
    const off = footing(ex, p, load(ex, kind(id))).map(q => (['clean', 'throw'].includes(kind(id)) ? q.off * q.push : q.off)),
      n = off.length,
      w = 4,
      calm = off.map((_, k) => {
        let s = 0;
        for (let d = -w; d <= w; d++) s += off[(k + d + n) % n];
        return s / (2 * w + 1);
      }),
      lo = Math.min(...calm),
      hi = Math.max(...calm);
    const [back, front] = kind(id) === 'swing' ? [-0.11, 0.2] : [-0.1, 0.16]; /* a swinging bell pulls from heel to toes */
    if (lo < back || hi > front) bad.push(`${name}: ${(100 * lo).toFixed(0)} to ${(100 * hi).toFixed(0)} cm`);
  }
  assert.ok(seen > 50);
  report(bad);
});
test('a clean pushes as hard as people do, and nobody is pulled to the floor', () => {
  // the floor pushes 0 to 3 times the weight of body and bar; a little under 0 is the rounding of three poses 1/30 s apart
  const bad = [];
  for (const { name, id, ex } of all) {
    if (kind(id) !== 'clean') continue;
    const push = footing(ex, plan(ex), load(ex, 'clean')).map(q => q.push),
      lo = Math.min(...push),
      hi = Math.max(...push);
    // a dumbbell or a kettlebell weighs a fifth to a quarter of the barbell, so the push stays a little lower
    if (lo < -0.2 || hi < (/^(dumbbell|kettlebell)-/.test(id) ? 1.4 : 1.6) || hi > 3)
      bad.push(`${name}: ${lo.toFixed(2)} to ${hi.toFixed(2)}`);
  }
  report(bad);
});
test('lifts are timed as measured: lowering takes longer than an easy lift, the hold is short', () => {
  const q = (id, v) => {
    const e = all.find(x => x.id === id && (!v || x.name.includes(v))),
      p = plan(e.ex),
      t = p.t,
      top = Math.max(...t),
      at = t.indexOf(top),
      end = t.length - 1 - [...t].reverse().indexOf(top);
    return [at / p.hz, (end - at) / p.hz, (t.length - end) / p.hz];
  };
  for (const id of ['back-squat', 'bench-press']) {
    const [down, , up] = q(id);
    assert.ok(down > 0.8 && down < 2.2, `${id} down ${down}`);
    assert.ok(up < 2.2, `${id} up ${up}`);
  }
});
test('the body stays inside the picture for the whole repetition, on a phone and on a wide screen', () => {
  const bad = [],
    zoom = 1 / Math.tan((12 * Math.PI) / 180);
  for (const { name, ex } of all) {
    const w = ex.view;
    let most = 0,
      at = '';
    for (const [W, H] of [
      [360, 360],
      [360, 560],
      [800, 500],
    ]) {
      const r = Object.assign(Object.create(Renderer.prototype), {
          cv: { clientWidth: W, clientHeight: H },
          pad: [0, 0],
          wide: Math.min(1.05, w.span * 0.44),
          tiles: null,
          yaw: w.yaw,
          pitch: 8,
          center: [0, w.y, w.z || 0],
          span: w.span,
        }),
        m = r.camera().m,
        row = (i, p) => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i];
      done.get(name).f.forEach((q, k) => {
        if (k % 3 === 0)
          q.W.forEach((p, j) => {
            const n = male.joints[j].name;
            if (n === 'root') return;
            const skin = n === 'head' ? 0.2 : 0.07,
              d = row(3, p) / zoom,
              out = Math.max(((Math.abs(row(0, p)) / zoom - d) * W) / H + skin, Math.abs(row(1, p)) / zoom + skin - d);
            if (out > most) {
              most = out;
              at = `${n} on ${W} x ${H}`;
            }
          });
      });
    }
    if (most > 0.05) bad.push(`${name}: ${(100 * most).toFixed(0)} cm cut off (${at})`);
  }
  report(bad);
});
test('repetitions differ a little from each other and still run on without a jump', () => {
  const bad = [];
  let seen = 0;
  for (const { name, ex } of all) {
    const p = plan(ex),
      n = p.t.length,
      place = u => {
        const [a, b, f] = repetition(ex, u),
          at = y => {
            const k = Math.floor(y),
              g = y - k;
            return (p.t[k % n] * (1 - g) + p.t[(k + 1) % n] * g) / 1e4;
          };
        return at(a) * (1 - f) + at(b) * f;
      };
    for (const u of [0, 0.25, 0.5, 0.8]) {
      const [a, b, f] = repetition(ex, u);
      if (a !== u * n || b !== a || f) bad.push(`${name}: the first repetition is not the plan`);
    }
    if (!p.vary) continue;
    seen++;
    const usual = 1.6 * Math.max(...p.t.map((v, k) => Math.abs(v - p.t[(k + 1) % n]) / 1e4)) + 0.003,
      tops = new Set();
    let last = place(0.9999);
    for (let r = 1; r < 5; r++) {
      let top = 0;
      for (let k = 0; k < n; k++) {
        const t = place(r + k / n);
        if (Math.abs(t - last) > usual)
          bad.push(`${name}: repetition ${r + 1} jumps by ${Math.abs(t - last).toFixed(3)} at frame ${k}`);
        top = Math.max(top, t);
        last = t;
      }
      if (top > 1 || top < 1 - p.vary - 0.005) bad.push(`${name}: repetition ${r + 1} turns at ${top.toFixed(3)}`);
      tops.add(top.toFixed(4));
    }
    if (tops.size < 3) bad.push(name + ': repetitions are copies');
  }
  assert.ok(seen > 150, seen + ' exercises vary');
  report(bad);
});
test('the pace of recorded exercises is the pace of the people recorded', () => {
  // out and back, seconds, from 5% to 95% of the way; ten people, Zenodo 6527283, see README
  const bad = [],
    WANT = { 'bodyweight-squat': [0.92, 0.78], 'lateral-raise': [0.82, 0.96], 'reverse-fly': [0.59, 0.74] };
  for (const [id, want] of Object.entries(WANT)) {
    const { id: i, ex } = all.find(e => e.id === id),
      f = done.get(all.find(e => e.id === id).name).f,
      joint = name => male.joints.findIndex(j => j.name === name),
      y = f.map(({ W }) =>
        id === 'bodyweight-squat'
          ? -W[joint('thigh_r')][1]
          : id === 'reverse-fly'
            ? len(sub(W[joint('hand_r')], W[joint('hand_l')]))
            : Math.acos(
                (W[joint('upper_arm_r')][1] - W[joint('forearm_r')][1]) /
                  len(sub(W[joint('upper_arm_r')], W[joint('forearm_r')])),
              ),
      );
    const lo = Math.min(...y),
      hi = Math.max(...y),
      q = y.map(v => (v - lo) / (hi - lo)),
      hz = plan(ex).hz,
      top = q.map((v, k) => (v > 0.95 ? k : -1)).filter(k => k >= 0),
      a = q.slice(0, top[0]).findLastIndex(v => v < 0.05),
      b = q.findIndex((v, k) => k > top.at(-1) && v < 0.05),
      got = [(top[0] - a) / hz, ((b < 0 ? q.length : b) - top.at(-1)) / hz];
    got.forEach((v, k) => {
      if (Math.abs(v - want[k]) > 0.15) bad.push(`${i} ${k ? 'back' : 'out'}: ${v.toFixed(2)} s, people ${want[k]} s`);
    });
  }
  report(bad);
});
