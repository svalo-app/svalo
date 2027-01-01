// Looks whether a repetition is one a body can do: joints within their range, hands on the handle, feet that stay where they stand, nothing through the floor. Used by tools/check.mjs; needs no files, so it runs in a browser too.
import { skin } from './model.js';
import { solve, readAngles, at } from './solver.js';
import { broken } from './rules.js';
import { props } from './props.js';
import { frame, frames, plan } from './timing.js';
import { add, sub, len, dot, unit, mul, qrot, qmul, qinv, qlog, deg, clamp } from './math.js';

const seg = (p, a, b) => {
  const d = sub(b, a),
    k = clamp(dot(sub(p, a), d) / (dot(d, d) || 1), 0, 1);
  return len(sub(p, add(a, mul(d, k))));
};
/** The most that is allowed of each kind: millimetres, for knee and over degrees, for jump degrees in a thirtieth of a second. */
export const LIM = {
  short: 1,
  hand: 1,
  apart: 5,
  foot: 2.5,
  knee: 40,
  floor: 7,
  jump: 16,
  over: 3,
  beyond: 6,
  width: 1,
  bar: 14,
  seat: 30,
};
/** The same for a kind of movement from data/tempo.json: quick ones may turn a joint faster. */
export const limits = kind => (['jump', 'throw', 'kick', 'clean'].includes(kind) ? { ...LIM, jump: 36 } : LIM);
const HELP = ['footband', 'kneelband', 'hipband']; // bands that carry a part of the body must run round it, not through it
// A bar behind the neck needs more turning out of the arms than the joint rules give (16 to 18 degrees more): drawn back blades turn the arms too, and the rules do not count that.
const BEHIND = 14,
  behind = ex =>
    ex.arms.on === 'chest' &&
    ex.props.some(q => ['barbell', 'turnbar'].includes(q.kind)) &&
    at(ex.arms.grip.z, 0) < 0 &&
    at(ex.arms.grip.y, 0) > 1.3;
