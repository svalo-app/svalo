// Fingers close round what they hold and do not go through it, first seen in the reverse wrist curl and then in most movements. See STRAIGHT and SLANTED in src/solver.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readModel, skin } from '../src/model.js';
import { Skeleton, solve, strapOf } from '../src/solver.js';
import { pick, all } from '../src/exercises.js';
import { props, RING } from '../src/props.js';
import { edge } from '../tools/seam.mjs';
import { ribs, through } from '../tools/tuck.mjs';
import { add, cross, dot, len, mul, sub, unit } from '../src/math.js';
const root = new URL('../', import.meta.url),
  D = JSON.parse(readFileSync(new URL('data/exercises.json', root), 'utf8')),
  load = n => {
    const b = readFileSync(new URL(`assets/body-${n}.bin`, root)),
      m = readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    return [m, new Skeleton(m)];
  };
const DEEP = 8.5, // fingers are soft, millimetres
  MORE = { 'landmine-rotation': 14, 'smith-front-squat': 11.5 }, // the thumbs lie on top of the bar while it hangs beside the hip; the bar rests on the fingertips
  ROUND = /^ring-/, // a ring is bent: it has its own test
  FINGER = /^(index|middle|ring|little|thumb)_0\d_([rl])$/;
/** The deepest that a finger goes into the handle in its fist, millimetres. */
function deepest(m, sk, ex) {
  let most = 0,
    at = '';
  for (const t of [0, 1]) {
    const q = solve(sk, ex, t),
      W = sk.world(q.q, q.root),
      tubes = props(sk, ex, q).filter(p => p.kind === 'tube' && p.r > 0.009 && p.r < 0.03 && !p.shape),
      held = {};
    for (const [s, I, A] of [
      ['r', q.info, ex.arms],
      ['l', q.info.other || q.info, ex.arms.other || ex.arms],
    ]) {
      if (A.open || A.flat || A.pinch) continue;
      const g = s === 'l' ? [-I.grip[0], I.grip[1], I.grip[2]] : I.grip;
      let near = 0.045;
      for (const k of tubes) {
        const d = sub(k.b, k.a),
          long = len(d),
          u = unit(d),
          h = dot(sub(g, k.a), u),
          off = len(sub(sub(g, k.a), mul(u, h)));
        if (h > -0.02 && h < long + 0.02 && off < near) [near, held[s]] = [off, { a: k.a, u, long, r: k.r }];
      }
    }
    if (!held.r && !held.l) continue;
    for (const part of m.parts.filter(p => p.lod !== 'lite'))
      for (const x of skin(m, part, q, W, 2)) {
        const f = x.joint.match(FINGER),
          k = f && held[f[2]];
        if (!k) continue;
        const d = sub(x.p, k.a),
          h = dot(d, k.u),
          into = (k.r - len(sub(d, mul(k.u, h)))) * 1000;
        if (h > 0 && h < k.long && into > most) [most, at] = [into, `${x.joint} at ${t}`];
      }
  }
  return [most, at];
}
test('no finger goes through the handle it holds', () => {
  const [m, sk] = load('male'),
    bad = [];
  let seen = 0;
  for (const [id, v] of all(D)) {
    if (ROUND.test(id)) continue;
    const [mm, at] = deepest(m, sk, pick(D, id, v));
    if (mm) seen++;
    if (mm > (MORE[id] || DEEP)) bad.push(`${id} ${v || ''}: ${mm.toFixed(1)} mm (${at})`);
  }
  assert.ok(seen > 250, `only ${seen} movements with a handle`);
  assert.equal(bad.length, 0, '\n' + bad.join('\n'));
});
test('no finger goes through a ring', () => {
  // On the ring row the little finger was 13 mm in it. A ring rises at both edges of the fist.
  const bad = [];
  for (const name of ['male', 'female']) {
    const [m, sk] = load(name);
    for (const [id, v] of all(D)) {
      const ex = pick(D, id, v),
        ring = ex.props?.find(p => p.kind === 'rings');
      if (!ring) continue;
      let most = 0,
        at = '';
      for (const t of [0, 0.5, 1]) {
        const q = solve(sk, ex, t),
          W = sk.world(q.q, q.root),
          thumb = unit(q.info.thumb),
          u = strapOf(ring, q.info.grip, thumb, sk.size),
          across = cross(u, thumb),
          middle = add(q.info.grip, mul(u, RING));
        for (const part of m.parts.filter(p => p.lod !== 'lite'))
          for (const x of skin(m, part, q, W, 2)) {
            if (x.joint.match(FINGER)?.[2] !== 'r') continue;
            const d = sub(x.p, middle),
              h = dot(d, across),
              into = (0.014 - Math.hypot(len(sub(d, mul(across, h))) - RING, h)) * 1000;
            if (into > most) [most, at] = [into, `${x.joint} at ${t}`];
          }
      }
      if (most > DEEP) bad.push(`${name} ${id} ${v || ''}: ${most.toFixed(1)} mm (${at})`);
    }
  }
  assert.equal(bad.length, 0, '\n' + bad.join('\n'));
});
test('what lies under the lower strip of the broad back muscle stays under it, also in a deep bend', () => {
  for (const name of ['male', 'female']) {
    const [m, sk] = load(name);
    for (const at of [
      ['kneeling-rope-crunch', 'tall', 0.6],
      ['kneeling-rope-crunch', 'tall', 1],
      ['kneeling-rope-crunch', 'heels', 1],
      ['barbell-jefferson-curl', undefined, 1],
      ['russian-twist', undefined, 1],
      ['side-bend', undefined, 1],
    ]) {
      const out = through(m, sk, D, at);
      assert.equal(
        out.length,
        0,
        `${name}, ${at.join(' ')}: ${out.length} points come through, ${out[0]?.id} by ${(out[0]?.h * 1000).toFixed(1)} mm`,
      );
    }
    const bare = ribs(m).filter(r => r.out > 0);
    assert.equal(bare.length, 0, `${name}: ${bare.length} points of the ribs stand out of the belly`);
  }
});
test('left and right meet over the spine, without a gap that shows the vertebrae', () => {
  for (const body of ['male', 'female']) {
    const b = readFileSync(new URL(`../assets/body-${body}.bin`, import.meta.url)),
      all = edge(readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
    assert.ok(all.filter(p => p.x === 0).length > 500, `${body}: the edges lie in the middle`);
  }
});
