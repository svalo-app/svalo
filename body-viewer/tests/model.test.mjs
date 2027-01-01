// What any body file must fulfil to work in the viewer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodies, baseline, json } from './common.mjs';
import { shape } from './snapshot.mjs';
import { muscleMap } from '../src/muscles.js';
import { len, sub } from '../src/math.js';
import { FAN, SLANT } from '../src/anatomy.js';
import { skin } from '../src/model.js';
import { solve } from '../src/solver.js';
import { pick } from '../src/exercises.js';
const muscles = json('data/muscles.json');
for (const b of bodies)
  test(`body ${b.name}`, async t => {
    const { model: m, sk } = b,
      full = m.parts.filter(p => p.lod === 'full'),
      view = p => new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength);
    await t.test('has every joint and anchor the solver uses', () => {
      for (const j of [
        'pelvis',
        'spine_01',
        'spine_02',
        'spine_03',
        'spine_04',
        'spine_05',
        'neck_01',
        'neck_02',
        'head',
        ...[
          'scapula',
          'upper_arm',
          'forearm',
          'radius',
          'hand',
          'thigh',
          'shin',
          'foot',
          'toes',
          'thumb_01',
          'thumb_02',
          'thumb_03',
          ...['index', 'middle', 'ring', 'little'].flatMap(f => [1, 2, 3].map(k => `${f}_0${k}`)),
        ].flatMap(x => [x + '_r', x + '_l']),
      ])
        assert.ok(sk.index.has(j), 'missing joint ' + j);
      for (const a of ['palm_r', 'heel_r']) assert.ok(m.anchors[a], 'missing anchor ' + a);
      assert.ok(m.drivers.shoulder_rhythm && m.drivers.follow);
    });
    await t.test('parents come before children, left mirrors right', () => {
      m.joints.forEach((j, i) => {
        assert.ok(j.parent < i, j.name);
        if (j.name.endsWith('_r')) {
          const l = m.joints[sk.index.get(j.name.replace(/_r$/, '_l'))].pos;
          assert.ok(Math.hypot(l[0] + j.pos[0], l[1] - j.pos[1], l[2] - j.pos[2]) < 0.002, j.name + ' is not mirrored');
        }
      });
    });
    await t.test('mesh is sound', () => {
      const known = new Set([...m.structures, ...m.patches].map(s => s.cell));
      for (const p of m.parts) {
        const v = view(p),
          n = p.ibuf.reduce((a, x) => Math.max(a, x), 0);
        assert.ok(n < p.vertices, 'triangle points past the end');
        assert.equal(p.vbuf.byteLength, p.vertices * 20);
        for (let i = 0; i < p.vertices; i++) {
          const o = i * 20;
          let w = 0;
          for (let k = 0; k < 4; k++) {
            w += v.getUint8(o + 16 + k);
            assert.ok(v.getUint8(o + 12 + k) < m.joints.length + (m.mixes?.length || 0));
          }
          assert.ok(Math.abs(w - 255) < 2, `weights add up to ${w}`);
          assert.ok(known.has(v.getUint16(o + 6, true)), 'unknown cell');
        }
      }
    });
    await t.test('every muscle group can be coloured and seen', () => {
      const map = muscleMap(m, muscles),
        seen = new Set();
      for (const p of full) {
        const v = view(p);
        for (let i = 0; i < p.vertices; i++) seen.add(v.getUint16(i * 20 + 6, true));
      }
      for (const g of Object.keys(muscles.groups)) {
        assert.ok(
          map.cellsOf[g].some(c => seen.has(c)),
          g + ' has no surface',
        );
        assert.ok(map.cells({ [g]: 1 }).size > 0);
      }
    });
    await t.test('colours a muscle that only helps weaker than its group, and knows its name', () => {
      const map = muscleMap(m, muscles),
        cell = id => m.structures.find(s => s.id === id).cell;
      for (const [id, h] of Object.entries(muscles.helpers))
        for (const side of ['_r', '_l']) {
          const c = cell(id + side);
          assert.equal(map.groupOf(c), h.of);
          assert.deepEqual([map.helper(c).name, map.helper(c).line], [h.name, h.line]);
          const cells = map.soften(map.cells({ [h.of]: 0.9 }));
          assert.ok(Math.abs(cells.get(c) - 0.9 * h.share) < 1e-9 && h.share < 1);
        }
      assert.equal(map.helper(cell('triceps_long_r')), null);
      assert.equal(map.soften(map.cells({ triceps: 0.9 })).get(cell('triceps_long_r')), 0.9);
    });
    await t.test('has the parts the looks hide or replace', () => {
      for (const id of [
        'skull',
        'mandible',
        'head',
        'hand_r',
        'hand_l',
        'foot_r',
        'foot_l',
        'vastus_lateralis_r',
        'iliotibial_tract_r',
        'rectus_abdominis_r',
        ...[...Object.keys(FAN), ...Object.keys(SLANT)].map(x => x + '_r'),
      ])
        assert.ok(
          m.structures.some(s => s.id === id),
          'missing ' + id,
        );
    });
    await t.test('fibre directions fit the mesh', () => {
      const p = full.find(p => p.layer === 'muscles'),
        v = view(p);
      assert.ok(m.fibres, 'run node tools/fibres.mjs');
      assert.equal(m.fibres.length, p.vertices * 4);
      let off = 0;
      for (let i = 0; i < p.vertices; i++) {
        const d = [0, 1, 2].map(a => m.fibres[i * 4 + a] / 127),
          l = Math.hypot(...d);
        assert.ok(l > 0.9 && l < 1.1, 'direction without length');
        let a = v.getInt8(i * 20 + 8) / 127,
          b = v.getInt8(i * 20 + 9) / 127;
        const c = 1 - Math.abs(a) - Math.abs(b);
        if (c < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)];
        const n = Math.hypot(a, b, c);
        if (Math.abs(d[0] * a + d[1] * b + d[2] * c) / n > 0.5) off++;
      }
      assert.ok(off / p.vertices < 0.05, `${((100 * off) / p.vertices).toFixed(1)}% of the fibres stick out of the surface`);
    });
    await t.test('proportions are human and as saved', () => {
      const s = shape(b);
      assert.ok(s.height > 1.4 && s.height < 2.1, 'height ' + s.height);
      assert.ok(s.thigh / s.height > 0.2 && s.thigh / s.height < 0.28);
      assert.ok(s.upperArm > s.forearm);
      assert.ok(s.shoulders > s.hips);
      const old = baseline('shape.json')?.[b.name];
      if (old) assert.deepEqual(s, old, 'the body changed; if that was meant, run npm run accept');
    });
  });