const vecY = (legs, t) => at(legs.ankle.y ?? 0, t);
/** The worst of every kind in one repetition: { what: { v: value, at: seconds and joint } }. m: from readModel(), sk: its Skeleton, ex: from pick(), still: one pose, not a movement. */
export function form(m, sk, ex, still = false) {
  const lite = m.parts.find(p => p.lod === 'lite'),
    w = Object.fromEntries(Object.keys(LIM).map(k => [k, { v: 0, at: '' }])),
    put = (k, x, at) => {
      if (!(x <= w[k].v)) w[k] = { v: x, at };
    };
  let last, width0;
  const feet = {},
    F = still ? 1 : frames(ex),
    hz = plan(ex).hz,
    few = Math.ceil(F / 45); // skin, equipment and floor are looked at in about 45 frames
  for (let n = 0; n < F; n++) {
    const { t, x } = still ? { t: 0, x: {} } : frame(ex, n),
      p = solve(sk, ex, t, x),
      i = p.info,
      sides = x.mirror ? [ex.legs.other || ex.legs, ex.legs] : [ex.legs, ex.legs.other || ex.legs],
      W = sk.world(p.q, p.root),
      P = k => W.P[sk.index.get(k)],
      T = `${(n / hz).toFixed(2)} s`,
      equip = props(sk, ex, p);
    const front = qrot(W.R[sk.index.get('shin_r')], [0, 0, 1]),
      toes = sub(P('toes_r'), P('foot_r')),
      up = unit(sub(P('shin_r'), P('foot_r'))),
      side = x => unit(sub(x, mul(up, dot(x, up))));
    if (dot(unit(toes), up) < 0.8 && dot(unit(toes), up) > -0.8)
      put('knee', (Math.acos(clamp(dot(side(front), side(toes)), -1, 1)) * 180) / Math.PI, T); // shin front against the toes, seen along the shin, degrees: catches a leg turned back to front
    put('short', Math.max(i.short, i.other?.short || 0) * 1000, T); // limb cannot reach its target, mm
    const palm = add(P('hand_r'), qrot(W.R[sk.index.get('hand_r')], i.palm));
    if (!x.change) put('hand', len(sub(palm, i.grip)) * 1000, T); // hand off the handle, mm
    if (ex.arms.other?.round && !x.change) put('apart', len(sub(i.miss, i.other.miss)) * 1000, T); // both hands on one thing, but only one of them reaches it: the other lies beside it, mm
    for (const [side, legs, f] of [
      ['r', sides[0], i],
      ['l', sides[1], i.other || i],
    ])
      if (legs.mode !== 'free') {
        // a foot on the floor must not slide, mm; one in the air may move, and at a change of sides both are set down anew over .3 s
        const ball = P('toes_' + side),
          up = vecY(legs, t) > 0.0002 || x.lift?.[0] > 0.001 || !!x.mirror !== !!feet.mirror;
        if (!x.change)
          put('foot', len(sub(P('foot_' + side), side === 'l' ? [-f.ankle[0], f.ankle[1], f.ankle[2]] : f.ankle)) * 1000, T);
        if (x.change || (up && typeof legs.ankle.y !== 'number') || legs.tilt) feet[side] = null;
        else {
          if (feet[side]) put('foot', len(sub(ball, feet[side])) * 1000, T);
          feet[side] = ball;
        }
      }
    feet.mirror = x.mirror;
    if (ex.props.some(q => q.kind === 'barbell' || q.kind === 'latbar')) {
      const x = i.grip[0] - i.pelvis[0];
      width0 ??= x;
      put('width', Math.abs(x - width0) * 1000, T);
    } // hand slides along a bar, mm
    const V = skin(m, lite, p, W, 5);
    put('floor', -Math.min(...V.map(q => q.p[1])) * 1000, T); // body under the floor, mm
    const A = readAngles(sk, p);
    for (const [k, a] of Object.entries(A)) {
      const [j, d] = k.split('.'),
        l = sk.j(j).limits[d];
      if (l && (j !== 'pelvis' || ex.position === 'standing'))
        put('over', Math.max(l[0] - a, a - l[1]), `${T} ${k} ${a.toFixed(0)}`);
    } // past a joint's range, degrees; the pelvis stands for how the whole body lies, which only means something when standing
    if (sk.rules && n % few === 0)
      for (const b of broken(sk, p))
        put('beyond', b.by - (b.rule === 'arm_turn' && behind(ex) ? BEHIND : 0), `${T} ${b.rule} ${b.of.split('+')[0]}`); // past what the joints leave each other, degrees
    if (last)
      for (const j of sk.joints)
        if (!j.ease && !((i.toss || last.info.toss) && /_0\d_/.test(j.name))) {
          const k = sk.index.get(j.name);
          put('jump', (deg(len(qlog(qmul(qinv(last.q[k]), p.q[k])))) * hz) / 30, `${T} ${j.name}`);
        }
    last = p;
    if (n % few) continue; // turn between neighbouring frames, degrees in a thirtieth of a second
    const near = V.filter(q => !/hand|index|middle|ring|little|thumb|radius/.test(q.joint)),
      thin = equip.filter(
        e =>
          e.kind === 'tube' &&
          ['steel', 'rope', 'cable', ...(HELP.some(k => ex.props.some(q => q.kind === k)) ? ['band'] : [])].includes(e.m),
      ); // handle, rope or cable inside the body, mm
    for (const e of thin)
      for (const q of near) {
        const d = e.r - seg(q.p, e.a, e.b);
        if (d > 0) put('bar', d * 1000, `${T} ${q.joint}`);
      }
    for (const e of equip.filter(e => e.kind === 'box' && e.m === 'pad'))
      for (const q of V) {
        const l = qrot(qinv(e.q), sub(q.p, e.c)),
          d = Math.min(...l.map((x, a) => e.s[a] / 2 - Math.abs(x)));
        if (d > 0) put('seat', d * 1000, `${T} ${q.joint}`);
      }
  }
  return w;
}
