// Numbers that describe the bodies and movements as they are now. tests/accept.mjs saves them, movement and model tests compare with them.
import { solve } from '../src/solver.js';
import { pick, all } from '../src/exercises.js';
import { len, sub } from '../src/math.js';
import { scoreLog, period, PERIODS } from '../src/log.js';
import { json } from './common.mjs';
import { frame, frames } from '../src/timing.js';
const r = (x, d = 4) => +x.toFixed(d),
  KEY = [
    'head',
    'neck_01',
    'pelvis',
    'upper_arm_r',
    'forearm_r',
    'hand_r',
    'middle_03_r',
    'thumb_03_r',
    'thigh_r',
    'shin_r',
    'foot_r',
    'hand_l',
  ];
export function shape({ model, sk }) {
  const d = (a, b) => r(len(sub(sk.p(a), sk.p(b))), 3),
    ys = model.parts
      .filter(p => p.lod === 'lite')
      .flatMap(p => {
        const v = new DataView(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.byteLength);
        return Array.from({ length: p.vertices }, (_, i) => v.getInt16(i * 20 + 2, true) * model.scale);
      });
  return {
    height: r(ys.reduce((a, b) => Math.max(a, b)) - ys.reduce((a, b) => Math.min(a, b)), 3),
    shoulders: r(-2 * sk.p('upper_arm_r')[0], 3),
    hips: r(-2 * sk.p('thigh_r')[0], 3),
    thigh: d('thigh_r', 'shin_r'),
    shank: d('shin_r', 'foot_r'),
    upperArm: d('upper_arm_r', 'forearm_r'),
    forearm: d('forearm_r', 'hand_r'),
    trunk: d('pelvis', 'neck_01'),
    points: model.parts.reduce((a, p) => a + p.vertices, 0),
    triangles: model.parts.reduce((a, p) => a + p.ibuf.length / 3, 0),
    structures: model.structures.length,
  };
}
export function motion({ sk }) {
  const D = json('data/exercises.json'),
    out = {};
  D.timing = json('data/timing.json');
  for (const [id, v] of [['stand'], ...all(D)]) {
    const ex = id === 'stand' ? json('data/stand.json') : pick(D, id, v);
    out[id + (v ? '.' + v : '')] = [0, 1, 2, 3].map(q => {
      const { t, x } = id === 'stand' ? { t: 0 } : frame(ex, Math.floor((q * frames(ex)) / 4)),
        p = solve(sk, ex, t, x),
        W = sk.world(p.q, p.root);
      return Object.fromEntries(KEY.map(k => [k, W.P[sk.index.get(k)].map(x => r(x))]));
    });
  }
  return out;
}
export function map() {
  const s = scoreLog(json('data/sample-log.json'), json('data/exercises.json'));
  return Object.fromEntries(
    Object.entries(PERIODS).map(([k, p]) => [
      k,
      Object.fromEntries(Object.entries(period(s, p.weeks)).map(([m, v]) => [m, [r(v.sets, 3), r(v.colour, 3)]])),
    ]),
  );
}