test('the female body has its own proportions', () => {
  const f = shape(bodies.find(b => b.name === 'female')),
    m = shape(bodies.find(b => b.name === 'male'));
  assert.ok(m.shoulders / m.hips - f.shoulders / f.hips > 0.1);
});
for (const { name, model, sk } of bodies)
  test(`a bent elbow keeps its thickness, ${name}`, () => {
    // points near the elbow stay about as far from it as at rest, also at the top of a curl
    const part = model.parts.find(p => p.lod === 'lite'),
      k = sk.index.get('forearm_r'),
      s = solve(sk, pick(json('data/exercises.json'), 'biceps-curl'), 1),
      W = sk.world(s.q, s.root),
      a = skin(model, part, null, { R: model.joints.map(() => [0, 0, 0, 1]), P: model.joints.map(j => j.pos) }),
      b = skin(model, part, null, W);
    let worst = 1,
      n = 0;
    a.forEach((p, i) => {
      const d = len(sub(p.p, model.joints[k].pos));
      if (d > 0.055 || d < 0.02) return;
      n++;
      worst = Math.min(worst, len(sub(b[i].p, W.P[k])) / d);
    });
    assert.ok(n > 10, `only ${n} points`);
    assert.ok(worst > 0.95, `pinched to ${(worst * 100).toFixed(0)}%`);
  });
