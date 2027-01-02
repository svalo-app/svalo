// Hands: closed round a handle, relaxed when empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies, json } from './common.mjs';
import { solve } from '../src/solver.js';
import { pick, all } from '../src/exercises.js';
import { sub, len, dot, unit, cross, qrot, qmul, qinv } from '../src/math.js';
import { frame, frames } from '../src/timing.js';
const D = json('data/exercises.json'),
  F = ['index', 'middle', 'ring', 'little'],
  at = (sk, p) => {
    const W = sk.world(p.q, p.root);
    return { P: n => W.P[sk.index.get(n)], R: n => W.R[sk.index.get(n)] };
  };
D.timing = json('data/timing.json');
for (const { name, sk } of bodies) {
  test(`${name}: fingers go round the handle`, () => {
    for (const [id, v] of all(D)) {
      const ex = pick(D, id, v);
      if (ex.arms.open) continue;
      for (const t of [0, 0.5, 1]) {
        const p = solve(sk, ex, t),
          { P } = at(sk, p),
          g = p.info.grip,
          a = unit(p.info.thumb),
          off = x => {
            const d = sub(x, g);
            return len(
              sub(
                d,
                a.map(k => k * dot(d, a)),
              ),
            );
          };
        for (const f of F)
          for (const k of ['02', '03']) {
            const d = 1000 * off(P(`${f}_${k}_r`));
            assert.ok(
              d > 8 &&
                d <
                  (ex.arms.fingers
                    ? 60 /* the bar lies on the shoulders, only the finger ends hook round it */
                    : ex.arms.round
                      ? (ex.arms.cupped ? 34 : 28) + 1000 * ex.arms.round
                      : 45),
              `${id} ${v || ''} t=${t}: ${f}_${k} is ${d.toFixed(0)} mm from the middle of the handle`,
            );
          }
      }
    }
  });
  test(`${name}: an empty hand is relaxed`, () => {
    const p = solve(sk, json('data/stand.json'), 0),
      { P, R } = at(sk, p),
      palm = qrot(R('hand_r'), sk.anchors.palm_r.back).map(x => -x);
    assert.ok(palm[0] > 0.5, 'the palm should face the thigh');
    for (const f of F) {
      const a = unit(sub(P(`${f}_02_r`), P(`${f}_01_r`))),
        b = unit(sub(P(`${f}_03_r`), P(`${f}_02_r`))),
        bend = (Math.acos(dot(a, b)) * 180) / Math.PI;
      assert.ok(bend < 45, `${f} is bent ${bend.toFixed(0)}°`);
    }
    for (let i = 0; i < 3; i++) {
      const d = 1000 * len(sub(P(`${F[i]}_03_r`), P(`${F[i + 1]}_03_r`)));
      assert.ok(d > 10 && d < 34, `${F[i]} and ${F[i + 1]} are ${d.toFixed(0)} mm apart`);
    }
    const thumb = dot(sub(P('thumb_03_r'), P('hand_r')), palm) * 1000;
    assert.ok(thumb < 55, `the thumb stands ${thumb.toFixed(0)} mm in front of the palm`);
  });
}
test('an EZ bar is one stiff piece: the hands lie on slants of 25 degrees all the way, equally far apart', () => {
  const D = json('data/exercises.json'),
    off = [];
  let n = 0;
  for (const { name, sk } of bodies)
    for (const e of D.exercises.filter(e => e.props?.some(p => p.ez))) {
      n++;
      let near = 9,
        far = 0;
      for (let k = 0; k <= 20; k++) {
        const i = solve(sk, pick(D, e.id), k / 40).info,
          lean = (Math.acos(Math.abs(i.thumb[0])) * 180) / Math.PI;
        near = Math.min(near, -i.grip[0]);
        far = Math.max(far, -i.grip[0]);
        if (Math.abs(lean - 25) > 1.5) off.push(`${name} ${e.id} ${k / 40}: ${lean.toFixed(1)} degrees`);
      }
      if (far - near > 0.004) off.push(`${name} ${e.id}: hands ${((far - near) * 1000).toFixed(0)} mm closer or wider`);
    }
  assert.ok(n >= 14);
  assert.deepEqual(off, []);
});
test('an upper arm that stands still while the elbow bends does not turn about its own axis', () => {
  const D = json('data/exercises.json'),
    off = [],
    MEANT = new Set(['ring-face-pull', 'dumbbell-rear-delt-row', 'cross-body-hammer-curl']); // here the turn belongs to the exercise
  for (const { name, sk } of bodies)
    for (const [id, v] of all(D)) {
      if (MEANT.has(id)) continue;
      let was,
        before,
        first,
        roll = 0,
        low = 0,
        high = 0,
        away = 0,
        bent = [999, 0];
      const ex = pick(D, id, v);
      for (let k = 0; k <= 20; k++) {
        const p = solve(sk, ex, k / 20),
          q = qmul(p.q[sk.index.get('scapula_r')], p.q[sk.index.get('upper_arm_r')]),
          dir = unit(qrot(q, unit(sk.upper)));
        first ||= dir;
        away = Math.max(away, (Math.acos(Math.min(1, dot(dir, first))) * 180) / Math.PI);
        bent = [Math.min(bent[0], p.info.elbowBend), Math.max(bent[1], p.info.elbowBend)];
        if (was) {
          const d = qmul(q, qinv(was)),
            a = unit(dir.map((x, i) => x + before[i]));
          roll +=
            (((((2 * Math.atan2(d[0] * a[0] + d[1] * a[1] + d[2] * a[2], d[3]) * 180) / Math.PI + 540) % 360) + 360) % 360) - 180;
          low = Math.min(low, roll);
          high = Math.max(high, roll);
        }
        was = q;
        before = dir;
      }
      if (away < 20 && bent[1] - bent[0] > 40 && high - low > 24)
        off.push(`${name} ${id} ${v || ''}: ${(high - low).toFixed(0)} degrees`);
    }
  assert.deepEqual(off, []); // a straight bar held overhand needs about 20: long arms can't turn the palms over by the forearm alone
});
test('hands on the floor lie still while the body rolls, and the elbows do not twitch', () => {
  const ids = all(D).filter(([id, v]) => pick(D, id, v).arms.on === 'floor');
  assert.ok(ids.length);
  for (const { name, sk } of bodies)
    for (const [id, v] of ids) {
      const ex = pick(D, id, v),
        n = frames(ex),
        W = Array.from({ length: n }, (_, k) => {
          const { t, x } = frame(ex, k);
          return at(sk, solve(sk, ex, t, x)).P;
        });
      for (const s of ['_r', '_l'])
        for (let k = 0; k < n; k++) {
          const p = (j, i) => W[(k + i) % n](j + s),
            moved = len(sub(p('hand', 0), W[0]('hand' + s))) * 1000,
            a = p('forearm', 0),
            b = p('forearm', 1),
            c = p('forearm', 2),
            jolt = len(a.map((q, i) => q - 2 * b[i] + c[i])) * 1000;
          assert.ok(moved < 1, `${name} ${id}: hand${s} moved ${moved.toFixed(1)} mm`);
          assert.ok(jolt < 1, `${name} ${id}: elbow${s} jolts ${jolt.toFixed(1)} mm at frame ${k}`);
        }
    }
});
